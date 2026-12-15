import { Router } from 'express';
import { getPool, sql } from '../db.js';
import { requireAuth, requirePerm } from '../auth.js';

// Configuration -> Notification: notices for the staff (holiday, gold rate, loan / interest dues, offers ...)
// with a start date, an end date and a reminder date. From the reminder date (or the start date) until the end date
// the notice shows under the bell in the top bar.
const r = Router();
r.use(requireAuth);

// the types the table starts with; Configuration -> Notification can add, rename and delete them
export const TYPES = ['General', 'Loan due', 'Interest due', 'Holiday', 'Gold rate', 'Offer', 'Meeting', 'Other'];
const clean = (v, len) => (v == null ? null : String(v).trim().slice(0, len) || null);
const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) && !Number.isNaN(new Date(v).getTime());
const todayIn = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);

let ready = false;
async function ensureTable(pool) {
  if (ready) return;
  await pool.request().query(`
    IF OBJECT_ID('dbo.Notifications', 'U') IS NULL
    CREATE TABLE dbo.Notifications (
      NotificationId INT IDENTITY(1,1) PRIMARY KEY,
      Type           NVARCHAR(30)  NOT NULL,
      Title          NVARCHAR(150) NOT NULL,
      Message        NVARCHAR(1000) NULL,
      StartDate      DATE NOT NULL,
      EndDate        DATE NOT NULL,
      ReminderDate   DATE NULL,
      IsActive       BIT NOT NULL DEFAULT 1,
      CreatedBy      INT NULL,
      CreatedAt      DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME()
    );
    IF OBJECT_ID('dbo.NotificationTypes', 'U') IS NULL
    BEGIN
      CREATE TABLE dbo.NotificationTypes (
        TypeId    INT IDENTITY(1,1) PRIMARY KEY,
        Name      NVARCHAR(30) NOT NULL UNIQUE,
        SortOrder INT NOT NULL DEFAULT 0
      );
      INSERT INTO dbo.NotificationTypes (Name, SortOrder) VALUES ${TYPES.map((x, i) => `(N'${x}', ${i + 1})`).join(', ')};
    END`);
  ready = true;
}

const COLS = `NotificationId AS id, Type AS type, Title AS title, Message AS message,
  CONVERT(char(10), StartDate, 23) AS startDate, CONVERT(char(10), EndDate, 23) AS endDate,
  CONVERT(char(10), ReminderDate, 23) AS reminderDate, IsActive AS isActive`;
const typeList = async (pool) => (await pool.request().query(`SELECT t.TypeId AS id, t.Name AS name,
  (SELECT COUNT(*) FROM dbo.Notifications n WHERE n.Type = t.Name) AS used FROM dbo.NotificationTypes t ORDER BY t.SortOrder, t.TypeId`)).recordset;
async function list(pool) {
  const { recordset } = await pool.request().query(`SELECT ${COLS} FROM dbo.Notifications ORDER BY StartDate DESC, NotificationId DESC`);
  return { notifications: recordset, types: await typeList(pool), today: todayIn() };
}

// GET /api/notifications/active -> what the bell shows today (any signed-in user)
r.get('/active', async (req, res, next) => {
  try {
    const pool = await getPool();
    await ensureTable(pool);
    const { recordset } = await pool.request().input('d', sql.Date, todayIn()).query(`
      SELECT ${COLS} FROM dbo.Notifications
      WHERE IsActive = 1 AND @d <= EndDate AND @d >= CASE WHEN ReminderDate IS NOT NULL AND ReminderDate < StartDate THEN ReminderDate ELSE StartDate END
      ORDER BY StartDate, NotificationId`);
    res.json({ notifications: recordset, today: todayIn() });
  } catch (e) { next(e); }
});

// GET /api/notifications -> all of them, for the Configuration screen
r.get('/', requirePerm('config.notify'), async (req, res, next) => {
  try {
    const pool = await getPool();
    await ensureTable(pool);
    res.json(await list(pool));
  } catch (e) { next(e); }
});

function validate(b, types) {
  const type = types.includes(b.type) ? b.type : null;
  if (!type) return { error: 'Choose the type' };
  const title = clean(b.title, 150);
  if (!title) return { error: 'Enter the title' };
  if (!isDate(b.startDate) || !isDate(b.endDate)) return { error: 'Enter the start date and end date' };
  if (b.endDate < b.startDate) return { error: 'End date cannot be before the start date' };
  const reminderDate = b.reminderDate || null;
  if (reminderDate && !isDate(reminderDate)) return { error: 'Reminder date looks wrong' };
  if (reminderDate && reminderDate > b.endDate) return { error: 'Reminder date cannot be after the end date' };
  return { type, title, message: clean(b.message, 1000), startDate: b.startDate, endDate: b.endDate, reminderDate, isActive: b.isActive !== false };
}

const save = (id) => async (req, res, next) => {
  try {
    const pool = await getPool();
    await ensureTable(pool);
    const x = validate(req.body || {}, (await typeList(pool)).map((t) => t.name));
    if (x.error) return res.status(400).json({ error: x.error });
    const q = pool.request().input('id', sql.Int, id || 0).input('type', sql.NVarChar(30), x.type).input('title', sql.NVarChar(150), x.title)
      .input('msg', sql.NVarChar(1000), x.message).input('sd', sql.Date, x.startDate).input('ed', sql.Date, x.endDate)
      .input('rd', sql.Date, x.reminderDate).input('active', sql.Bit, x.isActive).input('by', sql.Int, req.user.id);
    if (id) {
      const u = await q.query(`UPDATE dbo.Notifications SET Type = @type, Title = @title, Message = @msg, StartDate = @sd, EndDate = @ed,
                                 ReminderDate = @rd, IsActive = @active WHERE NotificationId = @id`);
      if (!u.rowsAffected[0]) return res.status(404).json({ error: 'Notification not found' });
    } else {
      await q.query(`INSERT INTO dbo.Notifications (Type, Title, Message, StartDate, EndDate, ReminderDate, IsActive, CreatedBy)
                     VALUES (@type, @title, @msg, @sd, @ed, @rd, @active, @by)`);
    }
    res.json(await list(pool));
  } catch (e) { next(e); }
};
r.post('/', requirePerm('config.notify', 'add'), save(null));
r.put('/:id(\\d+)', requirePerm('config.notify', 'edit'), (req, res, next) => save(Number(req.params.id))(req, res, next));

