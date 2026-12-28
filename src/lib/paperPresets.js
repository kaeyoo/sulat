export const PAPER_PRESETS = {
  yellow_legal: {
    id: 'yellow_legal',
    name: 'Yellow Pad (Legal)',
    shortName: 'Yellow Legal',
    sizeLabel: '8.5" × 13" (216 × 330 mm)',
    paperWidthMm: 215.9,
    paperHeightMm: 330.2,
    lineSpacingMm: 8.0,
    marginTopMm: 32.0,
    marginBottomMm: 18.0,
    marginLeftMm: 28.0,
    marginRightMm: 14.0,
    bgColor: '#F4E594',
    bgTone2: '#EFE087',
    ruleColor: 'rgba(84, 138, 178, 0.56)',
    marginRuleColor: 'rgba(196, 84, 88, 0.58)',
    headerLineColor: 'rgba(196, 84, 88, 0.58)',
    isYellowPad: true,
    doubleMargin: true,
    ruled: true
  },
  yellow_letter: {
    id: 'yellow_letter',
    name: 'Yellow Pad (Short)',
    shortName: 'Yellow Short',
    sizeLabel: '8.5" × 11" (216 × 279 mm)',
    paperWidthMm: 215.9,
    paperHeightMm: 279.4,
    lineSpacingMm: 8.0,
    marginTopMm: 30.0,
    marginBottomMm: 18.0,
    marginLeftMm: 28.0,
    marginRightMm: 14.0,
    bgColor: '#F4E594',
    bgTone2: '#EFE087',
    ruleColor: 'rgba(84, 138, 178, 0.56)',
    marginRuleColor: 'rgba(196, 84, 88, 0.58)',
    headerLineColor: 'rgba(196, 84, 88, 0.58)',
    isYellowPad: true,
    doubleMargin: true,
    ruled: true
  },
  intermediate: {
    id: 'intermediate',
    name: 'Intermediate Pad',
    shortName: 'Intermediate',
    sizeLabel: '8" × 10.5" (203 × 267 mm)',
    paperWidthMm: 203.2,
    paperHeightMm: 266.7,
    lineSpacingMm: 7.5,
    marginTopMm: 25.0,
    marginBottomMm: 16.0,
    marginLeftMm: 22.0,
    marginRightMm: 12.0,
    bgColor: '#F7F5EE',
    bgTone2: '#F1EFE6',
    ruleColor: 'rgba(105, 148, 185, 0.52)',
    marginRuleColor: 'rgba(198, 96, 98, 0.52)',
    headerLineColor: 'rgba(105, 148, 185, 0.52)',
    isYellowPad: false,
    doubleMargin: true,
    ruled: true
  },
  crosswise: {
    id: 'crosswise',
    name: '1/2 Crosswise Pad',
    shortName: '1/2 Crosswise',
    sizeLabel: '8.5" × 6.5" (216 × 165 mm)',
    paperWidthMm: 215.9,
    paperHeightMm: 165.1,
    lineSpacingMm: 8.0,
    marginTopMm: 20.0,
    marginBottomMm: 12.0,
    marginLeftMm: 24.0,
    marginRightMm: 12.0,
    bgColor: '#F4E594',
    bgTone2: '#EEE089',
    ruleColor: 'rgba(84, 138, 178, 0.56)',
    marginRuleColor: 'rgba(196, 84, 88, 0.58)',
    headerLineColor: 'rgba(196, 84, 88, 0.58)',
    isYellowPad: true,
    doubleMargin: true,
    ruled: true
  },
  lengthwise: {
    id: 'lengthwise',
    name: '1/2 Lengthwise Pad',
    shortName: '1/2 Lengthwise',
    sizeLabel: '4.25" × 13" (108 × 330 mm)',
    paperWidthMm: 108.0,
    paperHeightMm: 330.2,
    lineSpacingMm: 8.0,
    marginTopMm: 28.0,
    marginBottomMm: 16.0,
    marginLeftMm: 16.0,
    marginRightMm: 10.0,
    bgColor: '#F4E594',
    bgTone2: '#EEE089',
    ruleColor: 'rgba(84, 138, 178, 0.56)',
    marginRuleColor: 'rgba(196, 84, 88, 0.58)',
    headerLineColor: 'rgba(196, 84, 88, 0.58)',
    isYellowPad: true,
    doubleMargin: false,
    ruled: true
  },
  a4_ruled: {
    id: 'a4_ruled',
    name: 'A4 Ruled Paper',
    shortName: 'A4 Ruled',
    sizeLabel: '210 × 297 mm',
    paperWidthMm: 210.0,
    paperHeightMm: 297.0,
    lineSpacingMm: 7.0,
    marginTopMm: 24.0,
    marginBottomMm: 18.0,
    marginLeftMm: 25.0,
    marginRightMm: 15.0,
    bgColor: '#F9F7F1',
    bgTone2: '#F4F1E9',
    ruleColor: 'rgba(142, 152, 162, 0.48)',
    marginRuleColor: 'rgba(182, 108, 102, 0.48)',
    headerLineColor: 'rgba(142, 152, 162, 0.48)',
    isYellowPad: false,
    doubleMargin: false,
    ruled: true
  },
  bond_letter: {
    id: 'bond_letter',
    name: 'Plain Bond Paper',
    shortName: 'Bond Letter',
    sizeLabel: '8.5" × 11" (216 × 279 mm)',
    paperWidthMm: 215.9,
    paperHeightMm: 279.4,
    lineSpacingMm: 8.0,
    marginTopMm: 25.4,
    marginBottomMm: 25.4,
    marginLeftMm: 25.4,
    marginRightMm: 25.4,
    bgColor: '#FCFBF8',
    bgTone2: '#F7F6F2',
    ruleColor: 'transparent',
    marginRuleColor: 'transparent',
    headerLineColor: 'transparent',
    isYellowPad: false,
    doubleMargin: false,
    ruled: false
  }
};

