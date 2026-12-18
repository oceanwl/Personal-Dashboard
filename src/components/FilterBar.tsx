import React from 'react';
import type { FilterState, PriorityLevel, TaskStatus } from '../types/tracker';

interface FilterBarProps {
  filters: FilterState;
  onChangeFilter: <K extends keyof FilterState>(key: K, value: FilterState[K]) => void;
  onReset: () => void;
}

export const FilterBar: React.FC<FilterBarProps> = ({
  filters,
  onChangeFilter,
  onReset,
}) => {
  if (!filters.barOpen) return null;

  const statuses: { value: 'all' | TaskStatus; label: string }[] = [
    { value: 'all', label: 'All' },
    { value: 'not-started', label: 'Not Started' },
    { value: 'in-progress', label: 'In Progress' },
    { value: 'done', label: 'Done' },
  ];

  return (
    <div className="bg-[var(--surface)] border-b border-[var(--border)] px-3 sm:px-4 py-2 flex items-center gap-2.5 flex-wrap text-xs z-40">
      <div className="flex items-center gap-1 flex-wrap">
        <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--light)] mr-1">
          Status
        </span>
        {statuses.map((st) => {
          const active = filters.status === st.value;
          return (
            <button
              key={st.value}
              type="button"
              onClick={() => onChangeFilter('status', st.value)}
              className={`min-h-[30px] px-2.5 py-1 rounded-md border text-[11px] font-medium cursor-pointer transition-colors ${
                active
                  ? 'bg-[var(--a-dim)] border-[var(--accent)] text-[var(--accent)] font-semibold'
                  : 'bg-[var(--s2)] border-[var(--border)] text-[var(--muted)] hover:border-[var(--bh)] hover:text-[var(--text)]'
              }`}
            >
              {st.label}
            </button>
          );
        })}
      </div>

      <div className="hidden sm:block w-px h-4 bg-[var(--border)]" />

      <div className="flex items-center gap-1.5">
        <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--light)]">
          Priority
        </span>
        <select
          value={filters.priority}
          onChange={(e) => onChangeFilter('priority', e.target.value as 'all' | PriorityLevel)}
          className="h-[30px] border border-[var(--border)] bg-[var(--s2)] text-[var(--text)] px-2 rounded-md text-[11px] outline-none focus:border-[var(--accent)]"
        >
          <option value="all">All Priorities</option>
          <option value="critical">Critical</option>
          <option value="high">High</option>
          <option value="medium">Medium</option>
          <option value="low">Low</option>
        </select>
      </div>

      <div className="flex items-center gap-1.5">
        <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--light)]">
          Due
        </span>
        <select
          value={filters.due}
          onChange={(e) =>
            onChangeFilter(
              'due',
              e.target.value as FilterState['due']
            )
          }
          className="h-[30px] border border-[var(--border)] bg-[var(--s2)] text-[var(--text)] px-2 rounded-md text-[11px] outline-none focus:border-[var(--accent)]"
        >
          <option value="all">Any Date</option>
          <option value="overdue">Overdue</option>
          <option value="today">Due Today</option>
          <option value="week">Next 7 Days</option>
          <option value="rem">Has Reminder</option>
          <option value="nodate">No Due Date</option>
        </select>
      </div>

      <div className="flex items-center gap-1.5">
        <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--light)]">
          Scope
        </span>
        <select
          value={filters.scope}
          onChange={(e) =>
            onChangeFilter('scope', e.target.value as FilterState['scope'])
          }
          className="h-[30px] border border-[var(--border)] bg-[var(--s2)] text-[var(--text)] px-2 rounded-md text-[11px] outline-none focus:border-[var(--accent)]"
        >
          <option value="all">All Workstreams</option>
          <option value="current">Current Workstream Only</option>
        </select>
      </div>

      <button
        type="button"
        onClick={onReset}
        className="ml-auto text-[11px] font-semibold text-[var(--accent)] hover:underline cursor-pointer py-1 px-1.5"
      >
        Reset All
      </button>
    </div>
  );
};
