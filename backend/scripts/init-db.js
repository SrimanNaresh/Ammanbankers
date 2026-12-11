// Creates the tables (idempotent) and the first admin user.
//   node scripts/init-db.js                       -> admin password is generated and printed
//   ADMIN_PASSWORD=Secret123 node scripts/init-db.js
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import { getPool, sql } from '../src/db.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const pool = await getPool();
const schema = fs.readFileSync(path.resolve(__dirname, '../../database/schema.sql'), 'utf8');
for (const stmt of schema.split(/;\s*$/m).map((s) => s.trim()).filter((s) => s && !/^(--.*\n?)*$/.test(s))) {
  await pool.request().batch(stmt);
}
console.log('Tables ready.');

const { recordset } = await pool.request().query("SELECT COUNT(*) AS n FROM dbo.Users WHERE Username = 'Admin'");
if (recordset[0].n === 0) {
  const pw = process.env.ADMIN_PASSWORD || crypto.randomBytes(6).toString('base64url');
  await pool.request()
    .input('h', sql.NVarChar(100), await bcrypt.hash(pw, 10))
    .query("INSERT INTO dbo.Users (Username, PasswordHash, FullName, Role) VALUES ('Admin', @h, 'Administrator', 'Admin')");
  console.log(`Admin user created -> username: Admin  password: ${pw}`);
} else {
  console.log('Admin user already exists (unchanged).');
}
await pool.close();
