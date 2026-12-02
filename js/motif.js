// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Francisco Ruiz. Part of Simple Fractal, free software under the GNU GPL v3 or later (see LICENSE).
// Simple Fractal — motif pictures: Escher-style creatures that fill every tile.
// The app makes a TEMPLATE: a row of square cells, one per tile type, each with that tile's outline.
// The user fills the outlines with pictures (for example with the AI of Simple Photo), loads the result,
// and the app draws that picture inside every tile, turned and mirrored like the tile. The tiling is exact
// because the app places the tiles; the picture only supplies what is inside the outline.
// Works with the aperiodic tilings (one cell per tile type), the periodic mirror patterns and the hyperbolic
// tiling (one cell: the fundamental triangle, whose third side is a circular arc in the hyperbolic case).
'use strict';

(function (SF) {
  const S = SF.state;
  const $ = SF.$;
  const M = SF.motif = {};
  const CELL = 512;                 // template pixels per cell
  const FILL = 0.84;                // the outline fills this fraction of its cell
  const HYP_SCALE = 0.45;           // hyperbolic cell: folded triangle coordinates (centroid at 0, radius ≤ 1) × this
  let source = null;                // the loaded picture as a canvas
  let sourceKey = '';               // what it was made for: 'tile:spectre', 'hyp:4', …

  // ---------------- What the current pattern asks for ----------------
  const key = () => S.kaleidoMode === 6 ? 'tile:' + S.tileType : S.kaleidoMode === 7 ? 'hyp:' + SF.hyperIndex()
    : S.kaleidoMode >= 2 && S.kaleidoMode <= 4 ? 'fold:' + S.kaleidoMode : '';
  M.available = () => !SF.noAddOns() && S.type !== 11 && S.kaleidoMode >= 2 && S.kaleidoMode <= 7 && S.kaleidoMode !== 5;

  // Outline of each tile type in the tile's own frame, in tile units (edge length 1), as the shader sees it:
  // rotated by -angle about the tile's center and flipped if the tile is mirrored.
  let tcache = { k: '', polys: null };
  function tilePolys() {
    const k = [S.tileType, S.tileShape].join('|');
    if (tcache.k === k) return tcache.polys;
    const tp = SF.tiling.byId(S.tileType);
    const tiles = tp.gen(0, 0, 6, Object.assign({}, S, { tileMirror: false }));
    const polys = [];
    for (const t of tiles) {
      const ty = Math.min(3, t.type | 0);
      if (polys[ty]) continue;
      const c = Math.cos(t.ang), s = Math.sin(t.ang), out = [];
      for (let i = 0; i < t.pts.length; i += 2) {
        const dx = t.pts[i] - t.cx, dy = t.pts[i + 1] - t.cy;
        let qx = c * dx + s * dy;
        const qy = -s * dx + c * dy;
        if (t.mirror) qx = -qx;
        out.push([qx, qy]);
      }
      polys[ty] = out;
    }
    for (let i = 0; i < polys.length; i++) if (!polys[i]) polys[i] = polys[0];
    tcache = { k, polys };
    return polys;
  }
  function cellOf(poly) {            // center and scale mapping an outline into its cell
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    for (const [x, y] of poly) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    return [(x0 + x1) / 2, (y0 + y1) / 2, FILL / Math.max(x1 - x0, y1 - y0, 1e-6)];
  }

  // The hyperbolic fundamental triangle in the shader's normalized coordinates (centroid 0, radius ≤ 1).
  function hypPoly() {
    const [al, D, R] = SF.hyperTriangle();
    const cs = Math.cos(al);
    const tB = D * cs - Math.sqrt(Math.max(D * D * cs * cs - 1, 0));
    const A = [D - R, 0], B = [tB * cs, tB * Math.sin(al)];
    const g = [(A[0] + B[0]) / 3, (A[1] + B[1]) / 3];
    const tri = Math.max(Math.hypot(A[0] - g[0], A[1] - g[1]), Math.hypot(B[0] - g[0], B[1] - g[1]), Math.hypot(g[0], g[1]));
    const norm = (p) => [(p[0] - g[0]) / tri, (p[1] - g[1]) / tri];
    const pts = [norm([0, 0]), norm(A)];
    const a0 = Math.PI, a1 = Math.atan2(B[1], B[0] - D);     // along the mirror circle from A to B
    for (let i = 1; i < 40; i++) {
      const a = a0 + (a1 - a0) * i / 40;
      pts.push(norm([D + R * Math.cos(a), R * Math.sin(a)]));
    }
    pts.push(norm(B));
    return pts;
  }

  // The periodic mirror patterns: the fundamental triangle in the folded coordinates of the shader's
  // kaleidoscopeFold (p6m 30-60-90, p3m1 equilateral, p4m 45-45-90). Neighbors are mirror images.
  const FOLD_TRI = {
    2: [[0, 0], [1, 0], [1, 0.5773503]],
    3: [[0, 0], [1.1547005, 0], [0.5773503, 1]],
    4: [[0, 0], [1, 0], [1, 1]],
  };

  // Layout of the current pattern's template: { n cells, cells: [[cx, cy, scale]], polys }.
  function layout() {
    if (S.kaleidoMode === 7) return { n: 1, cells: [[0, 0, HYP_SCALE]], polys: [hypPoly()] };
    if (S.kaleidoMode >= 2 && S.kaleidoMode <= 4) { const poly = FOLD_TRI[S.kaleidoMode]; return { n: 1, cells: [cellOf(poly)], polys: [poly] }; }
    const polys = tilePolys();
    return { n: polys.length, cells: polys.map(cellOf), polys };
  }

  // What the renderer passes to the shader.
  let ucache = { k: '', cells: new Float32Array(12), n: 0 };
  M.uniforms = function () {
    const on = !!(source && S.motifOn && M.available() && sourceKey === key());
    if (!on) return { on: false, n: 0, cells: ucache.cells };
    const k = key() + '|' + S.tileShape;     // the cell only depends on these
    if (ucache.k !== k) {
      const L = layout();
      const cells = new Float32Array(12);
      L.cells.slice(0, 4).forEach((c, i) => cells.set(c, i * 3));
      ucache = { k, cells, n: Math.min(L.n, 4) };
    }
    return { on: true, n: ucache.n, cells: ucache.cells };
  };

  // ---------------- Template ----------------
  M.template = function () {
    const L = layout();
    const cv = document.createElement('canvas');
    cv.width = CELL * L.n; cv.height = CELL;
    const g = cv.getContext('2d');
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, cv.width, cv.height);
    L.polys.forEach((poly, i) => {
      const [ox, oy, sc] = L.cells[i];
      g.beginPath();
      poly.forEach(([x, y], k) => {
        const px = i * CELL + (0.5 + (x - ox) * sc) * CELL, py = (0.5 - (y - oy) * sc) * CELL;
        if (k) g.lineTo(px, py); else g.moveTo(px, py);
      });
      g.closePath();
      g.fillStyle = '#cfe0f3';
      g.fill();
      g.lineWidth = 5; g.lineJoin = 'round'; g.strokeStyle = '#1f3a66';
      g.stroke();
    });
    g.strokeStyle = '#c8c8c8'; g.lineWidth = 2;
    for (let i = 1; i < L.n; i++) { g.beginPath(); g.moveTo(i * CELL, 0); g.lineTo(i * CELL, CELL); g.stroke(); }
    return cv;
  };

  function download(cv, name) {
    cv.toBlob((blob) => {
      if (!blob) { SF.toast('Could not create the template.'); return; }
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    }, 'image/png');
  }

  // ---------------- Loading ----------------
  M.use = function (cv) {
    source = cv;
    sourceKey = key();
    S.motifOn = true;
    SF.renderer.setMotif(cv);
    SF.requestRender(false);
    sync();
  };
  M.remove = function () {
    source = null; sourceKey = ''; S.motifOn = false;
    SF.renderer.setMotif(null);
    SF.requestRender(false);
    sync();
  };
  function loadFile(file) {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const max = Math.min(4096, SF.renderer.maxSize());
      const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const cv = document.createElement('canvas');
      cv.width = Math.max(1, Math.round(img.naturalWidth * k));
      cv.height = Math.max(1, Math.round(img.naturalHeight * k));
      cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
      URL.revokeObjectURL(url);
      const L = layout();
      const asp = cv.width / cv.height;
      M.use(cv);
      if (Math.abs(asp / L.n - 1) > 0.08) {
        status(`The picture's shape is ${asp.toFixed(2)}:1, but the template is ${L.n}:1, so the cells are stretched. Fill the template without cropping or resizing it, or crop yours to ${L.n}:1.`, true);
      } else status('');
    };
    img.onerror = () => { URL.revokeObjectURL(url); status('That file could not be read as a picture.', true); };
    img.src = url;
  }

  // ---------------- Dialog ----------------
  function status(msg, err = false) {
    const el = $('motif-status');
    el.textContent = msg || '';
    el.classList.toggle('hidden', !msg);
    el.classList.toggle('status-error', err);
  }
  function sync() {
    const avail = M.available();
    $('row-motif').classList.toggle('hidden', !avail);
    const have = !!source;
    const match = have && sourceKey === key();
    $('motif-show-row').classList.toggle('hidden', !have);
    $('opt-motif-on').checked = !!S.motifOn;
    $('motif-remove').classList.toggle('hidden', !have);
    $('motif-mismatch').classList.toggle('hidden', !have || match);
    const L = avail ? layout() : { n: 1 };
    const mnames = { 2: 'hexagonal (p6m)', 3: 'triangular (p3m1)', 4: 'square (p4m)' };
    $('motif-what').textContent = S.kaleidoMode >= 2 && S.kaleidoMode <= 4
      ? `The template holds one cell: the triangle that the ${mnames[S.kaleidoMode] || ''} mirrors repeat. The picture is shown in every triangle, mirrored from neighbor to neighbor.`
      : S.kaleidoMode === 7
      ? `The template holds one cell: the triangle of the ${SF.HYPER[SF.hyperIndex()].name} tiling (one side is curved). The picture is shown in every triangle, mirrored from neighbor to neighbor.`
      : `The template holds ${L.n} cell${L.n > 1 ? 's' : ''}, one for each kind of tile in this tiling. Every tile of that kind shows its cell's picture, turned (and, for mirror-image tiles, flipped) like the tile.`;
  }
  M.sync = sync;

  M.init = function () {
    SF.makeDraggable($('motif-dialog'), $('motif-dialog').querySelector('.ai-head'));
    $('motif-btn').addEventListener('click', () => { $('motif-dialog').classList.toggle('hidden'); sync(); });
    $('motif-close').addEventListener('click', () => $('motif-dialog').classList.add('hidden'));
    $('motif-template').addEventListener('click', () => {
      const nm = S.kaleidoMode >= 2 && S.kaleidoMode <= 4 ? ['', '', 'hexagonal', 'triangular', 'square'][S.kaleidoMode] : S.kaleidoMode === 7 ? 'hyperbolic_' + SF.HYPER[SF.hyperIndex()].name.replace(/[{}]/g, '').replace(',', '-') : S.tileType;
      download(M.template(), `simple_fractal_motif_template_${nm}.png`);
    });
    $('motif-load').addEventListener('click', () => $('motif-file').click());
    $('motif-file').addEventListener('change', (e) => { const f = e.target.files[0]; if (f) loadFile(f); e.target.value = ''; });
    $('opt-motif-on').addEventListener('change', (e) => { S.motifOn = e.target.checked; SF.requestRender(false); });
    $('motif-remove').addEventListener('click', () => { M.remove(); status(''); });
  };
})(window.SF);
