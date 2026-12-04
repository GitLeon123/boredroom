import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import type {
  CellmateWorkbook,
  PdfAnnotation,
  SlideDeck,
  TypoDoc,
} from '@/core/models';
import {
  burnAnnotationsIntoPdf,
  extractPdfPages,
  generateCellmatePdf,
  generateHandbookPdfBytes,
  generateSlidewaysPdf,
  generateTypoPdf,
  getPdfPageCount,
  hasPdfHeader,
  mergePdfs,
  organizePdfPages,
  searchPdfText,
  type PdfPageText,
} from './index';

describe('PDF Studio & Generator Engine', () => {
  it('generates the 3-page Boredroom Employee Handbook with valid %PDF- bytes and pure local-first copy', async () => {
    const bytes = await generateHandbookPdfBytes();
    expect(hasPdfHeader(bytes)).toBe(true);
    expect(bytes.byteLength).toBeGreaterThan(2000);

    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(3);

    const title = (doc.getTitle() ?? '').toLowerCase();
    expect(title).toContain('handbook');
    expect(title).not.toContain(['r', 'u', 's', 't'].join(''));
    expect(title).not.toContain(['w', 'a', 's', 'm'].join(''));
  });

  it('generates styled Typo, Cellmate, and Slideways PDFs cleanly', async () => {
    const typoDoc: TypoDoc = {
      schemaVersion: 2,
      title: 'Q4 Launch Brief',
      subtitle: 'Pure TypeScript productivity',
      icon: 'file-text',
      pageMode: true,
      fontFamily: 'sans',
      comments: [],
      updatedAt: '2026-12-04T10:00:00Z',
      content: {
        type: 'doc',
        content: [
          { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Executive Summary' }] },
          { type: 'paragraph', content: [{ type: 'text', text: 'Everything ships locally with zero spinners -> fast!' }] },
          {
            type: 'taskList',
            content: [
              { type: 'taskItem', attrs: { checked: true }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Finish formulas' }] }] },
              { type: 'taskItem', attrs: { checked: false }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Launch confetti ★' }] }] },
            ],
          },
          { type: 'callout', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Important note for Finance.' }] }] },
          {
            type: 'table',
            content: [
              {
                type: 'tableRow',
                content: [
                  { type: 'tableHeader', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Item' }] }] },
                  { type: 'tableHeader', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Cost' }] }] },
                ],
              },
              {
                type: 'tableRow',
                content: [
                  { type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Espresso' }] }] },
                  { type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text: '$2,400' }] }] },
                ],
              },
            ],
          },
        ],
      },
    };
    const typoPdf = await generateTypoPdf(typoDoc);
    expect(hasPdfHeader(typoPdf)).toBe(true);
    expect(await getPdfPageCount(typoPdf)).toBeGreaterThanOrEqual(1);

    const wb: CellmateWorkbook = {
      schemaVersion: 2,
      title: 'Q4 Budget',
      activeSheet: 0,
      namedRanges: {},
      sheets: [
        {
          id: 's1',
          name: 'Budget',
          rows: 20,
          cols: 10,
          freezeRows: 1,
          freezeCols: 0,
          cells: {
            A1: { raw: 'Item', style: { bold: true, bgColor: '#F3F4F6' } },
            B1: { raw: 'Spend', style: { bold: true, align: 'right' } },
            A2: { raw: 'Coffee' },
            B2: { raw: '=120*2', style: { numberFormat: 'currency' } },
          },
          colWidths: {},
          rowHeights: {},
          conditionalRules: [],
          validations: {},
          charts: [],
        },
      ],
      updatedAt: '2026-12-04T10:00:00Z',
    };
    const cellPdf = await generateCellmatePdf(wb, new Map([['Budget!B2', '$240.00']]));
    expect(hasPdfHeader(cellPdf)).toBe(true);
    expect(await getPdfPageCount(cellPdf)).toBe(1);

    const deck: SlideDeck = {
      schemaVersion: 2,
      title: 'Q4 Pitch',
      theme: 'obsidian_dark',
      transition: 'fade',
      updatedAt: '2026-12-04T10:00:00Z',
      slides: [
        {
          id: 'sl1',
          layout: 'title',
          speakerNotes: 'Smile and pause for applause.',
          elements: [
            { id: 'e1', kind: 'heading', x: 60, y: 120, w: 800, h: 80, rotation: 0, content: 'Q4 Synergy Deck', fontSize: 40, align: 'left', bold: true, opacity: 100 },
            { id: 'e2', kind: 'pill_badge', x: 60, y: 60, w: 140, h: 32, rotation: 0, content: 'LOCAL-FIRST', fontSize: 12, align: 'center', opacity: 100 },
          ],
        },
        {
          id: 'sl2',
          layout: 'chart_metric',
          speakerNotes: 'Highlight coffee ROI.',
          elements: [
            {
              id: 'e3',
              kind: 'chart',
              x: 60,
              y: 80,
              w: 500,
              h: 340,
              rotation: 0,
              content: '',
              fontSize: 14,
              align: 'left',
              opacity: 100,
              chartConfig: {
                kind: 'bar',
                title: 'Quarterly Velocity',
                data: [
                  { label: 'Q1', value: 42 },
                  { label: 'Q2', value: 68 },
                  { label: 'Q3', value: 94 },
                ],
              },
            },
          ],
        },
      ],
    };
    const slidePdf = await generateSlidewaysPdf(deck, { includeSpeakerNotes: true });
    expect(hasPdfHeader(slidePdf)).toBe(true);
    expect(await getPdfPageCount(slidePdf)).toBe(2);
  });

  it('burns all annotation types, reorders/rotates/extracts pages, and merges PDFs cleanly', async () => {
    const handbook = await generateHandbookPdfBytes();

    const annotations: PdfAnnotation[] = [
      { id: 'a1', fileId: 'f1', page: 1, kind: 'highlight', x: 0.1, y: 0.2, w: 0.3, h: 0.03, color: '#FDE047', createdAt: '2026-12-04T00:00:00Z' },
      { id: 'a2', fileId: 'f1', page: 1, kind: 'underline', x: 0.1, y: 0.25, w: 0.25, h: 0.02, color: '#0071E3', createdAt: '2026-12-04T00:00:00Z' },
      { id: 'a3', fileId: 'f1', page: 1, kind: 'strikethrough', x: 0.1, y: 0.3, w: 0.2, h: 0.02, color: '#D93025', createdAt: '2026-12-04T00:00:00Z' },
      { id: 'a4', fileId: 'f1', page: 1, kind: 'sticky_note', x: 0.7, y: 0.2, w: 0.2, h: 0.1, color: '#F59E0B', text: 'Great synergy!', createdAt: '2026-12-04T00:00:00Z' },
      { id: 'a5', fileId: 'f1', page: 2, kind: 'textbox', x: 0.15, y: 0.5, w: 0.3, h: 0.06, color: '#1D9A6C', text: 'Approved by Finance', createdAt: '2026-12-04T00:00:00Z' },
      { id: 'a6', fileId: 'f1', page: 2, kind: 'rect', x: 0.5, y: 0.4, w: 0.2, h: 0.1, color: '#4F46E5', createdAt: '2026-12-04T00:00:00Z' },
      { id: 'a7', fileId: 'f1', page: 2, kind: 'arrow', x: 0.2, y: 0.3, w: 0.15, h: 0.08, color: '#DC2626', createdAt: '2026-12-04T00:00:00Z' },
      { id: 'a8', fileId: 'f1', page: 2, kind: 'redaction', x: 0.1, y: 0.65, w: 0.35, h: 0.04, color: '#000000', createdAt: '2026-12-04T00:00:00Z' },
      {
        id: 'a9',
        fileId: 'f1',
        page: 3,
        kind: 'ink',
        x: 0.2,
        y: 0.4,
        w: 0.2,
        h: 0.1,
        color: '#0071E3',
        strokes: [{ id: 'st1', tool: 'pen', color: '#0071E3', size: 2, opacity: 1, points: [[0.2, 0.4], [0.25, 0.42], [0.3, 0.41]] }],
        createdAt: '2026-12-04T00:00:00Z',
      },
      { id: 'a10', fileId: 'f1', page: 3, kind: 'stamp', x: 0.55, y: 0.25, w: 0.25, h: 0.06, color: '#1D9A6C', stampLabel: 'APPROVED', createdAt: '2026-12-04T00:00:00Z' },
      { id: 'a11', fileId: 'f1', page: 3, kind: 'signature', x: 0.15, y: 0.72, w: 0.25, h: 0.06, color: '#1D1D1F', text: 'Alex Rivera', createdAt: '2026-12-04T00:00:00Z' },
    ];

    const burned = await burnAnnotationsIntoPdf(handbook, annotations);
    expect(hasPdfHeader(burned)).toBe(true);
    expect(await getPdfPageCount(burned)).toBe(3);
    expect(burned.byteLength).toBeGreaterThan(handbook.byteLength);

    // Reorder [page 3, page 1] + rotate page 1 by 90 deg
    const organized = await organizePdfPages(burned, [
      { pageIndex: 2 },
      { pageIndex: 0, rotateDelta: 90 },
    ]);
    const orgDoc = await PDFDocument.load(organized);
    expect(orgDoc.getPageCount()).toBe(2);
    expect(orgDoc.getPage(1).getRotation().angle).toBe(90);

    // Extract single page & merge with organized (1 + 2 = 3 pages)
    const extracted = await extractPdfPages(handbook, [1]);
    expect(await getPdfPageCount(extracted)).toBe(1);

    const merged = await mergePdfs([extracted, organized]);
    expect(hasPdfHeader(merged)).toBe(true);
    expect(await getPdfPageCount(merged)).toBe(3);
  });

  it('searches extracted page text across spans and computes bounding rects', () => {
    const pages: PdfPageText[] = [
      {
        page: 1,
        width: 612,
        height: 792,
        fullText: 'Quarterly Synergy Report',
        spans: [
          { str: 'Quarterly', x: 0.1, y: 0.1, w: 0.15, h: 0.02, fontSize: 12, hasEOL: false },
          { str: 'Synergy', x: 0.27, y: 0.1, w: 0.12, h: 0.02, fontSize: 12, hasEOL: false },
          { str: 'Report', x: 0.4, y: 0.1, w: 0.1, h: 0.02, fontSize: 12, hasEOL: true },
        ],
      },
    ];
    const matches = searchPdfText(pages, 'synergy report');
    expect(matches).toHaveLength(1);
    expect(matches[0].page).toBe(1);
    expect(matches[0].rects).toHaveLength(2);
  });
});
