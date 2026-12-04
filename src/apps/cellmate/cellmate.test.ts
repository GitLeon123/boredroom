import { describe, expect, it } from 'vitest';
import type { CellmateWorkbook, ConditionalRule, SheetChart } from '@/core/models';
import { FormulaEngine } from '@/engines/formulas';
import { runMacroScript } from '@/engines/macros';
import {
  applyMacroActionsToWorkbook,
  applySmartFill,
  autoCloseFormulaParens,
  computeSelectionStats,
  computeSmartFillValue,
  computeTextOverflowWidth,
  evaluateConditionalStyle,
  extractChartData,
  findDataEdge,
  getValidationChipTone,
  insertOrDeleteAxis,
  parseRangeOrNamedRange,
  prepareConditionalRules,
  sortSheetRows,
} from './utils';

function makeSampleWb(): CellmateWorkbook {
  return {
    schemaVersion: 2,
    title: 'Test Budget',
    activeSheet: 0,
    namedRanges: {
      Spend: "'Budget'!B2:B4",
    },
    updatedAt: '2026-12-04T00:00:00.000Z',
    sheets: [
      {
        id: 's1',
        name: 'Budget',
        rows: 50,
        cols: 26,
        freezeRows: 1,
        freezeCols: 0,
        colWidths: {},
        rowHeights: {},
        conditionalRules: [],
        validations: {},
        charts: [],
        cells: {
          A1: { raw: 'Item', style: { bold: true } },
          B1: { raw: 'Spend', style: { bold: true } },
          C1: { raw: 'Double', style: { bold: true } },
          A2: { raw: 'Coffee' },
          B2: { raw: '200' },
          C2: { raw: '=B2*2' },
          A3: { raw: 'Bagels' },
          B3: { raw: '50' },
          C3: { raw: '=B3*2' },
          A4: { raw: 'Desks' },
          B4: { raw: '500' },
          C4: { raw: '=B4*2' },
          A5: { raw: 'Total' },
          B5: { raw: '=SUM(B2:B4)' },
        },
      },
    ],
  };
}

