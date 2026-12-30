import React, { useEffect, useRef, useState } from 'react';
import type { PriorityLevel, Workstream } from '../types/tracker';
import { AppSelect } from './AppSelect';
import { ModalShell } from './ModalShell';

interface WorkstreamModalProps {
  open: boolean;
  editingWs: Workstream | null;
  onClose: () => void;
  onSave: (payload: {
    name: string;
    deadline: string;
    priority: PriorityLevel;
    progOverride: number | null;
    remarks: string;
  }) => void;
}

export const WorkstreamModal: React.FC<WorkstreamModalProps> = ({
  open,
  editingWs,
  onClose,
  onSave,
}) => {
  const [name, setName] = useState('');
  const [deadline, setDeadline] = useState('');
  const [priority, setPriority] = useState<PriorityLevel>('medium');
  const [progOverride, setProgOverride] = useState('');
  const [remarks, setRemarks] = useState('');
  const [err, setErr] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setName(editingWs?.name || '');
    setDeadline(editingWs?.deadline || '');
    setPriority(editingWs?.priority || 'medium');
    setProgOverride(
      editingWs?.progOverride != null ? String(editingWs.progOverride) : ''
    );
    setRemarks(editingWs?.remarks || '');
    setErr('');
    setTimeout(() => inputRef.current?.focus(), 40);
  }, [open, editingWs]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setErr('Please enter a workstream name.');
      return;
    }
    const ovr =
      progOverride.trim() !== ''
        ? Math.min(100, Math.max(0, parseInt(progOverride, 10) || 0))
        : null;
    onSave({
      name: trimmed,
      deadline,
      priority,
      progOverride: ovr,
      remarks: remarks.trim(),
    });
  };

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      title={editingWs ? 'Edit Workstream' : 'New Workstream'}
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
            form="ws-modal-form"
            className="min-h-[38px] px-4 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold cursor-pointer"
          >
            Save
          </button>
        </>
      }
    >
      <form id="ws-modal-form" onSubmit={handleSubmit} className="flex flex-col gap-3">
        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-semibold text-[var(--text)]">
            Workstream Name
          </label>
          <input
            ref={inputRef}
            type="text"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              if (err) setErr('');
            }}
            placeholder="e.g. Product Launch Q4 2026"
            className="w-full h-10 px-3 rounded-lg border border-[var(--border)] bg-[var(--input-bg)] text-[13px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
          />
          {err && <span className="text-[11px] text-[var(--crit)]">{err}</span>}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-semibold text-[var(--text)]">Deadline</label>
            <input
              type="date"
              value={deadline}
              onChange={(e) => setDeadline(e.target.value)}
              className="w-full h-10 px-3 rounded-lg border border-[var(--border)] bg-[var(--input-bg)] text-[13px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold text-[var(--text)]">Priority</span>
            <AppSelect
              ariaLabel="Priority"
              value={priority}
              onChange={(next) => setPriority(next as PriorityLevel)}
              variant="field"
              options={[
                { value: 'critical', label: 'Critical', dotColor: 'var(--crit)' },
                { value: 'high', label: 'High', dotColor: 'var(--high)' },
                { value: 'medium', label: 'Medium', dotColor: 'var(--med)' },
                { value: 'low', label: 'Low', dotColor: 'var(--low)' },
              ]}
            />
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-semibold text-[var(--text)]">
            Progress Override{' '}
            <span className="font-normal text-[11px] text-[var(--muted)]">
              (0–100; blank = auto)
            </span>
          </label>
          <input
            type="number"
            min={0}
            max={100}
            value={progOverride}
            onChange={(e) => setProgOverride(e.target.value)}
            placeholder="Auto"
            className="w-full h-10 px-3 rounded-lg border border-[var(--border)] bg-[var(--input-bg)] text-[13px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-semibold text-[var(--text)]">Remarks</label>
          <textarea
            value={remarks}
            onChange={(e) => setRemarks(e.target.value)}
            placeholder="Blockers, dependencies, context…"
            rows={3}
            className="w-full p-3 rounded-lg border border-[var(--border)] bg-[var(--input-bg)] text-[13px] text-[var(--text)] outline-none focus:border-[var(--accent)] resize-y"
          />
        </div>
      </form>
    </ModalShell>
  );
};
