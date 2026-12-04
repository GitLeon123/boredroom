import { useEffect, useRef } from 'react';
import { ChevronDown, ChevronUp, Search, X } from 'lucide-react';
import type { PdfSearchMatch } from '@/engines/pdf';

export interface FindBarProps {
  query: string;
  onQueryChange: (q: string) => void;
  matches: readonly PdfSearchMatch[];
  activeMatchIndex: number;
  onNext: () => void;
  onPrev: () => void;
  onClose: () => void;
  focusTick: number;
}

export function FindBar({
  query,
  onQueryChange,
  matches,
  activeMatchIndex,
  onNext,
  onPrev,
  onClose,
  focusTick,
}: FindBarProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [focusTick]);

  const activeMatch =
    matches.length > 0 && activeMatchIndex >= 0 && activeMatchIndex < matches.length
      ? matches[activeMatchIndex]
      : null;

  return (
    <div className="sq-find-bar" role="search" aria-label="Find in PDF">
      <div className="sq-find-left">
        <div className="sq-find-input-wrap">
          <Search
            size={13}
            style={{ position: 'absolute', left: 9, color: 'var(--text-muted)', pointerEvents: 'none' }}
          />
          <input
            ref={inputRef}
            type="text"
            className="sq-find-input"
            placeholder="Find in document…"
            value={query}
            onChange={(e) => onQueryChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.stopPropagation();
                onClose();
              } else if (e.key === 'Enter') {
                e.preventDefault();
                if (e.shiftKey) onPrev();
                else onNext();
              }
            }}
          />
          {query && (
            <button
              type="button"
              style={{
                position: 'absolute',
                right: 5,
                width: 18,
                height: 18,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: 'var(--text-muted)',
              }}
              aria-label="Clear find query"
              onClick={() => onQueryChange('')}
            >
              <X size={12} />
            </button>
          )}
        </div>

        <span className="sq-find-count">
          {!query.trim()
            ? ''
            : matches.length === 0
              ? 'No matches'
              : `${activeMatchIndex + 1} / ${matches.length}`}
        </span>

        <button
          type="button"
          className="br-icon-btn br-icon-btn-sm"
          disabled={matches.length === 0}
          onClick={onPrev}
          title="Previous match (Shift+Enter)"
          aria-label="Previous match"
        >
          <ChevronUp size={15} />
        </button>
        <button
          type="button"
          className="br-icon-btn br-icon-btn-sm"
          disabled={matches.length === 0}
          onClick={onNext}
          title="Next match (Enter)"
          aria-label="Next match"
        >
          <ChevronDown size={15} />
        </button>
      </div>

      {activeMatch && (
        <div className="sq-find-snippet" title={activeMatch.snippet}>
          <strong>Page {activeMatch.page}:</strong> {activeMatch.snippet}
        </div>
      )}

      <button
        type="button"
        className="br-icon-btn br-icon-btn-sm"
        onClick={onClose}
        title="Close Find (Esc)"
        aria-label="Close Find"
      >
        <X size={15} />
      </button>
    </div>
  );
}
