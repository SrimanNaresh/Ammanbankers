// Reads the printed text on ID proof photos (on this device, with Tesseract OCR) and picks out customer details.
// The photos are never uploaded for this. The OCR engine and English language data (~5 MB) are downloaded
// once from a public CDN on first use, then cached by the browser.

// Photos are often taken with the card sideways or upside down. Each photo is read upright first;
// if that does not look like an ID card, it is turned 90°, 270° and 180° and the best reading is kept.
// Each image is a data URL, or { src, text, ocrSrc } for a PDF page: its own text is used as it is
// (no OCR), else ocrSrc (a sharper copy) is read instead of src.
export async function readIdPhotos(images, onProgress) {
  const items = images.map((x) => (typeof x === 'string' ? { src: x } : x));
  // the pictures to read: one per photo, or two when the photo holds the front and back of a card side by side
  const parts = (await Promise.all(items.map((x) => (x.text ? [] : forOcr(x.ocrSrc || x.src))))).map((p) => p.map((src) => ({ src })));
  const todo = parts.flat();
  const join = () => items.map((x, i) => x.text || parts[i].map((p) => p.text).join('\n'));
  if (!todo.length) { onProgress?.(1); return parseIdText(join()); }
  const { createWorker } = await import('tesseract.js');
  const steps = todo.length * 4;
  let base = 0;
  const worker = await createWorker('eng', 1, {
    logger: (m) => { if (m.status === 'recognizing text') onProgress?.(Math.min(0.99, (base + m.progress) / steps)); },
  });
  try {
    for (const [n, part] of todo.entries()) {
      const { src } = part;
      let best = null;
      for (const [k, angle] of [0, 90, 270, 180].entries()) {
        base = n * 4 + k;
        const img = angle ? await rotate(src, angle) : src;
        const { data } = await worker.recognize(img);
        const text = linesText(data);
        const clues = scoreText(text);
        const score = clues + (data.confidence || 0) / 25;
        if (!best || score > best.score) best = { score, text, img, data };
        if (clues >= 4 || (clues >= 3 && data.confidence >= 55)) break; // clearly readable, no need to try other turns
      }
      part.text = best.text;
      part.address = await readAddress(worker, best);
    }
    onProgress?.(1);
    return parseIdText(join(), todo.map((p) => p.address).filter(Boolean));
  } finally { await worker.terminate(); }
}

// Reads the block under "Address:" once more on its own: as one block of text it comes out more exact, and print in the
// column to its left or right stays out of it. Returns '' when there is no such block.
export function addressBox(data) {
  const at = (data.words || []).find((w) => /^\W{0,2}Addres{1,2}\W{0,2}$/i.test(w.text));
  if (!at) return null;
  const h = at.bbox.y1 - at.bbox.y0;
  return { left: Math.max(0, Math.round(at.bbox.x0 - h * 0.5)), top: Math.max(0, Math.round(at.bbox.y0 - h * 0.4)), width: Math.round(h * 34), height: Math.round(h * 10) };
}
// OCR loses or misreads other words at each print size, so it is read at three sizes (print 18, 23 and 29 px high).
async function readAddress(worker, { img, data }) {
  const box = addressBox(data);
  if (!box) return '';
  const el = await loadImage(img);
  const w = Math.min(box.width, el.width - box.left);
  const h = Math.min(box.height, el.height - box.top);
  const read = async (px) => {
    const k = (px * 10) / box.height; // the box is 10 print heights high
    const c = document.createElement('canvas');
    c.width = Math.round(w * k) + 40; c.height = Math.round(h * k) + 40;
    const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    g.imageSmoothingQuality = 'high';
    g.drawImage(el, box.left, box.top, w, h, 20, 20, Math.round(w * k), Math.round(h * k));
    return (await worker.recognize(c.toDataURL('image/png'))).data;
  };
  await worker.setParameters({ tessedit_pageseg_mode: '6' }); // one block of text
  try {
    const reads = [];
    for (const px of [18, 23, 29]) reads.push({ px, data: await read(px) });
    return linesText({ lines: mergeReads(reads) }, true);
  } finally { await worker.setParameters({ tessedit_pageseg_mode: '3' }); }
}

