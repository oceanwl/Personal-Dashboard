import React, { useEffect, useRef, useState } from 'react';
import type { Task, TaskStatus, Workstream } from '../types/tracker';
import { ModalShell } from './ModalShell';

interface TaskModalProps {
  open: boolean;
  editingTask: Task | null;
  workstreams: Workstream[];
  defaultWsId: string;
  allowWsChoice: boolean;
  prefillDate: string;
  onClose: () => void;
  onSave: (payload: {
    wsId: string;
    title: string;
    due: string;
    status: TaskStatus;
    notes: string;
  }) => void;
}

export const TaskModal: React.FC<TaskModalProps> = ({
  open,
  editingTask,
  workstreams,
  defaultWsId,
  allowWsChoice,
  prefillDate,
  onClose,
  onSave,
}) => {
  const [wsId, setWsId] = useState(defaultWsId);
  const [title, setTitle] = useState('');
  const [due, setDue] = useState('');
  const [status, setStatus] = useState<TaskStatus>('not-started');
  const [notes, setNotes] = useState('');
  const [err, setErr] = useState('');
  const titleRef = useRef<HTMLInputElement>(null);

  const activeWs = workstreams.filter((w) => !w.archived);

  useEffect(() => {
    if (!open) return;
    setWsId(defaultWsId || activeWs[0]?.id || workstreams[0]?.id || '');
    setTitle(editingTask?.title || '');
    setDue(editingTask ? editingTask.due || '' : prefillDate || '');
    setStatus(editingTask?.status || 'not-started');
    setNotes(editingTask?.notes || '');
    setErr('');
    setTimeout(() => titleRef.current?.focus(), 40);
  }, [open, editingTask, defaultWsId, prefillDate]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = title.trim();
    if (!trimmed) {
      setErr('Please enter a task title.');
      return;
    }
    onSave({
      wsId: wsId || defaultWsId,
      title: trimmed,
      due,
      status,
      notes: notes.trim(),
    });
  };

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      title={editingTask ? 'Edit Task' : 'New Task'}
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[38px] px-4 rounded-lg border border-[var(--border)] text-xs font-medium text-[var(--muted)] hover:bg-[var(--s2)] hover:text-[var(--text)] cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            form="task-modal-form"
            className="min-h-[38px] px-4 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold cursor-pointer"
          >
            Save
          </button>
        </>
      }
    >
      <form id="task-modal-form" onSubmit={handleSubmit} className="flex flex-col gap-3">
        {!editingTask && allowWsChoice && activeWs.length > 1 && (
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-semibold text-[var(--text)]">
              Workstream
            </label>
            <select
              value={wsId}
              onChange={(e) => setWsId(e.target.value)}
              className="w-full h-10 px-3 rounded-lg border border-[var(--border)] bg-[var(--input-bg)] text-[13px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
            >
              {activeWs.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-semibold text-[var(--text)]">
            Task Title
          </label>
          <input
            ref={titleRef}
            type="text"
            value={title}
            onChange={(e) => {
              setTitle(e.target.value);
              if (err) setErr('');
            }}
            placeholder="Describe what needs to be done…"
            className="w-full h-10 px-3 rounded-lg border border-[var(--border)] bg-[var(--input-bg)] text-[13px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
          />
          {err && <span className="text-[11px] text-[var(--crit)]">{err}</span>}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-semibold text-[var(--text)]">
              Due Date{' '}
              <span className="font-normal text-[11px] text-[var(--muted)]">(optional)</span>
            </label>
            <input
              type="date"
              value={due}
              onChange={(e) => setDue(e.target.value)}
              className="w-full h-10 px-3 rounded-lg border border-[var(--border)] bg-[var(--input-bg)] text-[13px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-semibold text-[var(--text)]">Status</label>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as TaskStatus)}
              className="w-full h-10 px-3 rounded-lg border border-[var(--border)] bg-[var(--input-bg)] text-[13px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
            >
              <option value="not-started">Not Started</option>
              <option value="in-progress">In Progress</option>
              <option value="done">Done</option>
            </select>
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-semibold text-[var(--text)]">
            Notes{' '}
            <span className="font-normal text-[11px] text-[var(--muted)]">(optional)</span>
          </label>
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Additional details…"
            rows={3}
            className="w-full p-3 rounded-lg border border-[var(--border)] bg-[var(--input-bg)] text-[13px] text-[var(--text)] outline-none focus:border-[var(--accent)] resize-y"
          />
        </div>
      </form>
    </ModalShell>
  );
};
