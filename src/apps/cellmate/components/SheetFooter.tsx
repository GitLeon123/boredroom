import { useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Copy,
  FilterX,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import type { SpreadsheetSheet } from '@/core/models';
import type { SelectionStats } from '../types';

export interface SheetFooterProps {
  sheets: SpreadsheetSheet[];
  activeSheet: number;
  stats: SelectionStats;
  visibleRowCount: number;
  totalRowCount: number;
  isFiltered: boolean;
  onSelectSheet: (index: number) => void;
  onAddSheet: () => void;
  onRenameSheet: (index: number, nextName: string) => void;
  onDuplicateSheet: (index: number) => void;
  onMoveSheet: (index: number, dir: -1 | 1) => void;
  onDeleteSheet: (index: number) => void;
  onClearFilters: () => void;
}

function fmtStat(v: number): string {
  if (!Number.isFinite(v)) return '0';
  if (Number.isInteger(v)) return v.toLocaleString('en-US');
  return v.toLocaleString('en-US', { maximumFractionDigits: 2 });
}

export function SheetFooter({
  sheets,
  activeSheet,
  stats,
  visibleRowCount,
  totalRowCount,
  isFiltered,
  onSelectSheet,
  onAddSheet,
  onRenameSheet,
  onDuplicateSheet,
  onMoveSheet,
  onDeleteSheet,
  onClearFilters,
}: SheetFooterProps) {
  const [renamingIdx, setRenamingIdx] = useState<number | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [tabMenu, setTabMenu] = useState<{ idx: number; x: number } | null>(null);

  const commitRename = () => {
    if (renamingIdx !== null && renameDraft.trim()) {
      onRenameSheet(renamingIdx, renameDraft.trim());
    }
    setRenamingIdx(null);
  };

  return (
    <footer className="cm-footer" onClick={() => setTabMenu(null)}>
      <div className="cm-tabs-strip">
        <button
          type="button"
          className="br-icon-btn br-icon-btn-sm"
          onClick={onAddSheet}
          title="Add Sheet"
          aria-label="Add sheet"
        >
          <Plus size={14} />
        </button>

        <div className="cm-tabs-list" role="tablist" aria-label="Workbook sheets">
          {sheets.map((sheet, idx) => {
            const active = idx === activeSheet;
            const isRenaming = renamingIdx === idx;
            return (
              <div
                key={sheet.id}
                className="cm-sheet-tab"
                data-active={active}
                role="tab"
                aria-selected={active}
                onClick={() => onSelectSheet(idx)}
                onDoubleClick={() => {
                  setRenamingIdx(idx);
                  setRenameDraft(sheet.name);
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setTabMenu({
                    idx,
                    x: Math.min(e.clientX, Math.max(8, window.innerWidth - 170)),
                  });
                }}
              >
                {isRenaming ? (
                  <input
                    type="text"
                    className="cm-tab-rename-input"
                    value={renameDraft}
                    autoFocus
                    onChange={(e) => setRenameDraft(e.target.value)}
                    onBlur={commitRename}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') commitRename();
                      else if (e.key === 'Escape') setRenamingIdx(null);
                    }}
                    onClick={(e) => e.stopPropagation()}
                  />
                ) : (
                  <span className="cm-tab-name">{sheet.name}</span>
                )}

                {sheets.length > 1 && !isRenaming && (
                  <button
                    type="button"
                    className="cm-tab-close"
                    aria-label={`Delete ${sheet.name}`}
                    title="Delete sheet"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteSheet(idx);
                    }}
                  >
                    <X size={11} />
                  </button>
                )}

                {tabMenu?.idx === idx && (
                  <div
                    className="cm-tab-context"
                    style={{ left: tabMenu.x }}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      className="br-menu-item"
                      onClick={() => {
                        setTabMenu(null);
                        setRenamingIdx(idx);
                        setRenameDraft(sheet.name);
                      }}
                    >
                      <span>Rename</span>
                    </button>
                    <button
                      type="button"
                      className="br-menu-item"
                      onClick={() => {
                        setTabMenu(null);
                        onDuplicateSheet(idx);
                      }}
                    >
                      <span className="br-menu-item-left">
                        <Copy size={12} /> Duplicate
                      </span>
                    </button>
                    {idx > 0 && (
                      <button
                        type="button"
                        className="br-menu-item"
                        onClick={() => {
                          setTabMenu(null);
                          onMoveSheet(idx, -1);
                        }}
                      >
                        <span className="br-menu-item-left">
                          <ChevronLeft size={12} /> Move Left
                        </span>
                      </button>
                    )}
                    {idx < sheets.length - 1 && (
                      <button
                        type="button"
                        className="br-menu-item"
                        onClick={() => {
                          setTabMenu(null);
                          onMoveSheet(idx, 1);
                        }}
                      >
                        <span className="br-menu-item-left">
                          <ChevronRight size={12} /> Move Right
                        </span>
                      </button>
                    )}
                    {sheets.length > 1 && (
                      <>
                        <div className="br-menu-sep" />
                        <button
                          type="button"
                          className="br-menu-item br-menu-item-danger"
                          onClick={() => {
                            setTabMenu(null);
                            onDeleteSheet(idx);
                          }}
                        >
                          <span className="br-menu-item-left">
                            <Trash2 size={12} /> Delete Sheet
                          </span>
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Live Selection Stats + Filter Status */}
      <div className="cm-stats-strip br-tabular">
        {isFiltered && (
          <button
            type="button"
            className="cm-filter-pill"
            onClick={onClearFilters}
            title="Click to clear active filters"
          >
            <FilterX size={12} />
            <span>
              Showing {visibleRowCount} of {totalRowCount} rows
            </span>
          </button>
        )}

        {stats.count > 0 && (
          <>
            <span className="cm-stat-chip">
              <span className="cm-stat-lbl">Count</span> {stats.count}
            </span>
            {stats.numericCount > 0 && (
              <>
                <span className="cm-stat-chip">
                  <span className="cm-stat-lbl">Min</span> {fmtStat(stats.min)}
                </span>
                <span className="cm-stat-chip">
                  <span className="cm-stat-lbl">Max</span> {fmtStat(stats.max)}
                </span>
                <span className="cm-stat-chip">
                  <span className="cm-stat-lbl">Avg</span> {fmtStat(stats.avg)}
                </span>
                <span className="cm-stat-chip cm-stat-primary">
                  <span className="cm-stat-lbl">Sum</span> {fmtStat(stats.sum)}
                </span>
              </>
            )}
          </>
        )}
      </div>
    </footer>
  );
}
