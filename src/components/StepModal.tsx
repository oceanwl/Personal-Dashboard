import React, { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import type { Step, StepColor } from '../types/tracker';
import { STEP_COLORS } from '../utils/colors';
import { ModalShell } from './ModalShell';

interface StepModalProps {
  open: boolean;
  editingStep: Step | null;
  onClose: () => void;
  onSave: (payload: {
    title: string;
    notes: string;
    color: StepColor;
    reminder: boolean;
    reminderDate: string | null;
  }) => void;
}

export const StepModal: React.FC<StepModalProps> = ({
  open,
  editingStep,
  onClose,
  onSave,
}) => {
  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [color, setColor] = useState<StepColor>(null);
  const [reminder, setReminder] = useState(false);
  const [reminderDate, setReminderDate] = useState('');
  const [err, setErr] = useState('');
  const titleRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setTitle(editingStep?.title || '');
    setNotes(editingStep?.notes || '');
    setColor(editingStep?.color ?? null);
    setReminder(!!editingStep?.reminder);
    setReminderDate(editingStep?.reminderDate || '');
    setErr('');
    setTimeout(() => titleRef.current?.focus(), 40);
  }, [open, editingStep]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = title.trim();
    if (!trimmed) {
      setErr('Please enter a step title.');
      return;
    }
    onSave({
      title: trimmed,
      notes: notes.trim(),
      color,
      reminder,
      reminderDate: reminder ? reminderDate || null : null,
    });
  };

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      title={editingStep ? 'Edit Step' : 'Add Step'}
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
            form="step-modal-form"
            className="min-h-[38px] px-4 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold cursor-pointer"
          >
            Save
          </button>
        </>
      }
    >
      <form id="step-modal-form" onSubmit={handleSubmit} className="flex flex-col gap-3">
        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-semibold text-[var(--text)]">
            Step Title
          </label>
          <input
            ref={titleRef}
            type="text"
            value={title}
            onChange={(e) => {
              setTitle(e.target.value);
              if (err) setErr('');
            }}
            placeholder="What needs to be done?"
            className="w-full h-10 px-3 rounded-lg border border-[var(--border)] bg-[var(--input-bg)] text-[13px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
          />
          {err && <span className="text-[11px] text-[var(--crit)]">{err}</span>}
        </div>

        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-semibold text-[var(--text)]">
            Notes{' '}
            <span className="font-normal text-[11px] text-[var(--muted)]">(optional)</span>
          </label>
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Details, owner, expected output…"
            rows={3}
            className="w-full p-3 rounded-lg border border-[var(--border)] bg-[var(--input-bg)] text-[13px] text-[var(--text)] outline-none focus:border-[var(--accent)] resize-y"
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-semibold text-[var(--text)]">
            Colour Label{' '}
            <span className="font-normal text-[11px] text-[var(--muted)]">
              (group related steps)
            </span>
          </label>
          <div className="flex items-center gap-2 flex-wrap py-1">
            <button
              type="button"
              onClick={() => setColor(null)}
              title="No colour"
              className={`w-6 h-6 rounded-full border-2 border-dashed flex items-center justify-center text-[var(--light)] cursor-pointer transition-transform hover:scale-110 ${
                color === null ? 'border-[var(--text)] scale-110' : 'border-[var(--border)]'
              }`}
            >
              <X className="w-3 h-3" />
            </button>
            {(Object.entries(STEP_COLORS) as [Exclude<StepColor, null>, string][]).map(
              ([k, hex]) => (
                <button
                  key={k}
                  type="button"
                  title={k}
                  onClick={() => setColor(k)}
                  style={{ background: hex }}
                  className={`w-6 h-6 rounded-full border-2 cursor-pointer transition-transform hover:scale-110 ${
                    color === k ? 'border-[var(--text)] scale-110' : 'border-transparent'
                  }`}
                />
              )
            )}
          </div>
        </div>

        <div className="h-px bg-[var(--border)]" />

        <div className="flex flex-col gap-2">
          <label className="text-xs font-semibold text-[var(--text)]">Reminder</label>
          <label className="inline-flex items-center gap-2.5 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={reminder}
              onChange={(e) => {
                setReminder(e.target.checked);
                if (!e.target.checked) setReminderDate('');
              }}
              className="sr-only peer"
            />
            <span className="w-9 h-5 rounded-full bg-[var(--border)] peer-checked:bg-[var(--accent)] relative transition-colors after:content-[''] after:absolute after:top-0.5 after:left-0.5 after:w-4 after:h-4 after:rounded-full after:bg-white after:shadow after:transition-transform peer-checked:after:translate-x-4" />
            <span className="text-[13px] text-[var(--muted)]">Add to reminder list</span>
          </label>
          {reminder && (
            <input
              type="date"
              value={reminderDate}
              onChange={(e) => setReminderDate(e.target.value)}
              className="w-full h-10 px-3 rounded-lg border border-[var(--border)] bg-[var(--input-bg)] text-[13px] text-[var(--text)] outline-none focus:border-[var(--accent)] mt-1"
            />
          )}
        </div>
      </form>
    </ModalShell>
  );
};
