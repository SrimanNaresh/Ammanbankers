// ID proof photos of a customer, kept as files on the server:
//   <UPLOAD_DIR>/customers/<customerId>/photo-1.jpg ... photo-3.jpg  (originals, for editing)
//   <UPLOAD_DIR>/customers/<customerId>/id-proof.pdf                 (all photos in one PDF, one per A4 page)
// UPLOAD_DIR defaults to <app>/uploads; on the server deploy.py links that to a folder kept between deploys.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

const here = path.dirname(fileURLToPath(import.meta.url));
export const UPLOAD_DIR = path.resolve(process.env.UPLOAD_DIR || path.join(here, '..', '..', 'uploads'));
const PDF_NAME = 'id-proof.pdf';
const dirOf = (id) => path.join(UPLOAD_DIR, 'customers', String(Math.trunc(Number(id))));
export const kycPdfPath = (id) => path.join(dirOf(id), PDF_NAME);

const IMG = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/=]+)$/;
export const isKycImage = (d) => typeof d === 'string' && IMG.test(d);

const two = (n) => String(n).padStart(2, '0');
const stamp = (d) => `${two(d.getDate())}-${two(d.getMonth() + 1)}-${d.getFullYear()} ${two(d.getHours())}:${two(d.getMinutes())}`;
const ascii = (s) => String(s || '').replace(/[^\x20-\x7E]/g, '?'); // standard PDF fonts cover Latin text only

async function buildPdf(images, info) {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`ID proof - ${ascii(info.code)} ${ascii(info.name)}`);
  pdf.setAuthor('Amman Bankers');
  pdf.setCreator('Amman Bankers');
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const [W, H, M] = [595.28, 841.89, 36]; // A4 in points, 0.5 inch margin
  const navy = rgb(0.12, 0.23, 0.44);
  const grey = rgb(0.4, 0.45, 0.52);
  for (const [i, im] of images.entries()) {
    const page = pdf.addPage([W, H]);
    page.drawRectangle({ x: 0, y: H - 64, width: W, height: 64, color: navy });
    page.drawText('Amman Bankers - Customer ID proof', { x: M, y: H - 30, size: 15, font: bold, color: rgb(1, 1, 1) });
    page.drawText(ascii([info.code, info.name, info.idType].filter(Boolean).join('   |   ')),
      { x: M, y: H - 50, size: 10.5, font, color: rgb(0.85, 0.9, 1) });
    const pic = im.type === 'png' ? await pdf.embedPng(im.bytes) : await pdf.embedJpg(im.bytes);
    const boxW = W - M * 2;
    const boxH = H - 64 - M * 2 - 24;
    const k = Math.min(boxW / pic.width, boxH / pic.height, 2.5);
    const w = pic.width * k;
    const h = pic.height * k;
    page.drawImage(pic, { x: (W - w) / 2, y: M + 24 + (boxH - h) / 2, width: w, height: h });
    page.drawText(`Photo ${i + 1} of ${images.length}`, { x: M, y: M, size: 9, font, color: grey });
    const saved = `Saved ${stamp(info.at)}`;
    page.drawText(saved, { x: W - M - font.widthOfTextAtSize(saved, 9), y: M, size: 9, font, color: grey });
  }
  return pdf.save();
}

// docs: array of data URLs (empty = remove all), or undefined to leave the stored files unchanged
export async function saveKyc(id, docs, info) {
  if (docs === undefined) return;
  const images = docs.map((d) => { const [, type, b64] = IMG.exec(d); return { type, bytes: Buffer.from(b64, 'base64') }; });
  const pdfBytes = images.length ? await buildPdf(images, { ...info, at: new Date() }) : null; // build first: a bad image changes nothing
  const dir = dirOf(id);
  const tmp = `${dir}.saving`;
  await fs.rm(tmp, { recursive: true, force: true });
  if (pdfBytes) {
    await fs.mkdir(tmp, { recursive: true });
    for (const [i, im] of images.entries()) await fs.writeFile(path.join(tmp, `photo-${i + 1}.${im.type === 'png' ? 'png' : 'jpg'}`), im.bytes);
    await fs.writeFile(path.join(tmp, PDF_NAME), pdfBytes);
  }
  await fs.rm(dir, { recursive: true, force: true });
  if (pdfBytes) await fs.rename(tmp, dir);
}

// Returns the stored photos as data URLs (for the edit form) and whether the PDF exists
export async function loadKyc(id) {
  const dir = dirOf(id);
  let names = [];
  try { names = await fs.readdir(dir); } catch { return { documents: [], hasIdPdf: false }; }
  const photos = names.filter((n) => /^photo-\d\.(jpg|png)$/.test(n)).sort();
  const documents = [];
  for (const n of photos) {
    const b = await fs.readFile(path.join(dir, n));
    documents.push(`data:image/${n.endsWith('.png') ? 'png' : 'jpeg'};base64,${b.toString('base64')}`);
  }
  return { documents, hasIdPdf: names.includes(PDF_NAME) };
}

export const deleteKyc = (id) => fs.rm(dirOf(id), { recursive: true, force: true });
