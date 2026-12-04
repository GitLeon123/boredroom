import type {
  CellData,
  CellmateWorkbook,
  CellStyle,
  ConditionalRule,
  SheetChart,
  SpreadsheetSheet,
} from '@/core/models';
import { nowIso, uid } from '@/core/utils';
import {
  colIndexToLetter,
  formatA1,
  formatFormulaValue,
  parseA1,
  parseNumericText,
  parseRangeA1,
  quoteSheetNameIfNeeded,
  shiftFormulaForInsertDelete,
  shiftFormulaRefs,
  type FormulaEngine,
} from '@/engines/formulas';
import type { MacroAction } from '@/engines/macros';
import type {
  CellCoords,
  ColumnFilterMap,
  ConditionalEvalResult,
  ExtractedChartData,
  FillDirection,
  NormalizedRange,
  SelectionRange,
  SelectionStats,
} from './types';

export const DEFAULT_COL_WIDTH = 112;
export const DEFAULT_ROW_HEIGHT = 28;
export const MIN_COL_WIDTH = 44;
export const MAX_COL_WIDTH = 520;
export const MIN_ROW_HEIGHT = 22;
export const MAX_ROW_HEIGHT = 240;
export const ROW_HEADER_WIDTH = 48;
export const COL_HEADER_HEIGHT = 28;
export const MAX_GRID_ROWS = 2000;
export const MAX_GRID_COLS = 104; // A..CZ

export const FORMULA_REF_COLORS = [
  '#0071E3',
  '#D97706',
  '#1D9A6C',
  '#9333EA',
  '#DC2626',
  '#0284C7',
] as const;

export const CHART_PALETTE = [
  '#1D9A6C',
  '#0071E3',
  '#D97706',
  '#4F46E5',
  '#BE185D',
  '#0284C7',
  '#CA8A04',
  '#DC2626',
] as const;

export const TEXT_COLOR_SWATCHES = [
  { value: '', label: 'Default', color: 'var(--text-primary)' },
  { value: '#1D1D1F', label: 'Charcoal', color: '#1D1D1F' },
  { value: '#52525B', label: 'Slate', color: '#52525B' },
  { value: '#0071E3', label: 'Ocean', color: '#0071E3' },
  { value: '#1D9A6C', label: 'Sage', color: '#1D9A6C' },
  { value: '#15803D', label: 'Forest', color: '#15803D' },
  { value: '#C97A00', label: 'Amber', color: '#C97A00' },
  { value: '#D97706', label: 'Ochre', color: '#D97706' },
  { value: '#D93025', label: 'Crimson', color: '#D93025' },
  { value: '#B91C1C', label: 'Brick', color: '#B91C1C' },
  { value: '#BE185D', label: 'Rose', color: '#BE185D' },
  { value: '#4F46E5', label: 'Indigo', color: '#4F46E5' },
  { value: '#7C3AED', label: 'Violet', color: '#7C3AED' },
  { value: '#FFFFFF', label: 'White', color: '#FFFFFF' },
] as const;

export const FILL_COLOR_SWATCHES = [
  { value: '', label: 'None', color: 'transparent' },
  { value: '#F3F4F6', label: 'Cloud', color: '#F3F4F6' },
  { value: '#E5E7EB', label: 'Mist', color: '#E5E7EB' },
  { value: '#ECFDF5', label: 'Mint', color: '#ECFDF5' },
  { value: '#D1FAE5', label: 'Sage Tint', color: '#D1FAE5' },
  { value: '#EFF6FF', label: 'Sky', color: '#EFF6FF' },
  { value: '#DBEAFE', label: 'Ice Blue', color: '#DBEAFE' },
  { value: '#FEF3C7', label: 'Butter', color: '#FEF3C7' },
  { value: '#FDE68A', label: 'Warm Amber', color: '#FDE68A' },
  { value: '#FEE2E2', label: 'Blush', color: '#FEE2E2' },
  { value: '#FECACA', label: 'Soft Rose', color: '#FECACA' },
  { value: '#F3E8FF', label: 'Lavender', color: '#F3E8FF' },
  { value: '#FCE7F3', label: 'Petal', color: '#FCE7F3' },
  { value: '#1D9A6C', label: 'Cellmate Green', color: '#1D9A6C' },
] as const;

// ---------------------------------------------------------------------------
// Range & Address Utilities
// ---------------------------------------------------------------------------

export function normalizeRange(sel: SelectionRange): NormalizedRange {
  return {
    r1: Math.min(sel.anchor.row, sel.focus.row),
    c1: Math.min(sel.anchor.col, sel.focus.col),
    r2: Math.max(sel.anchor.row, sel.focus.row),
    c2: Math.max(sel.anchor.col, sel.focus.col),
  };
}

export function isCellInRange(row: number, col: number, range: NormalizedRange): boolean {
  return row >= range.r1 && row <= range.r2 && col >= range.c1 && col <= range.c2;
}

export function formatRangeA1(range: NormalizedRange): string {
  const start = formatA1(range.r1, range.c1);
  if (range.r1 === range.r2 && range.c1 === range.c2) return start;
  return `${start}:${formatA1(range.r2, range.c2)}`;
}

export function cloneWorkbook(wb: CellmateWorkbook): CellmateWorkbook {
  if (typeof structuredClone === 'function') {
    return structuredClone(wb);
  }
  return JSON.parse(JSON.stringify(wb)) as CellmateWorkbook;
}

export function clampCoords(coords: CellCoords, sheet: SpreadsheetSheet): CellCoords {
  return {
    row: Math.max(0, Math.min(sheet.rows - 1, coords.row)),
    col: Math.max(0, Math.min(sheet.cols - 1, coords.col)),
  };
}

export function parseRangeOrNamedRange(
  input: string,
  workbook: CellmateWorkbook,
): { sheetIndex: number; range: NormalizedRange } | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  // Check named ranges (case-insensitive)
  const namedKey = Object.keys(workbook.namedRanges ?? {}).find(
    (k) => k.toLowerCase() === trimmed.toLowerCase(),
  );
  const expr = namedKey ? workbook.namedRanges[namedKey] : trimmed;

  const parsed = parseRangeA1(expr);
  if (!parsed) return null;

  let sheetIndex = workbook.activeSheet;
  if (parsed.sheet) {
    const idx = workbook.sheets.findIndex(
      (s) => s.name.toLowerCase() === parsed.sheet!.toLowerCase(),
    );
    if (idx === -1) return null;
    sheetIndex = idx;
  }

  return {
    sheetIndex,
    range: {
      r1: parsed.start.row,
      c1: parsed.start.col,
      r2: parsed.end.row,
      c2: parsed.end.col,
    },
  };
}

// ---------------------------------------------------------------------------
// Dark-Mode Contrast Adaptation for Pastel Cell Fills
// ---------------------------------------------------------------------------

