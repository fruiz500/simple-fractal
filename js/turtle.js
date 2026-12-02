// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Francisco Ruiz. Part of Simple Fractal, free software under the GNU GPL v3 or later (see LICENSE).
// Simple Fractal — turtle graphics: L-systems.
// A short string is rewritten again and again by substitution rules, then a "turtle" reads the result:
// F = step forward drawing a line, + / − = turn left / right, [ = remember the place, ] = return to it
// (that is how branches grow). The curve is made on the CPU, fitted to the window, and drawn into the same
// kind of grid as the IFS family; the GPU colors it by how far along the path each piece is.
// This file is loaded before state.js, because the family list needs the system names.
'use strict';
window.SF = window.SF || {};

(function (SF) {
  const T = SF.turtle = {};

  // n: a good number of iterations. start: heading in degrees (0 = east, 90 = up). draw: letters that draw.
  T.SYSTEMS = [
    { label: 'Koch Snowflake', axiom: 'F++F++F', rules: { F: 'F-F++F-F' }, angle: 60, n: 5 },
    { label: 'Quadratic Koch Island', axiom: 'F+F+F+F', rules: { F: 'F+F-F-FF+F+F-F' }, angle: 90, n: 3 },
    { label: 'Heighway Dragon', axiom: 'FX', rules: { X: 'X+YF+', Y: '-FX-Y' }, angle: 90, n: 13 },
    { label: 'Terdragon', axiom: 'F', rules: { F: 'F+F-F' }, angle: 120, n: 9 },
    { label: 'Lévy C Curve', axiom: 'F', rules: { F: '+F--F+' }, angle: 45, n: 13 },
    { label: 'Hilbert Curve', axiom: 'A', rules: { A: '+BF-AFA-FB+', B: '-AF+BFB+FA-' }, angle: 90, n: 6 },
    { label: 'Peano Curve', axiom: 'F', rules: { F: 'F+F-F-F-F+F+F+F-F' }, angle: 90, n: 4 },
    { label: 'Gosper (Flowsnake)', axiom: 'A', rules: { A: 'A-B--B+A++AA+B-', B: '+A-BB--B-A++A+B' }, angle: 60, n: 4, draw: 'AB' },
    { label: 'Sierpinski Arrowhead', axiom: 'A', rules: { A: 'B-A-B', B: 'A+B+A' }, angle: 60, n: 7, draw: 'AB' },
    { label: 'Sierpinski Triangle', axiom: 'F-G-G', rules: { F: 'F-G+F+G-F', G: 'GG' }, angle: 120, n: 6 },
    { label: 'Crystal', axiom: 'F+F+F+F', rules: { F: 'FF+F++F+F' }, angle: 90, n: 4 },
    { label: 'Fractal Plant', axiom: 'X', rules: { X: 'F+[[X]-X]-F[-FX]+X', F: 'FF' }, angle: 25, start: 90, n: 5 },
    { label: 'Bushy Tree', axiom: 'F', rules: { F: 'FF+[+F-F-F]-[-F+F+F]' }, angle: 22.5, start: 90, n: 4 },
    { label: 'Binary Tree', axiom: 'F', rules: { F: 'F[+F]F[-F]F' }, angle: 25.7, start: 90, n: 5 },
    { label: 'Seaweed', axiom: 'F', rules: { F: 'FF-[-F+F+F]+[+F-F-F]' }, angle: 22.5, start: 90, n: 4 },
    { label: 'Custom (Your Rules)', custom: true, n: 5 }
  ];
  T.NAMES = T.SYSTEMS.map((s) => s.label);
  T.CUSTOM = T.SYSTEMS.length - 1;

  T.DEFAULT_TEXT = '# Turtle rules. F draws a step, + and - turn, [ ] start and end a branch.\n' +
    'axiom: F--F--F\nangle: 60\nF -> F+F--F+F\n';

  const MAX_CHARS = 1500000;       // longest string drawn (about this many segments)
  const TWO_MINUS = /−/g;     // accept a typographic minus

  // ---------------- Custom systems ----------------
  // Lines: "axiom: …", "angle: …", "start: …" (heading, degrees), "draw: …" (letters that draw, default FG),
  // "X -> …" (a rule; "=" also works), "# …" (comment).
  T.parse = function (text) {
    const sys = { axiom: '', rules: {}, angle: 90, start: 0, draw: 'FG', n: 5, label: 'Custom' };
    let any = false;
    for (let raw of String(text || '').split(/\r?\n/)) {
      raw = raw.replace(TWO_MINUS, '-').trim();
      if (!raw || raw[0] === '#') continue;
      let m;
      if ((m = /^axiom\s*[:=]\s*(\S+)$/i.exec(raw))) sys.axiom = m[1];
      else if ((m = /^angle\s*[:=]\s*(-?[\d.]+)$/i.exec(raw))) sys.angle = parseFloat(m[1]);
      else if ((m = /^start\s*[:=]\s*(-?[\d.]+)$/i.exec(raw))) sys.start = parseFloat(m[1]);
      else if ((m = /^draw\s*[:=]\s*(\S+)$/i.exec(raw))) sys.draw = m[1];
      else if ((m = /^(\S)\s*(?:->|=|→)\s*(\S*)$/.exec(raw))) {
        if (m[2].length > 600) return { ok: false, error: `The rule for ${m[1]} is longer than 600 characters.` };
        sys.rules[m[1]] = m[2]; any = true;
      } else return { ok: false, error: `Line "${raw}" is not an axiom, angle, start, draw or rule (like F -> F+F-F).` };
    }
    if (!sys.axiom) return { ok: false, error: 'Add a line such as  axiom: F' };
    if (sys.axiom.length > 300) return { ok: false, error: 'The axiom is longer than 300 characters.' };
    if (!Number.isFinite(sys.angle) || Math.abs(sys.angle) < 0.01) return { ok: false, error: 'Add a line such as  angle: 90' };
    if (!any) return { ok: false, error: 'Add at least one rule, such as  F -> F+F-F' };
    return { ok: true, sys };
  };

  // The rules of a built-in system in the same text form the Rules box takes.
  function toText(s) {
    const L = ['# ' + s.label, 'axiom: ' + s.axiom, 'angle: ' + s.angle];
    if (s.start) L.push('start: ' + s.start);
    if (s.draw) L.push('draw: ' + s.draw);
    for (const [k, v] of Object.entries(s.rules)) L.push(k + ' -> ' + v);
    return L.join('\n') + '\n';
  }
  // What the Rules box shows for the chosen system.
  T.currentText = function () {
    const a = Math.round(SF.state.params[24].a), s = T.SYSTEMS[Math.max(0, Math.min(T.SYSTEMS.length - 1, a))];
    return s.custom ? SF.state.turtleCustom : toText(s);
  };

  let customKey = '', customSys = null, customErr = '';
  function currentSystem() {
    const S = SF.state, a = Math.round(S.params[24].a);
    const s = T.SYSTEMS[Math.max(0, Math.min(T.SYSTEMS.length - 1, a))];
    if (!s.custom) return Object.assign({ draw: 'FG', start: 0 }, s);
    if (customKey !== S.turtleCustom) {
      customKey = S.turtleCustom;
      const r = T.parse(S.turtleCustom);
      customSys = r.ok ? r.sys : null;
      customErr = r.ok ? '' : r.error;
    }
    T.error = customErr;
    return customSys || Object.assign({ draw: 'FG', start: 0 }, T.SYSTEMS[0]);
  }
  T.system = currentSystem;
  T.error = '';

  // ---------------- Rewriting and drawing ----------------
  let strKey = '', strVal = '', strN = 0;
  function expand(sys, nReq) {
    const key = [Math.round(SF.state.params[24].a), nReq, sys.axiom, JSON.stringify(sys.rules)].join('|');
    if (key === strKey) return;
    strKey = key;
    let s = sys.axiom, used = 0;
    for (let i = 0; i < nReq; i++) {
      let len = 0;
      for (let k = 0; k < s.length; k++) { const r = sys.rules[s[k]]; len += r === undefined ? 1 : r.length; }
      if (len > MAX_CHARS) break;
      const parts = new Array(s.length);
      for (let k = 0; k < s.length; k++) { const r = sys.rules[s[k]]; parts[k] = r === undefined ? s[k] : r; }
      s = parts.join('');
      used = i + 1;
    }
    strVal = s; strN = used;
  }

  let segKey = '', segs = null, segCount = 0;
  T.info = { n: 0, req: 0, segs: 0 };
  function build() {
    const S = SF.state, p = S.params[24];
    const sys = currentSystem();
    const nReq = Math.round(p.n);
    const key = [Math.round(p.a), nReq, p.t, sys.axiom, JSON.stringify(sys.rules), sys.angle, sys.start, sys.draw].join('|');
    if (key === segKey && segs) return;
    expand(sys, nReq);
    segKey = key;
    const s = strVal, draws = sys.draw;
    let cnt = 0;
    for (let k = 0; k < s.length; k++) if (draws.indexOf(s[k]) >= 0) cnt++;
    segs = new Float32Array(Math.max(4, cnt * 4));
    const turn = (sys.angle + p.t) * Math.PI / 180;
    let h = sys.start * Math.PI / 180, ch = Math.cos(h), sh = Math.sin(h);
    let x = 0, y = 0, o = 0;
    const stack = [];
    let x0 = 1e30, x1 = -1e30, y0 = 1e30, y1 = -1e30;
    for (let k = 0; k < s.length; k++) {
      const c = s[k];
      if (draws.indexOf(c) >= 0) {
        segs[o++] = x; segs[o++] = y;
        x += ch; y += sh;
        segs[o++] = x; segs[o++] = y;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      } else if (c === '+') { h += turn; ch = Math.cos(h); sh = Math.sin(h); }
      else if (c === '-') { h -= turn; ch = Math.cos(h); sh = Math.sin(h); }
      else if (c === '|') { h += Math.PI; ch = Math.cos(h); sh = Math.sin(h); }
      else if (c === '[') stack.push(x, y, h);
      else if (c === ']') { if (stack.length) { h = stack.pop(); y = stack.pop(); x = stack.pop(); ch = Math.cos(h); sh = Math.sin(h); } }
      else if ((c === 'f' || c === 'g') && draws.indexOf(c) < 0) { x += ch; y += sh; }
    }
    segCount = cnt;
    // Fit the curve in the window at the default view: centered, its longer side 2.6 world units.
    if (cnt) {
      const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, k = 2.6 / Math.max(x1 - x0, y1 - y0, 1e-6);
      for (let i = 0; i < o; i += 2) { segs[i] = (segs[i] - cx) * k; segs[i + 1] = (segs[i + 1] - cy) * k; }
    }
    T.info = { n: strN, req: nReq, segs: cnt };
  }

  T.key = () => {
    const S = SF.state, p = S.params[24];
    return [p.a, p.n, p.t, p.w, Math.round(p.a) === T.CUSTOM ? S.turtleCustom : ''].join('|');
  };

  // About a million points spread evenly along the curve, for the dimension readout (it needs many points).
  T.points = function () {
    build();
    const sub = Math.max(1, Math.min(200, Math.ceil(1000000 / Math.max(segCount, 1))));
    const step = Math.max(1, Math.floor(segCount * sub / 1500000));
    const n = Math.floor(segCount / step) * sub;
    const pts = new Float32Array(2 * n);
    let o = 0;
    for (let i = 0; i + step <= segCount && o < 2 * n; i += step) {
      const b = i * 4;
      for (let k = 0; k < sub; k++) {
        const u = (k + 0.5) / sub;
        pts[o++] = segs[b] + (segs[b + 2] - segs[b]) * u; pts[o++] = segs[b + 1] + (segs[b + 3] - segs[b + 1]) * u;
      }
    }
    return o === pts.length ? pts : pts.subarray(0, o);
  };

  // ---------------- Drawing into the grids ----------------
  // dens: 0 outside lines, up to 1 on a line's axis (a round profile, so the GPU can shade it like a tube).
  // path: how far along the curve (0..1) times dens, so that blending two cells keeps the right color.
  let pathBuf = null;
  T.pathGrid = () => pathBuf;
  T.fill = function (dens, bw, bh, canvasW) {
    const S = SF.state, p = S.params[24];
    build();
    if (!pathBuf || pathBuf.length !== dens.length) pathBuf = new Float32Array(dens.length); else pathBuf.fill(0);
    const path = pathBuf;
    const n = segCount;
    if (!n) return;
    const span = 3.2 / S.zoom, cosA = Math.cos(S.angle), sinA = Math.sin(S.angle);
    const inv = 1 / span, m = Math.min(bw, bh), cx = S.cx, cy = S.cy, hw = 0.5 * bw, hh = 0.5 * bh;
    const rad = Math.max(0.7, 0.5 * p.w * bw / Math.max(canvasW, 1));   // line half-width in grid cells
    const reach = rad + 0.9, R = Math.ceil(reach);
    const sc = inv * m;
    const step = 0.6;
    for (let i = 0; i < n; i++) {
      const o = i * 4;
      let dx = segs[o] - cx, dy = segs[o + 1] - cy;
      const ax = hw + (dx * cosA + dy * sinA) * sc, ay = hh - (-dx * sinA + dy * cosA) * sc;
      dx = segs[o + 2] - cx; dy = segs[o + 3] - cy;
      const bx = hw + (dx * cosA + dy * sinA) * sc, by = hh - (-dx * sinA + dy * cosA) * sc;
      if ((ax < -R && bx < -R) || (ax > bw + R && bx > bw + R) || (ay < -R && by < -R) || (ay > bh + R && by > bh + R)) continue;
      const len = Math.hypot(bx - ax, by - ay);
      const k = Math.max(1, Math.ceil(len / step));
      const tpath = i / n;
      for (let j = 0; j < k; j++) {
        const u = j / k, px = ax + (bx - ax) * u, py = ay + (by - ay) * u;
        const ix = Math.floor(px), iy = Math.floor(py);
        for (let yy = iy - R + 1; yy <= iy + R; yy++) {
          if (yy < 0 || yy >= bh) continue;
          const ddy = yy + 0.5 - py;
          for (let xx = ix - R + 1; xx <= ix + R; xx++) {
            if (xx < 0 || xx >= bw) continue;
            const ddx = xx + 0.5 - px, d = Math.sqrt(ddx * ddx + ddy * ddy);
            if (d >= reach) continue;
            const v = 1 - (d * d) / (reach * reach);
            const idx = yy * bw + xx;
            if (v > dens[idx]) { dens[idx] = v; path[idx] = tpath * v; }
          }
        }
      }
    }
  };
})(window.SF);
