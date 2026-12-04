import React, { useEffect, useRef, useState } from 'react';
import type { Editor } from '@tiptap/core';
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Bold,
  ChevronDown,
  Code,
  Columns3,
  FolderOpen,
  Highlighter,
  ImagePlus,
  Italic,
  Link2,
  List,
  ListChecks,
  ListOrdered,
  MessageSquareQuote,
  Minus,
  Palette,
  Redo2,
  Rows3,
  Strikethrough,
  Subscript as SubscriptIcon,
  Superscript as SuperscriptIcon,
  Table as TableIcon,
  TableProperties,
  Trash2,
  Underline as UnderlineIcon,
  Undo2,
  Upload,
} from 'lucide-react';
import { SegmentedControl } from '@/components';
import { TYPO_HIGHLIGHT_COLORS, TYPO_TEXT_COLORS } from '../typoUtils';

export interface TypoToolbarProps {
  editor: Editor | null;
  fontFamily: 'sans' | 'serif' | 'mono';
  onFontFamilyChange: (font: 'sans' | 'serif' | 'mono') => void;
  pageMode: boolean;
  onPageModeChange: (pageMode: boolean) => void;
  onOpenLinkModal: () => void;
  onOpenHoardImagePicker: () => void;
  onUploadImageFile: (file: File) => void;
  onInsertImageUrl: (url: string, caption?: string) => void;
  onSendTableToCellmate: () => void;
}

type OpenMenuId = 'color' | 'highlight' | 'align' | 'table' | 'image' | null;

function FloatingRibbonMenu({
  anchorEl,
  onClose,
  width,
  children,
}: {
  anchorEl: HTMLElement | null;
  onClose: () => void;
  width?: number;
  children: React.ReactNode;
}) {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [coords, setCoords] = useState<{ top: number; left: number }>({ top: 90, left: 16 });

  useEffect(() => {
    if (!anchorEl) return;
    const rect = anchorEl.getBoundingClientRect();
    const estW = width ?? 230;
    const maxLeft = Math.max(8, window.innerWidth - estW - 12);
    setCoords({
      top: rect.bottom + 6,
      left: Math.min(Math.max(8, rect.left), maxLeft),
    });
  }, [anchorEl, width]);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (
        menuRef.current &&
        !menuRef.current.contains(e.target as Node) &&
        anchorEl &&
        !anchorEl.contains(e.target as Node)
      ) {
        onClose();
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [anchorEl, onClose]);

  return (
    <div
      ref={menuRef}
      className="tp-floating-popover"
      style={{ top: coords.top, left: coords.left, width }}
      role="menu"
      onMouseDown={(e) => e.stopPropagation()}
    >
      {children}
    </div>
  );
}

