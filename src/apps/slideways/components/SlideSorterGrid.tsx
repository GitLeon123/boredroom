import React, { useState } from 'react';
import { Copy, FileText, Layers, Play, Plus, Trash2 } from 'lucide-react';
import type { Slide, SlideThemeId } from '@/core';
import { SLIDE_LAYOUTS } from '../types';
import { SlideThumbnail } from './SlideRenderer';

interface SorterCardProps {
  slide: Slide;
  index: number;
  totalSlides: number;
  theme: SlideThemeId;
  active: boolean;
  isDragging: boolean;
  isDropTarget: boolean;
  onSelect: (index: number) => void;
  onOpenEditor: (index: number) => void;
  onPresentFrom: (index: number) => void;
  onDuplicate: (index: number) => void;
  onDelete: (index: number) => void;
  onDragStart: (index: number) => void;
  onDragOver: (e: React.DragEvent, index: number) => void;
  onDrop: (index: number) => void;
  onDragEnd: () => void;
}

const SorterCard = React.memo(function SorterCard({
  slide,
  index,
  totalSlides,
  theme,
  active,
  isDragging,
  isDropTarget,
  onSelect,
  onOpenEditor,
  onPresentFrom,
  onDuplicate,
  onDelete,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
}: SorterCardProps) {
  const layoutName = SLIDE_LAYOUTS.find((l) => l.id === slide.layout)?.label ?? slide.layout;
  const buildMax = slide.elements.reduce((m, e) => Math.max(m, e.buildOrder ?? 0), 0);

  return (
    <div
      className={`sw-sorter-card ${active ? 'is-active' : ''} ${isDragging ? 'is-dragging' : ''} ${isDropTarget ? 'is-drop-target' : ''}`}
      draggable
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', String(index));
        onDragStart(index);
      }}
      onDragOver={(e) => onDragOver(e, index)}
      onDrop={(e) => {
        e.preventDefault();
        onDrop(index);
      }}
      onDragEnd={onDragEnd}
      onClick={() => onSelect(index)}
      onDoubleClick={() => onOpenEditor(index)}
    >
      <div className="sw-sorter-thumb-wrap">
        <SlideThumbnail
          slide={slide}
          theme={theme}
          width={272}
          slideIndex={index}
          totalSlides={totalSlides}
        />
        <span className="sw-sorter-num br-tabular">{index + 1}</span>
        <div className="sw-sorter-actions" onClick={(e) => e.stopPropagation()}>
          <button
            type="button"
            className="sw-film-act-btn"
            title="Present from this slide"
            onClick={() => onPresentFrom(index)}
          >
            <Play size={11} />
          </button>
          <button
            type="button"
            className="sw-film-act-btn"
            title="Duplicate slide"
            onClick={() => onDuplicate(index)}
          >
            <Copy size={11} />
          </button>
          <button
            type="button"
            className="sw-film-act-btn sw-film-act-danger"
            title="Delete slide"
            disabled={totalSlides <= 1}
            onClick={() => onDelete(index)}
          >
            <Trash2 size={11} />
          </button>
        </div>
      </div>

      <div className="sw-sorter-meta">
        <div className="sw-sorter-meta-row">
          <span className="sw-sorter-layout">{layoutName}</span>
          <span className="sw-sorter-badges br-tabular">
            {buildMax > 0 && (
              <span title={`${buildMax} build step(s)`}>
                <Layers size={11} /> {buildMax}
              </span>
            )}
            {slide.speakerNotes?.trim() && (
              <span title="Has speaker notes">
                <FileText size={11} />
              </span>
            )}
          </span>
        </div>
        {slide.speakerNotes?.trim() && (
          <div className="sw-sorter-notes-preview">{slide.speakerNotes.trim()}</div>
        )}
      </div>
    </div>
  );
});

export interface SlideSorterGridProps {
  slides: Slide[];
  activeIndex: number;
  theme: SlideThemeId;
  onSelect: (index: number) => void;
  onOpenEditor: (index: number) => void;
  onPresentFrom: (index: number) => void;
  onAddSlide: () => void;
  onDuplicateSlide: (index: number) => void;
  onDeleteSlide: (index: number) => void;
  onReorderSlide: (fromIndex: number, toIndex: number) => void;
}

export function SlideSorterGrid({
  slides,
  activeIndex,
  theme,
  onSelect,
  onOpenEditor,
  onPresentFrom,
  onAddSlide,
  onDuplicateSlide,
  onDeleteSlide,
  onReorderSlide,
}: SlideSorterGridProps) {
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [overIdx, setOverIdx] = useState<number | null>(null);

  return (
    <div className="sw-sorter-viewport">
      <div className="sw-sorter-header">
        <div>
          <h2 className="sw-sorter-heading">Slide Sorter</h2>
          <p className="sw-sorter-sub">
            Drag slides to reorder · Double-click any slide to open on stage
          </p>
        </div>
        <button type="button" className="br-btn br-btn-primary br-btn-sm" onClick={onAddSlide}>
          <Plus size={14} /> Add Slide
        </button>
      </div>

      <div className="sw-sorter-grid">
        {slides.map((slide, idx) => (
          <SorterCard
            key={slide.id}
            slide={slide}
            index={idx}
            totalSlides={slides.length}
            theme={theme}
            active={idx === activeIndex}
            isDragging={dragIdx === idx}
            isDropTarget={overIdx === idx && dragIdx !== null && dragIdx !== idx}
            onSelect={onSelect}
            onOpenEditor={onOpenEditor}
            onPresentFrom={onPresentFrom}
            onDuplicate={onDuplicateSlide}
            onDelete={onDeleteSlide}
            onDragStart={setDragIdx}
            onDragOver={(e, i) => {
              e.preventDefault();
              setOverIdx(i);
            }}
            onDrop={(targetIdx) => {
              if (dragIdx !== null && dragIdx !== targetIdx) {
                onReorderSlide(dragIdx, targetIdx);
              }
              setDragIdx(null);
              setOverIdx(null);
            }}
            onDragEnd={() => {
              setDragIdx(null);
              setOverIdx(null);
            }}
          />
        ))}

        <button type="button" className="sw-sorter-add-tile" onClick={onAddSlide}>
          <Plus size={22} />
          <span>New Slide</span>
        </button>
      </div>
    </div>
  );
}
