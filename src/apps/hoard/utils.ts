import {
  cleanDisplayName,
  inferAppFromFilename,
  inferMimeFromFilename,
  isImageMime,
  normalizeFolderPath,
  nowIso,
  triggerDownloadBlob,
  triggerDownloadText,
  type AppId,
  type CalendarWorkspace,
  type CellmateWorkbook,
  type FileMeta,
  type FolderRecord,
  type FormWorkspace,
  type MailWorkspace,
  type NapkinWorkspace,
  type SlideDeck,
  type TypoDoc,
} from '@/core';
import {
  buildBlankCalendarWorkspace,
  buildBlankMailWorkspace,
  type DriveService,
} from '@/storage';
import {
  importDocxToTypo,
  importWorkbookFromXlsx,
  parseEmlToThread,
  parseIcsToEvents,
  workbookFromCsv,
} from '@/engines/ooxml';

export type HoardLocation =
  | { kind: 'recents' }
  | { kind: 'all' }
  | { kind: 'starred' }
  | { kind: 'trash' }
  | { kind: 'folder'; path: string };

export type HoardTypeFilter =
  | 'all'
  | 'docs'
  | 'sheets'
  | 'decks'
  | 'pdfs'
  | 'images'
  | 'notes'
  | 'forms';

export type HoardSortKey = 'updatedAt' | 'name' | 'kind' | 'size';
export type HoardSortDir = 'asc' | 'desc';
export type HoardViewMode = 'grid' | 'list';

export interface FolderTreeNode {
  path: string;
  name: string;
  depth: number;
  directCount: number;
  totalCount: number;
  children: FolderTreeNode[];
}

export const HOARD_TYPE_FILTERS: readonly { id: HoardTypeFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'docs', label: 'Docs' },
  { id: 'sheets', label: 'Sheets' },
  { id: 'decks', label: 'Decks' },
  { id: 'pdfs', label: 'PDFs' },
  { id: 'images', label: 'Images' },
  { id: 'notes', label: 'Notes' },
  { id: 'forms', label: 'Forms' },
];

export function matchesTypeFilter(file: FileMeta, filter: HoardTypeFilter): boolean {
  switch (filter) {
    case 'all':
      return true;
    case 'docs':
      return file.app === 'typo';
    case 'sheets':
      return file.app === 'cellmate';
    case 'decks':
      return file.app === 'slideways';
    case 'pdfs':
      return (
        file.app === 'squint' ||
        file.mimeType.toLowerCase() === 'application/pdf' ||
        file.name.toLowerCase().endsWith('.pdf')
      );
    case 'images':
      return isImageMime(file.mimeType);
    case 'notes':
      return file.app === 'napkin';
    case 'forms':
      return file.app === 'redtape';
  }
}

export function isPdfFile(file: FileMeta): boolean {
  return (
    file.mimeType.toLowerCase() === 'application/pdf' ||
    file.name.toLowerCase().endsWith('.pdf')
  );
}

export function isAudioFile(file: FileMeta): boolean {
  return file.mimeType.toLowerCase().startsWith('audio/');
}

export function isVideoFile(file: FileMeta): boolean {
  return file.mimeType.toLowerCase().startsWith('video/');
}

export function isTextLikeBlob(file: FileMeta): boolean {
  if (file.storageKind !== 'blob') return false;
  const mime = file.mimeType.toLowerCase();
  const lower = file.name.toLowerCase();
  return (
    mime.startsWith('text/') ||
    mime === 'application/json' ||
    mime === 'application/xml' ||
    mime === 'image/svg+xml' ||
    lower.endsWith('.md') ||
    lower.endsWith('.json') ||
    lower.endsWith('.csv') ||
    lower.endsWith('.tsv') ||
    lower.endsWith('.txt') ||
    lower.endsWith('.ts') ||
    lower.endsWith('.tsx') ||
    lower.endsWith('.js') ||
    lower.endsWith('.css') ||
    lower.endsWith('.html') ||
    lower.endsWith('.xml') ||
    lower.endsWith('.yaml') ||
    lower.endsWith('.yml')
  );
}

export function hasFinalNamingSyndrome(rawName: string): boolean {
  const clean = cleanDisplayName(rawName);
  return /(?:^|[\s._(-])(?:final|actually[_\s-]?final|really[_\s-]?final|v\d+|rev\d+|draft\d+|new\d+)(?:$|[\s._)-])/i.test(
    clean,
  );
}

