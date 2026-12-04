import { describe, expect, it } from 'vitest';
import type { CellmateWorkbook } from '@/core/models';
import {
  colIndexToLetter,
  colLetterToIndex,
  evaluateWorkbook,
  explainFormulaError,
  extractFormulaRefHighlights,
  FormulaEngine,
  FUNCTION_CATALOG,
  parseA1,
  searchFunctionCatalog,
  shiftFormulaForInsertDelete,
  shiftFormulaRefs,
  type FormulaValue,
} from './index';

function numVal(v: FormulaValue): number {
  expect(v.type).toBe('number');
  return (v as Extract<FormulaValue, { type: 'number' }>).value;
}

function textVal(v: FormulaValue): string {
  expect(v.type).toBe('text');
  return (v as Extract<FormulaValue, { type: 'text' }>).value;
}

function boolVal(v: FormulaValue): boolean {
  expect(v.type).toBe('boolean');
  return (v as Extract<FormulaValue, { type: 'boolean' }>).value;
}

describe('Formula Engine — Core Arithmetic, Precedence, DAG & Shifting', () => {
  it('handles column coordinates, A1 parsing, and ref shifting', () => {
    expect(colIndexToLetter(0)).toBe('A');
    expect(colIndexToLetter(25)).toBe('Z');
    expect(colIndexToLetter(26)).toBe('AA');
    expect(colLetterToIndex('AA')).toBe(26);
    expect(parseA1("'Q4 Budget'!$B$3")).toEqual({
      sheet: 'Q4 Budget',
      row: 2,
      col: 1,
      absRow: true,
      absCol: true,
    });

    expect(shiftFormulaRefs('=SUM(A1:$B$2, $C1, D$2) + LOG10(A1) & "A1"', 2, 1)).toBe(
      '=SUM(B3:$B$2, $C3, E$2) + LOG10(B3) & "A1"',
    );
    expect(shiftFormulaRefs('=A1', -1, 0)).toBe('=#REF!');
    expect(shiftFormulaForInsertDelete('=SUM(A2:A5)+B3', 'row', 2, 1)).toBe('=SUM(A2:A6)+B4');
    expect(shiftFormulaForInsertDelete('=B2+B3', 'row', 1, -1)).toBe('=#REF!+B2');

    const highlights = extractFormulaRefHighlights('=SUM(A1:B2)+C3+A1:B2', 'Sheet1');
    expect(highlights).toHaveLength(3);
    expect(highlights[0].colorIndex).toBe(highlights[2].colorIndex);
  });

  it('respects full Excel operator precedence, unary, right-associative ^, %, & and comparisons', () => {
    const eng = new FormulaEngine();
    expect(numVal(eng.evaluateAdHoc('=2+3*4'))).toBe(14);
    expect(numVal(eng.evaluateAdHoc('=2^3^2'))).toBe(512);
    expect(numVal(eng.evaluateAdHoc('=2^-3'))).toBeCloseTo(0.125, 10);
    expect(numVal(eng.evaluateAdHoc('=50% * 200'))).toBe(100);
    expect(textVal(eng.evaluateAdHoc('="Q" & 4 & " Plan"'))).toBe('Q4 Plan');
    expect(boolVal(eng.evaluateAdHoc('=10 <> 20'))).toBe(true);
    expect(boolVal(eng.evaluateAdHoc('="abc" = "ABC"'))).toBe(true);
  });

  it('tracks incremental DAG dependencies, detects exact #CYCLE! chain, and recovers automatically', () => {
    const eng = new FormulaEngine();
    eng.setCellsBatch([
      { sheet: 'Sheet1', cell: 'A1', raw: '10' },
      { sheet: 'Sheet1', cell: 'B1', raw: '=A1*2' },
      { sheet: 'Sheet1', cell: 'C1', raw: '=B1+5' },
    ]);
    expect(numVal(eng.getValue('Sheet1', 'C1'))).toBe(25);

    // Update A1 -> incremental update reaches B1 & C1
    const r1 = eng.setCell('Sheet1', 'A1', '20');
    expect(numVal(eng.getValue('Sheet1', 'C1'))).toBe(45);
    expect(r1.cycleCells).toHaveLength(0);

    // Introduce 3-cell cycle: A1 -> C1 -> B1 -> A1
    const r2 = eng.setCell('Sheet1', 'A1', '=C1+1');
    expect(r2.cycleCells.length).toBe(3);
    const aVal = eng.getValue('Sheet1', 'A1');
    expect(aVal.type).toBe('error');
    if (aVal.type === 'error') {
      expect(aVal.code).toBe('#CYCLE!');
      expect(aVal.cyclePath && aVal.cyclePath.length).toBeGreaterThanOrEqual(4);
      const explained = explainFormulaError('#CYCLE!', 'full', aVal.detail, aVal.cyclePath);
      expect(explained.formatted).toContain('recursive alignment meeting');
    }

    // Break cycle -> automatic recovery!
    const r3 = eng.setCell('Sheet1', 'A1', '100');
    expect(r3.cycleCells).toHaveLength(0);
    expect(numVal(eng.getValue('Sheet1', 'B1'))).toBe(200);
    expect(numVal(eng.getValue('Sheet1', 'C1'))).toBe(205);
  });

  it('evaluates cross-sheet references and named ranges', () => {
    const wb: CellmateWorkbook = {
      schemaVersion: 2,
      title: 'Budget',
      activeSheet: 0,
      namedRanges: { CoffeeBudget: "'Q4 Budget'!B2:B4" },
      sheets: [
        {
          id: 's1',
          name: 'Q4 Budget',
          rows: 20,
          cols: 10,
          freezeRows: 1,
          freezeCols: 0,
          cells: {
            B2: { raw: '120' },
            B3: { raw: '180' },
            B4: { raw: '300' },
          },
          colWidths: {},
          rowHeights: {},
          conditionalRules: [],
          validations: {},
          charts: [],
        },
        {
          id: 's2',
          name: 'Summary',
          rows: 20,
          cols: 10,
          freezeRows: 0,
          freezeCols: 0,
          cells: {
            A1: { raw: "=SUM('Q4 Budget'!B2:B4)" },
            A2: { raw: '=AVERAGE(CoffeeBudget)' },
          },
          colWidths: {},
          rowHeights: {},
          conditionalRules: [],
          validations: {},
          charts: [],
        },
      ],
      updatedAt: '2026-12-04T00:00:00Z',
    };

    const { engine } = evaluateWorkbook(wb);
    expect(numVal(engine.getValue('Summary', 'A1'))).toBe(600);
    expect(numVal(engine.getValue('Summary', 'A2'))).toBe(200);
  });
});

