import { useId, useState } from 'react';
import type { SlideElement } from '@/core';
import { CHART_PALETTE, type SlideThemePalette } from '../types';

export interface SlideChartSvgProps {
  config: NonNullable<SlideElement['chartConfig']>;
  width: number;
  height: number;
  palette: SlideThemePalette;
  accent: string;
  interactive?: boolean;
}

function formatShortNumber(n: number): string {
  const abs = Math.abs(n);
  if (abs >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (abs >= 10_000) return `${(n / 1_000).toFixed(1)}k`;
  if (Number.isInteger(n)) return n.toLocaleString('en-US');
  return n.toFixed(1);
}

export function SlideChartSvg({
  config,
  width,
  height,
  palette,
  accent,
  interactive = true,
}: SlideChartSvgProps) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const gradId = useId();
  const data = config.data ?? [];
  const w = Math.max(180, width);
  const h = Math.max(120, height);
  const padL = 42;
  const padR = 20;
  const padT = 46;
  const padB = 34;
  const plotW = Math.max(40, w - padL - padR);
  const plotH = Math.max(40, h - padT - padB);
  const maxVal = Math.max(1, ...data.map((d) => Math.abs(d.value)));

  const hovered = hoveredIdx !== null ? data[hoveredIdx] : null;

  return (
    <div className="sw-chart-root" style={{ color: palette.ink }}>
      <svg
        viewBox={`0 0 ${w} ${h}`}
        width="100%"
        height="100%"
        className="sw-chart-svg"
        role="img"
        aria-label={config.title || 'Slide chart'}
      >
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={accent} stopOpacity="0.34" />
            <stop offset="100%" stopColor={accent} stopOpacity="0.02" />
          </linearGradient>
        </defs>

        {/* Title */}
        <text
          x={16}
          y={26}
          fill={palette.ink}
          fontSize={14}
          fontWeight={600}
          fontFamily="var(--font-display)"
        >
          {config.title || 'Chart'}
        </text>

        {data.length === 0 ? (
          <text
            x={w / 2}
            y={h / 2}
            textAnchor="middle"
            fill={palette.muted}
            fontSize={13}
          >
            Add data points in Format Inspector
          </text>
        ) : config.kind === 'pie' || config.kind === 'donut' ? (
          (() => {
            const total = Math.max(
              0.0001,
              data.reduce((sum, d) => sum + Math.max(0, d.value), 0),
            );
            const showLegend = w >= 290;
            const cx = showLegend ? Math.min(w * 0.34, padL + plotH * 0.5) : w / 2;
            const cy = padT + plotH / 2 + 2;
            const r = Math.max(
              28,
              Math.min((showLegend ? w * 0.28 : plotW * 0.44), plotH * 0.44),
            );
            const innerR = config.kind === 'donut' ? r * 0.56 : 0;
            let angleCursor = -Math.PI / 2;

            return (
              <g>
                {data.map((d, idx) => {
                  const val = Math.max(0, d.value);
                  const frac = val / total;
                  const sweep = Math.max(0.01, frac * Math.PI * 2);
                  const startA = angleCursor;
                  const endA = angleCursor + sweep;
                  angleCursor = endA;

                  const col = d.color || CHART_PALETTE[idx % CHART_PALETTE.length];
                  const isHov = interactive && hoveredIdx === idx;
                  const midA = (startA + endA) / 2;
                  const pop = isHov ? 5 : 0;
                  const ox = Math.cos(midA) * pop;
                  const oy = Math.sin(midA) * pop;

                  let pathD = '';
                  if (frac >= 0.999) {
                    const outer = `M ${cx} ${cy - r} A ${r} ${r} 0 1 1 ${cx - 0.01} ${cy - r} Z`;
                    const inner =
                      innerR > 0
                        ? ` M ${cx} ${cy - innerR} A ${innerR} ${innerR} 0 1 0 ${cx - 0.01} ${cy - innerR} Z`
                        : '';
                    pathD = outer + inner;
                  } else {
                    const large = sweep > Math.PI ? 1 : 0;
                    const x1 = cx + r * Math.cos(startA);
                    const y1 = cy + r * Math.sin(startA);
                    const x2 = cx + r * Math.cos(endA);
                    const y2 = cy + r * Math.sin(endA);
                    if (innerR > 0) {
                      const ix1 = cx + innerR * Math.cos(endA);
                      const iy1 = cy + innerR * Math.sin(endA);
                      const ix2 = cx + innerR * Math.cos(startA);
                      const iy2 = cy + innerR * Math.sin(startA);
                      pathD = `M ${x1} ${y1} A ${r} ${r} 0 ${large} 1 ${x2} ${y2} L ${ix1} ${iy1} A ${innerR} ${innerR} 0 ${large} 0 ${ix2} ${iy2} Z`;
                    } else {
                      pathD = `M ${cx} ${cy} L ${x1} ${y1} A ${r} ${r} 0 ${large} 1 ${x2} ${y2} Z`;
                    }
                  }

                  return (
                    <path
                      key={idx}
                      d={pathD}
                      fill={col}
                      fillRule="evenodd"
                      stroke={palette.surface}
                      strokeWidth={1.5}
                      transform={`translate(${ox.toFixed(1)}, ${oy.toFixed(1)})`}
                      style={{
                        transition: 'transform 140ms ease, opacity 140ms ease',
                        opacity: interactive && hoveredIdx !== null && !isHov ? 0.65 : 1,
                        cursor: interactive ? 'pointer' : 'default',
                      }}
                      onMouseEnter={interactive ? () => setHoveredIdx(idx) : undefined}
                      onMouseLeave={interactive ? () => setHoveredIdx(null) : undefined}
                    />
                  );
                })}

                {config.kind === 'donut' && (
                  <g>
                    <text
                      x={cx}
                      y={cy - 2}
                      textAnchor="middle"
                      fill={palette.ink}
                      fontSize={17}
                      fontWeight={700}
                    >
                      {hovered ? formatShortNumber(hovered.value) : formatShortNumber(total)}
                    </text>
                    <text
                      x={cx}
                      y={cy + 14}
                      textAnchor="middle"
                      fill={palette.muted}
                      fontSize={10.5}
                    >
                      {hovered ? hovered.label.slice(0, 12) : 'Total'}
                    </text>
                  </g>
                )}

                {showLegend &&
                  data.slice(0, 8).map((d, idx) => {
                    const col = d.color || CHART_PALETTE[idx % CHART_PALETTE.length];
                    const frac = Math.round((Math.max(0, d.value) / total) * 100);
                    const lx = cx + r + 26;
                    const ly = padT + 18 + idx * 24;
                    if (ly > h - 10) return null;
                    return (
                      <g
                        key={idx}
                        style={{ cursor: interactive ? 'pointer' : 'default' }}
                        onMouseEnter={interactive ? () => setHoveredIdx(idx) : undefined}
                        onMouseLeave={interactive ? () => setHoveredIdx(null) : undefined}
                      >
                        <rect x={lx} y={ly - 9} width={10} height={10} rx={3} fill={col} />
                        <text
                          x={lx + 16}
                          y={ly}
                          fill={palette.ink}
                          fontSize={11.5}
                          fontWeight={hoveredIdx === idx ? 600 : 400}
                        >
                          {d.label.length > 16 ? `${d.label.slice(0, 15)}…` : d.label}
                        </text>
                        <text
                          x={w - 16}
                          y={ly}
                          textAnchor="end"
                          fill={palette.muted}
                          fontSize={11}
                        >
                          {frac}%
                        </text>
                      </g>
                    );
                  })}
              </g>
            );
          })()
        ) : (
          <g>
            {/* Horizontal subtle gridlines + Y ticks */}
            {[0, 0.25, 0.5, 0.75, 1].map((t) => {
              const gy = padT + plotH - t * plotH;
              return (
                <g key={t}>
                  <line
                    x1={padL}
                    y1={gy}
                    x2={padL + plotW}
                    y2={gy}
                    stroke={palette.border}
                    strokeDasharray={t === 0 ? undefined : '3 3'}
                    strokeWidth={t === 0 ? 1.2 : 0.8}
                  />
                  <text
                    x={padL - 7}
                    y={gy + 3.5}
                    textAnchor="end"
                    fill={palette.muted}
                    fontSize={9.5}
                  >
                    {formatShortNumber(maxVal * t)}
                  </text>
                </g>
              );
            })}

            {config.kind === 'line' || config.kind === 'area' ? (
              (() => {
                const stepX = data.length > 1 ? plotW / (data.length - 1) : plotW / 2;
                const pts = data.map((d, i) => ({
                  x: data.length > 1 ? padL + i * stepX : padL + plotW / 2,
                  y: padT + plotH - (Math.max(0, d.value) / maxVal) * plotH,
                  d,
                  idx: i,
                }));
                const polyPoints = pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
                const areaPoints =
                  pts.length > 1
                    ? `${pts[0].x},${padT + plotH} ${polyPoints} ${pts[pts.length - 1].x},${padT + plotH}`
                    : '';

                return (
                  <g>
                    {config.kind === 'area' && areaPoints && (
                      <polygon points={areaPoints} fill={`url(#${gradId})`} />
                    )}
                    {pts.length > 1 && (
                      <polyline
                        fill="none"
                        stroke={accent}
                        strokeWidth={2.8}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        points={polyPoints}
                      />
                    )}
                    {pts.map((p) => {
                      const isHov = interactive && hoveredIdx === p.idx;
                      const col = p.d.color || accent;
                      return (
                        <g
                          key={p.idx}
                          style={{ cursor: interactive ? 'pointer' : 'default' }}
                          onMouseEnter={interactive ? () => setHoveredIdx(p.idx) : undefined}
                          onMouseLeave={interactive ? () => setHoveredIdx(null) : undefined}
                        >
                          <circle
                            cx={p.x}
                            cy={p.y}
                            r={isHov ? 6.5 : 4.5}
                            fill={col}
                            stroke={palette.surface}
                            strokeWidth={2}
                          />
                          <text
                            x={p.x}
                            y={p.y - 10}
                            textAnchor="middle"
                            fill={isHov ? palette.ink : palette.muted}
                            fontSize={10}
                            fontWeight={isHov ? 700 : 500}
                          >
                            {formatShortNumber(p.d.value)}
                          </text>
                          <text
                            x={p.x}
                            y={padT + plotH + 18}
                            textAnchor="middle"
                            fill={palette.muted}
                            fontSize={10.5}
                          >
                            {p.d.label.length > 10 ? `${p.d.label.slice(0, 9)}…` : p.d.label}
                          </text>
                        </g>
                      );
                    })}
                  </g>
                );
              })()
            ) : (
              /* Bar Chart */
              <g>
                {data.map((d, idx) => {
                  const slotW = plotW / data.length;
                  const barW = Math.min(72, Math.max(12, slotW * 0.56));
                  const bh = Math.max(3, (Math.max(0, d.value) / maxVal) * (plotH - 14));
                  const bx = padL + idx * slotW + (slotW - barW) / 2;
                  const by = padT + plotH - bh;
                  const col = d.color || CHART_PALETTE[idx % CHART_PALETTE.length];
                  const isHov = interactive && hoveredIdx === idx;
                  const maxLabelChars = Math.max(4, Math.floor(slotW / 7));

                  return (
                    <g
                      key={idx}
                      style={{ cursor: interactive ? 'pointer' : 'default' }}
                      onMouseEnter={interactive ? () => setHoveredIdx(idx) : undefined}
                      onMouseLeave={interactive ? () => setHoveredIdx(null) : undefined}
                    >
                      <rect
                        x={bx}
                        y={by}
                        width={barW}
                        height={bh}
                        rx={5}
                        fill={col}
                        opacity={interactive && hoveredIdx !== null && !isHov ? 0.62 : 1}
                        style={{ transition: 'opacity 120ms ease' }}
                      />
                      <text
                        x={bx + barW / 2}
                        y={by - 6}
                        textAnchor="middle"
                        fill={isHov ? palette.ink : palette.muted}
                        fontSize={10.5}
                        fontWeight={600}
                      >
                        {formatShortNumber(d.value)}
                      </text>
                      <text
                        x={bx + barW / 2}
                        y={padT + plotH + 18}
                        textAnchor="middle"
                        fill={palette.muted}
                        fontSize={10.5}
                      >
                        {d.label.length > maxLabelChars
                          ? `${d.label.slice(0, maxLabelChars - 1)}…`
                          : d.label}
                      </text>
                    </g>
                  );
                })}
              </g>
            )}
          </g>
        )}
      </svg>
    </div>
  );
}
