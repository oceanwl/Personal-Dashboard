import type {
  ComputedFinanceGroup,
  ComputedFinanceItem,
  ComputedFinanceSubcat,
  FinanceAnalytics,
  FinanceData,
  FinanceEntry,
  FinanceGroupId,
  FinanceOverallBasis,
  FinanceSubcat,
  FinanceYearData,
} from '../types/finance';

export const MONTHS_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

export const MONTHS_FULL = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

export const AUTO_SAVING_ID = 'bk_auto_saving';

export const GROUP_ORDER: FinanceGroupId[] = [
  'income',
  'liquid_assets',
  'non_liquid_assets',
  'liabilities',
];

export const FINANCE_GROUPS: Record<
  FinanceGroupId,
  { id: FinanceGroupId; name: string; color: string }
> = {
  income: { id: 'income', name: 'Income', color: '#D97706' },
  liquid_assets: { id: 'liquid_assets', name: 'Liquid Asset', color: '#4F46E5' },
  non_liquid_assets: { id: 'non_liquid_assets', name: 'Non-Liquid Asset', color: '#10B981' },
  liabilities: { id: 'liabilities', name: 'Liabilities', color: '#F43F5E' },
};

export const GROUP_PALETTES: Record<FinanceGroupId, string[]> = {
  income: ['#D97706', '#F59E0B', '#EA580C', '#CA8A04', '#B45309', '#FB923C'],
  liquid_assets: ['#4F46E5', '#0EA5E9', '#38BDF8', '#6366F1', '#2563EB', '#0284C7'],
  non_liquid_assets: ['#10B981', '#8B5CF6', '#14B8A6', '#059669', '#A855F7', '#0D9488'],
  liabilities: ['#F43F5E', '#F59E0B', '#DC2626', '#EC4899', '#E11D48', '#FB7185'],
};

const VALID_BASES = new Set<FinanceOverallBasis>(['accumulated', 'ytd_only', 'monthly']);

export function isAutoSavingItem(itemId: string): boolean {
  return itemId === AUTO_SAVING_ID;
}

export function isAssetGroup(group: FinanceGroupId): boolean {
  return group === 'liquid_assets' || group === 'non_liquid_assets';
}

export function getGroupName(group: FinanceGroupId): string {
  return FINANCE_GROUPS[group]?.name || 'Other';
}

export function round2(val: number): number {
  return Math.round((Number.isFinite(val) ? val : 0) * 100) / 100;
}

export function parseMoney(raw: string | number | null | undefined): number {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? round2(raw) : 0;
  }
  let text = String(raw ?? '').trim();
  if (!text || text === '-' || text === '—' || text === '–') return 0;
  if (/^\(\$?[\d,.\s]+\)$/.test(text)) {
    text = '-' + text.replace(/[()]/g, '');
  }
  const cleaned = text.replace(/[$,\s]/g, '');
  if (!cleaned || cleaned === '-') return 0;
  const num = Number(cleaned);
  return Number.isFinite(num) ? round2(num) : 0;
}

