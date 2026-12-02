// SPDX-License-Identifier: GPL-3.0-or-later. Copyright (C) 2026 Francisco Ruiz. Part of Simple Fractal (see LICENSE).
// Simple Fractal guide — search box and the two interactive figures.
'use strict';

// ---------------- Search with highlight ----------------
(() => {
  const root = document.getElementById('doc-root');
  const input = document.getElementById('help-search');
  const counter = document.getElementById('hit-counter');
  let hits = [], active = -1, timer = null;

  function clear() {
    root.querySelectorAll('mark.hit').forEach((m) => {
      const parent = m.parentNode;
      parent.replaceChild(document.createTextNode(m.textContent), m);
      parent.normalize();
    });
    hits = [];
    active = -1;
    counter.textContent = '0 matches';
  }

  function search(term) {
    clear();
    const q = (term || '').trim().toLowerCase();
    if (q.length < 2) return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (!node.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
        if (node.parentElement.closest('.search-bar, script, style, canvas')) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    for (const node of nodes) {
      const txt = node.nodeValue, low = txt.toLowerCase();
      let idx = low.indexOf(q);
      if (idx < 0) continue;
      const frag = document.createDocumentFragment();
      let pos = 0;
      while (idx >= 0) {
        if (idx > pos) frag.appendChild(document.createTextNode(txt.slice(pos, idx)));
        const mark = document.createElement('mark');
        mark.className = 'hit';
        mark.textContent = txt.slice(idx, idx + q.length);
        frag.appendChild(mark);
        hits.push(mark);
        pos = idx + q.length;
        idx = low.indexOf(q, pos);
      }
      if (pos < txt.length) frag.appendChild(document.createTextNode(txt.slice(pos)));
      node.parentNode.replaceChild(frag, node);
    }
    if (hits.length) focus(0);
  }

  function focus(i) {
    if (!hits.length) return;
    if (active >= 0) hits[active].classList.remove('current');
    active = ((i % hits.length) + hits.length) % hits.length;
    hits[active].classList.add('current');
    hits[active].scrollIntoView({ behavior: 'smooth', block: 'center' });
    counter.textContent = `${active + 1} of ${hits.length}`;
  }

  input.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => search(input.value), 200);
  });
  input.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    if (!hits.length) search(input.value);
    else focus(e.shiftKey ? active - 1 : active + 1);
  });
  document.getElementById('next-hit').addEventListener('click', () => (hits.length ? focus(active + 1) : search(input.value)));
  document.getElementById('prev-hit').addEventListener('click', () => (hits.length ? focus(active - 1) : search(input.value)));
})();

// ---------------- Shared drawing helpers ----------------
function setupCanvas(cv) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = cv.clientWidth || 560, h = Math.round(w * 0.75);
  cv.width = Math.round(w * dpr);
  cv.height = Math.round(h * dpr);
  const ctx = cv.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w, h };
}

// ---------------- Figure: z and z² ----------------
(() => {
  const cv = document.getElementById('fig-square');
  const out = document.getElementById('fig-square-readout');
  let z = { x: 0.9, y: 0.45 };
  let dragging = false;
  const RANGE = 2.2; // half-height of the view in complex units

  function draw() {
    const { ctx, w, h } = setupCanvas(cv);
    const s = h / (2 * RANGE);
    const X = (x) => w / 2 + x * s, Y = (y) => h / 2 - y * s;
    ctx.clearRect(0, 0, w, h);
    // grid
    ctx.strokeStyle = 'rgba(71,85,105,0.16)';
    ctx.lineWidth = 1;
    for (let k = -4; k <= 4; k++) {
      ctx.beginPath(); ctx.moveTo(X(k), 0); ctx.lineTo(X(k), h); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, Y(k)); ctx.lineTo(w, Y(k)); ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(30,41,59,0.6)';
    ctx.beginPath(); ctx.moveTo(0, Y(0)); ctx.lineTo(w, Y(0)); ctx.moveTo(X(0), 0); ctx.lineTo(X(0), h); ctx.stroke();
    ctx.fillStyle = '#475569';
    ctx.font = '12px sans-serif';
    ctx.fillText('Re', w - 22, Y(0) - 6);
    ctx.fillText('Im', X(0) + 6, 14);
    ctx.fillText('1', X(1) - 3, Y(0) + 14);
    ctx.fillText('i', X(0) + 6, Y(1) + 4);
    // unit circle
    ctx.setLineDash([5, 5]);
    ctx.strokeStyle = 'rgba(3,105,161,0.7)';
    ctx.beginPath(); ctx.arc(X(0), Y(0), s, 0, 2 * Math.PI); ctx.stroke();
    ctx.setLineDash([]);

    const r = Math.hypot(z.x, z.y), th = Math.atan2(z.y, z.x);
    const w2 = { x: z.x * z.x - z.y * z.y, y: 2 * z.x * z.y };
    const arrow = (p, col, label) => {
      ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = 2.2;
      ctx.beginPath(); ctx.moveTo(X(0), Y(0)); ctx.lineTo(X(p.x), Y(p.y)); ctx.stroke();
      ctx.beginPath(); ctx.arc(X(p.x), Y(p.y), 6, 0, 2 * Math.PI); ctx.fill();
      ctx.font = 'bold 14px serif';
      ctx.fillText(label, X(p.x) + 9, Y(p.y) - 9);
    };
    // angle arcs
    const arc = (a, rad, col) => {
      ctx.strokeStyle = col; ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(X(0), Y(0), rad, 0, -a, a > 0);
      ctx.stroke();
    };
    arc(th, 26, '#b45309');
    arc(Math.atan2(w2.y, w2.x), 40, '#be123c');
    arrow(w2, '#be123c', 'z²');
    arrow(z, '#b45309', 'z');

    const deg = (a) => (a * 180 / Math.PI).toFixed(1);
    out.textContent = `z = ${z.x.toFixed(2)} ${z.y < 0 ? '−' : '+'} ${Math.abs(z.y).toFixed(2)}i:  |z| = ${r.toFixed(3)}, angle ${deg(th)}°   →   ` +
      `z² = ${w2.x.toFixed(2)} ${w2.y < 0 ? '−' : '+'} ${Math.abs(w2.y).toFixed(2)}i:  |z²| = ${(r * r).toFixed(3)}, angle ${deg(Math.atan2(w2.y, w2.x))}°`;
  }

  function setFromEvent(e) {
    const rect = cv.getBoundingClientRect();
    const s = rect.height / (2 * RANGE);
    z = { x: (e.clientX - rect.left - rect.width / 2) / s, y: -(e.clientY - rect.top - rect.height / 2) / s };
    draw();
  }
  cv.addEventListener('pointerdown', (e) => { dragging = true; cv.setPointerCapture(e.pointerId); setFromEvent(e); });
  cv.addEventListener('pointermove', (e) => { if (dragging) setFromEvent(e); });
  cv.addEventListener('pointerup', () => { dragging = false; });
  window.addEventListener('resize', draw);
  draw();
})();

