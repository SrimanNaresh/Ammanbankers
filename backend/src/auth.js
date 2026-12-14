import jwt from 'jsonwebtoken';
import { getPool, sql } from './db.js';

export function signToken(user) {
  return jwt.sign(
    { id: user.UserId, username: user.Username, role: user.Role, name: user.FullName },
    process.env.JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRES_IN || '12h' }
  );
}

export function requireAuth(req, res, next) {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'Not signed in' });
  try {
    req.user = jwt.verify(token, process.env.JWT_SECRET);
    next();
  } catch {
    res.status(401).json({ error: 'Session expired, please sign in again' });
  }
}

// { 'config.users': { view, add, edit, delete }, ... }  - Admin role gets everything ('*')
export async function loadPermissions(userId, role) {
  if (role === 'Admin') return '*';
  const pool = await getPool();
  const { recordset } = await pool.request().input('id', sql.Int, userId)
    .query('SELECT MenuKey, CanView, CanAdd, CanEdit, CanDelete FROM dbo.UserMenuAccess WHERE UserId = @id');
  return Object.fromEntries(recordset.map((r) => [r.MenuKey,
    { view: r.CanView, add: r.CanAdd, edit: r.CanEdit, delete: r.CanDelete }]));
}

// Checks the user's current rights in the database (not the token), so changes apply at once.
// key may be an array: any one of them is enough.
export function requirePerm(key, action = 'view') {
  const keys = Array.isArray(key) ? key : [key];
  return async (req, res, next) => {
    try {
      const pool = await getPool();
      const { recordset } = await pool.request().input('id', sql.Int, req.user.id)
        .query('SELECT Role, IsActive FROM dbo.Users WHERE UserId = @id');
      const u = recordset[0];
      if (!u || !u.IsActive) return res.status(401).json({ error: 'Account disabled, please sign in again' });
      const perms = await loadPermissions(req.user.id, u.Role);
      if (perms === '*' || keys.some((k) => perms[k]?.[action])) return next();
      res.status(403).json({ error: 'You do not have permission for this action' });
    } catch (e) { next(e); }
  };
}

// Any one of several [menu, action] pairs is enough, e.g. [['customers.list', 'edit'], ['loans.new', 'add']]
export function requireAnyPerm(pairs) {
  return async (req, res, next) => {
    try {
      const pool = await getPool();
      const { recordset } = await pool.request().input('id', sql.Int, req.user.id)
        .query('SELECT Role, IsActive FROM dbo.Users WHERE UserId = @id');
      const u = recordset[0];
      if (!u || !u.IsActive) return res.status(401).json({ error: 'Account disabled, please sign in again' });
      const perms = await loadPermissions(req.user.id, u.Role);
      if (perms === '*' || pairs.some(([k, a]) => perms[k]?.[a])) return next();
      res.status(403).json({ error: 'You do not have permission for this action' });
    } catch (e) { next(e); }
  };
}

// Admin role only, checked in the database (not the token) so a role change applies at once.
export async function requireAdmin(req, res, next) {
  try {
    const pool = await getPool();
    const { recordset } = await pool.request().input('id', sql.Int, req.user.id)
      .query('SELECT Role, IsActive FROM dbo.Users WHERE UserId = @id');
    const u = recordset[0];
    if (!u || !u.IsActive) return res.status(401).json({ error: 'Account disabled, please sign in again' });
    if (u.Role !== 'Admin') return res.status(403).json({ error: 'Only an Admin user can do this' });
    next();
  } catch (e) { next(e); }
}
