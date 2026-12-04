import { AlertTriangle, ShieldAlert, ShieldCheck, Users } from 'lucide-react';
import { Modal } from '@/components';
import type { HumorDial } from '@/core';
import type { ReplyAllRisk } from '../helpers';

export interface SafeguardModalProps {
  open: boolean;
  risk: ReplyAllRisk;
  senderEmail: string;
  senderName?: string;
  allRecipients: string[];
  humor: HumorDial;
  onCancel: () => void;
  onReplySenderOnly: () => void;
  onSendAnyway: () => void;
}

export function SafeguardModal({
  open,
  risk,
  senderEmail,
  senderName,
  allRecipients,
  humor,
  onCancel,
  onReplySenderOnly,
  onSendAnyway,
}: SafeguardModalProps) {
  const title =
    humor === 'full'
      ? 'Are You SURE You Want to Reply All?'
      : 'Confirm Group Reply';

  const subtitle =
    humor === 'full'
      ? 'ReplyAll Safeguard intercepted a high-blast-radius message.'
      : `This message will be delivered to approximately ${risk.estimatedRecipients.toLocaleString()} recipients.`;

  const riskBarColor =
    risk.level === 'critical' || risk.level === 'high'
      ? 'var(--danger)'
      : 'var(--warning)';

  return (
    <Modal
      open={open}
      onClose={onCancel}
      title={title}
      subtitle={subtitle}
      size="md"
      footer={
        <>
          <button type="button" className="br-btn br-btn-ghost" onClick={onCancel}>
            Cancel
          </button>
          <button
            type="button"
            className="br-btn br-btn-danger"
            onClick={onSendAnyway}
          >
            {humor === 'full' ? 'Send Anyway (Bold)' : 'Send to All'}
          </button>
          {senderEmail && (
            <button
              type="button"
              className="br-btn br-btn-primary"
              onClick={onReplySenderOnly}
            >
              <ShieldCheck size={15} />
              {humor === 'full' ? 'Reply Only to Sender (Wise)' : 'Reply Only to Sender'}
            </button>
          )}
        </>
      }
    >
      <div className="ra-safeguard-gauge">
        <div className="ra-safeguard-stat-row">
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600, fontSize: 13 }}>
              <ShieldAlert size={16} style={{ color: riskBarColor }} />
              <span>{humor === 'full' ? 'Estimated HR Meeting Probability' : 'Distribution Blast Radius'}</span>
            </div>
            <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginTop: 3 }}>
              {risk.headline}
            </div>
          </div>
          <div className="ra-safeguard-pct">{risk.hrRiskPercent}%</div>
        </div>

        <div className="ra-meter-track">
          <div
            className="ra-meter-fill"
            style={{
              width: `${Math.max(8, risk.hrRiskPercent)}%`,
              background: riskBarColor,
            }}
          />
        </div>

        <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
          {risk.subline}
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
          <Users size={13} />
          <span>
            Recipients in Blast Radius (~{risk.estimatedRecipients.toLocaleString()} total)
          </span>
        </div>

        <div className="ra-safeguard-chips">
          {risk.matchedLists.map((list) => (
            <span key={list.address} className="ra-tag ra-tag-blast">
              <AlertTriangle size={11} />
              {list.address} · ~{list.estimatedHeadcount.toLocaleString()}
            </span>
          ))}
          {allRecipients
            .filter((addr) => !risk.matchedLists.some((l) => l.address === addr.toLowerCase()))
            .slice(0, 10)
            .map((addr) => (
              <span key={addr} className="br-pill">
                {addr}
              </span>
            ))}
          {allRecipients.length > 10 && (
            <span className="br-pill">+{allRecipients.length - 10} more</span>
          )}
        </div>

        {senderEmail && (
          <div
            style={{
              marginTop: 4,
              padding: '9px 12px',
              borderRadius: 'var(--radius-sm)',
              background: 'var(--success-soft)',
              color: 'var(--text-primary)',
              fontSize: 12.5,
            }}
          >
            <strong>Recommended:</strong> Reply privately to{' '}
            <strong>{senderName || senderEmail}</strong> ({senderEmail}) instead.
          </div>
        )}
      </div>
    </Modal>
  );
}
