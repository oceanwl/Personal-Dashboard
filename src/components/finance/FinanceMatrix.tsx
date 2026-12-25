import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, Search } from 'lucide-react';
import type { FinanceAnalytics, FinanceGroupId } from '../../types/finance';
import {
  FINANCE_GROUPS,
  formatCurrency,
  isAssetGroup,
  MONTHS_FULL,
  MONTHS_SHORT,
} from '../../utils/finance';

// Exact group display order matching the reference 12-Month Consolidated Matrix
const MATRIX_GROUP_ORDER: { id: FinanceGroupId; label: string }[] = [
  { id: 'liquid_assets', label: 'Liquid Asset' },
  { id: 'non_liquid_assets', label: 'Non-Liquid Asset' },
  { id: 'liabilities', label: 'Liabilities' },
  { id: 'income', label: 'Income' },
];

function fmtWhole(val: number, signed = false): string {
  return formatCurrency(Math.round(Number(val) || 0), { decimals: false, signed });
}

function fmtPct(val: number): string {
  return Number.isFinite(val) ? `${val.toFixed(1)}%` : '0.0%';
}

interface FinanceMatrixProps {
  year: number;
  analytics: FinanceAnalytics;
  isMobile: boolean;
  onSelectMonth: (monthIdx: number) => void;
  onJumpToPeriod?: (period: number) => void;
  onOpenEoyModal?: () => void;
}

