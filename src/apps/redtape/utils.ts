import {
  VALIDATION_QUIPS,
  nowIso,
  uid,
  type FormQuestion,
  type FormQuestionKind,
  type FormSubmission,
  type HumorDial,
  type RedTapeForm,
} from '@/core';

export const FORM_ACCENT_SWATCHES = [
  { value: '#BE185D', label: 'Berry Rose', color: '#BE185D' },
  { value: '#0071E3', label: 'Ocean Blue', color: '#0071E3' },
  { value: '#1D9A6C', label: 'Sage Green', color: '#1D9A6C' },
  { value: '#C97A00', label: 'Warm Amber', color: '#C97A00' },
  { value: '#4F46E5', label: 'Studio Indigo', color: '#4F46E5' },
  { value: '#52525B', label: 'Graphite Slate', color: '#52525B' },
] as const;

export const CHART_PALETTE = [
  '#BE185D',
  '#0071E3',
  '#1D9A6C',
  '#C97A00',
  '#4F46E5',
  '#0284C7',
  '#D97706',
  '#7C3AED',
  '#0D9488',
  '#DC2626',
] as const;

export type FieldCategory = 'Text & Contact' | 'Choice' | 'Scales & Grids' | 'Rich & Layout';

export interface FieldKindMeta {
  kind: FormQuestionKind;
  label: string;
  shortLabel: string;
  description: string;
  category: FieldCategory;
}

export const FIELD_CATALOG: readonly FieldKindMeta[] = [
  {
    kind: 'short_text',
    label: 'Short Text',
    shortLabel: 'Short text',
    description: 'Single-line answer',
    category: 'Text & Contact',
  },
  {
    kind: 'long_text',
    label: 'Long Text',
    shortLabel: 'Paragraph',
    description: 'Multi-line paragraph',
    category: 'Text & Contact',
  },
  {
    kind: 'email',
    label: 'Email',
    shortLabel: 'Email',
    description: 'Validated email address',
    category: 'Text & Contact',
  },
  {
    kind: 'number',
    label: 'Number',
    shortLabel: 'Number',
    description: 'Numeric value or count',
    category: 'Text & Contact',
  },
  {
    kind: 'url',
    label: 'Website / URL',
    shortLabel: 'URL',
    description: 'Link with format check',
    category: 'Text & Contact',
  },
  {
    kind: 'date',
    label: 'Date',
    shortLabel: 'Date',
    description: 'Calendar date picker',
    category: 'Text & Contact',
  },
  {
    kind: 'single_choice',
    label: 'Multiple Choice',
    shortLabel: 'Single choice',
    description: 'Pick one option',
    category: 'Choice',
  },
  {
    kind: 'multi_choice',
    label: 'Checkboxes',
    shortLabel: 'Multi choice',
    description: 'Pick one or more',
    category: 'Choice',
  },
  {
    kind: 'dropdown',
    label: 'Dropdown',
    shortLabel: 'Dropdown',
    description: 'Compact select list',
    category: 'Choice',
  },
  {
    kind: 'yes_no',
    label: 'Yes / No',
    shortLabel: 'Yes / No',
    description: 'Quick binary choice',
    category: 'Choice',
  },
  {
    kind: 'rating',
    label: 'Star Rating (1–5)',
    shortLabel: 'Rating',
    description: '5-star satisfaction scale',
    category: 'Scales & Grids',
  },
  {
    kind: 'nps',
    label: 'NPS Scale (0–10)',
    shortLabel: 'NPS 0–10',
    description: 'Net Promoter opinion scale',
    category: 'Scales & Grids',
  },
  {
    kind: 'matrix',
    label: 'Matrix / Likert Grid',
    shortLabel: 'Matrix',
    description: 'Rate multiple rows across columns',
    category: 'Scales & Grids',
  },
  {
    kind: 'file_upload',
    label: 'File Upload',
    shortLabel: 'File upload',
    description: 'Save to Hoard or attach existing file',
    category: 'Rich & Layout',
  },
  {
    kind: 'signature',
    label: 'Signature Pad',
    shortLabel: 'Signature',
    description: 'Hand-drawn canvas signature',
    category: 'Rich & Layout',
  },
  {
    kind: 'section_break',
    label: 'Section / Page Break',
    shortLabel: 'Page break',
    description: 'Splits form into wizard pages',
    category: 'Rich & Layout',
  },
] as const;

