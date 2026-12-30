import React from 'react';
import {
  Archive,
  ArchiveRestore,
  Calendar as CalendarIcon,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Pencil,
  Plus,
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
import { AppSelect } from './AppSelect';

interface WorkstreamCardProps {
  ws: Workstream;
  workstreams?: Workstream[];
  onSelectWs?: (wsId: string) => void;
  onAdd?: () => void;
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
  onAdd,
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
      <div className="grid grid-cols-[minmax(0,1fr)_auto] grid-rows-[auto_auto_auto_1fr] sm:grid-rows-[auto_auto_1fr] items-start gap-x-3.5 sm:gap-x-5">
        {/* 1. Workstream Title & Quick Switcher: full width on mobile, col 1 row 1 on desktop */}
        {workstreams.length > 1 && onSelectWs ? (
          <AppSelect
            ariaLabel="Switch workstream"
            value={ws.id}
            onChange={onSelectWs}
            options={[
              ...workstreams
                .filter((w) => !w.archived)
                .map((item) => ({
                  value: item.id,
                  label: item.name,
                  dotColor: PRIORITY_COLOR_VAR[item.priority] || 'var(--accent)',
                })),
              ...workstreams
                .filter((w) => w.archived)
                .map((item) => ({
                  value: item.id,
                  label: item.name,
                  hint: 'Archived',
                  group: 'Archived',
                  dotColor: PRIORITY_COLOR_VAR[item.priority] || 'var(--muted)',
                })),
            ]}
            variant="inline"
            align="left"
            menuMinWidth={240}
            className="col-span-2 sm:col-span-1 sm:col-start-1 sm:row-start-1 flex sm:inline-flex items-center justify-between sm:justify-start gap-2 group/switch cursor-pointer w-full sm:w-auto max-w-full sm:justify-self-start mb-3 sm:mb-0 text-left"
            renderTrigger={({ open }) => (
              <>
                <div className="flex items-baseline gap-1.5 min-w-0 flex-wrap">
                  <h2
                    className={`font-display text-[clamp(12px,3.5vw,15px)] sm:text-[21px] font-bold tracking-tight transition-colors break-words ${
                      open
                        ? 'text-[var(--accent)]'
                        : 'text-[var(--text)] group-hover/switch:text-[var(--accent)]'
                    }`}
                  >
                    {ws.name}
                  </h2>
                  {ws.archived && (
                    <span className="text-xs font-normal text-[var(--muted)]">
                      (archived)
                    </span>
                  )}
                </div>
                <ChevronDown
                  className={`w-4 h-4 shrink-0 ml-auto sm:ml-0 transition-transform duration-150 ${
                    open
                      ? 'rotate-180 text-[var(--accent)]'
                      : 'text-[var(--muted)] group-hover/switch:text-[var(--accent)] group-hover/switch:translate-y-0.5'
                  }`}
                />
              </>
            )}
          />
        ) : (
          <div className="col-span-2 sm:col-span-1 sm:col-start-1 sm:row-start-1 flex sm:inline-flex items-center justify-between sm:justify-start gap-2 w-full sm:w-auto max-w-full sm:justify-self-start mb-3 sm:mb-0">
            <div className="flex items-baseline gap-1.5 min-w-0 flex-wrap">
              <h2 className="font-display text-[clamp(12px,3.5vw,15px)] sm:text-[21px] font-bold tracking-tight text-[var(--text)] break-words">
                {ws.name}
              </h2>
              {ws.archived && (
                <span className="text-xs font-normal text-[var(--muted)]">
                  (archived)
                </span>
              )}
            </div>
          </div>
        )}

        {/* 2. Ghost Action Buttons: col 2 row 2 on mobile (aligned with Current Focus), col 2 row 1 on desktop */}
        <div className="col-start-2 row-start-2 sm:col-start-2 sm:row-start-1 justify-self-center flex items-center justify-center gap-1 mb-1.5 sm:mb-0">
          {onAdd && (
            <button
              type="button"
              onClick={onAdd}
              title="Add workstream"
              aria-label="Add workstream"
              className="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--muted)] hover:bg-[var(--s2)] hover:text-[var(--text)] hover:scale-105 active:scale-95 cursor-pointer transition-all"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          )}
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

        {/* 3. Completion Circle: col 2 row 3 on mobile, col 2 row 2-3 top-aligned with Priority on desktop */}
        <div className="col-start-2 row-start-3 sm:col-start-2 sm:row-start-2 sm:row-span-2 justify-self-center sm:self-start sm:mt-3 relative w-[78px] h-[78px] sm:w-[104px] sm:h-[104px] shrink-0">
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
            <span className="font-mono-num text-[16px] sm:text-[21px] font-extrabold tracking-tight leading-none text-[var(--text)]">
              {prog}%
            </span>
            <span className="font-mono-num text-[9px] sm:text-[10.5px] font-medium text-[var(--muted)] mt-0.5 sm:mt-1">
              {totalSteps ? `${doneSteps}/${totalSteps} steps` : `${tasks.length} tasks`}
            </span>
          </div>
        </div>

        {/* 4. Priority & Due Metadata: under completion circle on mobile, aligned with top of circle on desktop */}
        <div className="col-start-2 row-start-4 sm:col-start-1 sm:col-span-1 sm:row-start-2 flex flex-col sm:flex-row sm:flex-wrap items-center justify-center sm:justify-start gap-1 sm:gap-2 text-[11px] sm:text-xs text-[var(--muted)] mt-1.5 sm:mt-3.5 mb-0 sm:mb-3.5 max-w-[108px] sm:max-w-none justify-self-center sm:justify-self-start text-center sm:text-left">
          <span
            className="inline-flex items-center justify-center sm:justify-start gap-1 sm:gap-1.5 font-semibold text-[11px] sm:text-[12px] leading-tight"
            style={{ color: col }}
          >
            <span
              className="w-1.5 h-1.5 sm:w-2 sm:h-2 rounded-full shrink-0"
              style={{ background: col }}
            />
            <span>{PRIORITY_LABEL[ws.priority]} Priority</span>
          </span>

          {ws.deadline && (
            <>
              <span className="hidden sm:inline text-[var(--light)]" aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() => onSelectDate(ws.deadline)}
                className={`inline-flex items-center justify-center sm:justify-start gap-1 sm:gap-1.5 tabular-nums text-[11px] sm:text-[12px] leading-snug hover:text-[var(--text)] transition-colors cursor-pointer ${
                  od ? 'text-[var(--crit)] font-semibold' : 'text-[var(--muted)]'
                }`}
              >
                <CalendarIcon className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
                <span>Due {fmtD(ws.deadline)}{dlSuffix}</span>
              </button>
            </>
          )}
        </div>

        {/* 5. Current Focus & Remarks: pushed up to align with action buttons on mobile, below Priority on desktop */}
        <div className="col-start-1 row-start-2 row-span-3 sm:col-start-1 sm:row-start-3 sm:row-span-1 min-w-0 text-left">
          <div className="flex flex-col gap-1.5">
            <div className="min-h-7 sm:min-h-0 text-[10.5px] font-bold uppercase tracking-wider text-[var(--light)] flex items-center gap-1.5">
              <span>Current Focus</span>
              {focus.length > 0 && (
                <span className="tabular-nums text-[10.5px] font-normal text-[var(--muted)]">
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
      </div>
    </div>
  );
};
