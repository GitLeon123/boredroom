import { FORMULA_ERROR_INFO, type FormulaErrorCode } from '@/core/humor';
import type { CellStyle } from '@/core/models';
import type { HumorDial } from '@/core/settings';

export type { FormulaErrorCode };

export interface CellAddress {
  sheet?: string;
  row: number; // 0-indexed
  col: number; // 0-indexed
  absRow?: boolean;
  absCol?: boolean;
}

export interface RangeRef {
  sheet?: string;
  start: CellAddress;
  end: CellAddress;
}

export interface SparklineMeta {
  kind: 'line' | 'bar' | 'column' | 'winloss';
  values: number[];
  color?: string;
  negColor?: string;
  min?: number;
  max?: number;
}

export type FormulaValue =
  | { type: 'empty' }
  | { type: 'number'; value: number }
  | { type: 'text'; value: string }
  | { type: 'boolean'; value: boolean }
  | { type: 'error'; code: FormulaErrorCode; detail?: string; cyclePath?: string[] }
  | { type: 'array'; rows: FormulaValue[][] }
  | { type: 'sparkline'; meta: SparklineMeta };

export type FunctionCategory =
  | 'Math & Stats'
  | 'Logic'
  | 'Lookup'
  | 'Text'
  | 'Date & Time'
  | 'Financial'
  | 'Dynamic Array'
  | 'Boredroom';

export interface FunctionDoc {
  name: string;
  signature: string;
  category: FunctionCategory;
  summary: string;
  example: string;
  volatile?: boolean;
}

export interface FormulaSideEffect {
  type: 'trigger-confetti';
  sheet: string;
  cell: string;
}

export interface RecalcReport {
  updatedCells: string[];
  cycleCells: string[];
  cyclePaths: Record<string, string[]>;
  sideEffects: FormulaSideEffect[];
  durationMs: number;
}

export const valEmpty = (): FormulaValue => ({ type: 'empty' });
export const valNum = (value: number): FormulaValue => {
  if (!Number.isFinite(value)) {
    return valErr('#NUM!', 'Result is not a finite number.');
  }
  return { type: 'number', value: Object.is(value, -0) ? 0 : value };
};
export const valText = (value: string): FormulaValue => ({ type: 'text', value });
export const valBool = (value: boolean): FormulaValue => ({ type: 'boolean', value });
export const valErr = (
  code: FormulaErrorCode,
  detail?: string,
  cyclePath?: string[],
): FormulaValue => ({
  type: 'error',
  code,
  ...(detail ? { detail } : {}),
  ...(cyclePath ? { cyclePath } : {}),
});
export const valArray = (rows: FormulaValue[][]): FormulaValue => ({ type: 'array', rows });
export const valSparkline = (meta: SparklineMeta): FormulaValue => ({ type: 'sparkline', meta });

export function isErrorVal(v: FormulaValue): v is Extract<FormulaValue, { type: 'error' }> {
  return v.type === 'error';
}

export function scalarize(v: FormulaValue): FormulaValue {
  if (v.type === 'array') {
    return v.rows[0]?.[0] ?? valEmpty();
  }
  return v;
}

export function colIndexToLetter(col: number): string {
  if (col < 0) return '';
  let n = col + 1;
  let out = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

export function colLetterToIndex(letters: string): number {
  const upper = letters.toUpperCase();
  if (!/^[A-Z]+$/.test(upper)) return -1;
  let col = 0;
  for (let i = 0; i < upper.length; i++) {
    col = col * 26 + (upper.charCodeAt(i) - 64);
  }
  return col - 1;
}

const A1_RE = /^(\$?)([A-Za-z]{1,3})(\$?)([1-9][0-9]*)$/;

export function parseA1(ref: string): CellAddress | null {
  const trimmed = ref.trim();
  const bangIdx = findSheetBangIndex(trimmed);
  let sheet: string | undefined;
  let cellPart = trimmed;
  if (bangIdx !== -1) {
    sheet = unquoteSheetName(trimmed.slice(0, bangIdx));
    cellPart = trimmed.slice(bangIdx + 1);
  }
  const m = A1_RE.exec(cellPart);
  if (!m) return null;
  const col = colLetterToIndex(m[2]);
  const row = Number.parseInt(m[4], 10) - 1;
  if (col < 0 || row < 0 || col > 16383 || row > 1048575) return null;
  return {
    ...(sheet !== undefined ? { sheet } : {}),
    row,
    col,
    absCol: m[1] === '$',
    absRow: m[3] === '$',
  };
}

export function formatA1(row: number, col: number, absRow = false, absCol = false): string {
  return `${absCol ? '$' : ''}${colIndexToLetter(col)}${absRow ? '$' : ''}${row + 1}`;
}

export function quoteSheetNameIfNeeded(sheet: string): string {
  if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(sheet)) {
    return sheet;
  }
  return `'${sheet.replace(/'/g, "''")}'`;
}

