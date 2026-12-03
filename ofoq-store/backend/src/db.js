import pg from 'pg';

export const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: true } : false,
});
export const query = async (sql, params = []) => (await pool.query(sql, params)).rows;
export const one = async (sql, params) => (await query(sql, params))[0];

/** Runs fn inside a transaction; rolls back on any error. */
export async function tx(fn) {
  const client = await pool.connect();
  const q = async (sql, params = []) => (await client.query(sql, params)).rows;
  try {
    await client.query('BEGIN');
    const result = await fn(q);
    await client.query('COMMIT');
    return result;
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}
