import React, { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Plus, RefreshCw, Settings } from 'lucide-react';
import type {
  AccentKey,
  CalendarAgendaItem,
  CalMetaEntry,
  DragContext,
  MeetingBrief,
} from '../types/tracker';
import { resolveCalStyle } from '../utils/colors';
import { DAYS_SHORT, fmtD, MONTHS, toDateStr } from '../utils/dates';
import { AgendaItemCard } from './AgendaItemCard';

interface RightSidebarProps {
  visible: boolean;
  calYear: number;
  calMonth: number;
  selectedDate: string;
  calMap: Record<string, CalendarAgendaItem[]>;
  calMeta: Record<string, CalMetaEntry>;
  distinctSources: string[];
  accent: AccentKey;
  effectiveDark: boolean;
  meetingBriefs: Record<string, MeetingBrief>;
  isSyncing: boolean;
  dragCtx: DragContext | null;
  onPrevMonth: () => void;
  onNextMonth: () => void;
  onJumpToday: () => void;
  onSelectDate: (dateStr: string) => void;
  onOpenCalendarTab: () => void;
  onSyncCalendars: () => void;
  onOpenCalSettings: () => void;
  onAddTaskForDate: (dateStr: string) => void;
  onDropTaskOnDate: (dateStr: string) => void;
  onSelectWs: (wsId: string) => void;
  onJumpToTask: (wsId: string, taskId: string) => void;
  onOpenPrep: (item: CalendarAgendaItem) => void;
}

