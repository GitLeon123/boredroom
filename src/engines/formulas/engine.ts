import type { CellmateWorkbook, CellStyle, SpreadsheetSheet } from '@/core/models';
import { DependencyGraph, type SymbolicRangeDep } from './dag';
import {
  compareValues,
  evaluateFunction,
  toNumber,
  toText,
  VOLATILE_FUNCTIONS,
  type EvalContext,
} from './functions';
import { extractAstReferences, parseFormula, type AstNode } from './parser';
import {
  formatA1,
  formatFormulaValue,
  isErrorVal,
  makeCellKey,
  parseA1,
  parseCellKey,
  parseNumericText,
  parseRangeA1,
  scalarize,
  valBool,
  valEmpty,
  valErr,
  valNum,
  valText,
  type FormulaSideEffect,
  type FormulaValue,
  type RecalcReport,
} from './types';

const LARGE_RANGE_THRESHOLD = 4_096;
const MAX_RANGE_EVAL_CELLS = 100_000;

export interface FormulaEngineOptions {
  seed?: bigint;
  fixedNow?: () => Date;
}

interface ParsedCellEntry {
  raw: string;
  isFormula: boolean;
  ast?: AstNode;
  parseError?: FormulaValue;
  volatile: boolean;
}

export class FormulaEngine {
  private sheets = new Set<string>();
  private entries = new Map<string, ParsedCellEntry>();
  private values = new Map<string, FormulaValue>();
  /** Cells populated via dynamic array spill -> source cellKey */
  private spillOwners = new Map<string, string>();
  /** Source cellKey -> list of spilled target cellKeys (excluding origin) */
  private spillTargets = new Map<string, string[]>();
  /** Source cellKey -> full 2D array result before spilling */
  private spillArrays = new Map<string, FormulaValue[][]>();
  private namedRanges = new Map<string, string>(); // UPPERCASE name -> raw formula/ref
  private volatileKeys = new Set<string>();
  private graph = new DependencyGraph();

  // Deterministic xorshift64* PRNG
  private prngState: bigint;
  private fixedNow?: () => Date;
  private synergyCounter = 0;

  constructor(options: FormulaEngineOptions = {}) {
    this.prngState = options.seed ?? 0x9e3779b97f4a7c15n;
    if (this.prngState === 0n) this.prngState = 1n;
    this.fixedNow = options.fixedNow;
  }

  private nextRandom(): number {
    let x = this.prngState;
    x ^= x >> 12n;
    x ^= (x << 25n) & 0xffffffffffffffffn;
    x ^= x >> 27n;
    this.prngState = x;
    const out = (x * 0x2545f4914f6cdd1dn) & 0xffffffffffffffffn;
    // Map top 53 bits to [0, 1)
    return Number(out >> 11n) / 9007199254740992;
  }

  private now(): Date {
    return this.fixedNow ? this.fixedNow() : new Date();
  }

  clear(): void {
    this.sheets.clear();
    this.entries.clear();
    this.values.clear();
    this.spillOwners.clear();
    this.spillTargets.clear();
    this.spillArrays.clear();
    this.namedRanges.clear();
    this.volatileKeys.clear();
    this.graph.clear();
  }

  registerSheet(name: string): void {
    this.sheets.add(name);
  }

  loadWorkbook(workbook: CellmateWorkbook): RecalcReport {
    this.clear();
    for (const [k, v] of Object.entries(workbook.namedRanges ?? {})) {
      this.namedRanges.set(k.trim().toUpperCase(), v);
    }
    for (const sheet of workbook.sheets) {
      this.sheets.add(sheet.name);
      for (const [cellRef, cellData] of Object.entries(sheet.cells)) {
        const addr = parseA1(cellRef);
        if (!addr) continue;
        this.ingestCellRaw(sheet.name, addr.row, addr.col, cellData.raw);
      }
    }
    return this.recalculateAll();
  }

