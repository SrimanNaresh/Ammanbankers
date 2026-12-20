import { Router } from 'express';
import { getPool, sql } from '../db.js';
import { requireAuth, requirePerm } from '../auth.js';
import { rateFor, MAX_RATE } from './interestRates.js';

// Interest Collection: interest received on an open loan, for exact days, at a rate (% per month) typed on the screen.
// Each collection is a row in dbo.Payments with Kind = 'Interest' and the period it covers (FromDate -> ToDate).
const r = Router();
r.use(requireAuth);

const num = (v) => (v === undefined || v === null || v === '' ? null : Number(v));
const clean = (v, len) => (v == null ? null : String(v).trim().slice(0, len) || null);
const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) && !Number.isNaN(new Date(v).getTime());
const ymd = (d) => (d ? new Date(d).toISOString().slice(0, 10) : null);
// days between two YYYY-MM-DD dates (from the first, up to the second)
const dayDiff = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
// Interest for exact days: principal x rate% per month x 12 months / 365 days x days, to the rupee
export const interestFor = (principal, rate, days) => Math.round((Number(principal) * Number(rate) / 100) * 12 / 365 * days);
const MODES = ['Cash', 'UPI', 'Card', 'Bank transfer', 'Cheque'];

// What was lent on loan `l`: a part payment (receipt PP…, Collections -> Receive Payment) lowers Loans.Principal, so it is added back
export const GIVEN = `(l.Principal + ISNULL((SELECT SUM(pp.Amount) FROM dbo.Payments pp WHERE pp.LoanId = l.LoanId AND pp.ReceiptNo LIKE 'PP%'), 0))`;

// Extra Payments columns, added on first use (also in database/schema.sql)
let colsReady = false;
export async function payCols(pool) {
  if (colsReady) return;
  await pool.request().query(`
    IF COL_LENGTH('dbo.Payments', 'Kind') IS NULL ALTER TABLE dbo.Payments ADD Kind NVARCHAR(20) NULL;
    IF COL_LENGTH('dbo.Payments', 'InterestRate') IS NULL ALTER TABLE dbo.Payments ADD InterestRate DECIMAL(5,2) NULL;
    IF COL_LENGTH('dbo.Payments', 'FromDate') IS NULL ALTER TABLE dbo.Payments ADD FromDate DATE NULL;
    IF COL_LENGTH('dbo.Payments', 'ToDate') IS NULL ALTER TABLE dbo.Payments ADD ToDate DATE NULL;
    IF COL_LENGTH('dbo.Payments', 'Days') IS NULL ALTER TABLE dbo.Payments ADD Days INT NULL;
    IF COL_LENGTH('dbo.Payments', 'InterestDue') IS NULL ALTER TABLE dbo.Payments ADD InterestDue DECIMAL(14,2) NULL;
    IF COL_LENGTH('dbo.Payments', 'ReceiptNo') IS NULL ALTER TABLE dbo.Payments ADD ReceiptNo NVARCHAR(20) NULL;
    IF COL_LENGTH('dbo.Payments', 'Remarks') IS NULL ALTER TABLE dbo.Payments ADD Remarks NVARCHAR(250) NULL;
    IF COL_LENGTH('dbo.Payments', 'CreatedBy') IS NULL ALTER TABLE dbo.Payments ADD CreatedBy INT NULL;`);
  colsReady = true;
}

// Interest is paid up to the last collection's "to" date; before any collection, from the loan date
const PAID_TO = `(SELECT MAX(p.ToDate) FROM dbo.Payments p WHERE p.LoanId = l.LoanId AND p.Kind = 'Interest')`;
const LAST_RATE = `(SELECT TOP 1 p.InterestRate FROM dbo.Payments p WHERE p.LoanId = l.LoanId AND p.Kind = 'Interest' ORDER BY p.ToDate DESC, p.PaymentId DESC)`;

// GET /api/collections/interest/loans?q= -> open loans to pick from (loan no, customer name / code, mobile)
r.get('/interest/loans', requirePerm('collections.interest'), async (req, res, next) => {
  try {
    const pool = await getPool();
    await payCols(pool);
    const q = String(req.query.q || '').trim();
    const { recordset } = await pool.request().input('q', sql.NVarChar(110), `%${q.replace(/[%_[]/g, '[$&]')}%`)
      .input('exact', sql.NVarChar(50), q).query(`
      SELECT TOP 12 l.LoanId AS id, l.LoanNo AS loanNo, l.LoanDate AS loanDate, l.Principal AS principal,
             c.CustomerName AS customerName, c.CustomerCode AS code, c.Mobile AS mobile, ${PAID_TO} AS paidTo
      FROM dbo.Loans l JOIN dbo.Customers c ON c.CustomerId = l.CustomerId
      WHERE l.Status = 'Open' ${q ? 'AND (l.LoanNo LIKE @q OR c.CustomerName LIKE @q OR c.CustomerCode LIKE @q OR c.Mobile LIKE @q)' : ''}
      ORDER BY CASE WHEN l.LoanNo = @exact THEN 0 ELSE 1 END, l.LoanDate DESC, l.LoanId DESC`);
    res.json({ loans: recordset.map((x) => ({ ...x, loanDate: ymd(x.loanDate), paidTo: ymd(x.paidTo) })) });
  } catch (e) { next(e); }
});

