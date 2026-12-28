import type {
  ExpenseCategory,
  ExpenseCategorySlice,
  ExpenseData,
  ExpenseEntry,
  MonthExpenseSummary,
} from '../types/expense';

export const EXPENSE_CATEGORIES: ReadonlyArray<{
  key: ExpenseCategory;
  color: string;
}> = [
  { key: 'Food & Dining', color: '#F97316' },
  { key: 'Transport', color: '#0EA5E9' },
  { key: 'Groceries', color: '#10B981' },
  { key: 'Shopping', color: '#8B5CF6' },
  { key: 'Bills & Utilities', color: '#3B82F6' },
  { key: 'Entertainment', color: '#EC4899' },
  { key: 'Health', color: '#14B8A6' },
  { key: 'Others', color: '#64748B' },
] as const;

const CATEGORY_COLOR_MAP = new Map<ExpenseCategory, string>(
  EXPENSE_CATEGORIES.map((c) => [c.key, c.color])
);

const VALID_CATEGORIES = new Set<ExpenseCategory>(
  EXPENSE_CATEGORIES.map((c) => c.key)
);

const MONTH_NAMES_FULL = [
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

const MONTH_NAMES_SHORT = [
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

export function round2(n: number): number {
  return Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;
}

export function getCategoryColor(category: ExpenseCategory): string {
  return CATEGORY_COLOR_MAP.get(category) ?? '#64748B';
}

export function isValidExpenseCategory(val: unknown): val is ExpenseCategory {
  return typeof val === 'string' && VALID_CATEGORIES.has(val as ExpenseCategory);
}

export function inferExpenseCategory(remark: string): ExpenseCategory {
  const r = remark.toLowerCase();
  if (
    /\b(lunch|dinner|breakfast|brunch|food|cafe|coffee|tea|kopi|hawker|grabfood|deliveroo|foodpanda|restaurant|meal|snack|supper|drink|boba|bubble|mcd|kfc|sushi|ramen|rice|noodle|bread)\b/.test(
      r
    )
  ) {
    return 'Food & Dining';
  }
  if (
    /\b(mrt|bus|ez-?link|simplygo|grab|gojek|tada|taxi|cab|ride|uber|petrol|fuel|parking|erp|train|flight|transport)\b/.test(
      r
    )
  ) {
    return 'Transport';
  }
  if (
    /\b(ntuc|fairprice|cold storage|sheng siong|giant|redmart|mart|grocer|supermarket|market|veggie|fruit|milk|egg)\b/.test(
      r
    )
  ) {
    return 'Groceries';
  }
  if (
    /\b(bill|sp group|electric|water|gas|telco|singtel|starhub|m1|giga|circles|simba|internet|wifi|broadband|netflix|spotify|icloud|subscription|rent|mortgage|insurance|tax|utility|utilities)\b/.test(
      r
    )
  ) {
    return 'Bills & Utilities';
  }
  if (
    /\b(clinic|doctor|hospital|dental|dentist|pharmacy|guardian|watsons|medicine|meds|panadol|vitamin|gym|fitness|health|checkup|therapy)\b/.test(
      r
    )
  ) {
    return 'Health';
  }
  if (
    /\b(movie|cinema|gv|cathay|shaw|concert|game|steam|playstation|switch|ticket|travel|hotel|holiday|karaoke|bar|pub|club|hobby|book|sport)\b/.test(
      r
    )
  ) {
    return 'Entertainment';
  }
  if (
    /\b(shopee|lazada|amazon|uniqlo|zara|nike|adidas|clothes|shoe|bag|shirt|pants|electronics|apple|gadget|phone|laptop|furniture|ikea|shop|mall|gift|cosmetic|skincare)\b/.test(
      r
    )
  ) {
    return 'Shopping';
  }
  return 'Others';
}

export function currentDateIso(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function currentMonthKey(): string {
  return currentDateIso().slice(0, 7);
}

export function isValidMonthKey(val: unknown): val is string {
  return typeof val === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(val);
}

export function isValidDateIso(val: unknown): val is string {
  return typeof val === 'string' && /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(val);
}

export function monthKeyOf(dateIso: string): string {
  return isValidDateIso(dateIso) ? dateIso.slice(0, 7) : currentMonthKey();
}

export function formatMonthLabel(monthKey: string): string {
  if (!isValidMonthKey(monthKey)) return monthKey;
  const [y, m] = monthKey.split('-').map(Number);
  return `${MONTH_NAMES_FULL[m - 1]} ${y}`;
}

export function formatShortDate(dateIso: string): string {
  if (!isValidDateIso(dateIso)) return dateIso;
  const [, m, d] = dateIso.split('-').map(Number);
  return `${d} ${MONTH_NAMES_SHORT[m - 1]}`;
}

export function defaultDateForMonth(monthKey: string): string {
  const today = currentDateIso();
  if (today.slice(0, 7) === monthKey) return today;
  return `${monthKey}-01`;
}

export function shiftMonthKey(monthKey: string, deltaMonths: number): string {
  const base = isValidMonthKey(monthKey) ? monthKey : currentMonthKey();
  const [y, m] = base.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + deltaMonths, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

/**
 * Returns sorted (latest first) month dropdown options combining:
 * - Current month plus 11 previous months and 1 next month
 * - Selected month
 * - Every month that contains at least one saved entry
 */
export function getMonthOptions(entries: ExpenseEntry[], selectedMonth: string): string[] {
  const set = new Set<string>();
  const nowKey = currentMonthKey();
  for (let i = -11; i <= 1; i++) {
    set.add(shiftMonthKey(nowKey, i));
  }
  if (isValidMonthKey(selectedMonth)) {
    set.add(selectedMonth);
  }
  for (const e of entries) {
    if (isValidDateIso(e.date)) {
      set.add(e.date.slice(0, 7));
    }
  }
  return Array.from(set).sort((a, b) => b.localeCompare(a));
}

export function formatSgd(amount: number, opts?: { showSign?: boolean }): string {
  const rounded = round2(amount);
  const absFormatted = Math.abs(rounded).toLocaleString('en-SG', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  if (rounded < 0) return `-S$${absFormatted}`;
  if (opts?.showSign && rounded > 0) return `+S$${absFormatted}`;
  return `S$${absFormatted}`;
}

export function formatSgdCompact(amount: number): string {
  const rounded = round2(amount);
  const absVal = Math.abs(rounded);
  const sign = rounded < 0 ? '-' : '';
  if (absVal >= 10000) {
    return `${sign}S$${(absVal / 1000).toFixed(1)}k`;
  }
  const hasCents = Math.abs(absVal - Math.round(absVal)) > 0.004;
  return `${sign}S$${absVal.toLocaleString('en-SG', {
    minimumFractionDigits: hasCents ? 2 : 0,
    maximumFractionDigits: hasCents ? 2 : 0,
  })}`;
}

export function makeExpenseId(): string {
  return `exp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function createDefaultExpenseData(): ExpenseData {
  return {
    selectedMonth: currentMonthKey(),
    entries: [],
  };
}

export function normalizeExpenseEntry(raw: unknown): ExpenseEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim().slice(0, 128) : makeExpenseId();
  const date = isValidDateIso(obj.date) ? obj.date : currentDateIso();
  const numAmount = typeof obj.amount === 'number' ? obj.amount : Number(obj.amount);
  if (!Number.isFinite(numAmount) || numAmount === 0) return null;
  const amount = round2(numAmount);
  const remark = typeof obj.remark === 'string' ? obj.remark.trim().slice(0, 300) : '';
  const category: ExpenseCategory = isValidExpenseCategory(obj.category)
    ? obj.category
    : amount > 0
      ? inferExpenseCategory(remark)
      : 'Others';
  const createdAt = typeof obj.createdAt === 'number' && Number.isFinite(obj.createdAt) ? obj.createdAt : Date.now();
  const updatedAt = typeof obj.updatedAt === 'number' && Number.isFinite(obj.updatedAt) ? obj.updatedAt : createdAt;
  return {
    id,
    date,
    amount,
    category,
    remark,
    createdAt,
    updatedAt,
  };
}

export function normalizeExpenseData(raw: unknown): ExpenseData {
  if (!raw || typeof raw !== 'object') return createDefaultExpenseData();
  const obj = raw as Record<string, unknown>;
  const selectedMonth = isValidMonthKey(obj.selectedMonth) ? obj.selectedMonth : currentMonthKey();
  const rawEntries = Array.isArray(obj.entries) ? obj.entries : [];
  const entries: ExpenseEntry[] = [];
  for (const item of rawEntries.slice(0, 1500)) {
    const clean = normalizeExpenseEntry(item);
    if (clean) entries.push(clean);
  }
  return { selectedMonth, entries };
}

export function computeMonthSummary(entries: ExpenseEntry[], monthKey: string): MonthExpenseSummary {
  const monthEntries = entries
    .filter((e) => e.date.startsWith(`${monthKey}-`))
    .sort((a, b) => {
      const byDate = b.date.localeCompare(a.date);
      if (byDate !== 0) return byDate;
      return (b.createdAt || 0) - (a.createdAt || 0);
    });

  let spending = 0;
  let income = 0;
  const catMap = new Map<ExpenseCategory, { amount: number; count: number }>();

  for (const e of monthEntries) {
    if (e.amount > 0) {
      spending += e.amount;
      const cat: ExpenseCategory = isValidExpenseCategory(e.category) ? e.category : 'Others';
      const cur = catMap.get(cat) || { amount: 0, count: 0 };
      cur.amount = round2(cur.amount + e.amount);
      cur.count += 1;
      catMap.set(cat, cur);
    } else if (e.amount < 0) {
      income += Math.abs(e.amount);
    }
  }

  spending = round2(spending);
  income = round2(income);
  const net = round2(spending - income);

  const categorySlices: ExpenseCategorySlice[] = Array.from(catMap.entries())
    .map(([category, info]) => ({
      category,
      amount: info.amount,
      percent: spending > 0 ? Math.round((info.amount / spending) * 1000) / 10 : 0,
      color: getCategoryColor(category),
      count: info.count,
    }))
    .sort((a, b) => b.amount - a.amount);

  return {
    monthKey,
    spending,
    income,
    net,
    sortedEntries: monthEntries,
    categorySlices,
  };
}
