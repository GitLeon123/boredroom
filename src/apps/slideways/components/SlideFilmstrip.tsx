import React, { useState } from 'react';
import { Copy, FileText, LayoutGrid, Plus, Trash2 } from 'lucide-react';
import type { Slide, SlideThemeId } from '@/core';
import { SlideThumbnail } from './SlideRenderer';

interface FilmstripItemProps {
  slide: Slide;
  index: number;
  totalSlides: number;
  theme: SlideThemeId;
  active: boolean;
  isDragging: boolean;
  dropPosition: 'before' | 'after' | null;
  onSelect: (index: number) => void;
  onDuplicate: (index: number) => void;
  onDelete: (index: number) => void;
  onDragStart: (index: number) => void;
  onDragOver: (e: React.DragEvent, index: number) => void;
  onDrop: (index: number) => void;
  onDragEnd: () => void;
}

const FilmstripItem = React.memo(function FilmstripItem({
  slide,
  index,
  totalSlides,
  theme,
  active,
  isDragging,
  dropPosition,
  onSelect,
  onDuplicate,
  onDelete,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
}: FilmstripItemProps) {
  const hasNotes = Boolean(slide.speakerNotes?.trim());
  const buildCount = slide.elements.reduce((m, el) => Math.max(m, el.buildOrder ?? 0), 0);

  return (
    <div
      className={`sw-film-item ${active ? 'is-active' : ''} ${isDragging ? 'is-dragging' : ''} ${dropPosition ? `drop-${dropPosition}` : ''}`}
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
      role="button"
      tabIndex={0}
      aria-label={`Slide ${index + 1}`}
      aria-current={active ? 'page' : undefined}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelect(index);
        }
      }}
    >
      <div className="sw-film-gutter">
        <span className="sw-film-num br-tabular">{index + 1}</span>
        {hasNotes && (
          <span className="sw-film-dot" title="Has speaker notes">
            <FileText size={10} />
          </span>
        )}
        {buildCount > 0 && (
          <span className="sw-film-build-dot br-tabular" title={`${buildCount} build step(s)`}>
            {buildCount}
          </span>
        )}
      </div>

      <div className="sw-film-thumb-wrap">
        <SlideThumbnail
          slide={slide}
          theme={theme}
          width={158}
          slideIndex={index}
          totalSlides={totalSlides}
        />

        <div className="sw-film-hover-actions" onClick={(e) => e.stopPropagation()}>
          <button
            type="button"
            className="sw-film-act-btn"
            title="Duplicate slide"
            aria-label="Duplicate slide"
            onClick={() => onDuplicate(index)}
          >
            <Copy size={11} />
          </button>
          <button
            type="button"
            className="sw-film-act-btn sw-film-act-danger"
            title="Delete slide"
            aria-label="Delete slide"
            disabled={totalSlides <= 1}
            onClick={() => onDelete(index)}
          >
            <Trash2 size={11} />
          </button>
        </div>
      </div>
    </div>
  );
});

export interface SlideFilmstripProps {
  slides: Slide[];
  activeIndex: number;
  theme: SlideThemeId;
  onSelect: (index: number) => void;
  onAddSlide: () => void;
  onDuplicateSlide: (index: number) => void;
  onDeleteSlide: (index: number) => void;
  onReorderSlide: (fromIndex: number, toIndex: number) => void;
  onOpenSorter: () => void;
}

export function SlideFilmstrip({
  slides,
  activeIndex,
  theme,
  onSelect,
  onAddSlide,
  onDuplicateSlide,
  onDeleteSlide,
  onReorderSlide,
  onOpenSorter,
}: SlideFilmstripProps) {
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dropTarget, setDropTarget] = useState<{ index: number; pos: 'before' | 'after' } | null>(null);

  const handleDragOver = (e: React.DragEvent, idx: number) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const pos: 'before' | 'after' = e.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
    setDropTarget((prev) => (prev?.index === idx && prev.pos === pos ? prev : { index: idx, pos }));
  };

  const handleDrop = (targetIdx: number) => {
    if (dragIndex !== null && dropTarget) {
      let dest = dropTarget.pos === 'after' ? targetIdx + 1 : targetIdx;
      if (dragIndex < dest) dest -= 1;
      if (dest !== dragIndex) {
        onReorderSlide(dragIndex, dest);
      }
    }
    setDragIndex(null);
    setDropTarget(null);
  };

  const handleDragEnd = () => {
    setDragIndex(null);
    setDropTarget(null);
  };

  return (
    <aside className="sw-filmstrip" aria-label="Slide filmstrip">
      <div className="sw-filmstrip-head">
        <span className="sw-filmstrip-title br-tabular">
          Slides ({slides.length})
        </span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
          <button
            type="button"
            className="br-icon-btn br-icon-btn-sm"
            title="Slide Sorter Grid View"
            aria-label="Slide Sorter Grid View"
            onClick={onOpenSorter}
          >
            <LayoutGrid size={14} />
          </button>
          <button
            type="button"
            className="br-icon-btn br-icon-btn-sm"
            title="New slide"
            aria-label="New slide"
            onClick={onAddSlide}
          >
            <Plus size={15} />
          </button>
        </div>
      </div>

      <div className="sw-filmstrip-list">
        {slides.map((slide, idx) => (
          <FilmstripItem
            key={slide.id}
            slide={slide}
            index={idx}
            totalSlides={slides.length}
            theme={theme}
            active={idx === activeIndex}
            isDragging={dragIndex === idx}
            dropPosition={dropTarget?.index === idx && dragIndex !== idx ? dropTarget.pos : null}
            onSelect={onSelect}
            onDuplicate={onDuplicateSlide}
            onDelete={onDeleteSlide}
            onDragStart={setDragIndex}
            onDragOver={handleDragOver}
            onDrop={handleDrop}
            onDragEnd={handleDragEnd}
          />
        ))}

        <button
          type="button"
          className="sw-film-add-card"
          onClick={onAddSlide}
        >
          <Plus size={15} />
          <span>Add Slide</span>
        </button>
      </div>
    </aside>
  );
}
