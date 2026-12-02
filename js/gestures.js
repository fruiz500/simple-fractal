// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Francisco Ruiz. Part of Simple Fractal, free software under the GNU GPL v3 or later (see LICENSE).
// Simple Fractal — mouse, touch, wheel and keyboard navigation with inertia.
'use strict';

(function (SF) {
  const G = SF.gestures = {};
  const S = SF.state;

  const inertia = { active: false, vx: 0, vy: 0, vLogZoom: 0, vAngle: 0, ax: 0, ay: 0, lastFrame: 0, lastInput: 0 };
  let animId = null;

  G.stopInertia = function () {
    inertia.active = false;
    inertia.vx = inertia.vy = inertia.vLogZoom = inertia.vAngle = 0;
  };

  function startInertiaIfMoving() {
    if ((!S.inertia && !S.rotInertia) || performance.now() - inertia.lastInput > 75) { G.stopInertia(); return; }
    if (!S.inertia) inertia.vx = inertia.vy = inertia.vLogZoom = 0;
    // Strong dead zone so lifting two fingers never starts an unwanted spin.
    if (!S.rotInertia || Math.abs(inertia.vAngle) < 0.55) inertia.vAngle = 0;
    else inertia.vAngle = SF.clamp(inertia.vAngle * 0.32, -1.6, 1.6);
    const moving = Math.hypot(inertia.vx, inertia.vy) > 28 || Math.abs(inertia.vLogZoom) > 0.16 || Math.abs(inertia.vAngle) > 0.12;
    if (!moving) { G.stopInertia(); return; }
    const wasActive = inertia.active;
    inertia.active = true;
    inertia.lastFrame = performance.now();
    if (!wasActive) requestAnimationFrame(stepInertia);
  }

  function stepInertia(now) {
    if (!inertia.active) return;
    const dt = Math.min((now - inertia.lastFrame) / 1000, 0.05);
    inertia.lastFrame = now;
    if (dt > 0) {
      if (Math.abs(inertia.vLogZoom) > 0.01 || Math.abs(inertia.vAngle) > 0.01) {
        const pin = SF.screenToWorld(inertia.ax, inertia.ay);
        S.zoom = SF.clampZoom(S.zoom * Math.exp(inertia.vLogZoom * dt));
        S.angle += inertia.vAngle * dt;
        SF.anchorWorldAtScreen(pin, inertia.ax, inertia.ay);
      }
      if (Math.hypot(inertia.vx, inertia.vy) > 2) SF.panByScreen(inertia.vx * dt, inertia.vy * dt);
      inertia.vx *= Math.exp(-5.5 * dt);
      inertia.vy *= Math.exp(-5.5 * dt);
      inertia.vLogZoom *= Math.exp(-9 * dt);
      inertia.vAngle *= Math.exp(-15.5 * dt);
      SF.requestRender(true);
    }
    if (Math.hypot(inertia.vx, inertia.vy) < 3 && Math.abs(inertia.vLogZoom) < 0.02 && Math.abs(inertia.vAngle) < 0.02) {
      G.stopInertia();
      SF.requestRender(false);
    } else requestAnimationFrame(stepInertia);
  }

  // Smoothly animate the view (used by double-tap, reset, angle reset).
  G.animateTo = function (tx, ty, tzoom, tangle, ms = 340) {
    G.stopInertia();
    if (animId) cancelAnimationFrame(animId);
    const x0 = S.cx, y0 = S.cy, lz0 = Math.log(S.zoom), lz1 = Math.log(SF.clampZoom(tzoom)), a0 = S.angle;
    const da = ((tangle - a0 + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;
    const t0 = performance.now();
    function step(now) {
      const p = Math.min((now - t0) / ms, 1);
      const e = 1 - Math.pow(1 - p, 3);
      S.cx = x0 + (tx - x0) * e;
      S.cy = y0 + (ty - y0) * e;
      S.zoom = Math.exp(lz0 + (lz1 - lz0) * e);
      S.angle = a0 + da * e;
      SF.requestRender(p < 1);
      animId = p < 1 ? requestAnimationFrame(step) : null;
    }
    animId = requestAnimationFrame(step);
  };

  function zoomAroundScreen(clientX, clientY, factor, ms) {
    const target = SF.clampZoom(S.zoom * factor);
    const w = window.innerWidth, h = window.innerHeight, m = Math.min(w, h);
    const nx = (clientX - 0.5 * w) / m, ny = (0.5 * h - clientY) / m;
    const pt = SF.screenToWorld(clientX, clientY);
    const span = 3.2 / target, c = Math.cos(S.angle), s = Math.sin(S.angle);
    G.animateTo(pt.x - span * (nx * c - ny * s), pt.y - span * (nx * s + ny * c), target, S.angle, ms);
  }

  // ---------------- Pointer handling ----------------
  const pointers = new Map();
  let single = null;   // { x, y, t, crosshair }
  let pinch = null;    // { midX, midY, dist, ang, t }
  let lastTap = { t: 0, x: 0, y: 0 };
  let downInfo = null; // for tap detection: { x, y, t, multi }
  let twoFingerTap = null;

  G.init = function (el) {
    el.addEventListener('contextmenu', (e) => e.preventDefault());

    el.addEventListener('pointerdown', (e) => {
      el.setPointerCapture(e.pointerId);
      G.stopInertia();
      if (animId) { cancelAnimationFrame(animId); animId = null; }
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (pointers.size === 1) {
        if (S.pickJulia && S.type === 0) {
          const pt = SF.screenToWorld(e.clientX, e.clientY);
          SF.controls.finishJuliaPick(pt);
          single = null;
          return;
        }
        // Plain left-drag pans the view; right-drag rotates (sideways) and zooms (up/down).
        // With Shift held (or "Touch Moves the Pattern" on) the same movements act on the
        // pattern (mirrors, tiling, Droste spiral) instead of on the fractal.
        const right = e.button === 2 || (e.buttons & 2) === 2;
        const wantPat = e.shiftKey || S.patMode;
        const mode = right ? (wantPat ? 'patspin' : 'spin')
          : ((wantPat !== SF.imageInSpiral()) ? 'patmove' : 'pan');
        single = { x: e.clientX, y: e.clientY, t: performance.now(), mode };
        pinch = null;
        downInfo = { x: e.clientX, y: e.clientY, t: performance.now(), multi: false };

        const now = performance.now();
        if (e.button === 0 && now - lastTap.t < 280 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 32) {
          zoomAroundScreen(e.clientX, e.clientY, 2.5, 300);   // double-tap: zoom in
          lastTap.t = 0;
          single = null;
          downInfo = null;
          return;
        }
        lastTap = { t: now, x: e.clientX, y: e.clientY };
      } else if (pointers.size === 2) {
        const [a, b] = Array.from(pointers.values());
        pinch = {
          midX: (a.x + b.x) / 2, midY: (a.y + b.y) / 2,
          dist: Math.max(10, Math.hypot(b.x - a.x, b.y - a.y)),
          ang: Math.atan2(b.y - a.y, b.x - a.x), t: performance.now()
        };
        single = null;
        if (downInfo) downInfo.multi = true;
        twoFingerTap = { t: performance.now(), x: pinch.midX, y: pinch.midY, moved: false };
      }
    });

    el.addEventListener('pointermove', (e) => {
      if (!pointers.has(e.pointerId)) return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const now = performance.now();

      if (pointers.size === 1 && single) {
        const dt = Math.max((now - single.t) / 1000, 0.001);
        const dx = e.clientX - single.x, dy = e.clientY - single.y;
        let mode = single.mode;
        if (mode === 'patspin' && !SF.patternActive()) mode = 'spin';
        if (mode === 'patmove' && !SF.focalModeActive()) mode = 'pan';
        if (mode === 'patspin') {
          const W = window.innerWidth, H = window.innerHeight;
          const dAng = (dx / Math.max(1, Math.min(W, H))) * Math.PI * 1.4;
          SF.patternTransform(W / 2, H / 2, W / 2, H / 2, Math.exp(-dy * 0.006), -dAng);
          G.stopInertia();
        } else if (mode === 'patmove') {
          if (SF.patternActive()) SF.patternMoveByScreen(dx, dy);
          else { SF.moveFocalByScreen(dx, dy); SF.controls.syncCrosshairReadout(); }
          G.stopInertia();
        } else if (mode === 'spin') {
          // Rotate and zoom about the middle of the screen.
          const W = window.innerWidth, H = window.innerHeight;
          const dAng = (dx / Math.max(1, Math.min(W, H))) * Math.PI * 1.4;
          const pin = SF.screenToWorld(W / 2, H / 2);
          S.angle += dAng;
          S.zoom = SF.clampZoom(S.zoom * Math.exp(-dy * 0.006));
          SF.anchorWorldAtScreen(pin, W / 2, H / 2);
          inertia.vAngle = inertia.vAngle * 0.4 + (dAng / dt) * 0.6;
          inertia.vx = inertia.vy = inertia.vLogZoom = 0;
          inertia.ax = W / 2;
          inertia.ay = H / 2;
        } else {
          SF.panByScreen(dx, dy);
          inertia.vx = inertia.vx * 0.4 + (dx / dt) * 0.6;
          inertia.vy = inertia.vy * 0.4 + (dy / dt) * 0.6;
          inertia.vLogZoom = inertia.vAngle = 0;
        }
        inertia.lastInput = now;
        single = { x: e.clientX, y: e.clientY, t: now, mode: single.mode };
        SF.requestRender(true);
      } else if (pointers.size === 2 && pinch) {
        const [a, b] = Array.from(pointers.values());
        const midX = (a.x + b.x) / 2, midY = (a.y + b.y) / 2;
        const dist = Math.max(10, Math.hypot(b.x - a.x, b.y - a.y));
        const ang = Math.atan2(b.y - a.y, b.x - a.x);
        const dt = Math.max((now - pinch.t) / 1000, 0.001);
        const scale = dist / pinch.dist;
        let dAng = ang - pinch.ang;
        if (dAng > Math.PI) dAng -= 2 * Math.PI;
        if (dAng < -Math.PI) dAng += 2 * Math.PI;
        const dMidX = midX - pinch.midX, dMidY = midY - pinch.midY;
        if (twoFingerTap && Math.hypot(midX - twoFingerTap.x, midY - twoFingerTap.y) > 8) twoFingerTap.moved = true;
        if (twoFingerTap && Math.abs(scale - 1) > 0.04) twoFingerTap.moved = true;

        // Two fingers move, zoom and twist the view. With "Touch Moves the Pattern" on they
        // do the same to the pattern (or, with only an image, move the image crosshairs).
        const patOn = S.patMode !== SF.imageInSpiral();
        const toPattern = patOn && SF.patternActive();
        const focal = !toPattern && patOn && SF.focalModeActive();
        if (toPattern) {
          SF.patternTransform(pinch.midX, pinch.midY, midX, midY, scale, -dAng);
          G.stopInertia();
        } else {
          const pin = SF.screenToWorld(pinch.midX, pinch.midY);
          S.zoom = SF.clampZoom(S.zoom * scale);
          S.angle += dAng;
          if (focal) {
            SF.anchorWorldAtScreen(pin, pinch.midX, pinch.midY);
            SF.moveFocalByScreen(dMidX, dMidY);
            SF.controls.syncCrosshairReadout();
          } else {
            SF.anchorWorldAtScreen(pin, midX, midY);
          }
        }

        if (!toPattern && dt >= 0.006 && dist >= 36) {
          inertia.vx = focal ? 0 : inertia.vx * 0.5 + (dMidX / dt) * 0.5;
          inertia.vy = focal ? 0 : inertia.vy * 0.5 + (dMidY / dt) * 0.5;
          inertia.vLogZoom = inertia.vLogZoom * 0.6 + SF.clamp(Math.log(scale) / dt, -4, 4) * 0.4;
          inertia.vAngle = inertia.vAngle * 0.72 + SF.clamp(dAng / dt, -3, 3) * 0.28;
        }
        inertia.ax = midX;
        inertia.ay = midY;
        inertia.lastInput = now;
        pinch = { midX, midY, dist, ang, t: now };
        SF.requestRender(true);
      }
    });

    const end = (e) => {
      if (!pointers.has(e.pointerId)) return;
      pointers.delete(e.pointerId);
      const now = performance.now();
      if (pointers.size === 0) {
        // Two-finger tap (both fingers down and up quickly without moving): zoom out.
        if (twoFingerTap && !twoFingerTap.moved && now - twoFingerTap.t < 300) {
          zoomAroundScreen(twoFingerTap.x, twoFingerTap.y, 1 / 2.5, 300);
          twoFingerTap = null;
          single = pinch = null;
          return;
        }
        twoFingerTap = null;
        // Single tap: orbit viewer.
        if (downInfo && !downInfo.multi && now - downInfo.t < 350 &&
            Math.hypot(e.clientX - downInfo.x, e.clientY - downInfo.y) < 6 && S.orbit && SF.orbit.supported()) {
          S.orbitPt = SF.screenToWorld(e.clientX, e.clientY);
          SF.orbit.draw();
        }
        downInfo = null;
        single = null;
        pinch = null;
        startInertiaIfMoving();
      } else if (pointers.size === 1) {
        // Going from two fingers to one: drop residual velocities so an uneven lift never flings.
        inertia.vx = inertia.vy = inertia.vLogZoom = inertia.vAngle = 0;
        const rem = Array.from(pointers.values())[0];
        single = { x: rem.x, y: rem.y, t: now, mode: 'pan' };
        pinch = null;
      }
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);

    el.addEventListener('wheel', (e) => {
      e.preventDefault();
      G.stopInertia();
      if (animId) { cancelAnimationFrame(animId); animId = null; }
      // deltaMode 1 = lines (Firefox), 2 = pages. Shift turns the wheel sideways on some systems.
      const raw = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      const dy = raw * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1);
      if ((e.shiftKey || S.patMode) && SF.patternActive()) {
        // Zoom the pattern about the cursor.
        SF.patternTransform(e.clientX, e.clientY, e.clientX, e.clientY, Math.exp(-SF.clamp(dy, -300, 300) * 0.0014), 0);
        SF.requestRender(true);
        return;
      }
      const pin = SF.screenToWorld(e.clientX, e.clientY);
      S.zoom = SF.clampZoom(S.zoom * Math.exp(-SF.clamp(dy, -300, 300) * 0.0014));
      SF.anchorWorldAtScreen(pin, e.clientX, e.clientY);
      SF.requestRender(true);
    }, { passive: false });

    // Keyboard shortcuts (ignored while typing in a text field or choosing from a menu).
    window.addEventListener('keydown', (e) => {
      const t = e.target;
      const typing = t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' ||
        (t.tagName === 'INPUT' && !['range', 'checkbox', 'button'].includes(t.type));
      if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === 'h') SF.panels.toggleUI();
      else if (k === 'f') SF.panels.toggleFullscreen();
      else if (k === 's') SF.cleanShot();
      else if (k === 'r') SF.controls.resetView();
      else if (k === 'q') { S.angle += 0.12; SF.requestRender(false); }
      else if (k === 'e') { S.angle -= 0.12; SF.requestRender(false); }
      else if (k === '+' || k === '=') { S.zoom = SF.clampZoom(S.zoom * 1.35); SF.requestRender(false); }
      else if (k === '-' || k === '_') { S.zoom = SF.clampZoom(S.zoom / 1.35); SF.requestRender(false); }
      else return;
      if (t.tagName === 'INPUT') t.blur();
      e.preventDefault();
    });
  };
})(window.SF);
