import { APP_REGISTRY, type AppId } from './apps';
import type { HumorDial } from './settings';

export function pickTone(humor: HumorDial, fullText: string, zenText: string): string {
  return humor === 'full' ? fullText : zenText;
}

export function getAppTagline(app: AppId, humor: HumorDial): string {
  const meta = APP_REGISTRY[app];
  return humor === 'full' ? meta.taglineFull : meta.taglineZen;
}

export type BoredErrorKind =
  | 'not_found'
  | 'storage_failed'
  | 'parse_failed'
  | 'invalid_input'
  | 'import_failed';

export interface BoredErrorMessage {
  clear: string;
  quip: string;
}

export function boredError(kind: BoredErrorKind, detail: string): BoredErrorMessage {
  switch (kind) {
    case 'not_found':
      return {
        clear: `Could not find '${detail}'.`,
        quip: 'It either moved to a different folder or took an unannounced sabbatical.',
      };
    case 'storage_failed':
      return {
        clear: `Failed to persist workspace data: ${detail}`,
        quip: 'Your browser storage declined the meeting invite.',
      };
    case 'parse_failed':
      return {
        clear: `Could not parse file content: ${detail}`,
        quip: 'Even our strict parser had to squint at that syntax.',
      };
    case 'invalid_input':
      return {
        clear: `Invalid input: ${detail}`,
        quip: "Let's circle back with values that obey the laws of physics.",
      };
    case 'import_failed':
      return {
        clear: `Import failed: ${detail}`,
        quip: "That archive arrived with strong 'sent from my phone' energy.",
      };
  }
}

export function formatBoredError(kind: BoredErrorKind, detail: string, humor: HumorDial): string {
  const err = boredError(kind, detail);
  return humor === 'full' ? `${err.clear} — ${err.quip}` : err.clear;
}

export const LOADING_QUIPS: readonly string[] = [
  'Aligning synergies at 60 frames per second...',
  'Bundling excuses at local-first speed...',
  'Warming up the spreadsheet cells...',
  'Polishing the rounded corners...',
  "Rehearsing 'you're on mute'...",
  'Defragmenting the coffee budget...',
  'Converting three bullets into a Q4 strategy...',
  'Checking if this could have been an email...',
];

export interface EmptyStateCopy {
  title: string;
  subtitleFull: string;
  subtitleZen: string;
}

export const EMPTY_STATES: Readonly<Record<AppId, EmptyStateCopy>> = {
  typo: {
    title: 'No document open yet',
    subtitleFull: 'Create a fresh draft now and let Future You fix the typos.',
    subtitleZen: 'Create a blank document or open an existing file from Hoard.',
  },
  cellmate: {
    title: 'No workbook selected',
    subtitleFull: 'Start a spreadsheet and give those numbers a cozy home.',
    subtitleZen: 'Create a new workbook or import a CSV or XLSX file.',
  },
  slideways: {
    title: 'Your deck is blissfully empty',
    subtitleFull: 'Add your first slide before someone asks for a 40-slide appendix.',
    subtitleZen: 'Create a slide or choose a layout template to begin presenting.',
  },
  replyall: {
    title: 'Inbox Zero achieved',
    subtitleFull: 'Enjoy these 14 seconds of peace before the next company-wide thread.',
    subtitleZen: 'No messages in this mailbox. Compose a message or import an .eml file.',
  },
  overbook: {
    title: 'Zero meetings scheduled',
    subtitleFull: 'A suspiciously open calendar. Enjoy it while it lasts.',
    subtitleZen: 'No events scheduled for this period. Click any slot or press C to add one.',
  },
  napkin: {
    title: 'No notes in this notebook',
    subtitleFull: 'Jot down that billion-dollar thought before lunch erases it.',
    subtitleZen: 'Create a new note or start a Daily Note to capture ideas.',
  },
  redtape: {
    title: 'No forms created yet',
    subtitleFull: 'Build a questionnaire so people can finally vote on office snacks.',
    subtitleZen: 'Create a blank form or choose a starter template to collect responses.',
  },
  hoard: {
    title: 'This folder is empty',
    subtitleFull: "Drop files here. We promise not to ask why you have 12 versions of final_v3.",
    subtitleZen: 'Drop files to upload, or create a new document, spreadsheet, or folder.',
  },
  squint: {
    title: 'No PDF loaded',
    subtitleFull: 'Open a PDF from Hoard, export one from Typo, or drop one in to pretend you read page 47.',
    subtitleZen: 'Open a PDF from Hoard, choose one from your computer, or drop a file here.',
  },
};

export function getEmptyStateCopy(app: AppId, humor: HumorDial): { title: string; subtitle: string } {
  const entry = EMPTY_STATES[app];
  return {
    title: entry.title,
    subtitle: humor === 'full' ? entry.subtitleFull : entry.subtitleZen,
  };
}

export const SYNERGY_PHRASES: readonly string[] = [
  'Proactive Paradigm Alignment',
  'Frictionless Deliverable Velocity',
  'Zero-Trust Snack Governance',
  'Cross-Functional Calendar Tetris',
  'Async-First Sync Strategy',
  'Actionable Synergy Runway',
];

