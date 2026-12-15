import { getPool, sql } from './db.js';
import { waSend, waStatus } from './whatsapp.js';

// Every morning at 11 AM (India time) each notification whose reminder date (or start date, if it has none)
// has come and whose end date has not passed is sent on WhatsApp to the number in Company Master.
// Each notice goes once a day: dbo.NotificationLog keeps what was sent, so a restart (or a second server)
// does not send it twice.
const HOUR = 11;
const nowIn = () => new Date(Date.now() + 5.5 * 3600e3); // India time, read with getUTC*
const dmy = (d) => (d ? String(d).slice(0, 10).split('-').reverse().join('-') : '');

let ready = false;
async function ensureLog(pool) {
  if (ready) return;
  await pool.request().query(`
    IF OBJECT_ID('dbo.NotificationLog', 'U') IS NULL
    CREATE TABLE dbo.NotificationLog (
      LogId          INT IDENTITY(1,1) PRIMARY KEY,
      NotificationId INT NOT NULL,
      SentOn         DATE NOT NULL,
      SentTo         NVARCHAR(20) NULL,
      Status         NVARCHAR(20) NOT NULL,
      Error          NVARCHAR(300) NULL,
      CreatedAt      DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
      CONSTRAINT UQ_NotificationLog UNIQUE (NotificationId, SentOn)
    );`);
  ready = true;
}

export const notifyText = (n, company) => [
  `🔔 *${company || 'Amman Bankers'}* – ${n.type}`,
  `*${n.title}*`,
  n.message || null,
  `${n.startDate === n.endDate ? dmy(n.startDate) : `${dmy(n.startDate)} → ${dmy(n.endDate)}`}`,
].filter(Boolean).join('\n');

// Sends today's due notifications that were not sent yet. Returns what it did.
export async function sendDueNotifications({ day } = {}) {
  const pool = await getPool();
  await ensureLog(pool);
  if (waStatus().state !== 'connected') return { skipped: 'WhatsApp is not connected' };
  const co = (await pool.request().query('SELECT TOP 1 CompanyName AS name, WhatsAppNo AS no FROM dbo.Company ORDER BY CompanyId')).recordset[0];
  if (!co?.no) return { skipped: 'No WhatsApp number in Company Master' };
  const d = day || nowIn().toISOString().slice(0, 10);
  const due = (await pool.request().input('d', sql.Date, d).query(`
    SELECT n.NotificationId AS id, n.Type AS type, n.Title AS title, n.Message AS message,
           CONVERT(char(10), n.StartDate, 23) AS startDate, CONVERT(char(10), n.EndDate, 23) AS endDate
    FROM dbo.Notifications n
    WHERE n.IsActive = 1 AND @d <= n.EndDate AND @d >= ISNULL(n.ReminderDate, n.StartDate)
      AND NOT EXISTS (SELECT 1 FROM dbo.NotificationLog g WHERE g.NotificationId = n.NotificationId AND g.SentOn = @d)
    ORDER BY n.StartDate, n.NotificationId`)).recordset;
  const done = [];
  for (const n of due) {
    // claim it first: only one server sends it
    try {
      await pool.request().input('id', sql.Int, n.id).input('d', sql.Date, d).input('to', sql.NVarChar(20), co.no)
        .query(`INSERT INTO dbo.NotificationLog (NotificationId, SentOn, SentTo, Status) VALUES (@id, @d, @to, 'Sending')`);
    } catch { continue; }
    let st = 'Sent';
    let err = null;
    try { await waSend(co.no, notifyText(n, co.name)); } catch (e) { st = 'Failed'; err = String(e.message).slice(0, 300); }
    await pool.request().input('id', sql.Int, n.id).input('d', sql.Date, d).input('st', sql.NVarChar(20), st).input('err', sql.NVarChar(300), err)
      .query('UPDATE dbo.NotificationLog SET Status = @st, Error = @err WHERE NotificationId = @id AND SentOn = @d');
    done.push({ id: n.id, title: n.title, status: st, error: err });
  }
  return { day: d, to: co.no, sent: done };
}

// Checks every minute; from 11 AM it sends whatever is still due today (so a late start or reconnect still sends)
export function startNotifyJob() {
  const tick = async () => {
    if (nowIn().getUTCHours() < HOUR) return;
    try {
      const r = await sendDueNotifications();
      if (r.sent?.length) console.log('Notifications sent on WhatsApp', JSON.stringify(r));
    } catch (e) { console.error('Notification job failed', e.message); }
  };
  setInterval(tick, 60 * 1000);
  setTimeout(tick, 15 * 1000);
}
