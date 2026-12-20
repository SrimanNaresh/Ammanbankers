import { Router } from 'express';
import { getPool, sql } from '../db.js';
import { requireAuth, requirePerm } from '../auth.js';
import { payCols, GIVEN } from './collections.js';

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
export async function ensureCols(pool) {
  if (ready) return;
  await payCols(pool);
  await pool.request().query(`
    IF COL_LENGTH('dbo.Loans', 'RenewedFromId') IS NULL ALTER TABLE dbo.Loans ADD RenewedFromId INT NULL;
    IF COL_LENGTH('dbo.Loans', 'ClosedOn') IS NULL ALTER TABLE dbo.Loans ADD ClosedOn DATE NULL;`);
  ready = true;
}

// The receipts the search box, dates and type buttons choose; the same for the receipt-wise and the loan-wise list
export const WHERE = `
      FROM dbo.Payments p JOIN dbo.Loans l ON l.LoanId = p.LoanId JOIN dbo.Customers c ON c.CustomerId = l.CustomerId
      WHERE (@kind IS NULL OR ISNULL(p.Kind, 'Interest') = @kind) AND (@mode IS NULL OR ISNULL(p.Mode, 'Cash') = @mode)
        AND (@from IS NULL OR CAST(p.PaidOn AS date) >= @from) AND (@to IS NULL OR CAST(p.PaidOn AS date) <= @to)
        AND (@q = '' OR p.ReceiptNo LIKE @like OR l.LoanNo LIKE @like OR c.CustomerName LIKE @like OR c.CustomerCode LIKE @like OR c.Mobile LIKE @like)`;
export const SUMS = `SELECT ISNULL(p.Kind, 'Interest') AS kind, COUNT(*) AS n, SUM(p.Amount) AS amt ${WHERE} GROUP BY ISNULL(p.Kind, 'Interest')`;
export const RECEIPT_COLS = `p.PaymentId AS id, p.ReceiptNo AS receiptNo, p.PaidOn AS paidOn, ISNULL(p.Kind, 'Interest') AS kind, p.Amount AS amount, p.Mode AS mode,
               p.FromDate AS fromDate, p.ToDate AS toDate, p.Days AS days, p.InterestRate AS rate, p.Remarks AS remarks,
               l.LoanId AS loanId, l.LoanNo AS loanNo, c.CustomerName AS customerName, c.CustomerCode AS code, c.Mobile AS mobile`;
export const receiptRow = (x) => ({ ...x, amount: Number(x.amount) || 0, fromDate: ymd(x.fromDate), toDate: ymd(x.toDate) });
export function listQuery(query, pool) {
  const q = String(query.q || '').trim().slice(0, 100);
  const kind = KINDS.includes(query.kind) ? query.kind : null;
  const page = Math.max(1, Number.parseInt(query.page, 10) || 1);
  const size = Math.min(100, Math.max(5, Number.parseInt(query.pageSize, 10) || 20));
  const R = () => pool.request().input('q', sql.NVarChar(100), q).input('like', sql.NVarChar(210), like(q)).input('kind', sql.NVarChar(20), kind)
    .input('mode', sql.NVarChar(20), String(query.mode || '').trim().slice(0, 20) || null)
    .input('from', sql.Date, isDate(query.from) ? query.from : null).input('to', sql.Date, isDate(query.to) ? query.to : null);
  return { R, page, size };
}
export function sumBy(rows) {
  const by = Object.fromEntries(KINDS.map((k) => [k, { n: 0, amount: 0 }]));
  for (const s of rows) by[s.kind] = { n: s.n, amount: Number(s.amt) || 0 };
  return by;
}

