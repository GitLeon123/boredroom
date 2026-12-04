import React, { useRef } from 'react';
import { Download, RotateCcw, Sparkles, Upload } from 'lucide-react';
import { ACCENT_OPTIONS, formatBytes, type AccentPalette, type DensityMode, type HumorDial, type ThemeMode } from '@/core';
import { useWorkspace } from '@/storage';
import { ColorSwatchPicker, Modal, SegmentedControl } from '@/components';

export function SettingsModal() {
  const {
    settingsOpen,
    setSettingsOpen,
    settings,
    updateSettings,
    stats,
    exportBackup,
    importBackup,
    loadDemo,
    clearWorkspace,
  } = useWorkspace();

  const importInputRef = useRef<HTMLInputElement | null>(null);

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const buf = await file.arrayBuffer();
    await importBackup(buf, 'replace');
  };

  return (
    <Modal
      open={settingsOpen}
      onClose={() => setSettingsOpen(false)}
      title="Workspace Settings"
      subtitle="Appearance, tone, profile, and local browser storage."
      size="md"
    >
      {/* Appearance */}
      <div className="br-settings-section">
        <div className="br-section-title">Appearance</div>

        <div className="br-settings-row">
          <div>
            <div className="br-settings-label">Theme</div>
            <div className="br-settings-hint">Crisp daylight or obsidian dark workspace.</div>
          </div>
          <SegmentedControl<ThemeMode>
            ariaLabel="Theme"
            value={settings.theme}
            onChange={(theme) => updateSettings({ theme })}
            options={[
              { value: 'light', label: 'Light' },
              { value: 'dark', label: 'Dark' },
            ]}
          />
        </div>

        <div className="br-settings-row">
          <div>
            <div className="br-settings-label">Density</div>
            <div className="br-settings-hint">Adjust header and toolbar breathing room.</div>
          </div>
          <SegmentedControl<DensityMode>
            ariaLabel="Density"
            value={settings.density}
            onChange={(density) => updateSettings({ density })}
            options={[
              { value: 'calm', label: 'Calm' },
              { value: 'compact', label: 'Compact' },
            ]}
          />
        </div>

        <div className="br-settings-row">
          <div>
            <div className="br-settings-label">Accent Color</div>
            <div className="br-settings-hint">Tuned separately for both light and dark contrast.</div>
          </div>
          <ColorSwatchPicker
            ariaLabel="Accent color"
            value={settings.accent}
            onChange={(val) => updateSettings({ accent: val as AccentPalette })}
            options={ACCENT_OPTIONS.map((a) => ({
              value: a.id,
              label: a.label,
              color: settings.theme === 'dark' ? a.swatchDark : a.swatch,
            }))}
          />
        </div>
      </div>

      {/* Tone / Humor Dial */}
      <div className="br-settings-section">
        <div className="br-section-title">Tone & Wit</div>
        <div className="br-settings-row">
          <div>
            <div className="br-settings-label">Humor Dial</div>
            <div className="br-settings-hint">
              {settings.humor === 'full'
                ? 'Full Boredroom: iconic taglines, toast quips, formula snark, and HR meters.'
                : 'Corporate Zen: calm, ultra-clean professional copy across all 9 apps.'}
            </div>
          </div>
          <SegmentedControl<HumorDial>
            ariaLabel="Humor dial"
            value={settings.humor}
            onChange={(humor) => updateSettings({ humor })}
            options={[
              { value: 'full', label: 'Full Boredroom' },
              { value: 'zen', label: 'Corporate Zen' },
            ]}
          />
        </div>
      </div>

      {/* Profile & Calendar */}
      <div className="br-settings-section">
        <div className="br-section-title">Profile & Preferences</div>
        <div className="br-field-grid">
          <label className="br-field-label">
            Display Name
            <input
              type="text"
              className="br-input br-input-sm"
              value={settings.userName}
              onChange={(e) => updateSettings({ userName: e.target.value })}
            />
          </label>
          <label className="br-field-label">
            Email (Local)
            <input
              type="email"
              className="br-input br-input-sm"
              value={settings.userEmail}
              onChange={(e) => updateSettings({ userEmail: e.target.value })}
            />
          </label>
        </div>

        <div className="br-settings-row">
          <div>
            <div className="br-settings-label">Clock & Week Start</div>
            <div className="br-settings-hint">Used by Overbook calendar and timestamps.</div>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <SegmentedControl<'12h' | '24h'>
              ariaLabel="Time format"
              value={settings.timeFormat}
              onChange={(timeFormat) => updateSettings({ timeFormat })}
              options={[
                { value: '12h', label: '12h' },
                { value: '24h', label: '24h' },
              ]}
            />
            <SegmentedControl<'mon' | 'sun'>
              ariaLabel="Week start"
              value={settings.weekStart}
              onChange={(weekStart) => updateSettings({ weekStart })}
              options={[
                { value: 'mon', label: 'Mon' },
                { value: 'sun', label: 'Sun' },
              ]}
            />
          </div>
        </div>
      </div>

      {/* Local Storage */}
      <div className="br-settings-section">
        <div className="br-section-title">Local Storage (IndexedDB)</div>
        <div className="br-storage-box">
          <div className="br-storage-stats">
            <span>
              <strong className="br-tabular">{stats.fileCount}</strong> file
              {stats.fileCount === 1 ? '' : 's'} stored locally
            </span>
            <span className="br-pill br-tabular">{formatBytes(stats.totalBytes)}</span>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <button
              type="button"
              className="br-btn br-btn-sm"
              onClick={() => void exportBackup()}
            >
              <Download size={13} /> Export Backup (.zip)
            </button>

            <input
              ref={importInputRef}
              type="file"
              accept=".zip,application/zip"
              style={{ display: 'none' }}
              onChange={(e) => void handleImportFile(e)}
            />
            <button
              type="button"
              className="br-btn br-btn-sm"
              onClick={() => importInputRef.current?.click()}
            >
              <Upload size={13} /> Restore ZIP…
            </button>

            <button
              type="button"
              className="br-btn br-btn-subtle br-btn-sm"
              onClick={() => void loadDemo()}
            >
              <Sparkles size={13} /> Load Sample Files
            </button>

            <button
              type="button"
              className="br-btn br-btn-danger br-btn-sm"
              onClick={() => void clearWorkspace()}
            >
              <RotateCcw size={13} /> Reset to Blank
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
