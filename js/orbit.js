// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Francisco Ruiz. Part of Simple Fractal, free software under the GNU GPL v3 or later (see LICENSE).
// Simple Fractal — orbit viewer. Tap a point to draw its sequence z₀, z₁, z₂, …
// (computed on the CPU in double precision) on a transparent overlay canvas.
'use strict';

(function (SF) {
  const O = SF.orbit = {};
  let canvas = null, ctx = null;

  O.init = function (cv) {
    canvas = cv;
    ctx = cv.getContext('2d');
  };

  // Complex power with real exponent.
  function cpow(x, y, d) {
    const r2 = x * x + y * y;
    if (r2 < 1e-300) return [0, 0];
    const r = Math.pow(r2, 0.5 * d), a = Math.atan2(y, x) * d;
    return [r * Math.cos(a), r * Math.sin(a)];
  }

  // Returns { pts: [[x,y],...], escapedAt: n or -1 }
  O.compute = function (px, py) {
    const S = SF.state;
    const t = S.type;
    const prm = S.params[t];
    const maxN = Math.min(S.maxIter, 1000);
    let x, y, kx, ky, prevX = 0, prevY = 0;
    if (t === 1) { x = px; y = py; kx = prm.cx; ky = prm.cy; }
    else if (t === 6) { x = py; y = px; kx = prm.cx; ky = prm.cy; }
    else { x = 0; y = 0; kx = px; ky = py; }
    const pts = [[x, y]];
    let escapedAt = -1;
    for (let n = 1; n <= maxN; n++) {
      let nx, ny;
      if (t === 2) { const ax = Math.abs(x), ay = Math.abs(y); nx = ax * ax - ay * ay + kx; ny = 2 * ax * ay + ky; }
      else if (t === 3) { nx = x * x - y * y + kx; ny = -2 * x * y + ky; }
      else if (t === 4) { nx = Math.abs(x * x - y * y) + kx; ny = 2 * x * y + ky; }
      else if (t === 5) { const p = cpow(x, y, prm.d); nx = p[0] + kx; ny = p[1] + ky; }
      else if (t === 6) { nx = x * x - y * y + kx + prm.p * prevX; ny = 2 * x * y + ky + prm.p * prevY; prevX = x; prevY = y; }
      else { nx = x * x - y * y + kx; ny = 2 * x * y + ky; }
      x = nx; y = ny;
      pts.push([x, y]);
      if (x * x + y * y > 256) { escapedAt = n; break; }
    }
    return { pts, escapedAt };
  };

  // Smallest p ≤ 32 with z_N ≈ z_(N−p): the orbit has settled into a p-cycle.
  function findPeriod(pts) {
    const N = pts.length - 1;
    if (N < 64) return 0;
    const [ax, ay] = pts[N];
    const tol = 1e-7 * (1 + Math.hypot(ax, ay));
    for (let p = 1; p <= 32; p++) {
      const [bx, by] = pts[N - p];
      if (Math.hypot(ax - bx, ay - by) < tol) return p;
    }
    return 0;
  }

  O.supported = () => !!SF.family().orbit;

  O.draw = function () {
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const W = Math.round(window.innerWidth * dpr), H = Math.round(window.innerHeight * dpr);
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const S = SF.state;
    if (!S.orbit || !S.orbitPt || !O.supported()) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const { pts, escapedAt } = O.compute(S.orbitPt.x, S.orbitPt.y);
    const scr = pts.map(([x, y]) => SF.worldToScreen(x, y));
    const limit = 4 * Math.max(window.innerWidth, window.innerHeight);
    const shown = Math.min(scr.length, 400);

    ctx.lineJoin = 'round';
    for (const pass of [0, 1]) {
      ctx.beginPath();
      let started = false;
      for (let i = 0; i < shown; i++) {
        const p = scr[i];
        if (Math.abs(p.x) > limit || Math.abs(p.y) > limit) { started = false; continue; }
        if (!started) { ctx.moveTo(p.x, p.y); started = true; } else ctx.lineTo(p.x, p.y);
      }
      ctx.strokeStyle = pass === 0 ? 'rgba(0,0,0,0.6)' : 'rgba(255,255,255,0.9)';
      ctx.lineWidth = pass === 0 ? 3.2 : 1.4;
      ctx.stroke();
    }
    for (let i = 0; i < shown; i++) {
      const p = scr[i];
      if (Math.abs(p.x) > limit || Math.abs(p.y) > limit) continue;
      ctx.beginPath();
      ctx.arc(p.x, p.y, i === 0 ? 5 : 2.6, 0, 2 * Math.PI);
      ctx.fillStyle = i === 0 ? '#facc15' : (escapedAt > 0 && i === scr.length - 1 ? '#fb7185' : '#ffffff');
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = '#000';
      ctx.stroke();
    }

    // Caption next to the tapped point
    const tap = SF.worldToScreen(S.orbitPt.x, S.orbitPt.y);
    let msg;
    if (escapedAt > 0) msg = `Escapes: |z| > 16 at step n = ${escapedAt}`;
    else {
      const per = findPeriod(pts);
      msg = per === 1 ? `Bounded: converges to a fixed point`
        : per > 1 ? `Bounded: settles into a cycle of period ${per}`
          : `Bounded for ${pts.length - 1} steps`;
    }
    const label = `${S.type === 1 || S.type === 6 ? 'z₀' : 'c'} = ${S.orbitPt.x.toFixed(5)} ${S.orbitPt.y < 0 ? '−' : '+'} ${Math.abs(S.orbitPt.y).toFixed(5)}i · ${msg}`;
    ctx.font = '600 12px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    const tw = ctx.measureText(label).width;
    let lx = tap.x + 12, ly = tap.y - 14;
    lx = SF.clamp(lx, 6, window.innerWidth - tw - 16);
    ly = SF.clamp(ly, 22, window.innerHeight - 8);
    ctx.fillStyle = 'rgba(7,11,20,0.78)';
    ctx.fillRect(lx - 6, ly - 15, tw + 12, 21);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(label, lx, ly);
  };
})(window.SF);
