import React, { useEffect, useId, useRef, useState } from 'react';
import { X } from 'lucide-react';
import type { FinanceAnalytics, FinanceGroupId } from '../../types/finance';
import {
  FINANCE_GROUPS,
  formatCurrency,
  MONTHS_FULL,
  MONTHS_SHORT,
} from '../../utils/finance';

export type FinanceChartMode = 'monthly' | 'ytd' | 'total';

export interface FinanceChartTarget {
  chartMode: FinanceChartMode;
  groupKey: FinanceGroupId;
  filterSubId?: string;
  x: number;
  y: number;
  pinned?: boolean;
}

export interface FinancePieSlice {
  id: FinanceGroupId;
  name: string;
  color: string;
  value: number;
}

function formatPct(val: number): string {
  return Number.isFinite(val) ? `${val.toFixed(1)}%` : '0.0%';
}

function estimateTextWidth(text: string, fontSize: number): number {
  let w = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === ' ') w += fontSize * 0.27;
    else if ("ilI1|.,:;'!".includes(ch)) w += fontSize * 0.3;
    else if ('fjrt()[]-'.includes(ch)) w += fontSize * 0.39;
    else if ('mwMW@%&'.includes(ch)) w += fontSize * 0.84;
    else w += ch >= 'A' && ch <= 'Z' ? fontSize * 0.67 : fontSize * 0.56;
  }
  return w;
}

function breakLongWord(word: string, maxWidth: number, fontSize: number): string[] {
  const parts: string[] = [];
  let rest = word;
  const hyphenW = estimateTextWidth('-', fontSize);
  while (rest.length > 0) {
    if (estimateTextWidth(rest, fontSize) <= maxWidth) {
      parts.push(rest);
      break;
    }
    let idx = 1;
    while (idx < rest.length && estimateTextWidth(rest.slice(0, idx + 1), fontSize) + hyphenW <= maxWidth) {
      idx++;
    }
    if (idx < rest.length) {
      parts.push(`${rest.slice(0, idx)}-`);
      rest = rest.slice(idx);
    } else {
      parts.push(rest);
      break;
    }
  }
  return parts;
}

function wrapLabelLines(
  text: string,
  maxWidth: number,
  fontSize: number,
  maxLines = 3
): string[] {
  const clean = text.trim().replace(/\s+/g, ' ');
  if (!clean) return [''];
  if (estimateTextWidth(clean, fontSize) <= maxWidth) return [clean];

  const words = clean.split(' ');
  const tokens: string[] = [];
  for (const word of words) {
    if (estimateTextWidth(word, fontSize) > maxWidth) {
      tokens.push(...breakLongWord(word, maxWidth, fontSize));
    } else {
      tokens.push(word);
    }
  }

  const lines: string[] = [];
  let curr = '';
  for (const tok of tokens) {
    if (!curr) {
      curr = tok;
      continue;
    }
    const sep = curr.endsWith('-') ? '' : ' ';
    const candidate = `${curr}${sep}${tok}`;
    if (estimateTextWidth(candidate, fontSize) <= maxWidth) {
      curr = candidate;
    } else {
      lines.push(curr);
      curr = tok;
    }
  }
  if (curr) lines.push(curr);
  if (lines.length <= maxLines) return lines;

  const trimmed = lines.slice(0, maxLines);
  let last = trimmed[maxLines - 1];
  while (last.length > 1 && estimateTextWidth(`${last}…`, fontSize) > maxWidth) {
    last = last.slice(0, -1).trimEnd();
  }
  trimmed[maxLines - 1] = `${last}…`;
  return trimmed;
}

interface FinanceHollowPieChartProps {
  slices: FinancePieSlice[];
  chartMode: 'ytd' | 'total';
  hoveredKey: string | null;
  onHover: (target: FinanceChartTarget) => void;
  onMove: (x: number, y: number) => void;
  onLeave: () => void;
  onTap: (target: FinanceChartTarget) => void;
}

