import {
  APP_REGISTRY,
  addDays,
  getMondayOfWeek,
  nowIso,
  toDateKey,
  uid,
  type AppId,
  type CalendarWorkspace,
  type CellmateWorkbook,
  type FileMeta,
  type FormWorkspace,
  type MailWorkspace,
  type NapkinWorkspace,
  type SlideDeck,
  type SquintWorkspace,
  type TypoDoc,
} from '@/core';
import { DEFAULT_INBOX_RULES } from '@/engines/macros';
import type { DriveService } from './drive';

export const SAMPLE_TYPO_Q4_ID = 'sample_typo_q4_plan';
export const SAMPLE_TYPO_CHARTER_ID = 'sample_typo_fun_charter';
export const SAMPLE_CELL_BUDGET_ID = 'sample_cell_q4_budget';
export const SAMPLE_DECK_SYNERGY_ID = 'sample_deck_q4_synergy';
export const SAMPLE_MAIL_ID = 'sample_replyall_mailbox';
export const SAMPLE_CAL_ID = 'sample_overbook_schedule';
export const SAMPLE_NAPKIN_ID = 'sample_napkin_notebooks';
export const SAMPLE_FORM_ID = 'sample_redtape_surveys';
export const SAMPLE_PDF_HANDBOOK_ID = 'sample_pdf_handbook';
export const SAMPLE_SQUINT_ID = 'sample_squint_annotations';

// ---------------------------------------------------------------------------
// Blank Document Factories
// ---------------------------------------------------------------------------

export function buildBlankTypoDoc(title = 'Untitled document'): TypoDoc {
  return {
    schemaVersion: 2,
    title,
    subtitle: '',
    icon: '',
    content: {
      type: 'doc',
      content: [{ type: 'paragraph' }],
    },
    comments: [],
    pageMode: true,
    fontFamily: 'sans',
    updatedAt: nowIso(),
  };
}

export function buildBlankWorkbook(title = 'Untitled spreadsheet'): CellmateWorkbook {
  return {
    schemaVersion: 2,
    title,
    activeSheet: 0,
    namedRanges: {},
    sheets: [
      {
        id: uid('sheet'),
        name: 'Sheet 1',
        rows: 100,
        cols: 26,
        freezeRows: 0,
        freezeCols: 0,
        cells: {},
        colWidths: {},
        rowHeights: {},
        conditionalRules: [],
        validations: {},
        charts: [],
      },
    ],
    updatedAt: nowIso(),
  };
}

export function buildBlankDeck(title = 'Untitled presentation'): SlideDeck {
  return {
    schemaVersion: 2,
    title,
    theme: 'minimal_light',
    transition: 'fade',
    slides: [
      {
        id: uid('slide'),
        layout: 'title',
        elements: [
          {
            id: uid('el'),
            kind: 'heading',
            x: 80,
            y: 170,
            w: 800,
            h: 96,
            rotation: 0,
            content: '',
            fontSize: 48,
            align: 'center',
            bold: true,
            opacity: 100,
            placeholder: 'Click to add title',
          },
          {
            id: uid('el'),
            kind: 'text',
            x: 160,
            y: 280,
            w: 640,
            h: 56,
            rotation: 0,
            content: '',
            fontSize: 20,
            align: 'center',
            opacity: 85,
            placeholder: 'Click to add subtitle',
          },
        ],
        speakerNotes: '',
      },
    ],
    updatedAt: nowIso(),
  };
}

export function buildBlankMailWorkspace(): MailWorkspace {
  return {
    schemaVersion: 2,
    threads: [],
    rules: DEFAULT_INBOX_RULES.map((r) => ({ ...r })),
    signature: 'Best,\nYou',
    snippets: [
      {
        id: 'snip_could_be_email',
        title: 'Polite Decline — Could Be an Email',
        body: 'Thanks for the invite! To save everyone 45 minutes of calendar Tetris, could we resolve this asynchronously in this thread?',
      },
      {
        id: 'snip_per_last',
        title: 'Gentle Reminder',
        body: 'Surfacing this near the top of your inbox in case it slipped beneath a company-wide Reply All storm.',
      },
      {
        id: 'snip_q4_update',
        title: 'Q4 Status Snapshot',
        body: 'Quick update:\n• Shipped on schedule\n• Zero blockers\n• Coffee supply nominal',
      },
    ],
    updatedAt: nowIso(),
  };
}

export function buildBlankCalendarWorkspace(): CalendarWorkspace {
  return {
    schemaVersion: 2,
    events: [],
    selectedDate: toDateKey(new Date()),
    secondaryTimezones: [],
    updatedAt: nowIso(),
  };
}

export function buildBlankNapkinWorkspace(): NapkinWorkspace {
  const now = nowIso();
  return {
    schemaVersion: 2,
    notebooks: ['Notes'],
    notes: [
      {
        id: uid('note'),
        title: '',
        markdown: '',
        notebook: 'Notes',
        tags: [],
        pinned: false,
        tint: 'default',
        checklist: [],
        sketches: [],
        createdAt: now,
        updatedAt: now,
      },
    ],
    trashedNotes: [],
    updatedAt: now,
  };
}

export function buildBlankFormWorkspace(): FormWorkspace {
  const now = nowIso();
  return {
    schemaVersion: 2,
    forms: [
      {
        id: uid('form'),
        title: 'Untitled form',
        description: '',
        accentColor: '#0071E3',
        published: false,
        presentationMode: 'classic',
        celebrateOnSubmit: true,
        questions: [
          {
            id: uid('q'),
            prompt: '',
            kind: 'short_text',
            required: false,
            options: [],
            helperText: '',
          },
        ],
        submissions: [],
        updatedAt: now,
      },
    ],
    updatedAt: now,
  };
}

export function buildBlankSquintWorkspace(): SquintWorkspace {
  return {
    schemaVersion: 2,
    annotations: [],
    savedSignatures: [],
    updatedAt: nowIso(),
  };
}

export function buildBlankDocumentForApp(app: AppId, title?: string): unknown {
  const resolvedTitle = title ?? APP_REGISTRY[app].blankTitle;
  switch (app) {
    case 'typo':
      return buildBlankTypoDoc(resolvedTitle);
    case 'cellmate':
      return buildBlankWorkbook(resolvedTitle);
    case 'slideways':
      return buildBlankDeck(resolvedTitle);
    case 'replyall':
      return buildBlankMailWorkspace();
    case 'overbook':
      return buildBlankCalendarWorkspace();
    case 'napkin':
      return buildBlankNapkinWorkspace();
    case 'redtape':
      return buildBlankFormWorkspace();
    case 'squint':
      return buildBlankSquintWorkspace();
    case 'hoard':
      return {};
  }
}

