import { SYNERGY_STATEMENTS } from '@/core/humor';
import type { AstNode } from './parser';
import {
  dateToExcelSerial,
  excelSerialToDate,
  isErrorVal,
  parseNumericText,
  scalarize,
  valArray,
  valBool,
  valEmpty,
  valErr,
  valNum,
  valSparkline,
  valText,
  ymdToExcelSerial,
  type FormulaValue,
  type FunctionDoc,
  type SparklineMeta,
} from './types';

export interface EvalContext {
  sheet: string;
  cell: string;
  evalNode: (node: AstNode) => FormulaValue;
  evalRangeMatrix: (node: AstNode) => FormulaValue[][] | FormulaValue;
  nextRandom: () => number;
  now: () => Date;
  nextSynergyIndex: () => number;
  emitConfetti: () => void;
}

export const VOLATILE_FUNCTIONS = new Set<string>([
  'RAND',
  'RANDBETWEEN',
  'TODAY',
  'NOW',
  'SYNERGY',
  'CONFETTI',
]);

// ---------------------------------------------------------------------------
// Value Coercion & Comparison Helpers
// ---------------------------------------------------------------------------

export function toNumber(v: FormulaValue): number | FormulaValue {
  const s = scalarize(v);
  switch (s.type) {
    case 'error':
      return s;
    case 'empty':
      return 0;
    case 'number':
      return s.value;
    case 'boolean':
      return s.value ? 1 : 0;
    case 'text': {
      if (s.value.trim() === '') return 0;
      const parsed = parseNumericText(s.value);
      if (parsed !== null) return parsed;
      return valErr('#VALUE!', `Cannot convert '${s.value}' to number.`);
    }
    case 'sparkline':
      return valErr('#VALUE!', 'Cannot convert sparkline to number.');
    case 'array':
      return valErr('#VALUE!');
  }
}

export function toBoolean(v: FormulaValue): boolean | FormulaValue {
  const s = scalarize(v);
  switch (s.type) {
    case 'error':
      return s;
    case 'empty':
      return false;
    case 'boolean':
      return s.value;
    case 'number':
      return s.value !== 0;
    case 'text': {
      const up = s.value.trim().toUpperCase();
      if (up === 'TRUE') return true;
      if (up === 'FALSE') return false;
      return valErr('#VALUE!', `Cannot convert '${s.value}' to boolean.`);
    }
    default:
      return valErr('#VALUE!');
  }
}

export function toText(v: FormulaValue): string | FormulaValue {
  const s = scalarize(v);
  switch (s.type) {
    case 'error':
      return s;
    case 'empty':
      return '';
    case 'text':
      return s.value;
    case 'number':
      return String(Number(s.value.toPrecision(12)));
    case 'boolean':
      return s.value ? 'TRUE' : 'FALSE';
    case 'sparkline':
      return `[sparkline:${s.meta.kind}]`;
    case 'array':
      return '';
  }
}

/**
 * Excel cross-type comparison: Number < Text < Boolean.
 * Empty coerces to 0 / "" / false depending on the other operand.
 */
export function compareValues(aRaw: FormulaValue, bRaw: FormulaValue): number | FormulaValue {
  const a = scalarize(aRaw);
  const b = scalarize(bRaw);
  if (isErrorVal(a)) return a;
  if (isErrorVal(b)) return b;

  if (a.type === 'empty' && b.type === 'empty') return 0;
  if (a.type === 'empty') {
    if (b.type === 'number') return compareNums(0, b.value);
    if (b.type === 'text') return ''.localeCompare(b.value.toLowerCase());
    if (b.type === 'boolean') return Number(false) - Number(b.value);
  }
  if (b.type === 'empty') {
    if (a.type === 'number') return compareNums(a.value, 0);
    if (a.type === 'text') return a.value.toLowerCase().localeCompare('');
    if (a.type === 'boolean') return Number(a.value) - Number(false);
  }

  if (a.type === 'number' && b.type === 'number') {
    return compareNums(a.value, b.value);
  }
  if (a.type === 'text' && b.type === 'text') {
    const al = a.value.toLowerCase();
    const bl = b.value.toLowerCase();
    return al < bl ? -1 : al > bl ? 1 : 0;
  }
  if (a.type === 'boolean' && b.type === 'boolean') {
    return Number(a.value) - Number(b.value);
  }

  const rank = (v: FormulaValue): number => {
    if (v.type === 'number') return 0;
    if (v.type === 'text') return 1;
    if (v.type === 'boolean') return 2;
    return 3;
  };
  return rank(a) - rank(b);
}

function compareNums(a: number, b: number): number {
  if (Math.abs(a - b) <= 1e-12 * Math.max(1, Math.abs(a), Math.abs(b))) return 0;
  return a < b ? -1 : 1;
}

export function wildcardToRegExp(pattern: string): RegExp {
  let out = '^';
  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i];
    if (ch === '~' && i + 1 < pattern.length) {
      out += escapeRegex(pattern[i + 1]);
      i++;
    } else if (ch === '*') {
      out += '.*';
    } else if (ch === '?') {
      out += '.';
    } else {
      out += escapeRegex(ch);
    }
  }
  out += '$';
  return new RegExp(out, 'i');
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function hasWildcard(s: string): boolean {
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '~') {
      i++;
      continue;
    }
    if (s[i] === '*' || s[i] === '?') return true;
  }
  return false;
}

export function matchesCriteria(cell: FormulaValue, criteriaVal: FormulaValue): boolean {
  const c = scalarize(criteriaVal);
  const v = scalarize(cell);
  if (isErrorVal(c) || isErrorVal(v)) {
    return isErrorVal(c) && isErrorVal(v) && c.code === v.code;
  }

  if (c.type === 'number') {
    if (v.type === 'number') return compareNums(v.value, c.value) === 0;
    if (v.type === 'text') {
      const pn = parseNumericText(v.value);
      return pn !== null && compareNums(pn, c.value) === 0;
    }
    return false;
  }

  if (c.type === 'boolean') {
    return v.type === 'boolean' && v.value === c.value;
  }

  if (c.type === 'empty') {
    return v.type === 'empty' || (v.type === 'text' && v.value === '');
  }

  if (c.type === 'text') {
    const raw = c.value;
    if (raw === '') {
      return v.type === 'empty' || (v.type === 'text' && v.value === '');
    }
    const opMatch = /^(>=|<=|<>|!=|>|<|=)(.*)$/.exec(raw);
    if (opMatch) {
      const op = opMatch[1] === '!=' ? '<>' : opMatch[1];
      const rhsRaw = opMatch[2];
      if (rhsRaw === '') {
        const isBlank = v.type === 'empty' || (v.type === 'text' && v.value === '');
        if (op === '=') return isBlank;
        if (op === '<>') return !isBlank;
        return false;
      }
      const rhsNum = parseNumericText(rhsRaw);
      const rhsVal: FormulaValue =
        rhsNum !== null
          ? valNum(rhsNum)
          : rhsRaw.toUpperCase() === 'TRUE'
            ? valBool(true)
            : rhsRaw.toUpperCase() === 'FALSE'
              ? valBool(false)
              : valText(rhsRaw);

      if ((op === '=' || op === '<>') && rhsVal.type === 'text' && hasWildcard(rhsVal.value)) {
        const text = v.type === 'text' ? v.value : v.type === 'number' ? String(v.value) : '';
        const matched = wildcardToRegExp(rhsVal.value).test(text);
        return op === '=' ? matched : !matched;
      }

      // Numeric inequality ignores non-numeric cells (Excel semantics)
      if (
        (op === '>' || op === '>=' || op === '<' || op === '<=') &&
        rhsVal.type === 'number' &&
        v.type !== 'number'
      ) {
        return false;
      }
      if (v.type === 'empty') {
        return op === '<>';
      }

      const cmp = compareValues(v, rhsVal);
      if (typeof cmp !== 'number') return false;
      switch (op) {
        case '=':
          return cmp === 0;
        case '<>':
          return cmp !== 0;
        case '>':
          return cmp > 0;
        case '>=':
          return cmp >= 0;
        case '<':
          return cmp < 0;
        case '<=':
          return cmp <= 0;
      }
    }

    // Wildcard plain text match
    if (hasWildcard(raw)) {
      const text = v.type === 'text' ? v.value : '';
      return wildcardToRegExp(raw).test(text);
    }

    // Plain text or numeric text equality
    const asNum = parseNumericText(raw);
    if (asNum !== null && v.type === 'number') {
      return compareNums(v.value, asNum) === 0;
    }
    if (v.type === 'text') {
      return v.value.toLowerCase() === raw.toLowerCase();
    }
    return false;
  }

  return false;
}

// ---------------------------------------------------------------------------
// Argument Collection Helpers
// ---------------------------------------------------------------------------

function collectFlatValues(args: AstNode[], ctx: EvalContext): FormulaValue[] | FormulaValue {
  const out: FormulaValue[] = [];
  for (const arg of args) {
    if (arg.kind === 'missing') {
      out.push(valEmpty());
      continue;
    }
    const mat = ctx.evalRangeMatrix(arg);
    if (!Array.isArray(mat)) {
      if (isErrorVal(mat)) return mat;
      out.push(mat);
      continue;
    }
    for (const row of mat) {
      for (const cell of row) {
        out.push(cell);
      }
    }
  }
  return out;
}

/**
 * Collects numeric values following Excel aggregate semantics:
 * - Inside ranges/arrays: only actual `number` cells are included (text/bool/empty ignored; errors propagate).
 * - Direct scalar arguments: numbers, numeric text, and booleans are coerced (errors propagate).
 */
function collectAggregateNumbers(args: AstNode[], ctx: EvalContext): number[] | FormulaValue {
  const nums: number[] = [];
  for (const arg of args) {
    if (arg.kind === 'missing') continue;
    if (arg.kind === 'range') {
      const mat = ctx.evalRangeMatrix(arg);
      if (!Array.isArray(mat)) {
        if (isErrorVal(mat)) return mat;
        continue;
      }
      for (const row of mat) {
        for (const cell of row) {
          if (isErrorVal(cell)) return cell;
          if (cell.type === 'number') nums.push(cell.value);
        }
      }
    } else {
      const val = ctx.evalNode(arg);
      if (isErrorVal(val)) return val;
      if (val.type === 'array') {
        for (const row of val.rows) {
          for (const cell of row) {
            if (isErrorVal(cell)) return cell;
            if (cell.type === 'number') nums.push(cell.value);
          }
        }
      } else if (val.type === 'number') {
        nums.push(val.value);
      } else if (val.type === 'boolean') {
        nums.push(val.value ? 1 : 0);
      } else if (val.type === 'text' && arg.kind !== 'cell') {
        const pn = parseNumericText(val.value);
        if (pn !== null) nums.push(pn);
        else return valErr('#VALUE!', `Cannot coerce '${val.value}' to number.`);
      }
    }
  }
  return nums;
}

function getMatrix(node: AstNode, ctx: EvalContext): FormulaValue[][] | FormulaValue {
  const res = ctx.evalRangeMatrix(node);
  if (Array.isArray(res)) return res;
  if (isErrorVal(res)) return res;
  if (res.type === 'array') return res.rows;
  return [[res]];
}

function getFlatMatrix(node: AstNode, ctx: EvalContext): FormulaValue[] | FormulaValue {
  const mat = getMatrix(node, ctx);
  if (!Array.isArray(mat)) return mat;
  const out: FormulaValue[] = [];
  for (const row of mat) {
    for (const c of row) out.push(c);
  }
  return out;
}

function requireArgs(args: AstNode[], min: number, max = Infinity): FormulaValue | null {
  if (args.length < min || args.length > max) {
    return valErr('#VALUE!', `Expected ${min}${max === Infinity ? '+' : max === min ? '' : `–${max}`} arguments, got ${args.length}.`);
  }
  return null;
}

// ---------------------------------------------------------------------------
// Date & Text Format Helpers
// ---------------------------------------------------------------------------

