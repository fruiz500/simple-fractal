// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Francisco Ruiz. Part of Simple Fractal, free software under the GNU GPL v3 or later (see LICENSE).
// Simple Fractal — the current view lives in the address (#f=0&x=…&y=…&z=…),
// so any view can be bookmarked or shared, and the help guide can link to
// specific places ("Try this" links).
'use strict';

(function (SF) {
  const U = SF.url = {};
  const S = SF.state;
  let timer = null;
  let lastWritten = '';

  const num = (v, d = 6) => SF.trimNum(v, d);

  U.encode = function () {
    const q = new URLSearchParams();
    q.set('f', S.type);
    q.set('x', S.cx.toPrecision(17).replace(/\.?0+$/, ''));
    q.set('y', S.cy.toPrecision(17).replace(/\.?0+$/, ''));
    q.set('z', S.zoom.toPrecision(6));
    if (Math.abs(S.angle) > 1e-6) q.set('a', num(S.angle * 180 / Math.PI, 3));
    const fam = SF.family();
    if (fam.iterRange) q.set('it', S.maxIter);
    for (const p of fam.params) q.set('p_' + p.key, num(S.params[S.type][p.key]));
    if (S.palette) q.set('pal', S.palette);
    q.set('fr', num(S.freq, 3));
    if (S.phase) q.set('ph', num(S.phase, 3));
    if (S.hue) q.set('hu', Math.round(S.hue));
    if (S.kaleidoMode) { q.set('km', S.kaleidoMode); q.set('kn', S.kaleidoN); }
    if (S.kaleidoMode || S.drosteLens || S.type === 11) {
      if (S.patX || S.patY) { q.set('px', num(S.patX, 4)); q.set('py', num(S.patY, 4)); }
      if (S.patRot) q.set('pr', num(S.patRot * 180 / Math.PI, 2));
      if (S.patScale !== 1) q.set('ps', num(S.patScale, 3));
    }
    if (S.kaleidoMode >= 1 && S.kaleidoMode !== 6 && S.foldOutline) q.set('fo', 1);
    if (S.kaleidoMode === 6) {
      q.set('tt', S.tileType); q.set('ts', num(S.tileSize, 4));
      if (!S.tileOutline) q.set('to', 0);
      if (S.tileMirror) q.set('tm', 1);
      if (S.tileType === 'hat' && S.tileShape !== -1) q.set('tsh', num(S.tileShape, 3));
    }
    if (S.drosteLens) q.set('dl', 1);
    if (S.drosteLens || S.type === 11) {
      // The nesting's own settings (they used to be left out of links; defaults are 2.5, 1 strand, not reversed, round, Escher frame)
      if (S.drosteScale !== 2.5) q.set('ds', num(S.drosteScale, 3));
      if (S.drosteStrands !== 1) q.set('dn', S.drosteStrands);
      if (S.drosteReverse) q.set('dr', 1);
      if (S.drosteRound !== 1) q.set('drd', num(S.drosteRound, 3));
      if (S.type === 11 && S.drosteMotif !== 0 && S.drosteMotif !== 3) q.set('dm', S.drosteMotif);   // the loaded image cannot travel in a link
    }
    if (S.drosteLayer && (S.drosteLens || S.type === 11)) q.set('dfl', num(S.drosteLayer, 4));
    if (S.type === 11) q.set('dv', 2);       // the nest is in the pattern frame and the view moves the seed
    if (S.drosteFeedback && (S.drosteLens || S.type === 11)) {
      q.set('dfb', 1); q.set('dft', S.drosteTurn);
      if (S.drosteCopies) q.set('dfc', S.drosteCopies.trim().split(/\r?\n/).filter(Boolean).join(';'));
      if (S.drosteMirror) q.set('dfm', S.drosteMirror);
      if (S.drosteOffX) q.set('dfx', num(S.drosteOffX, 4));
      if (S.drosteOffY) q.set('dfy', num(S.drosteOffY, 4));
      if (S.fbGest) q.set('dfg', 1);
    }
    if (S.drosteLens && S.kaleidoMode === 6 && S.drosteTiling) q.set('dt', 1);
    if (S.type === 16) {
      q.set('ifs', S.ifsPreset);
      const pr = SF.ifs.PRESETS[S.ifsPreset] || SF.ifs.PRESETS.fern;
      if (S.ifsMaps && SF.ifs.formatMaps(S.ifsMaps) !== SF.ifs.formatMaps(pr.maps)) q.set('im', SF.ifs.formatMaps(S.ifsMaps));
      if (Math.abs(S.ifsWarp - pr.warp) > 1e-6) q.set('iw', num(S.ifsWarp, 3));
    }
    if (S.type === 24 && Math.round(S.params[24].a) === SF.turtle.CUSTOM) q.set('tc', S.turtleCustom);
    return q.toString();
  };

  // Apply a hash string. Returns true if it contained a valid view.
  U.apply = function (hash) {
    const q = new URLSearchParams((hash || '').replace(/^#/, ''));
    if (!q.has('f')) return false;
    const t = parseInt(q.get('f'), 10);
    if (!SF.FAMILIES[t]) return false;
    const n = (k, def) => {
      const v = parseFloat(q.get(k));
      return Number.isFinite(v) ? v : def;
    };
    SF.controls.switchFamily(t, true, q.get('ifs') || undefined);
    S.cx = n('x', S.cx);
    S.cy = n('y', S.cy);
    S.zoom = SF.clampZoom(n('z', S.zoom));
    S.angle = n('a', 0) * Math.PI / 180;
    const fam = SF.family();
    if (fam.iterRange && q.has('it')) S.maxIter = Math.round(SF.clamp(n('it', S.maxIter), fam.iterRange[0], fam.iterRange[1]));
    for (const p of fam.params) {
      if (q.has('p_' + p.key)) S.params[t][p.key] = SF.clamp(n('p_' + p.key, p.def), p.min, p.max);
    }
    if (t === 16 && q.has('im')) {
      const r = SF.ifs.parseMaps(q.get('im').slice(0, 4000));
      if (r.ok) { S.ifsMaps = r.maps; document.getElementById('affine-maps-editor').value = SF.ifs.formatMaps(r.maps); }
    }
    if (t === 16 && q.has('iw')) S.ifsWarp = SF.clamp(n('iw', 0), -1, 1);
    if (t === 24 && q.has('tc')) S.turtleCustom = q.get('tc').slice(0, 2000);
    S.palette = Math.round(SF.clamp(n('pal', 0), 0, 10));
    if (q.has('fr')) S.freq = SF.clamp(n('fr', S.freq), 0.15, 30);
    S.phase = SF.clamp(n('ph', 0), 0, 1);
    S.hue = SF.clamp(n('hu', 0), 0, 360);
    S.kaleidoMode = Math.round(SF.clamp(n('km', 0), 0, 7));
    S.patX = SF.clamp(n('px', 0), -3e4, 3e4);
    S.patY = SF.clamp(n('py', 0), -3e4, 3e4);
    S.patRot = n('pr', 0) * Math.PI / 180;
    S.patScale = SF.clamp(n('ps', 1), 0.15, 1e4);
    S.tileType = SF.tiling.byId(q.get('tt')).id;
    S.tileSize = SF.clamp(n('ts', 0.22), SF.TILE_MIN, SF.TILE_MAX);
    S.tileOutline = q.get('to') !== '0';
    S.tileMirror = q.get('tm') === '1';
    S.foldOutline = q.get('fo') === '1';
    S.tileShape = SF.clamp(n('tsh', -1), -1.5, 1.5);
    if (q.has('kn')) S.kaleidoN = Math.round(SF.clamp(n('kn', 6), S.kaleidoMode === 7 ? 0 : 2, S.kaleidoMode === 7 ? SF.HYPER.length - 1 : 16));
    S.drosteLens = q.get('dl') === '1';
    S.drosteTiling = q.get('dt') === '1';
    S.drosteScale = SF.clamp(n('ds', 2.5), 1.02, 6);
    S.drosteStrands = Math.round(SF.clamp(n('dn', 1), 0, 4));
    S.drosteReverse = q.get('dr') === '1';
    S.drosteRound = SF.clamp(n('drd', 1), 0, 1);
    S.drosteMotif = Math.round(SF.clamp(n('dm', 0), 0, 4));
    if (S.drosteMotif === 3) S.drosteMotif = 0;
    S.drosteFeedback = q.get('dfb') === '1';
    S.drosteCopies = '';
    if (S.drosteFeedback && q.has('dfc')) {
      const txt = q.get('dfc').slice(0, 2000).replace(/;/g, '\n');
      if (SF.nest.parse(txt).ok) S.drosteCopies = txt;
    }
    S.drosteLayer = S.drosteFeedback || S.drosteLens || t === 11 ? n('dfl', 0) : 0;
    S.drosteTurn = SF.clamp(n('dft', 25), -180, 180);
    S.drosteMirror = Math.round(SF.clamp(n('dfm', 0), 0, 3));
    // dfo (older links): the copy's distance off center along +x, as a share of the room left.
    S.drosteOffX = q.has('dfx') ? SF.clamp(n('dfx', 0), -1, 1) : SF.clamp(n('dfo', 0), 0, 0.95) * (1 - 1 / Math.max(S.drosteScale, 1.01));
    S.drosteOffY = SF.clamp(n('dfy', 0), -1, 1);
    S.fbGest = q.get('dfg') === '1';
    if (t === 11 && q.get('dv') !== '2' && !q.has('px') && !q.has('ps') && !q.has('pr')) SF.nest.legacyView();
    SF.controls.syncAll();
    return true;
  };

  // Write the hash a moment after the view settles (never while dragging).
  U.schedule = function () {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (S.interacting) { U.schedule(); return; }
      const h = U.encode();
      if (h === lastWritten) return;
      lastWritten = h;
      try { history.replaceState(null, '', '#' + h); } catch (e) { /* some file:// setups refuse */ }
    }, 600);
  };

  U.init = function () {
    window.addEventListener('hashchange', () => {
      const h = location.hash.replace(/^#/, '');
      if (h && h !== lastWritten) {
        lastWritten = h;
        if (U.apply(h)) SF.requestRender(false);
      }
    });
  };

  U.copyLink = async function () {
    const h = U.encode();
    lastWritten = h;
    try { history.replaceState(null, '', '#' + h); } catch (e) { /* ignore */ }
    const link = location.href.split('#')[0] + '#' + h;
    try {
      await navigator.clipboard.writeText(link);
      SF.toast('Link to this view copied.');
    } catch (e) {
      window.prompt('Copy this link:', link);
    }
  };
})(window.SF);
