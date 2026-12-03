import { useEffect, useState } from 'react';
import { T } from './i18n.js';
import { bootstrap, listProducts } from './api.js';
import NeuralBackground from './components/NeuralBackground.jsx';
import CursorGlow from './components/CursorGlow.jsx';
import SearchBar from './components/SearchBar.jsx';
import ProductCard from './components/ProductCard.jsx';
import Checkout from './components/Checkout.jsx';
import Icon from './components/Icon.jsx';

const EMPTY = { q: '', category: '', store: '', min: '', max: '', rating: '', sort: '' };
const save = (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } };
const root = document.documentElement;

export default function App() {
  const [lang, setLang] = useState(root.lang === 'en' ? 'en' : 'ar');
  const [theme, setTheme] = useState(root.dataset.theme || 'light');
  const [meta, setMeta] = useState(null);
  const [filters, setFilters] = useState(EMPTY);
  const [page, setPage] = useState(1);
  const [data, setData] = useState({ items: [], total: 0, loading: true });
  const [buying, setBuying] = useState(null);
  const [notice, setNotice] = useState('');
  const t = T[lang];
  const label = (c) => (lang === 'ar' ? c.name_ar : c.name_en);
  const set = (patch) => { setPage(1); setFilters((f) => ({ ...f, ...patch })); };

  // Applied during render so children (canvas colours) read the new theme in their effects.
  root.dataset.theme = theme;
  useEffect(() => { root.lang = lang; root.dir = lang === 'ar' ? 'rtl' : 'ltr'; }, [lang]);
  useEffect(() => { bootstrap().then(setMeta); }, []);
  useEffect(() => { if (!notice) return; const id = setTimeout(() => setNotice(''), 3500); return () => clearTimeout(id); }, [notice]);
  useEffect(() => {
    if (!meta) return;
    const ac = new AbortController();
    setData((d) => ({ ...d, loading: true }));
    const timer = setTimeout(() => {
      listProducts(filters, page, meta.demo, ac.signal)
        .then((r) => setData((d) => ({ total: r.total, items: page > 1 ? [...d.items, ...r.items] : r.items, loading: false })))
        .catch((e) => { if (e.name !== 'AbortError') { setData({ items: [], total: 0, loading: false }); setNotice(T[root.lang].error); } });
    }, 200);
    return () => { clearTimeout(timer); ac.abort(); };
  }, [meta, filters, page]);

  const select = (key, text, options) => (
    <label>{text}<select value={filters[key]} onChange={(e) => set({ [key]: e.target.value })}>
      {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
  );
  const price = (key) => (
    <label>{t[key]}<input type="number" min="0" inputMode="numeric" value={filters[key]} onChange={(e) => set({ [key]: e.target.value })} /></label>
  );

  return (
    <>
      <NeuralBackground theme={theme} />
      <CursorGlow />
      <header>
        <div className="wrap bar">
          <a className="logo" href="#">{t.brand}<i /></a>
          <SearchBar t={t} lang={lang} demo={meta?.demo ?? true} value={filters.q} onSearch={(q) => set({ q })} />
          <div className="tools">
            <button className="icon" onClick={() => { const l = lang === 'ar' ? 'en' : 'ar'; setLang(l); save('lang', l); }}>{t.other}</button>
            <button className="icon" aria-label={t.theme} aria-pressed={theme === 'dark'} onClick={() => { const n = theme === 'dark' ? 'light' : 'dark'; setTheme(n); save('theme', n); }}>
              <Icon name={theme === 'dark' ? 'sun' : 'moon'} />
            </button>
          </div>
        </div>
      </header>

      <main className="wrap">
        {meta?.demo && <p className="demo">{t.demo}</p>}
        <section className="hero">
          <p className="eyebrow">{t.eyebrow}</p>
          <h1>{t.title}</h1>
          <p>{t.lead}</p>
        </section>

        <nav className="cats">
          {[{ slug: '', name_ar: T.ar.all, name_en: T.en.all }, ...(meta?.categories ?? [])].map((c) => (
            <button key={c.slug} aria-pressed={filters.category === c.slug} onClick={() => set({ category: c.slug })}>
              <Icon name={c.slug || 'all'} size={30} /><span>{label(c)}</span>
            </button>
          ))}
        </nav>

        <section className="filters" aria-label={t.filters}>
          {select('store', t.store, [['', t.anyStore], ...(meta?.stores ?? []).map((s) => [s.code, s.name])])}
          {price('min')}{price('max')}
          {select('rating', t.rating, [['', t.anyRating], ['4', `4 ${t.andUp}`], ['3', `3 ${t.andUp}`]])}
          {select('sort', t.sort, [['', t.newest], ['price_asc', t.price_asc], ['price_desc', t.price_desc], ['rating', t.top]])}
          <button className="secondary" onClick={() => set(EMPTY)}>{t.reset}</button>
        </section>

        <section id="results">
          <div className="head"><h2>{t.products}</h2><span aria-live="polite">{data.loading ? t.loading : `${t.results}: ${data.total}`}</span></div>
          {!data.loading && !data.items.length && <p className="empty">{t.empty}</p>}
          <div className="grid">
            {data.items.map((p) => <ProductCard key={p.id} p={p} t={t} lang={lang} demo={meta?.demo} onBuy={setBuying} onNotice={setNotice} />)}
          </div>
          {data.items.length < data.total && <button className="secondary more" disabled={data.loading} onClick={() => setPage(page + 1)}>{t.more}</button>}
        </section>
      </main>
      <footer className="wrap">{t.foot}</footer>
      {buying && <Checkout product={buying} t={t} lang={lang} onClose={() => setBuying(null)} />}
      {notice && <div className="toast" role="status">{notice}</div>}
    </>
  );
}
