import { Router } from 'express';
import { getPool, sql } from '../db.js';
import { requireAuth, requirePerm, requireAdmin } from '../auth.js';
import { loadKyc } from '../kyc.js';
import { saveLoanPhotos, replaceLoanPhotos, findLoanPhoto, loadLoanPhotos, photoBytes, photoDataUrl, removeLoanPhotoFiles, isArticlePhoto, MAX_LOAN_PHOTOS } from '../loanPhotos.js';
import { loadArticles, addArticle, renameArticle, deleteArticle, typeList, cleanName, ArticleError } from '../articles.js';
import { MAX_RATE } from './interestRates.js';
import { payCols, GIVEN } from './collections.js';
import { ensureLoanNoTables, nextLoanNo } from '../loanNo.js';

const r = Router();
r.use(requireAuth);

const num = (v) => (v === undefined || v === null || v === '' ? null : Number(v));
const clean = (v, len) => (v == null ? null : String(v).trim().slice(0, len) || null);
const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) && !Number.isNaN(new Date(v).getTime());

// Article names for the loan form: GET list, POST {name} add, PUT {from, name} rename, DELETE {name} remove
const articleReply = (res, next) => (e) => (e instanceof ArticleError ? res.status(e.status).json({ error: e.message }) : next(e));
r.get('/articles', requirePerm('loans.new'), (req, res, next) => {
  loadArticles().then((articles) => res.json({ articles }), next);
});
r.post('/articles', requirePerm('loans.new', 'add'), (req, res, next) => {
  addArticle(cleanName(req.body?.name)).then((articles) => res.json({ articles }), articleReply(res, next));
});
r.put('/articles', requirePerm('loans.new', 'edit'), (req, res, next) => {
  renameArticle(cleanName(req.body?.from), cleanName(req.body?.name)).then((articles) => res.json({ articles }), articleReply(res, next));
});
r.delete('/articles', requirePerm('loans.new', 'delete'), (req, res, next) => {
  deleteArticle(cleanName(req.body?.name)).then((articles) => res.json({ articles }), articleReply(res, next));
});

// Article types (Gold, Silver, ...): same as above at /types, answered as { articles: [...] } so one picker serves both
r.get('/types', requirePerm('loans.new'), (req, res, next) => {
  typeList.load().then((articles) => res.json({ articles }), next);
});
r.post('/types', requirePerm('loans.new', 'add'), (req, res, next) => {
  typeList.add(cleanName(req.body?.name)).then((articles) => res.json({ articles }), articleReply(res, next));
});
r.put('/types', requirePerm('loans.new', 'edit'), (req, res, next) => {
  typeList.rename(cleanName(req.body?.from), cleanName(req.body?.name)).then((articles) => res.json({ articles }), articleReply(res, next));
});
r.delete('/types', requirePerm('loans.new', 'delete'), (req, res, next) => {
  typeList.remove(cleanName(req.body?.name)).then((articles) => res.json({ articles }), articleReply(res, next));
});

// GET /api/loans/:id/photos/:n -> photo of article line n
r.get('/:id(\\d+)/photos/:n(\\d+)', requirePerm(['loans.new', 'loans.list']), async (req, res, next) => {
  try {
    res.setHeader('Cache-Control', 'private, no-store');
    const pool = await getPool();
    if ((await itemCols(pool)).photo) {
      const { recordset } = await pool.request().input('id', sql.Int, Number(req.params.id)).input('n', sql.Int, Number(req.params.n))
        .query('SELECT Photo, PhotoType FROM dbo.LoanItems WHERE LoanId = @id AND SortOrder = @n AND Photo IS NOT NULL');
      if (recordset[0]) return res.type(recordset[0].PhotoType === 'png' ? 'png' : 'jpeg').send(recordset[0].Photo);
    }
    const file = await findLoanPhoto(req.params.id, req.params.n); // older loans: photo kept as a file
    if (!file) return res.status(404).json({ error: 'Photo not found' });
    res.sendFile(file);
  } catch (e) { next(e); }
});

