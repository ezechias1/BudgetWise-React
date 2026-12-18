// Catches the browser's "this app can be installed" signal the moment the
// page loads. External file so the CSP can forbid inline scripts.
//
// Chrome, Edge and Samsung Internet fire `beforeinstallprompt` ONCE per page
// load, often before React has mounted anything. Before this file existed the
// listener lived inside the install card, so the card in the phone's More
// sheet (which only mounts when More is opened) always missed it and stayed
// hidden. Holding the event here lets every install button, whenever it
// mounts, still offer one-tap install.
(function () {
  var s = (window.__bwInstall = window.__bwInstall || { event: null, installed: false });
  function tell() {
    try { window.dispatchEvent(new Event('bw-install-change')); } catch (_) {}
  }
  window.addEventListener('beforeinstallprompt', function (e) {
    // Stop Chrome's own mini-bar: our button explains what installing does.
    e.preventDefault();
    s.event = e;
    tell();
  });
  window.addEventListener('appinstalled', function () {
    s.installed = true;
    s.event = null;
    tell();
  });
})();
