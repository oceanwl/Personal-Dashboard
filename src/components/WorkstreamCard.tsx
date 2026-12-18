import React from 'react';
import {
  Archive,
  ArchiveRestore,
  Calendar as CalendarIcon,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Pencil,
  Trash2,
} from 'lucide-react';
import type { Workstream } from '../types/tracker';
import {
  calcProg,
  dLeft,
  fmtD,
  getWsFocus,
  isOD,
  PRIORITY_COLOR_VAR,
  PRIORITY_LABEL,
} from '../utils/dates';

interface WorkstreamCardProps {
  ws: Workstream;
  workstreams?: Workstream[];
  onSelectWs?: (wsId: string) => void;
  onEdit: () => void;
  onDelete: () => void;
  onArchive: () => void;
  onUnarchive: () => void;
  onSelectDate: (dateStr: string) => void;
  onFocusTaskClick: (taskId: string) => void;
}

export const WorkstreamCard: React.FC<WorkstreamCardProps> = ({
  ws,
  workstreams = [],
  onSelectWs,
  onEdit,
  onDelete,
  onArchive,
  onUnarchive,
  onSelectDate,
  onFocusTaskClick,
}) => {
  const prog = calcProg(ws);
  const col = PRIORITY_COLOR_VAR[ws.priority] || 'var(--accent)';
  const R = 32;
  const circ = 2 * Math.PI * R;
  const offset = circ * (1 - prog / 100);
  const od = !!ws.deadline && isOD(ws.deadline);
  const dl = dLeft(ws.deadline);
  const dlSuffix =
    dl === null
      ? ''
      : dl === 0
        ? ' · Today'
        : dl === 1
          ? ' · Tomorrow'
          : dl < 0
            ? ` · ${Math.abs(dl)}d overdue`
            : dl <= 7
              ? ` · ${dl}d left`
              : '';

  const allSteps = (ws.tasks || []).flatMap((t) => t.steps || []);
  const doneSteps = allSteps.filter((s) => s.done).length;
  const totalSteps = allSteps.length;
  const tasks = ws.tasks || [];
  const focus = getWsFocus(ws);
  const allDone = tasks.length > 0 && tasks.every((t) => t.status === 'done');

  return (
    <div className="bg-[var(--surface)] rounded-2xl border border-[var(--border)] p-4 sm:p-6 shadow-[var(--sh)] hover:shadow-md transition-all duration-200">
      <div className="flex items-start justify-between gap-3.5 sm:gap-5">
        {/* Left Column: Title, Metadata, Current Focus, Remarks */}
        <div className="flex-1 min-w-0 text-left">
          {/* Workstream Title & Quick Switcher */}
          <div className="relative inline-flex items-center gap-2 group/switch cursor-pointer max-w-full">
            <h2 className="font-display text-[18px] sm:text-[21px] font-bold tracking-tight text-[var(--text)] group-hover/switch:text-[var(--accent)] transition-colors break-words">
              {ws.name}
            </h2>
            {workstreams.length > 1 && onSelectWs && (
              <ChevronDown className="w-4 h-4 text-[var(--muted)] group-hover/switch:text-[var(--accent)] transition-transform group-hover/switch:translate-y-0.5 shrink-0" />
            )}
            {ws.archived && (
              <span className="text-xs font-normal text-[var(--muted)] ml-1">
                (archived)
              </span>
            )}
            {workstreams.length > 1 && onSelectWs && (
              <select
                aria-label="Switch workstream"
                value={ws.id}
                onChange={(e) => onSelectWs(e.target.value)}
                className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
              >
                {workstreams
                  .filter((w) => !w.archived)
                  .map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                {workstreams.some((w) => w.archived) && (
                  <optgroup label="Archived">
                    {workstreams
                      .filter((w) => w.archived)
                      .map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.name} (Archived)
                        </option>
                      ))}
                  </optgroup>
                )}
              </select>
            )}
          </div>

          {/* Clean Unboxed Metadata Line */}
          <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--muted)] mt-1.5 mb-3.5">
            <span
              className="inline-flex items-center gap-1.5 font-semibold text-[12px]"
              style={{ color: col }}
            >
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ background: col }}
              />
              {PRIORITY_LABEL[ws.priority]} Priority
            </span>

            {ws.deadline && (
              <>
                <span className="text-[var(--light)]" aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={() => onSelectDate(ws.deadline)}
                  className={`inline-flex items-center gap-1.5 font-mono-num text-[12px] hover:text-[var(--text)] transition-colors cursor-pointer ${
                    od ? 'text-[var(--crit)] font-semibold' : 'text-[var(--muted)]'
                  }`}
                >
                  <CalendarIcon className="w-3.5 h-3.5 shrink-0" />
                  <span>Due {fmtD(ws.deadline)}{dlSuffix}</span>
                </button>
              </>
            )}
          </div>

          {/* Current Focus - Clean without nested container box */}
          <div className="flex flex-col gap-1.5">
            <div className="text-[10.5px] font-bold uppercase tracking-wider text-[var(--light)] flex items-center gap-1.5">
              <span>Current Focus</span>
              {focus.length > 0 && (
                <span className="font-mono-num text-[10.5px] font-normal text-[var(--muted)]">
                  · {focus.length} active
                </span>
              )}
            </div>

            {tasks.length === 0 ? (
              <div className="text-xs text-[var(--light)] italic py-0.5">No tasks yet</div>
            ) : allDone ? (
              <div className="text-xs text-[var(--done)] font-medium flex items-center gap-1.5 py-0.5">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                <span>All tasks complete</span>
              </div>
            ) : focus.length === 0 ? (
              <div className="text-xs text-[var(--light)] italic py-0.5">
                {(() => {
                  const ns = tasks.filter((t) => t.status === 'not-started').length;
                  return `${ns} task${ns !== 1 ? 's' : ''} not yet started`;
                })()}
              </div>
            ) : (
              <div className="flex flex-col gap-1.5">
                {focus.map((item, idx) => (
                  <button
                    key={`${item.taskId}-${idx}`}
                    type="button"
                    onClick={() => onFocusTaskClick(item.taskId)}
                    className="text-left flex items-start gap-2 py-0.5 rounded hover:text-[var(--accent)] transition-colors cursor-pointer group/focus-item w-full"
                  >
                    <span
                      className="w-1.5 h-1.5 rounded-full shrink-0 mt-1.5 group-hover/focus-item:scale-125 transition-transform"
                      style={{ background: item.stepTitle ? 'var(--accent)' : 'var(--high)' }}
                    />
                    <div className="flex-1 min-w-0 flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
                      <span className="text-[12px] sm:text-[13px] font-semibold text-[var(--text)] group-hover/focus-item:text-[var(--accent)] transition-colors break-words leading-snug">
                        {item.taskTitle}
                      </span>
                      {item.stepTitle ? (
                        <span className="inline-flex items-center gap-1 text-[11px] sm:text-xs text-[var(--muted)] break-words leading-snug">
                          <ChevronRight className="w-3 h-3 text-[var(--light)] shrink-0 inline self-center" />
                          <span className="break-words">{item.stepTitle}</span>
                        </span>
                      ) : (
                        <span className="text-[10.5px] sm:text-[11px] font-medium text-[var(--high)] shrink-0 leading-snug">
                          · in progress
                        </span>
                      )}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>

          {ws.remarks && (
            <div className="text-xs text-[var(--muted)] mt-3 pt-2.5 border-t border-[var(--border)] leading-relaxed whitespace-pre-line italic">
              {ws.remarks}
            </div>
          )}
        </div>

        {/* Right Column: Ghost Action Buttons directly above Progress Circle */}
        <div className="shrink-0 flex flex-col items-center justify-between gap-3 self-stretch">
          <div className="flex items-center justify-center gap-1">
            <button
              type="button"
              onClick={onEdit}
              title="Edit workstream"
              aria-label="Edit workstream"
              className="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--muted)] hover:bg-[var(--s2)] hover:text-[var(--text)] hover:scale-105 active:scale-95 cursor-pointer transition-all"
            >
              <Pencil className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onDelete}
              title="Delete workstream"
              aria-label="Delete workstream"
              className="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--muted)] hover:bg-[var(--tag-crit-bg)] hover:text-[var(--crit)] hover:scale-105 active:scale-95 cursor-pointer transition-all"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
            {ws.archived ? (
              <button
                type="button"
                onClick={onUnarchive}
                title="Restore workstream"
                aria-label="Restore workstream"
                className="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--muted)] hover:bg-[var(--s2)] hover:text-[var(--text)] hover:scale-105 active:scale-95 cursor-pointer transition-all"
              >
                <ArchiveRestore className="w-3.5 h-3.5" />
              </button>
            ) : (
              <button
                type="button"
                onClick={onArchive}
                title="Archive workstream"
                aria-label="Archive workstream"
                className="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--muted)] hover:bg-[var(--s2)] hover:text-[var(--text)] hover:scale-105 active:scale-95 cursor-pointer transition-all"
              >
                <Archive className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Completion Circle */}
          <div className="relative w-[96px] h-[96px] sm:w-[104px] sm:h-[104px] shrink-0 mt-auto">
            <svg
              width="104"
              height="104"
              viewBox="0 0 78 78"
              className="w-full h-full -rotate-90 block"
            >
              <circle
                cx="39"
                cy="39"
                r={R}
                fill="none"
                stroke="var(--s3)"
                strokeWidth="6"
              />
              <circle
                cx="39"
                cy="39"
                r={R}
                fill="none"
                strokeWidth="6"
                strokeLinecap="round"
                style={{
                  stroke: col,
                  strokeDasharray: circ.toFixed(2),
                  strokeDashoffset: offset.toFixed(2),
                  transition: 'stroke-dashoffset 0.6s cubic-bezier(0.16, 1, 0.3, 1)',
                }}
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
              <span className="font-mono-num text-[19px] sm:text-[21px] font-extrabold tracking-tight leading-none text-[var(--text)]">
                {prog}%
              </span>
              <span className="font-mono-num text-[10px] sm:text-[10.5px] font-medium text-[var(--muted)] mt-1">
                {totalSteps ? `${doneSteps}/${totalSteps} steps` : `${tasks.length} tasks`}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
