import React, { useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  FileText,
  Plus,
  RefreshCw,
  Settings,
} from 'lucide-react';
import type {
  AccentKey,
  CalendarAgendaItem,
  CalMetaEntry,
  DragContext,
  MeetingBrief,
} from '../types/tracker';
import { resolveCalStyle, TRACKER_CAL_KEY } from '../utils/colors';
import { DAYS_SHORT, DAYS_WEEK, fmtD, MONTHS, toDateStr } from '../utils/dates';
import { AgendaItemCard } from './AgendaItemCard';
import { MeetingBriefEditor } from './MeetingBriefEditor';

interface CalendarTabProps {
  calYear: number;
  calMonth: number;
  selectedDate: string;
  calMap: Record<string, CalendarAgendaItem[]>;
  calMeta: Record<string, CalMetaEntry>;
  distinctSources: string[];
  accent: AccentKey;
  effectiveDark: boolean;
  meetingBriefs: Record<string, MeetingBrief>;
  activePrepEvent: CalendarAgendaItem | null;
  isSyncing: boolean;
  dragCtx: DragContext | null;
  onPrevMonth: () => void;
  onNextMonth: () => void;
  onJumpToday: () => void;
  onSelectDate: (dateStr: string) => void;
  onToggleCalEnabled: (calKey: string) => void;
  onSyncCalendars: () => void;
  onOpenCalSettings: () => void;
  onAddTaskForDate: (dateStr: string) => void;
  onDropTaskOnDate: (dateStr: string) => void;
  onTaskDragStart: (e: React.DragEvent, wsId: string, taskId: string) => void;
  onDragEnd: () => void;
  onSelectWs: (wsId: string) => void;
  onJumpToTask: (wsId: string, taskId: string) => void;
  onOpenPrep: (item: CalendarAgendaItem) => void;
  onChangeBriefText: (text: string) => void;
  onCopyBrief: () => void;
  onDeleteBrief: () => void;
  onCloseBrief: () => void;
}