const DARK_FILL_MAP: Record<string, string> = {
  '#F3F4F6': 'rgba(255, 255, 255, 0.065)',
  '#F7F7F5': 'rgba(255, 255, 255, 0.055)',
  '#E5E7EB': 'rgba(255, 255, 255, 0.11)',
  '#ECFDF5': 'rgba(52, 211, 153, 0.14)',
  '#D1FAE5': 'rgba(52, 211, 153, 0.22)',
  '#EFF6FF': 'rgba(59, 139, 247, 0.16)',
  '#DBEAFE': 'rgba(59, 139, 247, 0.24)',
  '#FEF3C7': 'rgba(251, 191, 36, 0.16)',
  '#FDE68A': 'rgba(251, 191, 36, 0.24)',
  '#FEE2E2': 'rgba(248, 113, 113, 0.17)',
  '#FECACA': 'rgba(248, 113, 113, 0.26)',
  '#F3E8FF': 'rgba(192, 132, 252, 0.17)',
  '#FCE7F3': 'rgba(244, 114, 182, 0.17)',
};

const DARK_TEXT_MAP: Record<string, string> = {
  '#1D1D1F': '#EDEDEC',
  '#B91C1C': '#FCA5A5',
  '#D93025': '#F87171',
  '#15803D': '#6EE7B7',
  '#1D9A6C': '#34D399',
  '#0071E3': '#60A5FA',
  '#C97A00': '#FCD34D',
};

export function adaptFillColorForTheme(hex: string | undefined, isDark: boolean): string | undefined {
  if (!hex) return undefined;
  if (!isDark) return hex;
  const upper = hex.trim().toUpperCase();
  if (DARK_FILL_MAP[upper]) return DARK_FILL_MAP[upper];

  // Auto-soften any very bright custom hex color in dark mode so text stays readable
  const m = /^#([0-9A-F]{6})$/.exec(upper);
  if (m) {
    const r = Number.parseInt(m[1].slice(0, 2), 16);
    const g = Number.parseInt(m[1].slice(2, 4), 16);
    const b = Number.parseInt(m[1].slice(4, 6), 16);
    const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    if (luminance > 0.78) {
      return `rgba(${r}, ${g}, ${b}, 0.18)`;
    }
  }
  return hex;
}

export function adaptTextColorForTheme(hex: string | undefined, isDark: boolean): string | undefined {
  if (!hex) return undefined;
  if (!isDark) return hex;
  const upper = hex.trim().toUpperCase();
  return DARK_TEXT_MAP[upper] ?? hex;
}

export type ValidationChipTone = 'danger' | 'warning' | 'success' | 'neutral';

const CHIP_DANGER_RE =
  /\b(over budget|overrun|blocked|critical|error|fail|failed|denied|rejected|overdue|call finance|high risk)\b/i;
const CHIP_WARNING_RE =
  /\b(needs coffee|needs review|pending|at risk|warning|in progress|review|on hold|waiting|caution|delayed)\b/i;
const CHIP_SUCCESS_RE =
  /\b(on track|healthy|approved|done|complete|completed|pass|passed|active|ready|resolved)\b/i;

export function getValidationChipTone(label: string): ValidationChipTone {
  const s = label.trim();
  if (!s) return 'neutral';
  if (CHIP_DANGER_RE.test(s)) return 'danger';
  if (CHIP_WARNING_RE.test(s)) return 'warning';
  if (CHIP_SUCCESS_RE.test(s)) return 'success';
  return 'neutral';
}

/**
 * Computes maximum visual width (in px) for a left-aligned non-wrapping cell's text
 * to overflow seamlessly across consecutive empty right-neighbor cells (stopping at
 * any non-empty cell, merged cell, explicitly filled cell, or freeze-column boundary).
 */
export function computeTextOverflowWidth(
  sheet: SpreadsheetSheet,
  engine: FormulaEngine,
  row: number,
  col: number,
  colWidths: readonly number[],
  freezeColCount: number,
  mergeSkipSet: ReadonlySet<string>,
): number | null {
  const ownWidth = colWidths[col] ?? DEFAULT_COL_WIDTH;
  const maxCol =
    col < freezeColCount
      ? Math.min(sheet.cols - 1, freezeColCount - 1)
      : Math.min(sheet.cols - 1, col + 14);

  let spanWidth = ownWidth;
  let extended = false;

  for (let nextC = col + 1; nextC <= maxCol; nextC++) {
    if (mergeSkipSet.has(`${row}:${nextC}`)) break;
    const nextRef = formatA1(row, nextC);
    const nextCell = sheet.cells[nextRef];
    if (nextCell && (nextCell.raw.trim() !== '' || nextCell.style?.bgColor || nextCell.style?.mergeSpan)) {
      break;
    }
    const nextVal = engine.getValue(sheet.name, nextRef);
    if (nextVal.type !== 'empty') break;
    spanWidth += colWidths[nextC] ?? DEFAULT_COL_WIDTH;
    extended = true;
  }

  return extended ? Math.max(ownWidth - 14, spanWidth - 14) : null;
}

// ---------------------------------------------------------------------------
// Data-Edge Navigation (Ctrl/Cmd + Arrow)
// ---------------------------------------------------------------------------

export function findDataEdge(
  sheet: SpreadsheetSheet,
  start: CellCoords,
  dRow: number,
  dCol: number,
): CellCoords {
  const isPopulated = (r: number, c: number): boolean => {
    const cell = sheet.cells[formatA1(r, c)];
    return Boolean(cell && cell.raw.trim() !== '');
  };

  const inBounds = (r: number, c: number) =>
    r >= 0 && r < sheet.rows && c >= 0 && c < sheet.cols;

  const nextR = start.row + dRow;
  const nextC = start.col + dCol;
  if (!inBounds(nextR, nextC)) return start;

  const startPop = isPopulated(start.row, start.col);
  const nextPop = isPopulated(nextR, nextC);

  let r = nextR;
  let c = nextC;

  if (startPop && nextPop) {
    // Travel to last populated cell in contiguous block
    while (inBounds(r + dRow, c + dCol) && isPopulated(r + dRow, c + dCol)) {
      r += dRow;
      c += dCol;
    }
    return { row: r, col: c };
  }

  // Otherwise jump across empties until first populated cell (or edge of sheet)
  while (inBounds(r, c) && !isPopulated(r, c)) {
    const nr = r + dRow;
    const nc = c + dCol;
    if (!inBounds(nr, nc)) return { row: r, col: c };
    r = nr;
    c = nc;
  }
  return { row: r, col: c };
}

export function getPopulatedBounds(sheet: SpreadsheetSheet): NormalizedRange | null {
  let r1 = Infinity;
  let c1 = Infinity;
  let r2 = -1;
  let c2 = -1;
  for (const [ref, cell] of Object.entries(sheet.cells)) {
    if (!cell || cell.raw === '') continue;
    const addr = parseA1(ref);
    if (!addr) continue;
    if (addr.row < r1) r1 = addr.row;
    if (addr.col < c1) c1 = addr.col;
    if (addr.row > r2) r2 = addr.row;
    if (addr.col > c2) c2 = addr.col;
  }
  if (r2 < 0) return null;
  return { r1, c1, r2, c2 };
}

// ---------------------------------------------------------------------------
// 4-Direction Smart Fill Engine
// ---------------------------------------------------------------------------

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_FULL = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
const DAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DAYS_FULL = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function matchCase(template: string, word: string): string {
  if (template === template.toUpperCase()) return word.toUpperCase();
  if (template === template.toLowerCase()) return word.toLowerCase();
  return word;
}

