import {
  doc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
  type Unsubscribe,
} from 'firebase/firestore';
import type { ExpenseData } from '../types/expense';
import { createDefaultExpenseData, normalizeExpenseData } from '../utils/expense';
import { db, handleFirestoreError, OperationType } from './firebase';

const LOCAL_CACHE_KEY = 'wt_expenses_cache_v1';

export function loadLocalExpenseCache(): ExpenseData {
  try {
    const raw = localStorage.getItem(LOCAL_CACHE_KEY);
    if (!raw) return createDefaultExpenseData();
    return normalizeExpenseData(JSON.parse(raw));
  } catch {
    return createDefaultExpenseData();
  }
}

export function saveLocalExpenseCache(data: ExpenseData): void {
  try {
    localStorage.setItem(LOCAL_CACHE_KEY, JSON.stringify(data));
  } catch {
    // Ignore storage quota errors
  }
}

function getExpenseDocRef(userId: string) {
  return doc(db, 'users', userId, 'expenses', 'main');
}

export function subscribeCloudExpenses(
  userId: string,
  callbacks: {
    onSnapshot: (exists: boolean, data: ExpenseData | null) => void;
    onError: (err: unknown) => void;
  }
): Unsubscribe {
  const ref = getExpenseDocRef(userId);
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        callbacks.onSnapshot(false, null);
        return;
      }
      const clean = normalizeExpenseData(snap.data());
      saveLocalExpenseCache(clean);
      callbacks.onSnapshot(true, clean);
    },
    (err) => {
      callbacks.onError(err);
    }
  );
}

/** Remove undefined keys recursively so Firestore never throws on undefined values. */
function stripUndefinedEntries(data: ExpenseData) {
  return data.entries.slice(0, 1500).map((e) => ({
    id: e.id,
    date: e.date,
    amount: e.amount,
    category: e.category,
    remark: e.remark || '',
    createdAt: e.createdAt,
    updatedAt: e.updatedAt,
  }));
}

export async function saveCloudExpenses(
  userId: string,
  data: ExpenseData,
  docExists: boolean
): Promise<void> {
  const ref = getExpenseDocRef(userId);
  const path = `users/${userId}/expenses/main`;
  const cleanEntries = stripUndefinedEntries(data);

  if (docExists) {
    try {
      await updateDoc(ref, {
        selectedMonth: data.selectedMonth,
        entries: cleanEntries,
        updatedAt: serverTimestamp(),
      });
      return;
    } catch (err) {
      const code =
        err && typeof err === 'object' && 'code' in err
          ? String((err as { code?: unknown }).code || '')
          : '';
      if (code !== 'not-found') {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }
    }
  }

  try {
    await setDoc(ref, {
      ownerId: userId,
      selectedMonth: data.selectedMonth,
      entries: cleanEntries,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    const code =
      err && typeof err === 'object' && 'code' in err
        ? String((err as { code?: unknown }).code || '')
        : '';
    if (code === 'permission-denied') {
      // Handle rare concurrent first-create race across tabs
      try {
        await updateDoc(ref, {
          selectedMonth: data.selectedMonth,
          entries: cleanEntries,
          updatedAt: serverTimestamp(),
        });
        return;
      } catch (updateErr) {
        handleFirestoreError(updateErr, OperationType.WRITE, path);
      }
    }
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}
