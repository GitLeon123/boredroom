import type { AppId } from './apps';

// ---------------------------------------------------------------------------
// Shared Workspace & Drive Models
// ---------------------------------------------------------------------------

export interface FileMeta {
  id: string;
  name: string;
  folderPath: string;
  app: AppId;
  mimeType: string;
  storageKind: 'document' | 'blob';
  sizeBytes: number;
  starred: boolean;
  trashed: boolean;
  hidden?: boolean;
  tags: string[];
  createdAt: string;
  updatedAt: string;
  versionCount: number;
  thumbnailDataUrl?: string;
}

export interface FileVersionSnapshot {
  id: string;
  fileId: string;
  label: string;
  createdAt: string;
  sizeBytes: number;
  payload: unknown;
}

export interface FolderRecord {
  path: string;
  createdAt: string;
}

export interface SavedMacro {
  id: string;
  name: string;
  description: string;
  targetApp: AppId | 'any';
  script: string;
  createdAt: string;
  updatedAt: string;
}

export type ToastLevel = 'info' | 'success' | 'warning' | 'error';

export interface ToastPayload {
  id: string;
  title: string;
  quip?: string;
  level: ToastLevel;
  actionLabel?: string;
  onAction?: () => void;
  durationMs?: number;
}

// ---------------------------------------------------------------------------
// 1. Typo — Documents
// ---------------------------------------------------------------------------

export interface TypoDoc {
  schemaVersion: 2;
  title: string;
  subtitle: string;
  icon: string;
  content: Record<string, unknown>;
  comments: TypoComment[];
  pageMode: boolean;
  fontFamily: 'sans' | 'serif' | 'mono';
  wordGoal?: number;
  linkedEventId?: string;
  updatedAt: string;
}

export interface TypoComment {
  id: string;
  anchorText: string;
  commentMarkId?: string;
  author: string;
  body: string;
  createdAt: string;
  resolved: boolean;
  replies: { id: string; author: string; body: string; createdAt: string }[];
}

// ---------------------------------------------------------------------------
// 2. Cellmate — Spreadsheets
// ---------------------------------------------------------------------------

export interface CellmateWorkbook {
  schemaVersion: 2;
  title: string;
  activeSheet: number;
  namedRanges: Record<string, string>;
  sheets: SpreadsheetSheet[];
  updatedAt: string;
}

export interface SpreadsheetSheet {
  id: string;
  name: string;
  rows: number;
  cols: number;
  freezeRows: number;
  freezeCols: number;
  cells: Record<string, CellData>;
  colWidths: Record<number, number>;
  rowHeights: Record<number, number>;
  conditionalRules: ConditionalRule[];
  validations: Record<string, CellValidation>;
  charts: SheetChart[];
}

export interface CellData {
  raw: string;
  style?: CellStyle;
  note?: string;
}

export interface CellStyle {
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strikethrough?: boolean;
  fontSize?: number;
  wrapText?: boolean;
  borderAll?: boolean;
  borderBottom?: boolean;
  mergeSpan?: [number, number];
  align?: 'left' | 'center' | 'right';
  bgColor?: string;
  textColor?: string;
  numberFormat?: 'general' | 'currency' | 'percent' | 'decimal2' | 'integer' | 'date';
}

export interface ConditionalRule {
  id: string;
  range: string;
  op: 'gt' | 'gte' | 'lt' | 'lte' | 'eq' | 'neq' | 'between' | 'contains' | 'colorScale' | 'dataBar';
  threshold: string;
  threshold2?: string;
  bgColor: string;
  textColor?: string;
}

export interface CellValidation {
  kind: 'list' | 'number' | 'checkbox';
  options?: string[];
  min?: number;
  max?: number;
}

export interface SheetChart {
  id: string;
  title: string;
  kind: 'bar' | 'stackedBar' | 'line' | 'area' | 'pie' | 'donut' | 'scatter';
  labelRange: string;
  seriesRanges: { name: string; range: string; color?: string }[];
  floating?: { x: number; y: number; w: number; h: number };
}

// ---------------------------------------------------------------------------
// 3. Slideways — Presentations
// ---------------------------------------------------------------------------

export type SlideThemeId =
  | 'minimal_light'
  | 'obsidian_dark'
  | 'warm_editorial'
  | 'sage_studio'
  | 'midnight_keynote';

export type SlideTransition = 'fade' | 'slide' | 'zoom' | 'dramatic_spin';

