import React from 'react';
import { Bell, Check, FileText, Flag } from 'lucide-react';
import type { AccentKey, CalendarAgendaItem, CalMetaEntry, MeetingBrief } from '../types/tracker';
import { resolveCalStyle } from '../utils/colors';

interface AgendaItemCardProps {
  item: CalendarAgendaItem;
  calMeta: Record<string, CalMetaEntry>;
  distinctSources: string[];
  accent: AccentKey;
  effectiveDark: boolean;
  meetingBriefs: Record<string, MeetingBrief>;
  isPrepOpen: boolean;
  onSelectWs: (wsId: string) => void;
  onJumpToTask: (wsId: string, taskId: string) => void;
  onSelectCalDate: (dateStr: string) => void;
  onOpenPrep: (item: CalendarAgendaItem) => void;
}

export const AgendaItemCard: React.FC<AgendaItemCardProps> = ({
  item,
  calMeta,
  distinctSources,
  accent,
  effectiveDark,
  meetingBriefs,
  isPrepOpen,
  onSelectWs,
  onJumpToTask,
  onSelectCalDate,
  onOpenPrep,
}) => {
  const st = resolveCalStyle(item.calKey, calMeta, distinctSources, accent, effectiveDark);
  const hasBrief = !!(meetingBriefs[item.prepKey]?.text || '').trim();

  const handleRowClick = () => {
    if (item.kind === 'ws' && item.wsId) onSelectWs(item.wsId);
    else if ((item.kind === 'task' || item.kind === 'rem') && item.wsId && item.taskId) {
      onJumpToTask(item.wsId, item.taskId);
    } else {
      onSelectCalDate(item.dateStr);
    }
  };

  const subtitleText = item.time
    ? item.time + (item.location ? ` · ${item.location}` : '')
    : item.kind === 'ics'
      ? `All day${item.location ? ` · ${item.location}` : ''}`
      : item.sub;

  return (
    <div
      onClick={handleRowClick}
      style={{ borderLeftColor: st.hex }}
      className={`flex items-start gap-2 px-2.5 py-2 rounded-lg bg-[var(--s2)] hover:bg-[var(--s3)] border-l-[3px] text-xs cursor-pointer transition-colors ${
        isPrepOpen ? 'outline-2 outline-[var(--accent)] bg-[var(--a-dim)]' : ''
      }`}
    >
      <div className="flex-1 min-w-0">
        <div className="font-semibold text-[var(--text)] leading-snug break-words flex items-start gap-1.5">
          {item.done && <Check className="w-3.5 h-3.5 text-[var(--done)] shrink-0 mt-0.5" />}
          {item.kind === 'ws' && <Flag className="w-3 h-3 shrink-0 mt-0.5 opacity-80" />}
          {item.kind === 'rem' && <Bell className="w-3 h-3 shrink-0 mt-0.5 opacity-80" />}
          <span>{item.title}</span>
        </div>
        <div className="text-[10.5px] text-[var(--muted)] mt-1 flex items-center gap-1.5 flex-wrap">
          <span
            className="text-[9.5px] font-semibold px-1.5 py-0.5 rounded leading-none"
            style={{ background: st.bg, color: st.hex }}
          >
            {item.calLabel}
          </span>
          <span className="truncate max-w-[200px] sm:max-w-none">{subtitleText}</span>
        </div>
      </div>

      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onOpenPrep(item);
        }}
        title={hasBrief ? 'Edit saved meeting brief' : 'Prepare meeting brief'}
        className={`shrink-0 min-h-[28px] px-2.5 py-1 rounded-md border text-[10.5px] font-semibold flex items-center gap-1 cursor-pointer transition-colors ${
          hasBrief
            ? 'bg-[var(--a-dim)] border-[var(--accent)] text-[var(--accent)]'
            : 'bg-[var(--surface)] border-[var(--border)] text-[var(--text)] hover:border-[var(--accent)] hover:text-[var(--accent)] hover:bg-[var(--a-dim)]'
        }`}
      >
        {hasBrief && <FileText className="w-3 h-3" />}
        {hasBrief ? 'Brief' : 'Prep'}
      </button>
    </div>
  );
};
