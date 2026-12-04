import DOMPurify from 'dompurify';
import { marked } from 'marked';
import type { JSONContent } from '@tiptap/core';
import { nowIso, uid, type NapkinNote, type Slide, type SlideDeck } from '@/core';

// ---------------------------------------------------------------------------
// Wikilink & Heading Extractors
// ---------------------------------------------------------------------------

function stripCodeBlocks(md: string): string {
  return md
    .replace(/```[\s\S]*?```/g, '')
    .replace(/`[^`\n]*`/g, '');
}

export function extractWikilinks(markdown: string): string[] {
  const cleaned = stripCodeBlocks(markdown);
  const re = /\[\[([^[\]\n|]+)(?:\|[^[\]\n]+)?\]\]/g;
  const seen = new Set<string>();
  const out: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = re.exec(cleaned)) !== null) {
    const target = match[1].trim();
    if (!target) continue;
    const key = target.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(target);
    }
  }
  return out;
}

export interface TocHeading {
  id: string;
  level: 1 | 2 | 3;
  text: string;
  index: number;
}

export function extractHeadings(markdown: string): TocHeading[] {
  const lines = markdown.split(/\r?\n/);
  const headings: TocHeading[] = [];
  let inFence = false;
  let index = 0;

  for (const line of lines) {
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const match = /^(#{1,3})\s+(.+?)\s*#*$/.exec(line);
    if (match) {
      const level = match[1].length as 1 | 2 | 3;
      const text = match[2]
        .replace(/\[\[([^[\]|]+)(?:\|([^[\]]+))?\]\]/g, (_, t: string, a?: string) => a || t)
        .replace(/[*_`~=]/g, '')
        .trim();
      if (text) {
        headings.push({ id: `nk-h-${index}`, level, text, index });
        index++;
      }
    }
  }
  return headings;
}