// Readings of one picture at several sizes ({ px, data }, with a 20 px margin) -> lines: those of the most complete
// reading, each word replaced by the same word of another reading when OCR was surer of it there.
export function mergeReads(reads) {
  const all = reads.map(({ px, data }) => (data.lines || []).map((l) => ({ words: l.words.map((w) => {
    const [x0, x1, y0, y1] = [w.bbox.x0, w.bbox.x1, w.bbox.y0, w.bbox.y1].map((v) => (v - 20) / px); // in print heights
    return { text: w.text, confidence: w.confidence, bbox: { x0, x1, y0, y1 } };
  }) })));
  const amount = (lines) => lines.flatMap((l) => l.words).reduce((n, w) => n + w.text.replace(/[^A-Za-z0-9]/g, '').length * w.confidence, 0);
  const base = all.reduce((a, b) => (amount(b) > amount(a) ? b : a));
  const others = all.filter((x) => x !== base).flat().flatMap((l) => l.words);
  const same = (a, b) => {
    const mid = (b.bbox.y0 + b.bbox.y1) / 2;
    return mid > a.bbox.y0 && mid < a.bbox.y1 && Math.abs(a.text.length - b.text.length) <= 1
      && Math.min(a.bbox.x1, b.bbox.x1) - Math.max(a.bbox.x0, b.bbox.x0) > (Math.max(a.bbox.x1, b.bbox.x1) - Math.min(a.bbox.x0, b.bbox.x0)) * 0.7;
  };
  return base.map((l) => ({ words: l.words.map((w) => others.reduce((top, o) => (same(w, o) && o.confidence > top.confidence ? o : top), w)) }));
}

// The words OCR found, as lines. Marks beside the text (card edge, photo, upright print) are read as stray letters:
// symbols and one or two letters it is unsure of are left out, and words far apart on a row go on separate lines.
// keepShort: for an address block on its own: keep unsure short words (they are pieces of words) and whole rows.
export function linesText(data, keepShort = false) {
  if (!data.lines?.length) return data.text || '';
  const out = [];
  for (const l of data.lines) {
    const keep = (w) => (/[A-Za-z0-9]/.test(w.text) ? keepShort || w.text.length > 2 || w.confidence >= 45 : w.confidence >= 60);
    const hs = l.words.filter(keep).map((w) => w.bbox.y1 - w.bbox.y0).sort((a, b) => a - b);
    const h = hs[Math.floor(hs.length / 2)] || 1;
    let cur = '';
    let end = null;
    for (const w of l.words) {
      if (!keepShort && cur && w.bbox.x0 - end > h * 1.5) { out.push(cur); cur = ''; }
      if (keep(w)) cur += (cur ? ' ' : '') + w.text;
      end = w.bbox.x1;
    }
    if (cur) out.push(cur);
  }
  return out.join('\n');
}

// How much the text looks like an Indian ID card: one point per clue found
function scoreText(text) {
  const up = text.toUpperCase();
  return [
    /(?<!\d)[2-9]\d{3}\s\d{4}\s\d{4}(?!\d)/.test(up),
    /\d{2}\s?[/\-.]\s?\d{2}\s?[/\-.]\s?\d{4}/.test(up),
    /\b(FEMALE|MALE)\b/.test(up),
    /GOVERNMENT|INDIA|AUTHORITY|INCOME TAX|ELECTION|LICEN/.test(up),
    /ADDRESS|\bDOB\b|BIRTH|\b[SDWC]\s?\/\s?O\b/.test(up),
    /\b[1-9]\d{5}\b/.test(up),
  ].filter(Boolean).length;
}

const loadImage = (src) => new Promise((resolve, reject) => {
  const img = new Image();
  img.onload = () => resolve(img);
  img.onerror = reject;
  img.src = src;
});

// Gets a photo ready for OCR. One card is about 1.6 times as long as it is wide, so a picture much longer than that
// (e.g. a cut-out of the e-Aadhaar letter) is a front and back side by side: each half is read on its own, or the lines
// of the two sides get mixed. Small pictures (screenshots) are enlarged, as OCR cannot read very small print.
async function forOcr(src) {
  const img = await loadImage(src);
  const { width: w, height: h } = img;
  const half = (n) => Math.round(n * 0.51); // a little over half, so nothing on the fold is cut
  let cuts = [[0, 0, w, h]];
  if (w >= h * 2.4) cuts = [[0, 0, half(w), h], [w - half(w), 0, half(w), h]];
  else if (h >= w * 2.4) cuts = [[0, 0, w, half(h)], [0, h - half(h), w, half(h)]];
  return cuts.map(([x, y, cw, ch]) => {
    const long = Math.max(cw, ch);
    const scale = long < 1300 ? Math.min(3, 1800 / long) : 1;
    const [dw, dh] = [Math.round(cw * scale), Math.round(ch * scale)];
    const c = document.createElement('canvas');
    c.width = dw + PAD * 2; c.height = dh + PAD * 2; // a white margin: OCR misses print that touches the edge
    const g = c.getContext('2d', { willReadFrequently: true });
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, x, y, cw, ch, PAD, PAD, dw, dh);
    const px = g.getImageData(PAD, PAD, dw, dh);
    for (const [bx, by, bw, bh] of denseCells(px.data, dw, dh)) g.fillRect(PAD + bx, PAD + by, bw, bh);
    return c.toDataURL('image/jpeg', 0.92);
  });
}
const PAD = 40;