// GET /api/collections/interest/loans/:id -> the loan, where interest is paid up to, and its interest collections
r.get('/interest/loans/:id(\\d+)', requirePerm('collections.interest'), async (req, res, next) => {
  try {
    const pool = await getPool();
    await payCols(pool);
    const id = Number(req.params.id);
    const [loan, hist] = await Promise.all([
      pool.request().input('id', sql.Int, id).query(`
        SELECT l.LoanId AS id, l.LoanNo AS loanNo, l.LoanDate AS loanDate, l.DueDate AS dueDate, l.Status AS status,
               l.Principal AS principal, l.InterestRate AS interestRate, l.GrossWeight AS grossWeight, l.ItemCount AS itemCount,
               c.CustomerId AS customerId, c.CustomerName AS customerName, c.CustomerCode AS code, c.Mobile AS mobile,
               c.RelationType AS relationType, c.RelationName AS relationName, c.City AS city,
               CASE WHEN LEN(c.Photo) > 0 THEN 1 ELSE 0 END AS hasPhoto,
               ${PAID_TO} AS paidTo, ${LAST_RATE} AS lastRate,
               STUFF((SELECT ', ' + i.Description FROM dbo.LoanItems i WHERE i.LoanId = l.LoanId ORDER BY i.SortOrder
                      FOR XML PATH(''), TYPE).value('.', 'NVARCHAR(MAX)'), 1, 2, '') AS articles
        FROM dbo.Loans l JOIN dbo.Customers c ON c.CustomerId = l.CustomerId WHERE l.LoanId = @id`),
      pool.request().input('id', sql.Int, id).query(`
        SELECT p.PaymentId AS id, p.ReceiptNo AS receiptNo, p.PaidOn AS paidOn, p.FromDate AS fromDate, p.ToDate AS toDate,
               p.Days AS days, p.InterestRate AS rate, p.InterestDue AS interest, p.Amount AS amount, p.Mode AS mode, p.Remarks AS remarks
        FROM dbo.Payments p WHERE p.LoanId = @id AND p.Kind = 'Interest' ORDER BY p.ToDate DESC, p.PaymentId DESC`),
    ]);
    const l = loan.recordset[0];
    if (!l) return res.status(404).json({ error: 'Loan not found' });
    // the loan's metal type (first article), for the rate in Configuration -> Interest Rates
    const mt = await pool.request().input('id', sql.Int, id).query(`
      IF COL_LENGTH('dbo.LoanItems', 'MetalType') IS NOT NULL
        EXEC sp_executesql N'SELECT TOP 1 MetalType AS metalType FROM dbo.LoanItems WHERE LoanId = @id ORDER BY SortOrder', N'@id INT', @id = @id
      ELSE SELECT CAST(NULL AS NVARCHAR(30)) AS metalType`);
    const metalType = mt.recordset[0]?.metalType || null;
    const configRate = await rateFor(pool, metalType, l.principal);
    res.json({
      loan: { ...l, metalType, configRate, loanDate: ymd(l.loanDate), dueDate: ymd(l.dueDate), paidTo: ymd(l.paidTo), interestFrom: ymd(l.paidTo) || ymd(l.loanDate) },
      history: hist.recordset.map((x) => ({ ...x, fromDate: ymd(x.fromDate), toDate: ymd(x.toDate) })),
    });
  } catch (e) { next(e); }
});

