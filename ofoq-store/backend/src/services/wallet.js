import { HttpError } from '../lib/errors.js';

const platform = async (q) => (await q(`SELECT id FROM wallets WHERE owner='platform' FOR UPDATE`))[0].id;

export async function post(q, { bucket, amount, kind, reference }) {
  if (!amount) return;
  const walletId = await platform(q);
  await q(
    `INSERT INTO wallet_transactions (wallet_id,bucket,amount_minor,kind,reference)
     VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING`,
    [walletId, bucket, amount, kind, reference]);
}

export async function balances(q) {
  const rows = await q(
    `SELECT bucket, coalesce(sum(amount_minor),0) AS total FROM wallet_transactions t
     JOIN wallets w ON w.id=t.wallet_id WHERE w.owner='platform' GROUP BY bucket`);
  const get = (b) => Number(rows.find((r) => r.bucket === b)?.total ?? 0);
  return { currency: 'EGP', pending: get('pending'), available: get('available') };
}

/** Records a withdrawal request. The wallet row lock prevents double spending. */
export async function withdraw(q, amount, destination) {
  const walletId = await platform(q);
  const { available } = await balances(q);
  if (amount > available) throw new HttpError(409, 'insufficient available balance');
  const [w] = await q(
    `INSERT INTO withdrawals (wallet_id,amount_minor,destination) VALUES ($1,$2,$3) RETURNING *`,
    [walletId, amount, destination]);
  await post(q, { bucket: 'available', amount: -amount, kind: 'withdrawal', reference: `wd:${w.id}` });
  return w;
}

export async function settleWithdrawal(q, id, status) {
  await platform(q);
  const [w] = await q(`UPDATE withdrawals SET status=$2 WHERE id=$1 AND status='requested' RETURNING *`, [id, status]);
  if (!w) throw new HttpError(409, 'withdrawal not found or already settled');
  if (status === 'failed')
    await post(q, { bucket: 'available', amount: Number(w.amount_minor), kind: 'withdrawal_reversal', reference: `wd:${id}` });
  return w;
}