export function buildFolderTree(
  folders: readonly FolderRecord[],
  visibleFiles: readonly FileMeta[],
): FolderTreeNode[] {
  const pathSet = new Set<string>();
  for (const folder of folders) {
    const norm = normalizeFolderPath(folder.path);
    if (norm === '/') continue;
    // Ensure intermediate ancestors exist in tree
    const segs = norm.split('/').filter(Boolean);
    let acc = '';
    for (const seg of segs) {
      acc = `${acc}/${seg}`;
      pathSet.add(acc);
    }
  }
  for (const f of visibleFiles) {
    const norm = normalizeFolderPath(f.folderPath);
    if (norm === '/') continue;
    const segs = norm.split('/').filter(Boolean);
    let acc = '';
    for (const seg of segs) {
      acc = `${acc}/${seg}`;
      pathSet.add(acc);
    }
  }

  const directCounts = new Map<string, number>();
  for (const f of visibleFiles) {
    const norm = normalizeFolderPath(f.folderPath);
    directCounts.set(norm, (directCounts.get(norm) ?? 0) + 1);
  }

  const nodeMap = new Map<string, FolderTreeNode>();
  const sortedPaths = Array.from(pathSet).sort((a, b) => a.localeCompare(b));

  for (const p of sortedPaths) {
    const segs = p.split('/').filter(Boolean);
    nodeMap.set(p, {
      path: p,
      name: segs[segs.length - 1] ?? p,
      depth: segs.length - 1,
      directCount: directCounts.get(p) ?? 0,
      totalCount: directCounts.get(p) ?? 0,
      children: [],
    });
  }

  const roots: FolderTreeNode[] = [];
  for (const p of sortedPaths) {
    const node = nodeMap.get(p)!;
    const lastSlash = p.lastIndexOf('/');
    const parentPath = lastSlash <= 0 ? '/' : p.slice(0, lastSlash);
    const parent = nodeMap.get(parentPath);
    if (parent) {
      parent.children.push(node);
    } else {
      roots.push(node);
    }
  }

  const rollup = (node: FolderTreeNode): number => {
    let sum = node.directCount;
    for (const child of node.children) {
      sum += rollup(child);
    }
    node.totalCount = sum;
    return sum;
  };
  for (const root of roots) rollup(root);

  return roots;
}

export function flattenFolderTree(nodes: readonly FolderTreeNode[]): FolderTreeNode[] {
  const out: FolderTreeNode[] = [];
  const visit = (list: readonly FolderTreeNode[]) => {
    for (const n of list) {
      out.push(n);
      if (n.children.length > 0) visit(n.children);
    }
  };
  visit(nodes);
  return out;
}

export function getLocationTitle(loc: HoardLocation): string {
  switch (loc.kind) {
    case 'recents':
      return 'Recents';
    case 'all':
      return 'All Files';
    case 'starred':
      return 'Starred';
    case 'trash':
      return 'Trash';
    case 'folder': {
      const norm = normalizeFolderPath(loc.path);
      if (norm === '/') return 'Drive';
      const parts = norm.split('/').filter(Boolean);
      return parts[parts.length - 1] ?? 'Drive';
    }
  }
}

export function getBreadcrumbSegments(path: string): { label: string; path: string }[] {
  const norm = normalizeFolderPath(path);
  const segs = norm.split('/').filter(Boolean);
  const out: { label: string; path: string }[] = [{ label: 'Drive', path: '/' }];
  let acc = '';
  for (const seg of segs) {
    acc = `${acc}/${seg}`;
    out.push({ label: seg, path: acc });
  }
  return out;
}

export function stripFileExtension(filename: string): string {
  const cleaned = cleanDisplayName(filename);
  const idx = cleaned.lastIndexOf('.');
  return idx > 0 ? cleaned.slice(0, idx) : cleaned;
}

