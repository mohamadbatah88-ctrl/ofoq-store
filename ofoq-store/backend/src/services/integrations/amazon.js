// Amazon Creators API (successor of the retired PA-API 5). Requires an approved Associates account.
// Verify paths, token endpoint (differs per credential version/region) and field names
// against your Associates Central documentation before going live.
const cache = new Map();

async function token(s) {
  const hit = cache.get(s.clientId);
  if (hit && hit.expires > Date.now()) return hit.value;
  const res = await fetch(s.tokenUrl || 'https://api.amazon.com/auth/o2/token', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(15000),
    body: JSON.stringify({ grant_type: 'client_credentials', client_id: s.clientId, client_secret: s.clientSecret, scope: 'creatorsapi::default' }),
  });
  if (!res.ok) throw new Error(`Amazon auth failed (${res.status})`);
  const d = await res.json();
  cache.set(s.clientId, { value: d.access_token, expires: Date.now() + (d.expires_in - 60) * 1000 });
  return d.access_token;
}

export function normalize(item) {
  const money = item.offersV2?.listings?.[0]?.price?.money;
  return {
    externalId: item.asin,
    title: item.itemInfo?.title?.displayValue,
    image: item.images?.primary?.large?.url ?? item.images?.primary?.medium?.url ?? null,
    url: item.detailPageURL,
    price: money?.amount, currency: money?.currency,
    rating: null, stock: null,
  };
}

export async function search(secrets, keyword) {
  const marketplace = secrets.marketplace || 'www.amazon.eg';
  const res = await fetch('https://creatorsapi.amazon/catalog/v1/searchItems', {
    method: 'POST', signal: AbortSignal.timeout(15000),
    headers: { Authorization: `Bearer ${await token(secrets)}`, 'x-marketplace': marketplace, 'Content-Type': 'application/json' },
    body: JSON.stringify({ keywords: keyword, partnerTag: secrets.partnerTag, marketplace,
      resources: ['itemInfo.title', 'images.primary.large', 'offersV2.listings.price'] }),
  });
  if (!res.ok) throw new Error(`Amazon search failed (${res.status})`);
  return ((await res.json()).searchResult?.items ?? []).map(normalize);
}
