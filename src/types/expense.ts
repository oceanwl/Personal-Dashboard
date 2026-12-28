export type ExpenseCategory =
  | 'Food & Dining'
  | 'Transport'
  | 'Groceries'
  | 'Shopping'
  | 'Bills & Utilities'
  | 'Entertainment'
  | 'Health'
  | 'Others';

export interface ExpenseEntry {
  id: string;
  /** ISO date string: YYYY-MM-DD */
  date: string;
  /** Amount in SGD. Positive = spending, Negative = income / refund / offset. */
  amount: number;
  /** Spending category (used when amount > 0). Ignored visually when amount < 0. */
  category: ExpenseCategory;
  /** Short remark describing the entry */
  remark: string;
  createdAt: number;
  updatedAt: number;
}

export interface ExpenseData {
  /** Selected month key in YYYY-MM format */
  selectedMonth: string;
  entries: ExpenseEntry[];
}

export interface ExpenseCategorySlice {
  category: ExpenseCategory;
  amount: number;
  /** Share of total positive spending (0..100) */
  percent: number;
  color: string;
  count: number;
}

export interface MonthExpenseSummary {
  monthKey: string;
  /** Total positive spending in SGD */
  spending: number;
  /** Total income / offsets in SGD (sum of abs(negative amounts)) */
  income: number;
  /** Total net amount = spending - income (center of donut chart) */
  net: number;
  /** Entries for the selected month, sorted latest (top) to oldest (bottom) */
  sortedEntries: ExpenseEntry[];
  /** Positive spending breakdown grouped by category, sorted largest first */
  categorySlices: ExpenseCategorySlice[];
}
