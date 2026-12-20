import { Router } from 'express';
import { getPool, sql } from '../db.js';
import { requireAuth, requirePerm } from '../auth.js';
import { rateFor, MAX_RATE } from './interestRates.js';
import { interestFor, GIVEN } from './collections.js';
import { ensureCols, loanSummary, listQuery, sumBy, receiptRow, RECEIPT_COLS, WHERE, SUMS, FAMILY } from './billing.js';

// Collections -> Receive Payment: interest up to today and/or part of the loan amount, on a loan that stays open.
// Interest is saved as an 'Interest' payment (receipt IC…), the part payment as a 'Principal' payment (receipt PP…)
// that lowers Loans.Principal, so later interest, closure and renewal go by the balance. What was first lent is
// Principal + its PP receipts (see GIVEN in collections.js).
// Collections -> Payment History: every payment by date, type and mode, with who received it.
const r = Router();
r.use(requireAuth);

const num = (v) => (v === undefined || v === null || v === '' ? null : Number(v));
const clean = (v, len) => (v == null ? null : String(v).trim().slice(0, len) || null);
const ymd = (d) => (d ? new Date(d).toISOString().slice(0, 10) : null);
const money = (v) => Math.round(Number(v) * 100) / 100;
const dayDiff = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
// India's date (the server may run in UTC)
const todayIn = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
const MODES = ['Cash', 'UPI', 'Card', 'Bank transfer', 'Cheque'];
const PAID_TO = `(SELECT MAX(p.ToDate) FROM dbo.Payments p WHERE p.LoanId = l.LoanId AND p.Kind = 'Interest')`;
const LAST_RATE = `(SELECT TOP 1 p.InterestRate FROM dbo.Payments p WHERE p.LoanId = l.LoanId AND p.Kind = 'Interest' ORDER BY p.ToDate DESC, p.PaymentId DESC)`;

// GET /api/collections/receive/loans?q= -> open loans to pick from (loan no, customer name / code, mobile)
r.get('/receive/loans', requirePerm('collections.receive'), async (req, res, next) => {
  try {
    const pool = await getPool();
    await ensureCols(pool);
    const q = String(req.query.q || '').trim();
    const { recordset } = await pool.request().input('q', sql.NVarChar(110), `%${q.replace(/[%_[]/g, '[$&]')}%`)
      .input('exact', sql.NVarChar(50), q).query(`
      SELECT TOP 12 l.LoanId AS id, l.LoanNo AS loanNo, l.LoanDate AS loanDate, l.DueDate AS dueDate, l.Principal AS principal,
             c.CustomerName AS customerName, c.CustomerCode AS code, c.Mobile AS mobile
      FROM dbo.Loans l JOIN dbo.Customers c ON c.CustomerId = l.CustomerId
      WHERE l.Status = 'Open' ${q ? 'AND (l.LoanNo LIKE @q OR c.CustomerName LIKE @q OR c.CustomerCode LIKE @q OR c.Mobile LIKE @q)' : ''}
      ORDER BY CASE WHEN l.LoanNo = @exact THEN 0 ELSE 1 END, l.LoanDate DESC, l.LoanId DESC`);
    res.json({ loans: recordset.map((x) => ({ ...x, loanDate: ymd(x.loanDate), dueDate: ymd(x.dueDate) })) });
  } catch (e) { next(e); }
});

// GET /api/collections/receive/loans/:id -> the loan: balance, where interest is paid up to, the rates to suggest, its summary, and today's date
r.get('/receive/loans/:id(\\d+)', requirePerm('collections.receive'), async (req, res, next) => {
  try {
    const pool = await getPool();
    await ensureCols(pool);
    const { recordset } = await pool.request().input('id', sql.Int, Number(req.params.id)).query(`
      SELECT l.LoanId AS id, l.LoanNo AS loanNo, l.LoanDate AS loanDate, l.DueDate AS dueDate, l.Status AS status,
             l.Principal AS principal, l.InterestRate AS interestRate, l.GrossWeight AS grossWeight, l.ItemCount AS itemCount,
             c.CustomerId AS customerId, c.CustomerName AS customerName, c.CustomerCode AS code, c.Mobile AS mobile,
             CASE WHEN LEN(c.Photo) > 0 THEN 1 ELSE 0 END AS hasPhoto, ${PAID_TO} AS paidTo, ${LAST_RATE} AS lastRate,
             (SELECT ISNULL(SUM(p.Amount), 0) FROM dbo.Payments p WHERE p.LoanId = l.LoanId AND p.Kind = 'Interest') AS interestPaidSoFar,
             (SELECT ISNULL(SUM(p.Amount), 0) FROM dbo.Payments p WHERE p.LoanId = l.LoanId AND p.ReceiptNo LIKE 'PP%') AS partPaid,
             (SELECT TOP 1 MetalType FROM dbo.LoanItems i WHERE i.LoanId = l.LoanId ORDER BY i.SortOrder) AS metalType,
             STUFF((SELECT ', ' + i.Description FROM dbo.LoanItems i WHERE i.LoanId = l.LoanId ORDER BY i.SortOrder
                    FOR XML PATH(''), TYPE).value('.', 'NVARCHAR(MAX)'), 1, 2, '') AS articles
      FROM dbo.Loans l JOIN dbo.Customers c ON c.CustomerId = l.CustomerId WHERE l.LoanId = @id`);
    const l = recordset[0];
    if (!l) return res.status(404).json({ error: 'Loan not found' });
    const [configRate, summary] = await Promise.all([rateFor(pool, l.metalType, l.principal), loanSummary(pool, l.id)]);
    res.json({ today: todayIn(), summary, loan: { ...l, configRate, loanDate: ymd(l.loanDate), dueDate: ymd(l.dueDate), paidTo: ymd(l.paidTo),
      interestFrom: ymd(l.paidTo) || ymd(l.loanDate) } });
  } catch (e) { next(e); }
});

