import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Copy,
  Eye,
  EyeOff,
  FilePlus2,
  FileText,
  Highlighter,
  Layers,
  MessageSquare,
  MousePointer2,
  PenTool,
  Plus,
  Redo2,
  RotateCw,
  Scissors,
  ShieldAlert,
  Square,
  Stamp,
  StickyNote,
  Strikethrough,
  Trash2,
  Type,
  Underline,
  Undo2,
} from 'lucide-react';
import {
  CORPORATE_STAMPS,
  uid,
  type PdfAnnotation,
  type SketchStroke,
} from '@/core';
import { ColorSwatchPicker, SegmentedControl } from '@/components';
import type { PdfPageText } from '@/engines/pdf';
import {
  SIGNATURE_FONTS,
  SQUINT_ANNOTATION_COLORS,
  annotationKindLabel,
  buildFreehandPath,
  getSignatureFontCss,
  getSignatureViewBox,
  type SquintRightTab,
  type SquintTool,
} from '../utils';
import type { ArmedStamp, SavedSignature } from './PdfPageView';

export interface RightStudioDrawerProps {
  activeTab: SquintRightTab;
  onTabChange: (tab: SquintRightTab) => void;
  numPages: number;
  currentPage: number;
  // Annotate props
  activeTool: SquintTool;
  onSelectTool: (tool: SquintTool) => void;
  activeColor: string;
  onColorChange: (color: string) => void;
  inkSize: number;
  onInkSizeChange: (size: number) => void;
  showAnnotations: boolean;
  onToggleShowAnnotations: () => void;
  annotations: readonly PdfAnnotation[];
  onJumpToAnnotation: (ann: PdfAnnotation) => void;
  onDeleteAnnotation: (id: string) => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  // Signatures & Stamps
  savedSignatures: readonly SavedSignature[];
  armedSignature: SavedSignature | null;
  onArmSignature: (sig: SavedSignature | null) => void;
  onPlaceSignatureNow: (sig: SavedSignature) => void;
  onSaveSignature: (sig: SavedSignature) => void;
  onDeleteSignature: (id: string) => void;
  armedStamp: ArmedStamp | null;
  onArmStamp: (stamp: ArmedStamp | null) => void;
  onPlaceStampNow: (stamp: ArmedStamp) => void;
  // Organize pages
  thumbnails: ReadonlyMap<number, string>;
  darkReading: boolean;
  organizeBusy: boolean;
  onReorderPages: (fromIdx: number, toIdx: number) => Promise<void>;
  onRotateSinglePage: (pageIdx: number) => Promise<void>;
  onDeleteSinglePage: (pageIdx: number) => Promise<void>;
  onExtractSelectedPages: (pageIndices: number[]) => Promise<void>;
  onOpenMergePicker: () => void;
  // Extract text
  extractedPages: readonly PdfPageText[];
  onCopyExtracted: (text: string) => Promise<void>;
  onSendExtractedToTypo: (scope: 'page' | 'all') => void;
  onClipExtractedToNapkin: (scope: 'page' | 'all') => void;
}

const ANNOTATE_TOOLS: readonly { id: SquintTool; label: string; icon: React.ReactNode }[] = [
  { id: 'select', label: 'Select Text', icon: <MousePointer2 size={13} /> },
  { id: 'highlight', label: 'Highlight', icon: <Highlighter size={13} /> },
  { id: 'underline', label: 'Underline', icon: <Underline size={13} /> },
  { id: 'strikethrough', label: 'Strike', icon: <Strikethrough size={13} /> },
  { id: 'sticky_note', label: 'Sticky Note', icon: <MessageSquare size={13} /> },
  { id: 'textbox', label: 'Text Box', icon: <Type size={13} /> },
  { id: 'ink', label: 'Freehand Ink', icon: <PenTool size={13} /> },
  { id: 'rect', label: 'Rectangle', icon: <Square size={13} /> },
  { id: 'arrow', label: 'Arrow', icon: <ArrowUpRight size={13} /> },
  { id: 'redaction', label: 'Redact Bar', icon: <ShieldAlert size={13} /> },
];