// The QR code is read as rows of junk letters, mixed into the address beside it. Finds the squares of the picture that
// belong to a large, evenly dark patch (print always has light gaps between its lines), to be painted white.
// rgba: the picture's pixels. Returns [x, y, width, height] squares; none if that would be most of the picture.
export function denseCells(rgba, w, h) {
  const N = 5; // a patch is at least N x N squares
  const s = Math.max(6, Math.round(Math.max(w, h) / 75));
  const gw = Math.ceil(w / s);
  const gh = Math.ceil(h / s);
  const lum = new Uint8Array(w * h);
  const hist = new Uint32Array(256);
  for (let i = 0; i < lum.length; i += 1) {
    lum[i] = (rgba[i * 4] * 77 + rgba[i * 4 + 1] * 150 + rgba[i * 4 + 2] * 29) >> 8;
    hist[lum[i]] += 1;
  }
  let paper = 255; // brightness of the paper: the lightest fifth of the picture, so a dim photo works too
  for (let n = 0; paper > 0 && (n += hist[paper]) < lum.length / 5;) paper -= 1;
  const dark = new Uint32Array(gw * gh);
  const all = new Uint32Array(gw * gh);
  for (let y = 0; y < h; y += 1) {
    const row = Math.floor(y / s) * gw;
    for (let x = 0; x < w; x += 1) {
      const k = row + Math.floor(x / s);
      all[k] += 1;
      if (lum[y * w + x] < paper * 0.6) dark[k] += 1;
    }
  }
  const on = (x, y) => dark[y * gw + x] > all[y * gw + x] * 0.22;
  const hit = new Set();
  for (let y = 0; y + N <= gh; y += 1) {
    for (let x = 0; x + N <= gw; x += 1) {
      let n = 0;
      for (let i = 0; i < N * N; i += 1) if (on(x + (i % N), y + Math.floor(i / N))) n += 1;
      if (n >= N * N - 1) for (let i = 0; i < N * N; i += 1) hit.add((y + Math.floor(i / N)) * gw + x + (i % N));
    }
  }
  if (hit.size > gw * gh * 0.5) return [];
  return [...hit].map((k) => [(k % gw) * s, Math.floor(k / gw) * s, s, s]);
}

async function rotate(src, angle) {
  const img = await loadImage(src);
  const side = angle % 180 !== 0;
  const c = document.createElement('canvas');
  c.width = side ? img.height : img.width;
  c.height = side ? img.width : img.height;
  const g = c.getContext('2d');
  g.translate(c.width / 2, c.height / 2);
  g.rotate((angle * Math.PI) / 180);
  g.drawImage(img, -img.width / 2, -img.height / 2);
  return c.toDataURL('image/jpeg', 0.92);
}

const STATES = ['Tamil Nadu', 'Kerala', 'Karnataka', 'Andhra Pradesh', 'Telangana', 'Puducherry', 'Pondicherry', 'Maharashtra', 'Delhi'];
const NOT_NAME = /GOVERNMENT|INDIA|AADHAAR|AADHAR|UNIQUE|IDENTIFICATION|AUTHORITY|INCOME|TAX|DEPARTMENT|PERMANENT|ACCOUNT|ELECTION|COMMISSION|IDENTITY|CARD|DRIVING|LICEN|PASSPORT|REPUBLIC|DOB|BIRTH|MALE|FEMALE|YEAR|ADDRESS|SIGNATURE|NAME|FATHER|HUSBAND|ENROL|ISSUE|VALID|HELP|WWW|GOV|MERA|PEHCHAN/i;

const tidy = (s) => (s || '').replace(/[^A-Za-z .]/g, ' ').replace(/\s+/g, ' ').trim();
const titleCase = (s) => s.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());