  setNamedRanges(ranges: Record<string, string>): RecalcReport {
    this.namedRanges.clear();
    for (const [k, v] of Object.entries(ranges)) {
      this.namedRanges.set(k.trim().toUpperCase(), v);
    }
    // Re-index dependencies for every formula cell since named ranges may have changed
    for (const [key, entry] of this.entries.entries()) {
      if (entry.isFormula && entry.ast) {
        const parsed = parseCellKey(key);
        if (parsed) {
          this.wireDependencies(key, parsed.sheet, entry.ast);
        }
      }
    }
    return this.recalculateAll();
  }

  setCell(sheetName: string, cellRef: string, raw: string): RecalcReport {
    return this.setCellsBatch([{ sheet: sheetName, cell: cellRef, raw }]);
  }

  setCellsBatch(updates: { sheet: string; cell: string; raw: string }[]): RecalcReport {
    const startMs = performance.now();
    const changed = new Set<string>();

    for (const u of updates) {
      const addr = parseA1(u.cell);
      if (!addr) continue;
      this.sheets.add(u.sheet);
      const key = makeCellKey(u.sheet, addr.row, addr.col);

      // Clear previous spills from this origin before modifying
      const prevSpills = this.clearSpillsFrom(key);
      for (const sp of prevSpills) changed.add(sp);

      this.ingestCellRaw(u.sheet, addr.row, addr.col, u.raw);
      changed.add(key);
    }

    return this.recalculateSubset(changed, startMs);
  }

  recalculateAll(): RecalcReport {
    const startMs = performance.now();
    const allKeys = new Set<string>(this.entries.keys());
    return this.recalculateSubset(allKeys, startMs);
  }

  getValue(sheetName: string, cellRef: string): FormulaValue {
    const addr = parseA1(cellRef);
    if (!addr) return valErr('#REF!');
    const key = makeCellKey(sheetName, addr.row, addr.col);
    return this.values.get(key) ?? valEmpty();
  }

  getSpillArray(sheetName: string, cellRef: string): FormulaValue[][] | undefined {
    const addr = parseA1(cellRef);
    if (!addr) return undefined;
    return this.spillArrays.get(makeCellKey(sheetName, addr.row, addr.col));
  }

  getDisplayValue(sheetName: string, cellRef: string, style?: CellStyle): string {
    return formatFormulaValue(this.getValue(sheetName, cellRef), style);
  }

  getSheetDisplayMap(sheetName: string, sheet?: SpreadsheetSheet): Map<string, string> {
    const out = new Map<string, string>();
    const prefix = `${sheetName}!`;
    for (const [key, val] of this.values.entries()) {
      if (!key.startsWith(prefix)) continue;
      const cellId = key.slice(prefix.length);
      const style = sheet?.cells[cellId]?.style;
      out.set(cellId, formatFormulaValue(val, style));
    }
    return out;
  }

  getWorkbookDisplayMap(workbook: CellmateWorkbook): Map<string, string> {
    const out = new Map<string, string>();
    const activeName = workbook.sheets[workbook.activeSheet]?.name;
    const sheetByName = new Map(workbook.sheets.map((s) => [s.name, s]));
    for (const [key, val] of this.values.entries()) {
      const parsed = parseCellKey(key);
      if (!parsed) continue;
      const style = sheetByName.get(parsed.sheet)?.cells[parsed.cell]?.style;
      const display = formatFormulaValue(val, style);
      out.set(key, display);
      if (parsed.sheet === activeName) {
        out.set(parsed.cell, display);
      }
    }
    return out;
  }

  getDependencies(sheetName: string, cellRef: string): string[] {
    const addr = parseA1(cellRef);
    if (!addr) return [];
    return Array.from(this.graph.getDirectDependencies(makeCellKey(sheetName, addr.row, addr.col)));
  }

  getDependents(sheetName: string, cellRef: string): string[] {
    const addr = parseA1(cellRef);
    if (!addr) return [];
    return Array.from(this.graph.getDirectDependents(makeCellKey(sheetName, addr.row, addr.col)));
  }

  evaluateAdHoc(formula: string, sheetName?: string): FormulaValue {
    const sheet = sheetName ?? Array.from(this.sheets)[0] ?? 'Sheet1';
    const trimmed = formula.trim();
    if (!trimmed.startsWith('=')) {
      return parseLiteralRaw(formula);
    }
    const parsed = parseFormula(trimmed);
    if (parsed.error || !parsed.ast) {
      return valErr(parsed.error?.code ?? '#VALUE!', parsed.error?.message);
    }
    return this.evalAst(parsed.ast, sheet, 'A1', []);
  }