export function extractSnippet(markdown: string, maxLen = 96): string {
  const plain = markdown
    .replace(/```[\s\S]*?```/g, ' [code] ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/\[\[([^[\]|]+)(?:\|([^[\]]+))?\]\]/g, (_, t: string, a?: string) => a || t)
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^>\s?/gm, '')
    .replace(/^[-*+]\s+\[[ xX]\]\s*/gm, '')
    .replace(/^[-*+]\s+/gm, '')
    .replace(/^\d+\.\s+/gm, '')
    .replace(/==([^=]+)==/g, '$1')
    .replace(/[*_`~]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!plain) return '';
  return plain.length <= maxLen ? plain : `${plain.slice(0, maxLen - 1).trimEnd()}…`;
}

export function countWords(
  title: string,
  markdown: string,
  checklist: readonly { text: string }[] = [],
): number {
  const joined = [
    title,
    markdown.replace(/!\[[^\]]*\]\([^)]*\)/g, ' '),
    ...checklist.map((c) => c.text),
  ].join(' ');
  const tokens = joined
    .replace(/[#*_`~[\]()>|]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  return tokens.length;
}

// ---------------------------------------------------------------------------
// Markdown -> TipTap HTML Conversion
// ---------------------------------------------------------------------------

function escapeHtmlAttr(val: string): string {
  return val
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeHtmlText(val: string): string {
  return val.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function preprocessInlineSyntax(markdown: string): string {
  // Split around fenced code blocks and inline code so we never rewrite syntax inside code
  const segments = markdown.split(/(```[\s\S]*?```|`[^`\n]+`)/g);
  return segments
    .map((seg, idx) => {
      if (idx % 2 === 1) return seg;
      let next = seg.replace(
        /\[\[([^[\]\n|]+)(?:\|([^[\]\n]+))?\]\]/g,
        (_m, targetRaw: string, aliasRaw?: string) => {
          const target = targetRaw.trim();
          const label = (aliasRaw ?? target).trim();
          return `<span data-wikilink="${escapeHtmlAttr(target)}">${escapeHtmlText(label)}</span>`;
        },
      );
      next = next.replace(/==([^=\n]+)==/g, '<mark>$1</mark>');
      return next;
    })
    .join('');
}

function convertTaskListsToTipTap(html: string): string {
  if (typeof DOMParser === 'undefined') return html;
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const lists = Array.from(doc.querySelectorAll('ul'));

  for (const ul of lists) {
    const items = Array.from(ul.children).filter((el) => el.tagName === 'LI');
    const isTaskList =
      items.length > 0 &&
      items.every((li) => {
        const firstInput = li.querySelector(':scope > input[type="checkbox"], :scope > p > input[type="checkbox"]');
        return Boolean(firstInput);
      });

    if (!isTaskList) continue;
    ul.setAttribute('data-type', 'taskList');
    for (const li of items) {
      const cb = li.querySelector(':scope > input[type="checkbox"], :scope > p > input[type="checkbox"]') as HTMLInputElement | null;
      const checked = cb ? cb.hasAttribute('checked') : false;
      if (cb) cb.remove();
      li.setAttribute('data-type', 'taskItem');
      li.setAttribute('data-checked', checked ? 'true' : 'false');
    }
  }
  return doc.body.innerHTML;
}

export function markdownToHtml(markdown: string): string {
  if (!markdown.trim()) return '<p></p>';
  const preprocessed = preprocessInlineSyntax(markdown);
  const rawHtml = marked.parse(preprocessed, { gfm: true, breaks: false, async: false }) as string;
  const withTasks = convertTaskListsToTipTap(rawHtml);
  return DOMPurify.sanitize(withTasks, {
    ADD_ATTR: ['data-wikilink', 'data-type', 'data-checked', 'colspan', 'rowspan', 'target'],
    ALLOW_DATA_ATTR: true,
  });
}

// ---------------------------------------------------------------------------
// TipTap ProseMirror JSON -> Clean Canonical Markdown Serializer
// ---------------------------------------------------------------------------

function serializeMarks(text: string, marks?: JSONContent['marks']): string {
  if (!marks || marks.length === 0) return text;
  let out = text;

  const hasCode = marks.some((m) => m.type === 'code');
  if (hasCode) {
    const tick = out.includes('`') ? '``' : '`';
    out = `${tick}${out}${tick}`;
  }

  for (const mark of marks) {
    switch (mark.type) {
      case 'bold':
        out = `**${out}**`;
        break;
      case 'italic':
        out = `*${out}*`;
        break;
      case 'strike':
        out = `~~${out}~~`;
        break;
      case 'highlight':
        out = `==${out}==`;
        break;
      case 'underline':
        out = `<u>${out}</u>`;
        break;
      case 'link': {
        const href = typeof mark.attrs?.href === 'string' ? mark.attrs.href : '';
        if (href) {
          out = `[${out}](${href})`;
        }
        break;
      }
      default:
        break;
    }
  }
  return out;
}

function serializeInline(nodes?: JSONContent[]): string {
  if (!nodes || nodes.length === 0) return '';
  return nodes
    .map((node) => {
      if (node.type === 'text') {
        return serializeMarks(node.text ?? '', node.marks);
      }
      if (node.type === 'wikilink') {
        const target = typeof node.attrs?.target === 'string' ? node.attrs.target.trim() : '';
        return target ? `[[${target}]]` : '';
      }
      if (node.type === 'hardBreak') {
        return '  \n';
      }
      if (node.type === 'image') {
        const src = typeof node.attrs?.src === 'string' ? node.attrs.src : '';
        const alt = typeof node.attrs?.alt === 'string' ? node.attrs.alt : '';
        return src ? `![${alt}](${src})` : '';
      }
      return serializeInline(node.content);
    })
    .join('');
}

function serializeList(
  items: JSONContent[],
  ordered: boolean,
  task: boolean,
  indent: string,
): string {
  return items
    .map((item, idx) => {
      let prefix = '- ';
      if (task) {
        const checked = Boolean(item.attrs?.checked);
        prefix = checked ? '- [x] ' : '- [ ] ';
      } else if (ordered) {
        prefix = `${idx + 1}. `;
      }

      const children = item.content ?? [];
      if (children.length === 0) return `${indent}${prefix}`;

      const parts: string[] = [];
      children.forEach((child, cIdx) => {
        if (child.type === 'paragraph') {
          const line = serializeInline(child.content);
          parts.push(cIdx === 0 ? `${indent}${prefix}${line}` : `${indent}  ${line}`);
        } else if (child.type === 'bulletList') {
          parts.push(serializeList(child.content ?? [], false, false, `${indent}  `));
        } else if (child.type === 'orderedList') {
          parts.push(serializeList(child.content ?? [], true, false, `${indent}  `));
        } else if (child.type === 'taskList') {
          parts.push(serializeList(child.content ?? [], false, true, `${indent}  `));
        } else {
          parts.push(serializeBlock(child, `${indent}  `));
        }
      });
      return parts.join('\n');
    })
    .join('\n');
}

function serializeTable(node: JSONContent): string {
  const rows = node.content ?? [];
  if (rows.length === 0) return '';

  const matrix = rows.map((row) =>
    (row.content ?? []).map((cell) =>
      (cell.content ?? [])
        .map((p) => serializeInline(p.content))
        .join(' ')
        .replace(/\|/g, '\\|')
        .trim(),
    ),
  );

  const colCount = Math.max(...matrix.map((r) => r.length), 1);
  const padRow = (r: string[]) => {
    const padded = [...r];
    while (padded.length < colCount) padded.push('');
    return `| ${padded.join(' | ')} |`;
  };

  const lines: string[] = [];
  lines.push(padRow(matrix[0] ?? []));
  lines.push(`| ${Array.from({ length: colCount }, () => '---').join(' | ')} |`);
  for (let i = 1; i < matrix.length; i++) {
    lines.push(padRow(matrix[i]));
  }
  return lines.join('\n');
}

function serializeBlock(node: JSONContent, indent = ''): string {
  switch (node.type) {
    case 'heading': {
      const level = Math.min(6, Math.max(1, Number(node.attrs?.level ?? 1)));
      return `${indent}${'#'.repeat(level)} ${serializeInline(node.content)}`;
    }
    case 'paragraph':
      return `${indent}${serializeInline(node.content)}`;
    case 'bulletList':
      return serializeList(node.content ?? [], false, false, indent);
    case 'orderedList':
      return serializeList(node.content ?? [], true, false, indent);
    case 'taskList':
      return serializeList(node.content ?? [], false, true, indent);
    case 'blockquote': {
      const inner = (node.content ?? [])
        .map((child) => serializeBlock(child))
        .join('\n\n');
      return inner
        .split('\n')
        .map((line) => `${indent}> ${line}`)
        .join('\n');
    }
    case 'codeBlock': {
      const lang = typeof node.attrs?.language === 'string' ? node.attrs.language : '';
      const text = (node.content ?? []).map((c) => c.text ?? '').join('');
      return `${indent}\`\`\`${lang}\n${text}\n${indent}\`\`\``;
    }
    case 'horizontalRule':
      return `${indent}---`;
    case 'image': {
      const src = typeof node.attrs?.src === 'string' ? node.attrs.src : '';
      const alt = typeof node.attrs?.alt === 'string' ? node.attrs.alt : '';
      return src ? `${indent}![${alt}](${src})` : '';
    }
    case 'table':
      return serializeTable(node);
    default:
      return (node.content ?? []).map((c) => serializeBlock(c, indent)).join('\n\n');
  }
}

export function prosemirrorJsonToMarkdown(doc: JSONContent): string {
  const blocks = doc.content ?? [];
  const out = blocks.map((block) => serializeBlock(block));
  return out.join('\n\n').replace(/\n{3,}/g, '\n\n').trimEnd();
}

// ---------------------------------------------------------------------------
// Cross-App Export Converters (.md, Slideways Deck, ReplyAll Email)
// ---------------------------------------------------------------------------

export function exportNoteMarkdown(note: NapkinNote): string {
  const lines: string[] = [];
  lines.push(`# ${note.title.trim() || 'Untitled note'}`);
  const metaParts: string[] = [`Notebook: ${note.notebook}`];
  if (note.tags.length > 0) {
    metaParts.push(note.tags.map((t) => `#${t}`).join(' '));
  }
  lines.push(`> ${metaParts.join(' · ')}`);
  lines.push('');
  if (note.markdown.trim()) {
    lines.push(note.markdown.trim());
  }
  if (note.checklist.length > 0) {
    lines.push('');
    lines.push('## Checklist');
    for (const item of note.checklist) {
      lines.push(`- [${item.done ? 'x' : ' '}] ${item.text}`);
    }
  }
  if (note.pdfCitations && note.pdfCitations.length > 0) {
    lines.push('');
    lines.push('## References');
    for (const cite of note.pdfCitations) {
      lines.push(`- **${cite.fileName} (p. ${cite.page})**: "${cite.excerpt}"`);
    }
  }
  return `${lines.join('\n')}\n`;
}

export function noteToSlideDeck(note: NapkinNote): SlideDeck {
  const title = note.title.trim() || 'Napkin Outline';
  const slides: Slide[] = [
    {
      id: uid('slide'),
      layout: 'title',
      speakerNotes: `Generated from Napkin notebook "${note.notebook}".`,
      elements: [
        {
          id: uid('el'),
          kind: 'pill_badge',
          x: 370,
          y: 120,
          w: 220,
          h: 34,
          rotation: 0,
          content: note.notebook.toUpperCase(),
          fillColor: '#FEF9C3',
          textColor: '#A16207',
          fontSize: 13,
          align: 'center',
          bold: true,
          opacity: 100,
        },
        {
          id: uid('el'),
          kind: 'heading',
          x: 80,
          y: 175,
          w: 800,
          h: 110,
          rotation: 0,
          content: title,
          fontSize: 48,
          align: 'center',
          bold: true,
          opacity: 100,
        },
        {
          id: uid('el'),
          kind: 'text',
          x: 160,
          y: 300,
          w: 640,
          h: 56,
          rotation: 0,
          content:
            note.tags.length > 0
              ? note.tags.map((t) => `#${t}`).join('  ·  ')
              : 'Drafted in Napkin, elevated to Slideways',
          fontSize: 19,
          align: 'center',
          opacity: 76,
        },
      ],
    },
  ];

  interface Section {
    heading: string;
    points: string[];
  }

  const sections: Section[] = [];
  let current: Section = { heading: 'Key Points', points: [] };

  for (const rawLine of note.markdown.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line === '---' || line.startsWith('```')) continue;
    const hMatch = /^#{1,3}\s+(.+)$/.exec(line);
    if (hMatch) {
      if (current.points.length > 0) sections.push(current);
      current = {
        heading: hMatch[1].replace(/\[\[([^[\]]+)\]\]/g, '$1').replace(/[*_`]/g, '').trim(),
        points: [],
      };
      continue;
    }
    const clean = line
      .replace(/^[-*+]\s+\[[ xX]\]\s*/, '')
      .replace(/^[-*+]\s+/, '')
      .replace(/^\d+\.\s+/, '')
      .replace(/^>\s*/, '')
      .replace(/\[\[([^[\]|]+)(?:\|([^[\]]+))?\]\]/g, (_, t: string, a?: string) => a || t)
      .replace(/==([^=]+)==/g, '$1')
      .replace(/[*_`~]/g, '')
      .trim();
    if (clean) {
      current.points.push(clean);
    }
  }
  if (current.points.length > 0) sections.push(current);

  if (note.checklist.length > 0) {
    sections.push({
      heading: 'Action Items',
      points: note.checklist.map((c) => `${c.done ? '✓' : '○'} ${c.text}`),
    });
  }

  // Split sections into slides (up to 6 bullets per slide)
  for (const sec of sections) {
    for (let i = 0; i < sec.points.length; i += 6) {
      const chunk = sec.points.slice(i, i + 6);
      slides.push({
        id: uid('slide'),
        layout: 'title_body',
        speakerNotes: '',
        elements: [
          {
            id: uid('el'),
            kind: 'heading',
            x: 64,
            y: 48,
            w: 832,
            h: 64,
            rotation: 0,
            content: i === 0 ? sec.heading : `${sec.heading} (cont.)`,
            fontSize: 34,
            align: 'left',
            bold: true,
            opacity: 100,
          },
          {
            id: uid('el'),
            kind: 'bullet_list',
            x: 64,
            y: 136,
            w: 832,
            h: 340,
            rotation: 0,
            content: chunk.join('\n'),
            fontSize: 21,
            align: 'left',
            opacity: 96,
          },
        ],
      });
    }
  }

  return {
    schemaVersion: 2,
    title,
    theme: 'warm_editorial',
    transition: 'fade',
    slides,
    updatedAt: nowIso(),
  };
}

export function noteToEmailDraft(note: NapkinNote): {
  subject: string;
  bodyText: string;
  bodyHtml: string;
} {
  const subject = note.title.trim() || 'Notes from Napkin';
  const bodyText = exportNoteMarkdown(note);
  const bodyHtml = markdownToHtml(bodyText);
  return { subject, bodyText, bodyHtml };
}
