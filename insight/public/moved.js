// Old address retired: remove this address's offline copy and saved sign-in,
// so nothing keeps running here. The new address is not affected.
(async function () {
  try {
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.unregister()));
    }
    if (window.caches) {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    }
    localStorage.clear();
    sessionStorage.clear();
  } catch (e) { /* nothing to clean */ }
})();
