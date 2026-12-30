import React from 'react';
import type { FilterState, PriorityLevel, TaskStatus } from '../types/tracker';
import { AppSelect } from './AppSelect';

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
        <AppSelect
          ariaLabel="Filter by priority"
          value={filters.priority}
          onChange={(next) => onChangeFilter('priority', next as 'all' | PriorityLevel)}
          variant="compact"
          menuMinWidth={156}
          options={[
            { value: 'all', label: 'All Priorities' },
            { value: 'critical', label: 'Critical', dotColor: 'var(--crit)' },
            { value: 'high', label: 'High', dotColor: 'var(--high)' },
            { value: 'medium', label: 'Medium', dotColor: 'var(--med)' },
            { value: 'low', label: 'Low', dotColor: 'var(--low)' },
          ]}
        />
      </div>

      <div className="flex items-center gap-1.5">
        <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--light)]">
          Due
        </span>
        <AppSelect
          ariaLabel="Filter by due date"
          value={filters.due}
          onChange={(next) => onChangeFilter('due', next as FilterState['due'])}
          variant="compact"
          menuMinWidth={156}
          options={[
            { value: 'all', label: 'Any Date' },
            { value: 'overdue', label: 'Overdue' },
            { value: 'today', label: 'Due Today' },
            { value: 'week', label: 'Next 7 Days' },
            { value: 'rem', label: 'Has Reminder' },
            { value: 'nodate', label: 'No Due Date' },
          ]}
        />
      </div>

      <div className="flex items-center gap-1.5">
        <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--light)]">
          Scope
        </span>
        <AppSelect
          ariaLabel="Filter by scope"
          value={filters.scope}
          onChange={(next) => onChangeFilter('scope', next as FilterState['scope'])}
          variant="compact"
          menuMinWidth={196}
          options={[
            { value: 'all', label: 'All Workstreams' },
            { value: 'current', label: 'Current Workstream Only' },
          ]}
        />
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
