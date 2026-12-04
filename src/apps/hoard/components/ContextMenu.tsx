import { useEffect, useRef } from 'react';
import {
  Copy,
  Download,
  ExternalLink,
  Eye,
  FolderInput,
  FolderOpen,
  History,
  Pencil,
  RotateCcw,
  Star,
  Trash2,
} from 'lucide-react';
import { APP_REGISTRY, type FileMeta } from '@/core';

export interface ContextMenuState {
  file: FileMeta;
  x: number;
  y: number;
}

export interface ContextMenuProps {
  menu: ContextMenuState | null;
  onClose: () => void;
  onOpen: (file: FileMeta) => void;
  onQuickLook: (file: FileMeta) => void;
  onOpenNewTab: (file: FileMeta) => void;
  onRename: (file: FileMeta) => void;
  onDuplicate: (file: FileMeta) => void;
  onMoveTo: (file: FileMeta) => void;
  onToggleStar: (file: FileMeta) => void;
  onSaveSnapshot: (file: FileMeta) => void;
  onDownload: (file: FileMeta) => void;
  onTrashOrDelete: (file: FileMeta) => void;
  onRestore: (file: FileMeta) => void;
}

export function ContextMenu({
  menu,
  onClose,
  onOpen,
  onQuickLook,
  onOpenNewTab,
  onRename,
  onDuplicate,
  onMoveTo,
  onToggleStar,
  onSaveSnapshot,
  onDownload,
  onTrashOrDelete,
  onRestore,
}: ContextMenuProps) {
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menu) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    const onScroll = () => onClose();
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [menu, onClose]);

  if (!menu) return null;

  const { file } = menu;
  const maxX = typeof window !== 'undefined' ? window.innerWidth - 230 : menu.x;
  const maxY = typeof window !== 'undefined' ? window.innerHeight - 340 : menu.y;
  const left = Math.max(8, Math.min(menu.x, maxX));
  const top = Math.max(8, Math.min(menu.y, maxY));

  const run = (fn: () => void) => {
    onClose();
    fn();
  };

  return (
    <div
      ref={ref}
      className="hrd-ctx-menu"
      style={{ left, top }}
      role="menu"
      aria-label="File actions"
    >
      {!file.trashed && (
        <>
          <button
            type="button"
            className="br-menu-item"
            onClick={() => run(() => onOpen(file))}
          >
            <span className="br-menu-item-left">
              <FolderOpen size={14} />
              {file.app === 'hoard' ? 'Open Preview' : `Open in ${APP_REGISTRY[file.app].name}`}
            </span>
          </button>

          <button
            type="button"
            className="br-menu-item"
            onClick={() => run(() => onQuickLook(file))}
          >
            <span className="br-menu-item-left">
              <Eye size={14} /> Quick Look
            </span>
            <span className="br-kbd">Space</span>
          </button>

          {file.app !== 'hoard' && (
            <button
              type="button"
              className="br-menu-item"
              onClick={() => run(() => onOpenNewTab(file))}
            >
              <span className="br-menu-item-left">
                <ExternalLink size={14} /> Open in New Tab
              </span>
            </button>
          )}

          <div className="br-menu-sep" />

          <button
            type="button"
            className="br-menu-item"
            onClick={() => run(() => onRename(file))}
          >
            <span className="br-menu-item-left">
              <Pencil size={14} /> Rename
            </span>
          </button>

          <button
            type="button"
            className="br-menu-item"
            onClick={() => run(() => onDuplicate(file))}
          >
            <span className="br-menu-item-left">
              <Copy size={14} /> Duplicate
            </span>
          </button>

          <button
            type="button"
            className="br-menu-item"
            onClick={() => run(() => onMoveTo(file))}
          >
            <span className="br-menu-item-left">
              <FolderInput size={14} /> Move to…
            </span>
          </button>

          <button
            type="button"
            className="br-menu-item"
            onClick={() => run(() => onToggleStar(file))}
          >
            <span className="br-menu-item-left">
              <Star size={14} /> {file.starred ? 'Remove Star' : 'Star'}
            </span>
          </button>

          <button
            type="button"
            className="br-menu-item"
            onClick={() => run(() => onSaveSnapshot(file))}
          >
            <span className="br-menu-item-left">
              <History size={14} /> Save Snapshot
            </span>
          </button>

          <button
            type="button"
            className="br-menu-item"
            onClick={() => run(() => onDownload(file))}
          >
            <span className="br-menu-item-left">
              <Download size={14} /> Download
            </span>
          </button>

          <div className="br-menu-sep" />

          <button
            type="button"
            className="br-menu-item br-menu-item-danger"
            onClick={() => run(() => onTrashOrDelete(file))}
          >
            <span className="br-menu-item-left">
              <Trash2 size={14} /> Move to Trash
            </span>
          </button>
        </>
      )}

      {file.trashed && (
        <>
          <button
            type="button"
            className="br-menu-item"
            onClick={() => run(() => onQuickLook(file))}
          >
            <span className="br-menu-item-left">
              <Eye size={14} /> Quick Look
            </span>
          </button>

          <button
            type="button"
            className="br-menu-item"
            onClick={() => run(() => onRestore(file))}
          >
            <span className="br-menu-item-left">
              <RotateCcw size={14} /> Restore
            </span>
          </button>

          <div className="br-menu-sep" />

          <button
            type="button"
            className="br-menu-item br-menu-item-danger"
            onClick={() => run(() => onTrashOrDelete(file))}
          >
            <span className="br-menu-item-left">
              <Trash2 size={14} /> Delete Permanently
            </span>
          </button>
        </>
      )}
    </div>
  );
}
