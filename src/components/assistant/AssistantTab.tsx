import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUp,
  Calendar as CalendarIcon,
  Check,
  CheckCircle2,
  ListChecks,
  Loader2,
  Receipt,
  RotateCcw,
  Sparkles,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import type {
  AssistantAction,
  AssistantActionResult,
  AssistantApiResponse,
  AssistantDomain,
  AssistantMessage,
  AssistantUndoSnapshot,
} from '../../types/assistant';
import type { ExpenseData } from '../../types/expense';
import type { TrackerData } from '../../types/tracker';
import {
  applyAssistantActions,
  buildWorkspaceSnapshot,
} from '../../utils/assistantActions';

interface AssistantTabProps {
  trackerData: TrackerData;
  expenseData: ExpenseData;
  userUid: string | null;
  getAuthToken: () => Promise<string | null>;
  onCommitTracker: (next: TrackerData) => void;
  onCommitExpenses: (next: ExpenseData) => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

const STARTER_PROMPTS = [
  {
    domain: 'retrieval',
    label: 'What tasks are overdue or due this week?',
  },
  {
    domain: 'expense',
    label: 'Break down my spending by category for this month in SGD',
  },
  {
    domain: 'calendar',
    label: 'What events and meeting briefs do I have coming up?',
  },
  {
    domain: 'task',
    label: 'Add a high-priority task "Prepare quarterly review" due next Friday',
  },
  {
    domain: 'calendar',
    label: 'Schedule "Budget Sync" tomorrow at 10:00 for 1 hour',
  },
  {
    domain: 'expense',
    label: 'Log S$14.50 for hawker lunch today and -S$25 cashback rebate',
  },
];

function renderInlineMarkdown(line: string): React.ReactNode[] {
  const tokens = line.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return tokens.map((tok, i) => {
    if (tok.startsWith('**') && tok.endsWith('**') && tok.length > 4) {
      return (
        <strong key={i} className="font-semibold text-[var(--text)]">
          {tok.slice(2, -2)}
        </strong>
      );
    }
    if (tok.startsWith('`') && tok.endsWith('`') && tok.length > 2) {
      return (
        <code
          key={i}
          className="px-1.5 py-0.5 rounded bg-[var(--s3)] text-[11.5px] font-mono-num text-[var(--text)]"
        >
          {tok.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={i}>{tok}</React.Fragment>;
  });
}

const SafeMarkdown: React.FC<{ text: string }> = ({ text }) => {
  const lines = text.split('\n');
  return (
    <div className="flex flex-col gap-1.5 text-[13.5px] leading-relaxed text-[var(--text)] break-words">
      {lines.map((raw, idx) => {
        const line = raw.trimEnd();
        if (!line.trim()) return <div key={idx} className="h-1" />;
        const headingMatch = line.match(/^#{1,3}\s+(.*)$/);
        if (headingMatch) {
          return (
            <div key={idx} className="font-display font-bold text-[13.5px] text-[var(--text)] mt-1">
              {renderInlineMarkdown(headingMatch[1])}
            </div>
          );
        }
        const bulletMatch = line.match(/^[-*•]\s+(.*)$/);
        if (bulletMatch) {
          return (
            <div key={idx} className="flex items-start gap-2 pl-1">
              <span className="text-[var(--muted)] mt-0.5 select-none">•</span>
              <span className="flex-1 min-w-0">{renderInlineMarkdown(bulletMatch[1])}</span>
            </div>
          );
        }
        const numMatch = line.match(/^(\d+)\.\s+(.*)$/);
        if (numMatch) {
          return (
            <div key={idx} className="flex items-start gap-2 pl-1">
              <span className="text-[var(--muted)] font-mono-num text-xs mt-0.5 shrink-0">
                {numMatch[1]}.
              </span>
              <span className="flex-1 min-w-0">{renderInlineMarkdown(numMatch[2])}</span>
            </div>
          );
        }
        return <p key={idx}>{renderInlineMarkdown(line)}</p>;
      })}
    </div>
  );
};

function domainIcon(domain: AssistantDomain) {
  if (domain === 'task') return ListChecks;
  if (domain === 'calendar') return CalendarIcon;
  return Receipt;
}

function domainLabel(domain: AssistantDomain) {
  if (domain === 'task') return 'Task';
  if (domain === 'calendar') return 'Calendar';
  return 'Expense';
}

export const AssistantTab: React.FC<AssistantTabProps> = ({
  trackerData,
  expenseData,
  userUid,
  getAuthToken,
  onCommitTracker,
  onCommitExpenses,
  onNotify,
}) => {
  const storageKey = userUid ? `wt_ai_chat_v1_${userUid}` : 'wt_ai_chat_v1_anon';

  const [messages, setMessages] = useState<AssistantMessage[]>(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      if (!raw) return [];
      const parsed = JSON.parse(raw) as unknown;
      return Array.isArray(parsed) ? (parsed as AssistantMessage[]).slice(-40) : [];
    } catch {
      return [];
    }
  });
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmAll, setConfirmAll] = useState(false);
  const undoSnapshotsRef = useRef<Record<string, AssistantUndoSnapshot>>({});
  const trackerRef = useRef<TrackerData>(trackerData);
  const expenseRef = useRef<ExpenseData>(expenseData);
  trackerRef.current = trackerData;
  expenseRef.current = expenseData;
  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      if (!raw) {
        setMessages([]);
        return;
      }
      const parsed = JSON.parse(raw) as unknown;
      setMessages(Array.isArray(parsed) ? (parsed as AssistantMessage[]).slice(-40) : []);
    } catch {
      setMessages([]);
    }
  }, [storageKey]);

  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(messages.slice(-40)));
    } catch {
      // Ignore storage quota errors
    }
  }, [messages, storageKey]);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, busy]);

  const sendPrompt = async (rawPrompt: string) => {
    const text = rawPrompt.trim();
    if (!text || busy) return;

    const userMsg: AssistantMessage = {
      id: `u_${Date.now().toString(36)}`,
      role: 'user',
      text,
      createdAt: Date.now(),
    };
    const historyForRequest = messages.slice(-8).map((m) => ({
      role: m.role,
      text: m.text,
    }));

    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setBusy(true);

    try {
      const token = await getAuthToken();
      if (!token) {
        throw new Error('Please sign in to send instructions to the assistant.');
      }

      const snapshot = buildWorkspaceSnapshot(trackerRef.current, expenseRef.current);
      const resp = await fetch('/api/assistant', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          message: text,
          history: historyForRequest,
          snapshot,
        }),
      });

      const body = (await resp.json().catch(() => ({}))) as Partial<AssistantApiResponse> & {
        error?: string;
      };
      if (!resp.ok) {
        if (resp.status === 405) {
          throw new Error(
            'AI Chat requires the full-stack server and cannot run on static-only hosting (HTTP 405).'
          );
        }
        throw new Error(body.error || `Assistant request failed (HTTP ${resp.status}).`);
      }

      const actions: AssistantAction[] = Array.isArray(body.actions) ? body.actions : [];
      const autoActions = confirmAll ? [] : actions.filter((a) => !a.destructive);
      const pendingActions = confirmAll ? actions : actions.filter((a) => Boolean(a.destructive));

      const msgId = `a_${Date.now().toString(36)}`;
      const actionResults: AssistantActionResult[] = [];

      if (autoActions.length > 0) {
        const latestTracker = trackerRef.current;
        const latestExpenses = expenseRef.current;
        const outcome = applyAssistantActions(autoActions, latestTracker, latestExpenses);
        if (outcome.trackerChanged || outcome.expensesChanged) {
          undoSnapshotsRef.current[msgId] = {
            ...(outcome.trackerChanged ? { tracker: latestTracker } : {}),
            ...(outcome.expensesChanged ? { expenses: latestExpenses } : {}),
          };
        }
        if (outcome.trackerChanged) {
          trackerRef.current = outcome.nextTracker;
          onCommitTracker(outcome.nextTracker);
        }
        if (outcome.expensesChanged) {
          expenseRef.current = outcome.nextExpenses;
          onCommitExpenses(outcome.nextExpenses);
        }
        for (const a of autoActions) {
          const r = outcome.results[a.id];
          actionResults.push({
            action: a,
            status: r?.status === 'applied' ? 'applied' : 'failed',
            error: r?.error,
          });
        }
        const appliedCount = actionResults.filter((r) => r.status === 'applied').length;
        const failedCount = actionResults.filter((r) => r.status === 'failed').length;
        if (appliedCount > 0) {
          onNotify(`Applied ${appliedCount} change${appliedCount === 1 ? '' : 's'}`, 'success');
        }
        if (failedCount > 0) {
          onNotify(
            `${failedCount} action${failedCount === 1 ? '' : 's'} could not be applied`,
            'error'
          );
        }
      }

      for (const a of pendingActions) {
        actionResults.push({ action: a, status: 'pending' });
      }

      const assistantMsg: AssistantMessage = {
        id: msgId,
        role: 'assistant',
        text: body.reply || (actions.length > 0 ? 'I prepared the requested updates below.' : 'Done.'),
        createdAt: Date.now(),
        agentsUsed: Array.isArray(body.agentsUsed) ? body.agentsUsed : [],
        actionResults: actionResults.length > 0 ? actionResults : undefined,
      };
      setMessages((prev) => [...prev, assistantMsg]);
    } catch (err) {
      const errText =
        err instanceof Error ? err.message : 'Something went wrong reaching the AI assistant.';
      setMessages((prev) => [
        ...prev,
        {
          id: `e_${Date.now().toString(36)}`,
          role: 'assistant',
          text: errText,
          createdAt: Date.now(),
          error: true,
        },
      ]);
    } finally {
      setBusy(false);
    }
  };

  const handleApplyPending = (msgId: string, actionIds: string[]) => {
    const targetMsg = messages.find((m) => m.id === msgId);
    if (!targetMsg?.actionResults) return;
    const toApply = targetMsg.actionResults
      .filter((r) => r.status === 'pending' && actionIds.includes(r.action.id))
      .map((r) => r.action);
    if (toApply.length === 0) return;

    const latestTracker = trackerRef.current;
    const latestExpenses = expenseRef.current;
    const outcome = applyAssistantActions(toApply, latestTracker, latestExpenses);
    if (outcome.trackerChanged || outcome.expensesChanged) {
      const existingSnap = undoSnapshotsRef.current[msgId] || {};
      undoSnapshotsRef.current[msgId] = {
        ...existingSnap,
        ...(outcome.trackerChanged && !existingSnap.tracker ? { tracker: latestTracker } : {}),
        ...(outcome.expensesChanged && !existingSnap.expenses ? { expenses: latestExpenses } : {}),
      };
    }
    if (outcome.trackerChanged) {
      trackerRef.current = outcome.nextTracker;
      onCommitTracker(outcome.nextTracker);
    }
    if (outcome.expensesChanged) {
      expenseRef.current = outcome.nextExpenses;
      onCommitExpenses(outcome.nextExpenses);
    }

    setMessages((prev) =>
      prev.map((m) => {
        if (m.id !== msgId || !m.actionResults) return m;
        return {
          ...m,
          undone: false,
          actionResults: m.actionResults.map((r) => {
            const applied = outcome.results[r.action.id];
            if (!applied) return r;
            return { ...r, status: applied.status, error: applied.error };
          }),
        };
      })
    );
    const okCount = Object.values(outcome.results).filter((r) => r.status === 'applied').length;
    const failCount = Object.values(outcome.results).filter((r) => r.status === 'failed').length;
    if (okCount > 0) {
      onNotify(`Applied ${okCount} approved change${okCount === 1 ? '' : 's'}`, 'success');
    }
    if (failCount > 0) {
      onNotify(
        `${failCount} approved action${failCount === 1 ? '' : 's'} could not be applied`,
        'error'
      );
    }
  };

  const handleDismissPending = (msgId: string, actionIds: string[]) => {
    setMessages((prev) =>
      prev.map((m) => {
        if (m.id !== msgId || !m.actionResults) return m;
        return {
          ...m,
          actionResults: m.actionResults.map((r) =>
            r.status === 'pending' && actionIds.includes(r.action.id)
              ? { ...r, status: 'dismissed' }
              : r
          ),
        };
      })
    );
  };

  const handleUndoTurn = (msgId: string) => {
    const snap = undoSnapshotsRef.current[msgId];
    if (!snap) {
      onNotify('Undo snapshot is no longer available for this earlier turn.', 'error');
      return;
    }
    if (snap.tracker) onCommitTracker(snap.tracker);
    if (snap.expenses) onCommitExpenses(snap.expenses);
    delete undoSnapshotsRef.current[msgId];
    setMessages((prev) =>
      prev.map((m) => (m.id === msgId ? { ...m, undone: true } : m))
    );
    onNotify('Reverted changes from that AI turn', 'success');
  };

  const handleClearChat = () => {
    setMessages([]);
    undoSnapshotsRef.current = {};
    try {
      localStorage.removeItem(storageKey);
    } catch {
      // ignore
    }
  };

  return (
    <div className="flex flex-col h-[calc(100dvh-132px)] lg:h-[calc(100dvh-90px)] min-h-[460px] max-w-[920px] mx-auto bg-[var(--surface)] border border-[var(--border)] rounded-[14px] shadow-[var(--sh)] overflow-hidden">
      {/* Header */}
      <div className="px-4 py-3 border-b border-[var(--border)] flex flex-wrap items-center justify-between gap-2 shrink-0 bg-[var(--surface)]">
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            className="w-8 h-8 rounded-lg flex items-center justify-center text-white shrink-0"
            style={{ backgroundColor: 'var(--accent)' }}
          >
            <Sparkles className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h1 className="font-display text-[15px] font-extrabold tracking-tight text-[var(--text)] truncate">
              AI Workspace Assistant
            </h1>
            <p className="text-[11.5px] text-[var(--muted)] truncate">
              Query or edit Task, Calendar, and Expense in natural language
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <label className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--muted)] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={confirmAll}
              onChange={(e) => setConfirmAll(e.target.checked)}
              className="w-3.5 h-3.5 accent-[var(--accent)] cursor-pointer"
            />
            <span className="hidden sm:inline">Review all edits</span>
            <span className="sm:hidden">Review</span>
          </label>
          {messages.length > 0 && (
            <button
              type="button"
              onClick={handleClearChat}
              className="px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--s2)] hover:bg-[var(--s3)] text-xs font-semibold text-[var(--muted)] hover:text-[var(--text)] inline-flex items-center gap-1.5 cursor-pointer"
              title="Clear conversation"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Clear</span>
            </button>
          )}
        </div>
      </div>

      {/* Messages Area */}
      <div className="flex-1 overflow-y-auto px-4 py-4 bg-[var(--s2)] flex flex-col gap-4">
        {messages.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center text-center py-6 px-2">
            <div
              className="w-11 h-11 rounded-2xl flex items-center justify-center mb-3 text-[var(--accent)]"
              style={{ backgroundColor: 'var(--a-dim)' }}
            >
              <Sparkles className="w-5 h-5" />
            </div>
            <h2 className="font-display text-base font-extrabold text-[var(--text)]">
              Ask anything or give an instruction
            </h2>
            <p className="text-xs text-[var(--muted)] mt-1 max-w-[440px] leading-relaxed">
              Your coordinator routes requests to specialized Task, Calendar, and Expense agents
              and retrieves live facts straight from your saved database.
            </p>

            <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-2 w-full max-w-[680px] text-left">
              {STARTER_PROMPTS.map((sp) => (
                <button
                  key={sp.label}
                  type="button"
                  onClick={() => void sendPrompt(sp.label)}
                  className="p-3 rounded-xl bg-[var(--surface)] border border-[var(--border)] hover:border-[var(--accent)] hover:bg-[var(--a-dim)]/30 transition text-left cursor-pointer"
                >
                  <div className="text-[11px] font-semibold text-[var(--muted)] capitalize mb-0.5">
                    {sp.domain}
                  </div>
                  <div className="text-xs font-medium text-[var(--text)] leading-snug">
                    {sp.label}
                  </div>
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((msg) => {
            const isUser = msg.role === 'user';
            const pendingIds = (msg.actionResults || [])
              .filter((r) => r.status === 'pending')
              .map((r) => r.action.id);
            const hasApplied = (msg.actionResults || []).some((r) => r.status === 'applied');
            const canUndoThis = hasApplied && !msg.undone && Boolean(undoSnapshotsRef.current[msg.id]);

            return (
              <div
                key={msg.id}
                className={`flex flex-col ${isUser ? 'items-end' : 'items-start'} gap-1.5`}
              >
                <div
                  className={`max-w-[92%] sm:max-w-[82%] rounded-2xl px-4 py-3 ${
                    isUser
                      ? 'bg-[var(--accent)] text-white text-[13.5px] leading-relaxed'
                      : msg.error
                        ? 'bg-[var(--tag-crit-bg)] border border-[var(--tag-crit-bd)] text-[var(--crit)]'
                        : 'bg-[var(--surface)] border border-[var(--border)] shadow-[var(--sh)]'
                  }`}
                >
                  {isUser ? (
                    <p className="whitespace-pre-wrap break-words">{msg.text}</p>
                  ) : msg.error ? (
                    <div className="flex items-start gap-2 text-xs font-medium">
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{msg.text}</span>
                    </div>
                  ) : (
                    <>
                      {msg.agentsUsed && msg.agentsUsed.length > 0 && (
                        <div className="text-[11px] font-medium text-[var(--muted)] mb-1.5 pb-1.5 border-b border-[var(--border)]/70">
                          {msg.agentsUsed.join(' · ')}
                        </div>
                      )}
                      <SafeMarkdown text={msg.text} />
                    </>
                  )}
                </div>

                {/* Action Results Card */}
                {!isUser && msg.actionResults && msg.actionResults.length > 0 && (
                  <div className="w-full max-w-[92%] sm:max-w-[82%] bg-[var(--surface)] border border-[var(--border)] rounded-xl overflow-hidden shadow-[var(--sh)]">
                    <div className="px-3.5 py-2 bg-[var(--s2)] border-b border-[var(--border)] flex items-center justify-between gap-2">
                      <span className="text-[11.5px] font-bold text-[var(--text)]">
                        {msg.undone
                          ? 'Changes reverted'
                          : pendingIds.length > 0
                            ? `${pendingIds.length} action${pendingIds.length === 1 ? '' : 's'} waiting for approval`
                            : 'Workspace edits'}
                      </span>
                      <div className="flex items-center gap-1.5">
                        {canUndoThis && (
                          <button
                            type="button"
                            onClick={() => handleUndoTurn(msg.id)}
                            className="px-2 py-1 rounded-md border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--s3)] text-[11px] font-semibold text-[var(--text)] inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Undo2 className="w-3 h-3" />
                            Undo
                          </button>
                        )}
                        {pendingIds.length > 1 && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleDismissPending(msg.id, pendingIds)}
                              className="px-2 py-1 rounded-md border border-[var(--border)] bg-[var(--surface)] text-[11px] font-semibold text-[var(--muted)] hover:text-[var(--text)] cursor-pointer"
                            >
                              Dismiss all
                            </button>
                            <button
                              type="button"
                              onClick={() => handleApplyPending(msg.id, pendingIds)}
                              className="px-2.5 py-1 rounded-md bg-[var(--accent)] text-white text-[11px] font-bold cursor-pointer"
                            >
                              Approve all
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="divide-y divide-[var(--border)]/70">
                      {msg.actionResults.map((res) => {
                        const Icon = domainIcon(res.action.domain);
                        return (
                          <div
                            key={res.action.id}
                            className="px-3.5 py-2.5 flex items-center justify-between gap-2.5 text-xs"
                          >
                            <div className="flex items-start gap-2 min-w-0">
                              <Icon className="w-3.5 h-3.5 text-[var(--muted)] shrink-0 mt-0.5" />
                              <div className="min-w-0">
                                <div className="text-[var(--text)] font-medium leading-snug">
                                  <span className="text-[var(--muted)] font-semibold mr-1.5">
                                    {domainLabel(res.action.domain)} ·
                                  </span>
                                  {res.action.summary}
                                </div>
                                {res.error && (
                                  <div className="text-[11px] text-[var(--crit)] mt-0.5">
                                    {res.error}
                                  </div>
                                )}
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              {res.status === 'pending' ? (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => handleDismissPending(msg.id, [res.action.id])}
                                    className="w-7 h-7 rounded-md border border-[var(--border)] flex items-center justify-center text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--s2)] cursor-pointer"
                                    title="Dismiss"
                                  >
                                    <X className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleApplyPending(msg.id, [res.action.id])}
                                    className={`px-2.5 h-7 rounded-md text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer ${
                                      res.action.destructive
                                        ? 'bg-[var(--crit)] text-white'
                                        : 'bg-[var(--accent)] text-white'
                                    }`}
                                  >
                                    {res.action.destructive ? (
                                      <Trash2 className="w-3 h-3" />
                                    ) : (
                                      <Check className="w-3 h-3" />
                                    )}
                                    {res.action.destructive ? 'Confirm' : 'Apply'}
                                  </button>
                                </>
                              ) : res.status === 'applied' ? (
                                <span
                                  className="inline-flex items-center gap-1 text-[11px] font-semibold"
                                  style={{
                                    color: msg.undone ? 'var(--muted)' : 'var(--done)',
                                  }}
                                >
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  {msg.undone ? 'Reverted' : 'Applied'}
                                </span>
                              ) : res.status === 'dismissed' ? (
                                <span className="text-[11px] text-[var(--muted)]">Dismissed</span>
                              ) : (
                                <span className="text-[11px] font-semibold text-[var(--crit)]">
                                  Failed
                                </span>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}

        {busy && (
          <div className="flex items-start">
            <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl px-4 py-3 shadow-[var(--sh)] flex items-center gap-2 text-xs font-medium text-[var(--muted)]">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--accent)]" />
              <span>Working with your agents…</span>
            </div>
          </div>
        )}
        <div ref={scrollEndRef} />
      </div>

      {/* Composer */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void sendPrompt(input);
        }}
        className="p-3 border-t border-[var(--border)] bg-[var(--surface)] shrink-0"
      >
        <div className="flex items-end gap-2 bg-[var(--s2)] border border-[var(--border)] rounded-xl p-2 focus-within:border-[var(--accent)] focus-within:bg-[var(--input-bg)] transition-colors">
          <textarea
            ref={textareaRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void sendPrompt(input);
              }
            }}
            rows={1}
            placeholder="Ask about your data or instruct Task, Calendar, or Expense…"
            className="flex-1 bg-transparent resize-none outline-none text-[var(--text)] placeholder:text-[var(--light)] text-sm leading-relaxed max-h-32 px-1 py-0.5"
            disabled={busy}
          />
          <button
            type="submit"
            disabled={busy || !input.trim()}
            aria-label="Send message"
            className="w-9 h-9 rounded-lg bg-[var(--accent)] text-white flex items-center justify-center shrink-0 disabled:opacity-40 cursor-pointer transition-opacity"
          >
            {busy ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <ArrowUp className="w-4 h-4" />
            )}
          </button>
        </div>
      </form>
    </div>
  );
};
