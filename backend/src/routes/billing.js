import { Router } from 'express';
import { getPool, sql } from '../db.js';
import { requireAuth, requirePerm } from '../auth.js';
import { payCols } from './collections.js';

// Billing -> Receipts (every receipt given: interest, loan closure, part payment, top-up) and
// Day Book (the money that came in and went out on a day, with the opening and closing balance).
const r = Router();
r.use(requireAuth);

const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) && !Number.isNaN(new Date(v).getTime());
const ymd = (d) => (d ? new Date(d).toISOString().slice(0, 10) : null);
const like = (q) => `%${q.replace(/[%_[]/g, '[$&]')}%`;
const todayIn = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
const KINDS = ['Interest', 'Principal', 'TopUp'];

let ready = false;
async function ensureCols(pool) {
  if (ready) return;
  await payCols(pool);
  await pool.request().query(`
    IF COL_LENGTH('dbo.Loans', 'RenewedFromId') IS NULL ALTER TABLE dbo.Loans ADD RenewedFromId INT NULL;
    IF COL_LENGTH('dbo.Loans', 'ClosedOn') IS NULL ALTER TABLE dbo.Loans ADD ClosedOn DATE NULL;`);
  ready = true;
}

// GET /api/billing/receipts?q=&from=&to=&kind=&page=&pageSize=
r.get('/receipts', requirePerm('billing.receipts'), async (req, res, next) => {
  try {
    const pool = await getPool();
    await ensureCols(pool);
    const q = String(req.query.q || '').trim().slice(0, 100);
    const kind = KINDS.includes(req.query.kind) ? req.query.kind : null;
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const size = Math.min(100, Math.max(5, Number.parseInt(req.query.pageSize, 10) || 20));
    const R = () => pool.request().input('q', sql.NVarChar(100), q).input('like', sql.NVarChar(210), like(q)).input('kind', sql.NVarChar(20), kind)
      .input('from', sql.Date, isDate(req.query.from) ? req.query.from : null).input('to', sql.Date, isDate(req.query.to) ? req.query.to : null);
    const where = `
      FROM dbo.Payments p JOIN dbo.Loans l ON l.LoanId = p.LoanId JOIN dbo.Customers c ON c.CustomerId = l.CustomerId
      WHERE (@kind IS NULL OR ISNULL(p.Kind, 'Interest') = @kind)
        AND (@from IS NULL OR CAST(p.PaidOn AS date) >= @from) AND (@to IS NULL OR CAST(p.PaidOn AS date) <= @to)
        AND (@q = '' OR p.ReceiptNo LIKE @like OR l.LoanNo LIKE @like OR c.CustomerName LIKE @like OR c.CustomerCode LIKE @like OR c.Mobile LIKE @like)`;
    const [list, sums] = await Promise.all([
      R().input('skip', sql.Int, (page - 1) * size).input('size', sql.Int, size).query(`
        SELECT p.PaymentId AS id, p.ReceiptNo AS receiptNo, p.PaidOn AS paidOn, ISNULL(p.Kind, 'Interest') AS kind, p.Amount AS amount, p.Mode AS mode,
               p.FromDate AS fromDate, p.ToDate AS toDate, p.Days AS days, p.InterestRate AS rate, p.Remarks AS remarks,
               l.LoanId AS loanId, l.LoanNo AS loanNo, c.CustomerName AS customerName, c.CustomerCode AS code, c.Mobile AS mobile
        ${where} ORDER BY p.PaidOn DESC, p.PaymentId DESC OFFSET @skip ROWS FETCH NEXT @size ROWS ONLY`),
      R().query(`SELECT ISNULL(p.Kind, 'Interest') AS kind, COUNT(*) AS n, SUM(p.Amount) AS amt ${where} GROUP BY ISNULL(p.Kind, 'Interest')`),
    ]);
    const by = Object.fromEntries(KINDS.map((k) => [k, { n: 0, amount: 0 }]));
    for (const s of sums.recordset) by[s.kind] = { n: s.n, amount: Number(s.amt) || 0 };
    const total = sums.recordset.reduce((s, x) => s + x.n, 0);
    res.json({
      receipts: list.recordset.map((x) => ({ ...x, amount: Number(x.amount) || 0, fromDate: ymd(x.fromDate), toDate: ymd(x.toDate) })),
      total, page, pageSize: size, by,
    });
  } catch (e) { next(e); }
});

