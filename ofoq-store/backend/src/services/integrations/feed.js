// Generic JSON product feed (used for Noon: supply a feed URL from your affiliate network or partner).
// Expected: [{ id, title, image, url, price, currency, rating?, stock? }]
import { httpsUrl } from '../../lib/errors.js';

export async function search(secrets, keyword) {
  const res = await fetch(httpsUrl(secrets.feedUrl, 'feedUrl'), {
    headers: secrets.token ? { Authorization: `Bearer ${secrets.token}` } : {},
    redirect: 'error', signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error(`feed failed (${res.status})`);
  const k = keyword.toLowerCase();
  return (await res.json())
    .filter((p) => String(p.title).toLowerCase().includes(k))
    .slice(0, 100)
    .map((p) => ({ externalId: String(p.id), title: p.title, image: p.image, url: p.url,
      price: p.price, currency: p.currency, rating: p.rating ?? null, stock: p.stock ?? null }));
}
