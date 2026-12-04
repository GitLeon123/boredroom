import { describe, expect, it } from 'vitest';
import type {
  CalendarEvent,
  CellmateWorkbook,
  EmailThread,
  TypoDoc,
} from '@/core/models';
import {
  exportTypoToDocx,
  exportWorkbookToXlsx,
  importDocxToTypo,
  importWorkbookFromXlsx,
  parseCsv,
  parseEmlToThread,
  parseIcsToEvents,
  parseTsv,
  serializeCsv,
  serializeEventsToIcs,
  serializeThreadToEml,
  serializeTsv,
  sheetToCsv,
  workbookFromCsv,
} from './index';

describe('OOXML & Interop Formats Engine', () => {
  it('roundtrips RFC 4180 CSV & TSV with quotes, newlines, and formulas', () => {
    const rows = [
      ['Item', 'Notes', 'Formula'],
      ['Espresso, "Double"', 'Line 1\nLine 2', '=SUM(C2:C5)'],
      ['Bagel', 'Plain & heavy', '=MEANING()'],
    ];
    const csv = serializeCsv(rows);
    expect(parseCsv(csv)).toEqual(rows);

    const tsv = serializeTsv(rows);
    expect(parseTsv(tsv)).toEqual(rows);

    const wb = workbookFromCsv('Snacks', csv);
    expect(wb.sheets[0].cells.A1.style?.bold).toBe(true);
    expect(wb.sheets[0].cells.C2.raw).toBe('=SUM(C2:C5)');
    const backCsv = sheetToCsv(wb.sheets[0], undefined, { exportFormulas: true });
    expect(parseCsv(backCsv)).toEqual(rows);
  });

  it('roundtrips multi-sheet XLSX preserving sheet names, formulas, styles, column widths & named ranges', async () => {
    const wb: CellmateWorkbook = {
      schemaVersion: 2,
      title: 'Q4 Budget',
      activeSheet: 0,
      namedRanges: { CoffeeRange: "'Q4 Budget'!B2:B3" },
      updatedAt: '2026-12-04T00:00:00Z',
      sheets: [
        {
          id: 's1',
          name: 'Q4 Budget',
          rows: 50,
          cols: 12,
          freezeRows: 1,
          freezeCols: 0,
          colWidths: { 0: 180, 1: 120 },
          rowHeights: { 0: 30 },
          conditionalRules: [],
          validations: {},
          charts: [],
          cells: {
            A1: { raw: 'Category', style: { bold: true, bgColor: '#F3F4F6', align: 'left' } },
            B1: { raw: 'Amount', style: { bold: true, bgColor: '#F3F4F6', align: 'right' } },
            A2: { raw: 'Artisanal Coffee' },
            B2: { raw: '1250', style: { numberFormat: 'currency' } },
            A3: { raw: 'Snacks' },
            B3: { raw: '450', style: { numberFormat: 'currency' } },
            A4: { raw: 'Total', style: { bold: true } },
            B4: { raw: '=SUM(B2:B3)', style: { bold: true, numberFormat: 'currency', borderBottom: true } },
          },
        },
        {
          id: 's2',
          name: 'Summary',
          rows: 30,
          cols: 10,
          freezeRows: 0,
          freezeCols: 0,
          colWidths: {},
          rowHeights: {},
          conditionalRules: [],
          validations: {},
          charts: [],
          cells: {
            A1: { raw: 'Coffee KPI' },
            B1: { raw: "=SUM('Q4 Budget'!B2:B3)" },
            C1: { raw: 'TRUE' },
          },
        },
      ],
    };

    const bytes = await exportWorkbookToXlsx(wb, new Map([['Q4 Budget!B4', '1700']]));
    // ZIP magic bytes PK\x03\x04
    expect(bytes[0]).toBe(0x50);
    expect(bytes[1]).toBe(0x4b);

    const imported = await importWorkbookFromXlsx(bytes, 'Q4 Budget');
    expect(imported.sheets.map((s) => s.name)).toEqual(['Q4 Budget', 'Summary']);
    expect(imported.namedRanges.CoffeeRange).toBe("'Q4 Budget'!B2:B3");
    expect(imported.sheets[0].cells.A1.raw).toBe('Category');
    expect(imported.sheets[0].cells.A1.style?.bold).toBe(true);
    expect(imported.sheets[0].cells.A1.style?.bgColor).toBe('#F3F4F6');
    expect(imported.sheets[0].cells.B4.raw).toBe('=SUM(B2:B3)');
    expect(imported.sheets[0].cells.B4.style?.numberFormat).toBe('currency');
    expect(imported.sheets[0].colWidths[0]).toBeGreaterThanOrEqual(170);
    expect(imported.sheets[0].freezeRows).toBe(1);
    expect(imported.sheets[1].cells.B1.raw).toBe("=SUM('Q4 Budget'!B2:B3)");
    expect(imported.sheets[1].cells.C1.raw).toBe('TRUE');
  });

  it('roundtrips DOCX <-> TipTap JSONContent (headings, marks, lists, blockquotes & tables)', async () => {
    const doc: TypoDoc = {
      schemaVersion: 2,
      title: 'Q4 Engineering RFC',
      subtitle: 'Zero spinners, full calm',
      icon: 'file-text',
      pageMode: true,
      fontFamily: 'sans',
      comments: [],
      updatedAt: '2026-12-04T00:00:00Z',
      content: {
        type: 'doc',
        content: [
          { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Overview' }] },
          {
            type: 'paragraph',
            content: [
              { type: 'text', text: 'Normal ' },
              { type: 'text', text: 'Bold', marks: [{ type: 'bold' }] },
              { type: 'text', text: ' ' },
              { type: 'text', text: 'Italic', marks: [{ type: 'italic' }] },
              { type: 'text', text: ' ' },
              { type: 'text', text: 'Underlined', marks: [{ type: 'underline' }] },
              { type: 'text', text: ' ' },
              { type: 'text', text: 'Struck', marks: [{ type: 'strike' }] },
            ],
          },
          {
            type: 'bulletList',
            content: [
              { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'First bullet' }] }] },
              { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Second bullet' }] }] },
            ],
          },
          {
            type: 'orderedList',
            content: [
              { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Step one' }] }] },
              { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Step two' }] }] },
            ],
          },
          {
            type: 'blockquote',
            content: [{ type: 'paragraph', content: [{ type: 'text', text: 'If a meeting has no agenda, it is a podcast.' }] }],
          },
          {
            type: 'table',
            content: [
              {
                type: 'tableRow',
                content: [
                  { type: 'tableHeader', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'App' }] }] },
                  { type: 'tableHeader', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Role' }] }] },
                ],
              },
              {
                type: 'tableRow',
                content: [
                  { type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Typo' }] }] },
                  { type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Documents' }] }] },
                ],
              },
            ],
          },
        ],
      },
    };

    const bytes = await exportTypoToDocx(doc);
    expect(bytes[0]).toBe(0x50);
    expect(bytes[1]).toBe(0x4b);

    const imported = await importDocxToTypo(bytes);
    expect(imported.title).toBe('Q4 Engineering RFC');
    expect(imported.subtitle).toBe('Zero spinners, full calm');

    const nodes = (imported.content as { content: { type: string; content?: unknown[] }[] }).content;
    expect(nodes.map((n) => n.type)).toEqual([
      'heading',
      'paragraph',
      'bulletList',
      'orderedList',
      'blockquote',
      'table',
    ]);
    const paraJson = JSON.stringify(nodes[1]);
    expect(paraJson).toContain('"bold"');
    expect(paraJson).toContain('"italic"');
    expect(paraJson).toContain('"underline"');
    expect(paraJson).toContain('"strike"');
  });

  it('roundtrips MIME multipart .eml with HTML, plaintext, attachments & X-Boredroom-Labels', () => {
    const thread: EmailThread = {
      id: 'thr_1',
      subject: 'Re: Free Bagels in Kitchen B',
      snippet: 'Only cinnamon raisin remains.',
      folder: 'inbox',
      category: 'chaos',
      labels: ['Snack Committee', 'Urgent'],
      unread: true,
      starred: true,
      muted: false,
      attachments: [
        { name: 'bagel_audit.pdf', sizeBytes: 4096, mimeType: 'application/pdf' },
      ],
      messages: [
        {
          id: 'msg_1',
          fromName: 'Priya Kapoor',
          fromEmail: 'priya@acme.local',
          to: ['you@local.workspace'],
          cc: ['snacks@acme.local'],
          timestampIso: '2026-12-04T14:30:00.000Z',
          bodyText: 'Update: only cinnamon raisin and one heavy plain bagel remain.',
          bodyHtml: '<p>Update: only <strong>cinnamon raisin</strong> remains.</p>',
          isOutgoing: false,
        },
      ],
      updatedAt: '2026-12-04T14:30:00.000Z',
    };

    const eml = serializeThreadToEml(thread);
    expect(eml).toContain('X-Boredroom-Labels: Snack Committee, Urgent');
    expect(eml).toContain('multipart/mixed');
    expect(eml).toContain('multipart/alternative');

    const parsed = parseEmlToThread(eml);
    expect(parsed.subject).toBe('Re: Free Bagels in Kitchen B');
    expect(parsed.labels).toEqual(['Snack Committee', 'Urgent']);
    expect(parsed.starred).toBe(true);
    expect(parsed.attachments).toHaveLength(1);
    expect(parsed.attachments[0].name).toBe('bagel_audit.pdf');
    expect(parsed.messages[0].fromEmail).toBe('priya@acme.local');
    expect(parsed.messages[0].bodyText).toContain('cinnamon raisin');
    expect(parsed.messages[0].bodyHtml).toContain('<strong>cinnamon raisin</strong>');
  });

  it('roundtrips RFC 5545 .ics with timed UTC, ALLDAY, RRULE, EXDATE, ATTENDEE & LOCATION', () => {
    const events: CalendarEvent[] = [
      {
        id: 'ev_sync',
        title: 'Sync About the Sync, Q4',
        date: '2026-12-08',
        startMinutes: 14 * 60, // 2:00 PM local
        durationMinutes: 45,
        allDay: false,
        location: 'Room 4B (Glass Fishbowl)',
        conferenceUrl: 'https://meet.local/sync',
        attendees: [
          { email: 'alex@acme.local', name: 'Alex Chen', rsvp: 'accepted' },
          { email: 'morgan@acme.local', name: 'Morgan Lee', rsvp: 'tentative' },
        ],
        notes: 'Agenda:\n1. Align on alignment',
        category: 'meeting',
        color: '#0284C7',
        recurrence: {
          rule: 'weekdays',
          until: '2026-12-25',
          exdates: ['2026-12-10'],
        },
      },
      {
        id: 'ev_allday',
        title: 'Company Offsite Day',
        date: '2026-12-18',
        startMinutes: 0,
        durationMinutes: 1440,
        allDay: true,
        location: 'Mountain Lodge',
        attendees: [],
        notes: 'Mandatory fun',
        category: 'mandatory_fun',
        color: '#BE185D',
      },
    ];

    const ics = serializeEventsToIcs(events);
    expect(ics).toContain('BEGIN:VCALENDAR');
    expect(ics).toContain('RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR;UNTIL=20261225T235959Z');
    expect(ics).toContain('EXDATE;VALUE=DATE:20261210');
    expect(ics).toContain('DTSTART;VALUE=DATE:20261218');

    const parsed = parseIcsToEvents(ics);
    expect(parsed).toHaveLength(2);

    const e1 = parsed[0];
    expect(e1.title).toBe('Sync About the Sync, Q4');
    expect(e1.date).toBe('2026-12-08');
    expect(e1.startMinutes).toBe(14 * 60);
    expect(e1.durationMinutes).toBe(45);
    expect(e1.allDay).toBe(false);
    expect(e1.location).toBe('Room 4B (Glass Fishbowl)');
    expect(e1.notes).toBe('Agenda:\n1. Align on alignment');
    expect(e1.attendees).toHaveLength(2);
    expect(e1.attendees[0]).toEqual({ email: 'alex@acme.local', name: 'Alex Chen', rsvp: 'accepted' });
    expect(e1.recurrence).toEqual({
      rule: 'weekdays',
      until: '2026-12-25',
      exdates: ['2026-12-10'],
    });

    const e2 = parsed[1];
    expect(e2.allDay).toBe(true);
    expect(e2.date).toBe('2026-12-18');
    expect(e2.category).toBe('mandatory_fun');
  });
});