// GET /api/billing/receipts/:id -> one receipt with its loan and customer, to print again
r.get('/receipts/:id(\\d+)', requirePerm('billing.receipts'), async (req, res, next) => {
  try {
    const pool = await getPool();
    await ensureCols(pool);
    const { recordset } = await pool.request().input('id', sql.Int, Number(req.params.id)).query(`
      SELECT p.PaymentId AS id, p.ReceiptNo AS receiptNo, p.PaidOn AS paidOn, ISNULL(p.Kind, 'Interest') AS kind, p.Amount AS amount, p.Mode AS mode,
             p.FromDate AS fromDate, p.ToDate AS toDate, p.Days AS days, p.InterestRate AS rate, p.InterestDue AS due, p.Remarks AS remarks,
             l.LoanNo AS loanNo, l.LoanDate AS loanDate, l.Principal AS principal, l.Status AS status,
             c.CustomerName AS customerName, c.CustomerCode AS code, c.Mobile AS mobile,
             STUFF((SELECT ', ' + i.Description FROM dbo.LoanItems i WHERE i.LoanId = l.LoanId ORDER BY i.SortOrder
                    FOR XML PATH(''), TYPE).value('.', 'NVARCHAR(MAX)'), 1, 2, '') AS articles,
             u.FullName AS byName
      FROM dbo.Payments p JOIN dbo.Loans l ON l.LoanId = p.LoanId JOIN dbo.Customers c ON c.CustomerId = l.CustomerId
      LEFT JOIN dbo.Users u ON u.UserId = p.CreatedBy
      WHERE p.PaymentId = @id`);
    const x = recordset[0];
    if (!x) return res.status(404).json({ error: 'Receipt not found' });
    res.json({ receipt: { ...x, amount: Number(x.amount) || 0, principal: Number(x.principal) || 0, due: x.due == null ? null : Number(x.due),
      fromDate: ymd(x.fromDate), toDate: ymd(x.toDate), loanDate: ymd(x.loanDate) } });
  } catch (e) { next(e); }
});

// One line per money movement: payments received / top-ups given, and loans given (a renewal pays out nothing itself)
const MOVES = `
  SELECT p.PaidOn AS at, CAST(p.PaidOn AS date) AS d, ISNULL(p.Kind, 'Interest') AS kind, p.ReceiptNo AS receiptNo, ISNULL(p.Mode, 'Cash') AS mode,
         CASE WHEN p.Kind = 'TopUp' THEN 0 ELSE p.Amount END AS inAmt, CASE WHEN p.Kind = 'TopUp' THEN p.Amount ELSE 0 END AS outAmt,
         l.LoanNo AS loanNo, c.CustomerName AS customerName, c.CustomerCode AS code
  FROM dbo.Payments p JOIN dbo.Loans l ON l.LoanId = p.LoanId JOIN dbo.Customers c ON c.CustomerId = l.CustomerId
  UNION ALL
  SELECT l.CreatedAt, l.LoanDate, CASE WHEN l.RenewedFromId IS NULL THEN 'Loan' ELSE 'Renewal' END, NULL, 'Cash',
         0, CASE WHEN l.RenewedFromId IS NULL THEN l.Principal ELSE 0 END,
         l.LoanNo, c.CustomerName, c.CustomerCode
  FROM dbo.Loans l JOIN dbo.Customers c ON c.CustomerId = l.CustomerId`;

// GET /api/billing/daybook?date= -> opening balance, the day's entries, totals by payment mode, closing balance
r.get('/daybook', requirePerm('billing.daybook'), async (req, res, next) => {
  try {
    const pool = await getPool();
    await ensureCols(pool);
    const date = isDate(req.query.date) ? req.query.date : todayIn();
    const R = () => pool.request().input('d', sql.Date, date);
    const [open, day] = await Promise.all([
      R().query(`SELECT ISNULL(SUM(CASE WHEN mode = 'Cash' THEN inAmt - outAmt ELSE 0 END), 0) AS cash, ISNULL(SUM(inAmt - outAmt), 0) AS allModes
                 FROM (${MOVES}) m WHERE m.d < @d`),
      R().query(`SELECT * FROM (${MOVES}) m WHERE m.d = @d ORDER BY m.at`),
    ]);
    const rows = day.recordset.map((x) => ({ ...x, d: ymd(x.d), inAmt: Number(x.inAmt) || 0, outAmt: Number(x.outAmt) || 0 }));
    const modes = {};
    for (const x of rows) {
      const m = (modes[x.mode] ||= { in: 0, out: 0 });
      m.in += x.inAmt; m.out += x.outAmt;
    }
    const inT = rows.reduce((s, x) => s + x.inAmt, 0);
    const outT = rows.reduce((s, x) => s + x.outAmt, 0);
    const cashIn = modes.Cash?.in || 0;
    const cashOut = modes.Cash?.out || 0;
    const opening = { cash: Number(open.recordset[0].cash) || 0, all: Number(open.recordset[0].allModes) || 0 };
    res.json({
      date, rows, modes, totals: { in: inT, out: outT },
      opening, closing: { cash: opening.cash + cashIn - cashOut, all: opening.all + inT - outT },
    });
  } catch (e) { next(e); }
});

export default r;
