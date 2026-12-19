import { Router } from 'express';
import { getPool, sql } from '../db.js';
import { requireAuth, requirePerm } from '../auth.js';
import { rateFor, MAX_RATE } from './interestRates.js';
import { payCols, interestFor } from './collections.js';
import { ensureLoanNoTables } from '../loanNo.js';
import { loadLoanPhotos, saveLoanPhotos } from '../loanPhotos.js';

// Loans -> Loan Renewal: the interest due on an open loan is collected, the loan is closed as "Renewed",
// and a new loan is opened for the same customer and articles, with the renewal date as its loan date.
// The renewed loan keeps the Loan No (AB-0102), so a renewal never uses up a number of the new loan series;
// the old, closed entry is kept as AB-0102/R1, the next time AB-0102/R2 and so on.
// The new loan amount can be higher (top-up given to the customer) or lower (part of the principal paid back).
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

// Links between a renewed loan and the loan that replaced it (also in database/schema.sql)
let ready = false;
async function ensureCols(pool) {
  if (ready) return;
  await payCols(pool);
  await ensureLoanNoTables(pool);
  await pool.request().query(`
    IF COL_LENGTH('dbo.Loans', 'RenewedFromId') IS NULL ALTER TABLE dbo.Loans ADD RenewedFromId INT NULL;
    IF COL_LENGTH('dbo.Loans', 'RenewedToId') IS NULL ALTER TABLE dbo.Loans ADD RenewedToId INT NULL;
    IF COL_LENGTH('dbo.Loans', 'ClosedOn') IS NULL ALTER TABLE dbo.Loans ADD ClosedOn DATE NULL;`);
  ready = true;
}

