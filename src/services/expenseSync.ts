import type { ExpenseData, ExpenseEntry } from '../types/expense';
import { createDefaultExpenseData, normalizeExpenseData } from '../utils/expense';
import { requireSupabase } from './supabase';

const CHUNK_SIZE = 200;
const LEGACY_CACHE_KEY = 'wt_expenses_cache_v1';
const CACHE_PREFIX = 'wt_supa_expenses_v1_';
const DIRTY_PREFIX = 'wt_supa_expenses_dirty_v1_';

export interface ExpenseSyncBaseline {
  selectedMonth: string;
  entries: Map<string, string>;
}

function getCacheKey(userId?: string): string {
  return userId ? `${CACHE_PREFIX}${userId}` : LEGACY_CACHE_KEY;
}

export function loadLocalExpenseCache(userId?: string): {
  data: ExpenseData;
  dirty: boolean;
} {
  try {
    const dirty = userId ? localStorage.getItem(`${DIRTY_PREFIX}${userId}`) === '1' : false;
    const raw =
      (userId && localStorage.getItem(getCacheKey(userId))) ||
      localStorage.getItem(LEGACY_CACHE_KEY);
    if (!raw) return { data: createDefaultExpenseData(), dirty: false };
    return { data: normalizeExpenseData(JSON.parse(raw)), dirty };
  } catch {
    return { data: createDefaultExpenseData(), dirty: false };
  }
}

export function saveLocalExpenseCache(
  data: ExpenseData,
  userId?: string,
  dirty?: boolean
): void {
  try {
    const serialized = JSON.stringify(data);
    localStorage.setItem(getCacheKey(userId), serialized);
    localStorage.setItem(LEGACY_CACHE_KEY, serialized);
    if (userId && dirty !== undefined) {
      if (dirty) {
        localStorage.setItem(`${DIRTY_PREFIX}${userId}`, '1');
      } else {
        localStorage.removeItem(`${DIRTY_PREFIX}${userId}`);
      }
    }
  } catch {
    // Ignore storage quota errors
  }
}

function buildExpenseRow(userId: string, entry: ExpenseEntry) {
  return {
    user_id: userId,
    id: String(entry.id),
    entry_date: String(entry.date),
    amount: Number(entry.amount) || 0,
    category: entry.category || 'Others',
    remark: entry.remark || '',
    created_at:
      typeof entry.createdAt === 'number' && Number.isFinite(entry.createdAt)
        ? Math.round(entry.createdAt)
        : Date.now(),
    updated_at:
      typeof entry.updatedAt === 'number' && Number.isFinite(entry.updatedAt)
        ? Math.round(entry.updatedAt)
        : Date.now(),
  };
}

export function createExpenseSyncBaseline(
  userId: string,
  data: ExpenseData
): ExpenseSyncBaseline {
  const entries = new Map<string, string>();
  for (const e of data.entries.slice(0, 5000)) {
    if (!e?.id) continue;
    entries.set(e.id, JSON.stringify(buildExpenseRow(userId, e)));
  }
  return {
    selectedMonth: data.selectedMonth,
    entries,
  };
}

