// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Francisco Ruiz. Part of Simple Fractal, free software under the GNU GPL v3 or later (see LICENSE).
// Simple Fractal — controls panel: builds the per-family sliders and wires every control.
'use strict';

(function (SF) {
  const C = SF.controls = {};
  const S = SF.state;
  const $ = SF.$;
  const syncers = [];   // functions that copy state -> controls
  let copiesDirty = false;   // the Copies box holds text that was typed but not applied yet

  // Bind a range slider to a state field. `toSlider`/`fromSlider` convert when
  // the slider scale differs from the stored value (e.g. log frequency).
  function bindRange(id, valId, key, fmt, opts = {}) {
    const el = $(id), out = $(valId);
    const toS = opts.toSlider || ((v) => v);
    const fromS = opts.fromSlider || ((v) => v);
    const show = () => { if (out) out.textContent = fmt(S[key]); };
    el.addEventListener('input', () => {
      S[key] = fromS(parseFloat(el.value));
      show();
      if (opts.onChange) opts.onChange();
      SF.requestRender(true);
    });
    syncers.push(() => { el.value = toS(S[key]); show(); });
  }

  function bindCheck(id, key, onChange) {
    const el = $(id);
    el.addEventListener('change', () => {
      S[key] = el.checked;
      if (onChange) onChange();
      SF.requestRender(false);
    });
    syncers.push(() => { el.checked = !!S[key]; });
  }

  function bindSelect(id, key, parse, onChange) {
    const el = $(id);
    el.addEventListener('change', () => {
      S[key] = parse(el.value);
      if (onChange) onChange();
      SF.requestRender(false);
    });
    syncers.push(() => { el.value = String(S[key]); });
  }

  function status(id, msg, isError) {
    const el = $(id);
    el.classList.toggle('hidden', !msg);
    el.classList.toggle('status-error', !!isError);
    el.textContent = msg || '';
  }

  // ---------------- Family selection ----------------
  function buildFamilyMenu() {
    const sel = $('fractal-select');
    sel.innerHTML = '';
    for (const [groupLabel, ids] of SF.MENU) {
      const g = document.createElement('optgroup');
      g.label = groupLabel;
      for (const id of ids) {
        const o = document.createElement('option');
        o.value = String(id);
        o.textContent = SF.FAMILIES[id].menu;
        g.appendChild(o);
      }
      sel.appendChild(g);
    }
    sel.addEventListener('change', () => {
      C.switchFamily(parseInt(sel.value, 10), true);
      SF.requestRender(false);
    });
  }

  // Sliders for the current family's own parameters.
  function buildFamilyParams() {
    const box = $('family-params');
    box.innerHTML = '';
    const fam = SF.family();
    const vals = S.params[S.type];
    for (const p of fam.params) {
      const row = document.createElement('div');
      row.className = 'control-row';
      row.innerHTML = `<div class="control-header"><span></span><span class="control-val"></span></div>
        <input type="range" min="${p.min}" max="${p.max}" step="${p.step}">`;
      row.querySelector('span').textContent = p.label;
      const out = row.querySelector('.control-val');
      const input = row.querySelector('input');
      const show = () => {
        out.textContent = p.names ? p.names[Math.round(vals[p.key])] : Number(vals[p.key]).toFixed(p.digits) + p.unit;
      };
      input.dataset.key = p.key;
      input.value = vals[p.key];
      show();
      input.addEventListener('input', () => {
        vals[p.key] = parseFloat(input.value);
        show();
        if (S.type === 24 && p.key === 'a') {       // each turtle system starts at an iteration that suits it
          const nIn = box.querySelector('input[data-key="n"]');
          if (nIn) { nIn.value = SF.turtle.SYSTEMS[Math.round(vals.a)].n; nIn.dispatchEvent(new Event('input')); }
          syncTurtleEditor();
        }
        SF.requestRender(true);
      });
      box.appendChild(row);
    }

    const presetRow = $('family-preset-row');
    const sel = $('family-preset');
    presetRow.classList.toggle('hidden', !fam.presets);
    if (fam.presets) {
      sel.innerHTML = '<option value="">Choose a preset…</option>';
      fam.presets.forEach(([label], i) => {
        const o = document.createElement('option');
        o.value = String(i);
        o.textContent = label;
        sel.appendChild(o);
      });
    }
  }

  C.switchFamily = function (t, resetView = true, ifsKey) {
    const prev = S.type;
    S.type = t;
    const fam = SF.FAMILIES[t];
    if (resetView) {
      [S.cx, S.cy, S.zoom] = fam.view;
      S.angle = 0;
      S.drosteLayer = 0;
      if (t === 11 && prev !== 11) SF.resetPattern();     // the nest starts centered and unscaled
    }
    S.maxIter = fam.iter;
    S.orbitPt = null;
    if (t === 16) {
      if (ifsKey && SF.ifs.PRESETS[ifsKey]) S.ifsPreset = ifsKey;
      loadIFSPreset(S.ifsPreset, resetView);
    }
    if (t === 10 && !S.customCode) C.compileFormula(false);
    if (SF.isDensity(prev) || SF.isDensity(t)) SF.orbit.draw();
    C.syncAll();
  };

  C.resetView = function () {
    const v = S.type === 16 ? SF.ifs.PRESETS[S.ifsPreset].view : SF.family().view;
    SF.gestures.animateTo(v[0], v[1], v[2], 0, 320);
  };

  // Julia picker: the next tap on the Mandelbrot set becomes c₀.
  C.finishJuliaPick = function (pt) {
    S.pickJulia = false;
    $('pick-julia-btn').classList.remove('active');
    S.params[1].cx = SF.clamp(pt.x, -2, 2);
    S.params[1].cy = SF.clamp(pt.y, -2, 2);
    C.switchFamily(1, true);
    SF.toast(`Julia set for c₀ = ${pt.x.toFixed(4)} ${pt.y < 0 ? '−' : '+'} ${Math.abs(pt.y).toFixed(4)}i`);
    SF.requestRender(false);
  };

  // The Rules box always shows the rules of the chosen L-system (unless you are typing in it).
  function syncTurtleEditor() {
    if (document.activeElement !== $('turtle-editor')) $('turtle-editor').value = SF.turtle.currentText();
  }

  // A list of saved systems with a name box, Save and Delete. get() returns the data to save (or null after
  // reporting a problem), put(data) applies a saved item.
  function bindSaved(kind, ids, get, put) {
    const sel = $(ids.sel), nameIn = $(ids.name);
    const refresh = (pick) => {
      sel.innerHTML = '<option value="">' + sel.options[0].textContent + '</option>';
      for (const nm of SF.saved.list(kind)) {
        const o = document.createElement('option'); o.value = nm; o.textContent = nm; sel.appendChild(o);
      }
      sel.value = pick || '';
    };
    refresh();
    sel.addEventListener('change', () => {
      const d = sel.value ? SF.saved.get(kind, sel.value) : null;
      if (d) put(d);
    });
    $(ids.save).addEventListener('click', () => {
      const nm = nameIn.value.trim() || sel.value;
      if (!nm) { SF.toast('Type a name first.'); return; }
      const d = get();
      if (!d) return;
      if (SF.saved.save(kind, nm, d)) { refresh(nm); nameIn.value = ''; SF.toast(`Saved “${nm}” in this browser.`); }
      else SF.toast('This browser would not let the page store it.');
    });
    $(ids.del).addEventListener('click', () => {
      const nm = sel.value;
      if (!nm) { SF.toast('Choose a saved item first.'); return; }
      if (!window.confirm(`Delete “${nm}” from this browser?`)) return;
      SF.saved.remove(kind, nm); refresh(); SF.toast(`Deleted “${nm}”.`);
    });
  }

  // ---------------- Visibility of groups ----------------
  function syncVisibility() {
    const t = S.type;
    const fam = SF.family();
    const isIFS = t === 16, isDroste = t === 11, own = SF.noAddOns(t);
    $('fractal-select').value = String(t);
    $('julia-tools').classList.toggle('hidden', t !== 0 && t !== 1);
    $('pick-julia-btn').classList.toggle('active', S.pickJulia);
    $('swap-mj-btn').textContent = t === 1 ? 'Show Mandelbrot' : 'Show Julia';
    $('custom-group').classList.toggle('hidden', t !== 10);
    $('ifs-group').classList.toggle('hidden', !isIFS);
    $('turtle-group').classList.toggle('hidden', t !== 24);
    syncTurtleEditor();
    $('iter-row').classList.toggle('hidden', !fam.iterRange);
    if (fam.iterRange) {
      const it = $('param-iter');
      [it.min, it.max, it.step] = fam.iterRange.map(String);
      it.value = S.maxIter;
      $('val-iter').textContent = S.maxIter;
    }

    // Add-on sections
    $('section-kaleido').classList.toggle('hidden', own || isDroste);
    $('kaleido-controls').classList.toggle('hidden', S.kaleidoMode === 0 && t !== 15);
    const tiling = S.kaleidoMode === 6;
    $('tiling-controls').classList.toggle('hidden', !tiling);
    $('row-kaleido-n').classList.toggle('hidden', tiling);
    // The sector slider chooses the hyperbolic tiling {p, q} in that mode.
    const hyp = S.kaleidoMode === 7, kn = $('param-kaleido-n');
    $('label-kaleido-n').textContent = hyp ? 'Hyperbolic Tiling {p, q}' : 'Mirror Sectors N';
    kn.min = hyp ? '0' : '2'; kn.max = hyp ? String(SF.HYPER.length - 1) : '16';
    S.kaleidoN = SF.clamp(S.kaleidoN, +kn.min, +kn.max);
    kn.value = S.kaleidoN;
    $('val-kaleido-n').textContent = hyp ? SF.HYPER[SF.hyperIndex()].name : String(Math.round(S.kaleidoN));
    $('row-tile-shape').classList.toggle('hidden', !(tiling && S.tileType === 'hat'));
    $('row-fold-outline').classList.toggle('hidden', tiling || S.kaleidoMode === 0);
    $('row-droste-tiling').classList.toggle('hidden', !tiling);
    $('row-tile-mirror').classList.toggle('hidden', !(tiling && SF.tiling.byId(S.tileType).chiral));
    $('row-anim-turn').classList.toggle('hidden', !fam.turnKey);
    $('section-droste').classList.toggle('hidden', own);
    $('droste-section-label').textContent = isDroste ? 'Droste & Feedback Settings' : 'Add-On: Droste & Feedback Lens';
    $('droste-lens-row').classList.toggle('hidden', isDroste);
    $('droste-group').classList.toggle('hidden', !isDroste && !S.drosteLens);
    $('droste-motif-row').classList.toggle('hidden', !isDroste);
    const fbk = !!S.drosteFeedback;
    for (const id of ['row-droste-strands', 'row-droste-reverse']) $(id).classList.toggle('hidden', fbk);
    const cust = !!S.drosteCopies;
    $('row-droste-turn').classList.toggle('hidden', !fbk || cust);
    $('row-droste-fbgest').classList.toggle('hidden', !fbk);
    $('row-droste-mirror').classList.toggle('hidden', !fbk);
    $('row-droste-copies').classList.toggle('hidden', !fbk);
    $('row-droste-scale').classList.toggle('hidden', cust);
    $('row-droste-escher').classList.toggle('hidden', cust);
    $('section-image').classList.toggle('hidden', own);
    $('orbit-row').classList.toggle('hidden', !fam.orbit);
    $('precision-select').disabled = !fam.df64;
    SF.motif.sync();
    const noPano = SF.pano.unsupported();
    $('pano-btn').classList.toggle('dim', !!noPano);
    $('pano-btn').title = noPano || 'Save a 2:1 equirectangular JPEG to open in a panorama viewer such as Simple Pano';
    SF.panels.syncRail();
  }

  // Copy the tile size (changed by gestures) back to its slider.
  C.syncPatternUI = function () {
    const lt = Math.log(0.8 / SF.TILE_MIN);   // the slider's range; gestures can zoom the tiles much further
    $('param-tile-size').value = 100 * Math.log(S.tileSize / SF.TILE_MIN) / lt;
    $('val-tile-size').textContent = S.tileSize.toFixed(3);
  };

  C.syncCrosshairReadout = function () {
    $('val-crosshair-readout').textContent = `(${S.focalX.toFixed(2)}, ${S.focalY.toFixed(2)})`;
  };

  C.syncAll = function () {
    for (const f of syncers) f();
    buildFamilyParams();
    syncVisibility();
    C.syncCrosshairReadout();
    syncAnimationLoop();
  };

  // ---------------- Custom formula ----------------
  C.compileFormula = function (report = true) {
    const conv = SF.formulaToGLSL($('custom-math-expr').value);
    if (!conv.ok) { if (report) status('glsl-status', conv.error, true); return false; }
    S.customFormula = $('custom-math-expr').value;
    $('custom-glsl-code').value = conv.glsl;
    return C.compileGLSL(report);
  };

  C.compileGLSL = function (report = true) {
    const code = $('custom-glsl-code').value;
    const res = SF.renderer.prepare(10, code);
    if (report) {
      if (res.ok) status('glsl-status', 'Compiled successfully.', false);
      else status('glsl-status', res.error, true);
    }
    if (res.ok) SF.requestRender(false);
    return res.ok;
  };

  // ---------------- Affine IFS ----------------
  function loadIFSPreset(key, setView) {
    const pr = SF.ifs.PRESETS[key] || SF.ifs.PRESETS.fern;
    S.ifsPreset = key;
    S.ifsMaps = pr.maps.map((r) => r.slice());
    S.ifsWarp = pr.warp;
    if (setView) {
      [S.cx, S.cy, S.zoom] = pr.view;
      S.angle = 0;
    }
    $('affine-preset').value = key;
    $('affine-maps-editor').value = SF.ifs.formatMaps(S.ifsMaps);
    status('ifs-status', '');
  }

  // ---------------- Animation of phase / hue / light ----------------
  let animLoop = null, lastAnim = 0;
  function syncAnimationLoop() {
    const on = S.animPhase || S.animHue || S.animLight || (S.animTurn && !!SF.family().turnKey);
    if (on && !animLoop) {
      lastAnim = performance.now();
      animLoop = requestAnimationFrame(stepAnimation);
    } else if (!on && animLoop) {
      cancelAnimationFrame(animLoop);
      animLoop = null;
    }
  }
  function stepAnimation(now) {
    const dt = Math.min((now - lastAnim) / 1000, 0.05);
    lastAnim = now;
    const dir = S.animReverse ? -1 : 1;
    const wrap = (v, m) => ((v % m) + m) % m;
    if (S.animPhase) S.phase = wrap(S.phase + dir * dt * 0.16 * S.animSpeed, 1);
    if (S.animHue) S.hue = wrap(S.hue + dir * dt * 42 * S.animSpeed, 360);
    if (S.animLight) S.azimuth = wrap(S.azimuth + dir * dt * 48 * S.animSpeed, 360);
    const tk = SF.family().turnKey;
    if (S.animTurn && tk) {
      const v = S.params[S.type];
      v[tk] = wrap(v[tk] + 180 + dir * dt * 10 * S.animSpeed, 360) - 180;
      const inp = $('family-params').querySelector(`input[data-key="${tk}"]`);
      if (inp) { inp.value = v[tk]; inp.closest('.control-row').querySelector('.control-val').textContent = v[tk].toFixed(1) + '°'; }
    }
    for (const [id, out, key, f] of [['param-phase', 'val-phase', 'phase', (v) => v.toFixed(2)],
      ['param-hue', 'val-hue', 'hue', (v) => `${Math.round(v)}°`],
      ['param-azimuth', 'val-azimuth', 'azimuth', (v) => `${Math.round(v)}°`]]) {
      $(id).value = S[key];
      $(out).textContent = f(S[key]);
    }
    SF.requestRender(false, true);
    animLoop = requestAnimationFrame(stepAnimation);
  }

  // ---------------- Image texture ----------------
  function loadImageFile(file) {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const maxDim = Math.min(2048, SF.renderer.maxSize());
      const k = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
      const w = Math.max(2, Math.round(img.naturalWidth * k));
      const h = Math.max(2, Math.round(img.naturalHeight * k));
      const off = document.createElement('canvas');
      off.width = w;
      off.height = h;
      off.getContext('2d').drawImage(img, 0, 0, w, h);
      URL.revokeObjectURL(url);
      SF.renderer.setImage(off);
      S.hasImage = true;
      S.useImage = true;
      S.texAspect = w / h;
      if (S.type === 11) S.drosteMotif = 3;
      status('img-status', `Loaded: ${file.name} (${w}×${h})`);
      C.syncAll();
      SF.requestRender(false);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      status('img-status', 'Could not read that image file.', true);
    };
    img.src = url;
  }

  // ---------------- Wiring ----------------
  C.init = function () {
    buildFamilyMenu();

    $('family-preset').addEventListener('change', (e) => {
      const fam = SF.family();
      const i = parseInt(e.target.value, 10);
      if (!fam.presets || !Number.isFinite(i)) return;
      const pv = Object.assign({}, fam.presets[i][1]);
      if (pv.d) {
        S.drosteCopies = ''; copiesDirty = false;
        if (S.type === 11) { SF.resetPattern(); S.cx = S.cy = 0; S.zoom = 1; S.angle = 0; }
        Object.assign(S, pv.d); delete pv.d;
        S.drosteLayer = 0;
        S.useImage = S.drosteMotif === 3 && S.hasImage;
        C.syncAll();
      }
      if (pv.tc !== undefined) { S.turtleCustom = pv.tc; delete pv.tc; }     // a preset may carry the rules of a custom turtle system
      Object.assign(S.params[S.type], pv);
      buildFamilyParams();
      syncVisibility();
      $('family-preset').value = String(i);
      SF.requestRender(false);
    });

    $('pick-julia-btn').addEventListener('click', () => {
      S.pickJulia = !S.pickJulia;
      if (S.pickJulia && S.type !== 0) C.switchFamily(0, true);
      syncVisibility();
      if (S.pickJulia) SF.toast('Tap a point of the Mandelbrot set to use it as c₀.');
      SF.requestRender(false);
    });
    $('swap-mj-btn').addEventListener('click', () => {
      S.pickJulia = false;
      C.switchFamily(S.type === 1 ? 0 : 1, true);
      SF.requestRender(false);
    });

    $('param-iter').addEventListener('input', (e) => {
      S.maxIter = parseInt(e.target.value, 10);
      $('val-iter').textContent = S.maxIter;
      SF.requestRender(true);
    });

    // Custom formula
    $('custom-math-expr').value = S.customFormula;
    $('build-math-btn').addEventListener('click', () => C.compileFormula(true));
    $('custom-math-expr').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); C.compileFormula(true); }
    });
    $('apply-glsl-btn').addEventListener('click', () => C.compileGLSL(true));
    $('reset-glsl-btn').addEventListener('click', () => {
      $('custom-math-expr').value = SF.DEFAULT_FORMULA;
      C.compileFormula(true);
    });

    // Affine IFS
    const presetSel = $('affine-preset');
    for (const [key, pr] of Object.entries(SF.ifs.PRESETS)) {
      const o = document.createElement('option');
      o.value = key;
      o.textContent = pr.label;
      presetSel.appendChild(o);
    }
    presetSel.addEventListener('change', () => {
      loadIFSPreset(presetSel.value, true);
      C.syncAll();
      SF.requestRender(false);
    });
    bindRange('param-ifs-warp', 'val-ifs-warp', 'ifsWarp', (v) => v.toFixed(2));
    bindRange('param-ifs-points', 'val-ifs-points', 'ifsPointsM', (v) => `${v.toFixed(2)}M`);
    $('turtle-apply').addEventListener('click', () => {
      const text = $('turtle-editor').value;
      const res = SF.turtle.parse(text);
      if (!res.ok) { status('turtle-status', res.error, true); return; }
      S.turtleCustom = text;
      S.params[24].a = SF.turtle.CUSTOM;
      status('turtle-status', 'Drawn. Use the Iterations slider for more detail.', false);
      buildFamilyParams();
      SF.requestRender(false);
    });
    $('turtle-example').addEventListener('click', () => { $('turtle-editor').value = SF.turtle.currentText(); status('turtle-status', ''); });
    bindSaved('turtle', { sel: 'turtle-saved', name: 'turtle-save-name', save: 'turtle-save', del: 'turtle-delete' },
      () => {
        const text = $('turtle-editor').value, res = SF.turtle.parse(text);
        if (!res.ok) { status('turtle-status', res.error, true); return null; }
        return { text };
      },
      (d) => {
        S.turtleCustom = d.text; S.params[24].a = SF.turtle.CUSTOM;
        status('turtle-status', '');
        buildFamilyParams(); syncVisibility(); SF.requestRender(false);
      });
    bindSaved('ifs', { sel: 'ifs-saved', name: 'ifs-save-name', save: 'ifs-save', del: 'ifs-delete' },
      () => {
        const res = SF.ifs.parseMaps($('affine-maps-editor').value);
        if (!res.ok) { status('ifs-status', res.error, true); return null; }
        return { maps: $('affine-maps-editor').value, warp: S.ifsWarp };
      },
      (d) => {
        const res = SF.ifs.parseMaps(d.maps);
        if (!res.ok) { status('ifs-status', res.error, true); return; }
        S.ifsMaps = res.maps; S.ifsWarp = d.warp || 0;
        $('affine-maps-editor').value = d.maps;
        status('ifs-status', res.warning || 'Loaded.', !!res.warning);
        C.syncAll(); SF.requestRender(false);
      });
    $('apply-ifs-btn').addEventListener('click', () => {
      const res = SF.ifs.parseMaps($('affine-maps-editor').value);
      if (!res.ok) { status('ifs-status', res.error, true); return; }
      S.ifsMaps = res.maps;
      status('ifs-status', res.warning || `Applied ${res.maps.length} affine map(s); probabilities rescaled to add up to 1.`, !!res.warning);
      SF.requestRender(false);
    });
    $('reseed-ifs-btn').addEventListener('click', () => { SF.ifs.reseed(); SF.requestRender(false); });

    // Color, lighting, animation
    bindSelect('palette-select', 'palette', (v) => parseInt(v, 10));
    bindRange('param-freq', 'val-freq', 'freq', (v) => `${v.toFixed(2)}×`,
      { toSlider: SF.freqToSlider, fromSlider: SF.sliderToFreq });
    bindRange('param-hue', 'val-hue', 'hue', (v) => `${Math.round(v)}°`);
    bindRange('param-phase', 'val-phase', 'phase', (v) => v.toFixed(2));
    bindRange('param-brightness', 'val-brightness', 'brightness', (v) => `${v.toFixed(2)}×`);
    bindCheck('opt-lighting', 'lighting', () => {
      if (!S.lighting && S.animLight) { S.animLight = false; $('opt-anim-light').checked = false; syncAnimationLoop(); }
    });
    bindRange('param-relief', 'val-relief', 'relief', (v) => v.toFixed(2));
    bindRange('param-azimuth', 'val-azimuth', 'azimuth', (v) => `${Math.round(v)}°`);
    bindCheck('opt-anim-phase', 'animPhase', syncAnimationLoop);
    bindCheck('opt-anim-hue', 'animHue', syncAnimationLoop);
    bindCheck('opt-anim-light', 'animLight', () => {
      if (S.animLight && !S.lighting) { S.lighting = true; $('opt-lighting').checked = true; }
      syncAnimationLoop();
    });
    bindCheck('opt-anim-turn', 'animTurn', syncAnimationLoop);
    bindCheck('opt-anim-reverse', 'animReverse');
    bindRange('param-anim-speed', 'val-anim-speed', 'animSpeed', (v) => `${v.toFixed(2)}×`);
    bindCheck('opt-de', 'deGlow');

    // Add-on: kaleidoscope
    bindSelect('kaleido-pattern', 'kaleidoMode', (v) => parseInt(v, 10), () => {
      if (S.kaleidoMode === 7 && !S.hypSeen) { S.kaleidoN = 4; S.hypSeen = true; }   // start at {6,4}, Circle Limit IV's tiling
      syncVisibility();
    });
    for (const tp of SF.tiling.TYPES) {
      const o = document.createElement('option');
      o.value = tp.id;
      o.textContent = tp.name;
      $('tiling-type').appendChild(o);
    }
    bindSelect('tiling-type', 'tileType', (v) => v, syncVisibility);
    bindRange('param-tile-shape', 'val-tile-shape', 'tileShape', (v) => {
      if (Math.abs(v + 1) < 0.015) return 'Hat';
      if (Math.abs(v) < 0.015) return 'Tile(1, 1)';
      if (Math.abs(v - 1) < 0.015) return 'Turtle';
      return `a : b = ${Math.pow(3, v / 2).toFixed(2)}`;
    });
    // Tile size on a log scale: the useful range spans a factor of about 65.
    const lt = Math.log(0.8 / SF.TILE_MIN);   // the slider's range; gestures can zoom the tiles much further
    bindRange('param-tile-size', 'val-tile-size', 'tileSize', (v) => v.toFixed(3), {
      toSlider: (v) => 100 * Math.log(v / SF.TILE_MIN) / lt,
      fromSlider: (v) => SF.TILE_MIN * Math.exp(lt * v / 100)
    });
    bindCheck('opt-pat-mode', 'patMode', () => { $('opt-pat-mode2').checked = S.patMode; });
    bindCheck('opt-pat-mode2', 'patMode', () => { $('opt-pat-mode').checked = S.patMode; });
    bindCheck('opt-tile-outline', 'tileOutline');
    bindCheck('opt-tile-mirror', 'tileMirror');
    bindCheck('opt-fold-outline', 'foldOutline');
    bindRange('param-kaleido-n', 'val-kaleido-n', 'kaleidoN', (v) => S.kaleidoMode === 7 ? SF.HYPER[SF.hyperIndex()].name : String(Math.round(v)));
    // One shared seam-smoothing value, shown in both the kaleidoscope and Droste groups
    bindRange('param-edge-smooth', 'val-edge-smooth', 'edgeSmooth', (v) => `${Math.round(v * 100)}%`,
      { toSlider: (v) => v * 100, fromSlider: (v) => v / 100, onChange: () => C.syncAll() });
    bindRange('param-droste-smooth', 'val-droste-smooth', 'edgeSmooth', (v) => `${Math.round(v * 100)}%`,
      { toSlider: (v) => v * 100, fromSlider: (v) => v / 100, onChange: () => C.syncAll() });

    // Add-on: Droste
    bindCheck('opt-droste-lens', 'drosteLens', syncVisibility);
    bindSelect('droste-motif', 'drosteMotif', (v) => parseInt(v, 10), () => {
      if (S.drosteMotif === 4) S.drosteRound = 0;     // a rectangle seed wants square corners (Roundness slider changes it)
      if (S.drosteMotif === 3) {
        S.useImage = true;
        if (!S.hasImage) $('image-input').click();
      } else S.useImage = false;
      C.syncAll();
    });
    bindRange('param-droste-round', 'val-droste-round', 'drosteRound', (v) => `${Math.round(v * 100)}%`,
      { toSlider: (v) => v * 100, fromSlider: (v) => v / 100 });
    bindRange('param-droste-scale', 'val-droste-scale', 'drosteScale', (v) => v.toFixed(2));
    bindRange('param-droste-strands', 'val-droste-strands', 'drosteStrands', (v) => String(Math.round(v)));
    bindCheck('opt-droste-reverse', 'drosteReverse');
    // "Escher Twist" is the classic conformal spiral; unticked, the nesting is feedback (copies that turn, mirror, shift)
    const escher = $('opt-droste-escher');
    escher.addEventListener('change', () => { S.drosteFeedback = !escher.checked; syncVisibility(); SF.requestRender(false); });
    syncers.push(() => { escher.checked = !S.drosteFeedback; });
    // The Copies box shows the line(s) that make the picture: the sliders' one copy (kept up to date), or your own list
    const copiesBox = $('droste-copies');
    const showCopies = () => { copiesBox.value = S.drosteCopies || SF.nest.sliderLine(); copiesDirty = false; };
    const refreshCopies = () => { if (!copiesDirty || !S.drosteCopies) showCopies(); };   // typed text is kept until applied
    copiesBox.addEventListener('input', () => { copiesDirty = true; });
    syncers.push(refreshCopies);
    bindRange('param-droste-turn', 'val-droste-turn', 'drosteTurn', (v) => `${v > 0 ? 'right ' : v < 0 ? 'left ' : ''}${Math.abs(Math.round(v))}°`,
      { onChange: refreshCopies });
    bindSelect('droste-mirror', 'drosteMirror', (v) => parseInt(v, 10), () => { S.drosteLayer = 0; refreshCopies(); });
    bindCheck('opt-droste-fbgest', 'fbGest', () => {
      if (S.fbGest) SF.toast('Drag moves the copies; twist and pinch (or right-drag, wheel) turn and size them. Hold Shift to move the whole nest.');
    });
    // Fraksl gestures change the copy: show the new values without rebuilding the panel.
    C.syncFeedbackUI = function () {
      $('param-droste-turn').value = S.drosteTurn;
      $('val-droste-turn').textContent = `${S.drosteTurn > 0 ? 'right ' : S.drosteTurn < 0 ? 'left ' : ''}${Math.abs(Math.round(S.drosteTurn))}°`;
      $('param-droste-scale').value = S.drosteScale;
      $('val-droste-scale').textContent = S.drosteScale.toFixed(2);
      refreshCopies();
    };
    $('param-droste-scale').addEventListener('input', refreshCopies);
    $('droste-copies-apply').addEventListener('click', () => {
      const res = SF.nest.parse(copiesBox.value);
      if (!res.ok) { status('droste-copies-status', res.error, true); return; }
      S.drosteFeedback = true;
      S.drosteLayer = 0;
      copiesDirty = false;
      if (SF.nest.toSliders(copiesBox.value)) {
        status('droste-copies-status', 'One turned, shrunk copy: the sliders now hold it.', false);
      } else {
        S.drosteCopies = copiesBox.value.trim();
        status('droste-copies-status', `${res.maps.length} cop${res.maps.length === 1 ? 'y' : 'ies'} in use.`, false);
      }
      C.syncAll(); SF.requestRender(false);
    });
    $('droste-copies-sliders').addEventListener('click', () => {
      S.drosteCopies = '';
      S.drosteLayer = 0;
      copiesDirty = false;
      status('droste-copies-status', '');
      C.syncAll(); SF.requestRender(false);
    });
    bindSaved('droste', { sel: 'droste-saved', name: 'droste-save-name', save: 'droste-save', del: 'droste-delete' },
      () => {
        const res = SF.nest.parse(copiesBox.value);
        if (!res.ok) { status('droste-copies-status', res.error, true); return null; }
        return { text: copiesBox.value.trim(), round: S.drosteRound };
      },
      (d) => {
        const res = SF.nest.parse(d.text);
        if (!res.ok) { status('droste-copies-status', res.error, true); return; }
        S.drosteFeedback = true; S.drosteLayer = 0; copiesDirty = false;
        if (!SF.nest.toSliders(d.text)) S.drosteCopies = d.text;
        if (Number.isFinite(d.round)) S.drosteRound = d.round;
        status('droste-copies-status', 'Loaded.', false);
        C.syncAll(); SF.requestRender(false);
      });
    bindCheck('opt-droste-tiling', 'drosteTiling');
    const resetCross = () => { SF.resetPattern(); C.syncAll(); SF.requestRender(false); };
    $('reset-droste-center-btn').addEventListener('click', resetCross);
    $('reset-kaleido-center-btn').addEventListener('click', resetCross);

    // Add-on: image
    bindCheck('opt-use-image', 'useImage', () => {
      if (S.useImage && !S.hasImage) $('image-input').click();
      if (S.type === 11) S.drosteMotif = S.useImage ? 3 : 0;
      C.syncAll();
    });
    $('image-upload-btn').addEventListener('click', () => $('image-input').click());
    $('image-input').addEventListener('change', (e) => {
      const f = e.target.files && e.target.files[0];
      if (f) loadImageFile(f);
      e.target.value = '';
    });

    // Precision & performance
    bindSelect('precision-select', 'precisionMode', (v) => v);
    bindSelect('moveres-select', 'moveRes', (v) => v);
    bindCheck('opt-hidpi', 'hidpi');
    bindRange('param-rough', 'val-rough', 'roughLevel', (v) => SF.ROUGH_NAMES[Math.round(v)], { fromSlider: Math.round });

    // Navigation & export
    bindCheck('opt-inertia', 'inertia', () => { if (!S.inertia) SF.gestures.stopInertia(); });
    bindCheck('opt-rot-inertia', 'rotInertia');
    bindCheck('opt-orbit', 'orbit', () => {
      if (!S.orbit) S.orbitPt = null;
      else SF.toast('Tap any point to see its orbit z₀, z₁, z₂, …');
      SF.orbit.draw();
    });
    $('reset-view-btn').addEventListener('click', C.resetView);
    $('reset-rot-btn').addEventListener('click', () => SF.gestures.animateTo(S.cx, S.cy, S.zoom, 0, 260));
    $('hud-angle').addEventListener('click', () => SF.gestures.animateTo(S.cx, S.cy, S.zoom, 0, 260));
    $('copy-link-btn').addEventListener('click', SF.url.copyLink);
    $('pano-btn').addEventListener('click', SF.pano.save);
    $('export-1x-btn').addEventListener('click', () => SF.exportPNG(1));
    $('export-2x-btn').addEventListener('click', () => SF.exportPNG(2));

    $('clean-shot-btn').addEventListener('click', SF.cleanShot);
    $('help-btn').addEventListener('click', () => window.open('help/index.html', 'simple-fractal-help'));
    $('fullscreen-btn').addEventListener('click', SF.panels.toggleFullscreen);
  };
})(window.SF);
