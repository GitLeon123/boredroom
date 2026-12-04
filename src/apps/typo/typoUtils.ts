import DOMPurify from 'dompurify';
import { marked } from 'marked';
import type { JSONContent } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import {
  JARGON_DETOX_DICTIONARY,
  formatTimeMinutes,
  nowIso,
  uid,
  type CalendarEvent,
  type CellmateWorkbook,
  type Slide,
  type SlideDeck,
  type SlideElement,
  type TypoDoc,
} from '@/core';
import { evaluateWorkbook } from '@/engines/formulas';
import { colIndexToLetter, parseRangeA1 } from '@/engines/formulas/types';
import { serializeCsv } from '@/engines/ooxml';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type TypoTemplateId = 'meeting-notes' | 'project-spec' | 'executive-brief' | 'rfc';

export interface TypoTemplateDef {
  id: TypoTemplateId;
  name: string;
  description: string;
  icon: string;
  defaultTitle: string;
  subtitle: string;
  fontFamily: 'sans' | 'serif' | 'mono';
  buildContent: () => JSONContent;
}

export interface OutlineHeading {
  id: string;
  level: 1 | 2 | 3;
  text: string;
  pos: number;
}

export interface DocStats {
  words: number;
  chars: number;
  readingMinutes: number;
  estimatedPages: number;
  checklistDone: number;
  checklistTotal: number;
}

export interface JargonMatch {
  id: string;
  from: number;
  to: number;
  matched: string;
  phrase: string;
  replacement: string;
  quip: string;
  context: string;
}

export interface FindMatch {
  from: number;
  to: number;
}

export interface EmbeddedChartPoint {
  label: string;
  value: number;
  color?: string;
}

export interface EmbeddedChartAttrs {
  fileId: string;
  sheetName: string;
  chartId: string;
  title: string;
  kind: 'bar' | 'line' | 'pie' | 'donut' | 'area';
  data: EmbeddedChartPoint[];
  refreshedAt: string;
}

export interface AvailableCellmateChart {
  fileId: string;
  fileName: string;
  sheetName: string;
  chartId: string;
  title: string;
  kind: 'bar' | 'line' | 'pie' | 'donut' | 'area';
  data: EmbeddedChartPoint[];
}

// ---------------------------------------------------------------------------
// Curated Color Palettes (Light + Dark Safe)
// ---------------------------------------------------------------------------

export const TYPO_TEXT_COLORS: readonly { label: string; value: string | null; swatch: string }[] = [
  { label: 'Default Ink', value: null, swatch: 'var(--text-primary)' },
  { label: 'Slate', value: '#64748B', swatch: '#64748B' },
  { label: 'Brown', value: '#92400E', swatch: '#92400E' },
  { label: 'Amber', value: '#C97A00', swatch: '#C97A00' },
  { label: 'Emerald', value: '#1D9A6C', swatch: '#1D9A6C' },
  { label: 'Ocean', value: '#0071E3', swatch: '#0071E3' },
  { label: 'Indigo', value: '#6366F1', swatch: '#6366F1' },
  { label: 'Crimson', value: '#D93025', swatch: '#D93025' },
  { label: 'Rose', value: '#DB2777', swatch: '#DB2777' },
];

export const TYPO_HIGHLIGHT_COLORS: readonly {
  label: string;
  value: string | null;
  swatch: string;
}[] = [
  { label: 'None', value: null, swatch: 'transparent' },
  { label: 'Butter', value: 'rgba(250, 204, 21, 0.32)', swatch: '#FDE047' },
  { label: 'Mint', value: 'rgba(52, 211, 153, 0.28)', swatch: '#6EE7B7' },
  { label: 'Sky', value: 'rgba(56, 189, 248, 0.28)', swatch: '#7DD3FC' },
  { label: 'Lavender', value: 'rgba(167, 139, 250, 0.28)', swatch: '#C4B5FD' },
  { label: 'Blush', value: 'rgba(244, 114, 182, 0.28)', swatch: '#F9A8D4' },
  { label: 'Peach', value: 'rgba(251, 146, 60, 0.28)', swatch: '#FDBA74' },
];

// ---------------------------------------------------------------------------
// Document Templates (Meeting Notes, Project Spec, Executive Brief, RFC)
// ---------------------------------------------------------------------------

function makeParagraph(text?: string): JSONContent {
  return text ? { type: 'paragraph', content: [{ type: 'text', text }] } : { type: 'paragraph' };
}

function makeHeading(level: 1 | 2 | 3, text: string): JSONContent {
  return { type: 'heading', attrs: { level }, content: [{ type: 'text', text }] };
}

function makeTaskList(items: { text: string; checked?: boolean }[]): JSONContent {
  return {
    type: 'taskList',
    content: items.map((item) => ({
      type: 'taskItem',
      attrs: { checked: Boolean(item.checked) },
      content: [makeParagraph(item.text)],
    })),
  };
}

function makeBulletList(items: string[]): JSONContent {
  return {
    type: 'bulletList',
    content: items.map((text) => ({
      type: 'listItem',
      content: [makeParagraph(text)],
    })),
  };
}

function makeTable(headers: string[], rows: string[][]): JSONContent {
  return {
    type: 'table',
    content: [
      {
        type: 'tableRow',
        content: headers.map((h) => ({
          type: 'tableHeader',
          content: [makeParagraph(h)],
        })),
      },
      ...rows.map((r) => ({
        type: 'tableRow',
        content: r.map((cell) => ({
          type: 'tableCell',
          content: [makeParagraph(cell)],
        })),
      })),
    ],
  };
}

