import { useEffect, useRef } from 'react';
import { ChevronDown, ChevronUp, Replace, Search, X } from 'lucide-react';

export interface FindReplaceBarProps {
  query: string;
  replaceText: string;
  showReplace: boolean;
  matchCase: boolean;
  searchFormulas: boolean;
  matchCount: number;
  activeMatchIndex: number;
  onQueryChange: (val: string) => void;
  onReplaceTextChange: (val: string) => void;
  onToggleShowReplace: () => void;
  onToggleMatchCase: () => void;
  onToggleSearchFormulas: () => void;
  onPrev: () => void;
  onNext: () => void;
  onReplaceOne: () => void;
  onReplaceAll: () => void;
  onClose: () => void;
}

export function FindReplaceBar({
  query,
  replaceText,
  showReplace,
  matchCase,
  searchFormulas,
  matchCount,
  activeMatchIndex,
  onQueryChange,
  onReplaceTextChange,
  onToggleShowReplace,
  onToggleMatchCase,
  onToggleSearchFormulas,
  onPrev,
  onNext,
  onReplaceOne,
  onReplaceAll,
  onClose,
}: FindReplaceBarProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  return (
    <div className="cm-find-bar" role="region" aria-label="Find and replace">
      <div className="cm-find-row">
        <Search size={14} className="cm-muted-icon" />
        <input
          ref={inputRef}
          type="text"
          className="br-input br-input-sm cm-find-input"
          placeholder="Find in sheet…"
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              if (e.shiftKey) onPrev();
              else onNext();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              onClose();
            }
          }}
        />
        <span className="cm-find-count br-tabular">
          {query.trim()
            ? matchCount > 0
              ? `${activeMatchIndex + 1} / ${matchCount}`
              : '0 matches'
            : ''}
        </span>
        <button
          type="button"
          className="br-btn br-btn-ghost br-btn-xs br-mono"
          data-active={matchCase}
          onClick={onToggleMatchCase}
          title="Match case"
        >
          Aa
        </button>
        <button
          type="button"
          className="br-btn br-btn-ghost br-btn-xs br-mono"
          data-active={searchFormulas}
          onClick={onToggleSearchFormulas}
          title="Search inside formulas (=...)"
        >
          fx
        </button>
        <button
          type="button"
          className="br-icon-btn br-icon-btn-sm"
          disabled={matchCount === 0}
          onClick={onPrev}
          title="Previous match (Shift+Enter)"
        >
          <ChevronUp size={14} />
        </button>
        <button
          type="button"
          className="br-icon-btn br-icon-btn-sm"
          disabled={matchCount === 0}
          onClick={onNext}
          title="Next match (Enter)"
        >
          <ChevronDown size={14} />
        </button>
        <button
          type="button"
          className="br-icon-btn br-icon-btn-sm"
          data-active={showReplace}
          onClick={onToggleShowReplace}
          title="Toggle Replace"
        >
          <Replace size={13} />
        </button>
        <button
          type="button"
          className="br-icon-btn br-icon-btn-sm"
          onClick={onClose}
          title="Close (Esc)"
          aria-label="Close find bar"
        >
          <X size={14} />
        </button>
      </div>

      {showReplace && (
        <div className="cm-find-row cm-replace-row">
          <Replace size={14} className="cm-muted-icon" />
          <input
            type="text"
            className="br-input br-input-sm cm-find-input"
            placeholder="Replace with…"
            value={replaceText}
            onChange={(e) => onReplaceTextChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                onReplaceOne();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                onClose();
              }
            }}
          />
          <button
            type="button"
            className="br-btn br-btn-subtle br-btn-xs"
            disabled={matchCount === 0}
            onClick={onReplaceOne}
          >
            Replace
          </button>
          <button
            type="button"
            className="br-btn br-btn-primary br-btn-xs"
            disabled={matchCount === 0}
            onClick={onReplaceAll}
          >
            Replace All
          </button>
        </div>
      )}
    </div>
  );
}
