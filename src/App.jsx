import React, { useEffect, useMemo, useState } from 'react';
import {
  FileText,
  PenTool,
  ScanLine,
  Crosshair,
  LogIn,
  LogOut,
  ExternalLink,
  Compass,
  Download
} from 'lucide-react';
import {
  auth,
  onAuthStateChanged,
  signInWithGoogle,
  signOutUser,
  getStandaloneSignInUrl
} from './lib/firebase.js';
import {
  subscribeOwnerCollection,
  saveNoteDoc,
  deleteNoteDoc,
  saveFontDoc,
  deleteFontDoc,
  saveCalibrationDoc,
  deleteCalibrationDoc,
  saveScanDoc,
  deleteScanDoc
} from './lib/firestoreStore.js';
import {
  BUILTIN_FONTS,
  SAMPLE_LECTURE_NOTE,
  createDefaultCalibration
} from './lib/paperPresets.js';
import { registerCustomFontFace } from './lib/fontEngine.js';
import { SulatLogo } from './components/SulatLogo.jsx';
import { LaunchSplash } from './components/LaunchSplash.jsx';
import { OnboardingModal } from './components/OnboardingModal.jsx';
import { NotesStudio } from './components/NotesStudio.jsx';
import { FontStudio } from './components/FontStudio.jsx';
import { ParsingScanner } from './components/ParsingScanner.jsx';
import { PrinterCalibration } from './components/PrinterCalibration.jsx';

const ONBOARDING_FLAG_KEY = 'sulat_onboarding_v3_done';

