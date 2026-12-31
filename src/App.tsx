import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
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
  claimLegacyWorkspaceIfNeeded,
  createSyncBaseline,
  fetchCloudWorkspace,
  initializeCloudWorkspace,
  loadExistingSeedOrLocalData,
  loadLocalWorkspaceCache,
  saveLocalWorkspaceCache,
  syncWorkspaceDiffToCloud,
  type CloudSyncBaseline,
  type CloudWorkspaceSnapshot,
} from './services/cloudSync';
import {
  createExpenseSyncBaseline,
  fetchCloudExpenses,
  loadLocalExpenseCache,
  saveCloudExpenses,
  saveLocalExpenseCache,
  type ExpenseSyncBaseline,
} from './services/expenseSync';
import {
  getSupabaseAccessToken,
  isSupabaseConfigured,
  sendEmailMagicLink,
  signOutSupabase,
  supabase,
  verifyEmailOtpCode,
  type SupabaseAuthUser,
} from './services/supabase';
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
  resolveAssistantEndpoint,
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
  const [user, setUser] = useState<SupabaseAuthUser | null>(null);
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
  const assistantMessagesRef = useRef<AssistantMessage[]>(assistantMessages);
  assistantMessagesRef.current = assistantMessages;
  const shellRef = useRef<HTMLDivElement>(null);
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
  const [calPullPx, setCalPullPx] = useState(0);
  const calPullRef = useRef<{
    startX: number;
    startY: number;
    pulling: boolean;
    pullPx: number;
  } | null>(null);

  const [expenseData, setExpenseData] = useState<ExpenseData>(
    () => loadLocalExpenseCache().data
  );
  const expenseBaselineRef = useRef<ExpenseSyncBaseline | null>(null);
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
  const latestEmailRef = useRef<string | null>(null);
  latestUidRef.current = user?.id ?? null;
  latestEmailRef.current = user?.email ?? null;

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
    (remoteState: Partial<TrackerData>, isInitial = false, userId = '') => {
      isRemoteUpdateRef.current = true;
      setData((prev) => {
        const merged = mergeRemoteWithLocalView(remoteState, prev, isInitial);
        const synced = extractSyncedPayload(merged);
        lastSyncedStrRef.current = JSON.stringify(synced);
        cloudBaselineRef.current = createSyncBaseline(merged, userId);
        saveThemePrefsSync(merged.themeCfg);
        if (userId) {
          saveLocalWorkspaceCache(userId, merged, false);
        }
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
    const email = latestEmailRef.current;
    const baseline = cloudBaselineRef.current;
    if (!uid || !baseline || !hasPendingLocalSyncRef.current || isCloudWritingRef.current) {
      return;
    }
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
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
      saveLocalWorkspaceCache(uid, snapshot, false);
      return;
    }
    isCloudWritingRef.current = true;
    let shouldRetry = false;
    try {
      const nextBaseline = await syncWorkspaceDiffToCloud(uid, email, baseline, snapshot);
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

  // Supabase Auth session readiness gate
  useEffect(() => {
    if (!supabase) {
      setAuthReady(true);
      setUser(null);
      return;
    }
    let active = true;
    const resetSignedOutState = () => {
      setReady(false);
      setNeedsSetup(false);
      cloudBaselineRef.current = null;
      hasPendingLocalSyncRef.current = false;
      isCloudWritingRef.current = false;
      lastSyncedStrRef.current = '';
      expenseBaselineRef.current = null;
      expensePendingRef.current = false;
      undoStackRef.current = [];
      setCanUndo(false);
      hasAutoSyncedOnOpenRef.current = false;
    };

    void supabase.auth
      .getSession()
      .then(({ data: sessionData, error }) => {
        if (!active) return;
        const nextUser = sessionData.session?.user ?? null;
        setUser(nextUser);
        setAuthReady(true);
        if (error) {
          setAuthError(error.message);
        }
        if (!nextUser) {
          resetSignedOutState();
        }
      })
      .catch(() => {
        if (!active) return;
        setAuthReady(true);
      });

    const { data: authListener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!active) return;
      const nextUser = session?.user ?? null;
      setUser(nextUser);
      setAuthReady(true);
      if (nextUser) {
        setAuthError(null);
      } else {
        resetSignedOutState();
      }
    });

    return () => {
      active = false;
      authListener.subscription.unsubscribe();
    };
  }, []);

  const userUid = user?.id ?? null;
  const userEmail = user?.email ?? null;

  const hydrateFromCloudSnapshot = useCallback(
    (
      uid: string,
      cloudState: CloudWorkspaceSnapshot,
      isInitial: boolean
    ) => {
      const savedPrefs = isInitial ? loadLocalViewPrefs() : null;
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
      if (isInitial || incomingStr !== lastSyncedStrRef.current) {
        applyCloudSnapshot(incomingState, isInitial, uid);
      }
    },
    [applyCloudSnapshot]
  );

  const flushExpenseSync = useCallback(async () => {
    if (
      !userUid ||
      expenseWritingRef.current ||
      !expensePendingRef.current ||
      (typeof navigator !== 'undefined' && !navigator.onLine)
    ) {
      return;
    }
    if (expenseTimerRef.current !== null) {
      window.clearTimeout(expenseTimerRef.current);
      expenseTimerRef.current = null;
    }
    expensePendingRef.current = false;
    expenseWritingRef.current = true;
    try {
      const nextBaseline = await saveCloudExpenses(
        userUid,
        expenseLatestRef.current,
        expenseBaselineRef.current
      );
      expenseBaselineRef.current = nextBaseline;
    } catch {
      expensePendingRef.current = true;
      showToast('Failed to save expense changes — will retry', 'error');
    } finally {
      expenseWritingRef.current = false;
    }
  }, [userUid, showToast]);

  // Initial Supabase load, legacy verified-email migration, offline cache replay & online/focus sync
  useEffect(() => {
    if (!authReady || !userUid) return;
    let cancelled = false;

    const loadAllFromSupabase = async (isInitial: boolean) => {
      const localWs = loadLocalWorkspaceCache(userUid);
      const localExp = loadLocalExpenseCache(userUid);

      if (isInitial) {
        if (localExp.data.entries.length > 0 || localExp.dirty) {
          setExpenseData(localExp.data);
          expenseLatestRef.current = localExp.data;
          expenseBaselineRef.current = createExpenseSyncBaseline(userUid, localExp.data);
        }
        if (localWs.data) {
          applyCloudSnapshot(localWs.data, true, userUid);
          if (localWs.dirty) {
            hasPendingLocalSyncRef.current = true;
          }
          setNeedsSetup(false);
          setReady(true);
        }
        if (localExp.dirty) {
          expensePendingRef.current = true;
        }
      }

      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        if (isInitial && !localWs.data) {
          const fallbackSeed = await loadExistingSeedOrLocalData();
          if (!cancelled) {
            applyCloudSnapshot(fallbackSeed, true, userUid);
            setNeedsSetup(false);
            setReady(true);
          }
        }
        return;
      }

      try {
        let cloudWs = await fetchCloudWorkspace(userUid);
        if (cancelled) return;

        if (!cloudWs.metaExists) {
          try {
            const claimRes = await claimLegacyWorkspaceIfNeeded();
            if (cancelled) return;
            if (claimRes.claimed) {
              cloudWs = await fetchCloudWorkspace(userUid);
              if (cancelled) return;
              showToast('Imported your exported data to your Supabase account');
            }
          } catch {
            // If claim RPC is unavailable or not found, fall through to setup screen
          }
        }

        if (!cloudWs.metaExists) {
          if (localWs.data && localWs.dirty) {
            const baseline = await initializeCloudWorkspace(
              userUid,
              userEmail,
              localWs.data,
              false,
              localExp.data.selectedMonth
            );
            if (cancelled) return;
            cloudBaselineRef.current = baseline;
            hasPendingLocalSyncRef.current = false;
            setNeedsSetup(false);
            setReady(true);
          } else {
            setNeedsSetup(true);
            setReady(true);
          }
          return;
        }

        setNeedsSetup(false);

        if (isInitial && localWs.dirty && localWs.data) {
          cloudBaselineRef.current = await initializeCloudWorkspace(
            userUid,
            userEmail,
            localWs.data,
            true,
            localExp.data.selectedMonth
          );
          hasPendingLocalSyncRef.current = false;
        } else if (!hasPendingLocalSyncRef.current && !isCloudWritingRef.current) {
          hydrateFromCloudSnapshot(userUid, cloudWs, isInitial);
        }

        if (isInitial && localExp.dirty) {
          expenseBaselineRef.current = await saveCloudExpenses(
            userUid,
            localExp.data,
            null
          );
          expensePendingRef.current = false;
        } else if (!expensePendingRef.current && !expenseWritingRef.current) {
          const remoteExp = await fetchCloudExpenses(
            userUid,
            cloudWs.selectedExpenseMonth
          );
          if (!cancelled) {
            setExpenseData(remoteExp.data);
            expenseLatestRef.current = remoteExp.data;
            expenseBaselineRef.current = createExpenseSyncBaseline(
              userUid,
              remoteExp.data
            );
          }
        }

        if (!cancelled) {
          setReady(true);
        }
      } catch {
        if (cancelled) return;
        if (isInitial && !localWs.data) {
          showToast('Unable to reach Supabase — offline cache active', 'error');
          setNeedsSetup(false);
          setReady(true);
        }
      }
    };

    void loadAllFromSupabase(true);

    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        if (hasPendingLocalSyncRef.current) void flushCloudSync();
        if (expensePendingRef.current) void flushExpenseSync();
      } else if (document.visibilityState === 'visible') {
        if (hasPendingLocalSyncRef.current) void flushCloudSync();
        if (expensePendingRef.current) void flushExpenseSync();
        if (!hasPendingLocalSyncRef.current && !expensePendingRef.current) {
          void loadAllFromSupabase(false);
        }
      }
    };
    const onPageHide = () => {
      if (hasPendingLocalSyncRef.current) void flushCloudSync();
      if (expensePendingRef.current) void flushExpenseSync();
    };
    const onOnline = () => {
      if (hasPendingLocalSyncRef.current) void flushCloudSync();
      if (expensePendingRef.current) void flushExpenseSync();
      if (!hasPendingLocalSyncRef.current && !expensePendingRef.current) {
        void loadAllFromSupabase(false);
      }
    };

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('beforeunload', onPageHide);
    window.addEventListener('online', onOnline);

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('beforeunload', onPageHide);
      window.removeEventListener('online', onOnline);
      if (expenseTimerRef.current !== null) {
        window.clearTimeout(expenseTimerRef.current);
        expenseTimerRef.current = null;
      }
    };
  }, [
    authReady,
    userUid,
    userEmail,
    applyCloudSnapshot,
    hydrateFromCloudSnapshot,
    flushCloudSync,
    flushExpenseSync,
    showToast,
  ]);

  const handleUpdateExpenses = useCallback(
    (updater: (prev: ExpenseData) => ExpenseData) => {
      setExpenseData((prev) => {
        const next = updater(prev);
        expenseLatestRef.current = next;
        saveLocalExpenseCache(next, userUid ?? undefined, Boolean(userUid));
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
        const accessToken = await getSupabaseAccessToken();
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
          headers: buildAssistantHeaders(accessToken, endpoint.mode),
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

  const handleSendMagicLink = async (email: string) => {
    setAuthLoading(true);
    setAuthError(null);
    try {
      await sendEmailMagicLink(email);
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'Unable to send sign-in link.'
      );
      throw err;
    } finally {
      setAuthLoading(false);
    }
  };

  const handleVerifyOtp = async (email: string, code: string) => {
    setAuthLoading(true);
    setAuthError(null);
    try {
      await verifyEmailOtpCode(email, code);
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'Invalid or expired verification code.'
      );
      throw err;
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSignOut = async () => {
    try {
      if (hasPendingLocalSyncRef.current) {
        await flushCloudSync();
      }
      if (expensePendingRef.current) {
        await flushExpenseSync();
      }
      await signOutSupabase();
    } catch {
      showToast('Failed to sign out', 'error');
    }
  };

  const handleRetryClaim = async () => {
    if (!user) return;
    setSetupBusy(true);
    setSetupError(null);
    try {
      const claimRes = await claimLegacyWorkspaceIfNeeded();
      if (!claimRes.claimed) {
        setSetupError(
          'No exported workspace matching your email was found yet. Double-check that owner_email is set in Supabase SQL Editor and try again.'
        );
        return;
      }
      const [cloudWs, remoteExp] = await Promise.all([
        fetchCloudWorkspace(user.id),
        fetchCloudExpenses(user.id),
      ]);
      if (!cloudWs.metaExists) {
        setSetupError('Workspace migration completed, but workspace settings were not found.');
        return;
      }
      hydrateFromCloudSnapshot(user.id, cloudWs, true);
      setExpenseData(remoteExp.data);
      expenseLatestRef.current = remoteExp.data;
      expenseBaselineRef.current = createExpenseSyncBaseline(user.id, remoteExp.data);
      setNeedsSetup(false);
      showToast('Exported Supabase data migrated to your account');
    } catch (err) {
      setSetupError(
        err instanceof Error ? err.message : 'Failed to check exported data.'
      );
    } finally {
      setSetupBusy(false);
    }
  };

  const handleSetupImportExisting = async () => {
    if (!user) return;
    setSetupBusy(true);
    setSetupError(null);
    isCloudWritingRef.current = true;
    try {
      const seedData = await loadExistingSeedOrLocalData();
      const baseline = await initializeCloudWorkspace(
        user.id,
        user.email,
        seedData,
        false,
        expenseLatestRef.current.selectedMonth
      );
      cloudBaselineRef.current = baseline;
      hasPendingLocalSyncRef.current = false;
      applyCloudSnapshot(seedData, true, user.id);
      setNeedsSetup(false);
      showToast('Workspace saved to Supabase');
    } catch (err) {
      setSetupError(
        err instanceof Error ? err.message : 'Failed to initialize Supabase workspace.'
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
      const baseline = await initializeCloudWorkspace(
        user.id,
        user.email,
        empty,
        false,
        expenseLatestRef.current.selectedMonth
      );
      cloudBaselineRef.current = baseline;
      hasPendingLocalSyncRef.current = false;
      applyCloudSnapshot(empty, true, user.id);
      setNeedsSetup(false);
      showToast('Supabase workspace ready');
    } catch (err) {
      setSetupError(
        err instanceof Error ? err.message : 'Failed to create Supabase workspace.'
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
      saveLocalWorkspaceCache(userUid, currentSnapshot, false);
      return;
    }

    hasPendingLocalSyncRef.current = true;
    saveLocalWorkspaceCache(userUid, currentSnapshot, true);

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

  const inWorkspace = !!user && ready && !needsSetup;
  useEffect(() => {
    const root = document.documentElement;
    if (inWorkspace) {
      root.classList.add('app-shell-active');
    } else {
      root.classList.remove('app-shell-active');
    }
    return () => {
      root.classList.remove('app-shell-active');
    };
  }, [inWorkspace]);

  useEffect(() => {
    if (!inWorkspace) return;
    const mobileQuery = window.matchMedia('(max-width: 1023px)');
    let settleTimers: number[] = [];
    let rafId: number | null = null;

    const isTextInput = (el: EventTarget | null): boolean => {
      if (!(el instanceof HTMLElement)) return false;
      if (el.isContentEditable) return true;
      const tag = el.tagName;
      if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
      if (tag === 'INPUT') {
        const type = (el as HTMLInputElement).type.toLowerCase();
        return !['button', 'checkbox', 'color', 'file', 'hidden', 'image', 'radio', 'range', 'reset', 'submit'].includes(type);
      }
      return false;
    };

    const clearSettleTimers = () => {
      for (const id of settleTimers) window.clearTimeout(id);
      settleTimers = [];
    };

    const resetWindowScroll = () => {
      if (window.scrollX !== 0 || window.scrollY !== 0) {
        window.scrollTo(0, 0);
      }
      if (document.documentElement.scrollTop !== 0) {
        document.documentElement.scrollTop = 0;
      }
      if (document.body.scrollTop !== 0) {
        document.body.scrollTop = 0;
      }
    };

    const clearKbOffset = () => {
      const shell = shellRef.current;
      if (!shell) return;
      if (shell.style.height) shell.style.height = '';
      if (shell.style.top) shell.style.top = '';
      if (shell.style.bottom) shell.style.bottom = '';
      if (shell.style.getPropertyValue('--kb-offset')) {
        shell.style.removeProperty('--kb-offset');
      }
    };

    const syncViewport = () => {
      if (!mobileQuery.matches) {
        clearKbOffset();
        return;
      }

      const shell = shellRef.current;
      const vv = window.visualViewport;
      const layoutHeight = Math.max(
        window.innerHeight || 0,
        document.documentElement.clientHeight || 0
      );
      const coveredByKeyboard = vv
        ? Math.max(0, layoutHeight - (vv.height + vv.offsetTop))
        : 0;
      const keyboardLikelyOpen =
        !!vv &&
        isTextInput(document.activeElement) &&
        coveredByKeyboard > 120;

      if (shell) {
        // Keep the shell and bottom tab bar locked flush to the viewport at all times.
        if (shell.style.height) shell.style.height = '';
        if (shell.style.top) shell.style.top = '';
        if (shell.style.bottom) shell.style.bottom = '';

        if (keyboardLikelyOpen) {
          const navEl = shell.querySelector('nav[aria-label="Mobile Navigation"]');
          const navHeight = navEl ? navEl.getBoundingClientRect().height : 0;
          const offset = Math.max(0, Math.round(coveredByKeyboard - navHeight));
          shell.style.setProperty('--kb-offset', `${offset}px`);
          return;
        }
        if (shell.style.getPropertyValue('--kb-offset')) {
          shell.style.removeProperty('--kb-offset');
        }
      }

      resetWindowScroll();
    };

    const scheduleSync = () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        syncViewport();
      });
    };

    const handleFocusIn = (e: FocusEvent) => {
      if (!isTextInput(e.target)) return;
      clearSettleTimers();
      scheduleSync();
    };

    const handleFocusOut = (e: FocusEvent) => {
      if (isTextInput(e.relatedTarget)) return;
      clearSettleTimers();
      scheduleSync();
      for (const delay of [80, 220, 420]) {
        settleTimers.push(
          window.setTimeout(() => {
            if (!isTextInput(document.activeElement)) {
              syncViewport();
            }
          }, delay)
        );
      }
    };

    const vv = window.visualViewport;
    vv?.addEventListener('resize', scheduleSync);
    vv?.addEventListener('scroll', scheduleSync);
    window.addEventListener('resize', scheduleSync);
    document.addEventListener('focusin', handleFocusIn);
    document.addEventListener('focusout', handleFocusOut);

    return () => {
      clearSettleTimers();
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      vv?.removeEventListener('resize', scheduleSync);
      vv?.removeEventListener('scroll', scheduleSync);
      window.removeEventListener('resize', scheduleSync);
      document.removeEventListener('focusin', handleFocusIn);
      document.removeEventListener('focusout', handleFocusOut);
      clearKbOffset();
    };
  }, [inWorkspace]);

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
          const baseline = await initializeCloudWorkspace(
            user.id,
            user.email,
            seeded,
            true,
            expenseLatestRef.current.selectedMonth
          );
          cloudBaselineRef.current = baseline;
          hasPendingLocalSyncRef.current = false;
          applyCloudSnapshot(seeded, false, user.id);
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
            onAdd={() => setWsModalState({ open: true, editingWs: null })}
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
      onSelectMonth={(year, month) => {
        setCalYear(year);
        setCalMonth(month);
      }}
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
        configured={isSupabaseConfigured}
        onSendMagicLink={handleSendMagicLink}
        onVerifyCode={handleVerifyOtp}
        loading={authLoading}
        error={authError}
        onClearError={() => setAuthError(null)}
      />
    );
  }

  if (!ready) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--bg)] text-[var(--muted)] text-sm">
        Syncing your Supabase workspace…
      </div>
    );
  }

  if (needsSetup) {
    return (
      <WorkspaceSetupScreen
        userEmail={user.email ?? null}
        busy={setupBusy}
        error={setupError}
        onRetryClaim={() => void handleRetryClaim()}
        onImportExisting={() => void handleSetupImportExisting()}
        onStartEmpty={() => void handleSetupStartEmpty()}
        onSignOut={() => void handleSignOut()}
      />
    );
  }

  return (
    <div
      ref={shellRef}
      className="app-shell flex flex-col bg-[var(--bg)] text-[var(--text)] overscroll-none"
    >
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
        onImportJson={() => jsonImportRef.current?.click()}
        onResetDefaultData={handleResetDefaultData}
        searchInputRef={searchInputRef}
        userEmail={user.email ?? null}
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
          data-scroll-container="true"
          className={`flex-1 min-w-0 min-h-0 lg:overflow-y-auto lg:pb-10 overscroll-none ${
            isFiltering ? 'overflow-y-auto pb-6' : 'overflow-hidden flex flex-col lg:block'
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
                isActive={appTab === 'assistant'}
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
            <div
              className="lg:hidden relative flex-1 min-h-0 w-full overflow-x-clip overflow-y-hidden touch-pan-y overscroll-none"
              onScroll={(e) => {
                if (e.currentTarget.scrollLeft !== 0) {
                  e.currentTarget.scrollLeft = 0;
                }
              }}
            >
              <div
                ref={mobilePagerTrackRef}
                className="mobile-pager-track absolute top-0 bottom-0 left-0 flex w-[400%] will-change-transform"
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
                  data-scroll-container="true"
                  aria-hidden={mobileTab !== 'expense'}
                  inert={mobileTab !== 'expense'}
                  className="w-1/4 min-w-0 shrink-0 h-full overflow-y-auto overscroll-y-contain px-3.5 pt-3.5 pb-[calc(1.5rem+var(--kb-offset,0px))]"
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
                  data-scroll-container="true"
                  aria-hidden={mobileTab !== 'tasks'}
                  inert={mobileTab !== 'tasks'}
                  className="w-1/4 min-w-0 shrink-0 h-full overflow-y-auto overscroll-y-contain px-3.5 pt-3.5 pb-[calc(1.5rem+var(--kb-offset,0px))]"
                >
                  <div className="max-w-2xl mx-auto">
                    {renderTrackerWorkspace(true)}
                  </div>
                </section>
                <section
                  data-scroll-container="true"
                  aria-hidden={mobileTab !== 'calendar'}
                  inert={mobileTab !== 'calendar'}
                  className="w-1/4 min-w-0 shrink-0 h-full overflow-y-auto overscroll-y-contain px-3.5 pt-3.5 pb-[calc(1.5rem+var(--kb-offset,0px))]"
                  onTouchStart={(e) => {
                    if (
                      mobileTab !== 'calendar' ||
                      isFiltering ||
                      isSyncing ||
                      e.touches.length !== 1 ||
                      e.currentTarget.scrollTop > 0 ||
                      shouldIgnoreSwipeStart(e.target, e.currentTarget)
                    ) {
                      calPullRef.current = null;
                      return;
                    }
                    const touch = e.touches[0];
                    calPullRef.current = {
                      startX: touch.clientX,
                      startY: touch.clientY,
                      pulling: false,
                      pullPx: 0,
                    };
                  }}
                  onTouchMove={(e) => {
                    const st = calPullRef.current;
                    if (!st) return;
                    if (e.touches.length !== 1 || isSyncing) {
                      calPullRef.current = null;
                      setCalPullPx(0);
                      return;
                    }
                    const touch = e.touches[0];
                    const dx = touch.clientX - st.startX;
                    const dy = touch.clientY - st.startY;
                    if (!st.pulling) {
                      if (Math.abs(dx) > 8 && Math.abs(dx) >= Math.abs(dy)) {
                        calPullRef.current = null;
                        return;
                      }
                      if (dy <= 0 || e.currentTarget.scrollTop > 0) {
                        calPullRef.current = null;
                        return;
                      }
                      if (dy > 8 && dy > Math.abs(dx) * 1.15) {
                        st.pulling = true;
                      } else {
                        return;
                      }
                    }
                    if (dy <= 0) {
                      st.pullPx = 0;
                      setCalPullPx(0);
                      return;
                    }
                    const damped = Math.min(84, dy * 0.55);
                    st.pullPx = damped;
                    setCalPullPx(damped);
                  }}
                  onTouchEnd={() => {
                    const st = calPullRef.current;
                    calPullRef.current = null;
                    if (st && st.pulling && st.pullPx >= 56 && !isSyncing) {
                      setCalPullPx(0);
                      void handleSyncFeeds(true);
                    } else if (st && st.pullPx > 0) {
                      setCalPullPx(0);
                    }
                  }}
                  onTouchCancel={() => {
                    calPullRef.current = null;
                    setCalPullPx(0);
                  }}
                >
                  <div className="max-w-2xl mx-auto">
                    <div
                      aria-live="polite"
                      className="lg:hidden overflow-hidden flex items-center justify-center"
                      style={{
                        height: isSyncing ? 40 : calPullPx,
                        transition:
                          calPullRef.current?.pulling ? 'none' : 'height 220ms cubic-bezier(0.22, 1, 0.36, 1)',
                      }}
                    >
                      {(isSyncing || calPullPx > 8) && (
                        <div
                          className={`inline-flex items-center gap-1.5 text-[11.5px] font-semibold pb-2 ${
                            isSyncing || calPullPx >= 56
                              ? 'text-[var(--accent)]'
                              : 'text-[var(--muted)]'
                          }`}
                        >
                          <RefreshCw
                            className={`w-3.5 h-3.5 shrink-0 ${isSyncing ? 'animate-spin' : ''}`}
                            style={
                              isSyncing
                                ? undefined
                                : { transform: `rotate(${Math.min(180, calPullPx * 3)}deg)` }
                            }
                          />
                          <span>
                            {isSyncing
                              ? 'Syncing…'
                              : calPullPx >= 56
                                ? 'Release to sync'
                                : 'Pull to sync'}
                          </span>
                        </div>
                      )}
                    </div>
                    {calendarNode}
                  </div>
                </section>
                <section
                  aria-hidden={mobileTab !== 'assistant'}
                  inert={mobileTab !== 'assistant'}
                  className="w-1/4 min-w-0 shrink-0 h-full overflow-hidden overscroll-none px-3.5 pt-3.5 pb-[calc(0.875rem+var(--kb-offset,0px))]"
                >
                  <div className="h-full max-w-2xl mx-auto flex flex-col min-h-0">
                    <AssistantTab
                      isActive={mobileTab === 'assistant'}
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