export const FIELD_CATEGORIES: readonly FieldCategory[] = [
  'Text & Contact',
  'Choice',
  'Scales & Grids',
  'Rich & Layout',
] as const;

export function getFieldMeta(kind: FormQuestionKind): FieldKindMeta {
  return FIELD_CATALOG.find((item) => item.kind === kind) ?? FIELD_CATALOG[0];
}

export type LogicOperator = NonNullable<FormQuestion['conditions']>[number]['operator'];

export const LOGIC_OPERATOR_OPTIONS: readonly { value: LogicOperator; label: string }[] = [
  { value: 'equals', label: 'equals' },
  { value: 'not_equals', label: 'does not equal' },
  { value: 'contains', label: 'contains' },
  { value: 'gt', label: 'is greater than (>)' },
  { value: 'lt', label: 'is less than (<)' },
  { value: 'is_answered', label: 'is answered' },
] as const;

export function isChoiceKind(kind: FormQuestionKind): boolean {
  return kind === 'single_choice' || kind === 'multi_choice' || kind === 'dropdown';
}

export function isChartableKind(kind: FormQuestionKind): boolean {
  return (
    kind === 'single_choice' ||
    kind === 'multi_choice' ||
    kind === 'dropdown' ||
    kind === 'yes_no' ||
    kind === 'rating' ||
    kind === 'nps' ||
    kind === 'matrix'
  );
}

export function createQuestion(kind: FormQuestionKind = 'short_text'): FormQuestion {
  const base: FormQuestion = {
    id: uid('q'),
    prompt: kind === 'section_break' ? 'Next Section' : '',
    kind,
    required: false,
    options: [],
    helperText: '',
  };

  switch (kind) {
    case 'single_choice':
    case 'multi_choice':
    case 'dropdown':
      base.options = ['Option 1', 'Option 2'];
      break;
    case 'yes_no':
      base.options = ['Yes', 'No'];
      break;
    case 'matrix':
      base.options = ['Quality', 'Speed', 'Clarity'];
      base.matrixColumns = ['Poor', 'Fair', 'Good', 'Great'];
      break;
    default:
      break;
  }

  return base;
}

export function convertQuestionKind(q: FormQuestion, nextKind: FormQuestionKind): FormQuestion {
  if (q.kind === nextKind) return q;
  const next: FormQuestion = {
    ...q,
    kind: nextKind,
    required: nextKind === 'section_break' ? false : q.required,
  };

  if (isChoiceKind(nextKind)) {
    const existing = q.options.filter((opt) => opt.trim().length > 0 && opt !== 'Yes' && opt !== 'No');
    next.options = existing.length > 0 ? existing : ['Option 1', 'Option 2'];
    next.matrixColumns = undefined;
  } else if (nextKind === 'yes_no') {
    next.options = ['Yes', 'No'];
    next.matrixColumns = undefined;
  } else if (nextKind === 'matrix') {
    next.options = q.options.length > 0 ? [...q.options] : ['Quality', 'Speed', 'Clarity'];
    next.matrixColumns =
      q.matrixColumns && q.matrixColumns.length > 0
        ? [...q.matrixColumns]
        : ['Poor', 'Fair', 'Good', 'Great'];
  } else {
    next.options = [];
    next.matrixColumns = undefined;
    if (nextKind === 'section_break' && !next.prompt.trim()) {
      next.prompt = 'Next Section';
    }
  }
  return next;
}

export function createBlankForm(title = 'Untitled form'): RedTapeForm {
  return {
    id: uid('form'),
    title,
    description: '',
    accentColor: '#BE185D',
    published: false,
    presentationMode: 'classic',
    welcomeMessage: '',
    thankYouMessage: '',
    celebrateOnSubmit: true,
    questions: [createQuestion('short_text')],
    submissions: [],
    updatedAt: nowIso(),
  };
}

