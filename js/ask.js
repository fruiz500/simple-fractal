// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Francisco Ruiz. Part of Simple Fractal, free software under the GNU GPL v3 or later (see LICENSE).
// Simple Fractal — the Ask AI dialog.
// "Suggest Fractals": the AI reads a catalog of the app (families, parameters with their ranges, presets,
// palettes, add-ons; built here from the app's own tables) and answers with view addresses, the same
// "#f=…&x=…" strings the help's "Try this" links use. The app opens them with its own address reader,
// which clamps every value to its slider's range, so a wrong answer cannot break anything.
// "Explain This View": a small screenshot and the current settings are sent; the answer is shown as text.
'use strict';

(function (SF) {
  const S = SF.state;
  const $ = SF.$;
  const A = SF.ask = {};
  let photo = null;          // attached photo as a JPEG data URL
  let before = null;         // the view before the first suggestion was opened

  // ---------------- What the AI is told about the app ----------------
  let catalogText = '';
  function catalog() {
    if (catalogText) return catalogText;
    const opts = (id) => Array.from($(id).options).map((o) => [o.value, o.textContent.trim()]);
    const fams = [];
    for (const f of Object.keys(SF.FAMILIES).map(Number).sort((a, b) => a - b)) {
      if (f === 10) continue;                     // custom formula: its formula is not part of an address
      const F = SF.FAMILIES[f];
      const o = { f, name: F.name, formula: F.formula, defaultView: { x: F.view[0], y: F.view[1], z: F.view[2] } };
      if (F.iterRange) o.it = { min: F.iterRange[0], max: F.iterRange[1], def: F.iter };
      if (F.maxZoom) o.maxZoom = F.maxZoom;
      if (F.params.length) {
        o.params = F.params.map((p) => Object.assign({ key: 'p_' + p.key, label: p.label, min: p.min, max: p.max, def: p.def },
          p.names ? { valueNames: p.names } : {}));
      }
      if (F.presets) {
        const DK = { drosteFeedback: 'dfb', drosteTurn: 'dft', drosteMirror: 'dfm', drosteOffX: 'dfx', drosteOffY: 'dfy', fbGest: 'dfg', patScale: 'ps', drosteScale: 'ds', drosteStrands: 'dn', drosteReverse: 'dr', drosteRound: 'drd', drosteMotif: 'dm', drosteCopies: 'dfc' };
        o.presets = F.presets.map(([name, v]) => ({ name, set: Object.assign(
          Object.fromEntries(Object.entries(v).filter(([k]) => k !== 'tc' && k !== 'd').map(([k, x]) => ['p_' + k, x])),
          Object.fromEntries(Object.entries(v.d || {}).map(([k, x]) => [DK[k], x === true ? 1 : x === false ? 0 : k === 'drosteCopies' ? String(x).split('\n').join(';') : x]))) }));
      }
      if (f === 16) o.ifs = Object.entries(SF.ifs.PRESETS).map(([key, p]) => ({ key, name: p.label, view: { x: p.view[0], y: p.view[1], z: p.view[2] } }));
      if (SF.noAddOns(f)) o.addOns = false;
      fams.push(o);
    }
    const cat = {
      families: fams,
      palettes: opts('palette-select'),
      kaleidoscopeModes: opts('kaleido-pattern'),
      tilings: opts('tiling-type'),
      tileSize: { min: SF.TILE_MIN, max: SF.TILE_MAX, def: 0.22 }
    };
    catalogText = JSON.stringify(cat);
    return catalogText;
  }

  const SUGGEST_SYSTEM = () => `You pick views in Simple Fractal, a browser fractal explorer, to match what the user describes or shows in a photo.
A view is an address: key=value pairs joined by &, like the app's own links. Keys:
- f: family number (required; see the catalog).
- x, y: center of the window in the family's plane. z: zoom; 1 is the family's normal view, about 3.2 units across the window's shorter side divided by z. a: rotation in degrees.
- it: iterations, within the family's range. p_<key>: the family's parameters, within min..max (valueNames list what whole-number values mean).
- pal: palette index; fr: color band frequency (0.15 to 30, 1.5 normal; higher means more, narrower bands); ph: palette phase 0..1; hu: hue shift 0..360.
- Add-ons, only for families without addOns:false: km kaleidoscope mode (catalog list; 0 off); kn mirror sectors 2..16 for km 1 and 5; with km=6 an aperiodic tiling: tt tiling id, ts tile size; with km=7 a hyperbolic tiling (Escher's Circle Limit) and kn 0..9 picks {p,q} from [{4,5},{5,4},{3,7},{7,3},{6,4},{4,6},{8,3},{3,8},{5,5},{4,8}]; fo=1 draws the mirror lines of modes 1 to 5 and 7; dl=1 the Droste spiral lens; with dl=1 or f=11 also dfb=1 for feedback nesting (the copy turns by dft degrees, negative = left, and sits at dfx, dfy in -1..1; dfm folds the whole picture before each copy: 0 none, 1 left-right, 2 up-down, 3 both), ds scale ratio 1.02..6, dv=2 with f=11 (always add it: x,y,z,a then move the seed inside the nest, and px,py,ps,pr move the nest), dn strands 0..4, dr=1 reverse spiral, drd roundness 0..1, dm motif (f=11 only; 0 gallery, 1 checkerboard, 2 rings, 4 plain rectangle); dfc = up to 8 copies for feedback nesting, each "prob,a,b,c,d,e,f" (prob unused; x'=a·x+b·y+e, y'=c·x+d·y+f, in a frame spanning -1..1; every copy must be smaller than the frame, |ad-bc|<1) joined by ';', which replaces the dft/dfm/dfo sliders.
- ifs=<key> chooses the shape in family 16.
Rules: start from a family's default view or a preset when one fits, and only zoom to places you are sure contain structure. Keep every value in range. Make the suggestions differ from each other (different families or settings). Use only the keys above.
Examples of good answers: a fern is f=16&ifs=fern; frost, lightning or a snowflake's branching is a Julia dendrite, f=1&p_cx=0&p_cy=1 (check the parameter names in the catalog); a nautilus or seashell is a spiral, such as f=0&x=-0.7453&y=0.1127&z=300 (a seahorse-valley spiral) or the Droste family; a coral or tree is an IFS preset or a turtle-graphics plant (f=24, p_a 11 to 14); a Koch snowflake is f=24&p_a=0&p_n=5, a space-filling maze is the Hilbert curve f=24&p_a=5&p_n=6; a snowflake can also be f=0 with km=1&kn=6; Escher-like or stained glass is a kaleidoscope or km=7.
Answer with JSON only, no other text: {"suggestions":[{"title":"a few words","why":"one sentence on why this fractal resembles the request","hash":"f=..."}]} with 1 to 3 suggestions.
Catalog: ${catalog()}`;

  const EXPLAIN_SYSTEM = `You are the guide built into Simple Fractal, a browser fractal explorer. A student who has taken first-year college calculus is looking at the attached screenshot. Explain what they see: which mathematical object this is, what the shapes and colors mean, and one thing worth trying next in the app. About 150 to 250 words, plain paragraphs, no headings, lists or Markdown. Unicode math such as zₙ₊₁ = zₙ² + c is fine. Where the picture or the settings leave something uncertain, say so rather than guess.`;

  function describeSettings() {
    const F = SF.family(), v = S.params[S.type];
    const lines = [`Family: ${F.name} (${S.type === 10 ? 'zₙ₊₁ = ' + S.customFormula : F.formula})`,
      `Window center: ${S.cx} + ${S.cy}i; zoom ${S.zoom} (1 = the family's normal view); rotation ${(S.angle * 180 / Math.PI).toFixed(1)}°`];
    if (F.iterRange) lines.push(`Iterations: ${S.maxIter}`);
    for (const p of F.params) lines.push(`${p.label}: ${p.names ? p.names[Math.round(v[p.key])] : v[p.key]}`);
    if (S.type === 16) lines.push(`Shape: ${SF.ifs.PRESETS[S.ifsPreset].label}`);
    lines.push(`Palette: ${$('palette-select').selectedOptions[0].textContent}`);
    if (!SF.noAddOns()) {
      if (S.kaleidoMode) lines.push(`Kaleidoscope: ${$('kaleido-pattern').selectedOptions[0].textContent}${S.kaleidoMode === 6 ? ' (' + SF.tiling.byId(S.tileType).name + ')' : ''}`);
      if (S.drosteLens) lines.push('Droste spiral lens: on');
    }
    const dim = $('hud-dim') && $('hud-dim').textContent.trim();
    if (dim) lines.push(`Readout near the pointer: ${dim}`);
    lines.push(`Address: #${SF.url.encode()}`);
    return lines.join('\n');
  }

  // ---------------- Pictures ----------------
  function shrink(src, w, h, max = 768) {
    const k = Math.min(1, max / Math.max(w, h));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
    c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.85);
  }
  const screenshot = () => { const c = SF.renderer.canvas; return shrink(c, c.width, c.height); };

  function loadPhoto(file) {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      photo = shrink(img, img.naturalWidth, img.naturalHeight);
      URL.revokeObjectURL(url);
      $('ai-photo-img').src = photo;
      $('ai-photo').classList.remove('hidden');
    };
    img.onerror = () => { URL.revokeObjectURL(url); status('That file could not be read as a picture.', true); };
    img.src = url;
  }

  // ---------------- Answers ----------------
  function parseJSON(t) {
    t = t.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
    const a = t.indexOf('{'), b = t.lastIndexOf('}');
    if (a < 0 || b < a) throw new Error('The answer held no suggestions.');
    return JSON.parse(t.slice(a, b + 1));
  }

  function status(msg, err = false) {
    const el = $('ai-status');
    el.textContent = msg || '';
    el.classList.toggle('hidden', !msg);
    el.classList.toggle('status-error', err);
  }
  function busy(on) {
    $('ai-suggest').disabled = on; $('ai-explain').disabled = on; $('ai-formula').disabled = on;
    $('ai-stop').classList.toggle('hidden', !on);
  }

  function open(hash) {
    if (!before) before = SF.url.encode();
    if (!SF.url.apply(hash)) return false;
    SF.requestRender(false);
    $('ai-back').classList.remove('hidden');
    return true;
  }

  function showSuggestions(list) {
    const box = $('ai-results');
    box.innerHTML = '';
    let shown = 0;
    for (const s of list) {
      if (!s || typeof s.hash !== 'string') continue;
      const hash = s.hash.replace(/^.*#/, '').trim();
      if (!/(^|&)f=\d+/.test(hash)) continue;
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'ai-sugg';
      const t = document.createElement('b'); t.textContent = s.title || 'Suggestion';
      const w = document.createElement('span'); w.textContent = s.why || '';
      b.append(t, w);
      b.addEventListener('click', () => {
        if (!open(hash)) { status('That suggestion was not a valid view.', true); return; }
        for (const x of box.querySelectorAll('.ai-sugg')) x.classList.toggle('active', x === b);
      });
      box.appendChild(b);
      if (++shown === 3) break;
    }
    if (!shown) { status('The answer held no usable views. Try again, or rephrase.', true); return; }
    status('');
    box.querySelector('.ai-sugg').click();      // open the first one right away
  }

  function showText(t) {
    const box = $('ai-results');
    box.innerHTML = '';
    const div = document.createElement('div');
    div.className = 'ai-text';
    for (const para of t.replace(/\*\*/g, '').split(/\n\s*\n/)) {
      const p = document.createElement('p');
      p.textContent = para.trim();
      if (p.textContent) div.appendChild(p);
    }
    box.appendChild(div);
  }

  async function suggest() {
    const text = $('ai-prompt').value.trim();
    if (!text && !photo) { status('Describe something, or attach a photo.', true); return; }
    busy(true);
    status(`Asking ${SF.ai.PROVIDERS[SF.ai.provider].label} (${SF.ai.model})…`);
    try {
      const q = (text ? `The user wants: ${text}` : 'Find fractals that resemble the attached photo.') +
        (photo && text ? '\nA photo of it is attached.' : '') +
        `\nThe view on screen now is #${SF.url.encode()}. If the request changes that view ("less busy", "more blue", "zoom into the spiral", "same but with mirrors"), return changed versions of it, keeping what was not mentioned. If it asks for something unrelated, ignore the current view.`;
      const answer = await SF.ai.ask({ system: SUGGEST_SYSTEM(), text: q, image: photo, json: true });
      const j = parseJSON(answer);
      showSuggestions(Array.isArray(j.suggestions) ? j.suggestions : Array.isArray(j) ? j : []);
      if (SF.ai.noImage) status('This model cannot see pictures, so the suggestions come from your words alone.');
    } catch (e) {
      status(e.message || String(e), true);
    } finally { busy(false); }
  }

  // ---------------- Formula from words ----------------
  const FORMULA_SYSTEM = `You write the iteration formula for the Custom Formula family of Simple Fractal. The picture is made like the Mandelbrot set: z starts at 0, c is the pixel's complex number, and the formula is the right-hand side of z(n+1) = f(z, c). A point is colored by how fast |z| escapes.
Syntax: numbers; the names z, c, i (imaginary unit), pi, e; + - * / and ^ (any real or complex power); implied multiplication (2z, (z+1)(z-1)); the functions sin cos tan exp log sqrt sinh cosh conj, with parentheses. Nothing else: no abs, no re, no im, no real/imaginary parts, no variables, no loops, no "z =" prefix. Prefer formulas where large |z| grows (a dominant polynomial or exp term) so the picture has an outside.
Answer with JSON only, no other text: {"formula":"z^3 + c*sin(z)","why":"one sentence on what to expect"}`;

  async function writeFormula() {
    const text = $('ai-prompt').value.trim();
    if (!text) { status('Describe the formula or the look you want, for example "a Newton-like fractal with a sine twist".', true); return; }
    busy(true);
    status(`Asking ${SF.ai.PROVIDERS[SF.ai.provider].label} (${SF.ai.model})…`);
    try {
      let ask = text, last = '', why = '';
      for (let attempt = 0; attempt < 2; attempt++) {
        const answer = await SF.ai.ask({ system: FORMULA_SYSTEM, text: ask, image: attempt ? null : photo, json: true });
        const j = parseJSON(answer);
        const f = String(j.formula || '').trim();
        last = f; why = j.why || '';
        const conv = SF.formulaToGLSL(f);
        if (!conv.ok) { ask = `${text}\nYour formula "${f}" was rejected: ${conv.error} Write another that obeys the syntax.`; status('The formula was rejected, asking once more…'); continue; }
        // Compile it as the app would; a shader error also gets one retry.
        SF.controls.switchFamily(10, true);
        $('custom-math-expr').value = f;
        if (SF.controls.compileFormula(false)) {
          const box = $('ai-results');
          box.innerHTML = '';
          const d = document.createElement('div');
          d.className = 'ai-text';
          const p1 = document.createElement('p'); p1.textContent = 'z → ' + f;
          p1.style.fontFamily = 'ui-monospace, Menlo, monospace';
          const p2 = document.createElement('p'); p2.textContent = why;
          d.append(p1, p2); box.appendChild(d);
          status('The formula is in the Custom Formula box; edit it there if you like.');
          return;
        }
        ask = `${text}\nYour formula "${f}" did not compile. Write another.`;
      }
      status(`The AI did not produce a usable formula${last ? ' (last try: ' + last + ')' : ''}. Try rephrasing.`, true);
    } catch (e) {
      status(e.message || String(e), true);
    } finally { busy(false); }
  }

  async function explain() {
    busy(true);
    status(`Asking ${SF.ai.PROVIDERS[SF.ai.provider].label} (${SF.ai.model})…`);
    try {
      const t = await SF.ai.ask({ system: EXPLAIN_SYSTEM, text: 'Current settings:\n' + describeSettings(), image: screenshot() });
      showText(t);
      status(SF.ai.noImage ? 'This model cannot see pictures, so this explanation rests on the settings alone.' : '');
    } catch (e) {
      status(e.message || String(e), true);
    } finally { busy(false); }
  }

  // ---------------- Settings ----------------
  function syncSettings() {
    const ai = SF.ai;
    $('ai-provider').value = ai.provider;
    $('ai-key-row').classList.toggle('hidden', ai.isLocal);
    $('ai-remember-row').classList.toggle('hidden', ai.isLocal);
    $('ai-key-hint').textContent = ai.isLocal ? '' : ai.hasKey ? `(saved ${ai.keyHint})` : '(none yet)';
    $('ai-remember').checked = ai.remember;
    $('ai-model').value = ai.model;
    $('ai-model-list').classList.add('hidden');
    $('ai-base').value = ai.base;
    $('ai-local-note').classList.toggle('hidden', !ai.isLocal);
    $('ai-prov-label').textContent = `${ai.PROVIDERS[ai.provider].label}${ai.model ? ' · ' + ai.model : ''}`;
  }

  A.toggle = function (show) {
    const el = $('ai-dialog');
    show = show === undefined ? el.classList.contains('hidden') : show;
    el.classList.toggle('hidden', !show);
    if (show) {
      syncSettings();
      if (!SF.ai.hasKey) $('ai-settings').open = true;
    }
  };

  A.init = function () {
    for (const [id, p] of Object.entries(SF.ai.PROVIDERS)) {
      const o = document.createElement('option'); o.value = id; o.textContent = p.label;
      $('ai-provider').appendChild(o);
    }
    SF.makeDraggable($('ai-dialog'), $('ai-dialog').querySelector('.ai-head'));
    $('ai-btn').addEventListener('click', () => A.toggle());
    $('ai-close').addEventListener('click', () => A.toggle(false));
    $('ai-suggest').addEventListener('click', suggest);
    $('ai-explain').addEventListener('click', explain);
    $('ai-formula').addEventListener('click', writeFormula);
    $('ai-stop').addEventListener('click', () => SF.ai.stop());
    $('ai-prompt').addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); if (!SF.ai.busy) suggest(); }
    });
    $('ai-photo-btn').addEventListener('click', () => $('ai-photo-input').click());
    $('ai-photo-input').addEventListener('change', (e) => { const f = e.target.files[0]; if (f) loadPhoto(f); e.target.value = ''; });
    $('ai-photo-x').addEventListener('click', () => { photo = null; $('ai-photo').classList.add('hidden'); });
    $('ai-back').addEventListener('click', () => {
      if (before) { SF.url.apply(before); SF.requestRender(false); }
      before = null;
      $('ai-back').classList.add('hidden');
      for (const x of document.querySelectorAll('.ai-sugg.active')) x.classList.remove('active');
    });

    $('ai-provider').addEventListener('change', (e) => { SF.ai.provider = e.target.value; syncSettings(); });
    const takeKey = () => { const k = $('ai-key').value.trim(); if (k) { SF.ai.setKey(k); $('ai-key').value = ''; syncSettings(); } };
    $('ai-key').addEventListener('change', takeKey);
    $('ai-key').addEventListener('keydown', (e) => { if (e.key === 'Enter') takeKey(); });
    $('ai-remember').addEventListener('change', (e) => SF.ai.setRemember(e.target.checked));
    $('ai-model').addEventListener('change', (e) => { SF.ai.model = e.target.value; syncSettings(); });
    $('ai-base').addEventListener('change', (e) => { SF.ai.base = e.target.value; syncSettings(); });
    $('ai-list').addEventListener('click', async () => {
      const sel = $('ai-model-list');
      status('Asking for the list of models…');
      try {
        const list = await SF.ai.listModels();
        sel.innerHTML = '<option value="">Choose a model…</option>';
        for (const m of list) { const o = document.createElement('option'); o.value = m; o.textContent = m; sel.appendChild(o); }
        sel.classList.remove('hidden');
        status(list.length ? '' : 'No suitable models were listed.', !list.length);
      } catch (e) { status(e.message || String(e), true); }
    });
    $('ai-model-list').addEventListener('change', (e) => {
      if (e.target.value) { SF.ai.model = e.target.value; $('ai-model').value = e.target.value; syncSettings(); }
    });
    $('ai-forget').addEventListener('click', () => { SF.ai.forget(); syncSettings(); status('Saved keys forgotten.'); });
  };
})(window.SF);
