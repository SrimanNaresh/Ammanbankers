import { Router } from 'express';
import { getPool, sql } from '../db.js';
import { requireAuth, requirePerm } from '../auth.js';
import { payCols, GIVEN } from './collections.js';
import { rateFor } from './interestRates.js';

// Reports: Outstanding (loans not yet closed on a date), Overdue (open loans past their redemption date)
// and Collection Month Wise (money in and out each month of a financial year).
// Interest due = principal x rate% per month x 12 / 365 x days, from where interest was last paid up to (or the loan date).
const r = Router();
r.use(requireAuth);

const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) && !Number.isNaN(new Date(v).getTime());
const ymd = (d) => (d ? new Date(d).toISOString().slice(0, 10) : null);
const like = (q) => `%${q.replace(/[%_[]/g, '[$&]')}%`;
// India's date (the server may run in UTC)
const todayIn = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);

let ready = false;
async function ensureCols(pool) {
  if (ready) return;
  await payCols(pool);
  await pool.request().query(`
    IF COL_LENGTH('dbo.Loans', 'RenewedFromId') IS NULL ALTER TABLE dbo.Loans ADD RenewedFromId INT NULL;
    IF COL_LENGTH('dbo.Loans', 'RenewedToId') IS NULL ALTER TABLE dbo.Loans ADD RenewedToId INT NULL;
    IF COL_LENGTH('dbo.Loans', 'ClosedOn') IS NULL ALTER TABLE dbo.Loans ADD ClosedOn DATE NULL;`);
  ready = true;
}

// One row per loan with the interest due on @asOf. `where` picks the loans.
const loanRows = (where) => `
  SELECT l.LoanId AS id, l.LoanNo AS loanNo, l.LoanDate AS loanDate, l.DueDate AS dueDate, b.principal,
         l.GrossWeight AS grossWeight, l.ItemCount AS itemCount,
         c.CustomerName AS customerName, c.CustomerCode AS code, c.Mobile AS mobile, c.City AS city,
         p.paidTo, x.rate, x.days,
         (SELECT TOP 1 MetalType FROM dbo.LoanItems i WHERE i.LoanId = l.LoanId ORDER BY i.SortOrder) AS metalType,
         CAST(ROUND(b.principal * x.rate / 100 * 12 / 365 * x.days, 0) AS DECIMAL(14, 2)) AS interest,
         CASE WHEN l.DueDate < @asOf THEN DATEDIFF(day, l.DueDate, @asOf) ELSE 0 END AS overdueDays,
         STUFF((SELECT ', ' + i.Description FROM dbo.LoanItems i WHERE i.LoanId = l.LoanId ORDER BY i.SortOrder
                FOR XML PATH(''), TYPE).value('.', 'NVARCHAR(MAX)'), 1, 2, '') AS articles
  FROM dbo.Loans l
  JOIN dbo.Customers c ON c.CustomerId = l.CustomerId
  -- the loan amount owed on @asOf: part payments received after it are added back
  CROSS APPLY (SELECT l.Principal + ISNULL((SELECT SUM(pp.Amount) FROM dbo.Payments pp
               WHERE pp.LoanId = l.LoanId AND pp.ReceiptNo LIKE 'PP%' AND CAST(pp.PaidOn AS date) > @asOf), 0) AS principal) b
  OUTER APPLY (SELECT MAX(pp.ToDate) AS paidTo FROM dbo.Payments pp
               WHERE pp.LoanId = l.LoanId AND pp.Kind = 'Interest' AND pp.ToDate <= @asOf) p
  OUTER APPLY (SELECT TOP 1 pp.InterestRate AS lastRate FROM dbo.Payments pp
               WHERE pp.LoanId = l.LoanId AND pp.Kind = 'Interest' AND pp.ToDate <= @asOf ORDER BY pp.ToDate DESC, pp.PaymentId DESC) lr
  CROSS APPLY (SELECT COALESCE(NULLIF(lr.lastRate, 0), NULLIF(l.InterestRate, 0), 0) AS rate,
                      CASE WHEN DATEDIFF(day, ISNULL(p.paidTo, l.LoanDate), @asOf) > 0
                           THEN DATEDIFF(day, ISNULL(p.paidTo, l.LoanDate), @asOf) ELSE 0 END AS days) x
  WHERE ${where}
    AND (@q = '' OR l.LoanNo LIKE @like OR c.CustomerName LIKE @like OR c.CustomerCode LIKE @like OR c.Mobile LIKE @like OR c.City LIKE @like)`;

