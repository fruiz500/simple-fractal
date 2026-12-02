// Simple Fractal — installable app and offline use (service worker registration).
// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';
(function (SF) {
  // A service worker needs https (or localhost); opening index.html from disk simply skips this.
  if (!('serviceWorker' in navigator) || !/^https?:$/.test(location.protocol)) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').then((reg) => {
      reg.addEventListener('updatefound', () => {
        const w = reg.installing;
        if (w) w.addEventListener('statechange', () => {
          // A new version took over while an old one was running: offer a reload.
          if (w.state === 'activated' && navigator.serviceWorker.controller && SF.toast) SF.toast('Updated. Reload to use the new version.');
        });
      });
    }).catch(() => {});
  });
})(window.SF || (window.SF = {}));
