import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  Check,
  Copy,
  Download,
  FileJson,
  FileSpreadsheet,
  Globe,
  Hammer,
  LayoutTemplate,
  Link2,
  Mail,
  PanelLeft,
  PencilLine,
  Plus,
  Presentation,
  Share2,
  Sparkles,
  Upload,
} from 'lucide-react';
import { AppHeader, Popover, SegmentedControl } from '@/components';
import {
  copyToClipboard,
  nowIso,
  triggerDownloadText,
  type FormSubmission,
  type FormWorkspace,
  type RedTapeForm,
} from '@/core';
import {
  buildSampleFormWorkspace,
  ensureActiveFileForApp,
  useAppDocument,
  useIntentConsumer,
  useWorkspace,
} from '@/storage';
import { BuildTab } from './components/BuildTab';
import { FillTab } from './components/FillTab';
import { FormSidebar } from './components/FormSidebar';
import { ResponsesTab } from './components/ResponsesTab';
import { TemplateGalleryModal } from './components/TemplateGalleryModal';
import {
  buildCellmateWorkbookFromForm,
  buildSlideDeckFromForm,
  exportFormResponsesCsv,
  parseImportedRedTapeJson,
} from './exports';
import { buildShareUrl, decodeFormFromHashPayload, encodeFormToHashPayload } from './share';
import { simulateCrowdResponses } from './simulate';
import type { RedTapeTemplate } from './templates';
import { createBlankForm, duplicateForm } from './utils';
import './redtape.css';

type RedTapeTab = 'build' | 'fill' | 'responses';

