import { APP_REGISTRY, type AppId } from './apps';
import type { FileMeta } from './models';

export function uid(prefix = 'id'): string {
  const random =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 12)
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  return `${prefix}_${random}`;
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let idx = 0;
  let val = bytes;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx++;
  }
  return idx === 0 ? `${Math.round(val)} B` : `${val.toFixed(val < 10 ? 1 : 0)} ${units[idx]}`;
}

export function toDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getMondayOfWeek(ref: Date = new Date()): Date {
  const d = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate());
  const day = d.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diff);
  return d;
}

export function addDays(date: Date, days: number): Date {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  d.setDate(d.getDate() + days);
  return d;
}

export function formatTimeMinutes(minutes: number, format: '12h' | '24h' = '12h'): string {
  const clamped = ((Math.floor(minutes) % 1440) + 1440) % 1440;
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  const mm = String(m).padStart(2, '0');
  if (format === '24h') {
    return `${String(h).padStart(2, '0')}:${mm}`;
  }
  const suffix = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${mm} ${suffix}`;
}

export function formatRelativeDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Just now';
  const diffMs = Date.now() - date.getTime();
  const diffMin = Math.floor(diffMs / 60_000);
  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHrs = Math.floor(diffMin / 60);
  if (diffHrs < 24) return `${diffHrs}h ago`;
  const diffDays = Math.floor(diffHrs / 24);
  if (diffDays === 1) return 'Yesterday';
  if (diffDays < 7) return `${diffDays}d ago`;
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function formatShortDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const today = new Date();
  if (
    date.getFullYear() === today.getFullYear() &&
    date.getMonth() === today.getMonth() &&
    date.getDate() === today.getDate()
  ) {
    return date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  }
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function normalizeFolderPath(raw: string): string {
  const trimmed = raw.trim().replace(/\\/g, '/');
  if (!trimmed || trimmed === '/') return '/';
  const parts = trimmed.split('/').filter((segment) => segment.length > 0 && segment !== '.' && segment !== '..');
  return parts.length === 0 ? '/' : `/${parts.join('/')}`;
}

export function getParentFolderPath(path: string): string {
  const norm = normalizeFolderPath(path);
  if (norm === '/') return '/';
  const idx = norm.lastIndexOf('/');
  return idx <= 0 ? '/' : norm.slice(0, idx);
}

export function getFolderBasename(path: string): string {
  const norm = normalizeFolderPath(path);
  if (norm === '/') return 'Drive';
  const idx = norm.lastIndexOf('/');
  return norm.slice(idx + 1);
}

const INTERNAL_SUFFIXES = [
  '.typo.json',
  '.cell.json',
  '.deck.json',
  '.mail.json',
  '.cal.json',
  '.napkin.json',
  '.form.json',
  '.squint.json',
];

export function cleanDisplayName(filename: string): string {
  const lower = filename.toLowerCase();
  for (const suffix of INTERNAL_SUFFIXES) {
    if (lower.endsWith(suffix)) {
      return filename.slice(0, filename.length - suffix.length);
    }
  }
  return filename;
}

export function ensureExtension(name: string, ext: string): string {
  const trimmed = name.trim() || 'Untitled';
  const normalizedExt = ext.startsWith('.') ? ext : `.${ext}`;
  if (trimmed.toLowerCase().endsWith(normalizedExt.toLowerCase())) {
    return trimmed;
  }
  return `${trimmed}${normalizedExt}`;
}

export function inferAppFromFilename(filename: string, mimeType = ''): AppId {
  const lower = filename.toLowerCase();
  const mime = mimeType.toLowerCase();

  if (lower.endsWith('.pdf') || mime === 'application/pdf') return 'squint';
  if (
    lower.endsWith('.typo.json') ||
    lower.endsWith('.docx') ||
    lower.endsWith('.md') ||
    lower.endsWith('.markdown') ||
    lower.endsWith('.txt') ||
    mime === APP_REGISTRY.typo.mimeType
  ) {
    return 'typo';
  }
  if (
    lower.endsWith('.cell.json') ||
    lower.endsWith('.xlsx') ||
    lower.endsWith('.csv') ||
    lower.endsWith('.tsv') ||
    mime === APP_REGISTRY.cellmate.mimeType
  ) {
    return 'cellmate';
  }
  if (lower.endsWith('.deck.json') || mime === APP_REGISTRY.slideways.mimeType) return 'slideways';
  if (lower.endsWith('.mail.json') || lower.endsWith('.eml') || mime === APP_REGISTRY.replyall.mimeType) {
    return 'replyall';
  }
  if (lower.endsWith('.cal.json') || lower.endsWith('.ics') || mime === APP_REGISTRY.overbook.mimeType) {
    return 'overbook';
  }
  if (lower.endsWith('.napkin.json') || mime === APP_REGISTRY.napkin.mimeType) return 'napkin';
  if (lower.endsWith('.form.json') || mime === APP_REGISTRY.redtape.mimeType) return 'redtape';
  return 'hoard';
}

export function inferMimeFromFilename(filename: string): string {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  if (lower.endsWith('.mp3')) return 'audio/mpeg';
  if (lower.endsWith('.wav')) return 'audio/wav';
  if (lower.endsWith('.mp4')) return 'video/mp4';
  if (lower.endsWith('.webm')) return 'video/webm';
  if (lower.endsWith('.json')) return 'application/json';
  if (lower.endsWith('.md')) return 'text/markdown';
  if (lower.endsWith('.csv')) return 'text/csv';
  if (lower.endsWith('.txt')) return 'text/plain';
  if (lower.endsWith('.html')) return 'text/html';
  if (lower.endsWith('.zip')) return 'application/zip';
  if (lower.endsWith('.docx')) {
    return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  }
  if (lower.endsWith('.xlsx')) {
    return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  }
  if (lower.endsWith('.eml')) return 'message/rfc822';
  if (lower.endsWith('.ics')) return 'text/calendar';
  return 'application/octet-stream';
}

export function isImageMime(mimeType: string): boolean {
  return mimeType.toLowerCase().startsWith('image/');
}

export function humanKindLabel(meta: Pick<FileMeta, 'app' | 'name' | 'mimeType'>): string {
  const mime = meta.mimeType.toLowerCase();
  if (isImageMime(mime)) return 'Image';
  if (mime.startsWith('audio/')) return 'Audio';
  if (mime.startsWith('video/')) return 'Video';
  if (mime === 'application/pdf' || meta.name.toLowerCase().endsWith('.pdf')) return 'PDF Document';

  switch (meta.app) {
    case 'typo':
      return 'Typo Document';
    case 'cellmate':
      return 'Cellmate Spreadsheet';
    case 'slideways':
      return 'Slideways Deck';
    case 'replyall':
      return 'ReplyAll Mailbox';
    case 'overbook':
      return 'Overbook Calendar';
    case 'napkin':
      return 'Napkin Notebook';
    case 'redtape':
      return 'RedTape Form';
    case 'squint':
      return 'PDF Document';
    case 'hoard':
      if (mime === 'application/json') return 'JSON Data';
      if (mime.startsWith('text/')) return 'Text File';
      if (mime === 'application/zip') return 'ZIP Archive';
      return 'Binary File';
  }
}

export function triggerDownloadBlob(blob: Blob, filename: string): void {
  if (typeof document === 'undefined') return;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function triggerDownloadBytes(
  bytes: Uint8Array,
  filename: string,
  mimeType = 'application/octet-stream',
): void {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  triggerDownloadBlob(new Blob([copy], { type: mimeType }), filename);
}

export function triggerDownloadText(text: string, filename: string, mimeType = 'text/plain;charset=utf-8'): void {
  triggerDownloadBlob(new Blob([text], { type: mimeType }), filename);
}

export async function copyToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback below
    }
  }
  if (typeof document === 'undefined') return false;
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export function openHashInNewTab(hash: string): void {
  if (typeof window === 'undefined') return;
  const normalized = hash.startsWith('#') ? hash : `#${hash}`;
  const url = `${window.location.origin}${window.location.pathname}${normalized}`;
  window.open(url, '_blank', 'noopener,noreferrer');
}

