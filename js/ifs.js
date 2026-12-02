// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Francisco Ruiz. Part of Simple Fractal, free software under the GNU GPL v3 or later (see LICENSE).
// Simple Fractal — affine IFS / chaos game.
// The random walk (the expensive part) is computed once per set of maps and
// cached; panning and zooming only re-project the cached points. Coloring and
// lighting happen on the GPU with the same palettes as every other fractal.
'use strict';

(function (SF) {
  const I = SF.ifs = {};

  // Each row: prob, a, b, c, d, e, f   for   x' = a·x + b·y + e,  y' = c·x + d·y + f
  I.PRESETS = {
    fern: {
      label: 'Barnsley Fern (Classic Botanical)', view: [0.35, 5.2, 0.48], warp: 0,
      maps: [[0.01, 0, 0, 0, 0.16, 0, 0], [0.85, 0.85, 0.04, -0.04, 0.85, 0, 1.6],
        [0.07, 0.20, -0.26, 0.23, 0.22, 0, 1.6], [0.07, -0.15, 0.28, 0.26, 0.24, 0, 0.44]]
    },
    fern_curled: {
      label: 'Barnsley Fern (Curled Frond)', view: [0.35, 5.2, 0.48], warp: 0.28,
      maps: [[0.02, 0, 0, 0, 0.20, 0, 0], [0.82, 0.84, 0.08, -0.08, 0.84, 0, 1.5],
        [0.08, 0.22, -0.28, 0.25, 0.20, 0, 1.5], [0.08, -0.18, 0.26, 0.24, 0.22, 0, 0.44]]
    },
    dragon: {
      label: 'Heighway Dragon (Twin Fold)', view: [0.42, 0.18, 1.45], warp: 0,
      maps: [[0.5, 0.5, -0.5, 0.5, 0.5, 0, 0], [0.5, -0.5, -0.5, 0.5, -0.5, 1, 0]]
    },
    maple: {
      label: 'Maple Leaf IFS', view: [0, 0, 1.35], warp: 0,
      maps: [[0.10, 0.14, 0.01, 0, 0.51, -0.08, 1.31], [0.35, 0.10, -0.14, 0.20, 0.10, 0.12, 2.50],
        [0.35, 0.43, 0.52, -0.45, 0.50, 1.40, 0.78], [0.20, 0.78, -0.03, 0.03, 0.78, 0.10, 1.72]]
    },
    sierpinski_chaos: {
      label: 'Sierpinski Chaos Triangle', view: [0, 0.15, 1.25], warp: 0,
      maps: [[0.34, 0.5, 0, 0, 0.5, 0, 0.5], [0.33, 0.5, 0, 0, 0.5, -0.433013, -0.25],
        [0.33, 0.5, 0, 0, 0.5, 0.433013, -0.25]]
    },
    swirl_flame: {
      label: 'Swirl Flame (Nonlinear IFS)', view: [0, 0, 1.35], warp: 0.65,
      maps: [[0.45, 0.58, -0.32, 0.32, 0.58, 0.25, 0.15], [0.35, -0.48, -0.25, 0.25, -0.48, -0.35, 0.20],
        [0.20, 0.35, 0.35, -0.35, 0.35, 0, -0.45]]
    },
    latin_cross: {
      label: 'Latin Cross of Five Crosses', view: [0, 1.5, 0.9], warp: 0,
      maps: [[0.2, 1 / 3, 0, 0, 1 / 3, 0, 0], [0.2, -1 / 3, 0, 0, -1 / 3, 0, 2], [0.2, 0, -1 / 3, 1 / 3, 0, 0, 2],
        [0.2, 0, 1 / 3, -1 / 3, 0, 0, 2], [0.2, 1 / 3, 0, 0, 1 / 3, 0, 2]]
    },
    handkerchief_flame: {
      label: 'Handkerchief Flame (Nonlinear IFS)', view: [0, 0, 1.15], warp: 0.55,
      maps: [[0.34, 0.48, 0.18, -0.18, 0.48, 0.40, 0.30], [0.33, 0.45, -0.22, 0.22, 0.45, -0.42, 0.25],
        [0.33, -0.42, -0.15, 0.15, -0.42, 0, -0.45]]
    }
  };

  I.formatMaps = (maps) => maps.map((row) => row.map((v) => SF.trimNum(v, 6)).join(', ')).join('\n');

  I.parseMaps = function (text) {
    const lines = (text || '').split(/\r?\n/).map((s) => s.trim()).filter((s) => s && !s.startsWith('#'));
    const out = [];
    for (const line of lines) {
      const nums = line.replace(/^[[(]|[\])]$/g, '').split(/[,\s]+/).filter(Boolean).map(Number);
      if (nums.length !== 7 || nums.some((n) => !Number.isFinite(n))) {
        return { ok: false, error: `Line "${line}" needs exactly 7 numbers: prob, a, b, c, d, e, f.` };
      }
      out.push([Math.max(0.001, nums[0]), ...nums.slice(1)]);
    }
    if (!out.length) return { ok: false, error: 'At least one affine map is needed.' };
    const sum = out.reduce((s, r) => s + r[0], 0);
    for (const r of out) r[0] /= sum;
    // Warn about maps that expand areas (|det| ≥ 1): the walk may fly away.
    const bad = out.findIndex((r) => Math.abs(r[1] * r[4] - r[2] * r[3]) >= 1);
    return { ok: true, maps: out, warning: bad >= 0 ? `Map ${bad + 1} does not shrink areas (|ad − bc| ≥ 1), so the picture may blow up.` : '' };
  };

  // ---------------- Cached random walk ----------------
  let points = null;   // Float32Array [x0, y0, x1, y1, ...]
  let pointsKey = '';

  // Orbit of a 2D attractor map (Hénon, Clifford, de Jong), cached like the IFS walk.
  function ensureAttractor() {
    const S = SF.state, t = S.type, p = S.params[t];
    const n = 1500000;
    const key = 'att|' + t + '|' + JSON.stringify(p);
    if (key === pointsKey && points) return;
    pointsKey = key;
    points = new Float32Array(2 * n);
    const { a, b } = p, c = p.c || 0, d = p.d || 0;
    let x = 0.1, y = 0.1, kept = 0, guard = 0;
    for (let i = -1000; kept < n; i++) {
      if (++guard > 4 * n) break;   // keeps escaping (e.g. Hénon outside its range): give up
      let nx, ny;
      if (t === 18) { nx = 1 - a * x * x + y; ny = b * x; }
      else if (t === 19) { nx = Math.sin(a * y) + c * Math.cos(a * x); ny = Math.sin(b * x) + d * Math.cos(b * y); }
      else { nx = Math.sin(a * y) - Math.cos(b * x); ny = Math.sin(c * x) - Math.cos(d * y); }
      if (!(Math.abs(nx) < 1e4 && Math.abs(ny) < 1e4)) { nx = 0.1 * Math.random(); ny = 0.1 * Math.random(); i = -1000; }   // escaped: restart
      x = nx; y = ny;
      if (i >= 0) { points[2 * kept] = x; points[2 * kept + 1] = y; kept++; }
    }
    if (kept < n) points = points.subarray(0, 2 * kept);
  }

  // Bifurcation diagram: for each r across the view, iterate the logistic map past its
  // transient and plot the values it keeps visiting. Recomputed for every view, so zooming
  // into the cascade stays sharp.
  function bifurcation(plot, rMin, rMax, cols, perCol) {
    const lo = Math.max(rMin, 0), hi = Math.min(rMax, 4);
    if (hi <= lo) return;
    const warm = 400 + Math.round(60 * Math.log2(1 + SF.state.zoom));
    for (let j = 0; j < cols; j++) {
      const r = lo + (hi - lo) * (j + Math.random()) / cols;
      let x = 0.5 + 0.1 * Math.random();
      for (let i = 0; i < warm; i++) x = r * x * (1 - x);
      for (let i = 0; i < perCol; i++) { x = r * x * (1 - x); plot(r, x); }
    }
  }

  // The current family's points (IFS walk or attractor orbit), for the dimension readout.
  I.points = function () {
    const t = SF.state.type;
    if (t === 24) return SF.turtle.points();
    if (t === 16) ensurePoints();
    else if (t >= 18 && t <= 20) ensureAttractor();
    else return null;
    return points;
  };

  function ensurePoints() {
    const S = SF.state;
    const n = Math.round(S.ifsPointsM * 1e6);
    const key = JSON.stringify(S.ifsMaps) + '|' + S.ifsWarp + '|' + n + '|' + S.ifsSeed;
    if (key === pointsKey && points) return;
    pointsKey = key;
    points = new Float32Array(2 * n);

    const maps = S.ifsMaps;
    const cdf = [];
    let run = 0;
    for (const m of maps) { run += m[0]; cdf.push(run); }
    cdf[cdf.length - 1] = 1;

    let s = (S.ifsSeed >>> 0) || 1;  // xorshift32, deterministic so the image does not flicker
    const rand = () => {
      s ^= s << 13; s ^= s >>> 17; s ^= s << 5;
      return (s >>> 0) / 4294967296;
    };
    const warp = S.ifsWarp;
    let x = 0, y = 0;
    for (let i = -24; i < n; i++) {   // 24 warm-up steps so the walk lands on the attractor
      const r = rand();
      let k = 0;
      while (k < cdf.length - 1 && r > cdf[k]) k++;
      const m = maps[k];
      let nx = m[1] * x + m[2] * y + m[5];
      let ny = m[3] * x + m[4] * y + m[6];
      if (Math.abs(warp) > 1e-4) { // flame "swirl" after the linear step
        const r2 = nx * nx + ny * ny;
        const ang = Math.atan2(ny, nx) + warp * 1.4 / (1 + r2 * 0.6);
        const mag = Math.sqrt(r2) * (1 + warp * 0.14 * Math.sin(ny * 2.5));
        nx = mag * Math.cos(ang);
        ny = mag * Math.sin(ang);
      }
      if (!(Math.abs(nx) < 1e5 && Math.abs(ny) < 1e5)) { nx = 0; ny = 0; } // diverging maps: restart
      x = nx; y = ny;
      if (i >= 0) { points[2 * i] = x; points[2 * i + 1] = y; }
    }
  }

  let dens = null, densW = 0, densH = 0, densKey = '';

  // Count hits per cell on a grid of the given size and upload it as a texture.
  I.updateDensity = function (canvasW, canvasH, quality = 0.75) {
    const S = SF.state;
    const bif = S.type === 17, moire = S.type === 22, turtle = S.type === 24;
    if (S.type === 16) ensurePoints(); else if (!bif && !moire && !turtle) ensureAttractor();
    const bw = Math.max(64, Math.round(canvasW * quality));
    const bh = Math.max(64, Math.round(canvasH * quality));
    // Color-only changes (palette, phase animation, lighting) reuse the last grid.
    const key = [bif ? 'bif' : moire ? 'moire|' + JSON.stringify(S.params[22]) : turtle ? 'turtle|' + SF.turtle.key() : pointsKey, S.cx, S.cy, S.zoom, S.angle, bw, bh, SF.rough()].join('|');
    if (key === densKey) return;
    densKey = key;
    if (!dens || densW !== bw || densH !== bh) {
      dens = new Float32Array(bw * bh);
      densW = bw; densH = bh;
    } else dens.fill(0);

    if (turtle) {                     // the L-system curve is drawn straight into the grids
      SF.turtle.fill(dens, bw, bh, canvasW);
      SF.renderer.setDensity(dens, bw, bh);
      SF.renderer.setPath(SF.turtle.pathGrid(), bw, bh);
      const inf = SF.turtle.info, el = document.getElementById('turtle-info');
      if (el) {
        const err = SF.turtle.error && Math.round(S.params[24].a) === SF.turtle.CUSTOM;
        el.textContent = err ? SF.turtle.error : `Iteration ${inf.n}${inf.n < inf.req ? ' of ' + inf.req + ' (the most that fits)' : ''}, ${inf.segs.toLocaleString('en-US')} line segments.`;
        el.classList.toggle('status-error', !!err);
      }
      return;
    }
    if (moire) {                      // dot layers fill the grid directly (values 0..1)
      SF.moire.fill(dens, bw, bh);
      SF.renderer.setDensity(dens, bw, bh);
      return;
    }
    const span = 3.2 / S.zoom;
    const cosA = Math.cos(S.angle), sinA = Math.sin(S.angle);
    const inv = 1 / span, m = Math.min(bw, bh);
    const cx = S.cx, cy = S.cy, hw = 0.5 * bw, hh = 0.5 * bh;
    const plot = (px, py) => {
      const dx = px - cx, dy = py - cy;
      const sx = Math.floor(hw + (dx * cosA + dy * sinA) * inv * m);
      const sy = Math.floor(hh - (-dx * sinA + dy * cosA) * inv * m);
      if (sx >= 0 && sx < bw && sy >= 0 && sy < bh) dens[sy * bw + sx] += 1;
    };
    if (bif) {
      // The r range the (possibly turned) view covers: the x extent of its corners.
      let r0 = Infinity, r1 = -Infinity;
      for (const [u, v] of [[-hw, -hh], [hw, -hh], [-hw, hh], [hw, hh]]) {
        const rx = cx + span * (u * cosA - v * sinA) / m;
        r0 = Math.min(r0, rx); r1 = Math.max(r1, rx);
      }
      const cols = 3 * bw;
      bifurcation(plot, r0, r1, cols, SF.rough() ? 120 : 600);
    } else {
      const total = points.length / 2;
      const count = SF.rough() ? Math.min(total, 400000) : total;
      for (let i = 0; i < count; i++) plot(points[2 * i], points[2 * i + 1]);
    }
    let max = 1;
    for (let k = 0; k < dens.length; k++) if (dens[k] > max) max = dens[k];
    const logMax = Math.log(max + 1);
    for (let k = 0; k < dens.length; k++) dens[k] = dens[k] > 0 ? Math.log(dens[k] + 1) / logMax : 0;
    SF.renderer.setDensity(dens, bw, bh);
  };

  I.invalidate = () => { densKey = ''; };

  I.reseed = function () {
    SF.state.ifsSeed = (SF.state.ifsSeed * 1664525 + 1013904223) >>> 0;
  };
})(window.SF);
