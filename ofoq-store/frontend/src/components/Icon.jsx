const paths = {
  home: 'M3 11l9-7 9 7M5 10v10h14V10M10 20v-6h4v6',
  cars: 'M4 16v-4l2-5h12l2 5v4zM4 12h16M7 16v3M17 16v3',
  electronics: 'M4 15v-3a8 8 0 0116 0v3M4 14h4v6H5a1 1 0 01-1-1zM20 14h-4v6h3a1 1 0 001-1z',
  fashion: 'M5 8h14l1 12H4zM9 10V7a3 3 0 016 0v3',
  daily: 'M9 3h6v3H9zM8 9l1-3h6l1 3v11a1 1 0 01-1 1H9a1 1 0 01-1-1zM8 13h8',
  all: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
  search: 'M11 4a7 7 0 100 14 7 7 0 000-14zM20 20l-4-4',
  sun: 'M12 8a4 4 0 100 8 4 4 0 000-8zM12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5L19 19M19 5l-1.5 1.5M6.5 17.5L5 19',
  moon: 'M20 14A8 8 0 0110 4a8 8 0 1010 10z',
};
export default function Icon({ name, size = 20 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={paths[name] ?? paths.all} />
    </svg>
  );
}