// GET /api/loans/next-no -> suggested next pledge receipt number
r.get('/next-no', requirePerm('loans.new'), async (req, res, next) => {
  try {
    const pool = await getPool();
    await ensureLoanNoTables(pool);
    // ?date= the loan date: its financial year picks the series in Configuration -> Loan No Settings
    const date = /^\d{4}-\d{2}-\d{2}$/.test(req.query.date || '') ? req.query.date : null;
    const n = await nextLoanNo(() => pool.request(), date);
    res.json({ loanNo: n.loanNo, finYear: n.finYear, configured: n.seq != null });
  } catch (e) { next(e); }
});

// GET /api/loans/customers?q= -> active customers to pledge for (name, code, mobile, city)
r.get('/customers', requirePerm('loans.new'), async (req, res, next) => {
  try {
    const q = String(req.query.q || '').trim();
    if (q.length < 2) return res.json({ customers: [] });
    const pool = await getPool();
    const { recordset } = await pool.request().input('q', sql.NVarChar(110), `%${q.replace(/[%_[]/g, '[$&]')}%`).query(`
      SELECT TOP 10 c.CustomerId AS id, c.CustomerCode AS code, c.CustomerName AS customerName, c.RelationType AS relationType,
             c.RelationName AS relationName, c.Mobile AS mobile, c.Address AS address, c.City AS city, c.NomineeName AS nomineeName,
             (SELECT COUNT(*) FROM dbo.Loans l WHERE l.CustomerId = c.CustomerId AND l.Status = 'Open') AS openLoans
      FROM dbo.Customers c
      WHERE c.IsActive = 1 AND (c.CustomerName LIKE @q OR c.Mobile LIKE @q OR c.CustomerCode LIKE @q OR c.RelationName LIKE @q)
      ORDER BY c.CustomerName`);
    res.json({ customers: recordset });
  } catch (e) { next(e); }
});

// GET /api/loans/customers/:id -> full details of the chosen pledger (address, ID proof, nominee, photos)
r.get('/customers/:id(\\d+)', requirePerm('loans.new'), async (req, res, next) => {
  try {
    const pool = await getPool();
    const { recordset } = await pool.request().input('id', sql.Int, Number(req.params.id)).query(`
      SELECT c.CustomerId AS id, c.CustomerCode AS code, c.CustomerName AS customerName, c.RelationType AS relationType,
             c.RelationName AS relationName, c.Gender AS gender, c.DateOfBirth AS dateOfBirth, c.Mobile AS mobile,
             c.AltMobile AS altMobile, c.Email AS email, c.Address AS address, c.City AS city, c.Pincode AS pincode,
             c.IdProofType AS idProofType, c.IdProofNo AS idProofNo, c.Occupation AS occupation,
             c.NomineeName AS nomineeName, c.NomineeRelation AS nomineeRelation, c.Photo AS photo, c.IsActive AS isActive,
             c.AnnualIncome AS annualIncome, c.Remarks AS remarks, c.CreatedAt AS createdAt,
             (SELECT COUNT(*) FROM dbo.Loans l WHERE l.CustomerId = c.CustomerId) AS loanCount,
             (SELECT COUNT(*) FROM dbo.Loans l WHERE l.CustomerId = c.CustomerId AND l.Status = 'Open') AS openLoans,
             (SELECT ISNULL(SUM(l.Principal), 0) FROM dbo.Loans l WHERE l.CustomerId = c.CustomerId AND l.Status = 'Open') AS openPrincipal
      FROM dbo.Customers c WHERE c.CustomerId = @id`);
    if (!recordset[0]) return res.status(404).json({ error: 'Customer not found' });
    const kyc = await loadKyc(recordset[0].id).catch(() => ({ documents: [] }));
    res.setHeader('Cache-Control', 'private, no-store');
    res.json({ customer: { ...recordset[0], documents: kyc.documents || [] } });
  } catch (e) { next(e); }
});

