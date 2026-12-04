import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDownAZ, ArrowUpZA, Check, Search, X } from 'lucide-react';
import { colIndexToLetter } from '@/engines/formulas';

export interface ColumnFilterPopoverProps {
  col: number;
  x: number;
  y: number;
  uniqueValues: { key: string; label: string; count: number }[];
  allowedValues?: Set<string>;
  onApply: (col: number, nextAllowed: Set<string> | null) => void;
  onSort: (col: number, ascending: boolean) => void;
  onClose: () => void;
}

export function ColumnFilterPopover({
  col,
  x,
  y,
  uniqueValues,
  allowedValues,
  onApply,
  onSort,
  onClose,
}: ColumnFilterPopoverProps) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<Set<string>>(() => {
    if (allowedValues) return new Set(allowedValues);
    return new Set(uniqueValues.map((u) => u.key));
  });

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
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

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return uniqueValues;
    return uniqueValues.filter((u) => u.label.toLowerCase().includes(q));
  }, [uniqueValues, search]);

  const toggleVal = (key: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const left = Math.min(x, Math.max(8, window.innerWidth - 260));
  const top = Math.min(y, Math.max(8, window.innerHeight - 360));

  return (
    <div ref={ref} className="cm-col-filter-popover" style={{ left, top }}>
      <div className="cm-col-filter-head">
        <strong>Column {colIndexToLetter(col)}</strong>
        <button type="button" className="br-icon-btn br-icon-btn-sm" onClick={onClose}>
          <X size={13} />
        </button>
      </div>

      <div className="cm-col-filter-sorts">
        <button
          type="button"
          className="br-menu-item"
          onClick={() => {
            onSort(col, true);
            onClose();
          }}
        >
          <span className="br-menu-item-left">
            <ArrowDownAZ size={13} /> Sort A → Z
          </span>
        </button>
        <button
          type="button"
          className="br-menu-item"
          onClick={() => {
            onSort(col, false);
            onClose();
          }}
        >
          <span className="br-menu-item-left">
            <ArrowUpZA size={13} /> Sort Z → A
          </span>
        </button>
      </div>

      <div className="br-menu-sep" />

      <div className="cm-col-filter-search">
        <Search size={12} className="cm-muted-icon" />
        <input
          type="text"
          className="br-input br-input-sm"
          placeholder="Search values…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      <div className="cm-col-filter-bulk">
        <button
          type="button"
          className="cm-link-btn"
          onClick={() => setSelected(new Set(uniqueValues.map((u) => u.key)))}
        >
          Select All
        </button>
        <button type="button" className="cm-link-btn" onClick={() => setSelected(new Set())}>
          Clear
        </button>
      </div>

      <div className="cm-col-filter-list">
        {filtered.map((item) => {
          const checked = selected.has(item.key);
          return (
            <button
              key={item.key}
              type="button"
              className="cm-col-filter-opt"
              onClick={() => toggleVal(item.key)}
            >
              <span className="cm-checkbox-box" data-checked={checked}>
                {checked && <Check size={10} strokeWidth={3} />}
              </span>
              <span className="cm-col-filter-label">
                {item.label || <em>(Blank)</em>}
              </span>
              <span className="cm-col-filter-cnt br-tabular">{item.count}</span>
            </button>
          );
        })}
      </div>

      <div className="cm-col-filter-foot">
        <button
          type="button"
          className="br-btn br-btn-ghost br-btn-xs"
          onClick={() => {
            onApply(col, null);
            onClose();
          }}
        >
          Reset
        </button>
        <button
          type="button"
          className="br-btn br-btn-primary br-btn-xs"
          onClick={() => {
            if (selected.size === uniqueValues.length) {
              onApply(col, null);
            } else {
              onApply(col, selected);
            }
            onClose();
          }}
        >
          Apply
        </button>
      </div>
    </div>
  );
}
