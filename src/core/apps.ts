export const SUITE_NAME = 'Boredroom';
export const SUITE_TAGLINE_ZEN = 'Calm, local-first productivity apps.';
export const SUITE_TAGLINE_FULL = 'Nine calm office apps. Look wildly productive at 60 FPS.';

export type AppId =
  | 'typo'
  | 'cellmate'
  | 'slideways'
  | 'replyall'
  | 'overbook'
  | 'napkin'
  | 'redtape'
  | 'hoard'
  | 'squint';

export interface AppMeta {
  id: AppId;
  name: string;
  role: string;
  shortcut: string;
  shortcutDigit: number;
  accent: string;
  accentDark: string;
  taglineZen: string;
  taglineFull: string;
  defaultFolder: string;
  extension: string;
  mimeType: string;
  blankTitle: string;
  supportsQuickCreate: boolean;
}

export type WorkspaceRoute =
  | { kind: 'home' }
  | { kind: 'app'; app: AppId; fileId?: string; subParam?: string };

export const APP_ORDER: readonly AppId[] = [
  'typo',
  'cellmate',
  'slideways',
  'replyall',
  'overbook',
  'napkin',
  'redtape',
  'hoard',
  'squint',
] as const;

export const APP_REGISTRY: Readonly<Record<AppId, AppMeta>> = {
  typo: {
    id: 'typo',
    name: 'Typo',
    role: 'Documents',
    shortcut: 'Alt+1',
    shortcutDigit: 1,
    accent: '#0071E3',
    accentDark: '#3B8BF7',
    taglineZen: 'Clean rich-text documents with comments, outlines, and PDF/DOCX export.',
    taglineFull: 'Draft first, apologize later.',
    defaultFolder: '/Documents',
    extension: 'typo.json',
    mimeType: 'application/vnd.boredroom.typo+json',
    blankTitle: 'Untitled document',
    supportsQuickCreate: true,
  },
  cellmate: {
    id: 'cellmate',
    name: 'Cellmate',
    role: 'Spreadsheets',
    shortcut: 'Alt+2',
    shortcutDigit: 2,
    accent: '#1D9A6C',
    accentDark: '#34D399',
    taglineZen: 'Fast virtualized spreadsheets with 105+ formulas, charts, and XLSX support.',
    taglineFull: "You're doing time with these cells anyway.",
    defaultFolder: '/Spreadsheets',
    extension: 'cell.json',
    mimeType: 'application/vnd.boredroom.cellmate+json',
    blankTitle: 'Untitled spreadsheet',
    supportsQuickCreate: true,
  },
  slideways: {
    id: 'slideways',
    name: 'Slideways',
    role: 'Presentations',
    shortcut: 'Alt+3',
    shortcutDigit: 3,
    accent: '#D97706',
    accentDark: '#F59E0B',
    taglineZen: 'Visual 16:9 slide studio with smart guides, charts, and Presenter Mode.',
    taglineFull: 'Turn three bullet points into a 45-minute epic.',
    defaultFolder: '/Presentations',
    extension: 'deck.json',
    mimeType: 'application/vnd.boredroom.slideways+json',
    blankTitle: 'Untitled presentation',
    supportsQuickCreate: true,
  },
  replyall: {
    id: 'replyall',
    name: 'ReplyAll',
    role: 'Email',
    shortcut: 'Alt+4',
    shortcutDigit: 4,
    accent: '#4F46E5',
    accentDark: '#818CF8',
    taglineZen: 'Keyboard-first local mailbox with rules, snooze, and MIME .eml support.',
    taglineFull: 'One accidental click away from an HR meeting.',
    defaultFolder: '/Workspace',
    extension: 'mail.json',
    mimeType: 'application/vnd.boredroom.replyall+json',
    blankTitle: 'Mailbox',
    supportsQuickCreate: false,
  },
  overbook: {
    id: 'overbook',
    name: 'Overbook',
    role: 'Calendar',
    shortcut: 'Alt+5',
    shortcutDigit: 5,
    accent: '#0284C7',
    accentDark: '#38BDF8',
    taglineZen: 'Direct-manipulation schedule with multi-timezone gutter and conflict resolution.',
    taglineFull: 'Why attend one meeting at 2 PM when you can attend three?',
    defaultFolder: '/Workspace',
    extension: 'cal.json',
    mimeType: 'application/vnd.boredroom.overbook+json',
    blankTitle: 'Calendar',
    supportsQuickCreate: false,
  },
  napkin: {
    id: 'napkin',
    name: 'Napkin',
    role: 'Notes',
    shortcut: 'Alt+6',
    shortcutDigit: 6,
    accent: '#CA8A04',
    accentDark: '#FACC15',
    taglineZen: 'Linked Markdown notebooks with backlinks, knowledge graph, and sketch pads.',
    taglineFull: 'Where half-baked genius survives past lunch.',
    defaultFolder: '/Notes',
    extension: 'napkin.json',
    mimeType: 'application/vnd.boredroom.napkin+json',
    blankTitle: 'Notes',
    supportsQuickCreate: true,
  },
  redtape: {
    id: 'redtape',
    name: 'RedTape',
    role: 'Forms',
    shortcut: 'Alt+7',
    shortcutDigit: 7,
    accent: '#BE185D',
    accentDark: '#F472B6',
    taglineZen: 'Interactive form builder with conditional logic, live charts, and link sharing.',
    taglineFull: 'Mandatory questionnaires, now with soothing rounded corners.',
    defaultFolder: '/Forms',
    extension: 'form.json',
    mimeType: 'application/vnd.boredroom.redtape+json',
    blankTitle: 'Forms',
    supportsQuickCreate: true,
  },
  hoard: {
    id: 'hoard',
    name: 'Hoard',
    role: 'File Storage',
    shortcut: 'Alt+8',
    shortcutDigit: 8,
    accent: '#52525B',
    accentDark: '#A1A1AA',
    taglineZen: 'Local IndexedDB drive with nested folders, Quick Look, versions, and ZIP backups.',
    taglineFull: "Save everything. Delete nothing. We won't judge.",
    defaultFolder: '/Uploads',
    extension: 'bin',
    mimeType: 'application/octet-stream',
    blankTitle: 'Untitled file',
    supportsQuickCreate: false,
  },
  squint: {
    id: 'squint',
    name: 'Squint',
    role: 'PDF Studio',
    shortcut: 'Alt+9',
    shortcutDigit: 9,
    accent: '#DC2626',
    accentDark: '#F87171',
    taglineZen: 'High-DPI PDF studio with text search, markup burn-in, signatures, and page organizer.',
    taglineFull: 'Pinch, zoom, and pretend you read page 47.',
    defaultFolder: '/PDFs',
    extension: 'pdf',
    mimeType: 'application/pdf',
    blankTitle: 'Untitled PDF',
    supportsQuickCreate: false,
  },
};