export function formatCurrency(
  val: number,
  options?: { compact?: boolean; signed?: boolean; decimals?: boolean }
): string {
  const num = Number.isFinite(val) ? val : 0;
  const abs = Math.abs(num);
  const sign = num < 0 ? '-' : options?.signed && num > 0 ? '+' : '';
  if (options?.compact) {
    if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(2)}M`;
    if (abs >= 1_000) return `${sign}$${(abs / 1_000).toFixed(abs >= 100_000 ? 0 : 1)}k`;
  }
  const hasDecimals = options?.decimals ?? Math.abs(abs - Math.round(abs)) >= 0.01;
  return `${sign}$${abs.toLocaleString('en-US', {
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: hasDecimals ? 2 : 0,
  })}`;
}

export function periodLabel(period: number, year: number): string {
  if (period === -1) return `From ${year - 1}`;
  if (period === 12) return `EOY Stocktake (${year})`;
  return `${MONTHS_FULL[period] ?? 'Month'} ${year}`;
}

export function createDefaultFinanceSchema(): FinanceSubcat[] {
  return [
    {
      id: 'inc_salary',
      group: 'income',
      name: 'Salary',
      entryLabel: 'Salary',
      color: '#D97706',
      carryOpening: false,
      items: [
        { id: 'inc_sal_main', name: 'Monthly Salary' },
        { id: 'inc_sal_bonus', name: 'Bonus / Variable' },
        { id: 'inc_sal_other', name: 'Others' },
      ],
    },
    {
      id: 'inc_div_int',
      group: 'income',
      name: 'Dividend and interest',
      entryLabel: 'Dividend and interest',
      color: '#F59E0B',
      carryOpening: false,
      items: [
        { id: 'inc_di_div', name: 'Dividends' },
        { id: 'inc_di_int', name: 'Bank / Bond Interest' },
        { id: 'inc_di_other', name: 'Others' },
      ],
    },
    {
      id: 'inc_others',
      group: 'income',
      name: 'Others',
      entryLabel: 'Others (Income)',
      color: '#EA580C',
      carryOpening: false,
      items: [{ id: 'inc_oth_main', name: 'Other Income' }],
    },
    {
      id: 'shares',
      group: 'liquid_assets',
      name: 'Shares',
      entryLabel: 'Shares',
      color: '#4F46E5',
      carryOpening: true,
      items: [
        { id: 'sh_sg', name: 'SG Equities' },
        { id: 'sh_global', name: 'US / Global Equities' },
        { id: 'sh_div', name: 'Dividends & Distributions' },
        { id: 'sh_other', name: 'Others' },
      ],
    },
    {
      id: 'bank_savings',
      group: 'liquid_assets',
      name: 'Bank',
      entryLabel: 'Bank',
      color: '#0EA5E9',
      carryOpening: true,
      items: [
        { id: AUTO_SAVING_ID, name: 'Saving', locked: true },
        { id: 'bk_main', name: 'Checking / Salary Account' },
        { id: 'bk_hy', name: 'High-Yield Savings' },
        { id: 'bk_fd', name: 'Fixed Deposit / T-Bills' },
        { id: 'bk_other', name: 'Others' },
      ],
    },
    {
      id: 'liquid_others',
      group: 'liquid_assets',
      name: 'Others',
      entryLabel: 'Others (Liquid)',
      color: '#38BDF8',
      carryOpening: true,
      items: [
        { id: 'lq_fx', name: 'Cash / Multi-Currency Wallet' },
        { id: 'lq_other', name: 'Others' },
      ],
    },
    {
      id: 'cpf',
      group: 'non_liquid_assets',
      name: 'CPF',
      entryLabel: 'CPF',
      color: '#10B981',
      carryOpening: true,
      items: [
        { id: 'cpf_oa', name: 'Ordinary Account (OA)' },
        { id: 'cpf_sa', name: 'Special Account (SA)' },
        { id: 'cpf_ma', name: 'MediSave Account (MA)' },
        { id: 'cpf_other', name: 'Others' },
      ],
    },
    {
      id: 'srs',
      group: 'non_liquid_assets',
      name: 'SRS',
      entryLabel: 'SRS',
      color: '#8B5CF6',
      carryOpening: true,
      items: [
        { id: 'srs_inv', name: 'SRS Invested' },
        { id: 'srs_cash', name: 'SRS Cash Balance' },
        { id: 'srs_other', name: 'Others' },
      ],
    },
    {
      id: 'non_liquid_others',
      group: 'non_liquid_assets',
      name: 'Others',
      entryLabel: 'Others (Non-Liquid)',
      color: '#14B8A6',
      carryOpening: true,
      items: [
        { id: 'nlq_endow', name: 'Endowment / Bonds' },
        { id: 'nlq_other', name: 'Others' },
      ],
    },
    {
      id: 'general_spending',
      group: 'liabilities',
      name: 'General Spending',
      entryLabel: 'General Spending',
      color: '#F43F5E',
      carryOpening: false,
      items: [
        { id: 'sp_gen', name: 'General spending' },
        { id: 'sp_big', name: 'Big ticket item' },
        { id: 'sp_other', name: 'Others' },
      ],
    },
    {
      id: 'recurrence_spending',
      group: 'liabilities',
      name: 'Recurrence spending',
      entryLabel: 'Recurrence spending',
      color: '#F59E0B',
      carryOpening: false,
      items: [
        { id: 'rc_ins', name: 'Insurance' },
        { id: 'rc_tax', name: 'Tax' },
        { id: 'rc_sub', name: 'Subscription' },
        { id: 'rc_other', name: 'Others' },
      ],
    },
    {
      id: 'loans',
      group: 'liabilities',
      name: 'Loans',
      entryLabel: 'Loans',
      color: '#DC2626',
      carryOpening: true,
      items: [
        { id: 'ln_house', name: 'Housing' },
        { id: 'ln_other', name: 'Others' },
      ],
    },
  ];
}

export function createEmptyYearData(): FinanceYearData {
  const months: Record<string, Record<string, FinanceEntry>> = {};
  for (let m = 0; m < 12; m++) {
    months[String(m)] = {};
  }
  return {
    startStocktake: { lockedAt: null, entries: {} },
    months,
    endStocktake: { lockedAt: null, entries: {}, adjustments: {} },
  };
}

export function createSample2026YearData(): FinanceYearData {
  const yr = createEmptyYearData();
  yr.startStocktake.lockedAt = '2026-01-02';
  yr.startStocktake.entries = {
    sh_sg: { amount: 24500, remark: 'STI ETF & local REITs opening' },
    sh_global: { amount: 42000, remark: 'VWRA / S&P 500 core portfolio' },
    sh_div: { amount: 0, remark: '' },
    bk_main: { amount: 8500, remark: 'DBS Multiplier working balance' },
    bk_hy: { amount: 26000, remark: 'Emergency fund (6 months)' },
    bk_fd: { amount: 15000, remark: '6-month SG T-Bill tranche' },
    lq_fx: { amount: 1800, remark: 'Multi-currency travel & cash wallet' },
    cpf_oa: { amount: 48200, remark: 'CPF Jan statement OA' },
    cpf_sa: { amount: 29400, remark: 'CPF Jan statement SA' },
    cpf_ma: { amount: 18600, remark: 'CPF Jan statement MA' },
    srs_inv: { amount: 15300, remark: 'Endowus SRS index fund' },
    srs_cash: { amount: 1200, remark: 'Uninvested SRS cash' },
    nlq_endow: { amount: 6000, remark: 'Singapore Savings Bonds (SSB)' },
    ln_house: { amount: 0, remark: 'Tracking annual housing loan repayments' },
  };

  for (let m = 0; m <= 10; m++) {
    const slot = yr.months[String(m)];
    slot.inc_sal_main = { amount: 7600, remark: 'Monthly take-home salary' };
    if (m === 6 || m === 10) {
      slot.inc_sal_bonus = {
        amount: 4000,
        remark: m === 6 ? 'Mid-year performance bonus' : 'Year-end AWS / bonus',
      };
    }
    if (m === 2 || m === 5 || m === 8) {
      slot.inc_di_div = {
        amount: 420 + m * 25,
        remark: 'Quarterly ETF & REIT dividends',
      };
    }
    slot.inc_di_int = { amount: 165, remark: 'High-yield account & T-Bill interest' };
    if (m === 0 || m === 10) {
      slot.inc_oth_main = { amount: 250, remark: 'Card cashback & rebates' };
    }
    slot.sh_sg = {
      amount: m % 2 === 0 ? 500 : 0,
      remark: m % 2 === 0 ? 'Bi-monthly SG REIT top-up' : '',
    };
    slot.sh_global = { amount: 1200, remark: 'Monthly DCA global ETF' };
    if (m === 2 || m === 5 || m === 8) {
      slot.sh_div = {
        amount: 420 + m * 25,
        remark: 'Quarterly dividend payout reinvested',
      };
    }
    slot.bk_main = { amount: 350, remark: 'Net cash buffer retained' };
    slot.bk_hy = { amount: 600, remark: 'Monthly savings transfer + interest' };
    if (m === 6) {
      slot.bk_fd = { amount: 5000, remark: 'Mid-year bonus allocated to T-Bills' };
    }
    slot.cpf_oa = { amount: 1380, remark: 'Employee + Employer OA contribution' };
    slot.cpf_sa = { amount: 360, remark: 'Monthly SA contribution' };
    slot.cpf_ma = { amount: 480, remark: 'Monthly MA contribution' };
    if (m === 0 || m === 10) {
      slot.srs_inv = {
        amount: 3500,
        remark: m === 0 ? 'Early-year SRS top-up' : 'Nov SRS tax-relief contribution',
      };
    }
    if (m === 4 || m === 9) {
      slot.lq_fx = { amount: 300, remark: 'FX travel wallet top-up' };
    }
    if (m === 3) {
      slot.nlq_endow = { amount: 2000, remark: 'Additional SSB allotment' };
    }
    slot.sp_gen = {
      amount: 1150 + ((m * 73) % 280),
      remark: 'Dining, groceries, transport & daily essentials',
    };
    if (m === 1) {
      slot.sp_big = {
        amount: 1899,
        remark: '14" Laptop replacement ($1,699); USB-C Dock ($200)',
        splits: [
          { label: '14" Laptop replacement', amount: 1699 },
          { label: 'USB-C Dock', amount: 200 },
        ],
      };
    } else if (m === 5) {
      slot.sp_big = { amount: 2450, remark: 'Mid-year regional flight & hotel package' };
    } else if (m === 10) {
      slot.sp_big = { amount: 980, remark: 'Year-end home appliance replacement' };
    }
    slot.sp_other = {
      amount: m % 3 === 0 ? 140 : 65,
      remark: m % 3 === 0 ? 'Gifts & family gatherings' : 'Misc household items',
    };
    slot.rc_ins = {
      amount: m === 3 ? 1680 : 245,
      remark:
        m === 3
          ? 'Annual HealthShield + monthly life/hospital plan'
          : 'Monthly life & personal accident policy',
    };
    slot.rc_tax = { amount: 290, remark: 'GIRO monthly IRAS income tax instalment' };
    slot.rc_sub = {
      amount: 88,
      remark: 'Cloud storage, mobile plan, streaming & gym',
    };
    slot.rc_other = {
      amount: m === 0 ? 180 : 45,
      remark:
        m === 0
          ? 'Annual Town Council / conservancy & memberships'
          : 'Town council conservancy charges',
    };
    slot.ln_house = { amount: 1650, remark: 'Monthly mortgage instalment' };
    slot.ln_other = {
      amount: m < 6 ? 220 : 0,
      remark: m < 6 ? '0% renovation instalment (settled in Jun)' : '',
    };
  }

  yr.endStocktake.lockedAt = '2026-12-31';
  yr.endStocktake.entries = {
    sh_global: {
      hasActual: true,
      amount: 59050,
      remark: 'YTD unrealized market gain on global ETFs',
    },
    sh_sg: {
      hasActual: true,
      amount: 28140,
      remark: 'SG portfolio mark-to-market uplift',
    },
    cpf_sa: {
      hasActual: true,
      amount: 34570,
      remark: '4.0% p.a. CPF SA accrued interest estimate',
    },
    cpf_oa: {
      hasActual: true,
      amount: 64620,
      remark: '2.5% p.a. CPF OA accrued interest estimate',
    },
  };
  return yr;
}

export function createDefaultFinanceData(): FinanceData {
  return {
    schemaVersion: 2,
    selectedYear: 2026,
    cutoffMonth: 11,
    overallBasis: 'accumulated',
    summaryMonth: 10,
    isDemoData: true,
    schema: createDefaultFinanceSchema(),
    years: {
      '2026': createSample2026YearData(),
    },
  };
}

function normalizeEntry(raw: unknown): FinanceEntry {
  if (!raw || typeof raw !== 'object') return { amount: 0, remark: '' };
  const obj = raw as Record<string, unknown>;
  const amount =
    typeof obj.amount === 'number' && Number.isFinite(obj.amount)
      ? round2(obj.amount)
      : 0;
  const remark = typeof obj.remark === 'string' ? obj.remark.slice(0, 500) : '';
  const entry: FinanceEntry = { amount, remark };
  if (Array.isArray(obj.splits) && obj.splits.length > 0) {
    entry.splits = obj.splits.slice(0, 50).map((s) => {
      const rec = (s && typeof s === 'object' ? s : {}) as Record<string, unknown>;
      return {
        label: typeof rec.label === 'string' ? rec.label.slice(0, 120) : '',
        amount:
          typeof rec.amount === 'number' && Number.isFinite(rec.amount)
            ? round2(rec.amount)
            : 0,
      };
    });
  }
  if (obj.hasActual === true) entry.hasActual = true;
  if (obj.auto === true) entry.auto = true;
  return entry;
}

function normalizeYearData(raw: unknown): FinanceYearData {
  const base = createEmptyYearData();
  if (!raw || typeof raw !== 'object') return base;
  const obj = raw as Record<string, unknown>;

  if (obj.startStocktake && typeof obj.startStocktake === 'object') {
    const st = obj.startStocktake as Record<string, unknown>;
    base.startStocktake.lockedAt =
      typeof st.lockedAt === 'string' ? st.lockedAt.slice(0, 32) : null;
    if (st.entries && typeof st.entries === 'object') {
      for (const [k, v] of Object.entries(st.entries as Record<string, unknown>)) {
        if (!k) continue;
        base.startStocktake.entries[k] = normalizeEntry(v);
      }
    }
  }

  if (obj.months && typeof obj.months === 'object') {
    const monthsObj = obj.months as Record<string, unknown>;
    for (let m = 0; m < 12; m++) {
      const rawMonth = monthsObj[String(m)] ?? monthsObj[m];
      if (!rawMonth || typeof rawMonth !== 'object') continue;
      for (const [k, v] of Object.entries(rawMonth as Record<string, unknown>)) {
        if (!k) continue;
        base.months[String(m)][k] = normalizeEntry(v);
      }
    }
  }

  if (obj.endStocktake && typeof obj.endStocktake === 'object') {
    const et = obj.endStocktake as Record<string, unknown>;
    base.endStocktake.lockedAt =
      typeof et.lockedAt === 'string' ? et.lockedAt.slice(0, 32) : null;
    if (et.entries && typeof et.entries === 'object') {
      for (const [k, v] of Object.entries(et.entries as Record<string, unknown>)) {
        if (!k) continue;
        base.endStocktake.entries[k] = normalizeEntry(v);
      }
    }
    if (et.adjustments && typeof et.adjustments === 'object') {
      for (const [k, v] of Object.entries(et.adjustments as Record<string, unknown>)) {
        if (!k || typeof v !== 'number' || !Number.isFinite(v)) continue;
        base.endStocktake.adjustments[k] = round2(v);
      }
    }
  }

  return base;
}

export function normalizeFinanceSchema(raw: unknown): FinanceSubcat[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    return createDefaultFinanceSchema();
  }
  const out: FinanceSubcat[] = [];
  for (const s of raw.slice(0, 60)) {
    if (!s || typeof s !== 'object') continue;
    const obj = s as Record<string, unknown>;
    const id = typeof obj.id === 'string' && obj.id ? obj.id.slice(0, 80) : '';
    if (!id) continue;
    const group: FinanceGroupId =
      obj.group && typeof obj.group === 'string' && obj.group in FINANCE_GROUPS
        ? (obj.group as FinanceGroupId)
        : 'liabilities';
    const items = Array.isArray(obj.items)
      ? obj.items
          .slice(0, 50)
          .map((it) => {
            if (!it || typeof it !== 'object') return null;
            const io = it as Record<string, unknown>;
            const iid =
              typeof io.id === 'string' && io.id ? io.id.slice(0, 80) : '';
            if (!iid) return null;
            const item: { id: string; name: string; locked?: boolean } = {
              id: iid,
              name:
                typeof io.name === 'string' && io.name
                  ? io.name.slice(0, 120)
                  : 'Item',
            };
            if (io.locked === true || iid === AUTO_SAVING_ID) item.locked = true;
            return item;
          })
          .filter((x): x is NonNullable<typeof x> => x !== null)
      : [];
    out.push({
      id,
      group,
      name:
        typeof obj.name === 'string' && obj.name
          ? obj.name.slice(0, 120)
          : 'Category',
      entryLabel:
        typeof obj.entryLabel === 'string' && obj.entryLabel
          ? obj.entryLabel.slice(0, 120)
          : typeof obj.name === 'string'
            ? obj.name.slice(0, 120)
            : 'Category',
      color:
        typeof obj.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(obj.color)
          ? obj.color
          : FINANCE_GROUPS[group].color,
      carryOpening: isAssetGroup(group) || !!obj.carryOpening,
      items,
    });
  }
  const bankSub = out.find((s) => s.id === 'bank_savings');
  if (bankSub && !bankSub.items.some((i) => i.id === AUTO_SAVING_ID)) {
    bankSub.items.unshift({ id: AUTO_SAVING_ID, name: 'Saving', locked: true });
  }
  return out.length > 0 ? out : createDefaultFinanceSchema();
}

export function normalizeFinanceData(raw: unknown): FinanceData {
  if (!raw || typeof raw !== 'object') return createDefaultFinanceData();
  const obj = raw as Record<string, unknown>;
  const schema = normalizeFinanceSchema(obj.schema);
  const years: Record<string, FinanceYearData> = {};
  if (obj.years && typeof obj.years === 'object') {
    for (const [k, v] of Object.entries(obj.years as Record<string, unknown>).slice(
      0,
      25
    )) {
      if (!/^\d{4}$/.test(k)) continue;
      years[k] = normalizeYearData(v);
    }
  }
  if (Object.keys(years).length === 0) {
    years['2026'] = createSample2026YearData();
  }
  const selectedYearRaw =
    typeof obj.selectedYear === 'number' &&
    obj.selectedYear >= 2000 &&
    obj.selectedYear <= 2100
      ? Math.trunc(obj.selectedYear)
      : 2026;
  const selectedYear = years[String(selectedYearRaw)]
    ? selectedYearRaw
    : Number(Object.keys(years).sort()[0]);
  const cutoffMonth =
    typeof obj.cutoffMonth === 'number' &&
    obj.cutoffMonth >= 0 &&
    obj.cutoffMonth <= 11
      ? Math.trunc(obj.cutoffMonth)
      : 11;
  const summaryMonth =
    typeof obj.summaryMonth === 'number' &&
    obj.summaryMonth >= 0 &&
    obj.summaryMonth <= 11
      ? Math.trunc(obj.summaryMonth)
      : 10;
  const overallBasis: FinanceOverallBasis =
    typeof obj.overallBasis === 'string' &&
    VALID_BASES.has(obj.overallBasis as FinanceOverallBasis)
      ? (obj.overallBasis as FinanceOverallBasis)
      : 'accumulated';

  return {
    schemaVersion: 2,
    selectedYear,
    cutoffMonth,
    overallBasis,
    summaryMonth,
    isDemoData: obj.isDemoData === true,
    schema,
    years,
  };
}

export function getStartEntry(yrObj: FinanceYearData, itemId: string): FinanceEntry {
  return normalizeEntry(yrObj.startStocktake?.entries?.[itemId]);
}

export function getEndEntry(
  yrObj: FinanceYearData,
  itemId: string,
  recordedFallback = 0
): FinanceEntry {
  const raw = yrObj.endStocktake?.entries?.[itemId];
  if (raw && typeof raw === 'object') {
    return normalizeEntry(raw);
  }
  const legacyAdj = yrObj.endStocktake?.adjustments?.[itemId];
  if (typeof legacyAdj === 'number' && legacyAdj !== 0) {
    return {
      amount: round2(recordedFallback + legacyAdj),
      remark: '',
      hasActual: true,
    };
  }
  return { amount: 0, remark: '', hasActual: false };
}

export function computeAutoSaving(
  schema: FinanceSubcat[],
  yrObj: FinanceYearData,
  monthIdx: number
): number {
  if (monthIdx < 0 || monthIdx > 11) return 0;
  const monthMap = yrObj.months?.[String(monthIdx)] || {};
  let income = 0;
  let outflow = 0;
  for (const sub of schema) {
    if (sub.group === 'non_liquid_assets') continue;
    for (const item of sub.items) {
      if (isAutoSavingItem(item.id)) continue;
      const amt = normalizeEntry(monthMap[item.id]).amount;
      if (sub.group === 'income') income += amt;
      else if (sub.group === 'liquid_assets' || sub.group === 'liabilities') {
        outflow += amt;
      }
    }
  }
  return round2(income - outflow);
}

export function getPeriodEntry(
  schema: FinanceSubcat[],
  yrObj: FinanceYearData,
  period: number,
  itemId: string,
  recordedFallback = 0
): FinanceEntry {
  if (period === -1) return getStartEntry(yrObj, itemId);
  if (period === 12) return getEndEntry(yrObj, itemId, recordedFallback);
  if (isAutoSavingItem(itemId)) {
    return {
      amount: computeAutoSaving(schema, yrObj, period),
      remark: '',
      auto: true,
    };
  }
  return normalizeEntry(yrObj.months?.[String(period)]?.[itemId]);
}

export function computeRecordedTotal(
  schema: FinanceSubcat[],
  yrObj: FinanceYearData,
  itemId: string
): number {
  let total = getStartEntry(yrObj, itemId).amount;
  for (let m = 0; m < 12; m++) {
    total += getPeriodEntry(schema, yrObj, m, itemId).amount;
  }
  return round2(total);
}

export function computeFinanceAnalytics(
  data: FinanceData,
  cutoffOverride?: number
): FinanceAnalytics {
  const cutoffMonth =
    cutoffOverride !== undefined
      ? Math.max(0, Math.min(11, cutoffOverride))
      : Math.max(0, Math.min(11, data.cutoffMonth));
  const summaryMonth = Math.max(0, Math.min(11, data.summaryMonth));
  const yrObj = data.years[String(data.selectedYear)] || createEmptyYearData();

  const makeGroup = (id: FinanceGroupId): ComputedFinanceGroup => ({
    id,
    name: FINANCE_GROUPS[id].name,
    color: FINANCE_GROUPS[id].color,
    totalBar: 0,
    opening: 0,
    ytd: 0,
    monthTotal: 0,
    fullYear: 0,
    adj: 0,
    fullEoyDiff: 0,
    closing: 0,
    accumulated: 0,
    monthlySeries: Array(12).fill(0),
    subcats: [],
  });

  const groups: Record<FinanceGroupId, ComputedFinanceGroup> = {
    income: makeGroup('income'),
    liquid_assets: makeGroup('liquid_assets'),
    non_liquid_assets: makeGroup('non_liquid_assets'),
    liabilities: makeGroup('liabilities'),
  };

  let activeEntriesCount = 0;

  for (const sub of data.schema) {
    let subOpening = 0;
    let subYtd = 0;
    let subMonth = 0;
    let subFullYear = 0;
    let subAdj = 0;
    let subFullDiff = 0;
    const subSeries = Array(12).fill(0);
    const items: ComputedFinanceItem[] = [];
    const carry = isAssetGroup(sub.group);

    for (const item of sub.items) {
      const startEntry = getStartEntry(yrObj, item.id);
      const opening = carry ? startEntry.amount : 0;
      const openingRemark = carry ? startEntry.remark : '';
      let ytd = 0;
      let fullYear = 0;
      let activeMonths = 0;
      const remarksList: { month: string; remark: string; amount: number }[] = [];
      const monthly: FinanceEntry[] = [];

      for (let m = 0; m < 12; m++) {
        const entry = getPeriodEntry(data.schema, yrObj, m, item.id);
        monthly.push(entry);
        fullYear += entry.amount;
        subSeries[m] += entry.amount;
        if (entry.amount !== 0 || entry.remark) activeEntriesCount++;
        if (m <= cutoffMonth) {
          ytd += entry.amount;
          if (entry.amount !== 0) activeMonths++;
          if (entry.remark) {
            remarksList.push({
              month: MONTHS_SHORT[m],
              remark: entry.remark,
              amount: entry.amount,
            });
          }
        }
      }

      const recorded = round2(opening + fullYear);
      const eoyEntry = carry ? getEndEntry(yrObj, item.id, recorded) : { amount: 0, remark: '', hasActual: false };
      const eoyDiff = eoyEntry.hasActual ? round2(eoyEntry.amount - recorded) : 0;
      const adj = cutoffMonth === 11 ? eoyDiff : 0;
      const monthVal = monthly[summaryMonth]?.amount || 0;
      const monthRemark = monthly[summaryMonth]?.remark || '';
      const accumulated = round2(opening + ytd + adj);
      const closing = round2(recorded + eoyDiff);
      const barValue =
        data.overallBasis === 'ytd_only'
          ? ytd
          : data.overallBasis === 'monthly'
            ? monthVal
            : accumulated;

      subOpening += opening;
      subYtd += ytd;
      subMonth += monthVal;
      subFullYear += fullYear;
      subAdj += adj;
      subFullDiff += eoyDiff;

      items.push({
        id: item.id,
        name: item.name,
        locked: !!item.locked || isAutoSavingItem(item.id),
        opening,
        openingRemark,
        ytd: round2(ytd),
        monthVal: round2(monthVal),
        monthRemark,
        fullYear: round2(fullYear),
        recorded,
        eoyHasActual: !!eoyEntry.hasActual,
        eoyActual: eoyEntry.amount,
        eoyRemark: eoyEntry.remark,
        eoySplits: eoyEntry.splits || [],
        eoyDiff,
        adj,
        accumulated,
        closing,
        barValue: round2(barValue),
        activeMonths,
        remarksList,
        monthly,
      });
    }

    const subAccumulated = round2(subOpening + subYtd + subAdj);
    const subClosing = round2(subOpening + subFullYear + subFullDiff);
    const subBar =
      data.overallBasis === 'ytd_only'
        ? round2(subYtd)
        : data.overallBasis === 'monthly'
          ? round2(subMonth)
          : subAccumulated;

    const computedSub: ComputedFinanceSubcat = {
      id: sub.id,
      group: sub.group,
      name: sub.name,
      entryLabel: sub.entryLabel,
      color: sub.color,
      carryOpening: sub.carryOpening,
      opening: round2(subOpening),
      ytd: round2(subYtd),
      monthVal: round2(subMonth),
      fullYear: round2(subFullYear),
      recorded: round2(subOpening + subFullYear),
      eoyDiff: round2(subFullDiff),
      adj: round2(subAdj),
      accumulated: subAccumulated,
      closing: subClosing,
      barValue: subBar,
      monthlySeries: subSeries.map(round2),
      items,
    };

    const g = groups[sub.group];
    g.opening = round2(g.opening + computedSub.opening);
    g.ytd = round2(g.ytd + computedSub.ytd);
    g.monthTotal = round2(g.monthTotal + computedSub.monthVal);
    g.fullYear = round2(g.fullYear + computedSub.fullYear);
    g.adj = round2(g.adj + computedSub.adj);
    g.fullEoyDiff = round2(g.fullEoyDiff + computedSub.eoyDiff);
    g.accumulated = round2(g.accumulated + computedSub.accumulated);
    g.closing = round2(g.closing + computedSub.closing);
    g.totalBar = round2(g.totalBar + Math.max(0, computedSub.barValue));
    for (let m = 0; m < 12; m++) {
      g.monthlySeries[m] = round2(g.monthlySeries[m] + computedSub.monthlySeries[m]);
    }
    g.subcats.push(computedSub);
  }

  const liquidTotal = groups.liquid_assets.accumulated;
  const nonLiquidTotal = groups.non_liquid_assets.accumulated;
  const netAssetsTotal = round2(liquidTotal + nonLiquidTotal);
  const netAssetsYtd = round2(groups.liquid_assets.ytd + groups.non_liquid_assets.ytd);
  const ytdIncome = groups.income.ytd;
  const ytdOutflow = groups.liabilities.ytd;
  const netCashSavings = round2(ytdIncome - ytdOutflow);
  const savingsRate = ytdIncome > 0 ? round2((netCashSavings / ytdIncome) * 100) : 0;

  return {
    yrObj,
    groups,
    activeEntriesCount,
    summaryMonth,
    cutoffMonth,
    netAssetsTotal,
    netAssetsYtd,
    liquidTotal,
    nonLiquidTotal,
    ytdIncome,
    ytdOutflow,
    netCashSavings,
    savingsRate,
    monthlyIncome: groups.income.monthTotal,
    monthlyOutflow: groups.liabilities.monthTotal,
  };
}

function escapeCsvCell(val: string | number): string {
  const s = String(val ?? '');
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function buildFinanceCsv(data: FinanceData): string {
  const year = data.selectedYear;
  const yrObj = data.years[String(year)] || createEmptyYearData();
  const rows: (string | number)[][] = [
    ['Category', 'Subcategory', 'Breakdown', `From ${year - 1}`, ...MONTHS_SHORT, 'EOY Consolidation'],
  ];
  for (const sub of data.schema) {
    const groupName = getGroupName(sub.group);
    const carry = isAssetGroup(sub.group);
    for (const item of sub.items) {
      const auto = isAutoSavingItem(item.id);
      const opening = carry ? getStartEntry(yrObj, item.id).amount : 0;
      let total = opening;
      const monthVals: string[] = [];
      for (let m = 0; m < 12; m++) {
        const amt = getPeriodEntry(data.schema, yrObj, m, item.id).amount;
        total += amt;
        monthVals.push(!auto && amt !== 0 ? String(amt) : '');
      }
      const recorded = round2(total);
      const eoy = carry ? getEndEntry(yrObj, item.id, recorded) : { hasActual: false, amount: 0 };
      rows.push([
        groupName,
        sub.name,
        item.name,
        carry && opening !== 0 ? String(opening) : '',
        ...monthVals,
        carry && eoy.hasActual ? String(eoy.amount) : '',
      ]);
    }
  }
  return rows.map((r) => r.map(escapeCsvCell).join(',')).join('\r\n');
}

export function downloadFinanceCsv(data: FinanceData): void {
  const csv = buildFinanceCsv(data);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `finance-ledger-${data.selectedYear}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function normToken(s: string): string {
  return String(s ?? '')
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, ' ');
}

