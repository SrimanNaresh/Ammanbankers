import { sql } from './db.js';

// Loan number series: one per financial year, set up in Configuration -> Loan No Settings, with its own
// start and end date (1 April - 31 March by default). A new loan uses the active series whose dates hold its loan date.
// Loan No = Prefix + [financial year + "/"] + running number (padded to Digits) + Suffix, e.g. AB/2026-27/0001/G.
// A year with no active series keeps the old numbering: the highest plain number + 1.

let ready = false;
export async function ensureLoanNoTables(pool) {
  if (ready) return;
  await pool.request().query(`
    IF OBJECT_ID('dbo.LoanNoSeries') IS NULL
    CREATE TABLE dbo.LoanNoSeries (
      SeriesId   INT IDENTITY(1,1) PRIMARY KEY,
      FinYear    NVARCHAR(7)  NOT NULL UNIQUE,     -- e.g. 2026-27
      Prefix     NVARCHAR(10) NULL,
      Suffix     NVARCHAR(10) NULL,
      StartNo    INT          NOT NULL DEFAULT 1,
      Digits     TINYINT      NOT NULL DEFAULT 0,  -- 0 = no leading zeros
      YearFormat NVARCHAR(5)  NOT NULL DEFAULT 'none', -- none | full (2026-27) | short (26-27)
      IsActive   BIT          NOT NULL DEFAULT 1,
      CreatedAt  DATETIME2    NOT NULL DEFAULT SYSUTCDATETIME()
    );
    IF COL_LENGTH('dbo.LoanNoSeries', 'StartDate') IS NULL ALTER TABLE dbo.LoanNoSeries ADD StartDate DATE NULL, EndDate DATE NULL;
    IF COL_LENGTH('dbo.Loans', 'FinYear') IS NULL ALTER TABLE dbo.Loans ADD FinYear NVARCHAR(7) NULL;
    IF COL_LENGTH('dbo.Loans', 'LoanSeq') IS NULL ALTER TABLE dbo.Loans ADD LoanSeq INT NULL;`);
  // series saved before the dates existed: 1 April - 31 March of their financial year
  await pool.request().query(`UPDATE dbo.LoanNoSeries SET StartDate = DATEFROMPARTS(CAST(LEFT(FinYear, 4) AS INT), 4, 1),
    EndDate = DATEFROMPARTS(CAST(LEFT(FinYear, 4) AS INT) + 1, 3, 31) WHERE StartDate IS NULL OR EndDate IS NULL`);
  ready = true;
}

// '2026-12-15' -> '2026-27'; '2027-02-01' -> '2026-27'
export function finYear(date) {
  const d = date ? new Date(`${String(date).slice(0, 10)}T00:00:00Z`) : new Date();
  const y = d.getUTCFullYear();
  const start = d.getUTCMonth() >= 3 ? y : y - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}

export function formatLoanNo(s, seq) {
  const fy = s.finYear || s.FinYear;
  const yf = s.yearFormat || s.YearFormat;
  const year = yf === 'full' ? `${fy}/` : yf === 'short' ? `${fy.slice(2)}/` : '';
  const digits = Number(s.digits ?? s.Digits) || 0;
  return `${s.prefix ?? s.Prefix ?? ''}${year}${String(seq).padStart(digits, '0')}${s.suffix ?? s.Suffix ?? ''}`;
}

// The next loan number for a loan date. `req()` makes a request (inside the save transaction when saving);
// `lock` takes the locks that stop two counters getting the same number.
export async function nextLoanNo(req, date, lock = false) {
  const day = /^\d{4}-\d{2}-\d{2}/.test(String(date || '')) ? String(date).slice(0, 10) : new Date().toISOString().slice(0, 10);
  const hint = lock ? 'WITH (UPDLOCK, HOLDLOCK)' : '';
  // the active series whose start - end dates hold the loan date
  const s = (await req().input('d', sql.Date, day)
    .query(`SELECT TOP 1 FinYear, Prefix, Suffix, StartNo, Digits, YearFormat FROM dbo.LoanNoSeries
            WHERE IsActive = 1 AND @d BETWEEN StartDate AND EndDate ORDER BY StartDate DESC`)).recordset[0];
  const fy = s ? s.FinYear : finYear(day);
  if (!s) {
    // BIGINT comes back from the driver as text: make it a number before adding 1
    const n = (await req().query(`SELECT MAX(TRY_CAST(LoanNo AS BIGINT)) AS n FROM dbo.Loans ${hint}`)).recordset[0].n;
    return { loanNo: String((Number(n) || 0) + 1), finYear: fy, seq: null };
  }
  const last = (await req().input('fy', sql.NVarChar(7), fy)
    .query(`SELECT MAX(LoanSeq) AS n FROM dbo.Loans ${hint} WHERE FinYear = @fy`)).recordset[0].n;
  let seq = Math.max((Number(last) || 0) + 1, Number(s.StartNo) || 1);
  // skip a number already taken (e.g. typed by hand on an edited loan)
  for (let i = 0; i < 1000; i += 1) {
    const no = formatLoanNo(s, seq);
    const hit = (await req().input('no', sql.NVarChar(20), no).query(`SELECT 1 AS x FROM dbo.Loans ${hint} WHERE LoanNo = @no`)).recordset[0];
    if (!hit) return { loanNo: no, finYear: fy, seq };
    seq += 1;
  }
  throw new Error('Could not find a free loan number');
}