export const RightSidebar: React.FC<RightSidebarProps> = ({
  visible,
  calYear,
  calMonth,
  selectedDate,
  calMap,
  calMeta,
  distinctSources,
  accent,
  effectiveDark,
  meetingBriefs,
  isSyncing,
  dragCtx,
  onPrevMonth,
  onNextMonth,
  onJumpToday,
  onSelectDate,
  onOpenCalendarTab,
  onSyncCalendars,
  onOpenCalSettings,
  onAddTaskForDate,
  onDropTaskOnDate,
  onSelectWs,
  onJumpToTask,
  onOpenPrep,
}) => {
  const [now, setNow] = useState(() => new Date());
  const [dropOverDate, setDropOverDate] = useState<string | null>(null);

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 10000);
    return () => clearInterval(id);
  }, []);

  if (!visible) return null;

  const h = String(now.getHours()).padStart(2, '0');
  const m = String(now.getMinutes()).padStart(2, '0');
  const dayName = [
    'Sunday',
    'Monday',
    'Tuesday',
    'Wednesday',
    'Thursday',
    'Friday',
    'Saturday',
  ][now.getDay()];
  const dateLabel = now.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
  const todayStr = toDateStr(now);

  const firstDay = new Date(calYear, calMonth, 1);
  const daysInMonth = new Date(calYear, calMonth + 1, 0).getDate();
  const startDow = (firstDay.getDay() + 6) % 7;

  const cells: { day: number; dateStr: string; otherMonth: boolean }[] = [];
  for (let i = startDow - 1; i >= 0; i--) {
    const d = new Date(calYear, calMonth, -i);
    cells.push({ day: d.getDate(), dateStr: toDateStr(d), otherMonth: true });
  }
  for (let d = 1; d <= daysInMonth; d++) {
    cells.push({
      day: d,
      dateStr: `${calYear}-${String(calMonth + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
      otherMonth: false,
    });
  }
  const rem = (7 - (cells.length % 7)) % 7;
  for (let i = 1; i <= rem; i++) {
    const d = new Date(calYear, calMonth + 1, i);
    cells.push({ day: d.getDate(), dateStr: toDateStr(d), otherMonth: true });
  }

  const selItems = calMap[selectedDate] || [];

  return (
    <aside className="hidden lg:flex w-[294px] shrink-0 bg-[var(--surface)] border-l border-[var(--border)] flex-col overflow-y-auto overflow-x-hidden">
      {/* Live Clock */}
      <div className="px-4 py-3.5 border-b border-[var(--border)] flex items-center justify-between bg-[var(--surface)]">
        <div className="font-mono-num text-[30px] font-bold tracking-tight leading-none text-[var(--text)]">
          {h}:{m}
        </div>
        <div className="text-[11px] text-[var(--muted)] text-right leading-snug">
          <strong className="text-[var(--text)] font-semibold block">{dayName}</strong>
          <span className="font-mono-num text-[11px] text-[var(--light)]">{dateLabel}</span>
        </div>
      </div>

      {/* Mini Calendar */}
      <div className="px-3 pt-2.5 pb-3 border-b border-[var(--border)]">
        <div className="flex items-center justify-between mb-2 gap-1">
          <button
            type="button"
            onClick={onOpenCalendarTab}
            title="Open Full Calendar"
            className="text-[13px] font-bold px-2 py-0.5 rounded-md hover:bg-[var(--s2)] text-[var(--text)] cursor-pointer transition-colors"
          >
            {MONTHS[calMonth]} {calYear}
          </button>
          <div className="flex items-center gap-0.5">
            <button
              type="button"
              onClick={onJumpToday}
              className="px-1.5 h-6 rounded text-[10.5px] font-semibold text-[var(--muted)] hover:bg-[var(--s2)] hover:text-[var(--text)] cursor-pointer"
            >
              Today
            </button>
            <button
              type="button"
              onClick={onPrevMonth}
              aria-label="Previous month"
              className="w-6 h-6 rounded flex items-center justify-center text-[var(--muted)] hover:bg-[var(--s2)] hover:text-[var(--text)] cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onNextMonth}
              aria-label="Next month"
              className="w-6 h-6 rounded flex items-center justify-center text-[var(--muted)] hover:bg-[var(--s2)] hover:text-[var(--text)] cursor-pointer"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-7 gap-0.5">
          {DAYS_SHORT.map((d, i) => (
            <div
              key={i}
              className="text-[9.5px] font-bold text-[var(--light)] text-center py-0.5"
            >
              {d}
            </div>
          ))}
          {cells.map((c) => {
            const items = calMap[c.dateStr] || [];
            const uniqueCals = Array.from(new Set(items.map((it) => it.calKey))).slice(0, 3);
            const isToday = c.dateStr === todayStr;
            const isSelected = c.dateStr === selectedDate;
            const isDrop = dropOverDate === c.dateStr;

            return (
              <div
                key={c.dateStr}
                onClick={() => onSelectDate(c.dateStr)}
                onDoubleClick={() => onAddTaskForDate(c.dateStr)}
                onDragOver={(e) => {
                  if (!dragCtx || dragCtx.type !== 'task') return;
                  e.preventDefault();
                  setDropOverDate(c.dateStr);
                }}
                onDragLeave={() => setDropOverDate(null)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDropOverDate(null);
                  onDropTaskOnDate(c.dateStr);
                }}
                title={`${fmtD(c.dateStr)} (double-click to add task)`}
                className={`h-8 rounded-lg flex flex-col items-center justify-center text-[11.5px] font-mono-num cursor-pointer select-none border-[1.5px] transition-colors ${
                  isSelected
                    ? 'border-[var(--accent)] bg-[var(--accent)] text-white font-bold'
                    : isToday
                      ? 'border-transparent bg-[var(--a-dim)] text-[var(--accent)] font-bold'
                      : c.otherMonth
                        ? 'border-transparent text-[var(--light)] opacity-55 hover:bg-[var(--s2)]'
                        : 'border-transparent hover:bg-[var(--s2)]'
                } ${isDrop ? 'outline-2 outline-dashed outline-[var(--accent)] bg-[var(--a-dim)]' : ''}`}
              >
                <span className="leading-none">{c.day}</span>
                <div className="flex gap-0.5 mt-0.5 h-1 items-center">
                  {uniqueCals.map((ck) => {
                    const hex = resolveCalStyle(
                      ck,
                      calMeta,
                      distinctSources,
                      accent,
                      effectiveDark
                    ).hex;
                    return (
                      <span
                        key={ck}
                        className="w-1 h-1 rounded-full"
                        style={{ background: isSelected ? '#ffffff' : hex }}
                      />
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>

        <div className="grid grid-cols-2 gap-2 mt-2.5">
          <button
            type="button"
            disabled={isSyncing}
            onClick={onSyncCalendars}
            className="h-8 rounded-lg border border-[var(--accent)] bg-[var(--a-dim)] text-[var(--accent)] hover:bg-[var(--accent)] hover:text-white disabled:opacity-65 text-[11.5px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-all shadow-xs"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
            {isSyncing ? 'Syncing…' : 'Sync'}
          </button>
          <button
            type="button"
            onClick={onOpenCalSettings}
            className="h-8 rounded-lg border border-[var(--border)] bg-[var(--s2)] text-[var(--muted)] hover:bg-[var(--s3)] hover:text-[var(--text)] text-[11.5px] font-medium flex items-center justify-center gap-1.5 cursor-pointer transition-all shadow-xs"
          >
            <Settings className="w-3.5 h-3.5" />
            Settings
          </button>
        </div>
      </div>

      {/* Selected Date Agenda */}
      <div className="p-3 flex flex-col gap-2 flex-1">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--light)] font-mono-num">
            {selectedDate === todayStr ? 'Selected · Today' : `Selected · ${fmtD(selectedDate)}`}
          </span>
          <button
            type="button"
            onClick={() => onAddTaskForDate(selectedDate)}
            className="px-2 py-1 rounded-md border border-[var(--border)] text-[10.5px] font-medium text-[var(--muted)] hover:bg-[var(--s2)] hover:text-[var(--text)] flex items-center gap-0.5 cursor-pointer"
          >
            <Plus className="w-3 h-3" />
            Task
          </button>
        </div>

        {selItems.length === 0 ? (
          <div className="text-xs text-[var(--light)] italic py-1">
            Nothing on {fmtD(selectedDate)}.
          </div>
        ) : (
          <div className="flex flex-col gap-1.5">
            {selItems.map((it) => (
              <AgendaItemCard
                key={it.prepKey}
                item={it}
                calMeta={calMeta}
                distinctSources={distinctSources}
                accent={accent}
                effectiveDark={effectiveDark}
                meetingBriefs={meetingBriefs}
                isPrepOpen={false}
                onSelectWs={onSelectWs}
                onJumpToTask={onJumpToTask}
                onSelectCalDate={onSelectDate}
                onOpenPrep={onOpenPrep}
              />
            ))}
          </div>
        )}
      </div>
    </aside>
  );
};
