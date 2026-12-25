import React, { useMemo, useState } from 'react';
import {
  ChevronDown,
  Copy,
  ListPlus,
  Search,
  Settings2,
  Trash2,
} from 'lucide-react';
import type {
  FinanceAnalytics,
  FinanceData,
  FinanceEntry,
  FinanceGroupId,
  FinanceSplitItem,
} from '../../types/finance';
import {
  computeAutoSaving,
  FINANCE_GROUPS,
  formatCurrency,
  GROUP_ORDER,
  isAssetGroup,
  isAutoSavingItem,
  MONTHS_SHORT,
  parseMoney,
  periodLabel,
} from '../../utils/finance';
import { SplitBreakdownModal } from './FinanceModals';

interface MoneyCellInputProps {
  value: number;
  placeholder?: string;
  onCommit: (next: number) => void;
}

const MoneyCellInput: React.FC<MoneyCellInputProps> = ({
  value,
  placeholder = '0',
  onCommit,
}) => {
  const [focused, setFocused] = useState(false);
  const [draft, setDraft] = useState(value === 0 ? '' : String(value));

  return (
    <div className="inline-flex items-center bg-[var(--input-bg)] border border-[var(--border)] rounded-lg px-2 h-8 w-[112px] focus-within:border-[var(--accent)]">
      <span className="text-xs text-[var(--muted)] font-semibold mr-1 select-none">$</span>
      <input
        type="text"
        inputMode="decimal"
        value={focused ? draft : value === 0 ? '' : String(value)}
        placeholder={placeholder}
        onFocus={() => {
          setFocused(true);
          setDraft(value === 0 ? '' : String(value));
        }}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          setFocused(false);
          const next = parseMoney(draft);
          if (next !== value) onCommit(next);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
        }}
        className="w-full bg-transparent border-none outline-none text-right text-xs font-bold font-mono-num text-[var(--text)]"
      />
    </div>
  );
};

interface RemarkCellInputProps {
  value: string;
  placeholder?: string;
  onCommit: (next: string) => void;
}

const RemarkCellInput: React.FC<RemarkCellInputProps> = ({
  value,
  placeholder = 'Remark…',
  onCommit,
}) => {
  const [focused, setFocused] = useState(false);
  const [draft, setDraft] = useState(value);

  return (
    <input
      type="text"
      value={focused ? draft : value}
      placeholder={placeholder}
      onFocus={() => {
        setFocused(true);
        setDraft(value);
      }}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        setFocused(false);
        if (draft.trim() !== value) onCommit(draft.trim());
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
      }}
      className="w-full h-8 px-2.5 rounded-lg bg-[var(--input-bg)] border border-[var(--border)] text-xs text-[var(--text)] placeholder:text-[var(--light)] outline-none focus:border-[var(--accent)]"
    />
  );
};

interface FinanceEntryViewProps {
  data: FinanceData;
  analytics: FinanceAnalytics;
  selectedPeriod: number;
  onSelectPeriod: (period: number) => void;
  onUpdateAmount: (period: number, itemId: string, amount: number) => void;
  onUpdateRemark: (period: number, itemId: string, remark: string) => void;
  onApplySplits: (
    period: number,
    itemId: string,
    splits: FinanceSplitItem[],
    remark: string
  ) => void;
  onCopyFromPrev: (itemId: string) => void;
  onClearPeriod: (period: number) => void;
  onOpenManageCategories: (group: FinanceGroupId | null) => void;
}