const MONTHS_FULL = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatExcelText(value: FormulaValue, pattern: string): string {
  const s = scalarize(value);
  if (s.type === 'text') return s.value;
  if (s.type !== 'number') return s.type === 'boolean' ? (s.value ? 'TRUE' : 'FALSE') : '';

  const num = s.value;
  // Detect date/time format tokens
  if (/[yYdDhHsS]|m{3,4}|mm/.test(pattern) && !/[#0%]/.test(pattern)) {
    const d = excelSerialToDate(num);
    const yyyy = String(d.getUTCFullYear()).padStart(4, '0');
    const yy = yyyy.slice(-2);
    const m = d.getUTCMonth();
    const mm = String(m + 1).padStart(2, '0');
    const dd = String(d.getUTCDate()).padStart(2, '0');
    const hh = String(d.getUTCHours()).padStart(2, '0');
    const min = String(d.getUTCMinutes()).padStart(2, '0');
    const ss = String(d.getUTCSeconds()).padStart(2, '0');

    // Token-replace carefully so month names don't get mangled
    const tokens = pattern.match(/YYYY|yyyy|YY|yy|MMMM|mmmm|MMM|mmm|MM|DD|dd|HH|hh|mm|ss|./g) ?? [pattern];
    return tokens
      .map((t) => {
        switch (t) {
          case 'YYYY':
          case 'yyyy':
            return yyyy;
          case 'YY':
          case 'yy':
            return yy;
          case 'MMMM':
          case 'mmmm':
            return MONTHS_FULL[m];
          case 'MMM':
          case 'mmm':
            return MONTHS_SHORT[m];
          case 'MM':
            return mm;
          case 'DD':
          case 'dd':
            return dd;
          case 'HH':
          case 'hh':
            return hh;
          case 'mm':
            return min;
          case 'ss':
            return ss;
          default:
            return t;
        }
      })
      .join('');
  }

  // Numeric pattern: currency, percent, thousands commas, decimals
  const isPercent = pattern.includes('%');
  const scaled = isPercent ? num * 100 : num;
  const currencyMatch = /^([$€£])/.exec(pattern.trim());
  const currencyPrefix = currencyMatch ? currencyMatch[1] : '';
  const hasComma = pattern.includes(',');
  const dotIdx = pattern.indexOf('.');
  let decimals = 0;
  if (dotIdx !== -1) {
    const decPart = pattern.slice(dotIdx + 1).replace(/[^0#]/g, '');
    decimals = decPart.length;
  }

  const neg = scaled < 0;
  const abs = Math.abs(scaled);
  const formatted = hasComma
    ? abs.toLocaleString('en-US', {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      })
    : abs.toFixed(decimals);

  return `${neg ? '-' : ''}${currencyPrefix}${formatted}${isPercent ? '%' : ''}`;
}

function parseDateArg(v: FormulaValue): number | FormulaValue {
  const s = scalarize(v);
  if (isErrorVal(s)) return s;
  if (s.type === 'number') return s.value;
  if (s.type === 'text') {
    const isoMatch = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s.value.trim());
    if (isoMatch) {
      return ymdToExcelSerial(
        Number(isoMatch[1]),
        Number(isoMatch[2]),
        Number(isoMatch[3]),
      );
    }
    const parsed = Date.parse(s.value);
    if (!Number.isNaN(parsed)) {
      return dateToExcelSerial(new Date(parsed));
    }
  }
  return valErr('#VALUE!', 'Invalid date value.');
}

// ---------------------------------------------------------------------------
// Function Dispatcher (110+ Functions!)
// ---------------------------------------------------------------------------

export function evaluateFunction(
  rawName: string,
  args: AstNode[],
  ctx: EvalContext,
): FormulaValue {
  const name = rawName.toUpperCase();

  switch (name) {
    // =========================================================================
    // MATH & STATS
    // =========================================================================
    case 'SUM': {
      const nums = collectAggregateNumbers(args, ctx);
      if (!Array.isArray(nums)) return nums;
      return valNum(nums.reduce((acc, n) => acc + n, 0));
    }

    case 'AVERAGE':
    case 'AVG': {
      const nums = collectAggregateNumbers(args, ctx);
      if (!Array.isArray(nums)) return nums;
      if (nums.length === 0) return valErr('#DIV/0!', 'AVERAGE has no numeric values.');
      return valNum(nums.reduce((a, b) => a + b, 0) / nums.length);
    }

    case 'MIN': {
      const nums = collectAggregateNumbers(args, ctx);
      if (!Array.isArray(nums)) return nums;
      if (nums.length === 0) return valNum(0);
      return valNum(Math.min(...nums));
    }

    case 'MAX': {
      const nums = collectAggregateNumbers(args, ctx);
      if (!Array.isArray(nums)) return nums;
      if (nums.length === 0) return valNum(0);
      return valNum(Math.max(...nums));
    }

    case 'COUNT': {
      let count = 0;
      for (const arg of args) {
        if (arg.kind === 'missing') continue;
        if (arg.kind === 'range') {
          const mat = ctx.evalRangeMatrix(arg);
          if (!Array.isArray(mat)) continue;
          for (const row of mat) {
            for (const c of row) {
              if (c.type === 'number') count++;
            }
          }
        } else {
          const v = ctx.evalNode(arg);
          if (v.type === 'number' || v.type === 'boolean') count++;
          else if (v.type === 'text' && parseNumericText(v.value) !== null) count++;
          else if (v.type === 'array') {
            for (const r of v.rows) for (const c of r) if (c.type === 'number') count++;
          }
        }
      }
      return valNum(count);
    }

    case 'COUNTA': {
      const flat = collectFlatValues(args, ctx);
      if (!Array.isArray(flat)) return flat;
      let count = 0;
      for (const c of flat) {
        if (c.type !== 'empty') count++;
      }
      return valNum(count);
    }

    case 'COUNTBLANK': {
      const err = requireArgs(args, 1, 1);
      if (err) return err;
      const flat = getFlatMatrix(args[0], ctx);
      if (!Array.isArray(flat)) return flat;
      let count = 0;
      for (const c of flat) {
        if (c.type === 'empty' || (c.type === 'text' && c.value === '')) count++;
      }
      return valNum(count);
    }

    case 'MEDIAN': {
      const nums = collectAggregateNumbers(args, ctx);
      if (!Array.isArray(nums)) return nums;
      if (nums.length === 0) return valErr('#NUM!', 'MEDIAN requires at least one numeric value.');
      nums.sort((a, b) => a - b);
      const mid = Math.floor(nums.length / 2);
      return valNum(nums.length % 2 === 1 ? nums[mid] : (nums[mid - 1] + nums[mid]) / 2);
    }

    case 'PRODUCT': {
      const nums = collectAggregateNumbers(args, ctx);
      if (!Array.isArray(nums)) return nums;
      if (nums.length === 0) return valNum(0);
      return valNum(nums.reduce((acc, n) => acc * n, 1));
    }

    case 'ROUND': {
      const err = requireArgs(args, 1, 2);
      if (err) return err;
      const n = toNumber(ctx.evalNode(args[0]));
      if (typeof n !== 'number') return n;
      const digits = args[1] && args[1].kind !== 'missing' ? toNumber(ctx.evalNode(args[1])) : 0;
      if (typeof digits !== 'number') return digits;
      const factor = Math.pow(10, Math.trunc(digits));
      return valNum(Math.round((n + Number.EPSILON) * factor) / factor);
    }

    case 'ROUNDUP': {
      const err = requireArgs(args, 1, 2);
      if (err) return err;
      const n = toNumber(ctx.evalNode(args[0]));
      if (typeof n !== 'number') return n;
      const digits = args[1] && args[1].kind !== 'missing' ? toNumber(ctx.evalNode(args[1])) : 0;
      if (typeof digits !== 'number') return digits;
      const factor = Math.pow(10, Math.trunc(digits));
      const res = (n >= 0 ? Math.ceil(n * factor - 1e-12) : Math.floor(n * factor + 1e-12)) / factor;
      return valNum(res);
    }

    case 'ROUNDDOWN': {
      const err = requireArgs(args, 1, 2);
      if (err) return err;
      const n = toNumber(ctx.evalNode(args[0]));
      if (typeof n !== 'number') return n;
      const digits = args[1] && args[1].kind !== 'missing' ? toNumber(ctx.evalNode(args[1])) : 0;
      if (typeof digits !== 'number') return digits;
      const factor = Math.pow(10, Math.trunc(digits));
      return valNum(Math.trunc(n * factor) / factor);
    }

    case 'ABS': {
      const err = requireArgs(args, 1, 1);
      if (err) return err;
      const n = toNumber(ctx.evalNode(args[0]));
      if (typeof n !== 'number') return n;
      return valNum(Math.abs(n));
    }

    case 'SQRT': {
      const err = requireArgs(args, 1, 1);
      if (err) return err;
      const n = toNumber(ctx.evalNode(args[0]));
      if (typeof n !== 'number') return n;
      if (n < 0) return valErr('#NUM!', 'SQRT requires a non-negative number.');
      return valNum(Math.sqrt(n));
    }

    case 'POWER': {
      const err = requireArgs(args, 2, 2);
      if (err) return err;
      const a = toNumber(ctx.evalNode(args[0]));
      if (typeof a !== 'number') return a;
      const b = toNumber(ctx.evalNode(args[1]));
      if (typeof b !== 'number') return b;
      return valNum(Math.pow(a, b));
    }

    case 'MOD': {
      const err = requireArgs(args, 2, 2);
      if (err) return err;
      const a = toNumber(ctx.evalNode(args[0]));
      if (typeof a !== 'number') return a;
      const b = toNumber(ctx.evalNode(args[1]));
      if (typeof b !== 'number') return b;
      if (b === 0) return valErr('#DIV/0!');
      // Excel MOD keeps sign of divisor
      return valNum(a - b * Math.floor(a / b));
    }

    case 'FLOOR': {
      const err = requireArgs(args, 1, 2);
      if (err) return err;
      const n = toNumber(ctx.evalNode(args[0]));
      if (typeof n !== 'number') return n;
      const sig = args[1] && args[1].kind !== 'missing' ? toNumber(ctx.evalNode(args[1])) : 1;
      if (typeof sig !== 'number') return sig;
      if (sig === 0) return valNum(0);
      if (n > 0 && sig < 0) return valErr('#NUM!');
      return valNum(Math.floor(n / sig) * sig);
    }

    case 'CEILING': {
      const err = requireArgs(args, 1, 2);
      if (err) return err;
      const n = toNumber(ctx.evalNode(args[0]));
      if (typeof n !== 'number') return n;
      const sig = args[1] && args[1].kind !== 'missing' ? toNumber(ctx.evalNode(args[1])) : 1;
      if (typeof sig !== 'number') return sig;
      if (sig === 0) return valNum(0);
      if (n > 0 && sig < 0) return valErr('#NUM!');
      return valNum(Math.ceil(n / sig) * sig);
    }

    case 'INT': {
      const err = requireArgs(args, 1, 1);
      if (err) return err;
      const n = toNumber(ctx.evalNode(args[0]));
      if (typeof n !== 'number') return n;
      return valNum(Math.floor(n));
    }

    case 'RAND': {
      const err = requireArgs(args, 0, 0);
      if (err) return err;
      return valNum(ctx.nextRandom());
    }

    case 'RANDBETWEEN': {
      const err = requireArgs(args, 2, 2);
      if (err) return err;
      const lo = toNumber(ctx.evalNode(args[0]));
      if (typeof lo !== 'number') return lo;
      const hi = toNumber(ctx.evalNode(args[1]));
      if (typeof hi !== 'number') return hi;
      const minInt = Math.ceil(lo);
      const maxInt = Math.floor(hi);
      if (minInt > maxInt) return valErr('#NUM!', 'Lower bound exceeds upper bound.');
      return valNum(minInt + Math.floor(ctx.nextRandom() * (maxInt - minInt + 1)));
    }

    case 'PI': {
      const err = requireArgs(args, 0, 0);
      if (err) return err;
      return valNum(Math.PI);
    }

    case 'SUMIF': {
      const err = requireArgs(args, 2, 3);
      if (err) return err;
      const critRange = getFlatMatrix(args[0], ctx);
      if (!Array.isArray(critRange)) return critRange;
      const critVal = ctx.evalNode(args[1]);
      if (isErrorVal(critVal)) return critVal;
      const sumRange =
        args[2] && args[2].kind !== 'missing' ? getFlatMatrix(args[2], ctx) : critRange;
      if (!Array.isArray(sumRange)) return sumRange;

      let total = 0;
      const len = Math.min(critRange.length, sumRange.length);
      for (let i = 0; i < len; i++) {
        if (matchesCriteria(critRange[i], critVal)) {
          const sv = sumRange[i];
          if (sv.type === 'number') total += sv.value;
        }
      }
      return valNum(total);
    }

    case 'COUNTIF': {
      const err = requireArgs(args, 2, 2);
      if (err) return err;
      const critRange = getFlatMatrix(args[0], ctx);
      if (!Array.isArray(critRange)) return critRange;
      const critVal = ctx.evalNode(args[1]);
      if (isErrorVal(critVal)) return critVal;
      let count = 0;
      for (const c of critRange) {
        if (matchesCriteria(c, critVal)) count++;
      }
      return valNum(count);
    }

    case 'AVERAGEIF': {
      const err = requireArgs(args, 2, 3);
      if (err) return err;
      const critRange = getFlatMatrix(args[0], ctx);
      if (!Array.isArray(critRange)) return critRange;
      const critVal = ctx.evalNode(args[1]);
      if (isErrorVal(critVal)) return critVal;
      const avgRange =
        args[2] && args[2].kind !== 'missing' ? getFlatMatrix(args[2], ctx) : critRange;
      if (!Array.isArray(avgRange)) return avgRange;

      let sum = 0;
      let count = 0;
      const len = Math.min(critRange.length, avgRange.length);
      for (let i = 0; i < len; i++) {
        if (matchesCriteria(critRange[i], critVal)) {
          const av = avgRange[i];
          if (av.type === 'number') {
            sum += av.value;
            count++;
          }
        }
      }
      if (count === 0) return valErr('#DIV/0!', 'No cells matched AVERAGEIF criteria.');
      return valNum(sum / count);
    }

    case 'SUMIFS': {
      if (args.length < 3 || args.length % 2 === 0) {
        return valErr('#VALUE!', 'SUMIFS requires sum_range followed by criteria_range, criteria pairs.');
      }
      const sumRange = getFlatMatrix(args[0], ctx);
      if (!Array.isArray(sumRange)) return sumRange;
      const pairs: { range: FormulaValue[]; crit: FormulaValue }[] = [];
      for (let i = 1; i < args.length; i += 2) {
        const r = getFlatMatrix(args[i], ctx);
        if (!Array.isArray(r)) return r;
        if (r.length !== sumRange.length) return valErr('#VALUE!', 'SUMIFS range dimensions mismatch.');
        const c = ctx.evalNode(args[i + 1]);
        if (isErrorVal(c)) return c;
        pairs.push({ range: r, crit: c });
      }
      let total = 0;
      for (let idx = 0; idx < sumRange.length; idx++) {
        let ok = true;
        for (const p of pairs) {
          if (!matchesCriteria(p.range[idx], p.crit)) {
            ok = false;
            break;
          }
        }
        if (ok && sumRange[idx].type === 'number') {
          total += (sumRange[idx] as Extract<FormulaValue, { type: 'number' }>).value;
        }
      }
      return valNum(total);
    }

    case 'COUNTIFS': {
      if (args.length < 2 || args.length % 2 !== 0) {
        return valErr('#VALUE!', 'COUNTIFS requires criteria_range, criteria pairs.');
      }
      const pairs: { range: FormulaValue[]; crit: FormulaValue }[] = [];
      let expectedLen = -1;
      for (let i = 0; i < args.length; i += 2) {
        const r = getFlatMatrix(args[i], ctx);
        if (!Array.isArray(r)) return r;
        if (expectedLen === -1) expectedLen = r.length;
        else if (r.length !== expectedLen) return valErr('#VALUE!', 'COUNTIFS range dimensions mismatch.');
        const c = ctx.evalNode(args[i + 1]);
        if (isErrorVal(c)) return c;
        pairs.push({ range: r, crit: c });
      }
      let count = 0;
      for (let idx = 0; idx < expectedLen; idx++) {
        if (pairs.every((p) => matchesCriteria(p.range[idx], p.crit))) {
          count++;
        }
      }
      return valNum(count);
    }

    case 'SUMPRODUCT': {
      const err = requireArgs(args, 1);
      if (err) return err;
      const mats: FormulaValue[][] = [];
      let len = -1;
      for (const arg of args) {
        const flat = getFlatMatrix(arg, ctx);
        if (!Array.isArray(flat)) return flat;
        if (len === -1) len = flat.length;
        else if (flat.length !== len) return valErr('#VALUE!', 'SUMPRODUCT arrays must have equal size.');
        mats.push(flat);
      }
      let sum = 0;
      for (let i = 0; i < len; i++) {
        let prod = 1;
        for (const arr of mats) {
          const v = arr[i];
          if (isErrorVal(v)) return v;
          if (v.type === 'number') prod *= v.value;
          else if (v.type === 'boolean') prod *= v.value ? 1 : 0;
          else prod *= 0;
        }
        sum += prod;
      }
      return valNum(sum);
    }

    case 'STDEV':
    case 'STDEV.S':
    case 'VAR':
    case 'VAR.S': {
      const nums = collectAggregateNumbers(args, ctx);
      if (!Array.isArray(nums)) return nums;
      if (nums.length < 2) return valErr('#DIV/0!', `${name} requires at least 2 numeric values.`);
      const mean = nums.reduce((a, b) => a + b, 0) / nums.length;
      const variance = nums.reduce((acc, x) => acc + (x - mean) ** 2, 0) / (nums.length - 1);
      return valNum(name.startsWith('STDEV') ? Math.sqrt(variance) : variance);
    }

    case 'STDEV.P':
    case 'STDEVP':
    case 'VAR.P':
    case 'VARP': {
      const nums = collectAggregateNumbers(args, ctx);
      if (!Array.isArray(nums)) return nums;
      if (nums.length < 1) return valErr('#DIV/0!', `${name} requires at least 1 numeric value.`);
      const mean = nums.reduce((a, b) => a + b, 0) / nums.length;
      const variance = nums.reduce((acc, x) => acc + (x - mean) ** 2, 0) / nums.length;
      return valNum(name.startsWith('STDEV') ? Math.sqrt(variance) : variance);
    }

    case 'PERCENTILE':
    case 'PERCENTILE.INC': {
      const err = requireArgs(args, 2, 2);
      if (err) return err;
      const nums = collectAggregateNumbers([args[0]], ctx);
      if (!Array.isArray(nums)) return nums;
      if (nums.length === 0) return valErr('#NUM!', 'PERCENTILE array is empty.');
      const k = toNumber(ctx.evalNode(args[1]));
      if (typeof k !== 'number') return k;
      if (k < 0 || k > 1) return valErr('#NUM!', 'Percentile k must be between 0 and 1.');
      nums.sort((a, b) => a - b);
      const pos = k * (nums.length - 1);
      const lo = Math.floor(pos);
      const hi = Math.ceil(pos);
      const frac = pos - lo;
      return valNum(nums[lo] + frac * (nums[hi] - nums[lo]));
    }

    case 'RANK':
    case 'RANK.EQ': {
      const err = requireArgs(args, 2, 3);
      if (err) return err;
      const target = toNumber(ctx.evalNode(args[0]));
      if (typeof target !== 'number') return target;
      const nums = collectAggregateNumbers([args[1]], ctx);
      if (!Array.isArray(nums)) return nums;
      const order = args[2] && args[2].kind !== 'missing' ? toNumber(ctx.evalNode(args[2])) : 0;
      if (typeof order !== 'number') return order;
      const ascending = order !== 0;
      const sorted = [...nums].sort((a, b) => (ascending ? a - b : b - a));
      const idx = sorted.findIndex((x) => compareNums(x, target) === 0);
      if (idx === -1) return valErr('#N/A', 'Value not found in RANK range.');
      return valNum(idx + 1);
    }

    case 'LOG': {
      const err = requireArgs(args, 1, 2);
      if (err) return err;
      const n = toNumber(ctx.evalNode(args[0]));
      if (typeof n !== 'number') return n;
      const base = args[1] && args[1].kind !== 'missing' ? toNumber(ctx.evalNode(args[1])) : 10;
      if (typeof base !== 'number') return base;
      if (n <= 0 || base <= 0 || base === 1) return valErr('#NUM!');
      return valNum(Math.log(n) / Math.log(base));
    }

    case 'LOG10': {
      const err = requireArgs(args, 1, 1);
      if (err) return err;
      const n = toNumber(ctx.evalNode(args[0]));
      if (typeof n !== 'number') return n;
      if (n <= 0) return valErr('#NUM!');
      return valNum(Math.log10(n));
    }

    case 'LN': {
      const err = requireArgs(args, 1, 1);
      if (err) return err;
      const n = toNumber(ctx.evalNode(args[0]));
      if (typeof n !== 'number') return n;
      if (n <= 0) return valErr('#NUM!');
      return valNum(Math.log(n));
    }

    case 'EXP': {
      const err = requireArgs(args, 1, 1);
      if (err) return err;
      const n = toNumber(ctx.evalNode(args[0]));
      if (typeof n !== 'number') return n;
      return valNum(Math.exp(n));
    }

    case 'SIGN': {
      const err = requireArgs(args, 1, 1);
      if (err) return err;
      const n = toNumber(ctx.evalNode(args[0]));
      if (typeof n !== 'number') return n;
      return valNum(Math.sign(n));
    }

    // =========================================================================
    // LOGIC (Lazy branches where required)
    // =========================================================================
    case 'IF': {
      const err = requireArgs(args, 2, 3);
      if (err) return err;
      const cond = toBoolean(ctx.evalNode(args[0]));
      if (typeof cond !== 'boolean') return cond;
      if (cond) {
        return args[1].kind === 'missing' ? valNum(0) : ctx.evalNode(args[1]);
      }
      if (!args[2] || args[2].kind === 'missing') return valBool(false);
      return ctx.evalNode(args[2]);
    }

    case 'IFS': {
      if (args.length < 2 || args.length % 2 !== 0) {
        return valErr('#VALUE!', 'IFS requires condition, value pairs.');
      }
      for (let i = 0; i < args.length; i += 2) {
        const cond = toBoolean(ctx.evalNode(args[i]));
        if (typeof cond !== 'boolean') return cond;
        if (cond) return ctx.evalNode(args[i + 1]);
      }
      return valErr('#N/A', 'No condition in IFS evaluated to TRUE.');
    }

    case 'AND': {
      const err = requireArgs(args, 1);
      if (err) return err;
      const flat = collectFlatValues(args, ctx);
      if (!Array.isArray(flat)) return flat;
      let sawBool = false;
      for (const c of flat) {
        if (isErrorVal(c)) return c;
        if (c.type === 'empty') continue;
        if (c.type === 'boolean') {
          sawBool = true;
          if (!c.value) return valBool(false);
        } else if (c.type === 'number') {
          sawBool = true;
          if (c.value === 0) return valBool(false);
        }
      }
      return sawBool ? valBool(true) : valErr('#VALUE!');
    }

    case 'OR': {
      const err = requireArgs(args, 1);
      if (err) return err;
      const flat = collectFlatValues(args, ctx);
      if (!Array.isArray(flat)) return flat;
      let sawBool = false;
      for (const c of flat) {
        if (isErrorVal(c)) return c;
        if (c.type === 'empty') continue;
        if (c.type === 'boolean') {
          sawBool = true;
          if (c.value) return valBool(true);
        } else if (c.type === 'number') {
          sawBool = true;
          if (c.value !== 0) return valBool(true);
        }
      }
      return sawBool ? valBool(false) : valErr('#VALUE!');
    }

    case 'NOT': {
      const err = requireArgs(args, 1, 1);
      if (err) return err;
      const b = toBoolean(ctx.evalNode(args[0]));
      if (typeof b !== 'boolean') return b;
      return valBool(!b);
    }

    case 'XOR': {
      const err = requireArgs(args, 1);
      if (err) return err;
      const flat = collectFlatValues(args, ctx);
      if (!Array.isArray(flat)) return flat;
      let trueCount = 0;
      let sawBool = false;
      for (const c of flat) {
        if (isErrorVal(c)) return c;
        if (c.type === 'empty') continue;
        if (c.type === 'boolean') {
          sawBool = true;
          if (c.value) trueCount++;
        } else if (c.type === 'number') {
          sawBool = true;
          if (c.value !== 0) trueCount++;
        }
      }
      return sawBool ? valBool(trueCount % 2 === 1) : valErr('#VALUE!');
    }

    case 'IFERROR': {
      const err = requireArgs(args, 2, 2);
      if (err) return err;
      const v = ctx.evalNode(args[0]);
      return isErrorVal(v) ? ctx.evalNode(args[1]) : v;
    }

    case 'IFNA': {
      const err = requireArgs(args, 2, 2);
      if (err) return err;
      const v = ctx.evalNode(args[0]);
      return isErrorVal(v) && v.code === '#N/A' ? ctx.evalNode(args[1]) : v;
    }

    case 'ISBLANK': {
      const err = requireArgs(args, 1, 1);
      if (err) return err;
      const v = scalarize(ctx.evalNode(args[0]));
      return valBool(v.type === 'empty');
    }

    case 'ISNUMBER': {
      const err = requireArgs(args, 1, 1);
      if (err) return err;
      const v = scalarize(ctx.evalNode(args[0]));
      return valBool(v.type === 'number');
    }

    case 'ISTEXT': {
      const err = requireArgs(args, 1, 1);
      if (err) return err;
      const v = scalarize(ctx.evalNode(args[0]));
      return valBool(v.type === 'text');
    }

    case 'ISERROR': {
      const err = requireArgs(args, 1, 1);
      if (err) return err;
      const v = scalarize(ctx.evalNode(args[0]));
      return valBool(isErrorVal(v));
    }

    case 'ISLOGICAL': {
      const err = requireArgs(args, 1, 1);
      if (err) return err;
      const v = scalarize(ctx.evalNode(args[0]));
      return valBool(v.type === 'boolean');
    }

    case 'SWITCH': {
      const err = requireArgs(args, 3);
      if (err) return err;
      const expr = ctx.evalNode(args[0]);
      if (isErrorVal(expr)) return expr;
      let i = 1;
      while (i + 1 < args.length) {
        const candidate = ctx.evalNode(args[i]);
        const cmp = compareValues(expr, candidate);
        if (cmp === 0) return ctx.evalNode(args[i + 1]);
        i += 2;
      }
      if (i < args.length) {
        return ctx.evalNode(args[i]); // default value
      }
      return valErr('#N/A', 'No matching SWITCH branch.');
    }

    case 'TRUE':
      return valBool(true);
    case 'FALSE':
      return valBool(false);

    // =========================================================================
    // LOOKUP
    // =========================================================================
    case 'VLOOKUP': {
      const err = requireArgs(args, 3, 4);
      if (err) return err;
      const needle = scalarize(ctx.evalNode(args[0]));
      if (isErrorVal(needle)) return needle;
      const table = getMatrix(args[1], ctx);
      if (!Array.isArray(table)) return table;
      const colIdxNum = toNumber(ctx.evalNode(args[2]));
      if (typeof colIdxNum !== 'number') return colIdxNum;
      const colIdx = Math.trunc(colIdxNum);
      if (colIdx < 1) return valErr('#VALUE!');
      if (table.length === 0 || colIdx > table[0].length) return valErr('#REF!');
      const approx =
        args[3] && args[3].kind !== 'missing' ? toBoolean(ctx.evalNode(args[3])) : true;
      if (typeof approx !== 'boolean') return approx;

      if (!approx) {
        const useWild = needle.type === 'text' && hasWildcard(needle.value);
        const re = useWild ? wildcardToRegExp(needle.value) : null;
        for (const row of table) {
          const cell = row[0] ?? valEmpty();
          if (re) {
            if (cell.type === 'text' && re.test(cell.value)) return row[colIdx - 1] ?? valEmpty();
          } else if (compareValues(cell, needle) === 0) {
            return row[colIdx - 1] ?? valEmpty();
          }
        }
        return valErr('#N/A');
      }

      // Approximate match (assumes sorted ascending)
      let bestRow = -1;
      for (let r = 0; r < table.length; r++) {
        const cell = table[r][0] ?? valEmpty();
        if (cell.type !== needle.type) continue;
        const cmp = compareValues(cell, needle);
        if (typeof cmp === 'number' && cmp <= 0) bestRow = r;
        else if (typeof cmp === 'number' && cmp > 0) break;
      }
      if (bestRow === -1) return valErr('#N/A');
      return table[bestRow][colIdx - 1] ?? valEmpty();
    }

    case 'HLOOKUP': {
      const err = requireArgs(args, 3, 4);
      if (err) return err;
      const needle = scalarize(ctx.evalNode(args[0]));
      if (isErrorVal(needle)) return needle;
      const table = getMatrix(args[1], ctx);
      if (!Array.isArray(table)) return table;
      const rowIdxNum = toNumber(ctx.evalNode(args[2]));
      if (typeof rowIdxNum !== 'number') return rowIdxNum;
      const rowIdx = Math.trunc(rowIdxNum);
      if (rowIdx < 1) return valErr('#VALUE!');
      if (rowIdx > table.length || table[0].length === 0) return valErr('#REF!');
      const approx =
        args[3] && args[3].kind !== 'missing' ? toBoolean(ctx.evalNode(args[3])) : true;
      if (typeof approx !== 'boolean') return approx;

      const header = table[0];
      if (!approx) {
        const useWild = needle.type === 'text' && hasWildcard(needle.value);
        const re = useWild ? wildcardToRegExp(needle.value) : null;
        for (let c = 0; c < header.length; c++) {
          const cell = header[c] ?? valEmpty();
          if (re) {
            if (cell.type === 'text' && re.test(cell.value)) return table[rowIdx - 1][c] ?? valEmpty();
          } else if (compareValues(cell, needle) === 0) {
            return table[rowIdx - 1][c] ?? valEmpty();
          }
        }
        return valErr('#N/A');
      }

      let bestCol = -1;
      for (let c = 0; c < header.length; c++) {
        const cell = header[c] ?? valEmpty();
        if (cell.type !== needle.type) continue;
        const cmp = compareValues(cell, needle);
        if (typeof cmp === 'number' && cmp <= 0) bestCol = c;
        else if (typeof cmp === 'number' && cmp > 0) break;
      }
      if (bestCol === -1) return valErr('#N/A');
      return table[rowIdx - 1][bestCol] ?? valEmpty();
    }

    case 'XLOOKUP': {
      const err = requireArgs(args, 3, 6);
      if (err) return err;
      const needle = scalarize(ctx.evalNode(args[0]));
      if (isErrorVal(needle)) return needle;
      const lookupMat = getMatrix(args[1], ctx);
      if (!Array.isArray(lookupMat)) return lookupMat;
      const returnMat = getMatrix(args[2], ctx);
      if (!Array.isArray(returnMat)) return returnMat;

      const isHorizontal = lookupMat.length === 1 && lookupMat[0].length > 1;
      const lookupArr = isHorizontal ? lookupMat[0] : lookupMat.map((r) => r[0] ?? valEmpty());
      const returnLen = isHorizontal ? (returnMat[0]?.length ?? 0) : returnMat.length;
      if (lookupArr.length !== returnLen) {
        return valErr('#VALUE!', 'XLOOKUP lookup_array and return_array lengths must match.');
      }

      const matchModeNum =
        args[4] && args[4].kind !== 'missing' ? toNumber(ctx.evalNode(args[4])) : 0;
      if (typeof matchModeNum !== 'number') return matchModeNum;
      const matchMode = Math.trunc(matchModeNum);

      const searchModeNum =
        args[5] && args[5].kind !== 'missing' ? toNumber(ctx.evalNode(args[5])) : 1;
      if (typeof searchModeNum !== 'number') return searchModeNum;
      const reverse = searchModeNum < 0;

      const indices = Array.from({ length: lookupArr.length }, (_, idx) => idx);
      if (reverse) indices.reverse();

      let foundIdx = -1;
      if (matchMode === 0) {
        for (const idx of indices) {
          if (compareValues(lookupArr[idx], needle) === 0) {
            foundIdx = idx;
            break;
          }
        }
      } else if (matchMode === 2) {
        const pattern = needle.type === 'text' ? needle.value : String(toText(needle));
        const re = wildcardToRegExp(pattern);
        for (const idx of indices) {
          const item = lookupArr[idx];
          if (item.type === 'text' && re.test(item.value)) {
            foundIdx = idx;
            break;
          }
        }
      } else if (matchMode === -1 || matchMode === 1) {
        let bestIdx = -1;
        let bestVal: FormulaValue | null = null;
        for (const idx of indices) {
          const item = lookupArr[idx];
          const cmp = compareValues(item, needle);
          if (typeof cmp !== 'number') continue;
          if (cmp === 0) {
            bestIdx = idx;
            break;
          }
          if (matchMode === -1 && cmp < 0) {
            const cmpBest = bestVal === null ? 1 : compareValues(item, bestVal);
            if (bestVal === null || (typeof cmpBest === 'number' && cmpBest > 0)) {
              bestVal = item;
              bestIdx = idx;
            }
          } else if (matchMode === 1 && cmp > 0) {
            const cmpBest = bestVal === null ? -1 : compareValues(item, bestVal);
            if (bestVal === null || (typeof cmpBest === 'number' && cmpBest < 0)) {
              bestVal = item;
              bestIdx = idx;
            }
          }
        }
        foundIdx = bestIdx;
      } else {
        return valErr('#VALUE!', `Unsupported XLOOKUP match_mode ${matchMode}.`);
      }

      if (foundIdx === -1) {
        if (args[3] && args[3].kind !== 'missing') {
          return ctx.evalNode(args[3]);
        }
        return valErr('#N/A');
      }

      if (isHorizontal) {
        if (returnMat.length === 1) return returnMat[0][foundIdx] ?? valEmpty();
        return valArray(returnMat.map((r) => [r[foundIdx] ?? valEmpty()]));
      }
      const row = returnMat[foundIdx];
      return row.length === 1 ? (row[0] ?? valEmpty()) : valArray([row]);
    }

    case 'INDEX': {
      const err = requireArgs(args, 2, 3);
      if (err) return err;
      const mat = getMatrix(args[0], ctx);
      if (!Array.isArray(mat)) return mat;
      const rArg = args[1].kind === 'missing' ? 0 : toNumber(ctx.evalNode(args[1]));
      if (typeof rArg !== 'number') return rArg;
      const cArg =
        args[2] && args[2].kind !== 'missing' ? toNumber(ctx.evalNode(args[2])) : undefined;
      if (cArg !== undefined && typeof cArg !== 'number') return cArg;

      let rowNum = Math.trunc(rArg);
      let colNum = cArg !== undefined ? Math.trunc(cArg) : undefined;

      // 1D single-row vector shortcut: INDEX(A1:E1, 3) -> col 3
      if (colNum === undefined && mat.length === 1 && mat[0].length > 1) {
        colNum = rowNum;
        rowNum = 1;
      }
      const cIdx = colNum ?? 1;

      if (rowNum < 0 || cIdx < 0 || rowNum > mat.length || cIdx > (mat[0]?.length ?? 0)) {
        return valErr('#REF!');
      }
      if (rowNum === 0 && cIdx === 0) return valArray(mat);
      if (rowNum === 0) return valArray(mat.map((r) => [r[cIdx - 1] ?? valEmpty()]));
      if (cIdx === 0) return valArray([mat[rowNum - 1]]);
      return mat[rowNum - 1][cIdx - 1] ?? valEmpty();
    }

    case 'MATCH': {
      const err = requireArgs(args, 2, 3);
      if (err) return err;
      const needle = scalarize(ctx.evalNode(args[0]));
      if (isErrorVal(needle)) return needle;
      const arr = getFlatMatrix(args[1], ctx);
      if (!Array.isArray(arr)) return arr;
      const matchTypeNum =
        args[2] && args[2].kind !== 'missing' ? toNumber(ctx.evalNode(args[2])) : 1;
      if (typeof matchTypeNum !== 'number') return matchTypeNum;
      const matchType = Math.trunc(matchTypeNum);

      if (matchType === 0) {
        const useWild = needle.type === 'text' && hasWildcard(needle.value);
        const re = useWild ? wildcardToRegExp(needle.value) : null;
        for (let i = 0; i < arr.length; i++) {
          const item = arr[i];
          if (re) {
            if (item.type === 'text' && re.test(item.value)) return valNum(i + 1);
          } else if (compareValues(item, needle) === 0) {
            return valNum(i + 1);
          }
        }
        return valErr('#N/A');
      }

      if (matchType > 0) {
        // Ascending: largest value <= needle
        let best = -1;
        for (let i = 0; i < arr.length; i++) {
          const cmp = compareValues(arr[i], needle);
          if (typeof cmp === 'number' && cmp <= 0) best = i;
          else if (typeof cmp === 'number' && cmp > 0) break;
        }
        return best === -1 ? valErr('#N/A') : valNum(best + 1);
      }

      // matchType < 0: Descending, smallest value >= needle
      let best = -1;
      for (let i = 0; i < arr.length; i++) {
        const cmp = compareValues(arr[i], needle);
        if (typeof cmp === 'number' && cmp >= 0) best = i;
        else if (typeof cmp === 'number' && cmp < 0) break;
      }
      return best === -1 ? valErr('#N/A') : valNum(best + 1);
    }

    case 'CHOOSE': {
      const err = requireArgs(args, 2);
      if (err) return err;
      const idxNum = toNumber(ctx.evalNode(args[0]));
      if (typeof idxNum !== 'number') return idxNum;
      const idx = Math.trunc(idxNum);
      if (idx < 1 || idx >= args.length) return valErr('#VALUE!', 'CHOOSE index out of range.');
      return ctx.evalNode(args[idx]);
    }

    // =========================================================================
    // TEXT
    // =========================================================================
    case 'CONCAT':
    case 'CONCATENATE': {
      const flat = collectFlatValues(args, ctx);
      if (!Array.isArray(flat)) return flat;
      let out = '';
      for (const c of flat) {
        const t = toText(c);
        if (typeof t !== 'string') return t;
        out += t;
      }
      return valText(out);
    }

    case 'TEXTJOIN': {
      const err = requireArgs(args, 3);
      if (err) return err;
      const delim = toText(ctx.evalNode(args[0]));
      if (typeof delim !== 'string') return delim;
      const ignoreEmpty = toBoolean(ctx.evalNode(args[1]));
      if (typeof ignoreEmpty !== 'boolean') return ignoreEmpty;
      const flat = collectFlatValues(args.slice(2), ctx);
      if (!Array.isArray(flat)) return flat;
      const parts: string[] = [];
      for (const c of flat) {
        const t = toText(c);
        if (typeof t !== 'string') return t;
        if (ignoreEmpty && t === '') continue;
        parts.push(t);
      }
      return valText(parts.join(delim));
    }

    case 'LEN': {
      const err = requireArgs(args, 1, 1);
      if (err) return err;
      const t = toText(ctx.evalNode(args[0]));
      if (typeof t !== 'string') return t;
      return valNum(t.length);
    }

    case 'LEFT': {
      const err = requireArgs(args, 1, 2);
      if (err) return err;
      const t = toText(ctx.evalNode(args[0]));
      if (typeof t !== 'string') return t;
      const n = args[1] && args[1].kind !== 'missing' ? toNumber(ctx.evalNode(args[1])) : 1;
      if (typeof n !== 'number') return n;
      if (n < 0) return valErr('#VALUE!');
      return valText(t.slice(0, Math.trunc(n)));
    }

    case 'RIGHT': {
      const err = requireArgs(args, 1, 2);
      if (err) return err;
      const t = toText(ctx.evalNode(args[0]));
      if (typeof t !== 'string') return t;
      const n = args[1] && args[1].kind !== 'missing' ? toNumber(ctx.evalNode(args[1])) : 1;
      if (typeof n !== 'number') return n;
      if (n < 0) return valErr('#VALUE!');
      const count = Math.trunc(n);
      return valText(count === 0 ? '' : t.slice(-count));
    }

    case 'MID': {
      const err = requireArgs(args, 3, 3);
      if (err) return err;
      const t = toText(ctx.evalNode(args[0]));
      if (typeof t !== 'string') return t;
      const start = toNumber(ctx.evalNode(args[1]));
      if (typeof start !== 'number') return start;
      const len = toNumber(ctx.evalNode(args[2]));
      if (typeof len !== 'number') return len;
      if (start < 1 || len < 0) return valErr('#VALUE!');
      const s = Math.trunc(start) - 1;
      return valText(t.slice(s, s + Math.trunc(len)));
    }

    case 'UPPER': {
      const err = requireArgs(args, 1, 1);
      if (err) return err;
      const t = toText(ctx.evalNode(args[0]));
      if (typeof t !== 'string') return t;
      return valText(t.toUpperCase());
    }

    case 'LOWER': {
      const err = requireArgs(args, 1, 1);
      if (err) return err;
      const t = toText(ctx.evalNode(args[0]));
      if (typeof t !== 'string') return t;
      return valText(t.toLowerCase());
    }

    case 'PROPER': {
      const err = requireArgs(args, 1, 1);
      if (err) return err;
      const t = toText(ctx.evalNode(args[0]));
      if (typeof t !== 'string') return t;
      return valText(
        t.toLowerCase().replace(/(^|[^A-Za-z])([A-Za-z])/g, (_, sep: string, ch: string) => sep + ch.toUpperCase()),
      );
    }

    case 'TRIM': {
      const err = requireArgs(args, 1, 1);
      if (err) return err;
      const t = toText(ctx.evalNode(args[0]));
      if (typeof t !== 'string') return t;
      return valText(t.trim().replace(/\s+/g, ' '));
    }

    case 'SUBSTITUTE': {
      const err = requireArgs(args, 3, 4);
      if (err) return err;
      const text = toText(ctx.evalNode(args[0]));
      if (typeof text !== 'string') return text;
      const oldText = toText(ctx.evalNode(args[1]));
      if (typeof oldText !== 'string') return oldText;
      const newText = toText(ctx.evalNode(args[2]));
      if (typeof newText !== 'string') return newText;
      if (oldText === '') return valText(text);

      if (!args[3] || args[3].kind === 'missing') {
        return valText(text.split(oldText).join(newText));
      }
      const inst = toNumber(ctx.evalNode(args[3]));
      if (typeof inst !== 'number') return inst;
      const targetOcc = Math.trunc(inst);
      if (targetOcc < 1) return valErr('#VALUE!');
      let count = 0;
      let idx = 0;
      while ((idx = text.indexOf(oldText, idx)) !== -1) {
        count++;
        if (count === targetOcc) {
          return valText(text.slice(0, idx) + newText + text.slice(idx + oldText.length));
        }
        idx += oldText.length;
      }
      return valText(text);
    }

    case 'FIND': {
      const err = requireArgs(args, 2, 3);
      if (err) return err;
      const needle = toText(ctx.evalNode(args[0]));
      if (typeof needle !== 'string') return needle;
      const haystack = toText(ctx.evalNode(args[1]));
      if (typeof haystack !== 'string') return haystack;
      const start = args[2] && args[2].kind !== 'missing' ? toNumber(ctx.evalNode(args[2])) : 1;
      if (typeof start !== 'number') return start;
      const s = Math.trunc(start);
      if (s < 1 || s > haystack.length + 1) return valErr('#VALUE!');
      const idx = haystack.indexOf(needle, s - 1);
      return idx === -1 ? valErr('#VALUE!', 'Substring not found.') : valNum(idx + 1);
    }

    case 'SEARCH': {
      const err = requireArgs(args, 2, 3);
      if (err) return err;
      const needle = toText(ctx.evalNode(args[0]));
      if (typeof needle !== 'string') return needle;
      const haystack = toText(ctx.evalNode(args[1]));
      if (typeof haystack !== 'string') return haystack;
      const start = args[2] && args[2].kind !== 'missing' ? toNumber(ctx.evalNode(args[2])) : 1;
      if (typeof start !== 'number') return start;
      const s = Math.trunc(start);
      if (s < 1 || s > haystack.length + 1) return valErr('#VALUE!');
      const sub = haystack.slice(s - 1);
      if (hasWildcard(needle)) {
        const inner = wildcardToRegExp(needle).source.slice(1, -1);
        const m = new RegExp(inner, 'i').exec(sub);
        return m ? valNum(s + m.index) : valErr('#VALUE!');
      }
      const idx = sub.toLowerCase().indexOf(needle.toLowerCase());
      return idx === -1 ? valErr('#VALUE!') : valNum(s + idx);
    }

    case 'TEXT': {
      const err = requireArgs(args, 2, 2);
      if (err) return err;
      const val = ctx.evalNode(args[0]);
      if (isErrorVal(val)) return val;
      const fmt = toText(ctx.evalNode(args[1]));
      if (typeof fmt !== 'string') return fmt;
      return valText(formatExcelText(val, fmt));
    }

    case 'VALUE': {
      const err = requireArgs(args, 1, 1);
      if (err) return err;
      const n = toNumber(ctx.evalNode(args[0]));
      return typeof n === 'number' ? valNum(n) : n;
    }

    case 'REGEXMATCH': {
      const err = requireArgs(args, 2, 2);
      if (err) return err;
      const text = toText(ctx.evalNode(args[0]));
      if (typeof text !== 'string') return text;
      const pat = toText(ctx.evalNode(args[1]));
      if (typeof pat !== 'string') return pat;
      try {
        return valBool(new RegExp(pat).test(text));
      } catch {
        return valErr('#VALUE!', `Invalid regular expression '${pat}'.`);
      }
    }

    // =========================================================================
    // DATE & TIME
    // =========================================================================
    case 'TODAY': {
      const err = requireArgs(args, 0, 0);
      if (err) return err;
      const now = ctx.now();
      return valNum(ymdToExcelSerial(now.getFullYear(), now.getMonth() + 1, now.getDate()));
    }

    case 'NOW': {
      const err = requireArgs(args, 0, 0);
      if (err) return err;
      return valNum(dateToExcelSerial(ctx.now()));
    }

    case 'DATE': {
      const err = requireArgs(args, 3, 3);
      if (err) return err;
      const y = toNumber(ctx.evalNode(args[0]));
      if (typeof y !== 'number') return y;
      const m = toNumber(ctx.evalNode(args[1]));
      if (typeof m !== 'number') return m;
      const d = toNumber(ctx.evalNode(args[2]));
      if (typeof d !== 'number') return d;
      const year = y >= 0 && y < 1900 ? Math.trunc(y) + 1900 : Math.trunc(y);
      return valNum(ymdToExcelSerial(year, Math.trunc(m), Math.trunc(d)));
    }

    case 'YEAR': {
      const err = requireArgs(args, 1, 1);
      if (err) return err;
      const serial = parseDateArg(ctx.evalNode(args[0]));
      if (typeof serial !== 'number') return serial;
      return valNum(excelSerialToDate(serial).getUTCFullYear());
    }

    case 'MONTH': {
      const err = requireArgs(args, 1, 1);
      if (err) return err;
      const serial = parseDateArg(ctx.evalNode(args[0]));
      if (typeof serial !== 'number') return serial;
      return valNum(excelSerialToDate(serial).getUTCMonth() + 1);
    }

    case 'DAY': {
      const err = requireArgs(args, 1, 1);
      if (err) return err;
      const serial = parseDateArg(ctx.evalNode(args[0]));
      if (typeof serial !== 'number') return serial;
      return valNum(excelSerialToDate(serial).getUTCDate());
    }

    case 'DATEDIF': {
      const err = requireArgs(args, 3, 3);
      if (err) return err;
      const startSerial = parseDateArg(ctx.evalNode(args[0]));
      if (typeof startSerial !== 'number') return startSerial;
      const endSerial = parseDateArg(ctx.evalNode(args[1]));
      if (typeof endSerial !== 'number') return endSerial;
      const unitRaw = toText(ctx.evalNode(args[2]));
      if (typeof unitRaw !== 'string') return unitRaw;
      const sInt = Math.floor(startSerial);
      const eInt = Math.floor(endSerial);
      if (sInt > eInt) return valErr('#NUM!', 'Start date is after end date.');

      const d1 = excelSerialToDate(sInt);
      const d2 = excelSerialToDate(eInt);
      const y1 = d1.getUTCFullYear();
      const m1 = d1.getUTCMonth();
      const day1 = d1.getUTCDate();
      const y2 = d2.getUTCFullYear();
      const m2 = d2.getUTCMonth();
      const day2 = d2.getUTCDate();

      switch (unitRaw.trim().toUpperCase()) {
        case 'D':
          return valNum(eInt - sInt);
        case 'Y': {
          let years = y2 - y1;
          if (m2 < m1 || (m2 === m1 && day2 < day1)) years--;
          return valNum(Math.max(0, years));
        }
        case 'M': {
          let months = (y2 - y1) * 12 + (m2 - m1);
          if (day2 < day1) months--;
          return valNum(Math.max(0, months));
        }
        case 'YM': {
          let months = (y2 - y1) * 12 + (m2 - m1);
          if (day2 < day1) months--;
          return valNum(Math.max(0, months) % 12);
        }
        case 'MD': {
          if (day2 >= day1) return valNum(day2 - day1);
          const prevMonthDays = new Date(Date.UTC(y2, m2, 0)).getUTCDate();
          return valNum(prevMonthDays - day1 + day2);
        }
        case 'YD': {
          let adjusted = ymdToExcelSerial(y2, m1 + 1, day1);
          if (adjusted > eInt) {
            adjusted = ymdToExcelSerial(y2 - 1, m1 + 1, day1);
          }
          return valNum(eInt - adjusted);
        }
        default:
          return valErr('#NUM!', `Invalid DATEDIF unit '${unitRaw}'.`);
      }
    }

    case 'NETWORKDAYS': {
      const err = requireArgs(args, 2, 3);
      if (err) return err;
      const startSerial = parseDateArg(ctx.evalNode(args[0]));
      if (typeof startSerial !== 'number') return startSerial;
      const endSerial = parseDateArg(ctx.evalNode(args[1]));
      if (typeof endSerial !== 'number') return endSerial;

      const holidays = new Set<number>();
      if (args[2] && args[2].kind !== 'missing') {
        const flat = getFlatMatrix(args[2], ctx);
        if (!Array.isArray(flat)) return flat;
        for (const h of flat) {
          if (h.type === 'empty') continue;
          const hs = parseDateArg(h);
          if (typeof hs !== 'number') return hs;
          holidays.add(Math.floor(hs));
        }
      }

      const s = Math.floor(startSerial);
      const e = Math.floor(endSerial);
      const step = s <= e ? 1 : -1;
      let count = 0;
      for (let d = s; step > 0 ? d <= e : d >= e; d += step) {
        const dow = excelSerialToDate(d).getUTCDay();
        if (dow !== 0 && dow !== 6 && !holidays.has(d)) {
          count += step;
        }
      }
      return valNum(count);
    }

    // =========================================================================
    // FINANCIAL
    // =========================================================================
    case 'PMT': {
      const err = requireArgs(args, 3, 5);
      if (err) return err;
      const rate = toNumber(ctx.evalNode(args[0]));
      if (typeof rate !== 'number') return rate;
      const nper = toNumber(ctx.evalNode(args[1]));
      if (typeof nper !== 'number') return nper;
      const pv = toNumber(ctx.evalNode(args[2]));
      if (typeof pv !== 'number') return pv;
      const fv = args[3] && args[3].kind !== 'missing' ? toNumber(ctx.evalNode(args[3])) : 0;
      if (typeof fv !== 'number') return fv;
      const type = args[4] && args[4].kind !== 'missing' ? toNumber(ctx.evalNode(args[4])) : 0;
      if (typeof type !== 'number') return type;

      if (nper === 0) return valErr('#NUM!');
      if (Math.abs(rate) < 1e-12) return valNum(-(pv + fv) / nper);
      const pvif = Math.pow(1 + rate, nper);
      let pmt = (rate * (pv * pvif + fv)) / (pvif - 1);
      if (type !== 0) pmt /= 1 + rate;
      return valNum(-pmt);
    }

    case 'FV': {
      const err = requireArgs(args, 3, 5);
      if (err) return err;
      const rate = toNumber(ctx.evalNode(args[0]));
      if (typeof rate !== 'number') return rate;
      const nper = toNumber(ctx.evalNode(args[1]));
      if (typeof nper !== 'number') return nper;
      const pmt = toNumber(ctx.evalNode(args[2]));
      if (typeof pmt !== 'number') return pmt;
      const pv = args[3] && args[3].kind !== 'missing' ? toNumber(ctx.evalNode(args[3])) : 0;
      if (typeof pv !== 'number') return pv;
      const type = args[4] && args[4].kind !== 'missing' ? toNumber(ctx.evalNode(args[4])) : 0;
      if (typeof type !== 'number') return type;

      if (Math.abs(rate) < 1e-12) return valNum(-(pv + pmt * nper));
      const factor = Math.pow(1 + rate, nper);
      const adj = type !== 0 ? 1 + rate : 1;
      return valNum(-(pv * factor + pmt * adj * ((factor - 1) / rate)));
    }

    case 'PV': {
      const err = requireArgs(args, 3, 5);
      if (err) return err;
      const rate = toNumber(ctx.evalNode(args[0]));
      if (typeof rate !== 'number') return rate;
      const nper = toNumber(ctx.evalNode(args[1]));
      if (typeof nper !== 'number') return nper;
      const pmt = toNumber(ctx.evalNode(args[2]));
      if (typeof pmt !== 'number') return pmt;
      const fv = args[3] && args[3].kind !== 'missing' ? toNumber(ctx.evalNode(args[3])) : 0;
      if (typeof fv !== 'number') return fv;
      const type = args[4] && args[4].kind !== 'missing' ? toNumber(ctx.evalNode(args[4])) : 0;
      if (typeof type !== 'number') return type;

      if (Math.abs(rate) < 1e-12) return valNum(-(fv + pmt * nper));
      const factor = Math.pow(1 + rate, nper);
      const adj = type !== 0 ? 1 + rate : 1;
      return valNum(-(fv + pmt * adj * ((factor - 1) / rate)) / factor);
    }

    case 'NPV': {
      const err = requireArgs(args, 2);
      if (err) return err;
      const rate = toNumber(ctx.evalNode(args[0]));
      if (typeof rate !== 'number') return rate;
      const flows = collectAggregateNumbers(args.slice(1), ctx);
      if (!Array.isArray(flows)) return flows;
      let total = 0;
      for (let i = 0; i < flows.length; i++) {
        total += flows[i] / Math.pow(1 + rate, i + 1);
      }
      return valNum(total);
    }

    case 'IRR': {
      const err = requireArgs(args, 1, 2);
      if (err) return err;
      const flows = collectAggregateNumbers([args[0]], ctx);
      if (!Array.isArray(flows)) return flows;
      const guess = args[1] && args[1].kind !== 'missing' ? toNumber(ctx.evalNode(args[1])) : 0.1;
      if (typeof guess !== 'number') return guess;
      const irr = computeIrr(flows, guess);
      return irr === null ? valErr('#NUM!', 'IRR did not converge.') : valNum(irr);
    }

    case 'RATE_SIMPLE': {
      const err = requireArgs(args, 3, 3);
      if (err) return err;
      const principal = toNumber(ctx.evalNode(args[0]));
      if (typeof principal !== 'number') return principal;
      const finalAmt = toNumber(ctx.evalNode(args[1]));
      if (typeof finalAmt !== 'number') return finalAmt;
      const periods = toNumber(ctx.evalNode(args[2]));
      if (typeof periods !== 'number') return periods;
      if (principal === 0 || periods === 0) return valErr('#DIV/0!');
      return valNum((finalAmt - principal) / (principal * periods));
    }

    // =========================================================================
    // DYNAMIC ARRAYS & SPARKLINE
    // =========================================================================
    case 'UNIQUE': {
      const err = requireArgs(args, 1, 3);
      if (err) return err;
      const mat = getMatrix(args[0], ctx);
      if (!Array.isArray(mat)) return mat;
      const byCol = args[1] && args[1].kind !== 'missing' ? toBoolean(ctx.evalNode(args[1])) : false;
      if (typeof byCol !== 'boolean') return byCol;
      const exactlyOnce =
        args[2] && args[2].kind !== 'missing' ? toBoolean(ctx.evalNode(args[2])) : false;
      if (typeof exactlyOnce !== 'boolean') return exactlyOnce;

      const working = byCol ? transposeMatrix(mat) : mat;
      const counts = new Map<string, number>();
      const keys = working.map((row) => row.map(serializeKey).join('\u001f'));
      for (const k of keys) counts.set(k, (counts.get(k) ?? 0) + 1);

      const seen = new Set<string>();
      const kept: FormulaValue[][] = [];
      for (let i = 0; i < working.length; i++) {
        const k = keys[i];
        if (exactlyOnce) {
          if (counts.get(k) === 1) kept.push(working[i]);
        } else if (!seen.has(k)) {
          seen.add(k);
          kept.push(working[i]);
        }
      }
      if (kept.length === 0) return valErr('#N/A', 'No unique items found.');
      const result = byCol ? transposeMatrix(kept) : kept;
      return result.length === 1 && result[0].length === 1 ? result[0][0] : valArray(result);
    }

    case 'FILTER': {
      const err = requireArgs(args, 2, 3);
      if (err) return err;
      const mat = getMatrix(args[0], ctx);
      if (!Array.isArray(mat)) return mat;
      const incMat = getMatrix(args[1], ctx);
      if (!Array.isArray(incMat)) return incMat;

      const byCols = incMat.length === 1 && incMat[0].length === (mat[0]?.length ?? 0) && mat.length !== incMat[0].length;
      if (byCols) {
        const flags = incMat[0];
        const keepCols: number[] = [];
        for (let c = 0; c < flags.length; c++) {
          const b = toBoolean(flags[c]);
          if (b === true) keepCols.push(c);
        }
        if (keepCols.length === 0) {
          return args[2] && args[2].kind !== 'missing' ? ctx.evalNode(args[2]) : valErr('#N/A', 'FILTER returned no matches.');
        }
        const rows = mat.map((row) => keepCols.map((c) => row[c] ?? valEmpty()));
        return rows.length === 1 && rows[0].length === 1 ? rows[0][0] : valArray(rows);
      }

      if (incMat.length !== mat.length) {
        return valErr('#VALUE!', 'FILTER array and include range sizes do not match.');
      }
      const kept: FormulaValue[][] = [];
      for (let r = 0; r < mat.length; r++) {
        const b = toBoolean(incMat[r][0] ?? valEmpty());
        if (b === true) kept.push(mat[r]);
      }
      if (kept.length === 0) {
        return args[2] && args[2].kind !== 'missing' ? ctx.evalNode(args[2]) : valErr('#N/A', 'FILTER returned no matches.');
      }
      return kept.length === 1 && kept[0].length === 1 ? kept[0][0] : valArray(kept);
    }

    case 'SORT': {
      const err = requireArgs(args, 1, 4);
      if (err) return err;
      const mat = getMatrix(args[0], ctx);
      if (!Array.isArray(mat)) return mat;
      const sortIdxNum =
        args[1] && args[1].kind !== 'missing' ? toNumber(ctx.evalNode(args[1])) : 1;
      if (typeof sortIdxNum !== 'number') return sortIdxNum;
      const sortOrderNum =
        args[2] && args[2].kind !== 'missing' ? toNumber(ctx.evalNode(args[2])) : 1;
      if (typeof sortOrderNum !== 'number') return sortOrderNum;
      const byCol = args[3] && args[3].kind !== 'missing' ? toBoolean(ctx.evalNode(args[3])) : false;
      if (typeof byCol !== 'boolean') return byCol;

      const sortIdx = Math.trunc(sortIdxNum) - 1;
      const dir = sortOrderNum < 0 ? -1 : 1;
      const working = (byCol ? transposeMatrix(mat) : mat).map((r) => [...r]);
      if (sortIdx < 0 || sortIdx >= (working[0]?.length ?? 0)) {
        return valErr('#VALUE!', 'SORT sort_index out of bounds.');
      }

      working.sort((rowA, rowB) => {
        const a = rowA[sortIdx] ?? valEmpty();
        const b = rowB[sortIdx] ?? valEmpty();
        // Always push blanks to bottom
        if (a.type === 'empty' && b.type === 'empty') return 0;
        if (a.type === 'empty') return 1;
        if (b.type === 'empty') return -1;
        const cmp = compareValues(a, b);
        return typeof cmp === 'number' ? cmp * dir : 0;
      });

      const result = byCol ? transposeMatrix(working) : working;
      return result.length === 1 && result[0].length === 1 ? result[0][0] : valArray(result);
    }

    case 'TRANSPOSE': {
      const err = requireArgs(args, 1, 1);
      if (err) return err;
      const mat = getMatrix(args[0], ctx);
      if (!Array.isArray(mat)) return mat;
      const transposed = transposeMatrix(mat);
      return transposed.length === 1 && transposed[0].length === 1
        ? transposed[0][0]
        : valArray(transposed);
    }

    case 'SEQUENCE': {
      const err = requireArgs(args, 1, 4);
      if (err) return err;
      const rNum = toNumber(ctx.evalNode(args[0]));
      if (typeof rNum !== 'number') return rNum;
      const cNum = args[1] && args[1].kind !== 'missing' ? toNumber(ctx.evalNode(args[1])) : 1;
      if (typeof cNum !== 'number') return cNum;
      const start = args[2] && args[2].kind !== 'missing' ? toNumber(ctx.evalNode(args[2])) : 1;
      if (typeof start !== 'number') return start;
      const step = args[3] && args[3].kind !== 'missing' ? toNumber(ctx.evalNode(args[3])) : 1;
      if (typeof step !== 'number') return step;

      const rows = Math.trunc(rNum);
      const cols = Math.trunc(cNum);
      if (rows < 1 || cols < 1 || rows * cols > 10_000) {
        return valErr('#NUM!', 'SEQUENCE dimensions must be >= 1 and <= 10,000 cells.');
      }

      const out: FormulaValue[][] = [];
      let cur = start;
      for (let r = 0; r < rows; r++) {
        const row: FormulaValue[] = [];
        for (let c = 0; c < cols; c++) {
          row.push(valNum(cur));
          cur += step;
        }
        out.push(row);
      }
      return rows === 1 && cols === 1 ? out[0][0] : valArray(out);
    }

    case 'SPARKLINE': {
      const err = requireArgs(args, 1, 3);
      if (err) return err;
      const nums = collectAggregateNumbers([args[0]], ctx);
      if (!Array.isArray(nums)) return nums;
      let kind: SparklineMeta['kind'] = 'line';
      let color: string | undefined;
      if (args[1] && args[1].kind !== 'missing') {
        const kindRaw = toText(ctx.evalNode(args[1]));
        if (typeof kindRaw !== 'string') return kindRaw;
        const low = kindRaw.trim().toLowerCase();
        if (low === 'line' || low === 'bar' || low === 'column' || low === 'winloss') {
          kind = low;
        } else if (low.startsWith('#')) {
          color = low;
        }
      }
      if (args[2] && args[2].kind !== 'missing') {
        const colorRaw = toText(ctx.evalNode(args[2]));
        if (typeof colorRaw !== 'string') return colorRaw;
        if (colorRaw.trim()) color = colorRaw.trim();
      }
      const min = nums.length > 0 ? Math.min(...nums) : 0;
      const max = nums.length > 0 ? Math.max(...nums) : 0;
      return valSparkline({ kind, values: nums, ...(color ? { color } : {}), min, max });
    }

    // =========================================================================
    // BOREDROOM SPECIALS
    // =========================================================================
    case 'MEANING': {
      const err = requireArgs(args, 0, 0);
      if (err) return err;
      return valNum(42);
    }

    case 'SYNERGY': {
      const err = requireArgs(args, 0, 0);
      if (err) return err;
      const idx = ctx.nextSynergyIndex() % SYNERGY_STATEMENTS.length;
      return valText(SYNERGY_STATEMENTS[idx]);
    }

    case 'COFFEENEEDED': {
      const err = requireArgs(args, 1, 1);
      if (err) return err;
      const hours = toNumber(ctx.evalNode(args[0]));
      if (typeof hours !== 'number') return hours;
      if (hours <= 0) return valNum(0);
      return valNum(Math.max(1, Math.ceil(hours / 1.5)));
    }

    case 'CONFETTI': {
      const err = requireArgs(args, 0, 0);
      if (err) return err;
      ctx.emitConfetti();
      return valText('★ Celebrated!');
    }

    case 'MEETINGCOST': {
      const err = requireArgs(args, 2, 3);
      if (err) return err;
      const attendees = toNumber(ctx.evalNode(args[0]));
      if (typeof attendees !== 'number') return attendees;
      const hours = toNumber(ctx.evalNode(args[1]));
      if (typeof hours !== 'number') return hours;
      const hourlyRate =
        args[2] && args[2].kind !== 'missing' ? toNumber(ctx.evalNode(args[2])) : 85;
      if (typeof hourlyRate !== 'number') return hourlyRate;
      if (attendees < 0 || hours < 0 || hourlyRate < 0) {
        return valErr('#NUM!', 'Meeting parameters cannot be negative.');
      }
      return valNum(attendees * hours * hourlyRate);
    }

    default:
      return valErr('#NAME?', `Unknown function '${name}'.`);
  }
}

function transposeMatrix(mat: FormulaValue[][]): FormulaValue[][] {
  if (mat.length === 0) return [];
  const cols = mat[0].length;
  const out: FormulaValue[][] = [];
  for (let c = 0; c < cols; c++) {
    const row: FormulaValue[] = [];
    for (let r = 0; r < mat.length; r++) {
      row.push(mat[r][c] ?? valEmpty());
    }
    out.push(row);
  }
  return out;
}

function serializeKey(v: FormulaValue): string {
  switch (v.type) {
    case 'empty':
      return 'E:';
    case 'number':
      return `N:${Number(v.value.toPrecision(12))}`;
    case 'text':
      return `T:${v.value.toLowerCase()}`;
    case 'boolean':
      return `B:${v.value}`;
    case 'error':
      return `X:${v.code}`;
    default:
      return 'O:';
  }
}

function computeIrr(flows: number[], guess: number): number | null {
  if (flows.length < 2) return null;
  const hasPos = flows.some((f) => f > 0);
  const hasNeg = flows.some((f) => f < 0);
  if (!hasPos || !hasNeg) return null;

  const npvAt = (r: number): number => {
    let total = 0;
    for (let i = 0; i < flows.length; i++) {
      total += flows[i] / Math.pow(1 + r, i);
    }
    return total;
  };
  const dNpvAt = (r: number): number => {
    let total = 0;
    for (let i = 1; i < flows.length; i++) {
      total -= (i * flows[i]) / Math.pow(1 + r, i + 1);
    }
    return total;
  };

  let r = guess;
  for (let iter = 0; iter < 100; iter++) {
    if (r <= -0.999999) break;
    const f = npvAt(r);
    if (Math.abs(f) < 1e-10) return r;
    const df = dNpvAt(r);
    if (Math.abs(df) < 1e-14) break;
    const next = r - f / df;
    if (!Number.isFinite(next)) break;
    if (Math.abs(next - r) < 1e-10) return next;
    r = next;
  }

  // Fallback bisection across [-0.95, 10]
  let lo = -0.95;
  let hi = 10;
  let fLo = npvAt(lo);
  let fHi = npvAt(hi);
  if (fLo * fHi > 0) return null;
  for (let iter = 0; iter < 120; iter++) {
    const mid = (lo + hi) / 2;
    const fMid = npvAt(mid);
    if (Math.abs(fMid) < 1e-10 || (hi - lo) < 1e-10) return mid;
    if (fLo * fMid <= 0) {
      hi = mid;
      fHi = fMid;
    } else {
      lo = mid;
      fLo = fMid;
    }
  }
  return (lo + hi) / 2;
}

// ---------------------------------------------------------------------------
// Complete Function Catalog Metadata (Autocomplete & Reference Docs)
// ---------------------------------------------------------------------------

export const FUNCTION_CATALOG: readonly FunctionDoc[] = [
  // Math & Stats
  { name: 'SUM', signature: 'SUM(val1, [val2], ...)', category: 'Math & Stats', summary: 'Adds all numbers in the given cells or ranges.', example: '=SUM(B2:B10)' },
  { name: 'AVERAGE', signature: 'AVERAGE(val1, [val2], ...)', category: 'Math & Stats', summary: 'Returns the arithmetic mean of numeric arguments.', example: '=AVERAGE(B2:B10)' },
  { name: 'MIN', signature: 'MIN(val1, [val2], ...)', category: 'Math & Stats', summary: 'Returns the smallest number in a set of values.', example: '=MIN(C2:C20)' },
  { name: 'MAX', signature: 'MAX(val1, [val2], ...)', category: 'Math & Stats', summary: 'Returns the largest number in a set of values.', example: '=MAX(C2:C20)' },
  { name: 'COUNT', signature: 'COUNT(val1, [val2], ...)', category: 'Math & Stats', summary: 'Counts cells containing numbers.', example: '=COUNT(A2:A50)' },
  { name: 'COUNTA', signature: 'COUNTA(val1, [val2], ...)', category: 'Math & Stats', summary: 'Counts all non-empty cells.', example: '=COUNTA(A2:A50)' },
  { name: 'COUNTBLANK', signature: 'COUNTBLANK(range)', category: 'Math & Stats', summary: 'Counts empty cells in a range.', example: '=COUNTBLANK(A2:A50)' },
  { name: 'MEDIAN', signature: 'MEDIAN(val1, [val2], ...)', category: 'Math & Stats', summary: 'Returns the median of the given numbers.', example: '=MEDIAN(B2:B10)' },
  { name: 'PRODUCT', signature: 'PRODUCT(val1, [val2], ...)', category: 'Math & Stats', summary: 'Multiplies all numeric arguments.', example: '=PRODUCT(B2:B5)' },
  { name: 'ROUND', signature: 'ROUND(number, [digits])', category: 'Math & Stats', summary: 'Rounds a number to a specified number of digits.', example: '=ROUND(3.14159, 2)' },
  { name: 'ROUNDUP', signature: 'ROUNDUP(number, [digits])', category: 'Math & Stats', summary: 'Rounds a number away from zero.', example: '=ROUNDUP(3.11, 1)' },
  { name: 'ROUNDDOWN', signature: 'ROUNDDOWN(number, [digits])', category: 'Math & Stats', summary: 'Rounds a number toward zero.', example: '=ROUNDDOWN(3.99, 1)' },
  { name: 'ABS', signature: 'ABS(number)', category: 'Math & Stats', summary: 'Returns the absolute value of a number.', example: '=ABS(-42)' },
  { name: 'SQRT', signature: 'SQRT(number)', category: 'Math & Stats', summary: 'Returns the positive square root.', example: '=SQRT(144)' },
  { name: 'POWER', signature: 'POWER(base, exponent)', category: 'Math & Stats', summary: 'Raises base to the specified power.', example: '=POWER(2, 10)' },
  { name: 'MOD', signature: 'MOD(number, divisor)', category: 'Math & Stats', summary: 'Returns the remainder after division.', example: '=MOD(17, 5)' },
  { name: 'FLOOR', signature: 'FLOOR(number, [significance])', category: 'Math & Stats', summary: 'Rounds down to the nearest multiple of significance.', example: '=FLOOR(27, 5)' },
  { name: 'CEILING', signature: 'CEILING(number, [significance])', category: 'Math & Stats', summary: 'Rounds up to the nearest multiple of significance.', example: '=CEILING(23, 5)' },
  { name: 'INT', signature: 'INT(number)', category: 'Math & Stats', summary: 'Rounds down to the nearest integer.', example: '=INT(8.9)' },
  { name: 'RAND', signature: 'RAND()', category: 'Math & Stats', summary: 'Returns a random number between 0 and 1.', example: '=RAND()', volatile: true },
  { name: 'RANDBETWEEN', signature: 'RANDBETWEEN(bottom, top)', category: 'Math & Stats', summary: 'Returns a random integer between bottom and top inclusive.', example: '=RANDBETWEEN(1, 100)', volatile: true },
  { name: 'PI', signature: 'PI()', category: 'Math & Stats', summary: 'Returns the mathematical constant pi.', example: '=PI()' },
  { name: 'SUMIF', signature: 'SUMIF(range, criteria, [sum_range])', category: 'Math & Stats', summary: 'Sums cells matching a single criterion.', example: '=SUMIF(A2:A10, "Coffee", B2:B10)' },
  { name: 'COUNTIF', signature: 'COUNTIF(range, criteria)', category: 'Math & Stats', summary: 'Counts cells matching a criterion (supports >,<,=,*,?).', example: '=COUNTIF(B2:B10, ">100")' },
  { name: 'AVERAGEIF', signature: 'AVERAGEIF(range, criteria, [avg_range])', category: 'Math & Stats', summary: 'Averages cells matching a criterion.', example: '=AVERAGEIF(A2:A10, "Ops", C2:C10)' },
  { name: 'SUMIFS', signature: 'SUMIFS(sum_range, crit_range1, crit1, ...)', category: 'Math & Stats', summary: 'Sums cells matching multiple criteria.', example: '=SUMIFS(C2:C20, A2:A20, "Q4", B2:B20, ">50")' },
  { name: 'COUNTIFS', signature: 'COUNTIFS(crit_range1, crit1, ...)', category: 'Math & Stats', summary: 'Counts cells matching multiple criteria.', example: '=COUNTIFS(A2:A20, "Eng", B2:B20, ">0")' },
  { name: 'SUMPRODUCT', signature: 'SUMPRODUCT(array1, [array2], ...)', category: 'Math & Stats', summary: 'Returns the sum of element-wise products.', example: '=SUMPRODUCT(B2:B5, C2:C5)' },
  { name: 'STDEV', signature: 'STDEV(val1, [val2], ...)', category: 'Math & Stats', summary: 'Sample standard deviation.', example: '=STDEV(B2:B20)' },
  { name: 'STDEV.S', signature: 'STDEV.S(val1, [val2], ...)', category: 'Math & Stats', summary: 'Sample standard deviation.', example: '=STDEV.S(B2:B20)' },
  { name: 'STDEV.P', signature: 'STDEV.P(val1, [val2], ...)', category: 'Math & Stats', summary: 'Population standard deviation.', example: '=STDEV.P(B2:B20)' },
  { name: 'VAR', signature: 'VAR(val1, [val2], ...)', category: 'Math & Stats', summary: 'Sample variance.', example: '=VAR(B2:B20)' },
  { name: 'VAR.S', signature: 'VAR.S(val1, [val2], ...)', category: 'Math & Stats', summary: 'Sample variance.', example: '=VAR.S(B2:B20)' },
  { name: 'VAR.P', signature: 'VAR.P(val1, [val2], ...)', category: 'Math & Stats', summary: 'Population variance.', example: '=VAR.P(B2:B20)' },
  { name: 'PERCENTILE', signature: 'PERCENTILE(range, k)', category: 'Math & Stats', summary: 'Returns the k-th percentile (0 to 1) of a dataset.', example: '=PERCENTILE(B2:B20, 0.9)' },
  { name: 'RANK', signature: 'RANK(value, range, [order])', category: 'Math & Stats', summary: 'Returns the rank of a number in a range (0=desc, 1=asc).', example: '=RANK(B2, $B$2:$B$10)' },
  { name: 'LOG', signature: 'LOG(number, [base])', category: 'Math & Stats', summary: 'Logarithm of a number to the specified base (default 10).', example: '=LOG(8, 2)' },
  { name: 'LOG10', signature: 'LOG10(number)', category: 'Math & Stats', summary: 'Base-10 logarithm of a number.', example: '=LOG10(1000)' },
  { name: 'LN', signature: 'LN(number)', category: 'Math & Stats', summary: 'Natural logarithm (base e).', example: '=LN(10)' },
  { name: 'EXP', signature: 'EXP(number)', category: 'Math & Stats', summary: 'Returns e raised to the power of number.', example: '=EXP(1)' },
  { name: 'SIGN', signature: 'SIGN(number)', category: 'Math & Stats', summary: 'Returns -1, 0, or 1 based on the sign of number.', example: '=SIGN(-12)' },

  // Logic
  { name: 'IF', signature: 'IF(condition, value_if_true, [value_if_false])', category: 'Logic', summary: 'Evaluates condition lazily and returns the matching branch.', example: '=IF(D2>0, "Over", "Under")' },
  { name: 'IFS', signature: 'IFS(cond1, val1, [cond2, val2], ...)', category: 'Logic', summary: 'Checks multiple conditions in order and returns the first match.', example: '=IFS(B2>=90,"A", B2>=80,"B", TRUE,"C")' },
  { name: 'AND', signature: 'AND(cond1, [cond2], ...)', category: 'Logic', summary: 'Returns TRUE only if all arguments are truthy.', example: '=AND(B2>0, C2<100)' },
  { name: 'OR', signature: 'OR(cond1, [cond2], ...)', category: 'Logic', summary: 'Returns TRUE if any argument is truthy.', example: '=OR(A2="Urgent", B2>500)' },
  { name: 'NOT', signature: 'NOT(logical)', category: 'Logic', summary: 'Inverts a boolean value.', example: '=NOT(A2="Done")' },
  { name: 'XOR', signature: 'XOR(cond1, [cond2], ...)', category: 'Logic', summary: 'Returns TRUE if an odd number of arguments are truthy.', example: '=XOR(TRUE, FALSE)' },
  { name: 'IFERROR', signature: 'IFERROR(value, value_if_error)', category: 'Logic', summary: 'Returns fallback value if the first expression errors.', example: '=IFERROR(B2/C2, 0)' },
  { name: 'IFNA', signature: 'IFNA(value, value_if_na)', category: 'Logic', summary: 'Returns fallback value if the expression evaluates to #N/A.', example: '=IFNA(VLOOKUP(A2,D:E,2,FALSE), "Missing")' },
  { name: 'ISBLANK', signature: 'ISBLANK(value)', category: 'Logic', summary: 'Returns TRUE if cell is empty.', example: '=ISBLANK(A1)' },
  { name: 'ISNUMBER', signature: 'ISNUMBER(value)', category: 'Logic', summary: 'Returns TRUE if value is a number.', example: '=ISNUMBER(B2)' },
  { name: 'ISTEXT', signature: 'ISTEXT(value)', category: 'Logic', summary: 'Returns TRUE if value is text.', example: '=ISTEXT(A2)' },
  { name: 'ISERROR', signature: 'ISERROR(value)', category: 'Logic', summary: 'Returns TRUE if value is any formula error.', example: '=ISERROR(1/0)' },
  { name: 'ISLOGICAL', signature: 'ISLOGICAL(value)', category: 'Logic', summary: 'Returns TRUE if value is a boolean.', example: '=ISLOGICAL(TRUE)' },
  { name: 'SWITCH', signature: 'SWITCH(expr, val1, res1, ..., [default])', category: 'Logic', summary: 'Matches an expression against a list of values.', example: '=SWITCH(A2, "Q1",1, "Q2",2, 0)' },
  { name: 'TRUE', signature: 'TRUE()', category: 'Logic', summary: 'Returns logical TRUE.', example: '=TRUE()' },
  { name: 'FALSE', signature: 'FALSE()', category: 'Logic', summary: 'Returns logical FALSE.', example: '=FALSE()' },

  // Lookup
  { name: 'VLOOKUP', signature: 'VLOOKUP(lookup, table, col_index, [approx])', category: 'Lookup', summary: 'Searches the first column of a table and returns a value in the same row.', example: '=VLOOKUP("Coffee", A2:C10, 3, FALSE)' },
  { name: 'HLOOKUP', signature: 'HLOOKUP(lookup, table, row_index, [approx])', category: 'Lookup', summary: 'Searches the first row of a table and returns a value in the same column.', example: '=HLOOKUP("Q4", A1:E4, 3, FALSE)' },
  { name: 'XLOOKUP', signature: 'XLOOKUP(lookup, lookup_arr, return_arr, [if_not_found], [match_mode], [search_mode])', category: 'Lookup', summary: 'Modern bidirectional lookup with exact, nearest, wildcard, and reverse modes.', example: '=XLOOKUP("Espresso", A2:A10, C2:C10, "None")' },
  { name: 'INDEX', signature: 'INDEX(range, row_num, [col_num])', category: 'Lookup', summary: 'Returns the cell or slice at a 1-based row and column position.', example: '=INDEX(A2:C10, 2, 3)' },
  { name: 'MATCH', signature: 'MATCH(lookup, range, [match_type])', category: 'Lookup', summary: 'Returns the 1-based relative position of a matching item.', example: '=MATCH("Q4", A1:D1, 0)' },
  { name: 'CHOOSE', signature: 'CHOOSE(index, val1, [val2], ...)', category: 'Lookup', summary: 'Selects a value by 1-based index.', example: '=CHOOSE(2, "Low", "Med", "High")' },

  // Text
  { name: 'CONCAT', signature: 'CONCAT(val1, [val2], ...)', category: 'Text', summary: 'Joins text and ranges into a single string.', example: '=CONCAT(A2:C2)' },
  { name: 'CONCATENATE', signature: 'CONCATENATE(val1, [val2], ...)', category: 'Text', summary: 'Joins multiple strings together.', example: '=CONCATENATE(A2, " ", B2)' },
  { name: 'TEXTJOIN', signature: 'TEXTJOIN(delimiter, ignore_empty, val1, ...)', category: 'Text', summary: 'Joins text values with a delimiter.', example: '=TEXTJOIN(", ", TRUE, A2:A6)' },
  { name: 'LEN', signature: 'LEN(text)', category: 'Text', summary: 'Returns the character length of text.', example: '=LEN(A2)' },
  { name: 'LEFT', signature: 'LEFT(text, [num_chars])', category: 'Text', summary: 'Extracts characters from the start of text.', example: '=LEFT(A2, 4)' },
  { name: 'RIGHT', signature: 'RIGHT(text, [num_chars])', category: 'Text', summary: 'Extracts characters from the end of text.', example: '=RIGHT(A2, 4)' },
  { name: 'MID', signature: 'MID(text, start, num_chars)', category: 'Text', summary: 'Extracts a substring starting at 1-based index.', example: '=MID("Boredroom", 6, 4)' },
  { name: 'UPPER', signature: 'UPPER(text)', category: 'Text', summary: 'Converts text to uppercase.', example: '=UPPER(A2)' },
  { name: 'LOWER', signature: 'LOWER(text)', category: 'Text', summary: 'Converts text to lowercase.', example: '=LOWER(A2)' },
  { name: 'PROPER', signature: 'PROPER(text)', category: 'Text', summary: 'Capitalizes the first letter of each word.', example: '=PROPER("q4 synergy plan")' },
  { name: 'TRIM', signature: 'TRIM(text)', category: 'Text', summary: 'Removes leading, trailing, and repeated internal spaces.', example: '=TRIM(A2)' },
  { name: 'SUBSTITUTE', signature: 'SUBSTITUTE(text, old, new, [instance])', category: 'Text', summary: 'Replaces occurrences of old text with new text.', example: '=SUBSTITUTE(A2, "circle back", "follow up")' },
  { name: 'FIND', signature: 'FIND(find_text, within_text, [start])', category: 'Text', summary: 'Case-sensitive 1-based substring search.', example: '=FIND("Q4", A2)' },
  { name: 'SEARCH', signature: 'SEARCH(find_text, within_text, [start])', category: 'Text', summary: 'Case-insensitive wildcard 1-based substring search.', example: '=SEARCH("sync*", A2)' },
  { name: 'TEXT', signature: 'TEXT(value, format_text)', category: 'Text', summary: 'Formats a number or date as text using a format pattern.', example: '=TEXT(1234.5, "$#,##0.00")' },
  { name: 'VALUE', signature: 'VALUE(text)', category: 'Text', summary: 'Converts numeric text (currency, percent, commas) to a number.', example: '=VALUE("$1,250.50")' },
  { name: 'REGEXMATCH', signature: 'REGEXMATCH(text, regex)', category: 'Text', summary: 'Returns TRUE if text matches a regular expression.', example: '=REGEXMATCH(A2, "^Q[1-4]-\\d+$")' },

  // Date & Time
  { name: 'TODAY', signature: 'TODAY()', category: 'Date & Time', summary: 'Returns today as an Excel date serial.', example: '=TODAY()', volatile: true },
  { name: 'NOW', signature: 'NOW()', category: 'Date & Time', summary: 'Returns current date and time serial.', example: '=NOW()', volatile: true },
  { name: 'DATE', signature: 'DATE(year, month, day)', category: 'Date & Time', summary: 'Creates a date serial from year, month, and day.', example: '=DATE(2026, 12, 4)' },
  { name: 'YEAR', signature: 'YEAR(date)', category: 'Date & Time', summary: 'Extracts the year from a date.', example: '=YEAR(TODAY())' },
  { name: 'MONTH', signature: 'MONTH(date)', category: 'Date & Time', summary: 'Extracts the month (1-12) from a date.', example: '=MONTH(TODAY())' },
  { name: 'DAY', signature: 'DAY(date)', category: 'Date & Time', summary: 'Extracts the day of month (1-31) from a date.', example: '=DAY(TODAY())' },
  { name: 'DATEDIF', signature: 'DATEDIF(start_date, end_date, unit)', category: 'Date & Time', summary: 'Difference between two dates in Y, M, D, YM, MD, or YD.', example: '=DATEDIF(A2, B2, "M")' },
  { name: 'NETWORKDAYS', signature: 'NETWORKDAYS(start_date, end_date, [holidays])', category: 'Date & Time', summary: 'Counts working weekdays (Mon-Fri) between two dates.', example: '=NETWORKDAYS(A2, B2)' },

  // Financial
  { name: 'PMT', signature: 'PMT(rate, nper, pv, [fv], [type])', category: 'Financial', summary: 'Calculates periodic payment for a constant-rate loan.', example: '=PMT(0.05/12, 60, 20000)' },
  { name: 'FV', signature: 'FV(rate, nper, pmt, [pv], [type])', category: 'Financial', summary: 'Calculates future value of an investment.', example: '=FV(0.06/12, 120, -250)' },
  { name: 'PV', signature: 'PV(rate, nper, pmt, [fv], [type])', category: 'Financial', summary: 'Calculates present value of an investment.', example: '=PV(0.05/12, 60, -500)' },
  { name: 'NPV', signature: 'NPV(rate, cashflow1, [cashflow2], ...)', category: 'Financial', summary: 'Calculates net present value of periodic cash flows.', example: '=NPV(0.08, B2:B6)' },
  { name: 'IRR', signature: 'IRR(values, [guess])', category: 'Financial', summary: 'Calculates internal rate of return for periodic cash flows.', example: '=IRR(B2:B6)' },
  { name: 'RATE_SIMPLE', signature: 'RATE_SIMPLE(principal, final_amount, periods)', category: 'Financial', summary: 'Calculates simple periodic interest rate.', example: '=RATE_SIMPLE(1000, 1200, 4)' },

  // Dynamic Array & Visualization
  { name: 'UNIQUE', signature: 'UNIQUE(range, [by_col], [exactly_once])', category: 'Dynamic Array', summary: 'Returns unique rows or columns from a range.', example: '=UNIQUE(A2:A20)' },
  { name: 'FILTER', signature: 'FILTER(range, include, [if_empty])', category: 'Dynamic Array', summary: 'Filters rows matching a boolean condition range.', example: '=FILTER(A2:C10, B2:B10>100, "None")' },
  { name: 'SORT', signature: 'SORT(range, [sort_index], [sort_order], [by_col])', category: 'Dynamic Array', summary: 'Sorts a range by column or row index.', example: '=SORT(A2:C10, 2, -1)' },
  { name: 'TRANSPOSE', signature: 'TRANSPOSE(range)', category: 'Dynamic Array', summary: 'Swaps rows and columns of a range.', example: '=TRANSPOSE(A1:C3)' },
  { name: 'SEQUENCE', signature: 'SEQUENCE(rows, [cols], [start], [step])', category: 'Dynamic Array', summary: 'Generates a dynamic array of sequential numbers.', example: '=SEQUENCE(5, 1, 10, 5)' },
  { name: 'SPARKLINE', signature: 'SPARKLINE(range, [type], [color])', category: 'Dynamic Array', summary: 'Renders an inline mini line, bar, column, or winloss chart inside the cell.', example: '=SPARKLINE(B2:F2, "line", "#1D9A6C")' },

  // Boredroom Specials
  { name: 'MEANING', signature: 'MEANING()', category: 'Boredroom', summary: 'Returns the ultimate answer to life, the universe, and Q4.', example: '=MEANING()' },
  { name: 'SYNERGY', signature: 'SYNERGY()', category: 'Boredroom', summary: 'Generates executive-grade rotating corporate buzzwords.', example: '=SYNERGY()', volatile: true },
  { name: 'COFFEENEEDED', signature: 'COFFEENEEDED(hours)', category: 'Boredroom', summary: 'Calculates cups of coffee required to survive the given hours.', example: '=COFFEENEEDED(8)' },
  { name: 'CONFETTI', signature: 'CONFETTI()', category: 'Boredroom', summary: 'Celebrates a milestone and launches the global confetti cannon.', example: '=CONFETTI()', volatile: true },
  { name: 'MEETINGCOST', signature: 'MEETINGCOST(attendees, hours, [hourly_rate])', category: 'Boredroom', summary: 'Estimates the true dollar cost of a meeting (default $85/hr).', example: '=MEETINGCOST(8, 1.5, 110)' },
];

export function searchFunctionCatalog(prefix: string): FunctionDoc[] {
  const q = prefix.trim().toUpperCase();
  if (!q) return [...FUNCTION_CATALOG];
  return FUNCTION_CATALOG.filter(
    (fn) => fn.name.startsWith(q) || fn.name.includes(q) || fn.summary.toUpperCase().includes(q),
  ).sort((a, b) => {
    const aPre = a.name.startsWith(q) ? 0 : 1;
    const bPre = b.name.startsWith(q) ? 0 : 1;
    if (aPre !== bPre) return aPre - bPre;
    return a.name.localeCompare(b.name);
  });
}
