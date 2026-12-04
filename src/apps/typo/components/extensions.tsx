import { useEffect, useState } from 'react';
import { Extension, Mark, Node, mergeAttributes } from '@tiptap/core';
import Image from '@tiptap/extension-image';
import {
  NodeViewContent,
  NodeViewWrapper,
  ReactNodeViewRenderer,
  type NodeViewProps,
} from '@tiptap/react';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  BarChart3,
  ExternalLink,
  ImageIcon,
  LineChart,
  PieChart,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { formatRelativeDate, nowIso, type CellmateWorkbook } from '@/core';
import { driveService } from '@/storage';
import {
  extractChartsFromWorkbook,
  type EmbeddedChartPoint,
  type FindMatch,
  type JargonMatch,
} from '../typoUtils';

// ---------------------------------------------------------------------------
// 1. Custom CalloutNode (note | info | warning | tip)
// ---------------------------------------------------------------------------

export type CalloutVariant = 'info' | 'note' | 'warning' | 'tip';

const CALLOUT_VARIANTS: readonly {
  variant: CalloutVariant;
  icon: string;
  label: string;
}[] = [
  { variant: 'info', icon: '💡', label: 'Info' },
  { variant: 'note', icon: '📌', label: 'Note' },
  { variant: 'warning', icon: '⚠️', label: 'Warning' },
  { variant: 'tip', icon: '✅', label: 'Tip' },
];

function CalloutNodeView({ node, updateAttributes, deleteNode }: NodeViewProps) {
  const variant = (node.attrs.variant as CalloutVariant) || 'info';
  const icon = (node.attrs.icon as string) || '💡';
  const [pickerOpen, setPickerOpen] = useState(false);

  const cycleVariant = () => {
    const idx = CALLOUT_VARIANTS.findIndex((v) => v.variant === variant);
    const next = CALLOUT_VARIANTS[(idx + 1) % CALLOUT_VARIANTS.length];
    updateAttributes({ variant: next.variant, icon: next.icon });
  };

  return (
    <NodeViewWrapper className="tp-callout" data-variant={variant} data-type="callout">
      <div className="tp-callout-gutter" contentEditable={false}>
        <button
          type="button"
          className="tp-callout-icon-btn"
          title="Click to cycle callout style, or hover to choose"
          onClick={cycleVariant}
          onContextMenu={(e) => {
            e.preventDefault();
            setPickerOpen((o) => !o);
          }}
        >
          <span>{icon}</span>
        </button>

        <div className="tp-callout-controls" data-open={pickerOpen}>
          {CALLOUT_VARIANTS.map((v) => (
            <button
              key={v.variant}
              type="button"
              className="tp-callout-pill"
              data-active={variant === v.variant}
              title={v.label}
              onClick={() => {
                updateAttributes({ variant: v.variant, icon: v.icon });
                setPickerOpen(false);
              }}
            >
              {v.icon}
            </button>
          ))}
          <button
            type="button"
            className="tp-callout-pill tp-callout-del"
            title="Remove callout"
            onClick={deleteNode}
          >
            <Trash2 size={11} />
          </button>
        </div>
      </div>

      <NodeViewContent className="tp-callout-content" />
    </NodeViewWrapper>
  );
}

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    callout: {
      setCallout: (attrs?: { variant?: CalloutVariant; icon?: string }) => ReturnType;
      toggleCallout: (attrs?: { variant?: CalloutVariant; icon?: string }) => ReturnType;
    };
    embeddedChart: {
      insertEmbeddedChart: (attrs: {
        fileId: string;
        sheetName: string;
        chartId: string;
        title: string;
        kind?: string;
        data: EmbeddedChartPoint[];
        refreshedAt?: string;
      }) => ReturnType;
    };
    commentHighlight: {
      setCommentHighlight: (commentId: string) => ReturnType;
      unsetCommentHighlight: (commentId?: string) => ReturnType;
    };
  }
}

