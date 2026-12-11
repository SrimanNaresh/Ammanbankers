// Rename a user and/or set a password:  node scripts/set-password.js <currentUsername> <newPassword> [newUsername]
import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { getPool, sql } from '../src/db.js';

const [cur, pw, newName] = process.argv.slice(2);
if (!cur || !pw) { console.error('usage: node scripts/set-password.js <user> <password> [newUsername]'); process.exit(1); }
const pool = await getPool();
const r = await pool.request()
  .input('u', sql.NVarChar(50), cur)
  .input('n', sql.NVarChar(50), newName || cur)
  .input('h', sql.NVarChar(100), await bcrypt.hash(pw, 10))
  .query('UPDATE dbo.Users SET Username = @n, PasswordHash = @h WHERE Username = @u');
console.log(r.rowsAffected[0] ? `Updated: ${newName || cur}` : `No user named ${cur}`);
await pool.close();