export function duplicateForm(source: RedTapeForm): RedTapeForm {
  const idMap = new Map<string, string>();
  const clonedQuestions = source.questions.map((q) => {
    const nextId = uid('q');
    idMap.set(q.id, nextId);
    return { ...q, id: nextId };
  });

  const remappedQuestions: FormQuestion[] = clonedQuestions.map((q) => ({
    ...q,
    options: [...q.options],
    matrixColumns: q.matrixColumns ? [...q.matrixColumns] : undefined,
    conditions: q.conditions?.map((cond) => ({
      ...cond,
      sourceQuestionId: idMap.get(cond.sourceQuestionId) ?? cond.sourceQuestionId,
    })),
  }));

  return {
    ...source,
    id: uid('form'),
    title: `${source.title || 'Untitled form'} (Copy)`,
    published: false,
    questions: remappedQuestions,
    submissions: [],
    updatedAt: nowIso(),
  };
}

export function duplicateQuestion(q: FormQuestion): FormQuestion {
  return {
    ...q,
    id: uid('q'),
    options: [...q.options],
    matrixColumns: q.matrixColumns ? [...q.matrixColumns] : undefined,
    conditions: q.conditions ? q.conditions.map((c) => ({ ...c })) : undefined,
  };
}

// ---------------------------------------------------------------------------
// Hoard file reference & Matrix cell encoding
// ---------------------------------------------------------------------------

const HOARD_REF_PREFIX = 'hoard:';
const MATRIX_SEP = '::';

export function encodeHoardFileRef(fileId: string, fileName: string): string {
  return `${HOARD_REF_PREFIX}${fileId}:${fileName}`;
}

export function parseHoardFileRef(raw: string): { fileId: string; fileName: string } | null {
  if (!raw.startsWith(HOARD_REF_PREFIX)) return null;
  const rest = raw.slice(HOARD_REF_PREFIX.length);
  const sep = rest.indexOf(':');
  if (sep <= 0) return null;
  return {
    fileId: rest.slice(0, sep),
    fileName: rest.slice(sep + 1) || 'Attached file',
  };
}

export function encodeMatrixCell(row: string, col: string): string {
  return `${row}${MATRIX_SEP}${col}`;
}

export function parseMatrixCell(raw: string): { row: string; col: string } | null {
  const idx = raw.indexOf(MATRIX_SEP);
  if (idx < 0) return null;
  return {
    row: raw.slice(0, idx),
    col: raw.slice(idx + MATRIX_SEP.length),
  };
}

export function parseMatrixAnswers(values: readonly string[] | undefined): Record<string, string> {
  const map: Record<string, string> = {};
  if (!values) return map;
  for (const raw of values) {
    const parsed = parseMatrixCell(raw);
    if (parsed) {
      map[parsed.row] = parsed.col;
    }
  }
  return map;
}