export function RightStudioDrawer({
  activeTab,
  onTabChange,
  numPages,
  currentPage,
  activeTool,
  onSelectTool,
  activeColor,
  onColorChange,
  inkSize,
  onInkSizeChange,
  showAnnotations,
  onToggleShowAnnotations,
  annotations,
  onJumpToAnnotation,
  onDeleteAnnotation,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  savedSignatures,
  armedSignature,
  onArmSignature,
  onPlaceSignatureNow,
  onSaveSignature,
  onDeleteSignature,
  armedStamp,
  onArmStamp,
  onPlaceStampNow,
  thumbnails,
  darkReading,
  organizeBusy,
  onReorderPages,
  onRotateSinglePage,
  onDeleteSinglePage,
  onExtractSelectedPages,
  onOpenMergePicker,
  extractedPages,
  onCopyExtracted,
  onSendExtractedToTypo,
  onClipExtractedToNapkin,
}: RightStudioDrawerProps) {
  // Signature Studio local state
  const [sigMode, setSigMode] = useState<'draw' | 'type'>('draw');
  const [sigLabel, setSigLabel] = useState('');
  const [sigTypedText, setSigTypedText] = useState('');
  const [sigFont, setSigFont] = useState<string>('serif');
  const [sigStrokes, setSigStrokes] = useState<SketchStroke[]>([]);
  const [liveSigPts, setLiveSigPts] = useState<[number, number, number?][] | null>(null);
  const sigPadRef = useRef<HTMLDivElement | null>(null);

  // Organize Pages local state
  const [selectedOrgPages, setSelectedOrgPages] = useState<Set<number>>(() => new Set());
  const [dragFromIdx, setDragFromIdx] = useState<number | null>(null);
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);

  // Extract Text local state
  const [extractScope, setExtractScope] = useState<'page' | 'all'>('page');

  const extractedText = useMemo(() => {
    if (extractScope === 'page') {
      return extractedPages.find((p) => p.page === currentPage)?.fullText ?? '';
    }
    return extractedPages
      .map((p) => `--- Page ${p.page} ---\n${p.fullText}`)
      .join('\n\n');
  }, [currentPage, extractScope, extractedPages]);

  const wordCount = useMemo(
    () => (extractedText.trim() ? extractedText.trim().split(/\s+/).length : 0),
    [extractedText],
  );

  // Signature pad pointer handlers
  const getPadPoint = (e: React.PointerEvent): [number, number, number] => {
    const rect = sigPadRef.current?.getBoundingClientRect();
    if (!rect) return [0, 0, 0.5];
    const x = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 300;
    const y = ((e.clientY - rect.top) / Math.max(1, rect.height)) * 112;
    return [x, y, e.pressure || 0.5];
  };

  const handleSaveDrawnOrTypedSig = () => {
    if (sigMode === 'draw') {
      if (sigStrokes.length === 0) return;
      onSaveSignature({
        id: uid('sig'),
        label: sigLabel.trim() || `Signature ${savedSignatures.length + 1}`,
        kind: 'drawn',
        strokes: sigStrokes,
      });
      setSigStrokes([]);
      setSigLabel('');
    } else {
      const text = sigTypedText.trim();
      if (!text) return;
      onSaveSignature({
        id: uid('sig'),
        label: sigLabel.trim() || text,
        kind: 'typed',
        text,
        font: sigFont,
      });
      setSigTypedText('');
      setSigLabel('');
    }
  };

  const toggleOrgPageSelect = (idx: number) => {
    setSelectedOrgPages((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx);
      else next.add(idx);
      return next;
    });
  };

  const visibleAnnotations = annotations.filter((a) => a.kind !== 'bookmark');

  return (
    <aside className="sq-right-drawer" aria-label="PDF Studio tools">
      <div className="sq-drawer-tabs" role="tablist" aria-label="Studio tabs">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'annotate'}
          className="sq-drawer-tab"
          data-active={activeTab === 'annotate'}
          onClick={() => onTabChange('annotate')}
        >
          Annotate
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'signatures'}
          className="sq-drawer-tab"
          data-active={activeTab === 'signatures'}
          onClick={() => onTabChange('signatures')}
        >
          Sign
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'organize'}
          className="sq-drawer-tab"
          data-active={activeTab === 'organize'}
          onClick={() => onTabChange('organize')}
        >
          Organize
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'extract'}
          className="sq-drawer-tab"
          data-active={activeTab === 'extract'}
          onClick={() => onTabChange('extract')}
        >
          Extract
        </button>
      </div>

      <div className="sq-drawer-scroll">
        {/* TAB 1: ANNOTATE */}
        {activeTab === 'annotate' && (
          <>
            <div>
              <div className="sq-section-label">
                <span>Markup Tools</span>
                <div style={{ display: 'inline-flex', gap: 2 }}>
                  <button
                    type="button"
                    className="br-icon-btn br-icon-btn-sm"
                    disabled={!canUndo}
                    onClick={onUndo}
                    title="Undo (Ctrl/Cmd+Z)"
                  >
                    <Undo2 size={13} />
                  </button>
                  <button
                    type="button"
                    className="br-icon-btn br-icon-btn-sm"
                    disabled={!canRedo}
                    onClick={onRedo}
                    title="Redo (Ctrl/Cmd+Shift+Z)"
                  >
                    <Redo2 size={13} />
                  </button>
                  <button
                    type="button"
                    className="br-icon-btn br-icon-btn-sm"
                    data-active={!showAnnotations}
                    onClick={onToggleShowAnnotations}
                    title={showAnnotations ? 'Hide annotations' : 'Show annotations'}
                  >
                    {showAnnotations ? <Eye size={13} /> : <EyeOff size={13} />}
                  </button>
                </div>
              </div>

              <div className="sq-tool-grid">
                {ANNOTATE_TOOLS.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    className="sq-tool-btn"
                    data-active={activeTool === t.id}
                    onClick={() => onSelectTool(t.id)}
                  >
                    {t.icon}
                    <span>{t.label}</span>
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="sq-section-label">
                <span>Color</span>
              </div>
              <ColorSwatchPicker
                options={SQUINT_ANNOTATION_COLORS}
                value={activeColor}
                onChange={onColorChange}
                ariaLabel="Annotation color"
              />
            </div>

            {activeTool === 'ink' && (
              <div>
                <div className="sq-section-label">
                  <span>Ink Stroke Width</span>
                  <span className="br-tabular">{inkSize}px</span>
                </div>
                <div style={{ display: 'flex', gap: 6 }}>
                  {[
                    { label: 'Fine', size: 2 },
                    { label: 'Medium', size: 3.5 },
                    { label: 'Bold', size: 6 },
                  ].map((opt) => (
                    <button
                      key={opt.label}
                      type="button"
                      className="br-btn br-btn-subtle br-btn-xs"
                      style={{
                        flex: 1,
                        borderColor: inkSize === opt.size ? 'var(--accent)' : undefined,
                        color: inkSize === opt.size ? 'var(--accent)' : undefined,
                      }}
                      onClick={() => onInkSizeChange(opt.size)}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div>
              <div className="sq-section-label">
                <span>Document Annotations ({visibleAnnotations.length})</span>
              </div>

              {visibleAnnotations.length === 0 ? (
                <div
                  style={{
                    padding: '14px 10px',
                    borderRadius: 8,
                    background: 'var(--bg-surface-subtle)',
                    fontSize: 12,
                    color: 'var(--text-muted)',
                    textAlign: 'center',
                    lineHeight: 1.5,
                  }}
                >
                  Select text on any page or pick a tool above to annotate. All markup burns cleanly
                  into exported PDFs.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {visibleAnnotations.map((ann) => (
                    <div
                      key={ann.id}
                      className="sq-ann-list-item"
                      onClick={() => onJumpToAnnotation(ann)}
                    >
                      <span
                        className="sq-ann-dot"
                        style={{
                          background: ann.kind === 'redaction' ? '#000000' : ann.color,
                        }}
                      />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div
                          style={{
                            fontSize: 12,
                            fontWeight: 600,
                            color: 'var(--text-primary)',
                            display: 'flex',
                            justifyContent: 'space-between',
                            gap: 6,
                          }}
                        >
                          <span>{annotationKindLabel(ann.kind)}</span>
                          <span className="br-tabular" style={{ color: 'var(--text-muted)', fontWeight: 500 }}>
                            p.{ann.page}
                          </span>
                        </div>
                        {(ann.text || ann.stampLabel) && (
                          <div
                            style={{
                              fontSize: 11.5,
                              color: 'var(--text-secondary)',
                              marginTop: 2,
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {ann.stampLabel || ann.text}
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        className="br-icon-btn br-icon-btn-sm"
                        title="Delete annotation"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteAnnotation(ann.id);
                        }}
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        )}

        {/* TAB 2: SIGNATURES & STAMPS */}
        {activeTab === 'signatures' && (
          <>
            <div>
              <div className="sq-section-label">
                <span>Signature Studio</span>
              </div>

              <div style={{ marginBottom: 8 }}>
                <SegmentedControl<'draw' | 'type'>
                  ariaLabel="Signature creation mode"
                  value={sigMode}
                  onChange={setSigMode}
                  options={[
                    { value: 'draw', label: 'Draw', icon: <PenTool size={12} /> },
                    { value: 'type', label: 'Type Cursive', icon: <Type size={12} /> },
                  ]}
                />
              </div>

              {sigMode === 'draw' ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
                  <div
                    ref={sigPadRef}
                    className="sq-sig-pad"
                    onPointerDown={(e) => {
                      e.currentTarget.setPointerCapture(e.pointerId);
                      setLiveSigPts([getPadPoint(e)]);
                    }}
                    onPointerMove={(e) => {
                      if (!liveSigPts) return;
                      setLiveSigPts((prev) => (prev ? [...prev, getPadPoint(e)] : prev));
                    }}
                    onPointerUp={() => {
                      if (liveSigPts && liveSigPts.length > 1) {
                        setSigStrokes((prev) => [
                          ...prev,
                          {
                            id: uid('sstr'),
                            tool: 'pen',
                            color: '#1E3A8A',
                            size: 3.4,
                            opacity: 1,
                            points: liveSigPts,
                          },
                        ]);
                      }
                      setLiveSigPts(null);
                    }}
                  >
                    <svg
                      viewBox="0 0 300 112"
                      style={{ width: '100%', height: '100%', display: 'block' }}
                    >
                      {sigStrokes.map((s) => (
                        <path
                          key={s.id}
                          d={buildFreehandPath(s.points, s.size)}
                          fill="#1E3A8A"
                        />
                      ))}
                      {liveSigPts && liveSigPts.length > 1 && (
                        <path d={buildFreehandPath(liveSigPts, 3.4)} fill="#1E3A8A" />
                      )}
                    </svg>
                    <div className="sq-sig-pad-line" />
                    {sigStrokes.length === 0 && !liveSigPts && (
                      <span
                        style={{
                          position: 'absolute',
                          inset: 0,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          fontSize: 12,
                          color: 'var(--text-muted)',
                          pointerEvents: 'none',
                        }}
                      >
                        Draw signature here…
                      </span>
                    )}
                  </div>

                  <div style={{ display: 'flex', gap: 6 }}>
                    <input
                      type="text"
                      className="br-input br-input-sm"
                      placeholder="Label (optional)…"
                      value={sigLabel}
                      onChange={(e) => setSigLabel(e.target.value)}
                    />
                    <button
                      type="button"
                      className="br-btn br-btn-ghost br-btn-sm"
                      onClick={() => setSigStrokes([])}
                    >
                      Clear
                    </button>
                    <button
                      type="button"
                      className="br-btn br-btn-primary br-btn-sm"
                      disabled={sigStrokes.length === 0}
                      onClick={handleSaveDrawnOrTypedSig}
                    >
                      Save
                    </button>
                  </div>
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
                  <input
                    type="text"
                    className="br-input br-input-sm"
                    placeholder="Type your name…"
                    value={sigTypedText}
                    onChange={(e) => setSigTypedText(e.target.value)}
                  />
                  <div style={{ display: 'flex', gap: 4 }}>
                    {SIGNATURE_FONTS.map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        className="br-btn br-btn-subtle br-btn-xs"
                        style={{
                          flex: 1,
                          borderColor: sigFont === f.id ? 'var(--accent)' : undefined,
                          color: sigFont === f.id ? 'var(--accent)' : undefined,
                        }}
                        onClick={() => setSigFont(f.id)}
                      >
                        {f.label.split(' ')[0]}
                      </button>
                    ))}
                  </div>
                  <div
                    style={{
                      padding: '12px 10px',
                      borderRadius: 8,
                      background: 'var(--bg-surface-subtle)',
                      border: '1px solid var(--border-subtle)',
                      textAlign: 'center',
                      fontFamily: getSignatureFontCss(sigFont),
                      fontStyle: sigFont === 'serif' ? 'italic' : 'normal',
                      fontSize: 22,
                      color: '#1E3A8A',
                      minHeight: 50,
                    }}
                  >
                    {sigTypedText.trim() || 'A. Synergy'}
                  </div>
                  <button
                    type="button"
                    className="br-btn br-btn-primary br-btn-sm"
                    disabled={!sigTypedText.trim()}
                    onClick={handleSaveDrawnOrTypedSig}
                  >
                    <Plus size={13} /> Save Signature
                  </button>
                </div>
              )}
            </div>

            {/* Saved Signatures */}
            <div>
              <div className="sq-section-label">
                <span>Saved Signatures ({savedSignatures.length})</span>
              </div>
              {savedSignatures.length === 0 ? (
                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                  Draw or type a signature above to save it locally for reuse.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {savedSignatures.map((sig) => {
                    const isArmed =
                      activeTool === 'signature' && armedSignature?.id === sig.id;
                    const vb =
                      sig.kind === 'drawn' && sig.strokes
                        ? getSignatureViewBox(sig.strokes)
                        : null;
                    return (
                      <div
                        key={sig.id}
                        className="sq-sig-card"
                        data-active={isArmed}
                        onClick={() => onArmSignature(isArmed ? null : sig)}
                        title="Click to arm, then click anywhere on a page to sign"
                      >
                        <div style={{ flex: 1, minWidth: 0 }}>
                          {sig.kind === 'drawn' && sig.strokes && vb ? (
                            <svg
                              viewBox={`${vb.minX} ${vb.minY} ${vb.width} ${vb.height}`}
                              style={{ height: 32, maxWidth: 150, display: 'block' }}
                            >
                              {sig.strokes.map((s) => (
                                <path
                                  key={s.id}
                                  d={buildFreehandPath(s.points, s.size)}
                                  fill="#1E3A8A"
                                />
                              ))}
                            </svg>
                          ) : (
                            <div
                              style={{
                                fontFamily: getSignatureFontCss(sig.font),
                                fontStyle: sig.font === 'serif' ? 'italic' : 'normal',
                                fontSize: 19,
                                color: '#1E3A8A',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {sig.text || sig.label}
                            </div>
                          )}
                          <div style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                            {sig.label}
                          </div>
                        </div>

                        <div style={{ display: 'flex', gap: 2 }}>
                          <button
                            type="button"
                            className="br-btn br-btn-xs br-btn-subtle"
                            onClick={(e) => {
                              e.stopPropagation();
                              onPlaceSignatureNow(sig);
                            }}
                            title={`Place directly on page ${currentPage}`}
                          >
                            Place
                          </button>
                          <button
                            type="button"
                            className="br-icon-btn br-icon-btn-sm"
                            onClick={(e) => {
                              e.stopPropagation();
                              onDeleteSignature(sig.id);
                            }}
                            title="Delete saved signature"
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Corporate Rubber Stamps */}
            <div>
              <div className="sq-section-label">
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <Stamp size={12} /> Corporate Rubber Stamps
                </span>
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginBottom: 8 }}>
                Click a stamp to arm it (click page to place), or double-click to stamp Page{' '}
                {currentPage} immediately.
              </div>
              <div className="sq-stamp-grid">
                {CORPORATE_STAMPS.map((st) => {
                  const isArmed = activeTool === 'stamp' && armedStamp?.label === st.label;
                  return (
                    <button
                      key={st.id}
                      type="button"
                      className="sq-stamp-preset"
                      data-active={isArmed}
                      style={{ color: st.color }}
                      onClick={() =>
                        onArmStamp(isArmed ? null : { label: st.label, color: st.color })
                      }
                      onDoubleClick={() =>
                        onPlaceStampNow({ label: st.label, color: st.color })
                      }
                    >
                      {st.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </>
        )}

        {/* TAB 3: ORGANIZE PAGES */}
        {activeTab === 'organize' && (
          <>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div className="sq-section-label">
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <Layers size={12} /> Page Operations ({numPages})
                </span>
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                <button
                  type="button"
                  className="br-btn br-btn-subtle br-btn-sm"
                  style={{ flex: 1 }}
                  disabled={organizeBusy}
                  onClick={onOpenMergePicker}
                >
                  <FilePlus2 size={13} /> Merge PDF…
                </button>
                <button
                  type="button"
                  className="br-btn br-btn-primary br-btn-sm"
                  style={{ flex: 1 }}
                  disabled={organizeBusy || selectedOrgPages.size === 0}
                  onClick={() => {
                    const sorted = Array.from(selectedOrgPages).sort((a, b) => a - b);
                    void onExtractSelectedPages(sorted).then(() => setSelectedOrgPages(new Set()));
                  }}
                >
                  <Scissors size={13} /> Extract ({selectedOrgPages.size})
                </button>
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                Drag thumbnails to reorder pages, rotate 90°, delete, or select pages to extract
                into a new PDF in Hoard.
              </div>
            </div>

            <div className="sq-org-grid">
              {Array.from({ length: numPages }, (_, idx) => {
                const pageNum = idx + 1;
                const thumb = thumbnails.get(pageNum);
                const selected = selectedOrgPages.has(idx);
                return (
                  <div
                    key={pageNum}
                    className="sq-org-card"
                    data-selected={selected}
                    data-drop-over={dragOverIdx === idx && dragFromIdx !== idx}
                    draggable={!organizeBusy}
                    onDragStart={() => setDragFromIdx(idx)}
                    onDragOver={(e) => {
                      e.preventDefault();
                      if (dragOverIdx !== idx) setDragOverIdx(idx);
                    }}
                    onDragLeave={() => {
                      if (dragOverIdx === idx) setDragOverIdx(null);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      const from = dragFromIdx;
                      setDragFromIdx(null);
                      setDragOverIdx(null);
                      if (from !== null && from !== idx) {
                        void onReorderPages(from, idx);
                      }
                    }}
                    onDragEnd={() => {
                      setDragFromIdx(null);
                      setDragOverIdx(null);
                    }}
                  >
                    <div
                      className="sq-org-thumb"
                      onClick={() => toggleOrgPageSelect(idx)}
                      title="Click to select for extraction"
                    >
                      <input
                        type="checkbox"
                        checked={selected}
                        onChange={() => toggleOrgPageSelect(idx)}
                        onClick={(e) => e.stopPropagation()}
                        style={{ position: 'absolute', top: 5, left: 5, zIndex: 2 }}
                        aria-label={`Select page ${pageNum}`}
                      />
                      {thumb ? (
                        <img
                          src={thumb}
                          alt={`Page ${pageNum}`}
                          style={
                            darkReading
                              ? { filter: 'invert(0.91) hue-rotate(180deg) contrast(0.95)' }
                              : undefined
                          }
                        />
                      ) : (
                        <span className="br-tabular" style={{ fontSize: 12, color: '#8a8985' }}>
                          {pageNum}
                        </span>
                      )}
                    </div>

                    <div className="sq-org-card-foot">
                      <span className="br-tabular" style={{ fontWeight: 600 }}>
                        p.{pageNum}
                      </span>
                      <div style={{ display: 'inline-flex', gap: 1 }}>
                        <button
                          type="button"
                          className="br-icon-btn br-icon-btn-sm"
                          style={{ width: 20, height: 20 }}
                          disabled={organizeBusy || idx === 0}
                          onClick={() => void onReorderPages(idx, idx - 1)}
                          title="Move earlier"
                        >
                          <ArrowLeft size={11} />
                        </button>
                        <button
                          type="button"
                          className="br-icon-btn br-icon-btn-sm"
                          style={{ width: 20, height: 20 }}
                          disabled={organizeBusy || idx === numPages - 1}
                          onClick={() => void onReorderPages(idx, idx + 1)}
                          title="Move later"
                        >
                          <ArrowRight size={11} />
                        </button>
                        <button
                          type="button"
                          className="br-icon-btn br-icon-btn-sm"
                          style={{ width: 20, height: 20 }}
                          disabled={organizeBusy}
                          onClick={() => void onRotateSinglePage(idx)}
                          title="Rotate page 90°"
                        >
                          <RotateCw size={11} />
                        </button>
                        <button
                          type="button"
                          className="br-icon-btn br-icon-btn-sm"
                          style={{ width: 20, height: 20 }}
                          disabled={organizeBusy || numPages <= 1}
                          onClick={() => void onDeleteSinglePage(idx)}
                          title="Delete page"
                        >
                          <Trash2 size={11} />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}

        {/* TAB 4: EXTRACT TEXT */}
        {activeTab === 'extract' && (
          <>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
              <SegmentedControl<'page' | 'all'>
                ariaLabel="Extract text scope"
                value={extractScope}
                onChange={setExtractScope}
                options={[
                  { value: 'page', label: `Page ${currentPage}` },
                  { value: 'all', label: `All (${numPages})` },
                ]}
              />
              <span className="br-tabular" style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                {wordCount}w · {extractedText.length}c
              </span>
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              <button
                type="button"
                className="br-btn br-btn-subtle br-btn-sm"
                disabled={!extractedText.trim()}
                onClick={() => void onCopyExtracted(extractedText)}
              >
                <Copy size={13} /> Copy
              </button>
              <button
                type="button"
                className="br-btn br-btn-primary br-btn-sm"
                disabled={!extractedText.trim()}
                onClick={() => onSendExtractedToTypo(extractScope)}
              >
                <FileText size={13} /> Send to Typo
              </button>
              <button
                type="button"
                className="br-btn br-btn-subtle br-btn-sm"
                disabled={!extractedText.trim()}
                onClick={() => onClipExtractedToNapkin(extractScope)}
              >
                <StickyNote size={13} /> Clip to Napkin
              </button>
            </div>

            <textarea
              readOnly
              className="br-textarea sq-extract-textarea"
              value={extractedText}
              placeholder="No selectable text extracted on this page."
            />
          </>
        )}
      </div>
    </aside>
  );
}
