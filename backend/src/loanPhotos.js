// Photos of pledged articles, kept as files on the server:
//   <UPLOAD_DIR>/loans/<loanId>/article-<n>.jpg   (n = the article's line number on the loan)
import fs from 'node:fs/promises';
import path from 'node:path';
import { UPLOAD_DIR } from './kyc.js';

export const MAX_LOAN_PHOTOS = 10;
const IMG = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/=]+)$/;
export const isArticlePhoto = (d) => typeof d === 'string' && d.length <= 600_000 && IMG.test(d);

const dirOf = (loanId) => path.join(UPLOAD_DIR, 'loans', String(Math.trunc(Number(loanId))));

// photos: [{ n, data }] with n = line number
export async function saveLoanPhotos(loanId, photos) {
  if (!photos.length) return;
  const dir = dirOf(loanId);
  await fs.mkdir(dir, { recursive: true });
  for (const p of photos) {
    const [, type, b64] = IMG.exec(p.data);
    await fs.writeFile(path.join(dir, `article-${p.n}.${type === 'png' ? 'png' : 'jpg'}`), Buffer.from(b64, 'base64'));
  }
}

// Full path of one stored photo, or null
export async function findLoanPhoto(loanId, n) {
  for (const ext of ['jpg', 'png']) {
    const file = path.join(dirOf(loanId), `article-${Math.trunc(Number(n))}.${ext}`);
    try { await fs.access(file); return file; } catch { /* try next */ }
  }
  return null;
}

// All stored photos of a loan as { lineNo: dataUrl }
export async function loadLoanPhotos(loanId) {
  let names = [];
  try { names = await fs.readdir(dirOf(loanId)); } catch { return {}; }
  const out = {};
  for (const n of names) {
    const m = /^article-(\d+)\.(jpg|png)$/.exec(n);
    if (!m) continue;
    const b = await fs.readFile(path.join(dirOf(loanId), n));
    out[m[1]] = `data:image/${m[2] === 'png' ? 'png' : 'jpeg'};base64,${b.toString('base64')}`;
  }
  return out;
}

// Replaces all photos of a loan with the given set: written to a new folder first, then swapped in
export async function replaceLoanPhotos(loanId, photos) {
  const dir = dirOf(loanId);
  const fresh = `${dir}.new`;
  const old = `${dir}.old`;
  await fs.rm(fresh, { recursive: true, force: true });
  await fs.mkdir(fresh, { recursive: true });
  for (const p of photos) {
    const [, type, b64] = IMG.exec(p.data);
    await fs.writeFile(path.join(fresh, `article-${p.n}.${type === 'png' ? 'png' : 'jpg'}`), Buffer.from(b64, 'base64'));
  }
  await fs.rm(old, { recursive: true, force: true });
  try { await fs.rename(dir, old); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  await fs.rename(fresh, dir);
  await fs.rm(old, { recursive: true, force: true });
}

// data:image/...;base64,... -> { type: 'jpg' | 'png', buf } for storing in the database
export function photoBytes(dataUrl) {
  const m = IMG.exec(dataUrl || '');
  return m ? { type: m[1] === 'png' ? 'png' : 'jpg', buf: Buffer.from(m[2], 'base64') } : null;
}
// stored bytes -> data URL
export const photoDataUrl = (buf, type) => (buf ? `data:image/${type === 'png' ? 'png' : 'jpeg'};base64,${Buffer.from(buf).toString('base64')}` : null);

// Removes a loan's photo files (once its photos are kept in the database)
export const removeLoanPhotoFiles = (loanId) => fs.rm(dirOf(loanId), { recursive: true, force: true });
