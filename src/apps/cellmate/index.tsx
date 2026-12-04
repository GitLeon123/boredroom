import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  Bookmark,
  Columns2,
  Download,
  FilePlus2,
  FileSpreadsheet,
  FileText,
  FileUp,
  History,
  Mail,
  Plus,
  Rows2,
  Save,
  Search,
  Sigma,
  Sparkles,
  Upload,
} from 'lucide-react';
import {
  cleanDisplayName,
  copyToClipboard,
  isEditableElement,
  nowIso,
  triggerDownloadBytes,
  triggerDownloadText,
  uid,
  type CellData,
  type CellmateWorkbook,
  type CellStyle,
  type CellValidation,
  type ConditionalRule,
  type CrossAppIntent,
  type SavedMacro,
  type SheetChart,
  type SpreadsheetSheet,
} from '@/core';
import { AppHeader, EmptyState, Popover, VersionHistoryDrawer } from '@/components';
import { buildBlankWorkbook, useAppDocument, useIntentConsumer, useWorkspace } from '@/storage';
import {
  colIndexToLetter,
  extractFormulaRefHighlights,
  formatA1,
  FormulaEngine,
  parseRangeA1,
  shiftFormulaRefs,
  type RecalcReport,
} from '@/engines/formulas';
import {
  getStarterMacroById,
  MacroRecorder,
  runMacroScript,
  STARTER_MACROS,
  type MacroRunResult,
} from '@/engines/macros';
import {
  exportWorkbookToXlsx,
  importWorkbookFromXlsx,
  parseDelimited,
  serializeTsv,
  sheetToCsv,
  workbookFromCsv,
} from '@/engines/ooxml';
import { generateCellmatePdf } from '@/engines/pdf';
import './cellmate.css';
import type {
  CellCoords,
  CellNoteEditorState,
  ColumnFilterMap,
  ContextMenuState,
  DrawerMode,
  FillDirection,
  FindMatch,
  HistorySnapshot,
  InternalClipboard,
  NormalizedRange,
  PasteMode,
  SelectionRange,
  ValidationEditorState,
} from './types';
import {
  applyMacroActionsToWorkbook,
  applySmartFill,
  autoCloseFormulaParens,
  canAcceptFormulaCellClick,
  clampCoords,
  cloneWorkbook,
  computeSelectionStats,
  DEFAULT_COL_WIDTH,
  DEFAULT_ROW_HEIGHT,
  estimateColumnAutoWidth,
  extractChartData,
  findDataEdge,
  formatRangeA1,
  formatRefForSheet,
  getPopulatedBounds,
  getVisibleRowIndices,
  inferChartFromSelection,
  insertOrDeleteAxis,
  MAX_GRID_COLS,
  MAX_GRID_ROWS,
  normalizeRange,
  parseRangeOrNamedRange,
  sortSheetRows,
} from './utils';
import { CellmateToolbar } from './components/CellmateToolbar';
import { ColumnFilterPopover } from './components/ColumnFilterPopover';
import { ContextMenu } from './components/ContextMenu';
import { StudioDrawers } from './components/Drawers';
import { FindReplaceBar } from './components/FindReplaceBar';
import { FormulaBar } from './components/FormulaBar';
import { CellNoteModal, DataValidationModal } from './components/NoteValidationModals';
import { SheetFooter } from './components/SheetFooter';
import { VirtualizedGrid } from './components/VirtualizedGrid';

const MAX_HISTORY = 50;

