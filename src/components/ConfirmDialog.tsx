import React from 'react';
import { ModalShell } from './ModalShell';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  destructive?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  open,
  title,
  message,
  confirmLabel = 'Confirm',
  destructive = true,
  onConfirm,
  onCancel,
}) => {
  return (
    <ModalShell
      open={open}
      onClose={onCancel}
      title={title}
      maxWidthClass="sm:max-w-[420px]"
      footer={
        <>
          <button
            type="button"
            onClick={onCancel}
            className="min-h-[38px] px-4 rounded-lg border border-[var(--border)] text-xs font-medium text-[var(--muted)] hover:bg-[var(--s2)] hover:text-[var(--text)] cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={`min-h-[38px] px-4 rounded-lg text-white text-xs font-semibold cursor-pointer ${
              destructive
                ? 'bg-[var(--crit)] hover:opacity-90'
                : 'bg-[var(--accent)] hover:bg-[var(--accent-hover)]'
            }`}
          >
            {confirmLabel}
          </button>
        </>
      }
    >
      <p className="text-[13px] text-[var(--muted)] leading-relaxed whitespace-pre-line">
        {message}
      </p>
    </ModalShell>
  );
};
