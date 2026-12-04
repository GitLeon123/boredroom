import type { FormulaErrorCode } from './types';

export type TokenKind =
  | 'number'
  | 'string'
  | 'boolean'
  | 'error'
  | 'ident'
  | 'sheetRef' // e.g. 'Q1 Budget'! or Sheet2!
  | 'op'
  | 'lparen'
  | 'rparen'
  | 'comma'
  | 'colon'
  | 'percent'
  | 'eof';

export interface Token {
  kind: TokenKind;
  value: string;
  start: number;
  end: number;
}

const VALID_ERRORS = new Set<string>([
  '#DIV/0!',
  '#REF!',
  '#NAME?',
  '#VALUE!',
  '#N/A',
  '#CYCLE!',
  '#NUM!',
]);

const TWO_CHAR_OPS = new Set(['>=', '<=', '<>', '!=']);
const ONE_CHAR_OPS = new Set(['+', '-', '*', '/', '^', '&', '=', '<', '>']);

export function tokenizeFormula(input: string): Token[] {
  const tokens: Token[] = [];
  const len = input.length;
  let i = 0;

  while (i < len) {
    const ch = input[i];

    // Whitespace
    if (/\s/.test(ch)) {
      i++;
      continue;
    }

    // String literal "..." with "" escape
    if (ch === '"') {
      const start = i;
      i++;
      let out = '';
      while (i < len) {
        if (input[i] === '"') {
          if (input[i + 1] === '"') {
            out += '"';
            i += 2;
            continue;
          }
          i++;
          break;
        }
        out += input[i];
        i++;
      }
      tokens.push({ kind: 'string', value: out, start, end: i });
      continue;
    }

    // Quoted sheet prefix 'Sheet Name'!
    if (ch === "'") {
      const start = i;
      i++;
      let sheet = '';
      while (i < len) {
        if (input[i] === "'") {
          if (input[i + 1] === "'") {
            sheet += "'";
            i += 2;
            continue;
          }
          i++;
          break;
        }
        sheet += input[i];
        i++;
      }
      if (input[i] === '!') {
        i++;
        tokens.push({ kind: 'sheetRef', value: sheet, start, end: i });
      } else {
        // Fallback as string/ident
        tokens.push({ kind: 'ident', value: sheet, start, end: i });
      }
      continue;
    }

    // Error literal (#DIV/0!, #REF!, #NAME?, #VALUE!, #N/A, #CYCLE!, #NUM!)
    if (ch === '#') {
      const start = i;
      i++;
      while (i < len && /[A-Za-z0-9/!?_]/.test(input[i])) {
        const c = input[i];
        i++;
        if (c === '!' || c === '?') break;
      }
      const raw = input.slice(start, i).toUpperCase();
      const normalized: FormulaErrorCode = VALID_ERRORS.has(raw)
        ? (raw as FormulaErrorCode)
        : '#VALUE!';
      tokens.push({ kind: 'error', value: normalized, start, end: i });
      continue;
    }

    // Number literal (integer, decimal, leading dot, scientific notation)
    if (/[0-9]/.test(ch) || (ch === '.' && i + 1 < len && /[0-9]/.test(input[i + 1]))) {
      const start = i;
      while (i < len && /[0-9]/.test(input[i])) i++;
      if (i < len && input[i] === '.') {
        i++;
        while (i < len && /[0-9]/.test(input[i])) i++;
      }
      if (i < len && (input[i] === 'e' || input[i] === 'E')) {
        const expStart = i;
        i++;
        if (i < len && (input[i] === '+' || input[i] === '-')) i++;
        const digitsStart = i;
        while (i < len && /[0-9]/.test(input[i])) i++;
        if (i === digitsStart) {
          i = expStart; // Not valid exponent, backtrack
        }
      }
      tokens.push({ kind: 'number', value: input.slice(start, i), start, end: i });
      continue;
    }

    // Two-character comparison operators
    if (i + 1 < len && TWO_CHAR_OPS.has(input.slice(i, i + 2))) {
      tokens.push({ kind: 'op', value: input.slice(i, i + 2), start: i, end: i + 2 });
      i += 2;
      continue;
    }

    // Single-character punctuation & operators
    if (ch === '(') {
      tokens.push({ kind: 'lparen', value: ch, start: i, end: i + 1 });
      i++;
      continue;
    }
    if (ch === ')') {
      tokens.push({ kind: 'rparen', value: ch, start: i, end: i + 1 });
      i++;
      continue;
    }
    if (ch === ',' || ch === ';') {
      tokens.push({ kind: 'comma', value: ch, start: i, end: i + 1 });
      i++;
      continue;
    }
    if (ch === ':') {
      tokens.push({ kind: 'colon', value: ch, start: i, end: i + 1 });
      i++;
      continue;
    }
    if (ch === '%') {
      tokens.push({ kind: 'percent', value: ch, start: i, end: i + 1 });
      i++;
      continue;
    }
    if (ONE_CHAR_OPS.has(ch)) {
      tokens.push({ kind: 'op', value: ch, start: i, end: i + 1 });
      i++;
      continue;
    }

    // Identifier, cell reference ($A$1), function name (STDEV.P), or unquoted Sheet2!
    if (/[A-Za-z_$]/.test(ch)) {
      const start = i;
      while (i < len && /[A-Za-z0-9_.$]/.test(input[i])) {
        i++;
      }
      const word = input.slice(start, i);
      // Check if followed by '!' -> unquoted sheet prefix
      if (i < len && input[i] === '!') {
        i++;
        tokens.push({ kind: 'sheetRef', value: word, start, end: i });
        continue;
      }
      const upper = word.toUpperCase();
      // Only treat TRUE/FALSE as boolean if NOT followed by '(' (since TRUE() / FALSE() are functions)
      if ((upper === 'TRUE' || upper === 'FALSE') && input[i] !== '(') {
        tokens.push({ kind: 'boolean', value: upper, start, end: i });
      } else {
        tokens.push({ kind: 'ident', value: word, start, end: i });
      }
      continue;
    }

    // Unknown character -> emit error token so parser produces clean error
    tokens.push({ kind: 'error', value: '#VALUE!', start: i, end: i + 1 });
    i++;
  }

  tokens.push({ kind: 'eof', value: '', start: len, end: len });
  return tokens;
}
