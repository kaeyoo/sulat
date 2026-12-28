import React, { useEffect, useMemo, useState } from 'react';
import {
  FileText,
  PenTool,
  Settings,
  ExternalLink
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
import { LaunchSplash } from './components/LaunchSplash.jsx';
import { OnboardingModal } from './components/OnboardingModal.jsx';
import { SettingsModal } from './components/SettingsModal.jsx';
import { NotesHome } from './components/NotesHome.jsx';
import { NotesStudio } from './components/NotesStudio.jsx';
import { FontStudio } from './components/FontStudio.jsx';

const ONBOARDING_FLAG_KEY = 'sulat_onboarding_v3_done';
const THEME_STORAGE_KEY = 'sulat_theme_mode';
const TRASH_STORAGE_KEY = 'sulat_deleted_notes_v1';
const DEFAULT_PAPER_KEY = 'sulat_default_paper_v1';
const TRASH_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

function detectStandaloneApp() {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia?.('(display-mode: standalone)')?.matches ||
    window.navigator?.standalone === true
  );
}

export function App() {
  const [showSplash, setShowSplash] = useState(true);
  const [activeTab, setActiveTab] = useState('notes'); // 'notes' | 'fonts'
  const [isEditingNote, setIsEditingNote] = useState(false); // false = Apple Notes Home, true = Note Studio
  const [studioInspectorTab, setStudioInspectorTab] = useState('text');
  const [fontStudioMode, setFontStudioMode] = useState('template');
  const [showSettings, setShowSettings] = useState(false);
  const [themeMode, setThemeMode] = useState(() => {
    try {
      const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
      if (saved === 'light' || saved === 'dark' || saved === 'system') return saved;
    } catch {
      // ignore
    }
    return 'light';
  });

  const [defaultPaper, setDefaultPaper] = useState(() => {
    try {
      const raw = window.localStorage.getItem(DEFAULT_PAPER_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed?.paperPreset) return parsed;
      }
    } catch {
      // ignore
    }
    return { paperPreset: 'yellow_legal', yellowPadBrand: 'victory' };
  });

  const [deletedNotes, setDeletedNotes] = useState(() => {
    try {
      const raw = window.localStorage.getItem(TRASH_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          const cutoff = Date.now() - TRASH_RETENTION_MS;
          return parsed.filter((n) => (n.deletedAt || 0) >= cutoff);
        }
      }
    } catch {
      // ignore
    }
    return [];
  });

  useEffect(() => {
    try {
      window.localStorage.setItem(DEFAULT_PAPER_KEY, JSON.stringify(defaultPaper));
    } catch {
      // ignore
    }
  }, [defaultPaper]);

  useEffect(() => {
    try {
      window.localStorage.setItem(TRASH_STORAGE_KEY, JSON.stringify(deletedNotes));
    } catch {
      // ignore
    }
  }, [deletedNotes]);

  useEffect(() => {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, themeMode);
    } catch {
      // ignore
    }
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    const apply = () => {
      const resolved = themeMode === 'system' ? (mq?.matches ? 'dark' : 'light') : themeMode;
      document.documentElement.dataset.theme = resolved;
      const meta = document.querySelector('meta[name="theme-color"]');
      if (meta) meta.setAttribute('content', resolved === 'dark' ? '#000000' : '#f5f5f7');
    };
    apply();
    if (themeMode === 'system' && mq?.addEventListener) {
      mq.addEventListener('change', apply);
      return () => mq.removeEventListener('change', apply);
    }
    return undefined;
  }, [themeMode]);

  const [showOnboarding, setShowOnboarding] = useState(() => {
    try {
      return window.localStorage.getItem(ONBOARDING_FLAG_KEY) !== '1';
    } catch {
      return true;
    }
  });

  const [isStandaloneApp, setIsStandaloneApp] = useState(() => detectStandaloneApp());
  const [installPromptEvent, setInstallPromptEvent] = useState(null);

  useEffect(() => {
    const onBeforeInstall = (e) => {
      e.preventDefault();
      setInstallPromptEvent(e);
    };
    const onInstalled = () => {
      setIsStandaloneApp(true);
      setInstallPromptEvent(null);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  const handleInstallPwa = async () => {
    if (installPromptEvent) {
      installPromptEvent.prompt();
      const choice = await installPromptEvent.userChoice;
      if (choice?.outcome === 'accepted') {
        setIsStandaloneApp(true);
        showToast('Sulat installed to your device.');
      }
      setInstallPromptEvent(null);
      return;
    }
    showToast('To install: use Share → Add to Home Screen on iOS, or Install App in Chrome/Edge.');
  };

  const [user, setUser] = useState(null);
  const [authBanner, setAuthBanner] = useState(null);

  const [savedNotes, setSavedNotes] = useState([]);
  const [savedFonts, setSavedFonts] = useState([]);
  const [savedCalibrations, setSavedCalibrations] = useState([]);
  const [savedScans, setSavedScans] = useState([]);
  const [compiledFontMap, setCompiledFontMap] = useState({});

  const [currentNote, setCurrentNote] = useState({
    ...SAMPLE_LECTURE_NOTE,
    id: null,
    canvasElements: [],
    canvasJson: '[]'
  });
  const [currentCalibration, setCurrentCalibration] = useState(
    createDefaultCalibration('yellow_legal')
  );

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

  // Compile & register every saved custom handwriting font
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
    } else if (startPath === 'calibration') {
      setStudioInspectorTab('paper');
      setActiveTab('notes');
      setIsEditingNote(true);
    } else {
      setActiveTab('notes');
      setIsEditingNote(false);
    }
    showToast('Sulat is ready.');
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

  const handleCreateNewNote = () => {
    const today = new Date().toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric'
    });
    const presetId = defaultPaper?.paperPreset || currentCalibration?.paperPreset || 'yellow_legal';
    const brandId = defaultPaper?.yellowPadBrand || 'victory';
    const cal = createDefaultCalibration(presetId);
    const initCanvas = [
      {
        id: 'style_meta',
        type: 'style_meta',
        textAlign: 'left',
        textUnderline: false,
        textStrike: false,
        charSpacing: 0,
        yellowPadBrand: brandId,
        padNo: ''
      }
    ];
    setCurrentNote({
      ...SAMPLE_LECTURE_NOTE,
      id: null,
      title: 'Untitled Note',
      subject: '',
      studentName: user?.displayName || '',
      section: '',
      noteDate: today,
      content: '',
      paperPreset: presetId,
      marginTopMm: cal.marginTopMm,
      marginBottomMm: cal.marginBottomMm,
      marginLeftMm: cal.marginLeftMm,
      marginRightMm: cal.marginRightMm,
      lineSpacingMm: cal.lineSpacingMm,
      canvasElements: initCanvas,
      canvasJson: JSON.stringify(initCanvas)
    });
    setStudioInspectorTab('text');
    setActiveTab('notes');
    setIsEditingNote(true);
  };

  const handleOpenSampleNote = () => {
    setCurrentNote({
      ...SAMPLE_LECTURE_NOTE,
      id: null,
      canvasElements: [],
      canvasJson: '[]'
    });
    setStudioInspectorTab('text');
    setActiveTab('notes');
    setIsEditingNote(true);
  };

  const handleOpenSavedNote = (n) => {
    setCurrentNote(n);
    if (n.calibrationId) handleSelectCalibrationById(n.calibrationId);
    setStudioInspectorTab('text');
    setActiveTab('notes');
    setIsEditingNote(true);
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
      showToast('Note saved.');
    } catch (err) {
      showToast(err?.message || 'Failed to save note.', true);
    } finally {
      setSavingNote(false);
    }
  };

  const handleDeleteNote = async (noteId) => {
    const target = savedNotes.find((n) => n.id === noteId);
    try {
      await deleteNoteDoc(noteId);
      if (target) {
        const snapshot = {
          ...target,
          trashId: `trash_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          deletedAt: Date.now()
        };
        setDeletedNotes((prev) => [snapshot, ...prev.slice(0, 49)]);
      }
      if (currentNote.id === noteId) {
        setIsEditingNote(false);
      }
      showToast('Moved to Recently Deleted.');
    } catch (err) {
      showToast(err?.message || 'Failed to delete note.', true);
    }
  };

  const handleRestoreDeletedNote = async (deletedItem) => {
    const { trashId, deletedAt, id, createdAt, updatedAt, ...rest } = deletedItem;
    setDeletedNotes((prev) => prev.filter((n) => n.trashId !== trashId));
    if (auth.currentUser) {
      try {
        const restored = await saveNoteDoc(auth.currentUser.uid, {
          ...rest,
          id: null
        });
        setCurrentNote(restored);
        setShowSettings(false);
        setActiveTab('notes');
        setIsEditingNote(true);
        showToast(`Restored "${restored.title || 'Note'}".`);
        return;
      } catch (err) {
        showToast(err?.message || 'Restored into editor (Sign in to sync).');
      }
    }
    setCurrentNote({ ...rest, id: null });
    setShowSettings(false);
    setActiveTab('notes');
    setIsEditingNote(true);
    showToast(`Restored "${rest.title || 'Note'}" into Studio.`);
  };

  const handlePermanentDeleteNote = (trashId) => {
    setDeletedNotes((prev) => prev.filter((n) => n.trashId !== trashId));
    showToast('Permanently deleted.');
  };

  const handleEmptyTrash = () => {
    setDeletedNotes([]);
    showToast('Recently Deleted emptied.');
  };

  const handleExportBackup = () => {
    const payload = {
      app: 'Sulat',
      exportedAt: new Date().toISOString(),
      notes: savedNotes,
      deletedNotes
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sulat-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast(`Exported ${savedNotes.length} notes backup.`);
  };

  const handleSaveFont = async (fontData) => {
    const activeUser = await ensureSignedIn();
    if (!activeUser) return null;
    setSavingFont(true);
    try {
      const saved = await saveFontDoc(activeUser.uid, fontData);
      showToast(`Saved custom font "${saved.name}".`);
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

  const handleSaveCalibration = async (calOverride = null) => {
    const targetCal = calOverride || currentCalibration;
    const activeUser = await ensureSignedIn();
    if (!activeUser) return;
    setSavingCalibration(true);
    try {
      const saved = await saveCalibrationDoc(activeUser.uid, targetCal);
      setCurrentCalibration(saved);
      showToast(`Saved printer profile "${saved.name}".`);
    } catch (err) {
      showToast(err?.message || 'Failed to save printer profile.', true);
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
      showToast('Printer profile deleted.');
    } catch (err) {
      showToast(err?.message || 'Failed to delete printer profile.', true);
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
      showToast('Scan saved.');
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

  // Native iOS module name in the top-left (no logo clutter!)
  const moduleTitle =
    activeTab === 'fonts' ? 'My Font' : isEditingNote ? 'Studio' : 'Notes';

  return (
    <div className="app-shell">
      {showSplash && <LaunchSplash onDone={() => setShowSplash(false)} />}

      {/* Pure Apple HIG Header: shown on Notes Home and My Font (hidden inside Note Studio so only < Notes | Title | Settings appears) */}
      {!(activeTab === 'notes' && isEditingNote) && (
        <header className="topbar">
          <div className="ios-module-title">{moduleTitle}</div>

          <div className="topbar-actions">
            <button
              id="btn-open-settings"
              type="button"
              className="apple-icon-btn ios-header-gear"
              onClick={() => setShowSettings(true)}
              title="Settings"
              aria-label="Open Settings"
            >
              <Settings size={17} strokeWidth={1.9} />
            </button>
          </div>
        </header>
      )}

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

      <main className={`workspace ${activeTab === 'notes' && isEditingNote ? 'workspace-editor' : ''}`}>
        {activeTab === 'notes' && !isEditingNote && (
          <NotesHome
            user={user}
            notes={savedNotes}
            onOpenNote={handleOpenSavedNote}
            onCreateNewNote={handleCreateNewNote}
            onOpenSampleNote={handleOpenSampleNote}
            onDeleteNote={handleDeleteNote}
          />
        )}

        {activeTab === 'notes' && isEditingNote && (
          <NotesStudio
            initialInspectorTab={studioInspectorTab}
            onBackToHome={() => setIsEditingNote(false)}
            onOpenSettings={() => setShowSettings(true)}
            note={currentNote}
            onChangeNote={setCurrentNote}
            onSaveNote={handleSaveNote}
            savingNote={savingNote}
            allFonts={allFonts}
            calibrations={savedCalibrations}
            activeCalibration={currentCalibration}
            onChangeCalibration={setCurrentCalibration}
            onSelectCalibration={handleSelectCalibrationById}
            onSaveCalibration={handleSaveCalibration}
            onDeleteCalibration={handleDeleteCalibration}
            savingCalibration={savingCalibration}
            savedScans={savedScans}
            onSaveScan={handleSaveScan}
            onDeleteScan={handleDeleteScan}
            savingScan={savingScan}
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
              setIsEditingNote(true);
              showToast('Applied your custom handwriting font.');
            }}
            savingFont={savingFont}
            onNotify={showToast}
          />
        )}
      </main>

      {/* Apple HIG Floating iOS Glass Bottom Pill Tab Bar (hidden while editing a note so paper & tools stay unobstructed) */}
      {!(activeTab === 'notes' && isEditingNote) && (
        <nav className="ios-floating-tabbar" aria-label="Primary navigation">
          <button
            id="tab-notes"
            type="button"
            className={`ios-float-tab ${activeTab === 'notes' ? 'active' : ''}`}
            onClick={() => {
              setActiveTab('notes');
              setIsEditingNote(false);
            }}
          >
            <FileText size={17} strokeWidth={activeTab === 'notes' ? 2.2 : 1.75} />
            <span>Notes</span>
            {savedNotes.length > 0 && <span className="ios-float-badge">{savedNotes.length}</span>}
          </button>
          <button
            id="tab-fonts"
            type="button"
            className={`ios-float-tab ${activeTab === 'fonts' ? 'active' : ''}`}
            onClick={() => setActiveTab('fonts')}
          >
            <PenTool size={17} strokeWidth={activeTab === 'fonts' ? 2.2 : 1.75} />
            <span>My Font</span>
            {savedFonts.length > 0 && <span className="ios-float-badge">{savedFonts.length}</span>}
          </button>
        </nav>
      )}

      {!showSplash && showOnboarding && (
        <OnboardingModal
          initialPaperPreset={currentNote.paperPreset}
          user={user}
          canInstallPwa={!isStandaloneApp && Boolean(installPromptEvent)}
          onInstallPwa={handleInstallPwa}
          onSignIn={handleManualSignIn}
          onComplete={handleCompleteOnboarding}
          onSkip={dismissOnboarding}
        />
      )}

      {showSettings && (
        <SettingsModal
          user={user}
          themeMode={themeMode}
          onChangeThemeMode={setThemeMode}
          defaultPaper={defaultPaper}
          onChangeDefaultPaper={setDefaultPaper}
          deletedNotes={deletedNotes}
          onRestoreDeletedNote={handleRestoreDeletedNote}
          onPermanentDeleteNote={handlePermanentDeleteNote}
          onEmptyTrash={handleEmptyTrash}
          onExportBackup={handleExportBackup}
          noteCount={savedNotes.length}
          fontCount={savedFonts.length}
          isStandaloneApp={isStandaloneApp}
          canInstallPwa={Boolean(installPromptEvent)}
          onSignIn={handleManualSignIn}
          onSignOut={handleSignOut}
          onReplayGuide={() => setShowOnboarding(true)}
          onInstallPwa={handleInstallPwa}
          onClose={() => setShowSettings(false)}
        />
      )}

      {toast && (
        <div className={`toast-bar ${toast.isError ? 'error' : ''}`} role="status">
          {toast.message}
        </div>
      )}
    </div>
  );
}
