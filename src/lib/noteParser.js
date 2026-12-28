import { createWorker } from 'tesseract.js';

/**
 * Preprocess an uploaded image (photo of whiteboard, printed handout, or handwritten notes)
 * to boost contrast and normalize lighting before OCR.
 */
async function preprocessImageForOcr(fileOrUrl) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const maxDim = 1800;
      const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
      const w = Math.round(img.naturalWidth * scale);
      const h = Math.round(img.naturalHeight * scale);
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(img, 0, 0, w, h);

      const imageData = ctx.getImageData(0, 0, w, h);
      const d = imageData.data;

      // Estimate 90th-percentile paper luminance so yellow pads & dim scans normalize cleanly
      const lums = [];
      for (let i = 0; i < d.length; i += 16) {
        lums.push(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
      }
      lums.sort((a, b) => a - b);
      const paperWhite = Math.max(135, lums[Math.floor(lums.length * 0.9)] || 225);

      // Normalize paper tint to crisp white, suppress only faint ruled lines, and darken ink strokes
      for (let i = 0; i < d.length; i += 4) {
        const r = d[i];
        const g = d[i + 1];
        const b = d[i + 2];
        // Suppress only very light cyan/blue ruling lines while preserving blue ballpen handwriting
        if (b > r + 16 && b > 175 && g > 165 && r > 120) {
          d[i] = d[i + 1] = d[i + 2] = 255;
          continue;
        }
        let lum = (0.299 * r + 0.587 * g + 0.114 * b) * (248 / paperWhite);
        lum = Math.max(0, Math.min(255, (lum - 148) * 1.65 + 158));
        d[i] = d[i + 1] = d[i + 2] = lum;
      }
      ctx.putImageData(imageData, 0, 0);
      resolve(canvas.toDataURL('image/png'));
    };
    img.onerror = reject;

    if (typeof fileOrUrl === 'string') {
      img.src = fileOrUrl;
    } else {
      const reader = new FileReader();
      reader.onload = () => {
        img.src = reader.result;
      };
      reader.onerror = reject;
      reader.readAsDataURL(fileOrUrl);
    }
  });
}

/**
 * Run in-browser OCR using Tesseract.js with real-time progress reporting.
 */
export async function runNoteOcr(fileOrUrl, onProgress) {
  onProgress?.({ status: 'Enhancing page contrast…', progress: 8 });
  const processedUrl = await preprocessImageForOcr(fileOrUrl);

  onProgress?.({ status: 'Loading OCR recognition engine…', progress: 18 });
  const worker = await createWorker('eng', 1, {
    logger: (m) => {
      if (m.status === 'recognizing text') {
        onProgress?.({
          status: 'Reading text from page…',
          progress: Math.round(25 + (m.progress || 0) * 70)
        });
      }
    }
  });

  try {
    const result = await worker.recognize(processedUrl);
    onProgress?.({ status: 'Cleaning recognized text…', progress: 98 });
    const cleaned = cleanOcrArtifacts(result?.data?.text || '');
    onProgress?.({ status: 'Done', progress: 100 });
    return {
      rawText: cleaned,
      confidence: Math.round(result?.data?.confidence || 0)
    };
  } finally {
    await worker.terminate();
  }
}

