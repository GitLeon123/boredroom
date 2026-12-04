import { nowIso, toDateKey, uid, type NapkinNote, type NoteTint } from '@/core';

export interface NoteTintMeta {
  id: NoteTint;
  label: string;
  dot: string;
}

export const NOTE_TINTS: readonly NoteTintMeta[] = [
  { id: 'default', label: 'Paper', dot: '#A1A1AA' },
  { id: 'butter', label: 'Butter', dot: '#EAB308' },
  { id: 'sky', label: 'Sky', dot: '#3B82F6' },
  { id: 'mint', label: 'Mint', dot: '#10B981' },
  { id: 'blush', label: 'Blush', dot: '#EC4899' },
  { id: 'lavender', label: 'Lavender', dot: '#8B5CF6' },
] as const;

export const NOTEBOOK_COLORS: readonly string[] = [
  '#CA8A04',
  '#0071E3',
  '#1D9A6C',
  '#BE185D',
  '#7C3AED',
  '#0284C7',
  '#EA580C',
  '#0D9488',
];

export function getNotebookColor(notebook: string, notebooks: readonly string[]): string {
  const idx = notebooks.indexOf(notebook);
  if (idx >= 0) return NOTEBOOK_COLORS[idx % NOTEBOOK_COLORS.length];
  let hash = 0;
  for (let i = 0; i < notebook.length; i++) {
    hash = (hash * 31 + notebook.charCodeAt(i)) | 0;
  }
  return NOTEBOOK_COLORS[Math.abs(hash) % NOTEBOOK_COLORS.length];
}

export interface NapkinTemplate {
  id: string;
  name: string;
  description: string;
  notebook: string;
  tags: string[];
  tint: NoteTint;
  build: () => NapkinNote;
}