export function markdownToTypoDoc(title: string, markdown: string): TypoDoc {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const blocks: Record<string, unknown>[] = [];
  let inCode = false;
  let codeLines: string[] = [];

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (trimmed.startsWith('```')) {
      if (inCode) {
        blocks.push({
          type: 'codeBlock',
          content: [{ type: 'text', text: codeLines.join('\n') }],
        });
        codeLines = [];
        inCode = false;
      } else {
        inCode = true;
      }
      continue;
    }

    if (inCode) {
      codeLines.push(rawLine);
      continue;
    }

    if (!trimmed) continue;

    if (/^---+$/.test(trimmed) || /^\*\*\*+$/.test(trimmed)) {
      blocks.push({ type: 'horizontalRule' });
      continue;
    }

    const heading = /^(#{1,3})\s+(.+)$/.exec(trimmed);
    if (heading) {
      blocks.push({
        type: 'heading',
        attrs: { level: heading[1].length },
        content: [{ type: 'text', text: heading[2].trim() }],
      });
      continue;
    }

    const task = /^[-*]\s+\[([ xX])\]\s+(.+)$/.exec(trimmed);
    if (task) {
      const checked = task[1].toLowerCase() === 'x';
      const prev = blocks[blocks.length - 1];
      const item = {
        type: 'taskItem',
        attrs: { checked },
        content: [{ type: 'paragraph', content: [{ type: 'text', text: task[2].trim() }] }],
      };
      if (prev && prev.type === 'taskList' && Array.isArray(prev.content)) {
        prev.content.push(item);
      } else {
        blocks.push({ type: 'taskList', content: [item] });
      }
      continue;
    }

    const bullet = /^[-*+]\s+(.+)$/.exec(trimmed);
    if (bullet) {
      const prev = blocks[blocks.length - 1];
      const item = {
        type: 'listItem',
        content: [{ type: 'paragraph', content: [{ type: 'text', text: bullet[1].trim() }] }],
      };
      if (prev && prev.type === 'bulletList' && Array.isArray(prev.content)) {
        prev.content.push(item);
      } else {
        blocks.push({ type: 'bulletList', content: [item] });
      }
      continue;
    }

    const ordered = /^\d+\.\s+(.+)$/.exec(trimmed);
    if (ordered) {
      const prev = blocks[blocks.length - 1];
      const item = {
        type: 'listItem',
        content: [{ type: 'paragraph', content: [{ type: 'text', text: ordered[1].trim() }] }],
      };
      if (prev && prev.type === 'orderedList' && Array.isArray(prev.content)) {
        prev.content.push(item);
      } else {
        blocks.push({ type: 'orderedList', content: [item] });
      }
      continue;
    }

    const quote = /^>\s?(.*)$/.exec(trimmed);
    if (quote) {
      blocks.push({
        type: 'blockquote',
        content: [{ type: 'paragraph', content: [{ type: 'text', text: quote[1].trim() }] }],
      });
      continue;
    }

    blocks.push({
      type: 'paragraph',
      content: [{ type: 'text', text: trimmed }],
    });
  }

  if (inCode && codeLines.length > 0) {
    blocks.push({
      type: 'codeBlock',
      content: [{ type: 'text', text: codeLines.join('\n') }],
    });
  }

  return {
    schemaVersion: 2,
    title: title.trim() || 'Imported Document',
    subtitle: '',
    icon: '',
    content: {
      type: 'doc',
      content: blocks.length > 0 ? blocks : [{ type: 'paragraph' }],
    },
    comments: [],
    pageMode: true,
    fontFamily: 'sans',
    updatedAt: nowIso(),
  };
}

export interface IngestedFileResult {
  kind: 'created' | 'merged-mail' | 'merged-cal' | 'zip';
  meta?: FileMeta;
  label: string;
  targetApp?: AppId;
  zipFileName?: string;
  zipBytes?: Uint8Array;
}

/**
 * Smart ingestion pipeline for files uploaded or dropped onto Hoard.
 */