export function sanitizeFolderSegment(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/[\\/:*?"<>|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .slice(0, 48);
  return cleaned || 'Untitled form';
}

// ---------------------------------------------------------------------------
// Conditional Logic Engine
// ---------------------------------------------------------------------------

export function getSuggestedValuesForQuestion(q: FormQuestion | undefined): string[] | null {
  if (!q) return null;
  switch (q.kind) {
    case 'single_choice':
    case 'multi_choice':
    case 'dropdown': {
      const opts = q.options.map((o) => o.trim()).filter(Boolean);
      return opts.length > 0 ? opts : null;
    }
    case 'yes_no':
      return ['Yes', 'No'];
    case 'rating':
      return ['1', '2', '3', '4', '5'];
    case 'nps':
      return ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10'];
    default:
      return null;
  }
}

export function evaluateCondition(
  cond: NonNullable<FormQuestion['conditions']>[number],
  answers: Record<string, string[]>,
  visibleIds?: ReadonlySet<string>,
): boolean {
  if (visibleIds && !visibleIds.has(cond.sourceQuestionId)) {
    return false;
  }
  const vals = (answers[cond.sourceQuestionId] ?? []).map((v) => v.trim()).filter(Boolean);
  const target = cond.value.trim().toLowerCase();

  switch (cond.operator) {
    case 'is_answered':
      return vals.length > 0;
    case 'equals':
      if (!target) return vals.length > 0;
      return vals.some((v) => v.toLowerCase() === target);
    case 'not_equals':
      if (vals.length === 0) return false;
      if (!target) return true;
      return vals.every((v) => v.toLowerCase() !== target);
    case 'contains':
      if (!target) return vals.length > 0;
      return vals.some((v) => v.toLowerCase().includes(target));
    case 'gt': {
      const targetNum = Number(cond.value.trim());
      if (!Number.isFinite(targetNum) || vals.length === 0) return false;
      return vals.some((v) => {
        const n = Number(v);
        return Number.isFinite(n) && n > targetNum;
      });
    }
    case 'lt': {
      const targetNum = Number(cond.value.trim());
      if (!Number.isFinite(targetNum) || vals.length === 0) return false;
      return vals.some((v) => {
        const n = Number(v);
        return Number.isFinite(n) && n < targetNum;
      });
    }
  }
}

export function getVisibleQuestionIds(
  questions: readonly FormQuestion[],
  answers: Record<string, string[]>,
): Set<string> {
  const visible = new Set<string>();
  const earlierIds = new Set<string>();

  for (const q of questions) {
    const validConditions = (q.conditions ?? []).filter(
      (c) => c.sourceQuestionId && earlierIds.has(c.sourceQuestionId),
    );
    if (validConditions.length === 0) {
      visible.add(q.id);
    } else {
      const mode = q.logicMode ?? 'all';
      const matches =
        mode === 'any'
          ? validConditions.some((c) => evaluateCondition(c, answers, visible))
          : validConditions.every((c) => evaluateCondition(c, answers, visible));
      if (matches) {
        visible.add(q.id);
      }
    }
    earlierIds.add(q.id);
  }

  return visible;
}

export function isQuestionVisible(
  question: FormQuestion,
  allQuestions: readonly FormQuestion[],
  answers: Record<string, string[]>,
): boolean {
  return getVisibleQuestionIds(allQuestions, answers).has(question.id);
}

// ---------------------------------------------------------------------------
// Multi-Page Section Splitting
// ---------------------------------------------------------------------------

export interface FormPage {
  index: number;
  title: string;
  description: string;
  questions: FormQuestion[];
}

export function splitQuestionsIntoPages(visibleQuestions: readonly FormQuestion[]): FormPage[] {
  const pages: FormPage[] = [];
  let current: FormPage = {
    index: 0,
    title: 'General',
    description: '',
    questions: [],
  };

  for (const q of visibleQuestions) {
    if (q.kind === 'section_break') {
      if (current.questions.length > 0 || pages.length > 0) {
        pages.push(current);
      }
      current = {
        index: pages.length,
        title: q.prompt.trim() || `Section ${pages.length + 1}`,
        description: q.helperText.trim(),
        questions: [],
      };
    } else {
      current.questions.push(q);
    }
  }

  if (current.questions.length > 0 || pages.length === 0) {
    pages.push(current);
  }

  return pages.map((p, idx) => ({ ...p, index: idx }));
}

// ---------------------------------------------------------------------------
// Validation Engine
// ---------------------------------------------------------------------------

export interface FieldValidationError {
  clear: string;
  quip?: string;
}

export function isValidIsoDate(raw: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw.trim());
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

export function isValidEmail(raw: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(raw.trim());
}

export function isValidUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed || /\s/.test(trimmed)) return false;
  const candidate = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;
  try {
    const parsed = new URL(candidate);
    return parsed.hostname.includes('.') && parsed.hostname.length >= 3;
  } catch {
    return false;
  }
}

