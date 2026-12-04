import type { CellData, CellmateWorkbook, CellStyle } from '@/core/models';

export interface CellCoords {
  row: number;
  col: number;
}

export interface SelectionRange {
  anchor: CellCoords;
  focus: CellCoords;
}

export interface NormalizedRange {
  r1: number;
  c1: number;
  r2: number;
  c2: number;
}

export type FillDirection = 'down' | 'right' | 'up' | 'left';

export type PasteMode = 'all' | 'values' | 'format' | 'transpose';

export interface InternalClipboardCell {
  dRow: number;
  dCol: number;
  raw: string;
  evaluated: string;
  style?: CellStyle;
  note?: string;
}

export interface InternalClipboard {
  sheetName: string;
  originRow: number;
  originCol: number;
  rowCount: number;
  colCount: number;
  isCut: boolean;
  cells: InternalClipboardCell[];
}

export interface ContextMenuState {
  x: number;
  y: number;
  row: number;
  col: number;
  target: 'cell' | 'rowHeader' | 'colHeader';
}

export type DrawerMode =
  | 'none'
  | 'charts'
  | 'macros'
  | 'conditional'
  | 'versions'
  | 'namedRanges';

export interface ColumnFilterState {
  /** Allowed display values (lowercase trimmed). If undefined, column is unfiltered. */
  allowedValues: Set<string>;
}

export type ColumnFilterMap = Record<number, ColumnFilterState>;

export interface FindMatch {
  sheetIndex: number;
  row: number;
  col: number;
  ref: string;
}

export interface SelectionStats {
  count: number;
  numericCount: number;
  sum: number;
  avg: number;
  min: number;
  max: number;
}

export interface ConditionalEvalResult {
  bgColor?: string;
  textColor?: string;
  dataBarPercent?: number;
  dataBarColor?: string;
}

export interface HistorySnapshot {
  workbook: CellmateWorkbook;
  selection: SelectionRange;
}

export interface CellNoteEditorState {
  row: number;
  col: number;
  ref: string;
  note: string;
}

export interface ValidationEditorState {
  range: string;
  kind: 'none' | 'list' | 'number' | 'checkbox';
  optionsText: string;
  min: string;
  max: string;
}

export interface ChartSeriesData {
  name: string;
  color: string;
  values: number[];
}

export interface ExtractedChartData {
  labels: string[];
  series: ChartSeriesData[];
}

export interface CellPatchMap {
  [ref: string]: CellData | undefined;
}
