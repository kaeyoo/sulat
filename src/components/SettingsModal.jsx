import React from 'react';
import {
  X,
  LogIn,
  LogOut,
  Compass,
  Download,
  Smartphone,
  ChevronRight,
  Sun,
  Moon,
  Monitor
} from 'lucide-react';
import { SulatLogo } from './SulatLogo.jsx';

const THEME_OPTIONS = [
  { id: 'light', label: 'Light', icon: Sun },
  { id: 'dark', label: 'Dark', icon: Moon },
  { id: 'system', label: 'System', icon: Monitor }
];

export function SettingsModal({
  user,
  themeMode = 'light',
  onChangeThemeMode,
  isStandaloneApp,
  canInstallPwa,
  onSignIn,
  onSignOut,
  onReplayGuide,
  onInstallPwa,
  onClose
}) {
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
        <div className="ios-settings-head">
          <h2 id="settings-title" className="ios-settings-title">
            Settings
          </h2>
          <button
            type="button"
            className="apple-icon-btn"
            aria-label="Close settings"
            onClick={onClose}
          >
            <X size={15} />
          </button>
        </div>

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
                      <div className="onboarding-option-sub">{user.email}</div>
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
            <div className="segmented" style={{ width: '100%' }} role="radiogroup" aria-label="App appearance">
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

          {/* App & Guide Section */}
          <div className="ios-settings-group-label">App &amp; Resources</div>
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
                onClick={() => {
                  onInstallPwa();
                }}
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

            <a
              href="https://github.com/kaeyoo/sulat/archive/refs/heads/main.zip"
              className="onboarding-option"
              style={{ textDecoration: 'none' }}
              download
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <Download size={15} color="var(--label-primary)" />
                <div>
                  <div className="onboarding-option-title">Download App Source (.zip)</div>
                  <div className="onboarding-option-sub">Full project package from GitHub</div>
                </div>
              </div>
              <ChevronRight size={15} color="var(--label-tertiary)" />
            </a>
          </div>

          {/* Brand Footer inside Settings */}
          <div className="ios-settings-brand-foot">
            <SulatLogo size={28} />
            <div>
              <div style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--label-primary)' }}>
                Sulat
              </div>
              <div style={{ fontSize: '0.72rem', color: 'var(--label-tertiary)' }}>
                Handwriting &amp; Ruled Paper Studio
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
