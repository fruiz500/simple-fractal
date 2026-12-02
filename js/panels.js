// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Francisco Ruiz. Part of Simple Fractal, free software under the GNU GPL v3 or later (see LICENSE).
// Simple Fractal — floating panels: layout, dragging, scroll rail, UI toggle, full screen.
'use strict';

(function (SF) {
  const UI = SF.panels = {};
  let hud, shell, panel, dragBar, rail, thumb, topRight, grip, hamburger;
  let controlsDragged = false, hudDragged = false;
  let userW = null, userH = null;  // panel size set by the resize grip
  let lastPortrait = null;

  UI.init = function () {
    hud = SF.$('formula-hud');
    shell = SF.$('controls-shell');
    panel = SF.$('controls-panel');
    dragBar = SF.$('controls-drag-bar');
    rail = SF.$('panel-scroll-rail');
    thumb = SF.$('panel-scroll-thumb');
    topRight = SF.$('top-right-actions');
    grip = SF.$('controls-resize');
    hamburger = SF.$('hamburger-btn');

    makeDraggable(shell, [dragBar, ...panel.querySelectorAll('.section-label')],
      () => { controlsDragged = true; },
      () => { controlsDragged = false; UI.layout(); });
    makeDraggable(hud, [hud], () => { hudDragged = true; }, () => { hudDragged = false; UI.layout(); });

    initScrollRail();
    initResizeGrip();
    hamburger.addEventListener('click', UI.toggleUI);
    rail.classList.add('rail-visible');

    window.addEventListener('resize', UI.layout);
    window.addEventListener('orientationchange', () => setTimeout(UI.layout, 250));
    document.addEventListener('fullscreenchange', syncFullscreen);
    document.addEventListener('webkitfullscreenchange', syncFullscreen);

    if (!UI.fullscreenSupported()) SF.$('fullscreen-btn').classList.add('hidden');
    UI.layout();
  };

  // ---------------- Layout (runs on resize and panel changes, not per frame) ----------------
  UI.layout = function () {
    const W = window.innerWidth, H = window.innerHeight;
    const portrait = H > W;
    if (portrait !== lastPortrait) { controlsDragged = false; hudDragged = false; userW = userH = null; lastPortrait = portrait; }

    if (!hudDragged) {
      const s = hud.style;
      if (portrait) {
        s.top = '64px'; s.left = '12px'; s.right = '12px'; s.maxWidth = 'none';
      } else {
        // Leave room for whatever the top-right buttons currently need.
        const rightRoom = (topRight.offsetWidth || 300) + 14 + 10;
        s.top = '14px'; s.left = '66px'; s.right = `${rightRoom}px`; s.maxWidth = '540px';
      }
    } else clampToViewport(hud);

    const targetW = portrait
      ? Math.min(245, Math.max(185, Math.floor(W * 0.46)))
      : Math.min(312, Math.max(256, Math.floor(W * 0.32)));
    shell.style.width = `${userW || targetW}px`;
    shell.style.height = userH ? `${userH}px` : '';
    if (!controlsDragged) {
      const top = portrait ? Math.max(118, Math.round(hud.getBoundingClientRect().bottom + 8)) : 66;
      shell.style.left = 'auto';
      shell.style.right = portrait ? '12px' : '14px';
      shell.style.top = `${top}px`;
      shell.style.maxHeight = `${Math.max(180, H - top - 16)}px`;
    } else clampToViewport(shell);
    syncRail();
  };

  function clampToViewport(el) {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const L = SF.clamp(r.left, 8, Math.max(8, window.innerWidth - r.width - 8));
    const T = SF.clamp(r.top, 8, Math.max(8, window.innerHeight - Math.min(r.height, 140) - 8));
    el.style.left = `${Math.round(L)}px`;
    el.style.right = 'auto';
    el.style.top = `${Math.round(T)}px`;
    if (el === shell) el.style.maxHeight = `${Math.max(160, window.innerHeight - Math.round(T) - 10)}px`;
  }

  function makeDraggable(el, handles, onDrag, onReset) {
    let ptr = null, sx = 0, sy = 0, ox = 0, oy = 0, moved = false;
    for (const h of handles) {
      h.addEventListener('pointerdown', (e) => {
        // Let interactive children (inputs, buttons, the tappable angle badge) work normally.
        if (e.target.closest('input, select, textarea, button, label, .hud-clickable')) return;
        e.stopPropagation();
        ptr = e.pointerId; sx = e.clientX; sy = e.clientY;
        const r = el.getBoundingClientRect();
        ox = r.left; oy = r.top; moved = false;
        h.setPointerCapture(e.pointerId);
      });
      h.addEventListener('pointermove', (e) => {
        if (e.pointerId !== ptr) return;
        e.stopPropagation();
        const dx = e.clientX - sx, dy = e.clientY - sy;
        if (!moved && Math.hypot(dx, dy) < 4) return;
        moved = true;
        onDrag();
        const r = el.getBoundingClientRect();
        const L = SF.clamp(ox + dx, 8, Math.max(8, window.innerWidth - r.width - 8));
        const T = SF.clamp(oy + dy, 8, Math.max(8, window.innerHeight - Math.min(r.height, 96) - 8));
        el.style.left = `${Math.round(L)}px`;
        el.style.right = 'auto';
        el.style.top = `${Math.round(T)}px`;
        if (el === shell) {
          el.style.maxHeight = `${Math.max(160, window.innerHeight - Math.round(T) - 10)}px`;
          syncRail();
        }
      });
      const end = (e) => {
        if (e.pointerId !== ptr) return;
        e.stopPropagation();
        ptr = null;
      };
      h.addEventListener('pointerup', end);
      h.addEventListener('pointercancel', end);
      h.addEventListener('dblclick', (e) => { e.stopPropagation(); onReset(); });
    }
  }

  // ---------------- Touch scroll rail for the controls panel ----------------
  let draggingThumb = false, thumbStartY = 0, thumbStartScroll = 0;

  function syncRail() {
    const r = shell.getBoundingClientRect();
    shell.classList.toggle('rail-left', r.left + r.width / 2 < window.innerWidth / 2);
    const sh = panel.scrollHeight, ch = panel.clientHeight;
    if (sh <= ch + 2 || ch <= 0) { thumb.style.display = 'none'; return; }
    thumb.style.display = 'block';
    const track = Math.max(40, rail.clientHeight);
    const th = Math.max(36, Math.round((ch / sh) * track));
    const maxTop = Math.max(0, track - th);
    const top = Math.round((panel.scrollTop / Math.max(1, sh - ch)) * maxTop);
    thumb.style.height = `${th}px`;
    thumb.style.transform = `translateY(${SF.clamp(top, 0, maxTop)}px)`;
  }
  UI.syncRail = syncRail;

  // The scroll rail stays visible whenever the panel is; only the thumb's size and position change.
  function showRail() {
    syncRail();
  }

  function initScrollRail() {
    panel.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch' && !e.target.closest('input[type="range"]')) showRail(true);
    });
    panel.addEventListener('pointerup', () => showRail());
    panel.addEventListener('scroll', () => showRail(), { passive: true });
    thumb.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      draggingThumb = true;
      thumb.classList.add('dragging');
      thumbStartY = e.clientY;
      thumbStartScroll = panel.scrollTop;
      thumb.setPointerCapture(e.pointerId);
      showRail();
    });
    thumb.addEventListener('pointermove', (e) => {
      if (!draggingThumb) return;
      e.stopPropagation();
      const sh = panel.scrollHeight, ch = panel.clientHeight;
      const track = Math.max(40, rail.clientHeight);
      const th = Math.max(36, Math.round((ch / sh) * track));
      panel.scrollTop = thumbStartScroll + ((e.clientY - thumbStartY) / Math.max(1, track - th)) * (sh - ch);
      syncRail();
    });
    const end = (e) => {
      if (!draggingThumb) return;
      e.stopPropagation();
      draggingThumb = false;
      thumb.classList.remove('dragging');
      showRail();
    };
    thumb.addEventListener('pointerup', end);
    thumb.addEventListener('pointercancel', end);
  }

  // ---------------- Resize grip (bottom-right corner of the controls panel) ----------------
  function initResizeGrip() {
    let rz = null;
    grip.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const r = shell.getBoundingClientRect();
      rz = { id: e.pointerId, x: e.clientX, y: e.clientY, w: r.width, h: r.height };
      grip.setPointerCapture(e.pointerId);
    });
    grip.addEventListener('pointermove', (e) => {
      if (!rz || e.pointerId !== rz.id) return;
      e.stopPropagation();
      userW = SF.clamp(rz.w + e.clientX - rz.x, 200, Math.max(200, Math.min(640, window.innerWidth - 16)));
      userH = SF.clamp(rz.h + e.clientY - rz.y, 180, Math.max(180, window.innerHeight - 16));
      UI.layout();
    });
    const end = (e) => {
      if (!rz || e.pointerId !== rz.id) return;
      e.stopPropagation();
      rz = null;
    };
    grip.addEventListener('pointerup', end);
    grip.addEventListener('pointercancel', end);
  }

  // ---------------- Show / hide (used only to take a clean screenshot) ----------------
  UI.setUIVisible = function (v) {
    SF.state.uiVisible = v;
    for (const el of [hud, shell, topRight]) el.classList.toggle('ui-hidden', !v);
    if (v) UI.layout();
  };
  UI.toggleUI = () => UI.setUIVisible(!SF.state.uiVisible);
  UI.setHamburgerVisible = (v) => hamburger.classList.toggle('hidden', !v);

  // ---------------- Full screen ----------------
  UI.fullscreenSupported = () => !!(document.fullscreenEnabled || document.webkitFullscreenEnabled);
  UI.isFullscreen = () => !!(document.fullscreenElement || document.webkitFullscreenElement);

  UI.enterFullscreen = async function () {
    const el = document.documentElement;
    if (el.requestFullscreen) await el.requestFullscreen({ navigationUI: 'hide' });
    else if (el.webkitRequestFullscreen) el.webkitRequestFullscreen();
  };
  UI.exitFullscreen = async function () {
    if (document.exitFullscreen) await document.exitFullscreen();
    else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
  };
  UI.toggleFullscreen = async function () {
    try {
      if (UI.isFullscreen()) await UI.exitFullscreen();
      else await UI.enterFullscreen();
    } catch (err) {
      SF.toast('This browser blocked full screen.');
    }
    syncFullscreen();
  };

  function syncFullscreen() {
    const fs = UI.isFullscreen();
    SF.$('fs-icon-expand').classList.toggle('hidden', fs);
    SF.$('fs-icon-compress').classList.toggle('hidden', !fs);
    SF.$('fs-label').textContent = fs ? 'Exit Full Screen' : 'Full Screen';
    SF.$('fullscreen-btn').setAttribute('aria-pressed', fs ? 'true' : 'false');
    UI.layout();
    SF.requestRender(false);
  }
})(window.SF);
