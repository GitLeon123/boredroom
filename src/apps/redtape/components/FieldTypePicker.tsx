import {
  AlignLeft,
  Calendar,
  CheckSquare,
  ChevronDownSquare,
  CircleDot,
  Gauge,
  Grid3x3,
  Hash,
  Link2,
  Mail,
  PenTool,
  SeparatorHorizontal,
  Star,
  ToggleLeft,
  Type,
  Upload,
} from 'lucide-react';
import type { FormQuestionKind } from '@/core';
import { FIELD_CATALOG, FIELD_CATEGORIES, getFieldMeta } from '../utils';

export function FieldKindIcon({ kind, size = 14 }: { kind: FormQuestionKind; size?: number }) {
  switch (kind) {
    case 'short_text':
      return <Type size={size} />;
    case 'long_text':
      return <AlignLeft size={size} />;
    case 'single_choice':
      return <CircleDot size={size} />;
    case 'multi_choice':
      return <CheckSquare size={size} />;
    case 'dropdown':
      return <ChevronDownSquare size={size} />;
    case 'rating':
      return <Star size={size} />;
    case 'nps':
      return <Gauge size={size} />;
    case 'yes_no':
      return <ToggleLeft size={size} />;
    case 'date':
      return <Calendar size={size} />;
    case 'email':
      return <Mail size={size} />;
    case 'number':
      return <Hash size={size} />;
    case 'url':
      return <Link2 size={size} />;
    case 'file_upload':
      return <Upload size={size} />;
    case 'matrix':
      return <Grid3x3 size={size} />;
    case 'signature':
      return <PenTool size={size} />;
    case 'section_break':
      return <SeparatorHorizontal size={size} />;
  }
}

export interface FieldTypePickerMenuProps {
  selectedKind?: FormQuestionKind;
  onSelect: (kind: FormQuestionKind) => void;
}

export function FieldTypePickerMenu({ selectedKind, onSelect }: FieldTypePickerMenuProps) {
  return (
    <div className="rt-type-picker-grid">
      {FIELD_CATEGORIES.map((category) => {
        const items = FIELD_CATALOG.filter((item) => item.category === category);
        return (
          <div key={category} className="rt-type-picker-group">
            <div className="rt-type-picker-heading">{category}</div>
            <div className="rt-type-picker-list">
              {items.map((item) => {
                const active = selectedKind === item.kind;
                return (
                  <button
                    key={item.kind}
                    type="button"
                    className="rt-type-picker-item"
                    data-active={active}
                    onClick={() => onSelect(item.kind)}
                  >
                    <span className="rt-type-picker-icon">
                      <FieldKindIcon kind={item.kind} size={14} />
                    </span>
                    <span className="rt-type-picker-text">
                      <span className="rt-type-picker-label">{item.label}</span>
                      <span className="rt-type-picker-desc">{item.description}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function FieldKindBadge({ kind }: { kind: FormQuestionKind }) {
  const meta = getFieldMeta(kind);
  return (
    <span className="rt-kind-badge">
      <FieldKindIcon kind={kind} size={12} />
      <span>{meta.shortLabel}</span>
    </span>
  );
}
