import React, { useState } from 'react';
import { Bookmark, BookmarkPlus, Layers, ListTree, Trash2 } from 'lucide-react';
import type { PdfAnnotation } from '@/core';
import type { PdfOutlineItem } from '@/engines/pdf';
import type { SquintLeftTab } from '../utils';

export interface LeftSidebarProps {
  activeTab: SquintLeftTab;
  onTabChange: (tab: SquintLeftTab) => void;
  numPages: number;
  currentPage: number;
  thumbnails: ReadonlyMap<number, string>;
  outline: readonly PdfOutlineItem[];
  bookmarks: readonly PdfAnnotation[];
  matchCountByPage: ReadonlyMap<number, number>;
  annotationCountByPage: ReadonlyMap<number, number>;
  darkReading: boolean;
  onJumpToPage: (page: number) => void;
  onAddBookmark: (page: number, label: string) => void;
  onDeleteBookmark: (id: string) => void;
}

export function LeftSidebar({
  activeTab,
  onTabChange,
  numPages,
  currentPage,
  thumbnails,
  outline,
  bookmarks,
  matchCountByPage,
  annotationCountByPage,
  darkReading,
  onJumpToPage,
  onAddBookmark,
  onDeleteBookmark,
}: LeftSidebarProps) {
  const [bookmarkLabel, setBookmarkLabel] = useState('');

  const renderOutlineNodes = (items: readonly PdfOutlineItem[], depth = 0): React.ReactNode => {
    return items.map((item, idx) => (
      <div key={`${depth}-${idx}-${item.title}`}>
        <button
          type="button"
          className="sq-outline-item"
          style={{ paddingLeft: 8 + depth * 12 }}
          disabled={item.page === null}
          onClick={() => {
            if (item.page !== null) onJumpToPage(item.page);
          }}
        >
          <span className="sq-outline-title" title={item.title}>
            {item.title}
          </span>
          {item.page !== null && (
            <span className="br-tabular" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
              {item.page}
            </span>
          )}
        </button>
        {item.items.length > 0 && renderOutlineNodes(item.items, depth + 1)}
      </div>
    ));
  };

  return (
    <aside className="sq-left-sidebar" aria-label="Document navigation">
      <div className="sq-sidebar-tabs" role="tablist" aria-label="Navigation views">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'thumbnails'}
          className="sq-sidebar-tab"
          data-active={activeTab === 'thumbnails'}
          onClick={() => onTabChange('thumbnails')}
          title="Page Thumbnails"
        >
          <Layers size={12} /> Pages
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'outline'}
          className="sq-sidebar-tab"
          data-active={activeTab === 'outline'}
          onClick={() => onTabChange('outline')}
          title="Table of Contents"
        >
          <ListTree size={12} /> TOC
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'bookmarks'}
          className="sq-sidebar-tab"
          data-active={activeTab === 'bookmarks'}
          onClick={() => onTabChange('bookmarks')}
          title="Bookmarks"
        >
          <Bookmark size={12} />
          {bookmarks.length > 0 ? bookmarks.length : 'Marks'}
        </button>
      </div>

      <div className="sq-left-scroll">
        {activeTab === 'thumbnails' && (
          <>
            {Array.from({ length: numPages }, (_, i) => i + 1).map((pageNum) => {
              const thumb = thumbnails.get(pageNum);
              const matches = matchCountByPage.get(pageNum) ?? 0;
              const anns = annotationCountByPage.get(pageNum) ?? 0;
              const hasBookmark = bookmarks.some((b) => b.page === pageNum);

              return (
                <button
                  key={pageNum}
                  type="button"
                  className="sq-thumb-item"
                  data-active={currentPage === pageNum}
                  onClick={() => onJumpToPage(pageNum)}
                >
                  <div className="sq-thumb-frame">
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

                    {(matches > 0 || anns > 0) && (
                      <div className="sq-thumb-dots">
                        {matches > 0 && (
                          <span
                            className="sq-thumb-dot sq-thumb-dot-match"
                            title={`${matches} search match${matches === 1 ? '' : 'es'}`}
                          >
                            {matches}
                          </span>
                        )}
                        {anns > 0 && (
                          <span
                            className="sq-thumb-dot sq-thumb-dot-ann"
                            title={`${anns} annotation${anns === 1 ? '' : 's'}`}
                          >
                            {anns}
                          </span>
                        )}
                      </div>
                    )}

                    {hasBookmark && (
                      <span
                        style={{
                          position: 'absolute',
                          top: 4,
                          left: 5,
                          color: 'var(--app-squint)',
                        }}
                        title="Bookmarked page"
                      >
                        <Bookmark size={13} fill="currentColor" />
                      </span>
                    )}
                  </div>
                  <span className="sq-thumb-num">Page {pageNum}</span>
                </button>
              );
            })}
          </>
        )}

        {activeTab === 'outline' && (
          <>
            {outline.length === 0 ? (
              <div
                style={{
                  padding: '20px 10px',
                  textAlign: 'center',
                  fontSize: 12,
                  color: 'var(--text-muted)',
                  lineHeight: 1.5,
                }}
              >
                This PDF has no embedded outline / Table of Contents. Use Bookmarks to mark key
                sections.
              </div>
            ) : (
              renderOutlineNodes(outline)
            )}
          </>
        )}

        {activeTab === 'bookmarks' && (
          <>
            <form
              style={{ display: 'flex', flexDirection: 'column', gap: 6 }}
              onSubmit={(e) => {
                e.preventDefault();
                onAddBookmark(
                  currentPage,
                  bookmarkLabel.trim() || `Page ${currentPage}`,
                );
                setBookmarkLabel('');
              }}
            >
              <input
                type="text"
                className="br-input br-input-sm"
                placeholder={`Label for Page ${currentPage}…`}
                value={bookmarkLabel}
                onChange={(e) => setBookmarkLabel(e.target.value)}
              />
              <button type="submit" className="br-btn br-btn-subtle br-btn-sm">
                <BookmarkPlus size={13} /> Bookmark Page {currentPage}
              </button>
            </form>

            {bookmarks.length === 0 ? (
              <div
                style={{
                  padding: '16px 8px',
                  textAlign: 'center',
                  fontSize: 12,
                  color: 'var(--text-muted)',
                }}
              >
                No bookmarks yet.
              </div>
            ) : (
              bookmarks.map((bm) => (
                <div key={bm.id} className="sq-bookmark-row">
                  <button
                    type="button"
                    style={{
                      flex: 1,
                      minWidth: 0,
                      textAlign: 'left',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 1,
                    }}
                    onClick={() => onJumpToPage(bm.page)}
                  >
                    <span
                      style={{
                        fontSize: 12.5,
                        fontWeight: 500,
                        color: 'var(--text-primary)',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {bm.text || `Page ${bm.page}`}
                    </span>
                    <span className="br-tabular" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                      Page {bm.page}
                    </span>
                  </button>
                  <button
                    type="button"
                    className="br-icon-btn br-icon-btn-sm"
                    onClick={() => onDeleteBookmark(bm.id)}
                    title="Remove bookmark"
                    aria-label="Remove bookmark"
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              ))
            )}
          </>
        )}
      </div>
    </aside>
  );
}
