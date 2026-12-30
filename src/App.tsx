import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Layers, Plus } from 'lucide-react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { SignInScreen, WorkspaceSetupScreen } from './components/AuthGate';
import { AssistantTab } from './components/assistant/AssistantTab';
import { CalendarSettingsModal } from './components/CalendarSettingsModal';
import { CalendarTab } from './components/CalendarTab';
import { ConfirmDialog } from './components/ConfirmDialog';
import { ExpenseTab } from './components/expense/ExpenseTab';
import { FilterBar } from './components/FilterBar';
import { MobileNav } from './components/MobileNav';
import { OfflineIndicator } from './components/OfflineIndicator';
import { RightSidebar } from './components/RightSidebar';
import { SearchResults } from './components/SearchResults';
import { StepModal } from './components/StepModal';
import { TaskModal } from './components/TaskModal';
import { TaskSection } from './components/TaskSection';
import { TopHeader } from './components/TopHeader';
import { WorkstreamCard } from './components/WorkstreamCard';
import { WorkstreamModal } from './components/WorkstreamModal';
import {
  createSyncBaseline,
  initializeCloudWorkspace,
  loadExistingSeedOrLocalData,
  subscribeCloudWorkspace,
  syncWorkspaceDiffToCloud,
  type CloudSyncBaseline,
  type CloudWorkspaceSnapshot,
} from './services/cloudSync';
import {
  loadLocalExpenseCache,
  saveCloudExpenses,
  saveLocalExpenseCache,
  subscribeCloudExpenses,
} from './services/expenseSync';
import { auth, signInWithGoogle, signOutUser } from './services/firebase';
import {
  EMPTY_TRACKER_DATA,
  extractSyncedPayload,
  fetchBundledSeedData,
  hydrateTrackerData,
  loadLocalViewPrefs,
  loadThemePrefsSync,
  mergeRemoteWithLocalView,
  saveLocalViewPrefs,
  saveThemePrefsSync,
  type SyncedWorkspacePayload,
} from './services/storage';
import {
  DEFAULT_ASSISTANT_MODEL,
  isAssistantModelId,
  type AssistantAction,
  type AssistantMessage,
  type AssistantModelId,
} from './types/assistant';
import type { ExpenseData } from './types/expense';
import type {
  AccentKey,
  AppTab,
  CalendarAgendaItem,
  DarkPreset,
  DragContext,
  FilterState,
  IcsEvent,
  IcsFeed,
  MobileTab,
  PriorityLevel,
  Step,
  StepColor,
  TaskLayout,
  TaskStatus,
  ThemeMode,
  TrackerData,
  Workstream,
} from './types/tracker';
import {
  buildAssistantHeaders,
  formatAssistantErrorMessage,
  formatExportErrorMessage,
  resolveAssistantEndpoint,
  resolveExportDataEndpoint,
} from './utils/api';
import { applyAssistantActions, buildAssistantSnapshot } from './utils/assistantActions';
import { applyThemeToDom, pickCalMetaDefaults } from './utils/colors';
import { fmtD, toDateStr, uid } from './utils/dates';
import { currentDateIso } from './utils/expense';
import {
  buildCalendarMap,
  buildExportIcsContent,
  downloadUrlAsIcsFile,
  extractIcsFromZipBuffer,
  normalizeSubscribedUrl,
  parseIcsContent,
} from './utils/ics';

interface ConfirmState {
  title: string;
  message: string;
  confirmLabel: string;
  destructive?: boolean;
  onConfirm: () => void;
}

const MOBILE_TAB_ORDER: MobileTab[] = ['expense', 'tasks', 'calendar', 'assistant'];
const SWIPE_MIN_DISTANCE = 56;
const SWIPE_FAST_DISTANCE = 36;
const SWIPE_FAST_MS = 260;

