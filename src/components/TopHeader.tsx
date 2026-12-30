import React, { useEffect, useRef, useState } from 'react';
import {
  Calendar as CalendarIcon,
  Cloud,
  CloudUpload,
  Download,
  ListChecks,
  Loader2,
  LogOut,
  MoreVertical,
  Palette,
  Receipt,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Undo2,
  Upload,
  X,
} from 'lucide-react';
import type {
  AccentKey,
  AppTab,
  DarkPreset,
  FilterState,
  ThemeConfig,
  ThemeMode,
} from '../types/tracker';
import { ThemePopover } from './ThemePopover';
import { PWAInstallButton } from './PWAInstallButton';

interface TopHeaderProps {
  appTab: AppTab;
  onSetAppTab: (tab: AppTab) => void;
  filters: FilterState;
  onChangeFilter: <K extends keyof FilterState>(key: K, value: FilterState[K]) => void;
  onClearSearch: () => void;
  onToggleFilterBar: () => void;
  themeCfg: ThemeConfig;
  canUndo: boolean;
  onUndo: () => void;
  onChangeThemeMode: (mode: ThemeMode) => void;
  onChangeDarkPreset: (preset: DarkPreset) => void;
  onChangeAccent: (accent: AccentKey) => void;
  onExportJson: () => void;
  onExportSupabase?: () => void;
  exportingSupabase?: boolean;
  onImportJson: () => void;
  onResetDefaultData: () => void;
  searchInputRef: React.RefObject<HTMLInputElement | null>;
  userEmail?: string | null;
  onSignOut?: () => void;
}