// A line that looks like a person's name: letters only, 2 to 5 words, no card keywords
function asName(line) {
  if (!line || NOT_NAME.test(line) || /\d{3,}/.test(line)) return '';
  const n = tidy(line);
  const letters = n.replace(/[ .]/g, '').length;
  if (letters < 3 || letters < line.replace(/\s/g, '').length * 0.75) return '';
  const words = n.split(' ').filter((w) => w.replace('.', '').length);
  if (words.length > 5 || !words.some((w) => w.replace('.', '').length >= 3)) return '';
  return titleCase(n).slice(0, 100);
}

function findDate(all) {
  const text = all.split('\n').filter((l) => !/issued|as\s+on\b/i.test(l)).join('\n'); // "Aadhaar no. issued: ..." is not the date of birth
  const ok = (d, m, y) => +m >= 1 && +m <= 12 && +d >= 1 && +d <= 31 && +y >= 1920 && +y <= new Date().getFullYear() - 16;
  const re = /(\d{2})\s?[/\-.]\s?(\d{2})\s?[/\-.]\s?(\d{4})/g;
  const labelled = /(?:DOB|D\.O\.B|Date\s*of\s*Birth|Birth)[^0-9\n]{0,20}(\d{2})\s?[/\-.]\s?(\d{2})\s?[/\-.]\s?(\d{4})/i.exec(text);
  if (labelled && ok(labelled[1], labelled[2], labelled[3])) return { iso: `${labelled[3]}-${labelled[2]}-${labelled[1]}`, at: labelled[0] };
  for (const m of text.matchAll(re)) if (ok(m[1], m[2], m[3])) return { iso: `${m[3]}-${m[2]}-${m[1]}`, at: m[0] };
  return null;
}

// Text after a label such as "Name" / "Father's Name": same line after ":" or the next line
function afterLabel(lines, re) {
  for (let i = 0; i < lines.length; i += 1) {
    if (!re.test(lines[i])) continue;
    const rest = lines[i].replace(re, '').replace(/^[\s:;.\-/|]+/, '');
    const n = asName(rest) || asName(lines[i + 1]);
    if (n) return n;
  }
  return '';
}

