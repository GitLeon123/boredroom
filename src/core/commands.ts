import { APP_LIST, QUICK_CREATE_APPS, type AppId } from './apps';
import { ACCENT_OPTIONS, type AccentPalette } from './settings';

export type CommandCategory =
  | 'files'
  | 'apps'
  | 'create'
  | 'macros'
  | 'appearance'
  | 'workspace'
  | 'delight';

export const COMMAND_CATEGORY_LABELS: Readonly<Record<CommandCategory, string>> = {
  files: 'Files',
  apps: 'Apps',
  create: 'Create',
  macros: 'Run Macro',
  appearance: 'Appearance',
  workspace: 'Workspace',
  delight: 'Delight',
};

export const COMMAND_CATEGORY_ORDER: readonly CommandCategory[] = [
  'files',
  'apps',
  'create',
  'macros',
  'appearance',
  'workspace',
  'delight',
];

export type CommandAction =
  | { type: 'go-home' }
  | { type: 'switch-app'; app: AppId }
  | { type: 'create-blank'; app: AppId }
  | { type: 'open-file'; fileId: string; app: AppId }
  | { type: 'run-macro'; macroId: string }
  | { type: 'toggle-theme' }
  | { type: 'toggle-density' }
  | { type: 'toggle-humor' }
  | { type: 'set-accent'; accent: AccentPalette }
  | { type: 'open-automation' }
  | { type: 'open-settings' }
  | { type: 'open-shortcuts' }
  | { type: 'open-quick-capture' }
  | { type: 'open-desktop-modal' }
  | { type: 'export-backup' }
  | { type: 'load-demo' }
  | { type: 'clear-blank' }
  | { type: 'toggle-panic' }
  | { type: 'trigger-confetti' };

export interface CommandItem {
  id: string;
  title: string;
  subtitle: string;
  category: CommandCategory;
  shortcut?: string;
  keywords: string[];
  appId?: AppId;
  action: CommandAction;
}

export interface ShortcutInfo {
  keys: string;
  description: string;
  group: 'Global' | 'Navigation' | 'Workspace' | 'Appearance' | 'Extras';
}

export const DEFAULT_SHORTCUTS: readonly ShortcutInfo[] = [
  { keys: 'Ctrl/Cmd + K', description: 'Open Command Palette (search apps, files & actions)', group: 'Global' },
  { keys: '?', description: 'Show Keyboard Shortcuts', group: 'Global' },
  { keys: 'Esc', description: 'Close popover, modal, or Panic Mode overlay', group: 'Global' },
  { keys: 'Alt + 0', description: 'Return to Boredroom Launchpad Home', group: 'Navigation' },
  { keys: 'Alt + 1', description: 'Open Typo (Documents)', group: 'Navigation' },
  { keys: 'Alt + 2', description: 'Open Cellmate (Spreadsheets)', group: 'Navigation' },
  { keys: 'Alt + 3', description: 'Open Slideways (Presentations)', group: 'Navigation' },
  { keys: 'Alt + 4', description: 'Open ReplyAll (Email)', group: 'Navigation' },
  { keys: 'Alt + 5', description: 'Open Overbook (Calendar)', group: 'Navigation' },
  { keys: 'Alt + 6', description: 'Open Napkin (Notes & Graph)', group: 'Navigation' },
  { keys: 'Alt + 7', description: 'Open RedTape (Forms)', group: 'Navigation' },
  { keys: 'Alt + 8', description: 'Open Hoard (File Storage)', group: 'Navigation' },
  { keys: 'Alt + 9', description: 'Open Squint (PDF Studio)', group: 'Navigation' },
  { keys: 'Alt + N', description: 'Quick Capture note to Napkin', group: 'Workspace' },
  { keys: 'Ctrl/Cmd + ,', description: 'Open Workspace Settings', group: 'Workspace' },
  { keys: 'Ctrl/Cmd + Shift + M', description: 'Toggle Automation Studio & Macros', group: 'Workspace' },
  { keys: 'Ctrl/Cmd + Shift + L', description: 'Toggle Light / Dark appearance', group: 'Appearance' },
  { keys: 'Ctrl/Cmd + Shift + B', description: 'Toggle Panic Mode (ERP Financial Ledger)', group: 'Extras' },
];

