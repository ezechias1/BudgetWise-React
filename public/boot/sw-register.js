// Registers the React service worker in production. External file so the
// CSP can forbid inline scripts.
// Register the React service worker for PWA installability.
// Only in production — avoids stale-cache headaches during dev.
// Also waits for the migration flag so we don't race with the
// old-SW cleanup above.
if ('serviceWorker' in navigator && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1') {
  window.addEventListener('load', function () {
    if (localStorage.getItem('bw-react-sw-migrated') !== '1') return;
    navigator.serviceWorker.register('/sw.js').catch(function (err) {
      console.warn('SW register failed:', err);
    });
  });
}
