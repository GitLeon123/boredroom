import React, { useRef, useState } from 'react';
import { FileText, GripHorizontal, Minimize2, Presentation, Trash2 } from 'lucide-react';
import type { SheetChart } from '@/core/models';
import type { ExtractedChartData } from '../types';
import { ChartRenderer } from './ChartRenderer';

export interface FloatingChartCardProps {
  chart: SheetChart;
  data: ExtractedChartData;
  onUpdateGeometry: (chartId: string, rect: { x: number; y: number; w: number; h: number }) => void;
  onDock: (chartId: string) => void;
  onSendToSlideways: (chart: SheetChart) => void;
  onEmbedInTypo: (chart: SheetChart) => void;
  onDelete: (chartId: string) => void;
}

export const FloatingChartCard = React.memo(function FloatingChartCard({
  chart,
  data,
  onUpdateGeometry,
  onDock,
  onSendToSlideways,
  onEmbedInTypo,
  onDelete,
}: FloatingChartCardProps) {
  const initial = chart.floating ?? { x: 420, y: 60, w: 380, h: 260 };
  const [liveRect, setLiveRect] = useState<{ x: number; y: number; w: number; h: number } | null>(
    null,
  );
  const rect = liveRect ?? initial;
  const rectRef = useRef(rect);
  rectRef.current = rect;

  const handleDragStart = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('button')) return;
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startY = e.clientY;
    const origin = { ...rectRef.current };

    const onMove = (ev: PointerEvent) => {
      const next = {
        ...origin,
        x: Math.max(8, origin.x + (ev.clientX - startX)),
        y: Math.max(8, origin.y + (ev.clientY - startY)),
      };
      setLiveRect(next);
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      const finalRect = rectRef.current;
      setLiveRect(null);
      onUpdateGeometry(chart.id, finalRect);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const handleResizeStart = (e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startY = e.clientY;
    const origin = { ...rectRef.current };

    const onMove = (ev: PointerEvent) => {
      const next = {
        ...origin,
        w: Math.max(260, Math.min(720, origin.w + (ev.clientX - startX))),
        h: Math.max(190, Math.min(520, origin.h + (ev.clientY - startY))),
      };
      setLiveRect(next);
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      const finalRect = rectRef.current;
      setLiveRect(null);
      onUpdateGeometry(chart.id, finalRect);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  return (
    <div
      className="cm-floating-chart"
      style={{
        left: rect.x,
        top: rect.y,
        width: rect.w,
        height: rect.h,
      }}
      onMouseDown={(e) => e.stopPropagation()}
    >
      <div className="cm-floating-chart-head" onPointerDown={handleDragStart}>
        <div className="cm-floating-chart-title">
          <GripHorizontal size={13} className="cm-muted-icon" />
          <span>{chart.title}</span>
        </div>
        <div className="cm-floating-chart-actions">
          <button
            type="button"
            className="br-icon-btn br-icon-btn-sm"
            title="Send chart to Slideways"
            onClick={() => onSendToSlideways(chart)}
          >
            <Presentation size={13} />
          </button>
          <button
            type="button"
            className="br-icon-btn br-icon-btn-sm"
            title="Embed chart in Typo"
            onClick={() => onEmbedInTypo(chart)}
          >
            <FileText size={13} />
          </button>
          <button
            type="button"
            className="br-icon-btn br-icon-btn-sm"
            title="Dock back to Charts drawer"
            onClick={() => onDock(chart.id)}
          >
            <Minimize2 size={13} />
          </button>
          <button
            type="button"
            className="br-icon-btn br-icon-btn-sm"
            title="Delete chart"
            onClick={() => onDelete(chart.id)}
          >
            <Trash2 size={13} />
          </button>
        </div>
      </div>

      <div className="cm-floating-chart-body">
        <ChartRenderer chart={chart} data={data} height={Math.max(120, rect.h - 62)} compact />
      </div>

      <div
        className="cm-floating-chart-resize"
        onPointerDown={handleResizeStart}
        title="Drag to resize chart"
      />
    </div>
  );
});
