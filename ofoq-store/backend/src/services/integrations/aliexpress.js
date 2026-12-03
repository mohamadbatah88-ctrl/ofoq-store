// AliExpress Open Platform, affiliate product query. Check parameters against your app's API console.
import { hmac } from '../../lib/security.js';

export function sign(params, secret) {
  const base = Object.keys(params).sort().map((k) => k + params[k]).join('');
  return hmac('sha256', secret, base).toUpperCase();
}

export function normalize(p) {
  return {
    externalId: String(p.product_id),
    title: p.product_title,
    image: p.product_main_image_url,
    url: p.promotion_link,
    price: p.target_sale_price, currency: p.target_sale_price_currency,
    rating: null, stock: null,
  };
}

export async function search(secrets, keyword) {
  const params = {
    method: 'aliexpress.affiliate.product.query', app_key: secrets.appKey, sign_method: 'sha256',
    timestamp: String(Date.now()), keywords: keyword, tracking_id: secrets.trackingId,
    target_currency: 'USD', target_language: secrets.language || 'AR', page_size: '20',
  };
  params.sign = sign(params, secrets.appSecret);
  const res = await fetch('https://api-sg.aliexpress.com/sync', {
    method: 'POST', body: new URLSearchParams(params), signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`AliExpress failed (${res.status})`);
  const d = await res.json();
  if (d.error_response) throw new Error(`AliExpress: ${d.error_response.msg}`);
  return (d.aliexpress_affiliate_product_query_response?.resp_result?.result?.products?.product ?? []).map(normalize);
}
