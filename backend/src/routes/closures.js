import { Router } from 'express';
import { getPool, sql } from '../db.js';
import { requireAuth, requirePerm } from '../auth.js';
import { rateFor, MAX_RATE } from './interestRates.js';
import { payCols, interestFor } from './collections.js';

// Loans -> Loan Closure: the customer pays back the loan amount and the interest due, takes the articles back,
// and the loan is closed. Saved as an 'Interest' payment (receipt IC…) and a 'Principal' payment (receipt CL…).
const r = Router();
r.use(requireAuth);

const num = (v) => (v === undefined || v === null || v === '' ? null : Number(v));
const clean = (v, len) => (v == null ? null : String(v).trim().slice(0, len) || null);
const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) && !Number.isNaN(new Date(v).getTime());
const ymd = (d) => (d ? new Date(d).toISOString().slice(0, 10) : null);
const dayDiff = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
const MODES = ['Cash', 'UPI', 'Card', 'Bank transfer', 'Cheque'];
const PAID_TO = `(SELECT MAX(p.ToDate) FROM dbo.Payments p WHERE p.LoanId = l.LoanId AND p.Kind = 'Interest')`;
const LAST_RATE = `(SELECT TOP 1 p.InterestRate FROM dbo.Payments p WHERE p.LoanId = l.LoanId AND p.Kind = 'Interest' ORDER BY p.ToDate DESC, p.PaymentId DESC)`;

let ready = false;
async function ensureCols(pool) {
  if (ready) return;
  await payCols(pool);
  await pool.request().query(`IF COL_LENGTH('dbo.Loans', 'ClosedOn') IS NULL ALTER TABLE dbo.Loans ADD ClosedOn DATE NULL;`);
  ready = true;
}

// GET /api/closures/loans?q= -> open loans to close (loan no, customer name / code, mobile)
r.get('/loans', requirePerm('loans.closure'), async (req, res, next) => {
  try {
    const pool = await getPool();
    await ensureCols(pool);
    const q = String(req.query.q || '').trim();
    const { recordset } = await pool.request().input('q', sql.NVarChar(110), `%${q.replace(/[%_[]/g, '[$&]')}%`)
      .input('exact', sql.NVarChar(50), q).query(`
      SELECT TOP 12 l.LoanId AS id, l.LoanNo AS loanNo, l.LoanDate AS loanDate, l.DueDate AS dueDate, l.Principal AS principal,
             c.CustomerName AS customerName, c.CustomerCode AS code, c.Mobile AS mobile, ${PAID_TO} AS paidTo
      FROM dbo.Loans l JOIN dbo.Customers c ON c.CustomerId = l.CustomerId
      WHERE l.Status = 'Open' ${q ? 'AND (l.LoanNo LIKE @q OR c.CustomerName LIKE @q OR c.CustomerCode LIKE @q OR c.Mobile LIKE @q)' : ''}
      ORDER BY CASE WHEN l.LoanNo = @exact THEN 0 ELSE 1 END, l.LoanDate DESC, l.LoanId DESC`);
    res.json({ loans: recordset.map((x) => ({ ...x, loanDate: ymd(x.loanDate), dueDate: ymd(x.dueDate), paidTo: ymd(x.paidTo) })) });
  } catch (e) { next(e); }
});

