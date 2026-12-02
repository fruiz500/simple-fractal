// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Francisco Ruiz. Part of Simple Fractal, free software under the GNU GPL v3 or later (see LICENSE).
// Simple Fractal — GLSL (WebGL2 / OpenGL ES 3.00) code shared by every fractal program.
// Kept as a JS string (not a .glsl file) so the app still works from file://,
// where fetch() of local files is blocked.
'use strict';

(function (SF) {
  SF.GLSL_COMMON = `
uniform vec2 u_res;
uniform vec2 u_centerHi;
uniform vec2 u_centerLo;
uniform vec2 u_axisXHi;
uniform vec2 u_axisXLo;
uniform vec2 u_axisYHi;
uniform vec2 u_axisYLo;
uniform vec2 u_rot;          // (cos angle, sin angle) of the view rotation
uniform float u_pixelScale;  // complex-plane units per pixel
uniform float u_zero;        // always 0.0; defeats fast-math in DF64 code

uniform int u_maxIter;
uniform int u_useDF64;
uniform vec2 u_paramC;
uniform float u_paramP;
uniform float u_paramPower;
uniform int u_kifsSym;

uniform int u_palette;
uniform float u_phase;
uniform float u_freq;
uniform float u_hueShift;
uniform float u_brightness;
uniform int u_lighting;
uniform float u_relief;
uniform float u_azimuth;
uniform int u_deGlow;

uniform int u_drosteLens;
uniform float u_drosteScale;
uniform float u_drosteStrands;
uniform float u_drosteReverse;
uniform float u_drosteRound;
uniform int u_drosteMotif;
uniform int u_fbOn;          // 1 = feedback nesting (copies of the picture inside it) instead of the Escher spiral
uniform int u_fbN;           // number of copies (1..8)
uniform vec4 u_fbInvM[8];    // each copy's inverse map: w = (a b; c d)·z + t, as (a, b, c, d)
uniform vec2 u_fbInvT[8];
uniform float u_fbS[8];      // each copy's linear scale, sqrt|det|
uniform vec4 u_fbFwd;        // copy 0 forward (a, b, c, d) and shift: the picture outside the frame when there is one copy
uniform vec2 u_fbFwdT;
uniform int u_fbFold;        // whole-picture mirror before each copy (Fraksl's mirrors): 0 none, 1 left-right, 2 up-down, 3 both
uniform float u_fbLayer;     // depth offset kept when the view was renormalized (keeps colors continuous)
uniform float u_edgeSmooth;
uniform float u_tileSeamPx;
uniform vec2 u_focal;

uniform int u_kaleidoMode;
uniform int u_kaleidoN;
uniform vec2 u_patOff;     // pattern frame: offset (window units), rotation (cos, sin), scale
uniform vec2 u_patRot;
uniform float u_patScale;

uniform int u_useImage;
uniform float u_texAspect;
uniform sampler2D u_userTex;
uniform sampler2D u_density;
uniform sampler2D u_path;           // turtle curves: how far along the curve, times the density
uniform highp sampler2D u_tileId;     // aperiodic tiling: tile index per pixel (24-bit, 0 = none)
uniform highp sampler2D u_tileData;   // per tile: (cx, cy, cos, sin) and (type, mirror, 0, 0)
uniform int u_tileOutline;
uniform int u_foldOutline;
uniform vec3 u_tileMap;               // tile maps: center (window units) and pixels per window unit
uniform int u_drosteTiling;           // 1: the Droste map spirals the whole tiling, not each tile
uniform int u_motif;                  // 1: show the motif picture in every tile (aperiodic tilings) or triangle (hyperbolic)
uniform int u_motifN;                 // motif picture: cells in a row, one per tile type
uniform vec3 u_motifCell[4];          // per tile type: center (x, y) of its outline in tile units, and cell scale
uniform float u_tileSize;             // tile edge in window units
uniform sampler2D u_motifTex;
uniform vec3 u_hyp;                   // hyperbolic tiling: (π/p, D, R) of its fundamental triangle
uniform int u_pano;                   // 1: render a 360° equirectangular panorama
uniform vec4 u_panoTile;              // panorama: this piece's pixel offset (xy) and full size (zw)

// Window units per pixel at this pixel. On screen it is the same everywhere; in a panorama
// the stereographic map stretches the plane, so it varies (set in main()).
float g_pxNdc = 0.0;
float pxNdc() { return g_pxNdc > 0.0 ? g_pxNdc : 1.0 / min(u_res.x, u_res.y); }

out vec4 fragColor;

const float PI = 3.14159265359;
const float TAU = 6.28318530718;

// ---------------- Complex arithmetic (vec2 = re, im) ----------------
vec2 cmul(vec2 a, vec2 b) { return vec2(a.x * b.x - a.y * b.y, a.x * b.y + a.y * b.x); }
vec2 cdiv(vec2 a, vec2 b) {
  float d = max(dot(b, b), 1e-30);
  return vec2(a.x * b.x + a.y * b.y, a.y * b.x - a.x * b.y) / d;
}
vec2 conj(vec2 z) { return vec2(z.x, -z.y); }
float cabs(vec2 z) { return length(z); }
vec2 cexp(vec2 z) { return exp(clamp(z.x, -40.0, 40.0)) * vec2(cos(z.y), sin(z.y)); }
vec2 clog(vec2 z) { return vec2(0.5 * log(max(dot(z, z), 1e-30)), atan(z.y, z.x)); }
vec2 csin(vec2 z) {
  float y = clamp(z.y, -20.0, 20.0);
  return vec2(sin(z.x) * cosh(y), cos(z.x) * sinh(y));
}
vec2 ccos(vec2 z) {
  float y = clamp(z.y, -20.0, 20.0);
  return vec2(cos(z.x) * cosh(y), -sin(z.x) * sinh(y));
}
vec2 csinh(vec2 z) {
  float x = clamp(z.x, -20.0, 20.0);
  return vec2(sinh(x) * cos(z.y), cosh(x) * sin(z.y));
}
vec2 ccosh(vec2 z) {
  float x = clamp(z.x, -20.0, 20.0);
  return vec2(cosh(x) * cos(z.y), sinh(x) * sin(z.y));
}
vec2 cpow(vec2 z, float d) {
  float r2 = dot(z, z);
  if (r2 < 1e-30) return vec2(0.0);
  float r = pow(r2, 0.5 * d);
  float a = atan(z.y, z.x) * d;
  return r * vec2(cos(a), sin(a));
}

// ---------------- Double-float (DF64) arithmetic ----------------
// A number is stored as hi + lo (two float32s), giving ~14 significant digits.
// The bitcast-XOR "barrier" stops GPU compilers from simplifying (a+b)-a to b.
float noOpt(float x) { return uintBitsToFloat(floatBitsToUint(x) ^ floatBitsToUint(u_zero)); }

vec2 twoSum(float a, float b) {
  float s = noOpt(a + b);
  float v = noOpt(s - a);
  float sv = noOpt(s - v);
  float e = noOpt(a - sv) + noOpt(b - v);
  return vec2(s, e);
}
vec2 twoProd(float a, float b) {
  float p = noOpt(a * b);
  const float SPLIT = 4097.0;
  float ca = noOpt(SPLIT * a);
  float a1 = noOpt(ca - noOpt(ca - a));
  float a2 = noOpt(a - a1);
  float cb = noOpt(SPLIT * b);
  float b1 = noOpt(cb - noOpt(cb - b));
  float b2 = noOpt(b - b1);
  float e = noOpt(noOpt(noOpt(a1 * b1) - p) + noOpt(a1 * b2) + noOpt(a2 * b1)) + noOpt(a2 * b2);
  return vec2(p, e);
}
vec2 dfAdd(vec2 a, vec2 b) {
  vec2 s = twoSum(a.x, b.x);
  vec2 t = twoSum(a.y, b.y);
  s.y = noOpt(s.y + t.x);
  s = twoSum(s.x, s.y);
  s.y = noOpt(s.y + t.y);
  return twoSum(s.x, s.y);
}
vec2 dfSub(vec2 a, vec2 b) { return dfAdd(a, -b); }
vec2 dfMulFloat(vec2 a, float b) {
  vec2 p = twoProd(a.x, b);
  p.y = noOpt(p.y + noOpt(a.y * b));
  return twoSum(p.x, p.y);
}
vec2 dfSqr(vec2 a) {
  vec2 p = twoProd(a.x, a.x);
  p.y = noOpt(p.y + noOpt(2.0 * a.x * a.y));
  return twoSum(p.x, p.y);
}
vec2 dfMul2(vec2 a, vec2 b) { // 2·a·b
  float ax2 = 2.0 * a.x;
  vec2 p = twoProd(ax2, b.x);
  p.y = noOpt(p.y + noOpt(ax2 * b.y) + noOpt(2.0 * a.y * b.x));
  return twoSum(p.x, p.y);
}

// ---------------- Color ----------------
// Rodrigues rotation of RGB about the gray axis: shifts hue, keeps grays gray.
vec3 hueRotate(vec3 col, float angleRad) {
  if (abs(angleRad) < 1e-4) return col;
  vec3 k = vec3(0.57735027);
  float c = cos(angleRad);
  float s = sin(angleRad);
  return clamp(col * c + cross(k, col) * s + k * dot(k, col) * (1.0 - c), 0.0, 1.0);
}

vec3 ramp5(float t, vec3 c0, vec3 c1, vec3 c2, vec3 c3, vec3 c4, vec4 e) {
  if (t < e.x) return mix(c0, c1, smoothstep(0.0, e.x, t));
  if (t < e.y) return mix(c1, c2, smoothstep(e.x, e.y, t));
  if (t < e.z) return mix(c2, c3, smoothstep(e.y, e.z, t));
  if (t < e.w) return mix(c3, c4, smoothstep(e.z, e.w, t));
  return mix(c4, c0, smoothstep(e.w, 1.0, t));
}

vec3 getPalette(float t, int idx) {
  t = fract(t);
  vec3 col;
  if (idx == 0) {        // Vivid Cosine
    col = clamp(vec3(0.45, 0.24, 0.36) + vec3(0.48, 0.38, 0.36) * cos(TAU * (t + vec3(0.00, 0.14, 0.36))), 0.0, 1.0);
  } else if (idx == 1) { // Soft Cosine
    col = clamp(vec3(0.48, 0.56, 0.62) + vec3(0.30, 0.28, 0.26) * cos(TAU * (t + vec3(0.52, 0.64, 0.74))), 0.0, 1.0);
  } else if (idx == 2) { // Spectral
    col = clamp(vec3(0.50) + vec3(0.47) * cos(TAU * (t + vec3(0.00, 0.333, 0.667))), 0.0, 1.0);
  } else if (idx == 3) { // Monochrome
    return vec3(0.5 + 0.48 * cos(TAU * t));
  } else if (idx == 4) { // Pure Grayscale
    return vec3(t);
  } else if (idx == 5) { // Zebra
    float band = smoothstep(0.46, 0.54, abs(2.0 * t - 1.0));
    return vec3(mix(0.02, 0.98, band));
  } else if (idx == 6) { // Zebra Duo
    float band = smoothstep(0.46, 0.54, abs(2.0 * t - 1.0));
    col = mix(vec3(0.03, 0.03, 0.05), vec3(0.98, 0.80, 0.26), band);
  } else if (idx == 7) { // Metallic Chrome
    col = ramp5(t, vec3(0.07, 0.09, 0.12), vec3(0.46, 0.52, 0.60), vec3(0.98, 0.99, 1.00),
                vec3(0.20, 0.24, 0.31), vec3(0.76, 0.81, 0.88), vec4(0.28, 0.46, 0.64, 0.86));
  } else if (idx == 8) { // Metallic Bullion
    col = ramp5(t, vec3(0.14, 0.08, 0.02), vec3(0.66, 0.45, 0.11), vec3(1.00, 0.92, 0.62),
                vec3(0.36, 0.22, 0.04), vec3(0.84, 0.60, 0.16), vec4(0.28, 0.46, 0.64, 0.86));
  } else if (idx == 9) { // Metallic Iridescent
    col = ramp5(t, vec3(0.10, 0.12, 0.18), vec3(0.34, 0.46, 0.86), vec3(0.22, 0.82, 0.74),
                vec3(0.92, 0.74, 0.36), vec3(0.95, 0.96, 1.00), vec4(0.24, 0.48, 0.70, 0.86));
  } else {               // Neon Contour
    float tri = abs(2.0 * t - 1.0);
    float line1 = smoothstep(0.78, 0.94, tri);
    float line2 = smoothstep(0.78, 0.94, 1.0 - tri);
    col = vec3(0.03, 0.02, 0.07) + vec3(0.05, 0.95, 1.0) * line1 + vec3(1.0, 0.16, 0.74) * line2;
  }
  return hueRotate(col, u_hueShift);
}

// ---------------- Image texture (mirrored repeat, aspect-corrected) ----------------
float mirrorUnit(float x) {
  float t = x - 2.0 * floor(x * 0.5);
  return (t > 1.0) ? (2.0 - t) : t;
}
vec3 sampleImage(vec2 p, vec2 offset) {
  vec2 uv = (p + offset) * 0.5 + 0.5;
  if (u_texAspect > 1.0) uv.x = (uv.x - 0.5) / u_texAspect + 0.5;
  else uv.y = (uv.y - 0.5) * u_texAspect + 0.5;
  uv.y = 1.0 - uv.y;
  vec3 col = texture(u_userTex, vec2(mirrorUnit(uv.x), mirrorUnit(uv.y))).rgb;
  return hueRotate(col, u_hueShift);
}

// ---------------- Droste (conformal Escher) map ----------------
float drosteNorm(vec2 p, float roundness) {
  return mix(max(abs(p.x), abs(p.y)), length(p), roundness);
}
vec3 drosteMapS(vec2 z, float R, float strands, float revSign, float roundness, float angShift) {
  float L = log(max(R, 1.05));
  vec2 w = clog(z) + vec2(0.0, angShift);             // annulus -> strip (angShift: the branch on the other side of the cut)
  vec2 alpha = vec2(1.0, -revSign * strands * L / TAU);
  vec2 wp = cmul(alpha, w);                           // tilt the strip -> spiral
  float layer = floor(wp.x / L);
  wp.x = mod(wp.x, L);                                // repeat every ln(R)
  vec2 zp = cexp(wp);                                 // strip -> annulus
  float d = drosteNorm(zp, roundness);
  float k = floor(log(max(d, 1e-12)) / L);
  vec2 znorm = zp / pow(R, k + 1.0);
  if (drosteNorm(znorm, roundness) < 1.0 / R) { znorm *= R; k -= 1.0; }
  return vec3(znorm, layer + k);
}
vec3 drosteMap(vec2 z, float R, float strands, float revSign, float roundness) {
  return drosteMapS(z, R, strands, revSign, roundness, 0.0);
}

// ---------------- Feedback nesting ----------------
// The picture contains copies of itself: copy i maps the frame by T_i(z) = M_i·z + v_i. A pixel is carried back
// through the inverse of the copy that contains it (a later copy covers an earlier one) until it lies in none of
// them; there the seed picture is drawn. Same result as a video camera pointed at its own screen once the loop has
// settled, but computed directly, so it needs no history. With one copy the picture also continues outside the
// frame (by T itself), so you can zoom out as well as in.
float g_fbFP = 0.5;          // position across the ring: 0 at a copy's edge, 1 at the frame
vec2 g_fbNb = vec2(0.0);     // the same spot as the neighboring ring draws it (for seam smoothing)
vec2 fbInv(int i, vec2 z) {
  vec4 m = u_fbInvM[i];
  return vec2(m.x * z.x + m.y * z.y, m.z * z.x + m.w * z.y) + u_fbInvT[i];
}
// Fraksl-style mirror: the whole picture is folded across the frame's center lines before it is copied.
vec2 fbFold(vec2 z) {
  if (u_fbFold == 1 || u_fbFold == 3) z.x = abs(z.x);
  if (u_fbFold == 2 || u_fbFold == 3) z.y = abs(z.y);
  return z;
}
vec3 fbMap(vec2 z, float roundness) {
  float layer = 0.0;
  if (u_fbN == 1 && u_fbFold == 0) {
    for (int i = 0; i < 300; i++) {                    // outside the frame: send it in through T
      if (drosteNorm(z, roundness) <= 1.0) break;
      z = vec2(u_fbFwd.x * z.x + u_fbFwd.y * z.y, u_fbFwd.z * z.x + u_fbFwd.w * z.y) + u_fbFwdT;
      layer -= 1.0;
    }
  } else if (drosteNorm(z, roundness) > 1.0) {
    // Outside the frame. With several copies there is no single larger picture to continue into; with a
    // mirror the larger picture would not line up with this one. Nothing is drawn there.
    g_fbFP = 1.0; g_fbNb = z;
    return vec3(z, -99.0);
  }
  for (int k = 0; k < 300; k++) {                      // fold, then undo the copy that contains the point
    vec2 zf = fbFold(z);
    bool hit = false;
    for (int i = 7; i >= 0; i--) {
      if (i >= u_fbN) continue;
      vec2 w = fbInv(i, zf);
      if (drosteNorm(w, roundness) <= 1.0) {
        z = w;
        layer += 1.0 + 0.37 * float(i);
        hit = true;
        break;
      }
    }
    if (!hit) { z = zf; break; }
  }
  float dOut = 1.0 - drosteNorm(z, roundness);
  float dIn = 1e9;
  int near = 0;
  for (int i = 0; i < 8; i++) {
    if (i >= u_fbN) break;
    float di = (drosteNorm(fbInv(i, z), roundness) - 1.0) * u_fbS[i];
    if (di < dIn) { dIn = di; near = i; }
  }
  dIn = max(dIn, 0.0);
  g_fbFP = clamp(dIn / max(dIn + dOut, 1e-6), 0.0, 1.0);
  if (g_fbFP < 0.5) g_fbNb = fbInv(near, z);
  else if (u_fbN == 1) g_fbNb = vec2(u_fbFwd.x * z.x + u_fbFwd.y * z.y, u_fbFwd.z * z.x + u_fbFwd.w * z.y) + u_fbFwdT;
  else g_fbNb = z;
  return vec3(z, layer);
}
// The one entry the shaders call: the classic conformal spiral, or feedback nesting.
vec3 nestMap(vec2 z, float R, float strands, float revSign, float roundness) {
  vec3 r = (u_fbOn == 1) ? fbMap(z, roundness) : drosteMapS(z, R, strands, revSign, roundness, 0.0);
  if (r.z > -90.0) r.z += u_fbLayer;
  return r;
}
float nestFP(vec2 p, float R, float roundness) {
  if (u_fbOn == 1) return g_fbFP;
  float inner = 1.0 / max(R, 1.05);
  return clamp((drosteNorm(p, roundness) - inner) / max(1.0 - inner, 1e-4), 0.0, 1.0);
}
vec2 nestNb(vec2 p, float fp, float R) {
  if (u_fbOn == 1) return g_fbNb;
  return p * ((fp < 0.5) ? R : 1.0 / R);
}

// ---------------- Kaleidoscope mirror folds ----------------
float triFold(float x) {
  float t = x - 2.0 * floor(x * 0.5);
  return (t > 1.0) ? (2.0 - t) : t;
}
float smoothAbs(float x, float eps) { return sqrt(x * x + eps * eps) - eps; }

vec2 kaleidoscopeFold(vec2 p, int mode, int nSym, float scale, float rotDeg, float smoothAmt) {
  if (mode == 0) return p;
  float ra = radians(rotDeg);
  float cr = cos(ra);
  float sr = sin(ra);
  vec2 q = vec2(cr * p.x - sr * p.y, sr * p.x + cr * p.y) * max(scale, 0.05);
  float eps = smoothAmt * 0.22;

  if (mode == 1) {                 // dihedral N-fold
    float sec = TAU / float(max(nSym, 2));
    float ang = mod(atan(q.y, q.x) + sec * 0.5, sec) - sec * 0.5;
    float s = smoothAbs(ang, eps * 0.65);
    float r = length(q);
    return vec2(r * cos(s), r * sin(s));
  } else if (mode == 2 || mode == 3) { // hexagonal p6m / triangular p3m1
    vec2 rv = vec2(1.0, 1.732050808);
    vec2 hv = rv * 0.5;
    vec2 a = mod(q, rv) - hv;
    vec2 b = mod(q - hv, rv) - hv;
    vec2 gv = (dot(a, a) < dot(b, b)) ? a : b;
    float sec = (mode == 2) ? PI / 3.0 : TAU / 3.0;
    float ang = atan(gv.y, gv.x) - ((mode == 3) ? PI / 6.0 : 0.0);
    ang = mod(ang + sec * 0.5, sec) - sec * 0.5;
    float s = smoothAbs(ang, eps * 0.55);
    float r = length(gv);
    return vec2(r * cos(s), r * sin(s)) * 2.0;
  } else if (mode == 4) {          // square p4m
    float u = triFold(q.x);
    float v = triFold(q.y);
    float d = smoothAbs(u - v, eps);
    return vec2(0.5 * (u + v + d), 0.5 * (u + v - d));
  }
  // mode 5: circle-mirror (log-radial) tiling
  float sec = TAU / float(max(nSym, 3));
  float ang = mod(atan(q.y, q.x) + sec * 0.5, sec) - sec * 0.5;
  float s = smoothAbs(ang, eps * 0.65);
  float rm = 0.5 + 0.5 * triFold(log2(max(length(q), 1e-4)));
  return vec2(rm * cos(s), rm * sin(s)) * 1.45;
}

// Distance (in pixels) from a point to the nearest mirror line of the folds above, for drawing them.
float kaleidoEdgePx(vec2 p, int mode, int nSym, float scale) {
  vec2 q = p * max(scale, 0.05);
  float d = 1e9;
  float pxq = 3.2 * max(scale, 0.05) / max(u_patScale, 0.02) * pxNdc();   // one pixel in q units
  if (mode == 1 || mode == 5) {
    float sec = TAU / float(max(mode == 5 ? max(nSym, 3) : max(nSym, 2), 2));
    float ang = mod(atan(q.y, q.x) + sec * 0.5, sec) - sec * 0.5;
    float r = length(q);
    d = r * sin(max(sec * 0.5 - abs(ang), 0.0));
    if (mode == 5) {
      float t = fract(log2(max(r, 1e-4)));
      d = min(d, r * 0.6931 * min(t, 1.0 - t));
    }
  } else if (mode == 2 || mode == 3) {
    vec2 rv = vec2(1.0, 1.732050808);
    vec2 hv = rv * 0.5;
    vec2 a = mod(q, rv) - hv;
    vec2 b = mod(q - hv, rv) - hv;
    bool useA = dot(a, a) < dot(b, b);
    vec2 gv = useA ? a : b;
    float sec = (mode == 2) ? PI / 3.0 : TAU / 3.0;
    float ang = atan(gv.y, gv.x) - ((mode == 3) ? PI / 6.0 : 0.0);
    ang = mod(ang + sec * 0.5, sec) - sec * 0.5;
    d = length(gv) * sin(max(sec * 0.5 - abs(ang), 0.0));
    d = min(d, abs(dot(a, a) - dot(b, b)) / (2.0 * length(a - b)));
  } else if (mode == 4) {
    vec2 f = abs(fract(q) - 0.5);
    d = min(0.5 - f.x, 0.5 - f.y);
    float u = triFold(q.x), v = triFold(q.y);
    d = min(d, abs(u - v) * 0.7071);
  }
  return d / pxq;
}

// Hyperbolic kaleidoscope (Poincaré disk). The (2, p, q) triangle group: mirrors are the lines at angles 0
// and π/p through the center and the circle (center D on the x axis, radius R, orthogonal to the unit circle).
// Fold a point into the fundamental triangle by repeated reflection. k collects the folds' local scale (so
// pixel sizes can follow), dEdge is the distance to the nearest mirror in the folded picture, ok is false
// for the sliver at the rim where 64 reflections were not enough. Outside the disk: mirrored through it.
vec2 hyperFold(vec2 z, out float k, out float dEdge, out bool ok) {
  float al = u_hyp.x, D = u_hyp.y, R2 = u_hyp.z * u_hyp.z;
  k = 1.0;
  float r2 = dot(z, z);
  if (r2 > 1.0) { z /= r2; k = 1.0 / r2; }
  ok = false;
  float dd = 1e9;
  for (int i = 0; i < 64; i++) {
    float a = atan(z.y, z.x);
    a = abs(mod(a + al, 2.0 * al) - al);
    z = length(z) * vec2(cos(a), sin(a));
    vec2 d = z - vec2(D, 0.0);
    dd = dot(d, d);
    if (dd >= R2) { ok = true; break; }
    float f = R2 / dd;
    z = vec2(D, 0.0) + d * f;
    k *= f;
  }
  float r = length(z), a = atan(z.y, z.x);
  vec2 d = z - vec2(D, 0.0);
  dEdge = min(min(r * sin(clamp(a, 0.0, 1.5708)), r * sin(clamp(al - a, 0.0, 1.5708))), abs(length(d) - u_hyp.z));
  return z;
}

// The motif picture is a row of square cells, one per tile type, each holding that type's outline
// (see js/motif.js). q: position in the tile's frame (window units); uv inside the cell comes from the
// outline's center and scale. Mip level from the pixel size, since uv jumps between tiles.
vec3 motifTile(vec2 q, float type) {
  int n = max(u_motifN, 1);
  int t = clamp(int(type + 0.5), 0, n - 1);
  vec3 cell = u_motifCell[t];
  vec2 p = q / max(u_tileSize, 1e-5);
  vec2 uv = vec2((p.x - cell.x) * cell.z + 0.5, 0.5 - (p.y - cell.y) * cell.z);
  float lod = max(log2(pxNdc() / max(u_tileSize, 1e-5) * cell.z * float(textureSize(u_motifTex, 0).y)), 0.0);
  uv = clamp(uv, 0.002, 0.998);
  return textureLod(u_motifTex, vec2((float(t) + uv.x) / float(n), uv.y), lod).rgb;
}

// A window position in the pattern's own frame, in pattern units (3.2 per window unit
// at scale 1, which is what a world plane at zoom 1 used to look like).
vec2 patternCoord(vec2 ndc) {
  vec2 d = ndc - u_patOff;
  vec2 r = vec2(u_patRot.x * d.x + u_patRot.y * d.y, -u_patRot.y * d.x + u_patRot.x * d.y);
  return r * (3.2 / max(u_patScale, 0.02));
}

// The inverse of patternCoord: pattern units back to window units.
vec2 patternToWindow(vec2 p) {
  vec2 r = p * (max(u_patScale, 0.02) / 3.2);
  return u_patOff + vec2(u_patRot.x * r.x - u_patRot.y * r.y, u_patRot.y * r.x + u_patRot.x * r.y);
}

// ---------------- Aperiodic tiling lookup ----------------
// Tile-map pixel of a window position (the maps match the window unless the Droste spiral
// wraps the whole tiling; then they cover just the disk the spiral draws from).
vec2 tileMapPx(vec2 w) {
  return (w - u_tileMap.xy) * u_tileMap.z + 0.5 * vec2(textureSize(u_tileId, 0));
}
int g_edgeK = 0;      // outline width in map pixels; 0 = the usual width for the screen size

int tileIdAt(ivec2 p) {
  p = clamp(p, ivec2(0), textureSize(u_tileId, 0) - 1);
  vec4 t = texelFetch(u_tileId, p, 0);
  return int(t.r * 255.0 + 0.5) + 256 * int(t.g * 255.0 + 0.5) + 65536 * int(t.b * 255.0 + 0.5);
}

// Position of this pixel in its own tile's frame (window units, 1 = shorter side),
// the tile's type, and 1.0 when the pixel lies on a tile edge.
// The pixel's position in the frame of tile id (which need not be the tile it lies in).
vec2 tileFrame(int id, vec2 ndc, out float type) {
  type = 0.0;
  if (id == 0) return ndc;
  int i2 = (id - 1) * 2;
  vec4 a = texelFetch(u_tileData, ivec2(i2 & 1023, i2 >> 10), 0);
  vec4 b = texelFetch(u_tileData, ivec2((i2 + 1) & 1023, (i2 + 1) >> 10), 0);
  type = b.x;
  vec2 d = ndc - a.xy;
  vec2 q = vec2(a.z * d.x + a.w * d.y, -a.w * d.x + a.z * d.y);   // rotate by the tile's angle
  q.x *= 1.0 - 2.0 * b.y;                                          // mirrored tiles flip
  return q;
}

vec2 tileLocal(vec2 fragXY, vec2 ndc, out float type, out float edge) {
  ivec2 ip = ivec2(fragXY);
  int id = tileIdAt(ip);
  edge = 0.0;
  if (id != 0 && u_tileOutline == 1) {
    int k = g_edgeK > 0 ? g_edgeK : max(1, int(u_res.y / 700.0 + 0.5));
    if (tileIdAt(ip + ivec2(k, 0)) != id || tileIdAt(ip + ivec2(0, k)) != id) edge = 1.0;
  }
  return tileFrame(id, ndc, type);
}

// Seam smoothing for tilings. Rays are cast in 16 directions through the ID map to find the
// distance d to the nearest other tile (coarse steps, then bisection). The weight
// 0.5 * (1 - smoothstep(0, radius, d)) is 0.5 on the edge and fades to 0 inside the tile, and
// "other" is the pixel's position in that neighbor's frame, so the two pictures cross-fade
// across the edge. Distances are smooth, so there is no speckle, and corners come out right.
float tileSeam(vec2 fragXY, vec2 ndc, out vec2 other) {
  other = ndc;
  float rad = u_tileSeamPx;
  if (rad < 0.5) return 0.0;
  ivec2 ip = ivec2(fragXY);
  int id = tileIdAt(ip);
  if (id == 0) return 0.0;
  // Quick exit for pixels far from any edge (two rings of probes).
  bool near = false;
  for (int k = 0; k < 16 && !near; k++) {
    float a = float(k) * 0.3926991;
    vec2 dir = vec2(cos(a), sin(a));
    int q1 = tileIdAt(ip + ivec2(floor(rad * dir + 0.5)));
    int q2 = tileIdAt(ip + ivec2(floor(0.5 * rad * dir + 0.5)));
    if ((q1 != id && q1 != 0) || (q2 != id && q2 != 0)) near = true;
  }
  if (!near) return 0.0;
  float best = rad;
  int nid = 0;
  for (int k = 0; k < 16; k++) {
    float a = float(k) * 0.3926991;
    vec2 dir = vec2(cos(a), sin(a));
    float lo = 0.0, hi = -1.0;
    int hid = 0;
    for (int j = 1; j <= 8; j++) {
      float r = rad * float(j) / 8.0;
      if (r >= best + rad / 8.0) break;
      int q = tileIdAt(ip + ivec2(floor(r * dir + 0.5)));
      if (q != id && q != 0) { hi = r; hid = q; break; }
      lo = r;
    }
    if (hi < 0.0) continue;
    for (int j = 0; j < 3; j++) {
      float m = 0.5 * (lo + hi);
      int q = tileIdAt(ip + ivec2(floor(m * dir + 0.5)));
      if (q != id && q != 0) { hi = m; hid = q; } else lo = m;
    }
    float d = 0.5 * (lo + hi);
    if (d < best) { best = d; nid = hid; }
  }
  if (nid == 0) return 0.0;
  float t;
  other = tileFrame(nid, ndc, t);
  return 0.5 * (1.0 - smoothstep(0.0, rad, best));
}

// ---------------- 3D relief lighting ----------------
// slope = horizontal part of the surface normal, in screen axes (x right, y up).
vec3 applyRelief(vec3 col, vec2 slope, float lo, float span, float specW) {
  if (u_lighting == 0 || u_relief <= 0.001) return col;
  vec3 N = normalize(vec3(slope * u_relief * 1.4, 1.0));
  float az = radians(u_azimuth);
  vec3 L = normalize(vec3(cos(az) * 0.75, sin(az) * 0.75, 0.66));
  vec3 H = normalize(L + vec3(0.0, 0.0, 1.0));
  float diff = max(dot(N, L), 0.0);
  float spec = pow(max(dot(N, H), 0.0), 28.0);
  float shade = mix(1.0, lo + span * diff, clamp(u_relief, 0.0, 1.0));
  return col * shade + vec3(0.95, 0.97, 1.0) * spec * specW * u_relief;
}

// ---------------- Iteration result ----------------
struct Res {
  bool escaped;
  bool converged;
  int rootId;
  float smoothIter;
  vec2 z;
  vec2 dz;
  float minTrap;
  vec2 trapPos;
  float customDE;
};

Res newRes() {
  Res r;
  r.escaped = false;
  r.converged = false;
  r.rootId = 0;
  r.smoothIter = 0.0;
  r.z = vec2(0.0);
  r.dz = vec2(0.0);
  r.minTrap = 1e6;
  r.trapPos = vec2(0.0);
  r.customDE = -1.0;
  return r;
}

// Orbit trap + escape test for quadratic maps (escape radius 16, i.e. |z|² > 256).
// Smooth count: n + 1 − log₂(log₂|z|)
bool escCheck(inout Res r, int i) {
  float r2 = dot(r.z, r.z);
  if (r2 < r.minTrap) { r.minTrap = r2; r.trapPos = r.z; }
  if (r2 > 256.0) {
    r.escaped = true;
    r.smoothIter = float(i) + 1.0 - log2(max(0.5 * log2(r2), 1e-12));
    return true;
  }
  return false;
}

// Main cardioid, period-2 disk and top/bottom period-3 bulbs: known to be inside.
bool inMainBulbs(float x, float y) {
  float y2 = y * y;
  float q = (x - 0.25) * (x - 0.25) + y2;
  float amy = abs(y) - 0.744;
  return q * (q + (x - 0.25)) < 0.25 * y2 ||
         (x + 1.0) * (x + 1.0) + y2 < 0.0625 ||
         (x + 0.125) * (x + 0.125) + amy * amy < 0.0084;
}
`;
})(window.SF);
