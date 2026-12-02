// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Francisco Ruiz. Part of Simple Fractal, free software under the GNU GPL v3 or later (see LICENSE).
// Simple Fractal — per-family GLSL and the program assembler.
// Each family is compiled into its own small program (FTYPE is a #define),
// which compiles faster and runs faster than one giant "uber-shader".
'use strict';

(function (SF) {
  // ---------------- Quadratic escape-time families 0–4 (FP32 + DF64) ----------------
  const QUADRATIC = `
vec2 stepDeriv(vec2 z, vec2 dz) {
#if FTYPE == 2
  return 2.0 * cmul(abs(z), dz);
#elif FTYPE == 3
  return 2.0 * cmul(conj(z), conj(dz));
#else
  return 2.0 * cmul(z, dz);
#endif
}

void iterateFP(vec2 c, inout Res r) {
#if FTYPE == 1
  r.z = c; r.dz = vec2(1.0, 0.0);
  vec2 k = u_paramC; vec2 dc = vec2(0.0);
#else
  r.z = vec2(0.0); r.dz = vec2(0.0);
  vec2 k = c; vec2 dc = vec2(1.0, 0.0);
#endif
#if FTYPE == 0
  if (inMainBulbs(c.x, c.y)) return;
#endif
  for (int i = 0; i < u_maxIter; i++) {
    if (dot(r.dz, r.dz) < 1e30) r.dz = stepDeriv(r.z, r.dz) + dc;
    vec2 z = r.z;
#if FTYPE == 2
    z = abs(z);
#endif
    float nx = z.x * z.x - z.y * z.y;
#if FTYPE == 4
    nx = abs(nx);
#endif
    float ny = 2.0 * z.x * z.y;
#if FTYPE == 3
    ny = -ny;
#endif
    r.z = vec2(nx, ny) + k;
    if (escCheck(r, i)) break;
  }
}

void iterateDF(vec2 ndc, inout Res r) {
  vec2 cx = dfAdd(vec2(u_centerHi.x, u_centerLo.x),
            dfAdd(dfMulFloat(vec2(u_axisXHi.x, u_axisXLo.x), ndc.x),
                  dfMulFloat(vec2(u_axisYHi.x, u_axisYLo.x), ndc.y)));
  vec2 cy = dfAdd(vec2(u_centerHi.y, u_centerLo.y),
            dfAdd(dfMulFloat(vec2(u_axisXHi.y, u_axisXLo.y), ndc.x),
                  dfMulFloat(vec2(u_axisYHi.y, u_axisYLo.y), ndc.y)));
#if FTYPE == 1
  vec2 zx = cx; vec2 zy = cy;
  vec2 px = vec2(u_paramC.x, 0.0); vec2 py = vec2(u_paramC.y, 0.0);
  r.dz = vec2(1.0, 0.0); vec2 dc = vec2(0.0);
#else
  vec2 zx = vec2(0.0); vec2 zy = vec2(0.0);
  vec2 px = cx; vec2 py = cy;
  r.dz = vec2(0.0); vec2 dc = vec2(1.0, 0.0);
#endif
  r.z = vec2(zx.x, zy.x);
#if FTYPE == 0
  if (inMainBulbs(px.x, py.x)) return;
#endif
  vec2 ox = zx; vec2 oy = zy;
  int period = 0; int nextCheck = 16;
  for (int i = 0; i < u_maxIter; i++) {
    if (dot(r.dz, r.dz) < 1e30) r.dz = stepDeriv(r.z, r.dz) + dc;
#if FTYPE == 2
    if (zx.x < 0.0) zx = -zx;
    if (zy.x < 0.0) zy = -zy;
#endif
    vec2 nx = dfSub(dfSqr(zx), dfSqr(zy));
#if FTYPE == 4
    if (nx.x < 0.0) nx = -nx;
#endif
    nx = dfAdd(nx, px);
    vec2 ny = dfMul2(zx, zy);
#if FTYPE == 3
    ny = -ny;
#endif
    ny = dfAdd(ny, py);
    zx = nx; zy = ny;
    r.z = vec2(zx.x, zy.x);
    if (escCheck(r, i)) break;
    // Brent-style cycle detection: an exactly repeating orbit is inside the set.
    if (zx == ox && zy == oy) break;
    period++;
    if (period >= nextCheck) { ox = zx; oy = zy; period = 0; nextCheck *= 2; }
  }
}

void iterate(vec2 c, vec2 ndc, bool folded, inout Res r) {
  if (u_useDF64 == 1 && !folded) iterateDF(ndc, r);
  else iterateFP(c, r);
}
`;

  const ITER = {
    5: `
void iterate(vec2 c, vec2 ndc, bool folded, inout Res r) {
  float d = u_paramPower;
  float deg = max(abs(d), 1.5);
  for (int i = 0; i < u_maxIter; i++) {
    if (dot(r.dz, r.dz) < 1e30) r.dz = d * cmul(cpow(r.z, d - 1.0), r.dz) + vec2(1.0, 0.0);
    r.z = cpow(r.z, d) + c;
    float r2 = dot(r.z, r.z);
    if (r2 < r.minTrap) { r.minTrap = r2; r.trapPos = r.z; }
    if (r2 > 256.0) {
      r.escaped = true;
      r.smoothIter = float(i) + 1.0 - log(max(0.5 * log(r2) / log(16.0), 1e-12)) / log(deg);
      break;
    }
  }
}`,
    6: `
void iterate(vec2 c, vec2 ndc, bool folded, inout Res r) {
  r.z = vec2(c.y, c.x);   // classic Phoenix orientation (axes swapped)
  vec2 zPrev = vec2(0.0);
  r.dz = vec2(1.0, 0.0);
  for (int i = 0; i < u_maxIter; i++) {
    r.dz = 2.0 * cmul(r.z, r.dz);
    vec2 zNext = cmul(r.z, r.z) + u_paramC + u_paramP * zPrev;
    zPrev = r.z;
    r.z = zNext;
    if (escCheck(r, i)) break;
  }
}`,
    7: `
void iterate(vec2 c, vec2 ndc, bool folded, inout Res r) {
  r.z = c;
  float relax = u_paramPower;
  vec2 R1 = vec2(1.0, 0.0);
  vec2 R2 = vec2(-0.5, 0.8660254);
  vec2 R3 = vec2(-0.5, -0.8660254);
  float prevDist = 1e6;
  for (int i = 0; i < u_maxIter; i++) {
    vec2 z2 = cmul(r.z, r.z);
    r.z -= relax * cdiv(cmul(z2, r.z) - vec2(1.0, 0.0), 3.0 * z2);
    float d1 = length(r.z - R1);
    float d2 = length(r.z - R2);
    float d3 = length(r.z - R3);
    float dMin = min(d1, min(d2, d3));
    if (dMin < 1e-4) {
      r.converged = true;
      r.rootId = (d1 <= d2 && d1 <= d3) ? 0 : ((d2 <= d3) ? 1 : 2);
      float lp = log(max(prevDist, 1e-12));
      float frac = clamp((log(1e-4) - lp) / min(log(max(dMin, 1e-12)) - lp, -1e-6), 0.0, 1.0);
      r.smoothIter = float(i) + frac;
      break;
    }
    prevDist = dMin;
  }
}`,
    8: `
void iterate(vec2 c, vec2 ndc, bool folded, inout Res r) {
  r.z = vec2(1.0, 0.0);   // critical point of the Newton map for z³ − 1
  float relax = u_paramPower;
  vec2 prevZ = r.z;
  for (int i = 0; i < u_maxIter; i++) {
    vec2 z2 = cmul(r.z, r.z);
    r.z = r.z - relax * cdiv(cmul(z2, r.z) - vec2(1.0, 0.0), 3.0 * z2) + c;
    float diff = length(r.z - prevZ);
    if (diff < 1e-4) {
      r.converged = true;
      float ang = atan(r.z.y, r.z.x);
      r.rootId = (abs(ang) < 1.047) ? 0 : ((ang > 0.0) ? 1 : 2);
      r.smoothIter = float(i) + clamp(log(1e-4) / min(log(max(diff, 1e-12)), -1e-6), 0.0, 1.0);
      break;
    }
    if (dot(r.z, r.z) > 256.0) { r.escaped = true; r.smoothIter = float(i); break; }
    prevZ = r.z;
  }
}`,
    9: `
void iterate(vec2 c, vec2 ndc, bool folded, inout Res r) {
  for (int i = 0; i < u_maxIter; i++) {
    vec2 q = cdiv(cmul(r.z, r.z) + c - vec2(1.0, 0.0), 2.0 * r.z + c - vec2(2.0, 0.0));
    r.z = cmul(q, q);
    float d1 = length(r.z - vec2(1.0, 0.0));
    if (d1 < 1e-4) {
      r.converged = true;
      r.rootId = 1;
      r.smoothIter = float(i) + clamp(log(1e-4) / min(log(max(d1, 1e-12)), -1e-6), 0.0, 1.0);
      break;
    }
    if (escCheck(r, i)) break;
  }
}`,
    10: `
void customStep(inout vec2 z, inout vec2 dz, vec2 c) {
%CUSTOM%
}
void iterate(vec2 c, vec2 ndc, bool folded, inout Res r) {
  for (int i = 0; i < u_maxIter; i++) {
    customStep(r.z, r.dz, c);
    if (escCheck(r, i)) break;
  }
}`,
    12: `
void iterate(vec2 c, vec2 ndc, bool folded, inout Res r) {
  vec2 p = c;
  float scale = max(u_paramPower, 1.2);
  float twist = radians(u_paramP);
  float ca = cos(twist);
  float sa = sin(twist);
  float sector = TAU / float(max(u_kifsSym, 3));
  vec2 v = vec2(1.0, 0.0) + u_paramC;
  float sc = 1.0;
  int lim = min(u_maxIter, 96);
  for (int i = 0; i < lim; i++) {
    float ang = mod(atan(p.y, p.x) + sector * 0.5, sector) - sector * 0.5; // fold into one wedge
    float rr = length(p);
    p = vec2(rr * cos(ang), abs(rr * sin(ang)));
    p = scale * p - (scale - 1.0) * v;                                    // scale toward vertex v
    sc *= scale;
    p = vec2(ca * p.x - sa * p.y, sa * p.x + ca * p.y);                   // twist
    float r2 = dot(p, p);
    if (r2 < r.minTrap) { r.minTrap = r2; r.trapPos = p; }
    if (r2 > 64.0) {
      r.escaped = true;
      r.smoothIter = float(i) + 1.0 - log(max(0.5 * log(r2) / log(8.0), 1e-12)) / log(scale);
      r.customDE = (sqrt(r2) - 1.0) / sc;
      break;
    }
  }
  r.z = p;
  if (!r.escaped) r.customDE = max(length(p) - 1.0, 0.0) / sc;
}`,
    13: `
bool invertIn(inout vec2 p, vec2 ctr, float rr2, inout float k) {
  vec2 d = p - ctr;
  float dd = dot(d, d);
  if (dd >= rr2) return false;
  float f = rr2 / max(dd, 1e-12);
  p = ctr + d * f;
  k *= f;
  return true;
}
void iterate(vec2 c, vec2 ndc, bool folded, inout Res r) {
  vec2 p = c;
  float s3 = 1.732050808;
  vec2 c0 = vec2(0.0, 2.0) + u_paramC;
  vec2 c1 = vec2(-s3, -1.0) + u_paramC;
  vec2 c2 = vec2(s3, -1.0) + u_paramC;
  float rGen2 = 3.0 * u_paramPower * u_paramPower;
  float k = 1.0;
  int invCount = 0;
  int lim = min(u_maxIter, 160);
  for (int i = 0; i < lim; i++) {
    bool did = invertIn(p, c0, rGen2, k);
    if (!did) did = invertIn(p, c1, rGen2, k);
    if (!did) did = invertIn(p, c2, rGen2, k);
    if (!did) {
      float r2 = dot(p, p);
      if (r2 > 1.0) { float f = 1.0 / r2; p *= f; k *= f; did = true; }
    }
    if (did) invCount++;
    r.minTrap = min(r.minTrap, dot(p, p));
    if (!did || k > 1e12) break;
  }
  r.escaped = true;
  r.customDE = abs(length(p) - 1.0) / max(k, 1.0);
  r.smoothIter = float(invCount) * 1.6 + log(max(k, 1.0)) * 0.45 + 1.0;
  r.z = p;
}`,
    14: `
void iterate(vec2 c, vec2 ndc, bool folded, inout Res r) {
  // Jos Leys' algorithm for the limit set of a Maskit-slice Kleinian group.
  vec2 p = c;
  float a = max(u_paramC.x, 1.5);
  float b = u_paramC.y;
  float fSign = (b >= 0.0) ? 1.0 : -1.0;
  float k = 1.0;
  int lim = min(u_maxIter, 240);
  for (int i = 0; i < lim; i++) {
    p.x = p.x + b * p.y / a;
    p.x = p.x - 2.0 * floor((p.x + 1.0) * 0.5);
    p.x = p.x - b * p.y / a;
    float xs = p.x + b * 0.5;
    float thresh = a * 0.5 + fSign * (2.0 * a - 1.95) * 0.25 * sign(xs) *
                   (1.0 - exp(-(7.2 - (1.95 - a) * 15.0) * abs(xs)));
    if (p.y >= thresh) { p.x = -b - p.x; p.y = a - p.y; }
    float r2 = dot(p, p);
    if (r2 < r.minTrap) { r.minTrap = r2; r.trapPos = p; }
    if (r2 < 1e-12) break;
    float inv = 1.0 / r2;
    p *= inv;
    k *= inv;
    if (p.y < 0.0 || p.y > a) {
      r.escaped = true;
      r.smoothIter = float(i) + 1.0 + log(max(k, 1.0)) * 0.12;
      r.customDE = abs(min(p.y, a - p.y)) / max(k, 1.0);
      break;
    }
  }
  r.z = p;
  if (!r.escaped) r.customDE = min(p.y, a - p.y) / max(k, 1.0);
}`
  };

  // ---------------- Coloring of escape-time / convergent results ----------------
  const SHADE_ESCAPE = `
vec3 shadeEscape(Res r, float h, vec2 gradH, bool folded, float drosteLayer, float pixScale) {
  vec3 col = vec3(0.02, 0.025, 0.04);
  if (r.escaped || r.converged) {
    float baseT = (h * 0.16 + drosteLayer * 0.08) * u_freq + u_phase;
    if (u_useImage == 1) {
#if FTYPE == 13
      col = sampleImage(r.z, u_focal) * (0.78 + 0.22 * cos(baseT * TAU));
#elif FTYPE == 14
      float aK = max(u_paramC.x, 1.5);
      col = sampleImage(vec2(r.z.x, (r.z.y / aK) * 2.0 - 1.0), u_focal);
#elif FTYPE == 12
      col = mix(getPalette(baseT, u_palette) * 0.45, sampleImage(r.trapPos * 0.78, u_focal),
                clamp(exp(-r.minTrap * 0.28) * 1.15, 0.25, 1.0));
#else
      col = mix(getPalette(baseT, u_palette), sampleImage(r.trapPos * 0.85, u_focal),
                clamp(exp(-sqrt(r.minTrap) * 0.95), 0.12, 0.96));
#endif
    } else if (r.converged) {
      col = getPalette(baseT * 0.75 + float(r.rootId) * 0.333333, u_palette);
      col *= 0.84 + 0.16 * cos(r.smoothIter * 0.25 * u_freq);
    } else {
      col = getPalette(baseT, u_palette);
    }

    // Distance estimate: d ≈ ½·|z|·ln|z| / |dz/dc|
    float rz = length(r.z);
    float dr = length(r.dz);
    float de = (r.customDE >= 0.0) ? r.customDE
             : ((dr > 1e-12 && rz > 1e-6) ? 0.5 * rz * log(max(rz, 1.0001)) / dr : 0.0);
    float normDe = clamp(de / max(pixScale, 1e-15), 0.0, 4.0);

    // Surface normal: slope = −∇h in screen space; for the z² family the exact
    // direction z/(dz/dc) (the gradient of the escape potential) is used,
    // rotated from complex-plane axes into screen axes.
    vec2 slope = -gradH * 18.0;
#if FTYPE <= 6
    if (r.escaped && dr > 1e-12 && !folded) {
      vec2 uu = cdiv(r.z, r.dz);
      float ul = length(uu);
      if (ul > 1e-12) {
        uu /= ul;
        slope = vec2(uu.x * u_rot.x + uu.y * u_rot.y, -uu.x * u_rot.y + uu.y * u_rot.x);
      }
    }
#endif
    col = applyRelief(col, slope, 0.36, 0.78, 0.42);

    if (u_deGlow == 1 && de > 0.0) {
      float edge = exp(-normDe * 2.2);
      col = mix(col, col * 0.35 + vec3(0.98, 0.94, 0.85) * 0.75, edge * 0.55);
    }
  } else {
    if (u_useImage == 1) {
#if FTYPE == 12
      col = sampleImage(r.z, vec2(0.0)) * 0.92;
#else
      col = sampleImage(r.trapPos * 0.85, vec2(0.0)) * 0.48;
#endif
    } else {
      float trapGlow = clamp(exp(-sqrt(r.minTrap) * 3.5), 0.0, 1.0);
      col = mix(vec3(0.015, 0.02, 0.035), getPalette(u_phase + 0.15, u_palette) * 0.32, trapGlow * 0.55);
    }
  }
  return col;
}`;

  const SHADE_DROSTE = `
vec3 shadeDrosteAt(vec3 dm, out float hgt);
vec3 shadeDroste(vec2 c, float revSign, out float hgt) {
  vec3 dm = nestMap(c, u_drosteScale, u_drosteStrands, revSign, u_drosteRound);
  vec3 col = shadeDrosteAt(dm, hgt);      // c: pattern coordinates
  // The ring number jumps by the number of strands once around the center (a branch cut along the
  // negative x axis), which would draw a straight seam. Where the picture is colored by ring number,
  // cross-fade with the other side's version over a few degrees; at the cut both weigh half.
  if (u_fbOn == 0 && u_useImage == 0 && u_drosteStrands > 0.5) {
    float a = atan(c.y, c.x);
    float dist = PI - abs(a);
    float wc = 0.5 * (1.0 - smoothstep(0.0, 0.14, dist));
    if (wc > 0.0) {
      float h2;
      vec3 dm2 = drosteMapS(c, u_drosteScale, u_drosteStrands, revSign, u_drosteRound, -sign(a) * TAU);
      dm2.z += u_fbLayer;
      vec3 col2 = shadeDrosteAt(dm2, h2);
      col = mix(col, col2, wc);
      hgt = mix(hgt, h2, wc);
    }
  }
  return col;
}
vec3 shadeDrosteAt(vec3 dm, out float hgt) {
  if (dm.z < -90.0) { hgt = 0.0; return vec3(0.012, 0.016, 0.03); }     // outside a multi-copy or mirrored frame
  float R = max(u_drosteScale, 1.05);
  float inner = 1.0 / R;
  float fpNest = nestFP(dm.xy, R, u_drosteRound);
  float layer = dm.z;
  // The seed's own coordinates: the view (pan, zoom, turn) moves the seed inside the frame. At the
  // family's starting view this is the identity, so the seed sits exactly in the frame.
  vec2 p = u_centerHi + (dm.x * u_axisXHi + dm.y * u_axisYHi) / 3.2;
  vec2 nb0 = nestNb(dm.xy, fpNest, R);
  vec2 nbP = u_centerHi + (nb0.x * u_axisXHi + nb0.y * u_axisYHi) / 3.2;
  float framePos = clamp((drosteNorm(p, u_drosteRound) - inner) / max(1.0 - inner, 1e-4), 0.0, 1.0);
  if (u_fbOn == 1) framePos = clamp(1.0 - (1.0 - drosteNorm(p, u_drosteRound)) / max(1.0 - inner, 1e-4), 0.0, 1.0);
  vec3 col;
  hgt = framePos;
  if (u_useImage == 1) {
    col = sampleImage(p, u_focal);
    float edgeDist = min(fpNest, 1.0 - fpNest);
    if (u_edgeSmooth > 0.001) {
      // Cross-fade with the picture as the neighboring cell draws it (one ring in or out).
      float w = 0.5 * (1.0 - smoothstep(0.0, u_edgeSmooth * 0.45, edgeDist));
      if (w > 0.0) col = mix(col, sampleImage(nbP, u_focal), w);
    } else {
      col = mix(col, vec3(0.95, 0.92, 0.86), exp(-edgeDist * 28.0) * 0.14);
    }
    hgt = dot(col, vec3(0.3, 0.59, 0.11));
  } else if (u_drosteMotif == 0) {        // Escher gallery frame
    float borderOuter = smoothstep(0.90, 0.95, framePos);
    float borderInner = 1.0 - smoothstep(0.05, 0.11, framePos);
    float bevel = sin(framePos * PI);
    float miter = exp(-abs(abs(p.x) - abs(p.y)) * 35.0);
    float tiles = 0.5 + 0.5 * cos(p.x * 16.0 * PI) * cos(p.y * 16.0 * PI);
    float t = (layer * 0.18 + framePos * 0.35 + tiles * 0.12) * u_freq + u_phase;
    float border = max(borderOuter, borderInner);
    col = getPalette(t, u_palette) * (0.72 + 0.28 * bevel);
    col = mix(col, getPalette(t + 0.45, u_palette) * 1.15, border * 0.65);
    col = mix(col, vec3(0.96, 0.95, 0.92), miter * 0.22);
    hgt = framePos * 0.6 + tiles * 0.25 + border * 0.35;
  } else if (u_drosteMotif == 4) {        // plain frame outline, colored by how deep the copy is
    float line = smoothstep(0.90, 0.94, framePos);
    float glow = pow(framePos, 6.0);
    vec3 ink = getPalette(layer * 0.09 * u_freq + u_phase, u_palette);
    col = mix(vec3(0.012, 0.016, 0.03) + ink * 0.05 * framePos, ink * 1.1, max(line, glow * 0.35));
    hgt = line * 0.6;
  } else if (u_drosteMotif == 1) {        // checkerboard portal
    float n = 8.0;
    float chk = mod(floor((p.x + 1.0) * 0.5 * n) + floor((p.y + 1.0) * 0.5 * n) + layer, 2.0);
    float t = (layer * 0.12 + chk * 0.48 + framePos * 0.18) * u_freq + u_phase;
    col = getPalette(t, u_palette);
    col = mix(col, vec3(0.98), exp(-min(framePos, 1.0 - framePos) * 26.0) * 0.3);
    hgt = chk * 0.5 + framePos * 0.5;
  } else {                                // concentric harmonic rings
    float wave = 0.5 + 0.5 * cos(length(p) * 18.0 + atan(p.y, p.x) * 6.0);
    float t = (layer * 0.15 + framePos * 0.55 + wave * 0.2) * u_freq + u_phase;
    col = getPalette(t, u_palette);
    hgt = wave * 0.5 + framePos * 0.5;
  }
  return col;
}`;

  const SHADE_KALEIDO = `
vec3 shadeKaleido(vec2 c, out float hgt) {
  vec2 ps = c + u_focal;
  float w1 = sin(ps.x * 5.0 * PI) * cos(ps.y * 5.0 * PI);
  float w2 = cos(length(ps) * 10.0 - atan(ps.y, ps.x) * 3.0);
  vec3 col;
  if (u_useImage == 1) {
    col = sampleImage(c, u_focal);
    hgt = dot(col, vec3(0.3, 0.59, 0.11));
  } else {
    col = getPalette((0.35 * w1 + 0.35 * w2 + length(c) * 0.4) * u_freq + u_phase, u_palette);
    hgt = 0.5 + 0.25 * w1 + 0.25 * w2;
  }
  return col;
}`;

  const MAIN = `
void main() {
  vec2 frag = gl_FragCoord.xy - 0.5 * u_res;
  vec2 ndc = frag / min(u_res.x, u_res.y);
  if (u_pano == 1) {
    // 360° panorama: each pixel is a direction (longitude, latitude); the view center lies
    // straight ahead. Stereographic projection from the point behind the viewer sends the
    // direction to the plane; it is conformal, so small shapes keep their form. The current
    // window spans about 90° ahead, and the plane's point at infinity sits right behind.
    vec2 P = gl_FragCoord.xy + u_panoTile.xy;
    float lon = (P.x / u_panoTile.z - 0.5) * TAU;
    float lat = (P.y / u_panoTile.w - 0.5) * PI;
    vec3 d = vec3(cos(lat) * sin(lon), sin(lat), cos(lat) * cos(lon));
    float den = max(1.0 + d.z, 1e-7);
    const float K = 1.2071068;                 // 0.5 / tan(22.5°): 45° off center → half the window
    ndc = K * d.xy / den;
    g_pxNdc = K / den * PI / u_panoTile.w;     // the map's local stretch times radians per pixel
  }
  vec2 c = u_centerHi + ndc.x * u_axisXHi + ndc.y * u_axisYHi;
  vec3 col;

#if FTYPE == 16
  // Affine IFS: the CPU counts chaos-game hits; here we color the density.
  vec2 uv = gl_FragCoord.xy / u_res;
  float dens = texture(u_density, vec2(uv.x, 1.0 - uv.y)).r;
  vec2 g = vec2(dFdx(dens), dFdy(dens));
  if (dens > 0.001) {
    col = getPalette(dens * 0.85 * u_freq + u_phase, u_palette);
    col *= 0.58 + 0.65 * pow(dens, 0.42);
    col = applyRelief(col, -g * 10.0, 0.42, 0.74, 0.38);
  } else {
    col = vec3(0.02, 0.027, 0.047);
  }
#elif FTYPE == 24
  // Turtle graphics: the CPU drew the curve as round-profile lines (density) and stored how far along
  // the curve each piece is (premultiplied by the density, so blending keeps the right color).
  vec2 uv = gl_FragCoord.xy / u_res;
  vec2 tuv = vec2(uv.x, 1.0 - uv.y);
  float dens = texture(u_density, tuv).r;
  float along = texture(u_path, tuv).r / max(dens, 1e-4);
  vec2 g = vec2(dFdx(dens), dFdy(dens));
  vec3 bg = vec3(0.02, 0.027, 0.047);
  col = bg;
  if (dens > 0.004) {
    vec3 lc = getPalette(along * 0.9 * u_freq + u_phase, u_palette);
    lc *= 0.62 + 0.55 * pow(dens, 0.5);
    lc = applyRelief(lc, -g * 7.0, 0.42, 0.74, 0.38);
    col = mix(bg, lc, smoothstep(0.0, 0.3, dens));
  }
#elif FTYPE == 22
  // Quasicrystal moiré: the CPU drew both dot layers into the density texture (coverage 0..1).
  // A blur over a few vertex spacings shows where the layers' dots coincide and where they
  // interleave: that slowly varying average is the moiré, and it sets the color; the dots
  // themselves set the brightness.
  vec2 uv = gl_FragCoord.xy / u_res;
  float dot0 = texture(u_density, vec2(uv.x, 1.0 - uv.y)).r;
  float pxWorld = length(u_axisXHi) / min(u_res.x, u_res.y);
  float sp = 0.02 / pxWorld;                    // vertex spacing (tile edge) in pixels
  float L = 0.0, wsum = 0.0;
  for (int ring = 0; ring <= 3; ring++) {
    float rr = 0.9 * sp * float(ring);
    int nk = ring == 0 ? 1 : 10;
    float wr = exp(-float(ring * ring) / 4.5);
    for (int k = 0; k < 10; k++) {
      if (k >= nk) break;
      float a = float(k) * 0.6283185 + float(ring) * 0.37;
      vec2 o = rr * vec2(cos(a), sin(a)) / u_res;
      L += wr * texture(u_density, vec2(uv.x + o.x, 1.0 - uv.y - o.y)).r;
      wsum += wr;
    }
  }
  L /= wsum;
  vec2 g = vec2(dFdx(L), dFdy(L));
  float v = clamp(0.5 + (L - 0.5) * 4.0, 0.0, 1.0);   // stretch the moiré's contrast
  col = getPalette(v * 0.9 * u_freq + u_phase, u_palette) * (0.35 + 0.75 * v);
  col *= 0.55 + 0.6 * dot0;
  col = applyRelief(col, -g * 30.0, 0.42, 0.74, 0.38);
#elif FTYPE == 23
  // Quasicrystal waves: a sum of plane waves in n evenly turned directions (the strongest
  // "diffraction peaks" of an n-fold quasicrystal), multiplied by a second such sum, sized by s
  // and turned by t, the way two transparencies multiply. Their beats are the moiré.
  int nA = u_kifsSym & 255, nB = (u_kifsSym >> 8) & 255;
  float kw = TAU / 0.06;                       // wavelength 0.06 world units
  float fa = 0.0, fb = 0.0;
  for (int j = 0; j < 12; j++) {
    if (j >= nA) break;
    float a = PI * float(j) / float(nA);
    fa += cos(kw * dot(c, vec2(cos(a), sin(a))));
  }
  fa = 0.5 + 0.5 * fa / float(nA);
  float tb = radians(u_paramP);
  vec2 cb = vec2(cos(tb) * c.x + sin(tb) * c.y, -sin(tb) * c.x + cos(tb) * c.y) / max(u_paramPower, 0.05);
  for (int j = 0; j < 12; j++) {
    if (j >= nB) break;
    float a = PI * float(j) / float(nB);
    fb += cos(kw * dot(cb, vec2(cos(a), sin(a))));
  }
  fb = nB > 0 ? 0.5 + 0.5 * fb / float(nB) : 1.0;
  float v = fa * fb;
  vec2 g = vec2(dFdx(v), dFdy(v));
  col = getPalette(v * 0.9 * u_freq + u_phase, u_palette) * (0.25 + 0.95 * v);
  col = applyRelief(col, -g * 4.0, 0.42, 0.74, 0.38);
#elif FTYPE == 21
  // Lyapunov fractal: the logistic map with its rate switching between a = c.x and b = c.y
  // in a fixed sequence; color by the Lyapunov exponent λ = mean ln|f'(xₙ)|.
  int seqBits = u_kifsSym & 0xFFFF;
  int seqLen = max(1, u_kifsSym >> 16);
  float x = 0.5, lam = 0.0;
  int warm = u_maxIter / 5;
  int cnt = 0;
  for (int i = 0; i < 4000; i++) {
    if (i >= u_maxIter) break;
    int k = i - (i / seqLen) * seqLen;
    float r = ((seqBits >> k) & 1) == 1 ? c.y : c.x;
    if (i >= warm) { lam += log(max(abs(r * (1.0 - 2.0 * x)), 1e-30)); cnt++; }
    x = r * x * (1.0 - x);
  }
  lam /= float(max(cnt, 1));
  bool outside = c.x < 0.0 || c.x > 4.0 || c.y < 0.0 || c.y > 4.0 || !(abs(lam) < 1e6);
  float hl = clamp(-lam, 0.0, 6.0);
  vec2 g = vec2(dFdx(hl), dFdy(hl));
  if (outside) {
    col = vec3(0.02, 0.027, 0.047);
  } else if (lam < 0.0) {
    // Order (stable cycles): palette by how strongly the orbit is attracted.
    col = getPalette(0.45 * log(1.0 + 4.0 * hl) * u_freq + u_phase, u_palette);
    col = applyRelief(col, -g * 6.0, 0.42, 0.74, 0.38);
  } else {
    // Chaos: dark, deeper for larger λ.
    col = mix(vec3(0.10, 0.12, 0.22), vec3(0.01, 0.01, 0.03), clamp(lam * 1.6, 0.0, 1.0));
  }
#else
  bool folded = false;
  float pixScale = u_pano == 1 ? pxNdc() * length(u_axisXHi) : u_pixelScale;
  float revSign = (u_drosteReverse > 0.5) ? -1.0 : 1.0;
  float drosteLayer = 0.0;
  float tileEdgeV = 0.0;
  vec2 cB = c;            // the same pixel as the neighboring cell draws it, for seam smoothing
  float wSeam = 0.0;      // how much of that second picture to mix in (0.5 on a seam)
  bool useMotif = false;  // the motif picture replaces the fractal in this tile
  vec3 motifCol = vec3(0.0);

#if FTYPE != 11
  int km = u_kaleidoMode;
#if FTYPE == 15
  if (km == 0) km = 2;
#endif
  if (km > 0 || u_drosteLens == 1) {
    // The pattern (mirrors, tiling, Droste spiral) lives in its own frame, which the
    // Shift gestures move. The fractal shown inside it follows the normal view.
    vec2 content = ndc;                 // window units that feed the fractal
    vec2 content1 = ndc;                // the same, in the neighboring cell's frame
    vec2 pc = patternCoord(ndc);        // pattern units
    bool spiralTiles = (km == 6 && u_drosteLens == 1 && u_drosteTiling == 1);
    if (km == 6) {
      float tType;
      // Normally the tiles are looked up where the pixel is. With "Spiral the Whole Tiling" the
      // pixel is first sent through the Droste map, so the tiling itself shrinks and turns
      // endlessly toward the center (Escher's "Smaller and Smaller" idea).
      vec2 tq = ndc, tFrag = gl_FragCoord.xy;
      float fpT = 0.5, RT = 1.0;
      vec2 pT = vec2(0.0), nbT = vec2(0.0);
      if (spiralTiles) {
        vec3 dm = nestMap(pc, u_drosteScale, u_drosteStrands, revSign, u_drosteRound);
        RT = max(u_drosteScale, 1.05);
        fpT = nestFP(dm.xy, RT, u_drosteRound);
        nbT = nestNb(dm.xy, fpT, RT);
        pT = dm.xy;
        tq = patternToWindow(pT);
        tFrag = tileMapPx(tq);
        drosteLayer += (dm.z > -90.0 ? dm.z : 0.0);
        // Keep outlines about as wide on screen as usual: map pixels per screen pixel here.
        float mpp = min(length(dFdx(tFrag)) + length(dFdy(tFrag)), 16.0) * 0.5;
        g_edgeK = max(1, int(mpp * max(1.0, u_res.y / 700.0) + 0.5));
      }
      content = tileLocal(tFrag, tq, tType, tileEdgeV);
      if (u_motif == 1 && u_motifN > 0) { motifCol = motifTile(content, tType); useMotif = true; }
      wSeam = tileSeam(tFrag, tq, content1);
      if (spiralTiles && u_edgeSmooth > 0.001) {
        // Across the ring seam: the same spot one turn of the spiral in or out.
        float wl = 0.5 * (1.0 - smoothstep(0.0, u_edgeSmooth * 0.45, min(fpT, 1.0 - fpT)));
        if (wl > wSeam) {
          vec2 tq2 = patternToWindow(nbT);
          float t2;
          content1 = tileFrame(tileIdAt(ivec2(tileMapPx(tq2))), tq2, t2);
          wSeam = wl;
        }
      }
      drosteLayer = tType * 1.7;
      pc = content * 3.2;
    } else if (km == 7) {
      // Hyperbolic tiling: the pattern frame's offset moves the picture by a hyperbolic translation
      // (a Möbius map of the disk), so dragging streams tiles out toward the rim like Circle Limit.
      vec2 uo = u_patOff;
      float uoLen = length(uo);
      vec2 w = uoLen > 1e-6 ? tanh(2.4 * uoLen / max(u_patScale, 0.02)) * uo / uoLen : vec2(0.0);
      vec2 d0 = vec2(u_patRot.x * ndc.x + u_patRot.y * ndc.y, -u_patRot.y * ndc.x + u_patRot.x * ndc.y);
      vec2 z0 = d0 * (3.2 / max(u_patScale, 0.02)) / 1.35;           // disk radius 1.35 pattern units
      float zr = dot(z0, z0);
      if (zr > 1.0) z0 /= zr;                                         // outside the disk: mirrored through it
      vec2 zw = z0 + w;                                               // Möbius: (z + w) / (1 + conj(w) z)
      vec2 den = vec2(1.0, 0.0) + cmul(vec2(w.x, -w.y), z0);
      vec2 zm = cdiv(zw, den);
      float kf;
      float dEdge;
      bool hok;
      vec2 zf = hyperFold(zm, kf, dEdge, hok);
      // Content: the folded triangle, centered and sized to fill about half the window.
      float cs = cos(u_hyp.x), tB = u_hyp.y * cs - sqrt(max(u_hyp.y * u_hyp.y * cs * cs - 1.0, 0.0));
      vec2 pA = vec2(u_hyp.y - u_hyp.z, 0.0), pB = tB * vec2(cs, sin(u_hyp.x));
      vec2 gc = (pA + pB) / 3.0;
      float tri = max(max(length(pA - gc), length(pB - gc)), length(gc));
      content = (zf - gc) / tri * 0.55;
      if (u_motif == 1 && u_motifN > 0) {
        vec2 mp = (zf - gc) / tri;
        float lodH = max(log2(pxNdc() * (3.2 / max(u_patScale, 0.02)) / 1.35 * kf / tri * 0.45 * float(textureSize(u_motifTex, 0).y)), 0.0);
        motifCol = textureLod(u_motifTex, clamp(vec2(mp.x * 0.45 + 0.5, 0.5 - mp.y * 0.45), 0.002, 0.998), lodH).rgb;
        useMotif = true;
      }
      if (u_foldOutline == 1) {
        // One pixel in the folded picture: the pixel's size in the disk times the folds' scale and the Möbius factor.
        float mob = (1.0 - dot(w, w)) / max(dot(den, den), 1e-6);
        float pxz = pxNdc() * (3.2 / max(u_patScale, 0.02)) / 1.35 * mob * kf;
        tileEdgeV = 1.0 - smoothstep(0.5, 1.6, dEdge / max(pxz, 1e-9));
        tileEdgeV *= smoothstep(6.0, 22.0, tri / max(pxz, 1e-9));     // tiles a few pixels wide: no lines, they would only be a white ring
      }
      if (!hok) tileEdgeV = 0.0;
      pc = content * 3.2;
    } else if (km > 0) {
      if (u_foldOutline == 1) tileEdgeV = 1.0 - smoothstep(0.5, 1.6, kaleidoEdgePx(pc, km, u_kaleidoN, 1.25));
      vec2 fz = kaleidoscopeFold(pc, km, u_kaleidoN, 1.25, 0.0, u_edgeSmooth);
      if (u_motif == 1 && u_motifN > 0 && km >= 2 && km <= 4) {
        // The periodic mirrors: fz is in the fundamental triangle, whose cell is cell 0 of the picture.
        vec3 cell = u_motifCell[0];
        float lodP = max(log2(pxNdc() * (3.2 / max(u_patScale, 0.02)) * 1.25 * cell.z * float(textureSize(u_motifTex, 0).y)), 0.0);
        vec2 uvP = clamp(vec2((fz.x - cell.x) * cell.z + 0.5, 0.5 - (fz.y - cell.y) * cell.z), 0.002, 0.998);
        motifCol = textureLod(u_motifTex, uvP, lodP).rgb;
        useMotif = true;
      }
      pc = fz / 1.25;
      content = pc / 3.2;
    }
    if (u_drosteLens == 1 && !spiralTiles && !useMotif) {
      vec3 dm = nestMap(pc, u_drosteScale, u_drosteStrands, revSign, u_drosteRound);
      float Rl = max(u_drosteScale, 1.05);
      float fpL = nestFP(dm.xy, Rl, u_drosteRound);
      vec2 nbL = nestNb(dm.xy, fpL, Rl);
      vec2 pw = dm.xy;
      if (wSeam > 0.0) {                // a tile seam is also in view: send its other side through the lens
        vec3 dm1 = nestMap(content1 * 3.2, u_drosteScale, u_drosteStrands, revSign, u_drosteRound);
        content1 = dm1.xy * (1.85 / 3.2);
      }
      if (u_edgeSmooth > 0.001) {
        float wl = 0.5 * (1.0 - smoothstep(0.0, u_edgeSmooth * 0.45, min(fpL, 1.0 - fpL)));
        if (wl > wSeam) {
          content1 = nbL * (1.85 / 3.2);
          wSeam = wl;
        }
      }
      content = pw * (1.85 / 3.2);
      drosteLayer += (dm.z > -90.0 ? dm.z : 0.0);
    }
    c = u_centerHi + content.x * u_axisXHi + content.y * u_axisYHi;
    cB = u_centerHi + content1.x * u_axisXHi + content1.y * u_axisYHi;
    folded = true;
  }
#endif

#if FTYPE == 11
  // The nest lives in the pattern frame (Shift gestures); the seed inside it follows the view (plain gestures).
  float hgt;
  col = shadeDroste(patternCoord(ndc), revSign, hgt);
  vec2 g = vec2(dFdx(hgt), dFdy(hgt));
  col = applyRelief(col, -g * 22.0, 0.42, 0.74, 0.38);
#elif FTYPE == 15
  float hgt, hgt1 = 0.0;
  col = shadeKaleido(c, hgt);
  hgt1 = hgt;
  if (wSeam > 0.0) col = mix(col, shadeKaleido(cB, hgt1), wSeam);
  // Slope: blend the two pictures' own gradients (the jump across a seam cancels at weight 1/2).
  vec2 g = mix(vec2(dFdx(hgt), dFdy(hgt)), vec2(dFdx(hgt1), dFdy(hgt1)), wSeam);
  col = applyRelief(col, -g * 18.0, 0.42, 0.74, 0.38);
#else
  Res r = newRes();
  iterate(c, ndc, folded, r);
  Res r1 = r;
  if (wSeam > 0.0) { r1 = newRes(); iterate(cB, ndc, folded, r1); }
  // Derivatives are taken here, outside any per-pixel branch, as GLSL requires. The
  // slope blends the two pictures' own gradients, so the seam itself leaves no ridge.
  float h = log(max(r.smoothIter, 0.0) + 1.0);
  float h1 = log(max(r1.smoothIter, 0.0) + 1.0);
  vec2 g = mix(vec2(dFdx(h), dFdy(h)), vec2(dFdx(h1), dFdy(h1)), wSeam);
  col = shadeEscape(r, h, g, folded, drosteLayer, pixScale);
  if (wSeam > 0.0) col = mix(col, shadeEscape(r1, h1, g, folded, drosteLayer, pixScale), wSeam);
#endif
  if (useMotif) col = motifCol;
  // Lines are dark on a bright picture and light on a dark one, so they show on either.
  col = mix(col, vec3(dot(col, vec3(0.3, 0.59, 0.11)) > 0.4 ? 0.02 : 0.92), tileEdgeV * 0.85);
#endif

  col *= u_brightness;
  fragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`;

  SF.VERTEX_SRC = `#version 300 es
layout(location = 0) in vec2 a_pos;
void main() { gl_Position = vec4(a_pos, 0.0, 1.0); }`;

  // Build the full fragment shader for one family.
  SF.buildFragmentSource = function (type, customBody) {
    if (type >= 17 && type <= 20) type = 16;      // the attractor families share the density shader
    let body = '';
    if (type <= 4) body = QUADRATIC;
    else if (ITER[type]) body = ITER[type];
    if (type === 10) body = body.replace('%CUSTOM%', customBody || SF.DEFAULT_GLSL);
    const needsEscape = type <= 10 || (type >= 12 && type <= 14);
    return `#version 300 es
precision highp float;
precision highp int;
#define FTYPE ${type}
${SF.GLSL_COMMON}
${body}
${needsEscape ? SHADE_ESCAPE : ''}
${type === 11 ? SHADE_DROSTE : ''}
${type === 15 ? SHADE_KALEIDO : ''}
${MAIN}
`;
  };
})(window.SF);
