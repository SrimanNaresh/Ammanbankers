import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { getPool, sql } from '../db.js';
import { requireAuth, requirePerm } from '../auth.js';

const r = Router();
r.use(requireAuth);

const ROLES = ['Admin', 'Manager', 'Staff'];
const USERNAME = /^[A-Za-z0-9._-]{3,50}$/;

function validate(b, isNew) {
  if (isNew && !USERNAME.test(b.username || '')) return 'Username: 3-50 letters, numbers, dot, dash or underscore';
  if (!b.fullName || !String(b.fullName).trim()) return 'Full name is required';
  if (!ROLES.includes(b.role)) return 'Choose a valid role';
  if ((isNew || b.password) && String(b.password || '').length < 6) return 'Password must be at least 6 characters';
  return null;
}

async function activeAdmins(pool, exceptId) {
  const { recordset } = await pool.request().input('id', sql.Int, exceptId)
    .query("SELECT COUNT(*) AS n FROM dbo.Users WHERE Role = 'Admin' AND IsActive = 1 AND UserId <> @id");
  return recordset[0].n;
}

r.get('/', requirePerm('config.users'), async (req, res, next) => {
  try {
    const pool = await getPool();
    const { recordset } = await pool.request().query(`
      SELECT UserId AS id, Username AS username, FullName AS fullName, Role AS role, IsActive AS isActive,
             LastLoginAt AS lastLoginAt, CreatedAt AS createdAt
      FROM dbo.Users ORDER BY Username`);
    res.json({ users: recordset, roles: ROLES });
  } catch (e) { next(e); }
});

r.post('/', requirePerm('config.users', 'add'), async (req, res, next) => {
  try {
    const b = req.body || {};
    const err = validate(b, true);
    if (err) return res.status(400).json({ error: err });
    const pool = await getPool();
    const dup = await pool.request().input('u', sql.NVarChar(50), b.username)
      .query('SELECT 1 FROM dbo.Users WHERE Username = @u');
    if (dup.recordset.length) return res.status(409).json({ error: 'That username is already taken' });
    const { recordset } = await pool.request()
      .input('u', sql.NVarChar(50), b.username)
      .input('h', sql.NVarChar(100), await bcrypt.hash(String(b.password), 10))
      .input('n', sql.NVarChar(100), String(b.fullName).trim())
      .input('r', sql.NVarChar(20), b.role)
      .input('a', sql.Bit, b.isActive !== false)
      .query(`INSERT INTO dbo.Users (Username, PasswordHash, FullName, Role, IsActive)
              OUTPUT INSERTED.UserId AS id VALUES (@u, @h, @n, @r, @a)`);
    res.status(201).json({ id: recordset[0].id });
  } catch (e) { next(e); }
});

r.put('/:id', requirePerm('config.users', 'edit'), async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const b = req.body || {};
    const err = validate(b, false);
    if (err) return res.status(400).json({ error: err });
    const pool = await getPool();
    const cur = (await pool.request().input('id', sql.Int, id).query('SELECT Role, IsActive FROM dbo.Users WHERE UserId = @id')).recordset[0];
    if (!cur) return res.status(404).json({ error: 'User not found' });
    const active = b.isActive !== false;
    if (id === req.user.id && (!active || b.role !== cur.Role)) {
      return res.status(400).json({ error: 'You cannot change your own role or deactivate yourself' });
    }
    if (cur.Role === 'Admin' && cur.IsActive && (b.role !== 'Admin' || !active) && (await activeAdmins(pool, id)) === 0) {
      return res.status(400).json({ error: 'At least one active Admin must remain' });
    }
    const q = pool.request().input('id', sql.Int, id)
      .input('n', sql.NVarChar(100), String(b.fullName).trim())
      .input('r', sql.NVarChar(20), b.role)
      .input('a', sql.Bit, active);
    let set = 'FullName = @n, Role = @r, IsActive = @a';
    if (b.password) { q.input('h', sql.NVarChar(100), await bcrypt.hash(String(b.password), 10)); set += ', PasswordHash = @h'; }
    await q.query(`UPDATE dbo.Users SET ${set} WHERE UserId = @id`);
    res.json({ ok: true });
  } catch (e) { next(e); }
});

export default r;