describe('Formula Engine — All 105+ Functions & Boredroom Specials', () => {
  it('catalog contains 105+ documented functions and supports search', () => {
    expect(FUNCTION_CATALOG.length).toBeGreaterThanOrEqual(105);
    const hits = searchFunctionCatalog('XLO');
    expect(hits[0]?.name).toBe('XLOOKUP');
  });

  it('evaluates Math, Stats, Criteria & New Statistical functions', () => {
    const eng = new FormulaEngine({ seed: 42n });
    eng.setCellsBatch([
      { sheet: 'S', cell: 'A1', raw: 'Coffee' },
      { sheet: 'S', cell: 'A2', raw: 'Snacks' },
      { sheet: 'S', cell: 'A3', raw: 'Coffee' },
      { sheet: 'S', cell: 'A4', raw: '' },
      { sheet: 'S', cell: 'B1', raw: '10' },
      { sheet: 'S', cell: 'B2', raw: '20' },
      { sheet: 'S', cell: 'B3', raw: '30' },
      { sheet: 'S', cell: 'B4', raw: '40' },
      { sheet: 'S', cell: 'C1', raw: '2' },
      { sheet: 'S', cell: 'C2', raw: '3' },
      { sheet: 'S', cell: 'C3', raw: '4' },
      { sheet: 'S', cell: 'C4', raw: '5' },
    ]);

    expect(numVal(eng.evaluateAdHoc('=SUM(B1:B4)', 'S'))).toBe(100);
    expect(numVal(eng.evaluateAdHoc('=AVERAGE(B1:B4)', 'S'))).toBe(25);
    expect(numVal(eng.evaluateAdHoc('=AVG(B1:B4)', 'S'))).toBe(25);
    expect(numVal(eng.evaluateAdHoc('=MIN(B1:B4)', 'S'))).toBe(10);
    expect(numVal(eng.evaluateAdHoc('=MAX(B1:B4)', 'S'))).toBe(40);
    expect(numVal(eng.evaluateAdHoc('=COUNT(B1:B4)', 'S'))).toBe(4);
    expect(numVal(eng.evaluateAdHoc('=COUNTA(A1:A4)', 'S'))).toBe(3);
    expect(numVal(eng.evaluateAdHoc('=COUNTBLANK(A1:A4)', 'S'))).toBe(1);
    expect(numVal(eng.evaluateAdHoc('=MEDIAN(B1:B4)', 'S'))).toBe(25);
    expect(numVal(eng.evaluateAdHoc('=PRODUCT(C1:C3)', 'S'))).toBe(24);
    expect(numVal(eng.evaluateAdHoc('=ROUND(3.14159, 2)', 'S'))).toBe(3.14);
    expect(numVal(eng.evaluateAdHoc('=ROUNDUP(3.11, 1)', 'S'))).toBe(3.2);
    expect(numVal(eng.evaluateAdHoc('=ROUNDDOWN(3.99, 1)', 'S'))).toBe(3.9);
    expect(numVal(eng.evaluateAdHoc('=ABS(-7) + SQRT(9) + POWER(2,3) + MOD(10,3)', 'S'))).toBe(19);
    expect(numVal(eng.evaluateAdHoc('=FLOOR(27,5) + CEILING(23,5) + INT(4.9) + SIGN(-5)', 'S'))).toBe(53);
    expect(numVal(eng.evaluateAdHoc('=LOG(8,2) + LOG10(100) + ROUND(LN(EXP(3)),0)', 'S'))).toBe(8);
    expect(numVal(eng.evaluateAdHoc('=PI()', 'S'))).toBeCloseTo(Math.PI, 10);
    expect(numVal(eng.evaluateAdHoc('=SUMIF(A1:A4, "Cof*", B1:B4)', 'S'))).toBe(40);
    expect(numVal(eng.evaluateAdHoc('=COUNTIF(B1:B4, ">=20")', 'S'))).toBe(3);
    expect(numVal(eng.evaluateAdHoc('=AVERAGEIF(A1:A4, "Coffee", B1:B4)', 'S'))).toBe(20);
    expect(numVal(eng.evaluateAdHoc('=SUMIFS(B1:B4, A1:A4, "Coffee", C1:C4, ">2")', 'S'))).toBe(30);
    expect(numVal(eng.evaluateAdHoc('=COUNTIFS(A1:A4, "Coffee", C1:C4, ">=2")', 'S'))).toBe(2);
    expect(numVal(eng.evaluateAdHoc('=SUMPRODUCT(B1:B4, C1:C4)', 'S'))).toBe(400);
    expect(numVal(eng.evaluateAdHoc('=STDEV.S(B1:B4)', 'S'))).toBeCloseTo(12.909944, 4);
    expect(numVal(eng.evaluateAdHoc('=STDEV.P(B1:B4)', 'S'))).toBeCloseTo(11.180339, 4);
    expect(numVal(eng.evaluateAdHoc('=VAR.S(B1:B4)', 'S'))).toBeCloseTo(166.66666, 4);
    expect(numVal(eng.evaluateAdHoc('=VAR.P(B1:B4)', 'S'))).toBeCloseTo(125, 4);
    expect(numVal(eng.evaluateAdHoc('=PERCENTILE(B1:B4, 0.5)', 'S'))).toBe(25);
    expect(numVal(eng.evaluateAdHoc('=RANK(30, B1:B4)', 'S'))).toBe(2);
    expect(numVal(eng.evaluateAdHoc('=RANK(30, B1:B4, 1)', 'S'))).toBe(3);
    const rb = numVal(eng.evaluateAdHoc('=RANDBETWEEN(5, 10)', 'S'));
    expect(rb).toBeGreaterThanOrEqual(5);
    expect(rb).toBeLessThanOrEqual(10);
  });

  it('evaluates Logic (including lazy short-circuit), Lookup, Text & REGEXMATCH', () => {
    const eng = new FormulaEngine();
    eng.setCellsBatch([
      { sheet: 'S', cell: 'A1', raw: 'Alpha' },
      { sheet: 'S', cell: 'B1', raw: '100' },
      { sheet: 'S', cell: 'A2', raw: 'Beta' },
      { sheet: 'S', cell: 'B2', raw: '200' },
      { sheet: 'S', cell: 'A3', raw: 'Gamma' },
      { sheet: 'S', cell: 'B3', raw: '300' },
    ]);

    // Lazy IF prevents #DIV/0!
    expect(numVal(eng.evaluateAdHoc('=IF(0=0, 42, 1/0)', 'S'))).toBe(42);
    expect(textVal(eng.evaluateAdHoc('=IFS(FALSE, "a", TRUE, "b")', 'S'))).toBe('b');
    expect(textVal(eng.evaluateAdHoc('=IFERROR(1/0, "safe")', 'S'))).toBe('safe');
    expect(textVal(eng.evaluateAdHoc('=IFNA(#N/A, "found")', 'S'))).toBe('found');
    expect(boolVal(eng.evaluateAdHoc('=AND(TRUE, 1, NOT(FALSE))', 'S'))).toBe(true);
    expect(boolVal(eng.evaluateAdHoc('=OR(FALSE, TRUE)', 'S'))).toBe(true);
    expect(boolVal(eng.evaluateAdHoc('=XOR(TRUE, FALSE)', 'S'))).toBe(true);
    expect(textVal(eng.evaluateAdHoc('=SWITCH("B", "A", "one", "B", "two", "other")', 'S'))).toBe('two');
    expect(textVal(eng.evaluateAdHoc('=CHOOSE(2, "x", "y", "z")', 'S'))).toBe('y');
    expect(boolVal(eng.evaluateAdHoc('=ISNUMBER(42)', 'S'))).toBe(true);
    expect(boolVal(eng.evaluateAdHoc('=ISTEXT("hi")', 'S'))).toBe(true);
    expect(boolVal(eng.evaluateAdHoc('=ISERROR(1/0)', 'S'))).toBe(true);
    expect(boolVal(eng.evaluateAdHoc('=ISLOGICAL(TRUE())', 'S'))).toBe(true);

    // Lookup
    expect(numVal(eng.evaluateAdHoc('=VLOOKUP("Beta", A1:B3, 2, FALSE)', 'S'))).toBe(200);
    expect(textVal(eng.evaluateAdHoc('=HLOOKUP("Alpha", A1:B3, 2, FALSE)', 'S'))).toBe('Beta');
    expect(numVal(eng.evaluateAdHoc('=XLOOKUP("Gamma", A1:A3, B1:B3, 0)', 'S'))).toBe(300);
    expect(textVal(eng.evaluateAdHoc('=XLOOKUP("Missing", A1:A3, B1:B3, "Nope")', 'S'))).toBe('Nope');
    expect(numVal(eng.evaluateAdHoc('=XLOOKUP("B*", A1:A3, B1:B3, , 2)', 'S'))).toBe(200);
    expect(numVal(eng.evaluateAdHoc('=INDEX(A1:B3, MATCH("Gamma", A1:A3, 0), 2)', 'S'))).toBe(300);

    // Text
    expect(textVal(eng.evaluateAdHoc('=TEXTJOIN("-", TRUE, A1:A3)', 'S'))).toBe('Alpha-Beta-Gamma');
    expect(textVal(eng.evaluateAdHoc('=PROPER(TRIM("  hello   boredroom  "))', 'S'))).toBe('Hello Boredroom');
    expect(textVal(eng.evaluateAdHoc('=SUBSTITUTE("a-b-a", "a", "z", 2)', 'S'))).toBe('a-b-z');
    expect(numVal(eng.evaluateAdHoc('=FIND("B", "aBc")', 'S'))).toBe(2);
    expect(numVal(eng.evaluateAdHoc('=SEARCH("b*", "aBc")', 'S'))).toBe(2);
    expect(textVal(eng.evaluateAdHoc('=TEXT(1234.5, "$#,##0.00")', 'S'))).toBe('$1,234.50');
    expect(numVal(eng.evaluateAdHoc('=VALUE("$1,250.50")', 'S'))).toBe(1250.5);
    expect(boolVal(eng.evaluateAdHoc('=REGEXMATCH("Q4-2026", "^Q[1-4]-\\d{4}$")', 'S'))).toBe(true);
    expect(boolVal(eng.evaluateAdHoc('=REGEXMATCH("nope", "^Q[1-4]")', 'S'))).toBe(false);
  });

  it('evaluates Date, Financial (incl. IRR, DATEDIF, NETWORKDAYS), Dynamic Arrays, SPARKLINE & Boredroom Specials', () => {
    const fixed = new Date(2026, 11, 4, 10, 30, 0); // Dec 4, 2026
    const eng = new FormulaEngine({ fixedNow: () => fixed });

    expect(numVal(eng.evaluateAdHoc('=YEAR(TODAY())'))).toBe(2026);
    expect(numVal(eng.evaluateAdHoc('=MONTH(TODAY())'))).toBe(12);
    expect(numVal(eng.evaluateAdHoc('=DAY(TODAY())'))).toBe(4);
    expect(numVal(eng.evaluateAdHoc('=DATEDIF(DATE(2024,1,15), DATE(2026,4,20), "Y")'))).toBe(2);
    expect(numVal(eng.evaluateAdHoc('=DATEDIF(DATE(2024,1,15), DATE(2026,4,20), "M")'))).toBe(27);
    // Mon Dec 7 2026 to Fri Dec 11 2026 = 5 working days
    expect(numVal(eng.evaluateAdHoc('=NETWORKDAYS(DATE(2026,12,7), DATE(2026,12,11))'))).toBe(5);

    // Financial
    expect(numVal(eng.evaluateAdHoc('=PMT(0.06/12, 12, 1200)'))).toBeCloseTo(-103.2797, 3);
    expect(numVal(eng.evaluateAdHoc('=NPV(0.1, 110, 121)'))).toBeCloseTo(200, 6);
    expect(numVal(eng.evaluateAdHoc('=RATE_SIMPLE(1000, 1200, 4)'))).toBeCloseTo(0.05, 6);

    eng.setCellsBatch([
      { sheet: 'Fin', cell: 'A1', raw: '-1000' },
      { sheet: 'Fin', cell: 'A2', raw: '400' },
      { sheet: 'Fin', cell: 'A3', raw: '400' },
      { sheet: 'Fin', cell: 'A4', raw: '400' },
      { sheet: 'Fin', cell: 'B1', raw: '=IRR(A1:A4)' },
      { sheet: 'Fin', cell: 'C1', raw: '=SPARKLINE(A1:A4, "column", "#1D9A6C")' },
    ]);
    expect(numVal(eng.getValue('Fin', 'B1'))).toBeCloseTo(0.09701, 3);
    const sp = eng.getValue('Fin', 'C1');
    expect(sp.type).toBe('sparkline');
    if (sp.type === 'sparkline') {
      expect(sp.meta.kind).toBe('column');
      expect(sp.meta.values).toEqual([-1000, 400, 400, 400]);
    }

    // Dynamic arrays + spill
    eng.setCellsBatch([
      { sheet: 'Arr', cell: 'A1', raw: 'B' },
      { sheet: 'Arr', cell: 'A2', raw: 'A' },
      { sheet: 'Arr', cell: 'A3', raw: 'B' },
      { sheet: 'Arr', cell: 'B1', raw: '30' },
      { sheet: 'Arr', cell: 'B2', raw: '10' },
      { sheet: 'Arr', cell: 'B3', raw: '50' },
      { sheet: 'Arr', cell: 'D1', raw: '=UNIQUE(A1:A3)' },
      { sheet: 'Arr', cell: 'F1', raw: '=SORT(B1:B3, 1, -1)' },
      { sheet: 'Arr', cell: 'H1', raw: '=FILTER(A1:B3, B1:B3>20)' },
      { sheet: 'Arr', cell: 'K1', raw: '=SEQUENCE(3, 1, 10, 5)' },
      { sheet: 'Arr', cell: 'M1', raw: '=TRANSPOSE(K1:K3)' },
    ]);
    expect(textVal(eng.getValue('Arr', 'D2'))).toBe('A');
    expect(numVal(eng.getValue('Arr', 'F1'))).toBe(50);
    expect(numVal(eng.getValue('Arr', 'F3'))).toBe(10);
    expect(numVal(eng.getValue('Arr', 'I2'))).toBe(50);
    expect(numVal(eng.getValue('Arr', 'K3'))).toBe(20);
    expect(numVal(eng.getValue('Arr', 'O1'))).toBe(20);

    // Boredroom Specials + =CONFETTI() side effect
    expect(numVal(eng.evaluateAdHoc('=MEANING()'))).toBe(42);
    expect(numVal(eng.evaluateAdHoc('=COFFEENEEDED(8)'))).toBe(6);
    expect(numVal(eng.evaluateAdHoc('=MEETINGCOST(6, 1.5, 100)'))).toBe(900);
    expect(textVal(eng.evaluateAdHoc('=SYNERGY()')).length).toBeGreaterThan(10);

    const confettiReport = eng.setCell('Fun', 'A1', '=CONFETTI()');
    expect(textVal(eng.getValue('Fun', 'A1'))).toContain('Celebrated');
    expect(confettiReport.sideEffects).toEqual([
      { type: 'trigger-confetti', sheet: 'Fun', cell: 'A1' },
    ]);
  });
});