function findCyclicIndex(val: string, list: readonly string[]): number {
  const lower = val.toLowerCase();
  return list.findIndex((item) => item.toLowerCase() === lower);
}

/**
 * Generates the next smart-fill raw string given a sequence of source raw strings
 * along the fill axis (`sourceRaws`), the `stepOffset` (1, 2, 3... forward, or -1, -2... backward),
 * `(dRow, dCol)` relative to the corresponding source cell (for formula shifting),
 * and `incrementSingleNumber` (Alt/Ctrl modifier).
 */
export function computeSmartFillValue(
  sourceRaws: readonly string[],
  stepIndex: number, // >= 1 forward, <= -1 backward from end/start of source sequence
  dRow: number,
  dCol: number,
  incrementSingleNumber = false,
): string {
  const len = sourceRaws.length;
  if (len === 0) return '';

  const modIdx =
    stepIndex > 0
      ? (stepIndex - 1) % len
      : ((len + (stepIndex % len)) % len);
  const templateRaw = sourceRaws[modIdx];

  // 1. Formulas -> shift references cleanly
  if (templateRaw.trim().startsWith('=')) {
    return shiftFormulaRefs(templateRaw, dRow, dCol);
  }

  // 2. Numeric linear series (2+ numeric source cells)
  const nums = sourceRaws.map((s) => (s.trim() === '' ? null : Number(s.trim())));
  if (len >= 2 && nums.every((n) => n !== null && Number.isFinite(n))) {
    const valid = nums as number[];
    // Compute average linear step (ordinary least squares / uniform diff)
    const step = (valid[len - 1] - valid[0]) / (len - 1);
    const val =
      stepIndex > 0
        ? valid[len - 1] + step * stepIndex
        : valid[0] + step * stepIndex;
    const rounded = Number(val.toPrecision(12));
    return String(rounded);
  }

  // 3. Single number with Alt/Ctrl modifier -> increment by 1
  if (len === 1 && incrementSingleNumber && nums[0] !== null && Number.isFinite(nums[0])) {
    return String(Number((nums[0] + stepIndex).toPrecision(12)));
  }

  // 4. Quarter pattern: Q1..Q4 or Q1 2026..Q4 2026
  const quarterRe = /^(Q)([1-4])(?:\s+(\d{4}))?$/i;
  const qMatch = quarterRe.exec(templateRaw.trim());
  if (qMatch && len === 1) {
    const baseQ = Number(qMatch[2]) - 1; // 0..3
    const baseYear = qMatch[3] ? Number(qMatch[3]) : null;
    const totalQ = baseQ + stepIndex;
    const nextQ = ((totalQ % 4) + 4) % 4;
    const yearDelta = Math.floor(totalQ / 4);
    const qPrefix = qMatch[1] === 'q' ? 'q' : 'Q';
    if (baseYear !== null) {
      return `${qPrefix}${nextQ + 1} ${baseYear + yearDelta}`;
    }
    return `${qPrefix}${nextQ + 1}`;
  }

  // 5. Cyclic calendar words (Jan, January, Mon, Monday)
  if (len === 1) {
    const trimmed = templateRaw.trim();
    for (const cycle of [MONTHS_SHORT, MONTHS_FULL, DAYS_SHORT, DAYS_FULL]) {
      const idx = findCyclicIndex(trimmed, cycle);
      if (idx !== -1) {
        const nextIdx = ((idx + stepIndex) % cycle.length + cycle.length) % cycle.length;
        return matchCase(trimmed, cycle[nextIdx]);
      }
    }
  }

  // 6. Numbered label patterns ("Item 1", "ID-001", "Week 2")
  const labelRe = /^(.*?)(\d+)$/;
  if (len === 1) {
    const m = labelRe.exec(templateRaw);
    if (m && m[1].trim() !== '') {
      const prefix = m[1];
      const numStr = m[2];
      const baseNum = Number.parseInt(numStr, 10);
      const nextNum = baseNum + stepIndex;
      if (nextNum >= 0) {
        const padded =
          numStr.length > 1 && numStr.startsWith('0')
            ? String(nextNum).padStart(numStr.length, '0')
            : String(nextNum);
        return `${prefix}${padded}`;
      }
    }
  } else if (len >= 2) {
    // Check if all source cells share the same prefix + sequential numbers
    const parsedLabels = sourceRaws.map((r) => labelRe.exec(r));
    if (
      parsedLabels.every((m) => m !== null && m[1] === parsedLabels[0]![1] && m[1] !== '')
    ) {
      const prefix = parsedLabels[0]![1];
      const digits = parsedLabels.map((m) => Number.parseInt(m![2], 10));
      const step = Math.round((digits[len - 1] - digits[0]) / (len - 1));
      const nextNum =
        stepIndex > 0
          ? digits[len - 1] + step * stepIndex
          : digits[0] + step * stepIndex;
      const numSample = parsedLabels[0]![2];
      if (nextNum >= 0) {
        const padded =
          numSample.length > 1 && numSample.startsWith('0')
            ? String(nextNum).padStart(numSample.length, '0')
            : String(nextNum);
        return `${prefix}${padded}`;
      }
    }
  }

  return templateRaw;
}

