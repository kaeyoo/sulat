import {
  collection,
  doc,
  addDoc,
  setDoc,
  deleteDoc,
  query,
  where,
  onSnapshot
} from 'firebase/firestore';
import { db, OperationType, handleFirestoreError } from './firebase.js';
import {
  validateNote,
  validateFont,
  validateCalibration,
  validateScan
} from './validation.js';
import { PAPER_PRESETS } from './paperPresets.js';

function sortByUpdatedDesc(items) {
  return [...items].sort((a, b) => (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0));
}

export function subscribeOwnerCollection(collectionName, uid, onData, onError) {
  const q = query(collection(db, collectionName), where('ownerId', '==', uid));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      onData(sortByUpdatedDesc(items));
    },
    (err) => {
      if (onError) onError(err);
      handleFirestoreError(err, OperationType.LIST, collectionName);
    }
  );
}

export async function saveNoteDoc(uid, note) {
  const preset = PAPER_PRESETS[note.paperPreset] || PAPER_PRESETS.yellow_legal;
  const check = validateNote(note, preset.paperWidthMm, preset.paperHeightMm);
  if (!check.valid) {
    throw new Error(check.firstError || 'Please fix validation errors before saving your note.');
  }

  const now = Date.now();
  const canvasJson =
    typeof note.canvasJson === 'string'
      ? note.canvasJson
      : JSON.stringify(Array.isArray(note.canvasElements) ? note.canvasElements : []);

  const payload = {
    ownerId: uid,
    title: String(note.title || '').trim().slice(0, 140),
    subject: String(note.subject || '').trim().slice(0, 80),
    studentName: String(note.studentName || '').trim().slice(0, 80),
    section: String(note.section || '').trim().slice(0, 60),
    noteDate: String(note.noteDate || '').trim().slice(0, 40),
    showHeader: Boolean(note.showHeader),
    content: String(note.content || '').slice(0, 25000),
    fontId: String(note.fontId || 'builtin_kalam').slice(0, 80),
    calibrationId: String(note.calibrationId || '').slice(0, 80),
    paperPreset: PAPER_PRESETS[note.paperPreset] ? note.paperPreset : 'yellow_legal',
    inkColor: /^#[0-9a-fA-F]{6}$/.test(note.inkColor || '') ? note.inkColor : '#111111',
    fontSizePt: clampNum(note.fontSizePt, 8, 36, 14),
    letterSkew: clampNum(note.letterSkew, -20, 20, -5),
    sizeVariance: clampNum(note.sizeVariance, 0, 100, 36),
    jitter: clampNum(note.jitter, 0, 100, 30),
    slantVariance: clampNum(note.slantVariance, 0, 100, 20),
    pressureVariance: clampNum(note.pressureVariance, 0, 100, 20),
    wordSpacing: clampNum(note.wordSpacing, 50, 200, 100),
    marginTopMm: clampNum(note.marginTopMm, 0, 100, preset.marginTopMm),
    marginBottomMm: clampNum(note.marginBottomMm, 0, 100, preset.marginBottomMm),
    marginLeftMm: clampNum(note.marginLeftMm, 0, 100, preset.marginLeftMm),
    marginRightMm: clampNum(note.marginRightMm, 0, 100, preset.marginRightMm),
    lineSpacingMm: clampNum(note.lineSpacingMm, 4, 20, preset.lineSpacingMm),
    canvasJson: canvasJson.slice(0, 200000),
    createdAt: typeof note.createdAt === 'number' ? note.createdAt : now,
    updatedAt: now
  };

  try {
    if (note.id) {
      await setDoc(doc(db, 'notes', note.id), payload);
      return { id: note.id, ...payload };
    }
    const ref = await addDoc(collection(db, 'notes'), payload);
    return { id: ref.id, ...payload };
  } catch (err) {
    handleFirestoreError(err, note.id ? OperationType.UPDATE : OperationType.CREATE, note.id ? `notes/${note.id}` : 'notes');
  }
}

