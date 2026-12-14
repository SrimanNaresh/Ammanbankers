import { Router } from 'express';
import { getPool, sql } from '../db.js';
import { requireAuth, requirePerm, requireAnyPerm } from '../auth.js';
import { saveKyc, loadKyc, deleteKyc, kycPdfPath, isKycImage } from '../kyc.js';

const r = Router();
r.use(requireAuth);

export const ID_PROOFS = ['Aadhaar', 'PAN', 'Voter ID', 'Driving Licence', 'Ration Card', 'Passport'];
const RELATIONS = ['S/o', 'D/o', 'W/o', 'C/o'];
const GENDERS = ['Male', 'Female', 'Other'];

// body key -> [column, type, max length]
const FIELDS = {
  customerName: ['CustomerName', 100], relationType: ['RelationType', 5], relationName: ['RelationName', 100],
  gender: ['Gender', 10], mobile: ['Mobile', 15], altMobile: ['AltMobile', 15], email: ['Email', 120],
  address: ['Address', 250], city: ['City', 80], pincode: ['Pincode', 10], idProofType: ['IdProofType', 30],
  idProofNo: ['IdProofNo', 30], nomineeName: ['NomineeName', 100], nomineeRelation: ['NomineeRelation', 30],
  occupation: ['Occupation', 60], remarks: ['Remarks', 250],
};
const LIST_COLS = `c.CustomerId AS id, c.CustomerCode AS code, c.CustomerName AS customerName, c.RelationType AS relationType,
  c.RelationName AS relationName, c.Mobile AS mobile, c.City AS city, c.IdProofType AS idProofType, c.IdProofNo AS idProofNo,
  c.IsActive AS isActive, c.CreatedAt AS createdAt, CASE WHEN LEN(c.Photo) > 0 THEN 1 ELSE 0 END AS hasPhoto,
  (SELECT COUNT(*) FROM dbo.Loans l WHERE l.CustomerId = c.CustomerId) AS loanCount,
  (SELECT COUNT(*) FROM dbo.Loans l WHERE l.CustomerId = c.CustomerId AND l.Status = 'Open') AS openLoans`;

const MAX_DOCS = 3;
const clean = (v) => (v == null ? null : String(v).trim() || null);

function validate(b) {
  const v = {};
  for (const [k, [, len]] of Object.entries(FIELDS)) v[k] = clean(b[k])?.slice(0, len) ?? null;
  if (!v.customerName) return { error: 'Customer name is required' };
  if (!v.mobile || !/^[6-9]\d{9}$/.test(v.mobile)) return { error: 'Mobile must be a 10-digit Indian number' };
  if (v.altMobile && !/^\d{10}$/.test(v.altMobile)) return { error: 'Alternate mobile must be 10 digits' };
  if (v.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email)) return { error: 'Email address looks wrong' };
  if (v.pincode && !/^\d{6}$/.test(v.pincode)) return { error: 'Pincode must be 6 digits' };
  if (v.relationType && !RELATIONS.includes(v.relationType)) return { error: 'Choose a valid relation' };
  if (v.gender && !GENDERS.includes(v.gender)) return { error: 'Choose a valid gender' };
  if (v.idProofType && !ID_PROOFS.includes(v.idProofType)) return { error: 'Choose a valid ID proof' };
  if (v.idProofNo) {
    v.idProofNo = v.idProofNo.toUpperCase().replace(/\s+/g, v.idProofType === 'Aadhaar' ? '' : ' ');
    if (v.idProofType === 'Aadhaar' && !/^\d{12}$/.test(v.idProofNo)) return { error: 'Aadhaar number must be 12 digits' };
    if (v.idProofType === 'PAN' && !/^[A-Z]{5}\d{4}[A-Z]$/.test(v.idProofNo)) return { error: 'PAN must look like ABCDE1234F' };
  }
  if (v.idProofNo && !v.idProofType) return { error: 'Choose the ID proof type' };
  let dob = null;
  if (b.dateOfBirth) {
    dob = new Date(b.dateOfBirth);
    if (Number.isNaN(dob.getTime()) || dob > new Date() || dob.getFullYear() < 1900) return { error: 'Date of birth looks wrong' };
  }
  let income = null;
  if (b.annualIncome !== undefined && b.annualIncome !== null && b.annualIncome !== '') {
    income = Number(b.annualIncome);
    if (!Number.isFinite(income) || income < 0 || income >= 1e12) return { error: 'Annual income looks wrong' };
    income = Math.round(income * 100) / 100;
  }
  // photo not sent (the Customer form leaves it out) = keep the saved photo on edit, none on a new customer
  const keepPhoto = b.photo === undefined;
  const photo = b.photo || null;
  if (photo && (!/^data:image\/(png|jpeg|webp);base64,/.test(photo) || photo.length > 400_000)) {
    return { error: 'Photo must be a PNG, JPG or WEBP image under 300 KB' };
  }
  let docs; // undefined = leave stored documents unchanged
  if (b.documents !== undefined) {
    if (!Array.isArray(b.documents) || b.documents.length > MAX_DOCS) return { error: `Add at most ${MAX_DOCS} ID proof photos` };
    if (b.documents.some((d) => !isKycImage(d) || d.length > 900_000)) {
      return { error: 'Each ID proof photo must be a JPG or PNG image under 650 KB' };
    }
    docs = b.documents;
  }
  return { v, dob, income, photo, keepPhoto, docs, isActive: b.isActive !== false };
}