// GET /api/billing/receipts?q=&from=&to=&kind=&page=&pageSize=
r.get('/receipts', requirePerm('billing.receipts'), async (req, res, next) => {
  try {
    const pool = await getPool();
    await ensureCols(pool);
    const { R, page, size } = listQuery(req.query, pool);
    const [list, sums] = await Promise.all([
      R().input('skip', sql.Int, (page - 1) * size).input('size', sql.Int, size).query(`
        SELECT ${RECEIPT_COLS}
        ${WHERE} ORDER BY p.PaidOn DESC, p.PaymentId DESC OFFSET @skip ROWS FETCH NEXT @size ROWS ONLY`),
      R().query(SUMS),
    ]);
    const by = sumBy(sums.recordset);
    const total = sums.recordset.reduce((s, x) => s + x.n, 0);
    res.json({
      receipts: list.recordset.map(receiptRow),
      total, page, pageSize: size, by,
    });
  } catch (e) { next(e); }
});

// A loan and its renewals are one family: every entry points to the first loan (root) through RenewedFromId
export const FAMILY = `WITH fam AS (
        SELECT f.LoanId, f.LoanId AS root FROM dbo.Loans f
        WHERE f.RenewedFromId IS NULL OR NOT EXISTS (SELECT 1 FROM dbo.Loans o WHERE o.LoanId = f.RenewedFromId)
        UNION ALL
        SELECT n.LoanId, fam.root FROM dbo.Loans n JOIN fam ON n.RenewedFromId = fam.LoanId
      )`;

// The whole loan in figures (same as `summary` in /receipts/loans), from any of its entries
export async function loanSummary(pool, loanId) {
  const { recordset } = await pool.request().input('id', sql.Int, loanId).query(`${FAMILY}
    SELECT l.LoanId AS id, l.LoanNo AS loanNo, l.Status AS status, l.Principal AS principal, ${GIVEN} AS given, s.*
    FROM fam JOIN dbo.Loans l ON l.LoanId = fam.LoanId
    OUTER APPLY (SELECT COUNT(*) AS n, MAX(CASE WHEN ISNULL(p.Kind, 'Interest') = 'Interest' THEN p.ToDate END) AS paidTo,
                   ISNULL(SUM(CASE WHEN ISNULL(p.Kind, 'Interest') = 'Interest' THEN p.Amount END), 0) AS interest,
                   ISNULL(SUM(CASE WHEN p.Kind = 'Principal' THEN p.Amount END), 0) AS paidBack,
                   ISNULL(SUM(CASE WHEN p.Kind = 'TopUp' THEN p.Amount END), 0) AS topUp
                 FROM dbo.Payments p WHERE p.LoanId = l.LoanId) s
    WHERE fam.root = (SELECT f2.root FROM fam f2 WHERE f2.LoanId = @id) ORDER BY l.LoanId OPTION (MAXRECURSION 1000)`);
  if (!recordset.length) return null;
  const now = recordset[recordset.length - 1];
  const sum = (k) => Math.round(recordset.reduce((s, x) => s + Number(x[k]), 0) * 100) / 100;
  return {
    given: Number(recordset[0].given), topUp: sum('topUp'), principal: sum('paidBack'), interest: sum('interest'),
    balance: now.status === 'Open' ? Number(now.principal) : 0,
    interestPaidTo: ymd(recordset.reduce((m, x) => (x.paidTo && (!m || x.paidTo > m) ? x.paidTo : m), null)),
    renewals: recordset.length - 1, receipts: sum('n'),
  };
}

