// Runs before first paint to avoid a theme flash.
(function () {
  var t, l;
  try { t = localStorage.getItem('theme'); l = localStorage.getItem('lang'); } catch (e) {}
  document.documentElement.dataset.theme = t || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  if (l === 'en') { document.documentElement.lang = 'en'; document.documentElement.dir = 'ltr'; }
})();
