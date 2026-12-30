import React, { useEffect, useRef, useState } from 'react';
import { Calendar as CalendarIcon, Plus, RefreshCw, Trash2, Upload } from 'lucide-react';
import type {
  AccentKey,
  CalMetaEntry,
  IcsEvent,
  IcsFeed,
  Workstream,
} from '../types/tracker';
import { getNonAccentPalette, resolveCalStyle, TRACKER_CAL_KEY } from '../utils/colors';
import { PRIORITY_COLOR_VAR } from '../utils/dates';
import { AppSelect } from './AppSelect';
import { ModalShell } from './ModalShell';

interface CalendarSettingsModalProps {
  open: boolean;
  onClose: () => void;
  icsFeeds: IcsFeed[];
  icsEvents: IcsEvent[];
  calMeta: Record<string, CalMetaEntry>;
  workstreams: Workstream[];
  accent: AccentKey;
  effectiveDark: boolean;
  isSyncing: boolean;
  syncStatus: { msg: string; isError: boolean } | null;
  onAddFeedRow: () => void;
  onUpdateFeedRow: (id: string, patch: Partial<IcsFeed>) => void;
  onRemoveFeedRow: (id: string) => void;
  onToggleFeedRow: (id: string) => void;
  onSyncFeeds: () => void;
  onToggleCalEnabled: (calKey: string) => void;
  onSetCalColor: (calKey: string, colorKey: string) => void;
  onRemoveIcsSource: (source: string) => void;
  onClearAllIcs: () => void;
  onUploadIcsFiles: (files: FileList | File[], mode: 'events' | 'tasks', targetWsId: string) => void;
  onExportIcs: (opts: {
    incWs: boolean;
    incTasks: boolean;
    incRems: boolean;
    hideDone: boolean;
  }) => void;
}