export const CalendarTab: React.FC<CalendarTabProps> = ({
  calYear,
  calMonth,
  selectedDate,
  calMap,
  calMeta,
  distinctSources,
  accent,
  effectiveDark,
  meetingBriefs,
  activePrepEvent,
  isSyncing,
  dragCtx,
  onPrevMonth,
  onNextMonth,
  onJumpToday,
  onSelectDate,
  onToggleCalEnabled,
  onSyncCalendars,
  onOpenCalSettings,
  onAddTaskForDate,
  onDropTaskOnDate,
  onTaskDragStart,
  onDragEnd,
  onSelectWs,
  onJumpToTask,
  onOpenPrep,
  onChangeBriefText,
  onCopyBrief,
  onDeleteBrief,
  onCloseBrief,
}) => {
  const [dropOverDate, setDropOverDate] = useState<string | null>(null);

  const firstDay = new Date(calYear, calMonth, 1);
  const daysInMonth = new Date(calYear, calMonth + 1, 0).getDate();
  const todayStr = toDateStr(new Date());
  const startDow = (firstDay.getDay() + 6) % 7;

  const cells: { day: number; dateStr: string; other: boolean }[] = [];
  for (let i = startDow - 1; i >= 0; i--) {
    const d = new Date(calYear, calMonth, -i);
    cells.push({ day: d.getDate(), dateStr: toDateStr(d), other: true });
  }
  for (let d = 1; d <= daysInMonth; d++) {
    cells.push({
      day: d,
      dateStr: `${calYear}-${String(calMonth + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
      other: false,
    });
  }
  const rem = (7 - (cells.length % 7)) % 7;
  for (let i = 1; i <= rem; i++) {
    const d = new Date(calYear, calMonth + 1, i);
    cells.push({ day: d.getDate(), dateStr: toDateStr(d), other: true });
  }

  const allCals = [
    { key: TRACKER_CAL_KEY, label: 'Task' },
    ...distinctSources.map((s) => ({ key: s, label: s })),
  ];

  const selItems = calMap[selectedDate] || [];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_356px] gap-4 items-start">
      {/* Month Card */}
      <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl shadow-[var(--sh)] overflow-hidden">
        {/* Mobile Header (md:hidden) */}
        <div className="md:hidden">
          <div className="px-3 py-2.5 border-b border-[var(--border)] flex items-center justify-between gap-1.5">
            <div className="flex items-center gap-1 min-w-0 flex-1">
              <button
                type="button"
                onClick={onPrevMonth}
                aria-label="Previous month"
                className="w-8 h-8 rounded-lg border border-[var(--border)] flex items-center justify-center text-[var(--muted)] hover:bg-[var(--s2)] hover:text-[var(--text)] cursor-pointer shrink-0"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="font-display text-sm font-bold text-center flex-1 min-w-0 truncate px-1">
                {MONTHS[calMonth]} {calYear}
              </span>
              <button
                type="button"
                onClick={onNextMonth}
                aria-label="Next month"
                className="w-8 h-8 rounded-lg border border-[var(--border)] flex items-center justify-center text-[var(--muted)] hover:bg-[var(--s2)] hover:text-[var(--text)] cursor-pointer shrink-0"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={onJumpToday}
                className="px-2.5 h-8 rounded-lg border border-[var(--border)] text-xs font-medium text-[var(--muted)] hover:bg-[var(--s2)] hover:text-[var(--text)] cursor-pointer"
              >
                Today
              </button>
              <button
                type="button"
                onClick={onOpenCalSettings}
                title="Calendar settings"
                aria-label="Calendar settings"
                className="w-8 h-8 rounded-lg border border-[var(--border)] text-[var(--muted)] hover:bg-[var(--s2)] hover:text-[var(--text)] flex items-center justify-center cursor-pointer transition-colors"
              >
                <Settings className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="px-3 py-2.5 border-b border-[var(--border)] bg-[var(--s2)] flex items-stretch gap-3">
            {/* Left Stack: Sync above matching Task */}
            <div className="shrink-0 flex flex-col justify-center gap-1.5">
              <button
                type="button"
                disabled={isSyncing}
                onClick={onSyncCalendars}
                className="h-7 px-2.5 rounded-lg border border-[var(--accent)] bg-[var(--a-dim)] text-[var(--accent)] hover:bg-[var(--accent)] hover:text-white disabled:opacity-65 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                <span>{isSyncing ? 'Syncing…' : 'Sync'}</span>
              </button>
              <button
                type="button"
                onClick={() => onAddTaskForDate(selectedDate)}
                className="h-7 px-2.5 rounded-lg border border-[var(--accent)] bg-[var(--a-dim)] text-[var(--accent)] hover:bg-[var(--accent)] hover:text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Task</span>
              </button>
            </div>

            {/* Vertical Divider */}
            <div className="w-px self-stretch bg-[var(--border)] shrink-0" aria-hidden="true" />

            {/* Right: Neatly arranged Calendar Legends */}
            <div className="flex-1 min-w-0 grid grid-cols-2 gap-1.5 content-center">
              {allCals.map((c) => {
                const st = resolveCalStyle(
                  c.key,
                  calMeta,
                  distinctSources,
                  accent,
                  effectiveDark
                );
                return (
                  <button
                    key={c.key}
                    type="button"
                    onClick={() => onToggleCalEnabled(c.key)}
                    className={`h-7 px-2 rounded-lg text-[11px] font-semibold border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] flex items-center gap-1.5 min-w-0 cursor-pointer transition-opacity ${
                      st.enabled ? '' : 'opacity-40 line-through'
                    }`}
                  >
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ background: st.hex }}
                    />
                    <span className="truncate">{c.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Desktop Header & Legend Bar (hidden md:block) */}
        <div className="hidden md:block">
          <div className="px-4 py-3 border-b border-[var(--border)] flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onPrevMonth}
                aria-label="Previous month"
                className="w-8 h-8 rounded-lg border border-[var(--border)] flex items-center justify-center text-[var(--muted)] hover:bg-[var(--s2)] hover:text-[var(--text)] cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="font-display text-[15.5px] font-bold min-w-[148px] text-center">
                {MONTHS[calMonth]} {calYear}
              </span>
              <button
                type="button"
                onClick={onNextMonth}
                aria-label="Next month"
                className="w-8 h-8 rounded-lg border border-[var(--border)] flex items-center justify-center text-[var(--muted)] hover:bg-[var(--s2)] hover:text-[var(--text)] cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={onJumpToday}
                className="px-2.5 h-8 rounded-lg border border-[var(--border)] text-xs font-medium text-[var(--muted)] hover:bg-[var(--s2)] hover:text-[var(--text)] cursor-pointer"
              >
                Today
              </button>
            </div>

            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                disabled={isSyncing}
                onClick={onSyncCalendars}
                className="h-8 px-2.5 rounded-lg border border-[var(--accent)] bg-[var(--a-dim)] text-[var(--accent)] hover:bg-[var(--accent)] hover:text-white disabled:opacity-65 text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                <span>{isSyncing ? 'Syncing…' : 'Sync'}</span>
              </button>
              <button
                type="button"
                onClick={onOpenCalSettings}
                className="h-8 px-2.5 rounded-lg border border-[var(--border)] text-[var(--muted)] hover:bg-[var(--s2)] hover:text-[var(--text)] text-xs font-medium flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                <Settings className="w-3.5 h-3.5" />
                <span>Settings</span>
              </button>
              <button
                type="button"
                onClick={() => onAddTaskForDate(selectedDate)}
                className="h-8 px-2.5 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-medium flex items-center gap-1 cursor-pointer transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Task</span>
              </button>
            </div>
          </div>

          {/* Calendar Source Toggles */}
          <div className="px-4 py-2 border-b border-[var(--border)] bg-[var(--s2)] flex items-center gap-2 flex-wrap">
            <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--light)] mr-0.5">
              Calendars:
            </span>
            {allCals.map((c) => {
              const st = resolveCalStyle(
                c.key,
                calMeta,
                distinctSources,
                accent,
                effectiveDark
              );
              return (
                <button
                  key={c.key}
                  type="button"
                  onClick={() => onToggleCalEnabled(c.key)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] cursor-pointer transition-opacity ${
                    st.enabled ? '' : 'opacity-40 line-through'
                  }`}
                >
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ background: st.hex }}
                  />
                  <span>{c.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Desktop Month Grid (>= md) */}
        <div className="hidden md:grid grid-cols-7 border-l border-t border-[var(--border)]">
          {DAYS_WEEK.map((d) => (
            <div
              key={d}
              className="py-2 text-[10.5px] font-bold text-[var(--muted)] text-center bg-[var(--s2)] border-r border-b border-[var(--border)]"
            >
              {d}
            </div>
          ))}
          {cells.map((c) => {
            const items = calMap[c.dateStr] || [];
            const isToday = c.dateStr === todayStr;
            const isSel = c.dateStr === selectedDate;
            const isDrop = dropOverDate === c.dateStr;

            return (
              <div
                key={c.dateStr}
                onClick={() => onSelectDate(c.dateStr)}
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
                className={`group min-h-[104px] p-1.5 border-r border-b border-[var(--border)] flex flex-col gap-0.5 cursor-pointer relative ${
                  c.other ? 'bg-[var(--bg)] opacity-55' : 'hover:bg-[var(--s2)]'
                } ${isSel ? 'shadow-[inset_0_0_0_2px_var(--accent)]' : ''} ${
                  isDrop
                    ? 'bg-[var(--a-dim)] shadow-[inset_0_0_0_2px_var(--accent)]'
                    : ''
                }`}
              >
                <div className="flex items-center justify-between mb-0.5">
                  <span
                    className={`font-mono-num text-[11.5px] font-semibold w-5.5 h-5.5 flex items-center justify-center rounded-full ${
                      isToday
                        ? 'bg-[var(--accent)] text-white font-bold'
                        : 'text-[var(--muted)]'
                    }`}
                  >
                    {c.day}
                  </span>
                  <button
                    type="button"
                    title={`Add task due ${fmtD(c.dateStr)}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onAddTaskForDate(c.dateStr);
                    }}
                    className="opacity-0 group-hover:opacity-100 w-5 h-5 rounded bg-[var(--s3)] hover:bg-[var(--accent)] hover:text-white text-[var(--text)] flex items-center justify-center cursor-pointer transition-opacity"
                  >
                    <Plus className="w-3 h-3" />
                  </button>
                </div>

                {items.slice(0, 3).map((it) => {
                  const st = resolveCalStyle(
                    it.calKey,
                    calMeta,
                    distinctSources,
                    accent,
                    effectiveDark
                  );
                  const hasBrief = !!(meetingBriefs[it.prepKey]?.text || '').trim();
                  return (
                    <div
                      key={it.prepKey}
                      draggable={it.kind === 'task'}
                      onDragStart={(e) => {
                        if (it.kind === 'task' && it.wsId && it.taskId) {
                          e.stopPropagation();
                          onTaskDragStart(e, it.wsId, it.taskId);
                        }
                      }}
                      onDragEnd={onDragEnd}
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectDate(c.dateStr);
                      }}
                      onDoubleClick={(e) => {
                        e.stopPropagation();
                        onOpenPrep(it);
                      }}
                      title={`${it.calLabel}: ${it.title} (double-click to Prep)`}
                      style={{
                        background: st.bg,
                        color: st.hex,
                        borderLeftColor: st.hex,
                      }}
                      className={`text-[10.5px] px-1.5 py-0.5 rounded border-l-[3px] font-semibold truncate cursor-pointer flex items-center gap-1 ${
                        it.done ? 'opacity-55 line-through' : ''
                      }`}
                    >
                      {hasBrief && <FileText className="w-2.5 h-2.5 shrink-0" />}
                      <span className="truncate">
                        {it.startTime ? `${it.startTime} ` : ''}
                        {it.title}
                      </span>
                    </div>
                  );
                })}
                {items.length > 3 && (
                  <div className="text-[10px] font-semibold text-[var(--muted)] pl-1 font-mono-num">
                    +{items.length - 3} more
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Mobile Compact Month Grid (< md) */}
        <div className="grid md:hidden grid-cols-7 gap-1 p-2.5">
          {DAYS_SHORT.map((d, i) => (
            <div
              key={i}
              className="text-[10px] font-bold text-[var(--light)] text-center py-1"
            >
              {d}
            </div>
          ))}
          {cells.map((c) => {
            const items = calMap[c.dateStr] || [];
            const uniqueCals = Array.from(new Set(items.map((it) => it.calKey))).slice(0, 3);
            const isToday = c.dateStr === todayStr;
            const isSel = c.dateStr === selectedDate;
            return (
              <button
                key={c.dateStr}
                type="button"
                onClick={() => onSelectDate(c.dateStr)}
                className={`min-h-[44px] rounded-xl flex flex-col items-center justify-center font-mono-num text-xs cursor-pointer transition-colors ${
                  isSel
                    ? 'bg-[var(--accent)] text-white font-bold'
                    : isToday
                      ? 'bg-[var(--a-dim)] text-[var(--accent)] font-bold'
                      : c.other
                        ? 'text-[var(--light)] opacity-50'
                        : 'text-[var(--text)] hover:bg-[var(--s2)]'
                }`}
              >
                <span>{c.day}</span>
                <div className="flex gap-0.5 mt-1 h-1.5 items-center">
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
                        className="w-1.5 h-1.5 rounded-full"
                        style={{ background: isSel ? '#ffffff' : hex }}
                      />
                    );
                  })}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Agenda & Meeting Brief Column */}
      <aside className="bg-[var(--surface)] border border-[var(--border)] rounded-xl shadow-[var(--sh)] flex flex-col lg:max-h-[calc(100vh-96px)] overflow-hidden lg:sticky lg:top-0">
        <div className="p-3 bg-[var(--s2)] border-b border-[var(--border)] flex flex-col gap-2 overflow-y-auto flex-1">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10.5px] font-bold uppercase tracking-wider text-[var(--light)] font-mono-num">
              Selected · {fmtD(selectedDate)}
            </span>
            <button
              type="button"
              onClick={() => onAddTaskForDate(selectedDate)}
              className="px-2.5 py-1 rounded-md border border-[var(--border)] bg-[var(--surface)] text-[11px] font-medium text-[var(--muted)] hover:text-[var(--text)] flex items-center gap-1 cursor-pointer"
            >
              <Plus className="w-3 h-3" />
              Add Task
            </button>
          </div>

          {selItems.length === 0 ? (
            <div className="text-xs text-[var(--light)] italic py-1">
              No events on {fmtD(selectedDate)}.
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
                  isPrepOpen={activePrepEvent?.prepKey === it.prepKey}
                  onSelectWs={onSelectWs}
                  onJumpToTask={onJumpToTask}
                  onSelectCalDate={onSelectDate}
                  onOpenPrep={onOpenPrep}
                />
              ))}
            </div>
          )}
        </div>

        <div className="p-3 overflow-y-auto">
          {activePrepEvent ? (
            <MeetingBriefEditor
              activePrepEvent={activePrepEvent}
              brief={meetingBriefs[activePrepEvent.prepKey]}
              onChangeText={onChangeBriefText}
              onCopy={onCopyBrief}
              onDelete={onDeleteBrief}
              onClose={onCloseBrief}
              autoFocus
            />
          ) : (
            <div className="text-xs text-[var(--light)] italic py-2 text-center">
              Tap <strong className="text-[var(--text)] not-italic">Prep</strong> on any event above to draft your pre-meeting brief.
            </div>
          )}
        </div>
      </aside>
    </div>
  );
};
