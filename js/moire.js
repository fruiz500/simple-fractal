// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Francisco Ruiz. Part of Simple Fractal, free software under the GNU GPL v3 or later (see LICENSE).
// Simple Fractal — lattice moiré: the vertices of two patterns (aperiodic tilings or periodic
// lattices: square, triangular, honeycomb, kagome), drawn as dots and laid over each other with a relative size and turn (family 22). The dots are
// drawn as soft discs, so the moiré comes from the tilings and not from the pixel grid.
// The two layers combine like two transparencies: coverage = 1 − (1 − a)(1 − b).
'use strict';

(function (SF) {
  const M = SF.moire = {};
  // Tilings offered, in the order of the family's sliders; "None" only for the second.
  // Indices 0–3 are aperiodic tilings, 4–7 periodic lattices (nearest neighbors 1 apart); None is last.
  M.TILINGS = ['penrose', 'kitedart', 'ammann', 'hat', 'L:square', 'L:triangular', 'L:honeycomb', 'L:kagome'];
  M.NAMES = ['Penrose Rhombs', 'Kites and Darts', 'Ammann–Beenker', 'Hat', 'Square Lattice', 'Triangular Lattice', 'Honeycomb (Graphene)', 'Kagome Lattice', 'None'];
  const R3 = Math.sqrt(3);
  // Lattice vectors and basis points, in units of the nearest-neighbor distance.
  const LATTICES = {
    'L:square': { a1: [1, 0], a2: [0, 1], basis: [[0, 0]] },
    'L:triangular': { a1: [1, 0], a2: [0.5, R3 / 2], basis: [[0, 0]] },
    'L:honeycomb': { a1: [R3, 0], a2: [R3 / 2, 1.5], basis: [[0, 0], [R3 / 2, 0.5]] },
    'L:kagome': { a1: [2, 0], a2: [1, R3], basis: [[0, 0], [1, 0], [0.5, R3 / 2]] }
  };
  // Points of a lattice inside the disk of radius R about (cx, cy), as a flat [x, y, …] list.
  function latticePoints(id, cx, cy, R) {
    const L = LATTICES[id], [a, b] = L.a1, [c, d] = L.a2, det = a * d - b * c;
    const hi = Math.abs(det) / Math.hypot(c, d), hj = Math.abs(det) / Math.hypot(a, b);
    const ci = (d * cx - c * cy) / det, cj = (-b * cx + a * cy) / det;
    const ni = R / hi + 2, nj = R / hj + 2, R2 = R * R, out = [];
    for (let j = Math.floor(cj - nj); j <= Math.ceil(cj + nj); j++) {
      for (let i = Math.floor(ci - ni); i <= Math.ceil(ci + ni); i++) {
        const px = i * a + j * c, py = i * b + j * d;
        for (const [bx, by] of L.basis) {
          const x = px + bx, y = py + by, dx = x - cx, dy = y - cy;
          if (dx * dx + dy * dy <= R2) out.push(x, y);
        }
      }
    }
    return out;
  }
  const E = 0.02;          // tile edge in world units, so zoom 1 puts vertices a few pixels apart
  const MAX_R = 650;       // largest generated radius, in tile edges

  // Vertex cache per layer: world coordinates of the corners in a disk around the view.
  const cache = [{ key: '', pts: null, cx: 0, cy: 0, r: 0 }, { key: '', pts: null, cx: 0, cy: 0, r: 0 }];

  // Returns { pts, applied }: world coordinates of the vertices, with the layer's turn
  // already applied (`applied` radians) or not. The cache is keyed without the turn when the
  // disk is centered on the origin, so turning the layer (animation) costs no regeneration.
  function layerVertices(slot, id, sigma, theta, vx, vy, vr) {
    const c = cache[slot];
    const scale = E * sigma, cap = MAX_R * scale;
    const need = Math.hypot(vx, vy) + vr;
    const origin = need <= cap;                       // a disk about the origin covers every turn
    const key = [id, sigma, origin ? 'o' : theta].join('|');
    if (c.key === key && c.pts) {
      if (origin && need <= c.r) return c;
      if (!origin) {
        const d = Math.hypot(vx - c.cx, vy - c.cy);
        if (d + vr <= c.r) return c;
        if (c.r >= cap * 0.999 && d < 0.3 * c.r) return c;   // at the size cap: keep it
      }
    }
    const ct = origin ? 1 : Math.cos(theta), st = origin ? 0 : Math.sin(theta);
    const gx = origin ? 0 : vx, gy = origin ? 0 : vy;
    const rWorld = Math.min((origin ? need : vr) * 1.35, cap);
    // Disk center in this layer's tile units: R(−θ)·g / scale.
    const tx = (ct * gx + st * gy) / scale, ty = (-st * gx + ct * gy) / scale;
    const seen = new Set();
    let list = [];
    const tiles = id.startsWith('L:') ? [] : SF.tiling.byId(id).gen(tx, ty, rWorld / scale, { tileShape: -1 });
    if (id.startsWith('L:')) list = latticePoints(id, tx, ty, rWorld / scale);
    // Every corner is shared by several tiles: keep each vertex once.
    for (const t of tiles) {
      for (let i = 0; i < t.pts.length; i += 2) {
        const qx = Math.round(t.pts[i] * 512), qy = Math.round(t.pts[i + 1] * 512);
        const h = (qx + 1048576) * 2097152 + (qy + 1048576);
        if (seen.has(h)) continue;
        seen.add(h);
        list.push(t.pts[i], t.pts[i + 1]);
      }
    }
    const pts = new Float32Array(list.length);
    for (let i = 0; i < list.length; i += 2) {
      const x = list[i] * scale, y = list[i + 1] * scale;
      pts[i] = ct * x - st * y; pts[i + 1] = st * x + ct * y;
    }
    Object.assign(c, { key, pts, cx: gx, cy: gy, r: rWorld, applied: origin ? 0 : theta });
    return c;
  }

  // Soft discs of radius rp (grid pixels) at every vertex; opacity kept as the maximum.
  function drawDots(buf, bw, bh, pts, rp, proj) {
    const r = Math.max(rp, 0.6), ri = Math.ceil(r + 0.5);
    for (let i = 0; i < pts.length; i += 2) {
      const [sx, sy] = proj(pts[i], pts[i + 1]);
      if (sx < -ri || sy < -ri || sx > bw + ri || sy > bh + ri) continue;
      const x0 = Math.max(0, Math.floor(sx - ri)), x1 = Math.min(bw - 1, Math.ceil(sx + ri));
      const y0 = Math.max(0, Math.floor(sy - ri)), y1 = Math.min(bh - 1, Math.ceil(sy + ri));
      for (let y = y0; y <= y1; y++) {
        const dy = y + 0.5 - sy;
        for (let x = x0; x <= x1; x++) {
          const dx = x + 0.5 - sx;
          let a = r + 0.5 - Math.sqrt(dx * dx + dy * dy);
          if (a <= 0) continue;
          if (a > 1) a = 1;
          // Dots smaller than a pixel would vanish; keep their area instead.
          if (rp < 0.6) a *= (rp * rp) / 0.36;
          const k = y * bw + x;
          if (a > buf[k]) buf[k] = a;
        }
      }
    }
  }

  let bufA = null, bufB = null;
  // Fill `dens` (bw × bh, values 0..1) with the overlaid dot patterns for the current view.
  M.fill = function (dens, bw, bh) {
    const S = SF.state, p = S.params[22];
    const span = 3.2 / S.zoom, m = Math.min(bw, bh), inv = m / span;
    const cosA = Math.cos(S.angle), sinA = Math.sin(S.angle);
    const hw = 0.5 * bw, hh = 0.5 * bh, cx = S.cx, cy = S.cy;
    const proj = (x, y) => {
      const dx = x - cx, dy = y - cy;
      return [hw + (dx * cosA + dy * sinA) * inv, hh - (-dx * sinA + dy * cosA) * inv];
    };
    const vr = 0.5 * Math.hypot(bw, bh) / inv;      // view disk radius, world units
    if (!bufA || bufA.length !== bw * bh) { bufA = new Float32Array(bw * bh); bufB = new Float32Array(bw * bh); }
    bufA.fill(0); bufB.fill(0);
    const idA = M.TILINGS[Math.round(p.a)] || 'penrose';
    const la = layerVertices(0, idA, 1, 0, cx, cy, vr);
    drawDots(bufA, bw, bh, la.pts, p.d * E * inv, proj);
    const ib = Math.round(p.b);
    if (ib < M.TILINGS.length) {      // the last entry, None, adds no second layer
      const theta = p.t * Math.PI / 180;
      const lb = layerVertices(1, M.TILINGS[ib], p.s, theta, cx, cy, vr);
      const dr = theta - lb.applied, cd = Math.cos(dr), sd = Math.sin(dr);
      const projB = dr === 0 ? proj : (x, y) => proj(cd * x - sd * y, sd * x + cd * y);
      drawDots(bufB, bw, bh, lb.pts, p.d * E * p.s * inv, projB);
    }
    let sum = 0;
    for (let k = 0; k < dens.length; k++) { dens[k] = 1 - (1 - bufA[k]) * (1 - bufB[k]); sum += dens[k]; }
    // Scale so the average coverage is ½: the shader then reads the moiré as deviations from ½.
    const f = 0.5 / Math.max(sum / dens.length, 1e-6);
    for (let k = 0; k < dens.length; k++) dens[k] = Math.min(1, dens[k] * f);
  };
})(window.SF);
