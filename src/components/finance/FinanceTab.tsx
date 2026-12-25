import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  Download,
  MoreHorizontal,
  PenLine,
  RotateCcw,
  Settings2,
  Sparkles,
  Upload,
} from 'lucide-react';
import type {
  FinanceData,
  FinanceEntry,
  FinanceGroupId,
  FinanceSplitItem,
  FinanceSubcat,
} from '../../types/finance';
import {
  computeFinanceAnalytics,
  createEmptyYearData,
  createSample2026YearData,
  downloadFinanceCsv,
  FINANCE_GROUPS,
  formatCurrency,
  isAutoSavingItem,
  MONTHS_SHORT,
  round2,
  type CsvImportPreview,
} from '../../utils/finance';
import {
  FinanceBreakdownPopover,
  FinanceHollowPieChart,
  FinanceMonthlySankeyChart,
  type FinanceChartTarget,
  type FinancePieSlice,
} from './FinanceCharts';
import { FinanceEntryView } from './FinanceEntryView';
import { FinanceMatrix } from './FinanceMatrix';
import {
  cloneYearWithEntries,
  EoyStocktakeModal,
  FinanceCsvImportModal,
  ManageSchemaModal,
  OpeningBalancesModal,
} from './FinanceModals';

interface FinanceTabProps {
  data: FinanceData;
  isMobile: boolean;
  onUpdateData: (updater: (prev: FinanceData) => FinanceData) => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
  onConfirmAction: (cfg: {
    title: string;
    message: string;
    confirmLabel: string;
    destructive?: boolean;
    onConfirm: () => void;
  }) => void;
}