export const TopHeader: React.FC<TopHeaderProps> = ({
  appTab,
  onSetAppTab,
  filters,
  onChangeFilter,
  onClearSearch,
  onToggleFilterBar,
  themeCfg,
  canUndo,
  onUndo,
  onChangeThemeMode,
  onChangeDarkPreset,
  onChangeAccent,
  onExportJson,
  onExportSupabase,
  exportingSupabase = false,
  onImportJson,
  onResetDefaultData,
  searchInputRef,
  userEmail,
  onSignOut,
}) => {
  const [themeOpen, setThemeOpen] = useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [dataMenuOpen, setDataMenuOpen] = useState(false);
  const themeBtnRef = useRef<HTMLButtonElement>(null);
  const dataMenuRef = useRef<HTMLDivElement>(null);

  const hasActiveFilter =
    filters.status !== 'all' || filters.priority !== 'all' || filters.due !== 'all';

  useEffect(() => {
    if (!dataMenuOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (dataMenuRef.current && !dataMenuRef.current.contains(e.target as Node)) {
        setDataMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [dataMenuOpen]);

  return (
    <header className="bg-[var(--surface)] border-b border-[var(--border)] pt-safe sticky top-0 z-50 shrink-0">
      <div className="mt-[3mm] px-3 lg:px-4 h-12 lg:h-[54px] flex items-center justify-between gap-2 lg:gap-3">
      {/* Left: Brand + Desktop Tabs */}
      {!mobileSearchOpen && (() => {
        const activeMeta =
          appTab === 'expense'
            ? { label: 'Expense', Icon: Receipt }
            : appTab === 'calendar'
              ? { label: 'Calendar', Icon: CalendarIcon }
              : appTab === 'assistant'
                ? { label: 'AI Assistant', Icon: Sparkles }
                : { label: 'Tasks', Icon: ListChecks };
        const ActiveTabIcon = activeMeta.Icon;
        return (
        <div className="flex items-center gap-2 min-w-0 flex-1 lg:flex-none lg:shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <div
              className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0 text-white"
              style={{
                background: 'var(--accent)',
                boxShadow: '0 2px 8px var(--a-ring)',
              }}
            >
              <ActiveTabIcon className="w-3.5 h-3.5" />
            </div>
            <span className="font-display text-[15px] font-bold tracking-tight truncate">
              {activeMeta.label}
            </span>
          </div>

          <div className="hidden lg:inline-flex bg-[var(--s2)] border border-[var(--border)] rounded-lg p-[3px] gap-0.5 ml-2">
            <button
              type="button"
              onClick={() => onSetAppTab('expense')}
              className={`px-3 py-1 rounded-md text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-all whitespace-nowrap ${
                appTab === 'expense'
                  ? 'bg-[var(--surface)] text-[var(--accent)] shadow-[var(--sh)]'
                  : 'text-[var(--muted)] hover:text-[var(--text)]'
              }`}
            >
              <Receipt className="w-3.5 h-3.5" />
              Expense
            </button>
            <button
              type="button"
              onClick={() => onSetAppTab('tracker')}
              className={`px-3 py-1 rounded-md text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-all whitespace-nowrap ${
                appTab === 'tracker'
                  ? 'bg-[var(--surface)] text-[var(--accent)] shadow-[var(--sh)]'
                  : 'text-[var(--muted)] hover:text-[var(--text)]'
              }`}
            >
              <ListChecks className="w-3.5 h-3.5" />
              Task
            </button>
            <button
              type="button"
              onClick={() => onSetAppTab('calendar')}
              className={`px-3 py-1 rounded-md text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-all whitespace-nowrap ${
                appTab === 'calendar'
                  ? 'bg-[var(--surface)] text-[var(--accent)] shadow-[var(--sh)]'
                  : 'text-[var(--muted)] hover:text-[var(--text)]'
              }`}
            >
              <CalendarIcon className="w-3.5 h-3.5" />
              Calendar
            </button>
            <button
              type="button"
              onClick={() => onSetAppTab('assistant')}
              className={`px-3 py-1 rounded-md text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-all whitespace-nowrap ${
                appTab === 'assistant'
                  ? 'bg-[var(--surface)] text-[var(--accent)] shadow-[var(--sh)]'
                  : 'text-[var(--muted)] hover:text-[var(--text)]'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              AI Assistant
            </button>
          </div>
        </div>
        );
      })()}

      {/* Center: Global Search (Always visible on desktop, expandable on mobile) */}
      <div
        className={`${
          mobileSearchOpen ? 'flex flex-1' : 'hidden lg:flex flex-1 max-w-[440px]'
        } relative items-center`}
      >
        <Search className="w-3.5 h-3.5 text-[var(--light)] absolute left-3 pointer-events-none" />
        <input
          ref={searchInputRef}
          type="text"
          value={filters.query}
          onChange={(e) => onChangeFilter('query', e.target.value)}
          placeholder="Search tasks, steps, workstreams, events…"
          className="w-full h-9 lg:h-8 bg-[var(--s2)] border border-[var(--border)] rounded-lg pl-8 pr-20 text-[13px] lg:text-[12.5px] text-[var(--text)] placeholder:text-[var(--light)] outline-none focus:bg-[var(--input-bg)] focus:border-[var(--accent)] transition-all"
        />
        <div className="absolute right-1.5 flex items-center gap-1">
          {filters.query ? (
            <button
              type="button"
              onClick={onClearSearch}
              title="Clear search"
              className="w-6 h-6 rounded-full bg-[var(--s3)] text-[var(--muted)] hover:text-[var(--text)] flex items-center justify-center cursor-pointer"
            >
              <X className="w-3 h-3" />
            </button>
          ) : (
            <span className="hidden lg:inline-block text-[10px] font-mono-num text-[var(--light)] border border-[var(--border)] bg-[var(--surface)] rounded px-1.5 py-0.5 pointer-events-none">
              /
            </span>
          )}
          <button
            type="button"
            onClick={onToggleFilterBar}
            title="Toggle filters"
            className={`relative w-7 h-7 rounded-md flex items-center justify-center cursor-pointer transition-colors ${
              filters.barOpen
                ? 'bg-[var(--a-dim)] text-[var(--accent)]'
                : 'text-[var(--muted)] hover:bg-[var(--s3)] hover:text-[var(--text)]'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            {hasActiveFilter && (
              <span className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-[var(--accent)]" />
            )}
          </button>
          {mobileSearchOpen && (
            <button
              type="button"
              onClick={() => setMobileSearchOpen(false)}
              className="lg:hidden px-2 h-7 text-xs font-medium text-[var(--muted)]"
            >
              Done
            </button>
          )}
        </div>
      </div>

      {/* Right: Actions */}
      <div className="flex items-center gap-1.5 shrink-0">
        <PWAInstallButton />
        {!mobileSearchOpen && (
          <button
            type="button"
            onClick={() => {
              setMobileSearchOpen(true);
              setTimeout(() => searchInputRef.current?.focus(), 40);
            }}
            aria-label="Search"
            className="lg:hidden min-w-[36px] min-h-[40px] rounded-lg flex items-center justify-center text-[var(--muted)] hover:bg-[var(--s2)] hover:text-[var(--text)] relative"
          >
            <Search className="w-4 h-4" />
            {(filters.query || hasActiveFilter) && (
              <span className="absolute top-2 right-2 w-2 h-2 rounded-full bg-[var(--accent)]" />
            )}
          </button>
        )}

        <button
          type="button"
          onClick={onUndo}
          disabled={!canUndo}
          title={canUndo ? 'Undo last change (Ctrl/Cmd+Z)' : 'Nothing to undo'}
          aria-label="Undo last change"
          className="min-w-[36px] min-h-[40px] lg:min-w-[32px] lg:min-h-[32px] lg:w-8 lg:h-8 rounded-lg flex items-center justify-center text-[var(--muted)] hover:bg-[var(--s2)] hover:text-[var(--text)] disabled:opacity-35 disabled:pointer-events-none cursor-pointer transition-colors"
        >
          <Undo2 className="w-4 h-4" />
        </button>

        <button
          ref={themeBtnRef}
          type="button"
          onClick={() => setThemeOpen((o) => !o)}
          title="Customise Theme & Accent"
          aria-label="Customise Theme & Accent"
          className={`min-w-[36px] min-h-[40px] lg:min-w-[32px] lg:min-h-[32px] lg:w-8 lg:h-8 rounded-lg flex items-center justify-center cursor-pointer transition-colors ${
            themeOpen
              ? 'bg-[var(--a-dim)] text-[var(--accent)]'
              : 'text-[var(--muted)] hover:bg-[var(--s2)] hover:text-[var(--text)]'
          }`}
        >
          <Palette className="w-4 h-4" />
        </button>

        {/* Overflow menu for workspace reset */}
        <div className="relative" ref={dataMenuRef}>
          <button
            type="button"
            onClick={() => setDataMenuOpen((o) => !o)}
            title="Workspace options"
            aria-label="Workspace options"
            className="min-w-[36px] min-h-[40px] lg:min-w-[32px] lg:min-h-[32px] lg:w-8 lg:h-8 rounded-lg flex items-center justify-center text-[var(--muted)] hover:bg-[var(--s2)] hover:text-[var(--text)] cursor-pointer transition-colors"
          >
            <MoreVertical className="w-4 h-4" />
          </button>

          {dataMenuOpen && (
            <div className="absolute right-0 mt-1.5 w-60 rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-[var(--sh-lg)] py-1.5 z-[180]">
              {userEmail && (
                <>
                  <div className="px-3.5 py-2 flex items-center gap-2 text-[11.5px] text-[var(--muted)]">
                    <Cloud className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
                    <span className="truncate" title={userEmail}>
                      {userEmail}
                    </span>
                  </div>
                  <div className="my-1 border-t border-[var(--border)]" />
                </>
              )}
              <button
                type="button"
                onClick={() => {
                  setDataMenuOpen(false);
                  onExportJson();
                }}
                className="w-full px-3.5 py-2.5 text-left text-xs font-medium text-[var(--text)] hover:bg-[var(--s2)] flex items-center gap-2.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-[var(--muted)]" />
                Export JSON Backup
              </button>
              {onExportSupabase && (
                <button
                  type="button"
                  disabled={exportingSupabase}
                  onClick={() => {
                    setDataMenuOpen(false);
                    onExportSupabase();
                  }}
                  className="w-full px-3.5 py-2.5 text-left text-xs font-medium text-[var(--text)] hover:bg-[var(--s2)] flex items-center gap-2.5 cursor-pointer disabled:opacity-60 disabled:cursor-wait"
                >
                  {exportingSupabase ? (
                    <Loader2 className="w-3.5 h-3.5 text-[var(--accent)] animate-spin" />
                  ) : (
                    <CloudUpload className="w-3.5 h-3.5 text-[var(--accent)]" />
                  )}
                  {exportingSupabase ? 'Exporting to Supabase…' : 'Export to Supabase'}
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setDataMenuOpen(false);
                  onImportJson();
                }}
                className="w-full px-3.5 py-2.5 text-left text-xs font-medium text-[var(--text)] hover:bg-[var(--s2)] flex items-center gap-2.5 cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5 text-[var(--muted)]" />
                Import JSON Backup
              </button>
              <div className="my-1 border-t border-[var(--border)]" />
              <button
                type="button"
                onClick={() => {
                  setDataMenuOpen(false);
                  onResetDefaultData();
                }}
                className="w-full px-3.5 py-2.5 text-left text-xs font-medium text-[var(--crit)] hover:bg-[var(--tag-crit-bg)] flex items-center gap-2.5 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Restore Initial Snapshot
              </button>
              {onSignOut && (
                <>
                  <div className="my-1 border-t border-[var(--border)]" />
                  <button
                    type="button"
                    onClick={() => {
                      setDataMenuOpen(false);
                      onSignOut();
                    }}
                    className="w-full px-3.5 py-2.5 text-left text-xs font-medium text-[var(--muted)] hover:bg-[var(--s2)] hover:text-[var(--text)] flex items-center gap-2.5 cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    Sign Out
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      </div>

      <ThemePopover
        open={themeOpen}
        onClose={() => setThemeOpen(false)}
        themeCfg={themeCfg}
        onChangeMode={onChangeThemeMode}
        onChangePreset={onChangeDarkPreset}
        onChangeAccent={onChangeAccent}
        anchorRef={themeBtnRef}
      />
      </div>
    </header>
  );
};
