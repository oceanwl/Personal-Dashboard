import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Pencil,
  Plus,
  Receipt,
  Trash2,
  X,
} from 'lucide-react';
import type { ExpenseCategory, ExpenseData, ExpenseEntry } from '../../types/expense';
import {
  computeMonthSummary,
  currentDateIso,
  EXPENSE_CATEGORIES,
  formatMonthLabel,
  formatSgd,
  formatShortDate,
  getCategoryColor,
  getMonthOptions,
  inferExpenseCategory,
  makeExpenseId,
  round2,
  shiftMonthKey,
} from '../../utils/expense';
import { ExpenseDonutChart } from './ExpenseDonutChart';

interface ExpenseTabProps {
  data: ExpenseData;
  getAuthToken: () => Promise<string | null>;
  onUpdateData: (updater: (prev: ExpenseData) => ExpenseData) => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
  onConfirmAction: (cfg: {
    title: string;
    message: string;
    confirmLabel: string;
    destructive?: boolean;
    onConfirm: () => void;
  }) => void;
}

async function prepareReceiptImage(file: File): Promise<{ imageBase64: string; mimeType: string }> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Unable to decode image'));
      el.src = objectUrl;
    });
    const maxDim = 1600;
    const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const width = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
    const height = Math.max(1, Math.round((img.naturalHeight || 1) * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.drawImage(img, 0, 0, width, height);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
      const base64 = dataUrl.split(',')[1] || '';
      if (base64) {
        return { imageBase64: base64, mimeType: 'image/jpeg' };
      }
    }
  } catch {
    // Fallback to raw file data URL if browser cannot decode into canvas (e.g. HEIC on non-Safari)
  } finally {
    URL.revokeObjectURL(objectUrl);
  }

  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(new Error('Unable to read receipt file'));
    reader.readAsDataURL(file);
  });
  const commaIdx = rawDataUrl.indexOf(',');
  const base64 = commaIdx >= 0 ? rawDataUrl.slice(commaIdx + 1) : '';
  return {
    imageBase64: base64,
    mimeType: file.type || 'image/jpeg',
  };
}