export function TypoToolbar({
  editor,
  fontFamily,
  onFontFamilyChange,
  pageMode,
  onPageModeChange,
  onOpenLinkModal,
  onOpenHoardImagePicker,
  onUploadImageFile,
  onInsertImageUrl,
  onSendTableToCellmate,
}: TypoToolbarProps) {
  const [openMenu, setOpenMenu] = useState<OpenMenuId>(null);
  const [hoverGrid, setHoverGrid] = useState<{ rows: number; cols: number }>({ rows: 3, cols: 3 });
  const [imageUrlInput, setImageUrlInput] = useState('');
  const [imageCaptionInput, setImageCaptionInput] = useState('');

  const colorBtnRef = useRef<HTMLButtonElement | null>(null);
  const highlightBtnRef = useRef<HTMLButtonElement | null>(null);
  const alignBtnRef = useRef<HTMLButtonElement | null>(null);
  const tableBtnRef = useRef<HTMLButtonElement | null>(null);
  const imageBtnRef = useRef<HTMLButtonElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  if (!editor) return null;

  const isInTable = editor.isActive('table');

  const currentBlockValue = editor.isActive('heading', { level: 1 })
    ? 'h1'
    : editor.isActive('heading', { level: 2 })
      ? 'h2'
      : editor.isActive('heading', { level: 3 })
        ? 'h3'
        : editor.isActive('blockquote')
          ? 'quote'
          : editor.isActive('callout')
            ? 'callout'
            : editor.isActive('codeBlock')
              ? 'codeBlock'
              : 'paragraph';

  const handleBlockChange = (val: string) => {
    const chain = editor.chain().focus();
    switch (val) {
      case 'h1':
        chain.setHeading({ level: 1 }).run();
        break;
      case 'h2':
        chain.setHeading({ level: 2 }).run();
        break;
      case 'h3':
        chain.setHeading({ level: 3 }).run();
        break;
      case 'quote':
        chain.toggleBlockquote().run();
        break;
      case 'callout':
        chain.toggleCallout({ variant: 'info', icon: '💡' }).run();
        break;
      case 'codeBlock':
        chain.toggleCodeBlock().run();
        break;
      default:
        chain.setParagraph().run();
        break;
    }
  };

  const activeTextColor = (editor.getAttributes('textStyle').color as string | undefined) ?? null;
  const activeHighlight = (editor.getAttributes('highlight').color as string | undefined) ?? null;

  const currentAlign = editor.isActive({ textAlign: 'center' })
    ? 'center'
    : editor.isActive({ textAlign: 'right' })
      ? 'right'
      : editor.isActive({ textAlign: 'justify' })
        ? 'justify'
        : 'left';

  const AlignIcon =
    currentAlign === 'center'
      ? AlignCenter
      : currentAlign === 'right'
        ? AlignRight
        : currentAlign === 'justify'
          ? AlignJustify
          : AlignLeft;

  const toggleMenu = (id: OpenMenuId) => {
    setOpenMenu((prev) => (prev === id ? null : id));
  };

  return (
    <div className="br-tool-bar tp-ribbon br-no-print" role="toolbar" aria-label="Document formatting">
      {/* Undo / Redo */}
      <button
        type="button"
        className="br-icon-btn br-icon-btn-sm"
        disabled={!editor.can().undo()}
        onClick={() => editor.chain().focus().undo().run()}
        title="Undo (⌘Z)"
        aria-label="Undo"
      >
        <Undo2 size={14} />
      </button>
      <button
        type="button"
        className="br-icon-btn br-icon-btn-sm"
        disabled={!editor.can().redo()}
        onClick={() => editor.chain().focus().redo().run()}
        title="Redo (⌘⇧Z)"
        aria-label="Redo"
      >
        <Redo2 size={14} />
      </button>

      <div className="br-tool-sep" />

      {/* Block Style */}
      <select
        className="tp-ribbon-select"
        aria-label="Block style"
        value={currentBlockValue}
        onChange={(e) => handleBlockChange(e.target.value)}
        title="Text & block style"
      >
        <option value="paragraph">Normal text</option>
        <option value="h1">Heading 1</option>
        <option value="h2">Heading 2</option>
        <option value="h3">Heading 3</option>
        <option value="quote">Quote</option>
        <option value="callout">Callout</option>
        <option value="codeBlock">Code block</option>
      </select>

      {/* Font Family */}
      <select
        className="tp-ribbon-select tp-ribbon-select-sm"
        aria-label="Font family"
        value={fontFamily}
        onChange={(e) => onFontFamilyChange(e.target.value as 'sans' | 'serif' | 'mono')}
        title="Document typeface"
      >
        <option value="sans">Sans</option>
        <option value="serif">Serif</option>
        <option value="mono">Mono</option>
      </select>

      <div className="br-tool-sep" />

      {/* Inline Marks */}
      <button
        type="button"
        className="br-icon-btn br-icon-btn-sm"
        data-active={editor.isActive('bold')}
        onClick={() => editor.chain().focus().toggleBold().run()}
        title="Bold (⌘B)"
        aria-label="Bold"
      >
        <Bold size={14} />
      </button>
      <button
        type="button"
        className="br-icon-btn br-icon-btn-sm"
        data-active={editor.isActive('italic')}
        onClick={() => editor.chain().focus().toggleItalic().run()}
        title="Italic (⌘I)"
        aria-label="Italic"
      >
        <Italic size={14} />
      </button>
      <button
        type="button"
        className="br-icon-btn br-icon-btn-sm"
        data-active={editor.isActive('underline')}
        onClick={() => editor.chain().focus().toggleUnderline().run()}
        title="Underline (⌘U)"
        aria-label="Underline"
      >
        <UnderlineIcon size={14} />
      </button>
      <button
        type="button"
        className="br-icon-btn br-icon-btn-sm"
        data-active={editor.isActive('strike')}
        onClick={() => editor.chain().focus().toggleStrike().run()}
        title="Strikethrough (⌘⇧X)"
        aria-label="Strikethrough"
      >
        <Strikethrough size={14} />
      </button>
      <button
        type="button"
        className="br-icon-btn br-icon-btn-sm"
        data-active={editor.isActive('code')}
        onClick={() => editor.chain().focus().toggleCode().run()}
        title="Inline code (⌘E)"
        aria-label="Inline code"
      >
        <Code size={14} />
      </button>
      <button
        type="button"
        className="br-icon-btn br-icon-btn-sm"
        data-active={editor.isActive('subscript')}
        onClick={() => editor.chain().focus().toggleSubscript().run()}
        title="Subscript"
        aria-label="Subscript"
      >
        <SubscriptIcon size={14} />
      </button>
      <button
        type="button"
        className="br-icon-btn br-icon-btn-sm"
        data-active={editor.isActive('superscript')}
        onClick={() => editor.chain().focus().toggleSuperscript().run()}
        title="Superscript"
        aria-label="Superscript"
      >
        <SuperscriptIcon size={14} />
      </button>

      <div className="br-tool-sep" />

      {/* Text Color */}
      <button
        ref={colorBtnRef}
        type="button"
        className="br-icon-btn br-icon-btn-sm tp-color-trigger"
        data-active={openMenu === 'color' || Boolean(activeTextColor)}
        onClick={() => toggleMenu('color')}
        title="Text color"
        aria-label="Text color"
      >
        <Palette size={14} />
        <span
          className="tp-color-bar"
          style={{ background: activeTextColor || 'var(--text-primary)' }}
        />
      </button>

      {/* Highlight Color */}
      <button
        ref={highlightBtnRef}
        type="button"
        className="br-icon-btn br-icon-btn-sm tp-color-trigger"
        data-active={openMenu === 'highlight' || Boolean(activeHighlight)}
        onClick={() => toggleMenu('highlight')}
        title="Highlight color"
        aria-label="Highlight color"
      >
        <Highlighter size={14} />
        <span
          className="tp-color-bar"
          style={{ background: activeHighlight || 'rgba(250, 204, 21, 0.7)' }}
        />
      </button>

      {/* Text Alignment */}
      <button
        ref={alignBtnRef}
        type="button"
        className="br-btn br-btn-ghost br-btn-xs tp-ribbon-dropbtn"
        data-active={openMenu === 'align'}
        onClick={() => toggleMenu('align')}
        title="Text alignment"
        aria-label="Text alignment"
      >
        <AlignIcon size={14} />
        <ChevronDown size={11} />
      </button>

      <div className="br-tool-sep" />

      {/* Lists */}
      <button
        type="button"
        className="br-icon-btn br-icon-btn-sm"
        data-active={editor.isActive('bulletList')}
        onClick={() => editor.chain().focus().toggleBulletList().run()}
        title="Bulleted list"
        aria-label="Bulleted list"
      >
        <List size={14} />
      </button>
      <button
        type="button"
        className="br-icon-btn br-icon-btn-sm"
        data-active={editor.isActive('orderedList')}
        onClick={() => editor.chain().focus().toggleOrderedList().run()}
        title="Numbered list"
        aria-label="Numbered list"
      >
        <ListOrdered size={14} />
      </button>
      <button
        type="button"
        className="br-icon-btn br-icon-btn-sm"
        data-active={editor.isActive('taskList')}
        onClick={() => editor.chain().focus().toggleTaskList().run()}
        title="Checklist"
        aria-label="Checklist"
      >
        <ListChecks size={14} />
      </button>

      <div className="br-tool-sep" />

      {/* Insert Controls: Link, Table, Image, Divider, Callout */}
      <button
        type="button"
        className="br-icon-btn br-icon-btn-sm"
        data-active={editor.isActive('link')}
        onClick={onOpenLinkModal}
        title="Insert or edit link"
        aria-label="Insert link"
      >
        <Link2 size={14} />
      </button>

      <button
        ref={tableBtnRef}
        type="button"
        className="br-icon-btn br-icon-btn-sm"
        data-active={openMenu === 'table' || isInTable}
        onClick={() => toggleMenu('table')}
        title="Insert table (6×6 picker)"
        aria-label="Insert table"
      >
        <TableIcon size={14} />
      </button>

      <button
        ref={imageBtnRef}
        type="button"
        className="br-icon-btn br-icon-btn-sm"
        data-active={openMenu === 'image'}
        onClick={() => toggleMenu('image')}
        title="Insert image"
        aria-label="Insert image"
      >
        <ImagePlus size={14} />
      </button>

      <button
        type="button"
        className="br-icon-btn br-icon-btn-sm"
        onClick={() => editor.chain().focus().setHorizontalRule().run()}
        title="Insert divider"
        aria-label="Insert horizontal divider"
      >
        <Minus size={14} />
      </button>

      <button
        type="button"
        className="br-icon-btn br-icon-btn-sm"
        data-active={editor.isActive('callout')}
        onClick={() => editor.chain().focus().toggleCallout({ variant: 'info', icon: '💡' }).run()}
        title="Toggle callout box"
        aria-label="Toggle callout box"
      >
        <MessageSquareQuote size={14} />
      </button>

      {/* Contextual Table Controls when cursor is inside a Table */}
      {isInTable && (
        <>
          <div className="br-tool-sep" />
          <div className="tp-table-ctx" role="group" aria-label="Table controls">
            <button
              type="button"
              className="br-btn br-btn-ghost br-btn-xs"
              onClick={() => editor.chain().focus().addRowAfter().run()}
              title="Add row below"
            >
              <Rows3 size={12} /> +Row
            </button>
            <button
              type="button"
              className="br-btn br-btn-ghost br-btn-xs"
              onClick={() => editor.chain().focus().deleteRow().run()}
              title="Delete current row"
            >
              −Row
            </button>
            <button
              type="button"
              className="br-btn br-btn-ghost br-btn-xs"
              onClick={() => editor.chain().focus().addColumnAfter().run()}
              title="Add column right"
            >
              <Columns3 size={12} /> +Col
            </button>
            <button
              type="button"
              className="br-btn br-btn-ghost br-btn-xs"
              onClick={() => editor.chain().focus().deleteColumn().run()}
              title="Delete current column"
            >
              −Col
            </button>
            <button
              type="button"
              className="br-btn br-btn-ghost br-btn-xs"
              onClick={() => editor.chain().focus().toggleHeaderRow().run()}
              title="Toggle header row"
            >
              Header
            </button>
            <button
              type="button"
              className="br-btn br-btn-ghost br-btn-xs"
              onClick={onSendTableToCellmate}
              title="Open table in Cellmate"
            >
              <TableProperties size={12} /> Cellmate
            </button>
            <button
              type="button"
              className="br-icon-btn br-icon-btn-sm tp-danger-icon"
              onClick={() => editor.chain().focus().deleteTable().run()}
              title="Delete table"
              aria-label="Delete table"
            >
              <Trash2 size={13} />
            </button>
          </div>
        </>
      )}

      {/* Right side: Page | Pageless SegmentedControl */}
      <div className="tp-ribbon-spacer" />
      <SegmentedControl<'page' | 'pageless'>
        className="tp-page-segmented"
        ariaLabel="Canvas layout mode"
        value={pageMode ? 'page' : 'pageless'}
        onChange={(v) => onPageModeChange(v === 'page')}
        options={[
          { value: 'page', label: 'Page' },
          { value: 'pageless', label: 'Pageless' },
        ]}
      />

      {/* Hidden local image upload input */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        style={{ display: 'none' }}
        onChange={(e) => {
          const picked = e.target.files?.[0];
          if (picked) onUploadImageFile(picked);
          e.target.value = '';
        }}
      />

      {/* Popover: Text Color */}
      {openMenu === 'color' && (
        <FloatingRibbonMenu
          anchorEl={colorBtnRef.current}
          onClose={() => setOpenMenu(null)}
          width={220}
        >
          <div className="br-menu-label">Text Color</div>
          <div className="tp-swatch-panel">
            {TYPO_TEXT_COLORS.map((c) => (
              <button
                key={c.label}
                type="button"
                className="tp-swatch-chip"
                data-active={activeTextColor === c.value}
                title={c.label}
                onClick={() => {
                  if (c.value) {
                    editor.chain().focus().setColor(c.value).run();
                  } else {
                    editor.chain().focus().unsetColor().run();
                  }
                  setOpenMenu(null);
                }}
              >
                <span className="tp-swatch-dot" style={{ background: c.swatch }} />
                <span>{c.label}</span>
              </button>
            ))}
          </div>
        </FloatingRibbonMenu>
      )}

      {/* Popover: Highlight */}
      {openMenu === 'highlight' && (
        <FloatingRibbonMenu
          anchorEl={highlightBtnRef.current}
          onClose={() => setOpenMenu(null)}
          width={210}
        >
          <div className="br-menu-label">Highlight (Light + Dark Safe)</div>
          <div className="tp-swatch-panel">
            {TYPO_HIGHLIGHT_COLORS.map((c) => (
              <button
                key={c.label}
                type="button"
                className="tp-swatch-chip"
                data-active={activeHighlight === c.value}
                title={c.label}
                onClick={() => {
                  if (c.value) {
                    editor.chain().focus().setHighlight({ color: c.value }).run();
                  } else {
                    editor.chain().focus().unsetHighlight().run();
                  }
                  setOpenMenu(null);
                }}
              >
                <span
                  className="tp-swatch-dot"
                  style={{
                    background: c.value ? c.swatch : 'transparent',
                    border: c.value ? 'none' : '1px dashed var(--border-strong)',
                  }}
                />
                <span>{c.label}</span>
              </button>
            ))}
          </div>
        </FloatingRibbonMenu>
      )}

      {/* Popover: Alignment */}
      {openMenu === 'align' && (
        <FloatingRibbonMenu
          anchorEl={alignBtnRef.current}
          onClose={() => setOpenMenu(null)}
          width={168}
        >
          {(
            [
              { id: 'left', label: 'Align Left', Icon: AlignLeft },
              { id: 'center', label: 'Align Center', Icon: AlignCenter },
              { id: 'right', label: 'Align Right', Icon: AlignRight },
              { id: 'justify', label: 'Justify', Icon: AlignJustify },
            ] as const
          ).map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              className="br-menu-item"
              data-active={currentAlign === id}
              onClick={() => {
                editor.chain().focus().setTextAlign(id).run();
                setOpenMenu(null);
              }}
            >
              <span className="br-menu-item-left">
                <Icon size={14} /> {label}
              </span>
            </button>
          ))}
        </FloatingRibbonMenu>
      )}

      {/* Popover: Interactive 6×6 Table Picker */}
      {openMenu === 'table' && (
        <FloatingRibbonMenu
          anchorEl={tableBtnRef.current}
          onClose={() => setOpenMenu(null)}
          width={216}
        >
          <div className="br-menu-label" style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span>Insert Table</span>
            <span className="br-tabular" style={{ color: 'var(--accent)' }}>
              {hoverGrid.rows} × {hoverGrid.cols}
            </span>
          </div>
          <div className="tp-table-picker-grid" role="grid" aria-label="Select table dimensions">
            {Array.from({ length: 6 }, (_, r) =>
              Array.from({ length: 6 }, (_, c) => {
                const active = r < hoverGrid.rows && c < hoverGrid.cols;
                return (
                  <button
                    key={`${r}-${c}`}
                    type="button"
                    className="tp-table-picker-cell"
                    data-active={active}
                    aria-label={`Insert ${r + 1} by ${c + 1} table`}
                    onMouseEnter={() => setHoverGrid({ rows: r + 1, cols: c + 1 })}
                    onClick={() => {
                      editor
                        .chain()
                        .focus()
                        .insertTable({ rows: r + 1, cols: c + 1, withHeaderRow: true })
                        .run();
                      setOpenMenu(null);
                    }}
                  />
                );
              }),
            )}
          </div>
        </FloatingRibbonMenu>
      )}

      {/* Popover: Image Insert (Upload / Hoard / URL) */}
      {openMenu === 'image' && (
        <FloatingRibbonMenu
          anchorEl={imageBtnRef.current}
          onClose={() => setOpenMenu(null)}
          width={276}
        >
          <div className="br-menu-label">Insert Image</div>
          <button
            type="button"
            className="br-menu-item"
            onClick={() => {
              setOpenMenu(null);
              fileInputRef.current?.click();
            }}
          >
            <span className="br-menu-item-left">
              <Upload size={14} /> Upload from Computer…
            </span>
          </button>
          <button
            type="button"
            className="br-menu-item"
            onClick={() => {
              setOpenMenu(null);
              onOpenHoardImagePicker();
            }}
          >
            <span className="br-menu-item-left">
              <FolderOpen size={14} /> Choose from Hoard…
            </span>
          </button>
          <div className="br-menu-sep" />
          <form
            className="tp-image-url-form"
            onSubmit={(e) => {
              e.preventDefault();
              const trimmed = imageUrlInput.trim();
              if (!trimmed) return;
              onInsertImageUrl(trimmed, imageCaptionInput.trim());
              setImageUrlInput('');
              setImageCaptionInput('');
              setOpenMenu(null);
            }}
          >
            <input
              type="url"
              className="br-input br-input-sm"
              placeholder="https://… or data:image/…"
              value={imageUrlInput}
              onChange={(e) => setImageUrlInput(e.target.value)}
            />
            <input
              type="text"
              className="br-input br-input-sm"
              placeholder="Optional caption…"
              value={imageCaptionInput}
              onChange={(e) => setImageCaptionInput(e.target.value)}
            />
            <button
              type="submit"
              className="br-btn br-btn-primary br-btn-xs"
              disabled={!imageUrlInput.trim()}
            >
              Insert Image URL
            </button>
          </form>
        </FloatingRibbonMenu>
      )}
    </div>
  );
}