export default function RedTapeApp() {
  const {
    drive,
    ready,
    route,
    refreshIndex,
    navigate,
    dispatchIntent,
    showToast,
  } = useWorkspace();

  const routeFileId = route.kind === 'app' && route.app === 'redtape' ? route.fileId : undefined;
  const [activeFileId, setActiveFileId] = useState<string | null>(routeFileId ?? null);

  // Resolve active RedTape file from route or ensureActiveFileForApp (never fabricate samples on blank boot)
  useEffect(() => {
    if (!ready) return;
    if (routeFileId) {
      setActiveFileId(routeFileId);
      return;
    }
    let cancelled = false;
    void ensureActiveFileForApp(drive, 'redtape').then(async (meta) => {
      if (cancelled || !meta) return;
      await refreshIndex();
      if (!cancelled) {
        setActiveFileId(meta.id);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [drive, ready, refreshIndex, routeFileId]);

  const { data: workspace, loading, setData: setWorkspace } = useAppDocument<FormWorkspace>(activeFileId);

  const [activeFormId, setActiveFormId] = useState<string>('');
  const [activeTab, setActiveTab] = useState<RedTapeTab>('build');
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(false);
  const [templateModalOpen, setTemplateModalOpen] = useState<boolean>(false);

  // Share popover state
  const [shareOpen, setShareOpen] = useState(false);
  const [sharePasteValue, setSharePasteValue] = useState('');
  const [justCopiedLink, setJustCopiedLink] = useState(false);

  // Pending #redtape= payload queued until workspace finishes booting
  const [pendingHashPayload, setPendingHashPayload] = useState<string | null>(null);
  const autoSidebarCheckedRef = useRef(false);
  const menuImportInputRef = useRef<HTMLInputElement | null>(null);

  // Keep activeFormId pointing to a valid form whenever workspace loads/changes
  useEffect(() => {
    if (!workspace || workspace.forms.length === 0) return;
    if (!autoSidebarCheckedRef.current) {
      autoSidebarCheckedRef.current = true;
      if (workspace.forms.length > 1) {
        setSidebarOpen(true);
      }
    }
    setActiveFormId((prev) => {
      if (prev && workspace.forms.some((f) => f.id === prev)) {
        return prev;
      }
      return workspace.forms[0].id;
    });
  }, [workspace]);

  // Consume intents dispatched to RedTape (#redtape= deep link & open-file)
  useIntentConsumer('redtape', (intent) => {
    if (intent.type === 'open-file' && intent.fileId) {
      setActiveFileId(intent.fileId);
      autoSidebarCheckedRef.current = false;
      return;
    }
    if (intent.type === 'load-redtape-hash' && intent.encodedPayload) {
      setPendingHashPayload(intent.encodedPayload);
    }
  });

  // Helper to import a decoded shared form into workspace and switch to Fill
  const applySharedFormPayload = useCallback(
    async (rawInput: string, cleanRouteHash = false) => {
      try {
        const decoded = await decodeFormFromHashPayload(rawInput);
        setWorkspace((prev) => {
          const exists = prev.forms.some((f) => f.id === decoded.id);
          const nextForms = exists
            ? prev.forms.map((f) =>
                f.id === decoded.id
                  ? { ...decoded, submissions: f.submissions, updatedAt: nowIso() }
                  : f,
              )
            : [decoded, ...prev.forms];
          return {
            ...prev,
            forms: nextForms,
            updatedAt: nowIso(),
          };
        });
        setActiveFormId(decoded.id);
        setActiveTab('fill');
        showToast(`Loaded shared form "${decoded.title}"`, {
          level: 'success',
          quip: 'Ready for your deeply considered opinions.',
        });
        if (cleanRouteHash && activeFileId) {
          navigate({ kind: 'app', app: 'redtape', fileId: activeFileId });
        }
        return true;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Invalid share link.';
        showToast('Could not load shared form', {
          level: 'error',
          quip: msg,
        });
        return false;
      }
    },
    [activeFileId, navigate, setWorkspace, showToast],
  );

  // Process queued #redtape= payload once workspace is mounted
  useEffect(() => {
    if (!pendingHashPayload || !workspace) return;
    const payload = pendingHashPayload;
    setPendingHashPayload(null);
    void applySharedFormPayload(payload, true);
  }, [applySharedFormPayload, pendingHashPayload, workspace]);

  const activeForm: RedTapeForm | null = useMemo(() => {
    if (!workspace || workspace.forms.length === 0) return null;
    return workspace.forms.find((f) => f.id === activeFormId) ?? workspace.forms[0];
  }, [activeFormId, workspace]);

  const updateActiveForm = useCallback(
    (updater: (prev: RedTapeForm) => RedTapeForm) => {
      if (!activeForm) return;
      const targetId = activeForm.id;
      const stamp = nowIso();
      setWorkspace((prev) => ({
        ...prev,
        updatedAt: stamp,
        forms: prev.forms.map((f) =>
          f.id === targetId ? { ...updater(f), updatedAt: stamp } : f,
        ),
      }));
    },
    [activeForm, setWorkspace],
  );

  // Form CRUD Actions
  const handleNewBlankForm = useCallback(() => {
    const fresh = createBlankForm('Untitled form');
    const stamp = nowIso();
    setWorkspace((prev) => ({
      ...prev,
      updatedAt: stamp,
      forms: [fresh, ...prev.forms],
    }));
    setActiveFormId(fresh.id);
    setActiveTab('build');
    setSidebarOpen(true);
    showToast('Created blank form', { level: 'success' });
  }, [setWorkspace, showToast]);

  const handleUseTemplate = useCallback(
    (tpl: RedTapeTemplate) => {
      const built = tpl.build();
      const stamp = nowIso();
      setWorkspace((prev) => {
        // If current workspace only has a single untouched blank form, replace it smoothly
        const onlyUntouchedBlank =
          prev.forms.length === 1 &&
          prev.forms[0].title === 'Untitled form' &&
          prev.forms[0].submissions.length === 0 &&
          prev.forms[0].questions.length === 1 &&
          !prev.forms[0].questions[0].prompt.trim();
        return {
          ...prev,
          updatedAt: stamp,
          forms: onlyUntouchedBlank ? [built] : [built, ...prev.forms],
        };
      });
      setActiveFormId(built.id);
      setActiveTab('build');
      showToast(`Created form from "${tpl.name}"`, {
        level: 'success',
        quip: 'Pre-configured with soothing rounded corners.',
      });
    },
    [setWorkspace, showToast],
  );

  const handleLoadSampleSurvey = useCallback(() => {
    const sampleWs = buildSampleFormWorkspace();
    const stamp = nowIso();
    setWorkspace((prev) => {
      const existingIds = new Set(prev.forms.map((f) => f.id));
      const onlyUntouchedBlank =
        prev.forms.length === 1 &&
        prev.forms[0].title === 'Untitled form' &&
        prev.forms[0].submissions.length === 0 &&
        prev.forms[0].questions.length === 1 &&
        !prev.forms[0].questions[0].prompt.trim();
      const base = onlyUntouchedBlank ? [] : prev.forms;
      const toAdd = sampleWs.forms.filter((f) => !existingIds.has(f.id));
      const nextForms = toAdd.length > 0 ? [...toAdd, ...base] : prev.forms;
      return {
        ...prev,
        updatedAt: stamp,
        forms: nextForms,
      };
    });
    setActiveFormId(sampleWs.forms[0].id);
    setSidebarOpen(true);
    showToast('Loaded sample surveys', {
      level: 'success',
      quip: 'Facilities is nervously awaiting the espresso vote.',
    });
  }, [setWorkspace, showToast]);

  const handleDuplicateForm = useCallback(
    (formId: string) => {
      if (!workspace) return;
      const source = workspace.forms.find((f) => f.id === formId);
      if (!source) return;
      const copy = duplicateForm(source);
      const stamp = nowIso();
      setWorkspace((prev) => {
        const idx = prev.forms.findIndex((f) => f.id === formId);
        const next = [...prev.forms];
        next.splice(idx + 1, 0, copy);
        return { ...prev, updatedAt: stamp, forms: next };
      });
      setActiveFormId(copy.id);
      showToast(`Duplicated "${source.title || 'Untitled form'}"`, { level: 'success' });
    },
    [setWorkspace, showToast, workspace],
  );

  const handleDeleteForm = useCallback(
    (formId: string) => {
      if (!workspace || workspace.forms.length <= 1) return;
      const target = workspace.forms.find((f) => f.id === formId);
      const remaining = workspace.forms.filter((f) => f.id !== formId);
      setWorkspace((prev) => ({
        ...prev,
        updatedAt: nowIso(),
        forms: prev.forms.filter((f) => f.id !== formId),
      }));
      if (activeFormId === formId && remaining[0]) {
        setActiveFormId(remaining[0].id);
      }
      showToast(`Deleted "${target?.title || 'form'}"`, { level: 'info' });
    },
    [activeFormId, setWorkspace, showToast, workspace],
  );

  // Submission & Analytics Actions
  const handleSubmitResponse = useCallback(
    (sub: FormSubmission) => {
      updateActiveForm((prev) => ({
        ...prev,
        submissions: [sub, ...prev.submissions],
      }));
      showToast('Response submitted', {
        level: 'success',
        quip: 'Another victory for local-first bureaucracy.',
      });
    },
    [showToast, updateActiveForm],
  );

  const handleDeleteSubmission = useCallback(
    (subId: string) => {
      updateActiveForm((prev) => ({
        ...prev,
        submissions: prev.submissions.filter((s) => s.id !== subId),
      }));
      showToast('Deleted submission', { level: 'info' });
    },
    [showToast, updateActiveForm],
  );

  const handleSimulateCrowd = useCallback(() => {
    if (!activeForm) return;
    const batch = simulateCrowdResponses(activeForm, 10);
    updateActiveForm((prev) => ({
      ...prev,
      submissions: [...batch, ...prev.submissions],
    }));
    showToast('Simulated 10 crowd responses', {
      level: 'success',
      quip: 'Toby Flenderson-ish has submitted thorough compliance feedback.',
    });
  }, [activeForm, showToast, updateActiveForm]);

  const handleExportCsv = useCallback(() => {
    if (!activeForm) return;
    const csv = exportFormResponsesCsv(activeForm);
    const slug = (activeForm.title || 'redtape-responses')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    triggerDownloadText(csv, `${slug || 'redtape'}-responses.csv`, 'text/csv;charset=utf-8');
    showToast('Exported responses as CSV', { level: 'success' });
  }, [activeForm, showToast]);

  const handleExportJson = useCallback(() => {
    if (!activeForm) return;
    const slug = (activeForm.title || 'redtape-responses')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    triggerDownloadText(
      JSON.stringify(activeForm.submissions, null, 2),
      `${slug || 'redtape'}-responses.json`,
      'application/json;charset=utf-8',
    );
    showToast('Exported submissions JSON', { level: 'success' });
  }, [activeForm, showToast]);

  const handleImportJsonFile = useCallback(
    async (file: File) => {
      try {
        const text = await file.text();
        const result = parseImportedRedTapeJson(text);
        if (result.kind === 'submissions') {
          updateActiveForm((prev) => ({
            ...prev,
            submissions: [...result.submissions, ...prev.submissions],
          }));
          setActiveTab('responses');
          showToast(`Imported ${result.submissions.length} response(s)`, { level: 'success' });
        } else {
          setWorkspace((prev) => ({
            ...prev,
            updatedAt: nowIso(),
            forms: [result.form, ...prev.forms],
          }));
          setActiveFormId(result.form.id);
          setSidebarOpen(true);
          showToast(`Imported form "${result.form.title}"`, { level: 'success' });
        }
      } catch (err) {
        showToast('JSON import failed', {
          level: 'error',
          quip: err instanceof Error ? err.message : 'Please select a valid RedTape JSON file.',
        });
      }
    },
    [setWorkspace, showToast, updateActiveForm],
  );

  // Cross-App Integrations: Cellmate, Slideways, ReplyAll
  const handleAnalyzeInCellmate = useCallback(() => {
    if (!activeForm) return;
    const workbook = buildCellmateWorkbookFromForm(activeForm);
    dispatchIntent(
      {
        type: 'open-in-cellmate',
        title: workbook.title,
        workbook,
      },
      true,
    );
    showToast('Sent 2-sheet analysis workbook to Cellmate', {
      level: 'success',
      quip: 'Includes live =COUNTIF & =AVERAGE formulas so Finance can relax.',
    });
  }, [activeForm, dispatchIntent, showToast]);

  const handleTurnIntoDeck = useCallback(() => {
    if (!activeForm) return;
    const deck = buildSlideDeckFromForm(activeForm);
    dispatchIntent(
      {
        type: 'open-in-slideways',
        title: deck.title,
        deck,
      },
      true,
    );
    showToast(`Generated ${deck.slides.length}-slide deck in Slideways`, {
      level: 'success',
      quip: 'Executive findings ready before anyone asks for a deck.',
    });
  }, [activeForm, dispatchIntent, showToast]);

  const handleCopyShareLink = useCallback(async () => {
    if (!activeForm) return;
    try {
      const payload = await encodeFormToHashPayload(activeForm);
      const url = buildShareUrl(payload);
      const ok = await copyToClipboard(url);
      if (ok) {
        setJustCopiedLink(true);
        setTimeout(() => setJustCopiedLink(false), 1800);
        showToast('Copied #redtape= share link', {
          level: 'success',
          quip: 'Zero servers required — the entire form lives inside the URL hash.',
        });
      } else {
        showToast('Clipboard permission unavailable', { level: 'warning' });
      }
    } catch {
      showToast('Could not encode share link', { level: 'error' });
    }
  }, [activeForm, showToast]);

  const handleEmailForm = useCallback(async () => {
    if (!activeForm) return;
    try {
      const payload = await encodeFormToHashPayload(activeForm);
      const url = buildShareUrl(payload);
      const title = activeForm.title.trim() || 'Untitled form';
      const descLine = activeForm.description.trim() ? `\n\n${activeForm.description.trim()}` : '';
      const bodyText = `Hi team,\n\nPlease take a minute to complete "${title}".${descLine}\n\nOpen form directly in RedTape:\n${url}\n\nThanks!`;
      setShareOpen(false);
      dispatchIntent(
        {
          type: 'compose-email',
          subject: `Please complete: ${title}`,
          bodyText,
        },
        true,
      );
      showToast('Opened form invite draft in ReplyAll', { level: 'info' });
    } catch {
      showToast('Could not build email link', { level: 'error' });
    }
  }, [activeForm, dispatchIntent, showToast]);

  const handleLoadPastedShare = useCallback(async () => {
    if (!sharePasteValue.trim()) return;
    const ok = await applySharedFormPayload(sharePasteValue, false);
    if (ok) {
      setSharePasteValue('');
      setShareOpen(false);
    }
  }, [applySharedFormPayload, sharePasteValue]);

  if (loading || !workspace || !activeForm) {
    return (
      <div className="rt-app">
        <AppHeader app="redtape" title="Forms" status="Loading…" />
        <div className="rt-loading">Preparing your forms workspace…</div>
      </div>
    );
  }

  const subCount = activeForm.submissions.length;
  const headerStatus = `${activeForm.published ? 'Live' : 'Draft'}${subCount > 0 ? ` · ${subCount}` : ''}`;

  return (
    <div
      className="rt-app"
      style={{ '--rt-accent': activeForm.accentColor || '#BE185D' } as React.CSSProperties}
    >
      {/* Hidden input outside popover so extraMenuItems Import JSON works cleanly */}
      <input
        ref={menuImportInputRef}
        type="file"
        accept=".json,application/json"
        style={{ display: 'none' }}
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void handleImportJsonFile(file);
          e.target.value = '';
        }}
      />

      <AppHeader
        app="redtape"
        title={activeForm.title}
        titlePlaceholder="Untitled form"
        onTitleChange={(title) => updateActiveForm((prev) => ({ ...prev, title }))}
        status={headerStatus}
        center={
          <SegmentedControl
            ariaLabel="RedTape workspace view"
            value={activeTab}
            onChange={setActiveTab}
            options={[
              { value: 'build', label: 'Build', icon: <Hammer size={13} /> },
              { value: 'fill', label: 'Fill', icon: <PencilLine size={13} /> },
              {
                value: 'responses',
                label: 'Responses',
                icon: <BarChart3 size={13} />,
                badge: subCount > 0 ? subCount : undefined,
              },
            ]}
          />
        }
        actions={
          <>
            <button
              type="button"
              className="br-icon-btn"
              data-active={sidebarOpen}
              onClick={() => setSidebarOpen((o) => !o)}
              title={sidebarOpen ? 'Hide forms sidebar' : 'Show forms sidebar'}
              aria-label="Toggle forms sidebar"
            >
              <PanelLeft size={16} />
            </button>

            <button
              type="button"
              className="br-btn br-btn-sm br-btn-subtle rt-header-tpl-btn"
              onClick={() => setTemplateModalOpen(true)}
              title="Template Gallery"
            >
              <LayoutTemplate size={13} />
              <span className="rt-hide-sm">Templates</span>
            </button>

            <Popover
              align="right"
              width={320}
              open={shareOpen}
              onOpenChange={setShareOpen}
              trigger={
                <button type="button" className="br-btn br-btn-sm br-btn-primary rt-accent-btn">
                  <Share2 size={13} />
                  <span>Share</span>
                </button>
              }
            >
              <div className="rt-share-pop">
                <div className="rt-share-title">Share this form</div>
                <p className="rt-share-sub">
                  Encodes form structure into a self-contained <code>#redtape=</code> URL hash (responses stay private on your device).
                </p>

                <div className="rt-share-btn-row">
                  <button
                    type="button"
                    className="br-btn br-btn-sm br-btn-primary rt-accent-btn rt-flex-1"
                    onClick={() => void handleCopyShareLink()}
                  >
                    {justCopiedLink ? <Check size={13} /> : <Copy size={13} />}
                    <span>{justCopiedLink ? 'Copied Link!' : 'Copy Share Link'}</span>
                  </button>
                  <button
                    type="button"
                    className="br-btn br-btn-sm"
                    onClick={() => void handleEmailForm()}
                    title="Compose invite in ReplyAll"
                  >
                    <Mail size={13} /> Email Form
                  </button>
                </div>

                <div className="br-menu-sep" />

                <label className="rt-share-label" htmlFor="rt-share-paste">
                  <Link2 size={12} /> Open a shared <code>#redtape=</code> link
                </label>
                <div className="rt-share-paste-row">
                  <input
                    id="rt-share-paste"
                    type="text"
                    className="br-input br-input-sm"
                    placeholder="Paste #redtape=... link"
                    value={sharePasteValue}
                    onChange={(e) => setSharePasteValue(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void handleLoadPastedShare();
                      }
                    }}
                  />
                  <button
                    type="button"
                    className="br-btn br-btn-sm br-btn-subtle"
                    disabled={!sharePasteValue.trim()}
                    onClick={() => void handleLoadPastedShare()}
                  >
                    Load
                  </button>
                </div>
              </div>
            </Popover>
          </>
        }
        extraMenuItems={
          <>
            <button type="button" className="br-menu-item" onClick={handleNewBlankForm}>
              <span className="br-menu-item-left">
                <Plus size={14} /> New Blank Form
              </span>
            </button>
            <button
              type="button"
              className="br-menu-item"
              onClick={() => setTemplateModalOpen(true)}
            >
              <span className="br-menu-item-left">
                <LayoutTemplate size={14} /> Template Gallery
              </span>
            </button>
            <button type="button" className="br-menu-item" onClick={handleLoadSampleSurvey}>
              <span className="br-menu-item-left">
                <Sparkles size={14} /> Load Sample Survey
              </span>
            </button>
            <button
              type="button"
              className="br-menu-item"
              onClick={() =>
                updateActiveForm((prev) => ({ ...prev, published: !prev.published }))
              }
            >
              <span className="br-menu-item-left">
                <Globe size={14} /> {activeForm.published ? 'Switch to Draft' : 'Publish Form'}
              </span>
            </button>

            <div className="br-menu-sep" />

            <button
              type="button"
              className="br-menu-item"
              disabled={subCount === 0}
              onClick={handleExportCsv}
            >
              <span className="br-menu-item-left">
                <Download size={14} /> Export CSV
              </span>
            </button>
            <button
              type="button"
              className="br-menu-item"
              disabled={subCount === 0}
              onClick={handleExportJson}
            >
              <span className="br-menu-item-left">
                <FileJson size={14} /> Export JSON
              </span>
            </button>
            <button
              type="button"
              className="br-menu-item"
              onClick={() => menuImportInputRef.current?.click()}
            >
              <span className="br-menu-item-left">
                <Upload size={14} /> Import JSON
              </span>
            </button>

            <div className="br-menu-sep" />

            <button
              type="button"
              className="br-menu-item"
              disabled={subCount === 0}
              onClick={handleAnalyzeInCellmate}
            >
              <span className="br-menu-item-left">
                <FileSpreadsheet size={14} /> Analyze in Cellmate
              </span>
            </button>
            <button
              type="button"
              className="br-menu-item"
              disabled={subCount === 0}
              onClick={handleTurnIntoDeck}
            >
              <span className="br-menu-item-left">
                <Presentation size={14} /> Turn Results into Deck
              </span>
            </button>
          </>
        }
      />

      <div className="rt-workspace">
        {sidebarOpen && (
          <FormSidebar
            forms={workspace.forms}
            activeFormId={activeForm.id}
            onSelectForm={(id) => setActiveFormId(id)}
            onNewForm={handleNewBlankForm}
            onOpenTemplates={() => setTemplateModalOpen(true)}
            onDuplicateForm={handleDuplicateForm}
            onDeleteForm={handleDeleteForm}
          />
        )}

        <main className="rt-main">
          {activeTab === 'build' && (
            <BuildTab
              form={activeForm}
              onUpdateForm={updateActiveForm}
              onOpenTemplates={() => setTemplateModalOpen(true)}
              onLoadSampleSurvey={handleLoadSampleSurvey}
            />
          )}

          {activeTab === 'fill' && (
            <FillTab
              form={activeForm}
              onSubmitResponse={handleSubmitResponse}
              onSwitchToResponses={() => setActiveTab('responses')}
            />
          )}

          {activeTab === 'responses' && (
            <ResponsesTab
              form={activeForm}
              onSimulateCrowd={handleSimulateCrowd}
              onAnalyzeInCellmate={handleAnalyzeInCellmate}
              onTurnIntoDeck={handleTurnIntoDeck}
              onExportCsv={handleExportCsv}
              onExportJson={handleExportJson}
              onImportJsonFile={(file) => void handleImportJsonFile(file)}
              onDeleteSubmission={handleDeleteSubmission}
              onSwitchToFill={() => setActiveTab('fill')}
            />
          )}
        </main>
      </div>

      <TemplateGalleryModal
        open={templateModalOpen}
        onClose={() => setTemplateModalOpen(false)}
        onUseTemplate={handleUseTemplate}
        onLoadSampleSurvey={handleLoadSampleSurvey}
      />
    </div>
  );
}
