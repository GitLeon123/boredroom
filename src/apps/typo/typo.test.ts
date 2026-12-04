import { describe, expect, it } from 'vitest';
import { getSchema } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import { buildSampleCellmateWorkbook, buildSampleTypoQ4Doc } from '@/storage/seed';
import {
  TYPO_TEMPLATES,
  buildOverbookAgendaNodes,
  computeDocStats,
  createTypoDocFromTemplate,
  extractChartsFromWorkbook,
  extractFirstTableAsCsv,
  extractOutlineFromPmDoc,
  findMatchesInPmDoc,
  isTypoContentBlank,
  markdownToSanitizedHtml,
  preserveCaseReplacement,
  scanJargonInPmDoc,
  tipTapToMarkdown,
  tipTapToStyledHtml,
  typoDocToSlideDeck,
} from './typoUtils';
import { CalloutNode, EmbeddedChartNode } from './components/extensions';

const testSchema = getSchema([
  StarterKit,
  Table,
  TableRow,
  TableHeader,
  TableCell,
  TaskList,
  TaskItem,
  CalloutNode,
  EmbeddedChartNode,
]);

describe('Typo Document Studio utilities', () => {
  it('builds all four flagship templates with valid TipTap JSON', () => {
    expect(TYPO_TEMPLATES.map((t) => t.id)).toEqual([
      'meeting-notes',
      'project-spec',
      'executive-brief',
      'rfc',
    ]);

    for (const tpl of TYPO_TEMPLATES) {
      const doc = createTypoDocFromTemplate(tpl.id);
      expect(doc.schemaVersion).toBe(2);
      expect(doc.title.length).toBeGreaterThan(0);
      expect(isTypoContentBlank(doc.content)).toBe(false);
    }
  });

  it('serializes TipTap JSON to clean Markdown and styled HTML', () => {
    const sample = buildSampleTypoQ4Doc();
    const md = tipTapToMarkdown(sample);
    expect(md).toContain('# Q4 Master Plan (Definitely Final)');
    expect(md).toContain('- [x] Ship the Cellmate incremental formula engine');
    expect(md).toContain('| Initiative | Owner | Budget | Status |');
    expect(md).toContain('> "If a meeting has no agenda');

    const html = tipTapToStyledHtml(sample, '<p>Hello world</p>');
    expect(html).toContain('<!DOCTYPE html>');
    expect(html).toContain('Q4 Master Plan (Definitely Final)');
    expect(html).toContain('<p>Hello world</p>');
  });

  it('converts GFM task list markdown into TipTap taskList HTML safely', () => {
    const html = markdownToSanitizedHtml(
      '# Title\n\n- [x] Done item\n- [ ] Open item\n\n<script>alert(1)</script>',
    );
    expect(html).toContain('data-type="taskList"');
    expect(html).toContain('data-checked="true"');
    expect(html).toContain('data-checked="false"');
    expect(html).not.toContain('<script>');
  });

  it('converts Typo documents into Slideways decks and extracts first table to CSV', () => {
    const sample = buildSampleTypoQ4Doc();
    const deck = typoDocToSlideDeck(sample);
    expect(deck.schemaVersion).toBe(2);
    expect(deck.slides.length).toBeGreaterThanOrEqual(4);
    expect(deck.slides[0].layout).toBe('title');

    const csvResult = extractFirstTableAsCsv(sample.content);
    expect(csvResult).not.toBeNull();
    expect(csvResult?.rows[0]).toEqual(['Initiative', 'Owner', 'Budget', 'Status']);
    expect(csvResult?.csv).toContain('Zero-Lag Docs,Platform Engineering,"$4,200",On Track');
  });

  it('computes accurate document stats and blank detection', () => {
    const sample = buildSampleTypoQ4Doc();
    const stats = computeDocStats('one two three four five', sample.content);
    expect(stats.words).toBe(5);
    expect(stats.readingMinutes).toBe(1);
    expect(stats.estimatedPages).toBe(1);
    expect(stats.checklistTotal).toBe(3);
    expect(stats.checklistDone).toBe(1);

    expect(isTypoContentBlank({ type: 'doc', content: [{ type: 'paragraph' }] })).toBe(true);
    expect(isTypoContentBlank(sample.content)).toBe(false);
  });

  it('scans ProseMirror documents for Outline headings, Find matches, and Jargon Detox hits', () => {
    const sample = buildSampleTypoQ4Doc();
    const pmDoc = testSchema.nodeFromJSON(sample.content);

    const outline = extractOutlineFromPmDoc(pmDoc);
    expect(outline.map((h) => h.text)).toEqual([
      'Executive Summary',
      'Key Q4 Action Items',
      'Resource Allocation Snapshot',
    ]);

    const jargon = scanJargonInPmDoc(pmDoc);
    const phrases = jargon.map((j) => j.phrase);
    expect(phrases).toContain('synergize');
    expect(phrases).toContain('circle back');
    expect(phrases).toContain('low-hanging fruit');

    const matches = findMatchesInPmDoc(pmDoc, 'Overbook', false);
    expect(matches.length).toBeGreaterThanOrEqual(1);
    const matchedText = pmDoc.textBetween(matches[0].from, matches[0].to);
    expect(matchedText).toBe('Overbook');
  });

  it('preserves capitalization during replacements', () => {
    expect(preserveCaseReplacement('synergize', 'collaborate')).toBe('collaborate');
    expect(preserveCaseReplacement('Synergize', 'collaborate')).toBe('Collaborate');
    expect(preserveCaseReplacement('SYNERGIZE', 'collaborate')).toBe('COLLABORATE');
  });

  it('extracts evaluated live charts from Cellmate workbooks', () => {
    const wb = buildSampleCellmateWorkbook();
    const charts = extractChartsFromWorkbook('wb_1', 'Q4 Budget', wb);
    expect(charts.length).toBeGreaterThanOrEqual(1);
    const spendChart = charts.find((c) => c.chartId === 'chart_q4_spend');
    expect(spendChart).toBeDefined();
    expect(spendChart?.data.length).toBe(5);
    expect(spendChart?.data[0].label).toContain('Specialty Coffee');
    expect(spendChart?.data[0].value).toBe(1480);
  });

  it('builds Overbook agenda nodes cleanly for scheduled and empty days', () => {
    const emptyNodes = buildOverbookAgendaNodes([], '2026-12-04', '12h');
    expect(emptyNodes[0].type).toBe('heading');
    expect(emptyNodes[1].type).toBe('callout');

    const busyNodes = buildOverbookAgendaNodes(
      [
        {
          id: 'ev_1',
          title: 'Design Critique',
          date: '2026-12-04',
          startMinutes: 600,
          durationMinutes: 45,
          allDay: false,
          location: 'Studio B',
          attendees: [{ email: 'priya@local', name: 'Priya', rsvp: 'accepted' }],
          notes: '',
          category: 'meeting',
          color: '#0284C7',
        },
      ],
      '2026-12-04',
      '12h',
    );
    expect(busyNodes[1].type).toBe('taskList');
    expect(JSON.stringify(busyNodes[1])).toContain('10:00 AM–10:45 AM — Design Critique');
  });
});