export async function fetchCloudExpenses(
  userId: string,
  selectedMonthOverride?: string | null
): Promise<{ exists: boolean; data: ExpenseData }> {
  const client = requireSupabase();
  const pageSize = 1000;
  const rows: Record<string, unknown>[] = [];

  for (let from = 0; ; from += pageSize) {
    const { data, error } = await client
      .from('expense_entries')
      .select('*')
      .eq('user_id', userId)
      .order('entry_date', { ascending: false })
      .range(from, from + pageSize - 1);
    if (error) {
      throw new Error(`Unable to load expenses: ${error.message}`);
    }
    const batch = (data || []) as Record<string, unknown>[];
    rows.push(...batch);
    if (batch.length < pageSize) break;
  }

  let selectedMonth = selectedMonthOverride || undefined;
  if (!selectedMonth) {
    const { data: metaRow } = await client
      .from('user_workspaces')
      .select('selected_expense_month')
      .eq('user_id', userId)
      .maybeSingle();
    if (metaRow && typeof metaRow.selected_expense_month === 'string') {
      selectedMonth = metaRow.selected_expense_month;
    }
  }

  const normalized = normalizeExpenseData({
    selectedMonth,
    entries: rows.map((r) => ({
      id: String(r.id),
      date: typeof r.entry_date === 'string' ? r.entry_date : '',
      amount: typeof r.amount === 'number' ? r.amount : Number(r.amount),
      category: typeof r.category === 'string' ? r.category : 'Others',
      remark: typeof r.remark === 'string' ? r.remark : '',
      createdAt:
        typeof r.created_at === 'number'
          ? r.created_at
          : Number(r.created_at) || Date.now(),
      updatedAt:
        typeof r.updated_at === 'number'
          ? r.updated_at
          : Number(r.updated_at) || Date.now(),
    })),
  });

  saveLocalExpenseCache(normalized, userId, false);
  return {
    exists: rows.length > 0 || Boolean(selectedMonth),
    data: normalized,
  };
}

export async function saveCloudExpenses(
  userId: string,
  data: ExpenseData,
  baseline: ExpenseSyncBaseline | null
): Promise<ExpenseSyncBaseline> {
  const client = requireSupabase();
  const nextEntriesMap = new Map<string, ReturnType<typeof buildExpenseRow>>();
  for (const e of data.entries.slice(0, 5000)) {
    if (!e?.id || nextEntriesMap.has(e.id)) continue;
    nextEntriesMap.set(e.id, buildExpenseRow(userId, e));
  }

  const nextSigs = new Map<string, string>();
  const toUpsert: ReturnType<typeof buildExpenseRow>[] = [];
  for (const [id, row] of nextEntriesMap.entries()) {
    const sig = JSON.stringify(row);
    nextSigs.set(id, sig);
    if (!baseline || baseline.entries.get(id) !== sig) {
      toUpsert.push(row);
    }
  }

  const toDelete: string[] = [];
  if (baseline) {
    for (const oldId of baseline.entries.keys()) {
      if (!nextEntriesMap.has(oldId)) {
        toDelete.push(oldId);
      }
    }
  } else {
    // Full replace safety check when baseline wasn't established yet
    const { data: existingRows } = await client
      .from('expense_entries')
      .select('id')
      .eq('user_id', userId);
    for (const r of existingRows || []) {
      const oldId = String(r.id);
      if (!nextEntriesMap.has(oldId)) toDelete.push(oldId);
    }
  }

  for (let i = 0; i < toUpsert.length; i += CHUNK_SIZE) {
    const chunk = toUpsert.slice(i, i + CHUNK_SIZE);
    const { error } = await client
      .from('expense_entries')
      .upsert(chunk, { onConflict: 'user_id,id' });
    if (error) {
      throw new Error(`Failed saving expenses: ${error.message}`);
    }
  }

  for (let i = 0; i < toDelete.length; i += CHUNK_SIZE) {
    const chunk = toDelete.slice(i, i + CHUNK_SIZE);
    const { error } = await client
      .from('expense_entries')
      .delete()
      .eq('user_id', userId)
      .in('id', chunk);
    if (error) {
      throw new Error(`Failed removing deleted expenses: ${error.message}`);
    }
  }

  if (!baseline || baseline.selectedMonth !== data.selectedMonth) {
    const { error: monthErr } = await client
      .from('user_workspaces')
      .update({
        selected_expense_month: data.selectedMonth,
        updated_at: new Date().toISOString(),
      })
      .eq('user_id', userId);
    if (monthErr) {
      throw new Error(`Failed saving selected month: ${monthErr.message}`);
    }
  }

  saveLocalExpenseCache(data, userId, false);
  return {
    selectedMonth: data.selectedMonth,
    entries: nextSigs,
  };
}