export function getBaseCommands(): CommandItem[] {
  const cmds: CommandItem[] = [
    {
      id: 'nav-home',
      title: 'Boredroom Home Launchpad',
      subtitle: 'Overview, quick creation & recent files',
      category: 'apps',
      shortcut: 'Alt+0',
      keywords: ['home', 'launchpad', 'start', 'overview'],
      action: { type: 'go-home' },
    },
    ...APP_LIST.map<CommandItem>((app) => ({
      id: `nav-${app.id}`,
      title: `Open ${app.name}`,
      subtitle: `${app.role} — ${app.taglineFull}`,
      category: 'apps',
      shortcut: app.shortcut,
      keywords: [app.id, app.name.toLowerCase(), app.role.toLowerCase()],
      appId: app.id,
      action: { type: 'switch-app', app: app.id },
    })),
    ...QUICK_CREATE_APPS.map<CommandItem>((app) => ({
      id: `create-${app.id}`,
      title: `New ${app.role.replace(/s$/, '')} in ${app.name}`,
      subtitle: `Create a blank ${app.blankTitle.toLowerCase()} in ${app.defaultFolder}`,
      category: 'create',
      keywords: ['new', 'create', 'blank', app.id, app.name.toLowerCase(), app.role.toLowerCase()],
      appId: app.id,
      action: { type: 'create-blank', app: app.id },
    })),
    {
      id: 'quick-capture',
      title: 'Quick Capture Note',
      subtitle: 'Jot down a thought directly into Napkin',
      category: 'create',
      shortcut: 'Alt+N',
      keywords: ['note', 'capture', 'napkin', 'quick', 'jot'],
      appId: 'napkin',
      action: { type: 'open-quick-capture' },
    },
    {
      id: 'toggle-theme',
      title: 'Toggle Light / Dark Theme',
      subtitle: 'Switch between crisp daylight and obsidian dark mode',
      category: 'appearance',
      shortcut: '⌘⇧L',
      keywords: ['theme', 'dark', 'light', 'appearance', 'night'],
      action: { type: 'toggle-theme' },
    },
    {
      id: 'toggle-density',
      title: 'Toggle Calm / Compact Density',
      subtitle: 'Adjust header and toolbar spacing',
      category: 'appearance',
      keywords: ['density', 'compact', 'calm', 'spacing', 'ui'],
      action: { type: 'toggle-density' },
    },
    {
      id: 'toggle-humor',
      title: 'Toggle Full Boredroom / Corporate Zen Tone',
      subtitle: 'Dial deadpan corporate wit up or down across all 9 apps',
      category: 'appearance',
      keywords: ['humor', 'wit', 'tone', 'zen', 'playful', 'funny', 'boredroom'],
      action: { type: 'toggle-humor' },
    },
    ...ACCENT_OPTIONS.map<CommandItem>((opt) => ({
      id: `accent-${opt.id}`,
      title: `Accent Color: ${opt.label}`,
      subtitle: `Switch workspace accent palette to ${opt.label}`,
      category: 'appearance',
      keywords: ['accent', 'color', 'theme', opt.id, opt.label.toLowerCase()],
      action: { type: 'set-accent', accent: opt.id },
    })),
    {
      id: 'open-automation',
      title: 'Open Automation Studio & Macros',
      subtitle: 'Run starter macros, record actions, or execute JS scripts',
      category: 'workspace',
      shortcut: '⌘⇧M',
      keywords: ['macro', 'macros', 'automation', 'script', 'power tools'],
      action: { type: 'open-automation' },
    },
    {
      id: 'open-settings',
      title: 'Open Workspace Settings',
      subtitle: 'Appearance, tone, profile, and local IndexedDB storage',
      category: 'workspace',
      shortcut: '⌘,',
      keywords: ['settings', 'preferences', 'profile', 'config'],
      action: { type: 'open-settings' },
    },
    {
      id: 'open-shortcuts',
      title: 'Keyboard Shortcuts',
      subtitle: 'View all global navigation and productivity shortcuts',
      category: 'workspace',
      shortcut: '?',
      keywords: ['shortcuts', 'keys', 'hotkeys', 'help'],
      action: { type: 'open-shortcuts' },
    },
    {
      id: 'open-desktop-modal',
      title: 'Install Offline App / Desktop CLI',
      subtitle: 'Install Boredroom as a standalone PWA or run local Node desktop server',
      category: 'workspace',
      keywords: ['desktop', 'install', 'pwa', 'offline', 'download', 'app'],
      action: { type: 'open-desktop-modal' },
    },
    {
      id: 'export-backup',
      title: 'Export Workspace Backup (.zip)',
      subtitle: 'Download all local files, folders, and version snapshots as a ZIP archive',
      category: 'workspace',
      keywords: ['export', 'backup', 'zip', 'archive', 'save'],
      action: { type: 'export-backup' },
    },
    {
      id: 'load-demo',
      title: 'Load Sample Workspace',
      subtitle: 'Add witty demo files across all 9 apps without overwriting your work',
      category: 'workspace',
      keywords: ['demo', 'sample', 'seed', 'example', 'populate'],
      action: { type: 'load-demo' },
    },
    {
      id: 'clear-blank',
      title: 'Reset to Blank Workspace',
      subtitle: 'Clear all local files and start fresh with empty default folders',
      category: 'workspace',
      keywords: ['clear', 'reset', 'blank', 'wipe', 'clean'],
      action: { type: 'clear-blank' },
    },
    {
      id: 'panic-mode',
      title: 'Toggle Panic Mode (Boss Screen)',
      subtitle: 'Instant fullscreen ERP-LEDGER-PRO v4.12 financial audit screen',
      category: 'delight',
      shortcut: '⌘⇧B',
      keywords: ['panic', 'boss', 'ledger', 'erp', 'hide'],
      action: { type: 'toggle-panic' },
    },
    {
      id: 'celebrate',
      title: 'Trigger Celebration Confetti',
      subtitle: 'Pre-approved by the Mandatory Fun Committee',
      category: 'delight',
      keywords: ['confetti', 'party', 'celebrate', 'fun', 'victory'],
      action: { type: 'trigger-confetti' },
    },
  ];

  return cmds;
}

