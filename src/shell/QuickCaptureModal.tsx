import { useState } from 'react';
import { StickyNote } from 'lucide-react';
import { nowIso, uid, type NapkinNote, type NapkinWorkspace } from '@/core';
import { ensureActiveFileForApp, useWorkspace } from '@/storage';
import { Modal } from '@/components';

export function QuickCaptureModal() {
  const { quickCaptureOpen, setQuickCaptureOpen, drive, refreshIndex, openApp, showToast } =
    useWorkspace();
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [tag, setTag] = useState('');
  const [saving, setSaving] = useState(false);

  const reset = () => {
    setTitle('');
    setBody('');
    setTag('');
  };

  const handleSave = async (openAfter: boolean) => {
    if (!title.trim() && !body.trim()) return;
    setSaving(true);
    try {
      const file = await ensureActiveFileForApp(drive, 'napkin');
      if (!file) return;
      const existing = await drive.getDocument<NapkinWorkspace>(file.id);
      const now = nowIso();
      const cleanedTags = tag
        .split(/[,\s]+/)
        .map((t) => t.replace(/^#+/, '').trim().toLowerCase())
        .filter(Boolean);

      const newNote: NapkinNote = {
        id: uid('note'),
        title: title.trim() || 'Quick capture',
        markdown: body.trim(),
        notebook: existing?.notebooks[0] ?? 'Notes',
        tags: cleanedTags,
        pinned: false,
        tint: 'default',
        checklist: [],
        sketches: [],
        createdAt: now,
        updatedAt: now,
      };

      const nextWorkspace: NapkinWorkspace = {
        schemaVersion: 2,
        notebooks: existing?.notebooks?.length ? existing.notebooks : ['Notes'],
        notes: [newNote, ...(existing?.notes ?? [])],
        trashedNotes: existing?.trashedNotes ?? [],
        updatedAt: now,
      };

      await drive.saveDocument(file.id, nextWorkspace);
      await refreshIndex();
      reset();
      setQuickCaptureOpen(false);
      showToast(`Saved "${newNote.title}" to Napkin`, {
        level: 'success',
        quip: 'Half-baked genius safely preserved past lunch.',
      });
      if (openAfter) {
        openApp('napkin', file.id);
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={quickCaptureOpen}
      onClose={() => setQuickCaptureOpen(false)}
      title="Quick Capture"
      subtitle="Jot a thought straight into Napkin without losing your place."
      size="sm"
      footer={
        <>
          <button
            type="button"
            className="br-btn br-btn-ghost"
            onClick={() => setQuickCaptureOpen(false)}
          >
            Cancel
          </button>
          <button
            type="button"
            className="br-btn br-btn-subtle"
            disabled={saving || (!title.trim() && !body.trim())}
            onClick={() => void handleSave(false)}
          >
            Save
          </button>
          <button
            type="button"
            className="br-btn br-btn-primary"
            disabled={saving || (!title.trim() && !body.trim())}
            onClick={() => void handleSave(true)}
          >
            <StickyNote size={14} /> Save & Open
          </button>
        </>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <input
          type="text"
          className="br-input"
          placeholder="Note title…"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          autoFocus
        />
        <textarea
          className="br-textarea"
          rows={5}
          placeholder="Capture an idea, meeting snippet, or [[wikilink]]…"
          value={body}
          onChange={(e) => setBody(e.target.value)}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
              e.preventDefault();
              void handleSave(false);
            }
          }}
        />
        <input
          type="text"
          className="br-input br-input-sm"
          placeholder="Optional tags (e.g. q4, idea)"
          value={tag}
          onChange={(e) => setTag(e.target.value)}
        />
      </div>
    </Modal>
  );
}
