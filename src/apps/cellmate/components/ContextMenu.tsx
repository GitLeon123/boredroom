import { useEffect, useRef } from 'react';
import {
  ArrowDownAZ,
  ArrowUpZA,
  CheckSquare,
  Clipboard,
  ClipboardPaste,
  Columns2,
  Copy,
  Eraser,
  Maximize2,
  MessageSquarePlus,
  Rows2,
  Scissors,
  Trash2,
} from 'lucide-react';
import type { ContextMenuState, PasteMode } from '../types';

export interface ContextMenuProps {
  menu: ContextMenuState;
  hasClipboard: boolean;
  onClose: () => void;
  onCut: () => void;
  onCopy: () => void;
  onPaste: (mode: PasteMode) => void;
  onInsertRow: (offset: 0 | 1) => void;
  onDeleteRow: () => void;
  onInsertCol: (offset: 0 | 1) => void;
  onDeleteCol: () => void;
  onSort: (ascending: boolean) => void;
  onAutoFitCol: () => void;
  onEditNote: () => void;
  onEditValidation: () => void;
  onClearFormatting: () => void;
  onClearContents: () => void;
}

export function ContextMenu({
  menu,
  hasClipboard,
  onClose,
  onCut,
  onCopy,
  onPaste,
  onInsertRow,
  onDeleteRow,
  onInsertCol,
  onDeleteCol,
  onSort,
  onAutoFitCol,
  onEditNote,
  onEditValidation,
  onClearFormatting,
  onClearContents,
}: ContextMenuProps) {
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  // Keep menu comfortably within viewport
  const left = Math.min(menu.x, Math.max(8, window.innerWidth - 236));
  const top = Math.min(menu.y, Math.max(8, window.innerHeight - 410));

  const run = (fn: () => void) => {
    fn();
    onClose();
  };

  return (
    <div
      ref={ref}
      className="cm-context-menu"
      style={{ left, top }}
      role="menu"
      onContextMenu={(e) => e.preventDefault()}
    >
      <button type="button" className="br-menu-item" onClick={() => run(onCut)}>
        <span className="br-menu-item-left">
          <Scissors size={13} /> Cut
        </span>
        <span className="br-kbd">⌘X</span>
      </button>
      <button type="button" className="br-menu-item" onClick={() => run(onCopy)}>
        <span className="br-menu-item-left">
          <Copy size={13} /> Copy
        </span>
        <span className="br-kbd">⌘C</span>
      </button>
      <button type="button" className="br-menu-item" onClick={() => run(() => onPaste('all'))}>
        <span className="br-menu-item-left">
          <Clipboard size={13} /> Paste
        </span>
        <span className="br-kbd">⌘V</span>
      </button>
      {hasClipboard && (
        <>
          <button
            type="button"
            className="br-menu-item"
            onClick={() => run(() => onPaste('values'))}
          >
            <span className="br-menu-item-left">
              <ClipboardPaste size={13} /> Paste Values Only
            </span>
          </button>
          <button
            type="button"
            className="br-menu-item"
            onClick={() => run(() => onPaste('format'))}
          >
            <span className="br-menu-item-left">
              <ClipboardPaste size={13} /> Paste Formatting Only
            </span>
          </button>
          <button
            type="button"
            className="br-menu-item"
            onClick={() => run(() => onPaste('transpose'))}
          >
            <span className="br-menu-item-left">
              <ClipboardPaste size={13} /> Paste Transposed
            </span>
          </button>
        </>
      )}

      <div className="br-menu-sep" />

      <button type="button" className="br-menu-item" onClick={() => run(() => onInsertRow(0))}>
        <span className="br-menu-item-left">
          <Rows2 size={13} /> Insert Row Above
        </span>
      </button>
      <button type="button" className="br-menu-item" onClick={() => run(() => onInsertRow(1))}>
        <span className="br-menu-item-left">
          <Rows2 size={13} /> Insert Row Below
        </span>
      </button>
      <button
        type="button"
        className="br-menu-item br-menu-item-danger"
        onClick={() => run(onDeleteRow)}
      >
        <span className="br-menu-item-left">
          <Trash2 size={13} /> Delete Row
        </span>
      </button>

      <div className="br-menu-sep" />

      <button type="button" className="br-menu-item" onClick={() => run(() => onInsertCol(0))}>
        <span className="br-menu-item-left">
          <Columns2 size={13} /> Insert Column Left
        </span>
      </button>
      <button type="button" className="br-menu-item" onClick={() => run(() => onInsertCol(1))}>
        <span className="br-menu-item-left">
          <Columns2 size={13} /> Insert Column Right
        </span>
      </button>
      <button
        type="button"
        className="br-menu-item br-menu-item-danger"
        onClick={() => run(onDeleteCol)}
      >
        <span className="br-menu-item-left">
          <Trash2 size={13} /> Delete Column
        </span>
      </button>

      <div className="br-menu-sep" />

      <button type="button" className="br-menu-item" onClick={() => run(() => onSort(true))}>
        <span className="br-menu-item-left">
          <ArrowDownAZ size={13} /> Sort A → Z
        </span>
      </button>
      <button type="button" className="br-menu-item" onClick={() => run(() => onSort(false))}>
        <span className="br-menu-item-left">
          <ArrowUpZA size={13} /> Sort Z → A
        </span>
      </button>
      <button type="button" className="br-menu-item" onClick={() => run(onAutoFitCol)}>
        <span className="br-menu-item-left">
          <Maximize2 size={13} /> Auto-Fit Column Width
        </span>
      </button>

      <div className="br-menu-sep" />

      <button type="button" className="br-menu-item" onClick={() => run(onEditNote)}>
        <span className="br-menu-item-left">
          <MessageSquarePlus size={13} /> Add / Edit Cell Note…
        </span>
      </button>
      <button type="button" className="br-menu-item" onClick={() => run(onEditValidation)}>
        <span className="br-menu-item-left">
          <CheckSquare size={13} /> Data Validation…
        </span>
      </button>

      <div className="br-menu-sep" />

      <button type="button" className="br-menu-item" onClick={() => run(onClearFormatting)}>
        <span className="br-menu-item-left">
          <Eraser size={13} /> Clear Formatting
        </span>
      </button>
      <button type="button" className="br-menu-item" onClick={() => run(onClearContents)}>
        <span className="br-menu-item-left">
          <Trash2 size={13} /> Clear Contents
        </span>
        <span className="br-kbd">Del</span>
      </button>
    </div>
  );
}