// ---------------------------------------------------------------------------
// Rich Boredroom 2.0 Sample Data (ZERO Rust/WASM references!)
// ---------------------------------------------------------------------------

export function buildSampleTypoQ4Doc(): TypoDoc {
  const now = nowIso();
  return {
    schemaVersion: 2,
    title: 'Q4 Master Plan (Definitely Final)',
    subtitle:
      'How we will look wildly productive at 60 frames per second while reducing unnecessary meetings by 38%.',
    icon: '📋',
    pageMode: true,
    fontFamily: 'sans',
    wordGoal: 400,
    updatedAt: now,
    content: {
      type: 'doc',
      content: [
        {
          type: 'heading',
          attrs: { level: 1 },
          content: [{ type: 'text', text: 'Executive Summary' }],
        },
        {
          type: 'paragraph',
          content: [
            {
              type: 'text',
              text: 'In Q4, our mission is simple: replace spinning cloud dashboards with calm, local-first software that opens before anyone can say ',
            },
            { type: 'text', marks: [{ type: 'italic' }], text: '"can everyone see my screen?"' },
            {
              type: 'text',
              text: ' We will synergize core deliverables, circle back only when genuinely necessary, and harvest the low-hanging fruit of deleting redundant status syncs.',
            },
          ],
        },
        {
          type: 'heading',
          attrs: { level: 2 },
          content: [{ type: 'text', text: 'Key Q4 Action Items' }],
        },
        {
          type: 'taskList',
          content: [
            {
              type: 'taskItem',
              attrs: { checked: true },
              content: [
                {
                  type: 'paragraph',
                  content: [
                    {
                      type: 'text',
                      text: 'Ship the Cellmate incremental formula engine with circular-reference snark.',
                    },
                  ],
                },
              ],
            },
            {
              type: 'taskItem',
              attrs: { checked: false },
              content: [
                {
                  type: 'paragraph',
                  content: [
                    {
                      type: 'text',
                      text: 'Resolve the Tuesday 2:00 PM triple-booked anomaly in Overbook.',
                    },
                  ],
                },
              ],
            },
            {
              type: 'taskItem',
              attrs: { checked: false },
              content: [
                {
                  type: 'paragraph',
                  content: [
                    {
                      type: 'text',
                      text: 'Collect votes on the Q4 office snack ballot in RedTape before Engineering mutinies.',
                    },
                  ],
                },
              ],
            },
          ],
        },
        {
          type: 'heading',
          attrs: { level: 2 },
          content: [{ type: 'text', text: 'Resource Allocation Snapshot' }],
        },
        {
          type: 'table',
          content: [
            {
              type: 'tableRow',
              content: [
                { type: 'tableHeader', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Initiative' }] }] },
                { type: 'tableHeader', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Owner' }] }] },
                { type: 'tableHeader', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Budget' }] }] },
                { type: 'tableHeader', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Status' }] }] },
              ],
            },
            {
              type: 'tableRow',
              content: [
                { type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Zero-Lag Docs' }] }] },
                { type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Platform Engineering' }] }] },
                { type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text: '$4,200' }] }] },
                { type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'On Track' }] }] },
              ],
            },
            {
              type: 'tableRow',
              content: [
                { type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Espresso Telemetry' }] }] },
                { type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Facilities & Caffeine' }] }] },
                { type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text: '$1,850' }] }] },
                { type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Over Budget' }] }] },
              ],
            },
            {
              type: 'tableRow',
              content: [
                { type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Meeting Detox' }] }] },
                { type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Product Ops' }] }] },
                { type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text: '$0' }] }] },
                { type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'High Impact' }] }] },
              ],
            },
          ],
        },
        {
          type: 'blockquote',
          content: [
            {
              type: 'paragraph',
              content: [
                {
                  type: 'text',
                  text: '"If a meeting has no agenda, it is legally a podcast." — Boredroom Handbook, Section 4.2',
                },
              ],
            },
          ],
        },
      ],
    },
    comments: [
      {
        id: 'cmt_priya_1',
        anchorText: 'Tuesday 2:00 PM triple-booked anomaly in Overbook',
        author: 'Priya Kapoor',
        body: 'Can we make Tuesday 2 PM a quadruple-booking for symmetry?',
        createdAt: now,
        resolved: false,
        replies: [],
      },
    ],
  };
}

