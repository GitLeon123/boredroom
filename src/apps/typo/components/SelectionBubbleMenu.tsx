import { useEffect, useState } from 'react';
import type { Editor } from '@tiptap/core';
import {
  Bold,
  Code,
  Highlighter,
  Italic,
  Link2,
  MessageSquarePlus,
  Strikethrough,
  Underline as UnderlineIcon,
} from 'lucide-react';
import { TYPO_HIGHLIGHT_COLORS } from '../typoUtils';

export interface SelectionBubbleMenuProps {
  editor: Editor | null;
  onOpenLinkModal: () => void;
  onAddCommentFromSelection: (selectedText: string) => void;
}

interface BubblePos {
  top: number;
  left: number;
  selectedText: string;
}

export function SelectionBubbleMenu({
  editor,
  onOpenLinkModal,
  onAddCommentFromSelection,
}: SelectionBubbleMenuProps) {
  const [pos, setPos] = useState<BubblePos | null>(null);
  const [showHighlightPalette, setShowHighlightPalette] = useState(false);

  useEffect(() => {
    if (!editor) return;

    const recompute = () => {
      if (editor.isDestroyed) {
        setPos(null);
        return;
      }
      const { selection } = editor.state;
      if (
        selection.empty ||
        !editor.isFocused ||
        editor.isActive('codeBlock') ||
        editor.isActive('embeddedChart') ||
        editor.isActive('image')
      ) {
        setPos(null);
        setShowHighlightPalette(false);
        return;
      }

      const selectedText = editor.state.doc.textBetween(selection.from, selection.to, ' ').trim();
      if (!selectedText) {
        setPos(null);
        return;
      }

      try {
        const start = editor.view.coordsAtPos(selection.from);
        const end = editor.view.coordsAtPos(selection.to);
        const centerX = (start.left + end.right) / 2;
        const clampedX = Math.min(Math.max(165, centerX), window.innerWidth - 165);
        const topAbove = Math.min(start.top, end.top) - 46;
        const top = topAbove < 60 ? Math.max(start.bottom, end.bottom) + 10 : topAbove;
        setPos({ top, left: clampedX, selectedText });
      } catch {
        setPos(null);
      }
    };

    const onBlur = () => {
      // Allow click events inside bubble to run before clearing
      setTimeout(() => {
        if (!editor.isDestroyed && !editor.isFocused) {
          setPos(null);
          setShowHighlightPalette(false);
        }
      }, 140);
    };

    editor.on('selectionUpdate', recompute);
    editor.on('transaction', recompute);
    editor.on('blur', onBlur);
    window.addEventListener('scroll', recompute, true);
    window.addEventListener('resize', recompute);

    return () => {
      editor.off('selectionUpdate', recompute);
      editor.off('transaction', recompute);
      editor.off('blur', onBlur);
      window.removeEventListener('scroll', recompute, true);
      window.removeEventListener('resize', recompute);
    };
  }, [editor]);

  if (!editor || !pos) return null;

  const isHighlighted = editor.isActive('highlight');

  return (
    <div
      className="tp-bubble-menu br-no-print"
      style={{ top: pos.top, left: pos.left }}
      role="toolbar"
      aria-label="Selection formatting"
      onMouseDown={(e) => e.preventDefault()}
    >
      <button
        type="button"
        className="tp-bubble-btn"
        data-active={editor.isActive('bold')}
        onClick={() => editor.chain().focus().toggleBold().run()}
        title="Bold (⌘B)"
        aria-label="Bold"
      >
        <Bold size={13} />
      </button>
      <button
        type="button"
        className="tp-bubble-btn"
        data-active={editor.isActive('italic')}
        onClick={() => editor.chain().focus().toggleItalic().run()}
        title="Italic (⌘I)"
        aria-label="Italic"
      >
        <Italic size={13} />
      </button>
      <button
        type="button"
        className="tp-bubble-btn"
        data-active={editor.isActive('underline')}
        onClick={() => editor.chain().focus().toggleUnderline().run()}
        title="Underline (⌘U)"
        aria-label="Underline"
      >
        <UnderlineIcon size={13} />
      </button>
      <button
        type="button"
        className="tp-bubble-btn"
        data-active={editor.isActive('strike')}
        onClick={() => editor.chain().focus().toggleStrike().run()}
        title="Strikethrough"
        aria-label="Strikethrough"
      >
        <Strikethrough size={13} />
      </button>
      <button
        type="button"
        className="tp-bubble-btn"
        data-active={editor.isActive('code')}
        onClick={() => editor.chain().focus().toggleCode().run()}
        title="Inline code"
        aria-label="Inline code"
      >
        <Code size={13} />
      </button>

      <span className="tp-bubble-sep" />

      <div className="tp-bubble-hl-wrap">
        <button
          type="button"
          className="tp-bubble-btn"
          data-active={isHighlighted || showHighlightPalette}
          onClick={() => setShowHighlightPalette((v) => !v)}
          title="Highlight"
          aria-label="Highlight"
        >
          <Highlighter size={13} />
        </button>

        {showHighlightPalette && (
          <div className="tp-bubble-hl-tray" onMouseDown={(e) => e.preventDefault()}>
            {TYPO_HIGHLIGHT_COLORS.map((c) => (
              <button
                key={c.label}
                type="button"
                className="tp-bubble-hl-dot"
                title={c.label}
                style={{
                  background: c.value ? c.swatch : 'var(--bg-surface-subtle)',
                  border: c.value ? 'none' : '1px dashed var(--border-strong)',
                }}
                onClick={() => {
                  if (c.value) {
                    editor.chain().focus().setHighlight({ color: c.value }).run();
                  } else {
                    editor.chain().focus().unsetHighlight().run();
                  }
                  setShowHighlightPalette(false);
                }}
              />
            ))}
          </div>
        )}
      </div>

      <button
        type="button"
        className="tp-bubble-btn"
        data-active={editor.isActive('link')}
        onClick={onOpenLinkModal}
        title="Link"
        aria-label="Link"
      >
        <Link2 size={13} />
      </button>

      <span className="tp-bubble-sep" />

      <button
        type="button"
        className="tp-bubble-btn tp-bubble-btn-label"
        onClick={() => {
          onAddCommentFromSelection(pos.selectedText);
          setPos(null);
        }}
        title="Add margin comment on selection"
      >
        <MessageSquarePlus size={13} />
        <span>Comment</span>
      </button>
    </div>
  );
}
