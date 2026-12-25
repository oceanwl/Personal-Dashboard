import {
  doc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
  type Unsubscribe,
} from 'firebase/firestore';
import type { FinanceData } from '../types/finance';
import { createDefaultFinanceData, normalizeFinanceData } from '../utils/finance';
import { db, handleFirestoreError, OperationType } from './firebase';

const FINANCE_LOCAL_KEY = 'wt_finance_cache_v1';
const FINANCE_DOC_ID = 'main';

function getErrorCode(err: unknown): string {
  if (err && typeof err === 'object' && 'code' in err) {
    return String((err as { code?: unknown }).code || '');
  }
  return '';
}

function stripUndefined<T>(val: T): T {
  if (Array.isArray(val)) {
    return val.map((item) => stripUndefined(item)) as unknown as T;
  }
  if (val && typeof val === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefined(v);
      }
    }
    return out as T;
  }
  return val;
}

export function loadLocalFinanceCache(): FinanceData {
  try {
    const raw = localStorage.getItem(FINANCE_LOCAL_KEY);
    if (!raw) return createDefaultFinanceData();
    return normalizeFinanceData(JSON.parse(raw));
  } catch {
    return createDefaultFinanceData();
  }
}

export function saveLocalFinanceCache(data: FinanceData): void {
  try {
    localStorage.setItem(FINANCE_LOCAL_KEY, JSON.stringify(data));
  } catch {
    // Ignore storage quota errors
  }
}

export function buildFinanceCloudPayload(data: FinanceData) {
  const clean = normalizeFinanceData(data);
  return stripUndefined({
    schemaVersion: clean.schemaVersion,
    selectedYear: clean.selectedYear,
    cutoffMonth: clean.cutoffMonth,
    overallBasis: clean.overallBasis,
    summaryMonth: clean.summaryMonth,
    isDemoData: clean.isDemoData,
    schema: clean.schema,
    years: clean.years,
  });
}

export function subscribeCloudFinance(
  uid: string,
  callbacks: {
    onSnapshot: (exists: boolean, data: FinanceData | null) => void;
    onError: (err: unknown) => void;
  }
): Unsubscribe {
  const path = `users/${uid}/finance/${FINANCE_DOC_ID}`;
  const ref = doc(db, 'users', uid, 'finance', FINANCE_DOC_ID);
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        callbacks.onSnapshot(false, null);
        return;
      }
      const normalized = normalizeFinanceData(snap.data());
      saveLocalFinanceCache(normalized);
      callbacks.onSnapshot(true, normalized);
    },
    (err) => {
      const code = getErrorCode(err);
      callbacks.onError(err);
      if (code === 'unavailable' || code === 'resource-exhausted') return;
      handleFirestoreError(err, OperationType.GET, path);
    }
  );
}

export async function saveCloudFinance(
  uid: string,
  data: FinanceData,
  docExists: boolean
): Promise<void> {
  const path = `users/${uid}/finance/${FINANCE_DOC_ID}`;
  const ref = doc(db, 'users', uid, 'finance', FINANCE_DOC_ID);
  const payload = buildFinanceCloudPayload(data);

  if (docExists) {
    try {
      await updateDoc(ref, {
        ...payload,
        updatedAt: serverTimestamp(),
      });
      return;
    } catch (err) {
      if (getErrorCode(err) === 'not-found') {
        try {
          await setDoc(ref, {
            ownerId: uid,
            ...payload,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          return;
        } catch (createErr) {
          handleFirestoreError(createErr, OperationType.CREATE, path);
        }
      }
      handleFirestoreError(err, OperationType.UPDATE, path);
    }
  } else {
    try {
      await setDoc(ref, {
        ownerId: uid,
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return;
    } catch (err) {
      if (getErrorCode(err) === 'permission-denied') {
        try {
          await updateDoc(ref, {
            ...payload,
            updatedAt: serverTimestamp(),
          });
          return;
        } catch {
          // Fall through to report original error
        }
      }
      handleFirestoreError(err, OperationType.CREATE, path);
    }
  }
}