// GET /api/closures/loans/:id -> the loan to close: amounts, where interest is paid up to, the rates to suggest
r.get('/loans/:id(\\d+)', requirePerm('loans.closure'), async (req, res, next) => {
  try {
    const pool = await getPool();
    await ensureCols(pool);
    const id = Number(req.params.id);
    const { recordset } = await pool.request().input('id', sql.Int, id).query(`
      SELECT l.LoanId AS id, l.LoanNo AS loanNo, l.LoanDate AS loanDate, l.DueDate AS dueDate, l.Status AS status,
             l.Principal AS principal, l.InterestRate AS interestRate, l.GrossWeight AS grossWeight, l.ItemCount AS itemCount,
             c.CustomerId AS customerId, c.CustomerName AS customerName, c.CustomerCode AS code, c.Mobile AS mobile,
             CASE WHEN LEN(c.Photo) > 0 THEN 1 ELSE 0 END AS hasPhoto,
             ${PAID_TO} AS paidTo, ${LAST_RATE} AS lastRate,
             (SELECT ISNULL(SUM(p.Amount), 0) FROM dbo.Payments p WHERE p.LoanId = l.LoanId AND p.Kind = 'Interest') AS interestPaidSoFar,
             (SELECT TOP 1 MetalType FROM dbo.LoanItems i WHERE i.LoanId = l.LoanId ORDER BY i.SortOrder) AS metalType,
             STUFF((SELECT ', ' + i.Description FROM dbo.LoanItems i WHERE i.LoanId = l.LoanId ORDER BY i.SortOrder
                    FOR XML PATH(''), TYPE).value('.', 'NVARCHAR(MAX)'), 1, 2, '') AS articles
      FROM dbo.Loans l JOIN dbo.Customers c ON c.CustomerId = l.CustomerId WHERE l.LoanId = @id`);
    const l = recordset[0];
    if (!l) return res.status(404).json({ error: 'Loan not found' });
    const configRate = await rateFor(pool, l.metalType, l.principal);
    res.json({ loan: { ...l, configRate, loanDate: ymd(l.loanDate), dueDate: ymd(l.dueDate), paidTo: ymd(l.paidTo), interestFrom: ymd(l.paidTo) || ymd(l.loanDate) } });
  } catch (e) { next(e); }
});

// GET /api/closures?date=YYYY-MM-DD -> loans closed on a day (today by default), with the totals
r.get('/', requirePerm('loans.closure'), async (req, res, next) => {
  try {
    const pool = await getPool();
    await ensureCols(pool);
    const day = isDate(req.query.date) ? req.query.date : null;
    const { recordset } = await pool.request().input('d', sql.Date, day).query(`
      SELECT p.PaymentId AS id, p.ReceiptNo AS receiptNo, p.PaidOn AS paidOn, p.Amount AS principal, p.Mode AS mode,
             l.LoanId AS loanId, l.LoanNo AS loanNo, c.CustomerName AS customerName, c.CustomerCode AS code,
             (SELECT ISNULL(SUM(i.Amount), 0) FROM dbo.Payments i WHERE i.LoanId = l.LoanId AND i.Kind = 'Interest' AND i.ToDate = l.ClosedOn) AS interest
      FROM dbo.Payments p JOIN dbo.Loans l ON l.LoanId = p.LoanId JOIN dbo.Customers c ON c.CustomerId = l.CustomerId
      WHERE p.Kind = 'Principal' AND p.ReceiptNo LIKE 'CL%' AND CAST(p.PaidOn AS date) = ISNULL(@d, CAST(GETDATE() AS date))
      ORDER BY p.PaymentId DESC`);
    const list = recordset.map((x) => ({ ...x, total: Number(x.principal) + Number(x.interest) }));
    res.json({ closures: list, total: list.reduce((s, x) => s + x.total, 0) });
  } catch (e) { next(e); }
});