// LoanItems.Weight / Photo / PhotoType are added by database/schema.sql. Until they are there, loans save
// without per-article weights and keep article photos as files under UPLOAD_DIR/loans/<id>/.
// LoanItems.MetalType (Gold / Silver ...) and GrossWt (weight before deduction) are added here on first use
// when missing (also in schema.sql). Weight is the net weight (incl. deduction).
let itemColsCache = null;
let newColsTried = false;
async function itemCols(pool) {
  if (itemColsCache?.weight && itemColsCache?.photo && itemColsCache?.type && itemColsCache?.gross && itemColsCache?.loanGross && itemColsCache?.loanStone && itemColsCache?.stone) return itemColsCache;
  const read = () => pool.request().query(`SELECT COL_LENGTH('dbo.LoanItems', 'Weight') AS w,
    COL_LENGTH('dbo.LoanItems', 'Photo') AS p, COL_LENGTH('dbo.LoanItems', 'PhotoType') AS pt, COL_LENGTH('dbo.LoanItems', 'MetalType') AS mt,
    COL_LENGTH('dbo.LoanItems', 'GrossWt') AS gw, COL_LENGTH('dbo.Loans', 'TotalGrossWt') AS tg, COL_LENGTH('dbo.Loans', 'StoneWt') AS sw, COL_LENGTH('dbo.LoanItems', 'StoneWt') AS isw`);
  let { recordset } = await read();
  if ((recordset[0].mt == null || recordset[0].gw == null || recordset[0].tg == null || recordset[0].sw == null || recordset[0].isw == null) && !newColsTried) {
    newColsTried = true;
    try {
      await pool.request().query(`IF COL_LENGTH('dbo.LoanItems', 'MetalType') IS NULL ALTER TABLE dbo.LoanItems ADD MetalType NVARCHAR(30) NULL;
        IF COL_LENGTH('dbo.LoanItems', 'GrossWt') IS NULL ALTER TABLE dbo.LoanItems ADD GrossWt DECIMAL(10,3) NULL;
        IF COL_LENGTH('dbo.Loans', 'TotalGrossWt') IS NULL ALTER TABLE dbo.Loans ADD TotalGrossWt DECIMAL(10,3) NULL;
        IF COL_LENGTH('dbo.Loans', 'StoneWt') IS NULL ALTER TABLE dbo.Loans ADD StoneWt DECIMAL(10,3) NULL;
        IF COL_LENGTH('dbo.LoanItems', 'StoneWt') IS NULL ALTER TABLE dbo.LoanItems ADD StoneWt DECIMAL(10,3) NULL;`);
      ({ recordset } = await read());
    } catch (e) { console.error('Could not add LoanItems.MetalType / GrossWt; run database/schema.sql', e.message); }
  }
  itemColsCache = { weight: recordset[0].w != null, photo: recordset[0].p != null && recordset[0].pt != null, type: recordset[0].mt != null,
    gross: recordset[0].gw != null, loanGross: recordset[0].tg != null, loanStone: recordset[0].sw != null, stone: recordset[0].isw != null };
  return itemColsCache;
}

// Writes the article lines of a loan (inside the transaction)
async function insertItems(tx, loanId, items, cols) {
  for (const [i, it] of items.entries()) {
    const ph = cols.photo ? photoBytes(it.photo) : null;
    const rq = new sql.Request(tx).input('LoanId', sql.Int, loanId).input('SortOrder', sql.Int, i + 1)
      .input('Description', sql.NVarChar(150), it.description).input('Qty', sql.Int, it.qty);
    const names = ['LoanId', 'SortOrder', 'Description', 'Qty'];
    if (cols.weight) { rq.input('Weight', sql.Decimal(10, 3), it.weight); names.push('Weight'); }
    if (cols.type) { rq.input('MetalType', sql.NVarChar(30), it.metalType); names.push('MetalType'); }
    if (cols.gross) { rq.input('GrossWt', sql.Decimal(10, 3), it.grossWeight); names.push('GrossWt'); }
    if (cols.stone) { rq.input('StoneWt', sql.Decimal(10, 3), it.stoneWeight); names.push('StoneWt'); }
    if (cols.photo) {
      rq.input('Photo', sql.VarBinary(sql.MAX), ph ? ph.buf : null).input('PhotoType', sql.VarChar(10), ph ? ph.type : null);
      names.push('Photo', 'PhotoType');
    }
    await rq.query(`INSERT INTO dbo.LoanItems (${names.join(', ')}) VALUES (${names.map((n) => '@' + n).join(', ')})`);
  }
}

