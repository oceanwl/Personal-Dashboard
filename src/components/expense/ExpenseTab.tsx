import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpDown,
  Check,
  ChevronDown,
  Pencil,
  Plus,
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
} from '../../utils/expense';
import { AppSelect } from '../AppSelect';
import { ExpenseDonutChart } from './ExpenseDonutChart';

interface ExpenseTabProps {
  data: ExpenseData;
  resetDateSignal?: number;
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

export const ExpenseTab: React.FC<ExpenseTabProps> = ({
  data,
  resetDateSignal,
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
  const [sortBy, setSortBy] = useState<'latest' | 'earliest' | 'highest' | 'lowest'>('latest');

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

  // Reset Add Entry date back to today only when the Expense tab is pressed
  useEffect(() => {
    if (resetDateSignal !== undefined) {
      setDateInput(currentDateIso());
    }
  }, [resetDateSignal]);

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

  const monthSelectOptions = useMemo(
    () => monthOptions.map((mk) => ({ value: mk, label: formatMonthLabel(mk) })),
    [monthOptions]
  );

  const categorySelectOptions = useMemo(
    () => EXPENSE_CATEGORIES.map((c) => ({ value: c.key, label: c.key, dotColor: c.color })),
    []
  );

  const sortSelectOptions = useMemo(
    () => [
      { value: 'latest', label: 'Latest' },
      { value: 'earliest', label: 'Earliest' },
      { value: 'highest', label: 'Highest' },
      { value: 'lowest', label: 'Lowest' },
    ],
    []
  );

  const displayedEntries = useMemo(() => {
    const list = [...summary.sortedEntries];
    if (sortBy === 'earliest') {
      list.sort((a, b) => {
        const byDate = a.date.localeCompare(b.date);
        if (byDate !== 0) return byDate;
        return (a.createdAt || 0) - (b.createdAt || 0);
      });
    } else if (sortBy === 'highest') {
      list.sort((a, b) => {
        const byAmt = b.amount - a.amount;
        if (byAmt !== 0) return byAmt;
        const byDate = b.date.localeCompare(a.date);
        if (byDate !== 0) return byDate;
        return (b.createdAt || 0) - (a.createdAt || 0);
      });
    } else if (sortBy === 'lowest') {
      list.sort((a, b) => {
        const byAmt = a.amount - b.amount;
        if (byAmt !== 0) return byAmt;
        const byDate = b.date.localeCompare(a.date);
        if (byDate !== 0) return byDate;
        return (b.createdAt || 0) - (a.createdAt || 0);
      });
    }
    return list;
  }, [summary.sortedEntries, sortBy]);

  const monthPicker = (
    <AppSelect
      ariaLabel="Select month"
      value={selectedMonth}
      onChange={handleMonthChange}
      options={monthSelectOptions}
      variant="inline"
      align="center"
      menuMinWidth={188}
      className="text-[14px] font-bold text-[var(--text)] hover:text-[var(--accent)] px-1.5 py-0.5"
    />
  );

  return (
    <div className="flex flex-col gap-4 max-w-[820px] mx-auto pb-4">
      {/* 1. Hollowed Pie Chart with embedded month selector */}
      <ExpenseDonutChart summary={summary} headerSlot={monthPicker} />

      {/* 3. Entry Area (Date, Amount in SGD, Category, Remarks) */}
      <form
        onSubmit={handleAddEntry}
        className="bg-[var(--surface)] border border-[var(--border)] rounded-[14px] shadow-[var(--sh)] p-4 sm:p-5"
      >
        <div className="flex items-center justify-between gap-2 mb-3">
          <h2 className="font-display text-xs font-extrabold uppercase tracking-[0.06em] text-[var(--muted)]">
            Add Entry
          </h2>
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
          <div className="sm:col-span-4 flex flex-col gap-1">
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
              <AppSelect
                ariaLabel="Category"
                value={categoryInput}
                onChange={(next) => {
                  setCategoryInput(next as ExpenseCategory);
                  setCategoryTouched(true);
                }}
                options={categorySelectOptions}
                variant="field"
                className="text-[12.5px] font-semibold"
              />
            )}
          </div>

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

      {/* 4. Consolidated Monthly List */}
      <div className="bg-[var(--surface)] border border-[var(--border)] rounded-[14px] shadow-[var(--sh)] overflow-hidden">
        <div className="px-4 sm:px-5 py-3 border-b border-[var(--border)] flex items-center justify-between gap-2 bg-[var(--s2)]/60">
          <h2 className="font-display text-xs font-extrabold uppercase tracking-[0.06em] text-[var(--muted)]">
            {formatMonthLabel(selectedMonth)} Entries
          </h2>
          <AppSelect
            ariaLabel="Sort entries by"
            value={sortBy}
            onChange={(next) =>
              setSortBy(next as 'latest' | 'earliest' | 'highest' | 'lowest')
            }
            options={sortSelectOptions}
            variant="compact"
            align="right"
            menuMinWidth={150}
            className="h-7 px-2.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[11.5px] font-medium text-[var(--muted)] hover:border-[var(--bh)] hover:text-[var(--text)] inline-flex items-center gap-1.5 cursor-pointer transition-colors"
            renderTrigger={({ open, selected }) => (
              <span className="inline-flex items-center gap-1.5">
                <ArrowUpDown className="w-3 h-3 shrink-0 text-[var(--muted)]" aria-hidden="true" />
                <span>
                  Sort by{' '}
                  <span className="font-semibold text-[var(--text)]">
                    {selected?.label || 'Latest'}
                  </span>
                </span>
                <ChevronDown
                  className={`w-3.5 h-3.5 shrink-0 transition-transform duration-150 ${
                    open ? 'rotate-180 text-[var(--accent)]' : 'text-[var(--muted)]'
                  }`}
                  aria-hidden="true"
                />
              </span>
            )}
          />
        </div>

        {displayedEntries.length === 0 ? (
          <div className="py-10 px-4 text-center text-xs text-[var(--muted)]">
            No entries recorded for {formatMonthLabel(selectedMonth)}.
          </div>
        ) : (
          <>
            <div className="px-4 sm:px-5 py-2 border-b border-[var(--border)]/80 bg-[var(--s2)]/35 flex items-center justify-between gap-3 text-[10.5px] font-bold uppercase tracking-[0.06em] text-[var(--light)]">
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-[48px] shrink-0">Date</span>
                <span>Items</span>
              </div>
              <div className="flex items-center gap-2 sm:gap-3 shrink-0">
                <span className="text-right">S$</span>
                <span className="w-[58px] shrink-0" aria-hidden="true" />
              </div>
            </div>
            <ul className="divide-y divide-[var(--border)]/80">
              {displayedEntries.map((entry) => {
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
                        <div className="sm:col-span-3">
                          <AppSelect
                            ariaLabel="Edit category"
                            value={editCategory}
                            onChange={(next) => setEditCategory(next as ExpenseCategory)}
                            options={categorySelectOptions}
                            variant="field-sm"
                            menuMinWidth={184}
                            className="font-semibold"
                          />
                        </div>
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
          </>
        )}
      </div>
    </div>
  );
};