export function validateQuestionAnswer(
  q: FormQuestion,
  vals: readonly string[] | undefined,
  humor: HumorDial,
): FieldValidationError | null {
  if (q.kind === 'section_break') return null;
  const cleaned = (vals ?? []).map((v) => v.trim()).filter(Boolean);

  if (q.kind === 'matrix') {
    const rows = q.options.filter((r) => r.trim().length > 0);
    const parsed = parseMatrixAnswers(cleaned);
    if (q.required && rows.some((r) => !parsed[r])) {
      return {
        clear: 'Please select an option for every row.',
        quip: humor === 'full' ? VALIDATION_QUIPS.required : undefined,
      };
    }
    return null;
  }

  if (q.required && cleaned.length === 0) {
    return {
      clear: 'This field is required.',
      quip: humor === 'full' ? VALIDATION_QUIPS.required : undefined,
    };
  }

  if (cleaned.length === 0) return null;
  const first = cleaned[0];

  switch (q.kind) {
    case 'email':
      if (!isValidEmail(first)) {
        return {
          clear: 'Please enter a valid email address.',
          quip: humor === 'full' ? VALIDATION_QUIPS.email : undefined,
        };
      }
      break;
    case 'date':
      if (!isValidIsoDate(first)) {
        return {
          clear: 'Please enter a valid date (YYYY-MM-DD).',
          quip: humor === 'full' ? VALIDATION_QUIPS.date : undefined,
        };
      }
      break;
    case 'url':
      if (!isValidUrl(first)) {
        return {
          clear: 'Please enter a valid website URL.',
          quip: humor === 'full' ? VALIDATION_QUIPS.url : undefined,
        };
      }
      break;
    case 'number':
      if (!Number.isFinite(Number(first))) {
        return {
          clear: 'Please enter a valid number.',
          quip: humor === 'full' ? VALIDATION_QUIPS.number : undefined,
        };
      }
      break;
    default:
      break;
  }

  return null;
}

export function validateQuestions(
  questions: readonly FormQuestion[],
  answers: Record<string, string[]>,
  humor: HumorDial,
): Record<string, FieldValidationError> {
  const errors: Record<string, FieldValidationError> = {};
  for (const q of questions) {
    const err = validateQuestionAnswer(q, answers[q.id], humor);
    if (err) {
      errors[q.id] = err;
    }
  }
  return errors;
}

// ---------------------------------------------------------------------------
// Analytics & Cross-Filtering Helpers
// ---------------------------------------------------------------------------

export interface CrossFilter {
  questionId: string;
  questionPrompt: string;
  value: string;
  matchKind: 'exact' | 'nps_bucket' | 'matrix_cell';
  displayValue: string;
}

export function getNpsBucket(score: number): 'Detractors (0–6)' | 'Passives (7–8)' | 'Promoters (9–10)' {
  if (score >= 9) return 'Promoters (9–10)';
  if (score >= 7) return 'Passives (7–8)';
  return 'Detractors (0–6)';
}

export function doesSubmissionMatchFilter(sub: FormSubmission, filter: CrossFilter): boolean {
  const vals = sub.answers[filter.questionId] ?? [];
  if (vals.length === 0) return false;

  if (filter.matchKind === 'nps_bucket') {
    const n = Number(vals[0]);
    if (!Number.isFinite(n)) return false;
    return getNpsBucket(n) === filter.value;
  }

  if (filter.matchKind === 'matrix_cell') {
    return vals.some((v) => v === filter.value);
  }

  const target = filter.value.trim().toLowerCase();
  return vals.some((v) => v.trim().toLowerCase() === target);
}

export function formatAnswerForDisplay(q: FormQuestion, vals: readonly string[] | undefined): string {
  const cleaned = (vals ?? []).map((v) => v.trim()).filter(Boolean);
  if (cleaned.length === 0) return '';

  switch (q.kind) {
    case 'rating':
      return `${cleaned[0]} / 5 ★`;
    case 'nps': {
      const n = Number(cleaned[0]);
      return Number.isFinite(n) ? `${n} / 10` : cleaned[0];
    }
    case 'file_upload':
      return cleaned
        .map((v) => {
          const ref = parseHoardFileRef(v);
          return ref ? ref.fileName : v;
        })
        .join(', ');
    case 'signature':
      return cleaned[0].startsWith('data:image/') ? 'Signed' : cleaned[0];
    case 'matrix':
      return cleaned
        .map((v) => {
          const cell = parseMatrixCell(v);
          return cell ? `${cell.row}: ${cell.col}` : v;
        })
        .join('; ');
    default:
      return cleaned.join(', ');
  }
}

