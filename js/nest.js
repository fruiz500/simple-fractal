// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Francisco Ruiz. Part of Simple Fractal, free software under the GNU GPL v3 or later (see LICENSE).
// Simple Fractal — feedback nesting: the list of copies (from the sliders or the Copies box), the data the shader
// needs, and "renormalizing" the view so you can zoom into a nested picture forever.
//
// A copy is an affine map T(z) = (a b; c d)·z + (e f) that sends the frame (the unit disk or square) onto the
// place where the shrunken copy sits. The picture is: the seed in the frame, with copies of the whole picture
// in the copies' places. Because the picture repeats itself, a view that lies entirely inside one copy can be
// swapped for the same view in that copy's own coordinates. The numbers then stay moderate however deep you go.
'use strict';
window.SF = window.SF || {};

(function (SF) {
  const S = SF.state;
  const N = SF.nest = {};
  N.MAX = 8;
  const LAYER_STEP = 0.37;      // extra color step per copy index, so the copies of an IFS-like set differ in color (same in the shader)

  // ---------------- The copies ----------------
  // Text: one copy per line, "prob, a, b, c, d, e, f" like the Affine IFS family (the probability is not used here).
  N.parse = function (text) {
    const r = SF.ifs.parseMaps(text);
    if (!r.ok) return r;
    if (r.maps.length > N.MAX) return { ok: false, error: `At most ${N.MAX} copies; this has ${r.maps.length}.` };
    for (let i = 0; i < r.maps.length; i++) {
      const [, a, b, c, d] = r.maps[i];
      const det = Math.abs(a * d - b * c);
      if (!(det > 1e-9)) return { ok: false, error: `Copy ${i + 1} flattens the picture to a line (ad − bc = 0); a copy must be invertible.` };
      if (det >= 1) return { ok: false, error: `Copy ${i + 1} is not smaller than the frame (|ad − bc| must be below 1).` };
    }
    return { ok: true, maps: r.maps.map((m) => m.slice(1)) };
  };

  // The one copy the sliders (or Fraksl gestures) describe: shrink by 1/ratio, turn, and center it at (offX, offY).
  N.sliderCopy = function () {
    const s = 1 / Math.max(S.drosteScale, 1.01);
    const t = S.drosteTurn * Math.PI / 180, ca = Math.cos(t), sa = Math.sin(t);
    return [s * ca, -s * sa, s * sa, s * ca, S.drosteOffX, S.drosteOffY];
  };
  N.sliderLine = () => '1, ' + N.sliderCopy().map((v) => SF.trimNum(v, 4)).join(', ');

  N.copies = function () {
    if (S.drosteCopies) {
      const r = N.parse(S.drosteCopies);
      if (r.ok) return r.maps;
    }
    return [N.sliderCopy()];
  };
  N.custom = () => !!S.drosteCopies;
  N.active = () => !!(S.drosteFeedback || S.drosteCopies);

  // Is the copy a similarity (a turn, maybe a mirror, and a uniform shrink)? Then it has a scale s.
  function similarity(m) {
    const [a, b, c, d] = m;
    const n1 = a * a + c * c, n2 = b * b + d * d;
    if (Math.abs(n1 - n2) > 1e-7 * n1 || Math.abs(a * b + c * d) > 1e-7 * n1) return null;
    return { s: Math.sqrt(n1), proper: a * d - b * c > 0 };
  }

  // Data for the shader: inverse maps (w = invM·z + invT), the copies' scales, and copy 0's forward map.
  N.uniforms = function () {
    const maps = N.copies();
    const invM = new Float32Array(4 * N.MAX), invT = new Float32Array(2 * N.MAX), sc = new Float32Array(N.MAX);
    maps.forEach((m, i) => {
      const [a, b, c, d, e, f] = m, det = a * d - b * c;
      const ia = d / det, ib = -b / det, ic = -c / det, id = a / det;
      invM.set([ia, ib, ic, id], 4 * i);
      invT.set([-(ia * e + ib * f), -(ic * e + id * f)], 2 * i);
      sc[i] = Math.sqrt(Math.abs(det));
    });
    return { n: maps.length, fold: S.drosteMirror | 0, invM, invT, sc, fwd: Float32Array.from(maps[0].slice(0, 4)), fwdT: Float32Array.from(maps[0].slice(4)) };
  };

  // ---------------- Renormalizing the view ----------------
  // The nest lives in "picture coordinates" p. The screen point ndc (units of the shorter screen side) maps to
  // p = K·ndc + t with K a 2×2 matrix (a turn and scale). For the plain view, K = span·R(angle) and t = center.
  // For a pattern laid over a fractal, p is the pattern frame's coordinate. Both are written as (K, t) here,
  // changed by p ↦ Mp + v, and written back.
  function getFrame(inView) {
    if (inView) {
      const span = 3.2 / S.zoom, c = Math.cos(S.angle), s = Math.sin(S.angle);
      return { K: [span * c, -span * s, span * s, span * c], t: [S.cx, S.cy] };
    }
    const k = 3.2 / Math.max(S.patScale, 0.02), c = Math.cos(S.patRot), s = Math.sin(S.patRot);
    const K = [k * c, k * s, -k * s, k * c];
    return { K, t: [-(K[0] * S.patX + K[1] * S.patY), -(K[2] * S.patX + K[3] * S.patY)] };
  }
  function setFrame(inView, F) {
    const [k0, , k2] = F.K;
    const k = Math.hypot(k0, k2);
    if (inView) {
      S.zoom = 3.2 / k; S.angle = Math.atan2(k2, k0); S.cx = F.t[0]; S.cy = F.t[1];
    } else {
      S.patScale = 3.2 / k; S.patRot = -Math.atan2(k2, k0);
      // off = −K⁻¹ t, and K⁻¹ = Kᵀ / k² for a turn and scale
      const k1 = F.K[1], k3 = F.K[3];
      S.patX = -(k0 * F.t[0] + k2 * F.t[1]) / (k * k);
      S.patY = -(k1 * F.t[0] + k3 * F.t[1]) / (k * k);
    }
  }
  const mul2 = (A, B) => [A[0] * B[0] + A[1] * B[2], A[0] * B[1] + A[1] * B[3], A[2] * B[0] + A[3] * B[2], A[2] * B[1] + A[3] * B[3]];

  // Called before each frame. Cheap when there is nothing to do.
  N.renormalize = function () {
    const inView = false;      // the nest always lives in the pattern frame (family and lens alike)
    if (S.type !== 11 && !(S.drosteLens && !SF.noAddOns() && S.kaleidoMode === 0)) return;   // folds between pattern and nest break the self-similarity
    const w = window.innerWidth, h = window.innerHeight;
    const rhoN = 0.5 * Math.hypot(w, h) / Math.max(1, Math.min(w, h));      // window radius in ndc units
    let F = getFrame(inView);
    const detK = () => Math.abs(F.K[0] * F.K[3] - F.K[1] * F.K[2]);
    if (!(detK() > 0) || !Number.isFinite(F.t[0] + F.t[1] + F.K[0])) return;
    let layer = S.drosteLayer || 0;

    if (!N.active()) {
      // Escher spiral: the picture repeats under z ↦ Z·z, Z = exp(δ), and each such step is one ring. Only near the center
      // is there anything to gain, so renormalize when the window is small and sits close to it.
      const R = Math.max(S.drosteScale, 1.05), L = Math.log(R);
      const ap = (S.drosteReverse ? -1 : 1) * S.drosteStrands * L / (2 * Math.PI);
      const dx = L / (1 + ap * ap), dy = ap * dx;
      const rho = Math.sqrt(detK()) * rhoN, q = Math.hypot(F.t[0], F.t[1]);
      if (rho >= 0.5 * Math.exp(-dx) || q > 8 * rho) return;
      const m = Math.floor(Math.log(0.5 / rho) / dx);
      if (m < 1) return;
      const e = Math.exp(m * dx), ang = m * dy;
      const M = [e * Math.cos(ang), -e * Math.sin(ang), e * Math.sin(ang), e * Math.cos(ang)];
      F = { K: mul2(M, F.K), t: [M[0] * F.t[0] + M[1] * F.t[1], M[2] * F.t[0] + M[3] * F.t[1]] };
      layer -= m;
    } else {
      const maps = N.copies();
      const sims = maps.map(similarity);
      if (sims.some((x) => !x)) return;                     // a shear or uneven stretch cannot be renormalized exactly
      // inverse maps in double precision (the shader's single-precision copies would let the view drift)
      const inv = { invM: [], invT: [] };
      maps.forEach(([a, b, c, d, e, f]) => {
        const det = a * d - b * c, ia = d / det, ib = -b / det, ic = -c / det, id = a / det;
        inv.invM.push(ia, ib, ic, id);
        inv.invT.push(-(ia * e + ib * f), -(ic * e + id * f));
      });
      let good = null, parity = 0, lay = layer;
      const rd = S.drosteRound;
      const norm = (x, y) => rd * Math.hypot(x, y) + (1 - rd) * Math.max(Math.abs(x), Math.abs(y));   // the frame's shape
      const invAt = (i, c0) => [inv.invM[4 * i] * c0[0] + inv.invM[4 * i + 1] * c0[1] + inv.invT[2 * i],
        inv.invM[4 * i + 2] * c0[0] + inv.invM[4 * i + 3] * c0[1] + inv.invT[2 * i + 1]];
      for (let depth = 0; depth < 60; depth++) {
        const rho = Math.sqrt(detK()) * rhoN;
        if (norm(F.t[0], F.t[1]) + rho > 1) break;          // the view must lie inside the frame
        // Fraksl mirror: the picture is folded before each copy. The view must lie on one side of each
        // mirror line; on the negative side it is reflected over (a reflection, tracked by the parity).
        const fx = S.drosteMirror === 1 || S.drosteMirror === 3, fy = S.drosteMirror === 2 || S.drosteMirror === 3;
        if ((fx && Math.abs(F.t[0]) < rho) || (fy && Math.abs(F.t[1]) < rho)) break;
        if (fx && F.t[0] < 0) { F = { K: [-F.K[0], -F.K[1], F.K[2], F.K[3]], t: [-F.t[0], F.t[1]] }; parity ^= 1; }
        if (fy && F.t[1] < 0) { F = { K: [F.K[0], F.K[1], -F.K[2], -F.K[3]], t: [F.t[0], -F.t[1]] }; parity ^= 1; }
        const c0 = F.t;
        let hit = -1;
        for (let i = maps.length - 1; i >= 0 && hit < 0; i--) {
          const wi = invAt(i, c0);
          if (norm(wi[0], wi[1]) + rho / sims[i].s > 1) continue;      // not wholly inside copy i
          let clear = true;                                              // and wholly clear of every later copy (it would cover it)
          for (let j = i + 1; j < maps.length && clear; j++) {
            const wj = invAt(j, c0);
            if (norm(wj[0], wj[1]) - rho / sims[j].s <= 1) clear = false;
          }
          if (clear) hit = i;
        }
        if (hit < 0) break;
        const M = inv.invM.slice(4 * hit, 4 * hit + 4), v = [inv.invT[2 * hit], inv.invT[2 * hit + 1]];
        F = { K: mul2(M, F.K), t: [M[0] * F.t[0] + M[1] * F.t[1] + v[0], M[2] * F.t[0] + M[3] * F.t[1] + v[1]] };
        lay += 1 + LAYER_STEP * hit;
        if (!sims[hit].proper) parity ^= 1;
        if (!parity) good = { F: { K: F.K.slice(), t: F.t.slice() }, lay };
      }
      if (!good) return;
      F = good.F; layer = good.lay;
    }
    setFrame(inView, F);
    S.drosteLayer = layer;
    if (SF.controls && SF.controls.syncPatternUI && !inView) { /* the tile slider does not show these */ }
  };

  // ---------------- Fraksl gestures: plain gestures change the copies ----------------
  N.gestActive = () => !!(S.fbGest && S.drosteFeedback && (S.type === 11 || (S.drosteLens && !SF.noAddOns())));
  // Screen pixels <-> frame units (the nest's own frame, which is the pattern frame).
  function frameBasis() {
    const w = window.innerWidth, h = window.innerHeight, m = Math.max(1, Math.min(w, h));
    return { w, h, m, k: 3.2 / Math.max(S.patScale, 0.02), c: Math.cos(S.patRot), s: Math.sin(S.patRot) };
  }
  function screenDeltaToFrame(dx, dy) {
    const B = frameBasis(), wx = dx / B.m * B.k, wy = -dy / B.m * B.k;
    return [B.c * wx + B.s * wy, -B.s * wx + B.c * wy];
  }
  function screenToFrame(x, y) {
    const B = frameBasis(), dx = (x - 0.5 * B.w) / B.m - S.patX, dy = (0.5 * B.h - y) / B.m - S.patY;
    return [B.k * (B.c * dx + B.s * dy), B.k * (-B.s * dx + B.c * dy)];
  }
  const changed = () => { if (SF.controls && SF.controls.syncFeedbackUI) SF.controls.syncFeedbackUI(); };

  // A typed list of copies: which of them can be seen (or touch the window). Zoomed into one copy, that is the
  // only one; looking at the whole frame, it is all of them; with only seed in view, all of them too.
  function visibleCopies(maps) {
    const B = frameBasis();
    const rho = B.k * 0.5 * Math.hypot(B.w, B.h) / B.m;           // window radius in frame units
    const [cx, cy] = screenToFrame(0.5 * B.w, 0.5 * B.h);
    const rd = S.drosteRound;
    const norm = (x, y) => rd * Math.hypot(x, y) + (1 - rd) * Math.max(Math.abs(x), Math.abs(y));
    const out = [];
    maps.forEach(([a, b, c, d, e, f], i) => {
      const det = a * d - b * c, sc = Math.sqrt(Math.abs(det)), ux = cx - e, uy = cy - f;
      if (norm((d * ux - b * uy) / det, (-c * ux + a * uy) / det) - 1.5 * rho / sc <= 1) out.push(i);
    });
    return out.length ? out : maps.map((m, i) => i);
  }
  const fmt = (maps) => maps.map((m) => '1, ' + m.map((v) => SF.trimNum(v, 4)).join(', ')).join('\n');
  function editCopies(fn) {
    const r = N.parse(S.drosteCopies);
    if (!r.ok) return;
    const maps = r.maps, sel = visibleCopies(maps);
    fn(maps, sel);
    S.drosteCopies = fmt(maps);
    S.drosteLayer = 0;
    changed();
  }

  N.moveCopy = function (dx, dy) {
    const [fx, fy] = screenDeltaToFrame(dx, dy);
    if (S.drosteCopies) {
      editCopies((maps, sel) => { for (const i of sel) { maps[i][4] += fx; maps[i][5] += fy; } });
      return;
    }
    S.drosteOffX = SF.clamp(S.drosteOffX + fx, -1, 1);
    S.drosteOffY = SF.clamp(S.drosteOffY + fy, -1, 1);
    S.drosteLayer = 0;
    changed();
  };
  // dAng in radians, counterclockwise on screen; factor > 1 makes the copies bigger. A single copy from the
  // sliders turns about its own center; typed copies turn and scale together about the gesture's center.
  N.twistCopy = function (dAng, factor, sx, sy) {
    factor = factor || 1;
    if (S.drosteCopies) {
      const [qx, qy] = screenToFrame(sx === undefined ? window.innerWidth / 2 : sx, sy === undefined ? window.innerHeight / 2 : sy);
      editCopies((maps, sel) => {
        // keep every copy smaller than the frame
        let lam = factor;
        for (const i of sel) {
          const [a, b, c, d] = maps[i], sc = Math.sqrt(Math.abs(a * d - b * c));
          lam = Math.min(lam, 0.98 / sc);
        }
        const ca = lam * Math.cos(dAng), sa = lam * Math.sin(dAng);
        for (const i of sel) {
          const [a, b, c, d, e, f] = maps[i];
          maps[i] = [ca * a - sa * c, ca * b - sa * d, sa * a + ca * c, sa * b + ca * d,
            qx + ca * (e - qx) - sa * (f - qy), qy + sa * (e - qx) + ca * (f - qy)];
        }
      });
      return;
    }
    let t = S.drosteTurn + dAng * 180 / Math.PI;
    t = ((t + 180) % 360 + 360) % 360 - 180;
    S.drosteTurn = t;
    if (factor !== 1) S.drosteScale = SF.clamp(S.drosteScale / factor, 1.02, 6);
    S.drosteLayer = 0;
    changed();
  };

  // One typed copy that is just a turn and a shrink is what the sliders describe: hand it to them, so the
  // sliders, gestures and the Escher twist all work on it. Returns true if it did.
  N.toSliders = function (text) {
    const r = N.parse(text);
    if (!r.ok || r.maps.length !== 1) return false;
    const m = r.maps[0], sim = similarity(m);
    if (!sim || !sim.proper) return false;
    S.drosteScale = SF.clamp(1 / sim.s, 1.02, 6);
    S.drosteTurn = Math.atan2(m[2], m[0]) * 180 / Math.PI;
    S.drosteOffX = SF.clamp(m[4], -1, 1);
    S.drosteOffY = SF.clamp(m[5], -1, 1);
    S.drosteCopies = '';
    return true;
  };

  // Links made before the family kept its nest in the pattern frame stored the nest's view as the main view.
  // Move that into the pattern frame (and leave the seed at its natural place).
  N.legacyView = function () {
    const z = S.zoom, a = S.angle;
    S.patScale = z;
    S.patRot = -a;
    const c = Math.cos(a), s = Math.sin(a), k = z / 3.2;
    // off = −(zoom/3.2)·R(−a)·center
    S.patX = -k * (c * S.cx + s * S.cy);
    S.patY = -k * (-s * S.cx + c * S.cy);
    S.cx = 0; S.cy = 0; S.zoom = 1; S.angle = 0;
  };

  // ---------------- Diving: zoom toward a vanishing point ----------------
  // A nested picture has endless detail only at its vanishing points (where a copy maps onto itself). Zooming
  // anywhere else ends in the plain seed, and even a tiny miss grows by the scale ratio at every level. So
  // when the nest is zoomed (Shift gestures), the zoom is anchored on the vanishing point of the copy under the
  // pointer, recomputed exactly each time, and the dive can go on forever. Returns [x, y] in screen pixels, or
  // null to zoom where the pointer is (over the seed, or with a mirror, whose vanishing points are elsewhere).
  N.diveAnchor = function (clientX, clientY) {
    if (S.type !== 11 && !(S.drosteLens && !SF.noAddOns() && S.kaleidoMode === 0)) return null;
    const w = window.innerWidth, h = window.innerHeight, m = Math.max(1, Math.min(w, h));
    const k = 3.2 / Math.max(S.patScale, 0.02), c = Math.cos(S.patRot), s = Math.sin(S.patRot);
    const toPat = (x, y) => {
      const dx = (x - 0.5 * w) / m - S.patX, dy = (0.5 * h - y) / m - S.patY;
      return [k * (c * dx + s * dy), k * (-s * dx + c * dy)];
    };
    const toScreen = (px, py) => {
      const rx = (c * px - s * py) / k + S.patX, ry = (s * px + c * py) / k + S.patY;
      return [0.5 * w + rx * m, 0.5 * h - ry * m];
    };
    if (!N.active()) return toScreen(0, 0);                 // Escher spiral: its center
    if (S.drosteMirror) return null;
    const maps = N.copies();
    let pick = 0;
    if (maps.length > 1) {
      const [px, py] = toPat(clientX, clientY), rd = S.drosteRound;
      const norm = (x, y) => rd * Math.hypot(x, y) + (1 - rd) * Math.max(Math.abs(x), Math.abs(y));
      pick = -1;
      for (let i = maps.length - 1; i >= 0 && pick < 0; i--) {     // the topmost copy under the pointer
        const [a, b, cc, d, e, f] = maps[i], det = a * d - b * cc;
        const ux = px - e, uy = py - f;
        if (norm((d * ux - b * uy) / det, (-cc * ux + a * uy) / det) <= 1) pick = i;
      }
      if (pick < 0) return null;
    }
    // Fixed point of z ↦ Az + v: (I − A) z = v
    const [a, b, cc, d, e, f] = maps[pick];
    const p = 1 - a, q = -b, r = -cc, t = 1 - d, det = p * t - q * r;
    if (Math.abs(det) < 1e-12) return null;
    return toScreen((t * e - q * f) / det, (-r * e + p * f) / det);
  };
})(window.SF);
