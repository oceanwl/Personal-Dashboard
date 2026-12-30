import React, { useMemo, useState } from 'react';
import type { ExpenseCategory, MonthExpenseSummary } from '../../types/expense';
import { formatSgd, formatSgdCompact } from '../../utils/expense';

interface ExpenseDonutChartProps {
  summary: MonthExpenseSummary;
  headerSlot?: React.ReactNode;
}

interface ArcSlice {
  category: ExpenseCategory;
  amount: number;
  percent: number;
  color: string;
  count: number;
  path: string;
}

const OUTER_R = 112;
const INNER_R = 72;

function describeDonutArc(
  startAngle: number,
  endAngle: number,
  outerR: number,
  innerR: number
): string {
  const sweep = endAngle - startAngle;
  // Clamp full circle slightly so SVG arc command renders cleanly
  if (sweep >= Math.PI * 2 - 0.0005) {
    const mid = startAngle + Math.PI;
    return [
      `M ${outerR * Math.cos(startAngle)} ${outerR * Math.sin(startAngle)}`,
      `A ${outerR} ${outerR} 0 1 1 ${outerR * Math.cos(mid)} ${outerR * Math.sin(mid)}`,
      `A ${outerR} ${outerR} 0 1 1 ${outerR * Math.cos(startAngle)} ${outerR * Math.sin(startAngle)}`,
      `M ${innerR * Math.cos(startAngle)} ${innerR * Math.sin(startAngle)}`,
      `A ${innerR} ${innerR} 0 1 0 ${innerR * Math.cos(mid)} ${innerR * Math.sin(mid)}`,
      `A ${innerR} ${innerR} 0 1 0 ${innerR * Math.cos(startAngle)} ${innerR * Math.sin(startAngle)}`,
      'Z',
    ].join(' ');
  }

  const largeArc = sweep > Math.PI ? 1 : 0;
  const x1 = outerR * Math.cos(startAngle);
  const y1 = outerR * Math.sin(startAngle);
  const x2 = outerR * Math.cos(endAngle);
  const y2 = outerR * Math.sin(endAngle);

  const x3 = innerR * Math.cos(endAngle);
  const y3 = innerR * Math.sin(endAngle);
  const x4 = innerR * Math.cos(startAngle);
  const y4 = innerR * Math.sin(startAngle);

  return [
    `M ${x1.toFixed(3)} ${y1.toFixed(3)}`,
    `A ${outerR} ${outerR} 0 ${largeArc} 1 ${x2.toFixed(3)} ${y2.toFixed(3)}`,
    `L ${x3.toFixed(3)} ${y3.toFixed(3)}`,
    `A ${innerR} ${innerR} 0 ${largeArc} 0 ${x4.toFixed(3)} ${y4.toFixed(3)}`,
    'Z',
  ].join(' ');
}

