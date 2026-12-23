// One-time migration from the vanilla site's service worker (see the
// comment in index.html). External file so the CSP can forbid inline scripts.
(function () {
  try {
    if (localStorage.getItem('bw-react-sw-migrated') === '1') return;
    if (!('serviceWorker' in navigator)) {
      localStorage.setItem('bw-react-sw-migrated', '1');
      return;
    }
    navigator.serviceWorker.getRegistrations().then(function (regs) {
      var hadOld = regs.length > 0;
      Promise.all(regs.map(function (r) { return r.unregister(); }))
        .then(function () {
          if ('caches' in window) {
            return caches.keys().then(function (keys) {
              return Promise.all(keys.map(function (k) { return caches.delete(k); }));
            });
          }
        })
        .then(function () {
          localStorage.setItem('bw-react-sw-migrated', '1');
          if (hadOld) {
            // Hard reload bypassing the intercepted cache.
            location.reload();
          }
        });
    });
  } catch (_) {
    try { localStorage.setItem('bw-react-sw-migrated', '1'); } catch (_) {}
  }
})();