export function unquoteSheetName(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith("'") && trimmed.endsWith("'") && trimmed.length >= 2) {
    return trimmed.slice(1, -1).replace(/''/g, "'");
  }
  return trimmed;
}

export function findSheetBangIndex(raw: string): number {
  let inSingle = false;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === "'") {
      if (inSingle && raw[i + 1] === "'") {
        i++;
        continue;
      }
      inSingle = !inSingle;
    } else if (ch === '!' && !inSingle) {
      return i;
    }
  }
  return -1;
}

export function parseRangeA1(raw: string): RangeRef | null {
  const trimmed = raw.trim();
  const bangIdx = findSheetBangIndex(trimmed);
  let sheet: string | undefined;
  let body = trimmed;
  if (bangIdx !== -1) {
    sheet = unquoteSheetName(trimmed.slice(0, bangIdx));
    body = trimmed.slice(bangIdx + 1);
  }
  const colonIdx = body.indexOf(':');
  if (colonIdx === -1) {
    const single = parseA1(body);
    if (!single) return null;
    return { ...(sheet !== undefined ? { sheet } : {}), start: single, end: single };
  }
  const start = parseA1(body.slice(0, colonIdx));
  const end = parseA1(body.slice(colonIdx + 1));
  if (!start || !end) return null;
  return {
    ...(sheet !== undefined ? { sheet } : {}),
    start: {
      row: Math.min(start.row, end.row),
      col: Math.min(start.col, end.col),
      absRow: start.absRow,
      absCol: start.absCol,
    },
    end: {
      row: Math.max(start.row, end.row),
      col: Math.max(start.col, end.col),
      absRow: end.absRow,
      absCol: end.absCol,
    },
  };
}

export function makeCellKey(sheet: string, row: number, col: number): string {
  return `${sheet}!${formatA1(row, col)}`;
}

export function parseCellKey(key: string): { sheet: string; cell: string; row: number; col: number } | null {
  const idx = key.lastIndexOf('!');
  if (idx === -1) return null;
  const sheet = key.slice(0, idx);
  const cell = key.slice(idx + 1);
  const addr = parseA1(cell);
  if (!addr) return null;
  return { sheet, cell: formatA1(addr.row, addr.col), row: addr.row, col: addr.col };
}

