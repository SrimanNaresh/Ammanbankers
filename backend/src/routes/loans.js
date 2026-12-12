import { Router } from 'express';
import { getPool, sql } from '../db.js';
import { requireAuth, requirePerm } from '../auth.js';
import { loadKyc } from '../kyc.js';
import { saveLoanPhotos, findLoanPhoto, isArticlePhoto, MAX_LOAN_PHOTOS } from '../loanPhotos.js';
import { loadArticles, addArticle, renameArticle, deleteArticle, cleanName, ArticleError } from '../articles.js';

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

// GET /api/loans/:id/photos/:n -> photo of article line n
r.get('/:id(\\d+)/photos/:n(\\d+)', requirePerm(['loans.new', 'loans.list']), async (req, res, next) => {
  try {
    const file = await findLoanPhoto(req.params.id, req.params.n);
    if (!file) return res.status(404).json({ error: 'Photo not found' });
    res.setHeader('Cache-Control', 'private, no-store');
    res.sendFile(file);
  } catch (e) { next(e); }
});

// GET /api/loans/next-no -> suggested next pledge receipt number
r.get('/next-no', requirePerm('loans.new'), async (req, res, next) => {
  try {
    const pool = await getPool();
    const { recordset } = await pool.request().query('SELECT MAX(TRY_CAST(LoanNo AS BIGINT)) AS n FROM dbo.Loans');
    res.json({ loanNo: String((recordset[0].n || 0) + 1) });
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

// LoanItems.Weight is added by database/schema.sql; until it is there, loans save without per-article weights
let itemWeightCol = null;
async function hasItemWeight(pool) {
  if (itemWeightCol === true) return true;
  const { recordset } = await pool.request().query("SELECT COL_LENGTH('dbo.LoanItems', 'Weight') AS len");
  itemWeightCol = recordset[0].len != null;
  return itemWeightCol;
}

function validate(b) {
  const loanNo = clean(b.loanNo, 20);
  if (!loanNo) return { error: 'Loan number is required' };
  const customerId = Number(b.customerId);
  if (!Number.isInteger(customerId) || customerId <= 0) return { error: 'Choose the customer' };
  if (!isDate(b.loanDate)) return { error: 'Loan date looks wrong' };
  const principal = num(b.principal);
  if (!(principal > 0) || principal >= 1e12) return { error: 'Enter the loan amount' };
  const interestRate = num(b.interestRate) ?? 0;
  if (!(interestRate >= 0 && interestRate < 100)) return { error: 'Interest rate looks wrong' };
  // Total weight: the sum of the articles' weights when every article has one, else the total sent
  const rawItems = (Array.isArray(b.items) ? b.items : []).filter((i) => clean(i.description, 150));
  const itemsWeight = rawItems.length && rawItems.every((i) => num(i.weight) > 0)
    ? Math.round(rawItems.reduce((s, i) => s + num(i.weight), 0) * 1000) / 1000 : null;
  const grossWeight = itemsWeight ?? num(b.grossWeight);
  if (!(grossWeight > 0) || grossWeight >= 1e6) return { error: 'Enter the weight of the articles' };
  const items = (Array.isArray(b.items) ? b.items : [])
    .map((i) => ({ description: clean(i.description, 150), qty: Math.trunc(num(i.qty) ?? 1), weight: num(i.weight), photo: i.photo || null }))
    .filter((i) => i.description);
  if (!items.length) return { error: 'Add at least one pledged article' };
  if (items.some((i) => i.weight !== null && !(i.weight >= 0 && i.weight < 1e6))) return { error: 'Article weight looks wrong' };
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
    loanNo, customerId, loanDate: b.loanDate, principal, interestRate, grossWeight, items, itemCount, approxValue,
    redeemMonths, dueDate: b.dueDate || null, remarks: clean(b.remarks, 250),
  };
}

// POST /api/loans -> creates the loan and its pledged articles in one transaction
r.post('/', requirePerm('loans.new', 'add'), async (req, res, next) => {
  const x = validate(req.body || {});
  if (x.error) return res.status(400).json({ error: x.error });
  let tx;
  try {
    const pool = await getPool();
    const cust = await pool.request().input('id', sql.Int, x.customerId)
      .query('SELECT IsActive FROM dbo.Customers WHERE CustomerId = @id');
    if (!cust.recordset[0]) return res.status(400).json({ error: 'Customer not found' });
    if (!cust.recordset[0].IsActive) return res.status(400).json({ error: 'This customer is inactive' });
    const dupNo = await pool.request().input('no', sql.NVarChar(20), x.loanNo).query('SELECT 1 AS x FROM dbo.Loans WHERE LoanNo = @no');
    if (dupNo.recordset[0]) return res.status(409).json({ error: `Loan number ${x.loanNo} is already used` });

    tx = new sql.Transaction(pool);
    await tx.begin();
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
    const withWeight = await hasItemWeight(pool);
    for (const [i, it] of x.items.entries()) {
      await new sql.Request(tx).input('LoanId', sql.Int, loanId).input('SortOrder', sql.Int, i + 1)
        .input('Description', sql.NVarChar(150), it.description).input('Qty', sql.Int, it.qty)
        .input('Weight', sql.Decimal(10, 3), it.weight)
        .query(withWeight
          ? 'INSERT INTO dbo.LoanItems (LoanId, SortOrder, Description, Qty, Weight) VALUES (@LoanId, @SortOrder, @Description, @Qty, @Weight)'
          : 'INSERT INTO dbo.LoanItems (LoanId, SortOrder, Description, Qty) VALUES (@LoanId, @SortOrder, @Description, @Qty)');
    }
    await tx.commit();
    let warning;
    try {
      await saveLoanPhotos(loanId, x.items.map((it, i) => ({ n: i + 1, data: it.photo })).filter((p) => p.data));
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

export default r;
