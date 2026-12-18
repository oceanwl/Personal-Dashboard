import React, { useState } from 'react';
import {
  ArchiveRestore,
  Bell,
  ChevronRight,
  Folder,
  GripVertical,
  Plus,
  X,
} from 'lucide-react';
import type { DragContext, Workstream } from '../types/tracker';
import {
  calcProg,
  getAllReminders,
  isOD,
  remDateLabel,
  wsStatusSummary,
} from '../utils/dates';

interface RemindersPanelProps {
  workstreams: Workstream[];
  open?: boolean;
  collapsible?: boolean;
  onToggleOpen?: () => void;
  onJumpToTask: (wsId: string, taskId: string) => void;
  onDismissReminder: (wsId: string, taskId: string, stepId: string) => void;
}

export const RemindersPanel: React.FC<RemindersPanelProps> = ({
  workstreams,
  open = true,
  collapsible = true,
  onToggleOpen,
  onJumpToTask,
  onDismissReminder,
}) => {
  const reminders = getAllReminders(workstreams);
  const overdueCount = reminders.filter((r) => isOD(r.step.reminderDate)).length;

  const toneClass = (tone: 'ov' | 'today' | 'soon' | 'fut' | 'none') => {
    if (tone === 'ov') return 'text-[var(--crit)]';
    if (tone === 'today') return 'text-[var(--accent)]';
    if (tone === 'soon') return 'text-[var(--high)]';
    if (tone === 'fut') return 'text-[var(--muted)]';
    return 'text-[var(--light)]';
  };

  return (
    <div>
      <button
        type="button"
        onClick={collapsible ? onToggleOpen : undefined}
        className={`w-full flex items-center gap-1.5 px-3 py-2.5 bg-[var(--surface)] border-b border-[var(--border)] sticky top-0 z-10 text-left ${
          collapsible ? 'cursor-pointer hover:bg-[var(--s2)]' : 'cursor-default'
        }`}
      >
        <Bell className="w-3.5 h-3.5 text-[var(--light)] shrink-0" />
        <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--light)] flex-1">
          Reminders
        </span>
        {reminders.length > 0 && (
          <span
            className={`font-mono-num text-[10px] font-bold text-white rounded-full px-1.5 py-0.5 leading-none ${
              overdueCount > 0 ? 'bg-[var(--crit)]' : 'bg-[var(--accent)]'
            }`}
          >
            {reminders.length}
          </span>
        )}
        {collapsible && (
          <ChevronRight
            className={`w-3.5 h-3.5 text-[var(--light)] transition-transform ${
              open ? 'rotate-90' : ''
            }`}
          />
        )}
      </button>

      {open && (
        <div className="flex flex-col divide-y divide-[var(--border)]">
          {reminders.length === 0 ? (
            <div className="px-3 py-4 text-xs text-[var(--light)] italic text-center">
              No active reminders
            </div>
          ) : (
            reminders.map(({ step, task, ws }) => {
              const { text, tone } = remDateLabel(step.reminderDate);
              return (
                <div
                  key={step.id}
                  onClick={() => onJumpToTask(ws.id, task.id)}
                  className="group relative px-3 py-2.5 min-h-[44px] hover:bg-[var(--s2)] cursor-pointer flex flex-col justify-center gap-0.5 pr-9"
                >
                  <div className={`text-[10px] font-bold font-mono-num ${toneClass(tone)}`}>
                    {text}
                  </div>
                  <div className="text-xs font-medium text-[var(--text)] truncate">
                    {step.title}
                  </div>
                  <div className="text-[10.5px] text-[var(--light)] truncate">
                    {task.title} · {ws.name}
                  </div>
                  <button
                    type="button"
                    aria-label="Dismiss reminder"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDismissReminder(ws.id, task.id, step.id);
                    }}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 w-7 h-7 rounded-md text-[var(--light)] hover:bg-[var(--s3)] hover:text-[var(--text)] lg:opacity-0 lg:group-hover:opacity-100 flex items-center justify-center cursor-pointer transition-opacity"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
};

interface WorkstreamsListProps {
  workstreams: Workstream[];
  activeWsIdx: number;
  archiveOpen: boolean;
  onToggleArchive: () => void;
  onSelectWs: (wsId: string) => void;
  onAddWs: () => void;
  onUnarchiveWs: (wsId: string) => void;
  dragCtx: DragContext | null;
  onWsDragStart: (e: React.DragEvent, wsId: string) => void;
  onWsDrop: (e: React.DragEvent, targetWsId: string, before: boolean) => void;
  onDragEnd: () => void;
  compactMobile?: boolean;
}

export const WorkstreamsList: React.FC<WorkstreamsListProps> = ({
  workstreams,
  activeWsIdx,
  archiveOpen,
  onToggleArchive,
  onSelectWs,
  onAddWs,
  onUnarchiveWs,
  dragCtx,
  onWsDragStart,
  onWsDrop,
  onDragEnd,
  compactMobile = false,
}) => {
  const [dragOverState, setDragOverState] = useState<{
    id: string;
    mode: 'before' | 'after' | 'task-target';
  } | null>(null);

  const activeWs = workstreams.filter((w) => !w.archived);
  const archivedWs = workstreams.filter((w) => w.archived);

  return (
    <div>
      <div className="flex items-center gap-1.5 px-3 py-2.5 bg-[var(--surface)] border-b border-[var(--border)] sticky top-0 z-10">
        <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--light)] flex-1">
          Workstreams ({activeWs.length})
        </span>
        <button
          type="button"
          onClick={onAddWs}
          title="Add workstream"
          className="w-7 h-7 lg:w-6 lg:h-6 rounded-md text-[var(--muted)] hover:bg-[var(--s2)] hover:text-[var(--accent)] flex items-center justify-center cursor-pointer"
        >
          <Plus className="w-4 h-4" />
        </button>
      </div>

      <div className="flex flex-col py-1.5 px-1.5 gap-0.5">
        {activeWs.length === 0 ? (
          <div className="px-3 py-3 text-xs text-[var(--light)] italic">
            No active workstreams
          </div>
        ) : (
          activeWs.map((ws) => {
            const i = workstreams.indexOf(ws);
            const isActive = i === activeWsIdx;
            const prog = calcProg(ws);
            const over = dragOverState?.id === ws.id ? dragOverState.mode : null;

            return (
              <div
                key={ws.id}
                draggable={!compactMobile}
                onDragStart={(e) => onWsDragStart(e, ws.id)}
                onDragOver={(e) => {
                  if (!dragCtx || dragCtx.wsId === ws.id) return;
                  e.preventDefault();
                  if (dragCtx.type === 'ws') {
                    const rect = e.currentTarget.getBoundingClientRect();
                    const before = e.clientY - rect.top < rect.height / 2;
                    setDragOverState({ id: ws.id, mode: before ? 'before' : 'after' });
                  } else if (dragCtx.type === 'task') {
                    setDragOverState({ id: ws.id, mode: 'task-target' });
                  }
                }}
                onDragLeave={() => setDragOverState(null)}
                onDrop={(e) => {
                  e.preventDefault();
                  const rect = e.currentTarget.getBoundingClientRect();
                  const before = e.clientY - rect.top < rect.height / 2;
                  setDragOverState(null);
                  onWsDrop(e, ws.id, before);
                }}
                onDragEnd={() => {
                  setDragOverState(null);
                  onDragEnd();
                }}
                onClick={() => onSelectWs(ws.id)}
                className={`group flex items-center rounded-lg cursor-pointer transition-colors border-y-2 ${
                  compactMobile ? 'min-h-[52px] px-2.5' : 'px-1.5 min-h-[42px]'
                } ${
                  isActive
                    ? 'bg-[var(--a-dim)]'
                    : 'hover:bg-[var(--s2)]'
                } ${
                  over === 'before'
                    ? 'border-t-[var(--accent)] border-b-transparent'
                    : over === 'after'
                      ? 'border-b-[var(--accent)] border-t-transparent'
                      : 'border-transparent'
                } ${
                  over === 'task-target'
                    ? 'outline-2 outline-dashed outline-[var(--accent)] bg-[var(--a-dim)]'
                    : ''
                }`}
              >
                {!compactMobile && (
                  <div
                    title="Drag to reorder"
                    className="w-4 h-6 flex items-center justify-center text-[var(--light)] cursor-grab opacity-35 group-hover:opacity-90 shrink-0"
                  >
                    <GripVertical className="w-3.5 h-3.5" />
                  </div>
                )}
                <div className="flex-1 min-w-0 py-1.5 px-1">
                  <div
                    className={`text-[13px] truncate ${
                      isActive
                        ? 'text-[var(--accent)] font-semibold'
                        : 'text-[var(--text)] font-medium'
                    }`}
                  >
                    {ws.name}
                  </div>
                  <div className="text-[10.5px] text-[var(--muted)] truncate mt-0.5">
                    {wsStatusSummary(ws)}
                  </div>
                </div>
                <div className="pr-1.5 shrink-0">
                  <span className="font-mono-num text-[11px] font-semibold text-[var(--muted)]">
                    {prog}%
                  </span>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Archive */}
      <div className="border-t border-[var(--border)] mt-1">
        <button
          type="button"
          onClick={onToggleArchive}
          className="w-full flex items-center gap-2 px-3 py-2.5 hover:bg-[var(--s2)] cursor-pointer text-left"
        >
          <ChevronRight
            className={`w-3.5 h-3.5 text-[var(--light)] transition-transform ${
              archiveOpen ? 'rotate-90' : ''
            }`}
          />
          <Folder className="w-3.5 h-3.5 text-[var(--muted)]" />
          <span className="text-xs font-medium text-[var(--muted)] flex-1">Archive</span>
          {archivedWs.length > 0 && (
            <span className="font-mono-num text-[10px] text-[var(--light)] bg-[var(--s2)] border border-[var(--border)] rounded-md px-1.5 py-0.5">
              {archivedWs.length}
            </span>
          )}
        </button>

        {archiveOpen && (
          <div className="pb-2 px-1.5 flex flex-col gap-0.5">
            {archivedWs.length === 0 ? (
              <div className="px-3 py-2 text-[11px] text-[var(--light)] italic">
                Nothing archived yet
              </div>
            ) : (
              archivedWs.map((ws) => {
                const isActive = workstreams.indexOf(ws) === activeWsIdx;
                return (
                  <div
                    key={ws.id}
                    onClick={() => onSelectWs(ws.id)}
                    className={`group flex items-center rounded-lg px-2.5 py-1.5 cursor-pointer transition-opacity ${
                      isActive
                        ? 'bg-[var(--a-dim)] opacity-100'
                        : 'opacity-65 hover:bg-[var(--s2)] hover:opacity-100'
                    }`}
                  >
                    <div className="flex-1 min-w-0">
                      <div className="text-xs font-medium text-[var(--text)] truncate">
                        {ws.name}
                      </div>
                      <div className="text-[10px] text-[var(--muted)] truncate">
                        {wsStatusSummary(ws)}
                      </div>
                    </div>
                    <button
                      type="button"
                      title="Restore workstream"
                      onClick={(e) => {
                        e.stopPropagation();
                        onUnarchiveWs(ws.id);
                      }}
                      className="w-7 h-7 rounded-md text-[var(--muted)] hover:bg-[var(--s3)] hover:text-[var(--text)] lg:opacity-0 lg:group-hover:opacity-100 flex items-center justify-center cursor-pointer"
                    >
                      <ArchiveRestore className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })
            )}
          </div>
        )}
      </div>
    </div>
  );
};

interface LeftSidebarProps {
  open: boolean;
  workstreams: Workstream[];
  activeWsIdx: number;
  remindersOpen: boolean;
  archiveOpen: boolean;
  onToggleReminders: () => void;
  onToggleArchive: () => void;
  onSelectWs: (wsId: string) => void;
  onAddWs: () => void;
  onUnarchiveWs: (wsId: string) => void;
  onJumpToTask: (wsId: string, taskId: string) => void;
  onDismissReminder: (wsId: string, taskId: string, stepId: string) => void;
  dragCtx: DragContext | null;
  onWsDragStart: (e: React.DragEvent, wsId: string) => void;
  onWsDrop: (e: React.DragEvent, targetWsId: string, before: boolean) => void;
  onDragEnd: () => void;
}

export const LeftSidebar: React.FC<LeftSidebarProps> = ({
  open,
  workstreams,
  activeWsIdx,
  remindersOpen,
  archiveOpen,
  onToggleReminders,
  onToggleArchive,
  onSelectWs,
  onAddWs,
  onUnarchiveWs,
  onJumpToTask,
  onDismissReminder,
  dragCtx,
  onWsDragStart,
  onWsDrop,
  onDragEnd,
}) => {
  return (
    <aside
      className={`hidden lg:flex flex-col shrink-0 bg-[var(--surface)] border-[var(--border)] overflow-hidden transition-[width] duration-200 ${
        open ? 'w-[254px] border-r' : 'w-0 border-r-0'
      }`}
    >
      <div className="min-w-[254px] flex-1 overflow-y-auto overflow-x-hidden flex flex-col">
        <RemindersPanel
          workstreams={workstreams}
          open={remindersOpen}
          onToggleOpen={onToggleReminders}
          onJumpToTask={onJumpToTask}
          onDismissReminder={onDismissReminder}
        />
        <WorkstreamsList
          workstreams={workstreams}
          activeWsIdx={activeWsIdx}
          archiveOpen={archiveOpen}
          onToggleArchive={onToggleArchive}
          onSelectWs={onSelectWs}
          onAddWs={onAddWs}
          onUnarchiveWs={onUnarchiveWs}
          dragCtx={dragCtx}
          onWsDragStart={onWsDragStart}
          onWsDrop={onWsDrop}
          onDragEnd={onDragEnd}
        />
      </div>
    </aside>
  );
};