export function parseNumericText(raw: string): number | null {
  const s = raw.trim();
  if (!s) return null;

  let text = s;
  let isPercent = false;
  if (text.endsWith('%')) {
    isPercent = true;
    text = text.slice(0, -1).trim();
  }

  let sign = 1;
  if (text.startsWith('(') && text.endsWith(')') && text.length > 2) {
    sign = -1;
    text = text.slice(1, -1).trim();
  }
  if (text.startsWith('-')) {
    sign *= -1;
    text = text.slice(1).trim();
  } else if (text.startsWith('+')) {
    text = text.slice(1).trim();
  }

  if (text.startsWith('$') || text.startsWith('€') || text.startsWith('£')) {
    text = text.slice(1).trim();
  }
  if (text.startsWith('-')) {
    sign *= -1;
    text = text.slice(1).trim();
  }

  if (text.includes(',')) {
    // Validate 3-digit thousands grouping before decimal point
    const [intPart, decPart, ...extra] = text.split('.');
    if (extra.length > 0) return null;
    if (!/^\d{1,3}(,\d{3})+$/.test(intPart)) return null;
    if (decPart !== undefined && !/^\d*$/.test(decPart)) return null;
    text = intPart.replace(/,/g, '') + (decPart !== undefined ? `.${decPart}` : '');
  } else {
    if (!/^(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(text)) {
      return null;
    }
  }

  const parsed = Number(text);
  if (!Number.isFinite(parsed)) return null;
  const signed = parsed * sign;
  return isPercent ? signed / 100 : signed;
}

export const EXCEL_EPOCH_MS = Date.UTC(1899, 11, 30);
export const MS_PER_DAY = 86_400_000;

export function dateToExcelSerial(date: Date): number {
  const utc = Date.UTC(
    date.getFullYear(),
    date.getMonth(),
    date.getDate(),
    date.getHours(),
    date.getMinutes(),
    date.getSeconds(),
    date.getMilliseconds(),
  );
  return (utc - EXCEL_EPOCH_MS) / MS_PER_DAY;
}

export function ymdToExcelSerial(year: number, month: number, day: number): number {
  const utc = Date.UTC(year, month - 1, day);
  return (utc - EXCEL_EPOCH_MS) / MS_PER_DAY;
}

export function excelSerialToDate(serial: number): Date {
  const ms = Math.round(serial * MS_PER_DAY) + EXCEL_EPOCH_MS;
  return new Date(ms);
}

export function formatCellNumber(value: number, fmt: CellStyle['numberFormat'] = 'general'): string {
  if (!Number.isFinite(value)) return '#NUM!';
  switch (fmt) {
    case 'currency': {
      const neg = value < 0;
      const abs = Math.abs(value);
      const formatted = abs.toLocaleString('en-US', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      });
      return neg ? `-$${formatted}` : `$${formatted}`;
    }
    case 'percent':
      return `${(value * 100).toFixed(1)}%`;
    case 'decimal2':
      return value.toLocaleString('en-US', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      });
    case 'integer':
      return Math.round(value).toLocaleString('en-US');
    case 'date': {
      const d = excelSerialToDate(value);
      const y = d.getUTCFullYear();
      const m = String(d.getUTCMonth() + 1).padStart(2, '0');
      const day = String(d.getUTCDate()).padStart(2, '0');
      return `${y}-${m}-${day}`;
    }
    case 'general':
    default: {
      if (Math.abs(value) >= 1e12 || (value !== 0 && Math.abs(value) < 1e-7)) {
        return value.toExponential(4);
      }
      // Trim floating point dust like 0.30000000000000004
      const rounded = Number(value.toPrecision(12));
      return String(rounded);
    }
  }
}

export function formatFormulaValue(val: FormulaValue, style?: CellStyle): string {
  switch (val.type) {
    case 'empty':
      return '';
    case 'number':
      return formatCellNumber(val.value, style?.numberFormat);
    case 'text':
      return val.value;
    case 'boolean':
      return val.value ? 'TRUE' : 'FALSE';
    case 'error':
      return val.code;
    case 'sparkline':
      return `[sparkline:${val.meta.kind}]`;
    case 'array': {
      const top = val.rows[0]?.[0];
      return top ? formatFormulaValue(top, style) : '';
    }
  }
}

export function explainFormulaError(
  code: FormulaErrorCode,
  humor: HumorDial = 'full',
  detail?: string,
  cyclePath?: string[],
): { code: FormulaErrorCode; clear: string; quip: string; formatted: string } {
  const info = FORMULA_ERROR_INFO[code];
  let clear = detail ? `${info.clear} (${detail})` : info.clear;
  if (code === '#CYCLE!' && cyclePath && cyclePath.length > 0) {
    clear = `Circular reference: ${cyclePath.join(' -> ')}`;
  }
  const formatted = humor === 'full' ? `${code}: ${clear} — ${info.quip}` : `${code}: ${clear}`;
  return { code, clear, quip: info.quip, formatted };
}
