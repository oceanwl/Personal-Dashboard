import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Plus,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  FinanceAnalytics,
  FinanceData,
  FinanceEntry,
  FinanceGroupId,
  FinanceSplitItem,
  FinanceSubcat,
  FinanceYearData,
} from '../../types/finance';
import {
  AUTO_SAVING_ID,
  FINANCE_GROUPS,
  formatCurrency,
  getGroupName,
  GROUP_ORDER,
  GROUP_PALETTES,
  isAssetGroup,
  isAutoSavingItem,
  parseMoney,
  periodLabel,
  previewFinanceCsvImport,
  round2,
  type CsvImportPreview,
} from '../../utils/finance';

// ── 1. Opening Balances Modal ("Edit YYYY-1 Balances") ───────────────────────
interface OpeningBalancesModalProps {
  open: boolean;
  year: number;
  analytics: FinanceAnalytics;
  onClose: () => void;
  onSave: (drafts: Record<string, { amount: number; remark: string }>) => void;
}

export const OpeningBalancesModal: React.FC<OpeningBalancesModalProps> = ({
  open,
  year,
  analytics,
  onClose,
  onSave,
}) => {
  const [draft, setDraft] = useState<Record<string, { amount: string; remark: string }>>({});

  useEffect(() => {
    if (!open) return;
    const next: Record<string, { amount: string; remark: string }> = {};
    const subcats = [
      ...analytics.groups.liquid_assets.subcats,
      ...analytics.groups.non_liquid_assets.subcats,
    ];
    for (const sc of subcats) {
      for (const it of sc.items) {
        if (isAutoSavingItem(it.id)) continue;
        next[it.id] = {
          amount: it.opening === 0 ? '' : String(it.opening),
          remark: it.openingRemark || '',
        };
      }
    }
    setDraft(next);
  }, [open, analytics]);

  if (!open) return null;
  const prevYear = String(year - 1);
  const subcats = [
    ...analytics.groups.liquid_assets.subcats,
    ...analytics.groups.non_liquid_assets.subcats,
  ];

  const handleSave = () => {
    const out: Record<string, { amount: number; remark: string }> = {};
    for (const [id, v] of Object.entries(draft)) {
      out[id] = { amount: parseMoney(v.amount), remark: v.remark.trim() };
    }
    onSave(out);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[300] flex items-center justify-center bg-[var(--overlay-bg)] backdrop-blur-xs p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[740px] max-h-[88dvh] bg-[var(--surface)] border border-[var(--border)] rounded-2xl flex flex-col shadow-[var(--sh-lg)] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3.5 border-b border-[var(--border)] flex items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-base font-extrabold text-[var(--text)]">
              Edit {prevYear} Balances
            </h3>
            <p className="text-xs text-[var(--muted)]">
              Set {prevYear} carry-over Asset balances and notes for {year}.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg border border-[var(--border)] flex items-center justify-center text-[var(--muted)] hover:text-[var(--text)] cursor-pointer"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 sm:p-5 overflow-y-auto flex-1 flex flex-col gap-3">
          {subcats.map((sc) => (
            <div
              key={sc.id}
              className="border border-[var(--border)] rounded-xl overflow-hidden bg-[var(--surface)]"
            >
              <div className="px-3.5 py-2 bg-[var(--s2)] border-b border-[var(--border)] flex items-center gap-2 font-bold text-xs">
                <span
                  className="w-2.5 h-2.5 rounded-[3px]"
                  style={{ backgroundColor: sc.color }}
                />
                <span>{sc.name}</span>
                <span className="text-[var(--muted)] font-medium">
                  ({getGroupName(sc.group)})
                </span>
              </div>
              <div className="divide-y divide-[var(--border)]">
                {sc.items
                  .filter((it) => !isAutoSavingItem(it.id))
                  .map((it) => {
                    const row = draft[it.id] || { amount: '', remark: '' };
                    return (
                      <div
                        key={it.id}
                        className="p-3 grid grid-cols-[1.2fr_150px_1.3fr] gap-2.5 items-center"
                      >
                        <span className="text-xs font-semibold text-[var(--text)] truncate">
                          {it.name}
                        </span>
                        <div className="flex items-center bg-[var(--input-bg)] border border-[var(--border)] rounded-lg px-2.5 h-8 focus-within:border-[var(--accent)]">
                          <span className="text-xs text-[var(--muted)] mr-1">$</span>
                          <input
                            type="text"
                            inputMode="decimal"
                            value={row.amount}
                            onChange={(e) =>
                              setDraft((prev) => ({
                                ...prev,
                                [it.id]: { ...row, amount: e.target.value },
                              }))
                            }
                            placeholder="0"
                            className="w-full bg-transparent outline-none text-right text-xs font-bold font-mono-num text-[var(--text)]"
                          />
                        </div>
                        <input
                          type="text"
                          value={row.remark}
                          onChange={(e) =>
                            setDraft((prev) => ({
                              ...prev,
                              [it.id]: { ...row, remark: e.target.value },
                            }))
                          }
                          placeholder="Remark…"
                          className="w-full h-8 px-2.5 rounded-lg bg-[var(--input-bg)] border border-[var(--border)] text-xs text-[var(--text)] placeholder:text-[var(--light)] outline-none focus:border-[var(--accent)]"
                        />
                      </div>
                    );
                  })}
              </div>
            </div>
          ))}
        </div>

        <div className="px-5 py-3 border-t border-[var(--border)] bg-[var(--s2)] flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs font-semibold text-[var(--text)] hover:bg-[var(--s3)] cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="px-4 py-2 rounded-lg bg-[var(--accent)] text-white text-xs font-bold hover:opacity-95 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Check className="w-3.5 h-3.5" />
            Save {prevYear} Balances
          </button>
        </div>
      </div>
    </div>
  );
};