// GET /api/renewals/loans?q= -> open loans to renew (loan no, customer name / code, mobile)
r.get('/loans', requirePerm('loans.renewal'), async (req, res, next) => {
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

// GET /api/renewals/loans/:id -> the loan to renew: amounts, where interest is paid up to, and the rates to suggest
r.get('/loans/:id(\\d+)', requirePerm('loans.renewal'), async (req, res, next) => {
  try {
    const pool = await getPool();
    await ensureCols(pool);
    const id = Number(req.params.id);
    const { recordset } = await pool.request().input('id', sql.Int, id).query(`
      SELECT l.LoanId AS id, l.LoanNo AS loanNo, l.LoanDate AS loanDate, l.DueDate AS dueDate, l.Status AS status,
             l.Principal AS principal, l.InterestRate AS interestRate, l.GrossWeight AS grossWeight, l.ItemCount AS itemCount,
             l.ApproxValue AS approxValue, l.RedeemMonths AS redeemMonths,
             c.CustomerId AS customerId, c.CustomerName AS customerName, c.CustomerCode AS code, c.Mobile AS mobile,
             c.RelationType AS relationType, c.RelationName AS relationName, c.City AS city,
             CASE WHEN LEN(c.Photo) > 0 THEN 1 ELSE 0 END AS hasPhoto,
             ${PAID_TO} AS paidTo, ${LAST_RATE} AS lastRate,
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

// The number the old entry gets when its loan is renewed: Loan No + "/R" + 1, 2, 3 ... (one more than the last one used)
async function oldEntryNo(R, loanNo) {
  const p = `${loanNo}/R`;
  const { recordset } = await R().input('p', sql.NVarChar(30), p)
    .query('SELECT LoanNo AS no FROM dbo.Loans WITH (UPDLOCK, HOLDLOCK) WHERE LEFT(LoanNo, LEN(@p)) = @p');
  const used = recordset.map((x) => x.no.slice(p.length)).filter((x) => /^\d+$/.test(x)).map(Number);
  return `${p}${Math.max(0, ...used) + 1}`;
}

// POST /api/renewals { loanId, renewDate, rate, interestPaid, mode, newPrincipal, newRate, redeemMonths, dueDate, remarks }
r.post('/', requirePerm('loans.renewal', 'add'), async (req, res, next) => {
  const b = req.body || {};
  const loanId = num(b.loanId);
  const rate = num(b.rate) ?? 0;
  const interestPaid = num(b.interestPaid) ?? 0;
  const newPrincipal = num(b.newPrincipal);
  const newRate = num(b.newRate) ?? 0;
  const redeemMonths = num(b.redeemMonths);
  const mode = MODES.includes(b.mode) ? b.mode : 'Cash';
  // latest allowed renewal date: tomorrow in UTC, so India's date is fine even between 12 am and 5:30 am
  const latest = new Date(Date.now() + 864e5).toISOString().slice(0, 10);
  if (!(loanId > 0)) return res.status(400).json({ error: 'Choose the loan' });
  if (!isDate(b.renewDate)) return res.status(400).json({ error: 'Enter the renewal date' });
  if (!(rate >= 0 && rate <= MAX_RATE) || !(newRate >= 0 && newRate <= MAX_RATE)) return res.status(400).json({ error: 'Interest rate can be at most 30%' });
  if (!(interestPaid >= 0 && interestPaid < 1e12)) return res.status(400).json({ error: 'Interest received looks wrong' });
  if (!(newPrincipal > 0 && newPrincipal < 1e12)) return res.status(400).json({ error: 'Enter the new loan amount' });
  if (b.dueDate && (!isDate(b.dueDate) || b.dueDate < b.renewDate)) return res.status(400).json({ error: 'Redemption date must be on or after the renewal date' });
  if (redeemMonths != null && !(Number.isInteger(redeemMonths) && redeemMonths > 0 && redeemMonths <= 60)) return res.status(400).json({ error: 'Redemption period looks wrong' });

  const pool = await getPool();
  let tx;
  try {
    await ensureCols(pool);
    tx = new sql.Transaction(pool);
    await tx.begin();
    const R = () => new sql.Request(tx);
    // lock the old loan so it cannot be renewed or collected on twice at the same moment
    const old = (await R().input('id', sql.Int, loanId).query(`
      SELECT l.*, ${PAID_TO} AS paidTo FROM dbo.Loans l WITH (UPDLOCK, HOLDLOCK) WHERE l.LoanId = @id`)).recordset[0];
    const fail = async (code, error) => { await tx.rollback(); tx = null; return res.status(code).json({ error }); };
    if (!old) return fail(404, 'Loan not found');
    if (old.Status !== 'Open') return fail(400, 'Only open loans can be renewed');
    if (b.renewDate < ymd(old.LoanDate)) return fail(400, 'Renewal date cannot be before the loan date');
    if (b.renewDate > latest) return fail(400, 'Renewal date cannot be in the future');

    const loanNo = old.LoanNo;
    const oldNo = await oldEntryNo(R, loanNo);
    if (oldNo.length > 20) return fail(400, 'This loan number is too long to renew (20 characters at most with /R1)'); // Loans.LoanNo is NVARCHAR(20)

    // 1. interest due on the old loan, from where it was last paid up to (or the loan date) up to the renewal date
    const from = ymd(old.paidTo) || ymd(old.LoanDate);
    const days = Math.max(0, dayDiff(from, b.renewDate));
    const interest = days > 0 && rate > 0 ? interestFor(old.Principal, rate, days) : 0;
    if (days > 0 && !(rate > 0)) return fail(400, 'Enter the interest rate (% per month)');
    let receiptNo = null;
    if (days > 0) {
      const rn = await R().query(`SELECT ISNULL(MAX(TRY_CAST(SUBSTRING(ReceiptNo, 3, 18) AS INT)), 0) + 1 AS n
                                  FROM dbo.Payments WITH (UPDLOCK, HOLDLOCK) WHERE ReceiptNo LIKE 'IC%'`);
      receiptNo = `IC${String(rn.recordset[0].n).padStart(5, '0')}`;
      await R().input('LoanId', sql.Int, loanId).input('Amount', sql.Decimal(14, 2), interestPaid).input('Mode', sql.NVarChar(20), mode)
        .input('Rate', sql.Decimal(5, 2), rate).input('From', sql.Date, from).input('To', sql.Date, b.renewDate).input('Days', sql.Int, days)
        .input('Due', sql.Decimal(14, 2), interest).input('ReceiptNo', sql.NVarChar(20), receiptNo)
        .input('Remarks', sql.NVarChar(250), 'Renewal').input('By', sql.Int, req.user.id)
        .query(`INSERT INTO dbo.Payments (LoanId, Amount, PaidOn, Mode, Kind, InterestRate, FromDate, ToDate, Days, InterestDue, ReceiptNo, Remarks, CreatedBy)
                VALUES (@LoanId, @Amount, SYSDATETIME(), @Mode, 'Interest', @Rate, @From, @To, @Days, @Due, @ReceiptNo, @Remarks, @By)`);
    }

    // 2. the new loan: same Loan No, customer, weights and article count; new date, amount, rate and redemption date.
    // Loan No is unique, so the old entry gives it up first.
    await R().input('id', sql.Int, loanId).input('no', sql.NVarChar(20), oldNo).query('UPDATE dbo.Loans SET LoanNo = @no WHERE LoanId = @id');
    const ins = await R()
      .input('LoanNo', sql.NVarChar(20), loanNo).input('CustomerId', sql.Int, old.CustomerId)
      .input('Principal', sql.Decimal(14, 2), newPrincipal).input('InterestRate', sql.Decimal(5, 2), newRate)
      .input('LoanDate', sql.Date, b.renewDate).input('DueDate', sql.Date, b.dueDate || null)
      .input('Remarks', sql.NVarChar(250), clean(b.remarks, 250) ?? `Renewal of loan ${oldNo}`)
      .input('GrossWeight', sql.Decimal(10, 3), old.GrossWeight).input('ItemCount', sql.Int, old.ItemCount)
      .input('ApproxValue', sql.Decimal(14, 2), old.ApproxValue).input('RedeemMonths', sql.Int, redeemMonths)
      .input('CreatedBy', sql.Int, req.user.id).input('From', sql.Int, loanId)
      .input('fy', sql.NVarChar(7), old.FinYear).input('seq', sql.Int, old.LoanSeq)
      .query(`INSERT INTO dbo.Loans (LoanNo, CustomerId, Principal, InterestRate, LoanDate, DueDate, Status, Remarks,
                GrossWeight, ItemCount, ApproxValue, RedeemMonths, CreatedBy, RenewedFromId, FinYear, LoanSeq)
              OUTPUT INSERTED.LoanId AS id
              VALUES (@LoanNo, @CustomerId, @Principal, @InterestRate, @LoanDate, @DueDate, 'Open', @Remarks,
                @GrossWeight, @ItemCount, @ApproxValue, @RedeemMonths, @CreatedBy, @From, @fy, @seq)`);
    const newId = ins.recordset[0].id;
    // weight columns added later (gross / stone of the whole loan): copy them when the table has them
    await R().input('n', sql.Int, newId).input('o', sql.Int, loanId).query(`
      DECLARE @set NVARCHAR(MAX) = N'';
      IF COL_LENGTH('dbo.Loans', 'StoneWt') IS NOT NULL SET @set += N', n.StoneWt = o.StoneWt';
      IF COL_LENGTH('dbo.Loans', 'TotalGrossWt') IS NOT NULL SET @set += N', n.TotalGrossWt = o.TotalGrossWt';
      IF LEN(@set) > 0 BEGIN
        DECLARE @q NVARCHAR(MAX) = N'UPDATE n SET ' + STUFF(@set, 1, 2, N'') + N' FROM dbo.Loans n JOIN dbo.Loans o ON o.LoanId = @o WHERE n.LoanId = @n';
        EXEC sp_executesql @q, N'@n INT, @o INT', @n = @n, @o = @o;
      END`);
    // the articles (with their photos) are copied as they are, every column but the key and the loan
    await R().input('n', sql.Int, newId).input('o', sql.Int, loanId).query(`
      DECLARE @cols NVARCHAR(MAX) = STUFF((SELECT N', ' + QUOTENAME(c.name) FROM sys.columns c
        WHERE c.object_id = OBJECT_ID('dbo.LoanItems') AND c.is_identity = 0 AND c.is_computed = 0 AND c.name <> 'LoanId'
        ORDER BY c.column_id FOR XML PATH(''), TYPE).value('.', 'NVARCHAR(MAX)'), 1, 2, N'');
      DECLARE @q NVARCHAR(MAX) = N'INSERT INTO dbo.LoanItems (LoanId, ' + @cols + N') SELECT @n, ' + @cols + N' FROM dbo.LoanItems WHERE LoanId = @o';
      EXEC sp_executesql @q, N'@n INT, @o INT', @n = @n, @o = @o;`);

    // 3. the money: part of the principal paid back, or a top-up given to the customer
    const diff = Math.round((newPrincipal - Number(old.Principal)) * 100) / 100;
    if (diff !== 0) {
      await R().input('LoanId', sql.Int, loanId).input('Amount', sql.Decimal(14, 2), Math.abs(diff)).input('Mode', sql.NVarChar(20), mode)
        .input('Kind', sql.NVarChar(20), diff < 0 ? 'Principal' : 'TopUp')
        .input('Remarks', sql.NVarChar(250), `Renewal of loan ${loanNo}`).input('By', sql.Int, req.user.id)
        .query(`INSERT INTO dbo.Payments (LoanId, Amount, PaidOn, Mode, Kind, Remarks, CreatedBy)
                VALUES (@LoanId, @Amount, SYSDATETIME(), @Mode, @Kind, @Remarks, @By)`);
    }

    // 4. the old loan is closed as Renewed and points to the new one
    await R().input('id', sql.Int, loanId).input('to', sql.Int, newId).input('d', sql.Date, b.renewDate)
      .query(`UPDATE dbo.Loans SET Status = 'Renewed', RenewedToId = @to, ClosedOn = @d WHERE LoanId = @id`);
    await tx.commit();
    tx = null;

    // older loans keep article photos as files: copy them to the new loan too
    let warning;
    try {
      const files = await loadLoanPhotos(loanId);
      const list = Object.entries(files).map(([n, data]) => ({ n: Number(n), data }));
      if (list.length) await saveLoanPhotos(newId, list);
    } catch (e) {
      console.error('Copying article photos to the renewed loan failed', e);
      warning = 'Loan renewed, but the article photos could not be copied';
    }
    res.status(201).json({
      loanNo, oldLoanNo: oldNo, newLoanId: newId, newLoanNo: loanNo, receiptNo, fromDate: from, toDate: b.renewDate, days,
      interest, interestPaid, principalPaid: diff < 0 ? -diff : 0, topUp: diff > 0 ? diff : 0, warning,
    });
  } catch (e) {
    if (tx) await tx.rollback().catch(() => {});
    next(e);
  }
});

export default r;
