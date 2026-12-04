import React, { useEffect, useMemo, useRef, useState } from 'react';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { Placeholder } from '@tiptap/extensions';
import {
  AlertTriangle,
  Bold,
  Code,
  ExternalLink,
  FileText,
  Flame,
  Italic,
  Link2,
  List,
  ListOrdered,
  Paperclip,
  Quote,
  Send,
  ShieldAlert,
  Sparkles,
  Strikethrough,
  Underline,
  Upload,
  X,
} from 'lucide-react';
import { HoardFilePickerModal, Modal, Popover } from '@/components';
import {
  formatBytes,
  inferAppFromFilename,
  inferMimeFromFilename,
  type EmailAttachment,
  type FileMeta,
  type HumorDial,
} from '@/core';
import { useWorkspace } from '@/storage';
import {
  assessRecipientsRisk,
  detectPassiveAggressiveTone,
  htmlToPlainText,
  plainTextToHtml,
  type ContactSuggestion,
} from '../helpers';

export interface ComposeDraft {
  mode: 'new' | 'reply' | 'replyAll' | 'forward' | 'draft';
  threadId?: string;
  originalSenderEmail?: string;
  originalSenderName?: string;
  safeguardConfirmed?: boolean;
  to: string[];
  cc: string[];
  bcc: string[];
  subject: string;
  bodyHtml: string;
  bodyText: string;
  attachments: EmailAttachment[];
  simulateAutoReply: boolean;
}

export interface ComposeModalProps {
  open: boolean;
  draft: ComposeDraft | null;
  contacts: ContactSuggestion[];
  snippets: { id: string; title: string; body: string }[];
  signature: string;
  humor: HumorDial;
  onClose: () => void;
  onSaveDraft: (draft: ComposeDraft) => void;
  onAttemptSend: (draft: ComposeDraft) => void;
}

interface ChipInputProps {
  label: string;
  values: string[];
  onChange: (next: string[]) => void;
  contacts: ContactSuggestion[];
  placeholder?: string;
  extraRight?: React.ReactNode;
}

