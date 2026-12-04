import React, { useState } from 'react';
import type { SheetChart } from '@/core/models';
import { CHART_PALETTE } from '../utils';
import type { ExtractedChartData } from '../types';

export interface ChartRendererProps {
  chart: SheetChart;
  data: ExtractedChartData;
  height?: number;
  compact?: boolean;
}

interface TooltipState {
  x: number;
  y: number;
  title: string;
  detail: string;
  color: string;
}

function formatCompactNum(v: number): string {
  const abs = Math.abs(v);
  if (abs >= 1_000_000) return `${(v / 1_000_000).toFixed(1)}M`;
  if (abs >= 10_000) return `${(v / 1_000).toFixed(1)}k`;
  if (Number.isInteger(v)) return v.toLocaleString('en-US');
  return v.toLocaleString('en-US', { maximumFractionDigits: 2 });
}

export const ChartRenderer = React.memo(function ChartRenderer({
  chart,
  data,
  height = 200,
  compact = false,
}: ChartRendererProps) {
  const [tooltip, setTooltip] = useState<TooltipState | null>(null);
  const { labels, series } = data;

  if (labels.length === 0 || series.length === 0) {
    return (
      <div className="cm-chart-empty" style={{ height }}>
        Select data ranges to preview this chart.
      </div>
    );
  }

  const vw = 340;
  const vh = height;

  // Pie / Donut charts use the first series
  if (chart.kind === 'pie' || chart.kind === 'donut') {
    const primary = series[0];
    const items = labels.map((label, i) => ({
      label,
      value: Math.max(0, primary.values[i] ?? 0),
      color: CHART_PALETTE[i % CHART_PALETTE.length],
    }));
    const total = items.reduce((acc, it) => acc + it.value, 0);
    const cx = 92;
    const cy = vh / 2;
    const outerR = Math.min(72, vh / 2 - 14);
    const innerR = chart.kind === 'donut' ? outerR * 0.56 : 0;

    let angle = -Math.PI / 2;
    const slices = items.map((it) => {
      const frac = total > 0 ? it.value / total : 0;
      const sweep = frac * Math.PI * 2;
      const start = angle;
      const end = angle + sweep;
      angle = end;

      const x1 = cx + outerR * Math.cos(start);
      const y1 = cy + outerR * Math.sin(start);
      const x2 = cx + outerR * Math.cos(end);
      const y2 = cy + outerR * Math.sin(end);
      const largeArc = sweep > Math.PI ? 1 : 0;

      let d = '';
      if (frac >= 0.9999) {
        d = `M ${cx} ${cy - outerR} A ${outerR} ${outerR} 0 1 1 ${cx - 0.01} ${cy - outerR} Z`;
      } else if (innerR > 0) {
        const ix1 = cx + innerR * Math.cos(end);
        const iy1 = cy + innerR * Math.sin(end);
        const ix2 = cx + innerR * Math.cos(start);
        const iy2 = cy + innerR * Math.sin(start);
        d = `M ${x1} ${y1} A ${outerR} ${outerR} 0 ${largeArc} 1 ${x2} ${y2} L ${ix1} ${iy1} A ${innerR} ${innerR} 0 ${largeArc} 0 ${ix2} ${iy2} Z`;
      } else {
        d = `M ${cx} ${cy} L ${x1} ${y1} A ${outerR} ${outerR} 0 ${largeArc} 1 ${x2} ${y2} Z`;
      }

      const mid = start + sweep / 2;
      return {
        ...it,
        frac,
        d,
        tx: cx + (outerR * 0.65) * Math.cos(mid),
        ty: cy + (outerR * 0.65) * Math.sin(mid),
      };
    });

    return (
      <div className="cm-chart-canvas" onMouseLeave={() => setTooltip(null)}>
        <svg viewBox={`0 0 ${vw} ${vh}`} className="cm-chart-svg">
          {total <= 0 ? (
            <circle cx={cx} cy={cy} r={outerR} fill="var(--bg-surface-subtle)" stroke="var(--border-subtle)" />
          ) : (
            slices.map((s, idx) => (
              <path
                key={idx}
                d={s.d}
                fill={s.color}
                stroke="var(--bg-surface)"
                strokeWidth={1.5}
                className="cm-chart-slice"
                onMouseEnter={() =>
                  setTooltip({
                    x: s.tx,
                    y: s.ty,
                    title: s.label,
                    detail: `${formatCompactNum(s.value)} (${(s.frac * 100).toFixed(1)}%)`,
                    color: s.color,
                  })
                }
              />
            ))
          )}
          {chart.kind === 'donut' && (
            <g>
              <text
                x={cx}
                y={cy - 3}
                textAnchor="middle"
                className="cm-chart-center-val"
              >
                {formatCompactNum(total)}
              </text>
              <text
                x={cx}
                y={cy + 12}
                textAnchor="middle"
                className="cm-chart-center-lbl"
              >
                Total
              </text>
            </g>
          )}
          {/* Right legend */}
          <g transform={`translate(${cx + outerR + 18}, ${Math.max(18, cy - Math.min(items.length, 6) * 11)})`}>
            {items.slice(0, 7).map((it, idx) => (
              <g key={idx} transform={`translate(0, ${idx * 20})`}>
                <rect x={0} y={2} width={9} height={9} rx={2.5} fill={it.color} />
                <text x={14} y={10} className="cm-chart-legend-txt">
                  {it.label.length > 14 ? `${it.label.slice(0, 13)}…` : it.label}
                </text>
                <text x={148} y={10} textAnchor="end" className="cm-chart-legend-val">
                  {formatCompactNum(it.value)}
                </text>
              </g>
            ))}
          </g>
        </svg>
        {tooltip && (
          <div
            className="cm-chart-tooltip"
            style={{
              left: `${Math.min(82, Math.max(12, (tooltip.x / vw) * 100))}%`,
              top: `${Math.max(10, (tooltip.y / vh) * 100)}%`,
            }}
          >
            <span className="cm-chart-tooltip-dot" style={{ background: tooltip.color }} />
            <div>
              <div className="cm-chart-tooltip-title">{tooltip.title}</div>
              <div className="cm-chart-tooltip-val br-tabular">{tooltip.detail}</div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // Cartesian Charts: bar, stackedBar, line, area, scatter
  const padL = compact ? 36 : 44;
  const padR = 14;
  const padT = 16;
  const padB = 30;
  const plotW = vw - padL - padR;
  const plotH = vh - padT - padB;

  const count = labels.length;

  let minVal = 0;
  let maxVal = 0;

  if (chart.kind === 'stackedBar') {
    for (let i = 0; i < count; i++) {
      let posSum = 0;
      let negSum = 0;
      for (const s of series) {
        const v = s.values[i] ?? 0;
        if (v >= 0) posSum += v;
        else negSum += v;
      }
      if (posSum > maxVal) maxVal = posSum;
      if (negSum < minVal) minVal = negSum;
    }
  } else {
    for (const s of series) {
      for (let i = 0; i < count; i++) {
        const v = s.values[i] ?? 0;
        if (v > maxVal) maxVal = v;
        if (v < minVal) minVal = v;
      }
    }
  }

  if (maxVal === minVal) {
    maxVal = minVal === 0 ? 10 : minVal * 1.25;
  }
  const range = maxVal - minVal || 1;
  const yFor = (v: number) => padT + ((maxVal - v) / range) * plotH;
  const zeroY = yFor(0);

  const ticks = 4;
  const yTicks = Array.from({ length: ticks + 1 }, (_, i) => minVal + (range * i) / ticks);

  const stepX = count > 1 ? plotW / (count - 1) : plotW / 2;
  const groupW = plotW / Math.max(1, count);

  return (
    <div className="cm-chart-canvas" onMouseLeave={() => setTooltip(null)}>
      <svg viewBox={`0 0 ${vw} ${vh}`} className="cm-chart-svg">
        {/* Horizontal gridlines & Y-axis labels */}
        {yTicks.map((tv, i) => {
          const y = yFor(tv);
          return (
            <g key={i}>
              <line
                x1={padL}
                y1={y}
                x2={vw - padR}
                y2={y}
                stroke="var(--border-subtle)"
                strokeDasharray={Math.abs(tv) < 1e-9 ? undefined : '2 2'}
              />
              <text x={padL - 6} y={y + 3} textAnchor="end" className="cm-chart-axis-txt">
                {formatCompactNum(tv)}
              </text>
            </g>
          );
        })}

        {/* Bars */}
        {chart.kind === 'bar' &&
          labels.map((lbl, i) => {
            const innerGroupW = groupW * 0.74;
            const barW = Math.max(3, (innerGroupW - (series.length - 1) * 2) / series.length);
            const groupStart = padL + i * groupW + (groupW - innerGroupW) / 2;

            return series.map((s, sIdx) => {
              const v = s.values[i] ?? 0;
              const yVal = yFor(v);
              const y = Math.min(yVal, zeroY);
              const h = Math.max(1.5, Math.abs(zeroY - yVal));
              const x = groupStart + sIdx * (barW + 2);
              return (
                <rect
                  key={`${i}-${sIdx}`}
                  x={x}
                  y={y}
                  width={barW}
                  height={h}
                  rx={2.5}
                  fill={s.color}
                  className="cm-chart-bar"
                  onMouseEnter={() =>
                    setTooltip({
                      x: x + barW / 2,
                      y,
                      title: `${lbl} · ${s.name}`,
                      detail: formatCompactNum(v),
                      color: s.color,
                    })
                  }
                />
              );
            });
          })}

        {/* Stacked Bars */}
        {chart.kind === 'stackedBar' &&
          labels.map((lbl, i) => {
            const barW = Math.max(6, groupW * 0.56);
            const x = padL + i * groupW + (groupW - barW) / 2;
            let posAcc = 0;
            let negAcc = 0;

            return series.map((s, sIdx) => {
              const v = s.values[i] ?? 0;
              const startVal = v >= 0 ? posAcc : negAcc;
              const endVal = startVal + v;
              if (v >= 0) posAcc = endVal;
              else negAcc = endVal;
              const y1 = yFor(startVal);
              const y2 = yFor(endVal);
              const y = Math.min(y1, y2);
              const h = Math.max(1, Math.abs(y1 - y2));

              return (
                <rect
                  key={`${i}-${sIdx}`}
                  x={x}
                  y={y}
                  width={barW}
                  height={h}
                  rx={sIdx === series.length - 1 ? 2 : 0}
                  fill={s.color}
                  className="cm-chart-bar"
                  onMouseEnter={() =>
                    setTooltip({
                      x: x + barW / 2,
                      y,
                      title: `${lbl} · ${s.name}`,
                      detail: formatCompactNum(v),
                      color: s.color,
                    })
                  }
                />
              );
            });
          })}

        {/* Line & Area */}
        {(chart.kind === 'line' || chart.kind === 'area') &&
          series.map((s, sIdx) => {
            const pts = labels.map((lbl, i) => {
              const v = s.values[i] ?? 0;
              const x = count === 1 ? padL + plotW / 2 : padL + i * stepX;
              const y = yFor(v);
              return { x, y, v, lbl };
            });
            const poly = pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
            const areaPoly = `${pts[0].x.toFixed(1)},${zeroY.toFixed(1)} ${poly} ${pts[pts.length - 1].x.toFixed(1)},${zeroY.toFixed(1)}`;
            return (
              <g key={sIdx}>
                {chart.kind === 'area' && (
                  <polygon points={areaPoly} fill={s.color} opacity={0.18} />
                )}
                <polyline
                  points={poly}
                  fill="none"
                  stroke={s.color}
                  strokeWidth={2}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                {pts.map((p, i) => (
                  <circle
                    key={i}
                    cx={p.x}
                    cy={p.y}
                    r={3.5}
                    fill="var(--bg-surface)"
                    stroke={s.color}
                    strokeWidth={2}
                    className="cm-chart-point"
                    onMouseEnter={() =>
                      setTooltip({
                        x: p.x,
                        y: p.y,
                        title: `${p.lbl} · ${s.name}`,
                        detail: formatCompactNum(p.v),
                        color: s.color,
                      })
                    }
                  />
                ))}
              </g>
            );
          })}

        {/* Scatter */}
        {chart.kind === 'scatter' &&
          series.map((s, sIdx) =>
            labels.map((lbl, i) => {
              const v = s.values[i] ?? 0;
              const x = count === 1 ? padL + plotW / 2 : padL + i * stepX;
              const y = yFor(v);
              return (
                <circle
                  key={`${sIdx}-${i}`}
                  cx={x}
                  cy={y}
                  r={4.5}
                  fill={s.color}
                  opacity={0.85}
                  className="cm-chart-point"
                  onMouseEnter={() =>
                    setTooltip({
                      x,
                      y,
                      title: `${lbl} · ${s.name}`,
                      detail: formatCompactNum(v),
                      color: s.color,
                    })
                  }
                />
              );
            }),
          )}

        {/* X-axis labels */}
        {labels.map((lbl, i) => {
          const skip = count > 8 ? Math.ceil(count / 6) : 1;
          if (i % skip !== 0 && i !== count - 1) return null;
          const x =
            chart.kind === 'bar' || chart.kind === 'stackedBar'
              ? padL + i * groupW + groupW / 2
              : count === 1
                ? padL + plotW / 2
                : padL + i * stepX;
          const short = lbl.length > 10 ? `${lbl.slice(0, 9)}…` : lbl;
          return (
            <text key={i} x={x} y={vh - 10} textAnchor="middle" className="cm-chart-axis-txt">
              {short}
            </text>
          );
        })}
      </svg>

      {/* Series legend for multi-series Cartesian charts */}
      {series.length > 1 && (
        <div className="cm-chart-series-legend">
          {series.map((s, idx) => (
            <span key={idx} className="cm-chart-legend-pill">
              <span className="cm-chart-legend-swatch" style={{ background: s.color }} />
              {s.name}
            </span>
          ))}
        </div>
      )}

      {tooltip && (
        <div
          className="cm-chart-tooltip"
          style={{
            left: `${Math.min(82, Math.max(12, (tooltip.x / vw) * 100))}%`,
            top: `${Math.max(8, (tooltip.y / vh) * 100)}%`,
          }}
        >
          <span className="cm-chart-tooltip-dot" style={{ background: tooltip.color }} />
          <div>
            <div className="cm-chart-tooltip-title">{tooltip.title}</div>
            <div className="cm-chart-tooltip-val br-tabular">{tooltip.detail}</div>
          </div>
        </div>
      )}
    </div>
  );
});