export async function ingestUploadedFile(
  file: File,
  drive: DriveService,
  explicitFolder?: string,
): Promise<IngestedFileResult> {
  const lower = file.name.toLowerCase();
  const mime = file.type || inferMimeFromFilename(file.name);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const folderOr = (fallback: string) =>
    explicitFolder && explicitFolder !== '/' ? explicitFolder : fallback;

  // 1. ZIP archive -> prompt Merge vs Replace workspace backup
  if (lower.endsWith('.zip') || mime === 'application/zip') {
    return {
      kind: 'zip',
      label: file.name,
      zipFileName: file.name,
      zipBytes: bytes,
    };
  }

  // 2. PDF -> Squint blob
  if (lower.endsWith('.pdf') || mime === 'application/pdf') {
    const meta = await drive.createBlobFile('squint', file.name, bytes, 'application/pdf', {
      folderPath: folderOr('/PDFs'),
    });
    return { kind: 'created', meta, label: file.name, targetApp: 'squint' };
  }

  // 3. DOCX -> Typo document
  if (lower.endsWith('.docx')) {
    const base = stripFileExtension(file.name);
    const doc = await importDocxToTypo(bytes, base);
    const meta = await drive.createDocumentFile('typo', doc.title || base, doc, {
      folderPath: folderOr('/Documents'),
    });
    return { kind: 'created', meta, label: cleanDisplayName(meta.name), targetApp: 'typo' };
  }

  // 4. XLSX -> Cellmate workbook
  if (lower.endsWith('.xlsx')) {
    const base = stripFileExtension(file.name);
    const wb = await importWorkbookFromXlsx(bytes, base);
    const meta = await drive.createDocumentFile('cellmate', wb.title || base, wb, {
      folderPath: folderOr('/Spreadsheets'),
    });
    return { kind: 'created', meta, label: cleanDisplayName(meta.name), targetApp: 'cellmate' };
  }

  // 5. CSV / TSV -> Cellmate workbook
  if (lower.endsWith('.csv') || lower.endsWith('.tsv')) {
    const base = stripFileExtension(file.name);
    const text = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
    const wb = workbookFromCsv(base, text, lower.endsWith('.tsv') ? '\t' : 'auto');
    const meta = await drive.createDocumentFile('cellmate', base, wb, {
      folderPath: folderOr('/Spreadsheets'),
    });
    return { kind: 'created', meta, label: cleanDisplayName(meta.name), targetApp: 'cellmate' };
  }

  // 6. Markdown / Plaintext -> Typo document
  if (lower.endsWith('.md') || lower.endsWith('.markdown') || lower.endsWith('.txt')) {
    const base = stripFileExtension(file.name);
    const text = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
    const doc = markdownToTypoDoc(base, text);
    const meta = await drive.createDocumentFile('typo', base, doc, {
      folderPath: folderOr('/Documents'),
    });
    return { kind: 'created', meta, label: cleanDisplayName(meta.name), targetApp: 'typo' };
  }

  // 7. EML -> ReplyAll mailbox
  if (lower.endsWith('.eml') || mime === 'message/rfc822') {
    const text = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
    const thread = parseEmlToThread(text);
    const existing = await drive.listFilesForApp('replyall');
    if (existing.length > 0) {
      const mailFile = existing[0];
      const ws = (await drive.getDocument<MailWorkspace>(mailFile.id)) ?? buildBlankMailWorkspace();
      ws.threads = [thread, ...ws.threads];
      ws.updatedAt = nowIso();
      await drive.saveDocument(mailFile.id, ws);
      return { kind: 'merged-mail', meta: mailFile, label: thread.subject, targetApp: 'replyall' };
    }
    const ws = buildBlankMailWorkspace();
    ws.threads = [thread];
    const meta = await drive.createDocumentFile('replyall', 'ReplyAll Mailbox', ws, {
      folderPath: '/Workspace',
    });
    return { kind: 'merged-mail', meta, label: thread.subject, targetApp: 'replyall' };
  }

  // 8. ICS -> Overbook calendar
  if (lower.endsWith('.ics') || mime === 'text/calendar') {
    const text = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
    const events = parseIcsToEvents(text);
    const existing = await drive.listFilesForApp('overbook');
    if (existing.length > 0) {
      const calFile = existing[0];
      const ws = (await drive.getDocument<CalendarWorkspace>(calFile.id)) ?? buildBlankCalendarWorkspace();
      ws.events = [...ws.events, ...events];
      ws.updatedAt = nowIso();
      await drive.saveDocument(calFile.id, ws);
      return {
        kind: 'merged-cal',
        meta: calFile,
        label: `${events.length} calendar event(s)`,
        targetApp: 'overbook',
      };
    }
    const ws = buildBlankCalendarWorkspace();
    ws.events = events;
    const meta = await drive.createDocumentFile('overbook', 'Overbook Schedule', ws, {
      folderPath: '/Workspace',
    });
    return {
      kind: 'merged-cal',
      meta,
      label: `${events.length} calendar event(s)`,
      targetApp: 'overbook',
    };
  }

  // 9. Native Boredroom JSON formats
  const nativeSuffixes = [
    '.typo.json',
    '.cell.json',
    '.deck.json',
    '.mail.json',
    '.cal.json',
    '.napkin.json',
    '.form.json',
  ];
  if (nativeSuffixes.some((s) => lower.endsWith(s))) {
    try {
      const text = new TextDecoder('utf-8').decode(bytes);
      const parsed = JSON.parse(text) as unknown;
      const app = inferAppFromFilename(file.name, mime);
      const meta = await drive.createDocumentFile(app, cleanDisplayName(file.name), parsed, {
        folderPath: explicitFolder && explicitFolder !== '/' ? explicitFolder : undefined,
      });
      return { kind: 'created', meta, label: cleanDisplayName(meta.name), targetApp: app };
    } catch {
      // Fall through to binary blob storage
    }
  }

  // 10. Images, Audio, Video, JSON, arbitrary binary -> Native binary blob in Hoard
  const meta = await drive.createBlobFile('hoard', file.name, bytes, mime, {
    folderPath: folderOr('/Uploads'),
  });
  return { kind: 'created', meta, label: file.name, targetApp: 'hoard' };
}

