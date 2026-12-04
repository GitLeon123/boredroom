import { describe, expect, it } from 'vitest';
import type { NapkinNote } from '@/core';
import {
  countWords,
  exportNoteMarkdown,
  extractHeadings,
  extractSnippet,
  extractWikilinks,
  markdownToHtml,
  noteToSlideDeck,
  prosemirrorJsonToMarkdown,
} from './markdown';

describe('Napkin markdown & cross-app converters', () => {
  it('extracts wikilinks while ignoring code blocks and deduplicating case-insensitively', () => {
    const md = [
      'Check [[1:1 Notes with Morgan]] and [[Office Lunch Spot Tier List|Lunch]].',
      'Duplicate [[1:1 notes with morgan]] should not repeat.',
      'Inline code `[[Not A Link]]` and fenced:',
      '```md',
      '[[Also Ignored]]',
      '```',
    ].join('\n');

    expect(extractWikilinks(md)).toEqual([
      '1:1 Notes with Morgan',
      'Office Lunch Spot Tier List',
    ]);
  });

  it('extracts live TOC headings (H1-H3) outside fenced code blocks', () => {
    const md = [
      '# Overview',
      '## Goals & [[Roadmap]]',
      '```bash',
      '# comment not heading',
      '```',
      '### Action Items',
    ].join('\n');

    const headings = extractHeadings(md);
    expect(headings.map((h) => [h.level, h.text])).toEqual([
      [1, 'Overview'],
      [2, 'Goals & Roadmap'],
      [3, 'Action Items'],
    ]);
  });

  it('converts wikilinks, highlights, and GFM task lists into TipTap HTML cleanly', () => {
    const html = markdownToHtml(
      'Review ==critical== item in [[Q4 Plan]].\n\n- [x] Done task\n- [ ] Open task',
    );
    expect(html).toContain('<mark>critical</mark>');
    expect(html).toContain('data-wikilink="Q4 Plan"');
    expect(html).toContain('data-type="taskList"');
    expect(html).toContain('data-checked="true"');
    expect(html).toContain('data-checked="false"');
  });

  it('serializes ProseMirror JSON back to lossless canonical Markdown', () => {
    const md = prosemirrorJsonToMarkdown({
      type: 'doc',
      content: [
        {
          type: 'heading',
          attrs: { level: 2 },
          content: [{ type: 'text', text: 'Sprint Notes' }],
        },
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'Linked to ' },
            { type: 'wikilink', attrs: { target: 'Architecture RFC' } },
            { type: 'text', text: ' with ' },
            { type: 'text', marks: [{ type: 'highlight' }], text: 'key' },
            { type: 'text', text: ' ' },
            { type: 'text', marks: [{ type: 'bold' }], text: 'bold' },
            { type: 'text', text: '.' },
          ],
        },
        {
          type: 'taskList',
          content: [
            {
              type: 'taskItem',
              attrs: { checked: true },
              content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Ship Napkin' }] }],
            },
          ],
        },
      ],
    });

    expect(md).toBe('## Sprint Notes\n\nLinked to [[Architecture RFC]] with ==key== **bold**.\n\n- [x] Ship Napkin');
  });

  it('builds a clean Slideways deck and Markdown export from a Napkin note', () => {
    const note: NapkinNote = {
      id: 'n1',
      title: 'Q4 Lunch Strategy',
      notebook: 'Quick Ideas',
      tags: ['lunch', 'strategy'],
      pinned: true,
      tint: 'butter',
      markdown: '## Options\n- Ramen downstairs\n- Focaccia\n## Budget\n- $15 per person',
      checklist: [{ id: 'c1', text: 'Vote in RedTape', done: false }],
      sketches: [],
      createdAt: '2026-12-04T10:00:00Z',
      updatedAt: '2026-12-04T10:00:00Z',
    };

    const deck = noteToSlideDeck(note);
    expect(deck.title).toBe('Q4 Lunch Strategy');
    expect(deck.slides.length).toBe(4); // Title + Options + Budget + Action Items
    expect(countWords(note.title, note.markdown, note.checklist)).toBeGreaterThan(10);
    expect(extractSnippet(note.markdown)).toContain('Ramen downstairs');
    expect(exportNoteMarkdown(note)).toContain('- [ ] Vote in RedTape');
  });
});
