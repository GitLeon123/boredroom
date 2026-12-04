import { useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  Download,
  ExternalLink,
  FolderArchive,
  Mail,
  Moon,
  Plus,
  Search,
  Settings,
  Sparkles,
  Star,
  Sun,
} from 'lucide-react';
import {
  APP_LIST,
  APP_REGISTRY,
  QUICK_CREATE_APPS,
  SUITE_NAME,
  SUITE_TAGLINE_FULL,
  SUITE_TAGLINE_ZEN,
  cleanDisplayName,
  formatBytes,
  formatRelativeDate,
  getAppTagline,
  openHashInNewTab,
  type CalendarWorkspace,
  type MailWorkspace,
} from '@/core';
import { useWorkspace } from '@/storage';
import { AppIcon, BrandMark } from '@/components';

interface QuickGlanceState {
  unreadMail: number;
  eventCount: number;
  conflictCount: number;
}

function countCalendarConflicts(cal: CalendarWorkspace): number {
  const byDate = new Map<string, { start: number; end: number }[]>();
  for (const ev of cal.events) {
    if (ev.allDay) continue;
    const list = byDate.get(ev.date) ?? [];
    list.push({ start: ev.startMinutes, end: ev.startMinutes + ev.durationMinutes });
    byDate.set(ev.date, list);
  }
  let conflictingEvents = 0;
  for (const list of byDate.values()) {
    list.sort((a, b) => a.start - b.start);
    const conflicting = new Set<number>();
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        if (list[j].start < list[i].end) {
          conflicting.add(i);
          conflicting.add(j);
        } else {
          break;
        }
      }
    }
    conflictingEvents += conflicting.size;
  }
  return conflictingEvents;
}