export const FinanceHollowPieChart: React.FC<FinanceHollowPieChartProps> = ({
  slices,
  chartMode,
  hoveredKey,
  onHover,
  onMove,
  onLeave,
  onTap,
}) => {
  const uid = useId().replace(/:/g, '');
  const rOut = 86;
  const rIn = 50;
  const halfW = 240;
  const halfH = 124;
  const pctSize = 15.2;
  const nameSize = 14.2;
  const valSize = 13.8;
  const lineGap = 16.5;
  const edgePad = 26;
  const labelRadialGap = 10;
  const minLabelSep = 54;

  const total = slices.reduce((sum, s) => sum + Math.max(0, s.value), 0);
  const enriched = slices.map((s) => ({
    ...s,
    value: Math.max(0, s.value),
    pct: total > 0 ? (Math.max(0, s.value) / total) * 100 : 0,
  }));
  const positive = enriched.filter((s) => s.value > 0);
  const centerLabel = formatCurrency(total, { decimals: false });
  const centerFontSize = Math.min(15.5, (rIn * 1.48) / Math.max(4, centerLabel.length * 0.62));

  if (positive.length === 0) {
    const emptyPath = `M 0 ${-rOut} A ${rOut} ${rOut} 0 1 1 0 ${rOut} A ${rOut} ${rOut} 0 1 1 0 ${-rOut} Z M 0 ${-rIn} A ${rIn} ${rIn} 0 1 0 0 ${rIn} A ${rIn} ${rIn} 0 1 0 0 ${-rIn} Z`;
    return (
      <svg
        className="fin-pie-svg"
        viewBox={`${-halfW} ${-halfH} ${halfW * 2} ${halfH * 2}`}
        preserveAspectRatio="xMidYMid meet"
        role="img"
        aria-label={`${chartMode} hollow pie chart`}
      >
        <path
          d={emptyPath}
          fillRule="evenodd"
          fill="var(--s3)"
          stroke="var(--border)"
          strokeWidth="1.6"
          strokeDasharray="5 4"
        />
        <circle
          cx="0"
          cy="0"
          r={(rIn - 4.5).toFixed(1)}
          fill="var(--surface)"
          fillOpacity="0.82"
          stroke="var(--border)"
          strokeWidth="1"
        />
        <text className="fin-pie-center-total" fontSize={centerFontSize.toFixed(1)} x="0" y="0">
          $0
        </text>
      </svg>
    );
  }

  interface PlacedLabel {
    sl: (typeof positive)[number];
    midAngle: number;
    y1: number;
    ly?: number;
    isRight: boolean;
  }

  const labels: PlacedLabel[] = [];
  const sliceNodes: React.ReactNode[] = [];

  if (positive.length === 1) {
    const sl = positive[0];
    const key = `${chartMode}:${sl.id}`;
    const fullRing = `M 0 ${-rOut} A ${rOut} ${rOut} 0 1 1 0 ${rOut} A ${rOut} ${rOut} 0 1 1 0 ${-rOut} Z M 0 ${-rIn} A ${rIn} ${rIn} 0 1 0 0 ${rIn} A ${rIn} ${rIn} 0 1 0 0 ${-rIn} Z`;
    sliceNodes.push(
      <path
        key={sl.id}
        className={`fin-pie-slice ${hoveredKey === key ? 'is-hovered' : ''}`}
        d={fullRing}
        fillRule="evenodd"
        fill={`url(#pieGrad_${uid}_${chartMode}_0)`}
        onMouseEnter={(e) =>
          onHover({ chartMode, groupKey: sl.id, x: e.clientX, y: e.clientY })
        }
        onMouseMove={(e) => onMove(e.clientX, e.clientY)}
        onMouseLeave={onLeave}
        onClick={(e) => {
          e.stopPropagation();
          onTap({ chartMode, groupKey: sl.id, x: e.clientX, y: e.clientY, pinned: true });
        }}
      />
    );
    const midAngle = -Math.PI / 5;
    labels.push({
      sl,
      midAngle,
      y1: (rOut + labelRadialGap) * Math.sin(midAngle),
      isRight: true,
    });
  } else {
    let angle = -Math.PI / 2;
    for (let i = 0; i < positive.length; i++) {
      const sl = positive[i];
      const sweep = (sl.value / total) * Math.PI * 2;
      const end = angle + sweep;
      const x1 = rOut * Math.cos(angle);
      const y1 = rOut * Math.sin(angle);
      const x2 = rOut * Math.cos(end);
      const y2 = rOut * Math.sin(end);
      const x3 = rIn * Math.cos(end);
      const y3 = rIn * Math.sin(end);
      const x4 = rIn * Math.cos(angle);
      const y4 = rIn * Math.sin(angle);
      const largeArc = sweep > Math.PI ? 1 : 0;
      const key = `${chartMode}:${sl.id}`;
      const d = `M ${x1.toFixed(2)} ${y1.toFixed(2)} A ${rOut} ${rOut} 0 ${largeArc} 1 ${x2.toFixed(2)} ${y2.toFixed(2)} L ${x3.toFixed(2)} ${y3.toFixed(2)} A ${rIn} ${rIn} 0 ${largeArc} 0 ${x4.toFixed(2)} ${y4.toFixed(2)} Z`;

      sliceNodes.push(
        <path
          key={sl.id}
          className={`fin-pie-slice ${hoveredKey === key ? 'is-hovered' : ''}`}
          d={d}
          fill={`url(#pieGrad_${uid}_${chartMode}_${i})`}
          stroke="var(--surface)"
          strokeWidth="2.4"
          strokeLinejoin="round"
          onMouseEnter={(e) =>
            onHover({ chartMode, groupKey: sl.id, x: e.clientX, y: e.clientY })
          }
          onMouseMove={(e) => onMove(e.clientX, e.clientY)}
          onMouseLeave={onLeave}
          onClick={(e) => {
            e.stopPropagation();
            onTap({ chartMode, groupKey: sl.id, x: e.clientX, y: e.clientY, pinned: true });
          }}
        />
      );

      const midAngle = angle + sweep / 2;
      labels.push({
        sl,
        midAngle,
        y1: (rOut + labelRadialGap) * Math.sin(midAngle),
        isRight: Math.cos(midAngle) >= -0.001,
      });
      angle = end;
    }
  }

  const resolveColumn = (items: PlacedLabel[]) => {
    items.sort((a, b) => a.y1 - b.y1);
    const minY = -halfH + edgePad;
    const maxY = halfH - edgePad;
    for (let i = 0; i < items.length; i++) {
      items[i].ly = Math.max(minY, Math.min(maxY, items[i].y1));
      if (i > 0 && items[i].ly! - items[i - 1].ly! < minLabelSep) {
        items[i].ly = Math.min(maxY, items[i - 1].ly! + minLabelSep);
      }
    }
    for (let i = items.length - 2; i >= 0; i--) {
      if (items[i + 1].ly! - items[i].ly! < minLabelSep) {
        items[i].ly = Math.max(minY, items[i + 1].ly! - minLabelSep);
      }
    }
  };

  const rightLabels = labels.filter((l) => l.isRight);
  const leftLabels = labels.filter((l) => !l.isRight);
  resolveColumn(rightLabels);
  resolveColumn(leftLabels);

  const labelRadius = rOut * 1.03 + labelRadialGap;
  const labelHalfH = lineGap + valSize * 0.65;

  return (
    <svg
      className="fin-pie-svg"
      viewBox={`${-halfW} ${-halfH} ${halfW * 2} ${halfH * 2}`}
      preserveAspectRatio="xMidYMid meet"
      role="img"
      aria-label={`${chartMode} hollow pie chart`}
    >
      <defs>
        {positive.map((sl, i) => (
          <linearGradient
            key={sl.id}
            id={`pieGrad_${uid}_${chartMode}_${i}`}
            x1="0%"
            y1="0%"
            x2="100%"
            y2="100%"
          >
            <stop offset="0%" stopColor={sl.color} stopOpacity="0.86" />
            <stop offset="100%" stopColor={sl.color} stopOpacity="1" />
          </linearGradient>
        ))}
      </defs>
      {sliceNodes}
      <circle
        cx="0"
        cy="0"
        r={(rIn - 4.5).toFixed(1)}
        fill="var(--surface)"
        fillOpacity="0.86"
        stroke="var(--border)"
        strokeWidth="1"
      />
      <text className="fin-pie-center-total" fontSize={centerFontSize.toFixed(1)} x="0" y="0">
        {centerLabel}
      </text>
      {[...rightLabels, ...leftLabels].map((item) => {
        const ly = item.ly ?? item.y1;
        const top = ly - labelHalfH;
        const bot = ly + labelHalfH;
        const closestY = top <= 0 && bot >= 0 ? 0 : Math.min(Math.abs(top), Math.abs(bot));
        const xDist =
          closestY < labelRadius
            ? Math.sqrt(labelRadius * labelRadius - closestY * closestY)
            : Math.max(6, Math.abs((rOut + labelRadialGap) * Math.cos(item.midAngle)));
        const x = item.isRight ? xDist : -xDist;
        const anchor = item.isRight ? 'start' : 'end';

        return (
          <g key={item.sl.id} pointerEvents="none">
            <text
              className="fin-pie-ext-val"
              fontSize={pctSize}
              fontWeight="800"
              style={{ fill: item.sl.color }}
              textAnchor={anchor}
              x={x.toFixed(1)}
              y={(ly - lineGap).toFixed(1)}
            >
              {formatPct(item.sl.pct)}
            </text>
            <text
              className="fin-pie-ext-name"
              fontSize={nameSize}
              textAnchor={anchor}
              x={x.toFixed(1)}
              y={ly.toFixed(1)}
            >
              {item.sl.name}
            </text>
            <text
              className="fin-pie-ext-val"
              fontSize={valSize}
              textAnchor={anchor}
              x={x.toFixed(1)}
              y={(ly + lineGap).toFixed(1)}
            >
              {formatCurrency(item.sl.value, { decimals: false })}
            </text>
          </g>
        );
      })}
    </svg>
  );
};

