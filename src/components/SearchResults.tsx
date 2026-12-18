import React from 'react';
import { ArrowRight, Calendar as CalendarIcon, Check, MapPin, Repeat } from 'lucide-react';
import type {
  AccentKey,
  CalMetaEntry,
  FilterState,
  IcsEvent,
  Task,
  Workstream,
} from '../types/tracker';
import { resolveCalStyle } from '../utils/colors';
import { dLeft, fmtD, isOD, PRIORITY_COLOR_VAR, PRIORITY_LABEL, STATUS_LABEL } from '../utils/dates';
import { HighlightText } from './HighlightText';

interface SearchResultsProps {
  workstreams: Workstream[];
  activeWsIdx: number;
  icsEvents: IcsEvent[];
  calMeta: Record<string, CalMetaEntry>;
  accent: AccentKey;
  effectiveDark: boolean;
  filters: FilterState;
  onResetFilters: () => void;
  onCycleTaskStatus: (wsId: string, taskId: string) => void;
  onJumpToTask: (wsId: string, taskId: string) => void;
  onOpenCalendarDate: (dateStr: string) => void;
}

export const SearchResults: React.FC<SearchResultsProps> = ({
  workstreams,
  activeWsIdx,
  icsEvents,
  calMeta,
  accent,
  effectiveDark,
  filters,
  onResetFilters,
  onCycleTaskStatus,
  onJumpToTask,
  onOpenCalendarDate,
}) => {
  const q = filters.query.trim();
  const qLower = q.toLowerCase();

  const pool =
    filters.scope === 'current' && workstreams[activeWsIdx]
      ? [workstreams[activeWsIdx]]
      : workstreams.filter((w) => !w.archived);

  const taskMatchesFilter = (ws: Workstream, task: Task) => {
    if (filters.priority !== 'all' && ws.priority !== filters.priority) return false;
    if (filters.status !== 'all' && task.status !== filters.status) return false;
    if (filters.due !== 'all') {
      const dl = dLeft(task.due);
      if (filters.due === 'overdue' && !(task.due && dl !== null && dl < 0 && task.status !== 'done'))
        return false;
      if (filters.due === 'today' && dl !== 0) return false;
      if (filters.due === 'week' && !(task.due && dl !== null && dl >= 0 && dl <= 7)) return false;
      if (filters.due === 'rem' && !(task.steps || []).some((s) => s.reminder && !s.done))
        return false;
      if (filters.due === 'nodate' && task.due) return false;
    }
    if (qLower) {
      const inWs =
        (ws.name || '').toLowerCase().includes(qLower) ||
        (ws.remarks || '').toLowerCase().includes(qLower);
      const inTask =
        (task.title || '').toLowerCase().includes(qLower) ||
        (task.notes || '').toLowerCase().includes(qLower);
      const inStep = (task.steps || []).some(
        (s) =>
          (s.title || '').toLowerCase().includes(qLower) ||
          (s.notes || '').toLowerCase().includes(qLower)
      );
      if (!inWs && !inTask && !inStep) return false;
    }
    return true;
  };

  const matches: { ws: Workstream; task: Task; matchedSteps: Task['steps'] }[] = [];
  pool.forEach((ws) => {
    (ws.tasks || []).forEach((task) => {
      if (taskMatchesFilter(ws, task)) {
        const matchedSteps = qLower
          ? (task.steps || []).filter(
              (s) =>
                (s.title || '').toLowerCase().includes(qLower) ||
                (s.notes || '').toLowerCase().includes(qLower)
            )
          : [];
        matches.push({ ws, task, matchedSteps });
      }
    });
  });

  const matchingIcs = qLower
    ? icsEvents.filter(
        (ev) =>
          (ev.title || '').toLowerCase().includes(qLower) ||
          (ev.description || '').toLowerCase().includes(qLower) ||
          (ev.location || '').toLowerCase().includes(qLower)
      )
    : [];

  const distinctSources = Array.from(
    new Set(icsEvents.map((e) => e.source || 'Imported Calendar'))
  );

  return (
    <div className="flex flex-col gap-3">
      <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl px-4 py-3 shadow-[var(--sh)] flex items-center justify-between gap-3 flex-wrap">
        <div>
          <div className="text-[13.5px] font-bold font-display">Search &amp; Filter Results</div>
          <div className="text-xs text-[var(--muted)] mt-0.5 font-mono-num">
            Found {matches.length} task{matches.length !== 1 ? 's' : ''}
            {matchingIcs.length
              ? ` · ${matchingIcs.length} calendar event${matchingIcs.length !== 1 ? 's' : ''}`
              : ''}
          </div>
        </div>
        <button
          type="button"
          onClick={onResetFilters}
          className="px-3 py-1.5 rounded-lg border border-[var(--border)] text-xs font-medium text-[var(--muted)] hover:bg-[var(--s2)] hover:text-[var(--text)] cursor-pointer"
        >
          Clear Search &amp; Filters
        </button>
      </div>

      {matches.length === 0 && matchingIcs.length === 0 ? (
        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-8 text-center shadow-[var(--sh)]">
          <div className="text-sm text-[var(--muted)] mb-3">
            No matching tasks or calendar events.
          </div>
          <button
            type="button"
            onClick={onResetFilters}
            className="px-4 py-2 rounded-lg border border-[var(--border)] text-xs font-semibold text-[var(--text)] hover:bg-[var(--s2)] cursor-pointer"
          >
            Reset Filters
          </button>
        </div>
      ) : (
        <>
          {matches.map(({ ws, task, matchedSteps }) => {
            const isDone = task.status === 'done';
            const isIP = task.status === 'in-progress';
            const od = !!task.due && isOD(task.due) && !isDone;
            return (
              <div
                key={`${ws.id}-${task.id}`}
                className="bg-[var(--surface)] border border-[var(--border)] hover:border-[var(--accent)] rounded-xl p-3.5 shadow-[var(--sh)] flex items-start gap-3 transition-colors"
              >
                <button
                  type="button"
                  aria-label="Cycle task status"
                  onClick={() => onCycleTaskStatus(ws.id, task.id)}
                  className={`mt-0.5 w-5 h-5 rounded-md border flex items-center justify-center shrink-0 cursor-pointer transition-colors ${
                    isDone
                      ? 'bg-[var(--done)] border-[var(--done)] text-white'
                      : isIP
                        ? 'bg-[var(--st-ip-bg)] border-[var(--high)]'
                        : 'bg-[var(--input-bg)] border-[var(--bh)]'
                  }`}
                >
                  {isDone && <Check className="w-3.5 h-3.5 stroke-[2.5]" />}
                  {isIP && <span className="w-1.5 h-1.5 rounded-full bg-[var(--high)]" />}
                </button>

                <div className="flex-1 min-w-0">
                  <div className="text-[11px] text-[var(--muted)] flex items-center gap-1.5 flex-wrap mb-1">
                    <span className="inline-flex items-center gap-1 font-semibold text-[var(--text)]">
                      <span
                        className="w-2 h-2 rounded-full"
                        style={{ background: PRIORITY_COLOR_VAR[ws.priority] }}
                      />
                      {PRIORITY_LABEL[ws.priority]}
                    </span>
                    <span>·</span>
                    <span>
                      <HighlightText text={ws.name} query={q} />
                    </span>
                    {task.due && (
                      <>
                        <span>·</span>
                        <span
                          className={`inline-flex items-center gap-1 font-mono-num ${
                            od ? 'text-[var(--crit)] font-semibold' : ''
                          }`}
                        >
                          <CalendarIcon className="w-3 h-3" />
                          {fmtD(task.due)}
                        </span>
                      </>
                    )}
                  </div>

                  <div className="text-[13.5px] font-semibold flex items-center gap-2 flex-wrap">
                    <span className={isDone ? 'line-through text-[var(--muted)]' : ''}>
                      <HighlightText text={task.title} query={q} />
                    </span>
                    <span
                      className={`text-[10.5px] font-semibold px-1.5 py-0.5 rounded ${
                        task.status === 'done'
                          ? 'bg-[var(--st-dn-bg)] text-[var(--st-dn-fg)]'
                          : task.status === 'in-progress'
                            ? 'bg-[var(--st-ip-bg)] text-[var(--st-ip-fg)]'
                            : 'bg-[var(--st-ns-bg)] text-[var(--st-ns-fg)]'
                      }`}
                    >
                      {STATUS_LABEL[task.status]}
                    </span>
                  </div>

                  {task.notes && (
                    <div className="text-xs text-[var(--muted)] mt-1 whitespace-pre-line line-clamp-3">
                      <HighlightText text={task.notes} query={q} />
                    </div>
                  )}

                  {matchedSteps.map((s) => (
                    <div
                      key={s.id}
                      className="text-[11.5px] text-[var(--muted)] mt-1.5 pl-2.5 border-l-2 border-[var(--accent)]"
                    >
                      Step: <HighlightText text={s.title} query={q} />
                    </div>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => onJumpToTask(ws.id, task.id)}
                  className="shrink-0 px-2.5 py-1.5 rounded-lg border border-[var(--border)] text-xs font-medium text-[var(--muted)] hover:bg-[var(--s2)] hover:text-[var(--text)] flex items-center gap-1 cursor-pointer"
                >
                  Open
                  <ArrowRight className="w-3 h-3" />
                </button>
              </div>
            );
          })}

          {matchingIcs.map((ev) => {
            const st = resolveCalStyle(
              ev.source || 'Imported Calendar',
              calMeta,
              distinctSources,
              accent,
              effectiveDark
            );
            return (
              <div
                key={ev.id}
                className="bg-[var(--surface)] border border-[var(--border)] hover:border-[var(--accent)] rounded-xl p-3.5 shadow-[var(--sh)] flex items-start gap-3"
              >
                <span
                  className="w-2.5 h-2.5 rounded-full mt-1.5 shrink-0"
                  style={{ background: st.hex }}
                />
                <div className="flex-1 min-w-0">
                  <div className="text-[11px] text-[var(--muted)] flex items-center gap-1.5 flex-wrap mb-1">
                    <span
                      className="px-1.5 py-0.5 rounded text-[10px] font-semibold"
                      style={{ background: st.bg, color: st.hex }}
                    >
                      {ev.source || 'Calendar'}
                    </span>
                    <span>·</span>
                    {ev.rrule && (
                      <span className="inline-flex items-center gap-0.5">
                        <Repeat className="w-3 h-3" /> Recurring ·
                      </span>
                    )}
                    <span className="font-mono-num">{fmtD(ev.date)}</span>
                  </div>
                  <div className="text-[13.5px] font-semibold">
                    <HighlightText text={ev.title} query={q} />
                  </div>
                  {ev.location && (
                    <div className="text-xs text-[var(--muted)] mt-1 flex items-center gap-1">
                      <MapPin className="w-3 h-3 shrink-0" />
                      <HighlightText text={ev.location} query={q} />
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => onOpenCalendarDate(ev.date)}
                  className="shrink-0 px-2.5 py-1.5 rounded-lg border border-[var(--border)] text-xs font-medium text-[var(--muted)] hover:bg-[var(--s2)] hover:text-[var(--text)] flex items-center gap-1 cursor-pointer"
                >
                  Calendar
                  <ArrowRight className="w-3 h-3" />
                </button>
              </div>
            );
          })}
        </>
      )}
    </div>
  );
};
