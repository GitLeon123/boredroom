import React from 'react';
import type { SparklineMeta } from '@/engines/formulas';

export interface SparklineSvgProps {
  meta: SparklineMeta;
}

export const SparklineSvg = React.memo(function SparklineSvg({ meta }: SparklineSvgProps) {
  const { kind, values, color = 'var(--app-cellmate)', negColor = 'var(--danger)' } = meta;
  if (!values || values.length === 0) {
    return null;
  }

  const w = 100;
  const h = 22;
  const padX = 3;
  const padY = 3;
  const innerW = w - padX * 2;
  const innerH = h - padY * 2;

  const min = meta.min ?? Math.min(...values);
  const max = meta.max ?? Math.max(...values);
  const span = max - min || 1;

  if (kind === 'bar') {
    const total = values.reduce((acc, v) => acc + Math.abs(v), 0) || 1;
    let cursor = padX;
    return (
      <svg className="cm-sparkline" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" aria-label="Sparkline bar">
        {values.map((v, i) => {
          const segW = Math.max(1, (Math.abs(v) / total) * innerW);
          const x = cursor;
          cursor += segW;
          return (
            <rect
              key={i}
              x={x}
              y={5}
              width={Math.max(0.5, segW - 1)}
              height={h - 10}
              rx={1.5}
              fill={v < 0 ? negColor : color}
              opacity={0.65 + (i % 3) * 0.12}
            />
          );
        })}
      </svg>
    );
  }

  if (kind === 'column' || kind === 'winloss') {
    const count = values.length;
    const gap = count > 12 ? 1 : 2;
    const barW = Math.max(1.5, (innerW - gap * (count - 1)) / count);
    const zeroY =
      kind === 'winloss'
        ? h / 2
        : min >= 0
          ? h - padY
          : max <= 0
            ? padY
            : padY + (max / span) * innerH;

    return (
      <svg className="cm-sparkline" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" aria-label="Sparkline column">
        {(min < 0 && max > 0) || kind === 'winloss' ? (
          <line x1={padX} y1={zeroY} x2={w - padX} y2={zeroY} stroke="var(--border-strong)" strokeWidth={0.6} />
        ) : null}
        {values.map((v, i) => {
          const x = padX + i * (barW + gap);
          if (kind === 'winloss') {
            const barH = v === 0 ? 1 : innerH * 0.42;
            const y = v >= 0 ? zeroY - barH : zeroY;
            return (
              <rect
                key={i}
                x={x}
                y={y}
                width={barW}
                height={barH}
                rx={1}
                fill={v < 0 ? negColor : color}
              />
            );
          }
          const yVal = padY + ((max - v) / span) * innerH;
          const y = Math.min(yVal, zeroY);
          const barH = Math.max(1.2, Math.abs(zeroY - yVal));
          return (
            <rect
              key={i}
              x={x}
              y={y}
              width={barW}
              height={barH}
              rx={1}
              fill={v < 0 ? negColor : color}
            />
          );
        })}
      </svg>
    );
  }

  // Default: 'line'
  const points = values.map((v, i) => {
    const x = values.length === 1 ? w / 2 : padX + (i / (values.length - 1)) * innerW;
    const y = padY + ((max - v) / span) * innerH;
    return { x, y, v };
  });

  const polyline = points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const area = `${padX},${h - padY} ${polyline} ${w - padX},${h - padY}`;
  const last = points[points.length - 1];

  return (
    <svg className="cm-sparkline" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" aria-label="Sparkline line">
      <polygon points={area} fill={color} opacity={0.14} />
      <polyline
        points={polyline}
        fill="none"
        stroke={color}
        strokeWidth={1.6}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {last && <circle cx={last.x} cy={last.y} r={2} fill={color} />}
    </svg>
  );
});