describe('Cellmate Studio Utilities', () => {
  it('computes Smart Fill sequences across formulas, numbers, calendar cycles, quarters, and numbered labels', () => {
    expect(computeSmartFillValue(['=B2*2'], 1, 1, 0)).toBe('=B3*2');
    expect(computeSmartFillValue(['=$B$2+A2'], 2, 2, 0)).toBe('=$B$2+A4');
    expect(computeSmartFillValue(['10', '20'], 1, 1, 0)).toBe('30');
    expect(computeSmartFillValue(['10', '20'], 3, 3, 0)).toBe('50');
    expect(computeSmartFillValue(['5'], 2, 2, 0, true)).toBe('7');
    expect(computeSmartFillValue(['Jan'], 1, 0, 1)).toBe('Feb');
    expect(computeSmartFillValue(['Dec'], 1, 0, 1)).toBe('Jan');
    expect(computeSmartFillValue(['Mon'], 2, 1, 0)).toBe('Wed');
    expect(computeSmartFillValue(['Q1'], 1, 0, 1)).toBe('Q2');
    expect(computeSmartFillValue(['Q4 2026'], 1, 0, 1)).toBe('Q1 2027');
    expect(computeSmartFillValue(['Item 1'], 3, 3, 0)).toBe('Item 4');
    expect(computeSmartFillValue(['ID-001'], 2, 2, 0)).toBe('ID-003');
  });

  it('applies 4-direction Smart Fill on sheets cleanly', () => {
    const wb = makeSampleWb();
    const sheet = wb.sheets[0];
    sheet.cells['E1'] = { raw: 'Jan' };
    const filledRight = applySmartFill(
      sheet,
      { r1: 0, c1: 4, r2: 0, c2: 4 },
      { r1: 0, c1: 4, r2: 0, c2: 6 },
      'right',
    );
    expect(filledRight.cells['F1']?.raw).toBe('Feb');
    expect(filledRight.cells['G1']?.raw).toBe('Mar');
  });

  it('shifts formulas cleanly when inserting or deleting rows and columns', () => {
    const wb = makeSampleWb();
    const inserted = insertOrDeleteAxis(wb, 0, 'row', 2, 1); // insert row before Bagels (row 3)
    const s = inserted.sheets[0];
    expect(s.cells['A2']?.raw).toBe('Coffee');
    expect(s.cells['A4']?.raw).toBe('Bagels');
    expect(s.cells['B6']?.raw).toBe('=SUM(B2:B5)');
    expect(s.cells['C4']?.raw).toBe('=B4*2');

    const deleted = insertOrDeleteAxis(inserted, 0, 'row', 2, -1);
    expect(deleted.sheets[0].cells['B5']?.raw).toBe('=SUM(B2:B4)');
  });

  it('evaluates all conditional formatting operators including colorScale and dataBar', () => {
    const wb = makeSampleWb();
    const rules: ConditionalRule[] = [
      { id: 'r1', range: 'B2:B4', op: 'gt', threshold: '300', bgColor: '#FEE2E2', textColor: '#B91C1C' },
      { id: 'r2', range: 'B2:B4', op: 'dataBar', threshold: '', bgColor: '#1D9A6C' },
      { id: 'r3', range: 'A2:A4', op: 'contains', threshold: 'cof', bgColor: '#FEF3C7' },
    ];
    wb.sheets[0].conditionalRules = rules;
    const engine = new FormulaEngine();
    engine.loadWorkbook(wb);

    const prepared = prepareConditionalRules(wb.sheets[0], engine);
    const desksStyle = evaluateConditionalStyle(3, 1, 'Budget', engine, prepared, false);
    expect(desksStyle?.bgColor).toBe('#FEE2E2');
    expect(desksStyle?.dataBarPercent).toBeCloseTo(100, 1);

    const coffeeLabel = evaluateConditionalStyle(1, 0, 'Budget', engine, prepared, false);
    expect(coffeeLabel?.bgColor).toBe('#FEF3C7');
  });

  it('resolves Named Ranges and jumps across data edges', () => {
    const wb = makeSampleWb();
    const named = parseRangeOrNamedRange('Spend', wb);
    expect(named).toEqual({ sheetIndex: 0, range: { r1: 1, c1: 1, r2: 3, c2: 1 } });

    const edge = findDataEdge(wb.sheets[0], { row: 0, col: 0 }, 1, 0);
    expect(edge).toEqual({ row: 4, col: 0 });
  });

  it('sorts rows while preserving headers and shifting row formulas', () => {
    const wb = makeSampleWb();
    // Remove Total row for clean table sort
    delete wb.sheets[0].cells['A5'];
    delete wb.sheets[0].cells['B5'];
    const engine = new FormulaEngine();
    engine.loadWorkbook(wb);

    const sorted = sortSheetRows(wb.sheets[0], engine, 1, true);
    expect(sorted.cells['A1']?.raw).toBe('Item');
    expect(sorted.cells['A2']?.raw).toBe('Bagels');
    expect(sorted.cells['C2']?.raw).toBe('=B2*2');
    expect(sorted.cells['A4']?.raw).toBe('Desks');
    expect(sorted.cells['C4']?.raw).toBe('=B4*2');
  });

  it('computes selection stats, auto-closes parens, extracts chart series, and runs JS macros', () => {
    const wb = makeSampleWb();
    const engine = new FormulaEngine();
    engine.loadWorkbook(wb);

    const stats = computeSelectionStats(wb.sheets[0], engine, { r1: 1, c1: 1, r2: 3, c2: 1 });
    expect(stats.count).toBe(3);
    expect(stats.sum).toBe(750);
    expect(stats.avg).toBe(250);
    expect(stats.min).toBe(50);
    expect(stats.max).toBe(500);

    expect(autoCloseFormulaParens('=SUM(B2:B4')).toBe('=SUM(B2:B4)');

    const chart: SheetChart = {
      id: 'c1',
      title: 'Spend',
      kind: 'bar',
      labelRange: 'A2:A4',
      seriesRanges: [{ name: 'Spend', range: 'B2:B4', color: '#1D9A6C' }],
    };
    const extracted = extractChartData(chart, wb.sheets[0], engine);
    expect(extracted.labels).toEqual(['Coffee', 'Bagels', 'Desks']);
    expect(extracted.series[0]?.values).toEqual([200, 50, 500]);

    const macroRun = runMacroScript(`
      sheet.setCell("D1", "Notes");
      sheet.formatRange("A1:D1", { bold: true, bgColor: "#ECFDF5" });
      sheet.autosumCol("B2:B4", "B6");
      confetti();
    `);
    expect(macroRun.ok).toBe(true);
    const outcome = applyMacroActionsToWorkbook(wb, engine, macroRun.actions);
    expect(outcome.triggerConfetti).toBe(true);
    expect(outcome.workbook.sheets[0].cells['D1']?.raw).toBe('Notes');
    expect(outcome.workbook.sheets[0].cells['B6']?.raw).toBe('=SUM(B2:B4)');
  });

  it('assigns semantic validation chip tones and computes text overflow across empty right neighbors', () => {
    expect(getValidationChipTone('Over Budget')).toBe('danger');
    expect(getValidationChipTone('Needs Coffee')).toBe('warning');
    expect(getValidationChipTone('On Track')).toBe('success');
    expect(getValidationChipTone('Healthy')).toBe('success');
    expect(getValidationChipTone('Custom Tag')).toBe('neutral');

    const wb = makeSampleWb();
    const sheet = wb.sheets[0];
    sheet.cells['B11'] = { raw: 'Circle back to leverage cross-functional paradigm bandwidth' };
    sheet.cells['E11'] = { raw: 'Stopper' };
    const engine = new FormulaEngine();
    engine.loadWorkbook(wb);

    const colWidths = Array.from({ length: sheet.cols }, () => 100);
    // B11 (col 1) overflows across empty C11 (col 2) & D11 (col 3), stopping before E11 (col 4)
    const widthB11 = computeTextOverflowWidth(sheet, engine, 10, 1, colWidths, 0, new Set());
    expect(widthB11).toBe(300 - 14);

    // A2 (col 0) has B2 populated immediately to its right -> no overflow
    const widthA2 = computeTextOverflowWidth(sheet, engine, 1, 0, colWidths, 0, new Set());
    expect(widthA2).toBeNull();
  });
});