function validate(b, autoNo = false) {
  const loanNo = autoNo ? '' : clean(b.loanNo, 20);
  if (!loanNo && !autoNo) return { error: 'Loan number is required' };
  const customerId = Number(b.customerId);
  if (!Number.isInteger(customerId) || customerId <= 0) return { error: 'Choose the customer' };
  if (!isDate(b.loanDate)) return { error: 'Loan date looks wrong' };
  const principal = num(b.principal);
  if (!(principal > 0) || principal >= 1e12) return { error: 'Enter the loan amount' };
  const interestRate = num(b.interestRate) ?? 0;
  if (!(interestRate >= 0)) return { error: 'Interest rate looks wrong' };
  if (interestRate > MAX_RATE) return { error: 'Interest rate can be at most 30%' };
  // Total weight: the sum of the articles' weights when every article has one, else the total sent
  const rawItems = (Array.isArray(b.items) ? b.items : []).filter((i) => clean(i.description, 150));
  const itemsWeight = rawItems.length && rawItems.every((i) => num(i.weight) > 0)
    ? Math.round(rawItems.reduce((s, i) => s + num(i.weight), 0) * 1000) / 1000 : null;
  const grossWeight = itemsWeight ?? num(b.grossWeight);
  if (!(grossWeight > 0) || grossWeight >= 1e6) return { error: 'Enter the weight of the articles' };
  const items = (Array.isArray(b.items) ? b.items : [])
    .map((i) => ({ description: clean(i.description, 150), metalType: clean(i.metalType, 30), qty: Math.trunc(num(i.qty) ?? 1), weight: num(i.weight), grossWeight: num(i.grossWeight),
      stoneWeight: num(i.stoneWeight) > 0 ? Math.round(num(i.stoneWeight) * 1000) / 1000 : null, photo: i.photo || null }))
    .filter((i) => i.description);
  if (!items.length) return { error: 'Add at least one pledged article' };
  // Stone weight is entered per article; it must be less than that article's "Weight incl. deduction"
  if (items.some((i) => i.stoneWeight !== null && !(i.weight > 0 && i.stoneWeight < i.weight - 1e-9))) return { error: 'Stone weight must be less than the gross weight' };
  // grossWeight = total of the articles' "Weight incl. deduction"; totalStone = total of the articles' stone weights
  // (older clients send only totalStone); net weight = grossWeight - totalStone (worked out when shown)
  const itemsStone = Math.round(items.reduce((s, i) => s + (i.stoneWeight || 0), 0) * 1000) / 1000;
  const totalStone = itemsStone > 0 ? itemsStone : num(b.totalStone) > 0 ? Math.round(num(b.totalStone) * 1000) / 1000 : null;
  if (totalStone !== null && totalStone >= grossWeight - 1e-9) return { error: 'Stone weight must be less than the gross weight' };
  if (items.some((i) => i.weight !== null && !(i.weight >= 0 && i.weight < 1e6))) return { error: 'Article weight looks wrong' };
  if (items.some((i) => i.grossWeight !== null && !(i.grossWeight >= 0 && i.grossWeight < 1e6))) return { error: 'Article weight looks wrong' };
  if (items.some((i) => i.grossWeight > 0 && i.weight > 0 && i.weight > i.grossWeight)) return { error: 'Net weight cannot be more than the gross weight' };
  for (const i of items) if (!(i.grossWeight > 0)) i.grossWeight = null;
  if (items.some((i) => i.photo && !isArticlePhoto(i.photo))) return { error: 'Article photo must be a JPG or PNG image' };
  if (items.filter((i) => i.photo).length > MAX_LOAN_PHOTOS) return { error: `At most ${MAX_LOAN_PHOTOS} article photos per loan` };
  if (items.some((i) => !(i.qty >= 1 && i.qty < 1000))) return { error: 'Article quantity must be 1 or more' };
  const itemCount = Math.trunc(num(b.itemCount) ?? items.reduce((s, i) => s + i.qty, 0));
  if (!(itemCount >= 1 && itemCount < 10000)) return { error: 'Number of articles looks wrong' };
  const approxValue = num(b.approxValue);
  if (approxValue !== null && !(approxValue >= 0 && approxValue < 1e12)) return { error: 'Approximate value looks wrong' };
  const redeemMonths = num(b.redeemMonths);
  if (redeemMonths !== null && !(Number.isInteger(redeemMonths) && redeemMonths >= 1 && redeemMonths <= 120)) return { error: 'Redemption period looks wrong' };
  if (b.dueDate && !isDate(b.dueDate)) return { error: 'Redemption date looks wrong' };
  if (b.dueDate && b.dueDate < b.loanDate) return { error: 'Redemption date cannot be before the loan date' };
  return {
    loanNo, customerId, loanDate: b.loanDate, principal, interestRate, grossWeight, totalStone, items, itemCount, approxValue,
    redeemMonths, dueDate: b.dueDate || null, remarks: clean(b.remarks, 250),
  };
}

