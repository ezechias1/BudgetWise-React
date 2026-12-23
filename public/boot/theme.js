// No-flash theme bootstrap. Loaded as a normal (blocking) script from
// index.html so it runs before first paint. Kept out of index.html so the
// Content-Security-Policy can forbid inline scripts.
(function () {
  try {
    if (localStorage.getItem('bw-theme') === 'light') {
      document.documentElement.classList.add('light-early');
      document.addEventListener('DOMContentLoaded', function () {
        document.body.classList.add('light');
      });
    }
  } catch (_) {}
})();
