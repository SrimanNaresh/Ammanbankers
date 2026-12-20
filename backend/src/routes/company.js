import { Router } from 'express';
import { getPool, sql } from '../db.js';
import { requireAuth, requirePerm } from '../auth.js';
import { receiptNotes } from './notes.js';

const r = Router();
const FIELDS = {
  companyName: ['CompanyName', 150], tagline: ['Tagline', 150], address: ['Address', 300], city: ['City', 80],
  state: ['State', 80], pincode: ['Pincode', 10], phone: ['Phone', 20], mobile: ['Mobile', 20], email: ['Email', 120],
  website: ['Website', 120], gstin: ['GSTIN', 20], licenseNo: ['LicenseNo', 50],
  whatsappNo: ['WhatsAppNo', 20], whatsappOwner: ['WhatsAppOwner', 10],
};
// WhatsApp: the number used to send messages to customers, and whether it is the shop's or the owner's
let ready = false;
async function ensureCols(pool) {
  if (ready) return;
  await pool.request().query(`
    IF COL_LENGTH('dbo.Company', 'WhatsAppNo') IS NULL ALTER TABLE dbo.Company ADD WhatsAppNo NVARCHAR(20) NULL;
    IF COL_LENGTH('dbo.Company', 'WhatsAppOwner') IS NULL ALTER TABLE dbo.Company ADD WhatsAppOwner NVARCHAR(10) NULL;`);
  ready = true;
}
const SELECT = `SELECT TOP 1 ${Object.entries(FIELDS).map(([k, [c]]) => `${c} AS ${k}`).join(', ')}, Logo AS logo, UpdatedAt AS updatedAt FROM dbo.Company ORDER BY CompanyId`;

// Name, tagline and logo only: used by the top bar and the login page, before sign-in
r.get('/brand', async (req, res, next) => {
  try {
    const pool = await getPool();
    const row = (await pool.request().query('SELECT TOP 1 CompanyName AS companyName, Tagline AS tagline, Logo AS logo FROM dbo.Company ORDER BY CompanyId')).recordset[0];
    res.setHeader('Cache-Control', 'no-cache');
    res.json(row || {});
  } catch (e) { next(e); }
});

// Letterhead for printed receipts, with the points from Configuration -> Notes: any signed-in user (no Company Master or Notes permission needed)
r.get('/letterhead', requireAuth, async (req, res, next) => {
  try {
    const pool = await getPool();
    await ensureCols(pool);
    res.setHeader('Cache-Control', 'private, no-cache');
    const company = (await pool.request().query(SELECT)).recordset[0] || null;
    if (company) company.notes = await receiptNotes(pool);
    res.json({ company });
  } catch (e) { next(e); }
});

r.get('/', requireAuth, requirePerm('config.company'), async (req, res, next) => {
  try {
    const pool = await getPool();
    await ensureCols(pool);
    res.json({ company: (await pool.request().query(SELECT)).recordset[0] || null });
  } catch (e) { next(e); }
});

r.put('/', requireAuth, requirePerm('config.company', 'edit'), async (req, res, next) => {
  try {
    const b = req.body || {};
    if (!b.companyName || !String(b.companyName).trim()) return res.status(400).json({ error: 'Company name is required' });
    if (b.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(b.email)) return res.status(400).json({ error: 'Email address looks wrong' });
    if (b.pincode && !/^\d{6}$/.test(b.pincode)) return res.status(400).json({ error: 'Pincode must be 6 digits' });
    if (b.gstin && !/^[0-9A-Z]{15}$/.test(String(b.gstin).toUpperCase())) return res.status(400).json({ error: 'GSTIN must be 15 characters' });
    if (b.logo && (!/^data:image\/(png|jpeg|webp|svg\+xml);base64,/.test(b.logo) || b.logo.length > 400_000)) {
      return res.status(400).json({ error: 'Logo must be a PNG, JPG, WEBP or SVG under 300 KB' });
    }
    // 10-digit mobile, or with the country code (91 + 10 digits); spaces, + and - are dropped
    if (b.whatsappNo != null && String(b.whatsappNo).trim()) {
      const n = String(b.whatsappNo).replace(/[\s+()-]/g, '');
      if (!/^(\d{10}|\d{11,15})$/.test(n)) return res.status(400).json({ error: 'WhatsApp number must be a 10-digit mobile, or with the country code' });
      b.whatsappNo = n;
    }
    if (b.whatsappOwner && !['Shop', 'Owner'].includes(b.whatsappOwner)) b.whatsappOwner = 'Shop';
    const pool = await getPool();
    await ensureCols(pool);
    const q = pool.request();
    for (const [k, [c, len]] of Object.entries(FIELDS)) {
      let v = b[k] == null ? null : String(b[k]).trim() || null;
      if (k === 'gstin' && v) v = v.toUpperCase();
      q.input(c, sql.NVarChar(len), v ? v.slice(0, len) : null);
    }
    q.input('Logo', sql.NVarChar(sql.MAX), b.logo || null);
    const cols = [...Object.values(FIELDS).map(([c]) => c), 'Logo'];
    await q.query(`
      IF EXISTS (SELECT 1 FROM dbo.Company)
        UPDATE dbo.Company SET ${cols.map((c) => `${c} = @${c}`).join(', ')}, UpdatedAt = SYSUTCDATETIME()
        WHERE CompanyId = (SELECT MIN(CompanyId) FROM dbo.Company)
      ELSE
        INSERT INTO dbo.Company (${cols.join(', ')}) VALUES (${cols.map((c) => `@${c}`).join(', ')})`);
    res.json({ ok: true });
  } catch (e) { next(e); }
});

export default r;