function bind(q, x) {
  for (const [k, [c, len]] of Object.entries(FIELDS)) q.input(c, sql.NVarChar(len), x.v[k]);
  q.input('DateOfBirth', sql.Date, x.dob).input('AnnualIncome', sql.Decimal(14, 2), x.income).input('Photo', sql.NVarChar(sql.MAX), x.photo).input('IsActive', sql.Bit, x.isActive);
  return q;
}
const COLS = [...Object.values(FIELDS).map(([c]) => c), 'DateOfBirth', 'AnnualIncome', 'Photo', 'IsActive'];

async function duplicateMobile(pool, mobile, exceptId = 0) {
  const { recordset } = await pool.request().input('m', sql.NVarChar(15), mobile).input('id', sql.Int, exceptId)
    .query('SELECT TOP 1 CustomerCode AS code, CustomerName AS name FROM dbo.Customers WHERE Mobile = @m AND CustomerId <> @id');
  return recordset[0];
}

// GET /api/customers?q=&status=active|inactive|all&page=1&pageSize=20
r.get('/', requirePerm(['customers.list', 'customers.register']), async (req, res, next) => {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const size = Math.min(100, Math.max(5, Number(req.query.pageSize) || 20));
    const q = String(req.query.q || '').trim();
    const status = req.query.status || 'active';
    const where = ['1 = 1'];
    if (status === 'active') where.push('c.IsActive = 1');
    if (status === 'inactive') where.push('c.IsActive = 0');
    if (q) where.push(`(c.CustomerName LIKE @q OR c.Mobile LIKE @q OR c.AltMobile LIKE @q OR c.CustomerCode LIKE @q
                       OR c.City LIKE @q OR c.IdProofNo LIKE @q OR c.RelationName LIKE @q)`);
    const pool = await getPool();
    const mk = () => pool.request().input('q', sql.NVarChar(110), `%${q.replace(/[%_[]/g, '[$&]')}%`);
    const [rows, count, totals] = await Promise.all([
      mk().input('off', sql.Int, (page - 1) * size).input('n', sql.Int, size).query(`
        SELECT ${LIST_COLS} FROM dbo.Customers c WHERE ${where.join(' AND ')}
        ORDER BY c.CustomerId DESC OFFSET @off ROWS FETCH NEXT @n ROWS ONLY`),
      mk().query(`SELECT COUNT(*) AS n FROM dbo.Customers c WHERE ${where.join(' AND ')}`),
      pool.request().query(`SELECT COUNT(*) AS total, SUM(CASE WHEN IsActive = 1 THEN 1 ELSE 0 END) AS active,
        SUM(CASE WHEN CAST(CreatedAt AS date) = CAST(SYSUTCDATETIME() AS date) THEN 1 ELSE 0 END) AS today,
        (SELECT COUNT(DISTINCT CustomerId) FROM dbo.Loans WHERE Status = 'Open') AS withLoans FROM dbo.Customers`),
    ]);
    res.json({ customers: rows.recordset, total: count.recordset[0].n, page, pageSize: size, summary: totals.recordset[0] });
  } catch (e) { next(e); }
});

