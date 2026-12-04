import React from 'react';
import { ArrowRight, MessageSquareText, ScrollText, Sparkles } from 'lucide-react';
import { Modal } from '@/components';
import { REDTAPE_TEMPLATES, type RedTapeTemplate } from '../templates';

export interface TemplateGalleryModalProps {
  open: boolean;
  onClose: () => void;
  onUseTemplate: (template: RedTapeTemplate) => void;
  onLoadSampleSurvey: () => void;
}

export function TemplateGalleryModal({
  open,
  onClose,
  onUseTemplate,
  onLoadSampleSurvey,
}: TemplateGalleryModalProps) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="RedTape Template Gallery"
      subtitle="Start from a curated questionnaire with conditional logic, scales, and multi-page sections."
      size="lg"
      footer={
        <>
          <button
            type="button"
            className="br-btn br-btn-subtle"
            style={{ marginRight: 'auto' }}
            onClick={() => {
              onLoadSampleSurvey();
              onClose();
            }}
          >
            <Sparkles size={14} /> Load Sample Survey (+4 Responses)
          </button>
          <button type="button" className="br-btn br-btn-ghost" onClick={onClose}>
            Close
          </button>
        </>
      }
    >
      <div className="rt-tpl-grid">
        {REDTAPE_TEMPLATES.map((tpl) => (
          <div
            key={tpl.id}
            className="rt-tpl-card"
            style={{ '--tpl-accent': tpl.accentColor } as React.CSSProperties}
          >
            <div className="rt-tpl-stripe" />
            <div className="rt-tpl-card-body">
              <div className="rt-tpl-meta-row">
                <span className="rt-tpl-category">{tpl.category}</span>
                <span className="rt-tpl-mode">
                  {tpl.presentationMode === 'conversational' ? (
                    <>
                      <MessageSquareText size={11} /> Conversational
                    </>
                  ) : (
                    <>
                      <ScrollText size={11} /> Classic
                    </>
                  )}
                </span>
              </div>
              <h3 className="rt-tpl-title">{tpl.name}</h3>
              <p className="rt-tpl-desc">{tpl.tagline}</p>
              <div className="rt-tpl-card-footer">
                <span className="rt-tpl-qcount br-tabular">{tpl.questionCount} fields</span>
                <button
                  type="button"
                  className="br-btn br-btn-sm br-btn-primary"
                  style={{ background: tpl.accentColor }}
                  onClick={() => {
                    onUseTemplate(tpl);
                    onClose();
                  }}
                >
                  Use Template <ArrowRight size={13} />
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>
    </Modal>
  );
}