export const SYNERGY_STATEMENTS: readonly string[] = [
  'Circle back to leverage cross-functional paradigm bandwidth',
  'Double-click on low-hanging north-star deliverables',
  'Align stakeholder runways for scalable thought-leadership',
  'Operationalize holistic synergy across vertical silos',
  'Boil the ocean gently until Q4 optics stabilize',
  'Socialize the deck offline before we cascade actionables',
  'Empower agile blue-sky ideation at enterprise velocity',
  'Right-size our mission-critical bandwidth touchpoints',
];

export type FormulaErrorCode =
  | '#DIV/0!'
  | '#REF!'
  | '#NAME?'
  | '#VALUE!'
  | '#N/A'
  | '#CYCLE!'
  | '#NUM!';

export const FORMULA_ERROR_INFO: Readonly<Record<FormulaErrorCode, BoredErrorMessage>> = {
  '#DIV/0!': {
    clear: 'Division by zero.',
    quip: 'Dividing by zero violates both arithmetic and company policy.',
  },
  '#REF!': {
    clear: 'Invalid or out-of-bounds cell reference.',
    quip: 'That cell packed its desk and left the building.',
  },
  '#NAME?': {
    clear: 'Unrecognized function or named range.',
    quip: 'We checked the org chart and nobody works here by that name.',
  },
  '#VALUE!': {
    clear: 'Incompatible value type in formula.',
    quip: 'You asked math to chew on a word salad.',
  },
  '#N/A': {
    clear: 'Value not available or lookup match not found.',
    quip: 'Searched the entire spreadsheet and found only existential emptiness.',
  },
  '#CYCLE!': {
    clear: 'Circular reference detected across dependent cells.',
    quip: 'These cells have been in a recursive alignment meeting since Q2.',
  },
  '#NUM!': {
    clear: 'Numeric overflow or invalid math domain.',
    quip: 'That number wandered past infinity and refused to return.',
  },
};

export const SCRIPT_ERROR_QUIPS = {
  syntax: "The macro parser squinted hard and still couldn't read that line.",
  runtime: 'Your script tried something bold and got gently escorted out by HR.',
  stepBudget: 'We stopped this loop before your browser fan achieved lift-off.',
  divByZero: 'Dividing by zero is strictly prohibited outside quarterly projections.',
  unknownCommand: "That command isn't in the employee handbook.",
} as const;

export const PDF_ERROR_QUIPS = {
  notAPdf: "Squint checked the label twice. Whatever this is, it's definitely not wearing a PDF badge.",
  encrypted: 'This PDF is password-protected. Enter the password to unlock it locally.',
  corrupt: 'The cross-reference table appears to have taken an unapproved sabbatical.',
  noPages: 'Finally, a report you can honestly claim to have read cover-to-cover.',
  generic: 'Squint zoomed to 400% and still could not decode that PDF stream.',
} as const;

export const VALIDATION_QUIPS = {
  required: 'Compliance says leaving it blank is an audit finding.',
  email: 'We tried delivering a carrier pigeon to that address and HR intervened.',
  date: 'Even Overbook cannot schedule meetings on February 32nd.',
  url: 'That URL looks like it was typed during a bumpy commute.',
  number: 'Please enter an actual number — Q4 projections require digits.',
} as const;

export function productivityQuip(wordCount: number, humor: HumorDial): string {
  if (humor === 'zen') {
    if (wordCount === 0) return 'Blank draft';
    const mins = Math.max(1, Math.ceil(wordCount / 220));
    return `~${mins} min read`;
  }
  if (wordCount === 0) return 'A pristine void of limitless synergy.';
  if (wordCount <= 45) return 'Short enough to survive a Slack thread.';
  if (wordCount <= 150) return 'Officially longer than the meeting agenda it replaces.';
  if (wordCount <= 350) return 'Substantial enough to earn a nod in Q4 review.';
  if (wordCount <= 700) return 'Approaching thought-leadership velocity.';
  return 'Full manifesto achieved. Finance is nervously taking notes.';
}

export function overbookConflictHeadline(
  concurrency: number,
  timeLabel: string,
  dateLabel: string,
  humor: HumorDial,
): string {
  if (humor === 'zen') {
    return `${concurrency} overlapping events at ${timeLabel} (${dateLabel}).`;
  }
  if (concurrency === 2) {
    return `Double-booked at ${timeLabel} (${dateLabel}). Unless you've mastered mitosis, decline or move one.`;
  }
  if (concurrency === 3) {
    return `Triple-booked at ${timeLabel} (${dateLabel}). Time to master astral projection — or decline two.`;
  }
  return `${concurrency}× booked at ${timeLabel} (${dateLabel}). Your calendar has officially achieved quantum superposition.`;
}

export interface JargonSuggestion {
  phrase: string;
  replacement: string;
  quip: string;
}