export const FinanceMatrix: React.FC<FinanceMatrixProps> = ({
  year,
  analytics,
  isMobile,
  onSelectMonth,
  onJumpToPeriod,
  onOpenEoyModal,
}) => {
  const [search, setSearch] = useState('');
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const monthBtnRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const { groups, cutoffMonth, summaryMonth } = analytics;
  const liq = groups.liquid_assets;
  const nonLiq = groups.non_liquid_assets;
  const prevYearLabel = `From ${year - 1}`;
  const rangeLabel = cutoffMonth === 11 ? 'Jan–Dec' : `Jan–${MONTHS_SHORT[cutoffMonth]}`;
  const query = search.trim().toLowerCase();
  const activeMonth = Math.max(0, Math.min(11, summaryMonth));
  const activeMonthShort = MONTHS_SHORT[activeMonth];

  useEffect(() => {
    if (!isMobile) return;
    const btn = monthBtnRefs.current[activeMonth];
    if (btn && btn.parentElement && btn.parentElement.scrollWidth > btn.parentElement.clientWidth) {
      btn.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    }
  }, [activeMonth, isMobile]);

  const totalAccumulated = Math.max(0, liq.accumulated) + Math.max(0, nonLiq.accumulated);
  const totalOpening = liq.opening + nonLiq.opening;
  const totalYtd = liq.ytd + nonLiq.ytd;
  const totalEoyDiff = liq.adj + nonLiq.adj;

  const toggleSubcat = (id: string) => {
    setCollapsed((prev) => {
      const next = { ...prev };
      if (next[id]) delete next[id];
      else next[id] = true;
      return next;
    });
  };

  const renderCellAmount = (val: number) => {
    const rounded = Math.round(Number(val) || 0);
    if (rounded === 0) return <span className="text-[var(--light)]">—</span>;
    if (rounded < 0) {
      return (
        <span className="font-bold" style={{ color: 'var(--fin-neg)' }}>
          {fmtWhole(rounded)}
        </span>
      );
    }
    return <>{fmtWhole(rounded)}</>;
  };

  const renderTotalAmount = (val: number) => {
    const rounded = Math.round(Number(val) || 0);
    return (
      <span style={rounded < 0 ? { color: 'var(--fin-neg)' } : undefined}>
        {fmtWhole(rounded)}
      </span>
    );
  };

  const renderDiffAmount = (val: number) => {
    const rounded = Math.round(Number(val) || 0);
    if (rounded === 0) return <span className="text-[var(--light)]">—</span>;
    return (
      <span
        className="font-bold"
        style={{ color: rounded > 0 ? 'var(--fin-pos)' : 'var(--fin-neg)' }}
      >
        {fmtWhole(rounded, true)}
      </span>
    );
  };

  const renderGroupSection = (groupId: FinanceGroupId, label: string) => {
    const asset = isAssetGroup(groupId);
    const group = groups[groupId];
    const color = FINANCE_GROUPS[groupId]?.color || 'var(--accent)';

    const visibleSubcats = group.subcats
      .map((sc) => {
        const filteredItems = sc.items.filter((it) => {
          if (!query) return true;
          const remarks = [
            it.openingRemark,
            it.eoyRemark,
            ...it.monthly.map((m) => m.remark),
          ].join(' ');
          return `${sc.name} ${sc.entryLabel} ${it.name} ${remarks}`
            .toLowerCase()
            .includes(query);
        });
        return {
          sub: sc,
          isCollapsed: !query && Boolean(collapsed[sc.id]),
          filteredItems,
        };
      })
      .filter(({ filteredItems }) => !query || filteredItems.length > 0);

    if (visibleSubcats.length === 0) return null;

    const groupSharePct = asset
      ? totalAccumulated > 0
        ? (Math.max(0, group.accumulated) / totalAccumulated) * 100
        : 0
      : group.ytd > 0
        ? 100
        : 0;

    return (
      <div
        key={groupId}
        className="bg-[var(--surface)] border border-[var(--border)] rounded-xl overflow-hidden shadow-[var(--sh)]"
        style={{ borderTop: `3px solid ${color}` }}
      >
        <div
          className="px-3.5 py-2.5 border-b border-[var(--border)] flex items-center justify-between gap-2 font-display text-xs font-extrabold tracking-tight text-[var(--text)]"
          style={{
            background: `linear-gradient(90deg, color-mix(in srgb, ${color} 10%, var(--s3)) 0%, var(--s2) 70%)`,
          }}
        >
          <span className="inline-flex items-center gap-2">
            <span
              className="w-2.5 h-2.5 rounded-[3px] shrink-0"
              style={{ backgroundColor: color }}
            />
            {label}
          </span>
          {isMobile && (
            <span className="text-[11px] font-bold font-mono-num text-[var(--muted)]">
              {fmtWhole(asset ? group.accumulated : group.ytd)}
            </span>
          )}
        </div>

        {isMobile ? (
          <div className="w-full">
            <table className="w-full table-fixed border-collapse text-[11px] font-mono-num">
              <thead>
                <tr className="bg-[var(--s2)] text-[var(--muted)] text-[10.5px] font-semibold border-b border-[var(--border)]">
                  <th className="w-[37%] text-left py-2 pl-3 pr-1.5 font-sans">
                    Category &amp; Breakdown
                  </th>
                  <th className="w-[21%] text-right py-2 px-1.5 text-[var(--accent)] bg-[var(--a-dim)]/35 font-bold font-sans">
                    {activeMonthShort}
                  </th>
                  <th className="w-[21%] text-right py-2 px-1.5 font-sans">YTD</th>
                  <th className="w-[21%] text-right py-2 pl-1.5 pr-3 font-sans">Total</th>
                </tr>
              </thead>
              <tbody>
                {visibleSubcats.map(({ sub, isCollapsed, filteredItems }) => {
                  const pct = asset
                    ? totalAccumulated > 0
                      ? (Math.max(0, sub.accumulated) / totalAccumulated) * 100
                      : 0
                    : group.ytd > 0
                      ? (Math.max(0, sub.ytd) / group.ytd) * 100
                      : 0;
                  return (
                    <React.Fragment key={sub.id}>
                      <tr
                        className="bg-[var(--s2)] font-bold cursor-pointer select-none border-b border-[var(--border)] active:bg-[var(--s3)]"
                        onClick={() => toggleSubcat(sub.id)}
                      >
                        <td className="py-2.5 pl-2.5 pr-1.5 font-sans">
                          <div className="flex items-center gap-1 min-w-0">
                            <ChevronDown
                              className={`w-3.5 h-3.5 text-[var(--muted)] shrink-0 transition-transform ${
                                isCollapsed ? '-rotate-90' : ''
                              }`}
                            />
                            <span
                              className="w-2 h-2 rounded-[2.5px] shrink-0"
                              style={{ backgroundColor: sub.color }}
                            />
                            <span className="truncate text-[11.5px] text-[var(--text)]">
                              {sub.name}
                              {isCollapsed ? ` (${sub.items.length})` : ''}
                            </span>
                          </div>
                        </td>
                        <td className="text-right py-2.5 px-1.5 bg-[var(--a-dim)]/20">
                          {renderCellAmount(sub.monthlySeries[activeMonth] || 0)}
                        </td>
                        <td className="text-right py-2.5 px-1.5">
                          {renderCellAmount(sub.ytd)}
                        </td>
                        <td className="text-right py-2.5 pl-1.5 pr-3 leading-tight">
                          {renderTotalAmount(asset ? sub.accumulated : sub.ytd)}
                          <span className="block text-[9.5px] text-[var(--muted)] font-medium">
                            {fmtPct(pct)}
                          </span>
                        </td>
                      </tr>
                      {!isCollapsed &&
                        filteredItems.map((it) => (
                          <tr key={it.id} className="border-b border-[var(--border)]/70">
                            <td className="py-2 pl-6 pr-1.5 font-sans font-medium text-[var(--text)] break-words leading-snug">
                              {it.name}
                            </td>
                            <td className="text-right py-2 px-1.5 bg-[var(--a-dim)]/10">
                              {renderCellAmount(it.monthly[activeMonth]?.amount || 0)}
                            </td>
                            <td className="text-right py-2 px-1.5 font-medium">
                              {renderCellAmount(it.ytd)}
                            </td>
                            <td className="text-right py-2 pl-1.5 pr-3 font-semibold">
                              {renderTotalAmount(asset ? it.accumulated : it.ytd)}
                            </td>
                          </tr>
                        ))}
                    </React.Fragment>
                  );
                })}
                <tr className="bg-[var(--s2)] font-extrabold border-t-2 border-[var(--border)] text-[11.5px]">
                  <td className="py-2.5 pl-3 pr-1.5 font-sans truncate">{label} Total</td>
                  <td className="text-right py-2.5 px-1.5 bg-[var(--a-dim)]/25">
                    {renderCellAmount(group.monthlySeries[activeMonth] || 0)}
                  </td>
                  <td className="text-right py-2.5 px-1.5">
                    {renderTotalAmount(group.ytd)}
                  </td>
                  <td className="text-right py-2.5 pl-1.5 pr-3 leading-tight">
                    {renderTotalAmount(asset ? group.accumulated : group.ytd)}
                    <span className="block text-[9.5px] text-[var(--muted)] font-semibold">
                      {fmtPct(groupSharePct)}
                    </span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        ) : (
          <div className="w-full overflow-x-auto">
            <table className="w-full border-collapse text-[11.5px] font-mono-num min-w-[900px]">
              <thead>
                <tr className="bg-[var(--s2)] text-[var(--muted)] text-[10.5px] font-bold border-b border-[var(--border)]">
                  <th className="sticky left-0 z-10 bg-[var(--s2)] text-left py-2 pl-3 pr-2 border-r border-[var(--border)] min-w-[165px] max-w-[210px] font-sans">
                    Category &amp; Breakdown
                  </th>
                  <th
                    className={`text-right py-2 px-2 border-r border-dashed border-[var(--border)] font-sans ${
                      onJumpToPeriod ? 'cursor-pointer hover:text-[var(--accent)]' : ''
                    }`}
                    onClick={onJumpToPeriod ? () => onJumpToPeriod(-1) : undefined}
                    title={onJumpToPeriod ? `Click to edit ${prevYearLabel} balances` : undefined}
                  >
                    From
                    <br />
                    {year - 1}
                  </th>
                  {MONTHS_SHORT.map((m, idx) => (
                    <th
                      key={m}
                      className={`text-right py-2 px-1.5 font-sans ${
                        onJumpToPeriod ? 'cursor-pointer hover:text-[var(--accent)]' : ''
                      } ${idx > cutoffMonth ? 'opacity-50' : ''}`}
                      onClick={onJumpToPeriod ? () => onJumpToPeriod(idx) : undefined}
                      title={
                        onJumpToPeriod ? `Click to edit ${MONTHS_FULL[idx]} ${year}` : undefined
                      }
                    >
                      {m}
                    </th>
                  ))}
                  <th
                    className="text-right py-2 px-2 border-l border-dashed border-[var(--border)] font-bold font-sans"
                    title={`YTD Sum (${rangeLabel})`}
                  >
                    YTD
                  </th>
                  <th
                    className={`text-right py-2 px-2 font-sans ${
                      onJumpToPeriod ? 'cursor-pointer hover:text-[var(--accent)]' : ''
                    } ${cutoffMonth < 11 ? 'opacity-50' : ''}`}
                    onClick={onJumpToPeriod ? () => onJumpToPeriod(12) : undefined}
                    title={onJumpToPeriod ? 'Click to edit EOY Stocktake' : undefined}
                  >
                    EOY
                    <br />
                    Diff
                  </th>
                  <th className="text-right py-2 pl-2 pr-3 border-l border-[var(--border)] font-bold font-sans">
                    Total
                  </th>
                </tr>
              </thead>
              <tbody>
                {visibleSubcats.map(({ sub, isCollapsed, filteredItems }) => {
                  const pct = asset
                    ? totalAccumulated > 0
                      ? (Math.max(0, sub.accumulated) / totalAccumulated) * 100
                      : 0
                    : group.ytd > 0
                      ? (Math.max(0, sub.ytd) / group.ytd) * 100
                      : 0;
                  return (
                    <React.Fragment key={sub.id}>
                      <tr
                        className="bg-[var(--s2)] hover:bg-[var(--s3)] font-bold cursor-pointer select-none border-b border-[var(--border)]"
                        onClick={() => toggleSubcat(sub.id)}
                        title={`Click to ${isCollapsed ? 'expand' : 'collapse'} ${sub.name}`}
                      >
                        <td className="sticky left-0 z-10 bg-inherit py-2 pl-2.5 pr-2 border-r border-[var(--border)] font-sans">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <ChevronDown
                              className={`w-3.5 h-3.5 text-[var(--muted)] shrink-0 transition-transform ${
                                isCollapsed ? '-rotate-90' : ''
                              }`}
                            />
                            <span
                              className="w-2.5 h-2.5 rounded-[3px] shrink-0"
                              style={{ backgroundColor: sub.color }}
                            />
                            <span className="truncate">
                              {sub.name}
                              {isCollapsed ? ` (${sub.items.length})` : ''}
                            </span>
                          </div>
                        </td>
                        <td className="text-right py-2 px-2 border-r border-dashed border-[var(--border)]">
                          {asset ? (
                            fmtWhole(sub.opening)
                          ) : (
                            <span className="text-[var(--light)]">—</span>
                          )}
                        </td>
                        {sub.monthlySeries.map((val, mIdx) => (
                          <td
                            key={mIdx}
                            className={`text-right py-2 px-1.5 ${
                              mIdx > cutoffMonth ? 'opacity-50' : ''
                            }`}
                          >
                            {renderCellAmount(val)}
                          </td>
                        ))}
                        <td className="text-right py-2 px-2 border-l border-dashed border-[var(--border)] font-bold">
                          {renderCellAmount(sub.ytd)}
                        </td>
                        <td
                          className={`text-right py-2 px-2 ${
                            cutoffMonth < 11 ? 'opacity-50' : ''
                          }`}
                        >
                          {asset ? (
                            renderDiffAmount(sub.eoyDiff)
                          ) : (
                            <span className="text-[var(--light)]">—</span>
                          )}
                        </td>
                        <td className="text-right py-2 pl-2 pr-3 border-l border-[var(--border)] font-bold leading-tight">
                          {renderTotalAmount(asset ? sub.accumulated : sub.ytd)}
                          <span className="block text-[9.5px] text-[var(--muted)] font-semibold">
                            {fmtPct(pct)}
                          </span>
                        </td>
                      </tr>
                      {!isCollapsed &&
                        filteredItems.map((it) => (
                          <tr
                            key={it.id}
                            className="border-b border-[var(--border)] hover:bg-[var(--a-dim)]/25"
                          >
                            <td className="sticky left-0 z-10 bg-[var(--surface)] py-1.5 pl-7 pr-2 border-r border-[var(--border)] font-sans font-medium text-[var(--text)]">
                              {it.name}
                            </td>
                            <td
                              className={`text-right py-1.5 px-2 border-r border-dashed border-[var(--border)] ${
                                onJumpToPeriod && asset
                                  ? 'cursor-pointer hover:bg-[var(--a-dim)] hover:text-[var(--accent)]'
                                  : ''
                              }`}
                              onClick={
                                onJumpToPeriod && asset ? () => onJumpToPeriod(-1) : undefined
                              }
                            >
                              {asset ? (
                                renderCellAmount(it.opening)
                              ) : (
                                <span className="text-[var(--light)]">—</span>
                              )}
                            </td>
                            {MONTHS_SHORT.map((m, mIdx) => (
                              <td
                                key={m}
                                className={`text-right py-1.5 px-1.5 ${
                                  onJumpToPeriod
                                    ? 'cursor-pointer hover:bg-[var(--a-dim)] hover:text-[var(--accent)]'
                                    : ''
                                } ${mIdx > cutoffMonth ? 'opacity-50' : ''}`}
                                onClick={
                                  onJumpToPeriod ? () => onJumpToPeriod(mIdx) : undefined
                                }
                              >
                                {renderCellAmount(it.monthly[mIdx]?.amount || 0)}
                              </td>
                            ))}
                            <td className="text-right py-1.5 px-2 border-l border-dashed border-[var(--border)] font-semibold">
                              {renderCellAmount(it.ytd)}
                            </td>
                            <td
                              className={`text-right py-1.5 px-2 ${
                                onJumpToPeriod && asset
                                  ? 'cursor-pointer hover:bg-[var(--a-dim)]'
                                  : ''
                              } ${cutoffMonth < 11 ? 'opacity-50' : ''}`}
                              onClick={
                                onJumpToPeriod && asset ? () => onJumpToPeriod(12) : undefined
                              }
                            >
                              {asset ? (
                                renderDiffAmount(it.eoyDiff)
                              ) : (
                                <span className="text-[var(--light)]">—</span>
                              )}
                            </td>
                            <td className="text-right py-1.5 pl-2 pr-3 border-l border-[var(--border)] font-bold">
                              {renderTotalAmount(asset ? it.accumulated : it.ytd)}
                            </td>
                          </tr>
                        ))}
                    </React.Fragment>
                  );
                })}
                <tr className="bg-[var(--s2)] font-extrabold border-t-2 border-[var(--border)] text-xs">
                  <td className="sticky left-0 z-10 bg-[var(--s2)] py-2.5 pl-3 pr-2 border-r border-[var(--border)] font-sans">
                    {label} Total
                  </td>
                  <td className="text-right py-2.5 px-2 border-r border-dashed border-[var(--border)]">
                    {asset ? (
                      renderTotalAmount(group.opening)
                    ) : (
                      <span className="text-[var(--light)]">—</span>
                    )}
                  </td>
                  {group.monthlySeries.map((val, mIdx) => (
                    <td
                      key={mIdx}
                      className={`text-right py-2.5 px-1.5 ${
                        mIdx > cutoffMonth ? 'opacity-50' : ''
                      }`}
                    >
                      {renderCellAmount(val)}
                    </td>
                  ))}
                  <td className="text-right py-2.5 px-2 border-l border-dashed border-[var(--border)]">
                    {renderTotalAmount(group.ytd)}
                  </td>
                  <td
                    className={`text-right py-2.5 px-2 ${cutoffMonth < 11 ? 'opacity-50' : ''}`}
                  >
                    {asset ? (
                      renderDiffAmount(group.fullEoyDiff)
                    ) : (
                      <span className="text-[var(--light)]">—</span>
                    )}
                  </td>
                  <td className="text-right py-2.5 pl-2 pr-3 border-l border-[var(--border)] leading-tight">
                    {renderTotalAmount(asset ? group.accumulated : group.ytd)}
                    <span className="block text-[9.5px] text-[var(--muted)] font-semibold">
                      {fmtPct(groupSharePct)}
                    </span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </div>
    );
  };

  return (
    <section className="bg-[var(--surface)] border border-[var(--border)] rounded-[14px] shadow-[var(--sh)] overflow-hidden">
      <div className="px-4 py-3 border-b border-[var(--border)] flex flex-col md:flex-row md:flex-wrap md:items-center md:justify-between gap-2.5">
        <h2 className="font-display text-[15px] font-extrabold tracking-tight text-[var(--text)]">
          12-Month Consolidated Matrix
        </h2>
        <div className="flex items-center gap-2 w-full md:w-auto">
          <div className="relative flex items-center w-full md:w-auto md:min-w-[210px]">
            <Search className="w-3.5 h-3.5 text-[var(--light)] absolute left-2.5 pointer-events-none" />
            <input
              type="text"
              placeholder="Filter matrix items…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full bg-[var(--s2)] border border-[var(--border)] rounded-lg pl-8 pr-3 py-1.5 text-base md:text-xs text-[var(--text)] placeholder:text-[var(--light)] outline-none focus:border-[var(--accent)] focus:bg-[var(--surface)]"
            />
          </div>
          {!isMobile && onOpenEoyModal && (
            <button
              type="button"
              onClick={onOpenEoyModal}
              className="inline-flex items-center px-3 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--s2)] text-xs font-semibold text-[var(--text)] whitespace-nowrap min-h-[34px] cursor-pointer"
            >
              EOY Stocktake
            </button>
          )}
        </div>
      </div>

      {isMobile ? (
        <>
          <div className="px-3.5 py-3.5 border-b border-[var(--border)] bg-[var(--s2)]">
            <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-3.5 shadow-[var(--sh)]">
              <div className="flex items-baseline justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-[12px] font-medium text-[var(--muted)]">Overall Total</div>
                  <div className="text-[11px] text-[var(--light)] mt-0.5 font-mono-num">
                    {rangeLabel} · {year}
                  </div>
                </div>
                <div className="font-display text-[22px] font-extrabold tracking-tight font-mono-num text-[var(--accent)] shrink-0">
                  {fmtWhole(totalAccumulated)}
                </div>
              </div>
              <div
                className={`mt-3 pt-3 border-t border-[var(--border)]/70 grid ${
                  cutoffMonth === 11 ? 'grid-cols-3' : 'grid-cols-2'
                } divide-x divide-[var(--border)]/70`}
              >
                <div className="pr-2.5 text-center">
                  <div className="text-[11px] font-medium text-[var(--muted)] truncate">
                    {prevYearLabel}
                  </div>
                  <div className="text-[13px] font-bold font-mono-num text-[var(--text)] mt-0.5">
                    {fmtWhole(totalOpening)}
                  </div>
                </div>
                <div className="px-2.5 text-center">
                  <div className="text-[11px] font-medium text-[var(--muted)]">YTD</div>
                  <div
                    className="text-[13px] font-bold font-mono-num mt-0.5"
                    style={{ color: totalYtd < 0 ? 'var(--fin-neg)' : 'var(--text)' }}
                  >
                    {fmtWhole(totalYtd)}
                  </div>
                </div>
                {cutoffMonth === 11 && (
                  <div className="pl-2.5 text-center">
                    <div className="text-[11px] font-medium text-[var(--muted)]">EOY Diff</div>
                    <div
                      className="text-[13px] font-bold font-mono-num mt-0.5"
                      style={{
                        color:
                          totalEoyDiff > 0
                            ? 'var(--fin-pos)'
                            : totalEoyDiff < 0
                              ? 'var(--fin-neg)'
                              : 'var(--muted)',
                      }}
                    >
                      {fmtWhole(totalEoyDiff, true)}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          <div
            className="flex items-center gap-1.5 overflow-x-auto px-3.5 py-2.5 border-b border-[var(--border)] bg-[var(--surface)]"
            role="tablist"
            aria-label="Select month"
          >
            {MONTHS_SHORT.map((m, idx) => {
              const active = idx === activeMonth;
              return (
                <button
                  key={m}
                  ref={(el) => {
                    monthBtnRefs.current[idx] = el;
                  }}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => onSelectMonth(idx)}
                  className={`shrink-0 min-h-[36px] px-3.5 rounded-lg text-xs font-semibold transition whitespace-nowrap cursor-pointer ${
                    active
                      ? 'bg-[var(--accent)] text-white shadow-xs'
                      : idx > cutoffMonth
                        ? 'bg-[var(--s2)] text-[var(--muted)] border border-[var(--border)] opacity-60'
                        : 'bg-[var(--s2)] text-[var(--text)] border border-[var(--border)]'
                  }`}
                >
                  {m}
                </button>
              );
            })}
          </div>
        </>
      ) : (
        <div className="px-4 py-3.5 border-b border-[var(--border)] bg-[var(--s2)] flex flex-wrap items-center gap-2.5">
          <span className="font-display text-xs sm:text-sm font-extrabold text-[var(--text)] mr-1">
            Overall Total:
          </span>
          <div className="inline-flex flex-col items-center px-3.5 py-1.5 rounded-xl bg-[var(--surface)] border border-[var(--border)] min-w-[98px]">
            <span className="text-[10.5px] font-semibold text-[var(--muted)]">
              {prevYearLabel}
            </span>
            <span className="font-display text-sm sm:text-[15px] font-extrabold font-mono-num">
              {fmtWhole(totalOpening)}
            </span>
          </div>
          <span className="w-6 h-6 rounded-full bg-[var(--s3)] border border-[var(--border)] inline-flex items-center justify-center text-xs font-extrabold text-[var(--muted)]">
            +
          </span>
          <div className="inline-flex flex-col items-center px-3.5 py-1.5 rounded-xl bg-[var(--surface)] border border-[var(--border)] min-w-[98px]">
            <span className="text-[10.5px] font-semibold text-[var(--muted)]">YTD</span>
            <span className="font-display text-sm sm:text-[15px] font-extrabold font-mono-num">
              {fmtWhole(totalYtd)}
            </span>
          </div>
          {cutoffMonth === 11 && (
            <>
              <span className="w-6 h-6 rounded-full bg-[var(--s3)] border border-[var(--border)] inline-flex items-center justify-center text-xs font-extrabold text-[var(--muted)]">
                +
              </span>
              <div className="inline-flex flex-col items-center px-3.5 py-1.5 rounded-xl bg-[var(--surface)] border border-[var(--border)] min-w-[98px]">
                <span className="text-[10.5px] font-semibold text-[var(--muted)]">EOY Diff</span>
                <span
                  className="font-display text-sm sm:text-[15px] font-extrabold font-mono-num"
                  style={{
                    color:
                      totalEoyDiff > 0
                        ? 'var(--fin-pos)'
                        : totalEoyDiff < 0
                          ? 'var(--fin-neg)'
                          : 'var(--text)',
                  }}
                >
                  {fmtWhole(totalEoyDiff, true)}
                </span>
              </div>
            </>
          )}
          <span className="w-6 h-6 rounded-full bg-[var(--s3)] border border-[var(--border)] inline-flex items-center justify-center text-xs font-extrabold text-[var(--muted)]">
            =
          </span>
          <div
            className="inline-flex flex-col items-center px-4 py-1.5 rounded-xl border min-w-[114px]"
            style={{ backgroundColor: 'var(--a-dim)', borderColor: 'var(--a-ring)' }}
          >
            <span className="text-[10.5px] font-bold text-[var(--accent)]">Total</span>
            <span className="font-display text-base font-extrabold font-mono-num text-[var(--accent)]">
              {fmtWhole(totalAccumulated)}
            </span>
          </div>
        </div>
      )}

      <div className="p-3 sm:p-4 flex flex-col gap-4 bg-[var(--s2)]">
        {MATRIX_GROUP_ORDER.map((g) => renderGroupSection(g.id, g.label))}
      </div>
    </section>
  );
};