// GET /api/loans?q=&status=open|overdue|closed|all&from=&to=&page=&pageSize= -> Loan List
r.get('/', requirePerm('loans.list'), async (req, res, next) => {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const size = Math.min(100, Math.max(5, Number(req.query.pageSize) || 20));
    const q = String(req.query.q || '').trim();
    const status = String(req.query.status || 'open');
    const where = ['1 = 1'];
    if (status === 'open') where.push("l.Status = 'Open'");
    if (status === 'overdue') where.push("l.Status = 'Open' AND l.DueDate < CAST(GETDATE() AS date)");
    if (status === 'closed') where.push("l.Status IN ('Closed', 'Renewed')");
    if (q) where.push('(l.LoanNo LIKE @q OR c.CustomerName LIKE @q OR c.CustomerCode LIKE @q OR c.Mobile LIKE @q OR c.City LIKE @q)');
    if (isDate(req.query.from)) where.push('l.LoanDate >= @from');
    if (isDate(req.query.to)) where.push('l.LoanDate <= @to');
    const pool = await getPool();
    const mk = () => pool.request().input('q', sql.NVarChar(110), `%${q.replace(/[%_[]/g, '[$&]')}%`)
      .input('from', sql.Date, isDate(req.query.from) ? req.query.from : null)
      .input('to', sql.Date, isDate(req.query.to) ? req.query.to : null);
    const FROM = `FROM dbo.Loans l JOIN dbo.Customers c ON c.CustomerId = l.CustomerId WHERE ${where.join(' AND ')}`;
    const [rows, count, totals] = await Promise.all([
      mk().input('off', sql.Int, (page - 1) * size).input('n', sql.Int, size).query(`
        SELECT l.LoanId AS id, l.LoanNo AS loanNo, l.LoanDate AS loanDate, l.DueDate AS dueDate, l.Status AS status,
               l.Principal AS principal, l.GrossWeight AS grossWeight, l.ItemCount AS itemCount, l.ApproxValue AS approxValue,
               c.CustomerId AS customerId, c.CustomerCode AS code, c.CustomerName AS customerName, c.Mobile AS mobile, c.City AS city,
               CASE WHEN LEN(c.Photo) > 0 THEN 1 ELSE 0 END AS hasPhoto,
               CASE WHEN l.Status = 'Open' AND l.DueDate < CAST(GETDATE() AS date) THEN 1 ELSE 0 END AS overdue,
               STUFF((SELECT ', ' + i.Description FROM dbo.LoanItems i WHERE i.LoanId = l.LoanId ORDER BY i.SortOrder
                      FOR XML PATH(''), TYPE).value('.', 'NVARCHAR(MAX)'), 1, 2, '') AS articles
        ${FROM} ORDER BY l.LoanDate DESC, l.LoanId DESC OFFSET @off ROWS FETCH NEXT @n ROWS ONLY`),
      mk().query(`SELECT COUNT(*) AS n, ISNULL(SUM(l.Principal), 0) AS amount ${FROM}`),
      pool.request().query(`SELECT
          SUM(CASE WHEN Status = 'Open' THEN 1 ELSE 0 END) AS openCount,
          ISNULL(SUM(CASE WHEN Status = 'Open' THEN Principal END), 0) AS outstanding,
          SUM(CASE WHEN Status = 'Open' AND DueDate < CAST(GETDATE() AS date) THEN 1 ELSE 0 END) AS overdue,
          SUM(CASE WHEN Status IN ('Closed', 'Renewed') THEN 1 ELSE 0 END) AS closed,
          SUM(CASE WHEN LoanDate = CAST(GETDATE() AS date) THEN 1 ELSE 0 END) AS today
        FROM dbo.Loans`),
    ]);
    res.json({ loans: rows.recordset, total: count.recordset[0].n, amount: count.recordset[0].amount, page, pageSize: size, summary: totals.recordset[0] });
  } catch (e) { next(e); }
});