export function LaunchpadHome() {
  const {
    drive,
    files,
    stats,
    settings,
    updateSettings,
    openApp,
    createBlankFile,
    setPaletteOpen,
    setSettingsOpen,
    setDesktopModalOpen,
    loadDemo,
    refreshIndex,
    installPrompt,
    isStandalonePwa,
    promptPwaInstall,
  } = useWorkspace();

  const [glance, setGlance] = useState<QuickGlanceState>({
    unreadMail: 0,
    eventCount: 0,
    conflictCount: 0,
  });

  const visibleFiles = useMemo(
    () => files.filter((f) => !f.trashed && !f.hidden),
    [files],
  );

  const recentFiles = useMemo(() => visibleFiles.slice(0, 8), [visibleFiles]);

  // Compute live Quick Glance metrics when workspace has ReplyAll / Overbook files
  useEffect(() => {
    let active = true;
    const compute = async () => {
      const mailFile = visibleFiles.find((f) => f.app === 'replyall');
      const calFile = visibleFiles.find((f) => f.app === 'overbook');

      let unreadMail = 0;
      if (mailFile) {
        const mailDoc = await drive.getDocument<MailWorkspace>(mailFile.id);
        unreadMail =
          mailDoc?.threads.filter((t) => t.folder === 'inbox' && t.unread).length ?? 0;
      }

      let eventCount = 0;
      let conflictCount = 0;
      if (calFile) {
        const calDoc = await drive.getDocument<CalendarWorkspace>(calFile.id);
        if (calDoc) {
          eventCount = calDoc.events.length;
          conflictCount = countCalendarConflicts(calDoc);
        }
      }

      if (active) {
        setGlance({ unreadMail, eventCount, conflictCount });
      }
    };
    void compute();
    return () => {
      active = false;
    };
  }, [drive, visibleFiles]);

  return (
    <div className="br-launchpad">
      {/* Sticky Translucent Topbar */}
      <header className="br-launchpad-topbar">
        <div className="br-brand-lockup">
          <BrandMark size={26} />
          <span>{SUITE_NAME}</span>
        </div>

        <button
          type="button"
          className="br-search-capsule"
          onClick={() => setPaletteOpen(true)}
          aria-label="Open Command Palette"
        >
          <Search size={14} />
          <span>Search apps, files & commands…</span>
          <span className="br-kbd">⌘K</span>
        </button>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <button
            type="button"
            className="br-pill"
            onClick={() =>
              updateSettings({ humor: settings.humor === 'full' ? 'zen' : 'full' })
            }
            title="Switch tone between Full Boredroom and Corporate Zen"
          >
            <Sparkles size={11} style={{ color: 'var(--accent)' }} />
            {settings.humor === 'full' ? 'Full Boredroom' : 'Corporate Zen'}
          </button>

          <button
            type="button"
            className="br-icon-btn"
            onClick={() =>
              updateSettings({ theme: settings.theme === 'dark' ? 'light' : 'dark' })
            }
            title="Toggle Light / Dark mode (Ctrl/Cmd+Shift+L)"
            aria-label="Toggle theme"
          >
            {settings.theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
          </button>

          <button
            type="button"
            className="br-icon-btn"
            onClick={() => setSettingsOpen(true)}
            title="Settings (Ctrl/Cmd+,)"
            aria-label="Open Settings"
          >
            <Settings size={16} />
          </button>
        </div>
      </header>

      <main className="br-launchpad-inner">
        {/* Workspace Hero */}
        <section className="br-hero">
          <div>
            <h1 className="br-hero-title">Workspace</h1>
            <p className="br-hero-subtitle">
              {settings.humor === 'full' ? SUITE_TAGLINE_FULL : SUITE_TAGLINE_ZEN}
            </p>
          </div>

          <div className="br-hero-actions">
            {visibleFiles.length === 0 && (
              <button
                type="button"
                className="br-btn br-btn-primary"
                onClick={() => void loadDemo()}
              >
                <Sparkles size={14} /> Load Sample Workspace
              </button>
            )}
            {installPrompt && !isStandalonePwa && (
              <button
                type="button"
                className="br-btn br-btn-subtle"
                onClick={() => void promptPwaInstall()}
              >
                <Download size={14} /> Install Offline App
              </button>
            )}
          </div>
        </section>

        {/* Quick Glance Strip (shown once workspace has data) */}
        {visibleFiles.length > 0 && (
          <section className="br-glance-grid" aria-label="Workspace glance">
            <button
              type="button"
              className="br-glance-card"
              onClick={() => openApp('replyall')}
            >
              <AppIcon app="replyall" size="md" />
              <div style={{ minWidth: 0 }}>
                <div className="br-glance-label">ReplyAll Inbox</div>
                <div className="br-glance-value br-tabular">
                  {glance.unreadMail > 0 ? `${glance.unreadMail} unread` : 'Inbox Zero'}
                </div>
              </div>
              <Mail size={14} style={{ marginLeft: 'auto', color: 'var(--text-faint)' }} />
            </button>

            <button
              type="button"
              className="br-glance-card"
              onClick={() => openApp('overbook')}
            >
              <AppIcon app="overbook" size="md" />
              <div style={{ minWidth: 0 }}>
                <div className="br-glance-label">Overbook Schedule</div>
                <div className="br-glance-value br-tabular">
                  {glance.conflictCount > 0
                    ? `${glance.conflictCount} overlapping event${glance.conflictCount === 1 ? '' : 's'}`
                    : `${glance.eventCount} scheduled event${glance.eventCount === 1 ? '' : 's'}`}
                </div>
              </div>
              <Calendar size={14} style={{ marginLeft: 'auto', color: 'var(--text-faint)' }} />
            </button>

            <button
              type="button"
              className="br-glance-card"
              onClick={() => openApp('hoard')}
            >
              <AppIcon app="hoard" size="md" />
              <div style={{ minWidth: 0 }}>
                <div className="br-glance-label">Hoard Local Drive</div>
                <div className="br-glance-value br-tabular">
                  {stats.fileCount} files · {formatBytes(stats.totalBytes)}
                </div>
              </div>
              <FolderArchive size={14} style={{ marginLeft: 'auto', color: 'var(--text-faint)' }} />
            </button>
          </section>
        )}

        {/* Start Blank Row */}
        <section aria-label="Start blank">
          <div className="br-section-head">
            <h2 className="br-section-title">Start Blank</h2>
          </div>
          <div className="br-quick-create-row">
            {QUICK_CREATE_APPS.map((app) => (
              <button
                key={app.id}
                type="button"
                className="br-quick-pill"
                onClick={() => void createBlankFile(app.id)}
              >
                <AppIcon app={app.id} size="xs" />
                <span>New {app.role.replace(/s$/, '')}</span>
                <Plus size={13} style={{ color: 'var(--text-muted)' }} />
              </button>
            ))}
          </div>
        </section>

        {/* 3x3 Applications Grid */}
        <section aria-label="Applications">
          <div className="br-section-head">
            <h2 className="br-section-title">Applications</h2>
          </div>
          <div className="br-app-grid">
            {APP_LIST.map((app) => (
              <div
                key={app.id}
                className="br-app-tile"
                role="button"
                tabIndex={0}
                onClick={() => openApp(app.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    openApp(app.id);
                  }
                }}
              >
                <div className="br-app-tile-top">
                  <div className="br-app-tile-head">
                    <AppIcon app={app.id} size="md" />
                    <div>
                      <div className="br-app-tile-name">{app.name}</div>
                      <div className="br-app-tile-role">{app.role}</div>
                    </div>
                  </div>
                  <div className="br-tile-hover-actions">
                    <button
                      type="button"
                      className="br-new-tab-btn"
                      title={`Open ${app.name} in new tab`}
                      aria-label={`Open ${app.name} in new tab`}
                      onClick={(e) => {
                        e.stopPropagation();
                        openHashInNewTab(`#/${app.id}`);
                      }}
                    >
                      <ExternalLink size={13} />
                    </button>
                    <span className="br-kbd">{app.shortcut}</span>
                  </div>
                </div>
                <div className="br-app-tile-tagline">{getAppTagline(app.id, settings.humor)}</div>
              </div>
            ))}
          </div>
        </section>

        {/* Recent Files */}
        <section aria-label="Recent files">
          <div className="br-section-head">
            <h2 className="br-section-title">Recent Files</h2>
            {visibleFiles.length > 0 && (
              <button
                type="button"
                className="br-btn br-btn-ghost br-btn-xs"
                onClick={() => openApp('hoard')}
              >
                Browse all in Hoard
              </button>
            )}
          </div>

          <div className="br-recent-card">
            {recentFiles.length === 0 ? (
              <div className="br-recent-empty">
                <p>Your local workspace starts completely clean — zero sample clutter.</p>
                <div style={{ marginTop: 12, display: 'flex', justifyContent: 'center', gap: 8 }}>
                  <button
                    type="button"
                    className="br-btn br-btn-sm"
                    onClick={() => void createBlankFile('typo')}
                  >
                    New Document
                  </button>
                  <button
                    type="button"
                    className="br-btn br-btn-subtle br-btn-sm"
                    onClick={() => void loadDemo()}
                  >
                    <Sparkles size={13} /> Explore with sample files
                  </button>
                </div>
              </div>
            ) : (
              recentFiles.map((file) => (
                <div key={file.id} className="br-recent-row">
                  <button
                    type="button"
                    className="br-recent-main"
                    onClick={() => openApp(file.app, file.id)}
                  >
                    <AppIcon app={file.app} size="sm" />
                    <div style={{ minWidth: 0 }}>
                      <div className="br-recent-name">{cleanDisplayName(file.name)}</div>
                      <div className="br-recent-sub">
                        {APP_REGISTRY[file.app].name} · {file.folderPath}
                      </div>
                    </div>
                  </button>

                  <div className="br-recent-right">
                    <span className="br-recent-date">{formatRelativeDate(file.updatedAt)}</span>
                    <button
                      type="button"
                      className="br-icon-btn br-icon-btn-sm"
                      title={file.starred ? 'Remove star' : 'Star file'}
                      aria-label={file.starred ? 'Remove star' : 'Star file'}
                      onClick={async () => {
                        await drive.toggleStar(file.id);
                        await refreshIndex();
                      }}
                    >
                      <Star
                        size={13}
                        fill={file.starred ? 'var(--warning)' : 'none'}
                        color={file.starred ? 'var(--warning)' : 'currentColor'}
                      />
                    </button>
                    <button
                      type="button"
                      className="br-new-tab-btn"
                      title="Open in new tab"
                      aria-label="Open in new tab"
                      onClick={() =>
                        openHashInNewTab(`#/${file.app}/${encodeURIComponent(file.id)}`)
                      }
                    >
                      <ExternalLink size={13} />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>

        {/* Offline PWA & Desktop Card */}
        <section className="br-desktop-card" aria-label="Offline and Desktop installation">
          <div>
            <div className="br-desktop-card-title">
              100% Offline PWA & Local Desktop Mode
            </div>
            <div className="br-desktop-card-sub">
              Install Boredroom directly as a standalone offline app or launch locally on Node.js — zero accounts, zero cloud spinners.
            </div>
          </div>
          <div className="br-desktop-card-actions">
            {installPrompt && !isStandalonePwa && (
              <button
                type="button"
                className="br-btn br-btn-primary"
                onClick={() => void promptPwaInstall()}
              >
                <Download size={14} /> Install PWA
              </button>
            )}
            <button
              type="button"
              className="br-btn br-btn-subtle"
              onClick={() => setDesktopModalOpen(true)}
            >
              Desktop Options
            </button>
          </div>
        </section>
      </main>
    </div>
  );
}