export function buildSampleTypoCharterDoc(): TypoDoc {
  const now = nowIso();
  return {
    schemaVersion: 2,
    title: 'Mandatory Fun Committee Charter',
    subtitle: 'Guidelines for voluntary enthusiasm that is nonetheless tracked in a spreadsheet.',
    icon: '🎉',
    pageMode: true,
    fontFamily: 'serif',
    updatedAt: now,
    content: {
      type: 'doc',
      content: [
        { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Charter Articles' }] },
        {
          type: 'bulletList',
          content: [
            {
              type: 'listItem',
              content: [
                {
                  type: 'paragraph',
                  content: [
                    {
                      type: 'text',
                      text: 'Article I: "Two Truths and a Lie" is permanently retired pending HR review.',
                    },
                  ],
                },
              ],
            },
            {
              type: 'listItem',
              content: [
                {
                  type: 'paragraph',
                  content: [
                    {
                      type: 'text',
                      text: 'Article II: All team offsites must include at least one person silently checking Cellmate.',
                    },
                  ],
                },
              ],
            },
            {
              type: 'listItem',
              content: [
                {
                  type: 'paragraph',
                  content: [
                    {
                      type: 'text',
                      text: 'Article III: Any celebration that takes more than 45 minutes requires warm pretzels.',
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    },
    comments: [],
  };
}

export function buildSampleCellmateWorkbook(): CellmateWorkbook {
  const now = nowIso();
  const headerStyle = { bold: true, bgColor: '#F3F4F6', borderBottom: true };
  const currStyle = { numberFormat: 'currency' as const, align: 'right' as const };
  const totalStyle = { bold: true, bgColor: '#ECFDF5', numberFormat: 'currency' as const, align: 'right' as const };

  return {
    schemaVersion: 2,
    title: 'Q4 Department Budget & Coffee KPIs',
    activeSheet: 0,
    namedRanges: {
      BudgetRange: "'Q4 Budget'!B2:B6",
      ActualRange: "'Q4 Budget'!C2:C6",
    },
    updatedAt: now,
    sheets: [
      {
        id: 'sheet_q4_budget',
        name: 'Q4 Budget',
        rows: 100,
        cols: 26,
        freezeRows: 1,
        freezeCols: 0,
        colWidths: { 0: 240, 1: 115, 2: 115, 3: 115, 4: 130 },
        rowHeights: {},
        conditionalRules: [
          {
            id: 'cond_over_budget',
            range: 'D2:D6',
            op: 'lt',
            threshold: '0',
            bgColor: '#FEE2E2',
            textColor: '#B91C1C',
          },
        ],
        validations: {
          E2: { kind: 'list', options: ['On Track', 'Over Budget', 'Needs Coffee'] },
        },
        cells: {
          A1: { raw: 'Category', style: headerStyle },
          B1: { raw: 'Budget', style: { ...headerStyle, align: 'right' } },
          C1: { raw: 'Actual', style: { ...headerStyle, align: 'right' } },
          D1: { raw: 'Variance', style: { ...headerStyle, align: 'right' } },
          E1: { raw: 'Status', style: headerStyle },

          A2: { raw: 'Specialty Coffee & Oat Milk' },
          B2: { raw: '1200', style: currStyle },
          C2: { raw: '1480', style: currStyle },
          D2: { raw: '=B2-C2', style: currStyle },
          E2: { raw: '=IF(D2<0,"Over Budget","On Track")' },

          A3: { raw: 'Cloud & Edge Compute' },
          B3: { raw: '4800', style: currStyle },
          C3: { raw: '4120', style: currStyle },
          D3: { raw: '=B3-C3', style: currStyle },
          E3: { raw: '=IF(D3<0,"Over Budget","On Track")' },

          A4: { raw: 'Ergonomic Standing Desks' },
          B4: { raw: '3200', style: currStyle },
          C4: { raw: '2950', style: currStyle },
          D4: { raw: '=B4-C4', style: currStyle },
          E4: { raw: '=IF(D4<0,"Over Budget","On Track")' },

          A5: { raw: 'Offsite Catering (Bagels)' },
          B5: { raw: '900', style: currStyle },
          C5: { raw: '1040', style: currStyle },
          D5: { raw: '=B5-C5', style: currStyle },
          E5: { raw: '=IF(D5<0,"Over Budget","On Track")' },

          A6: { raw: 'Sticky Notes & Whiteboards' },
          B6: { raw: '450', style: currStyle },
          C6: { raw: '380', style: currStyle },
          D6: { raw: '=B6-C6', style: currStyle },
          E6: { raw: '=IF(D6<0,"Over Budget","On Track")' },

          A7: { raw: 'Total', style: { bold: true, bgColor: '#ECFDF5' } },
          B7: { raw: '=SUM(B2:B6)', style: totalStyle },
          C7: { raw: '=SUM(C2:C6)', style: totalStyle },
          D7: { raw: '=SUM(D2:D6)', style: totalStyle },
          E7: { raw: '=IF(D7>=0,"Healthy","Call Finance")', style: { bold: true, bgColor: '#ECFDF5' } },

          A9: { raw: 'Average Category Spend', style: { bold: true } },
          B9: { raw: '=AVERAGE(C2:C6)', style: currStyle },

          A10: { raw: 'Daily Coffee Required (8h)', style: { bold: true } },
          B10: { raw: '=COFFEENEEDED(8)', style: { numberFormat: 'integer', align: 'right' } },

          A11: { raw: 'Q4 Strategic Buzzword', style: { bold: true } },
          B11: { raw: '=SYNERGY()' },
        },
        charts: [
          {
            id: 'chart_q4_spend',
            title: 'Q4 Actual Spend by Category',
            kind: 'bar',
            labelRange: 'A2:A6',
            seriesRanges: [
              { name: 'Actual ($)', range: 'C2:C6', color: '#1D9A6C' },
              { name: 'Budget ($)', range: 'B2:B6', color: '#0071E3' },
            ],
          },
        ],
      },
      {
        id: 'sheet_team_focus',
        name: 'Team Focus',
        rows: 100,
        cols: 26,
        freezeRows: 1,
        freezeCols: 0,
        colWidths: { 0: 200, 1: 110, 2: 120, 3: 120 },
        rowHeights: {},
        conditionalRules: [],
        validations: {},
        cells: {
          A1: { raw: 'Team', style: headerStyle },
          B1: { raw: 'Headcount', style: { ...headerStyle, align: 'right' } },
          C1: { raw: 'Meetings/Wk', style: { ...headerStyle, align: 'right' } },
          D1: { raw: 'Focus Score', style: { ...headerStyle, align: 'right' } },

          A2: { raw: 'Platform Engineering' },
          B2: { raw: '7', style: { align: 'right' } },
          C2: { raw: '4', style: { align: 'right' } },
          D2: { raw: '=100-C2*6', style: { align: 'right', bold: true } },

          A3: { raw: 'Design Systems' },
          B3: { raw: '4', style: { align: 'right' } },
          C3: { raw: '5', style: { align: 'right' } },
          D3: { raw: '=100-C3*6', style: { align: 'right', bold: true } },

          A4: { raw: 'Product Ops' },
          B4: { raw: '5', style: { align: 'right' } },
          C4: { raw: '9', style: { align: 'right' } },
          D4: { raw: '=100-C4*6', style: { align: 'right', bold: true } },

          A5: { raw: 'Summary', style: { bold: true, bgColor: '#F3F4F6' } },
          B5: { raw: '=SUM(B2:B4)', style: { bold: true, align: 'right', bgColor: '#F3F4F6' } },
          C5: { raw: '=AVERAGE(C2:C4)', style: { bold: true, align: 'right', numberFormat: 'decimal2', bgColor: '#F3F4F6' } },
          D5: { raw: '=AVERAGE(D2:D4)', style: { bold: true, align: 'right', numberFormat: 'decimal2', bgColor: '#F3F4F6' } },
        },
        charts: [],
      },
    ],
  };
}

export function buildSampleSlideDeck(): SlideDeck {
  return {
    schemaVersion: 2,
    title: 'Q4 Synergy Pitch Deck',
    theme: 'minimal_light',
    transition: 'fade',
    updatedAt: nowIso(),
    slides: [
      {
        id: 'slide_1',
        layout: 'title',
        speakerNotes: 'Pause 3 seconds for dramatic effect. Ask if everyone can see your screen.',
        elements: [
          {
            id: 's1_badge',
            kind: 'pill_badge',
            x: 370,
            y: 120,
            w: 220,
            h: 34,
            rotation: 0,
            content: 'BOREDROOM 2.0 · Q4',
            fillColor: '#EFF6FF',
            textColor: '#0071E3',
            fontSize: 13,
            align: 'center',
            bold: true,
            opacity: 100,
          },
          {
            id: 's1_title',
            kind: 'heading',
            x: 80,
            y: 175,
            w: 800,
            h: 96,
            rotation: 0,
            content: 'Q4 Operational Excellence',
            fontSize: 52,
            align: 'center',
            bold: true,
            opacity: 100,
          },
          {
            id: 's1_sub',
            kind: 'text',
            x: 150,
            y: 285,
            w: 660,
            h: 64,
            rotation: 0,
            content: 'Turning three bullet points into a 45-minute epic — Boredroom Suite',
            fontSize: 21,
            align: 'center',
            opacity: 78,
          },
        ],
      },
      {
        id: 'slide_2',
        layout: 'title_body',
        speakerNotes: 'Nod empathetically while everyone silently checks their email.',
        elements: [
          {
            id: 's2_title',
            kind: 'heading',
            x: 64,
            y: 48,
            w: 832,
            h: 62,
            rotation: 0,
            content: 'Why Legacy Office Suites Hurt',
            fontSize: 36,
            align: 'left',
            bold: true,
            opacity: 100,
          },
          {
            id: 's2_sub',
            kind: 'text',
            x: 64,
            y: 110,
            w: 760,
            h: 36,
            rotation: 0,
            content: 'A deeply scientific diagnosis',
            fontSize: 18,
            align: 'left',
            opacity: 72,
          },
          {
            id: 's2_bullets',
            kind: 'bullet_list',
            x: 64,
            y: 170,
            w: 820,
            h: 290,
            rotation: 0,
            content:
              '14 stacked toolbars hiding the one button you actually need\nSpinning cloud icons right in the middle of executive demos\nAccidentally Replying All to 1,400 coworkers with "Thanks!"\nWaiting 9 seconds just to open a 2-page PDF',
            fontSize: 22,
            align: 'left',
            opacity: 96,
          },
        ],
      },
      {
        id: 'slide_3',
        layout: 'big_number',
        speakerNotes: 'Mention zero spinners twice; engineers in the back will immediately approve the budget.',
        elements: [
          {
            id: 's3_num',
            kind: 'heading',
            x: 120,
            y: 130,
            w: 720,
            h: 150,
            rotation: 0,
            content: '60 FPS',
            textColor: '#0071E3',
            fontSize: 96,
            align: 'center',
            bold: true,
            opacity: 100,
          },
          {
            id: 's3_desc',
            kind: 'text',
            x: 160,
            y: 300,
            w: 640,
            h: 84,
            rotation: 0,
            content: 'Local-first browser engine with zero cloud spinners and instant offline transitions.',
            fontSize: 23,
            align: 'center',
            opacity: 85,
          },
        ],
      },
      {
        id: 'slide_4',
        layout: 'two_column',
        speakerNotes: 'Emphasize protecting Tuesday at 2 PM from triple-bookings.',
        elements: [
          {
            id: 's4_title',
            kind: 'heading',
            x: 64,
            y: 48,
            w: 832,
            h: 62,
            rotation: 0,
            content: 'Q4 Priorities vs. Distractions',
            fontSize: 36,
            align: 'left',
            bold: true,
            opacity: 100,
          },
          {
            id: 's4_left',
            kind: 'rounded_card',
            x: 64,
            y: 140,
            w: 400,
            h: 320,
            rotation: 0,
            fillColor: '#ECFDF5',
            textColor: '#065F46',
            borderRadius: 16,
            content: 'DO MORE\n\n• Calm, focused drafting in Typo\n• Weekly Cellmate budget rollups\n• Protect Deep Focus blocks\n• Ship offline-first workflows',
            fontSize: 19,
            align: 'left',
            opacity: 100,
          },
          {
            id: 's4_right',
            kind: 'rounded_card',
            x: 496,
            y: 140,
            w: 400,
            h: 320,
            rotation: 0,
            fillColor: '#FEF2F2',
            textColor: '#991B1B',
            borderRadius: 16,
            content: 'DO LESS\n\n• Agenda-less status syncs\n• Tuesday 2 PM triple-bookings\n• Reply-All storms to 1,412 people\n• Files named final_v3_ACTUALLY_FINAL',
            fontSize: 19,
            align: 'left',
            opacity: 100,
          },
        ],
      },
      {
        id: 'slide_5',
        layout: 'quote',
        speakerNotes: 'Advance quickly to Q&A and press C to trigger confetti if anyone claps.',
        elements: [
          {
            id: 's5_quote',
            kind: 'heading',
            x: 96,
            y: 160,
            w: 768,
            h: 160,
            rotation: 0,
            content: '"The best meeting is the one that became a two-line Napkin note."',
            fontSize: 38,
            align: 'center',
            italic: true,
            opacity: 100,
          },
          {
            id: 's5_sub',
            kind: 'text',
            x: 180,
            y: 350,
            w: 600,
            h: 48,
            rotation: 0,
            content: 'Questions? (Please say no, lunch just arrived.)',
            fontSize: 20,
            align: 'center',
            opacity: 75,
          },
        ],
      },
    ],
  };
}

export function buildSampleMailWorkspace(): MailWorkspace {
  const now = Date.now();
  const isoAgo = (mins: number) => new Date(now - mins * 60_000).toISOString();
  const base = buildBlankMailWorkspace();

  return {
    ...base,
    threads: [
      {
        id: 'thread_replyall_storm',
        subject: 'URGENT: Please remove me from this distribution list',
        snippet: 'EVERYONE PLEASE STOP HITTING REPLY ALL. (Sent via Reply All to 1,412 recipients)',
        folder: 'inbox',
        category: 'chaos',
        labels: ['Urgent', 'Chaos'],
        unread: true,
        starred: false,
        muted: false,
        attachments: [],
        updatedAt: isoAgo(14),
        messages: [
          {
            id: 'msg_1a',
            fromName: 'Greg from Facilities',
            fromEmail: 'facilities@boredroom.local',
            to: ['everyone@boredroom.local'],
            cc: [],
            timestampIso: isoAgo(42),
            bodyText:
              'Hi everyone, a silver hatchback in row C left its headlights on. Also please stop microwaving fish in Kitchen A.',
            isOutgoing: false,
          },
          {
            id: 'msg_1b',
            fromName: 'Derek Vance',
            fromEmail: 'derek.vance@boredroom.local',
            to: ['everyone@boredroom.local', 'facilities@boredroom.local'],
            cc: ['all-hands@boredroom.local'],
            timestampIso: isoAgo(27),
            bodyText:
              'Please remove me from this list. I work remotely in Denver and do not own a silver hatchback.',
            isOutgoing: false,
          },
          {
            id: 'msg_1c',
            fromName: 'Priya Kapoor',
            fromEmail: 'priya.kapoor@boredroom.local',
            to: ['everyone@boredroom.local', 'derek.vance@boredroom.local'],
            cc: ['all-hands@boredroom.local'],
            timestampIso: isoAgo(14),
            bodyText:
              'EVERYONE PLEASE STOP HITTING REPLY ALL.\n\n(Sent via Reply All to 1,412 recipients)',
            isOutgoing: false,
          },
        ],
      },
      {
        id: 'thread_coffee_budget',
        subject: 'Q4 Budget Review — Pre-read & Coffee Line Item',
        snippet: 'Per my last email, Oat Milk is up 23% QoQ. Let us review Tuesday at 2 PM.',
        folder: 'inbox',
        category: 'important',
        labels: ['Finance'],
        unread: true,
        starred: true,
        muted: false,
        attachments: [
          {
            name: 'Q4 Department Budget & Coffee KPIs.cell.json',
            sizeBytes: 4280,
            mimeType: APP_REGISTRY.cellmate.mimeType,
            fileId: SAMPLE_CELL_BUDGET_ID,
          },
        ],
        updatedAt: isoAgo(58),
        messages: [
          {
            id: 'msg_2a',
            fromName: 'Morgan Chen (CFO)',
            fromEmail: 'morgan.chen@boredroom.local',
            to: ['you@local.workspace'],
            cc: ['finance@boredroom.local'],
            timestampIso: isoAgo(58),
            bodyText:
              'Hi team,\n\nPer my last email, Specialty Coffee & Oat Milk is up 23% QoQ. I attached the latest Cellmate budget sheet.\n\nCan we walk through the variance Tuesday at 2:00 PM? Hopefully your calendar is wide open.',
            isOutgoing: false,
          },
        ],
      },
      {
        id: 'thread_bagels',
        subject: 'Free bagels in Kitchen B (Update)',
        snippet: 'Only cinnamon raisin and one suspiciously heavy plain bagel remain. Godspeed.',
        folder: 'inbox',
        category: 'team',
        labels: ['Snack Committee'],
        unread: false,
        starred: false,
        muted: false,
        attachments: [],
        updatedAt: isoAgo(135),
        messages: [
          {
            id: 'msg_3a',
            fromName: 'Office Pantry Bot',
            fromEmail: 'snacks@boredroom.local',
            to: ['hq@boredroom.local'],
            cc: [],
            timestampIso: isoAgo(135),
            bodyText:
              'Update (3 minutes after announcement): All everything bagels and cream cheese have vanished. Only cinnamon raisin and one suspiciously heavy plain bagel remain. Godspeed.',
            isOutgoing: false,
          },
        ],
      },
      {
        id: 'thread_handbook',
        subject: 'Updated Employee Handbook PDF ready for Squint',
        snippet: 'Please pretend you read page 47 before Friday.',
        folder: 'inbox',
        category: 'important',
        labels: ['Definitely Could Be An Email'],
        unread: false,
        starred: false,
        muted: false,
        attachments: [
          {
            name: 'Boredroom_Employee_Handbook_Q4.pdf',
            sizeBytes: 18420,
            mimeType: 'application/pdf',
            fileId: SAMPLE_PDF_HANDBOOK_ID,
          },
        ],
        updatedAt: isoAgo(290),
        messages: [
          {
            id: 'msg_4a',
            fromName: 'Samira Patel (People Ops)',
            fromEmail: 'samira.patel@boredroom.local',
            to: ['you@local.workspace'],
            cc: [],
            timestampIso: isoAgo(290),
            bodyText:
              'Hello!\n\nThe Q4 Boredroom Employee Handbook & Quarterly Synergy Report is attached. Open it in Squint, apply your stamp of approval, and please pretend you read page 47 before Friday.',
            isOutgoing: false,
          },
        ],
      },
      {
        id: 'thread_q4_plan_sent',
        subject: 'Re: Q4 Master Plan Draft',
        snippet: 'Please leave inline comments instead of emailing back a renamed copy.',
        folder: 'sent',
        category: 'team',
        labels: [],
        unread: false,
        starred: false,
        muted: false,
        attachments: [
          {
            name: 'Q4 Master Plan (Final_v3_ACTUALLY_FINAL).typo.json',
            sizeBytes: 3120,
            mimeType: APP_REGISTRY.typo.mimeType,
            fileId: SAMPLE_TYPO_Q4_ID,
          },
        ],
        updatedAt: isoAgo(420),
        messages: [
          {
            id: 'msg_5a',
            fromName: 'You',
            fromEmail: 'you@local.workspace',
            to: ['alex.mercer@boredroom.local', 'priya.kapoor@boredroom.local'],
            cc: [],
            timestampIso: isoAgo(420),
            bodyText:
              'Sharing the latest Q4 Master Plan draft from Typo. Please leave margin comments directly in the doc instead of emailing back "Final_v4_FINAL.docx".',
            isOutgoing: true,
          },
        ],
      },
    ],
    updatedAt: nowIso(),
  };
}

export function buildSampleCalendarWorkspace(): CalendarWorkspace {
  const monday = getMondayOfWeek(new Date());
  const mon = toDateKey(monday);
  const tue = toDateKey(addDays(monday, 1));
  const wed = toDateKey(addDays(monday, 2));
  const thu = toDateKey(addDays(monday, 3));
  const fri = toDateKey(addDays(monday, 4));

  return {
    schemaVersion: 2,
    selectedDate: tue,
    secondaryTimezones: ['America/New_York', 'Europe/London'],
    updatedAt: nowIso(),
    events: [
      {
        id: 'ev_mon_focus',
        title: 'Deep Focus: System Architecture',
        date: mon,
        startMinutes: 9 * 60 + 30,
        durationMinutes: 90,
        allDay: false,
        location: 'Noise-Canceling Headphones',
        attendees: [],
        notes: 'Do not accept meetings during this sacred block.',
        category: 'focus',
        color: '#10b981',
        recurrence: { rule: 'weekly' },
      },
      {
        id: 'ev_mon_standup',
        title: 'Weekly Standup (Sitting Down)',
        date: mon,
        startMinutes: 11 * 60 + 30,
        durationMinutes: 30,
        allDay: false,
        location: 'Room 4B / Meet',
        attendees: [
          { email: 'priya.kapoor@boredroom.local', name: 'Priya Kapoor', rsvp: 'accepted' },
          { email: 'alex.mercer@boredroom.local', name: 'Alex Mercer', rsvp: 'accepted' },
        ],
        notes: 'Keep it under 12 minutes so we beat last week’s record.',
        category: 'meeting',
        color: '#3b82f6',
        recurrence: { rule: 'weekly' },
      },
      // Legendary Tuesday 2:00 PM Triple-Booking!
      {
        id: 'ev_tue_sync',
        title: 'Sync About the Sync',
        date: tue,
        startMinutes: 14 * 60,
        durationMinutes: 60,
        allDay: false,
        location: 'Boardroom A',
        attendees: [
          { email: 'chadwick.sterling@boredroom.local', name: 'Chadwick Sterling', rsvp: 'accepted' },
          { email: 'jordan.rivera@boredroom.local', name: 'Jordan Rivera', rsvp: 'tentative' },
        ],
        notes: 'Pre-aligning on what we will align on Thursday.',
        category: 'meeting',
        color: '#3b82f6',
      },
      {
        id: 'ev_tue_coffee',
        title: 'Q4 Coffee Budget Deep Dive',
        date: tue,
        startMinutes: 14 * 60,
        durationMinutes: 45,
        allDay: false,
        location: 'Finance War Room',
        attendees: [
          { email: 'morgan.chen@boredroom.local', name: 'Morgan Chen', rsvp: 'accepted' },
        ],
        notes: 'Defend the oat milk forecast with Cellmate charts.',
        category: 'deadline',
        color: '#ef4444',
        linkedDocId: SAMPLE_TYPO_Q4_ID,
      },
      {
        id: 'ev_tue_morale',
        title: 'Mandatory Morale Workshop',
        date: tue,
        startMinutes: 14 * 60 + 15,
        durationMinutes: 45,
        allDay: false,
        location: 'Atrium Lounge',
        attendees: [
          { email: 'samira.patel@boredroom.local', name: 'Samira Patel', rsvp: 'accepted' },
        ],
        notes: 'Attendance is strongly encouraged (i.e., required).',
        category: 'mandatory_fun',
        color: '#ec4899',
      },
      {
        id: 'ev_wed_critique',
        title: 'Design Critique: Calm UI',
        date: wed,
        startMinutes: 10 * 60,
        durationMinutes: 60,
        allDay: false,
        location: 'Studio 2',
        attendees: [
          { email: 'priya.kapoor@boredroom.local', name: 'Priya Kapoor', rsvp: 'accepted' },
        ],
        notes: 'Review dark-mode contrast and spacing rhythm across all 9 apps.',
        category: 'meeting',
        color: '#3b82f6',
      },
      {
        id: 'ev_wed_lunch',
        title: 'Lunch: Actually Leave Your Desk',
        date: wed,
        startMinutes: 12 * 60 + 30,
        durationMinutes: 60,
        allDay: false,
        location: 'Ramen Spot Downstairs',
        attendees: [],
        notes: 'No laptops allowed.',
        category: 'social',
        color: '#f59e0b',
      },
      {
        id: 'ev_thu_pitch',
        title: 'Executive Pitch Rehearsal',
        date: thu,
        startMinutes: 15 * 60,
        durationMinutes: 45,
        allDay: false,
        location: 'Slideways Presenter Mode',
        attendees: [
          { email: 'morgan.chen@boredroom.local', name: 'Morgan Chen', rsvp: 'tentative' },
        ],
        notes: 'Trim Slideways deck down to 5 razor-sharp slides.',
        category: 'meeting',
        color: '#3b82f6',
        linkedDeckId: SAMPLE_DECK_SYNERGY_ID,
      },
      {
        id: 'ev_fri_confetti',
        title: 'Friday Demo & Confetti Hour',
        date: fri,
        startMinutes: 16 * 60,
        durationMinutes: 45,
        allDay: false,
        location: 'All-Hands Stage',
        attendees: [],
        notes: 'Shipped week highlights + legally mandated confetti.',
        category: 'social',
        color: '#f59e0b',
        recurrence: { rule: 'weekly' },
      },
    ],
  };
}

export function buildSampleNapkinWorkspace(): NapkinWorkspace {
  const now = nowIso();
  return {
    schemaVersion: 2,
    notebooks: ['Quick Ideas', 'Meetings', 'Personal', 'Engineering'],
    trashedNotes: [],
    updatedAt: now,
    notes: [
      {
        id: 'note_uber_excuses',
        title: 'Startup Idea: Uber for Calendar Excuses',
        notebook: 'Quick Ideas',
        tags: ['genius', 'lunch'],
        pinned: true,
        tint: 'butter',
        markdown:
          "Press one button and a believable, polite calendar conflict appears 3 minutes before any 4 PM Friday meeting.\n\n**Monetization:** Freemium, $9/mo for the *'Executive-grade plumbing emergency'* tier.\n\nRelated thoughts in [[1:1 Notes with Morgan]] and lunch debrief at [[Office Lunch Spot Tier List]].",
        checklist: [
          { id: 'chk_1', text: 'Check if domain is taken', done: true },
          { id: 'chk_2', text: 'Pitch in Slideways', done: false },
        ],
        sketches: [
          {
            id: 'sketch_synergy_coffee',
            title: 'Synergy vs. Coffee Curve',
            paper: 'dots',
            height: 240,
            strokes: [
              // Y & X axes
              {
                id: 'st_axis_y',
                tool: 'pen',
                color: 'ink',
                size: 2.4,
                opacity: 0.75,
                points: [
                  [72, 34, 0.5],
                  [72, 198, 0.5],
                ],
              },
              {
                id: 'st_axis_x',
                tool: 'pen',
                color: 'ink',
                size: 2.4,
                opacity: 0.75,
                points: [
                  [72, 198, 0.5],
                  [540, 198, 0.5],
                ],
              },
              // Hockey-stick Synergy curve
              {
                id: 'st_curve',
                tool: 'pen',
                color: '#0071E3',
                size: 3.6,
                opacity: 1,
                points: [
                  [84, 186, 0.45],
                  [160, 180, 0.5],
                  [245, 168, 0.55],
                  [330, 140, 0.6],
                  [410, 96, 0.7],
                  [490, 44, 0.8],
                ],
              },
              // Peak highlight
              {
                id: 'st_hi',
                tool: 'highlighter',
                color: '#FACC15',
                size: 16,
                opacity: 0.38,
                points: [
                  [445, 62, 0.5],
                  [512, 38, 0.5],
                ],
              },
            ],
          },
        ],
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'note_1on1_morgan',
        title: '1:1 Notes with Morgan',
        notebook: 'Meetings',
        tags: ['1on1', 'q4'],
        pinned: true,
        tint: 'sky',
        markdown:
          'Topics to cover:\n- Cellmate formula engine shipped ahead of schedule\n- Need approval for better espresso beans (ROI backed by Q4 Budget sheet)\n- Ask about Q1 headcount for the Platform team\n- Casually gauge reaction to [[Startup Idea: Uber for Calendar Excuses]]\n\nSee [[Boredroom Shortcuts to Memorize]] before presenting live.',
        checklist: [
          { id: 'chk_m1', text: 'Share Q4 Master Plan link', done: true },
          { id: 'chk_m2', text: 'Export budget sheet as PDF', done: false },
        ],
        sketches: [],
        pdfCitations: [
          {
            fileId: SAMPLE_PDF_HANDBOOK_ID,
            fileName: 'Boredroom_Employee_Handbook_Q4.pdf',
            page: 2,
            excerpt: 'Any meeting under 15 minutes legally qualifies as an email.',
          },
        ],
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'note_shortcuts',
        title: 'Boredroom Shortcuts to Memorize',
        notebook: 'Engineering',
        tags: ['productivity', 'tips'],
        pinned: false,
        tint: 'mint',
        markdown:
          '- `Ctrl/Cmd + K` — Command Palette across every app and file\n- `Ctrl/Cmd + Shift + L` — Instant Light / Dark toggle\n- `Ctrl/Cmd + Shift + B` — Boss is coming! Panic ledger\n- `Alt + 1..9` — Jump straight to any app\n- `?` — Full shortcut reference\n\nReferenced in [[1:1 Notes with Morgan]].',
        checklist: [],
        sketches: [],
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'note_lunch_tier',
        title: 'Office Lunch Spot Tier List',
        notebook: 'Personal',
        tags: ['food', 'lunch'],
        pinned: false,
        tint: 'blush',
        markdown:
          '### S-Tier\n- Tonkotsu Ramen downstairs\n- Wood-fired Focaccia\n\n### A-Tier\n- Tacos on 4th\n- Mediterranean bowls\n\n### C-Tier\n- Sad airport-priced lobby salad\n\n*Pair with [[Startup Idea: Uber for Calendar Excuses]] to defend a 60-minute lunch.*',
        checklist: [],
        sketches: [],
        createdAt: now,
        updatedAt: now,
      },
    ],
  };
}

export function buildSampleFormWorkspace(): FormWorkspace {
  const now = nowIso();
  return {
    schemaVersion: 2,
    updatedAt: now,
    forms: [
      {
        id: 'form_snack_audit',
        title: 'Mandatory Q4 Office Snack & Vibe Audit',
        description:
          'Please complete this 60-second questionnaire so Facilities can stop ordering exclusively unflavored rice cakes.',
        accentColor: '#BE185D',
        published: true,
        presentationMode: 'classic',
        welcomeMessage: 'Help calibrate Q1 kitchen morale with data.',
        thankYouMessage: 'Your snack democracy vote has been logged locally.',
        celebrateOnSubmit: true,
        updatedAt: now,
        questions: [
          {
            id: 'q_kitchen',
            prompt: 'Which kitchen upgrade would most improve morale?',
            kind: 'single_choice',
            required: true,
            options: [
              'Proper Espresso Machine',
              'Sparkling Water on Tap',
              'Warm Pretzel Warmer',
              'Replacing Cinnamon Raisin Bagels',
            ],
            helperText: 'Choose wisely; Q4 budget is watching.',
          },
          {
            id: 'q_ratio',
            prompt: 'Rate the current meeting-to-work ratio (1 = Help, 5 = Zen)',
            kind: 'rating',
            required: true,
            options: [],
            helperText: 'Responses are anonymous unless you write your name below.',
          },
          {
            id: 'q_agenda',
            prompt: 'Should meetings without an agenda auto-cancel after 5 minutes?',
            kind: 'yes_no',
            required: true,
            options: ['Yes', 'No'],
            helperText: '',
          },
          {
            id: 'q_snack',
            prompt: 'Any bold snack requests for Q1?',
            kind: 'short_text',
            required: false,
            options: [],
            helperText: 'No durian. Facilities was very clear last time.',
          },
        ],
        submissions: [
          {
            id: 'sub_1',
            submittedAt: now,
            respondent: 'Priya K.',
            answers: {
              q_kitchen: ['Proper Espresso Machine'],
              q_ratio: ['4'],
              q_agenda: ['Yes'],
              q_snack: ['Dark chocolate almonds'],
            },
          },
          {
            id: 'sub_2',
            submittedAt: now,
            respondent: 'Jordan R.',
            answers: {
              q_kitchen: ['Proper Espresso Machine'],
              q_ratio: ['3'],
              q_agenda: ['Yes'],
              q_snack: ['Matcha kit-kats'],
            },
          },
          {
            id: 'sub_3',
            submittedAt: now,
            respondent: 'Morgan C.',
            answers: {
              q_kitchen: ['Sparkling Water on Tap'],
              q_ratio: ['4'],
              q_agenda: ['Yes'],
              q_snack: ['Pistachios (pre-shelled for velocity)'],
            },
          },
          {
            id: 'sub_4',
            submittedAt: now,
            respondent: 'Samira P.',
            answers: {
              q_kitchen: ['Warm Pretzel Warmer'],
              q_ratio: ['5'],
              q_agenda: ['Yes'],
              q_snack: ['Chili mango slices'],
            },
          },
        ],
      },
      {
        id: 'form_meeting_cert',
        title: 'Meeting Necessity Certification',
        description: 'Required before booking more than 4 people for over 30 minutes.',
        accentColor: '#0071E3',
        published: false,
        presentationMode: 'conversational',
        celebrateOnSubmit: true,
        updatedAt: now,
        questions: [
          {
            id: 'q_cert_email',
            prompt: 'Could this have been a Napkin note or ReplyAll email?',
            kind: 'yes_no',
            required: true,
            options: ['Yes', 'No'],
            helperText: 'Be honest with yourself.',
          },
          {
            id: 'q_cert_decision',
            prompt: 'What concrete decision will be made by the end?',
            kind: 'long_text',
            required: true,
            options: [],
            helperText: "'Alignment' is not a concrete decision.",
          },
        ],
        submissions: [],
      },
    ],
  };
}

export function buildSampleSquintWorkspace(): SquintWorkspace {
  const now = nowIso();
  return {
    schemaVersion: 2,
    recentFileId: SAMPLE_PDF_HANDBOOK_ID,
    annotations: [
      {
        id: 'ann_handbook_1',
        fileId: SAMPLE_PDF_HANDBOOK_ID,
        page: 1,
        kind: 'highlight',
        x: 0.076,
        y: 0.178,
        w: 0.3,
        h: 0.02,
        color: '#FDE047',
        opacity: 0.42,
        text: 'Key Q4 Synergy Metrics',
        createdAt: now,
      },
      {
        id: 'ann_handbook_2',
        fileId: SAMPLE_PDF_HANDBOOK_ID,
        page: 2,
        kind: 'sticky_note',
        x: 0.78,
        y: 0.24,
        w: 0.04,
        h: 0.04,
        color: '#FBBF24',
        text: 'Remind team: meetings without agendas are legally podcasts.',
        createdAt: now,
      },
    ],
    savedSignatures: [
      {
        id: 'sig_default',
        label: 'Executive Approval',
        kind: 'typed',
        text: 'A. Synergy',
        font: 'serif',
      },
    ],
    updatedAt: now,
  };
}

// ---------------------------------------------------------------------------
// Workspace Seeding & Active File Materialization
// ---------------------------------------------------------------------------

export async function ensureActiveFileForApp(drive: DriveService, app: AppId): Promise<FileMeta | null> {
  if (app === 'hoard' || app === 'squint') {
    return null;
  }
  const existing = await drive.listFilesForApp(app);
  if (existing.length > 0) {
    return existing[0];
  }
  const blankTitle = APP_REGISTRY[app].blankTitle;
  const blankDoc = buildBlankDocumentForApp(app, blankTitle);
  return drive.createDocumentFile(app, blankTitle, blankDoc);
}

export async function createSampleForApp(drive: DriveService, app: AppId): Promise<FileMeta | null> {
  switch (app) {
    case 'typo': {
      const q4Doc = buildSampleTypoQ4Doc();
      const meta = await drive.createDocumentFile(
        'typo',
        'Q4 Master Plan (Final_v3_ACTUALLY_FINAL)',
        q4Doc,
        {
          id: SAMPLE_TYPO_Q4_ID,
          starred: true,
          tags: ['q4', 'strategy', 'final'],
          dedupeName: false,
        },
      );
      const roughDraft: TypoDoc = {
        ...q4Doc,
        subtitle: q4Doc.subtitle.replace('60 frames per second', '30 frames per second (legacy)'),
      };
      await drive.createSnapshot(meta.id, 'v1 — Pre-coffee rough draft', roughDraft);
      return meta;
    }
    case 'cellmate':
      return drive.createDocumentFile(
        'cellmate',
        'Q4 Department Budget & Coffee KPIs',
        buildSampleCellmateWorkbook(),
        {
          id: SAMPLE_CELL_BUDGET_ID,
          starred: true,
          tags: ['budget', 'kpi', 'coffee'],
          dedupeName: false,
        },
      );
    case 'slideways':
      return drive.createDocumentFile('slideways', 'Q4 Synergy Pitch Deck', buildSampleSlideDeck(), {
        id: SAMPLE_DECK_SYNERGY_ID,
        starred: true,
        tags: ['pitch', 'q4', 'slides'],
        dedupeName: false,
      });
    case 'replyall':
      return drive.createDocumentFile('replyall', 'ReplyAll Mailbox', buildSampleMailWorkspace(), {
        id: SAMPLE_MAIL_ID,
        tags: ['inbox'],
        dedupeName: false,
      });
    case 'overbook':
      return drive.createDocumentFile('overbook', 'Overbook Schedule', buildSampleCalendarWorkspace(), {
        id: SAMPLE_CAL_ID,
        tags: ['schedule'],
        dedupeName: false,
      });
    case 'napkin':
      return drive.createDocumentFile('napkin', 'Napkin Notebooks', buildSampleNapkinWorkspace(), {
        id: SAMPLE_NAPKIN_ID,
        tags: ['notes'],
        dedupeName: false,
      });
    case 'redtape':
      return drive.createDocumentFile('redtape', 'RedTape Surveys', buildSampleFormWorkspace(), {
        id: SAMPLE_FORM_ID,
        tags: ['surveys'],
        dedupeName: false,
      });
    case 'squint': {
      const { generateHandbookPdfBytes } = await import('@/engines/pdf/handbook');
      const pdfBytes = await generateHandbookPdfBytes();
      const pdfMeta = await drive.createBlobFile(
        'squint',
        'Boredroom_Employee_Handbook_Q4.pdf',
        pdfBytes,
        'application/pdf',
        {
          id: SAMPLE_PDF_HANDBOOK_ID,
          folderPath: '/PDFs',
          starred: true,
          tags: ['handbook', 'q4'],
          dedupeName: false,
        },
      );
      await drive.createDocumentFile('squint', 'Squint Annotations', buildSampleSquintWorkspace(), {
        id: SAMPLE_SQUINT_ID,
        folderPath: '/Workspace',
        hidden: true,
        dedupeName: false,
      });
      return pdfMeta;
    }
    case 'hoard':
      await loadDemoWorkspace(drive);
      return null;
  }
}

export async function loadDemoWorkspace(drive: DriveService): Promise<FileMeta[]> {
  const created: FileMeta[] = [];

  const typoQ4 = await createSampleForApp(drive, 'typo');
  if (typoQ4) created.push(typoQ4);

  const charter = await drive.createDocumentFile(
    'typo',
    'Mandatory Fun Committee Charter',
    buildSampleTypoCharterDoc(),
    {
      id: SAMPLE_TYPO_CHARTER_ID,
      tags: ['culture', 'hr'],
      dedupeName: false,
    },
  );
  created.push(charter);

  const appsToSeed: AppId[] = ['cellmate', 'slideways', 'replyall', 'overbook', 'napkin', 'redtape', 'squint'];
  for (const app of appsToSeed) {
    const meta = await createSampleForApp(drive, app);
    if (meta) created.push(meta);
  }

  return created;
}
