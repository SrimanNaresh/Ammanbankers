import { Router } from 'express';
import { getPool, sql } from '../db.js';
import { requireAuth, requirePerm } from '../auth.js';

// Configuration -> Notes: a plain list of notes, each one only a description.
// They are printed as points on the pledge receipt, above the signatures (sent with /api/company/letterhead).
const r = Router();
r.use(requireAuth);

const MAX = 1000;

let ready = false;
async function ensureTable(pool) {
  if (ready) return;
  await pool.request().query(`
    IF OBJECT_ID('dbo.Notes', 'U') IS NULL
    CREATE TABLE dbo.Notes (
      NoteId      INT IDENTITY(1,1) PRIMARY KEY,
      Description NVARCHAR(1000) NOT NULL,
      CreatedBy   INT NULL,
      CreatedAt   DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME()
    );`);
  ready = true;
}

const list = async (pool) => ({
  notes: (await pool.request().query('SELECT NoteId AS id, Description AS description FROM dbo.Notes ORDER BY NoteId')).recordset,
});

// The descriptions only, for the receipt
export async function receiptNotes(pool) {
  await ensureTable(pool);
  return (await list(pool)).notes.map((n) => n.description);
}

r.get('/', requirePerm('config.notes'), async (req, res, next) => {
  try {
    const pool = await getPool();
    await ensureTable(pool);
    res.json(await list(pool));
  } catch (e) { next(e); }
});

const save = (id) => async (req, res, next) => {
  try {
    const description = String(req.body?.description ?? '').trim();
    if (!description) return res.status(400).json({ error: 'Enter the description' });
    if (description.length > MAX) return res.status(400).json({ error: 'Description can be at most 1000 characters' });
    const pool = await getPool();
    await ensureTable(pool);
    const q = pool.request().input('d', sql.NVarChar(MAX), description);
    if (id) {
      const u = await q.input('id', sql.Int, id).query('UPDATE dbo.Notes SET Description = @d WHERE NoteId = @id');
      if (!u.rowsAffected[0]) return res.status(404).json({ error: 'Note not found' });
    } else {
      await q.input('by', sql.Int, req.user.id).query('INSERT INTO dbo.Notes (Description, CreatedBy) VALUES (@d, @by)');
    }
    res.json(await list(pool));
  } catch (e) { next(e); }
};
r.post('/', requirePerm('config.notes', 'add'), save(null));
r.put('/:id(\\d+)', requirePerm('config.notes', 'edit'), (req, res, next) => save(Number(req.params.id))(req, res, next));

r.delete('/:id(\\d+)', requirePerm('config.notes', 'delete'), async (req, res, next) => {
  try {
    const pool = await getPool();
    await ensureTable(pool);
    await pool.request().input('id', sql.Int, Number(req.params.id)).query('DELETE FROM dbo.Notes WHERE NoteId = @id');
    res.json(await list(pool));
  } catch (e) { next(e); }
});

export default r;