export const FinanceEntryView: React.FC<FinanceEntryViewProps> = ({
  data,
  analytics,
  selectedPeriod,
  onSelectPeriod,
  onUpdateAmount,
  onUpdateRemark,
  onApplySplits,
  onCopyFromPrev,
  onClearPeriod,
  onOpenManageCategories,
}) => {
  const [groupFilter, setGroupFilter] = useState<'all' | FinanceGroupId>('all');
  const [search, setSearch] = useState('');
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [splitTarget, setSplitTarget] = useState<{
    subId: string;
    subName: string;
    itemId: string;
    itemName: string;
    entry: FinanceEntry;
  } | null>(null);

  const year = data.selectedYear;
  const yrObj = analytics.yrObj;
  const isStocktake = selectedPeriod === -1 || selectedPeriod === 12;
  const isMonth = selectedPeriod >= 0 && selectedPeriod <= 11;
  const autoSaving = useMemo(
    () => (isMonth ? computeAutoSaving(data.schema, yrObj, selectedPeriod) : 0),
    [isMonth, data.schema, yrObj, selectedPeriod]
  );

  const getEntry = (itemId: string): FinanceEntry => {
    if (selectedPeriod === -1) {
      return yrObj.startStocktake.entries[itemId] || { amount: 0, remark: '' };
    }
    if (selectedPeriod === 12) {
      return yrObj.endStocktake.entries[itemId] || { amount: 0, remark: '' };
    }
    return yrObj.months[String(selectedPeriod)]?.[itemId] || { amount: 0, remark: '' };
  };

  const query = search.trim().toLowerCase();
  const visibleGroups = GROUP_ORDER.filter((gid) => {
    if (isStocktake && !isAssetGroup(gid)) return false;
    return groupFilter === 'all' || groupFilter === gid;
  });

  const periodTotals = useMemo(() => {
    const out: Record<FinanceGroupId, number> = {
      income: 0,
      liquid_assets: 0,
      non_liquid_assets: 0,
      liabilities: 0,
    };
    for (const sc of data.schema) {
      for (const it of sc.items) {
        if (isAutoSavingItem(it.id)) {
          out[sc.group] += autoSaving;
        } else {
          out[sc.group] += getEntry(it.id).amount || 0;
        }
      }
    }
    return out;
  }, [data.schema, yrObj, selectedPeriod, autoSaving]);

  return (
    <section className="bg-[var(--surface)] border border-[var(--border)] rounded-[14px] shadow-[var(--sh)] overflow-hidden">
      {/* Period Selector Bar */}
      <div className="px-4 py-3 border-b border-[var(--border)] flex flex-wrap items-center justify-between gap-2.5">
        <div>
          <h2 className="font-display text-[15px] font-extrabold text-[var(--text)]">
            Entry Mode — {periodLabel(selectedPeriod, year)}
          </h2>
          <p className="text-xs text-[var(--muted)]">
            {selectedPeriod === -1
              ? `Carry-over asset balances from ${year - 1}.`
              : selectedPeriod === 12
                ? 'Actual year-end balances used to calculate EOY Diff.'
                : 'Changes auto-save and immediately update Summary charts and Consolidated Matrix.'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onOpenManageCategories(groupFilter === 'all' ? null : groupFilter)}
            className="px-3 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--s2)] text-xs font-semibold text-[var(--text)] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Settings2 className="w-3.5 h-3.5" />
            Manage Categories
          </button>
          <button
            type="button"
            onClick={() => onClearPeriod(selectedPeriod)}
            className="px-3 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--s2)] text-xs font-semibold text-[var(--muted)] hover:text-[var(--crit)] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Clear Period
          </button>
        </div>
      </div>

      {/* Period Pills */}
      <div className="px-4 py-2.5 border-b border-[var(--border)] bg-[var(--s2)] flex items-center gap-1.5 overflow-x-auto">
        <button
          type="button"
          onClick={() => onSelectPeriod(-1)}
          className={`shrink-0 px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer ${
            selectedPeriod === -1
              ? 'bg-[var(--accent)] text-white shadow-xs'
              : 'bg-[var(--surface)] border border-[var(--border)] text-[var(--text)] hover:bg-[var(--s3)]'
          }`}
        >
          From {year - 1}
        </button>
        {MONTHS_SHORT.map((m, idx) => (
          <button
            key={m}
            type="button"
            onClick={() => onSelectPeriod(idx)}
            className={`shrink-0 px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer ${
              selectedPeriod === idx
                ? 'bg-[var(--accent)] text-white shadow-xs'
                : 'bg-[var(--surface)] border border-[var(--border)] text-[var(--text)] hover:bg-[var(--s3)]'
            }`}
          >
            {m}
          </button>
        ))}
        <button
          type="button"
          onClick={() => onSelectPeriod(12)}
          className={`shrink-0 px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer ${
            selectedPeriod === 12
              ? 'bg-[var(--accent)] text-white shadow-xs'
              : 'bg-[var(--surface)] border border-[var(--border)] text-[var(--text)] hover:bg-[var(--s3)]'
          }`}
        >
          EOY Stocktake
        </button>
      </div>

      {/* Group Filter + Search */}
      <div className="px-4 py-2.5 border-b border-[var(--border)] flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-1 bg-[var(--s2)] p-1 rounded-lg border border-[var(--border)]">
          <button
            type="button"
            onClick={() => setGroupFilter('all')}
            className={`px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer ${
              groupFilter === 'all'
                ? 'bg-[var(--surface)] text-[var(--accent)] shadow-xs'
                : 'text-[var(--muted)] hover:text-[var(--text)]'
            }`}
          >
            All Groups
          </button>
          {GROUP_ORDER.filter((gid) => !isStocktake || isAssetGroup(gid)).map((gid) => (
            <button
              key={gid}
              type="button"
              onClick={() => setGroupFilter(gid)}
              className={`px-2.5 py-1 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                groupFilter === gid
                  ? 'bg-[var(--surface)] text-[var(--text)] shadow-xs'
                  : 'text-[var(--muted)] hover:text-[var(--text)]'
              }`}
            >
              <span
                className="w-2 h-2 rounded-[2px]"
                style={{ backgroundColor: FINANCE_GROUPS[gid].color }}
              />
              {FINANCE_GROUPS[gid].name}
            </button>
          ))}
        </div>

        <div className="relative flex items-center min-w-[200px]">
          <Search className="w-3.5 h-3.5 text-[var(--light)] absolute left-2.5 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter entry items…"
            className="w-full bg-[var(--s2)] border border-[var(--border)] rounded-lg pl-8 pr-3 py-1.5 text-xs text-[var(--text)] placeholder:text-[var(--light)] outline-none focus:border-[var(--accent)] focus:bg-[var(--surface)]"
          />
        </div>
      </div>

      {/* Entry Groups */}
      <div className="p-4 bg-[var(--s2)] flex flex-col gap-4">
        {visibleGroups.map((gid) => {
          const gMeta = FINANCE_GROUPS[gid];
          const subcats = data.schema
            .filter((sc) => sc.group === gid)
            .map((sc) => ({
              sub: sc,
              items: sc.items.filter((it) => {
                if (!query) return true;
                return `${sc.name} ${it.name} ${getEntry(it.id).remark}`
                  .toLowerCase()
                  .includes(query);
              }),
            }))
            .filter((x) => !query || x.items.length > 0);

          if (subcats.length === 0) return null;

          return (
            <div
              key={gid}
              className="bg-[var(--surface)] border border-[var(--border)] rounded-xl overflow-hidden shadow-[var(--sh)]"
              style={{ borderTop: `3px solid ${gMeta.color}` }}
            >
              <div
                className="px-4 py-2.5 border-b border-[var(--border)] flex items-center justify-between"
                style={{
                  background: `linear-gradient(90deg, color-mix(in srgb, ${gMeta.color} 10%, var(--s3)) 0%, var(--s2) 70%)`,
                }}
              >
                <span className="font-display text-xs font-extrabold text-[var(--text)] inline-flex items-center gap-2">
                  <span
                    className="w-2.5 h-2.5 rounded-[3px]"
                    style={{ backgroundColor: gMeta.color }}
                  />
                  {gMeta.name}
                </span>
                <span className="text-xs font-extrabold font-mono-num text-[var(--text)]">
                  {formatCurrency(periodTotals[gid], { decimals: false })}
                </span>
              </div>

              <div className="divide-y divide-[var(--border)]">
                {subcats.map(({ sub, items }) => {
                  const isCollapsed = !query && Boolean(collapsed[sub.id]);
                  return (
                    <div key={sub.id}>
                      <button
                        type="button"
                        onClick={() =>
                          setCollapsed((prev) => ({ ...prev, [sub.id]: !prev[sub.id] }))
                        }
                        className="w-full px-4 py-2 bg-[var(--s2)] hover:bg-[var(--s3)] flex items-center justify-between text-xs font-bold text-[var(--text)] cursor-pointer"
                      >
                        <span className="inline-flex items-center gap-2">
                          <ChevronDown
                            className={`w-3.5 h-3.5 text-[var(--muted)] transition-transform ${
                              isCollapsed ? '-rotate-90' : ''
                            }`}
                          />
                          <span
                            className="w-2 h-2 rounded-[2.5px]"
                            style={{ backgroundColor: sub.color }}
                          />
                          {sub.name}
                        </span>
                        <span className="text-[11px] font-medium text-[var(--muted)]">
                          {items.length} item{items.length === 1 ? '' : 's'}
                        </span>
                      </button>

                      {!isCollapsed && (
                        <div className="divide-y divide-[var(--border)]/70">
                          {items.map((it) => {
                            const auto = isAutoSavingItem(it.id);
                            const entry = getEntry(it.id);
                            const amount = auto ? autoSaving : entry.amount;

                            return (
                              <div
                                key={it.id}
                                className="px-4 py-2.5 grid grid-cols-[minmax(180px,1.2fr)_130px_1fr_auto] gap-3 items-center hover:bg-[var(--a-dim)]/20"
                              >
                                <div className="min-w-0">
                                  <div className="text-xs font-semibold text-[var(--text)] truncate">
                                    {it.name}
                                    {auto && (
                                      <span className="ml-1.5 text-[10.5px] font-medium text-[var(--muted)]">
                                        (Auto: Income − Liquid − Liabilities)
                                      </span>
                                    )}
                                  </div>
                                </div>

                                <div>
                                  {auto ? (
                                    <div
                                      className="inline-flex items-center justify-end w-[112px] h-8 px-2.5 rounded-lg bg-[var(--s2)] border border-[var(--border)] text-xs font-extrabold font-mono-num"
                                      style={{
                                        color:
                                          amount < 0 ? 'var(--fin-neg)' : 'var(--fin-pos)',
                                      }}
                                    >
                                      {formatCurrency(amount, { decimals: false })}
                                    </div>
                                  ) : (
                                    <MoneyCellInput
                                      value={amount}
                                      onCommit={(next) =>
                                        onUpdateAmount(selectedPeriod, it.id, next)
                                      }
                                    />
                                  )}
                                </div>

                                <div>
                                  {auto ? (
                                    <span className="text-[11px] text-[var(--muted)]">
                                      Auto-calculated residual savings
                                    </span>
                                  ) : (
                                    <RemarkCellInput
                                      value={entry.remark || ''}
                                      onCommit={(next) =>
                                        onUpdateRemark(selectedPeriod, it.id, next)
                                      }
                                    />
                                  )}
                                </div>

                                <div className="flex items-center gap-1 justify-end">
                                  {!auto && (
                                    <>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setSplitTarget({
                                            subId: sub.id,
                                            subName: sub.name,
                                            itemId: it.id,
                                            itemName: it.name,
                                            entry,
                                          })
                                        }
                                        title="Itemized split breakdown"
                                        className="w-8 h-8 rounded-lg border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--s2)] flex items-center justify-center text-[var(--muted)] hover:text-[var(--accent)] cursor-pointer"
                                      >
                                        <ListPlus className="w-3.5 h-3.5" />
                                      </button>
                                      {isMonth && selectedPeriod > 0 && (
                                        <button
                                          type="button"
                                          onClick={() => onCopyFromPrev(it.id)}
                                          title={`Copy from ${MONTHS_SHORT[selectedPeriod - 1]}`}
                                          className="w-8 h-8 rounded-lg border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--s2)] flex items-center justify-center text-[var(--muted)] hover:text-[var(--accent)] cursor-pointer"
                                        >
                                          <Copy className="w-3.5 h-3.5" />
                                        </button>
                                      )}
                                    </>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      {splitTarget && (
        <SplitBreakdownModal
          open={true}
          itemName={splitTarget.itemName}
          subcatName={splitTarget.subName}
          periodTitle={periodLabel(selectedPeriod, year)}
          initialEntry={splitTarget.entry}
          onClose={() => setSplitTarget(null)}
          onApply={(splits, remark) =>
            onApplySplits(selectedPeriod, splitTarget.itemId, splits, remark)
          }
        />
      )}
    </section>
  );
};