export interface SlideDeck {
  schemaVersion: 2;
  title: string;
  theme: SlideThemeId;
  transition: SlideTransition;
  slides: Slide[];
  updatedAt: string;
}

export interface Slide {
  id: string;
  layout:
    | 'title'
    | 'title_body'
    | 'two_column'
    | 'section'
    | 'big_number'
    | 'quote'
    | 'chart_metric'
    | 'blank';
  elements: SlideElement[];
  speakerNotes: string;
  accentOverride?: string;
  background?: { type: 'theme' | 'solid' | 'gradient' | 'image'; value: string };
}

export type SlideElementKind =
  | 'heading'
  | 'text'
  | 'bullet_list'
  | 'rounded_card'
  | 'pill_badge'
  | 'circle'
  | 'arrow'
  | 'line'
  | 'metric_card'
  | 'table'
  | 'chart'
  | 'image'
  | 'code'
  | 'icon';

export interface SlideElement {
  id: string;
  kind: SlideElementKind;
  x: number;
  y: number;
  w: number;
  h: number;
  rotation: number;
  groupId?: string;
  content: string;
  fillColor?: string;
  textColor?: string;
  strokeColor?: string;
  strokeWidth?: number;
  borderRadius?: number;
  shadow?: 'none' | 'sm' | 'md' | 'lg';
  fontSize: number;
  align: 'left' | 'center' | 'right';
  bold?: boolean;
  italic?: boolean;
  opacity: number;
  buildOrder?: number;
  tableRows?: string[][];
  chartConfig?: {
    kind: 'bar' | 'line' | 'pie' | 'donut' | 'area';
    title: string;
    data: { label: string; value: number; color?: string }[];
    linkedSheet?: { fileId: string; sheetName: string; chartId: string };
  };
  imageBlobId?: string;
  imageUrl?: string;
  codeLang?: string;
  iconName?: string;
  placeholder?: string;
}

// ---------------------------------------------------------------------------
// 4. ReplyAll — Email
// ---------------------------------------------------------------------------

export type MailFolder = 'inbox' | 'starred' | 'snoozed' | 'sent' | 'drafts' | 'archive' | 'trash';
export type SplitInboxTab = 'all' | 'important' | 'team' | 'chaos';

export interface MailWorkspace {
  schemaVersion: 2;
  threads: EmailThread[];
  rules: MailRule[];
  signature: string;
  snippets: { id: string; title: string; body: string }[];
  updatedAt: string;
}

export interface EmailThread {
  id: string;
  subject: string;
  snippet: string;
  folder: MailFolder;
  category: Exclude<SplitInboxTab, 'all'>;
  labels: string[];
  unread: boolean;
  starred: boolean;
  muted: boolean;
  snoozedUntilIso?: string;
  scheduledSendIso?: string;
  attachments: EmailAttachment[];
  messages: EmailMessage[];
  updatedAt: string;
}

export interface EmailMessage {
  id: string;
  fromName: string;
  fromEmail: string;
  to: string[];
  cc: string[];
  bcc?: string[];
  timestampIso: string;
  bodyText: string;
  bodyHtml?: string;
  isOutgoing: boolean;
}

export interface EmailAttachment {
  name: string;
  sizeBytes: number;
  mimeType: string;
  fileId?: string;
}

export interface MailRule {
  id: string;
  name: string;
  enabled: boolean;
  matchMode: 'all' | 'any';
  conditions: {
    field: 'sender' | 'subject' | 'body' | 'any' | 'hasAttachment';
    operator: 'contains' | 'notContains' | 'equals' | 'startsWith' | 'isTrue';
    value: string;
  }[];
  actions: {
    kind: 'addLabel' | 'star' | 'archive' | 'markRead' | 'snooze' | 'mute';
    value?: string;
  }[];
  stopProcessing?: boolean;
}

// ---------------------------------------------------------------------------
// 5. Overbook — Calendar
// ---------------------------------------------------------------------------

export type EventCategory =
  | 'meeting'
  | 'focus'
  | 'deadline'
  | 'social'
  | 'personal'
  | 'mandatory_fun';

export type RecurrenceRule = 'daily' | 'weekdays' | 'weekly' | 'biweekly' | 'monthly' | 'yearly';

export interface CalendarWorkspace {
  schemaVersion: 2;
  events: CalendarEvent[];
  selectedDate: string;
  secondaryTimezones: string[];
  updatedAt: string;
}

