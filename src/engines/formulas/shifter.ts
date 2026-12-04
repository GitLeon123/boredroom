import { tokenizeFormula } from './lexer';
import { formatA1, parseA1, type RangeRef } from './types';

export interface ShiftOptions {
  maxRows?: number;
  maxCols?: number;
}

/**
 * Shifts relative cell references inside a formula by `(dRow, dCol)` while
 * respecting `$A$1` / `$A1` / `A$1` absolute anchors, ignoring string literals
 * and function calls (`LOG10(...)`), and turning out-of-bounds references into `#REF!`.
 */
export function shiftFormulaRefs(
  formula: string,
  dRow: number,
  dCol: number,
  opts: ShiftOptions = {},
): string {
  if (!formula.trim().startsWith('=') || (dRow === 0 && dCol === 0)) {
    return formula;
  }

  const maxRows = opts.maxRows ?? 1_048_576;
  const maxCols = opts.maxCols ?? 16_384;
  const leadingEqualsIdx = formula.indexOf('=');
  const prefix = formula.slice(0, leadingEqualsIdx + 1);
  const body = formula.slice(leadingEqualsIdx + 1);
  const tokens = tokenizeFormula(body);

  let out = '';
  let cursor = 0;

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    if (tok.kind === 'eof') break;

    // Skip function names (ident followed immediately by '(')
    const next = tokens[i + 1];
    if (tok.kind === 'ident' && next?.kind !== 'lparen') {
      const addr = parseA1(tok.value);
      if (addr) {
        out += body.slice(cursor, tok.start);
        const newRow = addr.absRow ? addr.row : addr.row + dRow;
        const newCol = addr.absCol ? addr.col : addr.col + dCol;
        if (newRow < 0 || newCol < 0 || newRow >= maxRows || newCol >= maxCols) {
          out += '#REF!';
        } else {
          out += formatA1(newRow, newCol, addr.absRow, addr.absCol);
        }
        cursor = tok.end;
      }
    }
  }

  out += body.slice(cursor);
  return prefix + out;
}

/**
 * Adjusts formula references when inserting (`delta > 0`) or deleting (`delta < 0`)
 * rows or columns at `index` (0-based) on `targetSheet`.
 */
export function shiftFormulaForInsertDelete(
  formula: string,
  axis: 'row' | 'col',
  index: number,
  delta: number,
  targetSheet?: string,
  currentSheet?: string,
): string {
  if (!formula.trim().startsWith('=') || delta === 0) {
    return formula;
  }

  const leadingEqualsIdx = formula.indexOf('=');
  const prefix = formula.slice(0, leadingEqualsIdx + 1);
  const body = formula.slice(leadingEqualsIdx + 1);
  const tokens = tokenizeFormula(body);

  let out = '';
  let cursor = 0;
  let activeSheet = currentSheet;

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    if (tok.kind === 'eof') break;

    if (tok.kind === 'sheetRef') {
      activeSheet = tok.value;
      continue;
    }

    const next = tokens[i + 1];
    if (tok.kind === 'ident' && next?.kind !== 'lparen') {
      const addr = parseA1(tok.value);
      const refSheet = activeSheet;
      // Reset activeSheet after single ref unless followed by ':' range continuation
      if (next?.kind !== 'colon') {
        activeSheet = currentSheet;
      }

      if (addr && (targetSheet === undefined || refSheet === targetSheet)) {
        const coord = axis === 'row' ? addr.row : addr.col;
        let nextCoord = coord;
        let deleted = false;

        if (delta > 0) {
          if (coord >= index) nextCoord = coord + delta;
        } else {
          const delCount = Math.abs(delta);
          if (coord >= index && coord < index + delCount) {
            deleted = true;
          } else if (coord >= index + delCount) {
            nextCoord = coord - delCount;
          }
        }

        out += body.slice(cursor, tok.start);
        if (deleted) {
          out += '#REF!';
        } else {
          const nr = axis === 'row' ? nextCoord : addr.row;
          const nc = axis === 'col' ? nextCoord : addr.col;
          out += formatA1(nr, nc, addr.absRow, addr.absCol);
        }
        cursor = tok.end;
      }
    } else if (tok.kind !== 'colon') {
      activeSheet = currentSheet;
    }
  }

  out += body.slice(cursor);
  return prefix + out;
}

export interface FormulaRefHighlight {
  raw: string;
  start: number; // offset inside full formula string (including '=')
  end: number;
  sheet?: string;
  range: RangeRef;
  colorIndex: number;
}

/**
 * Extracts cell/range reference spans inside a formula string so Cellmate's
 * formula bar & grid can draw 6-color matching selection borders.
 */
export function extractFormulaRefHighlights(
  formula: string,
  currentSheet?: string,
): FormulaRefHighlight[] {
  const eqIdx = formula.indexOf('=');
  if (eqIdx === -1) return [];
  const baseOffset = eqIdx + 1;
  const body = formula.slice(baseOffset);
  const tokens = tokenizeFormula(body);

  const highlights: FormulaRefHighlight[] = [];
  const colorByKey = new Map<string, number>();

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    if (tok.kind === 'eof') break;

    let sheet: string | undefined = currentSheet;
    let spanStart = tok.start;
    let firstTok = tok;

    if (tok.kind === 'sheetRef') {
      sheet = tok.value;
      const next = tokens[i + 1];
      if (!next || next.kind !== 'ident') continue;
      firstTok = next;
      i++;
    }

    if (firstTok.kind !== 'ident') continue;
    if (tokens[i + 1]?.kind === 'lparen') continue;

    const startAddr = parseA1(firstTok.value);
    if (!startAddr) continue;

    let endAddr = startAddr;
    let spanEnd = firstTok.end;

    if (tokens[i + 1]?.kind === 'colon' && tokens[i + 2]?.kind === 'ident') {
      const candidateEnd = parseA1(tokens[i + 2].value);
      if (candidateEnd) {
        endAddr = candidateEnd;
        spanEnd = tokens[i + 2].end;
        i += 2;
      }
    }

    const range: RangeRef = {
      ...(sheet !== undefined ? { sheet } : {}),
      start: {
        row: Math.min(startAddr.row, endAddr.row),
        col: Math.min(startAddr.col, endAddr.col),
      },
      end: {
        row: Math.max(startAddr.row, endAddr.row),
        col: Math.max(startAddr.col, endAddr.col),
      },
    };

    const key = `${sheet ?? ''}#${range.start.row}:${range.start.col}:${range.end.row}:${range.end.col}`;
    let colorIndex = colorByKey.get(key);
    if (colorIndex === undefined) {
      colorIndex = colorByKey.size % 6;
      colorByKey.set(key, colorIndex);
    }

    highlights.push({
      raw: body.slice(spanStart, spanEnd),
      start: baseOffset + spanStart,
      end: baseOffset + spanEnd,
      sheet,
      range,
      colorIndex,
    });
  }

  return highlights;
}
