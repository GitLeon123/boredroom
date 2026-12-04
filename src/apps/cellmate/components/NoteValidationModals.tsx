import { Modal } from '@/components';
import type { CellNoteEditorState, ValidationEditorState } from '../types';

export interface NoteModalProps {
  state: CellNoteEditorState | null;
  onChange: (note: string) => void;
  onSave: () => void;
  onDelete: () => void;
  onClose: () => void;
}

export function CellNoteModal({ state, onChange, onSave, onDelete, onClose }: NoteModalProps) {
  return (
    <Modal
      open={Boolean(state)}
      onClose={onClose}
      title={state ? `Cell Note · ${state.ref}` : 'Cell Note'}
      subtitle="Attach context, assumptions, or audit notes directly to this cell."
      size="sm"
      footer={
        <>
          {state?.note && (
            <button type="button" className="br-btn br-btn-danger br-btn-sm" onClick={onDelete}>
              Remove Note
            </button>
          )}
          <button type="button" className="br-btn br-btn-subtle br-btn-sm" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="br-btn br-btn-primary br-btn-sm" onClick={onSave}>
            Save Note
          </button>
        </>
      }
    >
      <textarea
        className="br-textarea"
        rows={4}
        autoFocus
        placeholder="e.g. Approved in Q4 budget sync — includes oat milk reserve."
        value={state?.note ?? ''}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
            e.preventDefault();
            onSave();
          }
        }}
      />
    </Modal>
  );
}

export interface ValidationModalProps {
  state: ValidationEditorState | null;
  onChange: (patch: Partial<ValidationEditorState>) => void;
  onSave: () => void;
  onClose: () => void;
}

export function DataValidationModal({
  state,
  onChange,
  onSave,
  onClose,
}: ValidationModalProps) {
  return (
    <Modal
      open={Boolean(state)}
      onClose={onClose}
      title={state ? `Data Validation · ${state.range}` : 'Data Validation'}
      subtitle="Add dropdown chips, interactive checkboxes, or numeric bounds to selected cells."
      size="sm"
      footer={
        <>
          <button type="button" className="br-btn br-btn-subtle br-btn-sm" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="br-btn br-btn-primary br-btn-sm" onClick={onSave}>
            Apply Validation
          </button>
        </>
      }
    >
      {state && (
        <div className="cm-form-stack">
          <div className="cm-field-row">
            <label className="cm-field-label">Validation Type</label>
            <select
              className="br-select"
              value={state.kind}
              onChange={(e) =>
                onChange({ kind: e.target.value as ValidationEditorState['kind'] })
              }
            >
              <option value="none">None (Remove validation)</option>
              <option value="list">Dropdown Chip List</option>
              <option value="checkbox">Interactive Checkbox (TRUE / FALSE)</option>
              <option value="number">Number Range (Min / Max)</option>
            </select>
          </div>

          {state.kind === 'list' && (
            <div className="cm-field-row">
              <label className="cm-field-label">Dropdown Options (comma-separated)</label>
              <input
                type="text"
                className="br-input br-input-sm"
                placeholder="On Track, Over Budget, Needs Coffee"
                value={state.optionsText}
                onChange={(e) => onChange({ optionsText: e.target.value })}
              />
            </div>
          )}

          {state.kind === 'number' && (
            <div className="cm-two-col">
              <div>
                <label className="cm-field-label">Minimum</label>
                <input
                  type="number"
                  className="br-input br-input-sm"
                  placeholder="Optional"
                  value={state.min}
                  onChange={(e) => onChange({ min: e.target.value })}
                />
              </div>
              <div>
                <label className="cm-field-label">Maximum</label>
                <input
                  type="number"
                  className="br-input br-input-sm"
                  placeholder="Optional"
                  value={state.max}
                  onChange={(e) => onChange({ max: e.target.value })}
                />
              </div>
            </div>
          )}

          {state.kind === 'checkbox' && (
            <div className="cm-drawer-empty" style={{ textAlign: 'left', padding: '10px 12px' }}>
              Cells will display interactive checkboxes storing <code>TRUE</code> or <code>FALSE</code> (usable in <code>=COUNTIF(A2:A10, TRUE)</code>!).
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