// GET /api/billing/receipts/loans?(same as /receipts) -> the same receipts, loan by loan: each loan with its renewals
// (entries), the totals of its chosen receipts, and those receipts. The latest receipt's loan comes first.
r.get('/receipts/loans', requirePerm('billing.receipts'), async (req, res, next) => {
  try {
    const pool = await getPool();
    await ensureCols(pool);
    const { R, page, size } = listQuery(req.query, pool);
    const [groups, count, sums] = await Promise.all([
      R().input('skip', sql.Int, (page - 1) * size).input('size', sql.Int, size).query(`${FAMILY}
        SELECT x.root, MAX(x.PaidOn) AS lastPaid FROM (SELECT p.PaidOn, (SELECT fam.root FROM fam WHERE fam.LoanId = p.LoanId) AS root ${WHERE}) x
        GROUP BY x.root ORDER BY MAX(x.PaidOn) DESC, x.root DESC OFFSET @skip ROWS FETCH NEXT @size ROWS ONLY OPTION (MAXRECURSION 1000)`),
      R().query(`${FAMILY}
        SELECT COUNT(DISTINCT x.root) AS n FROM (SELECT (SELECT fam.root FROM fam WHERE fam.LoanId = p.LoanId) AS root ${WHERE}) x OPTION (MAXRECURSION 1000)`),
      R().query(SUMS),
    ]);
    const roots = groups.recordset.map((g) => Number(g.root)); // integers from the database, safe inside the IN (...) below
    let loans = [];
    if (roots.length) {
      const IN = `(${roots.join(',')})`;
      const [entries, receipts, whole] = await Promise.all([
        pool.request().query(`${FAMILY}
          SELECT fam.root, l.LoanId AS id, l.LoanNo AS loanNo, l.LoanDate AS loanDate, l.DueDate AS dueDate, l.ClosedOn AS closedOn, l.Principal AS principal, ${GIVEN} AS given,
                 l.Status AS status, c.CustomerName AS customerName, c.CustomerCode AS code, c.Mobile AS mobile,
                 STUFF((SELECT ', ' + i.Description FROM dbo.LoanItems i WHERE i.LoanId = l.LoanId ORDER BY i.SortOrder
                        FOR XML PATH(''), TYPE).value('.', 'NVARCHAR(MAX)'), 1, 2, '') AS articles
          FROM fam JOIN dbo.Loans l ON l.LoanId = fam.LoanId JOIN dbo.Customers c ON c.CustomerId = l.CustomerId
          WHERE fam.root IN ${IN} ORDER BY l.LoanId OPTION (MAXRECURSION 1000)`),
        R().query(`${FAMILY}
          SELECT x.* FROM (SELECT (SELECT fam.root FROM fam WHERE fam.LoanId = p.LoanId) AS root, ${RECEIPT_COLS} ${WHERE}) x
          WHERE x.root IN ${IN} ORDER BY x.paidOn, x.id OPTION (MAXRECURSION 1000)`),
        // every receipt of the loan, whatever the search and dates are: for its summary
        pool.request().query(`${FAMILY}
          SELECT fam.root, COUNT(*) AS n, MAX(CASE WHEN ISNULL(p.Kind, 'Interest') = 'Interest' THEN p.ToDate END) AS paidTo,
                 SUM(CASE WHEN ISNULL(p.Kind, 'Interest') = 'Interest' THEN p.Amount ELSE 0 END) AS interest,
                 SUM(CASE WHEN p.Kind = 'Principal' THEN p.Amount ELSE 0 END) AS principal,
                 SUM(CASE WHEN p.Kind = 'TopUp' THEN p.Amount ELSE 0 END) AS topUp
          FROM fam JOIN dbo.Payments p ON p.LoanId = fam.LoanId
          WHERE fam.root IN ${IN} GROUP BY fam.root OPTION (MAXRECURSION 1000)`),
      ]);
      loans = roots.map((root) => {
        const es = entries.recordset.filter((e) => e.root === root);
        const rs = receipts.recordset.filter((x) => x.root === root).map(receiptRow);
        const now = es[es.length - 1]; // the entry in force: the last renewal, which carries the Loan No
        const sum = (k) => Math.round(rs.reduce((s, x) => s + (x.kind === k ? x.amount : 0), 0) * 100) / 100;
        const w = whole.recordset.find((x) => x.root === root);
        return {
          id: root, loanNo: now.loanNo, status: now.status, articles: now.articles, customerName: now.customerName, code: now.code, mobile: now.mobile,
          loanDate: ymd(es[0].loanDate), principal: Number(now.principal) || 0,
          interest: sum('Interest'), principalPaid: sum('Principal'), topUp: sum('TopUp'),
          entries: es.map((e) => ({ id: e.id, loanNo: e.loanNo, loanDate: ymd(e.loanDate), dueDate: ymd(e.dueDate), closedOn: ymd(e.closedOn),
            principal: Number(e.given) || 0, status: e.status })),
          receipts: rs,
          summary: {
            given: Number(es[0].given) || 0, topUp: Number(w.topUp) || 0, principal: Number(w.principal) || 0, interest: Number(w.interest) || 0,
            balance: now.status === 'Open' ? Number(now.principal) || 0 : 0, interestPaidTo: ymd(w.paidTo), renewals: es.length - 1, receipts: w.n,
          },
        };
      });
    }
    res.json({ loans, total: count.recordset[0].n, page, pageSize: size, by: sumBy(sums.recordset), receipts: sums.recordset.reduce((s, x) => s + x.n, 0) });
  } catch (e) { next(e); }
});