// GET /api/loans/:id -> one loan with its articles (and their photos) and the pledger's details
r.get('/:id(\\d+)', requirePerm(['loans.list', 'loans.new', 'loans.renewal']), async (req, res, next) => {
  try {
    const pool = await getPool();
    const id = Number(req.params.id);
    await payCols(pool);
    const cols = await itemCols(pool);
    const { recordset } = await pool.request().input('id', sql.Int, id).query(`
      SELECT l.LoanId AS id, l.LoanNo AS loanNo, l.LoanDate AS loanDate, l.DueDate AS dueDate, l.Status AS status,
             l.Principal AS principal, l.InterestRate AS interestRate, l.GrossWeight AS grossWeight, l.ItemCount AS itemCount,
             ${GIVEN} - l.Principal AS partPaid,
             ${cols.loanStone ? 'l.StoneWt AS totalStone,' : ''}
             l.ApproxValue AS approxValue, l.RedeemMonths AS redeemMonths, l.Remarks AS remarks, l.CreatedAt AS createdAt,
             u.FullName AS createdByName,
             CASE WHEN l.Status = 'Open' AND l.DueDate < CAST(GETDATE() AS date) THEN 1 ELSE 0 END AS overdue,
             c.CustomerId AS customerId, c.CustomerCode AS code, c.CustomerName AS customerName, c.RelationType AS relationType,
             c.RelationName AS relationName, c.Mobile AS mobile, c.Address AS address, c.City AS city, c.Pincode AS pincode,
             c.IdProofType AS idProofType, c.IdProofNo AS idProofNo, c.NomineeName AS nomineeName, c.NomineeRelation AS nomineeRelation,
             c.Photo AS photo
      FROM dbo.Loans l JOIN dbo.Customers c ON c.CustomerId = l.CustomerId LEFT JOIN dbo.Users u ON u.UserId = l.CreatedBy
      WHERE l.LoanId = @id`);
    const l = recordset[0];
    if (!l) return res.status(404).json({ error: 'Loan not found' });
    const items = (await pool.request().input('id', sql.Int, id).query(`
      SELECT SortOrder AS n, Description AS description, Qty AS qty${cols.weight ? ', Weight AS weight' : ''}${cols.type ? ', MetalType AS metalType' : ''}${cols.gross ? ', GrossWt AS grossWeight' : ''}${cols.stone ? ', StoneWt AS stoneWeight' : ''}
             ${cols.photo ? ', Photo AS photoBytes, PhotoType AS photoType' : ''}
      FROM dbo.LoanItems WHERE LoanId = @id ORDER BY SortOrder`)).recordset;
    const files = await loadLoanPhotos(id).catch(() => ({})); // older loans: photos kept as files
    const photos = Object.fromEntries(items.map((i) => [i.n, photoDataUrl(i.photoBytes, i.photoType) || files[i.n] || null]));
    const kyc = await loadKyc(l.customerId).catch(() => ({ documents: [] }));
    const customer = {
      id: l.customerId, code: l.code, customerName: l.customerName, relationType: l.relationType, relationName: l.relationName,
      mobile: l.mobile, address: l.address, city: l.city, pincode: l.pincode, idProofType: l.idProofType, idProofNo: l.idProofNo,
      nomineeName: l.nomineeName, nomineeRelation: l.nomineeRelation, photo: l.photo, documents: kyc.documents || [],
    };
    const CUST_ONLY = ['relationType', 'relationName', 'mobile', 'address', 'city', 'pincode', 'idProofType', 'idProofNo',
      'nomineeName', 'nomineeRelation', 'photo'];
    const loan = Object.fromEntries(Object.entries(l).filter(([k]) => !CUST_ONLY.includes(k)));
    res.setHeader('Cache-Control', 'private, no-store');
    res.json({ loan: { ...loan, customer, items: items.map(({ photoBytes: _b, photoType: _t, ...i }) => ({ ...i, weight: i.weight ?? null, photo: photos[i.n] })) } });
  } catch (e) { next(e); }
});

