import React, { useEffect } from 'react';
import { X } from 'lucide-react';

interface ModalShellProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  maxWidthClass?: string;
  footer?: React.ReactNode;
  children: React.ReactNode;
}

export const ModalShell: React.FC<ModalShellProps> = ({
  open,
  onClose,
  title,
  subtitle,
  maxWidthClass = 'sm:max-w-[540px]',
  footer,
  children,
}) => {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 bg-[var(--overlay-bg)] backdrop-blur-[3px] z-[200] flex items-end sm:items-center justify-center sm:p-5"
    >
      <div
        role="dialog"
        aria-modal="true"
        className={`w-full ${maxWidthClass} bg-[var(--surface)] border border-[var(--border)] rounded-t-2xl sm:rounded-2xl shadow-[var(--sh-lg)] max-h-[92dvh] flex flex-col overflow-hidden`}
      >
        <div className="sm:hidden w-10 h-1 bg-[var(--border)] rounded-full mx-auto mt-2.5 shrink-0" />

        <div className="px-5 pt-4 sm:pt-5 pb-3 flex items-start justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2 className="font-display text-[15.5px] font-bold text-[var(--text)] leading-snug">
              {title}
            </h2>
            {subtitle && (
              <p className="text-[11.5px] text-[var(--muted)] mt-0.5 leading-snug">
                {subtitle}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="w-8 h-8 rounded-lg flex items-center justify-center text-[var(--muted)] hover:bg-[var(--s2)] hover:text-[var(--text)] cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 py-1 overflow-y-auto flex-1 flex flex-col gap-3.5">
          {children}
        </div>

        {footer && (
          <div className="px-5 py-4 pb-safe flex items-center justify-end gap-2 shrink-0 border-t border-[var(--border)] mt-3">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
};