export const PAPER_PRESET_LIST = Object.values(PAPER_PRESETS);

export const YELLOW_PAD_BRANDS = [
  {
    id: 'victory',
    name: 'Victory',
    sub: 'NO./DATE box • Center mark',
    bgColor: '#EFE7B8',
    bgTone2: '#E7DEA8',
    ruleColor: 'rgba(64, 114, 108, 0.72)',
    marginRuleColor: 'transparent',
    brandColor: '#3B8492',
    hasRedMargin: false,
    doubleMargin: false,
    dottedEdgeRules: true,
    topGlueColor: null
  },
  {
    id: 'valiant',
    name: 'Valiant',
    sub: 'Vivid yellow • Bottom-right',
    bgColor: '#FCF28E',
    bgTone2: '#F6E976',
    ruleColor: 'rgba(92, 126, 54, 0.72)',
    marginRuleColor: 'transparent',
    brandColor: '#2E7D3C',
    hasRedMargin: false,
    doubleMargin: false,
    dottedEdgeRules: false,
    topGlueColor: '#203874'
  },
  {
    id: 'classic',
    name: 'Classic Legal',
    sub: 'Double red margin',
    bgColor: '#F4E594',
    bgTone2: '#EFE087',
    ruleColor: 'rgba(84, 138, 178, 0.56)',
    marginRuleColor: 'rgba(196, 84, 88, 0.58)',
    brandColor: '#548AB2',
    hasRedMargin: true,
    doubleMargin: true,
    dottedEdgeRules: false,
    topGlueColor: null
  }
];

export function resolvePaperAppearance(basePreset, yellowPadBrand = 'victory') {
  if (!basePreset) return PAPER_PRESETS.yellow_legal;
  if (!basePreset.isYellowPad) {
    return {
      ...basePreset,
      padBrand: 'none',
      hasRedMargin: Boolean(basePreset.ruled)
    };
  }
  const brand =
    YELLOW_PAD_BRANDS.find((b) => b.id === yellowPadBrand) || YELLOW_PAD_BRANDS[0];
  return {
    ...basePreset,
    padBrand: brand.id,
    bgColor: brand.bgColor,
    bgTone2: brand.bgTone2,
    ruleColor: brand.ruleColor,
    marginRuleColor: brand.marginRuleColor,
    brandColor: brand.brandColor,
    hasRedMargin: brand.hasRedMargin,
    doubleMargin: basePreset.id === 'lengthwise' ? false : brand.doubleMargin,
    dottedEdgeRules: brand.dottedEdgeRules,
    topGlueColor: brand.topGlueColor
  };
}