function RecipientChipInput({
  label,
  values,
  onChange,
  contacts,
  placeholder,
  extraRight,
}: ChipInputProps) {
  const [inputVal, setInputVal] = useState('');
  const [focused, setFocused] = useState(false);

  const commitToken = (raw: string) => {
    const tokens = raw
      .split(/[,;\s]+/)
      .map((t) => t.trim())
      .filter(Boolean);
    if (tokens.length === 0) return;
    const existingLower = new Set(values.map((v) => v.toLowerCase()));
    const next = [...values];
    for (const tok of tokens) {
      if (!existingLower.has(tok.toLowerCase())) {
        next.push(tok);
        existingLower.add(tok.toLowerCase());
      }
    }
    onChange(next);
    setInputVal('');
  };

  const suggestions = useMemo(() => {
    const q = inputVal.trim().toLowerCase();
    const existingLower = new Set(values.map((v) => v.toLowerCase()));
    return contacts
      .filter((c) => !existingLower.has(c.email.toLowerCase()))
      .filter((c) => {
        if (!q) return false;
        return c.name.toLowerCase().includes(q) || c.email.toLowerCase().includes(q);
      })
      .slice(0, 6);
  }, [contacts, inputVal, values]);

  return (
    <div className="ra-chip-row">
      <span className="ra-chip-label">{label}</span>
      <div className="ra-chip-wrap">
        {values.map((addr) => {
          const singleRisk = assessRecipientsRisk([addr]);
          const isRisky = singleRisk.matchedLists.length > 0;
          return (
            <span
              key={addr}
              className="ra-recipient-chip"
              data-risk={isRisky ? 'high' : 'normal'}
            >
              <span>{addr}</span>
              <button
                type="button"
                className="ra-label-chip-remove"
                onClick={() => onChange(values.filter((v) => v !== addr))}
                aria-label={`Remove ${addr}`}
              >
                <X size={11} />
              </button>
            </span>
          );
        })}
        <input
          type="text"
          className="ra-chip-input"
          value={inputVal}
          placeholder={values.length === 0 ? placeholder : ''}
          onFocus={() => setFocused(true)}
          onBlur={() => {
            setTimeout(() => setFocused(false), 140);
            if (inputVal.trim()) commitToken(inputVal);
          }}
          onChange={(e) => {
            const val = e.target.value;
            if (val.endsWith(',') || val.endsWith(';')) {
              commitToken(val.slice(0, -1));
            } else {
              setInputVal(val);
            }
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === 'Tab') {
              if (inputVal.trim()) {
                e.preventDefault();
                commitToken(inputVal);
              }
            } else if (e.key === 'Backspace' && !inputVal && values.length > 0) {
              onChange(values.slice(0, -1));
            }
          }}
        />
      </div>
      {extraRight}
      {focused && suggestions.length > 0 && (
        <div className="ra-autocomplete-menu">
          {suggestions.map((c) => (
            <button
              key={c.email}
              type="button"
              className="ra-autocomplete-item"
              onMouseDown={(e) => {
                e.preventDefault();
                commitToken(c.email);
              }}
            >
              <div>
                <div style={{ fontWeight: 500, color: 'var(--text-primary)' }}>{c.name}</div>
                <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{c.email}</div>
              </div>
              {c.badge && (
                <span className="ra-tag ra-tag-blast" style={{ fontSize: 10 }}>
                  {c.badge}
                </span>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function ComposeModal({
  open,
  draft,
  contacts,
  snippets,
  signature,
  humor,
  onClose,
  onSaveDraft,
  onAttemptSend,
}: ComposeModalProps) {
  const { drive, refreshIndex, showToast } = useWorkspace();

  const [to, setTo] = useState<string[]>([]);
  const [cc, setCc] = useState<string[]>([]);
  const [bcc, setBcc] = useState<string[]>([]);
  const [showCc, setShowCc] = useState(false);
  const [showBcc, setShowBcc] = useState(false);
  const [subject, setSubject] = useState('');
  const [attachments, setAttachments] = useState<EmailAttachment[]>([]);
  const [simulateAutoReply, setSimulateAutoReply] = useState(true);
  const [includeSignature, setIncludeSignature] = useState(true);
  const [bodyHtml, setBodyHtml] = useState('');
  const [bodyText, setBodyText] = useState('');
  const [hoardPickerOpen, setHoardPickerOpen] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        link: {
          openOnClick: false,
        },
      }),
      Placeholder.configure({
        placeholder:
          humor === 'full'
            ? 'Write calmly. Press ⌘Enter to send — or rethink replying all…'
            : 'Write your message… (⌘Enter to send)',
      }),
    ],
    content: '',
    onUpdate: ({ editor: ed }) => {
      const html = ed.getHTML();
      setBodyHtml(html);
      setBodyText(ed.getText({ blockSeparator: '\n' }));
    },
  });

  // Sync draft state whenever Compose opens with a new draft object
  useEffect(() => {
    if (!open || !draft) return;
    setTo(draft.to);
    setCc(draft.cc);
    setBcc(draft.bcc);
    setShowCc(draft.cc.length > 0);
    setShowBcc(draft.bcc.length > 0);
    setSubject(draft.subject);
    setAttachments(draft.attachments);
    setSimulateAutoReply(draft.simulateAutoReply);

    const initialHtml = draft.bodyHtml || (draft.bodyText ? plainTextToHtml(draft.bodyText) : '');
    setBodyHtml(initialHtml);
    setBodyText(draft.bodyText || htmlToPlainText(initialHtml));
    if (editor) {
      editor.commands.setContent(initialHtml || '<p></p>');
    }
  }, [open, draft, editor]);

  const allRecipients = useMemo(() => [...to, ...cc, ...bcc], [to, cc, bcc]);
  const risk = useMemo(() => assessRecipientsRisk(allRecipients, humor), [allRecipients, humor]);
  const tone = useMemo(() => detectPassiveAggressiveTone(bodyText), [bodyText]);

  const buildCurrentDraft = (): ComposeDraft => {
    const sigClean = signature.trim();
    const shouldAppendSig =
      includeSignature && sigClean.length > 0 && !bodyText.includes(sigClean);

    const finalText = shouldAppendSig
      ? `${bodyText.trimEnd()}\n\n${sigClean}`
      : bodyText;
    const finalHtml = shouldAppendSig
      ? `${bodyHtml}<p>${sigClean.replace(/\n/g, '<br />')}</p>`
      : bodyHtml;

    return {
      mode: draft?.mode ?? 'new',
      threadId: draft?.threadId,
      originalSenderEmail: draft?.originalSenderEmail,
      originalSenderName: draft?.originalSenderName,
      safeguardConfirmed: draft?.safeguardConfirmed,
      to,
      cc,
      bcc,
      subject: subject.trim() || '(No Subject)',
      bodyHtml: finalHtml,
      bodyText: finalText,
      attachments,
      simulateAutoReply,
    };
  };

  const sendActionRef = useRef<() => void>(() => {});
  sendActionRef.current = () => {
    if (to.length === 0 && cc.length === 0 && bcc.length === 0) {
      showToast('Add at least one recipient before sending', { level: 'warning' });
      return;
    }
    onAttemptSend(buildCurrentDraft());
  };

  // Cmd/Ctrl + Enter to send
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
        e.preventDefault();
        sendActionRef.current();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);

  const handleAttachHoardFile = (file: FileMeta) => {
    if (attachments.some((a) => a.fileId === file.id)) return;
    setAttachments((prev) => [
      ...prev,
      {
        name: file.name,
        sizeBytes: file.sizeBytes,
        mimeType: file.mimeType,
        fileId: file.id,
      },
    ]);
  };

  const handleLocalFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    for (const file of Array.from(fileList)) {
      const mime = file.type || inferMimeFromFilename(file.name);
      const inferred = mime === 'application/pdf' ? 'squint' : inferAppFromFilename(file.name, mime);
      const bytes = new Uint8Array(await file.arrayBuffer());
      const meta = await drive.createBlobFile(
        inferred === 'squint' ? 'squint' : 'hoard',
        file.name,
        bytes,
        mime,
        { folderPath: mime === 'application/pdf' ? '/PDFs' : '/Uploads' },
      );
      setAttachments((prev) => [
        ...prev,
        {
          name: meta.name,
          sizeBytes: meta.sizeBytes,
          mimeType: meta.mimeType,
          fileId: meta.id,
        },
      ]);
    }
    await refreshIndex();
    showToast(`Attached ${fileList.length} file(s) via Hoard`, { level: 'success' });
  };

  const insertSnippet = (snippetBody: string) => {
    if (!editor) return;
    editor.chain().focus().insertContent(plainTextToHtml(snippetBody)).run();
  };

  const softenPhrase = (phrase: string, softener: string) => {
    if (!editor) return;
    const html = editor.getHTML();
    const re = new RegExp(phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
    const updated = html.replace(re, softener);
    editor.commands.setContent(updated);
    setBodyHtml(updated);
    setBodyText(editor.getText({ blockSeparator: '\n' }));
    showToast(`Softened "${phrase}" → "${softener}"`, {
      level: 'success',
      quip: 'Passive-aggressive voltage lowered by 64%.',
    });
  };

  const handleSetLink = () => {
    if (!editor) return;
    const previousUrl = editor.getAttributes('link').href as string | undefined;
    const url = window.prompt('Enter link URL:', previousUrl || 'https://');
    if (url === null) return;
    if (url.trim() === '') {
      editor.chain().focus().extendMarkRange('link').unsetLink().run();
      return;
    }
    editor.chain().focus().extendMarkRange('link').setLink({ href: url.trim() }).run();
  };

  const mailtoHref = useMemo(() => {
    const params = new URLSearchParams();
    if (cc.length > 0) params.set('cc', cc.join(','));
    if (bcc.length > 0) params.set('bcc', bcc.join(','));
    if (subject.trim()) params.set('subject', subject.trim());
    if (bodyText.trim()) params.set('body', bodyText.trim());
    const qs = params.toString();
    return `mailto:${encodeURIComponent(to.join(','))}${qs ? `?${qs}` : ''}`;
  }, [bcc, bodyText, cc, subject, to]);

  const meterColor =
    risk.level === 'critical' || risk.level === 'high'
      ? 'var(--danger)'
      : risk.level === 'caution'
        ? 'var(--warning)'
        : 'var(--success)';

  const modalTitle =
    draft?.mode === 'replyAll'
      ? 'Reply All'
      : draft?.mode === 'reply'
        ? 'Reply'
        : draft?.mode === 'forward'
          ? 'Forward'
          : draft?.mode === 'draft'
            ? 'Edit Draft'
            : 'New Message';

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        title={modalTitle}
        subtitle={
          humor === 'full'
            ? 'Rich Compose Studio · Live blast-radius telemetry active'
            : 'Rich text composer · Press ⌘Enter to send'
        }
        size="lg"
        className="ra-compose-modal"
        footer={
          <>
            <a
              href={mailtoHref}
              className="br-btn br-btn-ghost br-btn-sm"
              style={{ marginRight: 'auto', textDecoration: 'none' }}
              title="Open draft in your OS mail client"
            >
              <ExternalLink size={13} /> Native Mail
            </a>
            <button
              type="button"
              className="br-btn br-btn-subtle br-btn-sm"
              onClick={() => onSaveDraft(buildCurrentDraft())}
            >
              Save Draft
            </button>
            <button
              type="button"
              className="br-btn br-btn-primary br-btn-sm ra-compose-primary"
              onClick={() => {
                if (to.length === 0 && cc.length === 0 && bcc.length === 0) {
                  showToast('Add at least one recipient before sending', { level: 'warning' });
                  return;
                }
                onAttemptSend(buildCurrentDraft());
              }}
            >
              <Send size={13} /> Send
              <span className="br-kbd" style={{ background: 'rgba(255,255,255,0.18)', color: '#fff', border: 'none', marginLeft: 2 }}>
                ⌘↵
              </span>
            </button>
          </>
        }
      >
        <div className="ra-compose-fields">
          <RecipientChipInput
            label="To"
            values={to}
            onChange={setTo}
            contacts={contacts}
            placeholder="Add recipients (type name, email, or everyone@)…"
            extraRight={
              <div style={{ display: 'flex', gap: 4, paddingTop: 2 }}>
                {!showCc && (
                  <button
                    type="button"
                    className="br-btn br-btn-ghost br-btn-xs"
                    onClick={() => setShowCc(true)}
                  >
                    Cc
                  </button>
                )}
                {!showBcc && (
                  <button
                    type="button"
                    className="br-btn br-btn-ghost br-btn-xs"
                    onClick={() => setShowBcc(true)}
                  >
                    Bcc
                  </button>
                )}
              </div>
            }
          />

          {showCc && (
            <RecipientChipInput
              label="Cc"
              values={cc}
              onChange={setCc}
              contacts={contacts}
              placeholder="Add CC recipients…"
            />
          )}

          {showBcc && (
            <RecipientChipInput
              label="Bcc"
              values={bcc}
              onChange={setBcc}
              contacts={contacts}
              placeholder="Add BCC recipients…"
            />
          )}

          <input
            type="text"
            className="br-input"
            placeholder="Subject"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
          />
        </div>

        {/* Live Reply-All Danger Meter */}
        {allRecipients.length > 0 && (
          <div className="ra-danger-meter" data-level={risk.level}>
            <div className="ra-danger-meter-top">
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                {risk.level === 'critical' || risk.level === 'high' ? (
                  <ShieldAlert size={14} style={{ color: meterColor }} />
                ) : (
                  <AlertTriangle size={14} style={{ color: meterColor }} />
                )}
                <span>{risk.headline}</span>
              </span>
              <span className="br-tabular" style={{ color: meterColor }}>
                {humor === 'full' ? `HR Risk ${risk.hrRiskPercent}%` : `${risk.estimatedRecipients.toLocaleString()} recipients`}
              </span>
            </div>
            <div className="ra-meter-track">
              <div
                className="ra-meter-fill"
                style={{
                  width: `${Math.max(5, risk.hrRiskPercent)}%`,
                  background: meterColor,
                }}
              />
            </div>
          </div>
        )}

        {/* Passive-Aggressive Tone Detector */}
        {tone.flags.length > 0 && (
          <div className="ra-tone-alert">
            <div style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
              <Flame size={14} style={{ color: '#e11d48', flexShrink: 0 }} />
              <span>
                <strong>
                  {humor === 'full' ? `Tone Spice: ${tone.label}` : 'Tone Suggestion'}:
                </strong>{' '}
                Detected <em>"{tone.flags[0].phrase}"</em>
                {humor === 'full' ? ` — ${tone.flags[0].quip}` : '.'}
              </span>
            </div>
            <button
              type="button"
              className="br-btn br-btn-xs"
              onClick={() => softenPhrase(tone.flags[0].phrase, tone.flags[0].softener)}
            >
              Use "{tone.flags[0].softener}"
            </button>
          </div>
        )}

        {/* TipTap Compact Rich Editor + Drop Zone */}
        <div
          className="ra-editor-shell"
          data-dragover={dragOver}
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            void handleLocalFiles(e.dataTransfer.files);
          }}
        >
          <div className="ra-editor-toolbar">
            <div className="ra-editor-tools-group">
              <button
                type="button"
                className="br-icon-btn br-icon-btn-sm"
                data-active={editor?.isActive('bold')}
                onClick={() => editor?.chain().focus().toggleBold().run()}
                title="Bold"
              >
                <Bold size={13} />
              </button>
              <button
                type="button"
                className="br-icon-btn br-icon-btn-sm"
                data-active={editor?.isActive('italic')}
                onClick={() => editor?.chain().focus().toggleItalic().run()}
                title="Italic"
              >
                <Italic size={13} />
              </button>
              <button
                type="button"
                className="br-icon-btn br-icon-btn-sm"
                data-active={editor?.isActive('underline')}
                onClick={() => editor?.chain().focus().toggleUnderline().run()}
                title="Underline"
              >
                <Underline size={13} />
              </button>
              <button
                type="button"
                className="br-icon-btn br-icon-btn-sm"
                data-active={editor?.isActive('strike')}
                onClick={() => editor?.chain().focus().toggleStrike().run()}
                title="Strikethrough"
              >
                <Strikethrough size={13} />
              </button>
              <span className="br-tool-sep" />
              <button
                type="button"
                className="br-icon-btn br-icon-btn-sm"
                data-active={editor?.isActive('bulletList')}
                onClick={() => editor?.chain().focus().toggleBulletList().run()}
                title="Bulleted list"
              >
                <List size={13} />
              </button>
              <button
                type="button"
                className="br-icon-btn br-icon-btn-sm"
                data-active={editor?.isActive('orderedList')}
                onClick={() => editor?.chain().focus().toggleOrderedList().run()}
                title="Numbered list"
              >
                <ListOrdered size={13} />
              </button>
              <button
                type="button"
                className="br-icon-btn br-icon-btn-sm"
                data-active={editor?.isActive('blockquote')}
                onClick={() => editor?.chain().focus().toggleBlockquote().run()}
                title="Quote"
              >
                <Quote size={13} />
              </button>
              <button
                type="button"
                className="br-icon-btn br-icon-btn-sm"
                data-active={editor?.isActive('code')}
                onClick={() => editor?.chain().focus().toggleCode().run()}
                title="Inline code"
              >
                <Code size={13} />
              </button>
              <button
                type="button"
                className="br-icon-btn br-icon-btn-sm"
                data-active={editor?.isActive('link')}
                onClick={handleSetLink}
                title="Insert link"
              >
                <Link2 size={13} />
              </button>
            </div>

            <div className="ra-editor-tools-group">
              <Popover
                align="right"
                width={260}
                trigger={
                  <button type="button" className="br-btn br-btn-ghost br-btn-xs">
                    <Sparkles size={12} /> Snippets
                  </button>
                }
              >
                {(close) => (
                  <>
                    <div className="br-menu-label">Canned Snippets</div>
                    {snippets.map((snip) => (
                      <button
                        key={snip.id}
                        type="button"
                        className="br-menu-item"
                        onClick={() => {
                          insertSnippet(snip.body);
                          close();
                        }}
                      >
                        <span className="br-menu-item-left">
                          <FileText size={13} />
                          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {snip.title}
                          </span>
                        </span>
                      </button>
                    ))}
                    <button
                      type="button"
                      className="br-menu-item"
                      onClick={() => {
                        insertSnippet(
                          'Per my last email, please see the attached update before our sync.',
                        );
                        close();
                      }}
                    >
                      <span className="br-menu-item-left">
                        <Flame size={13} /> Per My Last Email (Spicy)
                      </span>
                    </button>
                  </>
                )}
              </Popover>

              <button
                type="button"
                className="br-btn br-btn-ghost br-btn-xs"
                onClick={() => setHoardPickerOpen(true)}
                title="Attach file from Hoard"
              >
                <Paperclip size={12} /> Hoard
              </button>

              <input
                ref={fileInputRef}
                type="file"
                multiple
                style={{ display: 'none' }}
                onChange={(e) => void handleLocalFiles(e.target.files)}
              />
              <button
                type="button"
                className="br-btn br-btn-ghost br-btn-xs"
                onClick={() => fileInputRef.current?.click()}
                title="Upload local file (saves to Hoard)"
              >
                <Upload size={12} /> File
              </button>
            </div>
          </div>

          <div className="ra-tiptap-wrap">
            <EditorContent editor={editor} />
          </div>
        </div>

        <div className="ra-compose-extras">
          {attachments.length > 0 && (
            <div className="ra-attachment-grid">
              {attachments.map((att, idx) => (
                <span key={`${att.name}-${idx}`} className="ra-recipient-chip">
                  <Paperclip size={11} />
                  <span>{att.name}</span>
                  <span className="ra-attachment-size">({formatBytes(att.sizeBytes)})</span>
                  <button
                    type="button"
                    className="ra-label-chip-remove"
                    onClick={() => setAttachments((prev) => prev.filter((_, i) => i !== idx))}
                    aria-label={`Remove ${att.name}`}
                  >
                    <X size={11} />
                  </button>
                </span>
              ))}
            </div>
          )}

          <div className="ra-compose-options">
            <label className="ra-checkbox-label">
              <input
                type="checkbox"
                checked={simulateAutoReply}
                onChange={(e) => setSimulateAutoReply(e.target.checked)}
              />
              <span>
                {humor === 'full' ? 'Simulate witty auto-reply' : 'Simulate sample reply'}
              </span>
            </label>

            <label className="ra-checkbox-label">
              <input
                type="checkbox"
                checked={includeSignature}
                onChange={(e) => setIncludeSignature(e.target.checked)}
              />
              <span>Include signature ({signature.replace(/\n/g, ' · ')})</span>
            </label>
          </div>
        </div>
      </Modal>

      <HoardFilePickerModal
        open={hoardPickerOpen}
        onClose={() => setHoardPickerOpen(false)}
        onSelect={handleAttachHoardFile}
        title="Attach File from Hoard"
      />
    </>
  );
}