// ── 2. EOY Stocktake Modal ───────────────────────────────────────────────────
interface EoyStocktakeModalProps {
  open: boolean;
  year: number;
  analytics: FinanceAnalytics;
  onClose: () => void;
  onSave: (
    drafts: Record<string, { hasActual: boolean; amount: number; remark: string }>
  ) => void;
}

export const EoyStocktakeModal: React.FC<EoyStocktakeModalProps> = ({
  open,
  year,
  analytics,
  onClose,
  onSave,
}) => {
  const [draft, setDraft] = useState<
    Record<string, { amount: string; remark: string; touched: boolean }>
  >({});

  useEffect(() => {
    if (!open) return;
    const next: Record<string, { amount: string; remark: string; touched: boolean }> = {};
    const subcats = [
      ...analytics.groups.liquid_assets.subcats,
      ...analytics.groups.non_liquid_assets.subcats,
    ];
    for (const sc of subcats) {
      for (const it of sc.items) {
        if (isAutoSavingItem(it.id)) continue;
        next[it.id] = {
          amount: it.eoyHasActual ? String(it.eoyActual) : '',
          remark: it.eoyRemark || '',
          touched: it.eoyHasActual,
        };
      }
    }
    setDraft(next);
  }, [open, analytics]);

  if (!open) return null;
  const subcats = [
    ...analytics.groups.liquid_assets.subcats,
    ...analytics.groups.non_liquid_assets.subcats,
  ];

  const handleSave = () => {
    const out: Record<string, { hasActual: boolean; amount: number; remark: string }> = {};
    for (const [id, row] of Object.entries(draft)) {
      const trimmed = row.amount.trim();
      const hasActual = trimmed !== '';
      out[id] = {
        hasActual,
        amount: hasActual ? parseMoney(trimmed) : 0,
        remark: row.remark.trim(),
      };
    }
    onSave(out);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[300] flex items-center justify-center bg-[var(--overlay-bg)] backdrop-blur-xs p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[820px] max-h-[88dvh] bg-[var(--surface)] border border-[var(--border)] rounded-2xl flex flex-col shadow-[var(--sh-lg)] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3.5 border-b border-[var(--border)] flex items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-base font-extrabold text-[var(--text)]">
              EOY Stocktake ({year})
            </h3>
            <p className="text-xs text-[var(--muted)]">
              Enter year-end statement actuals to calculate EOY Diff automatically. Leave blank to
              use recorded total.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg border border-[var(--border)] flex items-center justify-center text-[var(--muted)] hover:text-[var(--text)] cursor-pointer"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 sm:p-5 overflow-y-auto flex-1 flex flex-col gap-3">
          {subcats.map((sc) => (
            <div
              key={sc.id}
              className="border border-[var(--border)] rounded-xl overflow-hidden bg-[var(--surface)]"
            >
              <div className="px-3.5 py-2 bg-[var(--s2)] border-b border-[var(--border)] flex items-center justify-between text-xs font-bold">
                <span className="inline-flex items-center gap-2">
                  <span
                    className="w-2.5 h-2.5 rounded-[3px]"
                    style={{ backgroundColor: sc.color }}
                  />
                  {sc.name}
                  <span className="text-[var(--muted)] font-medium">
                    ({getGroupName(sc.group)})
                  </span>
                </span>
                <span className="text-[11px] font-medium text-[var(--muted)]">
                  Recorded · Actual · EOY Diff
                </span>
              </div>
              <div className="divide-y divide-[var(--border)]">
                {sc.items
                  .filter((it) => !isAutoSavingItem(it.id))
                  .map((it) => {
                    const row = draft[it.id] || { amount: '', remark: '', touched: false };
                    const hasVal = row.amount.trim() !== '';
                    const actualVal = hasVal ? parseMoney(row.amount) : 0;
                    const diff = hasVal ? round2(actualVal - it.recorded) : 0;
                    return (
                      <div
                        key={it.id}
                        className="p-3 grid grid-cols-[1.2fr_92px_130px_92px_1.1fr] gap-2 items-center"
                      >
                        <span className="text-xs font-semibold text-[var(--text)] truncate">
                          {it.name}
                        </span>
                        <span className="text-right text-xs font-mono-num text-[var(--muted)]">
                          {formatCurrency(it.recorded, { decimals: false })}
                        </span>
                        <div className="flex items-center bg-[var(--input-bg)] border border-[var(--border)] rounded-lg px-2 h-8 focus-within:border-[var(--accent)]">
                          <span className="text-xs text-[var(--muted)] mr-1">$</span>
                          <input
                            type="text"
                            inputMode="decimal"
                            value={row.amount}
                            onChange={(e) =>
                              setDraft((prev) => ({
                                ...prev,
                                [it.id]: { ...row, amount: e.target.value, touched: true },
                              }))
                            }
                            placeholder="—"
                            className="w-full bg-transparent outline-none text-right text-xs font-bold font-mono-num text-[var(--text)]"
                          />
                        </div>
                        <span
                          className="text-right text-xs font-bold font-mono-num"
                          style={{
                            color: !hasVal || diff === 0
                              ? 'var(--light)'
                              : diff > 0
                                ? 'var(--fin-pos)'
                                : 'var(--fin-neg)',
                          }}
                        >
                          {hasVal && diff !== 0
                            ? formatCurrency(diff, { decimals: false, signed: true })
                            : '—'}
                        </span>
                        <input
                          type="text"
                          value={row.remark}
                          onChange={(e) =>
                            setDraft((prev) => ({
                              ...prev,
                              [it.id]: { ...row, remark: e.target.value },
                            }))
                          }
                          placeholder="Note…"
                          className="w-full h-8 px-2.5 rounded-lg bg-[var(--input-bg)] border border-[var(--border)] text-xs text-[var(--text)] placeholder:text-[var(--light)] outline-none focus:border-[var(--accent)]"
                        />
                      </div>
                    );
                  })}
              </div>
            </div>
          ))}
        </div>

        <div className="px-5 py-3 border-t border-[var(--border)] bg-[var(--s2)] flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs font-semibold text-[var(--text)] hover:bg-[var(--s3)] cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="px-4 py-2 rounded-lg bg-[var(--accent)] text-white text-xs font-bold hover:opacity-95 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Check className="w-3.5 h-3.5" />
            Save EOY Stocktake
          </button>
        </div>
      </div>
    </div>
  );
};