export const ExpenseTab: React.FC<ExpenseTabProps> = ({
  data,
  getAuthToken,
  onUpdateData,
  onNotify,
  onConfirmAction,
}) => {
  const selectedMonth = data.selectedMonth;
  const monthOptions = useMemo(
    () => getMonthOptions(data.entries, selectedMonth),
    [data.entries, selectedMonth]
  );
  const summary = useMemo(
    () => computeMonthSummary(data.entries, selectedMonth),
    [data.entries, selectedMonth]
  );

  // Entry form state
  const [dateInput, setDateInput] = useState(() => currentDateIso());
  const [amountInput, setAmountInput] = useState('');
  const [remarkInput, setRemarkInput] = useState('');
  const [categoryInput, setCategoryInput] = useState<ExpenseCategory>('Others');
  const [categoryTouched, setCategoryTouched] = useState(false);
  const [scanningReceipt, setScanningReceipt] = useState(false);
  const receiptInputRef = useRef<HTMLInputElement | null>(null);

  // Inline edit state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDate, setEditDate] = useState('');
  const [editAmount, setEditAmount] = useState('');
  const [editCategory, setEditCategory] = useState<ExpenseCategory>('Others');
  const [editRemark, setEditRemark] = useState('');

  // Clear any active inline edit when switching month
  useEffect(() => {
    setEditingId(null);
  }, [selectedMonth]);

  const normalizeAmountText = (raw: string) => raw.trim().replace(/,/g, '.');
  const parsedAmount = Number(normalizeAmountText(amountInput));
  const isNegativeIncome =
    amountInput.trim().startsWith('-') ||
    (amountInput.trim() !== '' && Number.isFinite(parsedAmount) && parsedAmount < 0);

  const toggleSign = (val: string, setter: (next: string) => void) => {
    const trimmed = val.trim();
    if (trimmed.startsWith('-')) {
      setter(trimmed.slice(1));
    } else if (trimmed.startsWith('+')) {
      setter(`-${trimmed.slice(1)}`);
    } else {
      setter(`-${trimmed}`);
    }
  };

  const handleReceiptFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || scanningReceipt) return;

    setScanningReceipt(true);
    try {
      const token = await getAuthToken();
      if (!token) {
        onNotify('Please sign in to scan receipt photos.', 'error');
        return;
      }

      const { imageBase64, mimeType } = await prepareReceiptImage(file);
      if (!imageBase64) {
        throw new Error('Could not read the selected photo.');
      }

      const resp = await fetch('/api/receipt-scan', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ imageBase64, mimeType }),
      });

      const body = (await resp.json().catch(() => ({}))) as {
        amount?: number | null;
        remark?: string;
        date?: string | null;
        category?: ExpenseCategory;
        error?: string;
      };

      if (!resp.ok) {
        if (resp.status === 405) {
          throw new Error(
            'Receipt scanning requires the full-stack server and cannot run on static-only hosting.'
          );
        }
        throw new Error(body.error || `Receipt scan failed (HTTP ${resp.status}).`);
      }

      const hasAmount = typeof body.amount === 'number' && Number.isFinite(body.amount) && body.amount !== 0;
      const suggestedRemark = typeof body.remark === 'string' ? body.remark.trim() : '';

      if (hasAmount) {
        setAmountInput(String(body.amount));
      }
      if (suggestedRemark) {
        setRemarkInput(suggestedRemark);
        const inferred = inferExpenseCategory(suggestedRemark);
        setCategoryTouched(false);
        setCategoryInput(
          inferred !== 'Others'
            ? inferred
            : body.category || 'Others'
        );
      } else if (body.category) {
        setCategoryTouched(false);
        setCategoryInput(body.category);
      }

      if (hasAmount || suggestedRemark) {
        onNotify('Receipt scanned — review suggested amount & remarks', 'success');
      } else {
        onNotify('Could not read receipt total or merchant clearly. Please enter manually.', 'error');
      }
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Unable to scan receipt photo.',
        'error'
      );
    } finally {
      setScanningReceipt(false);
    }
  };

  const handleMonthChange = (nextMonth: string) => {
    onUpdateData((prev) => ({
      ...prev,
      selectedMonth: nextMonth,
    }));
  };

  const handleRemarkChange = (value: string) => {
    setRemarkInput(value);
    setCategoryTouched(false);
    setCategoryInput(inferExpenseCategory(value));
  };

  const handleAddEntry = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedDate = dateInput.trim();
    if (!/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(trimmedDate)) {
      onNotify('Please select a valid date.', 'error');
      return;
    }
    const normalizedAmt = normalizeAmountText(amountInput);
    const rawNum = Number(normalizedAmt);
    if (!normalizedAmt || !Number.isFinite(rawNum) || rawNum === 0) {
      onNotify('Enter a non-zero SGD amount (negative for income).', 'error');
      return;
    }
    const amount = round2(rawNum);
    const remark = remarkInput.trim();
    const resolvedCategory: ExpenseCategory =
      amount < 0
        ? 'Others'
        : categoryTouched
          ? categoryInput
          : inferExpenseCategory(remark) !== 'Others'
            ? inferExpenseCategory(remark)
            : categoryInput;

    const nowTs = Date.now();
    const entry: ExpenseEntry = {
      id: makeExpenseId(),
      date: trimmedDate,
      amount,
      category: resolvedCategory,
      remark,
      createdAt: nowTs,
      updatedAt: nowTs,
    };

    const entryMonth = trimmedDate.slice(0, 7);
    onUpdateData((prev) => ({
      ...prev,
      selectedMonth: entryMonth,
      entries: [entry, ...prev.entries],
    }));

    setDateInput(currentDateIso());
    setAmountInput('');
    setRemarkInput('');
    setCategoryTouched(false);
    setCategoryInput('Others');
    onNotify(amount < 0 ? 'Income offset added' : 'Expense added', 'success');
  };

  const startEdit = (entry: ExpenseEntry) => {
    setEditingId(entry.id);
    setEditDate(entry.date);
    setEditAmount(String(entry.amount));
    setEditCategory(entry.category);
    setEditRemark(entry.remark);
  };

  const cancelEdit = () => {
    setEditingId(null);
  };

  const saveEdit = () => {
    if (!editingId) return;
    const normalizedEditAmt = normalizeAmountText(editAmount);
    const rawNum = Number(normalizedEditAmt);
    if (!normalizedEditAmt || !Number.isFinite(rawNum) || rawNum === 0) {
      onNotify('Amount must be a non-zero number.', 'error');
      return;
    }
    if (!/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(editDate)) {
      onNotify('Please enter a valid date.', 'error');
      return;
    }
    const amount = round2(rawNum);
    const nextMonth = editDate.slice(0, 7);

    onUpdateData((prev) => ({
      ...prev,
      selectedMonth: nextMonth,
      entries: prev.entries.map((item) =>
        item.id === editingId
          ? {
              ...item,
              date: editDate,
              amount,
              category: amount < 0 ? 'Others' : editCategory,
              remark: editRemark.trim(),
              updatedAt: Date.now(),
            }
          : item
      ),
    }));
    setEditingId(null);
    onNotify('Entry updated', 'success');
  };

  const handleDelete = (entry: ExpenseEntry) => {
    onConfirmAction({
      title: 'Delete Entry',
      message: `Remove "${entry.remark || entry.category}" (${formatSgd(entry.amount)}) on ${formatShortDate(entry.date)}?`,
      confirmLabel: 'Delete',
      destructive: true,
      onConfirm: () => {
        onUpdateData((prev) => ({
          ...prev,
          entries: prev.entries.filter((item) => item.id !== entry.id),
        }));
        onNotify('Entry deleted', 'success');
      },
    });
  };

  const editIsNegative =
    editAmount.trim().startsWith('-') ||
    (editAmount.trim() !== '' &&
      Number.isFinite(Number(normalizeAmountText(editAmount))) &&
      Number(normalizeAmountText(editAmount)) < 0);

  return (
    <div className="flex flex-col gap-4 max-w-[820px] mx-auto pb-4">
      {/* 1. Month Dropdown Header */}
      <div className="flex flex-wrap items-center justify-center lg:justify-between gap-3">
        <div className="hidden lg:flex items-center gap-2">
          <Receipt className="w-4 h-4 text-[var(--muted)] shrink-0" aria-hidden="true" />
          <h1 className="font-display text-[15px] font-extrabold uppercase tracking-[0.06em] text-[var(--text)]">
            Expense
          </h1>
          <span className="text-xs font-mono-num text-[var(--muted)]">
            ({summary.sortedEntries.length})
          </span>
        </div>

        <div className="flex items-center justify-center gap-1.5">
          <button
            type="button"
            onClick={() => handleMonthChange(shiftMonthKey(selectedMonth, -1))}
            aria-label="Previous month"
            className="w-9 h-9 rounded-[10px] border border-[var(--border)] bg-[var(--s2)] hover:bg-[var(--surface)] hover:border-[var(--bh)] flex items-center justify-center text-[var(--muted)] hover:text-[var(--text)] cursor-pointer transition-colors"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>

          <select
            aria-label="Select month"
            value={selectedMonth}
            onChange={(e) => handleMonthChange(e.target.value)}
            className="exp-select h-9 pl-3 pr-8 text-[13px] font-bold min-w-[164px]"
          >
            {monthOptions.map((mk) => (
              <option key={mk} value={mk}>
                {formatMonthLabel(mk)}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => handleMonthChange(shiftMonthKey(selectedMonth, 1))}
            aria-label="Next month"
            className="w-9 h-9 rounded-[10px] border border-[var(--border)] bg-[var(--s2)] hover:bg-[var(--surface)] hover:border-[var(--bh)] flex items-center justify-center text-[var(--muted)] hover:text-[var(--text)] cursor-pointer transition-colors"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* 2. Hollowed Pie Chart (center = net spending - income, bottom = surplus/offset) */}
      <ExpenseDonutChart summary={summary} />

      {/* 3. Entry Area (Date, Amount in SGD, Category, Remarks) */}
      <form
        onSubmit={handleAddEntry}
        className="bg-[var(--surface)] border border-[var(--border)] rounded-[14px] shadow-[var(--sh)] p-4 sm:p-5"
      >
        <div className="flex items-center justify-between gap-2 mb-3">
          <h2 className="font-display text-xs font-extrabold uppercase tracking-[0.06em] text-[var(--muted)]">
            Add Entry
          </h2>
          <div className="flex items-center">
            <input
              ref={receiptInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              onChange={(e) => void handleReceiptFileChange(e)}
              className="hidden"
              aria-hidden="true"
            />
            <button
              type="button"
              onClick={() => receiptInputRef.current?.click()}
              disabled={scanningReceipt}
              aria-label="Scan receipt with camera"
              title="Scan receipt photo to suggest amount and remarks"
              className="w-8 h-8 rounded-lg border border-[var(--border)] bg-[var(--s2)] hover:bg-[var(--s3)] hover:border-[var(--bh)] text-[var(--muted)] hover:text-[var(--text)] disabled:opacity-60 flex items-center justify-center cursor-pointer transition-colors"
            >
              {scanningReceipt ? (
                <Loader2 className="w-4 h-4 animate-spin text-[var(--accent)]" />
              ) : (
                <Camera className="w-4 h-4" />
              )}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
          {/* Date */}
          <label className="sm:col-span-4 flex flex-col gap-1">
            <span className="text-[11px] font-semibold text-[var(--muted)]">Date</span>
            <input
              type="date"
              value={dateInput}
              onChange={(e) => setDateInput(e.target.value)}
              required
              className="h-10 px-3 rounded-[10px] border border-[var(--border)] bg-[var(--input-bg)] text-[var(--text)] text-[13px] font-mono-num outline-none focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--a-dim)] transition-colors"
            />
          </label>

          {/* Amount in SGD */}
          <div className="sm:col-span-4 flex flex-col gap-1">
            <label
              htmlFor="exp-amount-input"
              className="text-[11px] font-semibold text-[var(--muted)]"
            >
              Amount (SGD)
            </label>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => toggleSign(amountInput, setAmountInput)}
                aria-label={isNegativeIncome ? 'Switch to spending (+)' : 'Switch to income (-)'}
                title={isNegativeIncome ? 'Negative income offset (tap for spending)' : 'Tap to enter negative income'}
                className={`h-10 w-10 rounded-[10px] border text-sm font-mono-num font-bold shrink-0 flex items-center justify-center cursor-pointer transition-colors ${
                  isNegativeIncome
                    ? 'border-[var(--exp-pos)] bg-[var(--exp-pos)]/15 text-[var(--exp-pos)]'
                    : 'border-[var(--border)] bg-[var(--s2)] text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--s3)]'
                }`}
              >
                {isNegativeIncome ? '−' : '+/−'}
              </button>
              <input
                id="exp-amount-input"
                type="text"
                inputMode="text"
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                placeholder="e.g. 12.50 or -50"
                required
                className="flex-1 min-w-0 h-10 px-3 rounded-[10px] border border-[var(--border)] bg-[var(--input-bg)] text-[var(--text)] text-[13px] font-mono-num outline-none focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--a-dim)] transition-colors"
                style={isNegativeIncome ? { color: 'var(--exp-pos)', fontWeight: 700 } : undefined}
              />
            </div>
          </div>

          {/* Category */}
          <label className="sm:col-span-4 flex flex-col gap-1">
            <span className="text-[11px] font-semibold text-[var(--muted)]">
              Category
            </span>
            {isNegativeIncome ? (
              <div
                className="h-10 px-3 rounded-[10px] border border-[var(--border)] bg-[var(--s2)] flex items-center text-[12.5px] font-bold"
                style={{ color: 'var(--exp-pos)' }}
              >
                Income / Offset
              </div>
            ) : (
              <select
                value={categoryInput}
                onChange={(e) => {
                  setCategoryInput(e.target.value as ExpenseCategory);
                  setCategoryTouched(true);
                }}
                className="exp-select h-10 pl-3 pr-8 text-[12.5px] font-semibold"
              >
                {EXPENSE_CATEGORIES.map((c) => (
                  <option key={c.key} value={c.key}>
                    {c.key}
                  </option>
                ))}
              </select>
            )}
          </label>

          {/* Remarks + Submit */}
          <div className="sm:col-span-12 flex flex-col sm:flex-row gap-2.5 sm:items-end pt-0.5">
            <label className="flex-1 flex flex-col gap-1">
              <span className="text-[11px] font-semibold text-[var(--muted)]">
                Remarks
              </span>
              <input
                type="text"
                value={remarkInput}
                onChange={(e) => handleRemarkChange(e.target.value)}
                placeholder={
                  isNegativeIncome
                    ? 'e.g. Cashback rebate, friend reimbursement'
                    : 'e.g. Hawker lunch, MRT top-up, NTUC groceries'
                }
                maxLength={300}
                className="h-10 px-3 rounded-[10px] border border-[var(--border)] bg-[var(--input-bg)] text-[var(--text)] placeholder:text-[var(--light)] text-[13px] outline-none focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--a-dim)] transition-colors"
              />
            </label>

            <button
              type="submit"
              className="h-10 px-5 rounded-[10px] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-[13px] font-bold inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer transition-colors"
            >
              <Plus className="w-4 h-4" />
              Add Entry
            </button>
          </div>
        </div>
      </form>

      {/* 4. Consolidated Monthly List (Latest top to Oldest bottom) */}
      <div className="bg-[var(--surface)] border border-[var(--border)] rounded-[14px] shadow-[var(--sh)] overflow-hidden">
        <div className="px-4 sm:px-5 py-3 border-b border-[var(--border)] flex items-center justify-between gap-2 bg-[var(--s2)]/60">
          <h2 className="font-display text-xs font-extrabold uppercase tracking-[0.06em] text-[var(--muted)]">
            {formatMonthLabel(selectedMonth)} Entries
          </h2>
          <span className="text-[11.5px] text-[var(--muted)] font-mono-num">
            {summary.sortedEntries.length} item{summary.sortedEntries.length === 1 ? '' : 's'} · latest first
          </span>
        </div>

        {summary.sortedEntries.length === 0 ? (
          <div className="py-10 px-4 text-center text-xs text-[var(--muted)]">
            No entries recorded for {formatMonthLabel(selectedMonth)}.
          </div>
        ) : (
          <ul className="divide-y divide-[var(--border)]/80">
            {summary.sortedEntries.map((entry) => {
              const isIncome = entry.amount < 0;
              const isEditing = editingId === entry.id;

              if (isEditing) {
                return (
                  <li key={entry.id} className="p-3.5 sm:px-5 bg-[var(--s2)]/70">
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                      <input
                        type="date"
                        value={editDate}
                        onChange={(e) => setEditDate(e.target.value)}
                        aria-label="Edit date"
                        className="sm:col-span-3 h-9 px-2.5 rounded-lg border border-[var(--border)] bg-[var(--input-bg)] text-[var(--text)] text-xs font-mono-num outline-none focus:border-[var(--accent)]"
                      />
                      <div className="sm:col-span-3 flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => toggleSign(editAmount, setEditAmount)}
                          aria-label={editIsNegative ? 'Switch to spending (+)' : 'Switch to income (-)'}
                          className={`h-9 w-8 rounded-lg border text-xs font-mono-num font-bold shrink-0 flex items-center justify-center cursor-pointer transition-colors ${
                            editIsNegative
                              ? 'border-[var(--exp-pos)] bg-[var(--exp-pos)]/15 text-[var(--exp-pos)]'
                              : 'border-[var(--border)] bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--text)]'
                          }`}
                        >
                          {editIsNegative ? '−' : '+/−'}
                        </button>
                        <input
                          type="text"
                          inputMode="text"
                          autoComplete="off"
                          autoCorrect="off"
                          spellCheck={false}
                          value={editAmount}
                          onChange={(e) => setEditAmount(e.target.value)}
                          aria-label="Edit amount in SGD"
                          className="flex-1 min-w-0 h-9 px-2.5 rounded-lg border border-[var(--border)] bg-[var(--input-bg)] text-[var(--text)] text-xs font-mono-num outline-none focus:border-[var(--accent)]"
                          style={editIsNegative ? { color: 'var(--exp-pos)', fontWeight: 700 } : undefined}
                        />
                      </div>
                      {editIsNegative ? (
                        <div
                          className="sm:col-span-3 h-9 px-2.5 rounded-lg border border-[var(--border)] bg-[var(--s3)] flex items-center text-xs font-semibold"
                          style={{ color: 'var(--exp-pos)' }}
                        >
                          Income / Offset
                        </div>
                      ) : (
                        <select
                          value={editCategory}
                          onChange={(e) => setEditCategory(e.target.value as ExpenseCategory)}
                          aria-label="Edit category"
                          className="sm:col-span-3 exp-select h-9 pl-2.5 pr-7 text-xs font-semibold"
                        >
                          {EXPENSE_CATEGORIES.map((c) => (
                            <option key={c.key} value={c.key}>
                              {c.key}
                            </option>
                          ))}
                        </select>
                      )}
                      <input
                        type="text"
                        value={editRemark}
                        onChange={(e) => setEditRemark(e.target.value)}
                        aria-label="Edit remarks"
                        placeholder="Remarks"
                        className="sm:col-span-3 h-9 px-2.5 rounded-lg border border-[var(--border)] bg-[var(--input-bg)] text-[var(--text)] text-xs outline-none focus:border-[var(--accent)]"
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            saveEdit();
                          } else if (e.key === 'Escape') {
                            cancelEdit();
                          }
                        }}
                      />
                    </div>
                    <div className="mt-2 flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={cancelEdit}
                        className="px-3 h-8 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs font-semibold text-[var(--muted)] hover:text-[var(--text)] inline-flex items-center gap-1 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={saveEdit}
                        className="px-3 h-8 rounded-lg bg-[var(--accent)] text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" />
                        Save
                      </button>
                    </div>
                  </li>
                );
              }

              return (
                <li
                  key={entry.id}
                  className="px-4 sm:px-5 py-3 flex items-center justify-between gap-3 hover:bg-[var(--s2)]/60 transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="font-mono-num text-[11.5px] font-semibold text-[var(--muted)] w-[48px] shrink-0">
                      {formatShortDate(entry.date)}
                    </span>
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{
                        backgroundColor: isIncome
                          ? 'var(--exp-pos)'
                          : getCategoryColor(entry.category),
                      }}
                    />
                    <div className="min-w-0">
                      <div className="text-[13px] font-semibold text-[var(--text)] truncate">
                        {entry.remark || (isIncome ? 'Income / Offset' : entry.category)}
                      </div>
                      <div
                        className="text-[11px] font-medium truncate"
                        style={{ color: isIncome ? 'var(--exp-pos)' : 'var(--muted)' }}
                      >
                        {isIncome ? 'Income / Offset' : entry.category}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 sm:gap-3 shrink-0">
                    <span
                      className="font-mono-num text-[13.5px] font-bold text-right"
                      style={{ color: isIncome ? 'var(--exp-pos)' : 'var(--text)' }}
                    >
                      {formatSgd(entry.amount)}
                    </span>
                    <div className="flex items-center gap-0.5">
                      <button
                        type="button"
                        onClick={() => startEdit(entry)}
                        aria-label="Edit entry"
                        className="w-7 h-7 rounded-md flex items-center justify-center text-[var(--light)] hover:text-[var(--text)] hover:bg-[var(--s3)] cursor-pointer transition-colors"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(entry)}
                        aria-label="Delete entry"
                        className="w-7 h-7 rounded-md flex items-center justify-center text-[var(--light)] hover:text-[var(--crit)] hover:bg-[var(--tag-crit-bg)] cursor-pointer transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
};