export function buildMeetingTemplateNodes(title: string, attendees: string[] = []): JSONContent[] {
  const today = new Date().toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
  const attendeeLine = attendees.length > 0 ? attendees.join(', ') : 'Alex, Priya, Morgan';
  return [
    makeHeading(1, title || 'Meeting Notes'),
    {
      type: 'callout',
      attrs: { variant: 'info', icon: '📅' },
      content: [makeParagraph(`Date: ${today}  ·  Attendees: ${attendeeLine}  ·  Goal: Leave with clear owners and zero follow-up syncs.`)],
    },
    makeHeading(2, 'Agenda'),
    makeBulletList([
      'Review progress against weekly milestones',
      'Unblock top risks and cross-team dependencies',
      'Confirm owners and ship dates',
    ]),
    makeHeading(2, 'Key Decisions'),
    makeBulletList(['Document concrete decisions here with owner and rationale.']),
    makeHeading(2, 'Action Items'),
    makeTaskList([
      { text: 'Share summary and open questions in ReplyAll', checked: false },
      { text: 'Update Q4 budget figures in Cellmate', checked: false },
      { text: 'Protect deep-focus blocks in Overbook for next week', checked: false },
    ]),
  ];
}

export const TYPO_TEMPLATES: readonly TypoTemplateDef[] = [
  {
    id: 'meeting-notes',
    name: 'Meeting Notes',
    description: 'Dated callout, structured agenda, decisions log & action checklist.',
    icon: '📅',
    defaultTitle: 'Weekly Sync — Meeting Notes',
    subtitle: 'Decisions, open questions, and next steps.',
    fontFamily: 'sans',
    buildContent: () => ({
      type: 'doc',
      content: buildMeetingTemplateNodes('Meeting Summary', ['Alex Rivera', 'Priya Kapoor', 'Morgan Chen']),
    }),
  },
  {
    id: 'project-spec',
    name: 'Project Spec',
    description: 'Status banner, goals, in/out scope, 4-column milestone table & open questions.',
    icon: '📐',
    defaultTitle: 'Project Specification',
    subtitle: 'Scope, architecture milestones, and launch criteria.',
    fontFamily: 'sans',
    buildContent: () => ({
      type: 'doc',
      content: [
        {
          type: 'callout',
          attrs: { variant: 'tip', icon: '✅' },
          content: [makeParagraph('Status: Draft for Review  ·  Owner: Product Engineering  ·  Target Launch: Q4')],
        },
        makeHeading(1, '1. Problem & Goals'),
        makeParagraph('State the customer pain point clearly in two sentences, followed by measurable success criteria.'),
        makeHeading(2, 'In Scope'),
        makeBulletList([
          'Local-first persistence with sub-50ms interaction latency',
          'Full light & dark mode visual parity across every view',
          'Lossless import/export for standard document formats',
        ]),
        makeHeading(2, 'Out of Scope'),
        makeBulletList([
          'Cloud account walls or mandatory third-party telemetry',
          'Legacy toolbar clutter from 1997',
        ]),
        makeHeading(1, '2. Milestones'),
        makeTable(
          ['Milestone', 'Owner', 'Target Date', 'Status'],
          [
            ['Design & Spec Sign-off', 'Design Systems', 'Week 1', 'Complete'],
            ['Core Engine & Editor', 'Platform Team', 'Week 3', 'In Progress'],
            ['Cross-App QA & Polish', 'Product Ops', 'Week 4', 'Upcoming'],
          ],
        ),
        makeHeading(1, '3. Open Questions'),
        makeTaskList([
          { text: 'Confirm accessibility keyboard shortcuts with Design', checked: false },
          { text: 'Validate offline PWA caching budget under 6 MB', checked: false },
        ]),
      ],
    }),
  },
  {
    id: 'executive-brief',
    name: 'Executive Brief',
    description: 'Recommendation callout, strategic context, KPI table, risks & next steps.',
    icon: '📊',
    defaultTitle: 'Executive Brief — Q4 Initiative',
    subtitle: 'Recommendation, business impact, and resource overview.',
    fontFamily: 'serif',
    buildContent: () => ({
      type: 'doc',
      content: [
        {
          type: 'callout',
          attrs: { variant: 'note', icon: '📌' },
          content: [makeParagraph('Recommendation: Approve Phase 2 rollout to reduce weekly review cycle time by 35% with zero incremental SaaS spend.')],
        },
        makeHeading(1, 'Strategic Context'),
        makeParagraph('Teams spend an estimated 4.5 hours per week waiting on fragmented cloud tools and reconciling stale attachments. Consolidating workflows into a fast local-first workspace eliminates friction across documents, spreadsheets, and decks.'),
        makeHeading(1, 'Key Metrics'),
        makeTable(
          ['Metric', 'Baseline', 'Target', 'Expected Impact'],
          [
            ['Cycle Time', '4.2 days', '2.5 days', '-40% faster turnaround'],
            ['Internal NPS', '48', '74', '+26 points'],
            ['Operating Cost', '$18,400 / mo', '$0 / mo', '100% savings'],
          ],
        ),
        makeHeading(1, 'Risks & Mitigations'),
        makeBulletList([
          'Adoption curve — provide curated starter templates and 1-click import for .docx/.xlsx/.pdf.',
          'Backup hygiene — schedule weekly local ZIP exports directly from Hoard.',
        ]),
        makeHeading(1, 'Next Steps'),
        makeTaskList([
          { text: 'Sign off on Q4 pilot group by Friday', checked: false },
          { text: 'Present KPI slide deck in Slideways on Monday', checked: false },
        ]),
      ],
    }),
  },
  {
    id: 'rfc',
    name: 'RFC',
    description: 'Technical proposal with problem statement, code architecture, tradeoffs & rollout plan.',
    icon: '⚙️',
    defaultTitle: 'RFC-042: Local-First Storage Architecture',
    subtitle: 'Request for Comments — Proposal, alternatives, and migration plan.',
    fontFamily: 'sans',
    buildContent: () => ({
      type: 'doc',
      content: [
        {
          type: 'callout',
          attrs: { variant: 'warning', icon: '⚠️' },
          content: [makeParagraph('RFC Status: Open for Comments  ·  Review Window: 5 business days  ·  Author: Engineering')],
        },
        makeHeading(1, 'Context & Motivation'),
        makeParagraph('Describe the architectural bottleneck observed in production and why addressing it now unlocks reliability and speed.'),
        makeHeading(1, 'Proposed Design'),
        makeParagraph('Store metadata separately from document payloads and binary blobs so workspace listings stay instant regardless of attachment size.'),
        {
          type: 'codeBlock',
          attrs: { language: 'typescript' },
          content: [
            {
              type: 'text',
              text: `interface StorageLayout {\n  files: FileMeta;       // Lightweight index\n  documents: JsonPayload; // Debounced per-file writes\n  blobs: Uint8Array;      // Zero base64 overhead\n}`,
            },
          ],
        },
        makeHeading(1, 'Alternatives Considered'),
        makeTable(
          ['Option', 'Pros', 'Cons', 'Verdict'],
          [
            ['Single localStorage blob', 'Trivial API', '5 MB cap, main-thread stalls', 'Rejected'],
            ['Normalized IndexedDB', 'Binary support, async, scalable', 'Requires schema versioning', 'Selected'],
          ],
        ),
        makeHeading(1, 'Rollout Checklist'),
        makeTaskList([
          { text: 'Add unit tests for backup/restore roundtrip', checked: true },
          { text: 'Verify cross-tab BroadcastChannel synchronization', checked: false },
          { text: 'Publish migration notes in Team Handbook', checked: false },
        ]),
      ],
    }),
  },
];