export const BUILTIN_FONTS = [
  {
    id: 'builtin_kalam',
    name: 'Sulat Ballpen (Neat)',
    cssFamily: "'Kalam', cursive",
    description: 'Clean everyday gel-pen student handwriting',
    sizeMultiplier: 1.0,
    baselineBiasMm: -0.6
  },
  {
    id: 'builtin_caveat',
    name: 'Manila Lecture Cursive',
    cssFamily: "'Caveat', cursive",
    description: 'Natural flowing cursive with organic slant',
    sizeMultiplier: 1.24,
    baselineBiasMm: -0.4
  },
  {
    id: 'builtin_indie',
    name: 'Quick Margin Print',
    cssFamily: "'Indie Flower', cursive",
    description: 'Relaxed print handwriting for fast notes',
    sizeMultiplier: 1.06,
    baselineBiasMm: -0.5
  }
];

export const INK_COLORS = [
  { id: 'jet_black', name: 'Jet Ink', hex: '#111111' },
  { id: 'charcoal', name: 'Charcoal Pen', hex: '#262626' },
  { id: 'graphite', name: 'Graphite Pencil', hex: '#48484A' },
  { id: 'soft_lead', name: 'Soft Lead', hex: '#6E6E73' },
  { id: 'pure_black', name: 'Pure Black', hex: '#000000' }
];

export function createDefaultCalibration(presetId = 'yellow_legal') {
  const preset = PAPER_PRESETS[presetId] || PAPER_PRESETS.yellow_legal;
  return {
    id: null,
    name: `Default — ${preset.name}`,
    printerModel: 'Standard Inkjet / Tank Printer',
    paperPreset: preset.id,
    paperWidthMm: preset.paperWidthMm,
    paperHeightMm: preset.paperHeightMm,
    lineSpacingMm: preset.lineSpacingMm,
    marginTopMm: preset.marginTopMm,
    marginBottomMm: preset.marginBottomMm,
    marginLeftMm: preset.marginLeftMm,
    marginRightMm: preset.marginRightMm,
    offsetXMm: 0.0,
    offsetYMm: 0.0,
    baselineShiftMm: -0.5,
    scaleX: 100.0,
    scaleY: 100.0,
    rotationDeg: 0.0,
    isDefault: true
  };
}

export const HANDWRITING_PRESETS = [
  {
    id: 'neat',
    name: 'Neat',
    letterSkew: -2,
    sizeVariance: 16,
    jitter: 14,
    slantVariance: 12,
    pressureVariance: 14
  },
  {
    id: 'natural',
    name: 'Natural',
    letterSkew: -5,
    sizeVariance: 36,
    jitter: 30,
    slantVariance: 26,
    pressureVariance: 24
  },
  {
    id: 'lecture',
    name: 'Fast Notes',
    letterSkew: -10,
    sizeVariance: 54,
    jitter: 44,
    slantVariance: 42,
    pressureVariance: 34
  },
  {
    id: 'backhand',
    name: 'Backhand',
    letterSkew: 8,
    sizeVariance: 40,
    jitter: 32,
    slantVariance: 30,
    pressureVariance: 26
  }
];

export const SAMPLE_LECTURE_NOTE = {
  title: 'Readings in Philippine History — Primary Sources',
  subject: 'GE 102 • History',
  studentName: 'Juan Dela Cruz',
  section: 'BSCS 2-A',
  noteDate: 'Dec 28, 2026',
  showHeader: true,
  paperPreset: 'yellow_legal',
  fontId: 'builtin_kalam',
  inkColor: '#111111',
  fontSizePt: 14,
  letterSkew: -5,
  sizeVariance: 36,
  jitter: 30,
  slantVariance: 26,
  pressureVariance: 24,
  wordSpacing: 100,
  content: `LESSON 2: DISTINCTION OF PRIMARY AND SECONDARY SOURCES

1. Primary Sources
- Direct, first-hand evidence created during the time period under study.
- Examples: diaries, letters, official decrees, photographs, artifacts, and eyewitness chronicles (e.g., Antonio Pigafetta's chronicle of the 1521 expedition).
- Value: captures immediate perspectives, original language, and lived context without later reinterpretation.

2. Secondary Sources
- Works that analyze, synthesize, or interpret primary evidence after the event.
- Examples: textbooks, scholarly journal articles, biographies, and historical documentaries.

3. Historical Criticism (Testing Authenticity)
a) External Criticism — examines the physical authenticity of a document: paper, ink, handwriting, date, and provenance.
b) Internal Criticism — evaluates the credibility, consistency, motive, and bias of the author's statements.

Key Takeaway for Quiz:
Always verify both provenance (external) and truthfulness of content (internal) before citing a historical record in written papers.`
};