// Loans saved without a rate (and never collected on) use Configuration -> Interest Rates, as the collection screens do
async function shape(pool, rows) {
  const cache = new Map();
  for (const x of rows) {
    if (Number(x.rate) > 0) continue;
    const key = `${x.metalType}|${x.principal}`;
    if (!cache.has(key)) cache.set(key, Number(await rateFor(pool, x.metalType, x.principal)) || 0);
    x.rate = cache.get(key);
    x.interest = Math.round(Number(x.principal) * x.rate / 100 * 12 / 365 * x.days);
  }
  return rows.map(row);
}
const row = (x) => {
  const principal = Number(x.principal) || 0;
  const interest = Number(x.interest) || 0;
  return { ...x, principal, interest, rate: Number(x.rate) || 0, total: principal + interest,
    loanDate: ymd(x.loanDate), dueDate: ymd(x.dueDate), paidTo: ymd(x.paidTo) };
};
const totals = (rows) => rows.reduce((s, x) => ({
  count: s.count + 1, principal: s.principal + x.principal, interest: s.interest + x.interest,
  total: s.total + x.total, weight: s.weight + (Number(x.grossWeight) || 0),
}), { count: 0, principal: 0, interest: 0, total: 0, weight: 0 });

// GET /api/reports/outstanding?asOf=&q=&from=&to= -> loans not closed on the as-of date (loan date from..to)
r.get('/outstanding', requirePerm('reports.outstanding'), async (req, res, next) => {
  try {
    const pool = await getPool();
    await ensureCols(pool);
    const asOf = isDate(req.query.asOf) ? req.query.asOf : todayIn();
    const q = String(req.query.q || '').trim().slice(0, 100);
    const { recordset } = await pool.request().input('asOf', sql.Date, asOf).input('q', sql.NVarChar(100), q).input('like', sql.NVarChar(210), like(q))
      .input('from', sql.Date, isDate(req.query.from) ? req.query.from : null).input('to', sql.Date, isDate(req.query.to) ? req.query.to : null)
      .query(`${loanRows(`l.LoanDate <= @asOf
          AND (l.Status = 'Open' OR (l.Status IN ('Closed', 'Renewed') AND l.ClosedOn > @asOf))
          AND (@from IS NULL OR l.LoanDate >= @from) AND (@to IS NULL OR l.LoanDate <= @to)`)}
        ORDER BY l.LoanDate, l.LoanId`);
    const rows = await shape(pool, recordset);
    res.json({ asOf, rows, totals: totals(rows) });
  } catch (e) { next(e); }
});

// GET /api/reports/overdue?asOf=&q=&min= -> open loans past their redemption date by at least `min` days
r.get('/overdue', requirePerm('reports.overdue'), async (req, res, next) => {
  try {
    const pool = await getPool();
    await ensureCols(pool);
    const asOf = isDate(req.query.asOf) ? req.query.asOf : todayIn();
    const min = Math.max(1, Math.min(3650, Number.parseInt(req.query.min, 10) || 1));
    const q = String(req.query.q || '').trim().slice(0, 100);
    const { recordset } = await pool.request().input('asOf', sql.Date, asOf).input('q', sql.NVarChar(100), q).input('like', sql.NVarChar(210), like(q))
      .input('min', sql.Int, min)
      .query(`${loanRows(`l.Status = 'Open' AND l.DueDate IS NOT NULL AND DATEDIFF(day, l.DueDate, @asOf) >= @min`)}
        ORDER BY l.DueDate, l.LoanId`);
    const rows = await shape(pool, recordset);
    res.json({ asOf, min, rows, totals: totals(rows) });
  } catch (e) { next(e); }
});

