// Turns the pages of a PDF file into JPEG data URLs (at most `max` px on the longest side).
// pdf.js is loaded only when a PDF is picked, so it does not slow down the first page load.
// For reading the details, each page also gives:
//   text   - the PDF's own text (e-Aadhaar and other digital PDFs have it): exact, no OCR needed
//   ocrSrc - a sharper image for OCR when the page is only a scan (an A4 page with a small card on it
//            is too small to read at the size kept for saving)
export const isPdf = (file) => file.type === 'application/pdf' || /\.pdf$/i.test(file.name);

export class PdfPasswordError extends Error {
  constructor(wrong) { super(wrong ? 'Wrong PDF password' : 'That PDF is password protected'); this.wrong = wrong; }
}

async function loadPdf(file, password) {
  const pdfjs = await import('pdfjs-dist');
  const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  try {
    return await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), password }).promise;
  } catch (e) {
    if (e?.name === 'PasswordException') throw new PdfPasswordError(e.code === pdfjs.PasswordResponses.INCORRECT_PASSWORD);
    throw new Error('That PDF could not be opened');
  }
}

// The page's text as lines, in the order the PDF draws it. Items far apart on one row
// (e.g. the front and back of a card printed side by side) go on separate lines.
async function pageText(page) {
  const { items } = await page.getTextContent();
  const lines = [];
  let cur = '';
  let last = null;
  for (const it of items) {
    if (!('str' in it)) continue;
    const [x, y] = [it.transform[4], it.transform[5]];
    const h = Math.abs(it.transform[3]) || it.height || 10;
    if (last && (Math.abs(y - last.y) > h * 0.5 || x - last.end > h * 4)) { lines.push(cur); cur = ''; }
    else if (last && cur && it.str && x - last.end > h * 0.15 && !/\s$/.test(cur)) cur += ' ';
    cur += it.str;
    last = { y, end: x + (it.width || 0) };
    if (it.hasEOL) { lines.push(cur); cur = ''; last = null; }
  }
  if (cur) lines.push(cur);
  const text = lines.map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n');
  return text.replace(/[^A-Za-z0-9]/g, '').length >= 20 ? text : '';
}

async function render(page, max, quality) {
  const base = page.getViewport({ scale: 1 });
  const vp = page.getViewport({ scale: Math.min(5, max / Math.max(base.width, base.height)) });
  const c = document.createElement('canvas');
  c.width = Math.round(vp.width); c.height = Math.round(vp.height);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); // JPEG has no transparency
  await page.render({ canvasContext: ctx, viewport: vp }).promise;
  let d = c.toDataURL('image/jpeg', quality);
  if (d.length > 850_000) d = c.toDataURL('image/jpeg', 0.6);
  return d;
}

export async function pdfToImages(file, { limit = 3, max = 1400, quality = 0.8, password } = {}) {
  const doc = await loadPdf(file, password);
  try {
    const pages = [];
    for (let n = 1; n <= Math.min(doc.numPages, limit); n++) {
      const page = await doc.getPage(n);
      const text = await pageText(page).catch(() => '');
      const image = await render(page, max, quality);
      const ocrSrc = text ? undefined : await render(page, 3000, 0.92);
      pages.push({ image, text, ocrSrc });
      page.cleanup();
    }
    return { pages, count: doc.numPages };
  } finally { doc.destroy(); }
}
