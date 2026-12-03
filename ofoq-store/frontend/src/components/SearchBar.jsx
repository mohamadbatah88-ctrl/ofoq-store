import { useEffect, useState } from 'react';
import { suggest } from '../api.js';
import Icon from './Icon.jsx';

export default function SearchBar({ t, lang, demo, value, onSearch }) {
  const [text, setText] = useState(value);
  const [list, setList] = useState([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const name = (p) => (lang === 'ar' ? p.name_ar : p.name_en);

  useEffect(() => setText(value), [value]);
  useEffect(() => {
    setActive(-1);
    if (text.trim().length < 2) return setList([]);
    const ac = new AbortController();
    const timer = setTimeout(() => suggest(text, demo, ac.signal).then(setList).catch(() => {}), 220);
    return () => { clearTimeout(timer); ac.abort(); };
  }, [text, demo]);

  const choose = (q) => { setText(q); setOpen(false); onSearch(q); document.getElementById('results')?.scrollIntoView({ behavior: 'smooth' }); };
  const keys = (e) => {
    if (e.key === 'Escape') setOpen(false);
    if (!list.length || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return;
    e.preventDefault(); setOpen(true);
    setActive((a) => (a + (e.key === 'ArrowDown' ? 1 : a < 0 ? 0 : -1) + list.length) % list.length);
  };
  const show = open && list.length > 0;
  return (
    <form className="search" role="search" onSubmit={(e) => { e.preventDefault(); choose(show && active >= 0 ? name(list[active]) : text); }}>
      <input value={text} placeholder={t.search} aria-label={t.search} role="combobox" aria-expanded={show} aria-controls="suggestions"
        aria-activedescendant={show && active >= 0 ? `sg-${active}` : undefined} autoComplete="off"
        onChange={(e) => { setText(e.target.value); setOpen(true); if (!e.target.value) onSearch(''); }}
        onFocus={() => setOpen(true)} onBlur={() => setOpen(false)} onKeyDown={keys} />
      <button className="primary" aria-label={t.searchBtn}><Icon name="search" /></button>
      {show && (
        <ul id="suggestions" role="listbox">
          {list.map((p, i) => (
            <li key={p.id} id={`sg-${i}`} role="option" aria-selected={i === active} onMouseDown={(e) => { e.preventDefault(); choose(name(p)); }}>{name(p)}</li>
          ))}
        </ul>
      )}
    </form>
  );
}