export function applySmartFill(
  sheet: SpreadsheetSheet,
  source: NormalizedRange,
  target: NormalizedRange,
  direction: FillDirection,
  incrementSingleNumber = false,
): SpreadsheetSheet {
  const nextCells: Record<string, CellData> = { ...sheet.cells };

  if (direction === 'down' || direction === 'up') {
    const srcLen = source.r2 - source.r1 + 1;
    for (let c = source.c1; c <= source.c2; c++) {
      const sourceRaws: string[] = [];
      const sourceStyles: (CellStyle | undefined)[] = [];
      for (let r = source.r1; r <= source.r2; r++) {
        const cell = sheet.cells[formatA1(r, c)];
        sourceRaws.push(cell?.raw ?? '');
        sourceStyles.push(cell?.style);
      }

      if (direction === 'down') {
        for (let r = source.r2 + 1; r <= target.r2; r++) {
          const stepIndex = r - source.r2;
          const srcIdx = (stepIndex - 1) % srcLen;
          const srcRow = source.r1 + srcIdx;
          const raw = computeSmartFillValue(
            sourceRaws,
            stepIndex,
            r - srcRow,
            0,
            incrementSingleNumber,
          );
          const style = sourceStyles[srcIdx] ? { ...sourceStyles[srcIdx] } : undefined;
          const ref = formatA1(r, c);
          if (raw === '' && !style) {
            delete nextCells[ref];
          } else {
            nextCells[ref] = { raw, ...(style ? { style } : {}) };
          }
        }
      } else {
        for (let r = source.r1 - 1; r >= target.r1; r--) {
          const stepIndex = r - source.r1; // negative
          const srcIdx = ((srcLen + (stepIndex % srcLen)) % srcLen);
          const srcRow = source.r1 + srcIdx;
          const raw = computeSmartFillValue(
            sourceRaws,
            stepIndex,
            r - srcRow,
            0,
            incrementSingleNumber,
          );
          const style = sourceStyles[srcIdx] ? { ...sourceStyles[srcIdx] } : undefined;
          const ref = formatA1(r, c);
          if (raw === '' && !style) {
            delete nextCells[ref];
          } else {
            nextCells[ref] = { raw, ...(style ? { style } : {}) };
          }
        }
      }
    }
  } else {
    const srcLen = source.c2 - source.c1 + 1;
    for (let r = source.r1; r <= source.r2; r++) {
      const sourceRaws: string[] = [];
      const sourceStyles: (CellStyle | undefined)[] = [];
      for (let c = source.c1; c <= source.c2; c++) {
        const cell = sheet.cells[formatA1(r, c)];
        sourceRaws.push(cell?.raw ?? '');
        sourceStyles.push(cell?.style);
      }

      if (direction === 'right') {
        for (let c = source.c2 + 1; c <= target.c2; c++) {
          const stepIndex = c - source.c2;
          const srcIdx = (stepIndex - 1) % srcLen;
          const srcCol = source.c1 + srcIdx;
          const raw = computeSmartFillValue(
            sourceRaws,
            stepIndex,
            0,
            c - srcCol,
            incrementSingleNumber,
          );
          const style = sourceStyles[srcIdx] ? { ...sourceStyles[srcIdx] } : undefined;
          const ref = formatA1(r, c);
          if (raw === '' && !style) {
            delete nextCells[ref];
          } else {
            nextCells[ref] = { raw, ...(style ? { style } : {}) };
          }
        }
      } else {
        for (let c = source.c1 - 1; c >= target.c1; c--) {
          const stepIndex = c - source.c1; // negative
          const srcIdx = ((srcLen + (stepIndex % srcLen)) % srcLen);
          const srcCol = source.c1 + srcIdx;
          const raw = computeSmartFillValue(
            sourceRaws,
            stepIndex,
            0,
            c - srcCol,
            incrementSingleNumber,
          );
          const style = sourceStyles[srcIdx] ? { ...sourceStyles[srcIdx] } : undefined;
          const ref = formatA1(r, c);
          if (raw === '' && !style) {
            delete nextCells[ref];
          } else {
            nextCells[ref] = { raw, ...(style ? { style } : {}) };
          }
        }
      }
    }
  }

  return { ...sheet, cells: nextCells };
}

// ---------------------------------------------------------------------------
// Conditional Formatting Evaluator (All 10 Operators + Color Scale + Data Bar)
// ---------------------------------------------------------------------------

export interface PreparedConditionalRule {
  rule: ConditionalRule;
  range: NormalizedRange;
  minVal: number;
  maxVal: number;
}

export function prepareConditionalRules(
  sheet: SpreadsheetSheet,
  engine: FormulaEngine,
): PreparedConditionalRule[] {
  const prepared: PreparedConditionalRule[] = [];
  for (const rule of sheet.conditionalRules ?? []) {
    const parsed = parseRangeA1(rule.range);
    if (!parsed) continue;
    const range: NormalizedRange = {
      r1: parsed.start.row,
      c1: parsed.start.col,
      r2: parsed.end.row,
      c2: parsed.end.col,
    };

    let minVal = Infinity;
    let maxVal = -Infinity;
    if (rule.op === 'colorScale' || rule.op === 'dataBar') {
      const capR2 = Math.min(range.r2, range.r1 + 500);
      const capC2 = Math.min(range.c2, range.c1 + 50);
      for (let r = range.r1; r <= capR2; r++) {
        for (let c = range.c1; c <= capC2; c++) {
          const v = engine.getValue(sheet.name, formatA1(r, c));
          if (v.type === 'number') {
            if (v.value < minVal) minVal = v.value;
            if (v.value > maxVal) maxVal = v.value;
          }
        }
      }
    }
    prepared.push({
      rule,
      range,
      minVal: Number.isFinite(minVal) ? minVal : 0,
      maxVal: Number.isFinite(maxVal) ? maxVal : 100,
    });
  }
  return prepared;
}

export function evaluateConditionalStyle(
  row: number,
  col: number,
  sheetName: string,
  engine: FormulaEngine,
  preparedRules: readonly PreparedConditionalRule[],
  isDark: boolean,
): ConditionalEvalResult | null {
  if (preparedRules.length === 0) return null;
  const ref = formatA1(row, col);
  const val = engine.getValue(sheetName, ref);
  let result: ConditionalEvalResult | null = null;

  for (const item of preparedRules) {
    if (!isCellInRange(row, col, item.range)) continue;
    const { rule } = item;

    if (rule.op === 'dataBar') {
      if (val.type !== 'number') continue;
      const span = Math.max(1e-9, item.maxVal - Math.min(0, item.minVal));
      const pct = Math.max(0, Math.min(100, ((val.value - Math.min(0, item.minVal)) / span) * 100));
      result = {
        ...(result ?? {}),
        dataBarPercent: pct,
        dataBarColor: rule.bgColor || '#1D9A6C',
      };
      continue;
    }

    if (rule.op === 'colorScale') {
      if (val.type !== 'number') continue;
      const span = item.maxVal - item.minVal;
      const t = span <= 1e-9 ? 0.5 : Math.max(0, Math.min(1, (val.value - item.minVal) / span));
      // Smooth red -> amber -> green heatmap scale
      const bg = interpolateHeatColor(t, isDark);
      result = {
        ...(result ?? {}),
        bgColor: bg,
      };
      continue;
    }

    if (rule.op === 'contains') {
      const text = formatFormulaValue(val).toLowerCase();
      const needle = rule.threshold.trim().toLowerCase();
      if (needle && text.includes(needle)) {
        result = {
          ...(result ?? {}),
          bgColor: adaptFillColorForTheme(rule.bgColor, isDark),
          textColor: adaptTextColorForTheme(rule.textColor, isDark),
        };
      }
      continue;
    }

    if (rule.op === 'eq' || rule.op === 'neq') {
      const threshNum = parseNumericText(rule.threshold);
      let matched = false;
      if (val.type === 'number' && threshNum !== null) {
        matched = Math.abs(val.value - threshNum) < 1e-9;
      } else if (val.type !== 'empty') {
        matched = formatFormulaValue(val).trim().toLowerCase() === rule.threshold.trim().toLowerCase();
      }
      if (rule.op === 'neq') matched = val.type !== 'empty' && !matched;
      if (matched) {
        result = {
          ...(result ?? {}),
          bgColor: adaptFillColorForTheme(rule.bgColor, isDark),
          textColor: adaptTextColorForTheme(rule.textColor, isDark),
        };
      }
      continue;
    }

    if (val.type !== 'number') continue;
    const t1 = parseNumericText(rule.threshold);
    if (t1 === null) continue;

    let matched = false;
    switch (rule.op) {
      case 'gt':
        matched = val.value > t1;
        break;
      case 'gte':
        matched = val.value >= t1;
        break;
      case 'lt':
        matched = val.value < t1;
        break;
      case 'lte':
        matched = val.value <= t1;
        break;
      case 'between': {
        const t2 = parseNumericText(rule.threshold2 ?? '');
        if (t2 !== null) {
          const lo = Math.min(t1, t2);
          const hi = Math.max(t1, t2);
          matched = val.value >= lo && val.value <= hi;
        }
        break;
      }
    }

    if (matched) {
      result = {
        ...(result ?? {}),
        bgColor: adaptFillColorForTheme(rule.bgColor, isDark),
        textColor: adaptTextColorForTheme(rule.textColor, isDark),
      };
    }
  }

  return result;
}