export const CalloutNode = Node.create({
  name: 'callout',
  group: 'block',
  content: 'block+',
  defining: true,

  addAttributes() {
    return {
      variant: {
        default: 'info',
        parseHTML: (el) => el.getAttribute('data-variant') || 'info',
        renderHTML: (attrs) => ({ 'data-variant': attrs.variant }),
      },
      icon: {
        default: '💡',
        parseHTML: (el) => el.getAttribute('data-icon') || '💡',
        renderHTML: (attrs) => ({ 'data-icon': attrs.icon }),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-type="callout"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes({ 'data-type': 'callout' }, HTMLAttributes), 0];
  },

  addCommands() {
    return {
      setCallout:
        (attrs) =>
        ({ commands }) =>
          commands.wrapIn(this.name, attrs),
      toggleCallout:
        (attrs) =>
        ({ commands }) =>
          commands.toggleWrap(this.name, attrs),
    };
  },

  addNodeView() {
    return ReactNodeViewRenderer(CalloutNodeView);
  },
});

// ---------------------------------------------------------------------------
// 2. Custom EmbeddedChartNode (Live SVG Chart / KPI Card Linked to Cellmate)
// ---------------------------------------------------------------------------

const DEFAULT_CHART_COLORS = ['#0071E3', '#1D9A6C', '#D97706', '#6366F1', '#DB2777', '#0284C7'];

function formatChartNumber(n: number): string {
  if (!Number.isFinite(n)) return '0';
  if (Math.abs(n) >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (Math.abs(n) >= 10_000) return `${(n / 1_000).toFixed(1)}k`;
  return n.toLocaleString(undefined, { maximumFractionDigits: 2 });
}

function EmbeddedChartSvg({
  kind,
  data,
}: {
  kind: string;
  data: EmbeddedChartPoint[];
}) {
  if (data.length === 0) {
    return (
      <div className="tp-chart-empty">
        No numeric points available in this Cellmate chart range yet.
      </div>
    );
  }

  const width = 560;
  const height = 210;
  const maxVal = Math.max(1, ...data.map((d) => Math.abs(d.value)));

  if (kind === 'pie' || kind === 'donut') {
    const total = data.reduce((acc, d) => acc + Math.max(0, d.value), 0) || 1;
    const cx = 110;
    const cy = 105;
    const r = 78;
    const innerR = kind === 'donut' ? 46 : 0;
    let angle = -Math.PI / 2;

    const slices = data.map((d, idx) => {
      const val = Math.max(0, d.value);
      const frac = val / total;
      const sweep = Math.max(0.02, frac * Math.PI * 2);
      const start = angle;
      const end = angle + sweep;
      angle = end;

      const x1 = cx + r * Math.cos(start);
      const y1 = cy + r * Math.sin(start);
      const x2 = cx + r * Math.cos(end);
      const y2 = cy + r * Math.sin(end);
      const largeArc = sweep > Math.PI ? 1 : 0;

      let pathD: string;
      if (innerR > 0) {
        const ix1 = cx + innerR * Math.cos(end);
        const iy1 = cy + innerR * Math.sin(end);
        const ix2 = cx + innerR * Math.cos(start);
        const iy2 = cy + innerR * Math.sin(start);
        pathD = `M ${x1} ${y1} A ${r} ${r} 0 ${largeArc} 1 ${x2} ${y2} L ${ix1} ${iy1} A ${innerR} ${innerR} 0 ${largeArc} 0 ${ix2} ${iy2} Z`;
      } else {
        pathD = `M ${cx} ${cy} L ${x1} ${y1} A ${r} ${r} 0 ${largeArc} 1 ${x2} ${y2} Z`;
      }

      return {
        label: d.label,
        value: val,
        pct: Math.round(frac * 100),
        color: d.color || DEFAULT_CHART_COLORS[idx % DEFAULT_CHART_COLORS.length],
        pathD,
      };
    });

    return (
      <div className="tp-chart-pie-layout">
        <svg viewBox="0 0 220 210" className="tp-chart-pie-svg" role="img" aria-label="Embedded chart">
          {slices.map((s, i) => (
            <path key={i} d={s.pathD} fill={s.color} opacity={0.92}>
              <title>{`${s.label}: ${formatChartNumber(s.value)} (${s.pct}%)`}</title>
            </path>
          ))}
          {innerR > 0 && (
            <>
              <text x={cx} y={cy - 4} textAnchor="middle" className="tp-chart-svg-total-label">
                TOTAL
              </text>
              <text x={cx} y={cy + 16} textAnchor="middle" className="tp-chart-svg-total-val">
                {formatChartNumber(total)}
              </text>
            </>
          )}
        </svg>
        <div className="tp-chart-legend">
          {slices.map((s, i) => (
            <div key={i} className="tp-chart-legend-row">
              <span className="tp-chart-legend-dot" style={{ background: s.color }} />
              <span className="tp-chart-legend-name">{s.label}</span>
              <span className="tp-chart-legend-val br-tabular">
                {formatChartNumber(s.value)} ({s.pct}%)
              </span>
            </div>
          ))}
        </div>
      </div>
    );
  }

  const padL = 44;
  const padR = 16;
  const padT = 18;
  const padB = 34;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const gridLines = [0, 0.25, 0.5, 0.75, 1];

  if (kind === 'line' || kind === 'area') {
    const pts = data.map((d, idx) => {
      const x = padL + (data.length === 1 ? plotW / 2 : (idx / (data.length - 1)) * plotW);
      const y = padT + plotH - (Math.max(0, d.value) / maxVal) * plotH;
      return { x, y, ...d };
    });
    const linePath = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ');
    const areaPath = `${linePath} L ${pts[pts.length - 1].x} ${padT + plotH} L ${pts[0].x} ${padT + plotH} Z`;
    const stroke = data[0]?.color || '#0071E3';

    return (
      <svg viewBox={`0 0 ${width} ${height}`} className="tp-chart-svg" role="img" aria-label="Embedded chart">
        {gridLines.map((frac, idx) => {
          const gy = padT + plotH * (1 - frac);
          return (
            <g key={idx}>
              <line x1={padL} y1={gy} x2={width - padR} y2={gy} className="tp-chart-grid-line" />
              <text x={padL - 6} y={gy + 3} textAnchor="end" className="tp-chart-axis-text">
                {formatChartNumber(maxVal * frac)}
              </text>
            </g>
          );
        })}
        <path d={areaPath} fill={stroke} opacity={kind === 'area' ? 0.18 : 0.08} />
        <path d={linePath} fill="none" stroke={stroke} strokeWidth={2.5} strokeLinejoin="round" />
        {pts.map((p, i) => (
          <g key={i}>
            <circle cx={p.x} cy={p.y} r={4} fill={stroke} stroke="var(--bg-surface)" strokeWidth={1.5}>
              <title>{`${p.label}: ${formatChartNumber(p.value)}`}</title>
            </circle>
            <text x={p.x} y={height - 10} textAnchor="middle" className="tp-chart-axis-text">
              {p.label.length > 13 ? `${p.label.slice(0, 12)}…` : p.label}
            </text>
          </g>
        ))}
      </svg>
    );
  }

  // Default: Bar Chart
  const slotW = plotW / data.length;
  const barW = Math.min(48, Math.max(16, slotW * 0.56));

  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="tp-chart-svg" role="img" aria-label="Embedded chart">
      {gridLines.map((frac, idx) => {
        const gy = padT + plotH * (1 - frac);
        return (
          <g key={idx}>
            <line x1={padL} y1={gy} x2={width - padR} y2={gy} className="tp-chart-grid-line" />
            <text x={padL - 6} y={gy + 3} textAnchor="end" className="tp-chart-axis-text">
              {formatChartNumber(maxVal * frac)}
            </text>
          </g>
        );
      })}
      {data.map((d, i) => {
        const barH = Math.max(3, (Math.max(0, d.value) / maxVal) * plotH);
        const bx = padL + i * slotW + (slotW - barW) / 2;
        const by = padT + plotH - barH;
        const fill = d.color || DEFAULT_CHART_COLORS[i % DEFAULT_CHART_COLORS.length];
        return (
          <g key={i}>
            <rect x={bx} y={by} width={barW} height={barH} rx={5} fill={fill} opacity={0.9}>
              <title>{`${d.label}: ${formatChartNumber(d.value)}`}</title>
            </rect>
            <text x={bx + barW / 2} y={Math.max(12, by - 5)} textAnchor="middle" className="tp-chart-val-text">
              {formatChartNumber(d.value)}
            </text>
            <text x={bx + barW / 2} y={height - 10} textAnchor="middle" className="tp-chart-axis-text">
              {d.label.length > 13 ? `${d.label.slice(0, 12)}…` : d.label}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

function EmbeddedChartNodeView({ node, updateAttributes, deleteNode, selected }: NodeViewProps) {
  const fileId = String(node.attrs.fileId ?? '');
  const sheetName = String(node.attrs.sheetName ?? 'Sheet 1');
  const chartId = String(node.attrs.chartId ?? '');
  const title = String(node.attrs.title ?? 'Linked Cellmate Chart');
  const kind = String(node.attrs.kind ?? 'bar');
  const data = Array.isArray(node.attrs.data) ? (node.attrs.data as EmbeddedChartPoint[]) : [];
  const refreshedAt = String(node.attrs.refreshedAt ?? '');

  const [refreshing, setRefreshing] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const total = data.reduce((acc, p) => acc + p.value, 0);
  const topPoint = data.reduce<EmbeddedChartPoint | null>(
    (best, cur) => (!best || cur.value > best.value ? cur : best),
    null,
  );

  const handleRefresh = async () => {
    if (!fileId) {
      setStatusMsg('Local snapshot (no linked Cellmate file)');
      return;
    }
    setRefreshing(true);
    setStatusMsg(null);
    try {
      const wb = await driveService.getDocument<CellmateWorkbook>(fileId);
      const meta = await driveService.getFileMeta(fileId);
      if (!wb) {
        setStatusMsg('Linked workbook not found in Hoard');
        return;
      }
      const charts = extractChartsFromWorkbook(fileId, meta?.name ?? wb.title, wb);
      const match =
        charts.find((c) => c.chartId === chartId) ??
        charts.find((c) => c.sheetName === sheetName) ??
        charts[0];
      if (!match) {
        setStatusMsg('No chart data found in linked sheet');
        return;
      }
      updateAttributes({
        title: match.title,
        sheetName: match.sheetName,
        chartId: match.chartId,
        kind: match.kind,
        data: match.data,
        refreshedAt: nowIso(),
      });
      setStatusMsg('Synced with Cellmate');
      setTimeout(() => setStatusMsg(null), 2400);
    } finally {
      setRefreshing(false);
    }
  };

  const openLinkedSheet = () => {
    if (!fileId) return;
    window.location.hash = `#/cellmate/${encodeURIComponent(fileId)}`;
  };

  return (
    <NodeViewWrapper
      className="tp-chart-card"
      data-selected={selected}
      data-type="embedded-chart"
      contentEditable={false}
    >
      <div className="tp-chart-card-head">
        <div className="tp-chart-card-title-wrap">
          <span className="tp-chart-badge">
            <BarChart3 size={12} /> Cellmate · {sheetName}
          </span>
          <div className="tp-chart-title">{title}</div>
        </div>

        <div className="tp-chart-actions">
          <div className="tp-chart-kind-group" role="group" aria-label="Chart visualization type">
            <button
              type="button"
              className="tp-mini-btn"
              data-active={kind === 'bar'}
              title="Bar chart"
              onClick={() => updateAttributes({ kind: 'bar' })}
            >
              <BarChart3 size={13} />
            </button>
            <button
              type="button"
              className="tp-mini-btn"
              data-active={kind === 'line' || kind === 'area'}
              title="Line chart"
              onClick={() => updateAttributes({ kind: 'line' })}
            >
              <LineChart size={13} />
            </button>
            <button
              type="button"
              className="tp-mini-btn"
              data-active={kind === 'donut' || kind === 'pie'}
              title="Donut chart"
              onClick={() => updateAttributes({ kind: 'donut' })}
            >
              <PieChart size={13} />
            </button>
          </div>

          <button
            type="button"
            className="br-btn br-btn-subtle br-btn-xs"
            onClick={() => void handleRefresh()}
            disabled={refreshing}
            title="Re-evaluate source workbook in Cellmate and update chart"
          >
            <RefreshCw size={12} className={refreshing ? 'tp-spin' : undefined} />
            <span>Refresh from Cellmate</span>
          </button>

          {fileId && (
            <button
              type="button"
              className="tp-mini-btn"
              onClick={openLinkedSheet}
              title="Open source workbook in Cellmate"
            >
              <ExternalLink size={13} />
            </button>
          )}

          <button
            type="button"
            className="tp-mini-btn tp-mini-btn-danger"
            onClick={deleteNode}
            title="Remove chart"
          >
            <Trash2 size={13} />
          </button>
        </div>
      </div>

      {data.length > 0 && (
        <div className="tp-chart-kpi-strip">
          <div className="tp-chart-kpi">
            <span className="tp-chart-kpi-label">Total</span>
            <span className="tp-chart-kpi-val br-tabular">{formatChartNumber(total)}</span>
          </div>
          {topPoint && (
            <div className="tp-chart-kpi">
              <span className="tp-chart-kpi-label">Peak</span>
              <span className="tp-chart-kpi-val br-tabular">
                {topPoint.label} ({formatChartNumber(topPoint.value)})
              </span>
            </div>
          )}
          <div className="tp-chart-kpi">
            <span className="tp-chart-kpi-label">Series</span>
            <span className="tp-chart-kpi-val br-tabular">{data.length} items</span>
          </div>
        </div>
      )}

      <div className="tp-chart-body">
        <EmbeddedChartSvg kind={kind} data={data} />
      </div>

      <div className="tp-chart-foot">
        <span>
          {statusMsg
            ? statusMsg
            : refreshedAt
              ? `Synced ${formatRelativeDate(refreshedAt)}`
              : 'Live snapshot from Cellmate'}
        </span>
      </div>
    </NodeViewWrapper>
  );
}

export const EmbeddedChartNode = Node.create({
  name: 'embeddedChart',
  group: 'block',
  atom: true,
  draggable: true,

  addAttributes() {
    return {
      fileId: { default: '' },
      sheetName: { default: 'Sheet 1' },
      chartId: { default: '' },
      title: { default: 'Cellmate Chart' },
      kind: { default: 'bar' },
      data: { default: [] },
      refreshedAt: { default: '' },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-type="embedded-chart"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes({ 'data-type': 'embedded-chart' }, HTMLAttributes)];
  },

  addCommands() {
    return {
      insertEmbeddedChart:
        (attrs) =>
        ({ commands }) =>
          commands.insertContent({
            type: this.name,
            attrs: {
              ...attrs,
              kind: attrs.kind || 'bar',
              refreshedAt: attrs.refreshedAt || nowIso(),
            },
          }),
    };
  },

  addNodeView() {
    return ReactNodeViewRenderer(EmbeddedChartNodeView);
  },
});

// ---------------------------------------------------------------------------
// 3. Enhanced Image Node (Hoard blob resolution + width/align/caption)
// ---------------------------------------------------------------------------

function TypoImageNodeView({ node, updateAttributes, deleteNode, selected }: NodeViewProps) {
  const rawSrc = String(node.attrs.src ?? '');
  const hoardFileId = String(node.attrs.hoardFileId ?? '');
  const width = String(node.attrs.width ?? '100%');
  const align = String(node.attrs.align ?? 'center');
  const caption = String(node.attrs.caption ?? '');
  const alt = String(node.attrs.alt ?? caption ?? 'Document image');

  const [resolvedUrl, setResolvedUrl] = useState<string>(rawSrc);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let revokedUrl: string | null = null;
    let active = true;

    if (hoardFileId) {
      void driveService.getBlob(hoardFileId).then((blob) => {
        if (!active) return;
        if (blob) {
          const url = URL.createObjectURL(blob);
          revokedUrl = url;
          setResolvedUrl(url);
          setFailed(false);
        } else if (rawSrc) {
          setResolvedUrl(rawSrc);
        } else {
          setFailed(true);
        }
      });
    } else {
      setResolvedUrl(rawSrc);
      setFailed(!rawSrc);
    }

    return () => {
      active = false;
      if (revokedUrl) URL.revokeObjectURL(revokedUrl);
    };
  }, [hoardFileId, rawSrc]);

  return (
    <NodeViewWrapper
      className="tp-image-figure"
      data-align={align}
      data-selected={selected}
      contentEditable={false}
    >
      <div className="tp-image-frame" style={{ width }}>
        <div className="tp-image-toolbar">
          {(['50%', '75%', '100%'] as const).map((preset) => (
            <button
              key={preset}
              type="button"
              className="tp-mini-btn"
              data-active={width === preset}
              onClick={() => updateAttributes({ width: preset })}
            >
              {preset}
            </button>
          ))}
          <span className="tp-mini-sep" />
          <button
            type="button"
            className="tp-mini-btn"
            data-active={align === 'left'}
            title="Align left"
            onClick={() => updateAttributes({ align: 'left' })}
          >
            <AlignLeft size={12} />
          </button>
          <button
            type="button"
            className="tp-mini-btn"
            data-active={align === 'center'}
            title="Align center"
            onClick={() => updateAttributes({ align: 'center' })}
          >
            <AlignCenter size={12} />
          </button>
          <button
            type="button"
            className="tp-mini-btn"
            data-active={align === 'right'}
            title="Align right"
            onClick={() => updateAttributes({ align: 'right' })}
          >
            <AlignRight size={12} />
          </button>
          <span className="tp-mini-sep" />
          <button
            type="button"
            className="tp-mini-btn tp-mini-btn-danger"
            title="Delete image"
            onClick={deleteNode}
          >
            <Trash2 size={12} />
          </button>
        </div>

        {failed || !resolvedUrl ? (
          <div className="tp-image-broken">
            <ImageIcon size={20} />
            <span>Image unavailable</span>
          </div>
        ) : (
          <img
            src={resolvedUrl}
            alt={alt}
            className="tp-image-img"
            onError={() => setFailed(true)}
          />
        )}

        <input
          type="text"
          className="tp-image-caption"
          placeholder="Add a caption…"
          value={caption}
          onChange={(e) => updateAttributes({ caption: e.target.value, alt: e.target.value })}
        />
      </div>
    </NodeViewWrapper>
  );
}

export const TypoImageExtension = Image.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      hoardFileId: { default: null },
      width: { default: '100%' },
      align: { default: 'center' },
      caption: { default: '' },
    };
  },
  addNodeView() {
    return ReactNodeViewRenderer(TypoImageNodeView);
  },
});

// ---------------------------------------------------------------------------
// 4. Inline Comment Highlight Mark
// ---------------------------------------------------------------------------

export const CommentHighlightMark = Mark.create({
  name: 'commentHighlight',
  inclusive: false,
  excludes: '',

  addAttributes() {
    return {
      commentId: {
        default: null,
        parseHTML: (el) => el.getAttribute('data-comment-id'),
        renderHTML: (attrs) => (attrs.commentId ? { 'data-comment-id': attrs.commentId } : {}),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'mark[data-comment-id]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      'mark',
      mergeAttributes({ class: 'tp-comment-mark' }, HTMLAttributes),
      0,
    ];
  },

  addCommands() {
    return {
      setCommentHighlight:
        (commentId: string) =>
        ({ commands }) =>
          commands.setMark(this.name, { commentId }),
      unsetCommentHighlight:
        () =>
        ({ commands }) =>
          commands.unsetMark(this.name),
    };
  },
});

// ---------------------------------------------------------------------------
// 5. Find & Replace + Jargon Detox ProseMirror Decoration Plugin
// ---------------------------------------------------------------------------

export interface SearchHighlightMeta {
  findMatches: FindMatch[];
  activeFindIndex: number;
  jargonMatches: JargonMatch[];
  showJargon: boolean;
}

export const SEARCH_HIGHLIGHT_KEY = new PluginKey<SearchHighlightMeta>('typoSearchHighlight');

export const SearchHighlightExtension = Extension.create({
  name: 'typoSearchHighlight',

  addProseMirrorPlugins() {
    return [
      new Plugin<SearchHighlightMeta>({
        key: SEARCH_HIGHLIGHT_KEY,
        state: {
          init: () => ({
            findMatches: [],
            activeFindIndex: -1,
            jargonMatches: [],
            showJargon: false,
          }),
          apply: (tr, prev) => {
            const meta = tr.getMeta(SEARCH_HIGHLIGHT_KEY) as Partial<SearchHighlightMeta> | undefined;
            if (meta) {
              return { ...prev, ...meta };
            }
            if (tr.docChanged) {
              // Positions will be refreshed cleanly on next render; clear stale ones until refreshed
              return {
                ...prev,
                findMatches: prev.findMatches
                  .map((m) => ({
                    from: tr.mapping.map(m.from),
                    to: tr.mapping.map(m.to),
                  }))
                  .filter((m) => m.to > m.from),
                jargonMatches: prev.jargonMatches
                  .map((m) => ({
                    ...m,
                    from: tr.mapping.map(m.from),
                    to: tr.mapping.map(m.to),
                  }))
                  .filter((m) => m.to > m.from),
              };
            }
            return prev;
          },
        },
        props: {
          decorations(state) {
            const pluginState = SEARCH_HIGHLIGHT_KEY.getState(state);
            if (!pluginState) return DecorationSet.empty;

            const decos: Decoration[] = [];
            const docSize = state.doc.content.size;

            pluginState.findMatches.forEach((m, idx) => {
              if (m.from >= 0 && m.to <= docSize && m.to > m.from) {
                decos.push(
                  Decoration.inline(m.from, m.to, {
                    class:
                      idx === pluginState.activeFindIndex
                        ? 'tp-find-match tp-find-match-active'
                        : 'tp-find-match',
                  }),
                );
              }
            });

            if (pluginState.showJargon) {
              for (const j of pluginState.jargonMatches) {
                if (j.from >= 0 && j.to <= docSize && j.to > j.from) {
                  decos.push(
                    Decoration.inline(j.from, j.to, {
                      class: 'tp-jargon-match',
                      title: `Jargon Detox: consider "${j.replacement}"`,
                    }),
                  );
                }
              }
            }

            return decos.length > 0 ? DecorationSet.create(state.doc, decos) : DecorationSet.empty;
          },
        },
      }),
    ];
  },
});

export function updateEditorDecorations(
  view: EditorView | null | undefined,
  meta: Partial<SearchHighlightMeta>,
): void {
  if (!view || view.isDestroyed) return;
  const tr = view.state.tr.setMeta(SEARCH_HIGHLIGHT_KEY, meta);
  view.dispatch(tr);
}
