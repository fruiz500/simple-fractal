// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Francisco Ruiz. Part of Simple Fractal, free software under the GNU GPL v3 or later (see LICENSE).
// Simple Fractal — small shared helpers.
// All scripts are plain (non-module) scripts that share the global SF object,
// so the app also runs when index.html is opened straight from disk (file://).
'use strict';
window.SF = window.SF || {};

(function (SF) {
  const f32 = new Float32Array(1);

  // Split a JS double into hi + lo float32 parts for double-float (DF64) shader math.
  SF.splitDouble = function (v) {
    f32[0] = v;
    const hi = f32[0];
    f32[0] = v - hi;
    return [hi, f32[0]];
  };

  // Logarithmic Band Frequency slider: 0 -> 0.15x, 100 -> 30x.
  SF.sliderToFreq = (s) => 0.15 * Math.pow(200, s / 100);
  SF.freqToSlider = (f) => 100 * Math.log(f / 0.15) / Math.log(200);

  SF.clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  SF.$ = (id) => document.getElementById(id);

  // Short number text without trailing zeros (for the map editor and links).
  SF.trimNum = (v, digits = 6) => {
    const m = Math.pow(10, digits);
    return String(Math.round(v * m) / m);
  };

  // Brief message at the bottom of the screen.
  let toastTimer = null;
  // Let a floating dialog be dragged by its title bar (mouse, pen or touch). The dialog keeps the spot
  // while the page is open, and is pulled back on screen if the window shrinks.
  SF.makeDraggable = function (dlg, handle) {
    let ox = 0, oy = 0, drag = false;
    const place = (x, y) => {
      const w = dlg.offsetWidth;
      x = Math.min(Math.max(x, 70 - w), window.innerWidth - 70);
      y = Math.min(Math.max(y, 0), window.innerHeight - 44);
      dlg.style.left = x + 'px'; dlg.style.top = y + 'px';
      dlg.style.right = 'auto';
      dlg.style.maxHeight = Math.max(160, window.innerHeight - y - 12) + 'px';
    };
    handle.style.cursor = 'move';
    handle.style.touchAction = 'none';
    handle.addEventListener('pointerdown', (e) => {
      if (e.button > 0 || e.target.closest('button, input, select, a')) return;
      const r = dlg.getBoundingClientRect();
      ox = e.clientX - r.left; oy = e.clientY - r.top; drag = true;
      handle.setPointerCapture(e.pointerId);
      e.preventDefault();
    });
    handle.addEventListener('pointermove', (e) => { if (drag) place(e.clientX - ox, e.clientY - oy); });
    const end = () => { drag = false; };
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);
    window.addEventListener('resize', () => {
      if (dlg.style.left && !dlg.classList.contains('hidden')) {
        const r = dlg.getBoundingClientRect();
        place(r.left, r.top);
      }
    });
  };

  SF.toast = function (msg, ms = 2200) {
    const el = SF.$('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), ms);
  };
})(window.SF);
