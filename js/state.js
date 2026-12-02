// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Francisco Ruiz. Part of Simple Fractal, free software under the GNU GPL v3 or later (see LICENSE).
// Simple Fractal — fractal family registry, application state, view math.
'use strict';

(function (SF) {
  // A parameter description: the controls panel builds its sliders from these.
  const P = (key, label, min, max, step, def, digits = 3, unit = '') =>
    ({ key, label, min, max, step, def, digits, unit });

  const STD_ITER = [50, 2500, 10];
  // Rate sequences for the Lyapunov fractal (A uses rate a, B rate b).
  const SF_MOIRE_NAMES = ['Penrose Rhombs', 'Kites and Darts', 'Ammann–Beenker', 'Hat', 'Square Lattice', 'Triangular Lattice', 'Honeycomb (Graphene)', 'Kagome Lattice', 'None'];
  const SF_LYAP_SEQS = ['AB', 'AABAB', 'AABB', 'ABBAB', 'BBBBBBAAAAAA', 'AAAAAABBBBBB'];

  // Each family declares its own parameters, so no two families share a slider
  // whose meaning changes (the old app reused one "c0" slot for Julia, KIFS
  // offsets and Kleinian heights, which leaked values between families).
  // `uniforms(p)` turns a family's parameter values into the shader's
  // generic uniforms: c (vec2), p, power, kifsSym.
  // Eight copies around the middle, a little under 1/3 scale so each stays inside the frame: the Sierpinski carpet's rule.
  const SF_CARPET = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]]
    .map(([i, j]) => `1, 0.3, 0, 0, 0.3, ${(i * 0.68).toFixed(2)}, ${(j * 0.68).toFixed(2)}`).join('\n');
  SF.FAMILIES = {
    0: {
      name: 'Mandelbrot Set', menu: 'Mandelbrot: z² + c', formula: 'zₙ₊₁ = zₙ² + c',
      view: [-0.5, 0, 1], iter: 300, iterRange: STD_ITER, df64: true, orbit: true, maxZoom: 1e12, params: []
    },
    1: {
      name: 'Julia Set', menu: 'Julia Set: z² + c₀', formula: 'zₙ₊₁ = zₙ² + c₀',
      view: [0, 0, 1], iter: 320, iterRange: STD_ITER, df64: true, orbit: true, maxZoom: 1e12,
      params: [P('cx', 'Re(c₀)', -2, 2, 0.0005, -0.7269, 4), P('cy', 'Im(c₀)', -2, 2, 0.0005, 0.1889, 4)],
      presets: [
        ['Spiral Galaxy (−0.7269 + 0.1889i)', { cx: -0.7269, cy: 0.1889 }],
        ['Dragon Filaments (−0.8 + 0.156i)', { cx: -0.8, cy: 0.156 }],
        ["Douady's Rabbit (−0.123 + 0.745i)", { cx: -0.123, cy: 0.745 }],
        ['Siegel Disk (−0.3905 − 0.5868i)', { cx: -0.3905, cy: -0.5868 }],
        ['San Marco Basilica (−0.75 + 0i)', { cx: -0.75, cy: 0 }],
        ['Dendrite (0 + 1i)', { cx: 0, cy: 1 }]
      ],
      uniforms: (p) => ({ c: [p.cx, p.cy] })
    },
    2: {
      name: 'Burning Ship', menu: 'Burning Ship: (|Re z| + i|Im z|)² + c', formula: 'zₙ₊₁ = (|Re zₙ| + i|Im zₙ|)² + c',
      view: [-0.45, 0.5, 0.9], iter: 320, iterRange: STD_ITER, df64: true, orbit: true, maxZoom: 1e12, params: []
    },
    3: {
      name: 'Tricorn (Mandelbar)', menu: 'Tricorn (Mandelbar): z̄² + c', formula: 'zₙ₊₁ = z̄ₙ² + c',
      view: [-0.25, 0, 0.9], iter: 300, iterRange: STD_ITER, df64: true, orbit: true, maxZoom: 1e12, params: []
    },
    4: {
      name: 'Celtic Fractal', menu: 'Celtic: |Re(z²)| + i·Im(z²) + c', formula: 'zₙ₊₁ = |Re(zₙ²)| + i·Im(zₙ²) + c',
      view: [-0.5, 0, 0.9], iter: 300, iterRange: STD_ITER, df64: true, orbit: true, maxZoom: 1e12, params: []
    },
    5: {
      name: 'Multibrot Set', menu: 'Multibrot: zᵈ + c', formula: 'zₙ₊₁ = zₙᵈ + c',
      view: [0, 0, 1], iter: 260, iterRange: STD_ITER, orbit: true, maxZoom: 2e4,
      params: [P('d', 'Exponent d', -4, 8, 0.05, 3, 2)],
      uniforms: (p) => ({ power: p.d })
    },
    6: {
      name: 'Phoenix Set', menu: 'Phoenix: zₙ² + c₀ + p·zₙ₋₁', formula: 'zₙ₊₁ = zₙ² + c₀ + p·zₙ₋₁',
      view: [0, 0, 1], iter: 300, iterRange: STD_ITER, orbit: true, maxZoom: 2e4,
      params: [P('cx', 'Re(c₀)', -2, 2, 0.0005, 0.5667, 4), P('cy', 'Im(c₀)', -2, 2, 0.0005, 0, 4),
        P('p', 'Memory Factor p', -1.2, 1.2, 0.005, -0.5, 3)],
      uniforms: (p) => ({ c: [p.cx, p.cy], p: p.p })
    },
    7: {
      name: 'Newton Fractal (z³ − 1)', menu: 'Newton: z − a(z³ − 1)/(3z²)', formula: 'zₙ₊₁ = zₙ − a(zₙ³ − 1)/(3zₙ²)',
      view: [0, 0, 1], iter: 90, iterRange: [10, 500, 5], maxZoom: 2e4,
      params: [P('a', 'Relaxation a', 0.2, 2.0, 0.02, 1.0, 2)],
      uniforms: (p) => ({ power: p.a })
    },
    8: {
      name: 'Nova Fractal', menu: 'Nova: z − a(z³ − 1)/(3z²) + c', formula: 'zₙ₊₁ = zₙ − a(zₙ³ − 1)/(3zₙ²) + c',
      view: [0, 0, 1], iter: 140, iterRange: [10, 500, 5], maxZoom: 2e4,
      params: [P('a', 'Relaxation a', 0.2, 2.0, 0.02, 1.0, 2)],
      uniforms: (p) => ({ power: p.a })
    },
    9: {
      name: 'Magnet Type I', menu: 'Magnet I: ((z² + c − 1)/(2z + c − 2))²', formula: 'zₙ₊₁ = ((zₙ² + c − 1)/(2zₙ + c − 2))²',
      view: [0.4, 0, 0.75], iter: 220, iterRange: STD_ITER, maxZoom: 2e4, params: []
    },
    10: {
      name: 'Custom Formula', menu: 'Custom Formula', formula: 'zₙ₊₁ = f(zₙ, c)',
      view: [-0.3, 0, 0.9], iter: 250, iterRange: STD_ITER, maxZoom: 2e4, params: []
    },
    11: {
      name: 'Droste Spiral', menu: 'Droste Spiral: Conformal Escher', formula: 'z′ = exp(α·ln z mod ln(r₂/r₁))',
      view: [0, 0, 1], iter: 60, maxZoom: 1e4, params: [],
      // Presets here set the pattern settings in S (key d) instead of family parameters.
      presets: [
        ['Fraksl Start (Twist It Yourself)', { d: { drosteFeedback: true, fbGest: true, drosteMotif: 4, drosteScale: 1.05, drosteTurn: 0, drosteMirror: 0, drosteOffX: 0, drosteOffY: 0, drosteRound: 0, patScale: 1.55 } }],
        ['Escher Spiral (One Strand)', { d: { drosteFeedback: false, drosteMotif: 0, drosteScale: 2.5, drosteStrands: 1, drosteReverse: false, drosteRound: 1 } }],
        ['Escher Spiral, Left-Handed (Two Strands)', { d: { drosteFeedback: false, drosteMotif: 0, drosteScale: 4, drosteStrands: 2, drosteReverse: true, drosteRound: 1 } }],
        ['Rectangle Tunnel (Straight)', { d: { drosteFeedback: true, drosteMotif: 4, drosteScale: 1.6, drosteTurn: 0, drosteMirror: 0, drosteOffX: 0, drosteOffY: 0, drosteRound: 0 } }],
        ['Rectangle Tunnel (Off Center)', { d: { drosteFeedback: true, drosteMotif: 4, drosteScale: 1.5, drosteTurn: 0, drosteMirror: 0, drosteOffX: 0.23, drosteOffY: 0.1, drosteRound: 0 } }],
        ['Turning Rectangles (Right)', { d: { drosteFeedback: true, drosteMotif: 4, drosteScale: 1.5, drosteTurn: 20, drosteMirror: 0, drosteOffX: 0, drosteOffY: 0, drosteRound: 0 } }],
        ['Turning Rectangles (Left)', { d: { drosteFeedback: true, drosteMotif: 4, drosteScale: 1.5, drosteTurn: -20, drosteMirror: 0, drosteOffX: 0, drosteOffY: 0, drosteRound: 0 } }],
        ['Mirrored Rectangles (Left-Right Mirror)', { d: { drosteFeedback: true, drosteMotif: 4, drosteScale: 1.6, drosteTurn: 30, drosteMirror: 1, drosteOffX: 0.3, drosteOffY: 0.15, drosteRound: 0 } }],
        ['Four-Way Mirror Kaleidoscope', { d: { drosteFeedback: true, drosteMotif: 2, drosteScale: 2.2, drosteTurn: 45, drosteMirror: 3, drosteOffX: 0.5, drosteOffY: 0.3, drosteRound: 0 } }],
        ['Curling Gallery Frames', { d: { drosteFeedback: true, drosteMotif: 0, drosteScale: 1.8, drosteTurn: 15, drosteMirror: 0, drosteOffX: 0.22, drosteOffY: 0, drosteRound: 0 } }],
        ['Sierpinski Triangle of Squares (3 Copies)', { d: { drosteFeedback: true, drosteMotif: 4, drosteRound: 0, drosteCopies: '1, 0.45, 0, 0, 0.45, 0, 0.5\n1, 0.45, 0, 0, 0.45, -0.5, -0.5\n1, 0.45, 0, 0, 0.45, 0.5, -0.5' } }],
        ['Four Corners (4 Copies)', { d: { drosteFeedback: true, drosteMotif: 0, drosteRound: 0, drosteCopies: '1, 0.45, 0, 0, 0.45, -0.5, 0.5\n1, 0.45, 0, 0, 0.45, 0.5, 0.5\n1, 0.45, 0, 0, 0.45, -0.5, -0.5\n1, 0.45, 0, 0, 0.45, 0.5, -0.5' } }],
        ['Pinwheel (4 Copies, Each Turned 90°)', { d: { drosteFeedback: true, drosteMotif: 2, drosteRound: 0, drosteCopies: '1, 0.45, 0, 0, 0.45, 0.5, 0.5\n1, 0, -0.45, 0.45, 0, -0.5, 0.5\n1, -0.45, 0, 0, -0.45, -0.5, -0.5\n1, 0, 0.45, -0.45, 0, 0.5, -0.5' } }],
        ['Sierpinski Carpet (8 Copies)', { d: { drosteFeedback: true, drosteMotif: 1, drosteRound: 0, drosteCopies: SF_CARPET } }],
        ['Mirror Pair (2 Copies)', { d: { drosteFeedback: true, drosteMotif: 2, drosteRound: 1, drosteCopies: '1, 0.55, 0, 0, 0.55, -0.42, 0\n1, -0.55, 0, 0, 0.55, 0.42, 0' } }],
        ['Two Turned Copies', { d: { drosteFeedback: true, drosteMotif: 0, drosteRound: 1, drosteCopies: '1, 0.476, -0.275, 0.275, 0.476, -0.42, 0\n1, 0.476, 0.275, -0.275, 0.476, 0.42, 0' } }],
        ['Round Turning Checkerboard', { d: { drosteFeedback: true, drosteMotif: 1, drosteScale: 2, drosteTurn: -30, drosteMirror: 0, drosteOffX: 0.2, drosteOffY: 0, drosteRound: 1 } }]
      ]
    },
    12: {
      name: 'Kaleidoscopic IFS', menu: 'Kaleidoscopic IFS: Sierpinski / Koch', formula: 'pₙ₊₁ = R(θ)[s·fold(pₙ) − (s−1)v]',
      view: [0, 0, 1], iter: 28, iterRange: [6, 48, 1], maxZoom: 2e4,
      params: [P('n', 'Symmetry Folds N', 3, 8, 1, 3, 0), P('s', 'Fold Scale s', 1.4, 3.2, 0.02, 2.0, 2),
        P('tw', 'Fold Twist Angle', -90, 90, 0.5, 0, 1, '°'),
        P('ox', 'Offset X', -0.8, 0.8, 0.005, 0, 3), P('oy', 'Offset Y', -0.8, 0.8, 0.005, 0, 3)],
      presets: [
        ['Sierpinski Triangle (3-Fold)', { n: 3, s: 2.0, tw: 0, ox: 0, oy: 0 }],
        ['Twisted Carpet (4-Fold)', { n: 4, s: 2.2, tw: 15, ox: 0.05, oy: 0 }],
        ['Pentagonal Star (5-Fold)', { n: 5, s: 2.15, tw: 0, ox: 0, oy: 0 }],
        ['Hexagonal Snowflake (6-Fold)', { n: 6, s: 2.3, tw: 10, ox: 0, oy: 0 }],
        ['Spiral Kaleidoscope (6-Fold)', { n: 6, s: 2.0, tw: 30, ox: 0.12, oy: 0.08 }],
        ['Twisted Sierpinski Vortex', { n: 3, s: 2.1, tw: -22, ox: 0.08, oy: 0.1 }]
      ],
      uniforms: (p) => ({ kifsSym: Math.round(p.n), power: p.s, p: p.tw, c: [p.ox, p.oy] })
    },
    13: {
      name: 'Apollonian Gasket', menu: 'Apollonian Gasket: Circle Inversion', formula: 'pₙ₊₁ = cₖ + r²(pₙ − cₖ)/|pₙ − cₖ|²',
      view: [0, 0, 1.25], iter: 80, iterRange: [20, 200, 2], maxZoom: 2e4,
      params: [P('r', 'Inversion Radius', 0.8, 1.35, 0.005, 1.0, 3),
        P('ox', 'Offset X', -0.8, 0.8, 0.005, 0, 3), P('oy', 'Offset Y', -0.8, 0.8, 0.005, 0, 3)],
      uniforms: (p) => ({ power: p.r, c: [p.ox, p.oy] })
    },
    14: {
      name: 'Kleinian Limit Set', menu: "Kleinian Limit Set: Indra's Pearls", formula: 'T₁(z) = z + 2, T₂(z) = 1 / (−z + μ)',
      view: [0, 0.98, 1.35], iter: 140, iterRange: [20, 200, 2], maxZoom: 2e4,
      params: [P('R', 'Klein R (Height)', 1.65, 2.0, 0.001, 1.958591, 4),
        P('I', 'Klein I (Shear)', -0.25, 0.25, 0.001, 0.011278, 4)],
      presets: [
        ['Maskit Spirals (Classic)', { R: 1.958591, I: 0.011278 }],
        ["Indra's Pearls (Open Lace)", { R: 1.846276, I: 0.096276 }],
        ['Twin Vortex Chain', { R: 1.92, I: 0.05 }],
        ['Tight Cusps', { R: 1.985, I: 0.002 }],
        ['Reversed Swirl', { R: 1.88, I: -0.08 }]
      ],
      uniforms: (p) => ({ c: [p.R, p.I] })
    },
    15: {
      name: 'Kaleidoscope Pattern', menu: 'Kaleidoscope: Repeated 2D Mirror Pattern', formula: 'p′ = fold_G(R(θ)·s·p) + p₀',
      view: [0, 0, 1], iter: 60, maxZoom: 1e4, params: []
    },
    16: {
      name: 'Affine IFS', menu: 'Affine IFS: Barnsley Fern, Dragon & Flames', formula: 'pₙ₊₁ = Aᵢ·pₙ + bᵢ (+ flame warp)',
      view: [0.35, 5.2, 0.48], iter: 120, maxZoom: 5e3, params: []
    },
    // Chaos and attractors. 17–20 are drawn like the Affine IFS, from point counts made on the
    // CPU (js/dynamics.js); 21 is computed per pixel on the GPU.
    17: {
      name: 'Logistic Map Bifurcation', menu: 'Logistic Map: Bifurcation Diagram', formula: 'xₙ₊₁ = r·xₙ(1 − xₙ), plotted against r',
      view: [3.3, 0.5, 2.8], iter: 0, maxZoom: 1e6, density: true, params: []
    },
    18: {
      name: 'Hénon Attractor', menu: 'Hénon Attractor', formula: 'xₙ₊₁ = 1 − a·xₙ² + yₙ,  yₙ₊₁ = b·xₙ',
      view: [0, 0, 1.25], iter: 0, maxZoom: 2e4, density: true,
      params: [P('a', 'a', 1.0, 1.45, 0.001, 1.4, 3), P('b', 'b', -0.4, 0.4, 0.001, 0.3, 3)],
      presets: [
        ['Classic (a = 1.4, b = 0.3)', { a: 1.4, b: 0.3 }],
        ['Thinner Bands (a = 1.3, b = 0.3)', { a: 1.3, b: 0.3 }],
        ['Seven-Piece Orbit (a = 1.25, b = 0.3)', { a: 1.25, b: 0.3 }],
        ['Folded (a = 1.4, b = −0.3)', { a: 1.4, b: -0.3 }]
      ]
    },
    19: {
      name: 'Clifford Attractor', menu: 'Clifford Attractor', formula: 'xₙ₊₁ = sin(a·yₙ) + c·cos(a·xₙ),  yₙ₊₁ = sin(b·xₙ) + d·cos(b·yₙ)',
      view: [0, 0, 0.62], iter: 0, maxZoom: 2e4, density: true,
      params: [P('a', 'a', -3, 3, 0.001, -1.4, 3), P('b', 'b', -3, 3, 0.001, 1.6, 3),
        P('c', 'c', -3, 3, 0.001, 1.0, 3), P('d', 'd', -3, 3, 0.001, 0.7, 3)],
      presets: [
        ['Silk Ribbons (−1.4, 1.6, 1.0, 0.7)', { a: -1.4, b: 1.6, c: 1.0, d: 0.7 }],
        ['Smoke Rings (1.1, −1.0, 1.0, 1.5)', { a: 1.1, b: -1.0, c: 1.0, d: 1.5 }],
        ['Feathers (1.6, −0.6, −1.2, 1.6)', { a: 1.6, b: -0.6, c: -1.2, d: 1.6 }],
        ['Lantern (1.7, 1.7, 0.06, 1.2)', { a: 1.7, b: 1.7, c: 0.06, d: 1.2 }],
        ['Cloth (1.5, −1.8, 1.6, 0.9)', { a: 1.5, b: -1.8, c: 1.6, d: 0.9 }]
      ]
    },
    20: {
      name: 'De Jong Attractor', menu: 'De Jong Attractor', formula: 'xₙ₊₁ = sin(a·yₙ) − cos(b·xₙ),  yₙ₊₁ = sin(c·xₙ) − cos(d·yₙ)',
      view: [0, 0, 0.75], iter: 0, maxZoom: 2e4, density: true,
      params: [P('a', 'a', -3, 3, 0.001, 1.4, 3), P('b', 'b', -3, 3, 0.001, -2.3, 3),
        P('c', 'c', -3, 3, 0.001, 2.4, 3), P('d', 'd', -3, 3, 0.001, -2.1, 3)],
      presets: [
        ['Butterfly Wings (1.4, −2.3, 2.4, −2.1)', { a: 1.4, b: -2.3, c: 2.4, d: -2.1 }],
        ['Swirling Veil (2.01, −2.53, 1.61, −0.33)', { a: 2.01, b: -2.53, c: 1.61, d: -0.33 }],
        ['Galaxy (−2.7, −0.09, −0.86, −2.2)', { a: -2.7, b: -0.09, c: -0.86, d: -2.2 }],
        ['Lace (−2.24, 0.43, −0.65, −2.43)', { a: -2.24, b: 0.43, c: -0.65, d: -2.43 }],
        ['Tangle (2.88, −0.77, −0.97, 0.74)', { a: 2.88, b: -0.77, c: -0.97, d: 0.74 }]
      ]
    },
    21: {
      name: 'Lyapunov Fractal', menu: 'Lyapunov (Markus): logistic rates a, b', formula: 'λ = mean ln|rₙ(1 − 2xₙ)|,  rₙ = a or b by the sequence',
      view: [3.0, 3.0, 1.55], iter: 400, own: true, iterRange: [40, 3000, 10], maxZoom: 2e4,
      params: [Object.assign(P('q', 'Rate Sequence', 0, SF_LYAP_SEQS.length - 1, 1, 0, 0), { names: SF_LYAP_SEQS })],
      uniforms: (p) => {
        const s = SF_LYAP_SEQS[Math.round(p.q)] || 'AB';
        let bits = 0;
        for (let i = 0; i < s.length; i++) if (s[i] === 'B') bits |= 1 << i;
        return { kifsSym: bits | (s.length << 16) };
      }
    },
    22: {
      name: 'Lattice Moiré', menu: 'Lattice Moiré: Any Two Dot Patterns', formula: 'vertices of pattern A ∪ s·R(t)·vertices of pattern B',
      view: [0, 0, 1], iter: 0, maxZoom: 400, minZoom: 0.45, density: true, turnKey: 't',
      params: [Object.assign(P('a', 'First Pattern', 0, 7, 1, 0, 0), { names: SF_MOIRE_NAMES }),
        Object.assign(P('b', 'Second Pattern', 0, 8, 1, 0, 0), { names: SF_MOIRE_NAMES }),
        P('s', 'Relative Size s', 0.4, 3, 0.001, 1.618, 3), P('t', 'Relative Turn t', -180, 180, 0.1, 2, 1, '°'),
        P('d', 'Dot Size (Fraction of Edge)', 0.05, 0.6, 0.01, 0.25, 2)],
      presets: [
        ['Penrose over Penrose × φ, Turned 2°', { a: 0, b: 0, s: 1.618, t: 2, d: 0.25 }],
        ['Penrose over Penrose, Turned 3°', { a: 0, b: 0, s: 1, t: 3, d: 0.3 }],
        ['Penrose over Penrose × 1.04', { a: 0, b: 0, s: 1.04, t: 0, d: 0.3 }],
        ['Ammann–Beenker over Itself × (1 + √2), Turned 1°', { a: 2, b: 2, s: 2.414, t: 1, d: 0.25 }],
        ['Penrose over Ammann–Beenker', { a: 0, b: 2, s: 1, t: 0, d: 0.25 }],
        ['Hat over Hat, Turned 4°', { a: 3, b: 3, s: 1, t: 4, d: 0.25 }],
        ['Penrose Vertices Alone', { a: 0, b: 8, s: 1, t: 0, d: 0.25 }],
        ['Square over Square, Turned 3°', { a: 4, b: 4, s: 1, t: 3, d: 0.3 }],
        ['Square over Square, Turned 36.87° (Exact Repeat, 3-4-5)', { a: 4, b: 4, s: 1, t: 36.87, d: 0.3 }],
        ['Square over Square, Turned 22.62° (Exact Repeat, 5-12-13)', { a: 4, b: 4, s: 1, t: 22.62, d: 0.3 }],
        ['Square over Square × 1.05 (Beat Fringes)', { a: 4, b: 4, s: 1.05, t: 0, d: 0.3 }],
        ['Triangular over Triangular, Turned 3°', { a: 5, b: 5, s: 1, t: 3, d: 0.3 }],
        ['Graphene Magic Angle (Honeycomb, Turned 1.1°)', { a: 6, b: 6, s: 1, t: 1.1, d: 0.25 }],
        ['Honeycomb over Honeycomb, Turned 21.79° (Exact Repeat)', { a: 6, b: 6, s: 1, t: 21.79, d: 0.25 }],
        ['Kagome over Kagome, Turned 2°', { a: 7, b: 7, s: 1, t: 2, d: 0.25 }],
        ['Square over Penrose', { a: 4, b: 0, s: 1, t: 0, d: 0.25 }],
        ['Triangular over Penrose, Turned 5°', { a: 5, b: 0, s: 1, t: 5, d: 0.25 }],
        ['Honeycomb over Triangular', { a: 6, b: 5, s: 1, t: 4, d: 0.25 }]
      ]
    },
    24: {
      name: 'Turtle Graphics (L-Systems)', menu: 'Turtle Graphics: L-System Curves & Plants', formula: 'a string rewritten by rules, drawn by a turtle: F forward, + − turn, [ ] branch',
      view: [0, 0, 1], iter: 0, maxZoom: 800, minZoom: 0.3, density: true,
      params: [Object.assign(P('a', 'System', 0, SF.turtle.NAMES.length - 1, 1, 0, 0), { names: SF.turtle.NAMES }),
        P('n', 'Iterations', 1, 16, 1, 5, 0), P('t', 'Angle Tweak', -30, 30, 0.1, 0, 1, '°'), P('w', 'Line Width', 0.6, 5, 0.1, 1.6, 1, ' px')],
      presets: [
        ['Koch Snowflake', { a: 0, n: 5, t: 0, w: 1.6 }],
        ['Quadratic Koch Island', { a: 1, n: 3, t: 0, w: 1.6 }],
        ['Heighway Dragon', { a: 2, n: 13, t: 0, w: 1.6 }],
        ['Dragon, Angle Bent 5°', { a: 2, n: 12, t: 5, w: 1.6 }],
        ['Terdragon', { a: 3, n: 9, t: 0, w: 1.6 }],
        ['Lévy C Curve', { a: 4, n: 13, t: 0, w: 1.6 }],
        ['Hilbert Curve', { a: 5, n: 6, t: 0, w: 1.8 }],
        ['Peano Curve', { a: 6, n: 4, t: 0, w: 1.6 }],
        ['Gosper (Flowsnake)', { a: 7, n: 4, t: 0, w: 1.6 }],
        ['Sierpinski Arrowhead', { a: 8, n: 7, t: 0, w: 1.6 }],
        ['Sierpinski Triangle', { a: 9, n: 6, t: 0, w: 1.6 }],
        ['Crystal', { a: 10, n: 4, t: 0, w: 1.6 }],
        ['Fractal Plant', { a: 11, n: 5, t: 0, w: 1.4 }],
        ['Bushy Tree', { a: 12, n: 4, t: 0, w: 1.4 }],
        ['Binary Tree, Wide Angle', { a: 13, n: 5, t: 10, w: 1.4 }],
        ['Seaweed', { a: 14, n: 4, t: 0, w: 1.4 }],
        ['Koch Snowflake, Angle Bent 7°', { a: 0, n: 4, t: 7, w: 1.6 }],
        ['Latin Cross of Five Crosses (Custom Rules)', { a: 15, n: 5, t: 0, w: 1.4,
          tc: 'axiom: F\nangle: 90\nstart: 90\n# five copies at 1/3 size: foot, below the bar (turned around), left, right, top\nF -> Ff[|F][+F][-F]F\nf -> fff\n' }]
      ]
    },
    23: {
      name: 'Quasicrystal Waves', menu: 'Quasicrystal Waves: Moiré of Cosine Sums', formula: 'f = Σⱼ cos(k·eⱼ·p) for n directions eⱼ, times the same for s·R(t)',
      view: [0, 0, 1], iter: 0, maxZoom: 400, minZoom: 0.4, own: true, turnKey: 't',
      params: [P('n', 'Symmetry n', 3, 12, 1, 5, 0), P('m', 'Second Symmetry (0 = None)', 0, 12, 1, 5, 0),
        P('s', 'Relative Size s', 0.4, 3, 0.001, 1.03, 3), P('t', 'Relative Turn t', -180, 180, 0.1, 3, 1, '°')],
      presets: [
        ['Fivefold, Turned 3°', { n: 5, m: 5, s: 1.03, t: 3 }],
        ['Fivefold × φ', { n: 5, m: 5, s: 1.618, t: 0 }],
        ['Eightfold, Turned 2°', { n: 8, m: 8, s: 1, t: 2 }],
        ['Sevenfold over Fivefold', { n: 7, m: 5, s: 1, t: 0 }],
        ['Fivefold Alone', { n: 5, m: 0, s: 1, t: 0 }]
      ],
      uniforms: (p) => ({ kifsSym: Math.round(p.n) | (Math.round(p.m) << 8), power: p.s, p: p.t })
    }
  };
  SF.LYAP_SEQS = SF_LYAP_SEQS;

  SF.MENU = [
    ['Escape-Time & Convergent', [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]],
    ['Patterns & Transformations', [16, 15, 11, 12, 13, 14]],
    ['Chaos & Attractors', [17, 21, 18, 19, 20]],
    ['Moiré & Quasicrystals', [22, 23]],
    ['Turtle Graphics', [24]]
  ];

  SF.DEFAULT_FORMULA = 'z^2 + sin(z*0.5) + c';
  SF.DEFAULT_GLSL = '// Available: z, dz (derivative dz/dc), c, and the helpers\n' +
    '// cmul, cdiv, cpow, csin, ccos, cexp, clog, conj, csinh, ccosh\n' +
    'dz = 2.0 * cmul(z, dz) + cmul(0.5 * ccos(z * 0.5), dz) + vec2(1.0, 0.0);\n' +
    'z = cmul(z, z) + csin(z * 0.5) + c;';

  // ---------------------------------------------------------------------
  // Application state
  // ---------------------------------------------------------------------
  const S = SF.state = {
    type: 0,
    cx: -0.5, cy: 0, zoom: 1, angle: 0,
    maxIter: 300,
    params: {},

    palette: 0, freq: SF.sliderToFreq(43.5), phase: 0, hue: 0, brightness: 1.35,
    lighting: true, relief: 0.65, azimuth: 45, deGlow: true,
    animPhase: false, animHue: false, animLight: false, animTurn: false, animReverse: false, animSpeed: 0.6,

    // Add-on: Droste spiral lens (also the settings of the Droste Spiral family)
    drosteLens: false, drosteScale: 2.5, drosteStrands: 1, drosteReverse: false, drosteTiling: false,
    drosteRound: 1.0, drosteMotif: 0, edgeSmooth: 0,
    // Feedback nesting (Escher twist off): the copy turns by drosteTurn degrees (negative = the other way) and its
    // center sits at (drosteOffX, drosteOffY) in frame units. drosteMirror folds the whole picture before each copy,
    // like Fraksl's mirrors (0 none, 1 left-right, 2 up-down, 3 both). fbGest: plain gestures change the copy.
    drosteFeedback: false, drosteTurn: 25, drosteMirror: 0, drosteOffX: 0, drosteOffY: 0, fbGest: false,
    // A list of copies typed in the Copies box (empty: the sliders describe one copy). drosteLayer is the depth
    // already skipped by renormalizing the view, so colors stay put while you zoom in forever.
    drosteCopies: '', drosteLayer: 0,
    turtleCustom: SF.turtle.DEFAULT_TEXT,
    // Add-on: kaleidoscope
    kaleidoMode: 0, kaleidoN: 6, motifOn: false,
    // The "pattern" (mirrors, tiling or Droste spiral) has its own frame on the window:
    // offset (window units, 1 = shorter side), rotation (radians) and scale. The
    // Shift gestures change it; the fractal inside the pattern follows the view.
    patX: 0, patY: 0, patRot: 0, patScale: 1, patMode: false,
    // Aperiodic tiling (kaleidoscope mode 6): tile edge length in window units.
    tileType: 'penrose', tileSize: 0.22, tileOutline: true, foldOutline: false, tileShape: -1, tileMirror: false,
    // Shared "crosshairs" (focal offset) for image, kaleidoscope and Droste
    focalX: 0, focalY: 0,
    // Add-on: image texture
    useImage: false, hasImage: false, texAspect: 1,

    // Affine IFS / chaos game
    ifsPreset: 'fern', ifsWarp: 0, ifsPointsM: 1.25, ifsSeed: 1337, ifsMaps: null,

    // Custom formula
    customFormula: SF.DEFAULT_FORMULA, customCode: null,

    precisionMode: 'auto', moveRes: 'auto', roughLevel: 0, hidpi: true,
    inertia: true, rotInertia: false,
    orbit: false, orbitPt: null, pickJulia: false,
    uiVisible: true, interacting: false
  };

  SF.resetFamilyParams = function (t) {
    const vals = {};
    for (const p of SF.FAMILIES[t].params) vals[p.key] = p.def;
    S.params[t] = vals;
  };
  for (const t of Object.keys(SF.FAMILIES)) SF.resetFamilyParams(Number(t));

  SF.family = () => SF.FAMILIES[S.type];
  // Families drawn from point counts (CPU) rather than per pixel: no add-ons apply to them.
  SF.isDensity = (t = S.type) => t === 16 || !!(SF.FAMILIES[t] && SF.FAMILIES[t].density);
  // Families whose picture is its own thing: the kaleidoscope, Droste lens and image do not apply.
  SF.noAddOns = (t = S.type) => SF.isDensity(t) || !!(SF.FAMILIES[t] && SF.FAMILIES[t].own);

  // Auto precision threshold. FP32 carries about 7 significant digits, and
  // at ~2×10⁴ zoom neighboring pixels differ by less than that resolution.
  SF.DF64_ZOOM = 2e4;

  SF.isDF64Active = function () {
    const f = SF.family();
    // The DF64 path builds c directly from screen coordinates, so it cannot
    // be combined with the kaleidoscope or Droste-lens coordinate warps.
    if (!f.df64 || S.drosteLens || S.kaleidoMode > 0) return false;
    if (S.precisionMode === 'df64') return true;
    if (S.precisionMode === 'fp32') return false;
    return S.zoom >= SF.DF64_ZOOM;
  };

  // Hyperbolic tilings {p, q}: p-gons, q at each vertex. The kaleidoscope folds into a (2, p, q) triangle.
  SF.HYPER = [[4, 5], [5, 4], [3, 7], [7, 3], [6, 4], [4, 6], [8, 3], [3, 8], [5, 5], [4, 8]]
    .map(([p, q]) => ({ p, q, name: `{${p},${q}}` }));
  SF.hyperIndex = () => Math.max(0, Math.min(SF.HYPER.length - 1, Math.round(S.kaleidoN)));
  SF.hyperTriangle = () => {          // (π/p, D, R): centered on the origin, mirror circle at distance D, radius R
    const h = SF.HYPER[SF.hyperIndex()];
    const al = Math.PI / h.p, c = Math.cos(Math.PI / h.q), s = Math.sin(al);
    const k = Math.sqrt(Math.max(c * c - s * s, 1e-9));
    return [al, c / k, s / k];
  };

  SF.clampZoom = (z) => SF.clamp(z, SF.family().minZoom || 0.15, SF.family().maxZoom || 1e12);

  // ---------------------------------------------------------------------
  // View math. The screen point with normalized coordinates (nx, ny) —
  // measured from the screen center in units of the shorter screen side,
  // y up — maps to  center + span·R(angle)·(nx, ny),  span = 3.2 / zoom.
  // ---------------------------------------------------------------------
  SF.viewBasis = function (w, h) {
    const span = 3.2 / S.zoom;
    const cosA = Math.cos(S.angle), sinA = Math.sin(S.angle);
    return {
      axX: span * cosA, axY: span * sinA,
      ayX: -span * sinA, ayY: span * cosA,
      cosA, sinA,
      pixelScale: span / Math.max(Math.min(w, h), 1)
    };
  };

  function screenToNorm(clientX, clientY) {
    const w = window.innerWidth, h = window.innerHeight;
    const m = Math.min(w, h);
    return [(clientX - 0.5 * w) / m, (0.5 * h - clientY) / m];
  }

  SF.screenToWorld = function (clientX, clientY) {
    const [nx, ny] = screenToNorm(clientX, clientY);
    const span = 3.2 / S.zoom, cosA = Math.cos(S.angle), sinA = Math.sin(S.angle);
    return { x: S.cx + span * (nx * cosA - ny * sinA), y: S.cy + span * (nx * sinA + ny * cosA) };
  };

  SF.worldToScreen = function (wx, wy) {
    const w = window.innerWidth, h = window.innerHeight, m = Math.min(w, h);
    const span = 3.2 / S.zoom, cosA = Math.cos(S.angle), sinA = Math.sin(S.angle);
    const dx = wx - S.cx, dy = wy - S.cy;
    const nx = (dx * cosA + dy * sinA) / span;
    const ny = (-dx * sinA + dy * cosA) / span;
    return { x: 0.5 * w + nx * m, y: 0.5 * h - ny * m };
  };

  // Shift the center so the world point lands under the given screen point.
  SF.anchorWorldAtScreen = function (pt, clientX, clientY) {
    const [nx, ny] = screenToNorm(clientX, clientY);
    const span = 3.2 / S.zoom, cosA = Math.cos(S.angle), sinA = Math.sin(S.angle);
    S.cx = pt.x - span * (nx * cosA - ny * sinA);
    S.cy = pt.y - span * (nx * sinA + ny * cosA);
  };

  SF.panByScreen = function (dx, dy) {
    const m = Math.min(window.innerWidth, window.innerHeight);
    const span = 3.2 / S.zoom;
    const nx = -dx / m, ny = dy / m;
    const cosA = Math.cos(S.angle), sinA = Math.sin(S.angle);
    S.cx += span * (nx * cosA - ny * sinA);
    S.cy += span * (nx * sinA + ny * cosA);
  };

  // ---------------- Pattern frame (mirrors, tiling, Droste lens) ----------------
  SF.tilingActive = () => S.kaleidoMode === 6 && S.type !== 11 && !SF.noAddOns();
  // A pattern is laid over the fractal. (The Droste Spiral and Kaleidoscope families
  // are patterns by themselves and keep the plain view behavior.)
  SF.patternActive = () => S.type === 11 || (!SF.noAddOns() && (S.kaleidoMode > 0 || S.drosteLens || S.type === 15));
  // True when Shift-drag / touch pattern mode has something to move: the pattern,
  // or the image/Droste-family crosshairs.
  SF.focalModeActive = () => SF.patternActive() || S.type === 11 || (S.useImage && S.hasImage);

  // Droste Spiral family with an image: the spiral is the pattern and the image is what
  // moves inside it, so plain gestures move the image and Shift moves the spiral.
  SF.imageInSpiral = () => false;   // (the family now keeps the spiral in the pattern frame, like the lens)

  const TILE_MIN = 0.012, TILE_MAX = 40, PAT_MIN = 0.15, PAT_MAX = 1e4;   // plain gestures zoom patterns now, so let them go deep
  SF.TILE_MIN = TILE_MIN;
  SF.TILE_MAX = TILE_MAX;
  const winNorm = (clientX, clientY) => {
    const w = window.innerWidth, h = window.innerHeight, m = Math.min(w, h);
    return [(clientX - 0.5 * w) / m, (0.5 * h - clientY) / m];
  };

  // Slide the pattern by a screen movement (pixels).
  SF.patternMoveByScreen = function (dx, dy) {
    const m = Math.min(window.innerWidth, window.innerHeight);
    S.patX = SF.clamp(S.patX + dx / m, -3e4, 3e4);
    S.patY = SF.clamp(S.patY - dy / m, -3e4, 3e4);
  };

  // Move, scale and rotate the pattern like the fingers do: the pattern point under
  // (x0, y0) is carried to (x1, y1) while it is scaled by `factor` and turned by
  // `dAng` (counterclockwise, window orientation) about that point. Points are in pixels.
  SF.patternTransform = function (x0, y0, x1, y1, factor, dAng) {
    const tiling = SF.tilingActive();
    const old = tiling ? S.tileSize : S.patScale;
    // A nest (Droste & Feedback) is renormalized as you go, so its pattern can be zoomed far in.
    const pMax = PAT_MAX;   // a nest renormalizes before this; elsewhere, number precision sets the limit
    const nw = SF.clamp(old * factor, tiling ? TILE_MIN : PAT_MIN, tiling ? TILE_MAX : pMax);
    const f = nw / old;
    if (tiling) S.tileSize = nw; else S.patScale = nw;
    const [ox, oy] = winNorm(x0, y0), [nx, ny] = winNorm(x1, y1);
    const c = Math.cos(dAng), s = Math.sin(dAng);
    const px = S.patX - ox, py = S.patY - oy;
    S.patX = SF.clamp(nx + f * (c * px - s * py), -3e4, 3e4);
    S.patY = SF.clamp(ny + f * (s * px + c * py), -3e4, 3e4);
    S.patRot += dAng;
    if (tiling && SF.controls && SF.controls.syncPatternUI) SF.controls.syncPatternUI();
  };

  SF.resetPattern = function () {
    S.patX = S.patY = 0; S.patRot = 0; S.patScale = 1; S.tileSize = 0.22;
    S.focalX = S.focalY = 0;
    S.drosteLayer = 0;
  };

  // Move the image / Droste-family crosshairs (focal offset).
  SF.moveFocalByScreen = function (dx, dy) {
    const m = Math.min(window.innerWidth, window.innerHeight);
    const span = 2.0 / Math.max(S.zoom, 0.25);
    const nx = (-dx / m) * span, ny = (dy / m) * span;
    const cosA = Math.cos(S.angle), sinA = Math.sin(S.angle);
    S.focalX += nx * cosA - ny * sinA;
    S.focalY += nx * sinA + ny * cosA;
  };
})(window.SF);
