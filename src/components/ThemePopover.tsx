import React, { useEffect, useRef } from 'react';
import { Monitor, Moon, Sun } from 'lucide-react';
import type { AccentKey, DarkPreset, ThemeConfig, ThemeMode } from '../types/tracker';

interface ThemePopoverProps {
  open: boolean;
  onClose: () => void;
  themeCfg: ThemeConfig;
  onChangeMode: (mode: ThemeMode) => void;
  onChangePreset: (preset: DarkPreset) => void;
  onChangeAccent: (accent: AccentKey) => void;
  anchorRef: React.RefObject<HTMLButtonElement | null>;
}

const DARK_PRESETS: { key: DarkPreset; label: string; dot: string }[] = [
  { key: 'midnight', label: 'Midnight', dot: '#0B0F19' },
  { key: 'obsidian', label: 'Obsidian OLED', dot: '#050608' },
  { key: 'nordic', label: 'Nordic Dusk', dot: '#212836' },
  { key: 'espresso', label: 'Espresso', dot: '#1C1917' },
];

const ACCENTS: { key: AccentKey; label: string; hex: string }[] = [
  { key: 'indigo', label: 'Indigo', hex: '#6366F1' },
  { key: 'violet', label: 'Violet', hex: '#8B5CF6' },
  { key: 'ocean', label: 'Ocean Blue', hex: '#0EA5E9' },
  { key: 'emerald', label: 'Emerald', hex: '#10B981' },
  { key: 'rose', label: 'Rose', hex: '#F43F5E' },
  { key: 'amber', label: 'Amber', hex: '#F59E0B' },
];

export const ThemePopover: React.FC<ThemePopoverProps> = ({
  open,
  onClose,
  themeCfg,
  onChangeMode,
  onChangePreset,
  onChangeAccent,
  anchorRef,
}) => {
  const popRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handleClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        popRef.current &&
        !popRef.current.contains(target) &&
        anchorRef.current &&
        !anchorRef.current.contains(target)
      ) {
        onClose();
      }
    };
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, [open, onClose, anchorRef]);

  if (!open) return null;

  return (
    <div
      ref={popRef}
      className="fixed top-[calc(3.25rem+env(safe-area-inset-top,0px))] lg:top-14 right-3 sm:right-4 w-[280px] rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3.5 shadow-[var(--sh-lg)] z-[180] flex flex-col gap-3"
    >
      <div>
        <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--light)] mb-1.5">
          Appearance Mode
        </div>
        <div className="grid grid-cols-3 gap-1.5">
          {(
            [
              { mode: 'light', label: 'Light', Icon: Sun },
              { mode: 'dark', label: 'Dark', Icon: Moon },
              { mode: 'system', label: 'Auto', Icon: Monitor },
            ] as const
          ).map(({ mode, label, Icon }) => {
            const active = themeCfg.mode === mode;
            return (
              <button
                key={mode}
                type="button"
                onClick={() => onChangeMode(mode)}
                className={`min-h-[38px] px-2 py-1.5 rounded-lg border text-[11.5px] font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                  active
                    ? 'bg-[var(--a-dim)] border-[var(--accent)] text-[var(--accent)] font-semibold'
                    : 'bg-[var(--s2)] border-[var(--border)] text-[var(--muted)] hover:text-[var(--text)]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {label}
              </button>
            );
          })}
        </div>
      </div>

      <div>
        <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--light)] mb-1.5">
          Dark Mode Aesthetic
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          {DARK_PRESETS.map((p) => {
            const active = themeCfg.darkPreset === p.key;
            return (
              <button
                key={p.key}
                type="button"
                onClick={() => onChangePreset(p.key)}
                className={`min-h-[36px] px-2.5 py-1.5 rounded-lg border text-[11.5px] font-medium flex items-center gap-2 transition-colors cursor-pointer ${
                  active
                    ? 'bg-[var(--a-dim)] border-[var(--accent)] text-[var(--accent)] font-semibold'
                    : 'bg-[var(--s2)] border-[var(--border)] text-[var(--text)] hover:border-[var(--bh)]'
                }`}
              >
                <span
                  className="w-3.5 h-3.5 rounded-full border border-white/20 shrink-0"
                  style={{ background: p.dot }}
                />
                <span className="truncate">{p.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div>
        <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--light)] mb-1.5">
          Dashboard Accent Colour
        </div>
        <div className="flex items-center gap-2.5">
          {ACCENTS.map((a) => {
            const active = themeCfg.accent === a.key;
            return (
              <button
                key={a.key}
                type="button"
                title={a.label}
                onClick={() => onChangeAccent(a.key)}
                className={`w-6 h-6 rounded-full cursor-pointer transition-transform border-2 ${
                  active
                    ? 'border-[var(--text)] scale-110'
                    : 'border-transparent hover:scale-110'
                }`}
                style={{ background: a.hex }}
              />
            );
          })}
        </div>
      </div>
    </div>
  );
};
