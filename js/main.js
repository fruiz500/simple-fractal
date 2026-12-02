// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Francisco Ruiz. Part of Simple Fractal, free software under the GNU GPL v3 or later (see LICENSE).
// Simple Fractal — render loop, HUD, PNG export, boot.
'use strict';

(function (SF) {
  const S = SF.state;
  const $ = SF.$;
  let scheduled = false;
  let settleTimer = null;
  let contextLost = false;

  // Ask for a frame. `interacting` lowers quality briefly while the user moves.
  SF.requestRender = function (interacting = false, fromAnimation = false) {
    if (interacting) {
      S.interacting = true;
      clearTimeout(settleTimer);
      settleTimer = setTimeout(() => { S.interacting = false; SF.requestRender(false); }, 120);
    }
    if (!scheduled) {
      scheduled = true;
      requestAnimationFrame(frame);
    }
    if (!fromAnimation) SF.url.schedule();
  };

  // Coarse drawing: while the user moves, and, if "Keep the Rough Look When Still" is on, always (except for saved files).
  // Rough Look When Still: 0 off; 1 the same as while moving; 2–5 also lower the screen resolution.
  SF.ROUGH_NAMES = ['Off', 'Like Moving', 'Slightly Coarser', 'Coarse', 'Coarser', 'Very Coarse'];
  SF.ROUGH_SCALE = [1, 1, 0.8, 0.55, 0.45, 0.35];
  SF.rough = () => !SF.fullQuality && (S.interacting || S.roughLevel > 0);

  function pixelRatio() {
    let dpr = S.hidpi ? Math.min(window.devicePixelRatio || 1, 2) : 1;
    if (SF.rough()) {
      const reduce = S.moveRes === 'reduced' || (S.moveRes === 'auto' && SF.isDF64Active());
      if (S.interacting && reduce) dpr = Math.max(0.5, dpr * 0.55);
      else if (S.roughLevel > 1) dpr = Math.max(0.3, dpr * SF.ROUGH_SCALE[S.roughLevel]);
    }
    return dpr;
  }

  function frame() {
    scheduled = false;
    if (contextLost) return;
    if (SF.exporting) { SF.requestRender(false, true); return; }
    if (SF.nest) SF.nest.renormalize();      // nested pictures: swap a deep view for the same view one copy in, so zoom never runs out
    const dpr = pixelRatio();
    const w = Math.max(1, Math.round(window.innerWidth * dpr));
    const h = Math.max(1, Math.round(window.innerHeight * dpr));
    if (SF.isDensity()) SF.ifs.updateDensity(w, h, SF.rough() ? 0.5 : 0.75);
    if (!SF.renderer.render(w, h)) showError(SF.renderer.lastError);
    updateHUD();
    if (S.orbit && S.orbitPt) SF.orbit.draw();
    SF.dimension.frame();
  }

  function updateHUD() {
    const f = SF.family();
    const lens = S.drosteLens && S.type !== 11 && !SF.noAddOns() ? ' + Droste Lens' : '';
    const kal = S.kaleidoMode > 0 && S.type !== 11 && S.type !== 15 && !SF.noAddOns() ? (S.kaleidoMode === 6 ? ' + Aperiodic Tiling' : S.kaleidoMode === 7 ? ' + Hyperbolic Tiling' : ' + Kaleidoscope') : '';
    $('hud-fractal-name').textContent = f.name + lens + kal;
    $('hud-formula-text').textContent = S.type === 10 ? 'zₙ₊₁ = ' + S.customFormula : f.formula;
    const dec = SF.clamp(Math.ceil(Math.log10(Math.max(S.zoom, 1))) + 3, 4, 14);
    $('hud-center').textContent = `center ${S.cx.toFixed(dec)} ${S.cy < 0 ? '−' : '+'} ${Math.abs(S.cy).toFixed(dec)}i`;
    $('hud-zoom').textContent = `Zoom ${S.zoom >= 1e5 ? S.zoom.toExponential(2) : S.zoom.toFixed(2)}×`;
    let deg = ((S.angle * 180 / Math.PI) % 360 + 360) % 360;
    if (deg > 180) deg -= 360;
    $('hud-angle').textContent = `${deg.toFixed(1)}°`;
    $('hud-precision').textContent = SF.isDF64Active() ? 'DF64' : (SF.isDensity() ? 'CPU' : 'FP32');
    $('hud-precision').title = SF.isDF64Active() ? 'Double-float precision (deep zoom)' : 'Single precision';
    $('hud-iter').textContent = f.iterRange ? `${S.maxIter} iter` : '';
    const atLimit = S.zoom >= (f.maxZoom || 1e12) * 0.999;
    $('hud-zoom').classList.toggle('at-limit', atLimit);
    $('hud-zoom').title = atLimit ? 'Deepest useful zoom for this family (precision limit).' : '';
  }

  function showError(msg) {
    if (msg) {
      $('backend-info').textContent = 'GPU error: ' + msg;
      $('backend-info').classList.add('status-error');
    }
  }

  // ---------------- PNG export ----------------
  SF.exportPNG = function (scale) {
    const S0 = S.interacting;
    S.interacting = false;
    SF.fullQuality = true;
    const base = S.hidpi ? Math.min(window.devicePixelRatio || 1, 2) : 1;
    let w = Math.round(window.innerWidth * base * scale);
    let h = Math.round(window.innerHeight * base * scale);
    // Stay within GPU limits and the ~16-megapixel canvas limit of mobile Safari.
    const maxDim = SF.renderer.maxSize();
    const k = Math.min(1, maxDim / Math.max(w, h), Math.sqrt(16e6 / (w * h)));
    w = Math.floor(w * k);
    h = Math.floor(h * k);

    if (SF.isDensity()) SF.ifs.updateDensity(w, h, 0.75);
    const tiles = Math.max(1, Math.ceil(Math.sqrt((w * h) / (1024 * 1024))));
    SF.renderer.render(w, h, tiles);
    const name = SF.family().name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/_$/, '');
    SF.renderer.canvas.toBlob((blob) => {
      if (blob) {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `simple_fractal_${name}_${w}x${h}.png`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 4000);
        if (k < 1) SF.toast(`Saved at ${w}×${h} (the largest size this device allows).`);
      } else SF.toast('Could not create the PNG.');
      S.interacting = S0;
      SF.fullQuality = false;
      SF.requestRender(false);
    }, 'image/png');
  };

  // Hide everything, go full screen, save a PNG, then restore.
  SF.cleanShot = async function () {
    const wasVisible = S.uiVisible;
    const wasFull = SF.panels.isFullscreen();
    SF.panels.setUIVisible(false);
    SF.panels.setHamburgerVisible(false);
    if (!wasFull && SF.panels.fullscreenSupported()) {
      try {
        await SF.panels.enterFullscreen();
        // Wait for the window to reach its full-screen size.
        await new Promise((res) => {
          const done = () => { window.removeEventListener('resize', done); setTimeout(res, 150); };
          window.addEventListener('resize', done);
          setTimeout(done, 900);
        });
      } catch (e) { /* full screen refused; save at the current size */ }
    }
    requestAnimationFrame(() => {
      SF.exportPNG(1);
      setTimeout(async () => {
        if (!wasFull && SF.panels.isFullscreen()) {
          try { await SF.panels.exitFullscreen(); } catch (e) { /* ignore */ }
        }
        SF.panels.setHamburgerVisible(true);
        if (wasVisible) SF.panels.setUIVisible(true);
      }, 1000);
    });
  };

  // ---------------- Boot ----------------
  SF.onContextLost = function () {
    contextLost = true;
    SF.toast('The GPU was reset. Waiting for the browser to restore it…', 4000);
  };
  SF.onContextRestored = function () {
    contextLost = false;
    SF.ifs.invalidate();
    if (S.type === 10) SF.controls.compileGLSL(false);
    SF.toast('Graphics restored.');
    SF.requestRender(false);
  };

  function boot() {
    const canvas = $('gl-canvas');
    if (!SF.renderer.init(canvas)) {
      $('no-webgl').classList.remove('hidden');
      return;
    }
    $('backend-info').textContent = `Graphics: WebGL2${SF.renderer.rendererName() ? ' · ' + SF.renderer.rendererName() : ''}`;
    SF.orbit.init($('orbit-canvas'));
    SF.panels.init();
    SF.controls.init();
    SF.gestures.init($('canvas-stack'));
    SF.url.init();
    SF.ask.init();
    SF.motif.init();

    // Compile the default custom formula so the program is ready when chosen.
    const conv = SF.formulaToGLSL(S.customFormula);
    S.customCode = conv.ok ? conv.glsl : SF.DEFAULT_GLSL;
    $('custom-glsl-code').value = S.customCode;

    if (!SF.url.apply(location.hash)) SF.controls.switchFamily(0, true);
    window.addEventListener('resize', () => { SF.requestRender(false); SF.orbit.draw(); });
    SF.requestRender(false);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})(window.SF);
