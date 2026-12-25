export type FinanceGroupId =
  | 'income'
  | 'liquid_assets'
  | 'non_liquid_assets'
  | 'liabilities';

export type FinanceOverallBasis = 'accumulated' | 'ytd_only' | 'monthly';

export interface FinanceSplitItem {
  label: string;
  amount: number;
}

export interface FinanceEntry {
  amount: number;
  remark: string;
  splits?: FinanceSplitItem[];
  hasActual?: boolean;
  auto?: boolean;
}

export interface FinanceSubcatItem {
  id: string;
  name: string;
  locked?: boolean;
}

export interface FinanceSubcat {
  id: string;
  group: FinanceGroupId;
  name: string;
  entryLabel: string;
  color: string;
  carryOpening: boolean;
  items: FinanceSubcatItem[];
}

export interface FinanceYearData {
  startStocktake: {
    lockedAt: string | null;
    entries: Record<string, FinanceEntry>;
  };
  months: Record<string, Record<string, FinanceEntry>>;
  endStocktake: {
    lockedAt: string | null;
    entries: Record<string, FinanceEntry>;
    adjustments: Record<string, number>;
  };
}

export interface FinanceData {
  schemaVersion: number;
  selectedYear: number;
  cutoffMonth: number;
  overallBasis: FinanceOverallBasis;
  summaryMonth: number;
  isDemoData: boolean;
  schema: FinanceSubcat[];
  years: Record<string, FinanceYearData>;
}

export interface ComputedFinanceItem {
  id: string;
  name: string;
  locked: boolean;
  opening: number;
  openingRemark: string;
  ytd: number;
  monthVal: number;
  monthRemark: string;
  fullYear: number;
  recorded: number;
  eoyHasActual: boolean;
  eoyActual: number;
  eoyRemark: string;
  eoySplits: FinanceSplitItem[];
  eoyDiff: number;
  adj: number;
  accumulated: number;
  closing: number;
  barValue: number;
  activeMonths: number;
  remarksList: { month: string; remark: string; amount: number }[];
  monthly: FinanceEntry[];
}

export interface ComputedFinanceSubcat {
  id: string;
  group: FinanceGroupId;
  name: string;
  entryLabel: string;
  color: string;
  carryOpening: boolean;
  opening: number;
  ytd: number;
  monthVal: number;
  fullYear: number;
  recorded: number;
  eoyDiff: number;
  adj: number;
  accumulated: number;
  closing: number;
  barValue: number;
  monthlySeries: number[];
  items: ComputedFinanceItem[];
}

export interface ComputedFinanceGroup {
  id: FinanceGroupId;
  name: string;
  color: string;
  totalBar: number;
  opening: number;
  ytd: number;
  monthTotal: number;
  fullYear: number;
  adj: number;
  fullEoyDiff: number;
  closing: number;
  accumulated: number;
  monthlySeries: number[];
  subcats: ComputedFinanceSubcat[];
}

export interface FinanceAnalytics {
  yrObj: FinanceYearData;
  groups: Record<FinanceGroupId, ComputedFinanceGroup>;
  activeEntriesCount: number;
  summaryMonth: number;
  cutoffMonth: number;
  netAssetsTotal: number;
  netAssetsYtd: number;
  liquidTotal: number;
  nonLiquidTotal: number;
  ytdIncome: number;
  ytdOutflow: number;
  netCashSavings: number;
  savingsRate: number;
  monthlyIncome: number;
  monthlyOutflow: number;
}