// GET /api/collections/interest?date=YYYY-MM-DD -> interest collected on a day (today by default), with the total
r.get('/interest', requirePerm('collections.interest'), async (req, res, next) => {
  try {
    const pool = await getPool();
    await payCols(pool);
    const day = isDate(req.query.date) ? req.query.date : null;
    const { recordset } = await pool.request().input('d', sql.Date, day).query(`
      SELECT p.PaymentId AS id, p.ReceiptNo AS receiptNo, p.PaidOn AS paidOn, p.FromDate AS fromDate, p.ToDate AS toDate,
             p.Days AS days, p.InterestRate AS rate, p.Amount AS amount, p.Mode AS mode,
             l.LoanId AS loanId, l.LoanNo AS loanNo, c.CustomerName AS customerName, c.CustomerCode AS code
      FROM dbo.Payments p JOIN dbo.Loans l ON l.LoanId = p.LoanId JOIN dbo.Customers c ON c.CustomerId = l.CustomerId
      WHERE p.Kind = 'Interest' AND CAST(p.PaidOn AS date) = ISNULL(@d, CAST(GETDATE() AS date))
      ORDER BY p.PaymentId DESC`);
    res.json({
      collections: recordset.map((x) => ({ ...x, fromDate: ymd(x.fromDate), toDate: ymd(x.toDate) })),
      total: recordset.reduce((s, x) => s + Number(x.amount), 0),
    });
  } catch (e) { next(e); }
});

// POST /api/collections/interest { loanId, toDate, rate, amount, mode, remarks }
// The period always starts where interest was last paid up to (or the loan date); the server works out days and interest again.
r.post('/interest', requirePerm('collections.interest', 'add'), async (req, res, next) => {
  const b = req.body || {};
  const loanId = num(b.loanId);
  const rate = num(b.rate);
  const amount = num(b.amount);
  const mode = MODES.includes(b.mode) ? b.mode : 'Cash';
  if (!(loanId > 0)) return res.status(400).json({ error: 'Choose the loan' });
  if (!isDate(b.toDate)) return res.status(400).json({ error: 'Enter the interest up to date' });
  if (!(rate > 0)) return res.status(400).json({ error: 'Enter the interest rate (% per month)' });
  if (rate > MAX_RATE) return res.status(400).json({ error: 'Interest rate can be at most 30%' });
  if (!(amount > 0 && amount < 1e12)) return res.status(400).json({ error: 'Enter the amount received' });
  const pool = await getPool();
  const tx = new sql.Transaction(pool);
  try {
    await payCols(pool);
    await tx.begin();
    // lock the loan row so two collections for one loan cannot overlap
    const { recordset } = await new sql.Request(tx).input('id', sql.Int, loanId).query(`
      SELECT l.LoanId, l.Status, l.Principal, l.LoanDate, ${PAID_TO} AS paidTo
      FROM dbo.Loans l WITH (UPDLOCK, HOLDLOCK) WHERE l.LoanId = @id`);
    const l = recordset[0];
    if (!l) { await tx.rollback(); return res.status(404).json({ error: 'Loan not found' }); }
    if (l.Status !== 'Open') { await tx.rollback(); return res.status(400).json({ error: 'This loan is closed' }); }
    const from = ymd(l.paidTo) || ymd(l.LoanDate);
    const days = dayDiff(from, b.toDate);
    if (!(days > 0)) { await tx.rollback(); return res.status(400).json({ error: 'Interest up to date must be after the interest from date' }); }
    const interest = interestFor(l.Principal, rate, days);
    const { recordset: rn } = await new sql.Request(tx).query(`
      SELECT ISNULL(MAX(TRY_CAST(SUBSTRING(ReceiptNo, 3, 18) AS INT)), 0) + 1 AS n
      FROM dbo.Payments WITH (UPDLOCK, HOLDLOCK) WHERE ReceiptNo LIKE 'IC%'`);
    const receiptNo = `IC${String(rn[0].n).padStart(5, '0')}`;
    const ins = await new sql.Request(tx)
      .input('LoanId', sql.Int, loanId).input('Amount', sql.Decimal(14, 2), amount).input('Mode', sql.NVarChar(20), mode)
      .input('Rate', sql.Decimal(5, 2), rate).input('From', sql.Date, from).input('To', sql.Date, b.toDate).input('Days', sql.Int, days)
      .input('Due', sql.Decimal(14, 2), interest).input('ReceiptNo', sql.NVarChar(20), receiptNo)
      .input('Remarks', sql.NVarChar(250), clean(b.remarks, 250)).input('By', sql.Int, req.user.id)
      .query(`INSERT INTO dbo.Payments (LoanId, Amount, PaidOn, Mode, Kind, InterestRate, FromDate, ToDate, Days, InterestDue, ReceiptNo, Remarks, CreatedBy)
              OUTPUT INSERTED.PaymentId AS id
              VALUES (@LoanId, @Amount, SYSDATETIME(), @Mode, 'Interest', @Rate, @From, @To, @Days, @Due, @ReceiptNo, @Remarks, @By)`);
    await tx.commit();
    res.status(201).json({ id: ins.recordset[0].id, receiptNo, fromDate: from, toDate: b.toDate, days, interest, amount });
  } catch (e) {
    try { await tx.rollback(); } catch { /* already ended */ }
    next(e);
  }
});

export default r;
