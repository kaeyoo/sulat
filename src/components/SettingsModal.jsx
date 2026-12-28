import React, { useState } from 'react';
import {
  X,
  LogIn,
  LogOut,
  Compass,
  Smartphone,
  ChevronRight,
  ChevronLeft,
  Sun,
  Moon,
  Monitor,
  Trash2,
  RotateCcw,
  FileArchive,
  Layers
} from 'lucide-react';
import { PAPER_PRESETS, PAPER_PRESET_LIST, YELLOW_PAD_BRANDS } from '../lib/paperPresets.js';
import { SulatLogo } from './SulatLogo.jsx';

const THEME_OPTIONS = [
  { id: 'light', label: 'Light', icon: Sun },
  { id: 'dark', label: 'Dark', icon: Moon },
  { id: 'system', label: 'System', icon: Monitor }
];

function formatDeletedAge(ts) {
  if (!ts) return 'Recently';
  const diffDays = Math.floor((Date.now() - ts) / 86400000);
  if (diffDays <= 0) return 'Deleted today';
  if (diffDays === 1) return 'Deleted yesterday';
  return `Deleted ${diffDays}d ago • ${Math.max(1, 30 - diffDays)}d left`;
}

export function SettingsModal({
  user,
  themeMode = 'light',
  onChangeThemeMode,
  defaultPaper = { paperPreset: 'yellow_legal', yellowPadBrand: 'victory' },
  onChangeDefaultPaper,
  deletedNotes = [],
  onRestoreDeletedNote,
  onPermanentDeleteNote,
  onEmptyTrash,
  onExportBackup,
  noteCount = 0,
  fontCount = 0,
  isStandaloneApp,
  canInstallPwa,
  onSignIn,
  onSignOut,
  onReplayGuide,
  onInstallPwa,
  onClose
}) {
  const [subView, setSubView] = useState('main'); // 'main' | 'trash' | 'defaults'

  const defaultPresetObj =
    PAPER_PRESETS[defaultPaper?.paperPreset] || PAPER_PRESETS.yellow_legal;
  const defaultBrandObj =
    YELLOW_PAD_BRANDS.find((b) => b.id === defaultPaper?.yellowPadBrand) || YELLOW_PAD_BRANDS[0];

  return (
    <div
      className="onboarding-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-title"
      onClick={onClose}
    >
      <div
        className="onboarding-sheet"
        style={{ maxWidth: 440 }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="ios-settings-head">
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            {subView !== 'main' && (
              <button
                type="button"
                className="btn btn-ghost btn-xs"
                style={{ padding: '4px 8px 4px 4px' }}
                onClick={() => setSubView('main')}
              >
                <ChevronLeft size={16} /> Settings
              </button>
            )}
            <h2 id="settings-title" className="ios-settings-title">
              {subView === 'trash'
                ? 'Recently Deleted'
                : subView === 'defaults'
                  ? 'Default Paper'
                  : 'Settings'}
            </h2>
          </div>
          <button
            type="button"
            className="apple-icon-btn"
            aria-label="Close settings"
            onClick={onClose}
          >
            <X size={15} />
          </button>
        </div>

        {/* SUB-VIEW 1: RECENTLY DELETED HISTORY */}
        {subView === 'trash' && (
          <div className="ios-settings-body">
            <p className="helper-note" style={{ marginTop: 0, marginBottom: 12 }}>
              Deleted notes stay here for 30 days before permanent removal. Restore any note back to your library anytime.
            </p>

            {deletedNotes.length === 0 ? (
              <div
                style={{
                  padding: '28px 16px',
                  textAlign: 'center',
                  borderRadius: 14,
                  background: 'var(--bg-elevated)',
                  border: '0.5px solid var(--separator-strong)'
                }}
              >
                <Trash2 size={24} color="var(--label-tertiary)" style={{ marginBottom: 8 }} />
                <div style={{ fontSize: '0.9rem', fontWeight: 600, color: 'var(--label-primary)' }}>
                  No Deleted Notes
                </div>
                <div style={{ fontSize: '0.76rem', color: 'var(--label-tertiary)', marginTop: 3 }}>
                  Notes you delete will appear here for recovery.
                </div>
              </div>
            ) : (
              <>
                <div className="onboarding-list" style={{ marginBottom: 14 }}>
                  {deletedNotes.map((item) => (
                    <div key={item.trashId} className="ios-trash-item">
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div className="onboarding-option-title" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {item.title || 'Untitled Note'}
                        </div>
                        <div className="onboarding-option-sub">
                          {PAPER_PRESETS[item.paperPreset]?.shortName || 'Pad'} •{' '}
                          {formatDeletedAge(item.deletedAt)}
                        </div>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexShrink: 0 }}>
                        <button
                          type="button"
                          className="btn btn-xs btn-primary"
                          title="Restore note"
                          onClick={() => onRestoreDeletedNote?.(item)}
                        >
                          <RotateCcw size={12} /> Restore
                        </button>
                        <button
                          type="button"
                          className="apple-icon-btn"
                          style={{ width: 28, height: 28 }}
                          title="Delete permanently"
                          aria-label="Delete permanently"
                          onClick={() => onPermanentDeleteNote?.(item.trashId)}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                <button
                  type="button"
                  className="btn btn-sm"
                  style={{ width: '100%' }}
                  onClick={() => onEmptyTrash?.()}
                >
                  <Trash2 size={14} /> Empty Recently Deleted ({deletedNotes.length})
                </button>
              </>
            )}
          </div>
        )}

        {/* SUB-VIEW 2: DEFAULT PAPER & YELLOW PAD BRAND */}
        {subView === 'defaults' && (
          <div className="ios-settings-body">
            <div className="ios-settings-group-label">New Note Paper Size</div>
            <div className="onboarding-list" style={{ marginBottom: 16 }}>
              {PAPER_PRESET_LIST.map((p) => {
                const active = defaultPaper?.paperPreset === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    className={`onboarding-option ${active ? 'active' : ''}`}
                    onClick={() =>
                      onChangeDefaultPaper?.({ ...defaultPaper, paperPreset: p.id })
                    }
                  >
                    <div>
                      <div className="onboarding-option-title">{p.name}</div>
                      <div className="onboarding-option-sub">{p.sizeLabel}</div>
                    </div>
                    <span className="ios-settings-badge">{active ? 'Default' : ''}</span>
                  </button>
                );
              })}
            </div>

            {defaultPresetObj.isYellowPad && (
              <>
                <div className="ios-settings-group-label">Default Yellow Pad Brand</div>
                <div className="pad-brand-grid">
                  {YELLOW_PAD_BRANDS.map((brand) => {
                    const active = defaultPaper?.yellowPadBrand === brand.id;
                    return (
                      <button
                        key={brand.id}
                        type="button"
                        className={`pad-brand-chip ${active ? 'active' : ''}`}
                        onClick={() =>
                          onChangeDefaultPaper?.({ ...defaultPaper, yellowPadBrand: brand.id })
                        }
                      >
                        <span
                          className="pad-brand-swatch"
                          style={{ background: brand.bgColor }}
                        />
                        <span className="pad-brand-name">{brand.name}</span>
                        <span className="pad-brand-sub">{brand.sub}</span>
                      </button>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        )}

        {/* MAIN SETTINGS VIEW */}
        {subView === 'main' && (
          <div className="ios-settings-body">
            {/* Account Section */}
            <div className="ios-settings-group-label">Account &amp; Sync</div>
            <div className="onboarding-list" style={{ marginBottom: 18 }}>
              {user ? (
                <>
                  <div className="onboarding-option" style={{ cursor: 'default' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 11 }}>
                      {user.photoURL ? (
                        <img
                          src={user.photoURL}
                          alt={user.displayName || 'User'}
                          className="user-avatar"
                          style={{ width: 38, height: 38 }}
                          referrerPolicy="no-referrer"
                        />
                      ) : (
                        <span className="user-avatar" style={{ width: 38, height: 38 }}>
                          {(user.displayName || user.email || 'U')[0].toUpperCase()}
                        </span>
                      )}
                      <div>
                        <div className="onboarding-option-title">
                          {user.displayName || 'Signed In'}
                        </div>
                        <div className="onboarding-option-sub">
                          {user.email} • {noteCount} notes, {fontCount} fonts
                        </div>
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="onboarding-option"
                    onClick={() => {
                      onSignOut();
                      onClose();
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <LogOut size={15} />
                      <span className="onboarding-option-title">Sign Out</span>
                    </div>
                    <ChevronRight size={15} color="var(--label-tertiary)" />
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="onboarding-option"
                  onClick={() => {
                    onClose();
                    onSignIn();
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <LogIn size={15} />
                    <div>
                      <div className="onboarding-option-title">Sign in with Google</div>
                      <div className="onboarding-option-sub">
                        Sync notes, custom fonts, and printer profiles
                      </div>
                    </div>
                  </div>
                  <ChevronRight size={15} color="var(--label-tertiary)" />
                </button>
              )}
            </div>

            {/* iOS Appearance Section */}
            <div className="ios-settings-group-label">Appearance</div>
            <div className="ios-appearance-card" style={{ marginBottom: 18 }}>
              <div
                className="segmented"
                style={{ width: '100%' }}
                role="radiogroup"
                aria-label="App appearance"
              >
                {THEME_OPTIONS.map((opt) => {
                  const Icon = opt.icon;
                  const active = themeMode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      className={active ? 'active' : ''}
                      style={{
                        flex: 1,
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 6,
                        padding: '7px 10px'
                      }}
                      onClick={() => onChangeThemeMode?.(opt.id)}
                    >
                      <Icon size={14} />
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>
              <div className="ios-appearance-note">
                Paper sheets stay true-to-life for realistic editing and printing.
              </div>
            </div>

            {/* Notes & History Section */}
            <div className="ios-settings-group-label">Notes &amp; History</div>
            <div className="onboarding-list" style={{ marginBottom: 18 }}>
              <button
                type="button"
                className="onboarding-option"
                onClick={() => setSubView('trash')}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <Trash2 size={15} />
                  <div>
                    <div className="onboarding-option-title">Recently Deleted</div>
                    <div className="onboarding-option-sub">
                      Recover deleted notes within 30 days
                    </div>
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  {deletedNotes.length > 0 && (
                    <span className="ios-settings-badge">{deletedNotes.length}</span>
                  )}
                  <ChevronRight size={15} color="var(--label-tertiary)" />
                </div>
              </button>

              <button
                type="button"
                className="onboarding-option"
                onClick={() => setSubView('defaults')}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <Layers size={15} />
                  <div>
                    <div className="onboarding-option-title">Default Paper</div>
                    <div className="onboarding-option-sub">
                      {defaultPresetObj.shortName}
                      {defaultPresetObj.isYellowPad ? ` • ${defaultBrandObj.name}` : ''}
                    </div>
                  </div>
                </div>
                <ChevronRight size={15} color="var(--label-tertiary)" />
              </button>

              <button
                type="button"
                className="onboarding-option"
                onClick={() => onExportBackup?.()}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <FileArchive size={15} />
                  <div>
                    <div className="onboarding-option-title">Export Notes Backup</div>
                    <div className="onboarding-option-sub">
                      Save a local JSON copy of your notebook
                    </div>
                  </div>
                </div>
                <ChevronRight size={15} color="var(--label-tertiary)" />
              </button>
            </div>

            {/* App Section */}
            <div className="ios-settings-group-label">App</div>
            <div className="onboarding-list" style={{ marginBottom: 18 }}>
              <button
                type="button"
                className="onboarding-option"
                onClick={() => {
                  onClose();
                  onReplayGuide();
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <Compass size={15} />
                  <div>
                    <div className="onboarding-option-title">Onboarding Guide</div>
                    <div className="onboarding-option-sub">Replay the quick setup walkthrough</div>
                  </div>
                </div>
                <ChevronRight size={15} color="var(--label-tertiary)" />
              </button>

              {/* Automatically hidden when already running as an installed standalone app */}
              {!isStandaloneApp && (
                <button
                  type="button"
                  className="onboarding-option"
                  onClick={() => onInstallPwa?.()}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <Smartphone size={15} />
                    <div>
                      <div className="onboarding-option-title">
                        {canInstallPwa ? 'Install Sulat App' : 'Add to Home Screen'}
                      </div>
                      <div className="onboarding-option-sub">
                        {canInstallPwa
                          ? 'Install directly onto your device'
                          : 'iOS Safari: Share → Add to Home Screen'}
                      </div>
                    </div>
                  </div>
                  <ChevronRight size={15} color="var(--label-tertiary)" />
                </button>
              )}
            </div>

            {/* Dark-Mode-Safe Brand Footer inside Settings */}
            <div className="ios-settings-brand-foot">
              <SulatLogo size={28} />
              <div>
                <div
                  style={{
                    fontSize: '0.84rem',
                    fontWeight: 600,
                    color: 'var(--label-primary)',
                    lineHeight: 1.2
                  }}
                >
                  Sulat
                </div>
                <div style={{ fontSize: '0.72rem', color: 'var(--label-secondary)' }}>
                  Handwriting &amp; Ruled Paper Studio
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