  // -------------------------------------------------------------------------
  // Internal Ingestion & DAG Wiring
  // -------------------------------------------------------------------------

  private ingestCellRaw(sheetName: string, row: number, col: number, raw: string): void {
    const key = makeCellKey(sheetName, row, col);
    this.volatileKeys.delete(key);

    if (raw === '') {
      this.entries.delete(key);
      this.graph.removeCell(key);
      if (!this.spillOwners.has(key)) {
        this.values.delete(key);
      }
      return;
    }

    const trimmed = raw.trim();
    if (trimmed.startsWith('=')) {
      const parsed = parseFormula(trimmed);
      if (parsed.error || !parsed.ast) {
        this.entries.set(key, {
          raw,
          isFormula: true,
          parseError: valErr(parsed.error?.code ?? '#VALUE!', parsed.error?.message),
          volatile: false,
        });
        this.graph.removeCell(key);
        return;
      }

      const refs = extractAstReferences(parsed.ast, sheetName);
      const isVol = refs.functions.some((fn) => VOLATILE_FUNCTIONS.has(fn));
      if (isVol) this.volatileKeys.add(key);

      this.entries.set(key, {
        raw,
        isFormula: true,
        ast: parsed.ast,
        volatile: isVol,
      });
      this.wireDependencies(key, sheetName, parsed.ast);
    } else {
      this.entries.set(key, { raw, isFormula: false, volatile: false });
      this.graph.removeCell(key);
    }
  }

  private wireDependencies(cellKey: string, defaultSheet: string, ast: AstNode): void {
    const refs = extractAstReferences(ast, defaultSheet);
    const directDeps = new Set<string>();
    const symbolicRanges: SymbolicRangeDep[] = [];

    for (const c of refs.cells) {
      directDeps.add(makeCellKey(c.sheet, c.row, c.col));
    }

    const addRangeDeps = (
      sheet: string,
      startRow: number,
      startCol: number,
      endRow: number,
      endCol: number,
    ) => {
      const count = (endRow - startRow + 1) * (endCol - startCol + 1);
      if (count > LARGE_RANGE_THRESHOLD) {
        symbolicRanges.push({ sheet, startRow, startCol, endRow, endCol });
      } else {
        for (let r = startRow; r <= endRow; r++) {
          for (let c = startCol; c <= endCol; c++) {
            directDeps.add(makeCellKey(sheet, r, c));
          }
        }
      }
    };

    for (const r of refs.ranges) {
      addRangeDeps(r.sheet, r.startRow, r.startCol, r.endRow, r.endCol);
    }

    for (const name of refs.names) {
      const target = this.namedRanges.get(name.toUpperCase());
      if (!target) continue;
      const range = parseRangeA1(target);
      if (range) {
        addRangeDeps(
          range.sheet ?? defaultSheet,
          range.start.row,
          range.start.col,
          range.end.row,
          range.end.col,
        );
      } else {
        const subParsed = parseFormula(target);
        if (subParsed.ast) {
          const subRefs = extractAstReferences(subParsed.ast, defaultSheet);
          for (const c of subRefs.cells) directDeps.add(makeCellKey(c.sheet, c.row, c.col));
          for (const r of subRefs.ranges) {
            addRangeDeps(r.sheet, r.startRow, r.startCol, r.endRow, r.endCol);
          }
        }
      }
    }

    this.graph.setDependencies(cellKey, directDeps, symbolicRanges);
  }

  private clearSpillsFrom(originKey: string): string[] {
    this.spillArrays.delete(originKey);
    const targets = this.spillTargets.get(originKey);
    if (!targets) return [];
    const cleared: string[] = [];
    for (const tk of targets) {
      if (this.spillOwners.get(tk) === originKey) {
        this.spillOwners.delete(tk);
        if (!this.entries.has(tk)) {
          this.values.delete(tk);
        }
        cleared.push(tk);
      }
    }
    this.spillTargets.delete(originKey);
    return cleared;
  }

  // -------------------------------------------------------------------------
  // Incremental Topological Recalculation
  // -------------------------------------------------------------------------

