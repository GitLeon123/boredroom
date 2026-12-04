import { useMemo, useState } from 'react';
import { Copy, LayoutTemplate, Plus, Search, Trash2 } from 'lucide-react';
import type { RedTapeForm } from '@/core';

export interface FormSidebarProps {
  forms: readonly RedTapeForm[];
  activeFormId: string;
  onSelectForm: (formId: string) => void;
  onNewForm: () => void;
  onOpenTemplates: () => void;
  onDuplicateForm: (formId: string) => void;
  onDeleteForm: (formId: string) => void;
}

export function FormSidebar({
  forms,
  activeFormId,
  onSelectForm,
  onNewForm,
  onOpenTemplates,
  onDuplicateForm,
  onDeleteForm,
}: FormSidebarProps) {
  const [filter, setFilter] = useState('');

  const filtered = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return forms;
    return forms.filter(
      (f) =>
        (f.title || 'Untitled form').toLowerCase().includes(q) ||
        f.description.toLowerCase().includes(q),
    );
  }, [filter, forms]);

  return (
    <aside className="rt-sidebar" aria-label="Forms list">
      <div className="rt-sidebar-header">
        <span className="rt-sidebar-title">Forms</span>
        <div className="rt-sidebar-header-actions">
          <button
            type="button"
            className="br-icon-btn br-icon-btn-sm"
            title="Template Gallery"
            aria-label="Open Template Gallery"
            onClick={onOpenTemplates}
          >
            <LayoutTemplate size={14} />
          </button>
          <button
            type="button"
            className="br-icon-btn br-icon-btn-sm"
            title="New Blank Form"
            aria-label="New Blank Form"
            onClick={onNewForm}
          >
            <Plus size={15} />
          </button>
        </div>
      </div>

      {forms.length > 4 && (
        <div className="rt-sidebar-search">
          <Search size={13} className="rt-sidebar-search-icon" />
          <input
            type="text"
            className="br-input br-input-sm rt-sidebar-search-input"
            placeholder="Filter forms…"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            aria-label="Filter forms"
          />
        </div>
      )}

      <div className="rt-sidebar-list" role="listbox" aria-label="Workspace forms">
        {filtered.map((form) => {
          const isActive = form.id === activeFormId;
          const questionCount = form.questions.filter((q) => q.kind !== 'section_break').length;
          const responseCount = form.submissions.length;
          const canDelete = forms.length > 1;

          return (
            <div
              key={form.id}
              className="rt-sidebar-item"
              data-active={isActive}
              role="option"
              aria-selected={isActive}
              tabIndex={0}
              onClick={() => onSelectForm(form.id)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelectForm(form.id);
                }
              }}
            >
              <span
                className="rt-sidebar-dot"
                style={{ backgroundColor: form.accentColor || '#BE185D' }}
                aria-hidden="true"
              />
              <div className="rt-sidebar-item-body">
                <div className="rt-sidebar-item-top">
                  <span className="rt-sidebar-item-title">{form.title.trim() || 'Untitled form'}</span>
                  <span className="rt-micro-badge" data-live={form.published}>
                    {form.published ? 'Live' : 'Draft'}
                  </span>
                </div>
                <div className="rt-sidebar-item-meta br-tabular">
                  {questionCount} Q · {responseCount} resp
                </div>
              </div>

              <div className="rt-sidebar-item-actions" onClick={(e) => e.stopPropagation()}>
                <button
                  type="button"
                  className="br-icon-btn br-icon-btn-sm"
                  title="Duplicate form"
                  aria-label={`Duplicate ${form.title || 'form'}`}
                  onClick={() => onDuplicateForm(form.id)}
                >
                  <Copy size={13} />
                </button>
                <button
                  type="button"
                  className="br-icon-btn br-icon-btn-sm rt-icon-danger"
                  disabled={!canDelete}
                  title={canDelete ? 'Delete form' : 'At least one form is required'}
                  aria-label={`Delete ${form.title || 'form'}`}
                  onClick={() => {
                    if (canDelete) onDeleteForm(form.id);
                  }}
                >
                  <Trash2 size={13} />
                </button>
              </div>
            </div>
          );
        })}

        {filtered.length === 0 && (
          <div className="rt-sidebar-empty">No matching forms.</div>
        )}
      </div>

      <div className="rt-sidebar-footer">
        <button type="button" className="br-btn br-btn-sm br-btn-subtle rt-full-btn" onClick={onOpenTemplates}>
          <LayoutTemplate size={13} /> Browse Templates
        </button>
      </div>
    </aside>
  );
}