r.get('/options', requirePerm(['customers.list', 'customers.register']), (req, res) =>
  res.json({ idProofs: ID_PROOFS, relations: RELATIONS, genders: GENDERS }));

r.get('/:id', requirePerm(['customers.list', 'customers.register']), async (req, res, next) => {
  try {
    const pool = await getPool();
    const { recordset } = await pool.request().input('id', sql.Int, Number(req.params.id)).query(`
      SELECT ${LIST_COLS}, c.Gender AS gender, c.DateOfBirth AS dateOfBirth, c.AltMobile AS altMobile, c.Email AS email,
             c.Address AS address, c.Pincode AS pincode, c.NomineeName AS nomineeName, c.NomineeRelation AS nomineeRelation,
             c.Photo AS photo, c.Remarks AS remarks, c.Occupation AS occupation, c.AnnualIncome AS annualIncome, c.UpdatedAt AS updatedAt, u.FullName AS createdByName
      FROM dbo.Customers c LEFT JOIN dbo.Users u ON u.UserId = c.CreatedBy WHERE c.CustomerId = @id`);
    if (!recordset[0]) return res.status(404).json({ error: 'Customer not found' });
    res.json({ customer: { ...recordset[0], ...(await loadKyc(recordset[0].id)) } });
  } catch (e) { next(e); }
});