function interpolateHeatColor(t: number, isDark: boolean): string {
  // 0.0 -> rose, 0.5 -> amber, 1.0 -> sage green
  let r: number;
  let g: number;
  let b: number;
  if (t < 0.5) {
    const k = t * 2;
    r = Math.round(248 + (251 - 248) * k);
    g = Math.round(113 + (191 - 113) * k);
    b = Math.round(113 + (36 - 113) * k);
  } else {
    const k = (t - 0.5) * 2;
    r = Math.round(251 + (52 - 251) * k);
    g = Math.round(191 + (211 - 191) * k);
    b = Math.round(36 + (153 - 36) * k);
  }
  return `rgba(${r}, ${g}, ${b}, ${isDark ? 0.28 : 0.24})`;
}

// ---------------------------------------------------------------------------
// Insert / Delete Rows & Columns (With Workbook-Wide Formula Shifting)
// ---------------------------------------------------------------------------

export function insertOrDeleteAxis(
  workbook: CellmateWorkbook,
  sheetIndex: number,
  axis: 'row' | 'col',
  index: number,
  delta: number, // +1 insert, -1 delete
): CellmateWorkbook {
  if (delta === 0) return workbook;
  const targetSheet = workbook.sheets[sheetIndex];
  if (!targetSheet) return workbook;

  const targetName = targetSheet.name;
  const nextSheets = workbook.sheets.map((sheet, idx) => {
    if (idx !== sheetIndex) {
      // Shift cross-sheet formula references on other sheets
      const updatedCells: Record<string, CellData> = {};
      for (const [ref, cell] of Object.entries(sheet.cells)) {
        if (cell.raw.trim().startsWith('=')) {
          updatedCells[ref] = {
            ...cell,
            raw: shiftFormulaForInsertDelete(cell.raw, axis, index, delta, targetName, sheet.name),
          };
        } else {
          updatedCells[ref] = cell;
        }
      }
      return { ...sheet, cells: updatedCells };
    }

    // Shift cells on the target sheet
    const nextCells: Record<string, CellData> = {};
    for (const [ref, cell] of Object.entries(sheet.cells)) {
      const addr = parseA1(ref);
      if (!addr) continue;

      const coord = axis === 'row' ? addr.row : addr.col;
      if (delta < 0 && coord >= index && coord < index + Math.abs(delta)) {
        continue; // Deleted row/col
      }

      const nextCoord = coord >= index ? coord + delta : coord;
      const nr = axis === 'row' ? nextCoord : addr.row;
      const nc = axis === 'col' ? nextCoord : addr.col;
      if (nr < 0 || nc < 0) continue;

      const nextRaw = cell.raw.trim().startsWith('=')
        ? shiftFormulaForInsertDelete(cell.raw, axis, index, delta, targetName, targetName)
        : cell.raw;

      nextCells[formatA1(nr, nc)] = { ...cell, raw: nextRaw };
    }

    // Shift column widths or row heights
    const shiftSizeMap = (map: Record<number, number>): Record<number, number> => {
      const out: Record<number, number> = {};
      for (const [k, v] of Object.entries(map)) {
        const n = Number(k);
        if (!Number.isFinite(n)) continue;
        if (delta < 0 && n >= index && n < index + Math.abs(delta)) continue;
        const nextIdx = n >= index ? n + delta : n;
        if (nextIdx >= 0) out[nextIdx] = v;
      }
      return out;
    };

    // Shift validations
    const nextValidations: SpreadsheetSheet['validations'] = {};
    for (const [ref, val] of Object.entries(sheet.validations ?? {})) {
      const addr = parseA1(ref);
      if (!addr) {
        nextValidations[ref] = val;
        continue;
      }
      const coord = axis === 'row' ? addr.row : addr.col;
      if (delta < 0 && coord >= index && coord < index + Math.abs(delta)) continue;
      const nextCoord = coord >= index ? coord + delta : coord;
      const nr = axis === 'row' ? nextCoord : addr.row;
      const nc = axis === 'col' ? nextCoord : addr.col;
      if (nr >= 0 && nc >= 0) {
        nextValidations[formatA1(nr, nc)] = val;
      }
    }

    // Shift conditional rules & charts ranges
    const shiftRangeStr = (rawRange: string): string => {
      const shifted = shiftFormulaForInsertDelete(`=${rawRange}`, axis, index, delta, targetName, targetName);
      return shifted.startsWith('=') ? shifted.slice(1) : rawRange;
    };

    const nextRules = (sheet.conditionalRules ?? []).map((rule) => ({
      ...rule,
      range: shiftRangeStr(rule.range),
    }));

    const nextCharts = (sheet.charts ?? []).map((chart) => ({
      ...chart,
      labelRange: shiftRangeStr(chart.labelRange),
      seriesRanges: chart.seriesRanges.map((s) => ({
        ...s,
        range: shiftRangeStr(s.range),
      })),
    }));

    const nextRows =
      axis === 'row' ? Math.max(20, Math.min(MAX_GRID_ROWS, sheet.rows + delta)) : sheet.rows;
    const nextCols =
      axis === 'col' ? Math.max(10, Math.min(MAX_GRID_COLS, sheet.cols + delta)) : sheet.cols;

    return {
      ...sheet,
      rows: nextRows,
      cols: nextCols,
      freezeRows:
        axis === 'row' && sheet.freezeRows > index
          ? Math.max(0, sheet.freezeRows + delta)
          : sheet.freezeRows,
      freezeCols:
        axis === 'col' && sheet.freezeCols > index
          ? Math.max(0, sheet.freezeCols + delta)
          : sheet.freezeCols,
      cells: nextCells,
      colWidths: axis === 'col' ? shiftSizeMap(sheet.colWidths) : sheet.colWidths,
      rowHeights: axis === 'row' ? shiftSizeMap(sheet.rowHeights) : sheet.rowHeights,
      conditionalRules: nextRules,
      validations: nextValidations,
      charts: nextCharts,
    };
  });

  return {
    ...workbook,
    sheets: nextSheets,
    updatedAt: nowIso(),
  };
}

// ---------------------------------------------------------------------------
// Sorting Rows
// ---------------------------------------------------------------------------

