// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Francisco Ruiz. Part of Simple Fractal, free software under the GNU GPL v3 or later (see LICENSE).
// Simple Fractal — local fractal dimension (or Lyapunov exponent) under the pointer.
// A small readout in the info box, updated when the pointer rests. No controls.
//   • Escape-time families 0–5: box counting of the set's boundary in a small square
//     around the pointer (the inside/outside test is redone here on the CPU).
//   • Point families (Affine IFS, Hénon, Clifford, de Jong): the mass–radius (pointwise)
//     dimension, from how the number of orbit points within distance ε grows with ε.
//   • Logistic bifurcation: the same, in one dimension, for the attractor at the pointer's r.
//   • Lyapunov fractal: the exponent λ itself at the pointer.
// The numbers are estimates over about two decades of scale, so they are rough.
'use strict';

(function (SF) {
  const D = SF.dimension = {};
  let px = null, py = null, timer = 0;

  // Least-squares slope of y against x.
  function slope(xs, ys) {
    const n = xs.length;
    if (n < 3) return NaN;
    let sx = 0, sy = 0, sxx = 0, sxy = 0;
    for (let i = 0; i < n; i++) { sx += xs[i]; sy += ys[i]; sxx += xs[i] * xs[i]; sxy += xs[i] * ys[i]; }
    return (n * sxy - sx * sy) / (n * sxx - sx * sx);
  }

  // World units per CSS pixel.
  const pixelWorld = () => (3.2 / SF.state.zoom) / Math.max(1, Math.min(window.innerWidth, window.innerHeight));

  // ---------- Escape-time: box counting of the boundary ----------
  function insideTest(t) {
    const S = SF.state;
    const maxIt = Math.min(S.maxIter, 1500);
    const jc = S.params[1] || {}, d = (S.params[5] || {}).d;
    if (t === 5 && !(d > 1)) return null;
    return (x0, y0) => {
      let zx, zy, kx, ky;
      if (t === 1) { zx = x0; zy = y0; kx = jc.cx; ky = jc.cy; } else { zx = 0; zy = 0; kx = x0; ky = y0; }
      for (let i = 0; i < maxIt; i++) {
        let x = zx, y = zy, nx, ny;
        if (t === 5) {
          const r = Math.hypot(x, y), a = Math.atan2(y, x), rd = Math.pow(r, d);
          nx = rd * Math.cos(d * a); ny = rd * Math.sin(d * a);
        } else {
          if (t === 2) { x = Math.abs(x); y = Math.abs(y); }
          nx = x * x - y * y; ny = 2 * x * y;
          if (t === 3) ny = -ny;
          if (t === 4) nx = Math.abs(nx);
        }
        zx = nx + kx; zy = ny + ky;
        if (zx * zx + zy * zy > 256) return false;
      }
      return true;
    };
  }

  function boxDimension(t, wx, wy) {
    const test = insideTest(t);
    if (!test) return null;
    const G = 128, h = pixelWorld();
    const S = SF.state, cosA = Math.cos(S.angle), sinA = Math.sin(S.angle);
    const inside = new Uint8Array(G * G);
    for (let j = 0; j < G; j++) {
      for (let i = 0; i < G; i++) {
        const u = (i - G / 2 + 0.5) * h, v = (j - G / 2 + 0.5) * h;
        inside[j * G + i] = test(wx + u * cosA - v * sinA, wy + u * sinA + v * cosA) ? 1 : 0;
      }
    }
    // Boundary pixels: inside, with an outside neighbor.
    const edge = new Uint8Array(G * G);
    let nEdge = 0;
    for (let j = 1; j < G - 1; j++) {
      for (let i = 1; i < G - 1; i++) {
        const k = j * G + i;
        if (inside[k] && (!inside[k - 1] || !inside[k + 1] || !inside[k - G] || !inside[k + G])) { edge[k] = 1; nEdge++; }
      }
    }
    if (nEdge < 24) return { text: 'no boundary here' };
    const xs = [], ys = [];
    for (let s = 1; s <= 16; s *= 2) {
      let boxes = 0;
      for (let j = 0; j < G; j += s) {
        for (let i = 0; i < G; i += s) {
          let hit = 0;
          for (let b = j; b < j + s && !hit; b++) for (let a = i; a < i + s; a++) if (edge[b * G + a]) { hit = 1; break; }
          boxes += hit;
        }
      }
      xs.push(Math.log(1 / s)); ys.push(Math.log(boxes));
    }
    return { dim: slope(xs, ys), what: 'boundary' };
  }

  // ---------- Point clouds: mass–radius dimension around the nearest point ----------
  function massRadius(pts, wx, wy) {
    if (!pts || pts.length < 2000) return null;
    const h = pixelWorld();
    const n = pts.length / 2;
    // Centers: up to 24 orbit points within 12 pixels of the pointer; the counts around them
    // are averaged (in logs), which steadies the estimate.
    const near = [], r12 = (12 * h) * (12 * h);
    for (let i = 0; i < n; i += 1) {
      const dx = pts[2 * i] - wx, dy = pts[2 * i + 1] - wy;
      if (dx * dx + dy * dy < r12) { near.push(i); if (near.length >= 4000) break; }
    }
    if (!near.length) return { text: 'move onto the attractor' };
    const centers = [];
    for (let k = 0; k < 24; k++) centers.push(near[Math.floor((k + 0.5) * near.length / 24)]);
    const radii = [];
    for (let k = 0; k < 9; k++) radii.push(0.25 * h * Math.pow(2, k));   // ¼ to 64 pixels
    const rMax2 = radii[radii.length - 1] ** 2;
    const sumLog = new Array(radii.length).fill(0), ok = new Array(radii.length).fill(0);
    // Points within reach of any center, gathered once.
    const pool = [];
    for (let i = 0; i < n; i++) {
      const dx = pts[2 * i] - wx, dy = pts[2 * i + 1] - wy;
      if (dx * dx + dy * dy <= (Math.sqrt(rMax2) + 12 * h) ** 2) pool.push(pts[2 * i], pts[2 * i + 1]);
    }
    for (const ci of centers) {
      const bx = pts[2 * ci], by = pts[2 * ci + 1];
      const counts = new Array(radii.length).fill(0);
      for (let i = 0; i < pool.length; i += 2) {
        const dx = pool[i] - bx, dy = pool[i + 1] - by, d2 = dx * dx + dy * dy;
        if (d2 > rMax2) continue;
        const d = Math.sqrt(d2);
        for (let k = radii.length - 1; k >= 0 && d <= radii[k]; k--) counts[k]++;
      }
      for (let k = 0; k < radii.length; k++) if (counts[k] >= 1) { sumLog[k] += Math.log(counts[k]); ok[k]++; }
    }
    const counts = radii.map((_, k) => (ok[k] === centers.length ? Math.exp(sumLog[k] / ok[k]) : 0));
    // Fit over five radii (four doublings), starting at the smallest with enough points:
    // smaller radii are noisy, larger ones run past the edges of the attractor.
    const k0 = counts.findIndex((c) => c >= 30);
    if (k0 < 0 || k0 + 5 > radii.length) return { text: 'too few points; zoom out' };
    const xs = [], ys = [];
    for (let k = k0; k < k0 + 5; k++) { xs.push(Math.log(radii[k])); ys.push(Math.log(counts[k])); }
    return { dim: slope(xs, ys), what: 'attractor' };
  }

  // Logistic map at the pointer's r: box-counting dimension of the attractor in x.
  // At the end of the period-doubling cascade (r∞ ≈ 3.5699456) it is about 0.538.
  function logisticDimension(r) {
    if (!(r > 0 && r <= 4)) return { text: 'r outside (0, 4]' };
    let x = 0.4;
    for (let i = 0; i < 50000; i++) x = r * x * (1 - x);
    const n = 300000, xs0 = new Float64Array(n);
    for (let i = 0; i < n; i++) { x = r * x * (1 - x); xs0[i] = x; }
    const xs = [], ys = [];
    for (let k = 6; k <= 14; k++) {
      const m = 1 << k, box = new Uint8Array(m + 1);
      let cnt = 0;
      for (let i = 0; i < n; i++) { const j = Math.floor(xs0[i] * m); if (!box[j]) { box[j] = 1; cnt++; } }
      xs.push(Math.log(m)); ys.push(Math.log(cnt));
    }
    const dim = slope(xs, ys);
    if (dim < 0.05) return { text: `periodic at r = ${r.toFixed(5)}: dimension 0` };
    return { dim: Math.min(dim, 1), what: `attractor at r = ${r.toFixed(5)}` };
  }

  function lyapunovAt(a, b) {
    const S = SF.state;
    const seq = SF.LYAP_SEQS[Math.round(S.params[21].q)] || 'AB';
    let x = 0.5, lam = 0, cnt = 0;
    const N = Math.max(S.maxIter, 400), warm = Math.floor(N / 5);
    for (let i = 0; i < N; i++) {
      const r = seq[i % seq.length] === 'B' ? b : a;
      if (i >= warm) { lam += Math.log(Math.max(Math.abs(r * (1 - 2 * x)), 1e-300)); cnt++; }
      x = r * x * (1 - x);
    }
    lam /= cnt;
    if (!Number.isFinite(lam)) return { text: 'outside the map' };
    return { text: `λ ≈ ${lam.toFixed(3)} (${lam < 0 ? 'order' : 'chaos'})` };
  }

  function compute() {
    const el = document.getElementById('hud-dim');
    if (!el) return;
    const S = SF.state, t = S.type;
    let res = null;
    if (px !== null && !SF.patternActive() && !(S.drosteLens && !SF.noAddOns())) {
      const w = SF.screenToWorld(px, py);
      if (t <= 5) res = boxDimension(t, w.x, w.y);
      else if (t === 16 || t === 24 || (t >= 18 && t <= 20)) res = massRadius(SF.ifs.points(), w.x, w.y);
      else if (t === 17) res = logisticDimension(w.x);
      else if (t === 21) res = lyapunovAt(w.x, w.y);
    }
    if (!res) { el.textContent = ''; el.classList.add('hidden'); return; }
    el.classList.remove('hidden');
    el.textContent = res.text || (Number.isFinite(res.dim) ? `dim ≈ ${res.dim.toFixed(2)} (${res.what})` : '');
    el.title = 'Estimated near the pointer; it changes from place to place and with the zoom.';
  }

  // Recompute after the pointer (or the view) has been still for a moment.
  D.schedule = function () {
    clearTimeout(timer);
    timer = setTimeout(compute, 180);
  };

  const onCanvas = (e) => e.target && (e.target.id === 'gl-canvas' || e.target.id === 'orbit-canvas');
  document.addEventListener('pointermove', (e) => { if (onCanvas(e)) { px = e.clientX; py = e.clientY; D.schedule(); } });
  document.addEventListener('pointerdown', (e) => { if (onCanvas(e)) { px = e.clientX; py = e.clientY; D.schedule(); } });
  document.documentElement.addEventListener('mouseleave', () => { px = null; D.schedule(); });

  // Called every frame: recompute only when what is under the pointer may have changed.
  let lastKey = '';
  D.frame = function () {
    const S = SF.state;
    if (S.interacting || px === null) return;
    const key = [S.type, S.cx, S.cy, S.zoom, S.angle, S.maxIter, JSON.stringify(S.params[S.type]),
      S.ifsPreset, S.kaleidoMode, S.drosteLens].join('|');
    if (key !== lastKey) { lastKey = key; D.schedule(); }
  };
})(window.SF);
