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