// ── 3. Split Breakdown Modal ─────────────────────────────────────────────────
interface SplitBreakdownModalProps {
  open: boolean;
  itemName: string;
  subcatName: string;
  periodTitle: string;
  initialEntry: FinanceEntry;
  onClose: () => void;
  onApply: (splits: FinanceSplitItem[], remark: string) => void;
}

export const SplitBreakdownModal: React.FC<SplitBreakdownModalProps> = ({
  open,
  itemName,
  subcatName,
  periodTitle,
  initialEntry,
  onClose,
  onApply,
}) => {
  const [rows, setRows] = useState<{ label: string; amount: string }[]>([]);
  const [remark, setRemark] = useState('');

  useEffect(() => {
    if (!open) return;
    if (initialEntry.splits && initialEntry.splits.length > 0) {
      setRows(initialEntry.splits.map((s) => ({ label: s.label, amount: String(s.amount) })));
    } else if (initialEntry.amount !== 0) {
      setRows([
        { label: initialEntry.remark || 'Entry 1', amount: String(initialEntry.amount) },
        { label: '', amount: '' },
      ]);
    } else {
      setRows([
        { label: '', amount: '' },
        { label: '', amount: '' },
      ]);
    }
    setRemark(initialEntry.remark || '');
  }, [open, initialEntry]);

  if (!open) return null;

  const total = round2(rows.reduce((sum, r) => sum + parseMoney(r.amount), 0));

  const handleSave = () => {
    const cleaned = rows
      .map((r) => ({ label: r.label.trim(), amount: parseMoney(r.amount) }))
      .filter((r) => r.label.length > 0 || r.amount !== 0);
    onApply(cleaned, remark.trim());
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[320] flex items-center justify-center bg-[var(--overlay-bg)] backdrop-blur-xs p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[520px] bg-[var(--surface)] border border-[var(--border)] rounded-2xl shadow-[var(--sh-lg)] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3.5 border-b border-[var(--border)] flex items-center justify-between">
          <div>
            <h3 className="font-display text-sm font-extrabold text-[var(--text)]">
              Itemized Split — {itemName}
            </h3>
            <p className="text-xs text-[var(--muted)]">
              {subcatName} · {periodTitle}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg border border-[var(--border)] flex items-center justify-center text-[var(--muted)] hover:text-[var(--text)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 flex flex-col gap-2.5 max-h-[60vh] overflow-y-auto">
          {rows.map((r, i) => (
            <div key={i} className="grid grid-cols-[1fr_120px_32px] gap-2 items-center">
              <input
                type="text"
                value={r.label}
                onChange={(e) =>
                  setRows((prev) =>
                    prev.map((x, idx) => (idx === i ? { ...x, label: e.target.value } : x))
                  )
                }
                placeholder={`Description ${i + 1}`}
                className="h-9 px-2.5 rounded-lg bg-[var(--input-bg)] border border-[var(--border)] text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
              />
              <div className="flex items-center bg-[var(--input-bg)] border border-[var(--border)] rounded-lg px-2 h-9 focus-within:border-[var(--accent)]">
                <span className="text-xs text-[var(--muted)] mr-1">$</span>
                <input
                  type="text"
                  inputMode="decimal"
                  value={r.amount}
                  onChange={(e) =>
                    setRows((prev) =>
                      prev.map((x, idx) => (idx === i ? { ...x, amount: e.target.value } : x))
                    )
                  }
                  placeholder="0"
                  className="w-full bg-transparent outline-none text-right text-xs font-bold font-mono-num text-[var(--text)]"
                />
              </div>
              <button
                type="button"
                onClick={() => setRows((prev) => prev.filter((_, idx) => idx !== i))}
                className="w-8 h-8 rounded-lg flex items-center justify-center text-[var(--muted)] hover:text-[var(--crit)] hover:bg-[var(--s2)] cursor-pointer"
                aria-label="Remove row"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}

          <button
            type="button"
            onClick={() => setRows((prev) => [...prev, { label: '', amount: '' }])}
            className="self-start px-3 py-1.5 rounded-lg border border-dashed border-[var(--border)] text-xs font-semibold text-[var(--accent)] hover:bg-[var(--a-dim)] inline-flex items-center gap-1 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Add split row
          </button>

          <div className="pt-2 border-t border-[var(--border)]">
            <label className="block text-[11px] font-semibold text-[var(--muted)] mb-1">
              Summary remark (optional)
            </label>
            <input
              type="text"
              value={remark}
              onChange={(e) => setRemark(e.target.value)}
              placeholder="Auto-filled from split descriptions if empty"
              className="w-full h-9 px-2.5 rounded-lg bg-[var(--input-bg)] border border-[var(--border)] text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
            />
          </div>
        </div>

        <div className="px-5 py-3 border-t border-[var(--border)] bg-[var(--s2)] flex items-center justify-between gap-2">
          <div className="text-xs font-bold text-[var(--text)] font-mono-num">
            Total: {formatCurrency(total)}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs font-semibold text-[var(--text)] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="px-3.5 py-1.5 rounded-lg bg-[var(--accent)] text-white text-xs font-bold cursor-pointer"
            >
              Apply Split
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

// ── 4. Manage Categories / Sub-Items Modal ───────────────────────────────────
interface ManageSchemaModalProps {
  open: boolean;
  schema: FinanceSubcat[];
  initialGroup: FinanceGroupId | null;
  onClose: () => void;
  onUpdateSchema: (next: FinanceSubcat[]) => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

export const ManageSchemaModal: React.FC<ManageSchemaModalProps> = ({
  open,
  schema,
  initialGroup,
  onClose,
  onUpdateSchema,
  onNotify,
}) => {
  const [activeGroup, setActiveGroup] = useState<FinanceGroupId>(initialGroup || 'liquid_assets');
  const [newSubName, setNewSubName] = useState('');
  const [newItemNames, setNewItemNames] = useState<Record<string, string>>({});

  useEffect(() => {
    if (open && initialGroup) setActiveGroup(initialGroup);
  }, [open, initialGroup]);

  if (!open) return null;

  const groupSubcats = schema.filter((sc) => sc.group === activeGroup);

  const addSubcat = () => {
    const name = newSubName.trim();
    if (!name) return;
    const palette = GROUP_PALETTES[activeGroup];
    const color = palette[groupSubcats.length % palette.length];
    const id = `sub_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
    const nextSub: FinanceSubcat = {
      id,
      group: activeGroup,
      name,
      entryLabel: name,
      color,
      carryOpening: isAssetGroup(activeGroup),
      items: [{ id: `it_${Date.now().toString(36)}_0`, name }],
    };
    onUpdateSchema([...schema, nextSub]);
    setNewSubName('');
    onNotify(`Added category "${name}"`, 'success');
  };

  const addItem = (subId: string) => {
    const name = (newItemNames[subId] || '').trim();
    if (!name) return;
    const itemId = `it_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
    onUpdateSchema(
      schema.map((sc) =>
        sc.id === subId ? { ...sc, items: [...sc.items, { id: itemId, name }] } : sc
      )
    );
    setNewItemNames((prev) => ({ ...prev, [subId]: '' }));
    onNotify(`Added "${name}"`, 'success');
  };

  const renameSubcat = (subId: string, name: string) => {
    onUpdateSchema(
      schema.map((sc) => (sc.id === subId ? { ...sc, name, entryLabel: name } : sc))
    );
  };

  const deleteSubcat = (subId: string) => {
    if (subId === 'bank_savings') {
      onNotify('Bank subcategory holds auto-calculated Saving and cannot be removed.', 'error');
      return;
    }
    onUpdateSchema(schema.filter((sc) => sc.id !== subId));
  };

  const renameItem = (subId: string, itemId: string, name: string) => {
    if (itemId === AUTO_SAVING_ID) return;
    onUpdateSchema(
      schema.map((sc) =>
        sc.id === subId
          ? { ...sc, items: sc.items.map((it) => (it.id === itemId ? { ...it, name } : it)) }
          : sc
      )
    );
  };

  const deleteItem = (subId: string, itemId: string) => {
    if (itemId === AUTO_SAVING_ID) return;
    onUpdateSchema(
      schema.map((sc) =>
        sc.id === subId
          ? { ...sc, items: sc.items.filter((it) => it.id !== itemId) }
          : sc
      )
    );
  };

  return (
    <div
      className="fixed inset-0 z-[320] flex items-center justify-center bg-[var(--overlay-bg)] backdrop-blur-xs p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[700px] max-h-[88dvh] bg-[var(--surface)] border border-[var(--border)] rounded-2xl flex flex-col shadow-[var(--sh-lg)] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3.5 border-b border-[var(--border)] flex items-center justify-between">
          <div>
            <h3 className="font-display text-base font-extrabold text-[var(--text)]">
              Manage Categories &amp; Sub-Items
            </h3>
            <p className="text-xs text-[var(--muted)]">
              Organize items under Income, Liquid Asset, Non-Liquid Asset, and Liabilities.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg border border-[var(--border)] flex items-center justify-center text-[var(--muted)] hover:text-[var(--text)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 pt-3 border-b border-[var(--border)] flex items-center gap-1 overflow-x-auto">
          {GROUP_ORDER.map((gid) => {
            const g = FINANCE_GROUPS[gid];
            const active = activeGroup === gid;
            return (
              <button
                key={gid}
                type="button"
                onClick={() => setActiveGroup(gid)}
                className={`px-3 py-2 text-xs font-bold border-b-2 transition whitespace-nowrap inline-flex items-center gap-1.5 cursor-pointer ${
                  active
                    ? 'border-[var(--accent)] text-[var(--accent)]'
                    : 'border-transparent text-[var(--muted)] hover:text-[var(--text)]'
                }`}
              >
                <span
                  className="w-2 h-2 rounded-[2px]"
                  style={{ backgroundColor: g.color }}
                />
                {g.name}
              </button>
            );
          })}
        </div>

        <div className="p-4 sm:p-5 overflow-y-auto flex-1 flex flex-col gap-3">
          {groupSubcats.map((sc) => (
            <div
              key={sc.id}
              className="border border-[var(--border)] rounded-xl overflow-hidden bg-[var(--surface)]"
            >
              <div className="px-3 py-2 bg-[var(--s2)] border-b border-[var(--border)] flex items-center gap-2">
                <span
                  className="w-3 h-3 rounded-[3px] shrink-0"
                  style={{ backgroundColor: sc.color }}
                />
                <input
                  type="text"
                  value={sc.name}
                  onChange={(e) => renameSubcat(sc.id, e.target.value)}
                  className="flex-1 bg-transparent text-xs font-bold text-[var(--text)] outline-none"
                />
                {sc.id !== 'bank_savings' && (
                  <button
                    type="button"
                    onClick={() => deleteSubcat(sc.id)}
                    className="p-1 rounded text-[var(--muted)] hover:text-[var(--crit)] cursor-pointer"
                    title="Delete subcategory"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              <div className="divide-y divide-[var(--border)]/70">
                {sc.items.map((it) => (
                  <div key={it.id} className="px-3 py-2 flex items-center gap-2">
                    <input
                      type="text"
                      value={it.name}
                      disabled={isAutoSavingItem(it.id)}
                      onChange={(e) => renameItem(sc.id, it.id, e.target.value)}
                      className="flex-1 bg-transparent text-xs text-[var(--text)] outline-none disabled:text-[var(--muted)]"
                    />
                    {isAutoSavingItem(it.id) ? (
                      <span className="text-[11px] text-[var(--muted)]">Auto</span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => deleteItem(sc.id, it.id)}
                        className="p-1 rounded text-[var(--muted)] hover:text-[var(--crit)] cursor-pointer"
                        title="Remove item"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))}
                <div className="px-3 py-2 flex items-center gap-2 bg-[var(--s2)]/40">
                  <input
                    type="text"
                    value={newItemNames[sc.id] || ''}
                    onChange={(e) =>
                      setNewItemNames((prev) => ({ ...prev, [sc.id]: e.target.value }))
                    }
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') addItem(sc.id);
                    }}
                    placeholder="Add sub-item…"
                    className="flex-1 h-7 px-2 rounded-md bg-[var(--input-bg)] border border-[var(--border)] text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
                  />
                  <button
                    type="button"
                    onClick={() => addItem(sc.id)}
                    className="px-2.5 h-7 rounded-md bg-[var(--surface)] border border-[var(--border)] hover:bg-[var(--s2)] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                    Add
                  </button>
                </div>
              </div>
            </div>
          ))}

          <div className="pt-2 flex items-center gap-2">
            <input
              type="text"
              value={newSubName}
              onChange={(e) => setNewSubName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') addSubcat();
              }}
              placeholder={`New ${FINANCE_GROUPS[activeGroup].name} subcategory…`}
              className="flex-1 h-9 px-3 rounded-lg bg-[var(--input-bg)] border border-[var(--border)] text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
            />
            <button
              type="button"
              onClick={addSubcat}
              className="px-3.5 h-9 rounded-lg bg-[var(--accent)] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Category
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

// ── 5. CSV / TSV Import Modal ────────────────────────────────────────────────
interface FinanceCsvImportModalProps {
  open: boolean;
  data: FinanceData;
  onClose: () => void;
  onApplyImport: (preview: CsvImportPreview, writeMode: 'merge' | 'replace') => void;
}

export const FinanceCsvImportModal: React.FC<FinanceCsvImportModalProps> = ({
  open,
  data,
  onClose,
  onApplyImport,
}) => {
  const [rawText, setRawText] = useState('');
  const [writeMode, setWriteMode] = useState<'merge' | 'replace'>('merge');

  const preview = useMemo(() => {
    if (!open || !rawText.trim()) return null;
    return previewFinanceCsvImport(rawText, data, data.selectedYear);
  }, [open, rawText, data]);

  if (!open) return null;

  const isError = preview !== null && 'error' in preview;
  const validPreview = preview !== null && !('error' in preview) ? preview : null;

  const handleFile = (file?: File) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setRawText(String(reader.result || ''));
    reader.readAsText(file);
  };

  return (
    <div
      className="fixed inset-0 z-[320] flex items-center justify-center bg-[var(--overlay-bg)] backdrop-blur-xs p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[640px] max-h-[88dvh] bg-[var(--surface)] border border-[var(--border)] rounded-2xl flex flex-col shadow-[var(--sh-lg)] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3.5 border-b border-[var(--border)] flex items-center justify-between">
          <div>
            <h3 className="font-display text-base font-extrabold text-[var(--text)]">
              Import CSV / TSV ({data.selectedYear})
            </h3>
            <p className="text-xs text-[var(--muted)]">
              Upload or paste a spreadsheet matching the exported 12-month matrix columns.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg border border-[var(--border)] flex items-center justify-center text-[var(--muted)] hover:text-[var(--text)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 sm:p-5 overflow-y-auto flex-1 flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2 justify-between">
            <label className="px-3 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--s2)] hover:bg-[var(--s3)] text-xs font-semibold text-[var(--text)] inline-flex items-center gap-1.5 cursor-pointer">
              <Upload className="w-3.5 h-3.5" />
              Choose CSV / TSV file
              <input
                type="file"
                accept=".csv,.tsv,.txt"
                className="hidden"
                onChange={(e) => handleFile(e.target.files?.[0])}
              />
            </label>
            <select
              value={writeMode}
              onChange={(e) => setWriteMode(e.target.value as 'merge' | 'replace')}
              className="fin-select text-xs font-semibold py-1.5 pl-2.5 pr-7"
            >
              <option value="merge">Merge with existing values</option>
              <option value="replace">Replace detected periods</option>
            </select>
          </div>

          <textarea
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
            rows={7}
            placeholder="Paste CSV or TSV rows here..."
            className="w-full p-3 rounded-xl bg-[var(--input-bg)] border border-[var(--border)] text-xs font-mono-num text-[var(--text)] outline-none focus:border-[var(--accent)]"
          />

          {isError && (
            <div className="p-3 rounded-xl bg-[var(--tag-crit-bg)] border border-[var(--tag-crit-bd)] text-xs font-semibold text-[var(--crit)]">
              {preview.error}
            </div>
          )}

          {validPreview && (
            <div className="p-3 rounded-xl bg-[var(--s2)] border border-[var(--border)] text-xs flex flex-col gap-1">
              <div className="font-bold text-[var(--text)]">
                Preview: {validPreview.updatedCells} value(s) across {validPreview.matchedRows}{' '}
                row(s) · {validPreview.detectedPeriods.length} period(s)
              </div>
              {validPreview.newItemNames.length > 0 && (
                <div className="text-[var(--muted)]">
                  New items to create: {validPreview.newItemNames.slice(0, 6).join(', ')}
                  {validPreview.newItemNames.length > 6
                    ? ` +${validPreview.newItemNames.length - 6} more`
                    : ''}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="px-5 py-3 border-t border-[var(--border)] bg-[var(--s2)] flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs font-semibold text-[var(--text)] cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!validPreview || validPreview.updatedCells === 0}
            onClick={() => {
              if (!validPreview) return;
              onApplyImport(validPreview, writeMode);
              setRawText('');
              onClose();
            }}
            className="px-4 py-1.5 rounded-lg bg-[var(--accent)] text-white text-xs font-bold disabled:opacity-45 cursor-pointer"
          >
            Import Values
          </button>
        </div>
      </div>
    </div>
  );
};

export function cloneYearWithEntries(yr: FinanceYearData): FinanceYearData {
  return {
    startStocktake: {
      lockedAt: yr.startStocktake.lockedAt,
      entries: { ...yr.startStocktake.entries },
    },
    months: Object.fromEntries(
      Object.entries(yr.months).map(([k, v]) => [k, { ...v }])
    ),
    endStocktake: {
      lockedAt: yr.endStocktake.lockedAt,
      entries: { ...yr.endStocktake.entries },
      adjustments: { ...yr.endStocktake.adjustments },
    },
  };
}
