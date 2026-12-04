export const SETTINGS_STORAGE_KEY = 'boredroom_settings_v2';

export type ThemeMode = 'light' | 'dark';
export type DensityMode = 'calm' | 'compact';
export type AccentPalette = 'ocean' | 'slate' | 'sage' | 'amber' | 'rose';
export type HumorDial = 'full' | 'zen';

export interface AccentOption {
  id: AccentPalette;
  label: string;
  swatch: string;
  swatchDark: string;
}

export const ACCENT_OPTIONS: readonly AccentOption[] = [
  { id: 'ocean', label: 'Ocean', swatch: '#0071E3', swatchDark: '#3B8BF7' },
  { id: 'slate', label: 'Slate', swatch: '#52525B', swatchDark: '#A1A1AA' },
  { id: 'sage', label: 'Sage', swatch: '#1D9A6C', swatchDark: '#34D399' },
  { id: 'amber', label: 'Amber', swatch: '#D97706', swatchDark: '#F59E0B' },
  { id: 'rose', label: 'Rose', swatch: '#D93025', swatchDark: '#FB7185' },
] as const;

export interface UserSettings {
  theme: ThemeMode;
  density: DensityMode;
  accent: AccentPalette;
  humor: HumorDial;
  userName: string;
  userTitle: string;
  userEmail: string;
  autosaveEnabled: boolean;
  timeFormat: '12h' | '24h';
  weekStart: 'mon' | 'sun';
}

export const DEFAULT_SETTINGS: UserSettings = {
  theme: 'light',
  density: 'calm',
  accent: 'ocean',
  humor: 'full',
  userName: 'You',
  userTitle: 'Principal Synergy Architect',
  userEmail: 'you@local.workspace',
  autosaveEnabled: true,
  timeFormat: '12h',
  weekStart: 'mon',
};

const VALID_THEMES = new Set<ThemeMode>(['light', 'dark']);
const VALID_DENSITIES = new Set<DensityMode>(['calm', 'compact']);
const VALID_ACCENTS = new Set<AccentPalette>(['ocean', 'slate', 'sage', 'amber', 'rose']);
const VALID_HUMOR = new Set<HumorDial>(['full', 'zen']);

export function normalizeSettings(input: Partial<UserSettings> | null | undefined): UserSettings {
  const s = input ?? {};
  // Gracefully map legacy v1 humor value 'subtle' -> 'zen'
  const rawHumor = (s as { humor?: string }).humor;
  const humor: HumorDial =
    rawHumor === 'subtle'
      ? 'zen'
      : VALID_HUMOR.has(s.humor as HumorDial)
        ? (s.humor as HumorDial)
        : DEFAULT_SETTINGS.humor;

  return {
    theme: VALID_THEMES.has(s.theme as ThemeMode) ? (s.theme as ThemeMode) : DEFAULT_SETTINGS.theme,
    density: VALID_DENSITIES.has(s.density as DensityMode)
      ? (s.density as DensityMode)
      : DEFAULT_SETTINGS.density,
    accent: VALID_ACCENTS.has(s.accent as AccentPalette)
      ? (s.accent as AccentPalette)
      : DEFAULT_SETTINGS.accent,
    humor,
    userName: typeof s.userName === 'string' && s.userName.trim() ? s.userName : DEFAULT_SETTINGS.userName,
    userTitle: typeof s.userTitle === 'string' ? s.userTitle : DEFAULT_SETTINGS.userTitle,
    userEmail:
      typeof s.userEmail === 'string' && s.userEmail.trim() ? s.userEmail : DEFAULT_SETTINGS.userEmail,
    autosaveEnabled:
      typeof s.autosaveEnabled === 'boolean' ? s.autosaveEnabled : DEFAULT_SETTINGS.autosaveEnabled,
    timeFormat: s.timeFormat === '24h' ? '24h' : '12h',
    weekStart: s.weekStart === 'sun' ? 'sun' : 'mon',
  };
}

export function loadSettings(): UserSettings {
  if (typeof window === 'undefined') return { ...DEFAULT_SETTINGS };
  try {
    const raw = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    return normalizeSettings(JSON.parse(raw) as Partial<UserSettings>);
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings: UserSettings): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Storage quota or private mode fallback; in-memory settings remain active.
  }
}

export function applySettingsToDom(settings: UserSettings): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.setAttribute('data-theme', settings.theme);
  root.setAttribute('data-accent', settings.accent);
  root.setAttribute('data-density', settings.density);
  root.setAttribute('data-humor', settings.humor);

  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute('content', settings.theme === 'dark' ? '#161617' : '#FFFFFF');
  }
}