export function formatAnswerForCsv(q: FormQuestion, vals: readonly string[] | undefined): string {
  const cleaned = (vals ?? []).map((v) => v.trim()).filter(Boolean);
  if (cleaned.length === 0) return '';

  switch (q.kind) {
    case 'rating':
    case 'nps':
    case 'number':
      return cleaned[0];
    case 'file_upload':
      return cleaned
        .map((v) => {
          const ref = parseHoardFileRef(v);
          return ref ? ref.fileName : v;
        })
        .join(', ');
    case 'signature':
      return cleaned[0].startsWith('data:image/') ? '[Signed]' : cleaned[0];
    case 'matrix':
      return cleaned
        .map((v) => {
          const cell = parseMatrixCell(v);
          return cell ? `${cell.row}: ${cell.col}` : v;
        })
        .join('; ');
    default:
      return cleaned.join(', ');
  }
}

export interface OptionStat {
  label: string;
  count: number;
  pct: number;
  color: string;
}

export interface NpsSummary {
  total: number;
  average: number;
  promoters: number;
  passives: number;
  detractors: number;
  promotersPct: number;
  passivesPct: number;
  detractorsPct: number;
  npsScore: number;
  histogram: { score: number; count: number; pct: number }[];
}

export function computeChoiceStats(
  q: FormQuestion,
  submissions: readonly FormSubmission[],
  accentColor: string,
): { items: OptionStat[]; answeredCount: number } {
  const orderedLabels: string[] =
    q.kind === 'yes_no'
      ? ['Yes', 'No']
      : q.options.map((o) => o.trim()).filter(Boolean);
  const counts = new Map<string, number>();
  for (const label of orderedLabels) {
    counts.set(label, 0);
  }

  let answeredCount = 0;
  for (const sub of submissions) {
    const vals = (sub.answers[q.id] ?? []).map((v) => v.trim()).filter(Boolean);
    if (vals.length === 0) continue;
    answeredCount += 1;
    for (const v of vals) {
      const existingKey = Array.from(counts.keys()).find(
        (k) => k.toLowerCase() === v.toLowerCase(),
      );
      if (existingKey) {
        counts.set(existingKey, (counts.get(existingKey) ?? 0) + 1);
      } else {
        counts.set(v, (counts.get(v) ?? 0) + 1);
      }
    }
  }

  const denom = Math.max(1, answeredCount);
  const items: OptionStat[] = Array.from(counts.entries()).map(([label, count], idx) => ({
    label,
    count,
    pct: answeredCount > 0 ? Math.round((count / denom) * 100) : 0,
    color: idx === 0 ? accentColor : CHART_PALETTE[idx % CHART_PALETTE.length],
  }));

  return { items, answeredCount };
}

export function computeRatingStats(
  q: FormQuestion,
  submissions: readonly FormSubmission[],
): { items: OptionStat[]; answeredCount: number; average: number } {
  const counts = [0, 0, 0, 0, 0];
  let total = 0;
  let sum = 0;

  for (const sub of submissions) {
    const raw = sub.answers[q.id]?.[0];
    const n = Number(raw);
    if (Number.isInteger(n) && n >= 1 && n <= 5) {
      counts[n - 1] += 1;
      sum += n;
      total += 1;
    }
  }

  const starColors = ['#D93025', '#EA580C', '#C97A00', '#1D9A6C', '#059669'];
  const items: OptionStat[] = [5, 4, 3, 2, 1].map((star) => ({
    label: String(star),
    count: counts[star - 1],
    pct: total > 0 ? Math.round((counts[star - 1] / total) * 100) : 0,
    color: starColors[star - 1],
  }));

  return {
    items,
    answeredCount: total,
    average: total > 0 ? sum / total : 0,
  };
}