export interface DebouncedFn<TArgs extends unknown[]> {
  (...args: TArgs): void;
  cancel: () => void;
  flush: () => void;
}

export function debounce<TArgs extends unknown[]>(
  fn: (...args: TArgs) => void,
  delayMs: number,
): DebouncedFn<TArgs> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let lastArgs: TArgs | null = null;

  const debounced = (...args: TArgs) => {
    lastArgs = args;
    if (timer !== null) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      const callArgs = lastArgs;
      lastArgs = null;
      if (callArgs) fn(...callArgs);
    }, delayMs);
  };

  debounced.cancel = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    lastArgs = null;
  };

  debounced.flush = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    const callArgs = lastArgs;
    lastArgs = null;
    if (callArgs) fn(...callArgs);
  };

  return debounced;
}

export function detectUserOs(): 'windows' | 'linux' | 'macos' | 'other' {
  if (typeof navigator === 'undefined') return 'other';
  const ua = `${navigator.userAgent} ${navigator.platform || ''}`.toLowerCase();
  if (ua.includes('android') || ua.includes('iphone') || ua.includes('ipad') || ua.includes('cros')) {
    return 'other';
  }
  if (ua.includes('win')) return 'windows';
  if (ua.includes('mac')) return 'macos';
  if (ua.includes('linux') || ua.includes('x11')) return 'linux';
  return 'other';
}

export function estimateJsonBytes(value: unknown): number {
  try {
    return new TextEncoder().encode(JSON.stringify(value)).byteLength;
  } catch {
    return 0;
  }
}

export function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (target.isContentEditable) return true;
  return Boolean(target.closest('[contenteditable="true"]'));
}
