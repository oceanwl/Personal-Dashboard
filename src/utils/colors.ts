import type { AccentKey, CalMetaEntry, StepColor, ThemeConfig } from '../types/tracker';

export const TRACKER_CAL_KEY = '__tracker__';

export const STEP_COLORS: Record<Exclude<StepColor, null>, string> = {
  red: '#EF4444',
  orange: '#F97316',
  amber: '#F59E0B',
  lime: '#84CC16',
  green: '#22C55E',
  teal: '#14B8A6',
  blue: '#3B82F6',
  violet: '#8B5CF6',
  pink: '#EC4899',
};

export interface CalPaletteOption {
  key: string;
  light: string;
  dark: string;
  conflicts: AccentKey[];
}

export const CAL_PALETTE: CalPaletteOption[] = [
  { key: 'coral', light: '#EA580C', dark: '#FB923C', conflicts: ['amber'] },
  { key: 'teal', light: '#0D9488', dark: '#2DD4BF', conflicts: ['emerald'] },
  { key: 'magenta', light: '#DB2777', dark: '#F472B6', conflicts: ['rose'] },
  { key: 'cyan', light: '#0284C7', dark: '#38BDF8', conflicts: ['ocean'] },
  { key: 'lime', light: '#65A30D', dark: '#A3E635', conflicts: ['emerald'] },
  { key: 'plum', light: '#9333EA', dark: '#C084FC', conflicts: ['violet', 'indigo'] },
  { key: 'gold', light: '#CA8A04', dark: '#FACC15', conflicts: ['amber'] },
  { key: 'crimson', light: '#DC2626', dark: '#F87171', conflicts: ['rose'] },
  { key: 'cobalt', light: '#2563EB', dark: '#60A5FA', conflicts: ['indigo', 'ocean'] },
];

export function getNonAccentPalette(accent: AccentKey): CalPaletteOption[] {
  return CAL_PALETTE.filter((p) => !p.conflicts.includes(accent));
}

export function hexAlpha(hex: string, alpha: number): string {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function isEffectiveDark(themeCfg: ThemeConfig): boolean {
  if (themeCfg.mode === 'dark') return true;
  if (themeCfg.mode === 'light') return false;
  return typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches;
}

export function applyThemeToDom(themeCfg: ThemeConfig): boolean {
  const dark = isEffectiveDark(themeCfg);
  const root = document.documentElement;
  const preset = themeCfg.darkPreset || 'nordic';
  root.setAttribute('data-theme', dark ? 'dark' : 'light');
  root.setAttribute('data-dark-preset', preset);
  root.setAttribute('data-accent', themeCfg.accent || 'emerald');

  if (typeof document !== 'undefined') {
    const themeColor = !dark
      ? '#FFFFFF'
      : preset === 'obsidian'
        ? '#0E1015'
        : preset === 'nordic'
          ? '#212836'
          : preset === 'espresso'
            ? '#1C1917'
            : '#131A29';
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', themeColor);
  }
  return dark;
}

export function pickCalMetaDefaults(
  existingMeta: Record<string, CalMetaEntry>,
  calKey: string,
  accent: AccentKey
): CalMetaEntry {
  if (existingMeta[calKey]) return existingMeta[calKey];
  const allowed = getNonAccentPalette(accent);
  const used = new Set(Object.values(existingMeta).map((m) => m.colorKey));
  const pick =
    allowed.find((p) => !used.has(p.key)) ||
    allowed[Object.keys(existingMeta).length % allowed.length];
  return { colorKey: pick.key, enabled: true };
}

export function resolveCalStyle(
  calKey: string,
  calMeta: Record<string, CalMetaEntry>,
  distinctSources: string[],
  accent: AccentKey,
  dark: boolean
): { hex: string; bg: string; key: string; enabled: boolean } {
  const meta = calMeta[calKey];
  const allowed = getNonAccentPalette(accent);
  let entry = meta ? allowed.find((p) => p.key === meta.colorKey) : undefined;
  if (!entry) {
    const allKeys = [TRACKER_CAL_KEY, ...distinctSources];
    const idx = Math.max(0, allKeys.indexOf(calKey));
    entry = allowed[idx % allowed.length];
  }
  const hex = dark ? entry.dark : entry.light;
  return {
    hex,
    bg: hexAlpha(hex, dark ? 0.17 : 0.12),
    key: entry.key,
    enabled: meta ? meta.enabled !== false : true,
  };
}