// POST /api/loans -> creates the loan and its pledged articles in one transaction
// New loans get the next loan number here (autoNo), inside the transaction, so two counters saving
// at the same moment never get the same number.
r.post('/', requirePerm('loans.new', 'add'), async (req, res, next) => {
  const autoNo = req.body?.autoNo === true;
  const x = validate(req.body || {}, autoNo);
  if (x.error) return res.status(400).json({ error: x.error });
  let tx;
  try {
    const pool = await getPool();
    const cust = await pool.request().input('id', sql.Int, x.customerId)
      .query('SELECT IsActive FROM dbo.Customers WHERE CustomerId = @id');
    if (!cust.recordset[0]) return res.status(400).json({ error: 'Customer not found' });
    if (!cust.recordset[0].IsActive) return res.status(400).json({ error: 'This customer is inactive' });
    if (!autoNo) {
      const dupNo = await pool.request().input('no', sql.NVarChar(20), x.loanNo).query('SELECT 1 AS x FROM dbo.Loans WHERE LoanNo = @no');
      if (dupNo.recordset[0]) return res.status(409).json({ error: `Loan number ${x.loanNo} is already used` });
    }

    await ensureLoanNoTables(pool);
    tx = new sql.Transaction(pool);
    await tx.begin();
    let series = null; // financial year + running number, when the loan date's year has a series
    if (autoNo) {
      const n = await nextLoanNo(() => new sql.Request(tx), x.loanDate, true);
      x.loanNo = n.loanNo;
      if (n.seq != null) series = n;
    }
    const { recordset } = await new sql.Request(tx)
      .input('LoanNo', sql.NVarChar(20), x.loanNo).input('CustomerId', sql.Int, x.customerId)
      .input('Principal', sql.Decimal(14, 2), x.principal).input('InterestRate', sql.Decimal(5, 2), x.interestRate)
      .input('LoanDate', sql.Date, x.loanDate).input('DueDate', sql.Date, x.dueDate)
      .input('Remarks', sql.NVarChar(250), x.remarks).input('GrossWeight', sql.Decimal(10, 3), x.grossWeight)
      .input('ItemCount', sql.Int, x.itemCount).input('ApproxValue', sql.Decimal(14, 2), x.approxValue)
      .input('RedeemMonths', sql.Int, x.redeemMonths).input('CreatedBy', sql.Int, req.user.id)
      .query(`INSERT INTO dbo.Loans (LoanNo, CustomerId, Principal, InterestRate, LoanDate, DueDate, Status, Remarks,
                GrossWeight, ItemCount, ApproxValue, RedeemMonths, CreatedBy)
              OUTPUT INSERTED.LoanId AS id
              VALUES (@LoanNo, @CustomerId, @Principal, @InterestRate, @LoanDate, @DueDate, 'Open', @Remarks,
                @GrossWeight, @ItemCount, @ApproxValue, @RedeemMonths, @CreatedBy)`);
    const loanId = recordset[0].id;
    if (series) await new sql.Request(tx).input('id', sql.Int, loanId).input('fy', sql.NVarChar(7), series.finYear).input('seq', sql.Int, series.seq)
      .query('UPDATE dbo.Loans SET FinYear = @fy, LoanSeq = @seq WHERE LoanId = @id');
    const cols = await itemCols(pool);
    await insertItems(tx, loanId, x.items, cols);
    if (cols.loanStone) await new sql.Request(tx).input('id', sql.Int, loanId).input('s', sql.Decimal(10, 3), x.totalStone)
      .query('UPDATE dbo.Loans SET StoneWt = @s WHERE LoanId = @id');
    await tx.commit();
    let warning;
    try {
      // photos go into LoanItems.Photo; files only while that column is missing
      if (!cols.photo) await saveLoanPhotos(loanId, x.items.map((it, i) => ({ n: i + 1, data: it.photo })).filter((p) => p.data));
    } catch (e) {
      console.error('Saving article photos failed', e);
      warning = 'Loan saved, but the article photos could not be saved';
    }
    res.status(201).json({ id: loanId, loanNo: x.loanNo, warning });
  } catch (e) {
    if (tx) await tx.rollback().catch(() => {});
    next(e);
  }
});