export const FinanceTab: React.FC<FinanceTabProps> = ({
  data,
  isMobile,
  onUpdateData,
  onNotify,
  onConfirmAction,
}) => {
  const [desktopMode, setDesktopMode] = useState<'overall' | 'entry'>('overall');
  const [entryPeriod, setEntryPeriod] = useState<number>(data.summaryMonth);
  const [chartTarget, setChartTarget] = useState<FinanceChartTarget | null>(null);
  const [openingModalOpen, setOpeningModalOpen] = useState(false);
  const [eoyModalOpen, setEoyModalOpen] = useState(false);
  const [schemaModal, setSchemaModal] = useState<{
    open: boolean;
    group: FinanceGroupId | null;
  }>({ open: false, group: null });
  const [csvModalOpen, setCsvModalOpen] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  const toolsRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!toolsOpen) return;
    const onDown = (e: MouseEvent) => {
      if (toolsRef.current && !toolsRef.current.contains(e.target as Node)) {
        setToolsOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [toolsOpen]);

  // Dismiss any pinned breakdown popover when switching years or modes
  useEffect(() => {
    setChartTarget(null);
  }, [data.selectedYear, desktopMode]);

  const analytics = useMemo(() => computeFinanceAnalytics(data), [data]);

  const yearOptions = useMemo(() => {
    const base = [
      2024,
      2025,
      2026,
      2027,
      2028,
      2029,
      2030,
      data.selectedYear - 1,
      data.selectedYear,
      data.selectedYear + 1,
      ...Object.keys(data.years).map(Number),
    ].filter((y) => Number.isInteger(y) && y >= 2000 && y <= 2100);
    return Array.from(new Set(base)).sort((a, b) => a - b);
  }, [data.selectedYear, data.years]);

  const ytdSlices: FinancePieSlice[] = useMemo(
    () => [
      {
        id: 'liquid_assets',
        name: FINANCE_GROUPS.liquid_assets.name,
        color: FINANCE_GROUPS.liquid_assets.color,
        value: Math.max(0, analytics.groups.liquid_assets.ytd),
      },
      {
        id: 'non_liquid_assets',
        name: FINANCE_GROUPS.non_liquid_assets.name,
        color: FINANCE_GROUPS.non_liquid_assets.color,
        value: Math.max(0, analytics.groups.non_liquid_assets.ytd),
      },
      {
        id: 'liabilities',
        name: FINANCE_GROUPS.liabilities.name,
        color: FINANCE_GROUPS.liabilities.color,
        value: Math.max(0, analytics.groups.liabilities.ytd),
      },
    ],
    [analytics]
  );

  const totalSlices: FinancePieSlice[] = useMemo(
    () => [
      {
        id: 'liquid_assets',
        name: FINANCE_GROUPS.liquid_assets.name,
        color: FINANCE_GROUPS.liquid_assets.color,
        value: Math.max(0, analytics.groups.liquid_assets.accumulated),
      },
      {
        id: 'non_liquid_assets',
        name: FINANCE_GROUPS.non_liquid_assets.name,
        color: FINANCE_GROUPS.non_liquid_assets.color,
        value: Math.max(0, analytics.groups.non_liquid_assets.accumulated),
      },
    ],
    [analytics]
  );

  const hoveredKey = chartTarget
    ? chartTarget.filterSubId
      ? `${chartTarget.chartMode}:${chartTarget.groupKey}:${chartTarget.filterSubId}`
      : `${chartTarget.chartMode}:${chartTarget.groupKey}`
    : null;

  const handleChartHover = (target: FinanceChartTarget) => {
    if (isMobile) return;
    if (typeof window !== 'undefined' && window.matchMedia('(hover: hover)').matches) {
      setChartTarget((prev) => (prev?.pinned ? prev : target));
    }
  };

  const handleChartMove = (x: number, y: number) => {
    setChartTarget((prev) => (prev && !prev.pinned ? { ...prev, x, y } : prev));
  };

  const handleChartLeave = () => {
    setChartTarget((prev) => (prev && !prev.pinned ? null : prev));
  };

  const handleChartTap = (target: FinanceChartTarget) => {
    setChartTarget(target);
  };

  const handleSelectYear = (year: number) => {
    onUpdateData((prev) => ({
      ...prev,
      selectedYear: year,
      years: prev.years[String(year)]
        ? prev.years
        : { ...prev.years, [String(year)]: createEmptyYearData() },
    }));
  };

  const handleSelectMonth = (monthIdx: number) => {
    onUpdateData((prev) => ({
      ...prev,
      summaryMonth: Math.max(0, Math.min(11, monthIdx)),
    }));
  };

  // ── Desktop-only mutations ─────────────────────────────────────────────────
  const handleSaveOpening = (drafts: Record<string, { amount: number; remark: string }>) => {
    const yearKey = String(data.selectedYear);
    onUpdateData((prev) => {
      const yr = cloneYearWithEntries(prev.years[yearKey] || createEmptyYearData());
      const entries: Record<string, FinanceEntry> = { ...yr.startStocktake.entries };
      for (const [id, val] of Object.entries(drafts)) {
        if (val.amount === 0 && !val.remark) {
          delete entries[id];
        } else {
          entries[id] = { amount: val.amount, remark: val.remark };
        }
      }
      yr.startStocktake = {
        lockedAt: new Date().toISOString().slice(0, 10),
        entries,
      };
      return {
        ...prev,
        isDemoData: false,
        years: { ...prev.years, [yearKey]: yr },
      };
    });
    onNotify(`Saved ${data.selectedYear - 1} carry-over balances`, 'success');
  };

  const handleSaveEoy = (
    drafts: Record<string, { hasActual: boolean; amount: number; remark: string }>
  ) => {
    const yearKey = String(data.selectedYear);
    onUpdateData((prev) => {
      const yr = cloneYearWithEntries(prev.years[yearKey] || createEmptyYearData());
      const entries: Record<string, FinanceEntry> = {};
      for (const [id, val] of Object.entries(drafts)) {
        if (val.hasActual || val.remark) {
          entries[id] = {
            hasActual: val.hasActual,
            amount: val.amount,
            remark: val.remark,
          };
        }
      }
      yr.endStocktake = {
        lockedAt: new Date().toISOString().slice(0, 10),
        entries,
        adjustments: {},
      };
      return {
        ...prev,
        isDemoData: false,
        years: { ...prev.years, [yearKey]: yr },
      };
    });
    onNotify(`Saved ${data.selectedYear} EOY Stocktake`, 'success');
  };

  const handleUpdateAmount = (period: number, itemId: string, amount: number) => {
    if (isAutoSavingItem(itemId)) return;
    const yearKey = String(data.selectedYear);
    onUpdateData((prev) => {
      const yr = cloneYearWithEntries(prev.years[yearKey] || createEmptyYearData());
      if (period === -1) {
        const curr = yr.startStocktake.entries[itemId] || { amount: 0, remark: '' };
        yr.startStocktake.entries[itemId] = { amount, remark: curr.remark || '' };
        yr.startStocktake.lockedAt = new Date().toISOString().slice(0, 10);
      } else if (period === 12) {
        const curr = yr.endStocktake.entries[itemId] || { amount: 0, remark: '' };
        yr.endStocktake.entries[itemId] = {
          hasActual: true,
          amount,
          remark: curr.remark || '',
        };
        yr.endStocktake.lockedAt = new Date().toISOString().slice(0, 10);
      } else {
        const mk = String(period);
        const slot = { ...(yr.months[mk] || {}) };
        const curr = slot[itemId] || { amount: 0, remark: '' };
        slot[itemId] = { amount, remark: curr.remark || '' };
        yr.months[mk] = slot;
      }
      return {
        ...prev,
        isDemoData: false,
        years: { ...prev.years, [yearKey]: yr },
      };
    });
  };

  const handleUpdateRemark = (period: number, itemId: string, remark: string) => {
    if (isAutoSavingItem(itemId)) return;
    const yearKey = String(data.selectedYear);
    onUpdateData((prev) => {
      const yr = cloneYearWithEntries(prev.years[yearKey] || createEmptyYearData());
      if (period === -1) {
        const curr = yr.startStocktake.entries[itemId] || { amount: 0, remark: '' };
        yr.startStocktake.entries[itemId] = { ...curr, remark };
      } else if (period === 12) {
        const curr = yr.endStocktake.entries[itemId] || { amount: 0, remark: '' };
        yr.endStocktake.entries[itemId] = { ...curr, remark };
      } else {
        const mk = String(period);
        const slot = { ...(yr.months[mk] || {}) };
        const curr = slot[itemId] || { amount: 0, remark: '' };
        slot[itemId] = { ...curr, remark };
        yr.months[mk] = slot;
      }
      return {
        ...prev,
        isDemoData: false,
        years: { ...prev.years, [yearKey]: yr },
      };
    });
  };

  const handleApplySplits = (
    period: number,
    itemId: string,
    splits: FinanceSplitItem[],
    remark: string
  ) => {
    const total = round2(splits.reduce((s, x) => s + x.amount, 0));
    const autoRemark =
      remark || splits.map((s) => (s.label ? `${s.label} (${formatCurrency(s.amount)})` : '')).filter(Boolean).join('; ');
    const yearKey = String(data.selectedYear);
    onUpdateData((prev) => {
      const yr = cloneYearWithEntries(prev.years[yearKey] || createEmptyYearData());
      const entry: FinanceEntry = {
        amount: total,
        remark: autoRemark,
        ...(splits.length > 0 ? { splits } : {}),
      };
      if (period === -1) {
        yr.startStocktake.entries[itemId] = entry;
      } else if (period === 12) {
        yr.endStocktake.entries[itemId] = { ...entry, hasActual: true };
      } else {
        const mk = String(period);
        const slot = { ...(yr.months[mk] || {}) };
        slot[itemId] = entry;
        yr.months[mk] = slot;
      }
      return {
        ...prev,
        isDemoData: false,
        years: { ...prev.years, [yearKey]: yr },
      };
    });
  };

  const handleCopyFromPrev = (itemId: string) => {
    if (entryPeriod <= 0 || entryPeriod > 11) return;
    const prevEntry = analytics.yrObj.months[String(entryPeriod - 1)]?.[itemId];
    if (!prevEntry) return;
    handleUpdateAmount(entryPeriod, itemId, prevEntry.amount || 0);
    if (prevEntry.remark) handleUpdateRemark(entryPeriod, itemId, prevEntry.remark);
    onNotify(`Copied from ${MONTHS_SHORT[entryPeriod - 1]}`, 'success');
  };

  const handleClearPeriod = (period: number) => {
    const label =
      period === -1
        ? `From ${data.selectedYear - 1}`
        : period === 12
          ? 'EOY Stocktake'
          : `${MONTHS_SHORT[period]} ${data.selectedYear}`;
    onConfirmAction({
      title: `Clear ${label}?`,
      message: `This resets all recorded amounts in ${label} to $0.`,
      confirmLabel: 'Clear Period',
      destructive: true,
      onConfirm: () => {
        const yearKey = String(data.selectedYear);
        onUpdateData((prev) => {
          const yr = cloneYearWithEntries(prev.years[yearKey] || createEmptyYearData());
          if (period === -1) yr.startStocktake = { lockedAt: null, entries: {} };
          else if (period === 12)
            yr.endStocktake = { lockedAt: null, entries: {}, adjustments: {} };
          else yr.months[String(period)] = {};
          return { ...prev, years: { ...prev.years, [yearKey]: yr } };
        });
        onNotify(`Cleared ${label}`, 'success');
      },
    });
  };

  const handleRollToNextYear = () => {
    const nextYear = data.selectedYear + 1;
    onConfirmAction({
      title: `Roll Closing Balances to ${nextYear}?`,
      message: `This carries over ${data.selectedYear}'s closing Liquid and Non-Liquid Asset balances into ${nextYear}'s "From ${data.selectedYear}" opening balances.`,
      confirmLabel: `Roll to ${nextYear}`,
      onConfirm: () => {
        onUpdateData((prev) => {
          const nextKey = String(nextYear);
          const nextYr = cloneYearWithEntries(prev.years[nextKey] || createEmptyYearData());
          const entries: Record<string, FinanceEntry> = { ...nextYr.startStocktake.entries };
          for (const gid of ['liquid_assets', 'non_liquid_assets'] as FinanceGroupId[]) {
            for (const sc of analytics.groups[gid].subcats) {
              for (const it of sc.items) {
                if (isAutoSavingItem(it.id)) continue;
                if (it.closing !== 0) {
                  entries[it.id] = {
                    amount: round2(it.closing),
                    remark: `Carried over from ${prev.selectedYear} closing`,
                  };
                }
              }
            }
          }
          nextYr.startStocktake = {
            lockedAt: new Date().toISOString().slice(0, 10),
            entries,
          };
          return {
            ...prev,
            selectedYear: nextYear,
            isDemoData: false,
            years: { ...prev.years, [nextKey]: nextYr },
          };
        });
        onNotify(`Rolled closing balances to ${nextYear}`, 'success');
      },
    });
  };

  const handleStartFreshYear = () => {
    onConfirmAction({
      title: `Start Fresh (${data.selectedYear})?`,
      message: `This clears all sample/recorded balances and entries in ${data.selectedYear} to $0.`,
      confirmLabel: 'Start Fresh ($0)',
      destructive: true,
      onConfirm: () => {
        const yearKey = String(data.selectedYear);
        onUpdateData((prev) => ({
          ...prev,
          isDemoData: false,
          years: { ...prev.years, [yearKey]: createEmptyYearData() },
        }));
        onNotify(`Cleared ${data.selectedYear} to $0`, 'success');
      },
    });
  };

  const handleLoadSample = () => {
    onConfirmAction({
      title: 'Load 2026 Sample Data?',
      message: 'This replaces the 2026 year entries with the demo dataset.',
      confirmLabel: 'Load Sample',
      onConfirm: () => {
        onUpdateData((prev) => ({
          ...prev,
          selectedYear: 2026,
          isDemoData: true,
          years: { ...prev.years, '2026': createSample2026YearData() },
        }));
        onNotify('Loaded 2026 sample finance data', 'success');
      },
    });
  };

  const handleApplyCsvImport = (
    preview: CsvImportPreview,
    writeMode: 'merge' | 'replace'
  ) => {
    onUpdateData((prev) => preview.apply(prev, prev.selectedYear, writeMode));
    onNotify(
      `Imported ${preview.updatedCells} value(s) into ${data.selectedYear}`,
      'success'
    );
  };

  // ── Shared 3-Chart Summary Panel ───────────────────────────────────────────
  const summarySection = (
    <section
      className={`bg-[var(--surface)] border border-[var(--border)] rounded-[14px] shadow-[var(--sh)] flex flex-col overflow-hidden ${
        !isMobile ? 'lg:h-[calc(100vh-146px)] lg:min-h-[500px]' : ''
      }`}
    >
      <div className="px-3.5 py-2.5 bg-[var(--surface)] border-b border-[var(--border)] flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2.5">
          <h1 className="font-display text-[15px] font-extrabold tracking-tight text-[var(--text)]">
            Summary
          </h1>
          {isMobile && (
            <select
              value={data.selectedYear}
              onChange={(e) => handleSelectYear(parseInt(e.target.value, 10))}
              className="fin-select font-bold text-xs py-1 pl-2.5 pr-6 min-h-[32px]"
              aria-label="Select Year"
            >
              {yearOptions.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          )}
        </div>

        {!isMobile && (
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={() => setOpeningModalOpen(true)}
              className="px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--s2)] text-xs font-semibold text-[var(--text)] whitespace-nowrap cursor-pointer"
            >
              Edit {data.selectedYear - 1}
            </button>
            <button
              type="button"
              onClick={handleRollToNextYear}
              className="px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--s2)] text-xs font-semibold text-[var(--text)] whitespace-nowrap cursor-pointer"
            >
              Roll to {data.selectedYear + 1} →
            </button>
            <button
              type="button"
              onClick={() => setSchemaModal({ open: true, group: null })}
              className="w-8 h-8 rounded-lg border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--s2)] flex items-center justify-center text-[var(--muted)] hover:text-[var(--accent)] cursor-pointer"
              title="Manage Category & Breakdown"
              aria-label="Manage Category & Breakdown"
            >
              <Settings2 className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      <div className="flex-1 min-h-0 p-2.5 sm:p-3 bg-[var(--s2)]">
        <div
          className={`h-full grid grid-cols-1 gap-3 ${
            isMobile ? '' : 'lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] lg:grid-rows-2'
          }`}
        >
          {/* Chart 1: Monthly Sankey Flow Diagram */}
          <div
            className={`bg-[var(--surface)] border border-[var(--border)] rounded-xl p-3 flex flex-col shadow-[var(--sh)] ${
              isMobile ? 'min-h-[270px]' : 'lg:row-span-2 min-h-[280px] lg:min-h-0'
            }`}
          >
            <div className="flex items-center justify-between gap-2 mb-1 shrink-0">
              <div className="flex items-center gap-2">
                <span className="font-display text-sm font-extrabold text-[var(--text)]">
                  Monthly
                </span>
                <select
                  value={analytics.summaryMonth}
                  onChange={(e) => handleSelectMonth(parseInt(e.target.value, 10))}
                  className="fin-select text-xs font-bold py-1 pl-2.5 pr-7"
                  aria-label="Select Month"
                >
                  {MONTHS_SHORT.map((m, idx) => (
                    <option key={m} value={idx}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>
              <span className="text-[11px] text-[var(--muted)]">Sankey Flow</span>
            </div>
            <div className="flex-1 min-h-0 relative">
              <FinanceMonthlySankeyChart
                analytics={analytics}
                hoveredKey={hoveredKey}
                onHover={handleChartHover}
                onMove={handleChartMove}
                onLeave={handleChartLeave}
                onTap={handleChartTap}
              />
            </div>
          </div>

          {/* Chart 2: YTD Hollow Pie Diagram */}
          <div
            className={`bg-[var(--surface)] border border-[var(--border)] rounded-xl p-3 flex flex-col shadow-[var(--sh)] ${
              isMobile ? 'min-h-[230px]' : 'min-h-[220px] lg:min-h-0'
            }`}
          >
            <div className="flex items-center justify-between gap-2 mb-1 shrink-0">
              <span className="font-display text-sm font-extrabold text-[var(--text)]">YTD</span>
              <span className="text-[11px] text-[var(--muted)]">Jan – Dec</span>
            </div>
            <div className="flex-1 min-h-0 relative flex items-center justify-center">
              <FinanceHollowPieChart
                slices={ytdSlices}
                chartMode="ytd"
                hoveredKey={hoveredKey}
                onHover={handleChartHover}
                onMove={handleChartMove}
                onLeave={handleChartLeave}
                onTap={handleChartTap}
              />
            </div>
          </div>

          {/* Chart 3: Total Asset Hollow Pie Diagram */}
          <div
            className={`bg-[var(--surface)] border border-[var(--border)] rounded-xl p-3 flex flex-col shadow-[var(--sh)] ${
              isMobile ? 'min-h-[230px]' : 'min-h-[220px] lg:min-h-0'
            }`}
          >
            <div className="flex items-center justify-between gap-2 mb-1 shrink-0">
              <span className="font-display text-sm font-extrabold text-[var(--text)]">
                Total
              </span>
              <span className="text-[11px] text-[var(--muted)]">Net Assets</span>
            </div>
            <div className="flex-1 min-h-0 relative flex items-center justify-center">
              <FinanceHollowPieChart
                slices={totalSlices}
                chartMode="total"
                hoveredKey={hoveredKey}
                onHover={handleChartHover}
                onMove={handleChartMove}
                onLeave={handleChartLeave}
                onTap={handleChartTap}
              />
            </div>
          </div>
        </div>
      </div>
    </section>
  );

  // ── STRICT READ-ONLY MOBILE OVERVIEW ───────────────────────────────────────
  if (isMobile) {
    return (
      <div className="flex flex-col gap-3 pb-4">
        {summarySection}
        <FinanceMatrix
          year={data.selectedYear}
          analytics={analytics}
          isMobile={true}
          onSelectMonth={handleSelectMonth}
        />
        <FinanceBreakdownPopover
          target={chartTarget}
          analytics={analytics}
          onClose={() => setChartTarget(null)}
        />
      </div>
    );
  }

  // ── FULL DESKTOP DASHBOARD ─────────────────────────────────────────────────
  return (
    <div className="flex flex-col gap-3 pb-8">
      {/* Desktop Controls Bar */}
      <div className="bg-[var(--surface)] border border-[var(--border)] rounded-[14px] px-3.5 py-2 shadow-[var(--sh)] flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5">
          <div
            className="inline-flex items-center bg-[var(--s2)] border border-[var(--border)] rounded-[10px] p-0.5 gap-0.5"
            role="tablist"
            aria-label="Dashboard Mode"
          >
            <button
              type="button"
              role="tab"
              aria-selected={desktopMode === 'overall'}
              onClick={() => setDesktopMode('overall')}
              className={`px-3.5 py-1.5 rounded-[8px] text-xs font-semibold inline-flex items-center gap-1.5 transition whitespace-nowrap cursor-pointer ${
                desktopMode === 'overall'
                  ? 'bg-[var(--surface)] text-[var(--accent)] font-bold shadow-xs'
                  : 'text-[var(--muted)] hover:text-[var(--text)]'
              }`}
            >
              <BarChart3 className="w-3.5 h-3.5" />
              Overall Mode
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={desktopMode === 'entry'}
              onClick={() => setDesktopMode('entry')}
              className={`px-3.5 py-1.5 rounded-[8px] text-xs font-semibold inline-flex items-center gap-1.5 transition whitespace-nowrap cursor-pointer ${
                desktopMode === 'entry'
                  ? 'bg-[var(--surface)] text-[var(--accent)] font-bold shadow-xs'
                  : 'text-[var(--muted)] hover:text-[var(--text)]'
              }`}
            >
              <PenLine className="w-3.5 h-3.5" />
              Entry Mode
            </button>
          </div>

          <select
            value={data.selectedYear}
            onChange={(e) => handleSelectYear(parseInt(e.target.value, 10))}
            className="fin-select font-bold text-xs py-1.5 pl-3 pr-7"
            aria-label="Select Year"
          >
            {yearOptions.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSchemaModal({ open: true, group: null })}
            className="px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--s2)] text-xs font-semibold text-[var(--text)] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Settings2 className="w-3.5 h-3.5" />
            Sub-Items
          </button>
          <button
            type="button"
            onClick={() => {
              downloadFinanceCsv(data);
              onNotify(`Exported ${data.selectedYear} CSV`, 'success');
            }}
            className="px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--s2)] text-xs font-semibold text-[var(--text)] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={() => setCsvModalOpen(true)}
            className="px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--s2)] text-xs font-semibold text-[var(--text)] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            Import CSV
          </button>

          <div className="relative" ref={toolsRef}>
            <button
              type="button"
              onClick={() => setToolsOpen((v) => !v)}
              className="w-8 h-8 rounded-lg border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--s2)] flex items-center justify-center text-[var(--muted)] hover:text-[var(--text)] cursor-pointer"
              aria-label="More finance actions"
            >
              <MoreHorizontal className="w-4 h-4" />
            </button>
            {toolsOpen && (
              <div className="absolute right-0 mt-1.5 w-52 bg-[var(--surface)] border border-[var(--border)] rounded-xl shadow-[var(--sh-lg)] py-1.5 z-50">
                <button
                  type="button"
                  onClick={() => {
                    setToolsOpen(false);
                    setEoyModalOpen(true);
                  }}
                  className="w-full px-3.5 py-2 text-left text-xs font-semibold text-[var(--text)] hover:bg-[var(--s2)] cursor-pointer"
                >
                  EOY Stocktake ({data.selectedYear})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setToolsOpen(false);
                    handleRollToNextYear();
                  }}
                  className="w-full px-3.5 py-2 text-left text-xs font-semibold text-[var(--text)] hover:bg-[var(--s2)] cursor-pointer"
                >
                  Roll Closing to {data.selectedYear + 1}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setToolsOpen(false);
                    handleLoadSample();
                  }}
                  className="w-full px-3.5 py-2 text-left text-xs font-semibold text-[var(--text)] hover:bg-[var(--s2)] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[var(--accent)]" />
                  Load Demo Sample Data
                </button>
                <div className="my-1 border-t border-[var(--border)]" />
                <button
                  type="button"
                  onClick={() => {
                    setToolsOpen(false);
                    handleStartFreshYear();
                  }}
                  className="w-full px-3.5 py-2 text-left text-xs font-semibold text-[var(--crit)] hover:bg-[var(--tag-crit-bg)] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Start Fresh ($0)
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Demo Data Notice */}
      {data.isDemoData && (
        <div
          className="rounded-xl px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs border"
          style={{ backgroundColor: 'var(--a-dim)', borderColor: 'var(--a-ring)' }}
        >
          <span className="text-[var(--text)]">
            <strong>Sample {data.selectedYear} data loaded</strong> — click{' '}
            <strong>Start Fresh ($0)</strong> when ready to enter your own numbers.
          </span>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleStartFreshYear}
              className="px-2.5 py-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs font-semibold text-[var(--text)] cursor-pointer"
            >
              Start Fresh ($0)
            </button>
            <button
              type="button"
              onClick={() => onUpdateData((prev) => ({ ...prev, isDemoData: false }))}
              className="px-2 py-1 text-xs font-semibold text-[var(--muted)] hover:text-[var(--text)] cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {desktopMode === 'overall' ? (
        <>
          {summarySection}
          <FinanceMatrix
            year={data.selectedYear}
            analytics={analytics}
            isMobile={false}
            onSelectMonth={handleSelectMonth}
            onJumpToPeriod={(period) => {
              setEntryPeriod(period);
              setDesktopMode('entry');
            }}
            onOpenEoyModal={() => setEoyModalOpen(true)}
          />
        </>
      ) : (
        <FinanceEntryView
          data={data}
          analytics={analytics}
          selectedPeriod={entryPeriod}
          onSelectPeriod={setEntryPeriod}
          onUpdateAmount={handleUpdateAmount}
          onUpdateRemark={handleUpdateRemark}
          onApplySplits={handleApplySplits}
          onCopyFromPrev={handleCopyFromPrev}
          onClearPeriod={handleClearPeriod}
          onOpenManageCategories={(group) => setSchemaModal({ open: true, group })}
        />
      )}

      <FinanceBreakdownPopover
        target={chartTarget}
        analytics={analytics}
        onClose={() => setChartTarget(null)}
      />

      <OpeningBalancesModal
        open={openingModalOpen}
        year={data.selectedYear}
        analytics={analytics}
        onClose={() => setOpeningModalOpen(false)}
        onSave={handleSaveOpening}
      />

      <EoyStocktakeModal
        open={eoyModalOpen}
        year={data.selectedYear}
        analytics={analytics}
        onClose={() => setEoyModalOpen(false)}
        onSave={handleSaveEoy}
      />

      <ManageSchemaModal
        open={schemaModal.open}
        schema={data.schema}
        initialGroup={schemaModal.group}
        onClose={() => setSchemaModal({ open: false, group: null })}
        onUpdateSchema={(next) =>
          onUpdateData((prev) => ({ ...prev, schema: next, schemaVersion: 2 }))
        }
        onNotify={onNotify}
      />

      <FinanceCsvImportModal
        open={csvModalOpen}
        data={data}
        onClose={() => setCsvModalOpen(false)}
        onApplyImport={handleApplyCsvImport}
      />
    </div>
  );
};