export function cleanOcrArtifacts(text) {
  return (text || '')
    .replace(/\r\n/g, '\n')
    .replace(/(\w)-\n(\w)/g, '$1$2')
    .replace(/[|¦]{2,}/g, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Format raw scanned or pasted lecture material into structured notes tailored for ruled pad paper.
 */
export function formatParsedNote(rawText, mode = 'lecture', title = '') {
  const cleaned = cleanOcrArtifacts(rawText);
  if (!cleaned) return '';

  if (mode === 'verbatim') {
    return title ? `${title.toUpperCase()}\n\n${cleaned}` : cleaned;
  }

  const rawLines = cleaned
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  if (mode === 'lecture') {
    const out = [];
    if (title) {
      out.push(title.toUpperCase());
      out.push('');
    }
    let sectionIdx = 1;
    for (const line of rawLines) {
      const isHeading =
        (line.length < 62 && /^[A-Z0-9][A-Z0-9\s:&/\-()]+$/.test(line)) ||
        /^(chapter|lesson|unit|module|topic|part)\s+\d+/i.test(line) ||
        (line.endsWith(':') && line.length < 58);

      if (isHeading) {
        if (out.length > 0 && out[out.length - 1] !== '') out.push('');
        const cleanHead = line.replace(/:$/, '');
        out.push(`${sectionIdx}. ${cleanHead}`);
        sectionIdx++;
      } else if (/^[-•*▪▫]\s+/.test(line) || /^\d+[.)]\s+/.test(line)) {
        out.push(`- ${line.replace(/^[-•*▪▫\d.)]+\s*/, '')}`);
      } else if (line.length > 125) {
        // Split long dense paragraphs into digestible bullet points for handwritten notes
        const sentences = splitSentences(line);
        for (const s of sentences) {
          out.push(`- ${s}`);
        }
      } else {
        out.push(`- ${line}`);
      }
    }
    return out.join('\n').trim();
  }

  if (mode === 'summary') {
    const sentences = splitSentences(cleaned);
    if (sentences.length <= 4) {
      return (title ? `${title.toUpperCase()} — SUMMARY\n\n` : '') + sentences.map((s) => `- ${s}`).join('\n');
    }

    // Score sentences by keyword frequency + definition signals
    const wordFreq = new Map();
    const stopWords = new Set([
      'the', 'and', 'that', 'with', 'from', 'this', 'have', 'which', 'their', 'about',
      'into', 'more', 'some', 'when', 'also', 'been', 'were', 'they', 'there', 'would'
    ]);
    for (const s of sentences) {
      for (const w of s.toLowerCase().match(/[a-z]{4,}/g) || []) {
        if (!stopWords.has(w)) wordFreq.set(w, (wordFreq.get(w) || 0) + 1);
      }
    }

    const scored = sentences.map((s, idx) => {
      const words = s.toLowerCase().match(/[a-z]{4,}/g) || [];
      let score = words.reduce((acc, w) => acc + (wordFreq.get(w) || 0), 0) / Math.max(4, words.length);
      if (idx === 0) score *= 1.35;
      if (/\b(is|are|refers to|means|defined as|important|key|therefore|because)\b/i.test(s)) {
        score *= 1.25;
      }
      return { s, idx, score };
    });

    const keepCount = Math.max(4, Math.min(10, Math.ceil(sentences.length * 0.45)));
    const top = scored
      .sort((a, b) => b.score - a.score)
      .slice(0, keepCount)
      .sort((a, b) => a.idx - b.idx);

    const out = [];
    if (title) {
      out.push(`${title.toUpperCase()} — KEY REVIEWER`);
      out.push('');
    }
    for (const item of top) {
      out.push(`- ${item.s}`);
    }
    return out.join('\n');
  }

  if (mode === 'qa') {
    const sentences = splitSentences(cleaned);
    const pairs = [];
    for (const s of sentences) {
      const defMatch = s.match(/^([A-Z][A-Za-z0-9\s\-/]{2,42})\s+(?:is|are|refers to|means|represents)\s+(.+)$/);
      if (defMatch) {
        pairs.push({
          q: `What is ${defMatch[1].trim()}?`,
          a: s
        });
      } else {
        const colonMatch = s.match(/^([A-Za-z0-9\s\-/]{2,42}):\s+(.+)$/);
        if (colonMatch) {
          pairs.push({
            q: `Explain ${colonMatch[1].trim()}:`,
            a: colonMatch[2].trim()
          });
        }
      }
    }

    if (pairs.length === 0) {
      // Fallback: group into conceptual Q&A prompts
      const chunked = sentences.slice(0, 8);
      chunked.forEach((s, idx) => {
        pairs.push({
          q: `Key Point ${idx + 1} — What should you remember?`,
          a: s
        });
      });
    }

    const out = [];
    if (title) {
      out.push(`${title.toUpperCase()} — Q&A REVIEWER`);
      out.push('');
    }
    pairs.slice(0, 12).forEach((p, idx) => {
      out.push(`Q${idx + 1}: ${p.q}`);
      out.push(`A: ${p.a}`);
      out.push('');
    });
    return out.join('\n').trim();
  }

  return cleaned;
}

function splitSentences(text) {
  return text
    .replace(/\n+/g, ' ')
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 8);
}

export function countWords(text) {
  return (text || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
}

export const SAMPLE_SCAN_TEXT = `CELLULAR RESPIRATION AND ATP PRODUCTION

Overview:
Cellular respiration is the metabolic process by which living cells convert biochemical energy from nutrients such as glucose into adenosine triphosphate (ATP), releasing carbon dioxide and water as waste products.

1. Glycolysis (Cytoplasm)
Glycolysis is the anaerobic breakdown of one six-carbon glucose molecule into two three-carbon pyruvate molecules. It produces a net yield of 2 ATP and 2 NADH without requiring oxygen.

2. Citric Acid Cycle / Krebs Cycle (Mitochondrial Matrix)
Pyruvate is oxidized into Acetyl-CoA before entering the Krebs cycle. Each complete cycle per glucose molecule generates 2 ATP, 6 NADH, 2 FADH2, and releases carbon dioxide.

3. Oxidative Phosphorylation & Electron Transport Chain (Inner Mitochondrial Membrane)
High-energy electrons carried by NADH and FADH2 drive proton pumps across the inner membrane, creating an electrochemical gradient that powers ATP synthase. This stage produces approximately 28 to 32 ATP molecules and requires oxygen as the final electron acceptor.`;
