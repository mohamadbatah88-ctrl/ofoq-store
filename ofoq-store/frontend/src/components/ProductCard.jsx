import Icon from './Icon.jsx';

export const money = (minor, lang) =>
  new Intl.NumberFormat(lang === 'ar' ? 'ar-EG' : 'en-EG', { style: 'currency', currency: 'EGP', maximumFractionDigits: 2, minimumFractionDigits: 0 }).format(minor / 100);

export default function ProductCard({ p, t, lang, demo, onBuy, onNotice }) {
  const title = lang === 'ar' ? p.name_ar : p.name_en;
  const soldOut = p.internal && p.stock === 0;
  return (
    <article className="card">
      <div className={`media tone-${p.category}`}>
        {p.image_url ? <img src={p.image_url} alt={title} loading="lazy" /> : <Icon name={p.category} size={72} />}
        <span className={`source ${p.internal ? 'own' : ''}`}>{p.store_name}</span>
      </div>
      <div className="body">
        <h3>{title}</h3>
        <p className="rating">{p.rating ? <><b aria-hidden="true">★</b> {Number(p.rating).toFixed(1)}</> : t.noRating}</p>
        <p className="price">{money(Number(p.price_minor), lang)}</p>
        {p.internal ? (
          <button className="primary" disabled={soldOut} onClick={() => (demo ? onNotice(t.demoBuy) : onBuy(p))}>{soldOut ? t.out : t.buy}</button>
        ) : demo ? (
          <button className="secondary" onClick={() => onNotice(t.demoBuy)}>{t.visit} ↗</button>
        ) : (
          <a className="secondary" href={`/api/out/${p.id}`} target="_blank" rel="noopener sponsored">{t.visit} ↗</a>
        )}
      </div>
    </article>
  );
}