/**
 * Computes a fuzzy match score for a single search term against a target string.
 * Returns 0 when not matched, higher is better.
 */
export function fuzzyScoreTerm(term: string, target: string): number {
  if (!term || !target) return 0;
  const t = term.toLowerCase();
  const s = target.toLowerCase();

  if (s === t) return 140;
  if (s.startsWith(t)) return 110;

  const wordBoundaryIdx = s.indexOf(` ${t}`);
  if (wordBoundaryIdx !== -1) return 90;

  const subIdx = s.indexOf(t);
  if (subIdx !== -1) return Math.max(55, 78 - subIdx);

  // Acronym check (e.g., "q4m" -> "Q4 Master Plan")
  const words = s.split(/[\s/_-]+/).filter(Boolean);
  const acronym = words.map((w) => w[0]).join('');
  if (acronym.startsWith(t)) return 75;

  // Ordered subsequence fuzzy match
  let ti = 0;
  let consecutive = 0;
  let bonus = 0;
  for (let si = 0; si < s.length && ti < t.length; si++) {
    if (s[si] === t[ti]) {
      ti++;
      consecutive++;
      bonus += consecutive * 3;
    } else {
      consecutive = 0;
    }
  }
  if (ti === t.length) {
    return Math.min(50, 20 + bonus);
  }

  return 0;
}

export function filterCommands(commands: readonly CommandItem[], rawQuery: string, limit = 30): CommandItem[] {
  const query = rawQuery.trim().toLowerCase();
  if (!query) {
    return commands.slice(0, limit);
  }

  const terms = query.split(/\s+/).filter(Boolean);
  const scored: { item: CommandItem; score: number }[] = [];

  for (const item of commands) {
    let totalScore = 0;
    let allMatched = true;
    const kwJoined = item.keywords.join(' ');

    for (const term of terms) {
      const titleScore = fuzzyScoreTerm(term, item.title);
      const kwScore = fuzzyScoreTerm(term, kwJoined) * 0.65;
      const subScore = fuzzyScoreTerm(term, item.subtitle) * 0.45;
      const best = Math.max(titleScore, kwScore, subScore);
      if (best <= 0) {
        allMatched = false;
        break;
      }
      totalScore += best;
    }

    if (allMatched) {
      scored.push({ item, score: totalScore });
    }
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.item.title.localeCompare(b.item.title);
  });

  return scored.slice(0, limit).map((entry) => entry.item);
}