export const JARGON_DETOX_DICTIONARY: readonly JargonSuggestion[] = [
  {
    phrase: 'synergize',
    replacement: 'collaborate',
    quip: 'Human teams collaborate; spreadsheets synergize.',
  },
  {
    phrase: 'circle back',
    replacement: 'follow up',
    quip: 'Translates corporate orbit into actual scheduling.',
  },
  {
    phrase: 'low-hanging fruit',
    replacement: 'quick wins',
    quip: 'The orchard metaphor has been harvested dry.',
  },
  {
    phrase: 'boil the ocean',
    replacement: 'overcomplicate the scope',
    quip: 'Facilities asked us to stop boiling oceans in the breakroom.',
  },
  {
    phrase: 'double-click',
    replacement: 'examine closely',
    quip: 'Save double-clicking for actual desktop icons.',
  },
  {
    phrase: 'bandwidth',
    replacement: 'time',
    quip: 'You are a human, not an Ethernet cable.',
  },
  {
    phrase: 'per my last email',
    replacement: 'as noted earlier',
    quip: 'Reduces passive-aggressive voltage by 64%.',
  },
  {
    phrase: 'north star',
    replacement: 'main goal',
    quip: 'Celestial navigation is optional for Q4 sprints.',
  },
  {
    phrase: 'deep dive',
    replacement: 'detailed review',
    quip: 'No scuba certification required.',
  },
  {
    phrase: 'touch base',
    replacement: 'check in',
    quip: 'Baseball metaphors declined for clarity.',
  },
];

export const CORPORATE_STAMPS: readonly { id: string; label: string; color: string }[] = [
  { id: 'approved', label: 'APPROVED', color: '#1D9A6C' },
  { id: 'draft', label: 'DRAFT', color: '#0071E3' },
  { id: 'confidential-ish', label: 'CONFIDENTIAL-ISH', color: '#C97A00' },
  { id: 'synergy-certified', label: 'SYNERGY CERTIFIED', color: '#4F46E5' },
  { id: 'could-be-email', label: 'COULD HAVE BEEN AN EMAIL', color: '#D93025' },
  { id: 'denied-by-legal', label: 'DENIED BY LEGAL', color: '#BE185D' },
];

export const REPLYALL_TOASTS = {
  archived: 'Out of sight, out of Q4 scope.',
  snoozed: 'A bold gift to Future You.',
  trashed: 'Some emails belong in the digital shredder.',
  draftSaved: 'Smart move — sleep on it before hitting send.',
  wiseReply: 'Wisdom prevails — HR has cancelled the 3 PM check-in.',
  boldReplyAll: 'May your Slack DMs remain merciful.',
  simulatedMail: 'Inbox Zero lasted a heroic 6 seconds.',
  undoneSend: 'Recalled before anyone screenshot it for Slack.',
} as const;

export const PANIC_REPORT_HEADER = 'ERP-LEDGER-PRO v4.12 // CONSOLIDATED FY26 Q4 AUDIT';
export const PANIC_REPORT_STATUS = 'SESSION: SECURE // READ-ONLY';

export const PANIC_REPORT_LINES: readonly string[] = [
  '====================================================================================',
  '  COST CENTER     |  REVENUE ($M)  |  OPEX ($M)  |  EBITDA %  |  VARIANCE  |  STATE',
  '------------------------------------------------------------------------------------',
  '  NA-EAST-01      |       142.84   |     101.22  |     29.1%  |    +4.12%  |  AUDITED',
  '  NA-WEST-02      |       118.40   |      88.15  |     25.5%  |    +2.80%  |  AUDITED',
  '  EMEA-NORTH-04   |        94.62   |      71.09  |     24.9%  |    +1.15%  |  LOCKED ',
  '  EMEA-SOUTH-05   |        63.18   |      48.44  |     23.3%  |    -0.42%  |  REVIEW ',
  '  APAC-CORE-09    |        92.27   |      65.81  |     28.7%  |    +5.04%  |  AUDITED',
  '------------------------------------------------------------------------------------',
  '  CONSOLIDATED    |       511.31   |     374.71  |     26.7%  |    +2.94%  |  CLEAN  ',
  '====================================================================================',
  '',
  '  ANNUALIZED RUN-RATE:      $2,045.24M    |  GROSS MARGIN:       68.4%',
  '  FREE CASH FLOW (YTD):      $112.90M     |  CAPEX RATIO:         6.2%',
  '  DEFERRED REVENUE:           $84.16M     |  SOX COMPLIANCE:     PASS',
  '',
  '  AUDIT NOTES:',
  '  [1] All regional ledgers reconciled against sub-ledger batch #2026-Q4-0891.',
  '  [2] Variance thresholds within +/- 6.0% executive steering tolerance.',
  '  [3] Press Ctrl+Shift+B (or Esc) when the coast is clear.',
];

export function getRandomQuip(pool: readonly string[], seed?: number): string {
  if (pool.length === 0) return '';
  const idx =
    typeof seed === 'number'
      ? Math.abs(Math.floor(seed)) % pool.length
      : Math.floor(Math.random() * pool.length);
  return pool[idx];
}