// POST /api/closures { loanId, closeDate, rate, interestPaid, mode, remarks }
r.post('/', requirePerm('loans.closure', 'add'), async (req, res, next) => {
  const b = req.body || {};
  const loanId = num(b.loanId);
  const rate = num(b.rate) ?? 0;
  const interestPaid = num(b.interestPaid) ?? 0;
  const mode = MODES.includes(b.mode) ? b.mode : 'Cash';
  // latest allowed date: tomorrow in UTC, so India's date is fine even between 12 am and 5:30 am
  const latest = new Date(Date.now() + 864e5).toISOString().slice(0, 10);
  if (!(loanId > 0)) return res.status(400).json({ error: 'Choose the loan' });
  if (!isDate(b.closeDate)) return res.status(400).json({ error: 'Enter the closing date' });
  if (b.closeDate > latest) return res.status(400).json({ error: 'Closing date cannot be in the future' });
  if (!(rate >= 0 && rate <= MAX_RATE)) return res.status(400).json({ error: 'Interest rate can be at most 30%' });
  if (!(interestPaid >= 0 && interestPaid < 1e12)) return res.status(400).json({ error: 'Interest received looks wrong' });

  const pool = await getPool();
  let tx;
  try {
    await ensureCols(pool);
    tx = new sql.Transaction(pool);
    await tx.begin();
    const R = () => new sql.Request(tx);
    const l = (await R().input('id', sql.Int, loanId).query(`
      SELECT l.LoanId, l.LoanNo, l.Status, l.Principal, l.LoanDate, ${PAID_TO} AS paidTo FROM dbo.Loans l WITH (UPDLOCK, HOLDLOCK) WHERE l.LoanId = @id`)).recordset[0];
    const fail = async (code, error) => { await tx.rollback(); tx = null; return res.status(code).json({ error }); };
    if (!l) return fail(404, 'Loan not found');
    if (l.Status !== 'Open') return fail(400, 'Only open loans can be closed');
    if (b.closeDate < ymd(l.LoanDate)) return fail(400, 'Closing date cannot be before the loan date');

    // interest due from where it was last paid up to (or the loan date) up to the closing date
    const from = ymd(l.paidTo) || ymd(l.LoanDate);
    const days = Math.max(0, dayDiff(from, b.closeDate));
    if (days > 0 && !(rate > 0)) return fail(400, 'Enter the interest rate (% per month)');
    const interest = days > 0 ? interestFor(l.Principal, rate, days) : 0;
    const remarks = clean(b.remarks, 250);
    let interestReceipt = null;
    if (days > 0) {
      const rn = await R().query(`SELECT ISNULL(MAX(TRY_CAST(SUBSTRING(ReceiptNo, 3, 18) AS INT)), 0) + 1 AS n
                                  FROM dbo.Payments WITH (UPDLOCK, HOLDLOCK) WHERE ReceiptNo LIKE 'IC%'`);
      interestReceipt = `IC${String(rn.recordset[0].n).padStart(5, '0')}`;
      await R().input('LoanId', sql.Int, loanId).input('Amount', sql.Decimal(14, 2), interestPaid).input('Mode', sql.NVarChar(20), mode)
        .input('Rate', sql.Decimal(5, 2), rate).input('From', sql.Date, from).input('To', sql.Date, b.closeDate).input('Days', sql.Int, days)
        .input('Due', sql.Decimal(14, 2), interest).input('ReceiptNo', sql.NVarChar(20), interestReceipt)
        .input('Remarks', sql.NVarChar(250), remarks || 'Loan closure').input('By', sql.Int, req.user.id)
        .query(`INSERT INTO dbo.Payments (LoanId, Amount, PaidOn, Mode, Kind, InterestRate, FromDate, ToDate, Days, InterestDue, ReceiptNo, Remarks, CreatedBy)
                VALUES (@LoanId, @Amount, SYSDATETIME(), @Mode, 'Interest', @Rate, @From, @To, @Days, @Due, @ReceiptNo, @Remarks, @By)`);
    }
    // the loan amount paid back, with its own closure receipt number
    const cn = await R().query(`SELECT ISNULL(MAX(TRY_CAST(SUBSTRING(ReceiptNo, 3, 18) AS INT)), 0) + 1 AS n
                                FROM dbo.Payments WITH (UPDLOCK, HOLDLOCK) WHERE ReceiptNo LIKE 'CL%'`);
    const receiptNo = `CL${String(cn.recordset[0].n).padStart(5, '0')}`;
    await R().input('LoanId', sql.Int, loanId).input('Amount', sql.Decimal(14, 2), l.Principal).input('Mode', sql.NVarChar(20), mode)
      .input('ReceiptNo', sql.NVarChar(20), receiptNo).input('Remarks', sql.NVarChar(250), remarks || 'Loan closure').input('By', sql.Int, req.user.id)
      .query(`INSERT INTO dbo.Payments (LoanId, Amount, PaidOn, Mode, Kind, ReceiptNo, Remarks, CreatedBy)
              VALUES (@LoanId, @Amount, SYSDATETIME(), @Mode, 'Principal', @ReceiptNo, @Remarks, @By)`);
    await R().input('id', sql.Int, loanId).input('d', sql.Date, b.closeDate)
      .query(`UPDATE dbo.Loans SET Status = 'Closed', ClosedOn = @d WHERE LoanId = @id`);
    await tx.commit();
    tx = null;
    res.status(201).json({
      loanNo: l.LoanNo, receiptNo, interestReceipt, fromDate: from, toDate: b.closeDate, days, interest, interestPaid,
      principal: Number(l.Principal), total: Number(l.Principal) + interestPaid,
    });
  } catch (e) {
    if (tx) await tx.rollback().catch(() => {});
    next(e);
  }
});

export default r;