export function sortSheetRows(
  sheet: SpreadsheetSheet,
  engine: FormulaEngine,
  sortCol: number,
  ascending: boolean,
  explicitRange?: NormalizedRange,
): SpreadsheetSheet {
  const bounds = explicitRange ?? getPopulatedBounds(sheet);
  if (!bounds) return sheet;

  // If no explicit multi-row range, preserve row 0 header when row 0 looks bold or non-numeric
  let startRow = bounds.r1;
  const endRow = bounds.r2;
  const startCol = bounds.c1;
  const endCol = bounds.c2;

  if (!explicitRange && startRow === 0 && endRow > 0) {
    const topCell = sheet.cells[formatA1(0, sortCol)];
    const topVal = engine.getValue(sheet.name, formatA1(0, sortCol));
    if (topCell?.style?.bold || topVal.type === 'text') {
      startRow = 1;
    }
  }
  if (endRow <= startRow) return sheet;

  interface RowBundle {
    originalRow: number;
    sortNum: number | null;
    sortText: string;
    isEmpty: boolean;
    cells: { col: number; data?: CellData }[];
  }

  const bundles: RowBundle[] = [];
  for (let r = startRow; r <= endRow; r++) {
    const keyVal = engine.getValue(sheet.name, formatA1(r, sortCol));
    const sortNum = keyVal.type === 'number' ? keyVal.value : null;
    const sortText = formatFormulaValue(keyVal).trim().toLowerCase();
    const isEmpty = keyVal.type === 'empty' || sortText === '';
    const cells: { col: number; data?: CellData }[] = [];
    for (let c = startCol; c <= endCol; c++) {
      cells.push({ col: c, data: sheet.cells[formatA1(r, c)] });
    }
    bundles.push({ originalRow: r, sortNum, sortText, isEmpty, cells });
  }

  bundles.sort((a, b) => {
    // Always keep empty rows at the bottom
    if (a.isEmpty && b.isEmpty) return a.originalRow - b.originalRow;
    if (a.isEmpty) return 1;
    if (b.isEmpty) return -1;

    let cmp = 0;
    if (a.sortNum !== null && b.sortNum !== null) {
      cmp = a.sortNum - b.sortNum;
    } else {
      cmp = a.sortText.localeCompare(b.sortText, undefined, { numeric: true });
    }
    return ascending ? cmp : -cmp;
  });

  const nextCells: Record<string, CellData> = { ...sheet.cells };
  bundles.forEach((bundle, idx) => {
    const destRow = startRow + idx;
    const dRow = destRow - bundle.originalRow;
    for (const item of bundle.cells) {
      const destRef = formatA1(destRow, item.col);
      if (!item.data) {
        delete nextCells[destRef];
      } else {
        const nextRaw = item.data.raw.trim().startsWith('=')
          ? shiftFormulaRefs(item.data.raw, dRow, 0)
          : item.data.raw;
        nextCells[destRef] = { ...item.data, raw: nextRaw };
      }
    }
  });

  return { ...sheet, cells: nextCells };
}

// ---------------------------------------------------------------------------
// Selection Stats & Auto-Fit Width
// ---------------------------------------------------------------------------

export function computeSelectionStats(
  sheet: SpreadsheetSheet,
  engine: FormulaEngine,
  range: NormalizedRange,
): SelectionStats {
  let count = 0;
  let numericCount = 0;
  let sum = 0;
  let min = Infinity;
  let max = -Infinity;

  // Guard against gigantic Select-All lag by iterating sheet cells if range is huge
  const totalCells = (range.r2 - range.r1 + 1) * (range.c2 - range.c1 + 1);
  if (totalCells > 5000) {
    for (const ref of Object.keys(sheet.cells)) {
      const addr = parseA1(ref);
      if (!addr || !isCellInRange(addr.row, addr.col, range)) continue;
      const val = engine.getValue(sheet.name, ref);
      if (val.type === 'empty') continue;
      count++;
      if (val.type === 'number') {
        numericCount++;
        sum += val.value;
        if (val.value < min) min = val.value;
        if (val.value > max) max = val.value;
      }
    }
  } else {
    for (let r = range.r1; r <= range.r2; r++) {
      for (let c = range.c1; c <= range.c2; c++) {
        const val = engine.getValue(sheet.name, formatA1(r, c));
        if (val.type === 'empty') continue;
        count++;
        if (val.type === 'number') {
          numericCount++;
          sum += val.value;
          if (val.value < min) min = val.value;
          if (val.value > max) max = val.value;
        }
      }
    }
  }

  return {
    count,
    numericCount,
    sum,
    avg: numericCount > 0 ? sum / numericCount : 0,
    min: numericCount > 0 ? min : 0,
    max: numericCount > 0 ? max : 0,
  };
}

export function estimateColumnAutoWidth(
  sheet: SpreadsheetSheet,
  engine: FormulaEngine,
  col: number,
): number {
  let maxLen = 6;
  for (const [ref, cell] of Object.entries(sheet.cells)) {
    const addr = parseA1(ref);
    if (!addr || addr.col !== col) continue;
    const text = engine.getDisplayValue(sheet.name, ref, cell.style);
    if (text.length > maxLen) maxLen = text.length;
  }
  return Math.max(76, Math.min(360, Math.round(maxLen * 8.2 + 28)));
}

// ---------------------------------------------------------------------------
// Row Visibility (Global Text Filter + Per-Column Filter Dropdowns)
// ---------------------------------------------------------------------------

export function getVisibleRowIndices(
  sheet: SpreadsheetSheet,
  engine: FormulaEngine,
  globalQuery: string,
  columnFilters: ColumnFilterMap,
): number[] {
  const q = globalQuery.trim().toLowerCase();
  const activeFilterCols = Object.entries(columnFilters)
    .map(([colStr, state]) => ({ col: Number(colStr), allowed: state.allowedValues }))
    .filter((f) => Number.isFinite(f.col));

  if (!q && activeFilterCols.length === 0) {
    return Array.from({ length: sheet.rows }, (_, i) => i);
  }

  const headerRows = Math.max(1, sheet.freezeRows);
  const bounds = getPopulatedBounds(sheet);
  const maxPopCol = bounds ? bounds.c2 : Math.min(sheet.cols - 1, 25);

  const visible: number[] = [];
  for (let r = 0; r < sheet.rows; r++) {
    // Always preserve frozen/header row(s)
    if (r < headerRows) {
      visible.push(r);
      continue;
    }

    // Per-column filters
    let matchesCols = true;
    for (const f of activeFilterCols) {
      const ref = formatA1(r, f.col);
      const disp = engine.getDisplayValue(sheet.name, ref, sheet.cells[ref]?.style).trim().toLowerCase();
      if (!f.allowed.has(disp)) {
        matchesCols = false;
        break;
      }
    }
    if (!matchesCols) continue;

    // Global row text search
    if (q) {
      let rowHit = false;
      for (let c = 0; c <= maxPopCol; c++) {
        const ref = formatA1(r, c);
        const cell = sheet.cells[ref];
        if (!cell) continue;
        const disp = engine.getDisplayValue(sheet.name, ref, cell.style).toLowerCase();
        if (disp.includes(q) || cell.raw.toLowerCase().includes(q)) {
          rowHit = true;
          break;
        }
      }
      if (!rowHit) continue;
    }

    visible.push(r);
  }

  return visible;
}

// ---------------------------------------------------------------------------
// Formula Editing Helpers (Point-and-Click + Auto-Close Parens)
// ---------------------------------------------------------------------------

export function canAcceptFormulaCellClick(formula: string, caretPos: number): boolean {
  if (!formula.trim().startsWith('=')) return false;
  const before = formula.slice(0, caretPos).trimEnd();
  if (before === '=') return true;
  const last = before[before.length - 1];
  return ['=', '(', ',', '+', '-', '*', '/', '^', '&', '<', '>', ':'].includes(last);
}

