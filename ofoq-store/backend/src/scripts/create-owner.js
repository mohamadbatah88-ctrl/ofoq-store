import { pool, one } from '../db.js';
import { hashPassword } from '../lib/security.js';

const { OWNER_EMAIL: email, OWNER_PASSWORD: password, OWNER_NAME: name } = process.env;
if (!email || !password || password.length < 12) {
  console.error('Set OWNER_EMAIL and OWNER_PASSWORD (12+ characters) in .env');
  process.exit(1);
}
try {
  await one(`INSERT INTO users (email,password_hash,full_name,role) VALUES ($1,$2,$3,'super_admin') RETURNING id`,
    [email.toLowerCase(), await hashPassword(password), name || 'Owner']);
  console.log('Owner created. Remove OWNER_PASSWORD from .env now.');
} catch (e) {
  console.error(e.code === '23505' ? 'An owner (or this email) already exists.' : e.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
