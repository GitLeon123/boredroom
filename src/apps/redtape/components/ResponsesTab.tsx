import { useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  FileJson,
  FileSpreadsheet,
  FileText,
  Filter,
  PieChart,
  Presentation,
  Search,
  Sparkles,
  Star,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { EmptyState } from '@/components';
import { formatShortDate, type FormQuestion, type FormSubmission, type RedTapeForm } from '@/core';
import { useWorkspace } from '@/storage';
import {
  computeAverageCompletionPct,
  computeChoiceStats,
  computeFormAverageRating,
  computeFormPrimaryNps,
  computeMatrixStats,
  computeNpsStats,
  computeRatingStats,
  doesSubmissionMatchFilter,
  formatAnswerForDisplay,
  parseHoardFileRef,
  type CrossFilter,
  type OptionStat,
} from '../utils';
import { FieldKindBadge } from './FieldTypePicker';
import { SubmissionDrawer } from './SubmissionDrawer';

export interface ResponsesTabProps {
  form: RedTapeForm;
  onSimulateCrowd: () => void;
  onAnalyzeInCellmate: () => void;
  onTurnIntoDeck: () => void;
  onExportCsv: () => void;
  onExportJson: () => void;
  onImportJsonFile: (file: File) => void;
  onDeleteSubmission: (subId: string) => void;
  onSwitchToFill: () => void;
}

const PAGE_SIZE = 15;

// ---------------------------------------------------------------------------
// Interactive SVG Donut Chart (Click-to-Cross-Filter + Hover Readout)
// ---------------------------------------------------------------------------

function InteractiveDonutChart({
  items,
  selectedValue,
  onSelect,
}: {
  items: readonly OptionStat[];
  selectedValue: string | null;
  onSelect: (label: string) => void;
}) {
  const [hovered, setHovered] = useState<OptionStat | null>(null);
  const total = items.reduce((acc, item) => acc + item.count, 0);
  const radius = 56;
  const strokeWidth = 22;
  const circumference = 2 * Math.PI * radius;

  let offset = 0;
  const slices = items
    .filter((i) => i.count > 0)
    .map((item) => {
      const fraction = total > 0 ? item.count / total : 0;
      const length = fraction * circumference;
      const slice = { item, length, dashOffset: -offset };
      offset += length;
      return slice;
    });

  const activeItem =
    hovered ?? (selectedValue ? items.find((i) => i.label === selectedValue) ?? null : null);

  return (
    <div className="rt-donut-layout">
      <div className="rt-donut-svg-wrap">
        <svg viewBox="0 0 160 160" className="rt-donut-svg" role="img" aria-label="Distribution donut chart">
          <circle
            cx="80"
            cy="80"
            r={radius}
            fill="none"
            stroke="var(--bg-surface-subtle)"
            strokeWidth={strokeWidth}
          />
          {slices.map(({ item, length, dashOffset }) => {
            const isSelected = selectedValue === item.label;
            const dimmed = Boolean(selectedValue && !isSelected);
            return (
              <circle
                key={item.label}
                cx="80"
                cy="80"
                r={radius}
                fill="none"
                stroke={item.color}
                strokeWidth={hovered?.label === item.label || isSelected ? strokeWidth + 3 : strokeWidth}
                strokeDasharray={`${Math.max(0, length - 1.5)} ${circumference}`}
                strokeDashoffset={dashOffset}
                transform="rotate(-90 80 80)"
                opacity={dimmed ? 0.35 : 1}
                className="rt-donut-slice"
                onMouseEnter={() => setHovered(item)}
                onMouseLeave={() => setHovered(null)}
                onClick={() => onSelect(item.label)}
              >
                <title>{`${item.label}: ${item.count} (${item.pct}%)`}</title>
              </circle>
            );
          })}
          <text x="80" y="76" textAnchor="middle" className="rt-donut-center-val">
            {activeItem ? `${activeItem.pct}%` : total}
          </text>
          <text x="80" y="94" textAnchor="middle" className="rt-donut-center-sub">
            {activeItem ? `${activeItem.count} resp` : 'total'}
          </text>
        </svg>
      </div>

      <div className="rt-donut-legend">
        {items.map((item) => {
          const isSelected = selectedValue === item.label;
          const dimmed = Boolean(selectedValue && !isSelected);
          return (
            <button
              key={item.label}
              type="button"
              className="rt-donut-legend-row"
              data-selected={isSelected}
              data-dimmed={dimmed}
              onMouseEnter={() => setHovered(item)}
              onMouseLeave={() => setHovered(null)}
              onClick={() => onSelect(item.label)}
              title="Click to cross-filter all charts and responses"
            >
              <span className="rt-legend-dot" style={{ backgroundColor: item.color }} />
              <span className="rt-legend-label">{item.label}</span>
              <span className="rt-legend-stat br-tabular">
                {item.count} ({item.pct}%)
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Interactive SVG Horizontal Bar Chart (Click-to-Cross-Filter + Tooltips)
// ---------------------------------------------------------------------------

function InteractiveBarChart({
  items,
  selectedValue,
  onSelect,
  formatLabel,
}: {
  items: readonly OptionStat[];
  selectedValue: string | null;
  onSelect: (label: string) => void;
  formatLabel?: (label: string) => string;
}) {
  const [hoveredLabel, setHoveredLabel] = useState<string | null>(null);
  const maxCount = Math.max(1, ...items.map((i) => i.count));
  const rowH = 34;
  const chartH = Math.max(36, items.length * rowH + 6);
  const barX = 186;
  const barMaxW = 330;

  return (
    <div className="rt-svg-bar-wrap">
      <svg
        viewBox={`0 0 640 ${chartH}`}
        className="rt-svg-bar"
        role="img"
        aria-label="Response distribution bar chart"
      >
        {items.map((item, idx) => {
          const y = idx * rowH + 4;
          const w = item.count > 0 ? Math.max(6, (item.count / maxCount) * barMaxW) : 0;
          const isSelected = selectedValue === item.label;
          const dimmed = Boolean(selectedValue && !isSelected);
          const isHovered = hoveredLabel === item.label;
          const labelText = formatLabel ? formatLabel(item.label) : item.label;
          const truncated = labelText.length > 26 ? `${labelText.slice(0, 25)}…` : labelText;

          return (
            <g
              key={item.label}
              className="rt-svg-bar-row"
              opacity={dimmed ? 0.38 : 1}
              onMouseEnter={() => setHoveredLabel(item.label)}
              onMouseLeave={() => setHoveredLabel(null)}
              onClick={() => onSelect(item.label)}
            >
              <title>{`${labelText}: ${item.count} responses (${item.pct}%) — Click to filter`}</title>
              <rect
                x="0"
                y={y - 2}
                width="640"
                height={rowH - 2}
                rx="6"
                fill={
                  isSelected
                    ? 'var(--accent-soft)'
                    : isHovered
                      ? 'var(--bg-hover)'
                      : 'transparent'
                }
              />
              <text
                x="10"
                y={y + 18}
                className="rt-svg-label"
                fontWeight={isSelected ? 600 : 500}
              >
                {truncated}
              </text>
              <rect
                x={barX}
                y={y + 6}
                width={barMaxW}
                height="16"
                rx="5"
                fill="var(--bg-surface-subtle)"
              />
              {w > 0 && (
                <rect
                  x={barX}
                  y={y + 6}
                  width={w}
                  height="16"
                  rx="5"
                  fill={item.color}
                  stroke={isSelected ? 'var(--text-primary)' : 'none'}
                  strokeWidth={isSelected ? 1.5 : 0}
                />
              )}
              <text x={barX + barMaxW + 12} y={y + 18} className="rt-svg-stat">
                {item.count} ({item.pct}%)
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Per-Question Analytics Card
// ---------------------------------------------------------------------------

function QuestionAnalyticsCard({
  question,
  qIndex,
  submissions,
  accentColor,
  activeFilter,
  onToggleFilter,
  onOpenHoardFile,
}: {
  question: FormQuestion;
  qIndex: number;
  submissions: readonly FormSubmission[];
  accentColor: string;
  activeFilter: CrossFilter | null;
  onToggleFilter: (filter: CrossFilter) => void;
  onOpenHoardFile: (fileId: string) => void;
}) {
  const [chartType, setChartType] = useState<'bar' | 'donut'>(
    question.kind === 'yes_no' ? 'donut' : 'bar',
  );
  const [expandedText, setExpandedText] = useState(false);

  const prompt = question.prompt.trim() || `Question ${qIndex + 1}`;
  const selectedForThisQ =
    activeFilter && activeFilter.questionId === question.id ? activeFilter.value : null;

  const isChoice =
    question.kind === 'single_choice' ||
    question.kind === 'multi_choice' ||
    question.kind === 'dropdown' ||
    question.kind === 'yes_no';

  if (isChoice) {
    const { items, answeredCount } = computeChoiceStats(question, submissions, accentColor);
    return (
      <article className="rt-chart-card">
        <div className="rt-chart-head">
          <div className="rt-chart-title-wrap">
            <span className="rt-chart-qnum br-tabular">Q{qIndex + 1}</span>
            <h3 className="rt-chart-title">{prompt}</h3>
          </div>
          <div className="rt-chart-head-right">
            <span className="rt-chart-count br-tabular">{answeredCount} answered</span>
            <div className="rt-chart-mode-toggle" role="group" aria-label="Chart style">
              <button
                type="button"
                className="br-icon-btn br-icon-btn-sm"
                data-active={chartType === 'bar'}
                onClick={() => setChartType('bar')}
                title="Bar chart"
                aria-label="Bar chart"
              >
                <BarChart3 size={13} />
              </button>
              <button
                type="button"
                className="br-icon-btn br-icon-btn-sm"
                data-active={chartType === 'donut'}
                onClick={() => setChartType('donut')}
                title="Donut chart"
                aria-label="Donut chart"
              >
                <PieChart size={13} />
              </button>
            </div>
          </div>
        </div>

        {chartType === 'bar' ? (
          <InteractiveBarChart
            items={items}
            selectedValue={selectedForThisQ}
            onSelect={(val) =>
              onToggleFilter({
                questionId: question.id,
                questionPrompt: prompt,
                value: val,
                matchKind: 'exact',
                displayValue: val,
              })
            }
          />
        ) : (
          <InteractiveDonutChart
            items={items}
            selectedValue={selectedForThisQ}
            onSelect={(val) =>
              onToggleFilter({
                questionId: question.id,
                questionPrompt: prompt,
                value: val,
                matchKind: 'exact',
                displayValue: val,
              })
            }
          />
        )}
      </article>
    );
  }

  if (question.kind === 'rating') {
    const { items, answeredCount, average } = computeRatingStats(question, submissions);
    return (
      <article className="rt-chart-card">
        <div className="rt-chart-head">
          <div className="rt-chart-title-wrap">
            <span className="rt-chart-qnum br-tabular">Q{qIndex + 1}</span>
            <h3 className="rt-chart-title">{prompt}</h3>
          </div>
          <div className="rt-chart-head-right">
            <span className="rt-rating-pill br-tabular">
              <Star size={12} fill="#F59E0B" stroke="#F59E0B" />
              {answeredCount > 0 ? `Avg ${average.toFixed(2)} / 5` : 'No ratings'}
            </span>
          </div>
        </div>

        <InteractiveBarChart
          items={items}
          selectedValue={selectedForThisQ}
          formatLabel={(star) => `${'★'.repeat(Number(star))} (${star})`}
          onSelect={(star) =>
            onToggleFilter({
              questionId: question.id,
              questionPrompt: prompt,
              value: star,
              matchKind: 'exact',
              displayValue: `${star} ★`,
            })
          }
        />
      </article>
    );
  }

  if (question.kind === 'nps') {
    const stats = computeNpsStats(question, submissions);
    const maxBar = Math.max(1, ...stats.histogram.map((h) => h.count));
    const npsTone = stats.npsScore >= 30 ? 'promoter' : stats.npsScore >= 0 ? 'passive' : 'detractor';
    const segments: {
      key: 'Detractors (0–6)' | 'Passives (7–8)' | 'Promoters (9–10)';
      pct: number;
      count: number;
      color: string;
    }[] = [
      { key: 'Detractors (0–6)', pct: stats.detractorsPct, count: stats.detractors, color: '#D93025' },
      { key: 'Passives (7–8)', pct: stats.passivesPct, count: stats.passives, color: '#C97A00' },
      { key: 'Promoters (9–10)', pct: stats.promotersPct, count: stats.promoters, color: '#1D9A6C' },
    ];

    return (
      <article className="rt-chart-card">
        <div className="rt-chart-head">
          <div className="rt-chart-title-wrap">
            <span className="rt-chart-qnum br-tabular">Q{qIndex + 1}</span>
            <h3 className="rt-chart-title">{prompt}</h3>
          </div>
          <div className="rt-chart-head-right">
            <span className="rt-nps-pill br-tabular" data-tone={npsTone}>
              NPS {stats.total > 0 ? `${stats.npsScore >= 0 ? '+' : ''}${stats.npsScore}` : '—'}
            </span>
            <span className="rt-chart-count br-tabular">
              Avg {stats.total > 0 ? stats.average.toFixed(1) : '—'} · {stats.total} resp
            </span>
          </div>
        </div>

        {/* Stacked Interactive Detractor / Passive / Promoter Gauge */}
        <div className="rt-nps-gauge-bar">
          {segments.map((seg) => {
            if (seg.count === 0) return null;
            const isSelected =
              activeFilter?.questionId === question.id &&
              activeFilter.matchKind === 'nps_bucket' &&
              activeFilter.value === seg.key;
            return (
              <button
                key={seg.key}
                type="button"
                className="rt-nps-gauge-seg"
                data-selected={isSelected}
                style={{ width: `${Math.max(8, seg.pct)}%`, backgroundColor: seg.color }}
                title={`${seg.key}: ${seg.count} (${seg.pct}%) — Click to filter`}
                onClick={() =>
                  onToggleFilter({
                    questionId: question.id,
                    questionPrompt: prompt,
                    value: seg.key,
                    matchKind: 'nps_bucket',
                    displayValue: seg.key,
                  })
                }
              >
                {seg.pct >= 14 ? `${seg.pct}%` : ''}
              </button>
            );
          })}
        </div>

        <div className="rt-nps-seg-legend">
          {segments.map((seg) => {
            const isSelected =
              activeFilter?.questionId === question.id &&
              activeFilter.matchKind === 'nps_bucket' &&
              activeFilter.value === seg.key;
            return (
              <button
                key={seg.key}
                type="button"
                className="rt-nps-legend-btn"
                data-selected={isSelected}
                onClick={() =>
                  onToggleFilter({
                    questionId: question.id,
                    questionPrompt: prompt,
                    value: seg.key,
                    matchKind: 'nps_bucket',
                    displayValue: seg.key,
                  })
                }
              >
                <span className="rt-legend-dot" style={{ backgroundColor: seg.color }} />
                <span>{seg.key}</span>
                <strong className="br-tabular">{seg.count}</strong>
              </button>
            );
          })}
        </div>

        {/* 0-10 Mini SVG Column Histogram */}
        <svg viewBox="0 0 440 84" className="rt-nps-hist" role="img" aria-label="NPS 0 to 10 histogram">
          {stats.histogram.map((bar) => {
            const x = bar.score * 40 + 4;
            const barH = bar.count > 0 ? Math.max(6, Math.round((bar.count / maxBar) * 48)) : 2;
            const y = 58 - barH;
            const fill =
              bar.score >= 9 ? '#1D9A6C' : bar.score >= 7 ? '#C97A00' : '#D93025';
            const isSelected =
              activeFilter?.questionId === question.id &&
              activeFilter.matchKind === 'exact' &&
              activeFilter.value === String(bar.score);
            return (
              <g
                key={bar.score}
                className="rt-svg-bar-row"
                onClick={() =>
                  onToggleFilter({
                    questionId: question.id,
                    questionPrompt: prompt,
                    value: String(bar.score),
                    matchKind: 'exact',
                    displayValue: `Score ${bar.score}`,
                  })
                }
              >
                <title>{`Score ${bar.score}: ${bar.count} (${bar.pct}%) — Click to filter`}</title>
                <rect
                  x={x}
                  y={y}
                  width="30"
                  height={barH}
                  rx="4"
                  fill={bar.count > 0 ? fill : 'var(--bg-surface-subtle)'}
                  stroke={isSelected ? 'var(--text-primary)' : 'none'}
                  strokeWidth={isSelected ? 1.8 : 0}
                  opacity={
                    selectedForThisQ && !isSelected && activeFilter?.matchKind === 'exact'
                      ? 0.35
                      : 0.92
                  }
                />
                {bar.count > 0 && (
                  <text x={x + 15} y={y - 3} textAnchor="middle" className="rt-nps-hist-cnt">
                    {bar.count}
                  </text>
                )}
                <text x={x + 15} y="76" textAnchor="middle" className="rt-nps-hist-lbl">
                  {bar.score}
                </text>
              </g>
            );
          })}
        </svg>
      </article>
    );
  }

  if (question.kind === 'matrix') {
    const stats = computeMatrixStats(question, submissions);
    return (
      <article className="rt-chart-card">
        <div className="rt-chart-head">
          <div className="rt-chart-title-wrap">
            <span className="rt-chart-qnum br-tabular">Q{qIndex + 1}</span>
            <h3 className="rt-chart-title">{prompt}</h3>
          </div>
          <span className="rt-chart-count br-tabular">{stats.answeredCount} answered</span>
        </div>

        <div className="rt-matrix-scroll">
          <table className="rt-heatmap-table">
            <thead>
              <tr>
                <th className="rt-heatmap-rowhead">Item</th>
                {stats.columns.map((col) => (
                  <th key={col}>{col}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {stats.rows.map((row) => {
                const rowTot = Math.max(1, stats.rowTotals[row] ?? 0);
                return (
                  <tr key={row}>
                    <td className="rt-heatmap-rowlabel">{row}</td>
                    {stats.columns.map((col) => {
                      const count = stats.counts[row]?.[col] ?? 0;
                      const pct = stats.rowTotals[row] ? Math.round((count / rowTot) * 100) : 0;
                      const cellKey = `${row}::${col}`;
                      const isSelected =
                        activeFilter?.questionId === question.id &&
                        activeFilter.matchKind === 'matrix_cell' &&
                        activeFilter.value === cellKey;
                      const intensity = Math.min(0.85, (pct / 100) * 0.78 + (count > 0 ? 0.08 : 0));
                      return (
                        <td key={col}>
                          <button
                            type="button"
                            className="rt-heatmap-cell br-tabular"
                            data-selected={isSelected}
                            style={{
                              backgroundColor:
                                count > 0
                                  ? `color-mix(in srgb, ${accentColor} ${Math.round(intensity * 100)}%, transparent)`
                                  : 'var(--bg-surface-subtle)',
                              color: intensity > 0.45 ? '#FFFFFF' : 'var(--text-primary)',
                            }}
                            title={`${row} → ${col}: ${count} (${pct}%) — Click to cross-filter`}
                            onClick={() =>
                              onToggleFilter({
                                questionId: question.id,
                                questionPrompt: prompt,
                                value: cellKey,
                                matchKind: 'matrix_cell',
                                displayValue: `${row}: ${col}`,
                              })
                            }
                          >
                            <span>{count}</span>
                            <small>{pct}%</small>
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </article>
    );
  }

  // Open Text / Number / Email / Date / URL / File Upload / Signature
  const entries = submissions
    .map((sub) => ({
      sub,
      vals: (sub.answers[question.id] ?? []).map((v) => v.trim()).filter(Boolean),
    }))
    .filter((entry) => entry.vals.length > 0);

  const numericStats =
    question.kind === 'number'
      ? (() => {
          const nums = entries.map((e) => Number(e.vals[0])).filter((n) => Number.isFinite(n));
          if (nums.length === 0) return null;
          const sum = nums.reduce((a, b) => a + b, 0);
          return {
            min: Math.min(...nums),
            avg: sum / nums.length,
            max: Math.max(...nums),
          };
        })()
      : null;

  const visibleEntries = expandedText ? entries : entries.slice(0, 10);

  return (
    <article className="rt-chart-card">
      <div className="rt-chart-head">
        <div className="rt-chart-title-wrap">
          <span className="rt-chart-qnum br-tabular">Q{qIndex + 1}</span>
          <h3 className="rt-chart-title">{prompt}</h3>
        </div>
        <div className="rt-chart-head-right">
          <FieldKindBadge kind={question.kind} />
          <span className="rt-chart-count br-tabular">{entries.length} answered</span>
        </div>
      </div>

      {numericStats && (
        <div className="rt-num-stats-strip br-tabular">
          <span>
            Min <strong>{numericStats.min}</strong>
          </span>
          <span>
            Avg <strong>{numericStats.avg.toFixed(1)}</strong>
          </span>
          <span>
            Max <strong>{numericStats.max}</strong>
          </span>
        </div>
      )}

      {entries.length === 0 ? (
        <div className="rt-chart-empty">No responses recorded for this field.</div>
      ) : question.kind === 'signature' ? (
        <div className="rt-sig-thumb-grid">
          {visibleEntries.map(({ sub, vals }) => (
            <div key={sub.id} className="rt-sig-thumb-card">
              {vals[0].startsWith('data:image/') ? (
                <img src={vals[0]} alt={`Signature by ${sub.respondent}`} className="rt-sig-thumb-img" />
              ) : (
                <span>{vals[0]}</span>
              )}
              <span className="rt-sig-thumb-name">{sub.respondent}</span>
            </div>
          ))}
        </div>
      ) : question.kind === 'file_upload' ? (
        <div className="rt-answer-chips">
          {visibleEntries.map(({ sub, vals }) => {
            const ref = parseHoardFileRef(vals[0]);
            if (ref) {
              return (
                <button
                  key={sub.id}
                  type="button"
                  className="rt-hoard-chip"
                  onClick={() => onOpenHoardFile(ref.fileId)}
                >
                  <FileText size={13} />
                  <span>{ref.fileName}</span>
                  <span className="rt-chip-by">· {sub.respondent}</span>
                  <ExternalLink size={11} />
                </button>
              );
            }
            return (
              <span key={sub.id} className="rt-text-chip">
                {vals[0]}
              </span>
            );
          })}
        </div>
      ) : (
        <div className="rt-answer-chips">
          {visibleEntries.map(({ sub, vals }) => (
            <span key={sub.id} className="rt-text-chip" title={`Submitted by ${sub.respondent}`}>
              <span>{vals.join(', ')}</span>
              <span className="rt-chip-by">{sub.respondent}</span>
            </span>
          ))}
        </div>
      )}

      {entries.length > 10 && (
        <button
          type="button"
          className="br-btn br-btn-xs br-btn-ghost rt-show-more-btn"
          onClick={() => setExpandedText((v) => !v)}
        >
          {expandedText ? 'Show fewer' : `Show all ${entries.length} answers`}
        </button>
      )}
    </article>
  );
}

// ---------------------------------------------------------------------------
// Main Responses Studio Tab
// ---------------------------------------------------------------------------

export function ResponsesTab({
  form,
  onSimulateCrowd,
  onAnalyzeInCellmate,
  onTurnIntoDeck,
  onExportCsv,
  onExportJson,
  onImportJsonFile,
  onDeleteSubmission,
  onSwitchToFill,
}: ResponsesTabProps) {
  const { dispatchIntent } = useWorkspace();
  const [crossFilter, setCrossFilter] = useState<CrossFilter | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [page, setPage] = useState(0);
  const [drawerSubId, setDrawerSubId] = useState<string | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  const answerable = useMemo(
    () => form.questions.filter((q) => q.kind !== 'section_break'),
    [form.questions],
  );

  // Ordered newest first for table & drawer browsing
  const orderedSubmissions = useMemo(() => {
    return [...form.submissions].sort((a, b) => b.submittedAt.localeCompare(a.submittedAt));
  }, [form.submissions]);

  // Cross-filtered submissions drive ALL charts & KPIs!
  const crossFiltered = useMemo(() => {
    if (!crossFilter) return orderedSubmissions;
    return orderedSubmissions.filter((sub) => doesSubmissionMatchFilter(sub, crossFilter));
  }, [crossFilter, orderedSubmissions]);

  // Table search further narrows table rows cleanly
  const searchedSubmissions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return crossFiltered;
    return crossFiltered.filter((sub) => {
      if ((sub.respondent || 'Anonymous').toLowerCase().includes(q)) return true;
      return answerable.some((question) =>
        formatAnswerForDisplay(question, sub.answers[question.id]).toLowerCase().includes(q),
      );
    });
  }, [answerable, crossFiltered, searchQuery]);

  const totalPages = Math.max(1, Math.ceil(searchedSubmissions.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages - 1);
  const pagedRows = searchedSubmissions.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);

  const avgRating = useMemo(
    () => computeFormAverageRating(form, crossFiltered),
    [crossFiltered, form],
  );
  const primaryNps = useMemo(
    () => computeFormPrimaryNps(form, crossFiltered),
    [crossFiltered, form],
  );
  const completionPct = useMemo(
    () => computeAverageCompletionPct(form, crossFiltered),
    [crossFiltered, form],
  );

  const handleToggleFilter = (next: CrossFilter) => {
    setPage(0);
    setCrossFilter((prev) =>
      prev &&
      prev.questionId === next.questionId &&
      prev.matchKind === next.matchKind &&
      prev.value === next.value
        ? null
        : next,
    );
  };

  const drawerIndex = drawerSubId
    ? searchedSubmissions.findIndex((s) => s.id === drawerSubId)
    : -1;
  const activeDrawerSub = drawerIndex >= 0 ? searchedSubmissions[drawerIndex] : null;

  const previewCols = answerable.slice(0, 3);

  return (
    <div className="rt-tab-scroll">
      <div className="rt-resp-container">
        {/* Top Action Studio Bar */}
        <div className="rt-resp-toolbar">
          <div className="rt-resp-toolbar-left">
            <button
              type="button"
              className="br-btn br-btn-primary rt-accent-btn"
              onClick={onSimulateCrowd}
            >
              <Users size={14} /> Simulate Crowd (+10)
            </button>
            <button
              type="button"
              className="br-btn"
              disabled={form.submissions.length === 0}
              onClick={onAnalyzeInCellmate}
              title="Open 2-sheet workbook with live =COUNTIF / =AVERAGE formulas in Cellmate"
            >
              <FileSpreadsheet size={14} /> Analyze in Cellmate
            </button>
            <button
              type="button"
              className="br-btn"
              disabled={form.submissions.length === 0}
              onClick={onTurnIntoDeck}
              title="Generate an executive findings presentation in Slideways"
            >
              <Presentation size={14} /> Turn Results into Deck
            </button>
          </div>

          <div className="rt-resp-toolbar-right">
            <button
              type="button"
              className="br-btn br-btn-sm br-btn-subtle"
              disabled={form.submissions.length === 0}
              onClick={onExportCsv}
            >
              <Download size={13} /> CSV
            </button>
            <button
              type="button"
              className="br-btn br-btn-sm br-btn-subtle"
              disabled={form.submissions.length === 0}
              onClick={onExportJson}
            >
              <FileJson size={13} /> JSON
            </button>
            <input
              ref={importInputRef}
              type="file"
              accept=".json,application/json"
              style={{ display: 'none' }}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) onImportJsonFile(file);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              className="br-btn br-btn-sm br-btn-subtle"
              onClick={() => importInputRef.current?.click()}
            >
              <Upload size={13} /> Import JSON
            </button>
          </div>
        </div>

        {/* Empty State */}
        {form.submissions.length === 0 ? (
          <div className="rt-resp-empty-card">
            <EmptyState
              app="redtape"
              title="No responses yet"
              subtitle="Fill out the form, share a #redtape= link, or run Simulate Crowd (+10) to explore interactive cross-filtering charts."
              actions={
                <>
                  <button type="button" className="br-btn" onClick={onSwitchToFill}>
                    Fill Out Form
                  </button>
                  <button
                    type="button"
                    className="br-btn br-btn-primary rt-accent-btn"
                    onClick={onSimulateCrowd}
                  >
                    <Sparkles size={14} /> Simulate Crowd (+10)
                  </button>
                </>
              }
            />
          </div>
        ) : (
          <>
            {/* Active Cross-Filter Pill Banner */}
            {crossFilter && (
              <div className="rt-filter-banner" role="status">
                <div className="rt-filter-banner-left">
                  <Filter size={14} />
                  <span>
                    Filtered by <strong>{crossFilter.questionPrompt}</strong>:{' '}
                    <span className="rt-filter-val">{crossFilter.displayValue}</span>
                  </span>
                  <span className="rt-filter-count br-tabular">
                    ({crossFiltered.length} of {form.submissions.length} responses)
                  </span>
                </div>
                <button
                  type="button"
                  className="br-btn br-btn-xs br-btn-subtle"
                  onClick={() => setCrossFilter(null)}
                >
                  Clear filter <X size={12} />
                </button>
              </div>
            )}

            {/* 4 KPI Cards */}
            <section className="rt-kpi-grid" aria-label="Survey key metrics">
              <div className="rt-kpi-card">
                <div className="rt-kpi-label">Responses</div>
                <div className="rt-kpi-value br-tabular">
                  {crossFilter ? (
                    <>
                      {crossFiltered.length}
                      <span className="rt-kpi-denom"> / {form.submissions.length}</span>
                    </>
                  ) : (
                    form.submissions.length
                  )}
                </div>
                <div className="rt-kpi-sub">
                  {crossFilter ? 'Matching active filter' : 'Total recorded locally'}
                </div>
              </div>

              <div className="rt-kpi-card">
                <div className="rt-kpi-label">Questions</div>
                <div className="rt-kpi-value br-tabular">{answerable.length}</div>
                <div className="rt-kpi-sub">
                  {form.questions.filter((q) => q.required && q.kind !== 'section_break').length} required
                </div>
              </div>

              <div className="rt-kpi-card">
                <div className="rt-kpi-label">
                  {avgRating !== null ? 'Avg Rating' : primaryNps !== null ? 'NPS Score' : 'Avg Rating / NPS'}
                </div>
                <div className="rt-kpi-value br-tabular">
                  {avgRating !== null ? (
                    <>
                      {avgRating.toFixed(2)} <span className="rt-kpi-star">★</span>
                    </>
                  ) : primaryNps !== null ? (
                    `${primaryNps >= 0 ? '+' : ''}${primaryNps}`
                  ) : (
                    '—'
                  )}
                </div>
                <div className="rt-kpi-sub">
                  {avgRating !== null && primaryNps !== null
                    ? `NPS ${primaryNps >= 0 ? '+' : ''}${primaryNps}`
                    : avgRating !== null
                      ? 'Out of 5.0 stars'
                      : primaryNps !== null
                        ? 'Range -100 to +100'
                        : 'Add a Rating or NPS field'}
                </div>
              </div>

              <div className="rt-kpi-card">
                <div className="rt-kpi-label">Completion & Status</div>
                <div className="rt-kpi-value br-tabular">{completionPct}%</div>
                <div className="rt-kpi-sub">
                  <span className="rt-micro-badge" data-live={form.published}>
                    {form.published ? 'Live' : 'Draft'}
                  </span>{' '}
                  avg visible fields answered
                </div>
              </div>
            </section>

            {/* Interactive Charts Grid */}
            <section className="rt-charts-section" aria-label="Interactive question charts">
              <div className="rt-section-heading-row">
                <h2 className="rt-section-heading">Question Breakdown</h2>
                <span className="rt-section-tip">
                  Click any bar, slice, rating, NPS segment, or matrix cell to cross-filter
                </span>
              </div>

              <div className="rt-charts-grid">
                {answerable.map((q, idx) => (
                  <QuestionAnalyticsCard
                    key={q.id}
                    question={q}
                    qIndex={idx}
                    submissions={crossFiltered}
                    accentColor={form.accentColor || '#BE185D'}
                    activeFilter={crossFilter}
                    onToggleFilter={handleToggleFilter}
                    onOpenHoardFile={(fileId) =>
                      dispatchIntent({ type: 'open-file', fileId }, true)
                    }
                  />
                ))}
              </div>
            </section>

            {/* Searchable, Paginated Submissions Table */}
            <section className="rt-table-card" aria-label="Submissions table">
              <div className="rt-table-header">
                <div>
                  <h2 className="rt-section-heading">All Submissions</h2>
                  <p className="rt-table-sub br-tabular">
                    Showing {searchedSubmissions.length} response{searchedSubmissions.length === 1 ? '' : 's'} · Click any row to inspect full details
                  </p>
                </div>

                <div className="rt-table-search">
                  <Search size={14} className="rt-table-search-icon" />
                  <input
                    type="text"
                    className="br-input br-input-sm rt-table-search-input"
                    placeholder="Search respondent or answer…"
                    value={searchQuery}
                    onChange={(e) => {
                      setSearchQuery(e.target.value);
                      setPage(0);
                    }}
                    aria-label="Search submissions"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      className="br-icon-btn br-icon-btn-sm rt-table-search-clear"
                      onClick={() => setSearchQuery('')}
                      aria-label="Clear search"
                    >
                      <X size={12} />
                    </button>
                  )}
                </div>
              </div>

              <div className="rt-table-scroll">
                <table className="rt-sub-table">
                  <thead>
                    <tr>
                      <th>Respondent</th>
                      <th>Submitted</th>
                      {previewCols.map((q, idx) => (
                        <th key={q.id}>
                          {(q.prompt.trim() || `Q${idx + 1}`).slice(0, 32)}
                        </th>
                      ))}
                      <th className="rt-col-actions" aria-label="Actions" />
                    </tr>
                  </thead>
                  <tbody>
                    {pagedRows.length === 0 ? (
                      <tr>
                        <td colSpan={previewCols.length + 3} className="rt-table-empty">
                          No submissions match your search or filter.
                        </td>
                      </tr>
                    ) : (
                      pagedRows.map((sub) => (
                        <tr
                          key={sub.id}
                          className="rt-sub-row"
                          data-selected={sub.id === drawerSubId}
                          onClick={() => setDrawerSubId(sub.id)}
                        >
                          <td className="rt-sub-respondent">{sub.respondent || 'Anonymous'}</td>
                          <td className="rt-sub-date br-tabular">
                            {formatShortDate(sub.submittedAt)}
                          </td>
                          {previewCols.map((q) => {
                            const txt = formatAnswerForDisplay(q, sub.answers[q.id]);
                            return (
                              <td key={q.id} className="rt-sub-cell" title={txt}>
                                {txt || <span className="rt-muted-dash">—</span>}
                              </td>
                            );
                          })}
                          <td
                            className="rt-col-actions"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <button
                              type="button"
                              className="br-icon-btn br-icon-btn-sm rt-icon-danger"
                              title="Delete submission"
                              aria-label={`Delete submission from ${sub.respondent || 'Anonymous'}`}
                              onClick={() => onDeleteSubmission(sub.id)}
                            >
                              <Trash2 size={13} />
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              {totalPages > 1 && (
                <div className="rt-pagination">
                  <span className="rt-pagination-meta br-tabular">
                    Page {safePage + 1} of {totalPages}
                  </span>
                  <div className="rt-pagination-btns">
                    <button
                      type="button"
                      className="br-btn br-btn-xs"
                      disabled={safePage === 0}
                      onClick={() => setPage((p) => Math.max(0, p - 1))}
                    >
                      <ChevronLeft size={13} /> Prev
                    </button>
                    <button
                      type="button"
                      className="br-btn br-btn-xs"
                      disabled={safePage >= totalPages - 1}
                      onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
                    >
                      Next <ChevronRight size={13} />
                    </button>
                  </div>
                </div>
              )}
            </section>
          </>
        )}
      </div>

      {/* Individual Submission Inspector Slide-Over Drawer */}
      <SubmissionDrawer
        form={form}
        submission={activeDrawerSub}
        index={drawerIndex}
        total={searchedSubmissions.length}
        onClose={() => setDrawerSubId(null)}
        onNavigate={(nextIdx) => {
          const target = searchedSubmissions[nextIdx];
          if (target) setDrawerSubId(target.id);
        }}
        onDelete={onDeleteSubmission}
      />
    </div>
  );
}