export async function deleteNoteDoc(noteId) {
  try {
    await deleteDoc(doc(db, 'notes', noteId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `notes/${noteId}`);
  }
}

export async function saveFontDoc(uid, fontData) {
  const check = validateFont(fontData);
  if (!check.valid) {
    throw new Error(check.firstError || 'Please fix font validation errors before saving.');
  }

  const now = Date.now();
  const glyphsJson =
    typeof fontData.glyphsJson === 'string'
      ? fontData.glyphsJson
      : JSON.stringify(fontData.glyphs || {});

  const payload = {
    ownerId: uid,
    name: String(fontData.name || '').trim().slice(0, 80),
    sourceType: ['template', 'notes', 'drawn'].includes(fontData.sourceType)
      ? fontData.sourceType
      : 'template',
    glyphCount: clampNum(fontData.glyphCount, 1, 120, 1),
    glyphsJson,
    letterSpacing: clampNum(fontData.letterSpacing, -100, 200, 0),
    slantDeg: clampNum(fontData.slantDeg, -20, 20, 0),
    strokeWeight: clampNum(fontData.strokeWeight, 0.5, 2.0, 1.0),
    baselineOffset: clampNum(fontData.baselineOffset, -200, 200, 0),
    createdAt: typeof fontData.createdAt === 'number' ? fontData.createdAt : now,
    updatedAt: now
  };

  try {
    if (fontData.id) {
      await setDoc(doc(db, 'fonts', fontData.id), payload);
      return { id: fontData.id, ...payload };
    }
    const ref = await addDoc(collection(db, 'fonts'), payload);
    return { id: ref.id, ...payload };
  } catch (err) {
    handleFirestoreError(err, fontData.id ? OperationType.UPDATE : OperationType.CREATE, fontData.id ? `fonts/${fontData.id}` : 'fonts');
  }
}

export async function deleteFontDoc(fontId) {
  try {
    await deleteDoc(doc(db, 'fonts', fontId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `fonts/${fontId}`);
  }
}

export async function saveCalibrationDoc(uid, cal) {
  const check = validateCalibration(cal);
  if (!check.valid) {
    throw new Error(check.firstError || 'Please fix calibration validation errors before saving.');
  }

  const now = Date.now();
  const payload = {
    ownerId: uid,
    name: String(cal.name || '').trim().slice(0, 80),
    printerModel: String(cal.printerModel || '').trim().slice(0, 80),
    paperPreset: PAPER_PRESETS[cal.paperPreset] ? cal.paperPreset : 'yellow_legal',
    paperWidthMm: clampNum(cal.paperWidthMm, 50, 350, 215.9),
    paperHeightMm: clampNum(cal.paperHeightMm, 50, 450, 330.2),
    lineSpacingMm: clampNum(cal.lineSpacingMm, 4, 20, 8.0),
    marginTopMm: clampNum(cal.marginTopMm, 0, 100, 32.0),
    marginBottomMm: clampNum(cal.marginBottomMm, 0, 100, 18.0),
    marginLeftMm: clampNum(cal.marginLeftMm, 0, 100, 28.0),
    marginRightMm: clampNum(cal.marginRightMm, 0, 100, 14.0),
    offsetXMm: clampNum(cal.offsetXMm, -30, 30, 0),
    offsetYMm: clampNum(cal.offsetYMm, -30, 30, 0),
    baselineShiftMm: clampNum(cal.baselineShiftMm, -5, 5, -0.5),
    scaleX: clampNum(cal.scaleX, 90, 110, 100),
    scaleY: clampNum(cal.scaleY, 90, 110, 100),
    rotationDeg: clampNum(cal.rotationDeg, -5, 5, 0),
    isDefault: Boolean(cal.isDefault),
    createdAt: typeof cal.createdAt === 'number' ? cal.createdAt : now,
    updatedAt: now
  };

  try {
    if (cal.id) {
      await setDoc(doc(db, 'calibrations', cal.id), payload);
      return { id: cal.id, ...payload };
    }
    const ref = await addDoc(collection(db, 'calibrations'), payload);
    return { id: ref.id, ...payload };
  } catch (err) {
    handleFirestoreError(err, cal.id ? OperationType.UPDATE : OperationType.CREATE, cal.id ? `calibrations/${cal.id}` : 'calibrations');
  }
}

export async function deleteCalibrationDoc(calId) {
  try {
    await deleteDoc(doc(db, 'calibrations', calId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `calibrations/${calId}`);
  }
}

export async function saveScanDoc(uid, scan) {
  const check = validateScan(scan);
  if (!check.valid) {
    throw new Error(check.firstError || 'Please fix scan validation errors before saving.');
  }

  const now = Date.now();
  const payload = {
    ownerId: uid,
    title: String(scan.title || '').trim().slice(0, 140),
    mode: ['verbatim', 'lecture', 'summary', 'qa'].includes(scan.mode) ? scan.mode : 'lecture',
    rawText: String(scan.rawText || '').slice(0, 25000),
    parsedText: String(scan.parsedText || '').slice(0, 25000),
    wordCount: clampNum(scan.wordCount, 0, 10000, 0),
    createdAt: now
  };

  try {
    const ref = await addDoc(collection(db, 'scans'), payload);
    return { id: ref.id, ...payload };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, 'scans');
  }
}

export async function deleteScanDoc(scanId) {
  try {
    await deleteDoc(doc(db, 'scans', scanId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `scans/${scanId}`);
  }
}

function clampNum(val, min, max, fallback) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n * 1000) / 1000));
}