// The customer's ID proof photos as one PDF (built when the customer is saved)
r.get('/:id/id-proof.pdf', requirePerm(['customers.list', 'customers.register']), async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(404).json({ error: 'Not found' });
    const pool = await getPool();
    const { recordset } = await pool.request().input('id', sql.Int, id).query('SELECT CustomerCode AS code FROM dbo.Customers WHERE CustomerId = @id');
    if (!recordset[0]) return res.status(404).json({ error: 'Customer not found' });
    res.setHeader('Content-Disposition', `inline; filename="${String(recordset[0].code || id).replace(/[^\w-]/g, '')}-id-proof.pdf"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.sendFile(kycPdfPath(id), (err) => { if (err && !res.headersSent) res.status(404).json({ error: 'No ID proof PDF saved for this customer' }); });
  } catch (e) { next(e); }
});

r.post('/', requirePerm('customers.register', 'add'), async (req, res, next) => {
  try {
    const x = validate(req.body || {});
    if (x.error) return res.status(400).json({ error: x.error });
    const pool = await getPool();
    const dup = await duplicateMobile(pool, x.v.mobile);
    if (dup && !req.body.allowDuplicate) {
      return res.status(409).json({ error: `Mobile ${x.v.mobile} is already used by ${dup.name} (${dup.code})`, code: 'DUP_MOBILE' });
    }
    const q = bind(pool.request(), x).input('CreatedBy', sql.Int, req.user.id);
    const { recordset } = await q.query(`INSERT INTO dbo.Customers (${COLS.join(', ')}, CreatedBy)
      OUTPUT INSERTED.CustomerId AS id, INSERTED.CustomerCode AS code
      VALUES (${COLS.map((c) => `@${c}`).join(', ')}, @CreatedBy)`);
    try {
      await saveKyc(recordset[0].id, x.docs, { code: recordset[0].code, name: x.v.customerName, idType: x.v.idProofType });
    } catch (e) {
      console.error('ID proof PDF not saved for customer', recordset[0].id, e.message);
      return res.status(201).json({ ...recordset[0], warning: 'Customer saved, but the ID proof PDF could not be saved. Edit the customer and save again.' });
    }
    res.status(201).json(recordset[0]);
  } catch (e) { next(e); }
});

r.put('/:id', requirePerm('customers.list', 'edit'), async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const x = validate(req.body || {});
    if (x.error) return res.status(400).json({ error: x.error });
    const pool = await getPool();
    const dup = await duplicateMobile(pool, x.v.mobile, id);
    if (dup && !req.body.allowDuplicate) {
      return res.status(409).json({ error: `Mobile ${x.v.mobile} is already used by ${dup.name} (${dup.code})`, code: 'DUP_MOBILE' });
    }
    if (!x.isActive) {
      const open = await pool.request().input('id', sql.Int, id).query("SELECT COUNT(*) AS n FROM dbo.Loans WHERE CustomerId = @id AND Status = 'Open'");
      if (open.recordset[0].n) return res.status(400).json({ error: 'This customer has open loans, so they cannot be made inactive' });
    }
    const q = bind(pool.request(), x).input('id', sql.Int, id);
    const r2 = await q.query(`UPDATE dbo.Customers SET ${COLS.filter((c) => !(x.keepPhoto && c === 'Photo')).map((c) => `${c} = @${c}`).join(', ')}, UpdatedAt = SYSUTCDATETIME()
      WHERE CustomerId = @id`);
    if (!r2.rowsAffected[0]) return res.status(404).json({ error: 'Customer not found' });
    const code = (await pool.request().input('id', sql.Int, id).query('SELECT CustomerCode AS code FROM dbo.Customers WHERE CustomerId = @id')).recordset[0]?.code;
    try {
      await saveKyc(id, x.docs, { code, name: x.v.customerName, idType: x.v.idProofType });
    } catch (e) {
      console.error('ID proof PDF not saved for customer', id, e.message);
      return res.json({ ok: true, warning: 'Customer saved, but the ID proof PDF could not be saved. Try saving again.' });
    }
    res.json({ ok: true });
  } catch (e) { next(e); }
});

// GET /api/customers/:id/photo -> {photo} (data URL or null), for the small photos in the Customer and Loan lists
r.get('/:id(\\d+)/photo', requireAnyPerm([['customers.list', 'view'], ['customers.register', 'view'], ['loans.list', 'view'], ['loans.new', 'view']]), async (req, res, next) => {
  try {
    const pool = await getPool();
    const { recordset } = await pool.request().input('id', sql.Int, Number(req.params.id))
      .query('SELECT Photo AS photo FROM dbo.Customers WHERE CustomerId = @id');
    if (!recordset[0]) return res.status(404).json({ error: 'Customer not found' });
    res.set('Cache-Control', 'private, no-cache');
    res.json({ photo: recordset[0].photo || null });
  } catch (e) { next(e); }
});

// PUT /api/customers/:id/photo {photo: data URL | null} -> changes only the customer's photo
// (from the loan form's Customer details too, so loan staff can add it while pledging)
r.put('/:id(\\d+)/photo', requireAnyPerm([['customers.list', 'edit'], ['loans.new', 'add']]), async (req, res, next) => {
  try {
    const photo = req.body?.photo || null;
    if (photo && (!/^data:image\/(png|jpeg|webp);base64,/.test(photo) || photo.length > 400_000)) {
      return res.status(400).json({ error: 'Photo must be a PNG, JPG or WEBP image under 300 KB' });
    }
    const pool = await getPool();
    const r2 = await pool.request().input('id', sql.Int, Number(req.params.id)).input('Photo', sql.NVarChar(sql.MAX), photo)
      .query('UPDATE dbo.Customers SET Photo = @Photo, UpdatedAt = SYSUTCDATETIME() WHERE CustomerId = @id');
    if (!r2.rowsAffected[0]) return res.status(404).json({ error: 'Customer not found' });
    res.json({ ok: true, photo });
  } catch (e) { next(e); }
});

// Deletes only customers with no loan history; others must be made inactive instead
r.delete('/:id', requirePerm('customers.list', 'delete'), async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const pool = await getPool();
    const loans = await pool.request().input('id', sql.Int, id).query('SELECT COUNT(*) AS n FROM dbo.Loans WHERE CustomerId = @id');
    if (loans.recordset[0].n) return res.status(400).json({ error: 'This customer has loan history. Make them inactive instead of deleting.' });
    const r2 = await pool.request().input('id', sql.Int, id).query('DELETE FROM dbo.Customers WHERE CustomerId = @id');
    if (!r2.rowsAffected[0]) return res.status(404).json({ error: 'Customer not found' });
    await deleteKyc(id).catch((e) => console.error('Could not remove ID proof files for customer', id, e.message));
    res.json({ ok: true });
  } catch (e) { next(e); }
});

export default r;