interface FinanceMonthlySankeyChartProps {
  analytics: FinanceAnalytics;
  hoveredKey: string | null;
  onHover: (target: FinanceChartTarget) => void;
  onMove: (x: number, y: number) => void;
  onLeave: () => void;
  onTap: (target: FinanceChartTarget) => void;
}

interface SankeyNode {
  key: string;
  groupKey: FinanceGroupId | '';
  subId: string;
  name: string;
  color: string;
  value: number;
  pct: number;
  interactive: boolean;
  lines: string[];
  blockH: number;
  y: number;
  h: number;
  midY: number;
  hubY0: number;
  hubH: number;
  hubY1: number;
  ly: number;
}

export const FinanceMonthlySankeyChart: React.FC<FinanceMonthlySankeyChartProps> = ({
  analytics,
  hoveredKey,
  onHover,
  onMove,
  onLeave,
  onTap,
}) => {
  const uid = useId().replace(/:/g, '');
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(() =>
    typeof window !== 'undefined' && window.innerWidth >= 1024 ? 680 : 340
  );

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const measure = () => {
      const next = Math.round(el.getBoundingClientRect().width);
      if (next > 0) setWidth((prev) => (Math.abs(prev - next) <= 2 ? prev : next));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure);
      return () => window.removeEventListener('resize', measure);
    }
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const { groups, summaryMonth } = analytics;
  const incGroup = groups.income;
  const liqGroup = groups.liquid_assets;
  const nonLiqGroup = groups.non_liquid_assets;
  const liabGroup = groups.liabilities;

  const isCompact = width < 500;
  const vbW = isCompact ? 440 : 820;
  const baseVbH = isCompact ? 310 : 440;

  const totalIncome = Math.max(0, incGroup.monthTotal);
  const totalOut =
    Math.max(0, liqGroup.monthTotal) +
    Math.max(0, nonLiqGroup.monthTotal) +
    Math.max(0, liabGroup.monthTotal);

  if (totalIncome <= 0 && totalOut <= 0) {
    return (
      <div ref={containerRef} className="w-full h-full flex items-center justify-center">
        <svg
          className="fin-sankey-svg w-full h-full"
          viewBox={`0 0 ${vbW} ${baseVbH}`}
          preserveAspectRatio="xMidYMid meet"
          role="img"
          aria-label="Monthly Sankey flow chart"
        >
          <rect
            x={(vbW - 230) / 2}
            y={(baseVbH - 110) / 2}
            width="230"
            height="110"
            rx="12"
            fill="var(--surface)"
            stroke="var(--border)"
            strokeWidth="1.6"
            strokeDasharray="6 4"
          />
          <text
            x={vbW / 2}
            y={baseVbH / 2}
            fill="var(--muted)"
            fontSize={isCompact ? 13 : 15}
            fontWeight="700"
            textAnchor="middle"
            dominantBaseline="central"
          >
            $0 — No {MONTHS_SHORT[summaryMonth]} entries
          </text>
        </svg>
      </div>
    );
  }

  const cashOut = Math.max(0, liqGroup.monthTotal) + Math.max(0, liabGroup.monthTotal);
  const reserveDraw =
    cashOut > totalIncome + 0.01 ? Math.round((cashOut - totalIncome) * 100) / 100 : 0;
  const totalSource = totalIncome + reserveDraw;

  const makeNode = (
    partial: Omit<
      SankeyNode,
      'lines' | 'blockH' | 'y' | 'h' | 'midY' | 'hubY0' | 'hubH' | 'hubY1' | 'ly'
    >
  ): SankeyNode => ({
    ...partial,
    lines: [partial.name],
    blockH: 48,
    y: 0,
    h: 0,
    midY: 0,
    hubY0: 0,
    hubH: 0,
    hubY1: 0,
    ly: 0,
  });

  const leftNodes: SankeyNode[] = incGroup.subcats
    .filter((sc) => sc.monthVal > 0)
    .map((sc) =>
      makeNode({
        key: `monthly:income:${sc.id}`,
        groupKey: 'income',
        subId: sc.id,
        name: sc.name,
        color: sc.color,
        value: sc.monthVal,
        pct: totalSource > 0 ? (sc.monthVal / totalSource) * 100 : 0,
        interactive: true,
      })
    );

  if (reserveDraw > 0) {
    leftNodes.push(
      makeNode({
        key: 'monthly:reserve',
        groupKey: 'income',
        subId: '',
        name: 'Savings',
        color: '#94A3B8',
        value: reserveDraw,
        pct: totalSource > 0 ? (reserveDraw / totalSource) * 100 : 100,
        interactive: false,
      })
    );
  } else if (leftNodes.length === 0 && totalOut > 0) {
    leftNodes.push(
      makeNode({
        key: 'monthly:reserve',
        groupKey: 'income',
        subId: '',
        name: 'Savings',
        color: '#94A3B8',
        value: totalOut,
        pct: 100,
        interactive: false,
      })
    );
  }

  const rightNodes: SankeyNode[] = [
    {
      id: 'liquid_assets' as FinanceGroupId,
      name: FINANCE_GROUPS.liquid_assets.name,
      color: FINANCE_GROUPS.liquid_assets.color,
      value: Math.max(0, liqGroup.monthTotal),
    },
    {
      id: 'non_liquid_assets' as FinanceGroupId,
      name: FINANCE_GROUPS.non_liquid_assets.name,
      color: FINANCE_GROUPS.non_liquid_assets.color,
      value: Math.max(0, nonLiqGroup.monthTotal),
    },
    {
      id: 'liabilities' as FinanceGroupId,
      name: FINANCE_GROUPS.liabilities.name,
      color: FINANCE_GROUPS.liabilities.color,
      value: Math.max(0, liabGroup.monthTotal),
    },
  ]
    .filter((n) => n.value > 0)
    .map((n) =>
      makeNode({
        key: `monthly:${n.id}`,
        groupKey: n.id,
        subId: '',
        name: n.name,
        color: n.color,
        value: n.value,
        pct: totalOut > 0 ? (n.value / totalOut) * 100 : 0,
        interactive: true,
      })
    );

  if (totalIncome > totalOut + 0.01) {
    const unalloc = Math.round((totalIncome - totalOut) * 100) / 100;
    rightNodes.push(
      makeNode({
        key: 'monthly:unallocated',
        groupKey: '',
        subId: '',
        name: 'Unallocated',
        color: '#94A3B8',
        value: unalloc,
        pct: (unalloc / totalIncome) * 100,
        interactive: false,
      })
    );
  }

  const sideMargin = isCompact ? 128 : 182;
  const labelGap = isCompact ? 8 : 10;
  const maxLabelW = Math.max(84, sideMargin - labelGap - 4);
  const nodeW = isCompact ? 10 : 12;
  const leftX = sideMargin;
  const rightX = vbW - sideMargin - nodeW;
  const hubW = isCompact ? 8 : 10;
  const hubX = (vbW - hubW) / 2;

  const pctFontSize = isCompact ? 13.4 : 16.5;
  const nameFontSize = isCompact ? 12.2 : 15;
  const valFontSize = isCompact ? 11.8 : 14.5;
  const pctH = pctFontSize * 1.18;
  const lineH = nameFontSize * 1.22;
  const valH = valFontSize * 1.18;
  const rowGap = isCompact ? 1.5 : 2;

  const measureNodes = (nodes: SankeyNode[]) => {
    nodes.forEach((n) => {
      n.lines = wrapLabelLines(n.name, maxLabelW, nameFontSize, 3);
      n.blockH = pctH + rowGap + n.lines.length * lineH + rowGap + valH;
    });
  };
  measureNodes(leftNodes);
  measureNodes(rightNodes);

  const vPad = isCompact ? 16 : 24;
  const nodeGap = isCompact ? 13 : 16;
  const minNodeH = isCompact ? 8 : 10;

  const requiredH = (nodes: SankeyNode[]) =>
    nodes.reduce((sum, n) => sum + Math.max(minNodeH, n.blockH + 4), 0) +
    Math.max(0, nodes.length - 1) * nodeGap;

  const vbH = Math.ceil(Math.max(baseVbH, Math.max(requiredH(leftNodes), requiredH(rightNodes)) + vPad * 2));
  const usableH = vbH - vPad * 2;
  const barBudget = Math.max(80, Math.min(usableH * 0.72, isCompact ? 200 : 300));

  const placeColumn = (nodes: SankeyNode[]) => {
    if (nodes.length === 0) return;
    const totalGaps = Math.max(0, nodes.length - 1) * nodeGap;
    const available = Math.max(0, usableH - totalGaps);
    const valSum = nodes.reduce((sum, n) => sum + n.value, 0) || 1;
    const rawBarH = nodes.map((n) => Math.max(minNodeH, (n.value / valSum) * barBudget));
    const minTotal = nodes.reduce((sum, n) => sum + n.blockH + 4, 0);
    let slotH = nodes.map((n, i) => Math.max(rawBarH[i], n.blockH + 4));
    let slotSum = slotH.reduce((a, b) => a + b, 0);
    if (slotSum > available && slotSum > minTotal) {
      const excess = slotSum - minTotal;
      const room = Math.max(0, available - minTotal);
      const scale = excess > 0 ? room / excess : 0;
      slotH = nodes.map((n, i) => {
        const floor = n.blockH + 4;
        return floor + Math.max(0, rawBarH[i] - floor) * scale;
      });
      slotSum = slotH.reduce((a, b) => a + b, 0);
    }
    let cursor = vPad + (usableH - (slotSum + totalGaps)) / 2;
    nodes.forEach((n, i) => {
      const sh = slotH[i];
      const barH = Math.min(rawBarH[i], Math.max(minNodeH, sh - 4));
      const mid = cursor + sh / 2;
      n.midY = mid;
      n.h = barH;
      n.y = mid - barH / 2;
      n.ly = mid;
      cursor += sh + nodeGap;
    });
  };

  placeColumn(leftNodes);
  placeColumn(rightNodes);

  const leftBarSum = leftNodes.reduce((s, n) => s + n.h, 0) || 1;
  const rightBarSum = rightNodes.reduce((s, n) => s + n.h, 0) || 1;
  const hubH = Math.max(
    isCompact ? 62 : 76,
    Math.min(Math.round(usableH * 0.62), Math.max(leftBarSum, rightBarSum, Math.round(usableH * 0.48)))
  );
  const hubY = vPad + (usableH - hubH) / 2;

  const leftValTotal = leftNodes.reduce((s, n) => s + n.value, 0) || 1;
  let lCursor = hubY;
  leftNodes.forEach((n) => {
    n.hubY0 = lCursor;
    n.hubH = (n.value / leftValTotal) * hubH;
    n.hubY1 = lCursor + n.hubH;
    lCursor = n.hubY1;
  });

  const rightValTotal = rightNodes.reduce((s, n) => s + n.value, 0) || 1;
  let rCursor = hubY;
  rightNodes.forEach((n) => {
    n.hubY0 = rCursor;
    n.hubH = (n.value / rightValTotal) * hubH;
    n.hubY1 = rCursor + n.hubH;
    rCursor = n.hubY1;
  });

  const hubColor = FINANCE_GROUPS.income.color;
  const ribbonPath = (
    x0: number,
    y0Top: number,
    y0Bot: number,
    x1: number,
    y1Top: number,
    y1Bot: number
  ) => {
    const cx = ((x0 + x1) / 2).toFixed(1);
    return `M ${x0.toFixed(1)} ${y0Top.toFixed(1)} C ${cx} ${y0Top.toFixed(1)}, ${cx} ${y1Top.toFixed(1)}, ${x1.toFixed(1)} ${y1Top.toFixed(1)} L ${x1.toFixed(1)} ${y1Bot.toFixed(1)} C ${cx} ${y1Bot.toFixed(1)}, ${cx} ${y0Bot.toFixed(1)}, ${x0.toFixed(1)} ${y0Bot.toFixed(1)} Z`;
  };

  const renderNodeLabel = (node: SankeyNode, x: number, anchor: 'start' | 'end') => {
    const top = node.ly - node.blockH / 2;
    const pctY = top + pctH / 2;
    const nameTop = top + pctH + rowGap;
    const valY = nameTop + node.lines.length * lineH + rowGap + valH / 2;
    return (
      <g pointerEvents="none">
        <text
          className="fin-pie-ext-val"
          fontSize={pctFontSize}
          fontWeight="800"
          style={{ fill: node.color }}
          textAnchor={anchor}
          x={x}
          y={pctY.toFixed(1)}
        >
          {formatPct(node.pct)}
        </text>
        {node.lines.map((ln, idx) => (
          <text
            key={idx}
            className="fin-pie-ext-name"
            fontSize={nameFontSize}
            textAnchor={anchor}
            x={x}
            y={(nameTop + (idx + 0.5) * lineH).toFixed(1)}
          >
            {ln}
          </text>
        ))}
        <text
          className="fin-pie-ext-val"
          fontSize={valFontSize}
          textAnchor={anchor}
          x={x}
          y={valY.toFixed(1)}
        >
          {formatCurrency(node.value, { decimals: false })}
        </text>
      </g>
    );
  };

  return (
    <div ref={containerRef} className="w-full h-full flex items-center justify-center">
      <svg
        className="fin-sankey-svg w-full h-full"
        viewBox={`0 0 ${vbW} ${vbH}`}
        preserveAspectRatio="xMidYMid meet"
        role="img"
        aria-label="Monthly Sankey flow chart"
      >
        <defs>
          {leftNodes.map((n, i) => (
            <linearGradient key={n.key} id={`skL_${uid}_${i}`} x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor={n.color} stopOpacity="0.88" />
              <stop offset="50%" stopColor={n.color} stopOpacity="0.58" />
              <stop offset="100%" stopColor={hubColor} stopOpacity="0.82" />
            </linearGradient>
          ))}
          {rightNodes.map((n, i) => (
            <linearGradient key={n.key} id={`skR_${uid}_${i}`} x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor={hubColor} stopOpacity="0.82" />
              <stop offset="50%" stopColor={n.color} stopOpacity="0.58" />
              <stop offset="100%" stopColor={n.color} stopOpacity="0.88" />
            </linearGradient>
          ))}
        </defs>

        {leftNodes.map((n, i) => {
          const gradId = `skL_${uid}_${i}`;
          const d = ribbonPath(leftX + nodeW, n.y, n.y + n.h, hubX, n.hubY0, n.hubY1);
          const isHovered = hoveredKey === n.key;
          const handlers =
            n.interactive && n.groupKey
              ? {
                  onMouseEnter: (e: React.MouseEvent) =>
                    onHover({
                      chartMode: 'monthly',
                      groupKey: n.groupKey as FinanceGroupId,
                      filterSubId: n.subId || undefined,
                      x: e.clientX,
                      y: e.clientY,
                    }),
                  onMouseMove: (e: React.MouseEvent) => onMove(e.clientX, e.clientY),
                  onMouseLeave: onLeave,
                  onClick: (e: React.MouseEvent) => {
                    e.stopPropagation();
                    onTap({
                      chartMode: 'monthly',
                      groupKey: n.groupKey as FinanceGroupId,
                      filterSubId: n.subId || undefined,
                      x: e.clientX,
                      y: e.clientY,
                      pinned: true,
                    });
                  },
                }
              : {};
          return (
            <g key={n.key}>
              <path
                className={`fin-sankey-link ${isHovered ? 'is-hovered' : ''}`}
                d={d}
                fill={`url(#${gradId})`}
                stroke={`url(#${gradId})`}
                strokeWidth="0.6"
                {...handlers}
              />
              <rect
                className={`fin-sankey-node ${isHovered ? 'is-hovered' : ''}`}
                x={leftX}
                y={n.y.toFixed(1)}
                width={nodeW}
                height={n.h.toFixed(1)}
                rx={Math.min(4.5, n.h / 2)}
                fill={n.color}
                {...handlers}
              />
              {renderNodeLabel(n, leftX - labelGap, 'end')}
            </g>
          );
        })}

        {rightNodes.map((n, i) => {
          const gradId = `skR_${uid}_${i}`;
          const d = ribbonPath(hubX + hubW, n.hubY0, n.hubY1, rightX, n.y, n.y + n.h);
          const isHovered = hoveredKey === n.key;
          const handlers =
            n.interactive && n.groupKey
              ? {
                  onMouseEnter: (e: React.MouseEvent) =>
                    onHover({
                      chartMode: 'monthly',
                      groupKey: n.groupKey as FinanceGroupId,
                      x: e.clientX,
                      y: e.clientY,
                    }),
                  onMouseMove: (e: React.MouseEvent) => onMove(e.clientX, e.clientY),
                  onMouseLeave: onLeave,
                  onClick: (e: React.MouseEvent) => {
                    e.stopPropagation();
                    onTap({
                      chartMode: 'monthly',
                      groupKey: n.groupKey as FinanceGroupId,
                      x: e.clientX,
                      y: e.clientY,
                      pinned: true,
                    });
                  },
                }
              : {};
          return (
            <g key={n.key}>
              <path
                className={`fin-sankey-link ${isHovered ? 'is-hovered' : ''}`}
                d={d}
                fill={`url(#${gradId})`}
                stroke={`url(#${gradId})`}
                strokeWidth="0.6"
                {...handlers}
              />
              <rect
                className={`fin-sankey-node ${isHovered ? 'is-hovered' : ''}`}
                x={rightX}
                y={n.y.toFixed(1)}
                width={nodeW}
                height={n.h.toFixed(1)}
                rx={Math.min(4.5, n.h / 2)}
                fill={n.color}
                {...handlers}
              />
              {renderNodeLabel(n, rightX + nodeW + labelGap, 'start')}
            </g>
          );
        })}

        <rect
          className={`fin-sankey-node ${hoveredKey === 'monthly:income' ? 'is-hovered' : ''}`}
          x={hubX}
          y={hubY.toFixed(1)}
          width={hubW}
          height={hubH.toFixed(1)}
          rx="4.5"
          fill={hubColor}
          onMouseEnter={
            totalIncome > 0
              ? (e) =>
                  onHover({
                    chartMode: 'monthly',
                    groupKey: 'income',
                    x: e.clientX,
                    y: e.clientY,
                  })
              : undefined
          }
          onMouseMove={totalIncome > 0 ? (e) => onMove(e.clientX, e.clientY) : undefined}
          onMouseLeave={totalIncome > 0 ? onLeave : undefined}
          onClick={
            totalIncome > 0
              ? (e) => {
                  e.stopPropagation();
                  onTap({
                    chartMode: 'monthly',
                    groupKey: 'income',
                    x: e.clientX,
                    y: e.clientY,
                    pinned: true,
                  });
                }
              : undefined
          }
        />
      </svg>
    </div>
  );
};

