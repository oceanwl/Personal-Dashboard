import React from 'react';
import { Calendar as CalendarIcon, ListChecks, Receipt, Sparkles } from 'lucide-react';
import type { MobileTab } from '../types/tracker';

interface MobileNavProps {
  activeTab: MobileTab;
  onChangeTab: (tab: MobileTab) => void;
}

export const MobileNav: React.FC<MobileNavProps> = ({ activeTab, onChangeTab }) => {
  const tabs: { key: MobileTab; label: string; Icon: React.FC<{ className?: string }> }[] = [
    { key: 'expense', label: 'Expense', Icon: Receipt },
    { key: 'tasks', label: 'Tasks', Icon: ListChecks },
    { key: 'calendar', label: 'Calendar', Icon: CalendarIcon },
    { key: 'assistant', label: 'AI Assistant', Icon: Sparkles },
  ];

  const activeIndex = Math.max(0, tabs.findIndex((t) => t.key === activeTab));

  return (
    <nav
      aria-label="Mobile Navigation"
      className="lg:hidden shrink-0 relative z-40 w-full bg-[var(--surface)] border-t-[1.5px] border-[var(--bh)] shadow-[0_-6px_18px_rgba(0,0,0,0.18)] px-5 pb-nav-safe overscroll-none touch-none"
    >
      <div className="relative grid grid-cols-4 h-[56px]">
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-0 left-0 w-1/4 h-0.5 flex justify-center transition-transform duration-[520ms] ease-[cubic-bezier(0.25,0.85,0.35,1)] motion-reduce:transition-none"
          style={{ transform: `translate3d(${activeIndex * 100}%, 0, 0)` }}
        >
          <span className="w-10 h-full rounded-full bg-[var(--accent)]" />
        </span>
        {tabs.map(({ key, label, Icon }) => {
          const active = activeTab === key;
          return (
            <button
              key={key}
              type="button"
              onClick={() => onChangeTab(key)}
              className={`relative flex flex-col items-center justify-center gap-1 pt-1.5 pb-1 min-h-[48px] cursor-pointer transition-colors duration-200 ${
                active ? 'text-[var(--accent)]' : 'text-[var(--muted)]'
              }`}
            >
              <Icon
                className={`w-5 h-5 transition-transform duration-200 motion-reduce:transition-none ${
                  active ? 'scale-105' : 'scale-100'
                }`}
              />
              <span className={`text-[10.5px] leading-[1.15] tracking-tight whitespace-nowrap ${active ? 'font-bold' : 'font-medium'}`}>
                {label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};
