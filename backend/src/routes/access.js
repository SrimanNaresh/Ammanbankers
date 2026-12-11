import { Router } from 'express';
import { getPool, sql } from '../db.js';
import { requireAuth, requirePerm } from '../auth.js';
import { MENU_KEYS } from '../menus.js';

const r = Router();
r.use(requireAuth);

r.get('/:userId', requirePerm('config.access'), async (req, res, next) => {
  try {
    const pool = await getPool();
    const { recordset } = await pool.request().input('id', sql.Int, Number(req.params.userId))
      .query('SELECT MenuKey, CanView, CanAdd, CanEdit, CanDelete FROM dbo.UserMenuAccess WHERE UserId = @id');
    res.json({
      access: Object.fromEntries(recordset.map((x) => [x.MenuKey,
        { view: x.CanView, add: x.CanAdd, edit: x.CanEdit, delete: x.CanDelete }])),
    });
  } catch (e) { next(e); }
});

// body: { access: { 'loans.new': { view, add, edit, delete }, ... } } - replaces the user's whole set
r.put('/:userId', requirePerm('config.access', 'edit'), async (req, res, next) => {
  const pool = await getPool();
  const tx = new sql.Transaction(pool);
  try {
    const id = Number(req.params.userId);
    const access = req.body?.access || {};
    const u = (await pool.request().input('id', sql.Int, id).query('SELECT 1 FROM dbo.Users WHERE UserId = @id')).recordset;
    if (!u.length) return res.status(404).json({ error: 'User not found' });
    await tx.begin();
    await new sql.Request(tx).input('id', sql.Int, id).query('DELETE FROM dbo.UserMenuAccess WHERE UserId = @id');
    for (const key of MENU_KEYS) {
      const a = access[key];
      if (!a) continue;
      const v = !!(a.view || a.add || a.edit || a.delete);
      if (!v) continue;
      await new sql.Request(tx).input('id', sql.Int, id).input('k', sql.NVarChar(50), key)
        .input('v', sql.Bit, v).input('a', sql.Bit, !!a.add).input('e', sql.Bit, !!a.edit).input('d', sql.Bit, !!a.delete)
        .query('INSERT INTO dbo.UserMenuAccess (UserId, MenuKey, CanView, CanAdd, CanEdit, CanDelete) VALUES (@id, @k, @v, @a, @e, @d)');
    }
    await tx.commit();
    res.json({ ok: true });
  } catch (e) {
    try { await tx.rollback(); } catch { /* not started */ }
    next(e);
  }
});

export default r;
