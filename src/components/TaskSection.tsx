import React, { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Bell,
  Calendar as CalendarIcon,
  Check,
  ChevronRight,
  GripVertical,
  ListChecks,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react';
import type { DragContext, Step, Task, TaskLayout, Workstream } from '../types/tracker';
import { STEP_COLORS } from '../utils/colors';
import { fmtD, isOD, STATUS_LABEL } from '../utils/dates';

interface TaskSectionProps {
  ws: Workstream;
  taskIdx: number;
  taskLayout: TaskLayout;
  allowStacked?: boolean;
  onSetTaskLayout: (mode: TaskLayout) => void;
  onSelectTaskIdx: (idx: number) => void;
  onAddTask: () => void;
  onEditTask: (wsId: string, taskId: string) => void;
  onDeleteTask: (wsId: string, taskId: string) => void;
  onCycleTaskStatus: (wsId: string, taskId: string) => void;
  onToggleCompletedSteps: (wsId: string, taskId: string) => void;
  onAddStep: (wsId: string, taskId: string) => void;
  onEditStep: (wsId: string, taskId: string, stepId: string) => void;
  onDeleteStep: (wsId: string, taskId: string, stepId: string) => void;
  onCycleStep: (wsId: string, taskId: string, stepId: string) => void;
  onUndoStep: (wsId: string, taskId: string, stepId: string) => void;
  onMoveTaskOrder: (wsId: string, fromIdx: number, toIdx: number) => void;
  onMoveStepOrder: (wsId: string, taskId: string, fromIdx: number, toIdx: number) => void;
  onSelectDate: (dateStr: string) => void;
  dragCtx: DragContext | null;
  onTaskDragStart: (e: React.DragEvent, wsId: string, taskId: string) => void;
  onTaskDrop: (e: React.DragEvent, wsId: string, targetTaskId: string, before: boolean) => void;
  onStepDragStart: (e: React.DragEvent, wsId: string, taskId: string, stepId: string) => void;
  onStepDrop: (
    e: React.DragEvent,
    wsId: string,
    taskId: string,
    targetStepId: string,
    before: boolean
  ) => void;
  onDragEnd: () => void;
}

export const TaskSection: React.FC<TaskSectionProps> = ({
  ws,
  taskIdx,
  taskLayout,
  allowStacked = true,
  onSetTaskLayout,
  onSelectTaskIdx,
  onAddTask,
  onEditTask,
  onDeleteTask,
  onCycleTaskStatus,
  onToggleCompletedSteps,
  onAddStep,
  onEditStep,
  onDeleteStep,
  onCycleStep,
  onUndoStep,
  onMoveTaskOrder,
  onMoveStepOrder,
  onSelectDate,
  dragCtx,
  onTaskDragStart,
  onTaskDrop,
  onStepDragStart,
  onStepDrop,
  onDragEnd,
}) => {
  const [taskDropTarget, setTaskDropTarget] = useState<{
    id: string;
    before: boolean;
  } | null>(null);
  const [stepDropTarget, setStepDropTarget] = useState<{
    id: string;
    before: boolean;
  } | null>(null);

  const tasks = ws.tasks || [];
  const safeTaskIdx = Math.min(taskIdx, Math.max(0, tasks.length - 1));

  const statusTagClass = (status: Task['status']) =>
    status === 'done'
      ? 'bg-[var(--st-dn-bg)] text-[var(--st-dn-fg)]'
      : status === 'in-progress'
        ? 'bg-[var(--st-ip-bg)] text-[var(--st-ip-fg)]'
        : 'bg-[var(--st-ns-bg)] text-[var(--st-ns-fg)]';

  const renderSteps = (task: Task) => {
    const all = task.steps || [];
    const active = all.filter((s) => !s.done);
    const done = all.filter((s) => s.done);

    return (
      <div className="px-3.5 sm:px-4 py-3">
        <div className="flex items-center justify-between gap-2 mb-2.5">
          <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-wider text-[var(--light)]">
            <span>Steps</span>
            {all.length > 0 && (
              <span className="font-normal normal-case tracking-normal font-mono-num text-[10.5px]">
                {done.length}/{all.length} done
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => onAddStep(ws.id, task.id)}
            className="min-h-[30px] px-2.5 py-1 rounded-md border border-[var(--border)] text-[11px] font-medium text-[var(--muted)] hover:bg-[var(--s2)] hover:border-[var(--bh)] hover:text-[var(--text)] flex items-center gap-1 cursor-pointer"
          >
            <Plus className="w-3 h-3" />
            Add Step
          </button>
        </div>

        {all.length === 0 ? (
          <div className="text-xs text-[var(--muted)] py-1">No steps yet.</div>
        ) : (
          <>
            {active.length === 0 ? (
              <div className="text-xs text-[var(--done)] font-medium flex items-center gap-1.5 py-1">
                <Check className="w-3.5 h-3.5" />
                All steps complete
              </div>
            ) : (
              <div className="flex flex-col">
                {active.map((step: Step, i: number) => {
                  const oIdx = all.indexOf(step);
                  const isCurr = !!step.current;
                  const isLast = i === active.length - 1;
                  const colHex = step.color ? STEP_COLORS[step.color] : null;
                  const over = stepDropTarget?.id === step.id ? stepDropTarget : null;

                  return (
                    <div
                      key={step.id}
                      draggable
                      onDragStart={(e) => onStepDragStart(e, ws.id, task.id, step.id)}
                      onDragOver={(e) => {
                        if (
                          !dragCtx ||
                          dragCtx.type !== 'step' ||
                          dragCtx.taskId !== task.id ||
                          dragCtx.stepId === step.id
                        ) {
                          return;
                        }
                        e.preventDefault();
                        e.stopPropagation();
                        const rect = e.currentTarget.getBoundingClientRect();
                        const before = e.clientY - rect.top < rect.height / 2;
                        setStepDropTarget({ id: step.id, before });
                      }}
                      onDragLeave={() => setStepDropTarget(null)}
                      onDrop={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        const rect = e.currentTarget.getBoundingClientRect();
                        const before = e.clientY - rect.top < rect.height / 2;
                        setStepDropTarget(null);
                        onStepDrop(e, ws.id, task.id, step.id, before);
                      }}
                      onDragEnd={() => {
                        setStepDropTarget(null);
                        onDragEnd();
                      }}
                      className={`group flex items-start gap-1.5 rounded-md border-y-2 transition-colors hover:bg-[var(--s2)] ${
                        over
                          ? over.before
                            ? 'border-t-[var(--accent)] border-b-transparent'
                            : 'border-b-[var(--accent)] border-t-transparent'
                          : 'border-transparent'
                      }`}
                    >
                      <div className="hidden sm:flex w-4 h-6 items-center justify-center text-[var(--light)] cursor-grab opacity-35 group-hover:opacity-90 mt-0.5 shrink-0">
                        <GripVertical className="w-3.5 h-3.5" />
                      </div>

                      <div className="flex flex-col items-center w-6 shrink-0 pt-0.5">
                        <button
                          type="button"
                          onClick={() => onCycleStep(ws.id, task.id, step.id)}
                          title={
                            isCurr ? 'Mark step done' : 'Set as current focus'
                          }
                          className={`w-6 h-6 sm:w-5 sm:h-5 rounded-full border-2 flex items-center justify-center cursor-pointer transition-colors shrink-0 ${
                            isCurr
                              ? 'bg-[var(--accent)] border-[var(--accent)] text-white'
                              : 'bg-[var(--input-bg)] border-[var(--border)] text-[var(--muted)] hover:border-[var(--accent)] hover:bg-[var(--a-dim)]'
                          }`}
                        >
                          <span className="font-mono-num text-[9.5px] font-bold">
                            {oIdx + 1}
                          </span>
                        </button>
                        {!isLast && (
                          <div className="w-0.5 flex-1 min-h-[12px] bg-[var(--border)] my-0.5" />
                        )}
                      </div>

                      <div
                        className="flex-1 flex gap-2 min-w-0 py-1 pl-2 pr-1 border-l-[3px]"
                        style={{ borderLeftColor: colHex || 'transparent' }}
                      >
                        <div className="flex-1 min-w-0 pb-1">
                          {isCurr && (
                            <span className="inline-block text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[var(--a-dim)] text-[var(--accent)] mb-1">
                              Current
                            </span>
                          )}
                          <div className="text-[13px] leading-snug text-[var(--text)] flex items-center gap-1.5 flex-wrap">
                            {colHex && (
                              <span
                                className="w-2 h-2 rounded-full shrink-0"
                                style={{ background: colHex }}
                              />
                            )}
                            <span>{step.title}</span>
                            {step.reminder && (
                              <span
                                className="inline-flex items-center gap-1 text-[10.5px] text-[var(--accent)] font-mono-num"
                                title={
                                  step.reminderDate
                                    ? `Reminder: ${fmtD(step.reminderDate)}`
                                    : 'Reminder enabled'
                                }
                              >
                                <Bell className="w-3 h-3" />
                                {step.reminderDate ? fmtD(step.reminderDate) : ''}
                              </span>
                            )}
                          </div>
                          {step.notes && (
                            <div className="text-[11.5px] text-[var(--muted)] mt-0.5 leading-relaxed whitespace-pre-line">
                              {step.notes}
                            </div>
                          )}
                        </div>

                        <div className="flex items-center gap-0.5 shrink-0 sm:opacity-65 sm:group-hover:opacity-100">
                          {all.length > 1 && (
                            <>
                              <button
                                type="button"
                                disabled={oIdx === 0}
                                onClick={() =>
                                  onMoveStepOrder(ws.id, task.id, oIdx, Math.max(0, oIdx - 1))
                                }
                                title="Move up"
                                className="sm:hidden w-7 h-7 rounded-md flex items-center justify-center text-[var(--muted)] disabled:opacity-25"
                              >
                                <ArrowUp className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={oIdx === all.length - 1}
                                onClick={() =>
                                  onMoveStepOrder(
                                    ws.id,
                                    task.id,
                                    oIdx,
                                    Math.min(all.length - 1, oIdx + 1)
                                  )
                                }
                                title="Move down"
                                className="sm:hidden w-7 h-7 rounded-md flex items-center justify-center text-[var(--muted)] disabled:opacity-25"
                              >
                                <ArrowDown className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            onClick={() => onEditStep(ws.id, task.id, step.id)}
                            aria-label="Edit step"
                            className="w-7 h-7 rounded-md flex items-center justify-center text-[var(--muted)] hover:bg-[var(--s3)] hover:text-[var(--text)] cursor-pointer"
                          >
                            <Pencil className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteStep(ws.id, task.id, step.id)}
                            aria-label="Delete step"
                            className="w-7 h-7 rounded-md flex items-center justify-center text-[var(--muted)] hover:bg-[var(--tag-crit-bg)] hover:text-[var(--crit)] cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {done.length > 0 && (
              <div className="mt-2 pt-2 border-t border-[var(--border)]">
                <button
                  type="button"
                  onClick={() => onToggleCompletedSteps(ws.id, task.id)}
                  className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--muted)] hover:text-[var(--text)] cursor-pointer py-1"
                >
                  <ChevronRight
                    className={`w-3.5 h-3.5 transition-transform ${
                      task.completedOpen ? 'rotate-90' : ''
                    }`}
                  />
                  <span>Completed</span>
                  <span className="font-mono-num text-[var(--done)] font-bold">
                    {done.length}
                  </span>
                </button>

                {task.completedOpen && (
                  <div className="mt-1.5 bg-[var(--s2)] rounded-lg border border-[var(--border)] px-2.5 py-2 flex flex-col gap-1.5">
                    {done.map((step, i) => {
                      const oIdx = all.indexOf(step);
                      const isLast = i === done.length - 1;
                      const colHex = step.color ? STEP_COLORS[step.color] : null;
                      return (
                        <div key={step.id} className="flex items-start gap-2">
                          <div className="flex flex-col items-center w-4 shrink-0 pt-0.5">
                            <button
                              type="button"
                              onClick={() => onUndoStep(ws.id, task.id, step.id)}
                              title="Undo step completion"
                              className="w-4 h-4 rounded-full bg-[var(--done)] text-white flex items-center justify-center cursor-pointer"
                            >
                              <Check className="w-2.5 h-2.5 stroke-[3]" />
                            </button>
                            {!isLast && (
                              <div className="w-0.5 flex-1 min-h-[6px] bg-[var(--done)] opacity-25 mt-0.5" />
                            )}
                          </div>
                          <div
                            className="flex-1 flex gap-1.5 min-w-0 pl-1.5 border-l-[3px]"
                            style={{ borderLeftColor: colHex || 'transparent' }}
                          >
                            <div className="flex-1 min-w-0 pb-1">
                              <div className="text-[11.5px] text-[var(--light)] line-through">
                                {oIdx + 1}. {step.title}
                              </div>
                              {step.notes && (
                                <div className="text-[11px] text-[var(--light)] mt-0.5">
                                  {step.notes}
                                </div>
                              )}
                            </div>
                            <div className="flex items-center gap-0.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => onEditStep(ws.id, task.id, step.id)}
                                aria-label="Edit completed step"
                                className="w-6 h-6 rounded flex items-center justify-center text-[var(--muted)] hover:bg-[var(--s3)] cursor-pointer"
                              >
                                <Pencil className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => onDeleteStep(ws.id, task.id, step.id)}
                                aria-label="Delete completed step"
                                className="w-6 h-6 rounded flex items-center justify-center text-[var(--muted)] hover:bg-[var(--tag-crit-bg)] hover:text-[var(--crit)] cursor-pointer"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>
    );
  };

  const renderSingleTaskCard = (task: Task, idx: number, draggableCard: boolean) => {
    const isDone = task.status === 'done';
    const isIP = task.status === 'in-progress';
    const od = !!task.due && isOD(task.due) && !isDone;
    const steps = task.steps || [];
    const tot = steps.length;
    const dn = steps.filter((s) => s.done).length;
    const pct = tot ? Math.round((dn / tot) * 100) : null;
    const over =
      draggableCard && taskDropTarget?.id === task.id ? taskDropTarget : null;

    return (
      <div
        key={task.id}
        draggable={draggableCard}
        onDragStart={(e) => draggableCard && onTaskDragStart(e, ws.id, task.id)}
        onDragOver={(e) => {
          if (
            !draggableCard ||
            !dragCtx ||
            dragCtx.type !== 'task' ||
            dragCtx.wsId !== ws.id ||
            dragCtx.taskId === task.id
          ) {
            return;
          }
          e.preventDefault();
          const rect = e.currentTarget.getBoundingClientRect();
          const before = e.clientY - rect.top < rect.height / 2;
          setTaskDropTarget({ id: task.id, before });
        }}
        onDragLeave={() => draggableCard && setTaskDropTarget(null)}
        onDrop={(e) => {
          if (!draggableCard) return;
          e.preventDefault();
          const rect = e.currentTarget.getBoundingClientRect();
          const before = e.clientY - rect.top < rect.height / 2;
          setTaskDropTarget(null);
          onTaskDrop(e, ws.id, task.id, before);
        }}
        onDragEnd={() => {
          setTaskDropTarget(null);
          onDragEnd();
        }}
        className={`group/card bg-[var(--surface)] rounded-2xl border border-[var(--border)] overflow-hidden shadow-[var(--sh)] hover:shadow-md transition-all duration-200 ${
          over
            ? over.before
              ? 'border-t-[3px] border-t-[var(--accent)]'
              : 'border-b-[3px] border-b-[var(--accent)]'
            : ''
        }`}
      >
        <div className="p-4 sm:p-5 border-b border-[var(--border)]">
          <div className="flex items-start gap-3">
            {draggableCard && (
              <div className="hidden sm:flex w-4 h-6 items-center justify-center text-[var(--light)] cursor-grab opacity-35 group-hover/card:opacity-90 mt-0.5 shrink-0">
                <GripVertical className="w-3.5 h-3.5" />
              </div>
            )}

            <button
              type="button"
              onClick={() => onCycleTaskStatus(ws.id, task.id)}
              aria-label="Toggle task status"
              className={`mt-0.5 w-5 h-5 rounded-md border flex items-center justify-center shrink-0 cursor-pointer transition-all hover:scale-105 active:scale-95 ${
                isDone
                  ? 'bg-[var(--done)] border-[var(--done)] text-white shadow-xs'
                  : isIP
                    ? 'bg-[var(--st-ip-bg)] border-[var(--high)] shadow-xs'
                    : 'bg-[var(--input-bg)] border-[var(--bh)] hover:border-[var(--accent)]'
              }`}
            >
              {isDone && <Check className="w-3.5 h-3.5 stroke-[2.5]" />}
              {isIP && <span className="w-1.5 h-1.5 rounded-full bg-[var(--high)]" />}
            </button>

            <div className="flex-1 min-w-0">
              <div className="flex items-start justify-between gap-2">
                <div className="text-[14.5px] font-semibold leading-snug">
                  <span className={isDone ? 'line-through text-[var(--muted)]' : 'text-[var(--text)]'}>
                    {task.title}
                  </span>
                  <span
                    className={`inline-flex px-2 py-0.5 rounded-md text-[10.5px] font-semibold tracking-wide ml-2 align-middle ${statusTagClass(
                      task.status
                    )}`}
                  >
                    {STATUS_LABEL[task.status]}
                  </span>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  {draggableCard && tasks.length > 1 && (
                    <>
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => onMoveTaskOrder(ws.id, idx, Math.max(0, idx - 1))}
                        title="Move task up"
                        className="sm:hidden w-7 h-7 rounded-md flex items-center justify-center text-[var(--muted)] hover:bg-[var(--s2)] hover:text-[var(--text)] disabled:opacity-25 cursor-pointer"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === tasks.length - 1}
                        onClick={() =>
                          onMoveTaskOrder(ws.id, idx, Math.min(tasks.length - 1, idx + 1))
                        }
                        title="Move task down"
                        className="sm:hidden w-7 h-7 rounded-md flex items-center justify-center text-[var(--muted)] hover:bg-[var(--s2)] hover:text-[var(--text)] disabled:opacity-25 cursor-pointer"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => onEditTask(ws.id, task.id)}
                    aria-label="Edit task"
                    className="w-7 h-7 rounded-md flex items-center justify-center text-[var(--muted)] hover:bg-[var(--s2)] hover:text-[var(--text)] cursor-pointer transition-colors"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteTask(ws.id, task.id)}
                    aria-label="Delete task"
                    className="w-7 h-7 rounded-md flex items-center justify-center text-[var(--muted)] hover:bg-[var(--tag-crit-bg)] hover:text-[var(--crit)] cursor-pointer transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {task.due && (
                <div className="mt-1.5">
                  <button
                    type="button"
                    onClick={() => onSelectDate(task.due)}
                    className="inline-flex items-center gap-1.5 text-xs text-[var(--muted)] hover:text-[var(--text)] transition-colors cursor-pointer font-mono-num"
                  >
                    <CalendarIcon className="w-3.5 h-3.5" />
                    <span>Due {fmtD(task.due)}</span>
                    {od && <span className="text-[var(--crit)] font-semibold">· Overdue</span>}
                  </button>
                </div>
              )}

              {task.notes && (
                <div className="text-xs text-[var(--muted)] mt-2 leading-relaxed whitespace-pre-line">
                  {task.notes}
                </div>
              )}

              {pct !== null ? (
                <div className="mt-3 flex items-center gap-3">
                  <div className="flex-1 h-1.5 bg-[var(--s3)] rounded-full overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{
                        width: `${pct}%`,
                        background: pct === 100 ? 'var(--done)' : 'var(--accent)',
                      }}
                    />
                  </div>
                  <span className="font-mono-num text-[11px] font-bold text-[var(--text)] shrink-0">
                    {pct}%
                  </span>
                </div>
              ) : (
                <div className="text-xs text-[var(--light)] italic mt-2">
                  No steps added yet
                </div>
              )}
            </div>
          </div>
        </div>

        {renderSteps(task)}
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2 flex-wrap pb-2.5 border-b border-[var(--border)]">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="inline-flex items-center gap-1.5">
            <ListChecks className="w-4 h-4 text-[var(--muted)] shrink-0" aria-hidden="true" />
            <span className="font-display text-[13px] font-extrabold uppercase tracking-[0.06em] text-[var(--text)]">
              Tasks
            </span>
            <span className="font-mono-num text-[12px] text-[var(--muted)]">
              ({tasks.length})
            </span>
          </span>
          {allowStacked && tasks.length > 1 && (
            <div className="inline-flex bg-[var(--surface)] border border-[var(--border)] rounded-lg p-0.5 gap-0.5">
              <button
                type="button"
                onClick={() => onSetTaskLayout('focus')}
                className={`px-2.5 py-1 rounded-md text-[11px] font-medium cursor-pointer transition-colors ${
                  taskLayout === 'focus'
                    ? 'bg-[var(--a-dim)] text-[var(--accent)] font-semibold'
                    : 'text-[var(--muted)] hover:text-[var(--text)]'
                }`}
              >
                Focus View
              </button>
              <button
                type="button"
                onClick={() => onSetTaskLayout('stack')}
                className={`px-2.5 py-1 rounded-md text-[11px] font-medium cursor-pointer transition-colors ${
                  taskLayout === 'stack'
                    ? 'bg-[var(--a-dim)] text-[var(--accent)] font-semibold'
                    : 'text-[var(--muted)] hover:text-[var(--text)]'
                }`}
              >
                All Stacked
              </button>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={onAddTask}
          title="Add Task"
          aria-label="Add Task"
          className="w-7 h-7 rounded-lg text-[var(--muted)] hover:bg-[var(--s2)] hover:text-[var(--text)] flex items-center justify-center cursor-pointer transition-colors shrink-0"
        >
          <Plus className="w-4 h-4" />
        </button>
      </div>

      {tasks.length === 0 ? (
        <div className="bg-[var(--s2)] border border-[var(--border)] rounded-xl p-7 text-center">
          <p className="text-sm text-[var(--muted)] mb-3">
            No tasks in this workstream yet.
          </p>
          <button
            type="button"
            onClick={onAddTask}
            className="px-4 py-2 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-medium cursor-pointer"
          >
            + Add First Task
          </button>
        </div>
      ) : allowStacked && taskLayout === 'stack' && tasks.length > 1 ? (
        <div className="flex flex-col gap-3">
          {tasks.map((t, idx) => renderSingleTaskCard(t, idx, true))}
        </div>
      ) : (
        <>
          <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-2.5 shadow-[var(--sh)] flex flex-col gap-1">
            <div className="flex items-center justify-between px-2 py-1 text-[11px] text-[var(--light)]">
              <span className="hidden sm:inline font-medium">
                Drag to reorder · Drop on workstream to move · Drop on calendar date
              </span>
              <span className="sm:hidden font-medium">Tap task to switch focus</span>
              <span className="font-mono-num font-semibold text-[var(--muted)]">
                {safeTaskIdx + 1} of {tasks.length}
              </span>
            </div>

            {tasks.map((t, i) => {
              const isAct = i === safeTaskIdx;
              const od = !!t.due && isOD(t.due) && t.status !== 'done';
              const over = taskDropTarget?.id === t.id ? taskDropTarget : null;
              return (
                <div
                  key={t.id}
                  draggable
                  onDragStart={(e) => onTaskDragStart(e, ws.id, t.id)}
                  onDragOver={(e) => {
                    if (
                      !dragCtx ||
                      dragCtx.type !== 'task' ||
                      dragCtx.wsId !== ws.id ||
                      dragCtx.taskId === t.id
                    ) {
                      return;
                    }
                    e.preventDefault();
                    const rect = e.currentTarget.getBoundingClientRect();
                    const before = e.clientY - rect.top < rect.height / 2;
                    setTaskDropTarget({ id: t.id, before });
                  }}
                  onDragLeave={() => setTaskDropTarget(null)}
                  onDrop={(e) => {
                    e.preventDefault();
                    const rect = e.currentTarget.getBoundingClientRect();
                    const before = e.clientY - rect.top < rect.height / 2;
                    setTaskDropTarget(null);
                    onTaskDrop(e, ws.id, t.id, before);
                  }}
                  onDragEnd={() => {
                    setTaskDropTarget(null);
                    onDragEnd();
                  }}
                  onClick={() => onSelectTaskIdx(i)}
                  className={`group/pill flex items-center gap-2.5 px-3 py-2 sm:py-2 rounded-xl border border-transparent bg-[var(--s2)]/70 hover:bg-[var(--s2)] hover:border-[var(--bh)] cursor-pointer transition-all min-h-[42px] sm:min-h-[36px] ${
                    over
                      ? over.before
                        ? 'shadow-[0_-2px_0_0_var(--accent)]'
                        : 'shadow-[0_2px_0_0_var(--accent)]'
                      : ''
                  }`}
                >
                  <div className="hidden sm:flex w-4 h-5 items-center justify-center text-[var(--light)] cursor-grab opacity-35 group-hover/pill:opacity-90 shrink-0">
                    <GripVertical className="w-3.5 h-3.5" />
                  </div>
                  <span
                    className={`font-mono-num text-[11px] min-w-[18px] text-center ${
                      isAct ? 'font-bold text-[var(--text)]' : 'font-medium text-[var(--light)]'
                    }`}
                  >
                    {i + 1}
                  </span>
                  <span
                    className={`flex-1 min-w-0 text-[13px] truncate ${
                      isAct ? 'font-bold text-[var(--text)]' : 'font-normal text-[var(--muted)]'
                    } ${t.status === 'done' ? 'line-through opacity-75' : ''}`}
                  >
                    {t.title}
                  </span>
                  {t.due && (
                    <span
                      className={`hidden sm:inline font-mono-num text-[11px] shrink-0 ${
                        od ? 'text-[var(--crit)] font-semibold' : 'text-[var(--muted)]'
                      }`}
                    >
                      {fmtD(t.due)}
                    </span>
                  )}
                  <span
                    className={`text-[10px] font-semibold px-2 py-0.5 rounded-md shrink-0 ${statusTagClass(
                      t.status
                    )}`}
                  >
                    {STATUS_LABEL[t.status]}
                  </span>
                </div>
              );
            })}
          </div>

          {renderSingleTaskCard(tasks[safeTaskIdx], safeTaskIdx, false)}
        </>
      )}
    </div>
  );
};