export async function downloadSingleFile(file: FileMeta, drive: DriveService): Promise<void> {
  if (file.storageKind === 'blob') {
    const blob = await drive.getBlob(file.id);
    if (!blob) return;
    triggerDownloadBlob(blob, file.name);
    return;
  }
  const doc = await drive.getDocument(file.id);
  const text = JSON.stringify(doc ?? {}, null, 2);
  triggerDownloadText(text, file.name, 'application/json;charset=utf-8');
}

export interface RichDocPreview {
  headline: string;
  subline?: string;
  stats: string[];
  excerptLines: string[];
  tablePreview?: string[][];
  slideTitles?: string[];
}

export function extractTipTapLines(node: unknown, limit = 14): string[] {
  const lines: string[] = [];
  const walk = (n: unknown) => {
    if (!n || typeof n !== 'object' || lines.length >= limit) return;
    const obj = n as { type?: string; text?: string; attrs?: Record<string, unknown>; content?: unknown[] };
    if (
      obj.type === 'heading' ||
      obj.type === 'paragraph' ||
      obj.type === 'codeBlock' ||
      obj.type === 'taskItem'
    ) {
      const text = collectText(obj).trim();
      if (text) {
        const prefix =
          obj.type === 'heading'
            ? '#'.repeat(Math.min(3, Math.max(1, Number(obj.attrs?.level ?? 1)))) + ' '
            : obj.type === 'taskItem'
              ? obj.attrs?.checked
                ? '☑ '
                : '☐ '
              : '';
        lines.push(`${prefix}${text}`);
      }
      return;
    }
    if (Array.isArray(obj.content)) {
      for (const child of obj.content) walk(child);
    }
  };
  walk(node);
  return lines;
}

function collectText(node: unknown): string {
  if (!node || typeof node !== 'object') return '';
  const obj = node as { text?: string; content?: unknown[] };
  if (typeof obj.text === 'string') return obj.text;
  if (Array.isArray(obj.content)) return obj.content.map(collectText).join('');
  return '';
}