function parseGroupToken(s: string): FinanceGroupId | '' {
  const t = normToken(s);
  if (t === 'income' || t === 'inflow' || t === 'inflows') return 'income';
  if (t === 'liquid asset' || t === 'liquid assets' || t === 'liquid') return 'liquid_assets';
  if (
    t === 'non liquid asset' ||
    t === 'non liquid assets' ||
    t === 'non-liquid asset' ||
    t === 'non-liquid'
  ) {
    return 'non_liquid_assets';
  }
  if (t === 'liabilities' || t === 'liability' || t === 'spending' || t === 'expenses' || t === 'outflow') {
    return 'liabilities';
  }
  return '';
}

function parsePeriodHeader(header: string, year: number): number | null {
  const h = String(header ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
  if (!h) return null;
  const prev = String(year - 1);
  if (
    /^from\s+\d{4}\b/.test(h) ||
    h === prev ||
    h === `${prev} balance` ||
    /^(opening|opening balance|start balance|starting balance|initial balance|carry over|carryover|carry forward|brought forward|b\/f|prev year|previous year)(?:\s*\(\$\))?$/.test(h)
  ) {
    return -1;
  }
  if (
    /^(eoy|eoy stocktake|eoy consolidation|eoy actual|eoy balance|eoy total|end of year|year end|year-end|consolidation|closing|closing balance|stocktake)(?:\s+\d{4})?(?:\s*\(\$\))?$/.test(h)
  ) {
    return 12;
  }
  for (let m = 0; m < 12; m++) {
    const short = MONTHS_SHORT[m].toLowerCase();
    const full = MONTHS_FULL[m].toLowerCase();
    if (
      h === short ||
      h === full ||
      h.startsWith(short + ' ') ||
      h.startsWith(full + ' ') ||
      h.endsWith(' ' + short) ||
      h.endsWith(' ' + full)
    ) {
      return m;
    }
  }
  const iso = h.match(/^20\d{2}[-/](\d{1,2})(?:[-/]\d{1,2})?$/);
  if (iso) {
    const m = parseInt(iso[1], 10);
    if (m >= 1 && m <= 12) return m - 1;
  }
  return null;
}

export function parseDelimitedRows(text: string): string[][] {
  const cleaned = String(text || '').replace(/^\uFEFF/, '');
  const firstLine = cleaned.split(/\r?\n/).find((l) => l.trim().length > 0) || '';
  const countDelim = (line: string, delim: string) => {
    let inQuotes = false;
    let count = 0;
    for (let i = 0; i < line.length; i++) {
      if (line[i] === '"') inQuotes = !inQuotes;
      else if (!inQuotes && line[i] === delim) count++;
    }
    return count;
  };
  const tabs = countDelim(firstLine, '\t');
  const commas = countDelim(firstLine, ',');
  const semis = countDelim(firstLine, ';');
  const delim = tabs > 0 && tabs >= commas ? '\t' : semis > commas ? ';' : ',';

  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;
  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (inQuotes) {
      if (ch === '"') {
        if (cleaned[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delim) {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && cleaned[i + 1] === '\n') i++;
      row.push(cell.trim());
      if (row.some((c) => c !== '')) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  row.push(cell.trim());
  if (row.some((c) => c !== '')) rows.push(row);
  return rows;
}

export interface CsvImportPreview {
  matchedRows: number;
  updatedCells: number;
  detectedPeriods: number[];
  newItemNames: string[];
  apply: (current: FinanceData, targetYear: number, writeMode: 'merge' | 'replace') => FinanceData;
}

export function previewFinanceCsvImport(
  csvText: string,
  baseData: FinanceData,
  targetYear: number
): CsvImportPreview | { error: string } {
  const rows = parseDelimitedRows(csvText);
  if (rows.length < 2) {
    return { error: 'CSV needs a header row and at least one data row.' };
  }
  const headers = rows[0];
  let catCol = -1;
  let subCol = -1;
  let itemCol = -1;
  const periodCols: { col: number; period: number }[] = [];

  headers.forEach((h, idx) => {
    const t = normToken(h);
    if (t === 'category' || t === 'group') catCol = idx;
    else if (t === 'subcategory' || t === 'sub category') subCol = idx;
    else if (t === 'breakdown' || t === 'item' || t === 'line item' || t === 'name') itemCol = idx;
    else {
      const p = parsePeriodHeader(h, targetYear);
      if (p !== null) periodCols.push({ col: idx, period: p });
    }
  });

  if (periodCols.length === 0) {
    return { error: 'No recognizable period columns (e.g. From 2025, Jan..Dec, EOY Consolidation) found.' };
  }
  if (itemCol < 0 && subCol < 0) {
    return { error: 'Expected Category, Subcategory, and Breakdown columns.' };
  }

  let matchedRows = 0;
  let updatedCells = 0;
  const newItems = new Set<string>();
  const detectedPeriods = Array.from(new Set(periodCols.map((p) => p.period))).sort((a, b) => a - b);

  interface PlannedRow {
    group: FinanceGroupId | '';
    subName: string;
    itemName: string;
    values: { period: number; amount: number }[];
  }
  const planned: PlannedRow[] = [];

  for (let r = 1; r < rows.length; r++) {
    const row = rows[r];
    const group = catCol >= 0 ? parseGroupToken(row[catCol] || '') : '';
    const subName = subCol >= 0 ? String(row[subCol] || '').trim() : '';
    const itemName = itemCol >= 0 ? String(row[itemCol] || '').trim() : subName;
    if (!itemName) continue;

    const values: { period: number; amount: number }[] = [];
    for (const pc of periodCols) {
      const rawCell = String(row[pc.col] ?? '').trim();
      if (!rawCell || rawCell === '-' || rawCell === '—' || rawCell === '–') continue;
      values.push({ period: pc.period, amount: parseMoney(rawCell) });
    }
    if (values.length === 0) continue;

    matchedRows++;
    updatedCells += values.length;
    planned.push({ group, subName, itemName, values });

    const matchedExisting = baseData.schema.some((s) =>
      (!subName || normToken(s.name) === normToken(subName)) &&
      s.items.some((i) => normToken(i.name) === normToken(itemName))
    );
    if (!matchedExisting) newItems.add(itemName);
  }

  if (planned.length === 0) {
    return { error: 'No numeric values found to import.' };
  }

  return {
    matchedRows,
    updatedCells,
    detectedPeriods,
    newItemNames: Array.from(newItems),
    apply: (current, year, writeMode) => {
      const nextSchema: FinanceSubcat[] = JSON.parse(JSON.stringify(current.schema));
      const nextYears: Record<string, FinanceYearData> = { ...current.years };
      const yrObj: FinanceYearData = JSON.parse(
        JSON.stringify(nextYears[String(year)] || createEmptyYearData())
      );
      const today = new Date().toISOString().slice(0, 10);

      if (writeMode === 'replace') {
        for (const p of detectedPeriods) {
          if (p === -1) yrObj.startStocktake = { lockedAt: today, entries: {} };
          else if (p === 12) yrObj.endStocktake = { lockedAt: today, entries: {}, adjustments: {} };
          else yrObj.months[String(p)] = {};
        }
      }

      for (const pr of planned) {
        let sub =
          nextSchema.find(
            (s) =>
              (!pr.group || s.group === pr.group) &&
              normToken(s.name) === normToken(pr.subName)
          ) ||
          nextSchema.find((s) =>
            s.items.some((i) => normToken(i.name) === normToken(pr.itemName))
          );

        if (!sub) {
          const targetGroup: FinanceGroupId = pr.group || 'liabilities';
          const palette = GROUP_PALETTES[targetGroup];
          const newSubId = `sub_${Date.now().toString(36)}_${Math.floor(Math.random() * 1000)}`;
          sub = {
            id: newSubId,
            group: targetGroup,
            name: pr.subName || 'Imported',
            entryLabel: pr.subName || 'Imported',
            color: palette[nextSchema.length % palette.length],
            carryOpening: isAssetGroup(targetGroup),
            items: [],
          };
          nextSchema.push(sub);
        }

        let item = sub.items.find((i) => normToken(i.name) === normToken(pr.itemName));
        if (!item) {
          item = {
            id: `${sub.id}_${Date.now().toString(36)}_${Math.floor(Math.random() * 10000)}`,
            name: pr.itemName,
          };
          sub.items.push(item);
        }

        if (isAutoSavingItem(item.id)) continue;

        for (const val of pr.values) {
          if (val.period === -1) {
            if (!isAssetGroup(sub.group)) continue;
            yrObj.startStocktake.entries[item.id] = {
              amount: val.amount,
              remark: yrObj.startStocktake.entries[item.id]?.remark || '',
            };
            yrObj.startStocktake.lockedAt = today;
          } else if (val.period === 12) {
            if (!isAssetGroup(sub.group)) continue;
            yrObj.endStocktake.entries[item.id] = {
              amount: val.amount,
              remark: yrObj.endStocktake.entries[item.id]?.remark || '',
              hasActual: true,
            };
            yrObj.endStocktake.lockedAt = today;
          } else {
            const slot = yrObj.months[String(val.period)] || {};
            slot[item.id] = {
              amount: val.amount,
              remark: slot[item.id]?.remark || '',
            };
            yrObj.months[String(val.period)] = slot;
          }
        }
      }

      nextYears[String(year)] = yrObj;
      return {
        ...current,
        selectedYear: year,
        schema: nextSchema,
        years: nextYears,
        isDemoData: false,
      };
    },
  };
}
