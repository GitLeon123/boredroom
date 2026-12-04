import { useMemo, useState } from 'react';
import {
  BarChart3,
  Bookmark,
  Circle,
  ExternalLink,
  FileText,
  Palette,
  Play,
  Plus,
  Presentation,
  RotateCcw,
  Square,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import type {
  CellmateWorkbook,
  ConditionalRule,
  SheetChart,
  SpreadsheetSheet,
} from '@/core/models';
import type { HumorDial } from '@/core/settings';
import { uid } from '@/core/utils';
import type { FormulaEngine } from '@/engines/formulas';
import { STARTER_MACROS, type MacroRunResult } from '@/engines/macros';
import type { DrawerMode, NormalizedRange } from '../types';
import {
  CHART_PALETTE,
  extractChartData,
  formatRangeA1,
  inferChartFromSelection,
} from '../utils';
import { ChartRenderer } from './ChartRenderer';

export interface StudioDrawersProps {
  mode: DrawerMode;
  workbook: CellmateWorkbook;
  sheet: SpreadsheetSheet;
  engine: FormulaEngine;
  selection: NormalizedRange;
  humor: HumorDial;
  // Macros
  isRecordingMacro: boolean;
  recordedStepCount: number;
  macroScript: string;
  macroResult: MacroRunResult | null;
  onClose: () => void;
  // Conditional Rules
  onAddConditionalRule: (rule: ConditionalRule) => void;
  onDeleteConditionalRule: (ruleId: string) => void;
  // Charts
  onAddChart: (chart: SheetChart) => void;
  onUpdateChart: (chart: SheetChart) => void;
  onDeleteChart: (chartId: string) => void;
  onSendChartToSlideways: (chart: SheetChart) => void;
  onEmbedChartInTypo: (chart: SheetChart) => void;
  // Macros
  onMacroScriptChange: (script: string) => void;
  onRunMacroScript: (script: string) => void;
  onToggleRecordMacro: () => void;
  onRecorderToScript: () => void;
  onClearRecorder: () => void;
  // Named Ranges
  onAddNamedRange: (name: string, ref: string) => void;
  onDeleteNamedRange: (name: string) => void;
  onJumpToNamedRange: (name: string) => void;
}

const COND_PRESETS = [
  { label: 'Rose', bg: '#FEE2E2', text: '#B91C1C' },
  { label: 'Mint', bg: '#ECFDF5', text: '#15803D' },
  { label: 'Amber', bg: '#FEF3C7', text: '#B45309' },
  { label: 'Sky', bg: '#EFF6FF', text: '#1D4ED8' },
  { label: 'Lavender', bg: '#F3E8FF', text: '#6D28D9' },
] as const;

const COND_OP_LABELS: Record<ConditionalRule['op'], string> = {
  gt: 'Greater than (>)',
  gte: 'Greater or equal (>=)',
  lt: 'Less than (<)',
  lte: 'Less or equal (<=)',
  eq: 'Equals (=)',
  neq: 'Not equal (!=)',
  between: 'Between',
  contains: 'Text contains',
  colorScale: 'Color Scale (Heatmap)',
  dataBar: 'In-Cell Data Bar',
};

export function StudioDrawers(props: StudioDrawersProps) {
  const { mode, onClose } = props;
  if (mode === 'none' || mode === 'versions') return null;

  return (
    <aside className="cm-drawer" aria-label="Spreadsheet Studio Drawer">
      {mode === 'conditional' && <ConditionalFormattingPanel {...props} onClose={onClose} />}
      {mode === 'charts' && <ChartsStudioPanel {...props} onClose={onClose} />}
      {mode === 'macros' && <MacrosStudioPanel {...props} onClose={onClose} />}
      {mode === 'namedRanges' && <NamedRangesPanel {...props} onClose={onClose} />}
    </aside>
  );
}

// ---------------------------------------------------------------------------
// 1. Conditional Formatting Drawer
// ---------------------------------------------------------------------------

function ConditionalFormattingPanel({
  sheet,
  selection,
  onAddConditionalRule,
  onDeleteConditionalRule,
  onClose,
}: StudioDrawersProps) {
  const selA1 = formatRangeA1(selection);
  const [range, setRange] = useState(selA1);
  const [op, setOp] = useState<ConditionalRule['op']>('gt');
  const [threshold, setThreshold] = useState('0');
  const [threshold2, setThreshold2] = useState('100');
  const [presetIdx, setPresetIdx] = useState(0);

  const needsThreshold = op !== 'colorScale' && op !== 'dataBar';
  const needsSecond = op === 'between';

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanRange = (range.trim() || selA1).toUpperCase();
    const preset = COND_PRESETS[presetIdx] ?? COND_PRESETS[0];
    onAddConditionalRule({
      id: uid('cond'),
      range: cleanRange,
      op,
      threshold: threshold.trim(),
      ...(needsSecond ? { threshold2: threshold2.trim() } : {}),
      bgColor: op === 'dataBar' ? '#1D9A6C' : preset.bg,
      textColor: op === 'dataBar' || op === 'colorScale' ? undefined : preset.text,
    });
  };

  return (
    <>
      <div className="cm-drawer-header">
        <div className="cm-drawer-title-group">
          <Palette size={15} className="cm-accent-icon" />
          <strong>Conditional Formatting</strong>
        </div>
        <button type="button" className="br-icon-btn br-icon-btn-sm" onClick={onClose} aria-label="Close">
          <X size={15} />
        </button>
      </div>

      <div className="cm-drawer-body">
        <form className="cm-card cm-form-stack" onSubmit={handleAdd}>
          <div className="cm-field-row">
            <label className="cm-field-label">Apply to Range</label>
            <div className="cm-inline-input-btn">
              <input
                type="text"
                className="br-input br-input-sm br-mono"
                value={range}
                onChange={(e) => setRange(e.target.value)}
                placeholder="e.g. D2:D20"
              />
              <button
                type="button"
                className="br-btn br-btn-subtle br-btn-xs"
                onClick={() => setRange(selA1)}
                title="Use current selection"
              >
                Use {selA1}
              </button>
            </div>
          </div>

          <div className="cm-field-row">
            <label className="cm-field-label">Condition</label>
            <select
              className="br-select"
              value={op}
              onChange={(e) => setOp(e.target.value as ConditionalRule['op'])}
            >
              {Object.entries(COND_OP_LABELS).map(([k, lbl]) => (
                <option key={k} value={k}>
                  {lbl}
                </option>
              ))}
            </select>
          </div>

          {needsThreshold && (
            <div className={needsSecond ? 'cm-two-col' : 'cm-field-row'}>
              <div>
                <label className="cm-field-label">
                  {op === 'contains' ? 'Text' : needsSecond ? 'Min' : 'Value'}
                </label>
                <input
                  type="text"
                  className="br-input br-input-sm"
                  value={threshold}
                  onChange={(e) => setThreshold(e.target.value)}
                />
              </div>
              {needsSecond && (
                <div>
                  <label className="cm-field-label">Max</label>
                  <input
                    type="text"
                    className="br-input br-input-sm"
                    value={threshold2}
                    onChange={(e) => setThreshold2(e.target.value)}
                  />
                </div>
              )}
            </div>
          )}

          {op !== 'colorScale' && (
            <div className="cm-field-row">
              <label className="cm-field-label">Highlight Style</label>
              <div className="cm-cond-swatches">
                {COND_PRESETS.map((p, idx) => (
                  <button
                    key={p.label}
                    type="button"
                    className="cm-cond-chip"
                    data-active={presetIdx === idx}
                    style={{ background: p.bg, color: p.text }}
                    onClick={() => setPresetIdx(idx)}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          <button type="submit" className="br-btn br-btn-primary br-btn-sm">
            <Plus size={13} /> Add Formatting Rule
          </button>
        </form>

        <div className="cm-section-head">
          <span>Active Rules ({sheet.conditionalRules.length})</span>
        </div>

        {sheet.conditionalRules.length === 0 ? (
          <div className="cm-drawer-empty">
            No conditional rules on this sheet yet. Highlight over-budget rows, add heatmaps, or show in-cell data bars.
          </div>
        ) : (
          <div className="cm-list-stack">
            {sheet.conditionalRules.map((rule) => (
              <div key={rule.id} className="cm-rule-card">
                <div className="cm-rule-main">
                  <span
                    className="cm-rule-dot"
                    style={{
                      background:
                        rule.op === 'colorScale'
                          ? 'linear-gradient(90deg, #F87171, #FBBF24, #34D399)'
                          : rule.bgColor,
                    }}
                  />
                  <div className="cm-rule-info">
                    <div className="cm-rule-title">
                      <span className="br-mono">{rule.range}</span> · {COND_OP_LABELS[rule.op]}
                    </div>
                    {rule.op !== 'colorScale' && rule.op !== 'dataBar' && (
                      <div className="cm-rule-sub">
                        {rule.op === 'between'
                          ? `${rule.threshold} and ${rule.threshold2 ?? ''}`
                          : rule.threshold}
                      </div>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  className="br-icon-btn br-icon-btn-sm"
                  onClick={() => onDeleteConditionalRule(rule.id)}
                  title="Remove rule"
                >
                  <Trash2 size={13} />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------
// 2. Charts Studio Drawer
// ---------------------------------------------------------------------------

function ChartsStudioPanel({
  sheet,
  engine,
  selection,
  onAddChart,
  onUpdateChart,
  onDeleteChart,
  onSendChartToSlideways,
  onEmbedChartInTypo,
  onClose,
}: StudioDrawersProps) {
  const handleCreateFromSelection = () => {
    const nextChart = inferChartFromSelection(sheet, engine, selection);
    onAddChart(nextChart);
  };

  return (
    <>
      <div className="cm-drawer-header">
        <div className="cm-drawer-title-group">
          <BarChart3 size={15} className="cm-accent-icon" />
          <strong>Charts Studio</strong>
        </div>
        <div style={{ display: 'flex', gap: 4 }}>
          <button
            type="button"
            className="br-btn br-btn-primary br-btn-xs"
            onClick={handleCreateFromSelection}
          >
            <Plus size={12} /> Chart
          </button>
          <button type="button" className="br-icon-btn br-icon-btn-sm" onClick={onClose} aria-label="Close">
            <X size={15} />
          </button>
        </div>
      </div>

      <div className="cm-drawer-body">
        {sheet.charts.length === 0 ? (
          <div className="cm-drawer-empty">
            <p>Select cells on the sheet and click <strong>+ Chart</strong> to visualize live multi-series data.</p>
            <button
              type="button"
              className="br-btn br-btn-primary br-btn-sm"
              style={{ marginTop: 10 }}
              onClick={handleCreateFromSelection}
            >
              <Plus size={13} /> Create Chart from Selection
            </button>
          </div>
        ) : (
          <div className="cm-list-stack">
            {sheet.charts.map((chart) => {
              const extracted = extractChartData(chart, sheet, engine);
              const isFloating = Boolean(chart.floating);
              return (
                <div key={chart.id} className="cm-chart-card">
                  <div className="cm-chart-card-head">
                    <input
                      type="text"
                      className="cm-chart-title-input"
                      value={chart.title}
                      onChange={(e) => onUpdateChart({ ...chart, title: e.target.value })}
                      aria-label="Chart title"
                    />
                    <button
                      type="button"
                      className="br-icon-btn br-icon-btn-sm"
                      title={isFloating ? 'Dock chart in drawer only' : 'Float resizable chart on sheet'}
                      data-active={isFloating}
                      onClick={() =>
                        onUpdateChart({
                          ...chart,
                          floating: isFloating ? undefined : { x: 460, y: 56, w: 380, h: 260 },
                        })
                      }
                    >
                      <ExternalLink size={13} />
                    </button>
                    <button
                      type="button"
                      className="br-icon-btn br-icon-btn-sm"
                      title="Delete chart"
                      onClick={() => onDeleteChart(chart.id)}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>

                  <ChartRenderer chart={chart} data={extracted} height={185} compact />

                  <div className="cm-chart-controls">
                    <div className="cm-two-col">
                      <div>
                        <label className="cm-field-label">Chart Type</label>
                        <select
                          className="br-select"
                          value={chart.kind}
                          onChange={(e) =>
                            onUpdateChart({ ...chart, kind: e.target.value as SheetChart['kind'] })
                          }
                        >
                          <option value="bar">Bar</option>
                          <option value="stackedBar">Stacked Bar</option>
                          <option value="line">Line</option>
                          <option value="area">Area</option>
                          <option value="pie">Pie</option>
                          <option value="donut">Donut</option>
                          <option value="scatter">Scatter</option>
                        </select>
                      </div>
                      <div>
                        <label className="cm-field-label">Labels Range</label>
                        <input
                          type="text"
                          className="br-input br-input-sm br-mono"
                          value={chart.labelRange}
                          onChange={(e) =>
                            onUpdateChart({ ...chart, labelRange: e.target.value.toUpperCase() })
                          }
                        />
                      </div>
                    </div>

                    <div className="cm-series-header">
                      <label className="cm-field-label">Data Series</label>
                      <button
                        type="button"
                        className="cm-link-btn"
                        onClick={() =>
                          onUpdateChart({
                            ...chart,
                            seriesRanges: [
                              ...chart.seriesRanges,
                              {
                                name: `Series ${chart.seriesRanges.length + 1}`,
                                range: formatRangeA1(selection),
                                color: CHART_PALETTE[chart.seriesRanges.length % CHART_PALETTE.length],
                              },
                            ],
                          })
                        }
                      >
                        + Add Series
                      </button>
                    </div>

                    {chart.seriesRanges.map((s, sIdx) => (
                      <div key={sIdx} className="cm-series-row">
                        <input
                          type="color"
                          className="cm-color-dot-input"
                          value={s.color || CHART_PALETTE[sIdx % CHART_PALETTE.length]}
                          onChange={(e) => {
                            const next = chart.seriesRanges.map((item, idx) =>
                              idx === sIdx ? { ...item, color: e.target.value } : item,
                            );
                            onUpdateChart({ ...chart, seriesRanges: next });
                          }}
                          title="Series color"
                        />
                        <input
                          type="text"
                          className="br-input br-input-sm"
                          value={s.name}
                          placeholder="Name"
                          onChange={(e) => {
                            const next = chart.seriesRanges.map((item, idx) =>
                              idx === sIdx ? { ...item, name: e.target.value } : item,
                            );
                            onUpdateChart({ ...chart, seriesRanges: next });
                          }}
                        />
                        <input
                          type="text"
                          className="br-input br-input-sm br-mono"
                          style={{ width: 82, flexShrink: 0 }}
                          value={s.range}
                          placeholder="B2:B6"
                          onChange={(e) => {
                            const next = chart.seriesRanges.map((item, idx) =>
                              idx === sIdx ? { ...item, range: e.target.value.toUpperCase() } : item,
                            );
                            onUpdateChart({ ...chart, seriesRanges: next });
                          }}
                        />
                        {chart.seriesRanges.length > 1 && (
                          <button
                            type="button"
                            className="br-icon-btn br-icon-btn-sm"
                            onClick={() =>
                              onUpdateChart({
                                ...chart,
                                seriesRanges: chart.seriesRanges.filter((_, idx) => idx !== sIdx),
                              })
                            }
                            aria-label="Remove series"
                          >
                            <X size={12} />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>

                  {/* Cross-App 1-Click Handoffs */}
                  <div className="cm-chart-handoffs">
                    <button
                      type="button"
                      className="br-btn br-btn-subtle br-btn-xs"
                      onClick={() => onSendChartToSlideways(chart)}
                    >
                      <Presentation size={12} /> Send to Slideways
                    </button>
                    <button
                      type="button"
                      className="br-btn br-btn-subtle br-btn-xs"
                      onClick={() => onEmbedChartInTypo(chart)}
                    >
                      <FileText size={12} /> Embed in Typo
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------
// 3. JS Macros & Live Recorder Drawer
// ---------------------------------------------------------------------------

function MacrosStudioPanel({
  humor,
  isRecordingMacro,
  recordedStepCount,
  macroScript,
  macroResult,
  onMacroScriptChange,
  onRunMacroScript,
  onToggleRecordMacro,
  onRecorderToScript,
  onClearRecorder,
  onClose,
}: StudioDrawersProps) {
  const relevantStarters = useMemo(
    () => STARTER_MACROS.filter((m) => m.targetApp === 'cellmate' || m.targetApp === 'any'),
    [],
  );

  return (
    <>
      <div className="cm-drawer-header">
        <div className="cm-drawer-title-group">
          <Terminal size={15} className="cm-accent-icon" />
          <strong>JS Macros & Recorder</strong>
        </div>
        <button type="button" className="br-icon-btn br-icon-btn-sm" onClick={onClose} aria-label="Close">
          <X size={15} />
        </button>
      </div>

      <div className="cm-drawer-body">
        {/* Live Macro Recorder Card */}
        <div className="cm-card cm-recorder-card">
          <div className="cm-recorder-top">
            <div>
              <div className="cm-card-title">Live Macro Recorder</div>
              <div className="cm-card-sub br-tabular">
                {isRecordingMacro
                  ? `Recording edits & formatting… (${recordedStepCount} steps)`
                  : `${recordedStepCount} step${recordedStepCount === 1 ? '' : 's'} captured`}
              </div>
            </div>
            <button
              type="button"
              className={`br-btn br-btn-xs ${isRecordingMacro ? 'br-btn-danger' : 'br-btn-primary'}`}
              onClick={onToggleRecordMacro}
            >
              {isRecordingMacro ? (
                <>
                  <Square size={11} /> Stop
                </>
              ) : (
                <>
                  <Circle size={11} fill="currentColor" /> Record
                </>
              )}
            </button>
          </div>
          {recordedStepCount > 0 && (
            <div className="cm-recorder-actions">
              <button
                type="button"
                className="br-btn br-btn-subtle br-btn-xs"
                onClick={onRecorderToScript}
              >
                Convert to JS Script
              </button>
              <button
                type="button"
                className="br-btn br-btn-ghost br-btn-xs"
                onClick={onClearRecorder}
              >
                <RotateCcw size={11} /> Clear
              </button>
            </div>
          )}
        </div>

        {/* Starter Macros */}
        <div className="cm-section-head">
          <span>Starter Macros</span>
        </div>
        <div className="cm-list-stack">
          {relevantStarters.map((m) => (
            <div key={m.id} className="cm-macro-starter">
              <div className="cm-macro-starter-info">
                <div className="cm-card-title">{m.name}</div>
                <div className="cm-card-sub">
                  {humor === 'full' ? m.humorNote : m.description}
                </div>
              </div>
              <div className="cm-macro-starter-btns">
                <button
                  type="button"
                  className="br-btn br-btn-ghost br-btn-xs"
                  onClick={() => onMacroScriptChange(m.script)}
                >
                  Edit
                </button>
                <button
                  type="button"
                  className="br-btn br-btn-subtle br-btn-xs"
                  onClick={() => {
                    onMacroScriptChange(m.script);
                    onRunMacroScript(m.script);
                  }}
                >
                  <Play size={11} /> Run
                </button>
              </div>
            </div>
          ))}
        </div>

        {/* Script Editor */}
        <div className="cm-section-head">
          <span>Sandboxed JS Script</span>
          <span className="cm-api-hint br-mono">sheet.setCell · formatRange · autosumCol</span>
        </div>
        <textarea
          className="br-textarea br-mono cm-macro-editor"
          rows={9}
          spellCheck={false}
          value={macroScript}
          onChange={(e) => onMacroScriptChange(e.target.value)}
          placeholder={'// Example:\nsheet.formatRange("A1:E1", { bold: true, bgColor: "#ECFDF5" });\nsheet.autosumCol("B2:B6", "B7");'}
        />
        <div className="cm-macro-run-row">
          <button
            type="button"
            className="br-btn br-btn-primary br-btn-sm"
            onClick={() => onRunMacroScript(macroScript)}
          >
            <Play size={13} /> Run Macro
          </button>
        </div>

        {/* Error & Live Execution Trace */}
        {macroResult && !macroResult.ok && macroResult.error && (
          <div className="cm-macro-error">
            <div className="cm-macro-error-msg">{macroResult.error.message}</div>
            {humor === 'full' && (
              <div className="cm-macro-error-quip">{macroResult.error.quip}</div>
            )}
          </div>
        )}

        {macroResult && macroResult.trace.length > 0 && (
          <div className="cm-macro-trace">
            <div className="cm-trace-head">
              <span>Execution Trace</span>
              <span className="br-tabular">{macroResult.stepsExecuted} steps</span>
            </div>
            <div className="cm-trace-lines br-mono">
              {macroResult.trace.map((line, i) => (
                <div key={i} className="cm-trace-line">
                  {line}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------
// 4. Named Ranges Drawer
// ---------------------------------------------------------------------------

function NamedRangesPanel({
  workbook,
  sheet,
  selection,
  onAddNamedRange,
  onDeleteNamedRange,
  onJumpToNamedRange,
  onClose,
}: StudioDrawersProps) {
  const defaultRef = `'${sheet.name}'!${formatRangeA1(selection)}`;
  const [name, setName] = useState('');
  const [ref, setRef] = useState(defaultRef);

  const entries = Object.entries(workbook.namedRanges ?? {});

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = name.trim().replace(/\s+/g, '_');
    if (!clean || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(clean)) return;
    onAddNamedRange(clean, ref.trim() || defaultRef);
    setName('');
  };

  return (
    <>
      <div className="cm-drawer-header">
        <div className="cm-drawer-title-group">
          <Bookmark size={15} className="cm-accent-icon" />
          <strong>Named Ranges</strong>
        </div>
        <button type="button" className="br-icon-btn br-icon-btn-sm" onClick={onClose} aria-label="Close">
          <X size={15} />
        </button>
      </div>

      <div className="cm-drawer-body">
        <form className="cm-card cm-form-stack" onSubmit={handleSubmit}>
          <div className="cm-field-row">
            <label className="cm-field-label">Range Name</label>
            <input
              type="text"
              className="br-input br-input-sm"
              placeholder="e.g. CoffeeBudget"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div className="cm-field-row">
            <label className="cm-field-label">Reference</label>
            <div className="cm-inline-input-btn">
              <input
                type="text"
                className="br-input br-input-sm br-mono"
                value={ref}
                onChange={(e) => setRef(e.target.value)}
              />
              <button
                type="button"
                className="br-btn br-btn-subtle br-btn-xs"
                onClick={() => setRef(defaultRef)}
              >
                Current
              </button>
            </div>
          </div>
          <button type="submit" className="br-btn br-btn-primary br-btn-sm">
            <Plus size={13} /> Save Named Range
          </button>
        </form>

        <div className="cm-section-head">
          <span>Workbook Named Ranges ({entries.length})</span>
        </div>

        {entries.length === 0 ? (
          <div className="cm-drawer-empty">
            Define named ranges like <code>CoffeeBudget</code> to reuse them across formulas and jump via the Name Box.
          </div>
        ) : (
          <div className="cm-list-stack">
            {entries.map(([k, v]) => (
              <div key={k} className="cm-rule-card">
                <button
                  type="button"
                  className="cm-named-jump-btn"
                  onClick={() => onJumpToNamedRange(k)}
                >
                  <div className="cm-rule-title">{k}</div>
                  <div className="cm-rule-sub br-mono">{v}</div>
                </button>
                <button
                  type="button"
                  className="br-icon-btn br-icon-btn-sm"
                  onClick={() => onDeleteNamedRange(k)}
                  title="Delete named range"
                >
                  <Trash2 size={13} />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  );
}