function parseAddress(text, pin6) {
  // Aadhaar back: "Address: S/O Velu, 9/193, Vallalar Street, Salem, Tamil Nadu - 636004"
  const m = /Addres{1,2}\W*?([\s\S]{10,300}?\b[1-9]\d{2}\s?\d{3}\b)/i.exec(text)
    // the PIN code after the state was not read: use the one found elsewhere on the card (pin6)
    || (pin6 && new RegExp(`Addres{1,2}\\W*?([\\s\\S]{10,300}?(?:${STATES.join('|')}))`, 'i').exec(text));
  if (!m) return {};
  let block = m[1].replace(/(^|[\s,])[S$§5]\s?[/lI|]\s?[O0](?=\s?[:;.,])/i, '$1S/O') // S/O is often read as $/0 or slo
    .replace(/[|«»“”‘’"{}[\]<>~©®°§*_]/g, ' ').replace(/\s*\n\s*/g, ', ').replace(/\s+/g, ' ').replace(/,\s*,/g, ',').trim();
  const pin = /([1-9]\d{2})\s?(\d{3})\s*$/.exec(block);
  if (pin) block = block.slice(0, pin.index);
  block = block.replace(/[\s,\-=–—]+$/, '').replace(/(\d)\s?=\s?(\d)/g, '$1-$2'); // OCR reads a short dash as "="
  const out = { pincode: pin ? pin[1] + pin[2] : pin6 };
  block = block.replace(/^.{1,40}?(?=\b[SDWC]\s*\/\s*O\b)/i, ''); // anything before "S/O" is a stray mark
  const rel = /^(S|D|W|C)\s*\/\s*O\s*[:;.,]?\s*([A-Za-z .]+?)\s*,\s*/i.exec(block);
  if (rel) { out.relationType = `${rel[1].toUpperCase()}/o`; out.relationName = titleCase(tidy(rel[2])); block = block.slice(rel[0].length); }
  let parts = block.split(',').map((p) => p.trim()).filter((p) => /[A-Za-z0-9]/.test(p) && !/^([a-z]|P\.?O\.?\s*[:;.]?)$/.test(p));
  const si = parts.findIndex((p) => STATES.some((s) => p.toLowerCase().includes(s.toLowerCase())));
  if (si > 0) { out.city = titleCase(tidy(parts[si - 1].replace(/^.*\bdist(?:rict)?\b\s*[:;.]?\s*/i, ''))); parts = parts.slice(0, si - 1); } else if (si === 0) parts = [];
  if (parts.length) out.address = parts.join(', ').slice(0, 250);
  return out;
}

// addresses: readings of only the address block, tried before the whole text
export function parseIdText(texts, addresses = []) {
  const text = texts.join('\n');
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  const up = text.toUpperCase();
  const out = {};

  // ID type and number
  const pan = /\b([A-Z]{5}\s?[0-9]{4}\s?[A-Z])\b/.exec(up);
  const epic = /\b([A-Z]{3}[0-9]{7})\b/.exec(up);
  const dl = /\b([A-Z]{2}[-\s]?\d{2}[-\s]?(?:19|20)\d{2}\s?\d{7})\b/.exec(up);
  const passport = /\b([A-PR-WY][1-9]\d\s?\d{4}[1-9])\b/.exec(up);
  const aadhaar = lines.filter((l) => !/VID/i.test(l)).join('\n').match(/(?<!\d)([2-9]\d{3})[ \t]?(\d{4})[ \t]?(\d{4})(?![ \t]?\d)/);
  if (aadhaar && !/INCOME\s*TAX|ELECTION|DRIVING/.test(up)) { out.idProofType = 'Aadhaar'; out.idProofNo = aadhaar[1] + aadhaar[2] + aadhaar[3]; }
  else if (pan && /INCOME|PERMANENT|PAN/.test(up)) { out.idProofType = 'PAN'; out.idProofNo = pan[1].replace(/\s/g, ''); }
  else if (epic && /ELECTION|ELECTOR|VOTER/.test(up)) { out.idProofType = 'Voter ID'; out.idProofNo = epic[1]; }
  else if (dl && /DRIVING|LICEN/.test(up)) { out.idProofType = 'Driving Licence'; out.idProofNo = dl[1].replace(/[\s-]/g, ''); }
  else if (passport && /PASSPORT|REPUBLIC/.test(up)) { out.idProofType = 'Passport'; out.idProofNo = passport[1].replace(/\s/g, ''); }
  else if (aadhaar) { out.idProofType = 'Aadhaar'; out.idProofNo = aadhaar[1] + aadhaar[2] + aadhaar[3]; }

  const dob = findDate(text);
  if (dob) out.dateOfBirth = dob.iso;
  const g = /\b(FEMALE|MALE|TRANSGENDER)\b/.exec(up);
  if (g) out.gender = { FEMALE: 'Female', MALE: 'Male', TRANSGENDER: 'Other' }[g[1]];

  // Name: labelled ("Name: ..."), else the name-like line just above the date of birth (Aadhaar front)
  let name = afterLabel(lines, /^(?:Elector'?s\s*)?Name\b/i);
  if (!name && dob) {
    const words = lines.filter((l) => l.includes(dob.at) || /[A-Za-z]{3}/.test(l)); // without specks read as a letter or two
    const di = words.findIndex((l) => l.includes(dob.at) || /DOB|Birth/i.test(l));
    for (let i = di - 1; i >= 0 && i >= di - 3 && !name; i -= 1) name = asName(words[i]);
  }
  if (!name && out.idProofType === 'PAN') { // old PAN: name is the line after "INCOME TAX DEPARTMENT"
    const i = lines.findIndex((l) => /INCOME\s*TAX/i.test(l));
    for (let j = i + 1; i >= 0 && j < i + 4 && !name; j += 1) name = asName(lines[j]);
  }
  if (name) out.customerName = name;

  const father = afterLabel(lines, /^Father'?s?\s*Name\b|^Father\b/i);
  const husband = afterLabel(lines, /^Husband'?s?\s*Name\b|^Husband\b/i);
  const sdw = afterLabel(lines, /^S\s*\/\s*D\s*\/\s*W\s*(?:of)?\b/i); // driving licence
  if (husband) { out.relationType = 'W/o'; out.relationName = husband; }
  else if (father || sdw) { out.relationType = out.gender === 'Female' ? 'D/o' : 'S/o'; out.relationName = father || sdw; }

  const pins = new Set(lines.filter((l) => !/VID/i.test(l)).join('\n').match(/(?<![\d/] ?)[1-9]\d{5}(?! ?[\d/])/g));
  const pin6 = pins.size === 1 ? [...pins][0] : undefined;
  const addr = [...addresses, text].map((x) => parseAddress(x, pin6)).find((x) => x.pincode) || {};
  for (const [k, v] of Object.entries(addr)) if (v && !out[k]) out[k] = v;
  return out;
}