export function buildRichDocPreview(file: FileMeta, data: unknown): RichDocPreview | null {
  if (!data || typeof data !== 'object') return null;

  switch (file.app) {
    case 'typo': {
      const doc = data as Partial<TypoDoc>;
      const lines = extractTipTapLines(doc.content, 12);
      const wordCount = lines.join(' ').split(/\s+/).filter(Boolean).length;
      const commentCount = Array.isArray(doc.comments) ? doc.comments.length : 0;
      return {
        headline: doc.title || cleanDisplayName(file.name),
        subline: doc.subtitle || undefined,
        stats: [
          `${lines.length} block${lines.length === 1 ? '' : 's'} shown`,
          `~${wordCount} words`,
          ...(commentCount > 0 ? [`${commentCount} comment${commentCount === 1 ? '' : 's'}`] : []),
        ],
        excerptLines: lines,
      };
    }

    case 'cellmate': {
      const wb = data as Partial<CellmateWorkbook>;
      const sheets = Array.isArray(wb.sheets) ? wb.sheets : [];
      const first = sheets[wb.activeSheet ?? 0] ?? sheets[0];
      const cellCount = sheets.reduce((sum, s) => sum + Object.keys(s.cells ?? {}).length, 0);
      const tablePreview: string[][] = [];
      if (first?.cells) {
        for (let r = 1; r <= 7; r++) {
          const row: string[] = [];
          let hasAny = false;
          for (let c = 0; c < 5; c++) {
            const colLetter = String.fromCharCode(65 + c);
            const val = first.cells[`${colLetter}${r}`]?.raw ?? '';
            if (val) hasAny = true;
            row.push(val);
          }
          if (hasAny) tablePreview.push(row);
        }
      }
      return {
        headline: wb.title || cleanDisplayName(file.name),
        subline: sheets.map((s) => s.name).join(' · ') || 'Empty workbook',
        stats: [
          `${sheets.length} sheet${sheets.length === 1 ? '' : 's'}`,
          `${cellCount} cell${cellCount === 1 ? '' : 's'}`,
        ],
        excerptLines: [],
        tablePreview,
      };
    }

    case 'slideways': {
      const deck = data as Partial<SlideDeck>;
      const slides = Array.isArray(deck.slides) ? deck.slides : [];
      const slideTitles = slides.map((s, idx) => {
        const heading = s.elements?.find((el) => el.kind === 'heading' && el.content.trim());
        const text = s.elements?.find((el) => el.content.trim());
        return `${idx + 1}. ${(heading?.content ?? text?.content ?? 'Untitled slide').split('\n')[0]}`;
      });
      return {
        headline: deck.title || cleanDisplayName(file.name),
        subline: `Theme: ${(deck.theme ?? 'minimal_light').replace(/_/g, ' ')}`,
        stats: [`${slides.length} slide${slides.length === 1 ? '' : 's'}`],
        excerptLines: slideTitles.slice(0, 8),
        slideTitles,
      };
    }

    case 'napkin': {
      const ws = data as Partial<NapkinWorkspace>;
      const notes = Array.isArray(ws.notes) ? ws.notes : [];
      const notebooks = Array.isArray(ws.notebooks) ? ws.notebooks : [];
      return {
        headline: cleanDisplayName(file.name),
        subline: `${notebooks.length} notebook${notebooks.length === 1 ? '' : 's'}`,
        stats: [`${notes.length} note${notes.length === 1 ? '' : 's'}`],
        excerptLines: notes
          .slice(0, 8)
          .map((n) => `${n.pinned ? '★ ' : ''}${n.title || 'Untitled note'} — ${n.notebook}`),
      };
    }

    case 'redtape': {
      const ws = data as Partial<FormWorkspace>;
      const forms = Array.isArray(ws.forms) ? ws.forms : [];
      const totalSubs = forms.reduce((sum, f) => sum + (f.submissions?.length ?? 0), 0);
      return {
        headline: cleanDisplayName(file.name),
        subline: `${forms.length} form${forms.length === 1 ? '' : 's'} · ${totalSubs} response${totalSubs === 1 ? '' : 's'}`,
        stats: [`${forms.length} forms`, `${totalSubs} responses`],
        excerptLines: forms.map(
          (f) => `${f.published ? '● Live' : '○ Draft'} — ${f.title} (${f.questions.length} Q · ${f.submissions.length} resp)`,
        ),
      };
    }

    case 'replyall': {
      const ws = data as Partial<MailWorkspace>;
      const threads = Array.isArray(ws.threads) ? ws.threads : [];
      const unread = threads.filter((t) => t.unread && t.folder === 'inbox').length;
      return {
        headline: cleanDisplayName(file.name),
        subline: `${threads.length} thread${threads.length === 1 ? '' : 's'} · ${unread} unread`,
        stats: [`${threads.length} threads`, `${unread} unread`],
        excerptLines: threads.slice(0, 7).map((t) => `${t.unread ? '● ' : ''}${t.subject}`),
      };
    }

    case 'overbook': {
      const ws = data as Partial<CalendarWorkspace>;
      const events = Array.isArray(ws.events) ? ws.events : [];
      return {
        headline: cleanDisplayName(file.name),
        subline: `${events.length} scheduled event${events.length === 1 ? '' : 's'}`,
        stats: [`${events.length} events`],
        excerptLines: events.slice(0, 7).map((ev) => `${ev.date} — ${ev.title}`),
      };
    }

    default:
      return null;
  }
}