export function autoCloseFormulaParens(raw: string): string {
  if (!raw.trim().startsWith('=')) return raw;
  let inQuotes = false;
  let open = 0;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === '"') inQuotes = !inQuotes;
    else if (!inQuotes) {
      if (ch === '(') open++;
      else if (ch === ')') open = Math.max(0, open - 1);
    }
  }
  return open > 0 ? `${raw}${')'.repeat(open)}` : raw;
}

export function formatRefForSheet(
  range: NormalizedRange,
  targetSheet: string,
  editingSheet: string,
): string {
  const a1 = formatRangeA1(range);
  if (targetSheet === editingSheet) return a1;
  return `${quoteSheetNameIfNeeded(targetSheet)}!${a1}`;
}

export function extractCurrentFunctionToken(
  formula: string,
  caretPos: number,
): { token: string; start: number; end: number } | null {
  if (!formula.trim().startsWith('=')) return null;
  const before = formula.slice(0, caretPos);
  const m = /([A-Za-z_][A-Za-z0-9_.]*)$/.exec(before);
  if (!m) return null;
  const token = m[1];
  const start = caretPos - token.length;
  // Don't suggest if immediately preceded by sheet '!' or colon
  const prevChar = start > 0 ? formula[start - 1] : '';
  if (prevChar === '!' || prevChar === ':') return null;
  // Don't suggest if it looks like a pure cell reference with digits at the end (e.g. B2)
  if (/^[A-Za-z]{1,3}\d+$/.test(token)) return null;
  return { token, start, end: caretPos };
}

// ---------------------------------------------------------------------------
// Chart Data Extraction & Selection Inference
// ---------------------------------------------------------------------------

export function extractChartData(
  chart: SheetChart,
  sheet: SpreadsheetSheet,
  engine: FormulaEngine,
): ExtractedChartData {
  const labelRange = parseRangeA1(chart.labelRange);
  const labels: string[] = [];

  if (labelRange) {
    const targetSheet = labelRange.sheet ?? sheet.name;
    for (let r = labelRange.start.row; r <= labelRange.end.row; r++) {
      for (let c = labelRange.start.col; c <= labelRange.end.col; c++) {
        const ref = formatA1(r, c);
        labels.push(engine.getDisplayValue(targetSheet, ref) || ref);
      }
    }
  }

  const series = chart.seriesRanges.map((s, idx) => {
    const parsed = parseRangeA1(s.range);
    const values: number[] = [];
    if (parsed) {
      const targetSheet = parsed.sheet ?? sheet.name;
      for (let r = parsed.start.row; r <= parsed.end.row; r++) {
        for (let c = parsed.start.col; c <= parsed.end.col; c++) {
          const val = engine.getValue(targetSheet, formatA1(r, c));
          values.push(val.type === 'number' ? val.value : 0);
        }
      }
    }
    return {
      name: s.name || `Series ${idx + 1}`,
      color: s.color || CHART_PALETTE[idx % CHART_PALETTE.length],
      values,
    };
  });

  const maxLen = Math.max(labels.length, ...series.map((s) => s.values.length), 0);
  while (labels.length < maxLen) {
    labels.push(`Item ${labels.length + 1}`);
  }

  return { labels, series };
}

export function inferChartFromSelection(
  sheet: SpreadsheetSheet,
  engine: FormulaEngine,
  sel: NormalizedRange,
): SheetChart {
  const hasMultiCols = sel.c2 > sel.c1;
  const hasMultiRows = sel.r2 > sel.r1;
  let r1 = sel.r1;
  let r2 = sel.r2;
  let c1 = sel.c1;
  let c2 = sel.c2;

  // If single cell selected, try populated bounds
  if (!hasMultiCols && !hasMultiRows) {
    const bounds = getPopulatedBounds(sheet);
    if (bounds) {
      r1 = bounds.r1;
      r2 = Math.min(bounds.r2, bounds.r1 + 12);
      c1 = bounds.c1;
      c2 = Math.min(bounds.c2, bounds.c1 + 3);
    } else {
      r1 = 1;
      r2 = 5;
      c1 = 0;
      c2 = 1;
    }
  }

  // Detect if first row is header text
  const firstColVal = engine.getValue(sheet.name, formatA1(r1, Math.min(c1 + 1, c2)));
  const hasHeaderRow = r2 > r1 && (firstColVal.type === 'text' || sheet.cells[formatA1(r1, c1)]?.style?.bold);
  const dataStartRow = hasHeaderRow ? r1 + 1 : r1;

  const labelRange = `${formatA1(dataStartRow, c1)}:${formatA1(r2, c1)}`;
  const seriesRanges: SheetChart['seriesRanges'] = [];

  if (c2 > c1) {
    for (let c = c1 + 1; c <= Math.min(c2, c1 + 5); c++) {
      const headerName = hasHeaderRow
        ? engine.getDisplayValue(sheet.name, formatA1(r1, c)) || `Col ${colIndexToLetter(c)}`
        : `Col ${colIndexToLetter(c)}`;
      seriesRanges.push({
        name: headerName,
        range: `${formatA1(dataStartRow, c)}:${formatA1(r2, c)}`,
        color: CHART_PALETTE[(c - c1 - 1) % CHART_PALETTE.length],
      });
    }
  } else {
    seriesRanges.push({
      name: `Col ${colIndexToLetter(c1)}`,
      range: labelRange,
      color: CHART_PALETTE[0],
    });
  }

  return {
    id: uid('chart'),
    title: `${sheet.name} Chart`,
    kind: 'bar',
    labelRange,
    seriesRanges,
  };
}

// ---------------------------------------------------------------------------
// Macro Action Executor for Cellmate
// ---------------------------------------------------------------------------

export interface MacroExecutionOutcome {
  workbook: CellmateWorkbook;
  triggerConfetti: boolean;
  toasts: { title: string; detail?: string; level: 'info' | 'success' | 'warning' | 'error'; quip?: string }[];
  createDocs: { title: string; text: string }[];
  createSheets: { title: string; csv: string }[];
  appliedCount: number;
}

