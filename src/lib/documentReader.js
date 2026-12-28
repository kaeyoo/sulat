import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import JSZip from 'jszip';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

const IMAGE_MIME_BY_EXT = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  bmp: 'image/bmp'
};

export function detectDocumentKind(file) {
  if (!file) return 'unknown';
  const name = (file.name || '').toLowerCase();
  const type = (file.type || '').toLowerCase();

  if (type === 'application/pdf' || name.endsWith('.pdf')) return 'pdf';
  if (
    type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
    name.endsWith('.docx')
  ) {
    return 'docx';
  }
  if (type === 'application/msword' || name.endsWith('.doc')) return 'doc_legacy';
  if (type.startsWith('image/') || /\.(png|jpe?g|webp|bmp|gif)$/i.test(name)) return 'image';
  if (type.startsWith('text/') || /\.(txt|md)$/i.test(name)) return 'text';
  return 'unknown';
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('Could not read file.'));
    reader.readAsDataURL(file);
  });
}

function uint8ToBase64(bytes) {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

/**
 * Render pages of a PDF (including scanned handwritten notes) to crisp PNG data URLs
 * and also extract any embedded text layer.
 */
async function readPdfDocument(file, { maxPages = 8, scale = 2.0, onProgress } = {}) {
  onProgress?.({ status: 'Opening PDF document…', progress: 8 });
  const arrayBuffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: arrayBuffer });
  const pdf = await loadingTask.promise;

  const totalPages = pdf.numPages || 0;
  const pageLimit = Math.min(totalPages, maxPages);
  const pages = [];
  const textParts = [];

  for (let p = 1; p <= pageLimit; p++) {
    onProgress?.({
      status: `Rendering PDF page ${p} of ${pageLimit}…`,
      progress: Math.round(12 + (p / Math.max(1, pageLimit)) * 48)
    });

    const page = await pdf.getPage(p);
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(viewport.width));
    canvas.height = Math.max(1, Math.round(viewport.height));
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    await page.render({ canvasContext: ctx, viewport }).promise;
    pages.push({
      label: `Page ${p}`,
      dataUrl: canvas.toDataURL('image/png')
    });

    try {
      const content = await page.getTextContent();
      const pageStr = (content.items || [])
        .map((item) => item.str || '')
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (pageStr) textParts.push(pageStr);
    } catch {
      // Scanned image-only PDFs have no text layer; OCR will read the rendered canvas
    }
  }

  return {
    kind: 'pdf',
    totalPages,
    pages,
    extractedText: textParts.join('\n\n').trim()
  };
}

/**
 * Read a Word (.docx) document in the browser:
 * - Extracts all embedded handwritten note photos/scans inside word/media/*
 * - Extracts all paragraph text from word/document.xml
 */
async function readDocxDocument(file, { maxImages = 10, onProgress } = {}) {
  onProgress?.({ status: 'Opening Word (.docx) document…', progress: 15 });
  const arrayBuffer = await file.arrayBuffer();
  const zip = await JSZip.loadAsync(arrayBuffer);

  // 1. Extract paragraph text from word/document.xml
  let extractedText = '';
  const docXmlFile = zip.file('word/document.xml');
  if (docXmlFile) {
    const xmlStr = await docXmlFile.async('string');
    try {
      const parser = new DOMParser();
      const xmlDoc = parser.parseFromString(xmlStr, 'application/xml');
      const paraNodes = xmlDoc.getElementsByTagName('w:p');
      const paragraphs = [];
      for (let i = 0; i < paraNodes.length; i++) {
        const tNodes = paraNodes[i].getElementsByTagName('w:t');
        let line = '';
        for (let j = 0; j < tNodes.length; j++) {
          line += tNodes[j].textContent || '';
        }
        const trimmed = line.trim();
        if (trimmed) paragraphs.push(trimmed);
      }
      extractedText = paragraphs.join('\n').trim();
    } catch {
      extractedText = xmlStr
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    }
  }

  // 2. Extract embedded images (e.g., photographed/scanned handwritten notes pasted into Word)
  const mediaEntries = Object.keys(zip.files)
    .filter((p) => /^word\/media\/.+\.(png|jpe?g|webp|gif|bmp)$/i.test(p))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
    .slice(0, maxImages);

  const pages = [];
  for (let i = 0; i < mediaEntries.length; i++) {
    const entryPath = mediaEntries[i];
    onProgress?.({
      status: `Extracting handwritten image ${i + 1} of ${mediaEntries.length}…`,
      progress: Math.round(30 + ((i + 1) / Math.max(1, mediaEntries.length)) * 35)
    });
    const ext = entryPath.split('.').pop().toLowerCase();
    const mime = IMAGE_MIME_BY_EXT[ext] || 'image/png';
    const bytes = await zip.file(entryPath).async('uint8array');
    const dataUrl = `data:${mime};base64,${uint8ToBase64(bytes)}`;
    pages.push({
      label: `Image ${i + 1}`,
      dataUrl
    });
  }

  return {
    kind: 'docx',
    totalPages: pages.length,
    pages,
    extractedText
  };
}

/**
 * Unified reader for Image, PDF, Word (.docx), or Text files.
 * Works for both Past Handwritten Notes glyph extraction AND Handwritten Note OCR scanning.
 */
export async function extractDocumentPages(file, options = {}) {
  const kind = detectDocumentKind(file);

  if (kind === 'doc_legacy') {
    throw new Error(
      'Legacy .doc files cannot be read directly. Please save as .docx or .pdf and upload again.'
    );
  }

  if (kind === 'image') {
    const dataUrl = await readFileAsDataUrl(file);
    return {
      kind: 'image',
      totalPages: 1,
      pages: [{ label: file.name || 'Image', dataUrl }],
      extractedText: ''
    };
  }

  if (kind === 'pdf') {
    return readPdfDocument(file, options);
  }

  if (kind === 'docx') {
    return readDocxDocument(file, options);
  }

  if (kind === 'text') {
    const text = await file.text();
    return {
      kind: 'text',
      totalPages: 0,
      pages: [],
      extractedText: text.trim()
    };
  }

  throw new Error('Unsupported file type. Upload a Photo (PNG/JPG/WEBP), PDF, or Word (.docx) file.');
}