export const CalendarSettingsModal: React.FC<CalendarSettingsModalProps> = ({
  open,
  onClose,
  icsFeeds,
  icsEvents,
  calMeta,
  workstreams,
  accent,
  effectiveDark,
  isSyncing,
  syncStatus,
  onAddFeedRow,
  onUpdateFeedRow,
  onRemoveFeedRow,
  onToggleFeedRow,
  onSyncFeeds,
  onToggleCalEnabled,
  onSetCalColor,
  onRemoveIcsSource,
  onClearAllIcs,
  onUploadIcsFiles,
  onExportIcs,
}) => {
  const [impMode, setImpMode] = useState<'events' | 'tasks'>('events');
  const [targetWsId, setTargetWsId] = useState<string>(
    workstreams.find((w) => !w.archived)?.id || '__new__'
  );
  const [dragOver, setDragOver] = useState(false);
  const [exWs, setExWs] = useState(true);
  const [exTasks, setExTasks] = useState(true);
  const [exRems, setExRems] = useState(true);
  const [exHideDone, setExHideDone] = useState(true);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const valid = workstreams.some((w) => !w.archived && w.id === targetWsId);
    if (!valid && targetWsId !== '__new__') {
      setTargetWsId(workstreams.find((w) => !w.archived)?.id || '__new__');
    }
  }, [open, workstreams, targetWsId]);

  const distinctCounts: Record<string, number> = {};
  icsEvents.forEach((e) => {
    const s = e.source || 'Imported Calendar';
    distinctCounts[s] = (distinctCounts[s] || 0) + 1;
  });
  const distinctSources = Object.keys(distinctCounts);
  const allowedPalette = getNonAccentPalette(accent);

  const sources = [
    {
      key: TRACKER_CAL_KEY,
      label: 'Task (Tasks & Deadlines)',
      cnt: null as number | null,
      removable: false,
    },
    ...distinctSources.map((s) => ({
      key: s,
      label: s,
      cnt: distinctCounts[s],
      removable: true,
    })),
  ];

  const activeWs = workstreams.filter((w) => !w.archived);

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      title="Calendar Settings"
      subtitle="Toggle calendar URLs on/off, personalise calendar colours, or upload & export .ics files"
      maxWidthClass="sm:max-w-[580px]"
      footer={
        <button
          type="button"
          onClick={onClose}
          className="min-h-[38px] px-4 rounded-lg border border-[var(--border)] text-xs font-medium text-[var(--muted)] hover:bg-[var(--s2)] hover:text-[var(--text)] cursor-pointer"
        >
          Done
        </button>
      }
    >
      {/* Calendar URLs */}
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-[var(--text)]">
            Calendar URLs{' '}
            <span className="font-normal text-[11px] text-[var(--muted)]">
              (toggle on/off for Sync)
            </span>
          </span>
          <button
            type="button"
            onClick={onAddFeedRow}
            className="px-2.5 py-1 rounded-md border border-[var(--border)] text-[11px] font-medium text-[var(--muted)] hover:bg-[var(--s2)] hover:text-[var(--text)] flex items-center gap-1 cursor-pointer"
          >
            <Plus className="w-3 h-3" />
            Add URL Row
          </button>
        </div>

        <div className="flex flex-col gap-2 max-h-[185px] overflow-y-auto pr-0.5">
          {icsFeeds.map((row) => {
            const on = row.enabled !== false;
            return (
              <div
                key={row.id}
                className={`grid grid-cols-[auto_1fr_auto] sm:grid-cols-[32px_124px_minmax(0,1fr)_28px] gap-1.5 items-center ${
                  on ? '' : 'opacity-50'
                }`}
              >
                <label className="inline-flex items-center cursor-pointer">
                  <input
                    type="checkbox"
                    checked={on}
                    onChange={() => onToggleFeedRow(row.id)}
                    className="sr-only peer"
                  />
                  <span className="w-[30px] h-[17px] rounded-full bg-[var(--border)] peer-checked:bg-[var(--accent)] relative transition-colors after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:w-[13px] after:h-[13px] after:rounded-full after:bg-white after:transition-transform peer-checked:after:translate-x-[13px]" />
                </label>

                <input
                  type="text"
                  value={row.name || row.customName || ''}
                  onChange={(e) =>
                    onUpdateFeedRow(row.id, {
                      name: e.target.value,
                      customName: e.target.value,
                    })
                  }
                  placeholder="Name (optional)"
                  className="h-8 px-2 rounded-lg border border-[var(--border)] bg-[var(--input-bg)] text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
                />

                <input
                  type="text"
                  value={row.url || ''}
                  onChange={(e) => onUpdateFeedRow(row.id, { url: e.target.value })}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') onSyncFeeds();
                  }}
                  placeholder="https:// or webcal:// .ics calendar link…"
                  className="col-span-2 sm:col-span-1 h-8 px-2 rounded-lg border border-[var(--border)] bg-[var(--input-bg)] text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
                />

                <button
                  type="button"
                  onClick={() => onRemoveFeedRow(row.id)}
                  title="Remove row"
                  aria-label="Remove row"
                  className="w-7 h-7 rounded-md flex items-center justify-center text-[var(--muted)] hover:bg-[var(--tag-crit-bg)] hover:text-[var(--crit)] cursor-pointer justify-self-end"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
        </div>

        <div className="flex items-center justify-between gap-2 flex-wrap pt-1">
          <span className="text-[11px] text-[var(--muted)]">
            Fetches enabled .ics links or falls back to manual upload
          </span>
          <button
            type="button"
            disabled={isSyncing}
            onClick={onSyncFeeds}
            className="px-3 py-1.5 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-65 text-white text-[11.5px] font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
            {isSyncing ? 'Syncing…' : 'Sync Enabled'}
          </button>
        </div>

        {syncStatus && (
          <div
            className={`text-[11.5px] px-3 py-2 rounded-lg bg-[var(--s2)] border leading-relaxed ${
              syncStatus.isError
                ? 'border-[var(--tag-crit-bd)] text-[var(--crit)]'
                : 'border-[var(--border)] text-[var(--text)]'
            }`}
          >
            {syncStatus.msg}
          </div>
        )}
      </div>

      <div className="h-px bg-[var(--border)]" />

      {/* Personalise Colours & Visibility */}
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-[var(--text)]">
            Personalise Colours &amp; Visibility
          </span>
          {distinctSources.length > 0 && (
            <button
              type="button"
              onClick={onClearAllIcs}
              className="text-[11px] font-semibold text-[var(--crit)] hover:underline cursor-pointer"
            >
              Clear Imported
            </button>
          )}
        </div>

        <div className="flex flex-col gap-1.5 max-h-[190px] overflow-y-auto">
          {sources.map((src) => {
            const st = resolveCalStyle(
              src.key,
              calMeta,
              distinctSources,
              accent,
              effectiveDark
            );
            return (
              <div
                key={src.key}
                className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg bg-[var(--s2)] border border-[var(--border)] text-xs ${
                  st.enabled ? '' : 'opacity-55'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <label className="inline-flex items-center cursor-pointer shrink-0">
                    <input
                      type="checkbox"
                      checked={st.enabled}
                      onChange={() => onToggleCalEnabled(src.key)}
                      className="sr-only peer"
                    />
                    <span className="w-[30px] h-[17px] rounded-full bg-[var(--border)] peer-checked:bg-[var(--accent)] relative transition-colors after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:w-[13px] after:h-[13px] after:rounded-full after:bg-white after:transition-transform peer-checked:after:translate-x-[13px]" />
                  </label>
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ background: st.hex }}
                  />
                  <span className="font-semibold truncate">{src.label}</span>
                  {src.cnt !== null && (
                    <span className="text-[10.5px] font-mono-num text-[var(--muted)] shrink-0">
                      ({src.cnt})
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  {allowedPalette.map((p) => {
                    const swHex = effectiveDark ? p.dark : p.light;
                    return (
                      <button
                        key={p.key}
                        type="button"
                        title={p.key}
                        onClick={() => onSetCalColor(src.key, p.key)}
                        style={{ background: swHex }}
                        className={`w-3.5 h-3.5 rounded-full border-2 cursor-pointer ${
                          st.key === p.key ? 'border-[var(--text)]' : 'border-transparent'
                        }`}
                      />
                    );
                  })}
                </div>

                {src.removable && (
                  <button
                    type="button"
                    onClick={() => onRemoveIcsSource(src.key)}
                    title="Remove calendar"
                    aria-label="Remove calendar"
                    className="w-6 h-6 rounded flex items-center justify-center text-[var(--muted)] hover:bg-[var(--tag-crit-bg)] hover:text-[var(--crit)] cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <div className="h-px bg-[var(--border)]" />

      {/* Upload .ics / .zip */}
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <span className="text-xs font-semibold text-[var(--text)]">
            Upload .ics / .zip Calendar File(s)
          </span>
          <AppSelect
            ariaLabel="Import mode"
            value={impMode}
            onChange={(next) => setImpMode(next as 'events' | 'tasks')}
            variant="compact"
            align="right"
            menuMinWidth={176}
            options={[
              { value: 'events', label: 'Display as Calendar' },
              { value: 'tasks', label: 'Import as Tasks' },
            ]}
          />
        </div>

        {impMode === 'tasks' && (
          <AppSelect
            ariaLabel="Target workstream"
            value={targetWsId}
            onChange={setTargetWsId}
            variant="field-sm"
            options={[
              ...activeWs.map((w) => ({
                value: w.id,
                label: w.name,
                dotColor: PRIORITY_COLOR_VAR[w.priority] || 'var(--accent)',
              })),
              {
                value: '__new__',
                label: '+ Create "Imported Calendar" Workstream',
                group: 'New',
              },
            ]}
          />
        )}

        <div
          onClick={() => fileInputRef.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            if (e.dataTransfer.files?.length) {
              onUploadIcsFiles(e.dataTransfer.files, impMode, targetWsId);
            }
          }}
          className={`border-2 border-dashed rounded-xl p-4 text-center cursor-pointer transition-colors ${
            dragOver
              ? 'border-[var(--accent)] bg-[var(--a-dim)]'
              : 'border-[var(--border)] bg-[var(--s2)] hover:border-[var(--accent)] hover:bg-[var(--a-dim)]'
          }`}
        >
          <Upload className="w-5 h-5 mx-auto mb-1 text-[var(--accent)]" />
          <div className="text-xs font-semibold text-[var(--text)]">
            Click to choose or drop downloaded .ics / .zip file(s)
          </div>
          <div className="text-[11px] text-[var(--muted)] mt-0.5">
            Supports multiple .ics files &amp; Google Calendar .zip bundles
          </div>
          <input
            ref={fileInputRef}
            type="file"
            accept=".ics,.zip,text/calendar,application/zip"
            multiple
            className="hidden"
            onChange={(e) => {
              if (e.target.files?.length) {
                onUploadIcsFiles(e.target.files, impMode, targetWsId);
                e.target.value = '';
              }
            }}
          />
        </div>
      </div>

      <div className="h-px bg-[var(--border)]" />

      {/* Export Tracker to .ics */}
      <div className="flex flex-col gap-2">
        <span className="text-xs font-semibold text-[var(--text)]">
          Export Tracker to .ics
        </span>
        <div className="grid grid-cols-2 gap-2">
          {(
            [
              { label: 'Workstreams', val: exWs, set: setExWs },
              { label: 'Task Due Dates', val: exTasks, set: setExTasks },
              { label: 'Reminders', val: exRems, set: setExRems },
              { label: 'Hide Done', val: exHideDone, set: setExHideDone },
            ] as const
          ).map((item) => (
            <label key={item.label} className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={item.val}
                onChange={(e) => item.set(e.target.checked)}
                className="sr-only peer"
              />
              <span className="w-9 h-5 rounded-full bg-[var(--border)] peer-checked:bg-[var(--accent)] relative transition-colors after:content-[''] after:absolute after:top-0.5 after:left-0.5 after:w-4 after:h-4 after:rounded-full after:bg-white after:transition-transform peer-checked:after:translate-x-4 shrink-0" />
              <span className="text-xs text-[var(--muted)]">{item.label}</span>
            </label>
          ))}
        </div>
        <button
          type="button"
          onClick={() =>
            onExportIcs({
              incWs: exWs,
              incTasks: exTasks,
              incRems: exRems,
              hideDone: exHideDone,
            })
          }
          className="w-full h-9 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer mt-1"
        >
          <CalendarIcon className="w-3.5 h-3.5" />
          Download .ics Calendar File
        </button>
      </div>
    </ModalShell>
  );
};