function shouldIgnoreSwipeStart(target: EventTarget | null, boundary: HTMLElement): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (
    target.closest(
      'input, textarea, select, [contenteditable="true"], [data-no-swipe]'
    )
  ) {
    return true;
  }
  let el: HTMLElement | null = target;
  while (el && el !== boundary) {
    const style = window.getComputedStyle(el);
    const overflowX = style.overflowX;
    if (
      (overflowX === 'auto' || overflowX === 'scroll') &&
      el.scrollWidth > el.clientWidth + 2
    ) {
      return true;
    }
    el = el.parentElement;
  }
  return false;
}

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [setupBusy, setSetupBusy] = useState(false);
  const [setupError, setSetupError] = useState<string | null>(null);

  const [data, setData] = useState<TrackerData>(() => ({
    ...EMPTY_TRACKER_DATA,
    themeCfg: loadThemePrefsSync(),
  }));
  const [ready, setReady] = useState(false);

  const [appTab, setAppTab] = useState<AppTab>('expense');
  const [mobileTab, setMobileTab] = useState<MobileTab>('expense');
  const [expenseResetTick, setExpenseResetTick] = useState(0);
  const [assistantMessages, setAssistantMessages] = useState<AssistantMessage[]>([]);
  const [assistantBusy, setAssistantBusy] = useState(false);
  const [assistantModel, setAssistantModel] = useState<AssistantModelId>(() => {
    try {
      const saved = window.localStorage.getItem('pt_assistant_model');
      if (isAssistantModelId(saved)) return saved;
    } catch {
      // ignore storage errors
    }
    return DEFAULT_ASSISTANT_MODEL;
  });
  const [exportingSupabase, setExportingSupabase] = useState(false);
  const assistantMessagesRef = useRef<AssistantMessage[]>(assistantMessages);
  assistantMessagesRef.current = assistantMessages;
  const mobilePagerTrackRef = useRef<HTMLDivElement>(null);
  const pendingPanelResetTimersRef = useRef<Map<number, number>>(new Map());
  const touchSwipeRef = useRef<{
    x: number;
    y: number;
    t: number;
    width: number;
    startIdx: number;
    locked: 'x' | 'y' | null;
  } | null>(null);

  const [expenseData, setExpenseData] = useState<ExpenseData>(() =>
    loadLocalExpenseCache()
  );
  const expenseDocExistsRef = useRef(false);
  const expenseLatestRef = useRef<ExpenseData>(expenseData);
  const expensePendingRef = useRef(false);
  const expenseWritingRef = useRef(false);
  const expenseTimerRef = useRef<number | null>(null);
  expenseLatestRef.current = expenseData;

  const nowInit = useMemo(() => new Date(), []);
  const [calYear, setCalYear] = useState(() => nowInit.getFullYear());
  const [calMonth, setCalMonth] = useState(() => nowInit.getMonth());
  const [selectedDate, setSelectedDate] = useState(() => toDateStr(nowInit));

  const [filters, setFilters] = useState<FilterState>({
    query: '',
    status: 'all',
    priority: 'all',
    due: 'all',
    scope: 'all',
    barOpen: false,
  });

  const [effectiveDark, setEffectiveDark] = useState(() =>
    applyThemeToDom(loadThemePrefsSync())
  );

  const [activePrepEvent, setActivePrepEvent] = useState<CalendarAgendaItem | null>(null);
  const [dragCtx, setDragCtx] = useState<DragContext | null>(null);

  // Modals
  const [wsModalState, setWsModalState] = useState<{
    open: boolean;
    editingWs: Workstream | null;
  }>({ open: false, editingWs: null });

  const [taskModalState, setTaskModalState] = useState<{
    open: boolean;
    wsId: string;
    editingTaskId: string | null;
    allowWsChoice: boolean;
    prefillDate: string;
  }>({
    open: false,
    wsId: '',
    editingTaskId: null,
    allowWsChoice: false,
    prefillDate: '',
  });

  const [stepModalState, setStepModalState] = useState<{
    open: boolean;
    wsId: string;
    taskId: string;
    editingStepId: string | null;
  }>({ open: false, wsId: '', taskId: '', editingStepId: null });

  const [calSettingsOpen, setCalSettingsOpen] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncStatus, setSyncStatus] = useState<{ msg: string; isError: boolean } | null>(null);
  const [confirmState, setConfirmState] = useState<ConfirmState | null>(null);

  // Toast
  const [toast, setToast] = useState<{
    msg: string;
    type: 'success' | 'error';
    visible: boolean;
  }>({ msg: '', type: 'success', visible: false });
  const toastTimerRef = useRef<number | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const jsonImportRef = useRef<HTMLInputElement>(null);
  const latestDataRef = useRef(data);
  latestDataRef.current = data;

  const lastSyncedStrRef = useRef<string>('');
  const isRemoteUpdateRef = useRef<boolean>(false);
  const isUndoUpdateRef = useRef<boolean>(false);
  const hasPendingLocalSyncRef = useRef<boolean>(false);
  const isCloudWritingRef = useRef<boolean>(false);
  const cloudBaselineRef = useRef<CloudSyncBaseline | null>(null);
  const syncTimerRef = useRef<number | null>(null);
  const hasAutoSyncedOnOpenRef = useRef<boolean>(false);
  const latestUidRef = useRef<string | null>(null);
  latestUidRef.current = user?.uid ?? null;

  const prevCommittedRef = useRef<{
    payload: SyncedWorkspacePayload;
    wsId?: string;
    taskId?: string;
  } | null>(null);
  const undoStackRef = useRef<
    {
      payload: SyncedWorkspacePayload;
      wsId?: string;
      taskId?: string;
      pushedAt: number;
      onlyBriefs: boolean;
    }[]
  >([]);
  const [canUndo, setCanUndo] = useState(false);

  const showToast = useCallback((msg: string, type: 'success' | 'error' = 'success') => {
    setToast({ msg, type, visible: true });
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      setToast((prev) => ({ ...prev, visible: false }));
    }, 2800);
  }, []);

  const applyCloudSnapshot = useCallback(
    (remoteState: Partial<TrackerData>, isInitial = false) => {
      isRemoteUpdateRef.current = true;
      setData((prev) => {
        const merged = mergeRemoteWithLocalView(remoteState, prev, isInitial);
        const synced = extractSyncedPayload(merged);
        lastSyncedStrRef.current = JSON.stringify(synced);
        cloudBaselineRef.current = createSyncBaseline(merged);
        saveThemePrefsSync(merged.themeCfg);
        prevCommittedRef.current = {
          payload: synced,
          wsId: merged.workstreams[merged.wsIdx]?.id,
          taskId: merged.workstreams[merged.wsIdx]?.tasks[merged.taskIdx]?.id,
        };
        return merged;
      });
    },
    []
  );

  const flushCloudSync = useCallback(async () => {
    const uid = latestUidRef.current;
    const baseline = cloudBaselineRef.current;
    if (!uid || !baseline || !hasPendingLocalSyncRef.current || isCloudWritingRef.current) {
      return;
    }
    if (syncTimerRef.current) {
      window.clearTimeout(syncTimerRef.current);
      syncTimerRef.current = null;
    }
    const snapshot = latestDataRef.current;
    const targetStr = JSON.stringify(extractSyncedPayload(snapshot));
    if (targetStr === lastSyncedStrRef.current) {
      hasPendingLocalSyncRef.current = false;
      return;
    }
    isCloudWritingRef.current = true;
    let shouldRetry = false;
    try {
      const nextBaseline = await syncWorkspaceDiffToCloud(uid, baseline, snapshot);
      cloudBaselineRef.current = nextBaseline;
      lastSyncedStrRef.current = targetStr;
      shouldRetry =
        JSON.stringify(extractSyncedPayload(latestDataRef.current)) !== targetStr;
      hasPendingLocalSyncRef.current = shouldRetry;
    } catch {
      showToast('Failed to save changes to cloud — will retry', 'error');
    } finally {
      isCloudWritingRef.current = false;
      if (shouldRetry && latestUidRef.current && !syncTimerRef.current) {
        syncTimerRef.current = window.setTimeout(() => {
          syncTimerRef.current = null;
          void flushCloudSync();
        }, 1000);
      }
    }
  }, [showToast]);

  // Auth state readiness gate
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      setAuthError(null);
      if (!nextUser) {
        setReady(false);
        setNeedsSetup(false);
        cloudBaselineRef.current = null;
        hasPendingLocalSyncRef.current = false;
        isCloudWritingRef.current = false;
        lastSyncedStrRef.current = '';
        undoStackRef.current = [];
        setCanUndo(false);
        hasAutoSyncedOnOpenRef.current = false;
      }
    });
    return () => unsubscribe();
  }, []);

  // Real-time Firestore workspace listener (gated on authenticated user)
  const userUid = user?.uid ?? null;
  useEffect(() => {
    if (!authReady || !userUid) return;
    let firstEmit = true;

    const unsubscribe = subscribeCloudWorkspace(userUid, {
      onSnapshot: (cloudState: CloudWorkspaceSnapshot) => {
        if (!cloudState.metaExists) {
          setNeedsSetup(true);
          setReady(true);
          firstEmit = false;
          return;
        }
        setNeedsSetup(false);
        if (!firstEmit && (hasPendingLocalSyncRef.current || isCloudWritingRef.current)) {
          return;
        }
        const savedPrefs = firstEmit ? loadLocalViewPrefs() : null;
        const incomingState: Partial<TrackerData> = {
          version: cloudState.version,
          workstreams: cloudState.workstreams,
          icsEvents: cloudState.icsEvents,
          calMeta: cloudState.calMeta,
          icsFeeds: cloudState.icsFeeds,
          meetingBriefs: cloudState.meetingBriefs,
          lastAutoSync: cloudState.lastAutoSync,
          themeCfg: cloudState.themeCfg,
          ...(savedPrefs || {}),
        };
        const incomingStr = JSON.stringify(
          extractSyncedPayload(hydrateTrackerData(incomingState))
        );
        if (firstEmit || incomingStr !== lastSyncedStrRef.current) {
          applyCloudSnapshot(incomingState, firstEmit);
        }
        setReady(true);
        firstEmit = false;
      },
      onError: (err) => {
        const msg =
          err && typeof err === 'object' && 'code' in err
            ? String((err as { code?: unknown }).code)
            : '';
        if (msg === 'resource-exhausted') {
          showToast('Cloud storage daily quota exceeded — try again tomorrow', 'error');
        } else if (msg === 'unavailable') {
          showToast('Cloud temporarily unreachable — offline edits will sync', 'error');
        } else {
          showToast('Unable to sync with cloud database', 'error');
        }
      },
    });

    const onVisibility = () => {
      if (document.visibilityState === 'hidden' && hasPendingLocalSyncRef.current) {
        void flushCloudSync();
      }
    };
    const onPageHide = () => {
      if (hasPendingLocalSyncRef.current) {
        void flushCloudSync();
      }
    };
    const onOnline = () => {
      if (hasPendingLocalSyncRef.current) {
        void flushCloudSync();
      }
    };

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('beforeunload', onPageHide);
    window.addEventListener('online', onOnline);

    return () => {
      unsubscribe();
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('beforeunload', onPageHide);
      window.removeEventListener('online', onOnline);
    };
  }, [authReady, userUid, applyCloudSnapshot, flushCloudSync, showToast]);

  const flushExpenseSync = useCallback(async () => {
    if (!userUid || expenseWritingRef.current || !expensePendingRef.current) return;
    if (expenseTimerRef.current !== null) {
      window.clearTimeout(expenseTimerRef.current);
      expenseTimerRef.current = null;
    }
    expensePendingRef.current = false;
    expenseWritingRef.current = true;
    try {
      await saveCloudExpenses(userUid, expenseLatestRef.current, expenseDocExistsRef.current);
      expenseDocExistsRef.current = true;
    } catch {
      expensePendingRef.current = true;
      showToast('Failed to save expense changes', 'error');
    } finally {
      expenseWritingRef.current = false;
    }
  }, [userUid, showToast]);

  useEffect(() => {
    if (!authReady || !userUid) {
      expenseDocExistsRef.current = false;
      expensePendingRef.current = false;
      return;
    }
    const unsub = subscribeCloudExpenses(userUid, {
      onSnapshot: (exists, remote) => {
        expenseDocExistsRef.current = exists;
        if (!exists || !remote) return;
        if (expenseWritingRef.current || expensePendingRef.current) return;
        setExpenseData(remote);
      },
      onError: () => {
        showToast('Expense sync temporarily unavailable', 'error');
      },
    });
    const onFlush = () => {
      if (expensePendingRef.current) void flushExpenseSync();
    };
    const onVis = () => {
      if (document.visibilityState === 'hidden') onFlush();
    };
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('pagehide', onFlush);
    window.addEventListener('online', onFlush);
    return () => {
      unsub();
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('pagehide', onFlush);
      window.removeEventListener('online', onFlush);
      if (expenseTimerRef.current !== null) {
        window.clearTimeout(expenseTimerRef.current);
        expenseTimerRef.current = null;
      }
    };
  }, [authReady, userUid, flushExpenseSync, showToast]);

  const handleUpdateExpenses = useCallback(
    (updater: (prev: ExpenseData) => ExpenseData) => {
      setExpenseData((prev) => {
        const next = updater(prev);
        expenseLatestRef.current = next;
        saveLocalExpenseCache(next);
        if (userUid) {
          expensePendingRef.current = true;
          if (expenseTimerRef.current !== null) {
            window.clearTimeout(expenseTimerRef.current);
          }
          expenseTimerRef.current = window.setTimeout(() => {
            expenseTimerRef.current = null;
            void flushExpenseSync();
          }, 800);
        }
        return next;
      });
    },
    [userUid, flushExpenseSync]
  );

  // Load/persist assistant conversation history per signed-in user in localStorage
  useEffect(() => {
    if (!userUid) {
      setAssistantMessages([]);
      return;
    }
    try {
      const raw = window.localStorage.getItem(`pt_assistant_chat_${userUid}`);
      if (raw) {
        const parsed = JSON.parse(raw) as unknown;
        if (Array.isArray(parsed)) {
          setAssistantMessages(parsed.slice(-60) as AssistantMessage[]);
          return;
        }
      }
    } catch {
      // ignore corrupted local chat cache
    }
    setAssistantMessages([]);
  }, [userUid]);

  useEffect(() => {
    if (!userUid) return;
    try {
      window.localStorage.setItem(
        `pt_assistant_chat_${userUid}`,
        JSON.stringify(assistantMessages.slice(-60))
      );
    } catch {
      // ignore storage quota errors
    }
  }, [userUid, assistantMessages]);

  const handleSendAssistantMessage = useCallback(
    async (text: string) => {
      if (!user || assistantBusy) return;
      const userMsg: AssistantMessage = {
        id: uid(),
        role: 'user',
        text,
        createdAt: Date.now(),
      };
      const priorHistory = assistantMessagesRef.current
        .filter((m) => !m.isError)
        .slice(-10)
        .map((m) => ({ role: m.role, text: m.text }));

      setAssistantMessages((prev) => [...prev, userMsg]);
      setAssistantBusy(true);

      try {
        const idToken = await user.getIdToken();
        const context = buildAssistantSnapshot(
          latestDataRef.current,
          expenseLatestRef.current
        );
        const timeZone =
          typeof Intl !== 'undefined'
            ? Intl.DateTimeFormat().resolvedOptions().timeZone
            : undefined;

        const endpoint = resolveAssistantEndpoint();
        const resp = await fetch(endpoint.url, {
          method: 'POST',
          headers: buildAssistantHeaders(idToken, endpoint.mode),
          body: JSON.stringify({
            message: text,
            history: priorHistory,
            context,
            todayIso: currentDateIso(),
            timeZone,
            model: assistantModel,
          }),
        });

        const rawText = await resp.text();
        let payload: {
          reply?: string;
          actions?: AssistantAction[];
          error?: string;
          message?: string;
          model?: string;
        } = {};
        if (rawText) {
          try {
            payload = JSON.parse(rawText) as typeof payload;
          } catch {
            // Non-JSON response (e.g., HTML 404/405 from static hosting)
          }
        }

        if (!resp.ok) {
          const detail = payload.error || payload.message || '';
          throw new Error(formatAssistantErrorMessage(resp.status, detail, endpoint.mode));
        }

        if (typeof payload.reply !== 'string' && !Array.isArray(payload.actions)) {
          throw new Error(
            formatAssistantErrorMessage(resp.status || 404, 'Unexpected response from AI backend.', endpoint.mode)
          );
        }

        const rawActions = Array.isArray(payload.actions) ? payload.actions : [];
        let applied: AssistantMessage['appliedActions'] = [];
        let skipped: string[] = [];

        if (rawActions.length > 0) {
          const result = applyAssistantActions(
            rawActions,
            latestDataRef.current,
            expenseLatestRef.current
          );
          if (result.touchedTracker) {
            latestDataRef.current = result.nextTrackerData;
            setData(result.nextTrackerData);
          }
          if (result.touchedExpense) {
            handleUpdateExpenses(() => result.nextExpenseData);
          }
          applied = result.applied;
          skipped = result.skipped;
          if (applied.length > 0) {
            showToast(
              applied.length === 1
                ? applied[0].label
                : `Applied ${applied.length} changes`
            );
          }
        }

        const assistantMsg: AssistantMessage = {
          id: uid(),
          role: 'assistant',
          text: (payload.reply || 'Done.').trim(),
          createdAt: Date.now(),
          appliedActions: applied,
          skippedActions: skipped,
          model: isAssistantModelId(payload.model) ? payload.model : assistantModel,
        };
        setAssistantMessages((prev) => [...prev, assistantMsg]);
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'Unable to reach AI assistant.';
        setAssistantMessages((prev) => [
          ...prev,
          {
            id: uid(),
            role: 'assistant',
            text: msg,
            createdAt: Date.now(),
            isError: true,
          },
        ]);
        showToast('AI assistant request failed', 'error');
      } finally {
        setAssistantBusy(false);
      }
    },
    [user, assistantBusy, assistantModel, handleUpdateExpenses, showToast]
  );

  const handleChangeAssistantModel = useCallback((model: AssistantModelId) => {
    setAssistantModel(model);
    try {
      window.localStorage.setItem('pt_assistant_model', model);
    } catch {
      // ignore storage errors
    }
  }, []);

  const handleClearAssistantChat = useCallback(() => {
    setAssistantMessages([]);
    if (userUid) {
      try {
        window.localStorage.removeItem(`pt_assistant_chat_${userUid}`);
      } catch {
        // ignore
      }
    }
  }, [userUid]);

  const handleGoogleSignIn = async () => {
    setAuthLoading(true);
    setAuthError(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      const code =
        err && typeof err === 'object' && 'code' in err
          ? String((err as { code?: unknown }).code || '')
          : '';
      const msg =
        err instanceof Error ? err.message : 'Unable to sign in with Google.';
      if (code === 'auth/unauthorized-domain' || msg.includes('auth/unauthorized-domain')) {
        const host =
          typeof window !== 'undefined' ? window.location.hostname : 'this domain';
        setAuthError(
          `Sign-in blocked because "${host}" is not in Firebase Authorized domains. Add it in Firebase Console → Authentication → Settings → Authorized domains, then refresh and try again.`
        );
      } else {
        setAuthError(
          code === 'auth/popup-closed-by-user' || msg.includes('popup-closed-by-user')
            ? null
            : msg
        );
      }
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSignOut = async () => {
    try {
      if (hasPendingLocalSyncRef.current) {
        await flushCloudSync();
      }
      await signOutUser();
    } catch {
      showToast('Failed to sign out', 'error');
    }
  };

  const handleSetupImportExisting = async () => {
    if (!user) return;
    setSetupBusy(true);
    setSetupError(null);
    isCloudWritingRef.current = true;
    try {
      const seedData = await loadExistingSeedOrLocalData();
      const baseline = await initializeCloudWorkspace(user.uid, seedData, false);
      cloudBaselineRef.current = baseline;
      hasPendingLocalSyncRef.current = false;
      applyCloudSnapshot(seedData, true);
      setNeedsSetup(false);
      showToast('Workspace migrated to cloud');
    } catch (err) {
      setSetupError(
        err instanceof Error ? err.message : 'Failed to initialize cloud workspace.'
      );
    } finally {
      isCloudWritingRef.current = false;
      setSetupBusy(false);
    }
  };

  const handleSetupStartEmpty = async () => {
    if (!user) return;
    setSetupBusy(true);
    setSetupError(null);
    isCloudWritingRef.current = true;
    try {
      const empty = hydrateTrackerData({
        ...EMPTY_TRACKER_DATA,
        themeCfg: data.themeCfg,
      });
      const baseline = await initializeCloudWorkspace(user.uid, empty, false);
      cloudBaselineRef.current = baseline;
      hasPendingLocalSyncRef.current = false;
      applyCloudSnapshot(empty, true);
      setNeedsSetup(false);
      showToast('Cloud workspace ready');
    } catch (err) {
      setSetupError(
        err instanceof Error ? err.message : 'Failed to create cloud workspace.'
      );
    } finally {
      isCloudWritingRef.current = false;
      setSetupBusy(false);
    }
  };

  // Apply theme & listen to system theme changes
  useEffect(() => {
    setEffectiveDark(applyThemeToDom(data.themeCfg));
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => {
      if (data.themeCfg.mode === 'system') {
        setEffectiveDark(applyThemeToDom(data.themeCfg));
      }
    };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [data.themeCfg]);

  // Persist device-local view prefs without triggering server sync
  useEffect(() => {
    if (!ready) return;
    saveLocalViewPrefs(data);
  }, [
    ready,
    data.wsIdx,
    data.taskIdx,
    data.sidebarOpen,
    data.archiveOpen,
    data.remindersOpen,
    data.taskLayout,
  ]);

  // Autosave shared workspace state to Express sync server + IndexedDB cache
  const syncedPayloadStr = useMemo(
    () => JSON.stringify(extractSyncedPayload(data)),
    [
      data.version,
      data.workstreams,
      data.icsEvents,
      data.calMeta,
      data.icsFeeds,
      data.meetingBriefs,
      data.lastAutoSync,
      data.themeCfg,
    ]
  );

  useEffect(() => {
    if (!ready || !userUid || needsSetup) return;
    const currentSnapshot = latestDataRef.current;
    const currentSynced = extractSyncedPayload(currentSnapshot);

    if (isRemoteUpdateRef.current) {
      isRemoteUpdateRef.current = false;
      prevCommittedRef.current = {
        payload: currentSynced,
        wsId: currentSnapshot.workstreams[currentSnapshot.wsIdx]?.id,
        taskId: currentSnapshot.workstreams[currentSnapshot.wsIdx]?.tasks[currentSnapshot.taskIdx]?.id,
      };
      return;
    }

    if (isUndoUpdateRef.current) {
      isUndoUpdateRef.current = false;
      prevCommittedRef.current = {
        payload: currentSynced,
        wsId: currentSnapshot.workstreams[currentSnapshot.wsIdx]?.id,
        taskId: currentSnapshot.workstreams[currentSnapshot.wsIdx]?.tasks[currentSnapshot.taskIdx]?.id,
      };
    } else if (prevCommittedRef.current) {
      const prevEntry = prevCommittedRef.current;
      const p = prevEntry.payload;
      const onlyBriefs =
        p.workstreams === currentSynced.workstreams &&
        p.icsEvents === currentSynced.icsEvents &&
        p.calMeta === currentSynced.calMeta &&
        p.icsFeeds === currentSynced.icsFeeds &&
        p.themeCfg === currentSynced.themeCfg &&
        p.meetingBriefs !== currentSynced.meetingBriefs;
      const nowMs = Date.now();
      const top = undoStackRef.current[undoStackRef.current.length - 1];
      const coalesceBriefTyping =
        onlyBriefs && top && top.onlyBriefs && nowMs - top.pushedAt < 1000;

      if (!coalesceBriefTyping) {
        undoStackRef.current.push({
          payload: p,
          wsId: prevEntry.wsId,
          taskId: prevEntry.taskId,
          pushedAt: nowMs,
          onlyBriefs,
        });
        if (undoStackRef.current.length > 40) {
          undoStackRef.current.shift();
        }
        setCanUndo(true);
      } else {
        top.pushedAt = nowMs;
      }

      prevCommittedRef.current = {
        payload: currentSynced,
        wsId: currentSnapshot.workstreams[currentSnapshot.wsIdx]?.id,
        taskId: currentSnapshot.workstreams[currentSnapshot.wsIdx]?.tasks[currentSnapshot.taskIdx]?.id,
      };
    } else {
      prevCommittedRef.current = {
        payload: currentSynced,
        wsId: currentSnapshot.workstreams[currentSnapshot.wsIdx]?.id,
        taskId: currentSnapshot.workstreams[currentSnapshot.wsIdx]?.tasks[currentSnapshot.taskIdx]?.id,
      };
    }

    saveThemePrefsSync(currentSnapshot.themeCfg);

    if (syncedPayloadStr === lastSyncedStrRef.current) {
      hasPendingLocalSyncRef.current = false;
      return;
    }

    hasPendingLocalSyncRef.current = true;

    if (syncTimerRef.current) {
      window.clearTimeout(syncTimerRef.current);
    }
    syncTimerRef.current = window.setTimeout(() => {
      syncTimerRef.current = null;
      void flushCloudSync();
    }, 1000);

    return () => {
      if (syncTimerRef.current) {
        window.clearTimeout(syncTimerRef.current);
        syncTimerRef.current = null;
      }
    };
  }, [ready, userUid, needsSetup, syncedPayloadStr, flushCloudSync]);

  const handleUndo = useCallback(() => {
    const entry = undoStackRef.current.pop();
    setCanUndo(undoStackRef.current.length > 0);
    if (!entry) return;

    isUndoUpdateRef.current = true;
    setData((prev) => {
      const merged = mergeRemoteWithLocalView(entry.payload, prev);
      let wsIdx = merged.wsIdx;
      let taskIdx = merged.taskIdx;
      if (entry.wsId) {
        const wi = merged.workstreams.findIndex((w) => w.id === entry.wsId);
        if (wi >= 0) {
          wsIdx = wi;
          if (entry.taskId) {
            const ti = merged.workstreams[wi].tasks.findIndex((t) => t.id === entry.taskId);
            if (ti >= 0) taskIdx = ti;
          }
        }
      }
      return { ...merged, wsIdx, taskIdx };
    });
    showToast('Undid last change');
  }, [showToast]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = (target?.tagName || '').toLowerCase();
      const inInput =
        tag === 'input' ||
        tag === 'textarea' ||
        tag === 'select' ||
        !!target?.isContentEditable;
      if ((e.key === '/' && !inInput) || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k')) {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z' && !inInput) {
        if (undoStackRef.current.length > 0) {
          e.preventDefault();
          handleUndo();
        }
      } else if (e.key === 'Escape' && document.activeElement === searchInputRef.current && filters.query) {
        setFilters((f) => ({ ...f, query: '' }));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [filters.query, handleUndo]);

  const distinctSources = useMemo(
    () => Array.from(new Set(data.icsEvents.map((e) => e.source || 'Imported Calendar'))),
    [data.icsEvents]
  );

  const { map: calMap } = useMemo(
    () =>
      buildCalendarMap({
        workstreams: data.workstreams,
        icsEvents: data.icsEvents,
        calMeta: data.calMeta,
        accent: data.themeCfg.accent,
        dark: effectiveDark,
        calYear,
        calMonth,
      }),
    [
      data.workstreams,
      data.icsEvents,
      data.calMeta,
      data.themeCfg.accent,
      effectiveDark,
      calYear,
      calMonth,
    ]
  );

  const isFiltering = !!(
    filters.query.trim() ||
    filters.status !== 'all' ||
    filters.priority !== 'all' ||
    filters.due !== 'all'
  );

  const activeWs = data.workstreams[data.wsIdx] || data.workstreams[0] || null;
  const activeWorkstreamsList = useMemo(
    () => data.workstreams.filter((w) => !w.archived),
    [data.workstreams]
  );

  // ── Theme Handlers ────────────────────────────────────────────────────────────
  const handleChangeThemeMode = (mode: ThemeMode) => {
    setData((prev) => ({ ...prev, themeCfg: { ...prev.themeCfg, mode } }));
  };

  const handleChangeDarkPreset = (darkPreset: DarkPreset) => {
    setData((prev) => ({
      ...prev,
      themeCfg: {
        ...prev.themeCfg,
        darkPreset,
        mode: prev.themeCfg.mode === 'light' ? 'dark' : prev.themeCfg.mode,
      },
    }));
  };

  const handleChangeAccent = (accent: AccentKey) => {
    setData((prev) => ({ ...prev, themeCfg: { ...prev.themeCfg, accent } }));
  };

  // ── Filter Handlers ───────────────────────────────────────────────────────────
  const handleChangeFilter = <K extends keyof FilterState>(
    key: K,
    value: FilterState[K]
  ) => {
    setFilters((prev) => ({ ...prev, [key]: value }));
  };

  const resetFilters = () => {
    setFilters((prev) => ({
      ...prev,
      query: '',
      status: 'all',
      priority: 'all',
      due: 'all',
      scope: 'all',
    }));
  };

  // ── Navigation Handlers ───────────────────────────────────────────────────────
  const selectWs = (wsId: string) => {
    const i = data.workstreams.findIndex((w) => w.id === wsId);
    if (i < 0) return;
    setData((prev) => ({ ...prev, wsIdx: i, taskIdx: 0 }));
    setAppTab('tracker');
    setMobileTab('tasks');
  };

  const jumpToTask = (wsId: string, taskId: string) => {
    const i = data.workstreams.findIndex((w) => w.id === wsId);
    if (i < 0) return;
    const ti = data.workstreams[i].tasks.findIndex((t) => t.id === taskId);
    setData((prev) => ({ ...prev, wsIdx: i, taskIdx: ti >= 0 ? ti : 0 }));
    if (isFiltering) resetFilters();
    setAppTab('tracker');
    setMobileTab('tasks');
  };

  const selectCalDate = (ds: string) => {
    if (!ds) return;
    setSelectedDate(ds);
    const [y, m] = ds.split('-').map(Number);
    if (y && m) {
      setCalYear(y);
      setCalMonth(m - 1);
    }
  };

  const openCalendarOnDate = (ds: string) => {
    resetFilters();
    selectCalDate(ds);
    setAppTab('calendar');
    setMobileTab('calendar');
  };

  const activeMobileIdx = Math.max(0, MOBILE_TAB_ORDER.indexOf(mobileTab));

  const resetPagerTrackToIdx = (idx: number) => {
    const track = mobilePagerTrackRef.current;
    if (!track) return;
    if (track.parentElement && track.parentElement.scrollLeft !== 0) {
      track.parentElement.scrollLeft = 0;
    }
    if (track.style.transition === 'none') {
      void track.offsetWidth;
    }
    track.style.transition = '';
    track.style.transform = `translate3d(-${(idx * 100) / MOBILE_TAB_ORDER.length}%, 0, 0)`;
  };

  const cancelPendingPanelReset = useCallback((idx: number) => {
    const timer = pendingPanelResetTimersRef.current.get(idx);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      pendingPanelResetTimersRef.current.delete(idx);
    }
  }, []);

  const flushPendingPanelResets = useCallback(
    (excludeIdx?: number) => {
      const track = mobilePagerTrackRef.current;
      for (const [idx, timer] of Array.from(pendingPanelResetTimersRef.current.entries())) {
        if (idx === excludeIdx) continue;
        window.clearTimeout(timer);
        pendingPanelResetTimersRef.current.delete(idx);
        const panel = track?.children[idx] as HTMLElement | undefined;
        if (panel) panel.scrollTop = 0;
      }
    },
    []
  );

  const schedulePanelResetAfterSwipe = useCallback(
    (fromIdx: number) => {
      cancelPendingPanelReset(fromIdx);
      const prefersReducedMotion =
        typeof window !== 'undefined' &&
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      const delayMs = prefersReducedMotion ? 0 : 580;
      const timer = window.setTimeout(() => {
        pendingPanelResetTimersRef.current.delete(fromIdx);
        const panel = mobilePagerTrackRef.current?.children[fromIdx] as
          | HTMLElement
          | undefined;
        if (panel) panel.scrollTop = 0;
      }, delayMs);
      pendingPanelResetTimersRef.current.set(fromIdx, timer);
    },
    [cancelPendingPanelReset]
  );

  useEffect(() => {
    const timers = pendingPanelResetTimersRef.current;
    return () => {
      for (const timer of timers.values()) {
        window.clearTimeout(timer);
      }
      timers.clear();
    };
  }, []);

  const handleSelectMobileTab = (t: MobileTab, resetExpense = true) => {
    const nextIdx = Math.max(0, MOBILE_TAB_ORDER.indexOf(t));
    cancelPendingPanelReset(nextIdx);
    resetPagerTrackToIdx(nextIdx);
    setMobileTab(t);
    if (t === 'expense' && resetExpense) {
      setExpenseResetTick((n) => n + 1);
    }
    setAppTab(
      t === 'calendar'
        ? 'calendar'
        : t === 'expense'
          ? 'expense'
          : t === 'assistant'
            ? 'assistant'
            : 'tracker'
    );
  };

  const handleMainTouchStart = (e: React.TouchEvent<HTMLElement>) => {
    if (isFiltering || e.touches.length !== 1) {
      touchSwipeRef.current = null;
      return;
    }
    if (window.matchMedia('(min-width: 1024px)').matches) {
      touchSwipeRef.current = null;
      return;
    }
    if (shouldIgnoreSwipeStart(e.target, e.currentTarget)) {
      touchSwipeRef.current = null;
      return;
    }
    const touch = e.touches[0];
    const width =
      mobilePagerTrackRef.current?.parentElement?.clientWidth ||
      window.innerWidth ||
      1;
    touchSwipeRef.current = {
      x: touch.clientX,
      y: touch.clientY,
      t: Date.now(),
      width,
      startIdx: MOBILE_TAB_ORDER.indexOf(mobileTab),
      locked: null,
    };
  };

  const handleMainTouchMove = (e: React.TouchEvent<HTMLElement>) => {
    const start = touchSwipeRef.current;
    if (!start || start.locked === 'y') return;
    if (e.touches.length !== 1) {
      if (start.locked === 'x') resetPagerTrackToIdx(start.startIdx);
      touchSwipeRef.current = null;
      return;
    }
    const touch = e.touches[0];
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;

    if (start.locked === null) {
      if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) {
        start.locked = 'y';
        return;
      }
      if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.25) {
        start.locked = 'x';
      } else {
        return;
      }
    }

    const track = mobilePagerTrackRef.current;
    if (!track) return;
    const atLeftEdge = start.startIdx === 0 && dx > 0;
    const atRightEdge =
      start.startIdx === MOBILE_TAB_ORDER.length - 1 && dx < 0;
    const effectiveDx = atLeftEdge || atRightEdge ? dx * 0.24 : dx;
    const basePx = -start.startIdx * start.width;
    track.style.transition = 'none';
    track.style.transform = `translate3d(${basePx + effectiveDx}px, 0, 0)`;
  };

  const handleMainTouchEnd = (e: React.TouchEvent<HTMLElement>) => {
    const start = touchSwipeRef.current;
    touchSwipeRef.current = null;
    if (!start || start.locked !== 'x' || e.changedTouches.length !== 1) return;

    const touch = e.changedTouches[0];
    const dx = touch.clientX - start.x;
    const dt = Date.now() - start.t;
    const absX = Math.abs(dx);
    const distanceThreshold = Math.min(80, Math.max(SWIPE_MIN_DISTANCE, start.width * 0.22));
    const passedThreshold =
      absX >= distanceThreshold ||
      (absX >= SWIPE_FAST_DISTANCE && dt <= SWIPE_FAST_MS);

    let targetIdx = start.startIdx;
    if (passedThreshold) {
      if (dx < 0 && start.startIdx < MOBILE_TAB_ORDER.length - 1) {
        targetIdx = start.startIdx + 1;
      } else if (dx > 0 && start.startIdx > 0) {
        targetIdx = start.startIdx - 1;
      }
    }

    if (targetIdx !== start.startIdx) {
      handleSelectMobileTab(MOBILE_TAB_ORDER[targetIdx], false);
      schedulePanelResetAfterSwipe(start.startIdx);
    } else {
      resetPagerTrackToIdx(start.startIdx);
    }
  };

  const handleMainTouchCancel = () => {
    const start = touchSwipeRef.current;
    touchSwipeRef.current = null;
    if (start?.locked === 'x') {
      resetPagerTrackToIdx(start.startIdx);
    }
  };

  // ── Workstream CRUD ───────────────────────────────────────────────────────────
  const handleSaveWs = (payload: {
    name: string;
    deadline: string;
    priority: PriorityLevel;
    progOverride: number | null;
    remarks: string;
  }) => {
    const editingId = wsModalState.editingWs?.id;
    setData((prev) => {
      if (editingId) {
        return {
          ...prev,
          workstreams: prev.workstreams.map((w) =>
            w.id === editingId ? { ...w, ...payload, updatedAt: Date.now() } : w
          ),
        };
      }
      const nextWs: Workstream = {
        id: uid(),
        tasks: [],
        archived: false,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        ...payload,
      };
      const nextList = [...prev.workstreams, nextWs];
      return {
        ...prev,
        workstreams: nextList,
        wsIdx: nextList.length - 1,
        taskIdx: 0,
      };
    });
    setWsModalState({ open: false, editingWs: null });
    showToast(editingId ? 'Workstream updated' : 'Workstream created');
  };

  const handleDeleteWs = (ws: Workstream) => {
    setConfirmState({
      title: 'Delete Workstream',
      message: `Delete "${ws.name}" and all of its tasks? This cannot be undone.`,
      confirmLabel: 'Delete',
      destructive: true,
      onConfirm: () => {
        setConfirmState(null);
        setData((prev) => {
          const idx = prev.workstreams.findIndex((w) => w.id === ws.id);
          if (idx < 0) return prev;
          const next = prev.workstreams.filter((w) => w.id !== ws.id);
          const nextWsIdx = Math.min(prev.wsIdx, Math.max(0, next.length - 1));
          const nextWs = next[nextWsIdx];
          const nextTaskIdx = nextWs
            ? Math.min(prev.taskIdx, Math.max(0, nextWs.tasks.length - 1))
            : 0;
          return {
            ...prev,
            workstreams: next,
            wsIdx: nextWsIdx,
            taskIdx: nextTaskIdx,
          };
        });
        showToast('Workstream deleted');
      },
    });
  };

  const handleArchiveWs = (wsId: string) => {
    setData((prev) => {
      const nextList = prev.workstreams.map((w) =>
        w.id === wsId ? { ...w, archived: true } : w
      );
      let nextWsIdx = prev.wsIdx;
      let nextTaskIdx = prev.taskIdx;
      if (prev.workstreams[prev.wsIdx]?.id === wsId) {
        const nextActive = nextList.findIndex((w) => !w.archived && w.id !== wsId);
        nextWsIdx = nextActive >= 0 ? nextActive : 0;
        nextTaskIdx = 0;
      }
      return {
        ...prev,
        workstreams: nextList,
        wsIdx: nextWsIdx,
        taskIdx: nextTaskIdx,
      };
    });
    showToast('Workstream archived');
  };

  const handleUnarchiveWs = (wsId: string) => {
    setData((prev) => ({
      ...prev,
      workstreams: prev.workstreams.map((w) =>
        w.id === wsId ? { ...w, archived: false } : w
      ),
    }));
    showToast('Workstream restored');
  };

  // ── Task & Step CRUD ──────────────────────────────────────────────────────────
  const openAddTask = (prefillDate = '', allowWsChoice = false) => {
    if (!data.workstreams.length) {
      showToast('Create a workstream first', 'error');
      setWsModalState({ open: true, editingWs: null });
      return;
    }
    const defaultId = activeWs?.id || data.workstreams[0].id;
    setTaskModalState({
      open: true,
      wsId: defaultId,
      editingTaskId: null,
      allowWsChoice,
      prefillDate,
    });
  };

  const openEditTask = (wsId: string, taskId: string) => {
    setTaskModalState({
      open: true,
      wsId,
      editingTaskId: taskId,
      allowWsChoice: false,
      prefillDate: '',
    });
  };

  const handleSaveTask = (payload: {
    wsId: string;
    title: string;
    due: string;
    status: TaskStatus;
    notes: string;
  }) => {
    const editingId = taskModalState.editingTaskId;
    setData((prev) => {
      const targetWsIdx = prev.workstreams.findIndex((w) => w.id === payload.wsId);
      if (targetWsIdx < 0) return prev;
      let newTaskIdx = prev.taskIdx;
      const nextWs = prev.workstreams.map((w, idx) => {
        if (idx !== targetWsIdx) return w;
        if (editingId) {
          return {
            ...w,
            tasks: w.tasks.map((t) =>
              t.id === editingId
                ? {
                    ...t,
                    title: payload.title,
                    due: payload.due,
                    status: payload.status,
                    notes: payload.notes,
                    updatedAt: Date.now(),
                  }
                : t
            ),
          };
        }
        const newTask = {
          id: uid(),
          title: payload.title,
          due: payload.due,
          status: payload.status,
          notes: payload.notes,
          steps: [],
          completedOpen: false,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        };
        const updatedTasks = [...w.tasks, newTask];
        newTaskIdx = updatedTasks.length - 1;
        return { ...w, tasks: updatedTasks };
      });
      return {
        ...prev,
        workstreams: nextWs,
        wsIdx: editingId ? prev.wsIdx : targetWsIdx,
        taskIdx: editingId ? prev.taskIdx : newTaskIdx,
      };
    });
    setTaskModalState((s) => ({ ...s, open: false }));
    showToast(editingId ? 'Task updated' : 'Task added');
  };

  const handleDeleteTask = (wsId: string, taskId: string) => {
    const ws = data.workstreams.find((w) => w.id === wsId);
    const t = ws?.tasks.find((x) => x.id === taskId);
    if (!t) return;
    setConfirmState({
      title: 'Delete Task',
      message: `Delete "${t.title}"?`,
      confirmLabel: 'Delete',
      destructive: true,
      onConfirm: () => {
        setConfirmState(null);
        setData((prev) => {
          const nextWs = prev.workstreams.map((w) =>
            w.id === wsId
              ? { ...w, tasks: w.tasks.filter((x) => x.id !== taskId) }
              : w
          );
          const curWs = nextWs[prev.wsIdx];
          const nextTaskIdx =
            curWs && curWs.id === wsId
              ? Math.min(prev.taskIdx, Math.max(0, curWs.tasks.length - 1))
              : prev.taskIdx;
          return { ...prev, workstreams: nextWs, taskIdx: nextTaskIdx };
        });
        showToast('Task deleted');
      },
    });
  };

  const handleCycleTaskStatus = (wsId: string, taskId: string) => {
    const cycle: Record<TaskStatus, TaskStatus> = {
      'not-started': 'in-progress',
      'in-progress': 'done',
      done: 'not-started',
    };
    setData((prev) => ({
      ...prev,
      workstreams: prev.workstreams.map((w) =>
        w.id === wsId
          ? {
              ...w,
              tasks: w.tasks.map((t) =>
                t.id === taskId
                  ? { ...t, status: cycle[t.status], updatedAt: Date.now() }
                  : t
              ),
            }
          : w
      ),
    }));
  };

  const handleToggleCompletedSteps = (wsId: string, taskId: string) => {
    setData((prev) => ({
      ...prev,
      workstreams: prev.workstreams.map((w) =>
        w.id === wsId
          ? {
              ...w,
              tasks: w.tasks.map((t) =>
                t.id === taskId ? { ...t, completedOpen: !t.completedOpen } : t
              ),
            }
          : w
      ),
    }));
  };

  const handleSaveStep = (payload: {
    title: string;
    notes: string;
    color: StepColor;
    reminder: boolean;
    reminderDate: string | null;
  }) => {
    const { wsId, taskId, editingStepId } = stepModalState;
    setData((prev) => ({
      ...prev,
      workstreams: prev.workstreams.map((w) =>
        w.id === wsId
          ? {
              ...w,
              tasks: w.tasks.map((t) => {
                if (t.id !== taskId) return t;
                if (editingStepId) {
                  return {
                    ...t,
                    steps: t.steps.map((s) =>
                      s.id === editingStepId
                        ? { ...s, ...payload, updatedAt: Date.now() }
                        : s
                    ),
                  };
                }
                const newStep: Step = {
                  id: uid(),
                  done: false,
                  current: false,
                  createdAt: Date.now(),
                  updatedAt: Date.now(),
                  ...payload,
                };
                return { ...t, steps: [...t.steps, newStep] };
              }),
            }
          : w
      ),
    }));
    setStepModalState((s) => ({ ...s, open: false }));
  };

  const handleDeleteStep = (wsId: string, taskId: string, stepId: string) => {
    setData((prev) => ({
      ...prev,
      workstreams: prev.workstreams.map((w) =>
        w.id === wsId
          ? {
              ...w,
              tasks: w.tasks.map((t) =>
                t.id === taskId
                  ? { ...t, steps: t.steps.filter((s) => s.id !== stepId) }
                  : t
              ),
            }
          : w
      ),
    }));
  };

  const handleCycleStep = (wsId: string, taskId: string, stepId: string) => {
    setData((prev) => ({
      ...prev,
      workstreams: prev.workstreams.map((w) =>
        w.id === wsId
          ? {
              ...w,
              tasks: w.tasks.map((t) =>
                t.id === taskId
                  ? {
                      ...t,
                      steps: t.steps.map((s) => {
                        if (s.id !== stepId || s.done) return s;
                        if (!s.current) return { ...s, current: true, updatedAt: Date.now() };
                        return { ...s, done: true, current: false, updatedAt: Date.now() };
                      }),
                    }
                  : t
              ),
            }
          : w
      ),
    }));
  };

  const handleUndoStep = (wsId: string, taskId: string, stepId: string) => {
    setData((prev) => ({
      ...prev,
      workstreams: prev.workstreams.map((w) =>
        w.id === wsId
          ? {
              ...w,
              tasks: w.tasks.map((t) =>
                t.id === taskId
                  ? {
                      ...t,
                      steps: t.steps.map((s) =>
                        s.id === stepId
                          ? { ...s, done: false, current: false, updatedAt: Date.now() }
                          : s
                      ),
                    }
                  : t
              ),
            }
          : w
      ),
    }));
  };

  const handleDismissReminder = (wsId: string, taskId: string, stepId: string) => {
    setData((prev) => ({
      ...prev,
      workstreams: prev.workstreams.map((w) =>
        w.id === wsId
          ? {
              ...w,
              tasks: w.tasks.map((t) =>
                t.id === taskId
                  ? {
                      ...t,
                      steps: t.steps.map((s) =>
                        s.id === stepId ? { ...s, reminder: false, reminderDate: null } : s
                      ),
                    }
                  : t
              ),
            }
          : w
      ),
    }));
  };

  // ── Drag & Drop + Mobile Reordering ───────────────────────────────────────────
  const handleWsDragStart = (e: React.DragEvent, wsId: string) => {
    setDragCtx({ type: 'ws', wsId });
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', wsId);
  };

  const handleWsDrop = (_e: React.DragEvent, targetWsId: string, before: boolean) => {
    if (!dragCtx) return;
    if (dragCtx.type === 'ws' && dragCtx.wsId !== targetWsId) {
      setData((prev) => {
        const curSelId = prev.workstreams[prev.wsIdx]?.id;
        const fromIdx = prev.workstreams.findIndex((w) => w.id === dragCtx.wsId);
        if (fromIdx < 0) return prev;
        const list = [...prev.workstreams];
        const [moved] = list.splice(fromIdx, 1);
        let toIdx = list.findIndex((w) => w.id === targetWsId);
        if (toIdx < 0) return prev;
        if (!before) toIdx++;
        list.splice(toIdx, 0, moved);
        const ns = list.findIndex((w) => w.id === curSelId);
        return { ...prev, workstreams: list, wsIdx: ns >= 0 ? ns : prev.wsIdx };
      });
    } else if (dragCtx.type === 'task' && dragCtx.wsId !== targetWsId && dragCtx.taskId) {
      const targetName =
        data.workstreams.find((w) => w.id === targetWsId)?.name || 'workstream';
      setData((prev) => {
        const srcIdx = prev.workstreams.findIndex((w) => w.id === dragCtx.wsId);
        const dstIdx = prev.workstreams.findIndex((w) => w.id === targetWsId);
        if (srcIdx < 0 || dstIdx < 0) return prev;
        const movedTask = prev.workstreams[srcIdx].tasks.find(
          (t) => t.id === dragCtx.taskId
        );
        if (!movedTask) return prev;
        const nextWs = prev.workstreams.map((w, idx) => {
          if (idx === srcIdx) {
            return { ...w, tasks: w.tasks.filter((t) => t.id !== dragCtx.taskId) };
          }
          if (idx === dstIdx) {
            return { ...w, tasks: [...w.tasks, movedTask] };
          }
          return w;
        });
        const curWs = nextWs[prev.wsIdx];
        const nextTaskIdx = curWs
          ? Math.min(prev.taskIdx, Math.max(0, curWs.tasks.length - 1))
          : 0;
        return { ...prev, workstreams: nextWs, taskIdx: nextTaskIdx };
      });
      showToast(`Moved task to "${targetName}"`);
    }
    setDragCtx(null);
  };

  const handleTaskDragStart = (e: React.DragEvent, wsId: string, taskId: string) => {
    setDragCtx({ type: 'task', wsId, taskId });
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', taskId);
  };

  const handleTaskDrop = (
    _e: React.DragEvent,
    wsId: string,
    targetTaskId: string,
    before: boolean
  ) => {
    if (!dragCtx || dragCtx.type !== 'task' || dragCtx.wsId !== wsId || !dragCtx.taskId) {
      setDragCtx(null);
      return;
    }
    if (dragCtx.taskId === targetTaskId) {
      setDragCtx(null);
      return;
    }
    setData((prev) => {
      const nextWs = prev.workstreams.map((w) => {
        if (w.id !== wsId) return w;
        const fromIdx = w.tasks.findIndex((t) => t.id === dragCtx.taskId);
        if (fromIdx < 0) return w;
        const tasks = [...w.tasks];
        const [moved] = tasks.splice(fromIdx, 1);
        let toIdx = tasks.findIndex((t) => t.id === targetTaskId);
        if (toIdx < 0) return w;
        if (!before) toIdx++;
        tasks.splice(toIdx, 0, moved);
        return { ...w, tasks };
      });
      const curWs = nextWs[prev.wsIdx];
      const selTaskId = prev.workstreams[prev.wsIdx]?.tasks[prev.taskIdx]?.id;
      const nextTaskIdx =
        curWs && selTaskId
          ? Math.max(0, curWs.tasks.findIndex((t) => t.id === selTaskId))
          : prev.taskIdx;
      return { ...prev, workstreams: nextWs, taskIdx: nextTaskIdx };
    });
    setDragCtx(null);
  };

  const handleMoveTaskOrder = (wsId: string, fromIdx: number, toIdx: number) => {
    if (fromIdx === toIdx) return;
    setData((prev) => ({
      ...prev,
      workstreams: prev.workstreams.map((w) => {
        if (w.id !== wsId) return w;
        const tasks = [...w.tasks];
        const [moved] = tasks.splice(fromIdx, 1);
        tasks.splice(toIdx, 0, moved);
        return { ...w, tasks };
      }),
    }));
  };

  const handleStepDragStart = (
    e: React.DragEvent,
    wsId: string,
    taskId: string,
    stepId: string
  ) => {
    e.stopPropagation();
    setDragCtx({ type: 'step', wsId, taskId, stepId });
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', stepId);
  };

  const handleStepDrop = (
    _e: React.DragEvent,
    wsId: string,
    taskId: string,
    targetStepId: string,
    before: boolean
  ) => {
    if (
      !dragCtx ||
      dragCtx.type !== 'step' ||
      dragCtx.taskId !== taskId ||
      !dragCtx.stepId ||
      dragCtx.stepId === targetStepId
    ) {
      setDragCtx(null);
      return;
    }
    setData((prev) => ({
      ...prev,
      workstreams: prev.workstreams.map((w) =>
        w.id !== wsId
          ? w
          : {
              ...w,
              tasks: w.tasks.map((t) => {
                if (t.id !== taskId) return t;
                const fromIdx = t.steps.findIndex((s) => s.id === dragCtx.stepId);
                if (fromIdx < 0) return t;
                const steps = [...t.steps];
                const [moved] = steps.splice(fromIdx, 1);
                let toIdx = steps.findIndex((s) => s.id === targetStepId);
                if (toIdx < 0) return t;
                if (!before) toIdx++;
                steps.splice(toIdx, 0, moved);
                return { ...t, steps };
              }),
            }
      ),
    }));
    setDragCtx(null);
  };

  const handleMoveStepOrder = (
    wsId: string,
    taskId: string,
    fromIdx: number,
    toIdx: number
  ) => {
    if (fromIdx === toIdx) return;
    setData((prev) => ({
      ...prev,
      workstreams: prev.workstreams.map((w) =>
        w.id !== wsId
          ? w
          : {
              ...w,
              tasks: w.tasks.map((t) => {
                if (t.id !== taskId) return t;
                const steps = [...t.steps];
                const [moved] = steps.splice(fromIdx, 1);
                steps.splice(toIdx, 0, moved);
                return { ...t, steps };
              }),
            }
      ),
    }));
  };

  const handleDropTaskOnDate = (dateStr: string) => {
    if (!dragCtx || dragCtx.type !== 'task' || !dragCtx.taskId) return;
    const taskTitle =
      data.workstreams
        .find((w) => w.id === dragCtx.wsId)
        ?.tasks.find((t) => t.id === dragCtx.taskId)?.title || '';
    setData((prev) => ({
      ...prev,
      workstreams: prev.workstreams.map((w) =>
        w.id === dragCtx.wsId
          ? {
              ...w,
              tasks: w.tasks.map((t) =>
                t.id === dragCtx.taskId ? { ...t, due: dateStr, updatedAt: Date.now() } : t
              ),
            }
          : w
      ),
    }));
    setSelectedDate(dateStr);
    setDragCtx(null);
    if (taskTitle) {
      showToast(`Due date set to ${fmtD(dateStr)} for "${taskTitle}"`);
    }
  };

  // ── Meeting Brief Prep ────────────────────────────────────────────────────────
  const handleOpenPrep = (item: CalendarAgendaItem) => {
    const existing = data.meetingBriefs[item.prepKey];
    if (!existing) {
      const defaultDraft = [
        '1) Objective / Desired Outcome',
        '- ',
        '',
        '2) Key Talking Points & Updates',
        '- ',
      ].join('\n');
      setData((prev) => ({
        ...prev,
        meetingBriefs: {
          ...prev.meetingBriefs,
          [item.prepKey]: {
            text: defaultDraft,
            updatedAt: Date.now(),
            title: item.rawTitle || item.title || 'Meeting',
            dateStr: item.dateStr || selectedDate,
            timeStr: item.time || (item.kind === 'ics' ? 'All day' : item.sub || ''),
            calLabel: item.calLabel || 'Calendar',
          },
        },
      }));
    }
    setActivePrepEvent(item);
    selectCalDate(item.dateStr);
    setAppTab('calendar');
    setMobileTab('calendar');
  };

  const handleChangeBriefText = (val: string) => {
    if (!activePrepEvent) return;
    const k = activePrepEvent.prepKey;
    setData((prev) => ({
      ...prev,
      meetingBriefs: {
        ...prev.meetingBriefs,
        [k]: {
          title: activePrepEvent.rawTitle || activePrepEvent.title,
          dateStr: activePrepEvent.dateStr,
          timeStr:
            activePrepEvent.time ||
            (activePrepEvent.kind === 'ics' ? 'All day' : activePrepEvent.sub || ''),
          calLabel: activePrepEvent.calLabel,
          text: val,
          updatedAt: Date.now(),
        },
      },
    }));
  };

  const handleCopyBrief = () => {
    if (!activePrepEvent) return;
    const txt = data.meetingBriefs[activePrepEvent.prepKey]?.text || '';
    navigator.clipboard
      ?.writeText(txt)
      .then(() => showToast('Meeting brief copied to clipboard'))
      .catch(() => showToast('Copied'));
  };

  const handleDeleteBrief = () => {
    if (!activePrepEvent) return;
    const k = activePrepEvent.prepKey;
    setData((prev) => {
      const next = { ...prev.meetingBriefs };
      delete next[k];
      return { ...prev, meetingBriefs: next };
    });
    setActivePrepEvent(null);
    showToast('Meeting brief cleared');
  };

  // ── Calendar Meta, Feeds & .ics Import / Export ───────────────────────────────
  const handleToggleCalEnabled = (calKey: string) => {
    setData((prev) => {
      const existing =
        prev.calMeta[calKey] ||
        pickCalMetaDefaults(prev.calMeta, calKey, prev.themeCfg.accent);
      return {
        ...prev,
        calMeta: {
          ...prev.calMeta,
          [calKey]: { ...existing, enabled: existing.enabled === false },
        },
      };
    });
  };

  const handleSetCalColor = (calKey: string, colorKey: string) => {
    setData((prev) => {
      const existing =
        prev.calMeta[calKey] ||
        pickCalMetaDefaults(prev.calMeta, calKey, prev.themeCfg.accent);
      return {
        ...prev,
        calMeta: {
          ...prev.calMeta,
          [calKey]: { ...existing, colorKey },
        },
      };
    });
  };

  const ingestIcsFiles = async (
    fileList: FileList | File[],
    mode: 'events' | 'tasks',
    targetWsId: string,
    perFileNames: string[] = [],
    silentToast = false
  ): Promise<number> => {
    const files = Array.from(fileList || []);
    if (!files.length) return 0;

    const extractedPairs: { text: string; fileName: string; override: string }[] = [];
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const override = perFileNames[i] || '';
      try {
        if (/\.zip$/i.test(file.name)) {
          const buf = await file.arrayBuffer();
          const extracted = await extractIcsFromZipBuffer(buf);
          extracted.forEach((item) =>
            extractedPairs.push({
              text: item.text,
              fileName: item.name,
              override: files.length === 1 && extracted.length === 1 ? override : '',
            })
          );
        } else {
          const text = await file.text();
          extractedPairs.push({ text, fileName: file.name, override });
        }
      } catch {
        if (!silentToast) showToast(`Failed to read ${file.name}`, 'error');
      }
    }

    const parsedEntries = extractedPairs
      .map((pair) => {
        const cleanFallback = pair.fileName.replace(/\s*\(\d+\)(?=\.(?:ics|zip)$|$)/i, '');
        const { calName, events: parsed, validCalendar } = parseIcsContent(
          pair.text,
          cleanFallback
        );
        const finalName = pair.override.trim() || calName;
        return { pair, parsed, validCalendar, finalName };
      })
      .filter(({ parsed, validCalendar }) =>
        mode === 'tasks' ? parsed.length > 0 : validCalendar || parsed.length > 0
      );

    const calCount = parsedEntries.length;
    const totalAdded = parsedEntries.reduce((sum, entry) => sum + entry.parsed.length, 0);

    if (calCount > 0) {
      setData((prev) => {
        let nextWs = [...prev.workstreams];
        let nextEvents = [...prev.icsEvents];
        const nextMeta = { ...prev.calMeta };
        let nextWsIdx = prev.wsIdx;

        for (const { pair, parsed, finalName } of parsedEntries) {
          if (mode === 'tasks') {
            let wsIndex = nextWs.findIndex((w) => w.id === targetWsId);
            if (wsIndex < 0 || targetWsId === '__new__') {
              const created: Workstream = {
                id: uid(),
                name: finalName || 'Imported Calendar',
                deadline: '',
                priority: 'medium',
                progOverride: null,
                remarks: `Imported from ${pair.fileName}`,
                tasks: [],
                archived: false,
                createdAt: Date.now(),
                updatedAt: Date.now(),
              };
              nextWs = [...nextWs, created];
              wsIndex = nextWs.length - 1;
              nextWsIdx = wsIndex;
            }
            const addedTasks = parsed.map((p) => {
              const noteParts = [
                p.time ? `Time: ${p.time}` : '',
                p.location ? `Location: ${p.location}` : '',
                p.rrule ? `Recurring: ${p.rrule}` : '',
                p.description || '',
              ].filter(Boolean);
              return {
                id: uid(),
                title: p.title,
                due: p.date,
                status: 'not-started' as TaskStatus,
                notes: noteParts.join('\n'),
                steps: [],
                completedOpen: false,
                createdAt: Date.now(),
                updatedAt: Date.now(),
              };
            });
            nextWs[wsIndex] = {
              ...nextWs[wsIndex],
              tasks: [...nextWs[wsIndex].tasks, ...addedTasks],
            };
          } else {
            const coloredEvents: IcsEvent[] = parsed.map((e) => ({ ...e, source: finalName }));
            if (!nextMeta[finalName]) {
              nextMeta[finalName] = pickCalMetaDefaults(
                nextMeta,
                finalName,
                prev.themeCfg.accent
              );
            }
            nextEvents = [
              ...nextEvents.filter((e) => (e.source || 'Imported Calendar') !== finalName),
              ...coloredEvents,
            ];
          }
        }

        return {
          ...prev,
          workstreams: nextWs,
          icsEvents: nextEvents,
          calMeta: nextMeta,
          wsIdx: nextWsIdx,
          lastAutoSync: mode === 'events' ? Date.now() : prev.lastAutoSync,
        };
      });
    }

    if (calCount > 0) {
      setSyncStatus({
        msg: `Loaded ${calCount} calendar(s) (${totalAdded} series/events).`,
        isError: false,
      });
      if (!silentToast) {
        showToast(
          mode === 'tasks'
            ? `Imported ${totalAdded} item(s) as tasks`
            : `Loaded ${calCount} calendar(s) (${totalAdded} series/events)`
        );
      }
    } else if (!silentToast) {
      showToast('No valid .ics calendar found in selected file(s)', 'error');
    }
    return calCount;
  };

  const handleSyncFeeds = async (fromQuickBtn = false, isAutoOpen = false) => {
    if (isSyncing) return;
    const currentFeeds = latestDataRef.current?.icsFeeds || data.icsFeeds;
    const configured = currentFeeds.filter((r) => (r.url || '').trim());
    if (!configured.length) {
      if (fromQuickBtn) {
        showToast('Add a calendar URL in Settings first', 'error');
        setCalSettingsOpen(true);
      } else if (!isAutoOpen) {
        setSyncStatus({
          msg: 'Enter at least one calendar URL above, then press Sync.',
          isError: true,
        });
      }
      return;
    }
    const activeRows = configured.filter((r) => r.enabled !== false);
    if (!activeRows.length) {
      if (!isAutoOpen) {
        const msg = 'All calendar URLs are currently toggled off in Settings.';
        setSyncStatus({ msg, isError: true });
        if (fromQuickBtn) showToast(msg, 'error');
      }
      return;
    }

    setIsSyncing(true);
    setSyncStatus({
      msg: `Fetching ${activeRows.length} enabled calendar link(s)…`,
      isError: false,
    });

    try {
      const settled = await Promise.all(
        activeRows.map(async (row) => {
          const normUrl = normalizeSubscribedUrl(row.url);
          const customName = (row.name || row.customName || '').trim();
          try {
            const f = await downloadUrlAsIcsFile(normUrl, customName);
            return { ok: true as const, file: f, name: customName };
          } catch {
            return { ok: false as const };
          }
        })
      );

      const files = settled.filter((r) => r.ok).map((r) => r.file);
      const names = settled.filter((r) => r.ok).map((r) => r.name);
      const failed = settled.filter((r) => !r.ok).length;

      let loadedCount = 0;
      if (files.length) {
        loadedCount = await ingestIcsFiles(files, 'events', '', names, true);
      }

      if (failed > 0 && loadedCount === 0) {
        setSyncStatus({
          msg: 'External calendar link blocked or invalid. Check URL or drop a .ics file below.',
          isError: true,
        });
        if (!isAutoOpen) {
          if (fromQuickBtn) setCalSettingsOpen(true);
          showToast('Calendar link failed — check URL in Settings', 'error');
        }
      } else if (loadedCount === 0) {
        setSyncStatus({
          msg: 'No valid calendar data found in the enabled calendar link(s).',
          isError: true,
        });
        if (!isAutoOpen) {
          showToast('No valid calendar data found', 'error');
        }
      } else if (failed > 0) {
        setSyncStatus({
          msg: `Synced ${loadedCount} calendar(s). ${failed} link(s) failed to fetch.`,
          isError: false,
        });
        showToast(`Synced ${loadedCount} calendar(s)`);
      } else {
        setSyncStatus({
          msg: `Synced ${loadedCount} calendar(s) successfully!`,
          isError: false,
        });
        showToast(`Synced ${loadedCount} calendar(s)`);
      }
    } finally {
      setIsSyncing(false);
    }
  };

  // Automatically sync calendar when app opens
  useEffect(() => {
    if (!ready || needsSetup || !userUid || hasAutoSyncedOnOpenRef.current) return;
    const configured = (latestDataRef.current?.icsFeeds || []).filter(
      (r) => (r.url || '').trim() && r.enabled !== false
    );
    if (configured.length > 0) {
      hasAutoSyncedOnOpenRef.current = true;
      void handleSyncFeeds(false, true);
    }
  }, [ready, needsSetup, userUid]);

  const handleExportIcs = (opts: {
    incWs: boolean;
    incTasks: boolean;
    incRems: boolean;
    hideDone: boolean;
  }) => {
    const { content, count } = buildExportIcsContent(data.workstreams, opts);
    if (!count) {
      showToast('No dated items match export selection', 'error');
      return;
    }
    const blob = new Blob([content], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `work-tracker-${toDateStr(new Date())}.ics`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast(`Exported ${count} item(s) to .ics`);
  };

  // ── Backup Export & Import + Restore Snapshot ────────────────────────────────
  const handleExportJson = () => {
    const cur = latestDataRef.current;
    const payload = {
      version: cur.version || 'wt_v14',
      exportedAt: new Date().toISOString(),
      workstreams: cur.workstreams,
      icsEvents: cur.icsEvents,
      calMeta: cur.calMeta,
      icsFeeds: cur.icsFeeds,
      meetingBriefs: cur.meetingBriefs,
      themeCfg: cur.themeCfg,
      wsIdx: cur.wsIdx,
      taskIdx: cur.taskIdx,
      expenses: expenseLatestRef.current,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `work-tracker-${toDateStr(new Date())}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast('Backup exported successfully (including expenses)');
  };

  const handleExportToSupabase = async () => {
    if (exportingSupabase) return;
    const endpoint = resolveExportDataEndpoint();
    if (!endpoint) {
      showToast(
        'Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in your build settings to export to Supabase.',
        'error'
      );
      return;
    }
    const currentUser = auth.currentUser;
    if (!currentUser) {
      showToast('Please sign in first before exporting to Supabase.', 'error');
      return;
    }
    setExportingSupabase(true);
    try {
      const idToken = await currentUser.getIdToken();
      const cur = latestDataRef.current;
      const payload = {
        version: cur.version || 'wt_v14',
        exportedAt: new Date().toISOString(),
        workstreams: cur.workstreams,
        icsEvents: cur.icsEvents,
        calMeta: cur.calMeta,
        icsFeeds: cur.icsFeeds,
        meetingBriefs: cur.meetingBriefs,
        themeCfg: cur.themeCfg,
        wsIdx: cur.wsIdx,
        taskIdx: cur.taskIdx,
        expenses: expenseLatestRef.current,
      };
      const resp = await fetch(endpoint.url, {
        method: 'POST',
        headers: buildAssistantHeaders(idToken, endpoint.mode),
        body: JSON.stringify(payload),
      });
      const text = await resp.text();
      let parsed: {
        error?: string;
        counts?: {
          workstreams?: number;
          tasks?: number;
          steps?: number;
          calendarEvents?: number;
          meetingBriefs?: number;
          expenseEntries?: number;
        };
      } = {};
      try {
        parsed = text ? (JSON.parse(text) as typeof parsed) : {};
      } catch {
        parsed = { error: text };
      }
      if (!resp.ok) {
        throw new Error(formatExportErrorMessage(resp.status, parsed.error || ''));
      }
      const c = parsed.counts || {};
      showToast(
        `Exported to Supabase: ${c.workstreams ?? 0} workstreams, ${c.tasks ?? 0} tasks, ${c.calendarEvents ?? 0} events, ${c.expenseEntries ?? 0} expenses`
      );
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Failed to export data to Supabase.',
        'error'
      );
    } finally {
      setExportingSupabase(false);
    }
  };

  const handleImportJsonFile = async (file?: File) => {
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as Partial<TrackerData> & {
        expenses?: Partial<ExpenseData>;
      };
      if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.workstreams)) {
        showToast('Invalid Work Tracker backup file', 'error');
        return;
      }
      const wsCount = parsed.workstreams.length;
      const evCount = Array.isArray(parsed.icsEvents) ? parsed.icsEvents.length : 0;
      const hasExpenses =
        !!parsed.expenses &&
        typeof parsed.expenses === 'object' &&
        Array.isArray(parsed.expenses.entries);
      const expCount = hasExpenses ? parsed.expenses!.entries!.length : 0;
      const summaryParts = [
        `${wsCount} workstream${wsCount === 1 ? '' : 's'}`,
        `${evCount} calendar event${evCount === 1 ? '' : 's'}`,
      ];
      if (hasExpenses) {
        summaryParts.push(`${expCount} expense${expCount === 1 ? '' : 's'}`);
      }
      setConfirmState({
        title: 'Import JSON Backup',
        message: `Replace the current workspace across connected devices with this backup (${summaryParts.join(', ')})? You can still undo right after importing.`,
        confirmLabel: 'Import Backup',
        onConfirm: () => {
          setConfirmState(null);
          const cur = latestDataRef.current;
          const hydrated = hydrateTrackerData({
            ...parsed,
            sidebarOpen: cur.sidebarOpen,
            archiveOpen: cur.archiveOpen,
            remindersOpen: cur.remindersOpen,
            taskLayout: cur.taskLayout,
            lastAutoSync: Date.now(),
          });
          setData(hydrated);
          if (hasExpenses && parsed.expenses) {
            const nextMonth =
              typeof parsed.expenses.selectedMonth === 'string' &&
              /^\d{4}-\d{2}$/.test(parsed.expenses.selectedMonth)
                ? parsed.expenses.selectedMonth
                : expenseLatestRef.current.selectedMonth;
            const nextEntries = parsed.expenses.entries!;
            handleUpdateExpenses(() => ({
              selectedMonth: nextMonth,
              entries: nextEntries,
            }));
          }
          setActivePrepEvent(null);
          showToast('Backup imported and synced');
        },
      });
    } catch {
      showToast('Failed to read JSON backup file', 'error');
    }
  };

  const handleResetDefaultData = () => {
    setConfirmState({
      title: 'Restore Initial Snapshot',
      message:
        'Restore the built-in saved workspace snapshot across your connected devices? Any changes made after initial load will be replaced.',
      confirmLabel: 'Restore Snapshot',
      destructive: true,
      onConfirm: async () => {
        setConfirmState(null);
        if (!user) return;
        isCloudWritingRef.current = true;
        try {
          const seeded = await fetchBundledSeedData();
          const baseline = await initializeCloudWorkspace(user.uid, seeded, true);
          cloudBaselineRef.current = baseline;
          hasPendingLocalSyncRef.current = false;
          applyCloudSnapshot(seeded, false);
          setActivePrepEvent(null);
          showToast('Restored initial saved workspace');
        } catch {
          showToast('Failed to restore initial workspace', 'error');
        } finally {
          isCloudWritingRef.current = false;
        }
      },
    });
  };

  // Editing modal lookups
  const editingTask = useMemo(() => {
    if (!taskModalState.editingTaskId) return null;
    const ws = data.workstreams.find((w) => w.id === taskModalState.wsId);
    return ws?.tasks.find((t) => t.id === taskModalState.editingTaskId) || null;
  }, [data.workstreams, taskModalState.wsId, taskModalState.editingTaskId]);

  const editingStep = useMemo(() => {
    if (!stepModalState.editingStepId) return null;
    const ws = data.workstreams.find((w) => w.id === stepModalState.wsId);
    const t = ws?.tasks.find((x) => x.id === stepModalState.taskId);
    return t?.steps.find((s) => s.id === stepModalState.editingStepId) || null;
  }, [
    data.workstreams,
    stepModalState.wsId,
    stepModalState.taskId,
    stepModalState.editingStepId,
  ]);

  // ── Shared Calendar Month Navigation ──────────────────────────────────────────
  const prevCalMonth = () => {
    if (calMonth === 0) {
      setCalMonth(11);
      setCalYear((y) => y - 1);
    } else {
      setCalMonth((m) => m - 1);
    }
  };
  const nextCalMonth = () => {
    if (calMonth === 11) {
      setCalMonth(0);
      setCalYear((y) => y + 1);
    } else {
      setCalMonth((m) => m + 1);
    }
  };
  const jumpToday = () => {
    const t = new Date();
    setCalYear(t.getFullYear());
    setCalMonth(t.getMonth());
    setSelectedDate(toDateStr(t));
  };

  // ── Feed Row Handlers ─────────────────────────────────────────────────────────
  const handleAddFeedRow = () => {
    setData((prev) => ({
      ...prev,
      icsFeeds: [...prev.icsFeeds, { id: uid(), name: '', url: '', enabled: true }],
    }));
  };

  const handleUpdateFeedRow = (id: string, patch: Partial<IcsFeed>) => {
    setData((prev) => {
      const exists = prev.icsFeeds.some((f) => f.id === id);
      if (!exists) {
        return {
          ...prev,
          icsFeeds: [...prev.icsFeeds, { id, name: '', url: '', enabled: true, ...patch }],
        };
      }
      return {
        ...prev,
        icsFeeds: prev.icsFeeds.map((f) => (f.id === id ? { ...f, ...patch } : f)),
      };
    });
  };

  const handleRemoveFeedRow = (id: string) => {
    setData((prev) => {
      const next = prev.icsFeeds.filter((f) => f.id !== id);
      return {
        ...prev,
        icsFeeds: next.length ? next : [{ id: uid(), name: '', url: '', enabled: true }],
      };
    });
  };

  const handleToggleFeedRow = (id: string) => {
    setData((prev) => {
      const row = prev.icsFeeds.find((f) => f.id === id);
      if (!row) return prev;
      const nextEnabled = row.enabled === false;
      const linkedCal = row.syncedSource || (row.name || row.customName || '').trim();
      const nextMeta = { ...prev.calMeta };
      if (linkedCal && (nextMeta[linkedCal] || distinctSources.includes(linkedCal))) {
        const cur =
          nextMeta[linkedCal] ||
          pickCalMetaDefaults(nextMeta, linkedCal, prev.themeCfg.accent);
        nextMeta[linkedCal] = { ...cur, enabled: nextEnabled };
      }
      return {
        ...prev,
        icsFeeds: prev.icsFeeds.map((f) =>
          f.id === id ? { ...f, enabled: nextEnabled } : f
        ),
        calMeta: nextMeta,
      };
    });
  };

  const handleRemoveIcsSource = (src: string) => {
    setData((prev) => {
      const nextMeta = { ...prev.calMeta };
      delete nextMeta[src];
      return {
        ...prev,
        icsEvents: prev.icsEvents.filter(
          (e) => (e.source || 'Imported Calendar') !== src
        ),
        calMeta: nextMeta,
      };
    });
  };

  const handleClearAllIcs = () => {
    setData((prev) => {
      const nextMeta = { ...prev.calMeta };
      distinctSources.forEach((s) => delete nextMeta[s]);
      return { ...prev, icsEvents: [], calMeta: nextMeta };
    });
    showToast('Cleared imported calendars');
  };

  // Render Task Tracker view (used on Desktop Tracker & Mobile Tasks tab)
  const renderTrackerWorkspace = (isMobile: boolean) => (
    <div className="flex flex-col gap-3.5">
      <div className="flex items-center justify-between gap-2 pb-2 border-b border-[var(--border)]">
        <span className="inline-flex items-center gap-1.5">
          <Layers className="w-4 h-4 text-[var(--muted)] shrink-0" aria-hidden="true" />
          <span className="font-display text-[13px] font-extrabold uppercase tracking-[0.06em] text-[var(--text)]">
            Workstreams
          </span>
          <span className="font-mono-num text-[12px] text-[var(--muted)]">
            ({activeWorkstreamsList.length})
          </span>
        </span>
        <button
          type="button"
          onClick={() => setWsModalState({ open: true, editingWs: null })}
          title="Add Workstream"
          aria-label="Add Workstream"
          className="w-7 h-7 rounded-lg text-[var(--muted)] hover:bg-[var(--s2)] hover:text-[var(--text)] flex items-center justify-center cursor-pointer transition-colors shrink-0"
        >
          <Plus className="w-4 h-4" />
        </button>
      </div>

      {!activeWs ? (
        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-8 text-center shadow-[var(--sh)]">
          <p className="text-sm text-[var(--muted)] mb-3">
            No workstreams yet. Add your first workstream to start tracking your workload.
          </p>
          <button
            type="button"
            onClick={() => setWsModalState({ open: true, editingWs: null })}
            className="px-4 py-2 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold cursor-pointer"
          >
            + Add First Workstream
          </button>
        </div>
      ) : (
        <>
          <WorkstreamCard
            ws={activeWs}
            workstreams={data.workstreams}
            onSelectWs={selectWs}
            onEdit={() => setWsModalState({ open: true, editingWs: activeWs })}
            onDelete={() => handleDeleteWs(activeWs)}
            onArchive={() => handleArchiveWs(activeWs.id)}
            onUnarchive={() => handleUnarchiveWs(activeWs.id)}
            onSelectDate={openCalendarOnDate}
            onFocusTaskClick={(taskId) => {
              const ti = activeWs.tasks.findIndex((t) => t.id === taskId);
              if (ti >= 0) setData((prev) => ({ ...prev, taskIdx: ti }));
            }}
          />

          <TaskSection
            ws={activeWs}
            taskIdx={data.taskIdx}
            taskLayout={data.taskLayout}
            allowStacked={!isMobile}
            onSetTaskLayout={(mode: TaskLayout) =>
              setData((prev) => ({ ...prev, taskLayout: mode }))
            }
            onSelectTaskIdx={(idx) => setData((prev) => ({ ...prev, taskIdx: idx }))}
            onAddTask={() => openAddTask()}
            onEditTask={openEditTask}
            onDeleteTask={handleDeleteTask}
            onCycleTaskStatus={handleCycleTaskStatus}
            onToggleCompletedSteps={handleToggleCompletedSteps}
            onAddStep={(wsId, taskId) =>
              setStepModalState({ open: true, wsId, taskId, editingStepId: null })
            }
            onEditStep={(wsId, taskId, stepId) =>
              setStepModalState({ open: true, wsId, taskId, editingStepId: stepId })
            }
            onDeleteStep={handleDeleteStep}
            onCycleStep={handleCycleStep}
            onUndoStep={handleUndoStep}
            onMoveTaskOrder={handleMoveTaskOrder}
            onMoveStepOrder={handleMoveStepOrder}
            onSelectDate={openCalendarOnDate}
            dragCtx={dragCtx}
            onTaskDragStart={handleTaskDragStart}
            onTaskDrop={handleTaskDrop}
            onStepDragStart={handleStepDragStart}
            onStepDrop={handleStepDrop}
            onDragEnd={() => setDragCtx(null)}
          />
        </>
      )}
    </div>
  );

  const calendarNode = (
    <CalendarTab
      calYear={calYear}
      calMonth={calMonth}
      selectedDate={selectedDate}
      calMap={calMap}
      calMeta={data.calMeta}
      distinctSources={distinctSources}
      accent={data.themeCfg.accent}
      effectiveDark={effectiveDark}
      meetingBriefs={data.meetingBriefs}
      activePrepEvent={activePrepEvent}
      isSyncing={isSyncing}
      dragCtx={dragCtx}
      onPrevMonth={prevCalMonth}
      onNextMonth={nextCalMonth}
      onJumpToday={jumpToday}
      onSelectDate={selectCalDate}
      onToggleCalEnabled={handleToggleCalEnabled}
      onSyncCalendars={() => handleSyncFeeds(true)}
      onOpenCalSettings={() => {
        setSyncStatus(null);
        setCalSettingsOpen(true);
      }}
      onAddTaskForDate={(ds) => openAddTask(ds, true)}
      onDropTaskOnDate={handleDropTaskOnDate}
      onTaskDragStart={handleTaskDragStart}
      onDragEnd={() => setDragCtx(null)}
      onSelectWs={selectWs}
      onJumpToTask={jumpToTask}
      onOpenPrep={handleOpenPrep}
      onChangeBriefText={handleChangeBriefText}
      onCopyBrief={handleCopyBrief}
      onDeleteBrief={handleDeleteBrief}
      onCloseBrief={() => setActivePrepEvent(null)}
    />
  );

  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--bg)] text-[var(--muted)] text-sm">
        Loading Productivity Tools…
      </div>
    );
  }

  if (!user) {
    return (
      <SignInScreen
        onSignIn={() => void handleGoogleSignIn()}
        loading={authLoading}
        error={authError}
      />
    );
  }

  if (!ready) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--bg)] text-[var(--muted)] text-sm">
        Syncing your cloud workspace…
      </div>
    );
  }

  if (needsSetup) {
    return (
      <WorkspaceSetupScreen
        userEmail={user.email}
        busy={setupBusy}
        error={setupError}
        onImportExisting={() => void handleSetupImportExisting()}
        onStartEmpty={() => void handleSetupStartEmpty()}
        onSignOut={() => void handleSignOut()}
      />
    );
  }

  return (
    <div className="h-dvh lg:h-screen flex flex-col bg-[var(--bg)] text-[var(--text)] overflow-hidden">
      <TopHeader
        appTab={appTab}
        onSetAppTab={(t) => {
          setAppTab(t);
          if (t === 'calendar') setMobileTab('calendar');
          else if (t === 'assistant') setMobileTab('assistant');
          else if (t === 'expense') {
            setMobileTab('expense');
            setExpenseResetTick((n) => n + 1);
          } else if (mobileTab !== 'tasks') setMobileTab('tasks');
        }}
        filters={filters}
        onChangeFilter={handleChangeFilter}
        onClearSearch={() => setFilters((f) => ({ ...f, query: '' }))}
        onToggleFilterBar={() =>
          setFilters((f) => ({ ...f, barOpen: !f.barOpen }))
        }
        themeCfg={data.themeCfg}
        canUndo={canUndo}
        onUndo={handleUndo}
        onChangeThemeMode={handleChangeThemeMode}
        onChangeDarkPreset={handleChangeDarkPreset}
        onChangeAccent={handleChangeAccent}
        onExportJson={handleExportJson}
        onExportSupabase={() => void handleExportToSupabase()}
        exportingSupabase={exportingSupabase}
        onImportJson={() => jsonImportRef.current?.click()}
        onResetDefaultData={handleResetDefaultData}
        searchInputRef={searchInputRef}
        userEmail={user.email}
        onSignOut={() => void handleSignOut()}
      />

      <FilterBar
        filters={filters}
        onChangeFilter={handleChangeFilter}
        onReset={resetFilters}
      />

      {/* Main Workspace */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Center Main Area */}
        <main
          className={`flex-1 min-w-0 min-h-0 lg:overflow-y-auto lg:pb-10 ${
            isFiltering ? 'overflow-y-auto pb-6' : 'overflow-hidden'
          }`}
          onTouchStart={handleMainTouchStart}
          onTouchMove={handleMainTouchMove}
          onTouchEnd={handleMainTouchEnd}
          onTouchCancel={handleMainTouchCancel}
        >
          {/* Desktop Views */}
          <div
            className={`hidden lg:block mx-auto px-6 pt-5 ${
              appTab === 'calendar' && !isFiltering
                ? 'max-w-[1320px]'
                : (appTab === 'expense' || appTab === 'assistant') && !isFiltering
                  ? 'max-w-[900px]'
                  : 'max-w-[780px]'
            }`}
          >
            {isFiltering ? (
              <SearchResults
                workstreams={data.workstreams}
                activeWsIdx={data.wsIdx}
                icsEvents={data.icsEvents}
                calMeta={data.calMeta}
                accent={data.themeCfg.accent}
                effectiveDark={effectiveDark}
                filters={filters}
                onResetFilters={resetFilters}
                onCycleTaskStatus={handleCycleTaskStatus}
                onJumpToTask={jumpToTask}
                onOpenCalendarDate={openCalendarOnDate}
              />
            ) : appTab === 'calendar' ? (
              calendarNode
            ) : appTab === 'assistant' ? (
              <AssistantTab
                messages={assistantMessages}
                busy={assistantBusy}
                selectedModel={assistantModel}
                onChangeModel={handleChangeAssistantModel}
                onSendMessage={handleSendAssistantMessage}
                onClearChat={handleClearAssistantChat}
                onNavigateTab={(nextAppTab, nextMobileTab) => {
                  setAppTab(nextAppTab);
                  handleSelectMobileTab(nextMobileTab, false);
                }}
              />
            ) : appTab === 'expense' ? (
              <ExpenseTab
                data={expenseData}
                resetDateSignal={expenseResetTick}
                onUpdateData={handleUpdateExpenses}
                onNotify={showToast}
                onConfirmAction={(cfg) =>
                  setConfirmState({
                    ...cfg,
                    onConfirm: () => {
                      setConfirmState(null);
                      cfg.onConfirm();
                    },
                  })
                }
              />
            ) : (
              renderTrackerWorkspace(false)
            )}
          </div>

          {/* Mobile Views */}
          {isFiltering ? (
            <div className="lg:hidden px-3.5 pt-3.5 max-w-2xl mx-auto">
              <SearchResults
                workstreams={data.workstreams}
                activeWsIdx={data.wsIdx}
                icsEvents={data.icsEvents}
                calMeta={data.calMeta}
                accent={data.themeCfg.accent}
                effectiveDark={effectiveDark}
                filters={filters}
                onResetFilters={resetFilters}
                onCycleTaskStatus={handleCycleTaskStatus}
                onJumpToTask={jumpToTask}
                onOpenCalendarDate={openCalendarOnDate}
              />
            </div>
          ) : (
            <div className="lg:hidden relative h-full w-full overflow-x-clip overflow-y-hidden touch-pan-y">
              <div
                ref={mobilePagerTrackRef}
                className="mobile-pager-track flex w-[400%] h-full will-change-transform"
                onTransitionEnd={(e) => {
                  if (e.target === e.currentTarget && e.propertyName === 'transform') {
                    flushPendingPanelResets(activeMobileIdx);
                  }
                }}
                style={{
                  transform: `translate3d(-${(activeMobileIdx * 100) / MOBILE_TAB_ORDER.length}%, 0, 0)`,
                }}
              >
                <section
                  aria-hidden={mobileTab !== 'expense'}
                  inert={mobileTab !== 'expense'}
                  className="w-1/4 min-w-0 shrink-0 h-full overflow-y-auto overscroll-y-contain px-3.5 pt-3.5 pb-6"
                >
                  <div className="max-w-2xl mx-auto">
                    <ExpenseTab
                      data={expenseData}
                      resetDateSignal={expenseResetTick}
                      onUpdateData={handleUpdateExpenses}
                      onNotify={showToast}
                      onConfirmAction={(cfg) =>
                        setConfirmState({
                          ...cfg,
                          onConfirm: () => {
                            setConfirmState(null);
                            cfg.onConfirm();
                          },
                        })
                      }
                    />
                  </div>
                </section>
                <section
                  aria-hidden={mobileTab !== 'tasks'}
                  inert={mobileTab !== 'tasks'}
                  className="w-1/4 min-w-0 shrink-0 h-full overflow-y-auto overscroll-y-contain px-3.5 pt-3.5 pb-6"
                >
                  <div className="max-w-2xl mx-auto">
                    {renderTrackerWorkspace(true)}
                  </div>
                </section>
                <section
                  aria-hidden={mobileTab !== 'calendar'}
                  inert={mobileTab !== 'calendar'}
                  className="w-1/4 min-w-0 shrink-0 h-full overflow-y-auto overscroll-y-contain px-3.5 pt-3.5 pb-6"
                >
                  <div className="max-w-2xl mx-auto">{calendarNode}</div>
                </section>
                <section
                  aria-hidden={mobileTab !== 'assistant'}
                  inert={mobileTab !== 'assistant'}
                  className="w-1/4 min-w-0 shrink-0 h-full overflow-hidden px-3.5 pt-3.5 pb-3"
                >
                  <div className="h-full max-w-2xl mx-auto flex flex-col min-h-0">
                    <AssistantTab
                      messages={assistantMessages}
                      busy={assistantBusy}
                      selectedModel={assistantModel}
                      onChangeModel={handleChangeAssistantModel}
                      onSendMessage={handleSendAssistantMessage}
                      onClearChat={handleClearAssistantChat}
                      onNavigateTab={(_nextAppTab, nextMobileTab) => {
                        handleSelectMobileTab(nextMobileTab, false);
                      }}
                    />
                  </div>
                </section>
              </div>
            </div>
          )}
        </main>

        {/* Desktop Right Sidebar */}
        <RightSidebar
          visible={appTab === 'tracker'}
          calYear={calYear}
          calMonth={calMonth}
          selectedDate={selectedDate}
          calMap={calMap}
          calMeta={data.calMeta}
          distinctSources={distinctSources}
          accent={data.themeCfg.accent}
          effectiveDark={effectiveDark}
          meetingBriefs={data.meetingBriefs}
          isSyncing={isSyncing}
          dragCtx={dragCtx}
          onPrevMonth={prevCalMonth}
          onNextMonth={nextCalMonth}
          onJumpToday={jumpToday}
          onSelectDate={selectCalDate}
          onOpenCalendarTab={() => setAppTab('calendar')}
          onSyncCalendars={() => handleSyncFeeds(true)}
          onOpenCalSettings={() => {
            setSyncStatus(null);
            setCalSettingsOpen(true);
          }}
          onAddTaskForDate={(ds) => openAddTask(ds, true)}
          onDropTaskOnDate={handleDropTaskOnDate}
          onSelectWs={selectWs}
          onJumpToTask={jumpToTask}
          onOpenPrep={handleOpenPrep}
        />
      </div>

      {/* Mobile Bottom Navigation */}
      <MobileNav
        activeTab={mobileTab}
        onChangeTab={(t) => handleSelectMobileTab(t, true)}
      />

      {/* Modals */}
      <WorkstreamModal
        open={wsModalState.open}
        editingWs={wsModalState.editingWs}
        onClose={() => setWsModalState({ open: false, editingWs: null })}
        onSave={handleSaveWs}
      />

      <TaskModal
        open={taskModalState.open}
        editingTask={editingTask}
        workstreams={data.workstreams}
        defaultWsId={taskModalState.wsId}
        allowWsChoice={taskModalState.allowWsChoice}
        prefillDate={taskModalState.prefillDate}
        onClose={() => setTaskModalState((s) => ({ ...s, open: false }))}
        onSave={handleSaveTask}
      />

      <StepModal
        open={stepModalState.open}
        editingStep={editingStep}
        onClose={() => setStepModalState((s) => ({ ...s, open: false }))}
        onSave={handleSaveStep}
      />

      <CalendarSettingsModal
        open={calSettingsOpen}
        onClose={() => setCalSettingsOpen(false)}
        icsFeeds={
          data.icsFeeds.length
            ? data.icsFeeds
            : [{ id: 'default-row', name: '', url: '', enabled: true }]
        }
        icsEvents={data.icsEvents}
        calMeta={data.calMeta}
        workstreams={data.workstreams}
        accent={data.themeCfg.accent}
        effectiveDark={effectiveDark}
        isSyncing={isSyncing}
        syncStatus={syncStatus}
        onAddFeedRow={handleAddFeedRow}
        onUpdateFeedRow={handleUpdateFeedRow}
        onRemoveFeedRow={handleRemoveFeedRow}
        onToggleFeedRow={handleToggleFeedRow}
        onSyncFeeds={() => handleSyncFeeds(false)}
        onToggleCalEnabled={handleToggleCalEnabled}
        onSetCalColor={handleSetCalColor}
        onRemoveIcsSource={handleRemoveIcsSource}
        onClearAllIcs={handleClearAllIcs}
        onUploadIcsFiles={(files, mode, targetWsId) => {
          ingestIcsFiles(files, mode, targetWsId).then((cnt) => {
            if (mode === 'tasks' && cnt > 0) setCalSettingsOpen(false);
          });
        }}
        onExportIcs={handleExportIcs}
      />

      <ConfirmDialog
        open={!!confirmState}
        title={confirmState?.title || ''}
        message={confirmState?.message || ''}
        confirmLabel={confirmState?.confirmLabel}
        destructive={confirmState?.destructive}
        onConfirm={() => confirmState?.onConfirm()}
        onCancel={() => setConfirmState(null)}
      />

      <OfflineIndicator />

      {/* Toast */}
      <div
        role="status"
        aria-live="polite"
        className={`fixed bottom-[72px] lg:bottom-6 left-1/2 -translate-x-1/2 bg-[var(--surface)] text-[var(--text)] border border-[var(--border)] border-l-4 ${
          toast.type === 'error' ? 'border-l-[var(--crit)]' : 'border-l-[var(--done)]'
        } text-xs font-medium px-4 py-2.5 rounded-lg shadow-[var(--sh-lg)] z-[999] whitespace-nowrap transition-all duration-200 pointer-events-none ${
          toast.visible ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-3'
        }`}
      >
        {toast.msg}
      </div>
      <input
        ref={jsonImportRef}
        type="file"
        accept=".json,application/json"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          void handleImportJsonFile(file);
          e.target.value = '';
        }}
      />
    </div>
  );
}