export function App() {
  const [showSplash, setShowSplash] = useState(true);
  const [activeTab, setActiveTab] = useState('notes');
  const [fontStudioMode, setFontStudioMode] = useState('template');
  const [showOnboarding, setShowOnboarding] = useState(() => {
    try {
      return window.localStorage.getItem(ONBOARDING_FLAG_KEY) !== '1';
    } catch {
      return true;
    }
  });

  // PWA install prompt handling
  const [installPromptEvent, setInstallPromptEvent] = useState(null);
  const [showInstallModal, setShowInstallModal] = useState(false);

  useEffect(() => {
    const onBeforeInstall = (e) => {
      e.preventDefault();
      setInstallPromptEvent(e);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    return () => window.removeEventListener('beforeinstallprompt', onBeforeInstall);
  }, []);

  const handleInstallPwa = async () => {
    if (installPromptEvent) {
      installPromptEvent.prompt();
      const choice = await installPromptEvent.userChoice;
      if (choice?.outcome === 'accepted') {
        showToast('Sulat installed to your device.');
      }
      setInstallPromptEvent(null);
      return;
    }
    setShowInstallModal(true);
  };

  const [user, setUser] = useState(null);
  const [authReady, setAuthReady] = useState(false);
  const [authBanner, setAuthBanner] = useState(null);

  // Synced Firestore data
  const [savedNotes, setSavedNotes] = useState([]);
  const [savedFonts, setSavedFonts] = useState([]);
  const [savedCalibrations, setSavedCalibrations] = useState([]);
  const [savedScans, setSavedScans] = useState([]);
  const [compiledFontMap, setCompiledFontMap] = useState({});

  // Active working editor states
  const [currentNote, setCurrentNote] = useState({
    ...SAMPLE_LECTURE_NOTE,
    id: null,
    canvasElements: [],
    canvasJson: '[]'
  });
  const [currentCalibration, setCurrentCalibration] = useState(
    createDefaultCalibration('yellow_legal')
  );

  // Saving flags & toast notifications
  const [savingNote, setSavingNote] = useState(false);
  const [savingFont, setSavingFont] = useState(false);
  const [savingCalibration, setSavingCalibration] = useState(false);
  const [savingScan, setSavingScan] = useState(false);
  const [toast, setToast] = useState(null);

  const showToast = (message, isError = false) => {
    setToast({ message, isError, id: Date.now() });
  };

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4200);
    return () => clearTimeout(t);
  }, [toast]);

  // Auth listener + strictly authenticated Firestore subscriptions
  useEffect(() => {
    let unsubNotes = null;
    let unsubFonts = null;
    let unsubCals = null;
    let unsubScans = null;

    const cleanupSubs = () => {
      unsubNotes?.();
      unsubFonts?.();
      unsubCals?.();
      unsubScans?.();
      unsubNotes = unsubFonts = unsubCals = unsubScans = null;
    };

    const unsubAuth = onAuthStateChanged(auth, (nextUser) => {
      cleanupSubs();
      setUser(nextUser);
      setAuthReady(true);

      if (!nextUser) {
        setSavedNotes([]);
        setSavedFonts([]);
        setSavedCalibrations([]);
        setSavedScans([]);
        return;
      }

      setAuthBanner(null);

      unsubNotes = subscribeOwnerCollection('notes', nextUser.uid, setSavedNotes);
      unsubFonts = subscribeOwnerCollection('fonts', nextUser.uid, setSavedFonts);
      unsubCals = subscribeOwnerCollection('calibrations', nextUser.uid, setSavedCalibrations);
      unsubScans = subscribeOwnerCollection('scans', nextUser.uid, setSavedScans);
    });

    return () => {
      cleanupSubs();
      unsubAuth();
    };
  }, []);

  // Dynamically compile & register every saved custom handwriting font into document.fonts
  useEffect(() => {
    let cancelled = false;
    async function loadSavedFonts() {
      const nextMap = {};
      for (const f of savedFonts) {
        try {
          const parsedGlyphs =
            typeof f.glyphsJson === 'string' ? JSON.parse(f.glyphsJson) : {};
          const { cssFamily } = await registerCustomFontFace(f.id, {
            name: f.name,
            glyphs: parsedGlyphs,
            letterSpacing: f.letterSpacing ?? 0,
            slantDeg: f.slantDeg ?? 0,
            strokeWeight: f.strokeWeight ?? 1.0,
            baselineOffset: f.baselineOffset ?? 0
          });
          nextMap[f.id] = cssFamily;
        } catch (err) {
          console.error(`Failed to register font ${f.name}:`, err);
        }
      }
      if (!cancelled) setCompiledFontMap(nextMap);
    }
    if (savedFonts.length > 0) {
      loadSavedFonts();
    } else {
      setCompiledFontMap({});
    }
    return () => {
      cancelled = true;
    };
  }, [savedFonts]);

  const allFonts = useMemo(() => {
    const customList = savedFonts
      .filter((f) => compiledFontMap[f.id])
      .map((f) => ({
        id: f.id,
        name: f.name,
        cssFamily: compiledFontMap[f.id],
        isCustom: true,
        sizeMultiplier: 1.08,
        baselineBiasMm: -0.35
      }));
    return [...customList, ...BUILTIN_FONTS];
  }, [savedFonts, compiledFontMap]);

  const dismissOnboarding = () => {
    try {
      window.localStorage.setItem(ONBOARDING_FLAG_KEY, '1');
    } catch {
      // ignore
    }
    setShowOnboarding(false);
  };

  const handleCompleteOnboarding = ({ paperPreset, startPath }) => {
    dismissOnboarding();
    if (paperPreset) {
      const cal = createDefaultCalibration(paperPreset);
      setCurrentNote((prev) => ({
        ...prev,
        paperPreset,
        marginTopMm: cal.marginTopMm,
        marginBottomMm: cal.marginBottomMm,
        marginLeftMm: cal.marginLeftMm,
        marginRightMm: cal.marginRightMm,
        lineSpacingMm: cal.lineSpacingMm
      }));
      setCurrentCalibration(cal);
    }
    if (startPath === 'fonts_template') {
      setFontStudioMode('template');
      setActiveTab('fonts');
    } else if (startPath === 'fonts_notes') {
      setFontStudioMode('notes');
      setActiveTab('fonts');
    } else if (startPath === 'calibration') {
      setActiveTab('calibration');
    } else {
      setActiveTab('notes');
    }
    showToast('Sulat is ready for your paper format.');
  };

  const ensureSignedIn = async () => {
    if (auth.currentUser) return auth.currentUser;
    try {
      const res = await signInWithGoogle();
      if (res.redirected) return null;
      if (res.popupBlocked) {
        setAuthBanner({
          message:
            'Sign-in popup could not complete inside this embedded preview. Open Sulat in a standalone browser tab to sign in with Google.',
          standaloneUrl: res.standaloneUrl
        });
        return null;
      }
      return res.user;
    } catch (err) {
      showToast(err?.message || 'Google Sign-In failed.', true);
      return null;
    }
  };

  const handleManualSignIn = async () => {
    const u = await ensureSignedIn();
    if (u) showToast(`Signed in as ${u.displayName || u.email}`);
  };

  const handleSignOut = async () => {
    await signOutUser();
    showToast('Signed out.');
  };

  const handleSaveNote = async (noteOverride = null) => {
    const targetNote = noteOverride || currentNote;
    const activeUser = await ensureSignedIn();
    if (!activeUser) return;
    setSavingNote(true);
    try {
      const saved = await saveNoteDoc(activeUser.uid, {
        ...targetNote,
        calibrationId: currentCalibration?.id || ''
      });
      setCurrentNote(saved);
      showToast('Note saved to your notebook.');
    } catch (err) {
      showToast(err?.message || 'Failed to save note.', true);
    } finally {
      setSavingNote(false);
    }
  };

  const handleDeleteNote = async (noteId) => {
    try {
      await deleteNoteDoc(noteId);
      if (currentNote.id === noteId) {
        setCurrentNote({
          ...SAMPLE_LECTURE_NOTE,
          id: null,
          title: 'Untitled Note',
          content: '',
          canvasElements: [],
          canvasJson: '[]'
        });
      }
      showToast('Note deleted.');
    } catch (err) {
      showToast(err?.message || 'Failed to delete note.', true);
    }
  };

  const handleSaveFont = async (fontData) => {
    const activeUser = await ensureSignedIn();
    if (!activeUser) return null;
    setSavingFont(true);
    try {
      const saved = await saveFontDoc(activeUser.uid, fontData);
      showToast(`Saved custom font "${saved.name}". Ready to use in Notes Studio.`);
      return saved;
    } catch (err) {
      showToast(err?.message || 'Failed to save font.', true);
      return null;
    } finally {
      setSavingFont(false);
    }
  };

  const handleDeleteFont = async (fontId) => {
    try {
      await deleteFontDoc(fontId);
      if (currentNote.fontId === fontId) {
        setCurrentNote((prev) => ({ ...prev, fontId: 'builtin_kalam' }));
      }
      showToast('Custom font removed.');
    } catch (err) {
      showToast(err?.message || 'Failed to delete font.', true);
    }
  };

  const handleSaveCalibration = async () => {
    const activeUser = await ensureSignedIn();
    if (!activeUser) return;
    setSavingCalibration(true);
    try {
      const saved = await saveCalibrationDoc(activeUser.uid, currentCalibration);
      setCurrentCalibration(saved);
      showToast(`Saved printer calibration "${saved.name}".`);
    } catch (err) {
      showToast(err?.message || 'Failed to save calibration profile.', true);
    } finally {
      setSavingCalibration(false);
    }
  };

  const handleDeleteCalibration = async (calId) => {
    try {
      await deleteCalibrationDoc(calId);
      if (currentCalibration.id === calId) {
        setCurrentCalibration(createDefaultCalibration('yellow_legal'));
      }
      showToast('Calibration profile deleted.');
    } catch (err) {
      showToast(err?.message || 'Failed to delete calibration profile.', true);
    }
  };

  const handleSelectCalibrationById = (calId) => {
    if (!calId) {
      setCurrentCalibration(createDefaultCalibration(currentNote.paperPreset));
      return;
    }
    const found = savedCalibrations.find((c) => c.id === calId);
    if (found) {
      setCurrentCalibration(found);
      setCurrentNote((prev) => ({
        ...prev,
        paperPreset: found.paperPreset,
        calibrationId: found.id,
        marginTopMm: found.marginTopMm,
        marginBottomMm: found.marginBottomMm,
        marginLeftMm: found.marginLeftMm,
        marginRightMm: found.marginRightMm,
        lineSpacingMm: found.lineSpacingMm
      }));
    }
  };

  const handleSaveScan = async (scanData) => {
    const activeUser = await ensureSignedIn();
    if (!activeUser) return;
    setSavingScan(true);
    try {
      await saveScanDoc(activeUser.uid, scanData);
      showToast('Parsed scan saved.');
    } catch (err) {
      showToast(err?.message || 'Failed to save scan.', true);
    } finally {
      setSavingScan(false);
    }
  };

  const handleDeleteScan = async (scanId) => {
    try {
      await deleteScanDoc(scanId);
      showToast('Scan deleted.');
    } catch (err) {
      showToast(err?.message || 'Failed to delete scan.', true);
    }
  };

  const handleSendScanToNotes = ({ title, content }) => {
    setCurrentNote((prev) => ({
      ...prev,
      id: null,
      title: title || 'Scanned Lecture Notes',
      content
    }));
    setActiveTab('notes');
    showToast('Loaded parsed notes into Notes Studio.');
  };

  return (
    <div className="app-shell">
      {showSplash && <LaunchSplash onDone={() => setShowSplash(false)} />}

      <header className="topbar">
        <a
          href="#notes"
          className="brand-lockup"
          onClick={(e) => {
            e.preventDefault();
            setActiveTab('notes');
          }}
        >
          <SulatLogo size={34} />
          <div className="brand-wordmark">
            <span className="brand-name">Sulat</span>
            <span className="brand-tagline">Handwriting Studio</span>
          </div>
        </a>

        <nav className="main-nav" aria-label="Primary workspaces">
          <button
            id="tab-notes"
            type="button"
            className={`nav-tab ${activeTab === 'notes' ? 'active' : ''}`}
            onClick={() => setActiveTab('notes')}
          >
            <FileText size={15} />
            Notes
            {savedNotes.length > 0 && <span className="nav-badge">{savedNotes.length}</span>}
          </button>

          <button
            id="tab-fonts"
            type="button"
            className={`nav-tab ${activeTab === 'fonts' ? 'active' : ''}`}
            onClick={() => setActiveTab('fonts')}
          >
            <PenTool size={15} />
            Font Studio
            {savedFonts.length > 0 && <span className="nav-badge">{savedFonts.length}</span>}
          </button>

          <button
            id="tab-scanner"
            type="button"
            className={`nav-tab ${activeTab === 'scanner' ? 'active' : ''}`}
            onClick={() => setActiveTab('scanner')}
          >
            <ScanLine size={15} />
            Scanner
          </button>

          <button
            id="tab-calibration"
            type="button"
            className={`nav-tab ${activeTab === 'calibration' ? 'active' : ''}`}
            onClick={() => setActiveTab('calibration')}
          >
            <Crosshair size={15} />
            Calibration
          </button>
        </nav>

        <div className="topbar-actions">
          <button
            id="btn-install-app"
            type="button"
            className="btn btn-sm btn-ghost"
            onClick={handleInstallPwa}
            title="Install or download Sulat"
          >
            <Download size={14} /> Get App
          </button>

          <button
            id="btn-open-guide"
            type="button"
            className="btn btn-sm btn-ghost"
            onClick={() => setShowOnboarding(true)}
            title="Open onboarding guide"
          >
            <Compass size={14} /> Guide
          </button>

          {authReady && user ? (
            <>
              <div className="user-chip">
                {user.photoURL ? (
                  <img
                    src={user.photoURL}
                    alt={user.displayName || 'User'}
                    className="user-avatar"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <span className="user-avatar">
                    {(user.displayName || user.email || 'U')[0].toUpperCase()}
                  </span>
                )}
                <span>{user.displayName?.split(' ')[0] || user.email}</span>
              </div>
              <button
                id="btn-signout"
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={handleSignOut}
                title="Sign out"
              >
                <LogOut size={14} /> Sign Out
              </button>
            </>
          ) : (
            <button
              id="btn-signin"
              type="button"
              className="btn btn-sm btn-primary"
              onClick={handleManualSignIn}
            >
              <LogIn size={14} /> Sign in
            </button>
          )}
        </div>
      </header>

      {authBanner && (
        <div className="status-banner" role="alert">
          <span>{authBanner.message}</span>
          <a
            href={authBanner.standaloneUrl || getStandaloneSignInUrl()}
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-sm btn-primary"
          >
            <ExternalLink size={14} /> Open in Browser to Sign In
          </a>
        </div>
      )}

      <main className="workspace">
        {activeTab === 'notes' && (
          <NotesStudio
            note={currentNote}
            onChangeNote={setCurrentNote}
            savedNotes={savedNotes}
            onSelectNote={(n) => {
              setCurrentNote(n);
              if (n.calibrationId) handleSelectCalibrationById(n.calibrationId);
            }}
            onNewNote={() =>
              setCurrentNote({
                ...SAMPLE_LECTURE_NOTE,
                id: null,
                title: 'Untitled Lecture Note',
                content: '',
                canvasElements: [],
                canvasJson: '[]'
              })
            }
            onSaveNote={handleSaveNote}
            onDeleteNote={handleDeleteNote}
            savingNote={savingNote}
            allFonts={allFonts}
            calibrations={savedCalibrations}
            activeCalibration={currentCalibration}
            onSelectCalibration={handleSelectCalibrationById}
            onOpenCalibrationTab={() => setActiveTab('calibration')}
            onOpenFontStudioTab={() => setActiveTab('fonts')}
            onNotify={showToast}
          />
        )}

        {activeTab === 'fonts' && (
          <FontStudio
            initialCaptureMode={fontStudioMode}
            savedFonts={savedFonts}
            onSaveFont={handleSaveFont}
            onDeleteFont={handleDeleteFont}
            onUseFontInNotes={(fontId) => {
              setCurrentNote((prev) => ({ ...prev, fontId }));
              setActiveTab('notes');
              showToast('Switched Notes Studio to your custom handwriting font.');
            }}
            savingFont={savingFont}
            onNotify={showToast}
          />
        )}

        {activeTab === 'scanner' && (
          <ParsingScanner
            savedScans={savedScans}
            onSaveScan={handleSaveScan}
            onDeleteScan={handleDeleteScan}
            onSendToNotes={handleSendScanToNotes}
            savingScan={savingScan}
            onNotify={showToast}
          />
        )}

        {activeTab === 'calibration' && (
          <PrinterCalibration
            calibration={currentCalibration}
            onChangeCalibration={setCurrentCalibration}
            savedCalibrations={savedCalibrations}
            onSelectCalibration={handleSelectCalibrationById}
            onSaveCalibration={handleSaveCalibration}
            onDeleteCalibration={handleDeleteCalibration}
            onApplyToNotes={() => {
              setCurrentNote((prev) => ({
                ...prev,
                paperPreset: currentCalibration.paperPreset,
                calibrationId: currentCalibration.id || '',
                marginTopMm: currentCalibration.marginTopMm,
                marginBottomMm: currentCalibration.marginBottomMm,
                marginLeftMm: currentCalibration.marginLeftMm,
                marginRightMm: currentCalibration.marginRightMm,
                lineSpacingMm: currentCalibration.lineSpacingMm
              }));
              setActiveTab('notes');
              showToast('Calibration & margins applied to Notes Studio.');
            }}
            savingCalibration={savingCalibration}
            onNotify={showToast}
          />
        )}
      </main>

      {/* Mobile iOS HIG Frosted Bottom Tab Bar */}
      <nav className="mobile-tabbar" aria-label="Mobile navigation">
        <button
          type="button"
          className={`mobile-tab-btn ${activeTab === 'notes' ? 'active' : ''}`}
          onClick={() => setActiveTab('notes')}
        >
          <FileText size={19} strokeWidth={activeTab === 'notes' ? 2.2 : 1.75} />
          <span>Notes</span>
        </button>
        <button
          type="button"
          className={`mobile-tab-btn ${activeTab === 'fonts' ? 'active' : ''}`}
          onClick={() => setActiveTab('fonts')}
        >
          <PenTool size={19} strokeWidth={activeTab === 'fonts' ? 2.2 : 1.75} />
          <span>Fonts</span>
        </button>
        <button
          type="button"
          className={`mobile-tab-btn ${activeTab === 'scanner' ? 'active' : ''}`}
          onClick={() => setActiveTab('scanner')}
        >
          <ScanLine size={19} strokeWidth={activeTab === 'scanner' ? 2.2 : 1.75} />
          <span>Scanner</span>
        </button>
        <button
          type="button"
          className={`mobile-tab-btn ${activeTab === 'calibration' ? 'active' : ''}`}
          onClick={() => setActiveTab('calibration')}
        >
          <Crosshair size={19} strokeWidth={activeTab === 'calibration' ? 2.2 : 1.75} />
          <span>Calibrate</span>
        </button>
      </nav>

      {/* Proper Full-Screen Animated iOS Onboarding */}
      {!showSplash && showOnboarding && (
        <OnboardingModal
          initialPaperPreset={currentNote.paperPreset}
          user={user}
          canInstallPwa={Boolean(installPromptEvent)}
          onInstallPwa={handleInstallPwa}
          onSignIn={handleManualSignIn}
          onComplete={handleCompleteOnboarding}
          onSkip={dismissOnboarding}
        />
      )}

      {/* Install / Download Sulat Modal */}
      {showInstallModal && (
        <div className="onboarding-backdrop" role="dialog" aria-modal="true" onClick={() => setShowInstallModal(false)}>
          <div className="onboarding-sheet" style={{ maxWidth: 440 }} onClick={(e) => e.stopPropagation()}>
            <div className="onboarding-body">
              <div style={{ marginBottom: 12 }}>
                <SulatLogo size={42} />
              </div>
              <div className="onboarding-kicker">Install &amp; Download</div>
              <h2 className="onboarding-title" style={{ fontSize: '1.35rem' }}>
                Get Sulat on any device
              </h2>
              <p className="onboarding-desc" style={{ marginBottom: 14 }}>
                Sulat runs as an installable standalone app on iOS, Android, macOS, and Windows — or download the complete source package.
              </p>

              <div className="onboarding-list" style={{ marginBottom: 16 }}>
                <div className="onboarding-option" style={{ cursor: 'default' }}>
                  <div>
                    <div className="onboarding-option-title">iPhone / iPad (iOS Safari)</div>
                    <div className="onboarding-option-sub">
                      Tap <strong>Share</strong> → <strong>Add to Home Screen</strong> for the full iOS launch experience.
                    </div>
                  </div>
                </div>
                <div className="onboarding-option" style={{ cursor: 'default' }}>
                  <div>
                    <div className="onboarding-option-title">Windows / Mac / Android (Chrome &amp; Edge)</div>
                    <div className="onboarding-option-sub">
                      Click the <strong>Install App</strong> icon in the address bar to install Sulat natively.
                    </div>
                  </div>
                </div>
              </div>

              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <a
                  href="https://github.com/kaeyoo/sulat/archive/refs/heads/main.zip"
                  className="btn btn-primary"
                  style={{ flex: 1 }}
                  download
                >
                  <Download size={14} /> Download Source (.zip)
                </a>
                <button type="button" className="btn" onClick={() => setShowInstallModal(false)}>
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div className={`toast-bar ${toast.isError ? 'error' : ''}`} role="status">
          {toast.message}
        </div>
      )}
    </div>
  );
}
