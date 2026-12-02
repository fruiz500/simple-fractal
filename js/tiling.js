// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Francisco Ruiz. Part of Simple Fractal, free software under the GNU GPL v3 or later (see LICENSE).
// Simple Fractal — aperiodic tilings for the kaleidoscope add-on.
//
// Each tiling is a generator that returns the tiles covering a disk. Everything
// after that (placing the tiles on screen, drawing their ID map, looking a tile
// up per pixel) is shared, so a new tiling only needs a new generator.
//
// A generator gets (cx, cy, R) in "tile units" (the edge length of the tiles is 1)
// and returns tiles of the form
//   { type, cx, cy, ang, mirror, pts: [x0, y0, x1, y1, ...] }
// where (cx, cy, ang, mirror) is the tile's local frame: the fractal patch
// shown inside the tile is rotated by `ang` (and flipped when `mirror` is 1).
// The polygon `pts` must be convex or at least star-shaped about its first
// triangulation fan, because it is drawn as a fan from its first vertex.
'use strict';

(function (SF) {
  const T = SF.tiling = {};

  // ---------------- de Bruijn's multigrid (dual) method ----------------
  // n families of parallel grid lines, family j perpendicular to
  // e_j = (cos(j·step), sin(j·step)), lines at x·e_j + γ_j = integer.
  // Every crossing of two lines becomes one rhombus whose four corners are
  // Σ K_j e_j, where K_j is the integer cell index of the crossing point in
  // family j (the two crossing families take both of their neighboring values).
  // Penrose rhombs: n = 5, step = 72°, Σγ = 0. Ammann–Beenker: n = 4, step = 45°.
  function multigrid(spec, tx, ty, R) {
    const { n, step, gamma } = spec;
    const ex = [], ey = [];
    for (let j = 0; j < n; j++) { ex.push(Math.cos(j * step)); ey.push(Math.sin(j * step)); }
    const half = n / 2;                       // Σ e_j e_jᵀ = (n/2) I: tile position ≈ (n/2)·grid position
    const xc = tx / half, yc = ty / half;     // grid-space center of the disk
    const Rx = (R + n + 3) / half + 1;        // grid-space radius that surely covers the disk
    const tiles = [];
    const K = new Array(n);
    for (let r = 0; r < n - 1; r++) {
      for (let s = r + 1; s < n; s++) {
        const det = ex[r] * ey[s] - ey[r] * ex[s];
        if (Math.abs(det) < 1e-9) continue;
        const cr = xc * ex[r] + yc * ey[r] + gamma[r];
        const cs = xc * ex[s] + yc * ey[s] + gamma[s];
        const d = Math.min(s - r, n - (s - r));   // how far apart the two families are
        for (let kr = Math.ceil(cr - Rx); kr <= Math.floor(cr + Rx); kr++) {
          const br = kr - gamma[r];
          for (let ks = Math.ceil(cs - Rx); ks <= Math.floor(cs + Rx); ks++) {
            const bs = ks - gamma[s];
            const x = (br * ey[s] - bs * ey[r]) / det;
            const y = (ex[r] * bs - ex[s] * br) / det;
            if ((x - xc) * (x - xc) + (y - yc) * (y - yc) > Rx * Rx) continue;
            let bx = 0, by = 0;
            for (let j = 0; j < n; j++) {
              if (j === r || j === s) continue;
              K[j] = Math.ceil(x * ex[j] + y * ey[j] + gamma[j]);
              bx += K[j] * ex[j];
              by += K[j] * ey[j];
            }
            const ox = bx + kr * ex[r] + ks * ex[s], oy = by + kr * ey[r] + ks * ey[s];
            // corners (kr,ks) (kr+1,ks) (kr+1,ks+1) (kr,ks+1)
            const x0 = ox, y0 = oy;
            const x1 = ox + ex[r], y1 = oy + ey[r];
            const x2 = x1 + ex[s], y2 = y1 + ey[s];
            const x3 = ox + ex[s], y3 = oy + ey[s];
            const mx = (x0 + x1 + x2 + x3) / 4, my = (y0 + y1 + y2 + y3) / 4;
            if ((mx - tx) * (mx - tx) + (my - ty) * (my - ty) > (R + 1.5) * (R + 1.5)) continue;
            // Frame: x-axis along the longer diagonal.
            const d02 = Math.hypot(x2 - x0, y2 - y0), d13 = Math.hypot(x3 - x1, y3 - y1);
            const ang = d02 >= d13 - 1e-9 ? Math.atan2(y2 - y0, x2 - x0) : Math.atan2(y3 - y1, x3 - x1);
            tiles.push({ type: spec.typeOf(d), cx: mx, cy: my, ang, mirror: 0, pts: [x0, y0, x1, y1, x2, y2, x3, y3] });
          }
        }
      }
    }
    return tiles;
  }

  // Generic (irrational-looking) offsets that add up to zero.
  const PENROSE = {
    n: 5, step: 2 * Math.PI / 5, gamma: [0.3047, -0.1318, 0.1729, -0.4112, 0.0654],
    typeOf: (d) => (d === 1 ? 0 : 1)       // 0 = thick rhomb (72°), 1 = thin rhomb (36°)
  };

  // Ammann–Beenker: squares and 45° rhombs, 8-fold quasisymmetry.
  const AMMANN = {
    n: 4, step: Math.PI / 4, gamma: [0.1237, 0.2461, -0.1982, -0.1716],
    typeOf: (d) => (d === 2 ? 0 : 1)       // 0 = square, 1 = 45° rhomb
  };

  // ---------------- Penrose kites and darts (Robinson triangles) ----------------
  // A "sun" of ten golden triangles is subdivided until the tiles have the wanted size.
  // Acute (36°-72°-72°, color 0) triangles pair into kites, obtuse (108°-36°-36°, color 1)
  // triangles pair into darts. The decagon is a fixed point of the subdivision, so the
  // pattern near the center does not change when it is made larger to cover a panned view.
  const PHI = (1 + Math.sqrt(5)) / 2;
  function kitesAndDarts(tx, ty, R) {
    const need = Math.hypot(tx, ty) + R + 6;
    let k = 0, rho = PHI * PHI;              // legs of a half-kite shrink by PHI per step; at the end they are PHI (short edge = 1)
    while (rho < need) { rho *= PHI; k++; }
    const tris = [];
    const sub = (color, A, B, C, level) => {
      // Skip pieces that cannot touch the disk.
      const mx = (A[0] + B[0] + C[0]) / 3, my = (A[1] + B[1] + C[1]) / 3;
      const rad = Math.max(Math.hypot(A[0] - mx, A[1] - my), Math.hypot(B[0] - mx, B[1] - my), Math.hypot(C[0] - mx, C[1] - my));
      if (Math.hypot(mx - tx, my - ty) > R + 2.5 + rad) return;
      if (level === k) { tris.push({ color, A, B, C }); return; }
      const lerp = (U, V, t) => [U[0] + (V[0] - U[0]) * t, U[1] + (V[1] - U[1]) * t];
      // Roles: A is the apex, B the end of the outer edge, C the end of the axis of symmetry.
      if (color === 0) {                     // half-kite -> two half-kites and a half-dart
        const P = lerp(A, C, 1 / PHI), Q = lerp(A, B, 1 / (PHI * PHI));
        sub(0, B, C, P, level + 1);
        sub(0, B, Q, P, level + 1);
        sub(1, Q, A, P, level + 1);
      } else {                               // half-dart -> a half-kite and a half-dart
        const P = lerp(B, C, 1 / PHI);
        sub(0, B, P, A, level + 1);
        sub(1, P, C, A, level + 1);
      }
    };
    for (let i = 0; i < 10; i++) {
      let B = [rho * Math.cos((2 * i - 1) * Math.PI / 10), rho * Math.sin((2 * i - 1) * Math.PI / 10)];
      let C = [rho * Math.cos((2 * i + 1) * Math.PI / 10), rho * Math.sin((2 * i + 1) * Math.PI / 10)];
      if (i % 2 === 0) { const t = B; B = C; C = t; }       // mirror every second triangle
      sub(0, [0, 0], B, C, 0);
    }
    // Pair the halves. A kite is two color-0 triangles that share a leg from their common
    // apex A; a dart is two color-1 triangles that share a leg from their common apex B.
    const key = (p) => Math.round(p[0] * 1e4) + ',' + Math.round(p[1] * 1e4);
    const legs = new Map();
    const reg = (t, i, apex, end, far) => {
      const kk = t.color + '|' + key(apex) + '|' + key(end);
      if (!legs.has(kk)) legs.set(kk, []);
      legs.get(kk).push({ i, far });
    };
    tris.forEach((t, i) => {
      if (t.color === 0) { reg(t, i, t.A, t.B, t.C); reg(t, i, t.A, t.C, t.B); }
      else { reg(t, i, t.A, t.B, t.C); reg(t, i, t.A, t.C, t.B); }
    });
    const used = new Array(tris.length).fill(false);
    const out = [];
    tris.forEach((t, i) => {
      if (used[i]) return;
      const apex = t.A;
      for (const end of [t.B, t.C]) {
        const list = legs.get(t.color + '|' + key(apex) + '|' + key(end));
        const mate = list && list.find((e) => e.i !== i && !used[e.i]);
        if (!mate) continue;
        const far1 = (end === t.B) ? t.C : t.B;
        const mt = tris[mate.i];
        const far2 = key(mt.B) === key(end) ? mt.C : mt.B;
        used[i] = used[mate.i] = true;
        const pts = [apex[0], apex[1], far1[0], far1[1], end[0], end[1], far2[0], far2[1]];
        const cx = (apex[0] + far1[0] + end[0] + far2[0]) / 4, cy = (apex[1] + far1[1] + end[1] + far2[1]) / 4;
        // Frame: x-axis along the axis of symmetry, from the apex to the far end.
        const ang = Math.atan2(end[1] - apex[1], end[0] - apex[0]);
        out.push({ type: t.color, cx, cy, ang, mirror: 0, pts });
        break;
      }
    });
    return out;
  }

  // ---------------- Conway–Radin pinwheel ----------------
  // The 1-2-√5 right triangle is cut into five copies of itself, each smaller by √5 and
  // turned by an irrational angle. Mirror images occur, so the mirror flag is used.
  // A piece is (right-angle vertex, end of the long leg, end of the short leg).
  function pinwheel(tx, ty, R) {
    const S5 = Math.sqrt(5);
    const need = Math.hypot(tx, ty) + R + 6;
    let k = 0, m = 1;                        // leaf short leg = 1; the root rectangle is 2m x m
    while (m < 2 * need) { m *= S5; k++; }
    const out = [];
    const sub = (P, Q, S, level) => {
      const hx = (Q[0] + S[0]) / 2, hy = (Q[1] + S[1]) / 2;
      const rad = Math.hypot(Q[0] - S[0], Q[1] - S[1]) / 2;
      if (Math.hypot(hx - tx, hy - ty) > R + 2.5 + rad) return;
      if (level === k) {
        const lx = Q[0] - P[0], ly = Q[1] - P[1], sx = S[0] - P[0], sy = S[1] - P[1];
        const mir = (lx * sy - ly * sx) < 0 ? 1 : 0;
        out.push({
          type: 0, cx: (P[0] + Q[0] + S[0]) / 3, cy: (P[1] + Q[1] + S[1]) / 3,
          ang: Math.atan2(ly, lx), mirror: mir, pts: [P[0], P[1], Q[0], Q[1], S[0], S[1]]
        });
        return;
      }
      // Foot of the altitude from P onto the hypotenuse QS.
      const dx = S[0] - Q[0], dy = S[1] - Q[1];
      const t = ((P[0] - Q[0]) * dx + (P[1] - Q[1]) * dy) / (dx * dx + dy * dy);
      const H = [Q[0] + t * dx, Q[1] + t * dy];
      const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      const mPQ = mid(P, Q), mQH = mid(Q, H), mPH = mid(P, H);
      sub(H, P, S, level + 1);               // the small triangle P S H
      sub(mPH, mPQ, P, level + 1);           // four copies tile P Q H
      sub(mQH, Q, mPQ, level + 1);
      sub(H, mQH, mPH, level + 1);
      sub(mPQ, mPH, mQH, level + 1);
    };
    // Root rectangle [-m, m] x [-m/2, m/2] cut along its diagonal into two triangles.
    const a = [-m, -m / 2], b = [m, -m / 2], c = [m, m / 2], d = [-m, m / 2];
    sub(b, a, c, 0);                         // right angle at b: long leg b→a, short leg b→c
    sub(d, c, a, 0);                         // right angle at d: long leg d→c, short leg d→a
    return out;
  }

  // ---------------- Hat / turtle family Tile(a, b) ----------------
  // The hat polykite and its relatives Tile(a, b) are 14-gons whose edges have length a
  // (directions at multiples of 60°) or b (directions 30° + multiples of 60°). Every member
  // of the family tiles in the same way, so the tiling is found once for the hat (by the
  // metatile substitution of Smith, Myers, Kaplan and Goodman-Strauss) and then deformed:
  // each corner is stored as a pair of Eisenstein integers (P, Q) and drawn at
  // a·P + b·e^{iπ/6}·Q. Slide (a, b) and the whole tiling morphs from hat to turtle.
  const HR3 = Math.sqrt(3) / 2;
  const hexPt = (x, y) => [x + 0.5 * y, HR3 * y];
  const HAT = [[0, 0], [-1, -1], [0, -2], [2, -2], [2, -1], [4, -2], [5, -1], [4, 0], [3, 0], [2, 2], [0, 3], [0, 2], [-1, 2]].map((p) => hexPt(p[0], p[1]));
  const H_OUT = [[0, 0], [4, 0], [4.5, HR3], [2.5, 5 * HR3], [1.5, 5 * HR3], [-0.5, HR3]];
  const IDENT = [1, 0, 0, 0, 1, 0];
  const trPt = (M, p) => [M[0] * p[0] + M[1] * p[1] + M[2], M[3] * p[0] + M[4] * p[1] + M[5]];
  const mmul = (A, B) => [A[0] * B[0] + A[1] * B[3], A[0] * B[1] + A[1] * B[4], A[0] * B[2] + A[1] * B[5] + A[2],
    A[3] * B[0] + A[4] * B[3], A[3] * B[1] + A[4] * B[4], A[3] * B[2] + A[4] * B[5] + A[5]];
  const ttrans = (x, y) => [1, 0, x, 0, 1, y];
  const trot = (a) => [Math.cos(a), -Math.sin(a), 0, Math.sin(a), Math.cos(a), 0];
  const matchTwo = (p1, p2, q1, q2) => {
    const dpx = p2[0] - p1[0], dpy = p2[1] - p1[1], dqx = q2[0] - q1[0], dqy = q2[1] - q1[1];
    const mp = Math.hypot(dpx, dpy), mq = Math.hypot(dqx, dqy), s = mp === 0 ? 1 : mq / mp;
    const a = Math.atan2(dqy, dqx) - Math.atan2(dpy, dpx);
    const M = [s * Math.cos(a), -s * Math.sin(a), 0, s * Math.sin(a), s * Math.cos(a), 0];
    const t = trPt(M, p1);
    M[2] = q1[0] - t[0]; M[5] = q1[1] - t[1];
    return M;
  };
  const rotAbout = (p, a) => mmul(ttrans(p[0], p[1]), mmul(trot(a), ttrans(-p[0], -p[1])));
  const intersect = (p1, p2, q1, q2) => {
    const d = (q2[1] - q1[1]) * (p2[0] - p1[0]) - (q2[0] - q1[0]) * (p2[1] - p1[1]);
    if (Math.abs(d) < 1e-9) return p1;
    const u = ((q2[0] - q1[0]) * (p1[1] - q1[1]) - (q2[1] - q1[1]) * (p1[0] - q1[0])) / d;
    return [p1[0] + u * (p2[0] - p1[0]), p1[1] + u * (p2[1] - p1[1])];
  };
  const vadd = (a, b) => [a[0] + b[0], a[1] + b[1]], vsub = (a, b) => [a[0] - b[0], a[1] - b[1]];
  const leafShape = (label) => ({ leaf: true, label });
  const metaOf = (outline) => ({ outline, children: [] });
  function hatInitial() {
    const h = metaOf(H_OUT), hh = leafShape('H'), h1 = leafShape('H1');
    h.children.push({ t: matchTwo(HAT[5], HAT[7], H_OUT[5], H_OUT[0]), shape: hh });
    h.children.push({ t: matchTwo(HAT[9], HAT[11], H_OUT[1], H_OUT[2]), shape: hh });
    h.children.push({ t: matchTwo(HAT[5], HAT[7], H_OUT[3], H_OUT[4]), shape: hh });
    h.children.push({ t: mmul(ttrans(2.5, HR3), mmul([-0.5, -HR3, 0, HR3, -0.5, 0], [0.5, 0, 0, 0, -0.5, 0])), shape: h1 });
    const t = metaOf([[0, 0], [3, 0], [1.5, 3 * HR3]]);
    t.children.push({ t: [0.5, 0, 0.5, 0, 0.5, HR3], shape: leafShape('T') });
    const p = metaOf([[0, 0], [4, 0], [3, 2 * HR3], [-1, 2 * HR3]]);
    p.children.push({ t: [0.5, 0, 1.5, 0, 0.5, HR3], shape: leafShape('P') });
    p.children.push({ t: mmul(ttrans(0, 2 * HR3), mmul([0.5, HR3, 0, -HR3, 0.5, 0], [0.5, 0, 0, 0, 0.5, 0])), shape: leafShape('P') });
    const f = metaOf([[0, 0], [3, 0], [3.5, HR3], [3, 2 * HR3], [-1, 2 * HR3]]);
    f.children.push({ t: [0.5, 0, 1.5, 0, 0.5, HR3], shape: leafShape('F') });
    f.children.push({ t: mmul(ttrans(0, 2 * HR3), mmul([0.5, HR3, 0, -HR3, 0.5, 0], [0.5, 0, 0, 0, 0.5, 0])), shape: leafShape('F') });
    return { H: h, T: t, P: p, F: f };
  }
  // The 29 steps that glue one of each metatile into a patch. [child, corner, new shape, corner]
  // attaches a new metatile on an edge of an earlier one; six-entry steps attach it between two.
  const HAT_RULES = [
    ['L', 'H'], [0, 0, 'P', 2], [1, 0, 'H', 2], [2, 0, 'P', 2], [3, 0, 'H', 2], [4, 4, 'P', 2], [0, 4, 'F', 3], [2, 4, 'F', 3],
    [4, 1, 3, 2, 'F', 0], [8, 3, 'H', 0], [9, 2, 'P', 0], [10, 2, 'H', 0], [11, 4, 'P', 2], [12, 0, 'H', 2], [13, 0, 'F', 3],
    [14, 2, 'F', 1], [15, 3, 'H', 4], [8, 2, 'F', 1], [17, 3, 'H', 0], [18, 2, 'P', 0], [19, 2, 'H', 2], [20, 4, 'F', 3],
    [20, 0, 'P', 2], [22, 0, 'H', 2], [23, 4, 'F', 3], [23, 0, 'F', 3], [16, 0, 'P', 2], [9, 4, 0, 2, 'T', 2], [4, 0, 'F', 3]];
  function hatPatch(sh) {
    const ch = [];
    const poly = (c) => c.shape.outline.map((p) => trPt(c.t, p));
    for (const r of HAT_RULES) {
      if (r[0] === 'L') { ch.push({ t: IDENT, shape: sh[r[1]] }); continue; }
      if (r.length === 4) {
        const pl = poly(ch[r[0]]), n = pl.length, o = sh[r[2]].outline, m = o.length, i = r[1], j = r[3];
        ch.push({ t: matchTwo(o[j], o[(j + 1) % m], pl[(i + 1) % n], pl[i]), shape: sh[r[2]] });
      } else {
        const o = sh[r[4]].outline, m = o.length, k = r[5];
        const ppt = poly(ch[r[2]])[r[3]], qpt = poly(ch[r[0]])[r[1]];
        ch.push({ t: matchTwo(o[k], o[(k + 1) % m], ppt, qpt), shape: sh[r[4]] });
      }
    }
    return ch;
  }
  function hatInflate(sh) {
    const ch = hatPatch(sh);
    const E = (n, k) => trPt(ch[n].t, ch[n].shape.outline[k]);
    const bps1 = E(8, 2), bps2 = E(21, 2);
    const rbps = trPt(rotAbout(bps1, -2 * Math.PI / 3), bps2);
    const p72 = E(7, 2), p252 = E(25, 2);
    const llc = intersect(bps1, rbps, E(6, 2), p72);
    let w = vsub(E(6, 2), llc);
    const ho = [llc, bps1];
    w = trPt(trot(-Math.PI / 3), w); ho.push(vadd(ho[1], w));
    ho.push(E(14, 2));
    w = trPt(trot(-Math.PI / 3), w); ho.push(vsub(ho[3], w));
    ho.push(E(6, 2));
    const mk = (outline, list) => ({ outline, children: list.map((i) => ({ t: ch[i].t, shape: ch[i].shape })) });
    const aaa = ho[2], bbb = vadd(ho[1], vsub(ho[4], ho[5]));
    return {
      H: mk(ho, [0, 9, 16, 27, 26, 6, 1, 8, 10, 15]),
      P: mk([p72, vadd(p72, vsub(bps1, llc)), bps1, llc], [7, 2, 3, 4, 28]),
      F: mk([bps2, E(24, 2), E(25, 0), p252, vadd(p252, vsub(llc, bps1))], [21, 20, 22, 23, 24, 25]),
      T: mk([bbb, trPt(rotAbout(bbb, -Math.PI / 3), aaa), aaa], [11])
    };
  }
  function hatLeaves(m, M, out) {
    for (const c of m.children) {
      const MM = mmul(M, c.t);
      if (c.shape.leaf) out.push({ M: MM, label: c.shape.label }); else hatLeaves(c.shape, MM, out);
    }
  }
  // Eisenstein integers m + n·ω, ω = e^{iπ/3}, as [m, n].
  const eMulW = (v) => [-v[1], v[0] + v[1]];
  const ePowW = (v, k) => { k = ((k % 6) + 6) % 6; for (let i = 0; i < k; i++) v = eMulW(v); return v; };
  const eConj = (v) => [v[0] + v[1], -v[1]];
  const eXY = (v) => [v[0] + 0.5 * v[1], HR3 * v[1]];
  const E_UNIT = [[1, 0], [0, 1], [-1, 1], [-1, 0], [0, -1], [1, -1]];
  // Edges of the 14-gon in order: [a or b, direction index]. The long edge of the hat is two a's.
  const HAT_EDGES = [['b', 3], ['a', 5], ['a', 0], ['a', 0], ['a', 1], ['b', 5], ['b', 0], ['a', 2], ['a', 3], ['b', 1], ['b', 2], ['a', 4], ['a', 3], ['b', 4]];
  const HAT_LOCAL = [];                      // corner j as [P, Q]
  const HAT_REAL = [];                       // the same corner of the true hat, hex units
  {
    let P = [0, 0], Q = [0, 0];
    for (const e of HAT_EDGES) {
      HAT_LOCAL.push([P, Q]);
      const u = E_UNIT[e[1]];
      if (e[0] === 'a') P = [P[0] + u[0], P[1] + u[1]]; else Q = [Q[0] + u[0], Q[1] + u[1]];
    }
    const c30 = Math.cos(Math.PI / 6), s30 = Math.sin(Math.PI / 6), r3 = Math.sqrt(3);
    for (const pq of HAT_LOCAL) {
      const p = eXY(pq[0]), q = eXY(pq[1]);
      HAT_REAL.push([p[0] + r3 * (c30 * q[0] - s30 * q[1]), p[1] + r3 * (s30 * q[0] + c30 * q[1])]);
    }
  }
  const HAT_CORNERS = [0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13];   // drop the collinear midpoint (3)
  const hatCache = {};
  // The substitution patch at one level, with every hat placed on the lattice.
  function hatLevel(level) {
    if (hatCache[level]) return hatCache[level];
    let sh = hatInitial();
    for (let i = 0; i < level; i++) sh = hatInflate(sh);
    const lv = [];
    hatLeaves(sh.H, IDENT, lv);
    const N = lv.length;
    const tiles = lv.map((l) => {
      const M = l.M, refl = (M[0] * M[4] - M[1] * M[3]) < 0;
      const k = Math.round(Math.atan2(M[3], M[0]) / (Math.PI / 3));
      return { M, refl, k: ((k % 6) + 6) % 6 };
    });
    const key = (p) => Math.round(p[0] * 200) + ',' + Math.round(p[1] * 200);
    const vm = new Map();
    for (let i = 0; i < N; i++) {
      const t = tiles[i];
      t.loc = HAT_LOCAL.map((pq) => {
        let p = pq[0], q = pq[1];
        if (t.refl) { p = eConj(p); q = ePowW(eConj(q), -1); }
        return [ePowW(p, t.k), ePowW(q, t.k)];
      });
      t.real = HAT_REAL.map((v) => trPt(t.M, v));
      for (let j = 0; j < 14; j++) {
        const kk = key(t.real[j]);
        let a = vm.get(kk);
        if (!a) { a = []; vm.set(kk, a); }
        a.push(i * 14 + j);
      }
    }
    // Root: the hat nearest the middle of the patch. Then walk across shared corners and
    // work out each hat's translation in lattice terms.
    let cx = 0, cy = 0;
    for (const t of tiles) { cx += t.M[2]; cy += t.M[5]; }
    cx /= N; cy /= N;
    let root = 0, bd = 1e18;
    for (let i = 0; i < N; i++) {
      const d = Math.hypot(tiles[i].M[2] - cx, tiles[i].M[5] - cy);
      if (d < bd) { bd = d; root = i; }
    }
    tiles[root].T = [[0, 0], [0, 0]];
    const queue = [root];
    for (let qi = 0; qi < queue.length; qi++) {
      const t = tiles[queue[qi]];
      for (let j = 0; j < 14; j++) {
        const vp = [[t.loc[j][0][0] + t.T[0][0], t.loc[j][0][1] + t.T[0][1]], [t.loc[j][1][0] + t.T[1][0], t.loc[j][1][1] + t.T[1][1]]];
        for (const code of vm.get(key(t.real[j]))) {
          const n = (code / 14) | 0, jn = code - n * 14, u = tiles[n];
          if (u.T) continue;
          u.T = [[vp[0][0] - u.loc[jn][0][0], vp[0][1] - u.loc[jn][0][1]], [vp[1][0] - u.loc[jn][1][0], vp[1][1] - u.loc[jn][1][1]]];
          queue.push(n);
        }
      }
    }
    // Compact storage: for every hat, the 13 corners as (P, Q) integer pairs.
    const pq = new Int32Array(N * 13 * 4), info = new Int16Array(N * 2);
    let used = 0;
    for (const i of queue) {
      const t = tiles[i];
      for (let c = 0; c < 13; c++) {
        const j = HAT_CORNERS[c], o = (used * 13 + c) * 4;
        pq[o] = t.loc[j][0][0] + t.T[0][0]; pq[o + 1] = t.loc[j][0][1] + t.T[0][1];
        pq[o + 2] = t.loc[j][1][0] + t.T[1][0]; pq[o + 3] = t.loc[j][1][1] + t.T[1][1];
      }
      info[used * 2] = t.k; info[used * 2 + 1] = t.refl ? 1 : 0;
      used++;
    }
    return (hatCache[level] = { n: used, pq, info });
  }
  // How far (in hex units, for the true hat) a level of the patch certainly reaches.
  const HAT_COUNT = [4, 25, 169, 1156, 7921, 54289];
  const HAT_AREA = 13.856;
  const hatReach = (level) => 0.45 * Math.sqrt(HAT_COUNT[level] * HAT_AREA / Math.PI);

  function polyArea(p) {
    let a = 0;
    for (let i = 0; i < p.length; i++) { const j = (i + 1) % p.length; a += p[i][0] * p[j][1] - p[j][0] * p[i][1]; }
    return a / 2;
  }
  // Ear clipping for a simple polygon; returns index triples.
  function earClip(p) {
    const n = p.length, idx = [];
    const ccw = polyArea(p) > 0;
    for (let i = 0; i < n; i++) idx.push(ccw ? i : n - 1 - i);
    const out = [];
    const cross = (a, b, c) => (p[b][0] - p[a][0]) * (p[c][1] - p[a][1]) - (p[b][1] - p[a][1]) * (p[c][0] - p[a][0]);
    let guard = 0;
    while (idx.length > 3 && guard++ < 1000) {
      let cut = false;
      for (let i = 0; i < idx.length; i++) {
        const a = idx[(i + idx.length - 1) % idx.length], b = idx[i], c = idx[(i + 1) % idx.length];
        if (cross(a, b, c) <= 1e-9) continue;
        let inside = false;
        for (const d of idx) {
          if (d === a || d === b || d === c) continue;
          if (cross(a, b, d) >= -1e-9 && cross(b, c, d) >= -1e-9 && cross(c, a, d) >= -1e-9) { inside = true; break; }
        }
        if (inside) continue;
        out.push([a, b, c]);
        idx.splice(i, 1);
        cut = true;
        break;
      }
      if (!cut) break;
    }
    if (idx.length === 3) out.push([idx[0], idx[1], idx[2]]);
    return out;
  }
  // Hat (v = −1) to chevron (v = 0) to turtle (v = +1): the ratio a : b is 3^(v/2).
  T.HAT_SHAPE_DEFAULT = -1;
  function hatTiling(tx, ty, R, S) {
    const v = S && typeof S.tileShape === 'number' ? S.tileShape : T.HAT_SHAPE_DEFAULT;
    const a = Math.pow(3, v / 2), b = 1;
    const c30 = Math.cos(Math.PI / 6), s30 = Math.sin(Math.PI / 6);
    const xy = (o, pq) => {
      const p0 = pq[o] + 0.5 * pq[o + 1], p1 = HR3 * pq[o + 1];
      const q0 = pq[o + 2] + 0.5 * pq[o + 3], q1 = HR3 * pq[o + 3];
      return [a * p0 + b * (c30 * q0 - s30 * q1), a * p1 + b * (s30 * q0 + c30 * q1)];
    };
    // Normalize so every member of the family has the area of the true hat.
    const ref = HAT_LOCAL.map((q, j) => (HAT_CORNERS.indexOf(j) >= 0 ? xy(0, new Int32Array([q[0][0], q[0][1], q[1][0], q[1][1]])) : null)).filter(Boolean);
    const f = Math.sqrt(HAT_AREA / Math.abs(polyArea(ref)));
    const tris = earClip(ref);
    let level = 0;
    const need = Math.hypot(tx, ty) + R + 8;
    while (level < 5 && hatReach(level) < need) level++;
    const L = hatLevel(level);
    const out = [];
    const px = new Array(13), py = new Array(13);
    for (let i = 0; i < L.n; i++) {
      const base = i * 13 * 4;
      let ax = 0, ay = 0;
      for (let c = 0; c < 13; c++) {
        const w = xy(base + c * 4, L.pq);
        px[c] = w[0] * f; py[c] = w[1] * f;
        ax += px[c]; ay += py[c];
      }
      ax /= 13; ay /= 13;
      if ((ax - tx) * (ax - tx) + (ay - ty) * (ay - ty) > (R + 4) * (R + 4)) continue;
      const pts = [];
      for (let c = 0; c < 13; c++) pts.push(px[c], py[c]);
      const th = L.info[i * 2] * Math.PI / 3, refl = L.info[i * 2 + 1];
      out.push({ type: refl, cx: ax, cy: ay, ang: refl ? th - Math.PI : th, mirror: refl, pts, tris });
    }
    return out;
  }

  // ---------------- Spectre (the strictly chiral aperiodic monotile) ----------------
  // The spectre is a 14-gon with all edges equal. Its tiling is built, as in the Smith–Myers–
  // Kaplan–Goodman-Strauss paper, from nine hexagon-like metatiles (Gamma ... Psi) that each
  // expand into 7 or 8 smaller ones. Tiles are straight-edged and none is ever reflected
  // (reflections are used only inside the construction, an even number of times at each depth).
  const SPQ = [[0, 0], [1, 0], [1.5, -HR3], [2.366025403784439, -0.36602540378443865], [2.366025403784439, 0.6339745962155614],
    [3.366025403784439, 0.6339745962155614], [3.866025403784439, 1.5], [3, 2], [2.133974596215561, 1.5],
    [1.6339745962155614, 2.3660254037844393], [0.6339745962155614, 2.3660254037844393], [-0.3660254037844386, 2.3660254037844393],
    [-0.866025403784439, 1.5], [0, 1]];
  const SP_LABELS = ['Gamma', 'Delta', 'Theta', 'Lambda', 'Xi', 'Pi', 'Sigma', 'Phi', 'Psi'];
  const SP_RULES = {
    Gamma: ['Pi', 'Delta', null, 'Theta', 'Sigma', 'Xi', 'Phi', 'Gamma'], Delta: ['Xi', 'Delta', 'Xi', 'Phi', 'Sigma', 'Pi', 'Phi', 'Gamma'],
    Theta: ['Psi', 'Delta', 'Pi', 'Phi', 'Sigma', 'Pi', 'Phi', 'Gamma'], Lambda: ['Psi', 'Delta', 'Xi', 'Phi', 'Sigma', 'Pi', 'Phi', 'Gamma'],
    Xi: ['Psi', 'Delta', 'Pi', 'Phi', 'Sigma', 'Psi', 'Phi', 'Gamma'], Pi: ['Psi', 'Delta', 'Xi', 'Phi', 'Sigma', 'Psi', 'Phi', 'Gamma'],
    Sigma: ['Xi', 'Delta', 'Xi', 'Phi', 'Sigma', 'Pi', 'Lambda', 'Gamma'], Phi: ['Psi', 'Delta', 'Psi', 'Phi', 'Sigma', 'Pi', 'Phi', 'Gamma'],
    Psi: ['Psi', 'Delta', 'Psi', 'Phi', 'Sigma', 'Psi', 'Phi', 'Gamma'] };
  const SP_STEPS = [[60, 3, 1], [0, 2, 0], [60, 3, 1], [60, 3, 1], [0, 2, 0], [60, 3, 1], [-120, 3, 3]];
  const mMul = (A, B) => [A[0] * B[0] + A[1] * B[3], A[0] * B[1] + A[1] * B[4], A[0] * B[2] + A[1] * B[5] + A[2],
    A[3] * B[0] + A[4] * B[3], A[3] * B[1] + A[4] * B[4], A[3] * B[2] + A[4] * B[5] + A[5]];
  const mRot = (a) => [Math.cos(a), -Math.sin(a), 0, Math.sin(a), Math.cos(a), 0];
  const mTr = (x, y) => [1, 0, x, 0, 1, y];
  const mPt = (M, P) => [M[0] * P[0] + M[1] * P[1] + M[2], M[3] * P[0] + M[4] * P[1] + M[5]];
  const SP_ID = [1, 0, 0, 0, 1, 0];
  function spectreBase() {
    const keys = [SPQ[3], SPQ[5], SPQ[7], SPQ[11]], s = {};
    for (const l of SP_LABELS) s[l] = { m: [SP_ID], quad: keys };
    s.Gamma = { m: [SP_ID, mMul(mTr(SPQ[8][0], SPQ[8][1]), mRot(Math.PI / 6))], quad: keys };   // the "mystic" pair
    return s;
  }
  function spectreNext(sys) {
    const quad = sys.Delta.quad, Rm = [-1, 0, 0, 0, 1, 0];
    const Ts = [SP_ID], tq = quad.slice();
    let tot = 0, r = SP_ID;
    for (const [ang, from, to] of SP_STEPS) {
      tot += ang;
      if (ang !== 0) { r = mRot(tot * Math.PI / 180); for (let i = 0; i < 4; i++) tq[i] = mPt(r, quad[i]); }
      const p = tq[to], q = mPt(Ts[Ts.length - 1], quad[from]);
      Ts.push(mMul(mTr(q[0] - p[0], q[1] - p[1]), r));
    }
    for (let i = 0; i < Ts.length; i++) Ts[i] = mMul(Rm, Ts[i]);
    const sq = [mPt(Ts[6], quad[2]), mPt(Ts[5], quad[1]), mPt(Ts[3], quad[2]), mPt(Ts[0], quad[1])];
    const out = {};
    for (const l of SP_LABELS) {
      const m = [];
      SP_RULES[l].forEach((c, i) => { if (c) for (const cm of sys[c].m) m.push(mMul(Ts[i], cm)); });
      out[l] = { m, quad: sq };
    }
    return out;
  }
  // Tiles per level of the Delta supertile: 1, 9, 71, 559, 4401, 34649 (about 7.9 times more each level).
  const spCache = [];
  let spSys = null;
  function spectreLevel(level) {
    if (spCache[level]) return spCache[level];
    if (!spSys) spSys = [spectreBase()];
    while (spSys.length <= level) spSys.push(spectreNext(spSys[spSys.length - 1]));
    // Place every tile's centroid, and keep the whole patch centered on the origin.
    const ms = spSys[level].Delta.m, n = ms.length;
    const area = Math.abs(polyArea(SPQ));
    const f = Math.sqrt(HAT_AREA / area);              // same area as the hat, so tile sizes feel alike
    let gx = 0, gy = 0;
    const cen = SPQ.reduce((a, p) => [a[0] + p[0] / SPQ.length, a[1] + p[1] / SPQ.length], [0, 0]);
    const cs = new Float64Array(n * 2);
    for (let i = 0; i < n; i++) { const c = mPt(ms[i], cen); cs[i * 2] = c[0]; cs[i * 2 + 1] = c[1]; gx += c[0]; gy += c[1]; }
    gx /= n; gy /= n;
    return (spCache[level] = { n, ms, cen, f, gx, gy });
  }
  // Radius (hat-sized units) of the disk around the patch center that each level certainly covers, measured.
  const SP_REACH = [1, 4, 6, 14, 38, 105];
  const spReach = (level) => SP_REACH[level];
  let spTris = null;
  function spectreTiling(tx, ty, R) {
    if (!spTris) spTris = earClip(SPQ);
    let level = 0;
    const need = Math.hypot(tx, ty) + R + 8;
    while (level < 5 && spReach(level) < need) level++;
    const L = spectreLevel(level);
    // Odd levels are the mirror image of even ones (the supertile alternates handedness), so mirror
    // those once to keep every tile the same way round at every level.
    const odd = level % 2 === 1;
    const out = [];
    const f = L.f;
    for (let i = 0; i < L.n; i++) {
      const M = L.ms[i];
      const c = mPt(M, L.cen);
      const cx = (c[0] - L.gx) * f, cy = (c[1] - L.gy) * f;
      const sx = odd ? -cx : cx;
      if ((sx - tx) * (sx - tx) + (cy - ty) * (cy - ty) > (R + 4) * (R + 4)) continue;
      const pts = [];
      for (const q of SPQ) { const w = mPt(M, q); pts.push((odd ? -(w[0] - L.gx) : (w[0] - L.gx)) * f, (w[1] - L.gy) * f); }
      const det = M[0] * M[4] - M[1] * M[3];
      // M = Rot(th) for a proper tile, Rot(th)·diag(-1, 1) for a reflected one.
      let th = det > 0 ? Math.atan2(M[3], M[0]) : Math.atan2(-M[3], -M[0]);
      let mir = det > 0 ? 0 : 1;
      if (odd) { th = -th; mir = 1 - mir; }
      out.push({ type: 0, cx: sx, cy, ang: th, mirror: mir, pts, tris: spTris });
    }
    return out;
  }

  T.TYPES = [
    { id: 'penrose', name: 'Penrose Rhombs (5-fold)', gen: (x, y, R) => multigrid(PENROSE, x, y, R) },
    { id: 'kitedart', name: 'Penrose Kites and Darts', gen: kitesAndDarts },
    { id: 'ammann', name: 'Ammann–Beenker (8-fold)', gen: (x, y, R) => multigrid(AMMANN, x, y, R) },
    { id: 'pinwheel', name: 'Pinwheel (Conway–Radin)', gen: pinwheel },
    { id: 'hat', name: 'Hat \u2194 Turtle (aperiodic monotile)', gen: hatTiling, chiral: true, flipType: true },
    { id: 'spectre', name: 'Spectre (chiral aperiodic monotile)', gen: spectreTiling, chiral: true }
  ];
  T.byId = (id) => T.TYPES.find((t) => t.id === id) || T.TYPES[0];

  // ---------------- From generator output to GPU data ----------------
  // The tiling is placed by: tile point p → R(φ)·s·p + o, in window units
  // where 1 = the shorter side of the window; s is the tile edge length, φ the
  // rotation and o the offset (the pattern frame in the app state).
  // Returns:
  //   count  number of tiles
  //   verts  Float32Array of (x, y, id) per triangle corner, ids start at 1
  //   data   Float32Array, two RGBA texels per tile (cx, cy, cos, sin) and (type, mirror, 0, 0),
  //          laid out in rows of DATA_W texels
  //   rows   number of rows in `data`
  T.DATA_W = 1024;
  // `region` (optional) is the disk {cx, cy, r} in window units to cover; by default, the window.
  T.build = function (S, aspect, region) {
    const s = S.tileSize, phi = S.patRot, ox = S.patX, oy = S.patY;
    const cph = Math.cos(phi), sph = Math.sin(phi);
    const rg = region || { cx: 0, cy: 0, r: 0.5 * Math.hypot(aspect, 1) };
    // The tiling point at the region's center c: p = R(−φ)(c − o)/s.
    const dx = rg.cx - ox, dy = rg.cy - oy;
    const tx = (cph * dx + sph * dy) / s, ty = (-sph * dx + cph * dy) / s;
    const R = rg.r / s + 2.5;
    const tp = T.byId(S.tileType);
    const flip = !!(S.tileMirror && tp.chiral);
    const tiles = tp.gen(flip ? -tx : tx, ty, R, S);
    if (flip) {
      // Mirror image of the tiling: x -> -x. A tile's frame (angle, mirror flag) flips with it.
      for (const t of tiles) {
        t.cx = -t.cx; t.ang = -t.ang; t.mirror = 1 - t.mirror;
        if (tp.flipType) t.type = t.mirror;
        for (let k = 0; k < t.pts.length; k += 2) t.pts[k] = -t.pts[k];
      }
    }
    const place = (px, py) => {
      const ux = s * px, uy = s * py;
      return [cph * ux - sph * uy + ox, sph * ux + cph * uy + oy];
    };
    const count = tiles.length;
    const verts = new Float32Array(count * 6 * 3 * 2);   // generous: up to 12 corners per tile
    let vi = 0;
    const rows = Math.max(1, Math.ceil(count * 2 / T.DATA_W));
    const data = new Float32Array(rows * T.DATA_W * 4);
    let grown = verts;
    for (let i = 0; i < count; i++) {
      const t = tiles[i];
      const id = i + 1;
      const P = [];
      for (let k = 0; k < t.pts.length; k += 2) P.push(place(t.pts[k], t.pts[k + 1]));
      const nTri = t.tris ? t.tris.length : P.length - 2;
      const need = nTri * 9;
      if (vi + need > grown.length) {
        const bigger = new Float32Array(grown.length * 2 + need);
        bigger.set(grown);
        grown = bigger;
      }
      if (t.tris) {
        for (const tr of t.tris) {
          for (const k of tr) { grown[vi++] = P[k][0]; grown[vi++] = P[k][1]; grown[vi++] = id; }
        }
      } else {
        for (let k = 1; k + 1 < P.length; k++) {
          for (const q of [P[0], P[k], P[k + 1]]) { grown[vi++] = q[0]; grown[vi++] = q[1]; grown[vi++] = id; }
        }
      }
      const c = place(t.cx, t.cy);
      const a = t.ang + phi;
      const o = i * 8;
      data[o] = c[0]; data[o + 1] = c[1]; data[o + 2] = Math.cos(a); data[o + 3] = Math.sin(a);
      data[o + 4] = t.type; data[o + 5] = t.mirror;
    }
    return { count, verts: grown.subarray(0, vi), vertCount: vi / 3, data, rows };
  };
})(window.SF);