// GET /api/reports/collection?fy=2026-27 -> April to March: interest collected, principal received,
// fresh loans given, top-ups given on renewal, and the cash that came in (net)
r.get('/collection', requirePerm('reports.collection'), async (req, res, next) => {
  try {
    const pool = await getPool();
    await ensureCols(pool);
    const t = todayIn();
    const cur = Number(t.slice(5, 7)) >= 4 ? Number(t.slice(0, 4)) : Number(t.slice(0, 4)) - 1;
    const m = /^(\d{4})-\d{2}$/.exec(String(req.query.fy || ''));
    const y = m ? Number(m[1]) : cur;
    const fy = `${y}-${String((y + 1) % 100).padStart(2, '0')}`;
    const from = `${y}-04-01`;
    const to = `${y + 1}-03-31`;
    const R = () => pool.request().input('from', sql.Date, from).input('to', sql.Date, to);
    const [pay, loans, years] = await Promise.all([
      R().query(`SELECT CONVERT(char(7), PaidOn, 23) AS m, Kind AS kind, COUNT(*) AS n, SUM(Amount) AS amt
                 FROM dbo.Payments WHERE CAST(PaidOn AS date) BETWEEN @from AND @to GROUP BY CONVERT(char(7), PaidOn, 23), Kind`),
      R().query(`SELECT g.m, g.ren, COUNT(*) AS n, SUM(g.given) AS amt
                 FROM (SELECT CONVERT(char(7), l.LoanDate, 23) AS m, CASE WHEN l.RenewedFromId IS NULL THEN 0 ELSE 1 END AS ren, ${GIVEN} AS given
                       FROM dbo.Loans l WHERE l.LoanDate BETWEEN @from AND @to) g GROUP BY g.m, g.ren`),
      pool.request().query(`SELECT MIN(LoanDate) AS first FROM dbo.Loans`),
    ]);
    const months = [];
    for (let i = 0; i < 12; i += 1) {
      const d = new Date(Date.UTC(y, 3 + i, 1));
      months.push({ month: d.toISOString().slice(0, 7), interestN: 0, interest: 0, principalN: 0, principal: 0, topUpN: 0, topUp: 0,
        loansN: 0, loans: 0, renewalsN: 0, renewals: 0 });
    }
    const at = (k) => months.find((x) => x.month === k);
    for (const p of pay.recordset) {
      const row = at(p.m);
      if (!row) continue;
      const amt = Number(p.amt) || 0;
      if (p.kind === 'Principal') { row.principalN += p.n; row.principal += amt; } else if (p.kind === 'TopUp') { row.topUpN += p.n; row.topUp += amt; } else { row.interestN += p.n; row.interest += amt; }
    }
    for (const l of loans.recordset) {
      const row = at(l.m);
      if (!row) continue;
      if (l.ren) { row.renewalsN += l.n; row.renewals += Number(l.amt) || 0; } else { row.loansN += l.n; row.loans += Number(l.amt) || 0; }
    }
    for (const x of months) {
      x.received = x.interest + x.principal; // money in
      x.given = x.loans + x.topUp; // money out
      x.net = x.received - x.given;
    }
    const sum = (k) => months.reduce((s, x) => s + x[k], 0);
    const tot = Object.fromEntries(Object.keys(months[0]).filter((k) => k !== 'month').map((k) => [k, sum(k)]));
    // financial years to choose from: the first loan's year up to this year
    const first = years.recordset[0]?.first ? new Date(years.recordset[0].first) : new Date();
    const fy0 = first.getUTCMonth() >= 3 ? first.getUTCFullYear() : first.getUTCFullYear() - 1;
    const fys = [];
    for (let k = Math.max(cur, y); k >= Math.min(fy0, y); k -= 1) fys.push(`${k}-${String((k + 1) % 100).padStart(2, '0')}`);
    res.json({ fy, months, totals: tot, fys });
  } catch (e) { next(e); }
});

// GET /api/reports/collection/month?m=2026-12 -> every payment and loan of the month
r.get('/collection/month', requirePerm('reports.collection'), async (req, res, next) => {
  try {
    const m = String(req.query.m || '');
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(m)) return res.status(400).json({ error: 'Choose the month' });
    const pool = await getPool();
    await ensureCols(pool);
    const from = `${m}-01`;
    const { recordset } = await pool.request().input('from', sql.Date, from).query(`
      SELECT * FROM (
        SELECT p.PaidOn AS at, CAST(p.PaidOn AS date) AS d, ISNULL(p.Kind, 'Interest') AS kind, p.ReceiptNo AS receiptNo, p.Amount AS amount,
               p.Mode AS mode, l.LoanNo AS loanNo, c.CustomerName AS customerName, c.CustomerCode AS code
        FROM dbo.Payments p JOIN dbo.Loans l ON l.LoanId = p.LoanId JOIN dbo.Customers c ON c.CustomerId = l.CustomerId
        WHERE p.PaidOn >= @from AND p.PaidOn < DATEADD(month, 1, @from)
        UNION ALL
        SELECT l.CreatedAt, l.LoanDate, CASE WHEN l.RenewedFromId IS NULL THEN 'Loan' ELSE 'Renewal' END, NULL, ${GIVEN},
               NULL, l.LoanNo, c.CustomerName, c.CustomerCode
        FROM dbo.Loans l JOIN dbo.Customers c ON c.CustomerId = l.CustomerId
        WHERE l.LoanDate >= @from AND l.LoanDate < DATEADD(month, 1, @from)
      ) x ORDER BY d, at`);
    res.json({ month: m, rows: recordset.map((x) => ({ ...x, d: ymd(x.d), amount: Number(x.amount) || 0 })) });
  } catch (e) { next(e); }
});

export default r;