export function createTypoDocFromTemplate(templateId: TypoTemplateId): TypoDoc {
  const def = TYPO_TEMPLATES.find((t) => t.id === templateId) ?? TYPO_TEMPLATES[0];
  return {
    schemaVersion: 2,
    title: def.defaultTitle,
    subtitle: def.subtitle,
    icon: def.icon,
    content: def.buildContent() as Record<string, unknown>,
    comments: [],
    pageMode: true,
    fontFamily: def.fontFamily,
    updatedAt: nowIso(),
  };
}

// ---------------------------------------------------------------------------
// Document Analysis (Outline, Checklists, Word/Char Stats)
// ---------------------------------------------------------------------------

export function extractOutlineFromPmDoc(pmDoc: ProseMirrorNode): OutlineHeading[] {
  const headings: OutlineHeading[] = [];
  let idx = 0;
  pmDoc.descendants((node, pos) => {
    if (node.type.name === 'heading') {
      const level = Math.min(3, Math.max(1, Number(node.attrs.level ?? 1))) as 1 | 2 | 3;
      const text = node.textContent.trim();
      headings.push({
        id: `h_${idx}_${pos}`,
        level,
        text: text || `Untitled Heading ${level}`,
        pos,
      });
      idx++;
      return false;
    }
    return true;
  });
  return headings;
}

export function countChecklistsInJson(content: Record<string, unknown> | undefined): {
  done: number;
  total: number;
} {
  let done = 0;
  let total = 0;
  const walk = (node: JSONContent | undefined) => {
    if (!node) return;
    if (node.type === 'taskItem') {
      total++;
      if (node.attrs?.checked) done++;
    }
    if (Array.isArray(node.content)) {
      for (const child of node.content) walk(child);
    }
  };
  walk(content as JSONContent | undefined);
  return { done, total };
}

export function computeDocStats(plainText: string, content: Record<string, unknown> | undefined): DocStats {
  const trimmed = plainText.trim();
  const words = trimmed ? trimmed.split(/\s+/).filter(Boolean).length : 0;
  const chars = plainText.length;
  const readingMinutes = words === 0 ? 0 : Math.max(1, Math.ceil(words / 220));
  const estimatedPages = words === 0 ? 1 : Math.max(1, Math.ceil(words / 450));
  const { done, total } = countChecklistsInJson(content);
  return {
    words,
    chars,
    readingMinutes,
    estimatedPages,
    checklistDone: done,
    checklistTotal: total,
  };
}

export function isTypoContentBlank(content: Record<string, unknown> | undefined): boolean {
  const root = content as JSONContent | undefined;
  if (!root || !Array.isArray(root.content) || root.content.length === 0) return true;
  if (root.content.length > 1) return false;
  const only = root.content[0];
  if (only.type !== 'paragraph') return false;
  if (!only.content || only.content.length === 0) return true;
  const txt = only.content.map((c) => c.text ?? '').join('').trim();
  return txt.length === 0;
}

// ---------------------------------------------------------------------------
// Find & Replace + Jargon Detox Scanning (ProseMirror exact positions!)
// ---------------------------------------------------------------------------

