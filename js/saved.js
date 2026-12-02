// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Francisco Ruiz. Part of Simple Fractal, free software under the GNU GPL v3 or later (see LICENSE).
// Simple Fractal — saved custom systems (IFS maps and L-system rules), kept in this browser.
// Stored as one JSON object in localStorage: { ifs: { name: {maps, warp} }, turtle: { name: {text} } }.
'use strict';
window.SF = window.SF || {};

(function (SF) {
  const KEY = 'fractal-saved';
  const Sv = SF.saved = {};

  function read() {
    try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; }
  }
  Sv.list = (kind) => Object.keys(read()[kind] || {}).sort((a, b) => a.localeCompare(b));
  Sv.get = (kind, name) => (read()[kind] || {})[name] || null;
  // Returns false if the browser would not store it (private mode, storage full).
  Sv.save = function (kind, name, data) {
    const all = read();
    (all[kind] = all[kind] || {})[name] = data;
    try { localStorage.setItem(KEY, JSON.stringify(all)); return true; } catch (e) { return false; }
  };
  Sv.remove = function (kind, name) {
    const all = read();
    if (all[kind]) delete all[kind][name];
    try { localStorage.setItem(KEY, JSON.stringify(all)); return true; } catch (e) { return false; }
  };
})(window.SF);