  private recalculateSubset(seeds: Set<string>, startMs: number): RecalcReport {
    const dirty = this.graph.getDirtyClosure(seeds, this.volatileKeys);
    const { order, cycleNodes, cyclePaths } = this.graph.topoSortAndDetectCycles(dirty);

    const updatedCells: string[] = [];
    const sideEffects: FormulaSideEffect[] = [];

    for (const key of order) {
      const entry = this.entries.get(key);
      if (!entry) {
        if (!this.spillOwners.has(key)) {
          this.values.delete(key);
        }
        updatedCells.push(key);
        continue;
      }

      // Clear any previous spill from this origin
      const oldSpills = this.clearSpillsFrom(key);
      for (const sp of oldSpills) updatedCells.push(sp);

      let nextVal: FormulaValue;
      if (!entry.isFormula) {
        nextVal = parseLiteralRaw(entry.raw);
      } else if (entry.parseError) {
        nextVal = entry.parseError;
      } else if (entry.ast) {
        const parsed = parseCellKey(key);
        nextVal = this.evalAst(
          entry.ast,
          parsed?.sheet ?? 'Sheet1',
          parsed?.cell ?? 'A1',
          sideEffects,
        );
      } else {
        nextVal = valEmpty();
      }

      if (nextVal.type === 'array') {
        const topLeft = nextVal.rows[0]?.[0] ?? valEmpty();
        this.values.set(key, topLeft);
        this.spillArrays.set(key, nextVal.rows);
        updatedCells.push(key);
        const origin = parseCellKey(key);
        if (origin) {
          const spilled = this.applySpill(key, origin.sheet, origin.row, origin.col, nextVal.rows);
          for (const sp of spilled) updatedCells.push(sp);
        }
      } else {
        this.values.set(key, nextVal);
        updatedCells.push(key);
      }
    }

    const cycleCells: string[] = [];
    for (const key of cycleNodes) {
      const chain = cyclePaths[key] ?? [];
      this.values.set(
        key,
        valErr('#CYCLE!', chain.length > 0 ? chain.join(' -> ') : undefined, chain),
      );
      cycleCells.push(key);
      updatedCells.push(key);
    }

    return {
      updatedCells,
      cycleCells,
      cyclePaths,
      sideEffects,
      durationMs: Math.max(0, performance.now() - startMs),
    };
  }

  private applySpill(
    originKey: string,
    sheet: string,
    startRow: number,
    startCol: number,
    rows: FormulaValue[][],
  ): string[] {
    const targets: string[] = [];
    for (let r = 0; r < rows.length; r++) {
      for (let c = 0; c < rows[r].length; c++) {
        if (r === 0 && c === 0) continue;
        const tk = makeCellKey(sheet, startRow + r, startCol + c);
        if (this.entries.has(tk)) continue; // Don't overwrite explicit user cells
        this.values.set(tk, rows[r][c]);
        this.spillOwners.set(tk, originKey);
        targets.push(tk);
      }
    }
    if (targets.length > 0) {
      this.spillTargets.set(originKey, targets);
    }
    return targets;
  }

  // -------------------------------------------------------------------------
  // AST Evaluation
  // -------------------------------------------------------------------------