export function computeNpsStats(
  q: FormQuestion,
  submissions: readonly FormSubmission[],
): NpsSummary {
  const scoreCounts = Array.from({ length: 11 }, () => 0);
  let total = 0;
  let sum = 0;
  let promoters = 0;
  let passives = 0;
  let detractors = 0;

  for (const sub of submissions) {
    const raw = sub.answers[q.id]?.[0];
    if (raw === undefined || raw.trim() === '') continue;
    const n = Number(raw);
    if (Number.isInteger(n) && n >= 0 && n <= 10) {
      scoreCounts[n] += 1;
      total += 1;
      sum += n;
      if (n >= 9) promoters += 1;
      else if (n >= 7) passives += 1;
      else detractors += 1;
    }
  }

  const promotersPct = total > 0 ? Math.round((promoters / total) * 100) : 0;
  const passivesPct = total > 0 ? Math.round((passives / total) * 100) : 0;
  const detractorsPct = total > 0 ? Math.round((detractors / total) * 100) : 0;
  const npsScore = total > 0 ? Math.round(((promoters - detractors) / total) * 100) : 0;

  return {
    total,
    average: total > 0 ? sum / total : 0,
    promoters,
    passives,
    detractors,
    promotersPct,
    passivesPct,
    detractorsPct,
    npsScore,
    histogram: scoreCounts.map((count, score) => ({
      score,
      count,
      pct: total > 0 ? Math.round((count / total) * 100) : 0,
    })),
  };
}

export function computeMatrixStats(
  q: FormQuestion,
  submissions: readonly FormSubmission[],
): {
  rows: string[];
  columns: string[];
  counts: Record<string, Record<string, number>>;
  rowTotals: Record<string, number>;
  answeredCount: number;
} {
  const rows = q.options.filter((r) => r.trim().length > 0);
  const columns =
    q.matrixColumns && q.matrixColumns.length > 0
      ? q.matrixColumns.filter((c) => c.trim().length > 0)
      : ['Poor', 'Fair', 'Good', 'Great'];

  const counts: Record<string, Record<string, number>> = {};
  const rowTotals: Record<string, number> = {};
  for (const r of rows) {
    counts[r] = {};
    rowTotals[r] = 0;
    for (const c of columns) {
      counts[r][c] = 0;
    }
  }

  let answeredCount = 0;
  for (const sub of submissions) {
    const vals = sub.answers[q.id] ?? [];
    if (vals.length === 0) continue;
    let countedSub = false;
    for (const raw of vals) {
      const parsed = parseMatrixCell(raw);
      if (!parsed) continue;
      if (counts[parsed.row] && parsed.col in counts[parsed.row]) {
        counts[parsed.row][parsed.col] += 1;
        rowTotals[parsed.row] += 1;
        countedSub = true;
      }
    }
    if (countedSub) answeredCount += 1;
  }

  return { rows, columns, counts, rowTotals, answeredCount };
}

export function computeFormAverageRating(
  form: RedTapeForm,
  submissions: readonly FormSubmission[],
): number | null {
  const ratingQs = form.questions.filter((q) => q.kind === 'rating');
  if (ratingQs.length === 0 || submissions.length === 0) return null;
  let sum = 0;
  let count = 0;
  for (const q of ratingQs) {
    for (const sub of submissions) {
      const n = Number(sub.answers[q.id]?.[0]);
      if (Number.isFinite(n) && n >= 1 && n <= 5) {
        sum += n;
        count += 1;
      }
    }
  }
  return count > 0 ? sum / count : null;
}

export function computeFormPrimaryNps(
  form: RedTapeForm,
  submissions: readonly FormSubmission[],
): number | null {
  const npsQ = form.questions.find((q) => q.kind === 'nps');
  if (!npsQ || submissions.length === 0) return null;
  const stats = computeNpsStats(npsQ, submissions);
  return stats.total > 0 ? stats.npsScore : null;
}

export function computeAverageCompletionPct(
  form: RedTapeForm,
  submissions: readonly FormSubmission[],
): number {
  const answerable = form.questions.filter((q) => q.kind !== 'section_break');
  if (answerable.length === 0 || submissions.length === 0) return 0;

  let pctSum = 0;
  for (const sub of submissions) {
    const visible = getVisibleQuestionIds(form.questions, sub.answers);
    const visibleAnswerable = answerable.filter((q) => visible.has(q.id));
    if (visibleAnswerable.length === 0) continue;
    const answered = visibleAnswerable.filter((q) =>
      (sub.answers[q.id] ?? []).some((v) => v.trim().length > 0),
    ).length;
    pctSum += (answered / visibleAnswerable.length) * 100;
  }

  return Math.round(pctSum / submissions.length);
}
