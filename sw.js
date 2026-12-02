// Simple Fractal — service worker: makes the app work offline once it has been opened.
// The server is asked briefly first (so updates arrive at the next visit); the cached copy is used when the
// server is slow or unreachable. Raise VERSION with each release.
// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';
const VERSION = 'simple-fractal-v28';
const FILES = [
  "./",
  "index.html",
  "favicon.svg",
  "apple-touch-icon.png",
  "manifest.webmanifest",
  "css/app.css",
  "js/ai.js",
  "js/ask.js",
  "js/controls.js",
  "js/dimension.js",
  "js/formula.js",
  "js/gestures.js",
  "js/ifs.js",
  "js/nest.js",
  "js/main.js",
  "js/moire.js",
  "js/motif.js",
  "js/orbit.js",
  "js/panels.js",
  "js/pano.js",
  "js/renderer.js",
  "js/saved.js",
  "js/shader-common.js",
  "js/shader-fractals.js",
  "js/state.js",
  "js/tiling.js",
  "js/turtle.js",
  "js/urlstate.js",
  "js/util.js",
  "help/index.html",
  "help/help.css",
  "help/help.js",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "icons/icon-maskable-512.png"
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('simple-fractal-') && k !== VERSION).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// Ask the server first, but only for a moment: if it answers in time (a cheap "not modified" reply when nothing changed,
// otherwise the new file) use that and refresh the cache; if it is slow or unreachable, use the cached copy at once.
// A slow request keeps going in the background and still updates the cache for next time.
const WAIT_MS = 1200;
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;   // AI calls etc. go straight out
  const fromNet = fetch(req, { cache: 'no-cache' }).then((res) => {
    if (res.ok) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req, copy)); }
    return res;
  });
  const fromCache = () => caches.match(req, { ignoreSearch: true }).then((hit) => hit || caches.match('index.html'));
  const timeout = new Promise((resolve) => setTimeout(() => resolve(null), WAIT_MS));
  e.waitUntil(fromNet.catch(() => {}));
  e.respondWith(
    Promise.race([fromNet, timeout]).then((res) => res || fromCache().then((hit) => hit || fromNet))
      .catch(() => fromCache())
  );
});