export const NAPKIN_TEMPLATES: readonly NapkinTemplate[] = [
  {
    id: 'tpl_meeting',
    name: 'Meeting Notes',
    description: 'Agenda, discussion highlights, decisions, and action items.',
    notebook: 'Meetings',
    tags: ['meeting', 'notes'],
    tint: 'sky',
    build: () => {
      const now = nowIso();
      const today = toDateKey(new Date());
      return {
        id: uid('note'),
        title: `Meeting Notes — ${today}`,
        notebook: 'Meetings',
        tags: ['meeting', 'notes'],
        pinned: false,
        tint: 'sky',
        markdown: [
          '## Context & Attendees',
          '- **Date:** ' + today,
          '- **Attendees:** You, Team',
          '- **Goal:** Leave with one clear decision and fewer follow-up syncs.',
          '',
          '## Agenda',
          '1. Review progress since last check-in',
          '2. Unblock open decisions',
          '3. Confirm next milestones',
          '',
          '## Key Decisions',
          '> Capture concrete commitments here so nobody asks "what did we decide?" on Friday.',
        ].join('\n'),
        checklist: [
          { id: uid('chk'), text: 'Share summary note with attendees', done: false },
          { id: uid('chk'), text: 'Assign owners to open follow-ups', done: false },
        ],
        sketches: [],
        createdAt: now,
        updatedAt: now,
      };
    },
  },
  {
    id: 'tpl_1on1',
    name: '1:1 Check-In',
    description: 'Wins, roadblocks, priorities, and growth topics.',
    notebook: 'Meetings',
    tags: ['1on1', 'checkin'],
    tint: 'mint',
    build: () => {
      const now = nowIso();
      const today = toDateKey(new Date());
      return {
        id: uid('note'),
        title: `1:1 Check-In — ${today}`,
        notebook: 'Meetings',
        tags: ['1on1', 'checkin'],
        pinned: false,
        tint: 'mint',
        markdown: [
          '## Wins & Energy Check',
          '- What felt great this week?',
          '- What drained energy or caused unnecessary friction?',
          '',
          '## Priorities & Roadblocks',
          '- Top 2 deliverables in flight',
          '- Decisions or context needed',
          '',
          '## Career & Craft',
          '- One skill or project to stretch into next month',
        ].join('\n'),
        checklist: [
          { id: uid('chk'), text: 'Review last week’s action items', done: false },
          { id: uid('chk'), text: 'Confirm focus time for upcoming sprint', done: false },
        ],
        sketches: [],
        createdAt: now,
        updatedAt: now,
      };
    },
  },
  {
    id: 'tpl_rfc',
    name: 'Architecture RFC',
    description: 'Problem statement, design proposal, trade-off table, and rollout checklist.',
    notebook: 'Engineering',
    tags: ['rfc', 'architecture'],
    tint: 'lavender',
    build: () => {
      const now = nowIso();
      return {
        id: uid('note'),
        title: 'RFC: Proposed System Design',
        notebook: 'Engineering',
        tags: ['rfc', 'architecture'],
        pinned: false,
        tint: 'lavender',
        markdown: [
          '## Problem Statement',
          'Describe the user pain point, technical bottleneck, and why solving it now matters.',
          '',
          '## Proposed Architecture',
          '- Keep state local-first with predictable persistence boundaries.',
          '- Eliminate unnecessary round-trips and keep interactions under 16ms.',
          '',
          '## Trade-offs & Alternatives',
          '| Option | Pros | Cons |',
          '| --- | --- | --- |',
          '| Option A (Recommended) | Simple, offline-first, fast | Requires local schema migration |',
          '| Option B (Status Quo) | Zero work today | Accumulates latency and complexity |',
          '',
          '## Open Questions',
          '- What telemetry or verification proves this works before broad rollout?',
        ].join('\n'),
        checklist: [
          { id: uid('chk'), text: 'Circulate RFC for async review', done: false },
          { id: uid('chk'), text: 'Verify edge cases and failure modes', done: false },
          { id: uid('chk'), text: 'Sign off & promote final spec to Typo', done: false },
        ],
        sketches: [],
        createdAt: now,
        updatedAt: now,
      };
    },
  },
  {
    id: 'tpl_brainstorm',
    name: 'Brainstorm Napkin',
    description: 'Messy genius, wild bets, and a fresh dot-grid sketch pad ready to draw.',
    notebook: 'Quick Ideas',
    tags: ['brainstorm', 'idea'],
    tint: 'butter',
    build: () => {
      const now = nowIso();
      return {
        id: uid('note'),
        title: 'Back-of-the-Napkin Brainstorm',
        notebook: 'Quick Ideas',
        tags: ['brainstorm', 'idea'],
        pinned: false,
        tint: 'butter',
        markdown: [
          '## The Spark',
          'What is the ==one-sentence pitch== that makes people lean in?',
          '',
          '## Wild Bets',
          '- What if we removed 80% of the steps?',
          '- What would the 10× calmer version look like?',
          '',
          '## Sketch & Rough Diagram',
          'Use the inline sketch pad below to map out flows before opening Slideways.',
        ].join('\n'),
        checklist: [
          { id: uid('chk'), text: 'Stress-test the idea with a teammate', done: false },
          { id: uid('chk'), text: 'Sketch core flow below', done: false },
        ],
        sketches: [
          {
            id: uid('sketch'),
            title: 'Napkin Diagram',
            paper: 'dots',
            height: 260,
            strokes: [],
          },
        ],
        createdAt: now,
        updatedAt: now,
      };
    },
  },
];

export function buildDailyNote(dateKey = toDateKey(new Date())): NapkinNote {
  const now = nowIso();
  const formatted = new Date(`${dateKey}T12:00:00`).toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  });
  return {
    id: uid('note'),
    title: dateKey,
    notebook: 'Daily',
    tags: ['daily'],
    pinned: false,
    tint: 'butter',
    markdown: [
      `## ${formatted}`,
      '',
      '### Top Focus',
      '- What single outcome makes today a win?',
      '',
      '### Scratchpad & Links',
      'Jot quick thoughts or type `[[` to connect existing notes.',
    ].join('\n'),
    checklist: [
      { id: uid('chk'), text: 'Review calendar & protect one focus block', done: false },
      { id: uid('chk'), text: 'Ship priority task before afternoon syncs', done: false },
      { id: uid('chk'), text: 'Wrap up notes & clear inbox', done: false },
    ],
    sketches: [],
    createdAt: now,
    updatedAt: now,
  };
}

export function isDailyNote(note: NapkinNote): boolean {
  return (
    note.notebook === 'Daily' ||
    /^\d{4}-\d{2}-\d{2}$/.test(note.title.trim()) ||
    note.tags.includes('daily')
  );
}