  private evalAst(
    node: AstNode,
    currentSheet: string,
    currentCell: string,
    sideEffects: FormulaSideEffect[],
  ): FormulaValue {
    const ctx: EvalContext = {
      sheet: currentSheet,
      cell: currentCell,
      evalNode: (n) => this.evalAst(n, currentSheet, currentCell, sideEffects),
      evalRangeMatrix: (n) => this.evalRangeMatrix(n, currentSheet, currentCell, sideEffects),
      nextRandom: () => this.nextRandom(),
      now: () => this.now(),
      nextSynergyIndex: () => this.synergyCounter++,
      emitConfetti: () => {
        sideEffects.push({ type: 'trigger-confetti', sheet: currentSheet, cell: currentCell });
      },
    };

    switch (node.kind) {
      case 'number':
        return valNum(node.value);
      case 'string':
        return valText(node.value);
      case 'boolean':
        return valBool(node.value);
      case 'error':
        return valErr(node.code);
      case 'missing':
        return valEmpty();

      case 'cell': {
        const targetSheet = node.ref.sheet ?? currentSheet;
        if (node.ref.sheet !== undefined && !this.sheets.has(targetSheet)) {
          return valErr('#REF!', `Unknown sheet '${targetSheet}'.`);
        }
        const key = makeCellKey(targetSheet, node.ref.row, node.ref.col);
        return scalarize(this.values.get(key) ?? valEmpty());
      }

      case 'range': {
        const mat = this.evalRangeMatrix(node, currentSheet, currentCell, sideEffects);
        if (!Array.isArray(mat)) return mat;
        return mat.length === 1 && mat[0].length === 1 ? mat[0][0] : { type: 'array', rows: mat };
      }

      case 'name': {
        const target = this.namedRanges.get(node.name.toUpperCase());
        if (!target) {
          return valErr('#NAME?', `Unknown named range '${node.name}'.`);
        }
        const parsed = parseFormula(target);
        if (parsed.error || !parsed.ast) return valErr('#REF!');
        return this.evalAst(parsed.ast, currentSheet, currentCell, sideEffects);
      }

      case 'unary': {
        const operand = this.evalAst(node.operand, currentSheet, currentCell, sideEffects);
        const num = toNumber(operand);
        if (typeof num !== 'number') return num;
        return valNum(node.op === '-' ? -num : num);
      }

      case 'percent': {
        const operand = this.evalAst(node.operand, currentSheet, currentCell, sideEffects);
        const num = toNumber(operand);
        if (typeof num !== 'number') return num;
        return valNum(num / 100);
      }

      case 'binary':
        return this.evalBinary(node.op, node.left, node.right, currentSheet, currentCell, sideEffects);

      case 'call':
        return evaluateFunction(node.name, node.args, ctx);
    }
  }

  private evalRangeMatrix(
    node: AstNode,
    currentSheet: string,
    currentCell: string,
    sideEffects: FormulaSideEffect[],
  ): FormulaValue[][] | FormulaValue {
    if (node.kind === 'name') {
      const target = this.namedRanges.get(node.name.toUpperCase());
      if (!target) return valErr('#NAME?', `Unknown named range '${node.name}'.`);
      const parsed = parseFormula(target);
      if (parsed.error || !parsed.ast) return valErr('#REF!');
      return this.evalRangeMatrix(parsed.ast, currentSheet, currentCell, sideEffects);
    }

    if (node.kind === 'range') {
      const targetSheet = node.ref.sheet ?? currentSheet;
      if (node.ref.sheet !== undefined && !this.sheets.has(targetSheet)) {
        return valErr('#REF!', `Unknown sheet '${targetSheet}'.`);
      }
      const rowsCount = node.ref.end.row - node.ref.start.row + 1;
      const colsCount = node.ref.end.col - node.ref.start.col + 1;
      if (rowsCount * colsCount > MAX_RANGE_EVAL_CELLS) {
        return valErr('#NUM!', 'Range exceeds maximum evaluation limit (100,000 cells).');
      }
      const mat: FormulaValue[][] = [];
      for (let r = node.ref.start.row; r <= node.ref.end.row; r++) {
        const rowVals: FormulaValue[] = [];
        for (let c = node.ref.start.col; c <= node.ref.end.col; c++) {
          const key = makeCellKey(targetSheet, r, c);
          rowVals.push(scalarize(this.values.get(key) ?? valEmpty()));
        }
        mat.push(rowVals);
      }
      return mat;
    }

    // Element-wise binary comparison on range vs scalar (for FILTER(A2:B10, B2:B10>100))
    if (
      node.kind === 'binary' &&
      ['=', '<>', '<', '<=', '>', '>='].includes(node.op) &&
      (node.left.kind === 'range' || node.right.kind === 'range')
    ) {
      const leftMat = this.evalRangeMatrix(node.left, currentSheet, currentCell, sideEffects);
      if (!Array.isArray(leftMat) && isErrorVal(leftMat)) return leftMat;
      const rightMat = this.evalRangeMatrix(node.right, currentSheet, currentCell, sideEffects);
      if (!Array.isArray(rightMat) && isErrorVal(rightMat)) return rightMat;

      const lRows = Array.isArray(leftMat) ? leftMat : [[leftMat]];
      const rRows = Array.isArray(rightMat) ? rightMat : [[rightMat]];
      const rows = Math.max(lRows.length, rRows.length);
      const cols = Math.max(lRows[0]?.length ?? 1, rRows[0]?.length ?? 1);
      const out: FormulaValue[][] = [];
      for (let r = 0; r < rows; r++) {
        const row: FormulaValue[] = [];
        for (let c = 0; c < cols; c++) {
          const lv = lRows[r % lRows.length][c % lRows[0].length] ?? valEmpty();
          const rv = rRows[r % rRows.length][c % rRows[0].length] ?? valEmpty();
          row.push(applyComparison(node.op, lv, rv));
        }
        out.push(row);
      }
      return out;
    }

    const val = this.evalAst(node, currentSheet, currentCell, sideEffects);
    if (val.type === 'array') return val.rows;
    if (isErrorVal(val)) return val;
    return [[val]];
  }

