import { useEffect, useRef, useState } from 'react';
import { placeOrder } from '../api.js';
import { money } from './ProductCard.jsx';

export default function Checkout({ product, t, lang, onClose }) {
  const ref = useRef(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => ref.current.showModal(), []);
  const submit = async (e) => {
    e.preventDefault(); setBusy(true); setError('');
    const f = Object.fromEntries(new FormData(e.target));
    try {
      const r = await placeOrder({ email: f.email, phone: f.phone, address: f.address, provider: f.provider,
        items: [{ productId: Number(product.id), quantity: Number(f.qty) }] });
      location.assign(r.redirectUrl);
    } catch { setError(t.error); setBusy(false); }
  };
  return (
    <dialog ref={ref} onClose={onClose}>
      <form onSubmit={submit}>
        <h2>{t.checkout}</h2>
        <p>{lang === 'ar' ? product.name_ar : product.name_en} — <b>{money(Number(product.price_minor), lang)}</b></p>
        <label>{t.email}<input name="email" type="email" required /></label>
        <label>{t.phone}<input name="phone" type="tel" minLength="8" required dir="ltr" /></label>
        <label>{t.address}<input name="address" minLength="5" required /></label>
        <label>{t.qty}<input name="qty" type="number" min="1" max={Math.min(product.stock ?? 100, 100)} defaultValue="1" required /></label>
        <label>{t.pay}<select name="provider"><option value="paymob">Paymob</option><option value="stripe">Stripe</option></select></label>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="row"><button className="primary" disabled={busy}>{t.confirm}</button>
          <button type="button" className="secondary" onClick={() => ref.current.close()}>{t.cancel}</button></div>
      </form>
    </dialog>
  );
}