export function preserveCaseReplacement(original: string, replacement: string): string {
  if (!original || !replacement) return replacement;
  if (original === original.toUpperCase() && /[A-Z]/.test(original)) {
    return replacement.toUpperCase();
  }
  const first = original[0];
  if (first === first.toUpperCase() && first !== first.toLowerCase()) {
    return replacement[0].toUpperCase() + replacement.slice(1);
  }
  return replacement;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function findMatchesInPmDoc(
  pmDoc: ProseMirrorNode,
  query: string,
  matchCase = false,
): FindMatch[] {
  if (!query) return [];
  const matches: FindMatch[] = [];
  const needle = matchCase ? query : query.toLowerCase();

  pmDoc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    // Build concatenated text + char->pmPos map so matches spanning marks still resolve accurately!
    const chars: { ch: string; pmPos: number }[] = [];
    node.descendants((child, relPos) => {
      if (child.isText && child.text) {
        const base = pos + 1 + relPos;
        for (let i = 0; i < child.text.length; i++) {
          chars.push({ ch: child.text[i], pmPos: base + i });
        }
      }
      return true;
    });
    if (chars.length === 0) return false;
    const rawText = chars.map((c) => c.ch).join('');
    const haystack = matchCase ? rawText : rawText.toLowerCase();
    let idx = 0;
    while (idx <= haystack.length - needle.length) {
      const found = haystack.indexOf(needle, idx);
      if (found === -1) break;
      const from = chars[found].pmPos;
      const to = chars[found + needle.length - 1].pmPos + 1;
      matches.push({ from, to });
      idx = found + Math.max(1, needle.length);
    }
    return false;
  });

  return matches;
}

export function scanJargonInPmDoc(pmDoc: ProseMirrorNode): JargonMatch[] {
  const findings: JargonMatch[] = [];
  let counter = 0;

  pmDoc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    const chars: { ch: string; pmPos: number }[] = [];
    node.descendants((child, relPos) => {
      if (child.isText && child.text) {
        const base = pos + 1 + relPos;
        for (let i = 0; i < child.text.length; i++) {
          chars.push({ ch: child.text[i], pmPos: base + i });
        }
      }
      return true;
    });
    if (chars.length === 0) return false;
    const rawText = chars.map((c) => c.ch).join('');

    for (const entry of JARGON_DETOX_DICTIONARY) {
      const re = new RegExp(`\\b${escapeRegExp(entry.phrase)}\\b`, 'gi');
      let m: RegExpExecArray | null;
      while ((m = re.exec(rawText)) !== null) {
        const startIdx = m.index;
        const endIdx = startIdx + m[0].length;
        const from = chars[startIdx].pmPos;
        const to = chars[endIdx - 1].pmPos + 1;
        const ctxStart = Math.max(0, startIdx - 24);
        const ctxEnd = Math.min(rawText.length, endIdx + 24);
        const prefix = ctxStart > 0 ? '…' : '';
        const suffix = ctxEnd < rawText.length ? '…' : '';
        findings.push({
          id: `jargon_${counter++}_${from}`,
          from,
          to,
          matched: m[0],
          phrase: entry.phrase,
          replacement: preserveCaseReplacement(m[0], entry.replacement),
          quip: entry.quip,
          context: `${prefix}${rawText.slice(ctxStart, ctxEnd).trim()}${suffix}`,
        });
      }
    }
    return false;
  });

  findings.sort((a, b) => a.from - b.from);
  return findings;
}

// ---------------------------------------------------------------------------
// Markdown <-> TipTap JSON / HTML Conversion
// ---------------------------------------------------------------------------

function serializeInlineMarks(node: JSONContent): string {
  if (node.type === 'hardBreak') return '  \n';
  if (node.type !== 'text') {
    return Array.isArray(node.content) ? node.content.map(serializeInlineMarks).join('') : '';
  }
  let text = node.text ?? '';
  const marks = node.marks ?? [];
  for (const mk of marks) {
    switch (mk.type) {
      case 'code':
        text = `\`${text.replace(/`/g, '\\`')}\``;
        break;
      case 'bold':
        text = `**${text}**`;
        break;
      case 'italic':
        text = `*${text}*`;
        break;
      case 'strike':
        text = `~~${text}~~`;
        break;
      case 'underline':
        text = `<u>${text}</u>`;
        break;
      case 'subscript':
        text = `<sub>${text}</sub>`;
        break;
      case 'superscript':
        text = `<sup>${text}</sup>`;
        break;
      case 'highlight':
        text = `==${text}==`;
        break;
      case 'link': {
        const href = typeof mk.attrs?.href === 'string' ? mk.attrs.href : '';
        if (href) text = `[${text}](${href})`;
        break;
      }
      default:
        break;
    }
  }
  return text;
}

