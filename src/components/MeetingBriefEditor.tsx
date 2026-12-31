import React, { useEffect, useRef } from 'react';
import { Copy, FileText, Trash2, X } from 'lucide-react';
import type { CalendarAgendaItem, MeetingBrief } from '../types/tracker';
import { fmtD } from '../utils/dates';

interface MeetingBriefEditorProps {
  activePrepEvent: CalendarAgendaItem;
  brief: MeetingBrief | undefined;
  onChangeText: (text: string) => void;
  onCopy: () => void;
  onDelete: () => void;
  onClose: () => void;
  autoFocus?: boolean;
}

export const MeetingBriefEditor: React.FC<MeetingBriefEditorProps> = ({
  activePrepEvent,
  brief,
  onChangeText,
  onCopy,
  onDelete,
  onClose,
  autoFocus = false,
}) => {
  const taRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (autoFocus && taRef.current) {
      const el = taRef.current;
      el.focus({ preventScroll: true });
      const scroller = el.closest('[data-scroll-container="true"], section');
      if (scroller instanceof HTMLElement) {
        const elRect = el.getBoundingClientRect();
        const scrollerRect = scroller.getBoundingClientRect();
        if (elRect.bottom > scrollerRect.bottom) {
          scroller.scrollBy({
            top: elRect.bottom - scrollerRect.bottom + 16,
            behavior: 'smooth',
          });
        } else if (elRect.top < scrollerRect.top) {
          scroller.scrollBy({
            top: elRect.top - scrollerRect.top - 16,
            behavior: 'smooth',
          });
        }
      }
    }
  }, [activePrepEvent.prepKey, autoFocus]);

  const savedTime = brief?.updatedAt
    ? new Date(brief.updatedAt).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      })
    : '';

  return (
    <div className="bg-[var(--s2)] border-[1.5px] border-[var(--accent)] rounded-xl p-3 flex flex-col gap-2">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="text-[11px] font-bold text-[var(--accent)] flex items-center gap-1.5 uppercase tracking-wide">
            <FileText className="w-3.5 h-3.5" />
            Meeting Brief Preparation
          </div>
          <div className="text-[13px] font-semibold text-[var(--text)] mt-0.5 break-words">
            {activePrepEvent.rawTitle || activePrepEvent.title}
          </div>
          <div className="text-[11px] text-[var(--muted)] tabular-nums">
            {fmtD(activePrepEvent.dateStr)}
            {activePrepEvent.time ? ` · ${activePrepEvent.time}` : ''} · {activePrepEvent.calLabel}
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          title="Close brief editor"
          aria-label="Close brief editor"
          className="w-7 h-7 rounded-md flex items-center justify-center text-[var(--muted)] hover:bg-[var(--s3)] hover:text-[var(--text)] cursor-pointer shrink-0"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <textarea
        ref={taRef}
        value={brief?.text ?? ''}
        onChange={(e) => onChangeText(e.target.value)}
        placeholder="Write your pre-meeting brief, agenda notes, talking points…"
        className="w-full min-h-[160px] resize-y border border-[var(--border)] rounded-lg p-2.5 text-xs leading-relaxed bg-[var(--input-bg)] text-[var(--text)] outline-none focus:border-[var(--accent)]"
      />

      <div className="flex items-center justify-between gap-2 flex-wrap">
        <span className="text-[10.5px] text-[var(--done)] font-medium font-mono-num">
          {savedTime ? `Saved ${savedTime}` : 'Ready to edit'}
        </span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onDelete}
            className="min-h-[30px] px-2.5 py-1 rounded-md border border-[var(--border)] text-[11px] font-medium text-[var(--crit)] hover:bg-[var(--tag-crit-bg)] flex items-center gap-1 cursor-pointer"
          >
            <Trash2 className="w-3 h-3" />
            Delete
          </button>
          <button
            type="button"
            onClick={onCopy}
            className="min-h-[30px] px-2.5 py-1 rounded-md bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-[11px] font-medium flex items-center gap-1 cursor-pointer"
          >
            <Copy className="w-3 h-3" />
            Copy Brief
          </button>
        </div>
      </div>
    </div>
  );
};