interface FinanceBreakdownPopoverProps {
  target: FinanceChartTarget | null;
  analytics: FinanceAnalytics;
  onClose: () => void;
}

export const FinanceBreakdownPopover: React.FC<FinanceBreakdownPopoverProps> = ({
  target,
  analytics,
  onClose,
}) => {
  if (!target) return null;
  const { groups, summaryMonth } = analytics;
  const group = groups[target.groupKey];
  const groupMeta = FINANCE_GROUPS[target.groupKey];
  if (!group || !groupMeta) return null;

  const getGroupTotal = (g: typeof group) =>
    target.chartMode === 'total'
      ? Math.max(0, g.accumulated)
      : target.chartMode === 'monthly'
        ? Math.max(0, g.monthTotal)
        : Math.max(0, g.ytd);

  const getSubVal = (s: (typeof group.subcats)[number]) =>
    target.chartMode === 'total'
      ? s.accumulated
      : target.chartMode === 'monthly'
        ? s.monthVal
        : s.ytd;

  const getItemVal = (it: (typeof group.subcats)[number]['items'][number]) =>
    target.chartMode === 'total'
      ? it.accumulated
      : target.chartMode === 'monthly'
        ? it.monthVal
        : it.ytd;

  const modeLabel =
    target.chartMode === 'total'
      ? 'Total'
      : target.chartMode === 'monthly'
        ? MONTHS_FULL[summaryMonth]
        : 'YTD';

  const groupTotal = getGroupTotal(group);
  const denom =
    target.groupKey === 'income'
      ? groupTotal
      : target.chartMode === 'total'
        ? getGroupTotal(groups.liquid_assets) + getGroupTotal(groups.non_liquid_assets)
        : getGroupTotal(groups.liquid_assets) +
          getGroupTotal(groups.non_liquid_assets) +
          getGroupTotal(groups.liabilities);

  const subcats = target.filterSubId
    ? group.subcats.filter((sc) => sc.id === target.filterSubId)
    : group.subcats;
  const focusedSub = target.filterSubId ? subcats[0] : null;
  const headerTotal = focusedSub ? Math.max(0, getSubVal(focusedSub)) : groupTotal;
  const sharePct = denom > 0 ? (headerTotal / denom) * 100 : 0;
  const title = focusedSub ? `${groupMeta.name} — ${focusedSub.name}` : groupMeta.name;
  const color = focusedSub ? focusedSub.color : groupMeta.color;

  const body = (
    <>
      <div className="flex items-start justify-between gap-2 pb-2.5 border-b border-[var(--border)]">
        <div className="flex items-center gap-2.5 min-w-0">
          <span
            className="w-3.5 h-3.5 rounded-[4px] shrink-0"
            style={{ backgroundColor: color }}
          />
          <div className="min-w-0">
            <div className="text-[11px] font-semibold text-[var(--muted)]">
              {modeLabel} Breakdown
            </div>
            <div className="text-sm font-bold text-[var(--text)] truncate">{title}</div>
          </div>
        </div>
        <div className="flex items-start gap-2 shrink-0">
          <div className="text-right">
            <div className="text-base font-extrabold font-mono-num text-[var(--text)]">
              {formatCurrency(headerTotal, { decimals: false })}
            </div>
            <div className="text-[11px] text-[var(--muted)] font-mono-num">
              {formatPct(sharePct)} of {target.groupKey === 'income' ? `${modeLabel} Income` : modeLabel}
            </div>
          </div>
          {target.pinned && (
            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 -mr-1 -mt-1 rounded-lg flex items-center justify-center text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--s2)] cursor-pointer"
              aria-label="Close breakdown"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      <div className="flex flex-col mt-1 max-h-[55vh] overflow-y-auto pr-0.5">
        {subcats.map((sc) => {
          const val = getSubVal(sc);
          const pct = groupTotal > 0 ? (Math.max(0, val) / groupTotal) * 100 : 0;
          return (
            <div
              key={sc.id}
              className="py-2 border-b border-dashed border-[var(--border)] last:border-b-0"
            >
              <div className="flex justify-between items-baseline text-xs gap-2 mb-1">
                <span className="font-semibold text-[var(--text)] inline-flex items-center gap-1.5 min-w-0">
                  <span
                    className="w-2.5 h-2.5 rounded-[3px] shrink-0"
                    style={{ backgroundColor: sc.color }}
                  />
                  <span className="truncate">{sc.name}</span>
                </span>
                <div className="flex items-baseline gap-1.5 shrink-0 font-mono-num">
                  <span
                    className="font-bold"
                    style={val < 0 ? { color: 'var(--fin-neg)' } : undefined}
                  >
                    {formatCurrency(val, { decimals: false })}
                  </span>
                  <span className="text-[10.5px] text-[var(--muted)]">
                    ({formatPct(pct)})
                  </span>
                </div>
              </div>
              <div className="h-[5px] bg-[var(--s3)] rounded-full overflow-hidden mb-1.5">
                <div
                  className="h-full rounded-full"
                  style={{
                    width: `${Math.min(100, pct).toFixed(1)}%`,
                    backgroundColor: sc.color,
                  }}
                />
              </div>
              <div className="flex flex-col gap-0.5">
                {sc.items.map((it) => {
                  const iv = getItemVal(it);
                  return (
                    <div
                      key={it.id}
                      className="flex justify-between text-[11.5px] pl-4 font-mono-num"
                      style={{ color: iv === 0 ? 'var(--muted)' : 'var(--text)' }}
                    >
                      <span className="truncate pr-2">↳ {it.name}</span>
                      <span
                        className="shrink-0"
                        style={{
                          fontWeight: iv === 0 ? 400 : 600,
                          color: iv < 0 ? 'var(--fin-neg)' : undefined,
                        }}
                      >
                        {formatCurrency(iv, { decimals: false })}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </>
  );

  if (target.pinned) {
    return (
      <div
        className="fixed inset-0 z-[250] flex items-end md:items-center justify-center bg-[var(--overlay-bg)] backdrop-blur-xs p-0 md:p-4"
        onClick={onClose}
      >
        <div
          className="w-full md:max-w-[400px] bg-[var(--surface)] border-t md:border border-[var(--bh)] rounded-t-3xl md:rounded-2xl p-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] md:pb-4 shadow-[var(--sh-lg)]"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="w-10 h-1 bg-[var(--border)] rounded-full mx-auto mb-3 md:hidden" />
          {body}
        </div>
      </div>
    );
  }

  const vw = typeof window !== 'undefined' ? window.innerWidth : 1200;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
  let left = target.x + 16;
  let top = target.y + 16;
  if (left + 372 + 16 > vw) left = Math.max(16, target.x - 372 - 16);
  if (top + 320 + 16 > vh) top = Math.max(16, vh - 340 - 16);

  return (
    <div
      className="fixed z-[250] w-[372px] max-w-[calc(100vw-24px)] backdrop-blur-xl border border-[var(--bh)] rounded-2xl p-4 shadow-[var(--sh-lg)] pointer-events-none"
      style={{ left: `${left}px`, top: `${top}px`, backgroundColor: 'var(--fin-pop-bg)' }}
    >
      {body}
    </div>
  );
};