// ---------------- Figure: cobweb plot of x² + c ----------------
(() => {
  const cv = document.getElementById('fig-cobweb');
  const cIn = document.getElementById('cob-c'), xIn = document.getElementById('cob-x0');
  const cVal = document.getElementById('cob-c-val'), xVal = document.getElementById('cob-x0-val');
  const out = document.getElementById('fig-cobweb-readout');

  function draw() {
    const c = parseFloat(cIn.value), x0 = parseFloat(xIn.value);
    cVal.textContent = c.toFixed(3);
    xVal.textContent = x0.toFixed(2);
    const { ctx, w, h } = setupCanvas(cv);
    const xmin = -2.4, xmax = 2.4, ymin = -2.4, ymax = 2.4;
    const X = (x) => ((x - xmin) / (xmax - xmin)) * w;
    const Y = (y) => h - ((y - ymin) / (ymax - ymin)) * h;
    ctx.clearRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(71,85,105,0.16)';
    for (let k = -2; k <= 2; k++) {
      ctx.beginPath(); ctx.moveTo(X(k), 0); ctx.lineTo(X(k), h); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, Y(k)); ctx.lineTo(w, Y(k)); ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(30,41,59,0.55)';
    ctx.beginPath(); ctx.moveTo(0, Y(0)); ctx.lineTo(w, Y(0)); ctx.moveTo(X(0), 0); ctx.lineTo(X(0), h); ctx.stroke();
    // y = x
    ctx.strokeStyle = 'rgba(30,41,59,0.45)';
    ctx.beginPath(); ctx.moveTo(X(xmin), Y(xmin)); ctx.lineTo(X(xmax), Y(xmax)); ctx.stroke();
    // parabola
    ctx.strokeStyle = '#0369a1'; ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i <= 200; i++) {
      const x = xmin + (i / 200) * (xmax - xmin);
      const y = x * x + c;
      if (i === 0) ctx.moveTo(X(x), Y(y)); else ctx.lineTo(X(x), Y(y));
    }
    ctx.stroke();
    // cobweb
    ctx.strokeStyle = 'rgba(180,83,9,0.9)'; ctx.lineWidth = 1.3;
    ctx.beginPath();
    let x = x0, escaped = -1;
    ctx.moveTo(X(x), Y(0));
    const seq = [x];
    for (let n = 1; n <= 120; n++) {
      const y = x * x + c;
      ctx.lineTo(X(x), Y(y));
      ctx.lineTo(X(y), Y(y));
      x = y;
      seq.push(x);
      if (Math.abs(x) > 10) { escaped = n; break; }
    }
    ctx.stroke();
    ctx.fillStyle = '#b45309';
    ctx.beginPath(); ctx.arc(X(x0), Y(0), 4, 0, 2 * Math.PI); ctx.fill();

    // Fixed points and their derivatives
    let msg;
    const disc = 1 - 4 * c;
    if (disc < 0) msg = 'No real fixed point (the parabola never meets y = x).';
    else {
      const a = (1 - Math.sqrt(disc)) / 2, b = (1 + Math.sqrt(disc)) / 2;
      ctx.fillStyle = '#be123c';
      for (const p of [a, b]) { ctx.beginPath(); ctx.arc(X(p), Y(p), 4, 0, 2 * Math.PI); ctx.fill(); }
      const kind = (p) => (Math.abs(2 * p) < 1 ? 'attracting' : 'repelling');
      msg = `Fixed points x* = ${a.toFixed(3)} (f′ = ${(2 * a).toFixed(3)}, ${kind(a)}) and ${b.toFixed(3)} (f′ = ${(2 * b).toFixed(3)}, ${kind(b)}).`;
    }
    let fate;
    if (escaped > 0) fate = `The orbit escapes after ${escaped} steps.`;
    else {
      const N = seq.length - 1;
      let per = 0;
      for (let p = 1; p <= 16 && !per; p++) if (Math.abs(seq[N] - seq[N - p]) < 1e-6) per = p;
      fate = per === 1 ? 'The orbit converges to a fixed point.' : per ? `The orbit settles into a ${per}-cycle.` : 'The orbit stays bounded without settling down.';
    }
    out.textContent = msg + ' ' + fate;
  }
  cIn.addEventListener('input', draw);
  xIn.addEventListener('input', draw);
  window.addEventListener('resize', draw);
  draw();
})();
