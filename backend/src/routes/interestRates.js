import { Router } from 'express';
import { getPool, sql } from '../db.js';
import { requireAuth, requirePerm, requireAnyPerm } from '../auth.js';
import { typeList } from '../articles.js';

// Configuration -> Interest Rates: the rate (% per month) for a metal type and a loan amount range.
// Interest Collection fills in the rate from here when a loan has no earlier collection.
const r = Router();
r.use(requireAuth);

const num = (v) => (v === undefined || v === null || v === '' ? null : Number(v));
const clean = (v, len) => (v == null ? null : String(v).trim().slice(0, len) || null);

let tableReady = false;
export async function ensureRateTable(pool) {
  if (tableReady) return;
  await pool.request().query(`
    IF OBJECT_ID('dbo.InterestRates') IS NULL
    CREATE TABLE dbo.InterestRates (
      RateId       INT IDENTITY(1,1) PRIMARY KEY,
      MetalType    NVARCHAR(30)  NULL,              -- NULL = all types
      MinAmount    DECIMAL(14,2) NOT NULL DEFAULT 0,
      MaxAmount    DECIMAL(14,2) NULL,              -- NULL = no upper limit
      RatePerMonth DECIMAL(5,2)  NOT NULL,
      Remarks      NVARCHAR(150) NULL,
      IsActive     BIT           NOT NULL DEFAULT 1,
      CreatedAt    DATETIME2     NOT NULL DEFAULT SYSUTCDATETIME()
    );
    -- price of the metal per gram (Rs), used for the Amount column of the loan form's articles
    IF COL_LENGTH('dbo.InterestRates', 'RatePerGram') IS NULL ALTER TABLE dbo.InterestRates ADD RatePerGram DECIMAL(12,2) NULL;`);
  tableReady = true;
}

// The active rate that fits a loan: its metal type (or "all types") and amount; a type-specific rate wins over "all types"
export const MAX_RATE = 30; // highest interest rate allowed (% per month), everywhere in the app

export async function rateFor(pool, metalType, amount) {
  await ensureRateTable(pool);
  const { recordset } = await pool.request().input('t', sql.NVarChar(30), metalType || null).input('a', sql.Decimal(14, 2), Number(amount) || 0)
    .query(`SELECT TOP 1 RatePerMonth AS rate FROM dbo.InterestRates
            WHERE IsActive = 1 AND (MetalType IS NULL OR MetalType = @t) AND @a >= MinAmount AND (MaxAmount IS NULL OR @a <= MaxAmount)
            ORDER BY CASE WHEN MetalType IS NULL THEN 1 ELSE 0 END, MinAmount DESC`);
  return recordset[0]?.rate ?? null;
}

const LIST = `SELECT RateId AS id, MetalType AS metalType, MinAmount AS minAmount, MaxAmount AS maxAmount, RatePerMonth AS rate,
                     RatePerGram AS gramRate, Remarks AS remarks, IsActive AS isActive
              FROM dbo.InterestRates ORDER BY ISNULL(MetalType, N'~'), MinAmount, RateId`;

// GET /api/interest-rates/for?type=Gold&amount=68000 -> {rate}: the configured rate for a new loan (null when none fits)
r.get('/for', requireAnyPerm([['loans.new', 'view'], ['config.interest', 'view']]), async (req, res, next) => {
  try {
    const pool = await getPool();
    const rate = await rateFor(pool, clean(req.query.type, 30), Number(req.query.amount) || 0);
    res.json({ rate: rate == null ? null : Number(rate) });
  } catch (e) { next(e); }
});

// GET /api/interest-rates/gram-rates -> {rates: {Gold: 6500, ...}, all: 6000|null}: Rs per gram by type, for the loan form.
// Active rows with a gram rate only; for a type with several amount ranges the lowest range's rate is used.
r.get('/gram-rates', requireAnyPerm([['loans.new', 'view'], ['config.interest', 'view']]), async (req, res, next) => {
  try {
    const pool = await getPool();
    await ensureRateTable(pool);
    const { recordset } = await pool.request().query(`SELECT MetalType AS metalType, RatePerGram AS gramRate FROM dbo.InterestRates
      WHERE IsActive = 1 AND RatePerGram > 0 ORDER BY MinAmount DESC, RateId DESC`);
    const rates = {};
    let all = null;
    for (const x of recordset) { if (x.metalType) rates[x.metalType] = Number(x.gramRate); else all = Number(x.gramRate); }
    res.json({ rates, all });
  } catch (e) { next(e); }
});