export const APP_LIST: readonly AppMeta[] = APP_ORDER.map((id) => APP_REGISTRY[id]);

export const QUICK_CREATE_APPS: readonly AppMeta[] = APP_LIST.filter((a) => a.supportsQuickCreate);

export function getAppMeta(id: AppId): AppMeta {
  return APP_REGISTRY[id];
}

const APP_ALIAS_MAP: Record<string, AppId> = {
  typo: 'typo',
  doc: 'typo',
  docs: 'typo',
  documents: 'typo',
  cellmate: 'cellmate',
  sheet: 'cellmate',
  sheets: 'cellmate',
  spreadsheets: 'cellmate',
  slideways: 'slideways',
  slide: 'slideways',
  slides: 'slideways',
  decks: 'slideways',
  presentations: 'slideways',
  replyall: 'replyall',
  mail: 'replyall',
  email: 'replyall',
  inbox: 'replyall',
  overbook: 'overbook',
  cal: 'overbook',
  calendar: 'overbook',
  schedule: 'overbook',
  napkin: 'napkin',
  note: 'napkin',
  notes: 'napkin',
  redtape: 'redtape',
  form: 'redtape',
  forms: 'redtape',
  surveys: 'redtape',
  hoard: 'hoard',
  file: 'hoard',
  files: 'hoard',
  drive: 'hoard',
  storage: 'hoard',
  squint: 'squint',
  pdf: 'squint',
  pdfs: 'squint',
};

export function resolveAppAlias(slug: string): AppId | null {
  const normalized = slug.trim().toLowerCase();
  return APP_ALIAS_MAP[normalized] ?? null;
}

export function parseHashRoute(rawHash: string): WorkspaceRoute {
  const cleaned = rawHash.replace(/^#/, '').trim();
  if (!cleaned || cleaned === '/' || cleaned === '/home' || cleaned === 'home') {
    return { kind: 'home' };
  }

  // Handle shareable RedTape form payloads: #redtape=<encoded>
  if (cleaned.startsWith('redtape=')) {
    const payload = cleaned.slice('redtape='.length);
    return { kind: 'app', app: 'redtape', subParam: payload };
  }

  const withoutLeadingSlash = cleaned.replace(/^\/+/, '');
  const [pathPart, queryPart] = withoutLeadingSlash.split('?');
  const segments = pathPart.split('/').filter(Boolean);
  if (segments.length === 0) {
    return { kind: 'home' };
  }

  const app = resolveAppAlias(segments[0]);
  if (!app) {
    return { kind: 'home' };
  }

  const fileId = segments[1] ? decodeURIComponent(segments[1]) : undefined;
  const subParam = segments[2]
    ? decodeURIComponent(segments[2])
    : queryPart
      ? decodeURIComponent(queryPart)
      : undefined;

  return { kind: 'app', app, fileId, subParam };
}

export function formatHashRoute(route: WorkspaceRoute): string {
  if (route.kind === 'home') {
    return '#/';
  }
  const base = `#/${route.app}`;
  if (route.fileId) {
    const encodedId = encodeURIComponent(route.fileId);
    if (route.subParam) {
      return `${base}/${encodedId}/${encodeURIComponent(route.subParam)}`;
    }
    return `${base}/${encodedId}`;
  }
  return base;
}