function serializeNodeToMarkdown(node: JSONContent, indent = ''): string {
  switch (node.type) {
    case 'heading': {
      const level = Math.min(3, Math.max(1, Number(node.attrs?.level ?? 1)));
      const inner = (node.content ?? []).map(serializeInlineMarks).join('');
      return `${'#'.repeat(level)} ${inner}\n`;
    }
    case 'paragraph': {
      const inner = (node.content ?? []).map(serializeInlineMarks).join('');
      return `${indent}${inner}\n`;
    }
    case 'bulletList': {
      return (
        (node.content ?? [])
          .map((item) => {
            const parts = (item.content ?? []).map((child, idx) =>
              idx === 0
                ? `${indent}- ${(child.content ?? []).map(serializeInlineMarks).join('')}`
                : serializeNodeToMarkdown(child, `${indent}  `).trimEnd(),
            );
            return parts.join('\n');
          })
          .join('\n') + '\n'
      );
    }
    case 'orderedList': {
      return (
        (node.content ?? [])
          .map((item, idx) => {
            const parts = (item.content ?? []).map((child, cIdx) =>
              cIdx === 0
                ? `${indent}${idx + 1}. ${(child.content ?? []).map(serializeInlineMarks).join('')}`
                : serializeNodeToMarkdown(child, `${indent}   `).trimEnd(),
            );
            return parts.join('\n');
          })
          .join('\n') + '\n'
      );
    }
    case 'taskList': {
      return (
        (node.content ?? [])
          .map((item) => {
            const mark = item.attrs?.checked ? 'x' : ' ';
            const first = item.content?.[0];
            const text = (first?.content ?? []).map(serializeInlineMarks).join('');
            return `${indent}- [${mark}] ${text}`;
          })
          .join('\n') + '\n'
      );
    }
    case 'blockquote': {
      const inner = (node.content ?? [])
        .map((c) => serializeNodeToMarkdown(c).trimEnd())
        .join('\n');
      return (
        inner
          .split('\n')
          .map((line) => `> ${line}`)
          .join('\n') + '\n'
      );
    }
    case 'callout': {
      const icon = typeof node.attrs?.icon === 'string' ? node.attrs.icon : '💡';
      const inner = (node.content ?? [])
        .map((c) => serializeNodeToMarkdown(c).trimEnd())
        .join('\n');
      return (
        inner
          .split('\n')
          .map((line, i) => (i === 0 ? `> ${icon} ${line}` : `> ${line}`))
          .join('\n') + '\n'
      );
    }
    case 'codeBlock': {
      const lang = typeof node.attrs?.language === 'string' ? node.attrs.language : '';
      const code = (node.content ?? []).map((c) => c.text ?? '').join('');
      return `\`\`\`${lang}\n${code}\n\`\`\`\n`;
    }
    case 'horizontalRule':
      return `---\n`;
    case 'image': {
      const alt = typeof node.attrs?.alt === 'string' ? node.attrs.alt : typeof node.attrs?.caption === 'string' ? node.attrs.caption : 'Image';
      const src = typeof node.attrs?.src === 'string' ? node.attrs.src : '';
      return src ? `![${alt}](${src})\n` : '';
    }
    case 'embeddedChart': {
      const title = typeof node.attrs?.title === 'string' ? node.attrs.title : 'Embedded Chart';
      const data = Array.isArray(node.attrs?.data) ? (node.attrs.data as EmbeddedChartPoint[]) : [];
      if (data.length === 0) return `> 📊 ${title}\n`;
      const rows = data.map((d) => `| ${d.label} | ${d.value} |`).join('\n');
      return `### ${title}\n\n| Label | Value |\n| --- | --- |\n${rows}\n`;
    }
    case 'table': {
      const rows = node.content ?? [];
      if (rows.length === 0) return '';
      const matrix = rows.map((row) =>
        (row.content ?? []).map((cell) =>
          (cell.content ?? [])
            .map((p) => (p.content ?? []).map(serializeInlineMarks).join(''))
            .join(' ')
            .replace(/\|/g, '\\|'),
        ),
      );
      const colCount = Math.max(1, ...matrix.map((r) => r.length));
      const pad = (r: string[]) => Array.from({ length: colCount }, (_, i) => r[i] ?? '');
      const header = pad(matrix[0]);
      const sep = Array.from({ length: colCount }, () => '---');
      const body = matrix.slice(1).map(pad);
      return [
        `| ${header.join(' | ')} |`,
        `| ${sep.join(' | ')} |`,
        ...body.map((r) => `| ${r.join(' | ')} |`),
      ].join('\n') + '\n';
    }
    default:
      return Array.isArray(node.content)
        ? node.content.map((c) => serializeNodeToMarkdown(c, indent)).join('\n')
        : '';
  }
}

export function tipTapToMarkdown(doc: TypoDoc): string {
  const parts: string[] = [];
  if (doc.title?.trim()) {
    parts.push(`# ${doc.title.trim()}`);
  }
  if (doc.subtitle?.trim()) {
    parts.push(`_${doc.subtitle.trim()}_`);
  }
  const root = doc.content as JSONContent | undefined;
  if (root && Array.isArray(root.content)) {
    for (const block of root.content) {
      const md = serializeNodeToMarkdown(block).trimEnd();
      if (md) parts.push(md);
    }
  }
  return parts.join('\n\n') + '\n';
}

export function sanitizeHtmlForTypo(rawHtml: string): string {
  // Defensive pre-strip ensures <script>/<iframe>/event handlers are eliminated across all DOM engines
  const preStripped = rawHtml
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<iframe\b[^>]*>[\s\S]*?<\/iframe>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');

  if (typeof DOMPurify?.sanitize === 'function' && DOMPurify.isSupported) {
    return DOMPurify.sanitize(preStripped, {
      ADD_ATTR: ['data-type', 'data-checked', 'data-variant', 'data-icon', 'target', 'rel'],
      FORBID_TAGS: ['script', 'iframe', 'object', 'embed'],
    });
  }
  return preStripped;
}

export function markdownToSanitizedHtml(markdown: string): string {
  const rawHtml = marked.parse(markdown, { gfm: true, breaks: false });
  const htmlStr = typeof rawHtml === 'string' ? rawHtml : '';

  // Convert GFM checkbox lists into TipTap TaskList / TaskItem structure
  const converted = htmlStr.replace(
    /<ul>([\s\S]*?)<\/ul>/g,
    (full, inner: string) => {
      if (!/<input[^>]*type="checkbox"/i.test(inner)) return full;
      const items = inner.replace(
        /<li>\s*<input([^>]*type="checkbox"[^>]*)>\s*([\s\S]*?)<\/li>/gi,
        (_m, attrs: string, body: string) => {
          const checked = /\bchecked\b/i.test(attrs);
          const cleanBody = body.replace(/^<p>|<\/p>$/g, '').trim();
          return `<li data-type="taskItem" data-checked="${checked ? 'true' : 'false'}"><label><input type="checkbox"${checked ? ' checked="checked"' : ''}></label><div><p>${cleanBody}</p></div></li>`;
        },
      );
      return `<ul data-type="taskList">${items}</ul>`;
    },
  );

  return sanitizeHtmlForTypo(converted);
}