export const ExpenseDonutChart: React.FC<ExpenseDonutChartProps> = ({ summary, headerSlot }) => {
  const [activeCategory, setActiveCategory] = useState<ExpenseCategory | null>(null);

  const arcs = useMemo<ArcSlice[]>(() => {
    if (summary.spending <= 0 || summary.categorySlices.length === 0) return [];
    const gap = summary.categorySlices.length > 1 ? 0.022 : 0;
    let cursor = -Math.PI / 2;
    return summary.categorySlices.map((slice) => {
      const fraction = slice.amount / summary.spending;
      const rawSweep = fraction * Math.PI * 2;
      const effectiveGap = rawSweep > gap * 2 ? gap : 0;
      const start = cursor + effectiveGap / 2;
      const end = cursor + rawSweep - effectiveGap / 2;
      cursor += rawSweep;
      return {
        ...slice,
        path: describeDonutArc(start, Math.max(start + 0.004, end), OUTER_R, INNER_R),
      };
    });
  }, [summary.spending, summary.categorySlices]);

  const activeSlice = useMemo(
    () => (activeCategory ? arcs.find((a) => a.category === activeCategory) || null : null),
    [activeCategory, arcs]
  );

  const isSurplusNet = summary.net < 0;
  const netLabel = isSurplusNet ? 'Net Surplus' : 'Net Total';
  const netDisplay = isSurplusNet ? formatSgd(Math.abs(summary.net)) : formatSgd(summary.net);
  const compactNet = isSurplusNet
    ? formatSgdCompact(Math.abs(summary.net))
    : formatSgdCompact(summary.net);

  const centerText = activeSlice ? formatSgd(activeSlice.amount) : netDisplay;
  const centerSubLabel = activeSlice
    ? `${activeSlice.category} · ${activeSlice.percent.toFixed(1)}%`
    : netLabel;
  const centerFontSize = centerText.length >= 12 ? 18 : centerText.length >= 10 ? 21 : 24;

  return (
    <div className="bg-[var(--surface)] border border-[var(--border)] rounded-[14px] shadow-[var(--sh)] overflow-hidden">
      {/* Main Chart + Category Breakdown */}
      <div className="p-5 sm:p-6 flex flex-col md:flex-row items-center gap-6 md:gap-8">
        {/* Hollowed Pie Chart (Donut) with integrated month selector directly above */}
        <div className="flex flex-col items-center gap-3 shrink-0">
          {headerSlot && (
            <div className="w-full flex items-center justify-center">
              {headerSlot}
            </div>
          )}
          <div className="relative w-[240px] h-[240px] sm:w-[260px] sm:h-[260px] shrink-0 flex items-center justify-center">
          <svg
            viewBox="-132 -132 264 264"
            className="w-full h-full exp-donut-svg"
            role="img"
            aria-label={`Monthly spending breakdown. ${netLabel} is ${compactNet}.`}
            onMouseLeave={() => setActiveCategory(null)}
          >
            {/* Track ring */}
            <circle
              cx={0}
              cy={0}
              r={(OUTER_R + INNER_R) / 2}
              fill="none"
              stroke="var(--s3)"
              strokeWidth={OUTER_R - INNER_R}
            />

            {arcs.map((arc) => {
              const isActive = activeCategory === arc.category;
              return (
                <path
                  key={arc.category}
                  d={arc.path}
                  fill={arc.color}
                  className={`exp-donut-slice ${isActive ? 'is-active' : ''}`}
                  onMouseEnter={() => setActiveCategory(arc.category)}
                  onClick={() =>
                    setActiveCategory((cur) => (cur === arc.category ? null : arc.category))
                  }
                >
                  <title>
                    {arc.category}: {formatSgd(arc.amount)} ({arc.percent.toFixed(1)}%)
                  </title>
                </path>
              );
            })}

            {/* Center Net Amount Readout */}
            <text
              x={0}
              y={-18}
              textAnchor="middle"
              dominantBaseline="central"
              className="pointer-events-none"
              style={{
                fill: activeSlice
                  ? activeSlice.color
                  : isSurplusNet
                    ? 'var(--exp-pos)'
                    : 'var(--muted)',
                fontSize: 11,
                fontWeight: 700,
                letterSpacing: '0.04em',
              }}
            >
              {centerSubLabel.length > 22
                ? `${centerSubLabel.slice(0, 20)}…`
                : centerSubLabel}
            </text>
            <text
              x={0}
              y={8}
              className="exp-donut-center-total"
              style={{
                fontSize: centerFontSize,
                fill: !activeSlice && isSurplusNet ? 'var(--exp-pos)' : 'var(--text)',
              }}
            >
              {centerText}
            </text>
            <text
              x={0}
              y={30}
              textAnchor="middle"
              dominantBaseline="central"
              className="pointer-events-none"
              style={{
                fill: 'var(--light)',
                fontSize: 10.5,
                fontWeight: 600,
              }}
            >
              {activeSlice
                ? `${activeSlice.count} entr${activeSlice.count === 1 ? 'y' : 'ies'}`
                : 'Spending − Income'}
            </text>
          </svg>
          </div>
        </div>

        {/* Category Breakdown List (Amount & %) */}
        <div className="flex-1 w-full min-w-0">
          <div className="flex items-center justify-between mb-3 pb-2 border-b border-[var(--border)]">
            <h2 className="font-display text-xs font-extrabold uppercase tracking-[0.06em] text-[var(--muted)]">
              Spending Breakdown
            </h2>
            <span className="font-mono-num text-xs font-semibold text-[var(--text)]">
              {formatSgd(summary.spending)}
            </span>
          </div>

          {summary.categorySlices.length === 0 ? (
            <div className="py-8 text-center text-xs text-[var(--muted)] leading-relaxed">
              {summary.income > 0
                ? 'No spending recorded this month — only income/offset entries.'
                : 'No spending entries yet for this month. Add your first expense below.'}
            </div>
          ) : (
            <div className="flex flex-col gap-1.5">
              {summary.categorySlices.map((slice) => {
                const isActive = activeCategory === slice.category;
                return (
                  <button
                    key={slice.category}
                    type="button"
                    onMouseEnter={() => setActiveCategory(slice.category)}
                    onMouseLeave={() => setActiveCategory(null)}
                    onClick={() =>
                      setActiveCategory((cur) =>
                        cur === slice.category ? null : slice.category
                      )
                    }
                    className={`w-full text-left px-2.5 py-2 rounded-lg transition-colors cursor-pointer ${
                      isActive ? 'bg-[var(--s2)]' : 'hover:bg-[var(--s2)]/70'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[12.5px]">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-sm shrink-0"
                          style={{ backgroundColor: slice.color }}
                        />
                        <span className="font-semibold text-[var(--text)] truncate">
                          {slice.category}
                        </span>
                        <span className="text-[11px] text-[var(--light)] shrink-0">
                          {slice.count}
                        </span>
                      </div>
                      <div className="flex items-center gap-2.5 shrink-0 font-mono-num">
                        <span className="font-semibold text-[var(--text)]">
                          {formatSgd(slice.amount)}
                        </span>
                        <span className="text-[11.5px] font-medium text-[var(--muted)] w-[46px] text-right">
                          {slice.percent.toFixed(1)}%
                        </span>
                      </div>
                    </div>
                    <div className="mt-1.5 h-1 rounded-full bg-[var(--s3)] overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all duration-300"
                        style={{
                          width: `${Math.min(100, Math.max(2, slice.percent))}%`,
                          backgroundColor: slice.color,
                        }}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          )}
          {/* Surplus Offset below Spending Breakdown */}
          <div className="mt-2 pt-2.5 border-t border-[var(--border)] flex items-center justify-between gap-2 px-2.5">
            <span className="text-[12.5px] font-semibold text-[var(--muted)]">
              Surplus Offset
            </span>
            <span
              className="font-mono-num text-[13px] font-bold"
              style={{ color: summary.income > 0 ? 'var(--exp-pos)' : 'var(--muted)' }}
            >
              {summary.income > 0 ? `+${formatSgd(summary.income)}` : formatSgd(0)}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
