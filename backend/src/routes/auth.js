import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { getPool, sql } from '../db.js';
import { signToken, requireAuth, loadPermissions } from '../auth.js';

const r = Router();

r.post('/login', async (req, res, next) => {
  try {
    const { username, password } = req.body || {};
    if (!username || !password) return res.status(400).json({ error: 'Username and password are required' });
    const pool = await getPool();
    const { recordset } = await pool.request()
      .input('u', sql.NVarChar(50), String(username).trim())
      .query('SELECT UserId, Username, PasswordHash, FullName, Role, IsActive FROM dbo.Users WHERE Username = @u');
    const user = recordset[0];
    if (!user || !user.IsActive || !(await bcrypt.compare(String(password), user.PasswordHash))) {
      return res.status(401).json({ error: 'Invalid username or password' });
    }
    await pool.request().input('id', sql.Int, user.UserId)
      .query('UPDATE dbo.Users SET LastLoginAt = SYSUTCDATETIME() WHERE UserId = @id');
    res.json({
      token: signToken(user),
      user: { id: user.UserId, username: user.Username, name: user.FullName, role: user.Role },
      permissions: await loadPermissions(user.UserId, user.Role),
    });
  } catch (e) { next(e); }
});

r.get('/me', requireAuth, async (req, res, next) => {
  try {
    const pool = await getPool();
    const { recordset } = await pool.request().input('id', sql.Int, req.user.id)
      .query('SELECT UserId, Username, FullName, Role, IsActive FROM dbo.Users WHERE UserId = @id');
    const u = recordset[0];
    if (!u || !u.IsActive) return res.status(401).json({ error: 'Account disabled, please sign in again' });
    res.json({
      user: { id: u.UserId, username: u.Username, name: u.FullName, role: u.Role },
      permissions: await loadPermissions(u.UserId, u.Role),
    });
  } catch (e) { next(e); }
});

r.post('/change-password', requireAuth, async (req, res, next) => {
  try {
    const { currentPassword, newPassword } = req.body || {};
    if (!newPassword || String(newPassword).length < 6) return res.status(400).json({ error: 'New password must be at least 6 characters' });
    const pool = await getPool();
    const { recordset } = await pool.request().input('id', sql.Int, req.user.id)
      .query('SELECT PasswordHash FROM dbo.Users WHERE UserId = @id');
    if (!recordset[0] || !(await bcrypt.compare(String(currentPassword || ''), recordset[0].PasswordHash))) {
      return res.status(400).json({ error: 'Current password is wrong' });
    }
    await pool.request().input('id', sql.Int, req.user.id).input('h', sql.NVarChar(100), await bcrypt.hash(String(newPassword), 10))
      .query('UPDATE dbo.Users SET PasswordHash = @h WHERE UserId = @id');
    res.json({ ok: true });
  } catch (e) { next(e); }
});

export default r;