export function plainTextToTipTapJson(text: string): JSONContent {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const blocks: JSONContent[] = [];
  for (const line of lines) {
    if (line.trim() === '') {
      blocks.push({ type: 'paragraph' });
    } else {
      blocks.push(makeParagraph(line));
    }
  }
  return {
    type: 'doc',
    content: blocks.length > 0 ? blocks : [{ type: 'paragraph' }],
  };
}

export function tipTapToStyledHtml(doc: TypoDoc, bodyHtml: string): string {
  const fontStack =
    doc.fontFamily === 'serif'
      ? "'Source Serif 4', Georgia, serif"
      : doc.fontFamily === 'mono'
        ? "'JetBrains Mono', ui-monospace, monospace"
        : "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";

  const escapedTitle = escapeHtml(doc.title || 'Untitled document');
  const escapedSub = doc.subtitle ? `<p class="subtitle">${escapeHtml(doc.subtitle)}</p>` : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${escapedTitle}</title>
<style>
  body { font-family: ${fontStack}; color: #1d1d1f; background: #ffffff; margin: 0; padding: 48px 24px; line-height: 1.65; }
  main { max-width: 740px; margin: 0 auto; }
  h1.doc-title { font-size: 32px; letter-spacing: -0.025em; margin: 0 0 6px; }
  p.subtitle { font-size: 16px; color: #5c5b57; margin: 0 0 24px; }
  hr.title-rule { border: 0; border-top: 1px solid #e5e5e0; margin: 0 0 28px; }
  h1 { font-size: 24px; margin: 28px 0 10px; }
  h2 { font-size: 19px; margin: 24px 0 8px; }
  h3 { font-size: 16px; margin: 18px 0 6px; }
  p { margin: 0 0 12px; }
  blockquote { border-left: 3px solid #0071e3; margin: 16px 0; padding: 6px 16px; color: #5c5b57; font-style: italic; }
  pre { background: #f6f6f4; border: 1px solid #e5e5e0; border-radius: 8px; padding: 14px 16px; overflow-x: auto; font-family: 'JetBrains Mono', monospace; font-size: 13px; }
  code { background: #f3f3f1; padding: 2px 5px; border-radius: 4px; font-family: 'JetBrains Mono', monospace; font-size: 0.9em; }
  pre code { background: transparent; padding: 0; }
  table { border-collapse: collapse; width: 100%; margin: 16px 0; }
  th, td { border: 1px solid #dcdcd7; padding: 8px 12px; text-align: left; }
  th { background: #f6f6f4; font-weight: 600; }
  img { max-width: 100%; border-radius: 8px; }
  ul[data-type="taskList"] { list-style: none; padding-left: 0; }
  ul[data-type="taskList"] li { display: flex; gap: 8px; align-items: flex-start; margin: 4px 0; }
  div[data-type="callout"] { background: #f5f7fa; border: 1px solid #dce3ec; border-left: 3px solid #0071e3; border-radius: 8px; padding: 12px 16px; margin: 16px 0; }
</style>
</head>
<body>
<main>
  <h1 class="doc-title">${escapedTitle}</h1>
  ${escapedSub}
  <hr class="title-rule" />
  ${bodyHtml}
</main>
</body>
</html>`;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// ---------------------------------------------------------------------------
// Cross-App Export Converters (Slideways Deck & Cellmate CSV)
// ---------------------------------------------------------------------------

function extractPlainTextFromJson(node: JSONContent | undefined): string {
  if (!node) return '';
  if (typeof node.text === 'string') return node.text;
  if (node.type === 'hardBreak') return '\n';
  if (!Array.isArray(node.content)) return '';
  return node.content.map(extractPlainTextFromJson).join('');
}

export function extractFirstTableAsCsv(content: Record<string, unknown> | undefined): {
  csv: string;
  rows: string[][];
} | null {
  const root = content as JSONContent | undefined;
  let foundTable: JSONContent | null = null;

  const findTable = (node: JSONContent | undefined) => {
    if (!node || foundTable) return;
    if (node.type === 'table') {
      foundTable = node;
      return;
    }
    if (Array.isArray(node.content)) {
      for (const child of node.content) findTable(child);
    }
  };
  findTable(root);

  if (!foundTable) return null;
  const tbl = foundTable as JSONContent;
  const rows: string[][] = (tbl.content ?? []).map((row) =>
    (row.content ?? []).map((cell) => extractPlainTextFromJson(cell).trim()),
  );
  if (rows.length === 0) return null;
  return { csv: serializeCsv(rows), rows };
}

export function typoDocToSlideDeck(doc: TypoDoc): SlideDeck {
  const slides: Slide[] = [];
  const docTitle = doc.title?.trim() || 'Untitled Presentation';

  // Slide 1: Cover Slide
  slides.push({
    id: uid('slide'),
    layout: 'title',
    speakerNotes: `Generated from Typo document "${docTitle}".`,
    elements: [
      {
        id: uid('el'),
        kind: 'pill_badge',
        x: 380,
        y: 120,
        w: 200,
        h: 32,
        rotation: 0,
        content: 'FROM TYPO DOC',
        fillColor: '#EFF6FF',
        textColor: '#0071E3',
        fontSize: 12,
        align: 'center',
        bold: true,
        opacity: 100,
      },
      {
        id: uid('el'),
        kind: 'heading',
        x: 72,
        y: 175,
        w: 816,
        h: 100,
        rotation: 0,
        content: docTitle,
        fontSize: 48,
        align: 'center',
        bold: true,
        opacity: 100,
      },
      {
        id: uid('el'),
        kind: 'text',
        x: 140,
        y: 288,
        w: 680,
        h: 64,
        rotation: 0,
        content: doc.subtitle?.trim() || 'Key sections, highlights, and action items',
        fontSize: 20,
        align: 'center',
        opacity: 78,
      },
    ],
  });

  // Group content blocks by H1 / H2 headings
  const root = doc.content as JSONContent | undefined;
  const blocks = Array.isArray(root?.content) ? root.content : [];

  interface SectionBucket {
    heading: string;
    bullets: string[];
    quote?: string;
    tableRows?: string[][];
    chart?: EmbeddedChartAttrs;
  }

  const sections: SectionBucket[] = [];
  let current: SectionBucket | null = null;

  const ensureSection = (fallbackTitle: string): SectionBucket => {
    if (!current) {
      current = { heading: fallbackTitle, bullets: [] };
      sections.push(current);
    }
    return current;
  };

  for (const block of blocks) {
    if (block.type === 'heading') {
      const text = extractPlainTextFromJson(block).trim();
      if (!text) continue;
      const level = Number(block.attrs?.level ?? 1);
      if (level <= 2) {
        current = { heading: text, bullets: [] };
        sections.push(current);
      } else {
        ensureSection('Key Points').bullets.push(text);
      }
      continue;
    }

    if (block.type === 'paragraph') {
      const text = extractPlainTextFromJson(block).trim();
      if (text) ensureSection('Overview').bullets.push(text);
      continue;
    }

    if (block.type === 'bulletList' || block.type === 'orderedList' || block.type === 'taskList') {
      const sec = ensureSection('Action Items');
      for (const item of block.content ?? []) {
        const txt = extractPlainTextFromJson(item).trim();
        if (txt) {
          const prefix = block.type === 'taskList' ? (item.attrs?.checked ? '✓ ' : '☐ ') : '';
          sec.bullets.push(`${prefix}${txt}`);
        }
      }
      continue;
    }

    if (block.type === 'blockquote' || block.type === 'callout') {
      const text = extractPlainTextFromJson(block).trim();
      if (text) {
        const sec = ensureSection('Highlight');
        if (!sec.quote && block.type === 'blockquote') {
          sec.quote = text;
        } else {
          sec.bullets.push(text);
        }
      }
      continue;
    }

    if (block.type === 'table') {
      const rows = (block.content ?? []).map((row) =>
        (row.content ?? []).map((cell) => extractPlainTextFromJson(cell).trim()),
      );
      if (rows.length > 0) {
        ensureSection('Data Snapshot').tableRows = rows;
      }
      continue;
    }

    if (block.type === 'embeddedChart' && block.attrs) {
      ensureSection(String(block.attrs.title ?? 'Metrics')).chart =
        block.attrs as unknown as EmbeddedChartAttrs;
    }
  }

  for (const sec of sections) {
    if (sec.quote && sec.bullets.length === 0 && !sec.tableRows && !sec.chart) {
      slides.push({
        id: uid('slide'),
        layout: 'quote',
        speakerNotes: sec.heading,
        elements: [
          {
            id: uid('el'),
            kind: 'heading',
            x: 84,
            y: 145,
            w: 792,
            h: 200,
            rotation: 0,
            content: sec.quote,
            fontSize: 32,
            align: 'center',
            italic: true,
            opacity: 95,
          },
          {
            id: uid('el'),
            kind: 'text',
            x: 180,
            y: 365,
            w: 600,
            h: 44,
            rotation: 0,
            content: `— ${sec.heading}`,
            fontSize: 18,
            align: 'center',
            opacity: 70,
          },
        ],
      });
      continue;
    }

    const elements: SlideElement[] = [
      {
        id: uid('el'),
        kind: 'heading',
        x: 64,
        y: 44,
        w: 832,
        h: 64,
        rotation: 0,
        content: sec.heading,
        fontSize: 34,
        align: 'left',
        bold: true,
        opacity: 100,
      },
    ];

    if (sec.chart && Array.isArray(sec.chart.data) && sec.chart.data.length > 0) {
      elements.push({
        id: uid('el'),
        kind: 'chart',
        x: 64,
        y: 126,
        w: 832,
        h: 350,
        rotation: 0,
        content: '',
        fontSize: 14,
        align: 'left',
        opacity: 100,
        chartConfig: {
          kind: sec.chart.kind,
          title: sec.chart.title,
          data: sec.chart.data,
          linkedSheet: sec.chart.fileId
            ? {
                fileId: sec.chart.fileId,
                sheetName: sec.chart.sheetName,
                chartId: sec.chart.chartId,
              }
            : undefined,
        },
      });
    } else if (sec.tableRows && sec.tableRows.length > 0) {
      elements.push({
        id: uid('el'),
        kind: 'table',
        x: 64,
        y: 132,
        w: 832,
        h: Math.min(340, Math.max(160, sec.tableRows.length * 52)),
        rotation: 0,
        content: '',
        fontSize: 15,
        align: 'left',
        opacity: 100,
        tableRows: sec.tableRows,
      });
    } else if (sec.bullets.length > 0) {
      elements.push({
        id: uid('el'),
        kind: 'bullet_list',
        x: 64,
        y: 134,
        w: 832,
        h: 340,
        rotation: 0,
        content: sec.bullets.slice(0, 8).join('\n'),
        fontSize: 21,
        align: 'left',
        opacity: 94,
      });
    }

    slides.push({
      id: uid('slide'),
      layout: sec.chart ? 'chart_metric' : 'title_body',
      speakerNotes: sec.quote ? `Quote: ${sec.quote}` : '',
      elements,
    });
  }

  return {
    schemaVersion: 2,
    title: docTitle,
    theme: 'minimal_light',
    transition: 'fade',
    slides,
    updatedAt: nowIso(),
  };
}

// ---------------------------------------------------------------------------
// Cellmate Chart Discovery & Live Refresh
// ---------------------------------------------------------------------------

const CHART_SERIES_PALETTE = ['#0071E3', '#1D9A6C', '#D97706', '#4F46E5', '#BE185D', '#0284C7'];

function readRangeValues(
  sheetName: string,
  rangeStr: string,
  displayMap: Map<string, string>,
  rawCells: Record<string, { raw: string }>,
): string[] {
  const parsed = parseRangeA1(rangeStr);
  if (!parsed) return [];
  const targetSheet = parsed.sheet ?? sheetName;
  const values: string[] = [];
  for (let r = parsed.start.row; r <= parsed.end.row; r++) {
    for (let c = parsed.start.col; c <= parsed.end.col; c++) {
      const ref = `${colIndexToLetter(c)}${r + 1}`;
      const val =
        displayMap.get(`${targetSheet}!${ref}`) ??
        displayMap.get(ref) ??
        rawCells[ref]?.raw ??
        '';
      values.push(val);
    }
  }
  return values;
}

function parseDisplayNumber(text: string): number {
  const cleaned = text.replace(/[$,€£%\s,]/g, '');
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

export function extractChartsFromWorkbook(
  fileId: string,
  fileName: string,
  workbook: CellmateWorkbook,
): AvailableCellmateChart[] {
  const { displayMap } = evaluateWorkbook(workbook);
  const out: AvailableCellmateChart[] = [];

  for (const sheet of workbook.sheets) {
    for (const chart of sheet.charts ?? []) {
      const labels = readRangeValues(sheet.name, chart.labelRange, displayMap, sheet.cells);
      const firstSeries = chart.seriesRanges?.[0];
      const rawVals = firstSeries
        ? readRangeValues(sheet.name, firstSeries.range, displayMap, sheet.cells)
        : [];

      const data: EmbeddedChartPoint[] = labels.map((label, idx) => ({
        label: label || `Item ${idx + 1}`,
        value: parseDisplayNumber(rawVals[idx] ?? '0'),
        color:
          chart.kind === 'pie' || chart.kind === 'donut'
            ? CHART_SERIES_PALETTE[idx % CHART_SERIES_PALETTE.length]
            : firstSeries?.color ?? CHART_SERIES_PALETTE[0],
      }));

      const normalizedKind: AvailableCellmateChart['kind'] =
        chart.kind === 'stackedBar' || chart.kind === 'scatter' ? 'bar' : chart.kind;

      out.push({
        fileId,
        fileName,
        sheetName: sheet.name,
        chartId: chart.id,
        title: chart.title || `${sheet.name} Chart`,
        kind: normalizedKind,
        data,
      });
    }

    // If a sheet has no explicit SheetChart but has a 2-column label/value table in A2:B..., offer an auto-detected chart!
    if ((sheet.charts ?? []).length === 0) {
      const autoData: EmbeddedChartPoint[] = [];
      for (let r = 2; r <= 12; r++) {
        const lbl = (displayMap.get(`${sheet.name}!A${r}`) ?? sheet.cells[`A${r}`]?.raw ?? '').trim();
        const rawV = (displayMap.get(`${sheet.name}!B${r}`) ?? sheet.cells[`B${r}`]?.raw ?? '').trim();
        if (!lbl || !rawV) continue;
        if (/^(total|summary|average)/i.test(lbl)) continue;
        const num = parseDisplayNumber(rawV);
        if (num !== 0) {
          autoData.push({
            label: lbl,
            value: num,
            color: CHART_SERIES_PALETTE[autoData.length % CHART_SERIES_PALETTE.length],
          });
        }
      }
      if (autoData.length >= 2) {
        out.push({
          fileId,
          fileName,
          sheetName: sheet.name,
          chartId: `auto_${sheet.id}`,
          title: `${sheet.name} — Live Summary`,
          kind: 'bar',
          data: autoData,
        });
      }
    }
  }

  return out;
}

// ---------------------------------------------------------------------------
// Overbook Today's Agenda Builder
// ---------------------------------------------------------------------------

export function buildOverbookAgendaNodes(
  events: readonly CalendarEvent[],
  todayKey: string,
  timeFormat: '12h' | '24h' = '12h',
): JSONContent[] {
  const todaysEvents = events
    .filter((ev) => ev.date === todayKey)
    .sort((a, b) => a.startMinutes - b.startMinutes);

  const label = new Date(`${todayKey}T12:00:00`).toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
  });

  if (todaysEvents.length === 0) {
    return [
      makeHeading(2, `Today's Agenda — ${label}`),
      {
        type: 'callout',
        attrs: { variant: 'tip', icon: '📅' },
        content: [makeParagraph('No events scheduled in Overbook today — uninterrupted deep focus unlocked.')],
      },
    ];
  }

  return [
    makeHeading(2, `Today's Agenda — ${label}`),
    makeTaskList(
      todaysEvents.map((ev) => {
        const timeStr = ev.allDay
          ? 'All day'
          : `${formatTimeMinutes(ev.startMinutes, timeFormat)}–${formatTimeMinutes(ev.startMinutes + ev.durationMinutes, timeFormat)}`;
        const loc = ev.location ? ` · ${ev.location}` : '';
        const people =
          ev.attendees.length > 0
            ? ` (${ev.attendees.map((a) => a.name || a.email).slice(0, 3).join(', ')})`
            : '';
        return {
          text: `${timeStr} — ${ev.title}${loc}${people}`,
          checked: false,
        };
      }),
    ),
  ];
}
