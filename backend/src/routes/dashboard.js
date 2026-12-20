import { Router } from 'express';
import { getPool } from '../db.js';
import { requireAuth, requirePerm } from '../auth.js';
import { payCols, GIVEN } from './collections.js';

const r = Router();

r.get('/summary', requireAuth, requirePerm('dashboard'), async (req, res, next) => {
  try {
    const pool = await getPool();
    await payCols(pool);
    const [stats, monthly, recent] = await Promise.all([
      pool.request().query(`
        SELECT
          (SELECT COUNT(*) FROM dbo.Customers WHERE IsActive = 1)                         AS customers,
          (SELECT COUNT(*) FROM dbo.Loans WHERE Status = 'Open')                          AS openLoans,
          (SELECT ISNULL(SUM(Principal),0) FROM dbo.Loans WHERE Status = 'Open')          AS outstanding,
          (SELECT ISNULL(SUM(Amount),0) FROM dbo.Payments
             WHERE CAST(PaidOn AS date) = CAST(GETDATE() AS date))                        AS todayCollection,
          (SELECT COUNT(*) FROM dbo.Loans WHERE Status = 'Open' AND DueDate < CAST(GETDATE() AS date)) AS overdue,
          (SELECT COUNT(*) FROM dbo.Users WHERE IsActive = 1)                              AS users,
          (SELECT ISNULL(SUM(Amount),0) FROM dbo.Payments
             WHERE PaidOn >= DATEFROMPARTS(YEAR(GETDATE()), MONTH(GETDATE()), 1))         AS monthCollection,
          (SELECT COUNT(*) FROM dbo.Loans WHERE LoanDate = CAST(GETDATE() AS date))       AS loansToday,
          (SELECT ISNULL(SUM(g.given),0) FROM (SELECT ${GIVEN} AS given FROM dbo.Loans l WHERE l.LoanDate = CAST(GETDATE() AS date)) g) AS disbursedToday,
          (SELECT COUNT(*) FROM dbo.Payments WHERE CAST(PaidOn AS date) = CAST(GETDATE() AS date)) AS paymentsToday,
          (SELECT COUNT(*) FROM dbo.Loans WHERE Status = 'Open' AND DueDate = CAST(GETDATE() AS date)) AS dueToday,
          (SELECT COUNT(*) FROM dbo.Loans WHERE Status = 'Closed'
             AND EXISTS (SELECT 1 FROM dbo.Payments p WHERE p.LoanId = dbo.Loans.LoanId
                         AND CAST(p.PaidOn AS date) = CAST(GETDATE() AS date)))           AS closedToday`),
      pool.request().query(`
        SELECT FORMAT(m.d, 'MMM yy') AS label,
               ISNULL((SELECT SUM(g.given) FROM (SELECT ${GIVEN} AS given FROM dbo.Loans l
                        WHERE l.LoanDate >= m.d AND l.LoanDate < DATEADD(month,1,m.d)) g),0) AS disbursed,
               ISNULL((SELECT SUM(Amount) FROM dbo.Payments p
                        WHERE p.PaidOn >= m.d AND p.PaidOn < DATEADD(month,1,m.d)),0) AS collected
        FROM (SELECT DATEADD(month, -n, DATEFROMPARTS(YEAR(GETDATE()), MONTH(GETDATE()), 1)) AS d
              FROM (VALUES (5),(4),(3),(2),(1),(0)) v(n)) m
        ORDER BY m.d`),
      pool.request().query(`
        SELECT TOP 10 l.LoanNo, c.CustomerName, l.Principal, l.LoanDate, l.DueDate, l.Status
        FROM dbo.Loans l JOIN dbo.Customers c ON c.CustomerId = l.CustomerId
        ORDER BY l.LoanDate DESC, l.LoanId DESC`),
    ]);
    res.json({ stats: stats.recordset[0], monthly: monthly.recordset, recent: recent.recordset });
  } catch (e) { next(e); }
});

export default r;