// GET /api/collections/receive/today -> everything received today (top-ups are paid out, so they are left out)
r.get('/receive/today', requirePerm('collections.receive'), async (req, res, next) => {
  try {
    const pool = await getPool();
    await ensureCols(pool);
    const { recordset } = await pool.request().input('d', sql.Date, todayIn()).query(`
      SELECT ${RECEIPT_COLS}
      FROM dbo.Payments p JOIN dbo.Loans l ON l.LoanId = p.LoanId JOIN dbo.Customers c ON c.CustomerId = l.CustomerId
      WHERE CAST(p.PaidOn AS date) = @d AND ISNULL(p.Kind, 'Interest') <> 'TopUp' ORDER BY p.PaymentId DESC`);
    const payments = recordset.map(receiptRow);
    res.json({ payments, total: money(payments.reduce((s, x) => s + x.amount, 0)) });
  } catch (e) { next(e); }
});

// POST /api/collections/receive { loanId, payDate, balance, rate, interestPaid, principalPaid, mode, remarks }
// payDate and balance are what the screen showed: if either has changed since, nothing is saved.
r.post('/receive', requirePerm('collections.receive', 'add'), async (req, res, next) => {
  const b = req.body || {};
  const loanId = num(b.loanId);
  const rate = num(b.rate) ?? 0;
  const interestPaid = money(num(b.interestPaid) ?? 0);
  const principalPaid = money(num(b.principalPaid) ?? 0);
  const mode = MODES.includes(b.mode) ? b.mode : 'Cash';
  const today = todayIn();
  if (!(loanId > 0)) return res.status(400).json({ error: 'Choose the loan' });
  if (!(rate >= 0 && rate <= MAX_RATE)) return res.status(400).json({ error: 'Interest rate can be at most 30%' });
  if (!(interestPaid >= 0 && interestPaid < 1e12)) return res.status(400).json({ error: 'Interest received looks wrong' });
  if (!(principalPaid >= 0 && principalPaid < 1e12)) return res.status(400).json({ error: 'Principal received looks wrong' });
  if (!(interestPaid + principalPaid > 0)) return res.status(400).json({ error: 'Enter the amount received' });
  if (b.payDate !== today) return res.status(409).json({ error: 'The date has changed. Choose the loan again.' });

  let tx;
  try {
    const pool = await getPool();
    await ensureCols(pool);
    tx = new sql.Transaction(pool);
    await tx.begin();
    const R = () => new sql.Request(tx);
    // lock the loan row so two payments on one loan cannot overlap
    const l = (await R().input('id', sql.Int, loanId).query(`
      SELECT l.LoanId, l.LoanNo, l.Status, l.Principal, l.LoanDate, ${PAID_TO} AS paidTo FROM dbo.Loans l WITH (UPDLOCK, HOLDLOCK) WHERE l.LoanId = @id`)).recordset[0];
    const fail = async (code, error) => { await tx.rollback(); tx = null; return res.status(code).json({ error }); };
    if (!l) return fail(404, 'Loan not found');
    if (l.Status !== 'Open') return fail(400, 'This loan is closed');
    if (money(l.Principal) !== money(b.balance)) return fail(409, 'The loan balance has changed. Choose the loan again.');
    if (principalPaid >= money(l.Principal)) return fail(400, 'To pay the full loan amount, use Loan Closure');
    const from = ymd(l.paidTo) || ymd(l.LoanDate);
    const days = Math.max(0, dayDiff(from, today));
    if (days === 0 && interestPaid > 0) return fail(400, 'Interest is already paid up to today');
    if (days > 0 && !(rate > 0)) return fail(400, 'Enter the interest rate (% per month)');

    const nextNo = async (p) => {
      const { recordset } = await R().input('p', sql.NVarChar(5), `${p}%`).query(`
        SELECT ISNULL(MAX(TRY_CAST(SUBSTRING(ReceiptNo, 3, 18) AS INT)), 0) + 1 AS n FROM dbo.Payments WITH (UPDLOCK, HOLDLOCK) WHERE ReceiptNo LIKE @p`);
      return `${p}${String(recordset[0].n).padStart(5, '0')}`;
    };
    const remarks = clean(b.remarks, 250);
    const interest = days > 0 ? interestFor(l.Principal, rate, days) : 0;
    const ids = [];
    let interestReceipt = null;
    let principalReceipt = null;
    // interest is settled up to today on the old balance before the balance goes down
    if (days > 0) {
      interestReceipt = await nextNo('IC');
      const ins = await R().input('LoanId', sql.Int, loanId).input('Amount', sql.Decimal(14, 2), interestPaid).input('Mode', sql.NVarChar(20), mode)
        .input('Rate', sql.Decimal(5, 2), rate).input('From', sql.Date, from).input('To', sql.Date, today).input('Days', sql.Int, days)
        .input('Due', sql.Decimal(14, 2), interest).input('ReceiptNo', sql.NVarChar(20), interestReceipt)
        .input('Remarks', sql.NVarChar(250), remarks).input('By', sql.Int, req.user.id)
        .query(`INSERT INTO dbo.Payments (LoanId, Amount, PaidOn, Mode, Kind, InterestRate, FromDate, ToDate, Days, InterestDue, ReceiptNo, Remarks, CreatedBy)
                OUTPUT INSERTED.PaymentId AS id
                VALUES (@LoanId, @Amount, SYSDATETIME(), @Mode, 'Interest', @Rate, @From, @To, @Days, @Due, @ReceiptNo, @Remarks, @By)`);
      ids.push(ins.recordset[0].id);
    }
    if (principalPaid > 0) {
      principalReceipt = await nextNo('PP');
      const ins = await R().input('LoanId', sql.Int, loanId).input('Amount', sql.Decimal(14, 2), principalPaid).input('Mode', sql.NVarChar(20), mode)
        .input('ReceiptNo', sql.NVarChar(20), principalReceipt).input('Remarks', sql.NVarChar(250), remarks || 'Part payment').input('By', sql.Int, req.user.id)
        .query(`INSERT INTO dbo.Payments (LoanId, Amount, PaidOn, Mode, Kind, ReceiptNo, Remarks, CreatedBy)
                OUTPUT INSERTED.PaymentId AS id
                VALUES (@LoanId, @Amount, SYSDATETIME(), @Mode, 'Principal', @ReceiptNo, @Remarks, @By)`);
      ids.push(ins.recordset[0].id);
      await R().input('id', sql.Int, loanId).input('a', sql.Decimal(14, 2), principalPaid)
        .query('UPDATE dbo.Loans SET Principal = Principal - @a WHERE LoanId = @id');
    }
    await tx.commit();
    tx = null;
    res.status(201).json({ ids, loanNo: l.LoanNo, interestReceipt, principalReceipt, days, interest, interestPaid, principalPaid,
      total: money(interestPaid + principalPaid), balance: money(l.Principal - principalPaid) });
  } catch (e) {
    if (tx) await tx.rollback().catch(() => {});
    next(e);
  }
});

