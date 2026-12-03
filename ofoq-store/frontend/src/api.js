import * as demo from './demo.js';

const get = async (url, signal) => {
  const r = await fetch(url, { signal });
  if (!r.ok) throw new Error(r.status);
  return r.json();
};
const norm = (s) => s.toLowerCase().replace(/[ً-ْـ]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي');
const matches = (p, q) => q.trim().split(/\s+/).every((w) => norm(`${p.name_ar} ${p.name_en}`).includes(norm(w)));

function demoList(f) {
  let items = demo.products.filter((p) => (!f.q || matches(p, f.q)) && (!f.category || p.category === f.category) && (!f.store || p.store === f.store)
    && (!f.min || p.price_minor >= f.min * 100) && (!f.max || p.price_minor <= f.max * 100) && (!f.rating || p.rating >= f.rating));
  const by = { price_asc: (a, b) => a.price_minor - b.price_minor, price_desc: (a, b) => b.price_minor - a.price_minor, rating: (a, b) => b.rating - a.rating }[f.sort];
  if (by) items = [...items].sort(by);
  return { items, total: items.length };
}

/** Falls back to demo data only if the server cannot be reached at startup. */
export async function bootstrap() {
  try {
    const [categories, stores] = await Promise.all([get('/api/categories'), get('/api/stores')]);
    fetch('/api/visits', { method: 'POST' }).catch(() => {});
    return { categories, stores, demo: false };
  } catch {
    return { categories: demo.categories, stores: demo.stores, demo: true };
  }
}

export async function listProducts(filters, page, isDemo, signal) {
  if (isDemo) return demoList(filters);
  const sp = new URLSearchParams({ page });
  for (const [k, v] of Object.entries(filters)) if (v !== '') sp.set(k, k === 'min' || k === 'max' ? Math.round(v * 100) : v);
  return get(`/api/products?${sp}`, signal);
}

export const suggest = (q, isDemo, signal) =>
  isDemo ? Promise.resolve(demo.products.filter((p) => matches(p, q)).slice(0, 6)) : get(`/api/search/suggest?q=${encodeURIComponent(q)}`, signal);

export async function placeOrder(body) {
  const r = await fetch('/api/orders', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(r.status);
  return r.json();
}
