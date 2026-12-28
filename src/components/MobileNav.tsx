import React from 'react';
import { Calendar as CalendarIcon, ListChecks, Receipt, Sparkles } from 'lucide-react';
import type { MobileTab } from '../types/tracker';

interface MobileNavProps {
  activeTab: MobileTab;
  onChangeTab: (tab: MobileTab) => void;
}

export const MobileNav: React.FC<MobileNavProps> = ({ activeTab, onChangeTab }) => {
  const tabs: { key: MobileTab; label: string; Icon: React.FC<{ className?: string }> }[] = [
    { key: 'tasks', label: 'Tasks', Icon: ListChecks },
    { key: 'calendar', label: 'Calendar', Icon: CalendarIcon },
    { key: 'expense', label: 'Expense', Icon: Receipt },
    { key: 'assistant', label: 'AI', Icon: Sparkles },
  ];

  return (
    <nav
      aria-label="Mobile Navigation"
      className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-[var(--surface)]/95 backdrop-blur-md border-t border-[var(--border)] pb-safe"
    >
      <div className="grid grid-cols-4 h-[56px]">
        {tabs.map(({ key, label, Icon }) => {
          const active = activeTab === key;
          return (
            <button
              key={key}
              type="button"
              onClick={() => onChangeTab(key)}
              className={`relative flex flex-col items-center justify-center gap-0.5 min-h-[44px] cursor-pointer transition-colors ${
                active ? 'text-[var(--accent)]' : 'text-[var(--muted)]'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span className={`text-[10px] tracking-tight ${active ? 'font-bold' : 'font-medium'}`}>
                {label}
              </span>
              {active && (
                <span className="absolute top-0 left-1/2 -translate-x-1/2 w-10 h-0.5 rounded-full bg-[var(--accent)]" />
              )}
            </button>
          );
        })}
      </div>
    </nav>
  );
};
