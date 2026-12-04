import React, { useEffect } from 'react';
import { X } from 'lucide-react';

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  size?: 'sm' | 'md' | 'lg';
  footer?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  size = 'md',
  footer,
  children,
  className = '',
}: ModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="br-modal-backdrop"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`br-modal ${className}`.trim()}
        data-size={size}
        role="dialog"
        aria-modal="true"
        aria-label={title ?? 'Dialog'}
      >
        {title && (
          <div className="br-modal-header">
            <div>
              <h2 className="br-modal-title">{title}</h2>
              {subtitle && <p className="br-modal-subtitle">{subtitle}</p>}
            </div>
            <button
              type="button"
              className="br-icon-btn"
              onClick={onClose}
              aria-label="Close dialog"
            >
              <X size={16} />
            </button>
          </div>
        )}
        <div className="br-modal-body">{children}</div>
        {footer && <div className="br-modal-footer">{footer}</div>}
      </div>
    </div>
  );
}
