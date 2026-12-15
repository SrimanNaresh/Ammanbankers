import { Router } from 'express';
import { getPool, sql } from '../db.js';
import { requireAuth, requirePerm } from '../auth.js';
import { ensureLoanNoTables, finYear, formatLoanNo, nextLoanNo } from '../loanNo.js';

// Configuration -> Loan No Settings: the loan number series of each financial year
const r = Router();
r.use(requireAuth);

const clean = (v, len) => (v == null ? null : String(v).trim().slice(0, len) || null);
const LIST = `SELECT s.SeriesId AS id, s.FinYear AS finYear, s.Prefix AS prefix, s.Suffix AS suffix, s.StartNo AS startNo,
                     s.Digits AS digits, s.YearFormat AS yearFormat, s.IsActive AS isActive,
                     CONVERT(char(10), s.StartDate, 23) AS startDate, CONVERT(char(10), s.EndDate, 23) AS endDate,
                     (SELECT COUNT(*) FROM dbo.Loans l WHERE l.FinYear = s.FinYear AND l.LoanSeq IS NOT NULL) AS used,
                     (SELECT MAX(l.LoanSeq) FROM dbo.Loans l WHERE l.FinYear = s.FinYear) AS lastSeq
              FROM dbo.LoanNoSeries s ORDER BY s.FinYear DESC`;

async function list(pool) {
  const { recordset } = await pool.request().query(LIST);
  const today = new Date().toISOString().slice(0, 10);
  const next = await nextLoanNo(() => pool.request(), today);
  return { series: recordset, currentYear: finYear(today), nextNo: next.loanNo };
}

// GET /api/loan-no -> {series, currentYear, nextNo}
r.get('/', requirePerm('config.loanno'), async (req, res, next) => {
  try {
    const pool = await getPool();
    await ensureLoanNoTables(pool);
    res.json(await list(pool));
  } catch (e) { next(e); }
});

function validate(b) {
  const fy = String(b.finYear || '').trim();
  const m = /^(\d{4})-(\d{2})$/.exec(fy);
  if (!m || (Number(m[1]) + 1) % 100 !== Number(m[2])) return { error: 'Choose the financial year' };
  const startNo = Number(b.startNo);
  if (!(Number.isInteger(startNo) && startNo >= 1 && startNo < 1e9)) return { error: 'Start number must be 1 or more' };
  const digits = Number(b.digits) || 0;
  if (!(Number.isInteger(digits) && digits >= 0 && digits <= 8)) return { error: 'Digits must be 0 to 8' };
  const yearFormat = ['none', 'full', 'short'].includes(b.yearFormat) ? b.yearFormat : 'none';
  const ymd = /^\d{4}-\d{2}-\d{2}$/;
  if (!ymd.test(b.startDate || '') || !ymd.test(b.endDate || '')) return { error: 'Enter the start date and end date' };
  if (b.endDate <= b.startDate) return { error: 'End date must be after the start date' };
  const days = (Date.parse(b.endDate) - Date.parse(b.startDate)) / 864e5;
  if (days > 731) return { error: 'Start and end dates can be at most 2 years apart' };
  const x = { finYear: fy, startDate: b.startDate, endDate: b.endDate, prefix: clean(b.prefix, 10), suffix: clean(b.suffix, 10), startNo, digits, yearFormat, isActive: b.isActive !== false };
  if (formatLoanNo(x, Math.max(startNo, 99999)).length > 20) return { error: 'Loan number would be longer than 20 characters: shorten the prefix or suffix' };
  return x;
}

const save = (id) => async (req, res, next) => {
  try {
    const x = validate(req.body || {});
    if (x.error) return res.status(400).json({ error: x.error });
    const pool = await getPool();
    await ensureLoanNoTables(pool);
    const dup = await pool.request().input('fy', sql.NVarChar(7), x.finYear).input('id', sql.Int, id || 0)
      .query('SELECT 1 AS x FROM dbo.LoanNoSeries WHERE FinYear = @fy AND SeriesId <> @id');
    if (dup.recordset[0]) return res.status(400).json({ error: `Financial year ${x.finYear} already has a loan number series: edit that one` });
    // two active series must not cover the same day, else a loan date would match both
    if (x.isActive) {
      const clash = (await pool.request().input('id', sql.Int, id || 0).input('a', sql.Date, x.startDate).input('b', sql.Date, x.endDate)
        .query(`SELECT TOP 1 FinYear AS fy FROM dbo.LoanNoSeries WHERE IsActive = 1 AND SeriesId <> @id AND StartDate <= @b AND EndDate >= @a`)).recordset[0];
      if (clash) return res.status(400).json({ error: `These dates overlap the dates of ${clash.fy}` });
    }
    const q = pool.request().input('id', sql.Int, id || 0).input('fy', sql.NVarChar(7), x.finYear)
      .input('prefix', sql.NVarChar(10), x.prefix).input('suffix', sql.NVarChar(10), x.suffix)
      .input('start', sql.Int, x.startNo).input('digits', sql.TinyInt, x.digits)
      .input('yf', sql.NVarChar(5), x.yearFormat).input('active', sql.Bit, x.isActive)
      .input('sd', sql.Date, x.startDate).input('ed', sql.Date, x.endDate);
    if (id) {
      const u = await q.query(`UPDATE dbo.LoanNoSeries SET FinYear = @fy, Prefix = @prefix, Suffix = @suffix, StartNo = @start,
                                 Digits = @digits, YearFormat = @yf, IsActive = @active, StartDate = @sd, EndDate = @ed WHERE SeriesId = @id`);
      if (!u.rowsAffected[0]) return res.status(404).json({ error: 'Series not found' });
    } else {
      await q.query(`INSERT INTO dbo.LoanNoSeries (FinYear, Prefix, Suffix, StartNo, Digits, YearFormat, IsActive, StartDate, EndDate)
                     VALUES (@fy, @prefix, @suffix, @start, @digits, @yf, @active, @sd, @ed)`);
    }
    res.json(await list(pool));
  } catch (e) { next(e); }
};
r.post('/', requirePerm('config.loanno', 'add'), save(null));
r.put('/:id(\\d+)', requirePerm('config.loanno', 'edit'), (req, res, next) => save(Number(req.params.id))(req, res, next));

// A series that numbered loans is kept (its numbers are on receipts): make it inactive instead
r.delete('/:id(\\d+)', requirePerm('config.loanno', 'delete'), async (req, res, next) => {
  try {
    const pool = await getPool();
    await ensureLoanNoTables(pool);
    const id = Number(req.params.id);
    const used = await pool.request().input('id', sql.Int, id).query(`SELECT COUNT(*) AS n FROM dbo.Loans l
      JOIN dbo.LoanNoSeries s ON s.FinYear = l.FinYear WHERE s.SeriesId = @id AND l.LoanSeq IS NOT NULL`);
    if (used.recordset[0].n > 0) return res.status(400).json({ error: 'Loans were numbered with this series: make it inactive instead of deleting it' });
    await pool.request().input('id', sql.Int, id).query('DELETE FROM dbo.LoanNoSeries WHERE SeriesId = @id');
    res.json(await list(pool));
  } catch (e) { next(e); }
});

export default r;
