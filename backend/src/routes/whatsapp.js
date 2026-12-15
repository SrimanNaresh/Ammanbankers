import { Router } from 'express';
import { getPool, sql } from '../db.js';
import { requireAuth, requirePerm } from '../auth.js';
import { waConnect, waLogout, waSend, waStatus } from '../whatsapp.js';
import { notifyText, sendDueNotifications } from '../notifyJob.js';

// Company Master -> WhatsApp: link the phone (QR), unlink, send a test, send today's notifications now
const r = Router();
r.use(requireAuth);
const fail = (res, e, next) => (e.status ? res.status(e.status).json({ error: e.message }) : next(e));

r.get('/status', requirePerm('config.company'), (req, res) => res.json(waStatus()));
r.post('/connect', requirePerm('config.company', 'edit'), async (req, res, next) => {
  try {
    await waConnect();
    // give WhatsApp a moment to produce the QR code (or reconnect with the saved login)
    for (let i = 0; i < 20 && waStatus().state === 'connecting'; i += 1) await new Promise((ok) => setTimeout(ok, 300));
    res.json(waStatus());
  } catch (e) { next(e); }
});
r.post('/logout', requirePerm('config.company', 'edit'), async (req, res, next) => {
  try { res.json(await waLogout()); } catch (e) { next(e); }
});

// POST /api/whatsapp/test { to } -> a test message, with the notices due today in it
r.post('/test', requirePerm('config.company', 'edit'), async (req, res, next) => {
  try {
    const pool = await getPool();
    const co = (await pool.request().query('SELECT TOP 1 CompanyName AS name FROM dbo.Company ORDER BY CompanyId')).recordset[0];
    const d = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
    let due = [];
    try {
      due = (await pool.request().input('d', sql.Date, d).query(`
        SELECT Type AS type, Title AS title, Message AS message, CONVERT(char(10), StartDate, 23) AS startDate, CONVERT(char(10), EndDate, 23) AS endDate
        FROM dbo.Notifications WHERE IsActive = 1 AND @d <= EndDate AND @d >= ISNULL(ReminderDate, StartDate) ORDER BY StartDate`)).recordset;
    } catch { /* no notifications table yet */ }
    const text = [`✅ *Test message* from ${co?.name || 'Amman Bankers'}.`,
      'WhatsApp is connected: notifications will come here every day at 11 AM.',
      ...(due.length ? ['', `Due today (${due.length}):`, ...due.map((n) => `\n${notifyText(n, co?.name)}`)] : [])].join('\n');
    res.json({ ok: true, ...(await waSend(req.body?.to, text)), due: due.length });
  } catch (e) { fail(res, e, next); }
});

// POST /api/whatsapp/send-due -> send today's notifications now (the 11 AM job does the same)
r.post('/send-due', requirePerm('config.company', 'edit'), async (req, res, next) => {
  try { res.json(await sendDueNotifications()); } catch (e) { fail(res, e, next); }
});

export default r;