export function applyMacroActionsToWorkbook(
  workbook: CellmateWorkbook,
  engine: FormulaEngine,
  actions: readonly MacroAction[],
): MacroExecutionOutcome {
  let wb = cloneWorkbook(workbook);
  let triggerConfetti = false;
  const toasts: MacroExecutionOutcome['toasts'] = [];
  const createDocs: MacroExecutionOutcome['createDocs'] = [];
  const createSheets: MacroExecutionOutcome['createSheets'] = [];
  let appliedCount = 0;

  const getActiveSheet = () => wb.sheets[wb.activeSheet] ?? wb.sheets[0];

  for (const act of actions) {
    const p = (act.payload ?? act) as Record<string, unknown>;
    const sheet = getActiveSheet();
    if (!sheet) continue;

    switch (act.type) {
      case 'cellmate.setCell': {
        const ref = String(p.cell ?? '').toUpperCase();
        if (!parseA1(ref)) break;
        const val = String(p.value ?? '');
        sheet.cells[ref] = { ...(sheet.cells[ref] ?? { raw: '' }), raw: val };
        engine.setCell(sheet.name, ref, val);
        appliedCount++;
        break;
      }

      case 'cellmate.setFormula': {
        const ref = String(p.cell ?? '').toUpperCase();
        if (!parseA1(ref)) break;
        const rawFormula = String(p.formula ?? '');
        const formula = rawFormula.startsWith('=') ? rawFormula : `=${rawFormula}`;
        sheet.cells[ref] = { ...(sheet.cells[ref] ?? { raw: '' }), raw: formula };
        engine.setCell(sheet.name, ref, formula);
        appliedCount++;
        break;
      }

      case 'cellmate.formatRange': {
        const parsed = parseRangeA1(String(p.range ?? ''));
        if (!parsed) break;
        const patch: Partial<CellStyle> = {};
        if (typeof p.bold === 'boolean') patch.bold = p.bold;
        if (typeof p.italic === 'boolean') patch.italic = p.italic;
        if (p.align === 'left' || p.align === 'center' || p.align === 'right') patch.align = p.align;
        if (typeof p.bgColor === 'string') patch.bgColor = p.bgColor;
        if (typeof p.textColor === 'string') patch.textColor = p.textColor;
        if (
          p.numberFormat === 'general' ||
          p.numberFormat === 'currency' ||
          p.numberFormat === 'percent' ||
          p.numberFormat === 'decimal2' ||
          p.numberFormat === 'integer' ||
          p.numberFormat === 'date'
        ) {
          patch.numberFormat = p.numberFormat;
        }
        for (let r = parsed.start.row; r <= parsed.end.row; r++) {
          for (let c = parsed.start.col; c <= parsed.end.col; c++) {
            const ref = formatA1(r, c);
            const cur = sheet.cells[ref] ?? { raw: '' };
            sheet.cells[ref] = { ...cur, style: { ...(cur.style ?? {}), ...patch } };
          }
        }
        appliedCount++;
        break;
      }

      case 'cellmate.sortRange': {
        const parsed = parseRangeA1(String(p.range ?? ''));
        if (!parsed) break;
        const colOffset = Number(p.column ?? 0);
        const ascending = p.ascending !== false;
        const range: NormalizedRange = {
          r1: parsed.start.row,
          c1: parsed.start.col,
          r2: parsed.end.row,
          c2: parsed.end.col,
        };
        wb.sheets[wb.activeSheet] = sortSheetRows(
          sheet,
          engine,
          Math.min(range.c2, range.c1 + Math.max(0, colOffset)),
          ascending,
          range,
        );
        engine.loadWorkbook(wb);
        appliedCount++;
        break;
      }

      case 'cellmate.fillDown': {
        const parsed = parseRangeA1(String(p.range ?? ''));
        if (!parsed || parsed.end.row <= parsed.start.row) break;
        const src: NormalizedRange = {
          r1: parsed.start.row,
          c1: parsed.start.col,
          r2: parsed.start.row,
          c2: parsed.end.col,
        };
        const tgt: NormalizedRange = {
          r1: parsed.start.row,
          c1: parsed.start.col,
          r2: parsed.end.row,
          c2: parsed.end.col,
        };
        wb.sheets[wb.activeSheet] = applySmartFill(sheet, src, tgt, 'down');
        engine.loadWorkbook(wb);
        appliedCount++;
        break;
      }

      case 'cellmate.autosumCol': {
        const parsed = parseRangeA1(String(p.range ?? ''));
        if (!parsed) break;
        const target =
          typeof p.targetCell === 'string' && parseA1(p.targetCell)
            ? p.targetCell.toUpperCase()
            : formatA1(parsed.end.row + 1, parsed.start.col);
        const formula = `=SUM(${formatA1(parsed.start.row, parsed.start.col)}:${formatA1(parsed.end.row, parsed.end.col)})`;
        sheet.cells[target] = { ...(sheet.cells[target] ?? { raw: '' }), raw: formula };
        engine.setCell(sheet.name, target, formula);
        appliedCount++;
        break;
      }

      case 'cellmate.autosumRow': {
        const parsed = parseRangeA1(String(p.range ?? ''));
        if (!parsed) break;
        const target =
          typeof p.targetCell === 'string' && parseA1(p.targetCell)
            ? p.targetCell.toUpperCase()
            : formatA1(parsed.start.row, parsed.end.col + 1);
        const formula = `=SUM(${formatA1(parsed.start.row, parsed.start.col)}:${formatA1(parsed.end.row, parsed.end.col)})`;
        sheet.cells[target] = { ...(sheet.cells[target] ?? { raw: '' }), raw: formula };
        engine.setCell(sheet.name, target, formula);
        appliedCount++;
        break;
      }

      case 'cellmate.highlightAbove': {
        const parsed = parseRangeA1(String(p.range ?? ''));
        const threshold = Number(p.threshold ?? 0);
        const bgColor = String(p.bgColor ?? '#FEE2E2');
        if (!parsed || !Number.isFinite(threshold)) break;
        for (let r = parsed.start.row; r <= parsed.end.row; r++) {
          for (let c = parsed.start.col; c <= parsed.end.col; c++) {
            const ref = formatA1(r, c);
            const val = engine.getValue(sheet.name, ref);
            if (val.type === 'number' && val.value > threshold) {
              const cur = sheet.cells[ref] ?? { raw: '' };
              sheet.cells[ref] = { ...cur, style: { ...(cur.style ?? {}), bgColor } };
            }
          }
        }
        appliedCount++;
        break;
      }

      case 'cellmate.insertRow': {
        const idx = Math.max(0, Number(p.index ?? 0));
        wb = insertOrDeleteAxis(wb, wb.activeSheet, 'row', idx, 1);
        engine.loadWorkbook(wb);
        appliedCount++;
        break;
      }

      case 'cellmate.insertCol': {
        const idx = Math.max(0, Number(p.index ?? 0));
        wb = insertOrDeleteAxis(wb, wb.activeSheet, 'col', idx, 1);
        engine.loadWorkbook(wb);
        appliedCount++;
        break;
      }

      case 'global.confetti':
        triggerConfetti = true;
        appliedCount++;
        break;

      case 'global.toast': {
        const level =
          p.level === 'info' || p.level === 'success' || p.level === 'warning' || p.level === 'error'
            ? p.level
            : 'success';
        toasts.push({
          title: String(p.title ?? 'Macro complete'),
          detail: p.detail ? String(p.detail) : undefined,
          level,
          quip: p.quip ? String(p.quip) : undefined,
        });
        break;
      }

      case 'global.createDoc':
        createDocs.push({
          title: String(p.title ?? 'Macro Report'),
          text: String(p.text ?? ''),
        });
        break;

      case 'global.createSheetCsv':
        createSheets.push({
          title: String(p.title ?? 'Macro Data'),
          csv: String(p.csv ?? ''),
        });
        break;
    }
  }

  wb.updatedAt = nowIso();
  return {
    workbook: wb,
    triggerConfetti,
    toasts,
    createDocs,
    createSheets,
    appliedCount,
  };
}
