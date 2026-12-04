import type { CellData, CellmateWorkbook, SpreadsheetSheet } from '@/core/models';
import { nowIso, uid } from '@/core/utils';
import { colIndexToLetter, parseA1 } from '@/engines/formulas/types';

export type DelimiterOption = ',' | '\t' | 'auto';

/**
 * Parses RFC 4180 CSV or TSV text into a 2D string array, preserving
 * quoted fields, escaped `""` quotes, and embedded newlines inside quotes.
 */
export function parseDelimited(input: string, delimiter: DelimiterOption = 'auto'): string[][] {
  const cleaned = input.startsWith('\uFEFF') ? input.slice(1) : input;
  if (!cleaned) return [];

  const sep: ',' | '\t' = delimiter === 'auto' ? detectDelimiter(cleaned) : delimiter;
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  let i = 0;

  while (i < cleaned.length) {
    const ch = cleaned[i];
    if (inQuotes) {
      if (ch === '"') {
        if (cleaned[i + 1] === '"') {
          field += '"';
          i += 2;
        } else {
          inQuotes = false;
          i++;
        }
      } else {
        field += ch;
        i++;
      }
    } else if (ch === '"' && field.length === 0) {
      inQuotes = true;
      i++;
    } else if (ch === sep) {
      row.push(field);
      field = '';
      i++;
    } else if (ch === '\r') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      i += cleaned[i + 1] === '\n' ? 2 : 1;
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      i++;
    } else {
      field += ch;
      i++;
    }
  }

  // Push trailing field/row unless input ended cleanly on newline with nothing after
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows;
}

function detectDelimiter(sample: string): ',' | '\t' {
  const firstLine = sample.split(/\r?\n/, 1)[0] ?? '';
  let tabs = 0;
  let commas = 0;
  let inQuotes = false;
  for (const ch of firstLine) {
    if (ch === '"') inQuotes = !inQuotes;
    else if (!inQuotes) {
      if (ch === '\t') tabs++;
      else if (ch === ',') commas++;
    }
  }
  return tabs > commas ? '\t' : ',';
}

export function serializeDelimited(
  rows: readonly (readonly string[])[],
  delimiter: ',' | '\t' = ',',
): string {
  const needsQuote = (val: string) =>
    val.includes(delimiter) || val.includes('"') || val.includes('\n') || val.includes('\r');

  return rows
    .map((row) =>
      row
        .map((cell) => {
          const s = cell ?? '';
          if (!needsQuote(s)) return s;
          return `"${s.replace(/"/g, '""')}"`;
        })
        .join(delimiter),
    )
    .join('\r\n');
}

export function parseCsv(input: string): string[][] {
  return parseDelimited(input, ',');
}

export function serializeCsv(rows: readonly (readonly string[])[]): string {
  return serializeDelimited(rows, ',');
}

export function parseTsv(input: string): string[][] {
  return parseDelimited(input, '\t');
}

export function serializeTsv(rows: readonly (readonly string[])[]): string {
  return serializeDelimited(rows, '\t');
}

/**
 * Converts CSV/TSV text into a clean styled CellmateWorkbook (bold header row).
 */
export function workbookFromCsv(
  title: string,
  csv: string,
  delimiter: DelimiterOption = 'auto',
): CellmateWorkbook {
  const grid = parseDelimited(csv, delimiter);
  const cells: Record<string, CellData> = {};
  let maxCols = 0;

  grid.forEach((row, rIdx) => {
    if (row.length > maxCols) maxCols = row.length;
    row.forEach((raw, cIdx) => {
      if (raw === '') return;
      const ref = `${colIndexToLetter(cIdx)}${rIdx + 1}`;
      cells[ref] = {
        raw,
        ...(rIdx === 0 ? { style: { bold: true, bgColor: '#F7F7F5' } } : {}),
      };
    });
  });

  const sheet: SpreadsheetSheet = {
    id: uid('sheet'),
    name: 'Sheet 1',
    rows: Math.max(100, grid.length + 20),
    cols: Math.max(26, maxCols + 5),
    freezeRows: grid.length > 1 ? 1 : 0,
    freezeCols: 0,
    cells,
    colWidths: {},
    rowHeights: {},
    conditionalRules: [],
    validations: {},
    charts: [],
  };

  return {
    schemaVersion: 2,
    title: title.trim() || 'Imported Spreadsheet',
    activeSheet: 0,
    namedRanges: {},
    sheets: [sheet],
    updatedAt: nowIso(),
  };
}

export interface SheetCsvExportOptions {
  exportFormulas?: boolean;
  delimiter?: ',' | '\t';
}

/**
 * Serializes a Cellmate sheet to CSV or TSV, using evaluated values by default
 * or raw formulas when `exportFormulas: true`.
 */
export function sheetToCsv(
  sheet: SpreadsheetSheet,
  evaluatedValues?: Map<string, string>,
  options: SheetCsvExportOptions = {},
): string {
  let maxRow = -1;
  let maxCol = -1;
  for (const key of Object.keys(sheet.cells)) {
    const addr = parseA1(key);
    if (!addr) continue;
    if (addr.row > maxRow) maxRow = addr.row;
    if (addr.col > maxCol) maxCol = addr.col;
  }
  if (maxRow < 0 || maxCol < 0) return '';

  const rows: string[][] = [];
  for (let r = 0; r <= maxRow; r++) {
    const line: string[] = [];
    for (let c = 0; c <= maxCol; c++) {
      const ref = `${colIndexToLetter(c)}${r + 1}`;
      const cell = sheet.cells[ref];
      if (!cell) {
        line.push('');
      } else if (options.exportFormulas) {
        line.push(cell.raw);
      } else {
        const val =
          evaluatedValues?.get(`${sheet.name}!${ref}`) ??
          evaluatedValues?.get(ref) ??
          cell.raw;
        line.push(val);
      }
    }
    rows.push(line);
  }

  return serializeDelimited(rows, options.delimiter ?? ',');
}