  private evalBinary(
    op: string,
    leftNode: AstNode,
    rightNode: AstNode,
    currentSheet: string,
    currentCell: string,
    sideEffects: FormulaSideEffect[],
  ): FormulaValue {
    const left = this.evalAst(leftNode, currentSheet, currentCell, sideEffects);
    if (isErrorVal(left)) return left;
    const right = this.evalAst(rightNode, currentSheet, currentCell, sideEffects);
    if (isErrorVal(right)) return right;

    if (op === '&') {
      const lt = toText(left);
      if (typeof lt !== 'string') return lt;
      const rt = toText(right);
      if (typeof rt !== 'string') return rt;
      return valText(lt + rt);
    }

    if (op === '=' || op === '<>' || op === '<' || op === '<=' || op === '>' || op === '>=') {
      return applyComparison(op, left, right);
    }

    const ln = toNumber(left);
    if (typeof ln !== 'number') return ln;
    const rn = toNumber(right);
    if (typeof rn !== 'number') return rn;

    switch (op) {
      case '+':
        return valNum(ln + rn);
      case '-':
        return valNum(ln - rn);
      case '*':
        return valNum(ln * rn);
      case '/':
        if (rn === 0) return valErr('#DIV/0!');
        return valNum(ln / rn);
      case '^':
        return valNum(Math.pow(ln, rn));
      default:
        return valErr('#VALUE!', `Unknown operator '${op}'.`);
    }
  }
}

function applyComparison(op: string, left: FormulaValue, right: FormulaValue): FormulaValue {
  const cmp = compareValues(left, right);
  if (typeof cmp !== 'number') return cmp;
  switch (op) {
    case '=':
      return valBool(cmp === 0);
    case '<>':
      return valBool(cmp !== 0);
    case '<':
      return valBool(cmp < 0);
    case '<=':
      return valBool(cmp <= 0);
    case '>':
      return valBool(cmp > 0);
    case '>=':
      return valBool(cmp >= 0);
    default:
      return valErr('#VALUE!');
  }
}

function parseLiteralRaw(raw: string): FormulaValue {
  if (raw === '') return valEmpty();
  // Leading single quote forces literal text ('007)
  if (raw.startsWith("'")) return valText(raw.slice(1));
  const trimmed = raw.trim();
  if (trimmed === '') return valText(raw);
  const up = trimmed.toUpperCase();
  if (up === 'TRUE') return valBool(true);
  if (up === 'FALSE') return valBool(false);
  const num = parseNumericText(trimmed);
  if (num !== null) return valNum(num);
  return valText(raw);
}

/**
 * Convenience helper to evaluate an entire workbook in one call and return
 * both the live FormulaEngine instance and the RecalcReport.
 */
export function evaluateWorkbook(
  workbook: CellmateWorkbook,
  options?: FormulaEngineOptions,
): { engine: FormulaEngine; report: RecalcReport; displayMap: Map<string, string> } {
  const engine = new FormulaEngine(options);
  const report = engine.loadWorkbook(workbook);
  const displayMap = engine.getWorkbookDisplayMap(workbook);
  return { engine, report, displayMap };
}

export { formatA1 };