// PUT /api/loans/:id -> edits an open loan (Admin users only). Articles and their photos are replaced by the ones sent.
r.put('/:id(\\d+)', requireAdmin, async (req, res, next) => {
  const id = Number(req.params.id);
  const x = validate(req.body || {});
  if (x.error) return res.status(400).json({ error: x.error });
  let tx;
  try {
    const pool = await getPool();
    await payCols(pool);
    const cur = (await pool.request().input('id', sql.Int, id)
      .query(`SELECT l.CustomerId, l.Status, l.Principal, ${GIVEN} - l.Principal AS partPaid FROM dbo.Loans l WHERE l.LoanId = @id`)).recordset[0];
    if (!cur) return res.status(404).json({ error: 'Loan not found' });
    if (cur.Status !== 'Open') return res.status(400).json({ error: 'Only open loans can be edited' });
    if (Number(cur.partPaid) > 0 && Number(cur.Principal) !== x.principal) return res.status(400).json({ error: 'The loan amount cannot be changed after a part payment' });
    if (x.customerId !== cur.CustomerId) {
      const cust = await pool.request().input('id', sql.Int, x.customerId).query('SELECT IsActive FROM dbo.Customers WHERE CustomerId = @id');
      if (!cust.recordset[0]) return res.status(400).json({ error: 'Customer not found' });
      if (!cust.recordset[0].IsActive) return res.status(400).json({ error: 'This customer is inactive' });
    }
    const dupNo = await pool.request().input('no', sql.NVarChar(20), x.loanNo).input('id', sql.Int, id)
      .query('SELECT 1 AS x FROM dbo.Loans WHERE LoanNo = @no AND LoanId <> @id');
    if (dupNo.recordset[0]) return res.status(409).json({ error: `Loan number ${x.loanNo} is already used` });

    tx = new sql.Transaction(pool);
    await tx.begin();
    await new sql.Request(tx).input('id', sql.Int, id)
      .input('LoanNo', sql.NVarChar(20), x.loanNo).input('CustomerId', sql.Int, x.customerId)
      .input('Principal', sql.Decimal(14, 2), x.principal).input('InterestRate', sql.Decimal(5, 2), x.interestRate)
      .input('LoanDate', sql.Date, x.loanDate).input('DueDate', sql.Date, x.dueDate)
      .input('Remarks', sql.NVarChar(250), x.remarks).input('GrossWeight', sql.Decimal(10, 3), x.grossWeight)
      .input('ItemCount', sql.Int, x.itemCount).input('ApproxValue', sql.Decimal(14, 2), x.approxValue)
      .input('RedeemMonths', sql.Int, x.redeemMonths)
      .query(`UPDATE dbo.Loans SET LoanNo = @LoanNo, CustomerId = @CustomerId, Principal = @Principal, InterestRate = @InterestRate,
                LoanDate = @LoanDate, DueDate = @DueDate, Remarks = @Remarks, GrossWeight = @GrossWeight, ItemCount = @ItemCount,
                ApproxValue = @ApproxValue, RedeemMonths = @RedeemMonths
              WHERE LoanId = @id`);
    await new sql.Request(tx).input('id', sql.Int, id).query('DELETE FROM dbo.LoanItems WHERE LoanId = @id');
    const cols = await itemCols(pool);
    await insertItems(tx, id, x.items, cols);
    if (cols.loanStone) await new sql.Request(tx).input('id', sql.Int, id).input('s', sql.Decimal(10, 3), x.totalStone)
      .query('UPDATE dbo.Loans SET StoneWt = @s WHERE LoanId = @id');
    await tx.commit();
    let warning;
    try {
      // photos are now in LoanItems.Photo, so any old photo files of this loan are removed
      if (cols.photo) await removeLoanPhotoFiles(id).catch((e) => console.error('Removing old photo files failed', e));
      else await replaceLoanPhotos(id, x.items.map((it, i) => ({ n: i + 1, data: it.photo })).filter((p) => p.data));
    } catch (e) {
      console.error('Saving article photos failed', e);
      warning = 'Loan saved, but the article photos could not be saved';
    }
    res.json({ id, loanNo: x.loanNo, warning });
  } catch (e) {
    if (tx) await tx.rollback().catch(() => {});
    next(e);
  }
});

export default r;