// GET /api/billing/receipts/:id -> the receipt with its loan and customer, to print again. Interest and principal taken
// together (Receive Payment, closure, renewal) are two entries saved one after the other: both come back, for one printed receipt.
r.get('/receipts/:id(\\d+)', requirePerm(['billing.receipts', 'collections.receive', 'collections.history']), async (req, res, next) => {
  try {
    const pool = await getPool();
    await ensureCols(pool);
    const { recordset } = await pool.request().input('id', sql.Int, Number(req.params.id)).query(`
      SELECT p.PaymentId AS id, p.ReceiptNo AS receiptNo, p.PaidOn AS paidOn, ISNULL(p.Kind, 'Interest') AS kind, p.Amount AS amount, p.Mode AS mode,
             p.FromDate AS fromDate, p.ToDate AS toDate, p.Days AS days, p.InterestRate AS rate, p.InterestDue AS due, p.Remarks AS remarks,
             l.LoanNo AS loanNo, l.LoanDate AS loanDate, l.Status AS status,
             -- the loan amount as it was when this receipt was given: later part payments are added back
             l.Principal + ISNULL((SELECT SUM(pp.Amount) FROM dbo.Payments pp WHERE pp.LoanId = l.LoanId AND pp.PaymentId >= p.PaymentId AND pp.ReceiptNo LIKE 'PP%'), 0) AS principal,
             c.CustomerName AS customerName, c.CustomerCode AS code, c.Mobile AS mobile,
             STUFF((SELECT ', ' + i.Description FROM dbo.LoanItems i WHERE i.LoanId = l.LoanId ORDER BY i.SortOrder
                    FOR XML PATH(''), TYPE).value('.', 'NVARCHAR(MAX)'), 1, 2, '') AS articles,
             u.FullName AS byName
      FROM dbo.Payments p JOIN dbo.Loans l ON l.LoanId = p.LoanId JOIN dbo.Customers c ON c.CustomerId = l.CustomerId
      LEFT JOIN dbo.Users u ON u.UserId = p.CreatedBy
      WHERE p.PaymentId = @id OR EXISTS (SELECT 1 FROM dbo.Payments o WHERE o.PaymentId = @id AND o.LoanId = p.LoanId
        AND ABS(DATEDIFF(second, o.PaidOn, p.PaidOn)) <= 10
        AND ((o.Kind = 'Interest' AND p.Kind = 'Principal' AND p.PaymentId > o.PaymentId) OR (o.Kind = 'Principal' AND p.Kind = 'Interest' AND p.PaymentId < o.PaymentId)))
      ORDER BY p.PaymentId`);
    if (!recordset.length) return res.status(404).json({ error: 'Receipt not found' });
    res.json({ receipts: recordset.map((x) => ({ ...x, amount: Number(x.amount) || 0, principal: Number(x.principal) || 0, due: x.due == null ? null : Number(x.due),
      fromDate: ymd(x.fromDate), toDate: ymd(x.toDate), loanDate: ymd(x.loanDate) })) });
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
         0, CASE WHEN l.RenewedFromId IS NULL THEN ${GIVEN} ELSE 0 END,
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