// GET /api/interest-rates -> all rates, plus the metal types to choose from
r.get('/', requirePerm(['config.interest', 'collections.interest']), async (req, res, next) => {
  try {
    const pool = await getPool();
    await ensureRateTable(pool);
    const [{ recordset }, types] = await Promise.all([pool.request().query(LIST), typeList.load()]);
    res.json({ rates: recordset, types });
  } catch (e) { next(e); }
});

function validate(b) {
  const metalType = clean(b.metalType, 30);
  const minAmount = num(b.minAmount) ?? 0;
  const maxAmount = num(b.maxAmount);
  const rate = num(b.rate);
  const gramRate = num(b.gramRate);
  if (!(minAmount >= 0 && minAmount < 1e12)) return { error: 'Amount from looks wrong' };
  if (maxAmount !== null && !(maxAmount > minAmount && maxAmount < 1e12)) return { error: 'Amount up to must be more than amount from' };
  if (!(rate > 0)) return { error: 'Enter the interest rate (% per month)' };
  if (rate > MAX_RATE) return { error: 'Interest rate can be at most 30%' };
  if (gramRate !== null && !(gramRate >= 0 && gramRate < 1e9)) return { error: 'Rate per gram looks wrong' };
  return { metalType, minAmount, maxAmount, rate, gramRate, remarks: clean(b.remarks, 150), isActive: b.isActive !== false };
}

// Two active rates for the same type must not cover the same amount
async function overlaps(pool, x, id) {
  if (!x.isActive) return false;
  const { recordset } = await pool.request().input('id', sql.Int, id || 0).input('t', sql.NVarChar(30), x.metalType)
    .input('min', sql.Decimal(14, 2), x.minAmount).input('max', sql.Decimal(14, 2), x.maxAmount)
    .query(`SELECT TOP 1 1 AS hit FROM dbo.InterestRates
            WHERE IsActive = 1 AND RateId <> @id AND ((MetalType IS NULL AND @t IS NULL) OR MetalType = @t)
              AND MinAmount <= ISNULL(@max, 999999999999) AND ISNULL(MaxAmount, 999999999999) >= @min`);
  return recordset.length > 0;
}

const save = (id) => async (req, res, next) => {
  try {
    const x = validate(req.body || {});
    if (x.error) return res.status(400).json({ error: x.error });
    const pool = await getPool();
    await ensureRateTable(pool);
    if (await overlaps(pool, x, id)) return res.status(400).json({ error: 'Another active rate already covers this amount range for this type' });
    const q = pool.request().input('id', sql.Int, id || 0).input('t', sql.NVarChar(30), x.metalType)
      .input('min', sql.Decimal(14, 2), x.minAmount).input('max', sql.Decimal(14, 2), x.maxAmount)
      .input('rate', sql.Decimal(5, 2), x.rate).input('gram', sql.Decimal(12, 2), x.gramRate).input('remarks', sql.NVarChar(150), x.remarks).input('active', sql.Bit, x.isActive);
    if (id) {
      const u = await q.query(`UPDATE dbo.InterestRates SET MetalType = @t, MinAmount = @min, MaxAmount = @max, RatePerMonth = @rate, RatePerGram = @gram,
                                 Remarks = @remarks, IsActive = @active WHERE RateId = @id`);
      if (!u.rowsAffected[0]) return res.status(404).json({ error: 'Rate not found' });
    } else {
      await q.query(`INSERT INTO dbo.InterestRates (MetalType, MinAmount, MaxAmount, RatePerMonth, RatePerGram, Remarks, IsActive)
                     VALUES (@t, @min, @max, @rate, @gram, @remarks, @active)`);
    }
    const { recordset } = await pool.request().query(LIST);
    res.json({ rates: recordset });
  } catch (e) { next(e); }
};
r.post('/', requirePerm('config.interest', 'add'), save(null));
r.put('/:id(\\d+)', requirePerm('config.interest', 'edit'), (req, res, next) => save(Number(req.params.id))(req, res, next));

r.delete('/:id(\\d+)', requirePerm('config.interest', 'delete'), async (req, res, next) => {
  try {
    const pool = await getPool();
    await ensureRateTable(pool);
    await pool.request().input('id', sql.Int, Number(req.params.id)).query('DELETE FROM dbo.InterestRates WHERE RateId = @id');
    const { recordset } = await pool.request().query(LIST);
    res.json({ rates: recordset });
  } catch (e) { next(e); }
});

export default r;