const BY_NAME = '(SELECT u.FullName FROM dbo.Users u WHERE u.UserId = p.CreatedBy) AS byName';
// Totals of the chosen payments by type and by payment mode
async function historyTotals(R) {
  const [sums, modes] = await Promise.all([
    R().query(SUMS),
    // money received by mode; a top-up is paid out, so it is not in these
    R().query(`SELECT ISNULL(p.Mode, 'Cash') AS mode, COUNT(*) AS n, SUM(p.Amount) AS amount ${WHERE} AND ISNULL(p.Kind, 'Interest') <> 'TopUp'
               GROUP BY ISNULL(p.Mode, 'Cash') ORDER BY SUM(p.Amount) DESC`),
  ]);
  const by = sumBy(sums.recordset);
  return { by, payments: sums.recordset.reduce((s, x) => s + x.n, 0), received: money(by.Interest.amount + by.Principal.amount),
    modes: modes.recordset.map((m) => ({ ...m, amount: Number(m.amount) || 0 })) };
}

// GET /api/collections/history/customers?(same as /history) -> the same payments, customer by customer and loan by loan.
// A loan and its renewals are one loan. The customer who paid last comes first; pages count customers.
r.get('/history/customers', requirePerm('collections.history'), async (req, res, next) => {
  try {
    const pool = await getPool();
    await ensureCols(pool);
    const { R, page, size } = listQuery(req.query, pool);
    const [groups, count, totals] = await Promise.all([
      R().input('skip', sql.Int, (page - 1) * size).input('size', sql.Int, size).query(`
        SELECT c.CustomerId AS id ${WHERE} GROUP BY c.CustomerId ORDER BY MAX(p.PaidOn) DESC, c.CustomerId DESC OFFSET @skip ROWS FETCH NEXT @size ROWS ONLY`),
      R().query(`SELECT COUNT(DISTINCT c.CustomerId) AS n ${WHERE}`),
      historyTotals(R),
    ]);
    const ids = groups.recordset.map((g) => Number(g.id)); // integers from the database, safe inside IN (...)
    let customers = [];
    if (ids.length) {
      const pays = (await R().query(`${FAMILY}
        SELECT c.CustomerId AS customerId, (SELECT fam.root FROM fam WHERE fam.LoanId = p.LoanId) AS root, ${RECEIPT_COLS}, ${BY_NAME}
        ${WHERE} AND c.CustomerId IN (${ids.join(',')}) ORDER BY p.PaidOn DESC, p.PaymentId DESC OPTION (MAXRECURSION 1000)`)).recordset;
      const roots = [...new Set(pays.map((p) => Number(p.root)))];
      const entries = (await pool.request().query(`${FAMILY}
        SELECT fam.root, l.LoanNo AS loanNo, l.LoanDate AS loanDate, l.Status AS status, l.Principal AS principal, ${GIVEN} AS given,
               STUFF((SELECT ', ' + i.Description FROM dbo.LoanItems i WHERE i.LoanId = l.LoanId ORDER BY i.SortOrder
                      FOR XML PATH(''), TYPE).value('.', 'NVARCHAR(MAX)'), 1, 2, '') AS articles
        FROM fam JOIN dbo.Loans l ON l.LoanId = fam.LoanId WHERE fam.root IN (${roots.join(',')}) ORDER BY l.LoanId OPTION (MAXRECURSION 1000)`)).recordset;
      const sums = (rows) => {
        const sum = (k) => money(rows.reduce((s, x) => s + (x.kind === k ? x.amount : 0), 0));
        const t = { interest: sum('Interest'), principal: sum('Principal'), topUp: sum('TopUp') };
        return { ...t, received: money(t.interest + t.principal) };
      };
      customers = ids.map((id) => {
        const mine = pays.filter((p) => p.customerId === id);
        const loans = [...new Set(mine.map((p) => p.root))].map((root) => {
          const es = entries.filter((e) => e.root === root);
          const now = es[es.length - 1]; // the entry in force: the last renewal, which carries the Loan No
          const payments = mine.filter((p) => p.root === root).map(receiptRow);
          return { id: root, loanNo: now.loanNo, status: now.status, articles: now.articles, loanDate: ymd(es[0].loanDate), given: Number(es[0].given) || 0,
            balance: now.status === 'Open' ? Number(now.principal) || 0 : 0, payments, ...sums(payments) };
        });
        return { id, customerName: mine[0].customerName, code: mine[0].code, mobile: mine[0].mobile, loans, ...sums(loans.flatMap((l) => l.payments)) };
      });
    }
    res.json({ customers, total: count.recordset[0].n, page, pageSize: size, ...totals });
  } catch (e) { next(e); }
});

// GET /api/collections/history?q=&from=&to=&kind=&mode=&page=&pageSize= -> payments, newest first, with totals by type and mode
r.get('/history', requirePerm('collections.history'), async (req, res, next) => {
  try {
    const pool = await getPool();
    await ensureCols(pool);
    const { R, page, size } = listQuery(req.query, pool);
    const [list, totals] = await Promise.all([
      R().input('skip', sql.Int, (page - 1) * size).input('size', sql.Int, size).query(`
        SELECT ${RECEIPT_COLS}, ${BY_NAME}
        ${WHERE} ORDER BY p.PaidOn DESC, p.PaymentId DESC OFFSET @skip ROWS FETCH NEXT @size ROWS ONLY`),
      historyTotals(R),
    ]);
    res.json({ ...totals, payments: list.recordset.map(receiptRow), total: totals.payments, page, pageSize: size });
  } catch (e) { next(e); }
});

export default r;