// ----- Types: add, rename (notices of that type follow the new name) and delete (only when no notice uses it)
const saveType = (id) => async (req, res, next) => {
  try {
    const name = clean(req.body?.name, 30);
    if (!name) return res.status(400).json({ error: 'Enter the type name' });
    const pool = await getPool();
    await ensureTable(pool);
    const dup = await pool.request().input('n', sql.NVarChar(30), name).input('id', sql.Int, id || 0)
      .query('SELECT 1 AS x FROM dbo.NotificationTypes WHERE Name = @n AND TypeId <> @id');
    if (dup.recordset[0]) return res.status(400).json({ error: 'This type already exists' });
    const tx = new sql.Transaction(pool);
    await tx.begin();
    try {
      const R = () => new sql.Request(tx).input('n', sql.NVarChar(30), name).input('id', sql.Int, id || 0);
      if (id) {
        const old = (await R().query('SELECT Name FROM dbo.NotificationTypes WITH (UPDLOCK) WHERE TypeId = @id')).recordset[0];
        if (!old) { await tx.rollback(); return res.status(404).json({ error: 'Type not found' }); }
        await R().query('UPDATE dbo.NotificationTypes SET Name = @n WHERE TypeId = @id');
        await R().input('o', sql.NVarChar(30), old.Name).query('UPDATE dbo.Notifications SET Type = @n WHERE Type = @o');
      } else {
        await R().query('INSERT INTO dbo.NotificationTypes (Name, SortOrder) SELECT @n, ISNULL(MAX(SortOrder), 0) + 1 FROM dbo.NotificationTypes');
      }
      await tx.commit();
    } catch (e) { await tx.rollback().catch(() => {}); throw e; }
    res.json(await list(pool));
  } catch (e) { next(e); }
};
r.post('/types', requirePerm('config.notify', 'add'), saveType(null));

// The same by name, for the dropdown with Add / Edit / Delete in its footer: { articles: [names] }
const names = async (pool) => ({ articles: (await typeList(pool)).map((t) => t.name) });
r.get('/type-names', requirePerm('config.notify'), async (req, res, next) => {
  try { const pool = await getPool(); await ensureTable(pool); res.json(await names(pool)); } catch (e) { next(e); }
});
const byName = async (pool, name) => (await pool.request().input('n', sql.NVarChar(30), String(name || '').trim())
  .query('SELECT TypeId AS id FROM dbo.NotificationTypes WHERE Name = @n')).recordset[0]?.id;
const asNames = (fn) => async (req, res, next) => {
  const json = res.json.bind(res);
  // answer with the names only (the dropdown's shape), errors unchanged
  res.json = (b) => (b && b.types ? json({ articles: b.types.map((t) => t.name) }) : json(b));
  try { await fn(req, res, next); } catch (e) { next(e); }
};
r.post('/type-names', requirePerm('config.notify', 'add'), asNames(saveType(null)));
r.put('/type-names', requirePerm('config.notify', 'edit'), asNames(async (req, res, next) => {
  const pool = await getPool();
  await ensureTable(pool);
  const id = await byName(pool, req.body?.from);
  if (!id) return res.status(404).json({ error: 'Type not found' });
  return saveType(id)(req, res, next);
}));
r.delete('/type-names', requirePerm('config.notify', 'delete'), asNames(async (req, res, next) => {
  const pool = await getPool();
  await ensureTable(pool);
  const id = await byName(pool, req.body?.name);
  if (!id) return res.status(404).json({ error: 'Type not found' });
  req.params.id = String(id);
  return delType(req, res, next);
}));
r.put('/types/:id(\\d+)', requirePerm('config.notify', 'edit'), (req, res, next) => saveType(Number(req.params.id))(req, res, next));
const delType = async (req, res, next) => {
  try {
    const pool = await getPool();
    await ensureTable(pool);
    const t = (await pool.request().input('id', sql.Int, Number(req.params.id)).query(`SELECT Name,
      (SELECT COUNT(*) FROM dbo.Notifications n WHERE n.Type = t.Name) AS used FROM dbo.NotificationTypes t WHERE TypeId = @id`)).recordset[0];
    if (!t) return res.status(404).json({ error: 'Type not found' });
    if (t.used) return res.status(400).json({ error: 'Notifications use this type: change or delete them first' });
    await pool.request().input('id', sql.Int, Number(req.params.id)).query('DELETE FROM dbo.NotificationTypes WHERE TypeId = @id');
    res.json(await list(pool));
  } catch (e) { next(e); }
};
r.delete('/types/:id(\\d+)', requirePerm('config.notify', 'delete'), delType);

r.delete('/:id(\\d+)', requirePerm('config.notify', 'delete'), async (req, res, next) => {
  try {
    const pool = await getPool();
    await ensureTable(pool);
    await pool.request().input('id', sql.Int, Number(req.params.id)).query('DELETE FROM dbo.Notifications WHERE NotificationId = @id');
    res.json(await list(pool));
  } catch (e) { next(e); }
});

export default r;
