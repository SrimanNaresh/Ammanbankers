// Reads the printed text on ID proof photos (on this device, with Tesseract OCR) and picks out customer details.
// The photos are never uploaded for this. The OCR engine and English language data (~5 MB) are downloaded
// once from a public CDN on first use, then cached by the browser.

// Photos are often taken with the card sideways or upside down. Each photo is read upright first;
// if that does not look like an ID card, it is turned 90°, 270° and 180° and the best reading is kept.
// Each image is a data URL, or { src, text, ocrSrc } for a PDF page: its own text is used as it is
// (no OCR), else ocrSrc (a sharper copy) is read instead of src.
export async function readIdPhotos(images, onProgress) {
  const items = images.map((x) => (typeof x === 'string' ? { src: x } : x));
  const todo = items.filter((x) => !x.text);
  const texts = items.map((x) => x.text || '');
  if (!todo.length) { onProgress?.(1); return parseIdText(texts); }
  const { createWorker } = await import('tesseract.js');
  const steps = todo.length * 4;
  let base = 0;
  const worker = await createWorker('eng', 1, {
    logger: (m) => { if (m.status === 'recognizing text') onProgress?.(Math.min(0.99, (base + m.progress) / steps)); },
  });
  try {
    let n = 0;
    for (const [i, it] of items.entries()) {
      if (it.text) continue;
      const src = it.ocrSrc || it.src;
      let best = null;
      for (const [k, angle] of [0, 90, 270, 180].entries()) {
        base = n * 4 + k;
        const img = angle ? await rotate(src, angle) : src;
        const { data } = await worker.recognize(img);
        const score = scoreText(data.text) + (data.confidence || 0) / 25;
        if (!best || score > best.score) best = { score, text: data.text };
        if (scoreText(data.text) >= 3 && data.confidence >= 55) break; // clearly readable, no need to try other turns
      }
      texts[i] = best.text;
      n += 1;
    }
    onProgress?.(1);
    return parseIdText(texts);
  } finally { await worker.terminate(); }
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

function rotate(src, angle) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const side = angle % 180 !== 0;
      const c = document.createElement('canvas');
      c.width = side ? img.height : img.width;
      c.height = side ? img.width : img.height;
      const g = c.getContext('2d');
      g.translate(c.width / 2, c.height / 2);
      g.rotate((angle * Math.PI) / 180);
      g.drawImage(img, -img.width / 2, -img.height / 2);
      resolve(c.toDataURL('image/jpeg', 0.92));
    };
    img.onerror = reject;
    img.src = src;
  });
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

function findDate(text) {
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

function parseAddress(text) {
  // Aadhaar back: "Address: S/O Velu, 9/193, Vallalar Street, Salem, Tamil Nadu - 636004"
  const m = /Address\s*[:;]?\s*([\s\S]{10,300}?\b[1-9]\d{2}\s?\d{3}\b)/i.exec(text);
  if (!m) return {};
  let block = m[1].replace(/\s*\n\s*/g, ', ').replace(/\s+/g, ' ').replace(/,\s*,/g, ',').trim();
  const pin = /([1-9]\d{2})\s?(\d{3})\s*$/.exec(block);
  block = block.slice(0, pin.index).replace(/[\s,\-]+$/, '');
  const out = { pincode: pin[1] + pin[2] };
  const rel = /^(S|D|W|C)\s*\/\s*O\s*[:;.,]?\s*([A-Za-z .]+?)\s*,\s*/i.exec(block);
  if (rel) { out.relationType = `${rel[1].toUpperCase()}/o`; out.relationName = titleCase(tidy(rel[2])); block = block.slice(rel[0].length); }
  let parts = block.split(',').map((p) => p.trim()).filter(Boolean);
  const si = parts.findIndex((p) => STATES.some((s) => p.toLowerCase().includes(s.toLowerCase())));
  if (si > 0) { out.city = titleCase(tidy(parts[si - 1])); parts = parts.slice(0, si - 1); } else if (si === 0) parts = [];
  if (parts.length) out.address = parts.join(', ').slice(0, 250);
  return out;
}

export function parseIdText(texts) {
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
    const di = lines.findIndex((l) => l.includes(dob.at) || /DOB|Birth/i.test(l));
    for (let i = di - 1; i >= 0 && i >= di - 3 && !name; i -= 1) name = asName(lines[i]);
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

  const addr = parseAddress(text);
  for (const [k, v] of Object.entries(addr)) if (v && !out[k]) out[k] = v;
  return out;
}