export default function CellmateApp() {
  const {
    drive,
    files,
    route,
    settings,
    openApp,
    createBlankFile,
    loadSampleForApp,
    refreshIndex,
    showToast,
    triggerConfetti,
    dispatchIntent,
  } = useWorkspace();

  const cellmateFiles = useMemo(
    () => files.filter((f) => f.app === 'cellmate' && !f.trashed && !f.hidden),
    [files],
  );

  const routeFileId = route.kind === 'app' && route.app === 'cellmate' ? route.fileId : undefined;
  const activeFileId = routeFileId ?? cellmateFiles[0]?.id ?? null;

  const {
    data: workbook,
    loading,
    saving,
    setData: setWorkbookDoc,
    flush,
    reload,
  } = useAppDocument<CellmateWorkbook>(activeFileId, 320);

  // Formula engine & incremental version ticker
  const engineRef = useRef<FormulaEngine>(new FormulaEngine());
  const [engineVersion, setEngineVersion] = useState(0);
  const loadedDocKeyRef = useRef<string | null>(null);

  // Selection & editing state
  const [selection, setSelection] = useState<SelectionRange>({
    anchor: { row: 0, col: 0 },
    focus: { row: 0, col: 0 },
  });
  const [editingCell, setEditingCell] = useState<CellCoords | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const formulaCaretRef = useRef<number>(0);
  const formulaDragSpanRef = useRef<{
    start: number;
    end: number;
    anchorRow: number;
    anchorCol: number;
  } | null>(null);
  const isSelectingRef = useRef(false);
  const isFormulaDraggingRef = useRef(false);
  const tabOriginColRef = useRef<number | null>(null);
  const selectAllStageRef = useRef(0);

  // Clipboard & Format Painter
  const [clipboard, setClipboard] = useState<InternalClipboard | null>(null);
  const lastCopiedTsvRef = useRef<string>('');
  const [formatPainterStyle, setFormatPainterStyle] = useState<CellStyle | null>(null);

  // Undo / Redo 50-step stacks
  const undoStackRef = useRef<HistorySnapshot[]>([]);
  const redoStackRef = useRef<HistorySnapshot[]>([]);
  const [historyMeta, setHistoryMeta] = useState({ canUndo: false, canRedo: false });

  // Drawers, Popovers, Modals, Find & Filter
  const [drawer, setDrawer] = useState<DrawerMode>('none');
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [filtersEnabled, setFiltersEnabled] = useState(false);
  const [globalFilterQuery, setGlobalFilterQuery] = useState('');
  const [columnFilters, setColumnFilters] = useState<ColumnFilterMap>({});
  const [colFilterPopup, setColFilterPopup] = useState<{ col: number; x: number; y: number } | null>(
    null,
  );
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [replaceText, setReplaceText] = useState('');
  const [showReplace, setShowReplace] = useState(false);
  const [matchCase, setMatchCase] = useState(false);
  const [searchFormulas, setSearchFormulas] = useState(false);
  const [activeMatchIndex, setActiveMatchIndex] = useState(0);
  const [noteModal, setNoteModal] = useState<CellNoteEditorState | null>(null);
  const [validationModal, setValidationModal] = useState<ValidationEditorState | null>(null);

  // Macros & Recorder
  const recorderRef = useRef<MacroRecorder>(new MacroRecorder());
  const [isRecordingMacro, setIsRecordingMacro] = useState(false);
  const [recordedStepCount, setRecordedStepCount] = useState(0);
  const [macroScript, setMacroScript] = useState<string>(STARTER_MACROS[0]?.script ?? '');
  const [macroResult, setMacroResult] = useState<MacroRunResult | null>(null);
  const pendingMacroIntentRef = useRef<{ script?: string; macroId?: string } | null>(null);

  // Refs
  const rootRef = useRef<HTMLDivElement | null>(null);
  const gridScrollRef = useRef<HTMLDivElement | null>(null);
  const formulaInputRef = useRef<HTMLInputElement | null>(null);
  const inlineInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const renameTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Active sheet & normalized selection
  const activeSheetIndex = workbook
    ? Math.max(0, Math.min(workbook.sheets.length - 1, workbook.activeSheet))
    : 0;
  const activeSheet: SpreadsheetSheet | null = workbook?.sheets[activeSheetIndex] ?? null;
  const normSel = useMemo(() => normalizeRange(selection), [selection]);
  const activeCell = selection.anchor;
  const isDark = settings.theme === 'dark';

  // Sync FormulaEngine when workbook switches or reloads from storage
  useEffect(() => {
    if (!workbook || !activeFileId) return;
    const loadKey = `${activeFileId}:${workbook.sheets.length}:${workbook.updatedAt}`;
    if (loadedDocKeyRef.current !== loadKey) {
      loadedDocKeyRef.current = loadKey;
      engineRef.current.loadWorkbook(workbook);
      setEngineVersion((v) => v + 1);
    }
  }, [workbook, activeFileId]);

  // Reset per-file ephemeral UI state when activeFileId changes
  useEffect(() => {
    undoStackRef.current = [];
    redoStackRef.current = [];
    setHistoryMeta({ canUndo: false, canRedo: false });
    setSelection({ anchor: { row: 0, col: 0 }, focus: { row: 0, col: 0 } });
    setEditingCell(null);
    setEditDraft('');
    setColumnFilters({});
    setGlobalFilterQuery('');
    setContextMenu(null);
    setColFilterPopup(null);
    setFormatPainterStyle(null);
    loadedDocKeyRef.current = null;
  }, [activeFileId]);

  const formatPainterStyleRef = useRef<CellStyle | null>(null);
  formatPainterStyleRef.current = formatPainterStyle;
  const normSelRef = useRef(normSel);
  normSelRef.current = normSel;

  // Process formula side effects (e.g. =CONFETTI())
  const handleRecalcSideEffects = useCallback(
    (report: RecalcReport) => {
      if (report.sideEffects.some((s) => s.type === 'trigger-confetti')) {
        triggerConfetti();
        showToast('Confetti deployed!', {
          level: 'success',
          quip: 'Finance approved this confetti expenditure retroactively.',
        });
      }
    },
    [triggerConfetti, showToast],
  );

  // Atomic Undoable Workbook Mutator
  const commitWorkbook = useCallback(
    (
      updater: (wb: CellmateWorkbook) => CellmateWorkbook,
      opts?: {
        incrementalCells?: { sheet: string; cell: string; raw: string }[];
        skipHistory?: boolean;
        nextSelection?: SelectionRange;
      },
    ) => {
      if (!workbook) return;
      if (!opts?.skipHistory) {
        undoStackRef.current.push({
          workbook: cloneWorkbook(workbook),
          selection,
        });
        if (undoStackRef.current.length > MAX_HISTORY) {
          undoStackRef.current.shift();
        }
        redoStackRef.current = [];
        setHistoryMeta({ canUndo: undoStackRef.current.length > 0, canRedo: false });
      }

      const nextWb = { ...updater(workbook), updatedAt: nowIso() };
      loadedDocKeyRef.current = activeFileId
        ? `${activeFileId}:${nextWb.sheets.length}:${nextWb.updatedAt}`
        : null;

      let report: RecalcReport;
      if (opts?.incrementalCells && opts.incrementalCells.length > 0) {
        report = engineRef.current.setCellsBatch(opts.incrementalCells);
      } else {
        report = engineRef.current.loadWorkbook(nextWb);
      }
      setEngineVersion((v) => v + 1);
      handleRecalcSideEffects(report);

      setWorkbookDoc(nextWb);
      if (opts?.nextSelection) {
        setSelection(opts.nextSelection);
      }
    },
    [workbook, selection, activeFileId, setWorkbookDoc, handleRecalcSideEffects],
  );

  // Undo & Redo
  const handleUndo = useCallback(() => {
    if (!workbook || undoStackRef.current.length === 0) return;
    const prev = undoStackRef.current.pop()!;
    redoStackRef.current.push({ workbook: cloneWorkbook(workbook), selection });
    setHistoryMeta({
      canUndo: undoStackRef.current.length > 0,
      canRedo: redoStackRef.current.length > 0,
    });
    const restored = { ...prev.workbook, updatedAt: nowIso() };
    loadedDocKeyRef.current = activeFileId
      ? `${activeFileId}:${restored.sheets.length}:${restored.updatedAt}`
      : null;
    engineRef.current.loadWorkbook(restored);
    setEngineVersion((v) => v + 1);
    setWorkbookDoc(restored);
    setSelection(prev.selection);
    setEditingCell(null);
  }, [workbook, selection, activeFileId, setWorkbookDoc]);

  const handleRedo = useCallback(() => {
    if (!workbook || redoStackRef.current.length === 0) return;
    const next = redoStackRef.current.pop()!;
    undoStackRef.current.push({ workbook: cloneWorkbook(workbook), selection });
    setHistoryMeta({
      canUndo: undoStackRef.current.length > 0,
      canRedo: redoStackRef.current.length > 0,
    });
    const restored = { ...next.workbook, updatedAt: nowIso() };
    loadedDocKeyRef.current = activeFileId
      ? `${activeFileId}:${restored.sheets.length}:${restored.updatedAt}`
      : null;
    engineRef.current.loadWorkbook(restored);
    setEngineVersion((v) => v + 1);
    setWorkbookDoc(restored);
    setSelection(next.selection);
    setEditingCell(null);
  }, [workbook, selection, activeFileId, setWorkbookDoc]);

  // Execute Macro Script against active workbook
  const executeMacroScript = useCallback(
    (script: string) => {
      if (!workbook) return;
      const result = runMacroScript(script, { app: 'cellmate' });
      setMacroResult(result);
      if (!result.ok) {
        showToast(result.error?.message ?? 'Macro execution failed', {
          level: 'error',
          quip: result.error?.quip,
        });
        return;
      }

      const outcome = applyMacroActionsToWorkbook(workbook, engineRef.current, result.actions);
      if (outcome.appliedCount > 0) {
        commitWorkbook(() => outcome.workbook);
      }
      if (outcome.triggerConfetti) triggerConfetti();
      for (const t of outcome.toasts) {
        showToast(t.title, { level: t.level, quip: t.quip });
      }
      for (const d of outcome.createDocs) {
        dispatchIntent({ type: 'open-in-typo', title: d.title, markdown: d.text }, true);
      }
      for (const s of outcome.createSheets) {
        dispatchIntent({ type: 'open-in-cellmate', title: s.title, csv: s.csv }, true);
      }
      if (outcome.toasts.length === 0) {
        showToast(`Macro ran (${result.stepsExecuted} steps)`, { level: 'success' });
      }
    },
    [workbook, commitWorkbook, triggerConfetti, showToast, dispatchIntent],
  );

  // Run any queued macro intent once workbook finishes loading
  useEffect(() => {
    if (!workbook || !pendingMacroIntentRef.current) return;
    const pending = pendingMacroIntentRef.current;
    pendingMacroIntentRef.current = null;
    void (async () => {
      let script = pending.script;
      if (!script && pending.macroId) {
        const starter = getStarterMacroById(pending.macroId);
        if (starter) {
          script = starter.script;
        } else {
          const saved = (await drive.getMeta<SavedMacro[]>('savedMacros')) ?? [];
          script = saved.find((m) => m.id === pending.macroId)?.script;
        }
      }
      if (script) {
        setDrawer('macros');
        setMacroScript(script);
        executeMacroScript(script);
      }
    })();
  }, [workbook, drive, executeMacroScript]);

  // Cross-App Intent Consumer (ALWAYS mounted even when empty!)
  useIntentConsumer(
    'cellmate',
    useCallback(
      (intent: CrossAppIntent) => {
        if (intent.type === 'open-file' && intent.fileId) {
          openApp('cellmate', intent.fileId);
          return;
        }
        if (intent.type === 'open-in-cellmate') {
          void (async () => {
            const wb: CellmateWorkbook = intent.workbook
              ? { ...intent.workbook, updatedAt: nowIso() }
              : intent.csv
                ? workbookFromCsv(intent.title, intent.csv)
                : buildBlankWorkbook(intent.title);
            const meta = await drive.createDocumentFile('cellmate', intent.title || wb.title, wb);
            await refreshIndex();
            openApp('cellmate', meta.id);
            showToast(`Opened "${cleanDisplayName(meta.name)}" in Cellmate`, {
              level: 'success',
              quip: 'Fresh rows, warm formulas, zero meeting invites.',
            });
          })();
          return;
        }
        if (intent.type === 'run-macro') {
          if (workbook) {
            pendingMacroIntentRef.current = { script: intent.script, macroId: intent.macroId };
            // Trigger immediately via microtask
            void (async () => {
              const pending = pendingMacroIntentRef.current;
              if (!pending) return;
              pendingMacroIntentRef.current = null;
              let script = pending.script;
              if (!script && pending.macroId) {
                const starter = getStarterMacroById(pending.macroId);
                if (starter) script = starter.script;
                else {
                  const saved = (await drive.getMeta<SavedMacro[]>('savedMacros')) ?? [];
                  script = saved.find((m) => m.id === pending.macroId)?.script;
                }
              }
              if (script) {
                setDrawer('macros');
                setMacroScript(script);
                executeMacroScript(script);
              }
            })();
          } else {
            pendingMacroIntentRef.current = { script: intent.script, macroId: intent.macroId };
          }
        }
      },
      [drive, refreshIndex, openApp, showToast, workbook, executeMacroScript],
    ),
  );

  // Visible rows (respecting global row filter + per-column filters)
  const visibleRows = useMemo(() => {
    if (!activeSheet) return [];
    return getVisibleRowIndices(activeSheet, engineRef.current, globalFilterQuery, columnFilters);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSheet, engineVersion, globalFilterQuery, columnFilters]);

  // Active cell details
  const activeRef = formatA1(activeCell.row, activeCell.col);
  const activeCellData = activeSheet?.cells[activeRef];
  const activeCellRaw = activeCellData?.raw ?? '';
  const activeCellStyle = activeCellData?.style ?? {};
  const activeFormulaVal = useMemo(() => {
    if (!activeSheet) return { type: 'empty' as const };
    return engineRef.current.getValue(activeSheet.name, activeRef);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSheet, activeRef, engineVersion]);

  const formulaBarValue = editingCell ? editDraft : activeCellRaw;

  const formulaHighlights = useMemo(() => {
    if (!editingCell || !activeSheet || !editDraft.trim().startsWith('=')) return [];
    return extractFormulaRefHighlights(editDraft, activeSheet.name);
  }, [editingCell, activeSheet, editDraft]);

  // Live Selection Stats
  const selectionStats = useMemo(() => {
    if (!activeSheet) {
      return { count: 0, numericCount: 0, sum: 0, avg: 0, min: 0, max: 0 };
    }
    return computeSelectionStats(activeSheet, engineRef.current, normSel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSheet, normSel, engineVersion]);

  // Scroll helper to keep active cell smoothly visible
  const ensureCellVisible = useCallback(
    (coords: CellCoords) => {
      const scrollEl = gridScrollRef.current;
      if (!scrollEl || !activeSheet) return;
      const visIdx = visibleRows.indexOf(coords.row);
      if (visIdx === -1) return;

      let left = 0;
      for (let c = 0; c < coords.col; c++) left += activeSheet.colWidths[c] ?? DEFAULT_COL_WIDTH;
      const cellW = activeSheet.colWidths[coords.col] ?? DEFAULT_COL_WIDTH;

      let top = 0;
      for (let i = 0; i < visIdx; i++) {
        top += activeSheet.rowHeights[visibleRows[i]] ?? DEFAULT_ROW_HEIGHT;
      }
      const cellH = activeSheet.rowHeights[coords.row] ?? DEFAULT_ROW_HEIGHT;

      const freezeW = Array.from({ length: activeSheet.freezeCols }, (_, c) => activeSheet.colWidths[c] ?? DEFAULT_COL_WIDTH).reduce((a, b) => a + b, 0);
      const freezeH = Array.from({ length: Math.min(activeSheet.freezeRows, visibleRows.length) }, (_, i) => activeSheet.rowHeights[visibleRows[i]] ?? DEFAULT_ROW_HEIGHT).reduce((a, b) => a + b, 0);

      if (coords.col >= activeSheet.freezeCols) {
        const viewLeft = scrollEl.scrollLeft + freezeW;
        const viewRight = scrollEl.scrollLeft + scrollEl.clientWidth - 60;
        if (left < viewLeft) scrollEl.scrollLeft = Math.max(0, left - freezeW);
        else if (left + cellW > viewRight) scrollEl.scrollLeft = left + cellW - scrollEl.clientWidth + 64;
      }
      if (visIdx >= activeSheet.freezeRows) {
        const viewTop = scrollEl.scrollTop + freezeH;
        const viewBottom = scrollEl.scrollTop + scrollEl.clientHeight - 40;
        if (top < viewTop) scrollEl.scrollTop = Math.max(0, top - freezeH);
        else if (top + cellH > viewBottom) scrollEl.scrollTop = top + cellH - scrollEl.clientHeight + 48;
      }
    },
    [activeSheet, visibleRows],
  );

  // Record macro helper
  const recordMacroStep = useCallback(
    (type: string, payload: Record<string, unknown>) => {
      if (recorderRef.current.record({ type, app: 'cellmate', payload })) {
        setRecordedStepCount(recorderRef.current.stepCount);
      }
    },
    [],
  );

  // Commit in-place / formula bar edit
  const commitEdit = useCallback(
    (moveDir: 'down' | 'up' | 'right' | 'left' | 'none' = 'none') => {
      if (!editingCell || !activeSheet) return;
      const ref = formatA1(editingCell.row, editingCell.col);
      const finalRaw = autoCloseFormulaParens(editDraft);

      // Numeric data validation check
      const validation = activeSheet.validations?.[ref];
      if (validation?.kind === 'number' && finalRaw.trim() !== '' && !finalRaw.trim().startsWith('=')) {
        const num = Number(finalRaw);
        if (
          !Number.isFinite(num) ||
          (validation.min !== undefined && num < validation.min) ||
          (validation.max !== undefined && num > validation.max)
        ) {
          showToast(
            `Value at ${ref} must be a number${validation.min !== undefined ? ` >= ${validation.min}` : ''}${validation.max !== undefined ? ` <= ${validation.max}` : ''}.`,
            { level: 'warning', quip: 'Compliance insists these numbers stay inside the guardrails.' },
          );
          return;
        }
      }

      const prevRaw = activeSheet.cells[ref]?.raw ?? '';
      if (finalRaw !== prevRaw) {
        commitWorkbook(
          (wb) => {
            const nextSheets = wb.sheets.map((s, idx) => {
              if (idx !== activeSheetIndex) return s;
              const nextCells = { ...s.cells };
              const cur = nextCells[ref];
              if (finalRaw === '' && !cur?.style && !cur?.note) {
                delete nextCells[ref];
              } else {
                nextCells[ref] = { ...(cur ?? {}), raw: finalRaw };
              }
              return { ...s, cells: nextCells };
            });
            return { ...wb, sheets: nextSheets };
          },
          {
            incrementalCells: [{ sheet: activeSheet.name, cell: ref, raw: finalRaw }],
          },
        );
        if (finalRaw.trim().startsWith('=')) {
          recordMacroStep('cellmate.setFormula', { cell: ref, formula: finalRaw });
        } else {
          recordMacroStep('cellmate.setCell', { cell: ref, value: finalRaw });
        }
      }

      setEditingCell(null);
      setEditDraft('');
      formulaDragSpanRef.current = null;

      if (moveDir !== 'none') {
        let nextRow = editingCell.row;
        let nextCol = editingCell.col;
        if (moveDir === 'down') {
          nextRow = Math.min(activeSheet.rows - 1, editingCell.row + 1);
          if (tabOriginColRef.current !== null) {
            nextCol = tabOriginColRef.current;
            tabOriginColRef.current = null;
          }
        } else if (moveDir === 'up') {
          nextRow = Math.max(0, editingCell.row - 1);
        } else if (moveDir === 'right') {
          if (tabOriginColRef.current === null) tabOriginColRef.current = editingCell.col;
          nextCol = Math.min(activeSheet.cols - 1, editingCell.col + 1);
        } else if (moveDir === 'left') {
          nextCol = Math.max(0, editingCell.col - 1);
        }
        const nextCoords = { row: nextRow, col: nextCol };
        setSelection({ anchor: nextCoords, focus: nextCoords });
        ensureCellVisible(nextCoords);
      }

      requestAnimationFrame(() => rootRef.current?.focus());
    },
    [
      editingCell,
      activeSheet,
      editDraft,
      activeSheetIndex,
      commitWorkbook,
      recordMacroStep,
      ensureCellVisible,
      showToast,
    ],
  );

  const cancelEdit = useCallback(() => {
    setEditingCell(null);
    setEditDraft('');
    formulaDragSpanRef.current = null;
    requestAnimationFrame(() => rootRef.current?.focus());
  }, []);

  // Apply style patch to current selection (or explicit range)
  const applyStyleToRange = useCallback(
    (patch: Partial<CellStyle>, range: NormalizedRange = normSel) => {
      if (!activeSheet) return;
      commitWorkbook((wb) => ({
        ...wb,
        sheets: wb.sheets.map((s, idx) => {
          if (idx !== activeSheetIndex) return s;
          const nextCells = { ...s.cells };
          for (let r = range.r1; r <= range.r2; r++) {
            for (let c = range.c1; c <= range.c2; c++) {
              const ref = formatA1(r, c);
              const cur = nextCells[ref] ?? { raw: '' };
              const nextStyle: CellStyle = { ...(cur.style ?? {}), ...patch };
              // Clean undefined keys
              (Object.keys(nextStyle) as (keyof CellStyle)[]).forEach((k) => {
                if (nextStyle[k] === undefined) delete nextStyle[k];
              });
              nextCells[ref] = {
                ...cur,
                style: Object.keys(nextStyle).length > 0 ? nextStyle : undefined,
              };
            }
          }
          return { ...s, cells: nextCells };
        }),
      }));
      recordMacroStep('cellmate.formatRange', {
        range: formatRangeA1(range),
        ...patch,
      });
    },
    [activeSheet, activeSheetIndex, normSel, commitWorkbook, recordMacroStep],
  );

  // Handle global mouseup for drag-selection, format painter & formula range dragging
  useEffect(() => {
    const onMouseUp = () => {
      if (isSelectingRef.current && formatPainterStyleRef.current) {
        const styleToApply = formatPainterStyleRef.current;
        const targetRange = normSelRef.current;
        setFormatPainterStyle(null);
        isSelectingRef.current = false;
        applyStyleToRange(styleToApply, targetRange);
        return;
      }
      isSelectingRef.current = false;
      if (isFormulaDraggingRef.current) {
        isFormulaDraggingRef.current = false;
        const span = formulaDragSpanRef.current;
        formulaDragSpanRef.current = null;
        requestAnimationFrame(() => {
          const inp = inlineInputRef.current ?? formulaInputRef.current;
          if (inp && span) {
            inp.focus();
            inp.setSelectionRange(span.end, span.end);
            formulaCaretRef.current = span.end;
          }
        });
      }
    };
    window.addEventListener('mouseup', onMouseUp);
    return () => window.removeEventListener('mouseup', onMouseUp);
  }, [applyStyleToRange]);

  // Merge / Unmerge Cells
  const handleToggleMerge = useCallback(() => {
    if (!activeSheet) return;
    const topLeftRef = formatA1(normSel.r1, normSel.c1);
    const existingMerge = activeSheet.cells[topLeftRef]?.style?.mergeSpan;
    if (existingMerge) {
      applyStyleToRange({ mergeSpan: undefined }, { r1: normSel.r1, c1: normSel.c1, r2: normSel.r1, c2: normSel.c1 });
      return;
    }
    if (normSel.r1 === normSel.r2 && normSel.c1 === normSel.c2) return;
    const rowSpan = normSel.r2 - normSel.r1 + 1;
    const colSpan = normSel.c2 - normSel.c1 + 1;
    commitWorkbook((wb) => ({
      ...wb,
      sheets: wb.sheets.map((s, idx) => {
        if (idx !== activeSheetIndex) return s;
        const nextCells = { ...s.cells };
        const curTop = nextCells[topLeftRef] ?? { raw: '' };
        nextCells[topLeftRef] = {
          ...curTop,
          style: { ...(curTop.style ?? {}), mergeSpan: [rowSpan, colSpan] },
        };
        return { ...s, cells: nextCells };
      }),
    }));
  }, [activeSheet, activeSheetIndex, normSel, applyStyleToRange, commitWorkbook]);

  // Clear contents or formatting
  const clearContents = useCallback(() => {
    if (!activeSheet) return;
    const updates: { sheet: string; cell: string; raw: string }[] = [];
    commitWorkbook(
      (wb) => ({
        ...wb,
        sheets: wb.sheets.map((s, idx) => {
          if (idx !== activeSheetIndex) return s;
          const nextCells = { ...s.cells };
          for (let r = normSel.r1; r <= normSel.r2; r++) {
            for (let c = normSel.c1; c <= normSel.c2; c++) {
              const ref = formatA1(r, c);
              const cur = nextCells[ref];
              if (!cur) continue;
              updates.push({ sheet: s.name, cell: ref, raw: '' });
              if (cur.style || cur.note) {
                nextCells[ref] = { ...cur, raw: '' };
              } else {
                delete nextCells[ref];
              }
            }
          }
          return { ...s, cells: nextCells };
        }),
      }),
      { incrementalCells: updates },
    );
  }, [activeSheet, activeSheetIndex, normSel, commitWorkbook]);

  const clearFormatting = useCallback(() => {
    if (!activeSheet) return;
    commitWorkbook((wb) => ({
      ...wb,
      sheets: wb.sheets.map((s, idx) => {
        if (idx !== activeSheetIndex) return s;
        const nextCells = { ...s.cells };
        for (let r = normSel.r1; r <= normSel.r2; r++) {
          for (let c = normSel.c1; c <= normSel.c2; c++) {
            const ref = formatA1(r, c);
            const cur = nextCells[ref];
            if (!cur) continue;
            if (cur.raw === '' && !cur.note) {
              delete nextCells[ref];
            } else {
              nextCells[ref] = { raw: cur.raw, ...(cur.note ? { note: cur.note } : {}) };
            }
          }
        }
        return { ...s, cells: nextCells };
      }),
    }));
  }, [activeSheet, activeSheetIndex, normSel, commitWorkbook]);

  // Copy / Cut / Paste (Internal formula-aware + real system TSV)
  const copySelection = useCallback(
    (isCut: boolean) => {
      if (!activeSheet) return;
      const cells: InternalClipboard['cells'] = [];
      const tsvRows: string[][] = [];

      for (let r = normSel.r1; r <= normSel.r2; r++) {
        const line: string[] = [];
        for (let c = normSel.c1; c <= normSel.c2; c++) {
          const ref = formatA1(r, c);
          const data = activeSheet.cells[ref];
          const evaluated = engineRef.current.getDisplayValue(activeSheet.name, ref, data?.style);
          line.push(evaluated);
          cells.push({
            dRow: r - normSel.r1,
            dCol: c - normSel.c1,
            raw: data?.raw ?? '',
            evaluated,
            style: data?.style ? { ...data.style } : undefined,
            note: data?.note,
          });
        }
        tsvRows.push(line);
      }

      const tsv = serializeTsv(tsvRows);
      lastCopiedTsvRef.current = tsv;
      void copyToClipboard(tsv);

      setClipboard({
        sheetName: activeSheet.name,
        originRow: normSel.r1,
        originCol: normSel.c1,
        rowCount: normSel.r2 - normSel.r1 + 1,
        colCount: normSel.c2 - normSel.c1 + 1,
        isCut,
        cells,
      });

      showToast(isCut ? `Cut ${formatRangeA1(normSel)}` : `Copied ${formatRangeA1(normSel)}`, {
        level: 'info',
        durationMs: 1600,
      });
    },
    [activeSheet, normSel, showToast],
  );

  const pasteFromInternal = useCallback(
    (mode: PasteMode = 'all') => {
      if (!activeSheet || !clipboard) return;
      const destR = normSel.r1;
      const destC = normSel.c1;
      const isTranspose = mode === 'transpose';

      const outRows = isTranspose ? clipboard.colCount : clipboard.rowCount;
      const outCols = isTranspose ? clipboard.rowCount : clipboard.colCount;

      commitWorkbook(
        (wb) => ({
          ...wb,
          sheets: wb.sheets.map((s, idx) => {
            if (idx !== activeSheetIndex) return s;
            const nextCells: Record<string, CellData> = { ...s.cells };

            // Clear source if cut on same sheet
            if (clipboard.isCut && clipboard.sheetName === s.name) {
              for (const item of clipboard.cells) {
                const srcRef = formatA1(clipboard.originRow + item.dRow, clipboard.originCol + item.dCol);
                delete nextCells[srcRef];
              }
            }

            for (const item of clipboard.cells) {
              const targetR = destR + (isTranspose ? item.dCol : item.dRow);
              const targetC = destC + (isTranspose ? item.dRow : item.dCol);
              if (targetR >= s.rows || targetC >= s.cols) continue;
              const targetRef = formatA1(targetR, targetC);
              const existing = nextCells[targetRef];

              if (mode === 'format') {
                nextCells[targetRef] = {
                  ...(existing ?? { raw: '' }),
                  style: item.style ? { ...item.style } : undefined,
                };
              } else if (mode === 'values') {
                nextCells[targetRef] = {
                  ...(existing ?? {}),
                  raw: item.evaluated,
                };
              } else {
                const dRow = targetR - (clipboard.originRow + item.dRow);
                const dCol = targetC - (clipboard.originCol + item.dCol);
                const nextRaw = item.raw.trim().startsWith('=')
                  ? shiftFormulaRefs(item.raw, dRow, dCol)
                  : item.raw;
                if (nextRaw === '' && !item.style && !item.note) {
                  delete nextCells[targetRef];
                } else {
                  nextCells[targetRef] = {
                    raw: nextRaw,
                    ...(item.style ? { style: { ...item.style } } : {}),
                    ...(item.note ? { note: item.note } : {}),
                  };
                }
              }
            }

            return { ...s, cells: nextCells };
          }),
        }),
        {
          nextSelection: {
            anchor: { row: destR, col: destC },
            focus: {
              row: Math.min(activeSheet.rows - 1, destR + outRows - 1),
              col: Math.min(activeSheet.cols - 1, destC + outCols - 1),
            },
          },
        },
      );

      if (clipboard.isCut) {
        setClipboard(null);
      }
    },
    [activeSheet, activeSheetIndex, clipboard, normSel, commitWorkbook],
  );

  const pasteExternalText = useCallback(
    (rawText: string) => {
      if (!activeSheet || !rawText) return;
      const grid = parseDelimited(rawText, rawText.includes('\t') ? '\t' : 'auto');
      if (grid.length === 0) return;

      const destR = normSel.r1;
      const destC = normSel.c1;
      let maxCols = 0;

      commitWorkbook(
        (wb) => ({
          ...wb,
          sheets: wb.sheets.map((s, idx) => {
            if (idx !== activeSheetIndex) return s;
            const nextCells = { ...s.cells };
            let neededRows = s.rows;
            let neededCols = s.cols;

            grid.forEach((rowVals, rOff) => {
              if (rowVals.length > maxCols) maxCols = rowVals.length;
              rowVals.forEach((cellText, cOff) => {
                const tr = destR + rOff;
                const tc = destC + cOff;
                if (tr >= MAX_GRID_ROWS || tc >= MAX_GRID_COLS) return;
                if (tr >= neededRows) neededRows = Math.min(MAX_GRID_ROWS, tr + 20);
                if (tc >= neededCols) neededCols = Math.min(MAX_GRID_COLS, tc + 5);
                const ref = formatA1(tr, tc);
                const cur = nextCells[ref];
                nextCells[ref] = { ...(cur ?? {}), raw: cellText };
              });
            });

            return { ...s, rows: neededRows, cols: neededCols, cells: nextCells };
          }),
        }),
        {
          nextSelection: {
            anchor: { row: destR, col: destC },
            focus: {
              row: Math.min(MAX_GRID_ROWS - 1, destR + grid.length - 1),
              col: Math.min(MAX_GRID_COLS - 1, destC + Math.max(1, maxCols) - 1),
            },
          },
        },
      );
    },
    [activeSheet, activeSheetIndex, normSel, commitWorkbook],
  );

  const handlePaste = useCallback(
    (mode: PasteMode = 'all') => {
      if (mode !== 'all') {
        pasteFromInternal(mode);
        return;
      }
      if (typeof navigator !== 'undefined' && navigator.clipboard?.readText) {
        void navigator.clipboard
          .readText()
          .then((text) => {
            if (clipboard && (!text || text === lastCopiedTsvRef.current)) {
              pasteFromInternal('all');
            } else if (text) {
              pasteExternalText(text);
            } else if (clipboard) {
              pasteFromInternal('all');
            }
          })
          .catch(() => {
            if (clipboard) pasteFromInternal('all');
          });
      } else if (clipboard) {
        pasteFromInternal('all');
      }
    },
    [clipboard, pasteFromInternal, pasteExternalText],
  );

  // Native paste event listener (for external Excel/Sheets Ctrl+V paste when focus is on grid)
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (editingCell || isEditableElement(document.activeElement)) return;
      const text = e.clipboardData?.getData('text/plain');
      if (clipboard && (!text || text === lastCopiedTsvRef.current)) {
        e.preventDefault();
        pasteFromInternal('all');
      } else if (text) {
        e.preventDefault();
        pasteExternalText(text);
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [editingCell, clipboard, pasteFromInternal, pasteExternalText]);

  // Smart Fill Commit (Drag or ⌘D / ⌘R)
  const handleFillCommit = useCallback(
    (target: NormalizedRange, direction: FillDirection, altOrCtrl = false) => {
      if (!activeSheet) return;
      commitWorkbook(
        (wb) => ({
          ...wb,
          sheets: wb.sheets.map((s, idx) =>
            idx === activeSheetIndex
              ? applySmartFill(s, normSel, target, direction, altOrCtrl)
              : s,
          ),
        }),
        {
          nextSelection: {
            anchor: { row: target.r1, col: target.c1 },
            focus: { row: target.r2, col: target.c2 },
          },
        },
      );
      if (direction === 'down') {
        recordMacroStep('cellmate.fillDown', { range: formatRangeA1(target) });
      }
    },
    [activeSheet, activeSheetIndex, normSel, commitWorkbook, recordMacroStep],
  );

  const handleFillDownShortcut = useCallback(() => {
    if (!activeSheet) return;
    if (normSel.r2 > normSel.r1) {
      const src: NormalizedRange = { r1: normSel.r1, c1: normSel.c1, r2: normSel.r1, c2: normSel.c2 };
      commitWorkbook((wb) => ({
        ...wb,
        sheets: wb.sheets.map((s, idx) =>
          idx === activeSheetIndex ? applySmartFill(s, src, normSel, 'down', false) : s,
        ),
      }));
      recordMacroStep('cellmate.fillDown', { range: formatRangeA1(normSel) });
    } else if (normSel.r1 > 0) {
      const src: NormalizedRange = { r1: normSel.r1 - 1, c1: normSel.c1, r2: normSel.r1 - 1, c2: normSel.c2 };
      const tgt: NormalizedRange = { r1: normSel.r1 - 1, c1: normSel.c1, r2: normSel.r1, c2: normSel.c2 };
      commitWorkbook((wb) => ({
        ...wb,
        sheets: wb.sheets.map((s, idx) =>
          idx === activeSheetIndex ? applySmartFill(s, src, tgt, 'down', false) : s,
        ),
      }));
    }
  }, [activeSheet, activeSheetIndex, normSel, commitWorkbook, recordMacroStep]);

  const handleFillRightShortcut = useCallback(() => {
    if (!activeSheet) return;
    if (normSel.c2 > normSel.c1) {
      const src: NormalizedRange = { r1: normSel.r1, c1: normSel.c1, r2: normSel.r2, c2: normSel.c1 };
      commitWorkbook((wb) => ({
        ...wb,
        sheets: wb.sheets.map((s, idx) =>
          idx === activeSheetIndex ? applySmartFill(s, src, normSel, 'right', false) : s,
        ),
      }));
    } else if (normSel.c1 > 0) {
      const src: NormalizedRange = { r1: normSel.r1, c1: normSel.c1 - 1, r2: normSel.r2, c2: normSel.c1 - 1 };
      const tgt: NormalizedRange = { r1: normSel.r1, c1: normSel.c1 - 1, r2: normSel.r2, c2: normSel.c1 };
      commitWorkbook((wb) => ({
        ...wb,
        sheets: wb.sheets.map((s, idx) =>
          idx === activeSheetIndex ? applySmartFill(s, src, tgt, 'right', false) : s,
        ),
      }));
    }
  }, [activeSheet, activeSheetIndex, normSel, commitWorkbook]);

  // AutoSum (=SUM) smart insertion
  const handleAutoSum = useCallback(() => {
    if (!activeSheet) return;
    // If multi-cell range selected, place =SUM below or to the right
    if (normSel.r2 > normSel.r1 && normSel.c1 === normSel.c2) {
      const targetRow = Math.min(activeSheet.rows - 1, normSel.r2 + 1);
      const targetRef = formatA1(targetRow, normSel.c1);
      const formula = `=SUM(${formatRangeA1(normSel)})`;
      commitWorkbook(
        (wb) => ({
          ...wb,
          sheets: wb.sheets.map((s, idx) =>
            idx === activeSheetIndex
              ? { ...s, cells: { ...s.cells, [targetRef]: { ...(s.cells[targetRef] ?? {}), raw: formula, style: { ...(s.cells[targetRef]?.style ?? {}), bold: true } } } }
              : s,
          ),
        }),
        {
          incrementalCells: [{ sheet: activeSheet.name, cell: targetRef, raw: formula }],
          nextSelection: { anchor: { row: targetRow, col: normSel.c1 }, focus: { row: targetRow, col: normSel.c1 } },
        },
      );
      recordMacroStep('cellmate.autosumCol', { range: formatRangeA1(normSel), targetCell: targetRef });
      return;
    }

    // Otherwise scan contiguous numeric cells directly above activeCell
    let topR = activeCell.row - 1;
    while (topR >= 0) {
      const v = engineRef.current.getValue(activeSheet.name, formatA1(topR, activeCell.col));
      if (v.type !== 'number') break;
      topR--;
    }
    const startR = topR + 1;
    const endR = activeCell.row - 1;
    const formula =
      endR >= startR
        ? `=SUM(${formatA1(startR, activeCell.col)}:${formatA1(endR, activeCell.col)})`
        : '=SUM(';
    if (formula.endsWith('(')) {
      setEditingCell(activeCell);
      setEditDraft(formula);
      requestAnimationFrame(() => formulaInputRef.current?.focus());
    } else {
      commitWorkbook(
        (wb) => ({
          ...wb,
          sheets: wb.sheets.map((s, idx) =>
            idx === activeSheetIndex
              ? { ...s, cells: { ...s.cells, [activeRef]: { ...(s.cells[activeRef] ?? {}), raw: formula } } }
              : s,
          ),
        }),
        { incrementalCells: [{ sheet: activeSheet.name, cell: activeRef, raw: formula }] },
      );
      recordMacroStep('cellmate.setFormula', { cell: activeRef, formula });
    }
  }, [activeSheet, activeSheetIndex, normSel, activeCell, activeRef, commitWorkbook, recordMacroStep]);

  // Insert / Delete Row or Column
  const handleInsertRow = useCallback(
    (offset: 0 | 1) => {
      if (!activeSheet) return;
      const idx = (contextMenu?.row ?? activeCell.row) + offset;
      commitWorkbook((wb) => insertOrDeleteAxis(wb, activeSheetIndex, 'row', idx, 1));
      recordMacroStep('cellmate.insertRow', { index: idx });
    },
    [activeSheet, activeSheetIndex, contextMenu, activeCell.row, commitWorkbook, recordMacroStep],
  );

  const handleDeleteRow = useCallback(() => {
    if (!activeSheet) return;
    const idx = contextMenu?.row ?? activeCell.row;
    commitWorkbook((wb) => insertOrDeleteAxis(wb, activeSheetIndex, 'row', idx, -1));
  }, [activeSheet, activeSheetIndex, contextMenu, activeCell.row, commitWorkbook]);

  const handleInsertCol = useCallback(
    (offset: 0 | 1) => {
      if (!activeSheet) return;
      const idx = (contextMenu?.col ?? activeCell.col) + offset;
      commitWorkbook((wb) => insertOrDeleteAxis(wb, activeSheetIndex, 'col', idx, 1));
      recordMacroStep('cellmate.insertCol', { index: idx });
    },
    [activeSheet, activeSheetIndex, contextMenu, activeCell.col, commitWorkbook, recordMacroStep],
  );

  const handleDeleteCol = useCallback(() => {
    if (!activeSheet) return;
    const idx = contextMenu?.col ?? activeCell.col;
    commitWorkbook((wb) => insertOrDeleteAxis(wb, activeSheetIndex, 'col', idx, -1));
  }, [activeSheet, activeSheetIndex, contextMenu, activeCell.col, commitWorkbook]);

  // Sort by Column
  const handleSort = useCallback(
    (ascending: boolean, explicitCol?: number) => {
      if (!activeSheet) return;
      const col = explicitCol ?? contextMenu?.col ?? activeCell.col;
      const explicitRange =
        normSel.r2 > normSel.r1 || normSel.c2 > normSel.c1 ? normSel : undefined;
      commitWorkbook((wb) => ({
        ...wb,
        sheets: wb.sheets.map((s, idx) =>
          idx === activeSheetIndex
            ? sortSheetRows(s, engineRef.current, col, ascending, explicitRange)
            : s,
        ),
      }));
      showToast(`Sorted column ${colIndexToLetter(col)} ${ascending ? 'A → Z' : 'Z → A'}`, {
        level: 'info',
        durationMs: 1800,
      });
    },
    [activeSheet, activeSheetIndex, contextMenu, activeCell.col, normSel, commitWorkbook, showToast],
  );

  // Column & Row Resizing
  const handleResizeCol = useCallback(
    (col: number, width: number) => {
      commitWorkbook((wb) => ({
        ...wb,
        sheets: wb.sheets.map((s, idx) =>
          idx === activeSheetIndex ? { ...s, colWidths: { ...s.colWidths, [col]: width } } : s,
        ),
      }));
    },
    [activeSheetIndex, commitWorkbook],
  );

  const handleAutoFitCol = useCallback(
    (col: number) => {
      if (!activeSheet) return;
      const best = estimateColumnAutoWidth(activeSheet, engineRef.current, col);
      handleResizeCol(col, best);
    },
    [activeSheet, handleResizeCol],
  );

  const handleResizeRow = useCallback(
    (row: number, height: number) => {
      commitWorkbook((wb) => ({
        ...wb,
        sheets: wb.sheets.map((s, idx) =>
          idx === activeSheetIndex ? { ...s, rowHeights: { ...s.rowHeights, [row]: height } } : s,
        ),
      }));
    },
    [activeSheetIndex, commitWorkbook],
  );

  const handleResetRowHeight = useCallback(
    (row: number) => {
      commitWorkbook((wb) => ({
        ...wb,
        sheets: wb.sheets.map((s, idx) => {
          if (idx !== activeSheetIndex) return s;
          const next = { ...s.rowHeights };
          delete next[row];
          return { ...s, rowHeights: next };
        }),
      }));
    },
    [activeSheetIndex, commitWorkbook],
  );

  // Cell Pointer Interactions (Select, Drag-Select, Format Painter, Formula Point-and-Click)
  const handleCellMouseDown = useCallback(
    (row: number, col: number, e: React.MouseEvent) => {
      if (!activeSheet) return;
      setContextMenu(null);
      setColFilterPopup(null);
      selectAllStageRef.current = 0;

      // Formula Point-and-Click & Range Dragging!
      if (editingCell && editDraft.trim().startsWith('=')) {
        const caret = formulaCaretRef.current;
        if (canAcceptFormulaCellClick(editDraft, caret)) {
          e.preventDefault();
          const insertedRef = formatRefForSheet(
            { r1: row, c1: col, r2: row, c2: col },
            activeSheet.name,
            activeSheet.name,
          );
          const nextDraft = `${editDraft.slice(0, caret)}${insertedRef}${editDraft.slice(caret)}`;
          const endPos = caret + insertedRef.length;
          setEditDraft(nextDraft);
          formulaCaretRef.current = endPos;
          formulaDragSpanRef.current = { start: caret, end: endPos, anchorRow: row, anchorCol: col };
          isFormulaDraggingRef.current = true;
          return;
        }
        // Commit current edit before selecting another cell
        commitEdit('none');
      } else if (editingCell) {
        commitEdit('none');
      }

      if (e.shiftKey) {
        setSelection((prev) => ({ anchor: prev.anchor, focus: { row, col } }));
        isSelectingRef.current = true;
      } else {
        setSelection({ anchor: { row, col }, focus: { row, col } });
        isSelectingRef.current = true;
        tabOriginColRef.current = null;
      }

      rootRef.current?.focus();
    },
    [activeSheet, editingCell, editDraft, commitEdit],
  );

  const handleCellMouseEnter = useCallback(
    (row: number, col: number) => {
      if (!activeSheet) return;
      if (isFormulaDraggingRef.current && formulaDragSpanRef.current) {
        const span = formulaDragSpanRef.current;
        const range: NormalizedRange = {
          r1: Math.min(span.anchorRow, row),
          c1: Math.min(span.anchorCol, col),
          r2: Math.max(span.anchorRow, row),
          c2: Math.max(span.anchorCol, col),
        };
        const refText = formatRefForSheet(range, activeSheet.name, activeSheet.name);
        setEditDraft((prev) => `${prev.slice(0, span.start)}${refText}${prev.slice(span.end)}`);
        const nextEnd = span.start + refText.length;
        formulaDragSpanRef.current = { ...span, end: nextEnd };
        formulaCaretRef.current = nextEnd;
        return;
      }
      if (isSelectingRef.current) {
        setSelection((prev) => ({ anchor: prev.anchor, focus: { row, col } }));
      }
    },
    [activeSheet],
  );

  const handleCellDoubleClick = useCallback(
    (row: number, col: number) => {
      if (!activeSheet) return;
      const raw = activeSheet.cells[formatA1(row, col)]?.raw ?? '';
      setSelection({ anchor: { row, col }, focus: { row, col } });
      setEditingCell({ row, col });
      setEditDraft(raw);
      formulaCaretRef.current = raw.length;
    },
    [activeSheet],
  );

  const handleRowHeaderClick = useCallback(
    (row: number, e: React.MouseEvent) => {
      if (!activeSheet) return;
      if (editingCell) commitEdit('none');
      if (e.shiftKey) {
        setSelection((prev) => ({
          anchor: { row: prev.anchor.row, col: 0 },
          focus: { row, col: activeSheet.cols - 1 },
        }));
      } else {
        setSelection({ anchor: { row, col: 0 }, focus: { row, col: activeSheet.cols - 1 } });
      }
      rootRef.current?.focus();
    },
    [activeSheet, editingCell, commitEdit],
  );

  const handleColHeaderClick = useCallback(
    (col: number, e: React.MouseEvent) => {
      if (!activeSheet) return;
      if (editingCell) commitEdit('none');
      if (e.shiftKey) {
        setSelection((prev) => ({
          anchor: { row: 0, col: prev.anchor.col },
          focus: { row: activeSheet.rows - 1, col },
        }));
      } else {
        setSelection({ anchor: { row: 0, col }, focus: { row: activeSheet.rows - 1, col } });
      }
      rootRef.current?.focus();
    },
    [activeSheet, editingCell, commitEdit],
  );

  const handleSelectAll = useCallback(() => {
    if (!activeSheet) return;
    const bounds = getPopulatedBounds(activeSheet);
    if (bounds && selectAllStageRef.current === 0) {
      selectAllStageRef.current = 1;
      setSelection({
        anchor: { row: bounds.r1, col: bounds.c1 },
        focus: { row: bounds.r2, col: bounds.c2 },
      });
    } else {
      selectAllStageRef.current = 0;
      setSelection({
        anchor: { row: 0, col: 0 },
        focus: { row: activeSheet.rows - 1, col: activeSheet.cols - 1 },
      });
    }
  }, [activeSheet]);

  // Editable Name Box jump/select (A1, Z40, A1:D10, Named Range)
  const handleJumpToRange = useCallback(
    (rawInput: string): boolean => {
      if (!workbook) return false;
      const parsed = parseRangeOrNamedRange(rawInput, workbook);
      if (!parsed) return false;

      const targetSheet = workbook.sheets[parsed.sheetIndex];
      if (!targetSheet) return false;

      // Auto-expand sheet if user jumps past current rows/cols (up to MAX_GRID_ROWS/COLS)
      const needRows = Math.min(MAX_GRID_ROWS, Math.max(targetSheet.rows, parsed.range.r2 + 20));
      const needCols = Math.min(MAX_GRID_COLS, Math.max(targetSheet.cols, parsed.range.c2 + 5));

      if (
        parsed.sheetIndex !== activeSheetIndex ||
        needRows > targetSheet.rows ||
        needCols > targetSheet.cols
      ) {
        commitWorkbook(
          (wb) => ({
            ...wb,
            activeSheet: parsed.sheetIndex,
            sheets: wb.sheets.map((s, idx) =>
              idx === parsed.sheetIndex ? { ...s, rows: needRows, cols: needCols } : s,
            ),
          }),
          { skipHistory: true },
        );
      }

      const clampedAnchor = {
        row: Math.min(needRows - 1, parsed.range.r1),
        col: Math.min(needCols - 1, parsed.range.c1),
      };
      const clampedFocus = {
        row: Math.min(needRows - 1, parsed.range.r2),
        col: Math.min(needCols - 1, parsed.range.c2),
      };
      setSelection({ anchor: clampedAnchor, focus: clampedFocus });
      requestAnimationFrame(() => ensureCellVisible(clampedAnchor));
      return true;
    },
    [workbook, activeSheetIndex, commitWorkbook, ensureCellVisible],
  );

  // Find & Replace matching engine
  const findMatches: FindMatch[] = useMemo(() => {
    if (!activeSheet || !findQuery.trim()) return [];
    const needle = matchCase ? findQuery : findQuery.toLowerCase();
    const out: FindMatch[] = [];
    for (let r = 0; r < activeSheet.rows; r++) {
      for (let c = 0; c < activeSheet.cols; c++) {
        const ref = formatA1(r, c);
        const cell = activeSheet.cells[ref];
        if (!cell) continue;
        const hay = searchFormulas
          ? cell.raw
          : engineRef.current.getDisplayValue(activeSheet.name, ref, cell.style);
        const cmp = matchCase ? hay : hay.toLowerCase();
        if (cmp.includes(needle)) {
          out.push({ sheetIndex: activeSheetIndex, row: r, col: c, ref });
        }
      }
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSheet, activeSheetIndex, findQuery, matchCase, searchFormulas, engineVersion]);

  useEffect(() => {
    setActiveMatchIndex(0);
  }, [findQuery, matchCase, searchFormulas]);

  const jumpToMatch = useCallback(
    (idx: number) => {
      if (findMatches.length === 0) return;
      const safe = ((idx % findMatches.length) + findMatches.length) % findMatches.length;
      setActiveMatchIndex(safe);
      const m = findMatches[safe];
      const coords = { row: m.row, col: m.col };
      setSelection({ anchor: coords, focus: coords });
      ensureCellVisible(coords);
    },
    [findMatches, ensureCellVisible],
  );

  const handleReplaceOne = useCallback(() => {
    if (!activeSheet || findMatches.length === 0 || !findQuery) return;
    const match = findMatches[activeMatchIndex] ?? findMatches[0];
    const cur = activeSheet.cells[match.ref];
    if (!cur) return;
    const flags = matchCase ? '' : 'i';
    const escaped = findQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const nextRaw = cur.raw.replace(new RegExp(escaped, flags), replaceText);
    commitWorkbook(
      (wb) => ({
        ...wb,
        sheets: wb.sheets.map((s, idx) =>
          idx === activeSheetIndex
            ? { ...s, cells: { ...s.cells, [match.ref]: { ...cur, raw: nextRaw } } }
            : s,
        ),
      }),
      { incrementalCells: [{ sheet: activeSheet.name, cell: match.ref, raw: nextRaw }] },
    );
  }, [activeSheet, activeSheetIndex, findMatches, activeMatchIndex, findQuery, matchCase, replaceText, commitWorkbook]);

  const handleReplaceAll = useCallback(() => {
    if (!activeSheet || findMatches.length === 0 || !findQuery) return;
    const flags = matchCase ? 'g' : 'gi';
    const escaped = findQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(escaped, flags);
    let count = 0;

    commitWorkbook((wb) => ({
      ...wb,
      sheets: wb.sheets.map((s, idx) => {
        if (idx !== activeSheetIndex) return s;
        const nextCells = { ...s.cells };
        for (const m of findMatches) {
          const cur = nextCells[m.ref];
          if (!cur) continue;
          const nextRaw = cur.raw.replace(re, replaceText);
          if (nextRaw !== cur.raw) {
            nextCells[m.ref] = { ...cur, raw: nextRaw };
            count++;
          }
        }
        return { ...s, cells: nextCells };
      }),
    }));
    showToast(`Replaced ${count} occurrence${count === 1 ? '' : 's'}`, { level: 'success' });
  }, [activeSheet, activeSheetIndex, findMatches, findQuery, matchCase, replaceText, commitWorkbook, showToast]);

  // Save Named Version Snapshot (⌘S)
  const handleSaveSnapshot = useCallback(async () => {
    if (!activeFileId) return;
    flush();
    const snap = await drive.createSnapshot(activeFileId, `Snapshot · ${new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`);
    if (snap) {
      await refreshIndex();
      showToast('Saved version snapshot', {
        level: 'success',
        quip: 'Safe from accidental formula experiments.',
      });
    }
  }, [activeFileId, flush, drive, refreshIndex, showToast]);

  // Master Keyboard Handler on Grid Root
  const handleRootKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (!activeSheet) return;
      const mod = e.metaKey || e.ctrlKey;
      const lower = e.key.toLowerCase();

      // Always allow Save Snapshot (⌘S) & Find/Replace (⌘F / ⌘H)
      if (mod && !e.shiftKey && lower === 's') {
        e.preventDefault();
        void handleSaveSnapshot();
        return;
      }
      if (mod && !e.shiftKey && lower === 'f') {
        e.preventDefault();
        setFindOpen(true);
        return;
      }
      if (mod && !e.shiftKey && lower === 'h') {
        e.preventDefault();
        setFindOpen(true);
        setShowReplace(true);
        return;
      }

      // Skip navigation shortcuts while user is typing in an input/textarea/select
      if (editingCell || isEditableElement(e.target)) return;

      // Undo / Redo
      if (mod && lower === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if (mod && !e.shiftKey && lower === 'y') {
        e.preventDefault();
        handleRedo();
        return;
      }

      // Copy / Cut / Paste
      if (mod && !e.shiftKey && lower === 'c') {
        e.preventDefault();
        copySelection(false);
        return;
      }
      if (mod && !e.shiftKey && lower === 'x') {
        e.preventDefault();
        copySelection(true);
        return;
      }
      if (mod && !e.shiftKey && lower === 'v') {
        // Let native paste fire for external clipboard, or fallback to internal
        if (clipboard && !navigator.clipboard?.readText) {
          e.preventDefault();
          pasteFromInternal('all');
        }
        return;
      }

      // Fill Down (⌘D) / Fill Right (⌘R)
      if (mod && !e.shiftKey && lower === 'd') {
        e.preventDefault();
        handleFillDownShortcut();
        return;
      }
      if (mod && !e.shiftKey && lower === 'r') {
        e.preventDefault();
        handleFillRightShortcut();
        return;
      }

      // Formatting (⌘B / ⌘I / ⌘U)
      if (mod && !e.shiftKey && lower === 'b') {
        e.preventDefault();
        applyStyleToRange({ bold: !activeCellStyle.bold });
        return;
      }
      if (mod && !e.shiftKey && lower === 'i') {
        e.preventDefault();
        applyStyleToRange({ italic: !activeCellStyle.italic });
        return;
      }
      if (mod && !e.shiftKey && lower === 'u') {
        e.preventDefault();
        applyStyleToRange({ underline: !activeCellStyle.underline });
        return;
      }

      // Select All (⌘A)
      if (mod && !e.shiftKey && lower === 'a') {
        e.preventDefault();
        handleSelectAll();
        return;
      }

      // Arrow Navigation (incl. Shift extend & Ctrl/Cmd edge jump!)
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
        e.preventDefault();
        selectAllStageRef.current = 0;
        const dRow = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
        const dCol = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
        const base = e.shiftKey ? selection.focus : selection.anchor;

        const target = mod
          ? findDataEdge(activeSheet, base, dRow, dCol)
          : clampCoords({ row: base.row + dRow, col: base.col + dCol }, activeSheet);

        if (e.shiftKey) {
          setSelection((prev) => ({ anchor: prev.anchor, focus: target }));
        } else {
          setSelection({ anchor: target, focus: target });
          tabOriginColRef.current = null;
        }
        ensureCellVisible(target);
        return;
      }

      // Tab / Shift+Tab
      if (e.key === 'Tab') {
        e.preventDefault();
        if (!e.shiftKey && tabOriginColRef.current === null) {
          tabOriginColRef.current = activeCell.col;
        }
        const next = clampCoords(
          { row: activeCell.row, col: activeCell.col + (e.shiftKey ? -1 : 1) },
          activeSheet,
        );
        setSelection({ anchor: next, focus: next });
        ensureCellVisible(next);
        return;
      }

      // Home
      if (e.key === 'Home') {
        e.preventDefault();
        const next = mod ? { row: 0, col: 0 } : { row: activeCell.row, col: 0 };
        setSelection({ anchor: next, focus: next });
        ensureCellVisible(next);
        return;
      }

      // Enter / F2 -> start editing active cell
      if (e.key === 'Enter' || e.key === 'F2') {
        e.preventDefault();
        setEditingCell(activeCell);
        setEditDraft(activeCellRaw);
        formulaCaretRef.current = activeCellRaw.length;
        return;
      }

      // Delete / Backspace -> clear contents
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        clearContents();
        return;
      }

      // Escape -> dismiss painter / copy outline / find bar / collapse selection
      if (e.key === 'Escape') {
        if (formatPainterStyle) {
          setFormatPainterStyle(null);
        } else if (clipboard) {
          setClipboard(null);
        } else if (findOpen) {
          setFindOpen(false);
        } else if (normSel.r1 !== normSel.r2 || normSel.c1 !== normSel.c2) {
          setSelection({ anchor: activeCell, focus: activeCell });
        }
        return;
      }

      // Direct type-to-edit on any printable single character!
      if (!mod && !e.altKey && e.key.length === 1) {
        e.preventDefault();
        setEditingCell(activeCell);
        setEditDraft(e.key);
        formulaCaretRef.current = 1;
      }
    },
    [
      activeSheet,
      editingCell,
      handleSaveSnapshot,
      handleUndo,
      handleRedo,
      copySelection,
      clipboard,
      pasteFromInternal,
      handleFillDownShortcut,
      handleFillRightShortcut,
      applyStyleToRange,
      activeCellStyle,
      handleSelectAll,
      selection,
      activeCell,
      activeCellRaw,
      ensureCellVisible,
      clearContents,
      formatPainterStyle,
      findOpen,
      normSel,
    ],
  );

  // Title change -> updates workbook & renames Drive file
  const handleTitleChange = useCallback(
    (nextTitle: string) => {
      if (!workbook || !activeFileId) return;
      setWorkbookDoc((prev) => ({ ...prev, title: nextTitle, updatedAt: nowIso() }));
      if (renameTimerRef.current) clearTimeout(renameTimerRef.current);
      renameTimerRef.current = setTimeout(() => {
        void drive.renameFile(activeFileId, nextTitle || 'Untitled spreadsheet').then(refreshIndex);
      }, 400);
    },
    [workbook, activeFileId, setWorkbookDoc, drive, refreshIndex],
  );

  // File Import (.xlsx / .csv / .tsv)
  const handleImportFile = useCallback(
    async (file: File) => {
      try {
        const lower = file.name.toLowerCase();
        const baseName = file.name.replace(/\.(xlsx|csv|tsv)$/i, '') || 'Imported Spreadsheet';
        let importedWb: CellmateWorkbook;
        if (lower.endsWith('.xlsx')) {
          const buf = await file.arrayBuffer();
          importedWb = await importWorkbookFromXlsx(buf, baseName);
        } else {
          const text = await file.text();
          importedWb = workbookFromCsv(baseName, text, lower.endsWith('.tsv') ? '\t' : 'auto');
        }
        const meta = await drive.createDocumentFile('cellmate', baseName, importedWb);
        await refreshIndex();
        openApp('cellmate', meta.id);
        showToast(`Imported "${file.name}"`, {
          level: 'success',
          quip: `${importedWb.sheets.length} sheet(s) unpacked locally with zero cloud waiting rooms.`,
        });
      } catch (err) {
        showToast(
          `Could not import "${file.name}": ${err instanceof Error ? err.message : 'Invalid file'}`,
          { level: 'error' },
        );
      }
    },
    [drive, refreshIndex, openApp, showToast],
  );

  // Export handlers (.xlsx, .csv, PDF -> Squint, Download PDF, Email Summary)
  const handleExportXlsx = useCallback(async () => {
    if (!workbook) return;
    const displayMap = engineRef.current.getWorkbookDisplayMap(workbook);
    const bytes = await exportWorkbookToXlsx(workbook, displayMap);
    const safeName = (workbook.title.trim() || 'spreadsheet').replace(/[^\w\s-]/g, '');
    triggerDownloadBytes(
      bytes,
      `${safeName}.xlsx`,
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    showToast(`Exported ${safeName}.xlsx`, {
      level: 'success',
      quip: 'Formulas, styles, freeze panes, and tabs preserved intact.',
    });
  }, [workbook, showToast]);

  const handleExportCsv = useCallback(() => {
    if (!activeSheet || !workbook) return;
    const displayMap = engineRef.current.getWorkbookDisplayMap(workbook);
    const csv = sheetToCsv(activeSheet, displayMap);
    const safeName = `${workbook.title.trim() || 'sheet'}-${activeSheet.name}`.replace(/[^\w\s-]/g, '');
    triggerDownloadText(csv, `${safeName}.csv`, 'text/csv;charset=utf-8');
    showToast(`Exported ${safeName}.csv`, { level: 'success' });
  }, [activeSheet, workbook, showToast]);

  const handleExportPdf = useCallback(
    async (openInSquint: boolean) => {
      if (!workbook) return;
      const displayMap = engineRef.current.getWorkbookDisplayMap(workbook);
      const pdfBytes = await generateCellmatePdf(workbook, displayMap);
      const safeName = (workbook.title.trim() || 'Spreadsheet').replace(/[^\w\s-]/g, '');
      if (openInSquint) {
        const pdfMeta = await drive.createBlobFile(
          'squint',
          `${safeName}.pdf`,
          pdfBytes,
          'application/pdf',
          { folderPath: '/PDFs' },
        );
        await refreshIndex();
        dispatchIntent({ type: 'open-in-squint', fileId: pdfMeta.id }, true);
        showToast(`Opened ${safeName}.pdf in Squint`, {
          level: 'success',
          quip: 'Ready for 400% executive squinting.',
        });
      } else {
        triggerDownloadBytes(pdfBytes, `${safeName}.pdf`, 'application/pdf');
        showToast(`Downloaded ${safeName}.pdf`, { level: 'success' });
      }
    },
    [workbook, drive, refreshIndex, dispatchIntent, showToast],
  );

  const handleEmailSummary = useCallback(() => {
    if (!workbook || !activeSheet) return;
    const displayMap = engineRef.current.getWorkbookDisplayMap(workbook);
    const csvPreview = sheetToCsv(activeSheet, displayMap)
      .split(/\r?\n/)
      .slice(0, 12)
      .join('\n');
    dispatchIntent(
      {
        type: 'compose-email',
        subject: `Spreadsheet Summary: ${workbook.title}`,
        bodyText: `Hi team,\n\nSharing the latest numbers from "${workbook.title}" (${activeSheet.name}):\n\n${csvPreview}\n\nBest,\n${settings.userName}`,
        attachmentFileIds: activeFileId ? [activeFileId] : undefined,
      },
      true,
    );
  }, [workbook, activeSheet, activeFileId, settings.userName, dispatchIntent]);

  // Cross-App Chart Handoffs (Slideways & Typo)
  const handleSendChartToSlideways = useCallback(
    (chart: SheetChart) => {
      if (!activeSheet || !workbook || !activeFileId) return;
      const extracted = extractChartData(chart, activeSheet, engineRef.current);
      const primary = extracted.series[0];
      const slideKind: 'bar' | 'line' | 'pie' | 'donut' | 'area' =
        chart.kind === 'stackedBar'
          ? 'bar'
          : chart.kind === 'scatter'
            ? 'line'
            : chart.kind;
      const data = extracted.labels.map((label, i) => ({
        label,
        value: primary?.values[i] ?? 0,
      }));
      dispatchIntent(
        {
          type: 'open-in-slideways',
          title: `${workbook.title} Deck`,
          appendChart: {
            kind: slideKind,
            title: chart.title,
            data,
            linkedSheet: {
              fileId: activeFileId,
              sheetName: activeSheet.name,
              chartId: chart.id,
            },
          },
        },
        true,
      );
      showToast(`Sent "${chart.title}" to Slideways`, {
        level: 'success',
        quip: 'Instant slide-deck credibility achieved.',
      });
    },
    [activeSheet, workbook, activeFileId, dispatchIntent, showToast],
  );

  const handleEmbedChartInTypo = useCallback(
    (chart: SheetChart) => {
      if (!activeSheet || !activeFileId) return;
      const extracted = extractChartData(chart, activeSheet, engineRef.current);
      const primary = extracted.series[0];
      const data = extracted.labels.map((label, i) => ({
        label,
        value: primary?.values[i] ?? 0,
      }));
      dispatchIntent(
        {
          type: 'embed-chart-in-typo',
          fileId: activeFileId,
          sheetName: activeSheet.name,
          chartId: chart.id,
          title: chart.title,
          data,
          kind: chart.kind,
        },
        true,
      );
      showToast(`Embedded "${chart.title}" in Typo`, {
        level: 'success',
        quip: 'Numbers embedded — no more stale screenshots.',
      });
    },
    [activeSheet, activeFileId, dispatchIntent, showToast],
  );

  // Sheet Tab CRUD
  const handleAddSheet = useCallback(() => {
    if (!workbook) return;
    const base = `Sheet ${workbook.sheets.length + 1}`;
    const newSheet: SpreadsheetSheet = {
      id: uid('sheet'),
      name: base,
      rows: 100,
      cols: 26,
      freezeRows: 0,
      freezeCols: 0,
      cells: {},
      colWidths: {},
      rowHeights: {},
      conditionalRules: [],
      validations: {},
      charts: [],
    };
    commitWorkbook((wb) => ({
      ...wb,
      activeSheet: wb.sheets.length,
      sheets: [...wb.sheets, newSheet],
    }));
    setSelection({ anchor: { row: 0, col: 0 }, focus: { row: 0, col: 0 } });
    setColumnFilters({});
  }, [workbook, commitWorkbook]);

  const handleRenameSheet = useCallback(
    (index: number, nextName: string) => {
      if (!workbook) return;
      const oldName = workbook.sheets[index]?.name;
      if (!oldName || oldName === nextName) return;
      commitWorkbook((wb) => ({
        ...wb,
        sheets: wb.sheets.map((s, idx) => (idx === index ? { ...s, name: nextName } : s)),
      }));
    },
    [workbook, commitWorkbook],
  );

  const handleDuplicateSheet = useCallback(
    (index: number) => {
      if (!workbook) return;
      const src = workbook.sheets[index];
      if (!src) return;
      const copy: SpreadsheetSheet = {
        ...(typeof structuredClone === 'function' ? structuredClone(src) : JSON.parse(JSON.stringify(src))),
        id: uid('sheet'),
        name: `${src.name} (Copy)`,
      };
      commitWorkbook((wb) => {
        const nextSheets = [...wb.sheets];
        nextSheets.splice(index + 1, 0, copy);
        return { ...wb, activeSheet: index + 1, sheets: nextSheets };
      });
    },
    [workbook, commitWorkbook],
  );

  const handleMoveSheet = useCallback(
    (index: number, dir: -1 | 1) => {
      if (!workbook) return;
      const target = index + dir;
      if (target < 0 || target >= workbook.sheets.length) return;
      commitWorkbook((wb) => {
        const nextSheets = [...wb.sheets];
        const [moved] = nextSheets.splice(index, 1);
        nextSheets.splice(target, 0, moved);
        return { ...wb, activeSheet: target, sheets: nextSheets };
      });
    },
    [workbook, commitWorkbook],
  );

  const handleDeleteSheet = useCallback(
    (index: number) => {
      if (!workbook || workbook.sheets.length <= 1) return;
      commitWorkbook((wb) => {
        const nextSheets = wb.sheets.filter((_, idx) => idx !== index);
        const nextActive = Math.min(wb.activeSheet, nextSheets.length - 1);
        return { ...wb, activeSheet: Math.max(0, nextActive), sheets: nextSheets };
      });
      setColumnFilters({});
    },
    [workbook, commitWorkbook],
  );

  // Open Data Validation Modal prefilled from active cell
  const openValidationEditor = useCallback(() => {
    if (!activeSheet) return;
    const existing = activeSheet.validations?.[activeRef];
    setValidationModal({
      range: formatRangeA1(normSel),
      kind: existing?.kind ?? 'list',
      optionsText: existing?.options?.join(', ') ?? 'On Track, Over Budget, Needs Review',
      min: existing?.min !== undefined ? String(existing.min) : '',
      max: existing?.max !== undefined ? String(existing.max) : '',
    });
  }, [activeSheet, activeRef, normSel]);

  const handleSaveValidation = useCallback(() => {
    if (!validationModal || !activeSheet) return;
    const parsed = parseRangeA1(validationModal.range);
    if (!parsed) {
      setValidationModal(null);
      return;
    }

    let nextVal: CellValidation | null = null;
    if (validationModal.kind === 'list') {
      const options = validationModal.optionsText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      if (options.length > 0) nextVal = { kind: 'list', options };
    } else if (validationModal.kind === 'checkbox') {
      nextVal = { kind: 'checkbox' };
    } else if (validationModal.kind === 'number') {
      const min = validationModal.min.trim() !== '' ? Number(validationModal.min) : undefined;
      const max = validationModal.max.trim() !== '' ? Number(validationModal.max) : undefined;
      nextVal = {
        kind: 'number',
        ...(min !== undefined && Number.isFinite(min) ? { min } : {}),
        ...(max !== undefined && Number.isFinite(max) ? { max } : {}),
      };
    }

    commitWorkbook((wb) => ({
      ...wb,
      sheets: wb.sheets.map((s, idx) => {
        if (idx !== activeSheetIndex) return s;
        const nextValidations = { ...(s.validations ?? {}) };
        const nextCells = { ...s.cells };
        for (let r = parsed.start.row; r <= parsed.end.row; r++) {
          for (let c = parsed.start.col; c <= parsed.end.col; c++) {
            const ref = formatA1(r, c);
            if (!nextVal) {
              delete nextValidations[ref];
            } else {
              nextValidations[ref] = nextVal;
              if (nextVal.kind === 'checkbox' && !nextCells[ref]?.raw) {
                nextCells[ref] = { ...(nextCells[ref] ?? {}), raw: 'FALSE' };
              }
            }
          }
        }
        return { ...s, validations: nextValidations, cells: nextCells };
      }),
    }));
    setValidationModal(null);
  }, [validationModal, activeSheet, activeSheetIndex, commitWorkbook]);

  // Unique values for per-column filter popover
  const colFilterUniqueValues = useMemo(() => {
    if (!activeSheet || !colFilterPopup) return [];
    const headerRows = Math.max(1, activeSheet.freezeRows);
    const bounds = getPopulatedBounds(activeSheet);
    const maxR = Math.max(headerRows, bounds ? bounds.r2 : 20);
    const counts = new Map<string, { label: string; count: number }>();

    for (let r = headerRows; r <= maxR; r++) {
      const ref = formatA1(r, colFilterPopup.col);
      const disp = engineRef.current.getDisplayValue(
        activeSheet.name,
        ref,
        activeSheet.cells[ref]?.style,
      );
      const key = disp.trim().toLowerCase();
      const prev = counts.get(key);
      if (prev) prev.count += 1;
      else counts.set(key, { label: disp.trim(), count: 1 });
    }

    return Array.from(counts.entries())
      .map(([key, info]) => ({ key, label: info.label, count: info.count }))
      .sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSheet, colFilterPopup, engineVersion]);

  // Hidden file input shared between empty & loaded states
  const fileInputEl = (
    <input
      ref={fileInputRef}
      type="file"
      accept=".xlsx,.csv,.tsv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
      style={{ display: 'none' }}
      onChange={(e) => {
        const f = e.target.files?.[0];
        e.target.value = '';
        if (f) void handleImportFile(f);
      }}
    />
  );

  // Empty State (blank-by-default when zero workbooks exist)
  if (!activeFileId || (!loading && !workbook)) {
    return (
      <div className="cm-root">
        {fileInputEl}
        <AppHeader app="cellmate" title="Cellmate" status="No workbook open" />
        <main className="cm-empty-wrap">
          <EmptyState
            app="cellmate"
            actions={
              <>
                <button
                  type="button"
                  className="br-btn br-btn-primary"
                  onClick={() => void createBlankFile('cellmate')}
                >
                  <FilePlus2 size={15} /> New Spreadsheet
                </button>
                <button
                  type="button"
                  className="br-btn br-btn-subtle"
                  onClick={() => void loadSampleForApp('cellmate')}
                >
                  <Sparkles size={15} /> Load Sample Budget
                </button>
                <button
                  type="button"
                  className="br-btn"
                  onClick={() => fileInputRef.current?.click()}
                >
                  <Upload size={15} /> Import .xlsx / .csv
                </button>
              </>
            }
          />
        </main>
      </div>
    );
  }

  if (loading || !workbook || !activeSheet) {
    return (
      <div className="cm-root">
        {fileInputEl}
        <AppHeader app="cellmate" title="Loading…" status="Opening workbook" />
        <div className="br-loading-screen">
          <div className="br-spinner" />
          <span style={{ fontSize: 13 }}>Warming up the spreadsheet cells…</span>
        </div>
      </div>
    );
  }

  const activeFilterCount =
    Object.keys(columnFilters).length + (globalFilterQuery.trim() ? 1 : 0);
  const nameBoxLabel = formatRangeA1(normSel);
  const statusText = saving
    ? 'Saving…'
    : `${workbook.sheets.length} sheet${workbook.sheets.length === 1 ? '' : 's'} · Saved`;

  return (
    <div
      ref={rootRef}
      className="cm-root"
      tabIndex={0}
      onKeyDown={handleRootKeyDown}
    >
      {fileInputEl}

      {/* Unified 48px Translucent Header */}
      <AppHeader
        app="cellmate"
        title={workbook.title}
        onTitleChange={handleTitleChange}
        titlePlaceholder="Untitled spreadsheet"
        status={statusText}
        center={
          <div className="cm-header-menus">
            {/* File Menu */}
            <Popover
              align="left"
              width={252}
              trigger={
                <button type="button" className="br-btn br-btn-ghost br-btn-sm">
                  File
                </button>
              }
            >
              {(close) => (
                <>
                  <button
                    type="button"
                    className="br-menu-item"
                    onClick={() => {
                      close();
                      void createBlankFile('cellmate');
                    }}
                  >
                    <span className="br-menu-item-left">
                      <FilePlus2 size={14} /> New Blank Spreadsheet
                    </span>
                  </button>
                  <button
                    type="button"
                    className="br-menu-item"
                    onClick={() => {
                      close();
                      void loadSampleForApp('cellmate');
                    }}
                  >
                    <span className="br-menu-item-left">
                      <Sparkles size={14} /> Load Sample Budget
                    </span>
                  </button>
                  <button
                    type="button"
                    className="br-menu-item"
                    onClick={() => {
                      close();
                      fileInputRef.current?.click();
                    }}
                  >
                    <span className="br-menu-item-left">
                      <FileUp size={14} /> Import .xlsx / .csv…
                    </span>
                  </button>
                  <div className="br-menu-sep" />
                  <button
                    type="button"
                    className="br-menu-item"
                    onClick={() => {
                      close();
                      void handleSaveSnapshot();
                    }}
                  >
                    <span className="br-menu-item-left">
                      <Save size={14} /> Save Version Snapshot
                    </span>
                    <span className="br-kbd">⌘S</span>
                  </button>
                  <button
                    type="button"
                    className="br-menu-item"
                    onClick={() => {
                      close();
                      setDrawer('versions');
                    }}
                  >
                    <span className="br-menu-item-left">
                      <History size={14} /> Version History…
                    </span>
                  </button>

                  {cellmateFiles.length > 0 && (
                    <>
                      <div className="br-menu-sep" />
                      <div className="br-menu-label">Recent Workbooks</div>
                      {cellmateFiles.slice(0, 6).map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          className="br-menu-item"
                          onClick={() => {
                            close();
                            openApp('cellmate', f.id);
                          }}
                        >
                          <span className="br-menu-item-left">
                            <FileSpreadsheet size={13} />
                            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {cleanDisplayName(f.name)}
                            </span>
                          </span>
                          {f.id === activeFileId && (
                            <span style={{ fontSize: 11, color: 'var(--app-cellmate)' }}>Open</span>
                          )}
                        </button>
                      ))}
                    </>
                  )}
                </>
              )}
            </Popover>

            {/* Insert Menu */}
            <Popover
              align="left"
              width={216}
              trigger={
                <button type="button" className="br-btn br-btn-ghost br-btn-sm">
                  Insert
                </button>
              }
            >
              {(close) => (
                <>
                  <button
                    type="button"
                    className="br-menu-item"
                    onClick={() => {
                      close();
                      handleInsertRow(0);
                    }}
                  >
                    <span className="br-menu-item-left">
                      <Rows2 size={14} /> Row Above
                    </span>
                  </button>
                  <button
                    type="button"
                    className="br-menu-item"
                    onClick={() => {
                      close();
                      handleInsertRow(1);
                    }}
                  >
                    <span className="br-menu-item-left">
                      <Rows2 size={14} /> Row Below
                    </span>
                  </button>
                  <button
                    type="button"
                    className="br-menu-item"
                    onClick={() => {
                      close();
                      handleInsertCol(0);
                    }}
                  >
                    <span className="br-menu-item-left">
                      <Columns2 size={14} /> Column Left
                    </span>
                  </button>
                  <button
                    type="button"
                    className="br-menu-item"
                    onClick={() => {
                      close();
                      handleInsertCol(1);
                    }}
                  >
                    <span className="br-menu-item-left">
                      <Columns2 size={14} /> Column Right
                    </span>
                  </button>
                  <div className="br-menu-sep" />
                  <button
                    type="button"
                    className="br-menu-item"
                    onClick={() => {
                      close();
                      const ch = inferChartFromSelection(activeSheet, engineRef.current, normSel);
                      commitWorkbook((wb) => ({
                        ...wb,
                        sheets: wb.sheets.map((s, idx) =>
                          idx === activeSheetIndex ? { ...s, charts: [...s.charts, ch] } : s,
                        ),
                      }));
                      setDrawer('charts');
                    }}
                  >
                    <span className="br-menu-item-left">
                      <BarChart3 size={14} /> Chart from Selection
                    </span>
                  </button>
                  <button
                    type="button"
                    className="br-menu-item"
                    onClick={() => {
                      close();
                      handleAutoSum();
                    }}
                  >
                    <span className="br-menu-item-left">
                      <Sigma size={14} /> AutoSum (=SUM)
                    </span>
                  </button>
                  <button
                    type="button"
                    className="br-menu-item"
                    onClick={() => {
                      close();
                      setDrawer('namedRanges');
                    }}
                  >
                    <span className="br-menu-item-left">
                      <Bookmark size={14} /> Named Range…
                    </span>
                  </button>
                  <button
                    type="button"
                    className="br-menu-item"
                    onClick={() => {
                      close();
                      handleAddSheet();
                    }}
                  >
                    <span className="br-menu-item-left">
                      <Plus size={14} /> New Sheet Tab
                    </span>
                  </button>
                </>
              )}
            </Popover>

            {/* Export / Send Menu */}
            <Popover
              align="left"
              width={234}
              trigger={
                <button type="button" className="br-btn br-btn-ghost br-btn-sm">
                  Export
                </button>
              }
            >
              {(close) => (
                <>
                  <div className="br-menu-label">Spreadsheets</div>
                  <button
                    type="button"
                    className="br-menu-item"
                    onClick={() => {
                      close();
                      void handleExportXlsx();
                    }}
                  >
                    <span className="br-menu-item-left">
                      <FileSpreadsheet size={14} /> Export Excel (.xlsx)
                    </span>
                  </button>
                  <button
                    type="button"
                    className="br-menu-item"
                    onClick={() => {
                      close();
                      handleExportCsv();
                    }}
                  >
                    <span className="br-menu-item-left">
                      <Download size={14} /> Export Active Sheet (.csv)
                    </span>
                  </button>
                  <div className="br-menu-sep" />
                  <div className="br-menu-label">PDF & Suite</div>
                  <button
                    type="button"
                    className="br-menu-item"
                    onClick={() => {
                      close();
                      void handleExportPdf(true);
                    }}
                  >
                    <span className="br-menu-item-left">
                      <FileText size={14} /> Export PDF → Squint
                    </span>
                  </button>
                  <button
                    type="button"
                    className="br-menu-item"
                    onClick={() => {
                      close();
                      void handleExportPdf(false);
                    }}
                  >
                    <span className="br-menu-item-left">
                      <Download size={14} /> Download PDF (.pdf)
                    </span>
                  </button>
                  <button
                    type="button"
                    className="br-menu-item"
                    onClick={() => {
                      close();
                      handleEmailSummary();
                    }}
                  >
                    <span className="br-menu-item-left">
                      <Mail size={14} /> Email Summary via ReplyAll
                    </span>
                  </button>
                </>
              )}
            </Popover>
          </div>
        }
        actions={
          <>
            <button
              type="button"
              className="br-icon-btn"
              data-active={findOpen}
              onClick={() => setFindOpen((v) => !v)}
              title="Find & Replace (⌘F / ⌘H)"
              aria-label="Find and Replace"
            >
              <Search size={15} />
            </button>
            <button
              type="button"
              className="br-icon-btn"
              data-active={drawer === 'versions'}
              onClick={() => setDrawer((d) => (d === 'versions' ? 'none' : 'versions'))}
              title="Version History"
              aria-label="Version History"
            >
              <History size={15} />
            </button>
          </>
        }
      />

      {/* 38px Formatting Ribbon */}
      <CellmateToolbar
        canUndo={historyMeta.canUndo}
        canRedo={historyMeta.canRedo}
        activeStyle={activeCellStyle}
        sheet={activeSheet}
        formatPainterActive={Boolean(formatPainterStyle)}
        filtersEnabled={filtersEnabled}
        activeFilterCount={activeFilterCount}
        drawer={drawer}
        isRecordingMacro={isRecordingMacro}
        recordedStepCount={recordedStepCount}
        onUndo={handleUndo}
        onRedo={handleRedo}
        onToggleFormatPainter={() =>
          setFormatPainterStyle((cur) => (cur ? null : { ...activeCellStyle }))
        }
        onApplyStyle={(patch) => applyStyleToRange(patch)}
        onToggleMerge={handleToggleMerge}
        onSetFreeze={(rows, cols) => {
          commitWorkbook((wb) => ({
            ...wb,
            sheets: wb.sheets.map((s, idx) =>
              idx === activeSheetIndex ? { ...s, freezeRows: rows, freezeCols: cols } : s,
            ),
          }));
        }}
        onFreezeAtActive={() => {
          commitWorkbook((wb) => ({
            ...wb,
            sheets: wb.sheets.map((s, idx) =>
              idx === activeSheetIndex
                ? { ...s, freezeRows: activeCell.row, freezeCols: activeCell.col }
                : s,
            ),
          }));
        }}
        onSort={(asc) => handleSort(asc)}
        onToggleFilters={() => setFiltersEnabled((v) => !v)}
        onOpenValidation={openValidationEditor}
        onToggleDrawer={(mode) => setDrawer((cur) => (cur === mode ? 'none' : mode))}
      />

      {/* Progressive-Disclosure Quick Filter Bar */}
      {filtersEnabled && (
        <div className="cm-filter-strip">
          <Search size={13} className="cm-muted-icon" />
          <input
            type="text"
            className="br-input br-input-sm cm-filter-input"
            placeholder="Quick filter rows matching text…"
            value={globalFilterQuery}
            onChange={(e) => setGlobalFilterQuery(e.target.value)}
          />
          <span className="cm-filter-hint">
            Click column header filter icons for per-column checkboxes.
          </span>
          {activeFilterCount > 0 && (
            <button
              type="button"
              className="br-btn br-btn-ghost br-btn-xs"
              onClick={() => {
                setGlobalFilterQuery('');
                setColumnFilters({});
              }}
            >
              Clear All Filters
            </button>
          )}
        </div>
      )}

      {/* Formula Bar + Autocomplete + Clear/Funny Error Strip */}
      <FormulaBar
        nameBoxLabel={nameBoxLabel}
        namedRanges={workbook.namedRanges ?? {}}
        value={formulaBarValue}
        isEditing={Boolean(editingCell)}
        activeValue={activeFormulaVal}
        humor={settings.humor}
        inputRef={formulaInputRef}
        onJumpToRange={handleJumpToRange}
        onOpenNamedRanges={() => setDrawer('namedRanges')}
        onStartEdit={() => {
          if (!editingCell) {
            setEditingCell(activeCell);
            setEditDraft(activeCellRaw);
            formulaCaretRef.current = activeCellRaw.length;
          }
        }}
        onChange={(next, caret) => {
          if (!editingCell) setEditingCell(activeCell);
          setEditDraft(next);
          formulaCaretRef.current = caret;
        }}
        onSelectionChange={(caret) => {
          formulaCaretRef.current = caret;
        }}
        onCommit={(moveDown) => commitEdit(moveDown ? 'down' : 'none')}
        onCancel={cancelEdit}
        onAutoSum={handleAutoSum}
      />

      {/* Main Workspace: Virtualized Grid + Docked Studio Drawer */}
      <div className="cm-workspace">
        {findOpen && (
          <FindReplaceBar
            query={findQuery}
            replaceText={replaceText}
            showReplace={showReplace}
            matchCase={matchCase}
            searchFormulas={searchFormulas}
            matchCount={findMatches.length}
            activeMatchIndex={activeMatchIndex}
            onQueryChange={setFindQuery}
            onReplaceTextChange={setReplaceText}
            onToggleShowReplace={() => setShowReplace((v) => !v)}
            onToggleMatchCase={() => setMatchCase((v) => !v)}
            onToggleSearchFormulas={() => setSearchFormulas((v) => !v)}
            onPrev={() => jumpToMatch(activeMatchIndex - 1)}
            onNext={() => jumpToMatch(activeMatchIndex + 1)}
            onReplaceOne={handleReplaceOne}
            onReplaceAll={handleReplaceAll}
            onClose={() => setFindOpen(false)}
          />
        )}

        <VirtualizedGrid
          sheet={activeSheet}
          engine={engineRef.current}
          engineVersion={engineVersion}
          visibleRows={visibleRows}
          selection={normSel}
          activeCell={activeCell}
          editingCell={editingCell}
          editDraft={editDraft}
          formulaHighlights={formulaHighlights}
          clipboard={clipboard}
          isDark={isDark}
          filtersEnabled={filtersEnabled}
          columnFilters={columnFilters}
          formatPainterActive={Boolean(formatPainterStyle)}
          inlineInputRef={inlineInputRef}
          gridScrollRef={gridScrollRef}
          onCellMouseDown={handleCellMouseDown}
          onCellMouseEnter={handleCellMouseEnter}
          onCellDoubleClick={handleCellDoubleClick}
          onRowHeaderClick={handleRowHeaderClick}
          onColHeaderClick={handleColHeaderClick}
          onCornerSelectAll={handleSelectAll}
          onContextMenu={(e, row, col, target) => {
            e.preventDefault();
            if (!editingCell) {
              if (
                row < normSel.r1 ||
                row > normSel.r2 ||
                col < normSel.c1 ||
                col > normSel.c2
              ) {
                setSelection({ anchor: { row, col }, focus: { row, col } });
              }
            }
            setContextMenu({ x: e.clientX, y: e.clientY, row, col, target });
          }}
          onEditDraftChange={(next, caret) => {
            setEditDraft(next);
            formulaCaretRef.current = caret;
          }}
          onCommitEdit={(dir) => commitEdit(dir ?? 'none')}
          onCancelEdit={cancelEdit}
          onFillCommit={handleFillCommit}
          onResizeCol={handleResizeCol}
          onAutoFitCol={handleAutoFitCol}
          onResizeRow={handleResizeRow}
          onResetRowHeight={handleResetRowHeight}
          onToggleCheckbox={(row, col, nextVal) => {
            const ref = formatA1(row, col);
            const raw = nextVal ? 'TRUE' : 'FALSE';
            commitWorkbook(
              (wb) => ({
                ...wb,
                sheets: wb.sheets.map((s, idx) =>
                  idx === activeSheetIndex
                    ? { ...s, cells: { ...s.cells, [ref]: { ...(s.cells[ref] ?? {}), raw } } }
                    : s,
                ),
              }),
              { incrementalCells: [{ sheet: activeSheet.name, cell: ref, raw }] },
            );
          }}
          onSelectDropdownOption={(row, col, value) => {
            const ref = formatA1(row, col);
            commitWorkbook(
              (wb) => ({
                ...wb,
                sheets: wb.sheets.map((s, idx) =>
                  idx === activeSheetIndex
                    ? { ...s, cells: { ...s.cells, [ref]: { ...(s.cells[ref] ?? {}), raw: value } } }
                    : s,
                ),
              }),
              { incrementalCells: [{ sheet: activeSheet.name, cell: ref, raw: value }] },
            );
            recordMacroStep('cellmate.setCell', { cell: ref, value });
          }}
          onOpenColFilter={(col, x, y) => setColFilterPopup({ col, x, y })}
          onAddMoreRows={(count) => {
            commitWorkbook((wb) => ({
              ...wb,
              sheets: wb.sheets.map((s, idx) =>
                idx === activeSheetIndex
                  ? { ...s, rows: Math.min(MAX_GRID_ROWS, s.rows + count) }
                  : s,
              ),
            }));
          }}
          onAddMoreCols={(count) => {
            commitWorkbook((wb) => ({
              ...wb,
              sheets: wb.sheets.map((s, idx) =>
                idx === activeSheetIndex
                  ? { ...s, cols: Math.min(MAX_GRID_COLS, s.cols + count) }
                  : s,
              ),
            }));
          }}
          onUpdateChartGeometry={(chartId, rect) => {
            commitWorkbook((wb) => ({
              ...wb,
              sheets: wb.sheets.map((s, idx) =>
                idx === activeSheetIndex
                  ? {
                      ...s,
                      charts: s.charts.map((ch) =>
                        ch.id === chartId ? { ...ch, floating: rect } : ch,
                      ),
                    }
                  : s,
              ),
            }));
          }}
          onDockChart={(chartId) => {
            commitWorkbook((wb) => ({
              ...wb,
              sheets: wb.sheets.map((s, idx) =>
                idx === activeSheetIndex
                  ? {
                      ...s,
                      charts: s.charts.map((ch) =>
                        ch.id === chartId ? { ...ch, floating: undefined } : ch,
                      ),
                    }
                  : s,
              ),
            }));
            setDrawer('charts');
          }}
          onSendChartToSlideways={handleSendChartToSlideways}
          onEmbedChartInTypo={handleEmbedChartInTypo}
          onDeleteChart={(chartId) => {
            commitWorkbook((wb) => ({
              ...wb,
              sheets: wb.sheets.map((s, idx) =>
                idx === activeSheetIndex
                  ? { ...s, charts: s.charts.filter((ch) => ch.id !== chartId) }
                  : s,
              ),
            }));
          }}
        />

        {/* Docked Right Studio Drawers (Conditional Formatting, Charts, Macros, Named Ranges) */}
        <StudioDrawers
          mode={drawer}
          workbook={workbook}
          sheet={activeSheet}
          engine={engineRef.current}
          selection={normSel}
          humor={settings.humor}
          isRecordingMacro={isRecordingMacro}
          recordedStepCount={recordedStepCount}
          macroScript={macroScript}
          macroResult={macroResult}
          onClose={() => setDrawer('none')}
          onAddConditionalRule={(rule: ConditionalRule) => {
            commitWorkbook((wb) => ({
              ...wb,
              sheets: wb.sheets.map((s, idx) =>
                idx === activeSheetIndex
                  ? { ...s, conditionalRules: [...(s.conditionalRules ?? []), rule] }
                  : s,
              ),
            }));
          }}
          onDeleteConditionalRule={(ruleId) => {
            commitWorkbook((wb) => ({
              ...wb,
              sheets: wb.sheets.map((s, idx) =>
                idx === activeSheetIndex
                  ? {
                      ...s,
                      conditionalRules: (s.conditionalRules ?? []).filter((r) => r.id !== ruleId),
                    }
                  : s,
              ),
            }));
          }}
          onAddChart={(chart) => {
            commitWorkbook((wb) => ({
              ...wb,
              sheets: wb.sheets.map((s, idx) =>
                idx === activeSheetIndex ? { ...s, charts: [...(s.charts ?? []), chart] } : s,
              ),
            }));
          }}
          onUpdateChart={(chart) => {
            commitWorkbook((wb) => ({
              ...wb,
              sheets: wb.sheets.map((s, idx) =>
                idx === activeSheetIndex
                  ? { ...s, charts: (s.charts ?? []).map((c) => (c.id === chart.id ? chart : c)) }
                  : s,
              ),
            }));
          }}
          onDeleteChart={(chartId) => {
            commitWorkbook((wb) => ({
              ...wb,
              sheets: wb.sheets.map((s, idx) =>
                idx === activeSheetIndex
                  ? { ...s, charts: (s.charts ?? []).filter((c) => c.id !== chartId) }
                  : s,
              ),
            }));
          }}
          onSendChartToSlideways={handleSendChartToSlideways}
          onEmbedChartInTypo={handleEmbedChartInTypo}
          onMacroScriptChange={setMacroScript}
          onRunMacroScript={executeMacroScript}
          onToggleRecordMacro={() => {
            if (recorderRef.current.isRecording()) {
              recorderRef.current.stop();
              setIsRecordingMacro(false);
            } else {
              recorderRef.current.start();
              setIsRecordingMacro(true);
              showToast('Macro recording started', {
                level: 'info',
                quip: 'Every edit and format will be captured as runnable JS.',
              });
            }
          }}
          onRecorderToScript={() => {
            setMacroScript(recorderRef.current.toScript('// Recorded Cellmate Macro'));
            showToast('Generated JS macro script from recorded steps', { level: 'success' });
          }}
          onClearRecorder={() => {
            recorderRef.current.clear();
            setRecordedStepCount(0);
          }}
          onAddNamedRange={(name, ref) => {
            commitWorkbook((wb) => ({
              ...wb,
              namedRanges: { ...(wb.namedRanges ?? {}), [name]: ref },
            }));
            showToast(`Saved named range "${name}"`, { level: 'success' });
          }}
          onDeleteNamedRange={(name) => {
            commitWorkbook((wb) => {
              const next = { ...(wb.namedRanges ?? {}) };
              delete next[name];
              return { ...wb, namedRanges: next };
            });
          }}
          onJumpToNamedRange={(name) => {
            handleJumpToRange(name);
          }}
        />
      </div>

      {/* Multi-Sheet Tab Bar & Live Selection Stats */}
      <SheetFooter
        sheets={workbook.sheets}
        activeSheet={activeSheetIndex}
        stats={selectionStats}
        visibleRowCount={visibleRows.length}
        totalRowCount={activeSheet.rows}
        isFiltered={activeFilterCount > 0}
        onSelectSheet={(idx) => {
          if (editingCell) commitEdit('none');
          commitWorkbook((wb) => ({ ...wb, activeSheet: idx }), { skipHistory: true });
          setSelection({ anchor: { row: 0, col: 0 }, focus: { row: 0, col: 0 } });
          setColumnFilters({});
          setGlobalFilterQuery('');
        }}
        onAddSheet={handleAddSheet}
        onRenameSheet={handleRenameSheet}
        onDuplicateSheet={handleDuplicateSheet}
        onMoveSheet={handleMoveSheet}
        onDeleteSheet={handleDeleteSheet}
        onClearFilters={() => {
          setGlobalFilterQuery('');
          setColumnFilters({});
        }}
      />

      {/* Right-Click Context Menu */}
      {contextMenu && (
        <ContextMenu
          menu={contextMenu}
          hasClipboard={Boolean(clipboard)}
          onClose={() => setContextMenu(null)}
          onCut={() => copySelection(true)}
          onCopy={() => copySelection(false)}
          onPaste={(mode) => handlePaste(mode)}
          onInsertRow={handleInsertRow}
          onDeleteRow={handleDeleteRow}
          onInsertCol={handleInsertCol}
          onDeleteCol={handleDeleteCol}
          onSort={(asc) => handleSort(asc)}
          onAutoFitCol={() => handleAutoFitCol(contextMenu.col)}
          onEditNote={() => {
            const ref = formatA1(contextMenu.row, contextMenu.col);
            setNoteModal({
              row: contextMenu.row,
              col: contextMenu.col,
              ref,
              note: activeSheet.cells[ref]?.note ?? '',
            });
          }}
          onEditValidation={openValidationEditor}
          onClearFormatting={clearFormatting}
          onClearContents={clearContents}
        />
      )}

      {/* Per-Column Filter Popover */}
      {colFilterPopup && (
        <ColumnFilterPopover
          col={colFilterPopup.col}
          x={colFilterPopup.x}
          y={colFilterPopup.y}
          uniqueValues={colFilterUniqueValues}
          allowedValues={columnFilters[colFilterPopup.col]?.allowedValues}
          onApply={(col, nextAllowed) => {
            setColumnFilters((prev) => {
              const next = { ...prev };
              if (!nextAllowed) delete next[col];
              else next[col] = { allowedValues: nextAllowed };
              return next;
            });
          }}
          onSort={(col, asc) => handleSort(asc, col)}
          onClose={() => setColFilterPopup(null)}
        />
      )}

      {/* Cell Note Modal */}
      <CellNoteModal
        state={noteModal}
        onChange={(note) => setNoteModal((prev) => (prev ? { ...prev, note } : null))}
        onSave={() => {
          if (!noteModal) return;
          const clean = noteModal.note.trim();
          commitWorkbook((wb) => ({
            ...wb,
            sheets: wb.sheets.map((s, idx) => {
              if (idx !== activeSheetIndex) return s;
              const cur = s.cells[noteModal.ref] ?? { raw: '' };
              const nextCells = { ...s.cells };
              if (!clean && cur.raw === '' && !cur.style) {
                delete nextCells[noteModal.ref];
              } else {
                nextCells[noteModal.ref] = {
                  ...cur,
                  note: clean || undefined,
                };
              }
              return { ...s, cells: nextCells };
            }),
          }));
          setNoteModal(null);
        }}
        onDelete={() => {
          if (!noteModal) return;
          commitWorkbook((wb) => ({
            ...wb,
            sheets: wb.sheets.map((s, idx) => {
              if (idx !== activeSheetIndex) return s;
              const cur = s.cells[noteModal.ref];
              if (!cur) return s;
              const nextCells = { ...s.cells };
              if (cur.raw === '' && !cur.style) delete nextCells[noteModal.ref];
              else nextCells[noteModal.ref] = { raw: cur.raw, ...(cur.style ? { style: cur.style } : {}) };
              return { ...s, cells: nextCells };
            }),
          }));
          setNoteModal(null);
        }}
        onClose={() => setNoteModal(null)}
      />

      {/* Data Validation Modal */}
      <DataValidationModal
        state={validationModal}
        onChange={(patch) => setValidationModal((prev) => (prev ? { ...prev, ...patch } : null))}
        onSave={handleSaveValidation}
        onClose={() => setValidationModal(null)}
      />

      {/* Shared Version History Drawer */}
      <VersionHistoryDrawer
        open={drawer === 'versions'}
        fileId={activeFileId}
        onClose={() => setDrawer('none')}
        onRestored={() => {
          loadedDocKeyRef.current = null;
          void reload();
        }}
      />
    </div>
  );
}
