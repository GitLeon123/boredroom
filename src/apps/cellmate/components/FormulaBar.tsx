import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, Bookmark, ChevronDown, FunctionSquare, Sigma } from 'lucide-react';
import type { HumorDial } from '@/core/settings';
import {
  explainFormulaError,
  searchFunctionCatalog,
  type FormulaValue,
  type FunctionDoc,
} from '@/engines/formulas';
import { extractCurrentFunctionToken } from '../utils';

export interface FormulaBarProps {
  nameBoxLabel: string;
  namedRanges: Record<string, string>;
  value: string;
  isEditing: boolean;
  activeValue: FormulaValue;
  humor: HumorDial;
  inputRef: React.RefObject<HTMLInputElement | null>;
  onJumpToRange: (input: string) => boolean;
  onOpenNamedRanges: () => void;
  onStartEdit: () => void;
  onChange: (next: string, caretPos: number) => void;
  onCommit: (moveDown?: boolean) => void;
  onCancel: () => void;
  onAutoSum: () => void;
  onSelectionChange?: (caretPos: number) => void;
}

export function FormulaBar({
  nameBoxLabel,
  namedRanges,
  value,
  isEditing,
  activeValue,
  humor,
  inputRef,
  onJumpToRange,
  onOpenNamedRanges,
  onStartEdit,
  onChange,
  onCommit,
  onCancel,
  onAutoSum,
  onSelectionChange,
}: FormulaBarProps) {
  const [nameBoxText, setNameBoxText] = useState(nameBoxLabel);
  const [nameBoxFocused, setNameBoxFocused] = useState(false);
  const [namedMenuOpen, setNamedMenuOpen] = useState(false);
  const [caretPos, setCaretPos] = useState(value.length);
  const [acIndex, setAcIndex] = useState(0);
  const [acDismissed, setAcDismissed] = useState(false);
  const namedMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!nameBoxFocused) {
      setNameBoxText(nameBoxLabel);
    }
  }, [nameBoxLabel, nameBoxFocused]);

  useEffect(() => {
    if (!namedMenuOpen) return;
    const onDocDown = (e: MouseEvent) => {
      if (namedMenuRef.current && !namedMenuRef.current.contains(e.target as Node)) {
        setNamedMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocDown);
    return () => document.removeEventListener('mousedown', onDocDown);
  }, [namedMenuOpen]);

  const activeToken = useMemo(() => {
    if (!isEditing || acDismissed) return null;
    return extractCurrentFunctionToken(value, caretPos);
  }, [isEditing, acDismissed, value, caretPos]);

  const suggestions: FunctionDoc[] = useMemo(() => {
    if (!activeToken || activeToken.token.length === 0) return [];
    return searchFunctionCatalog(activeToken.token).slice(0, 7);
  }, [activeToken]);

  useEffect(() => {
    setAcIndex(0);
  }, [activeToken?.token]);

  const insertAutocomplete = (doc: FunctionDoc) => {
    if (!activeToken) return;
    const before = value.slice(0, activeToken.start);
    const after = value.slice(activeToken.end);
    const insertion = `${doc.name}(`;
    const next = `${before}${insertion}${after}`;
    const nextCaret = before.length + insertion.length;
    onChange(next, nextCaret);
    setCaretPos(nextCaret);
    setAcDismissed(true);
    requestAnimationFrame(() => {
      const el = inputRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(nextCaret, nextCaret);
      }
    });
  };

  const isFormula = value.trim().startsWith('=');
  const namedEntries = Object.entries(namedRanges);

  const errorInfo =
    activeValue.type === 'error'
      ? explainFormulaError(activeValue.code, humor, activeValue.detail, activeValue.cyclePath)
      : null;

  return (
    <div className="cm-formula-wrap">
      <div className="cm-formula-bar">
        {/* Editable Name Box + Named Ranges Dropdown */}
        <div className="cm-namebox-wrap" ref={namedMenuRef}>
          <input
            type="text"
            className="cm-namebox-input br-mono"
            value={nameBoxText}
            aria-label="Cell address or named range"
            title="Jump to cell (e.g. Z40), select range (A1:D10), or Named Range"
            onFocus={(e) => {
              setNameBoxFocused(true);
              e.currentTarget.select();
            }}
            onBlur={() => {
              setNameBoxFocused(false);
              setNameBoxText(nameBoxLabel);
            }}
            onChange={(e) => setNameBoxText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                const ok = onJumpToRange(nameBoxText);
                if (!ok) {
                  setNameBoxText(nameBoxLabel);
                }
                e.currentTarget.blur();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                setNameBoxText(nameBoxLabel);
                e.currentTarget.blur();
              }
            }}
          />
          <button
            type="button"
            className="cm-namebox-chevron"
            aria-label="Named ranges"
            title="Named Ranges"
            onClick={() => setNamedMenuOpen((v) => !v)}
          >
            <ChevronDown size={12} />
          </button>

          {namedMenuOpen && (
            <div className="br-popover cm-named-popover" data-align="left">
              <div className="br-menu-label">Named Ranges</div>
              {namedEntries.length === 0 ? (
                <div className="cm-popover-empty">No named ranges yet.</div>
              ) : (
                namedEntries.map(([name, ref]) => (
                  <button
                    key={name}
                    type="button"
                    className="br-menu-item"
                    onClick={() => {
                      onJumpToRange(name);
                      setNamedMenuOpen(false);
                    }}
                  >
                    <span className="br-menu-item-left">
                      <Bookmark size={12} />
                      <span>{name}</span>
                    </span>
                    <span className="cm-named-ref br-mono">{ref}</span>
                  </button>
                ))
              )}
              <div className="br-menu-sep" />
              <button
                type="button"
                className="br-menu-item"
                onClick={() => {
                  setNamedMenuOpen(false);
                  onOpenNamedRanges();
                }}
              >
                <span className="br-menu-item-left">Manage Named Ranges…</span>
              </button>
            </div>
          )}
        </div>

        <button
          type="button"
          className="cm-fx-btn"
          data-formula={isFormula}
          title="Insert AutoSum (=SUM)"
          aria-label="AutoSum"
          onClick={onAutoSum}
        >
          {isFormula ? <FunctionSquare size={14} /> : <Sigma size={14} />}
        </button>

        {/* Formula Input + Autocomplete Popover */}
        <div className="cm-formula-input-wrap">
          <input
            ref={inputRef}
            type="text"
            className={`cm-formula-input ${isFormula ? 'br-mono' : ''}`}
            value={value}
            placeholder="Type a value or =SUM(B2:B10)…"
            aria-label="Formula bar"
            onFocus={(e) => {
              if (!isEditing) onStartEdit();
              const pos = e.currentTarget.selectionStart ?? value.length;
              setCaretPos(pos);
              onSelectionChange?.(pos);
            }}
            onClick={(e) => {
              const pos = e.currentTarget.selectionStart ?? value.length;
              setCaretPos(pos);
              onSelectionChange?.(pos);
            }}
            onKeyUp={(e) => {
              const pos = e.currentTarget.selectionStart ?? value.length;
              setCaretPos(pos);
              onSelectionChange?.(pos);
            }}
            onChange={(e) => {
              const pos = e.target.selectionStart ?? e.target.value.length;
              setAcDismissed(false);
              setCaretPos(pos);
              onChange(e.target.value, pos);
            }}
            onKeyDown={(e) => {
              if (suggestions.length > 0) {
                if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  setAcIndex((i) => (i + 1) % suggestions.length);
                  return;
                }
                if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  setAcIndex((i) => (i - 1 + suggestions.length) % suggestions.length);
                  return;
                }
                if (e.key === 'Tab') {
                  e.preventDefault();
                  insertAutocomplete(suggestions[acIndex] ?? suggestions[0]);
                  return;
                }
                if (e.key === 'Escape') {
                  e.preventDefault();
                  setAcDismissed(true);
                  return;
                }
              }

              if (e.key === 'Enter') {
                e.preventDefault();
                onCommit(true);
              } else if (e.key === 'Escape') {
                e.preventDefault();
                onCancel();
              }
            }}
          />

          {suggestions.length > 0 && (
            <div className="cm-ac-popover" role="listbox" aria-label="Formula suggestions">
              {suggestions.map((doc, idx) => (
                <button
                  key={doc.name}
                  type="button"
                  role="option"
                  aria-selected={idx === acIndex}
                  className="cm-ac-row"
                  data-active={idx === acIndex}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    insertAutocomplete(doc);
                  }}
                >
                  <div className="cm-ac-top">
                    <span className="cm-ac-sig br-mono">{doc.signature}</span>
                    <span className="cm-ac-cat">{doc.category}</span>
                  </div>
                  <div className="cm-ac-summary">{doc.summary}</div>
                </button>
              ))}
              <div className="cm-ac-hint">
                <span>↑↓ Navigate · Tab to insert · Esc to dismiss</span>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Clear-First, Funny-Second Error Strip */}
      {errorInfo && (
        <div className="cm-error-strip" role="status">
          <AlertCircle size={14} className="cm-error-icon" />
          <span className="cm-error-code br-mono">{errorInfo.code}</span>
          <span className="cm-error-clear">{errorInfo.clear}</span>
          {humor === 'full' && <span className="cm-error-quip">— {errorInfo.quip}</span>}
        </div>
      )}
    </div>
  );
}