export interface CalendarEvent {
  id: string;
  title: string;
  date: string;
  startMinutes: number;
  durationMinutes: number;
  allDay: boolean;
  location: string;
  conferenceUrl?: string;
  attendees: {
    email: string;
    name?: string;
    rsvp: 'accepted' | 'tentative' | 'declined' | 'pending';
  }[];
  notes: string;
  category: EventCategory;
  color: string;
  recurrence?: { rule: RecurrenceRule; until?: string; count?: number; exdates?: string[] };
  linkedDocId?: string;
  linkedDeckId?: string;
}

// ---------------------------------------------------------------------------
// 6. Napkin — Notes & Knowledge Graph
// ---------------------------------------------------------------------------

export type NoteTint = 'default' | 'butter' | 'sky' | 'mint' | 'blush' | 'lavender';

export interface NapkinWorkspace {
  schemaVersion: 2;
  notebooks: string[];
  notes: NapkinNote[];
  trashedNotes: NapkinNote[];
  updatedAt: string;
}

export interface NapkinNote {
  id: string;
  title: string;
  markdown: string;
  notebook: string;
  tags: string[];
  pinned: boolean;
  tint: NoteTint;
  checklist: { id: string; text: string; done: boolean }[];
  sketches: NapkinSketch[];
  pdfCitations?: { fileId: string; fileName: string; page: number; excerpt: string }[];
  createdAt: string;
  updatedAt: string;
}

export interface NapkinSketch {
  id: string;
  title?: string;
  paper: 'dots' | 'grid' | 'lines' | 'blank';
  height: number;
  strokes: SketchStroke[];
}

export interface SketchStroke {
  id: string;
  tool: 'pen' | 'highlighter' | 'rect' | 'ellipse' | 'arrow';
  color: string;
  size: number;
  opacity: number;
  points: [number, number, number?][];
}

// ---------------------------------------------------------------------------
// 7. RedTape — Forms & Survey Analytics
// ---------------------------------------------------------------------------

export type FormQuestionKind =
  | 'short_text'
  | 'long_text'
  | 'single_choice'
  | 'multi_choice'
  | 'dropdown'
  | 'rating'
  | 'nps'
  | 'yes_no'
  | 'date'
  | 'email'
  | 'number'
  | 'url'
  | 'file_upload'
  | 'matrix'
  | 'signature'
  | 'section_break';

export interface FormWorkspace {
  schemaVersion: 2;
  forms: RedTapeForm[];
  updatedAt: string;
}

export interface RedTapeForm {
  id: string;
  title: string;
  description: string;
  accentColor: string;
  published: boolean;
  presentationMode: 'classic' | 'conversational';
  welcomeMessage?: string;
  thankYouMessage?: string;
  celebrateOnSubmit: boolean;
  questions: FormQuestion[];
  submissions: FormSubmission[];
  updatedAt: string;
}

export interface FormQuestion {
  id: string;
  prompt: string;
  kind: FormQuestionKind;
  required: boolean;
  options: string[];
  matrixColumns?: string[];
  helperText: string;
  logicMode?: 'all' | 'any';
  conditions?: {
    sourceQuestionId: string;
    operator: 'equals' | 'not_equals' | 'contains' | 'gt' | 'lt' | 'is_answered';
    value: string;
  }[];
}

export interface FormSubmission {
  id: string;
  submittedAt: string;
  respondent: string;
  answers: Record<string, string[]>;
}

// ---------------------------------------------------------------------------
// 8. Squint — PDF Studio
// ---------------------------------------------------------------------------

export type PdfAnnotationKind =
  | 'highlight'
  | 'underline'
  | 'strikethrough'
  | 'sticky_note'
  | 'textbox'
  | 'ink'
  | 'rect'
  | 'arrow'
  | 'stamp'
  | 'signature'
  | 'redaction'
  | 'bookmark';

export interface SquintWorkspace {
  schemaVersion: 2;
  recentFileId?: string;
  annotations: PdfAnnotation[];
  savedSignatures: {
    id: string;
    label: string;
    kind: 'drawn' | 'typed';
    strokes?: SketchStroke[];
    text?: string;
    font?: string;
  }[];
  updatedAt: string;
}

export interface PdfAnnotation {
  id: string;
  fileId: string;
  page: number;
  kind: PdfAnnotationKind;
  x: number;
  y: number;
  w: number;
  h: number;
  rects?: { x: number; y: number; w: number; h: number }[];
  color: string;
  opacity?: number;
  text?: string;
  stampLabel?: string;
  strokes?: SketchStroke[];
  createdAt: string;
}
