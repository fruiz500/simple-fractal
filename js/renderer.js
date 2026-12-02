// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Francisco Ruiz. Part of Simple Fractal, free software under the GNU GPL v3 or later (see LICENSE).
// Simple Fractal — WebGL2 renderer: program cache, uniforms, textures, context loss.
'use strict';

(function (SF) {
  const R = SF.renderer = { gl: null, canvas: null, lastError: '' };
  let gl = null;
  let vao = null, vbo = null, userTex = null, densTex = null, pathTex = null;
  let tileProg = null, tileFbo = null, tileIdTex = null, tileDataTex = null, tileVao = null, tileVbo = null;
  let tileKey = '', tileDims = [1, 1];
  let motifTex = null, motifSource = null;
  let imageSource = null;          // canvas holding the user's image (kept for context restore)
  const cache = new Map();         // key -> { prog, loc: {} }

  R.init = function (canvas) {
    R.canvas = canvas;
    gl = canvas.getContext('webgl2', {
      alpha: false, antialias: false, depth: false, stencil: false,
      preserveDrawingBuffer: true, powerPreference: 'high-performance'
    });
    R.gl = gl;
    if (!gl) return false;
    maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE) || 4096;

    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault(); // allows the browser to restore the context later
      cache.clear();
      if (SF.onContextLost) SF.onContextLost();
    });
    canvas.addEventListener('webglcontextrestored', () => {
      setupStatic();
      if (SF.onContextRestored) SF.onContextRestored();
    });

    setupStatic();
    return true;
  };

  function setupStatic() {
    cache.clear();
    vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    // One oversized triangle covers the whole screen.
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    userTex = makeTexture();
    uploadImage(imageSource);
    motifTex = makeTexture();
    uploadMotif(motifSource);
    densTex = makeTexture();
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, 1, 1, 0, gl.RED, gl.FLOAT, new Float32Array([0]));
    pathTex = makeTexture();
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, 1, 1, 0, gl.RED, gl.FLOAT, new Float32Array([0]));
    setupTiling();
  }

  // ---------------- Aperiodic tiling: tile-ID map ----------------
  // The CPU lists the tile polygons; here they are drawn once into an RGBA8
  // texture holding each pixel's tile index, plus a float texture with each tile's frame.
  const TILE_VS = `#version 300 es
layout(location = 0) in vec3 a_p;
uniform vec2 u_clip;
uniform vec2 u_off;
flat out float v_id;
void main() { gl_Position = vec4((a_p.xy - u_off) * u_clip, 0.0, 1.0); v_id = a_p.z; }`;
  const TILE_FS = `#version 300 es
precision highp float;
precision highp int;
flat in float v_id;
out vec4 o;
void main() {
  int i = int(v_id + 0.5);
  o = vec4(float(i & 255), float((i >> 8) & 255), float((i >> 16) & 255), 255.0) / 255.0;
}`;

  function setupTiling() {
    tileKey = '';
    tileDims = [1, 1];
    const nearest = () => {
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    };
    tileIdTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tileIdTex);
    nearest();
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    tileDataTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tileDataTex);
    nearest();
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, 1, 1, 0, gl.RGBA, gl.FLOAT, new Float32Array(4));
    tileFbo = gl.createFramebuffer();
    tileVao = gl.createVertexArray();
    gl.bindVertexArray(tileVao);
    tileVbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, tileVbo);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);

    const vs = gl.createShader(gl.VERTEX_SHADER);
    gl.shaderSource(vs, TILE_VS);
    gl.compileShader(vs);
    const fs = gl.createShader(gl.FRAGMENT_SHADER);
    gl.shaderSource(fs, TILE_FS);
    gl.compileShader(fs);
    tileProg = gl.createProgram();
    gl.attachShader(tileProg, vs);
    gl.attachShader(tileProg, fs);
    gl.linkProgram(tileProg);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(tileProg, gl.LINK_STATUS)) {
      R.lastError = gl.getProgramInfoLog(tileProg) || 'Tiling program failed.';
      tileProg = null;
    }
  }

  // Where the tile maps sit. Normally they match the window pixel for pixel. When the Droste
  // spiral wraps the whole tiling, only the disk the spiral draws from is needed, and parts of it
  // are shown magnified, so the maps cover just that disk at higher resolution instead.
  let maxTex = 4096;
  function tileMapView(w, h) {
    const S = SF.state;
    if (S.drosteLens && S.drosteTiling) {
      const r = 1.03 * Math.max(S.patScale, 0.02) / 3.2;
      const n = Math.min(2048, maxTex);
      return { cx: S.patX, cy: S.patY, r, ppu: n / (2 * r), mw: n, mh: n };
    }
    return { cx: 0, cy: 0, r: 0.5 * Math.hypot(w / h, 1), ppu: Math.min(w, h), mw: w, mh: h, window: true };
  }
  R.tileMapView = tileMapView;

  // Rebuild the tile maps when a tiling, the map view or the canvas size changed.
  function ensureTiles(w, h) {
    const S = SF.state;
    if (!tileProg) return false;
    const v = tileMapView(w, h);
    const region = v.window ? null : { cx: v.cx, cy: v.cy, r: v.r * 1.42 };
    const base = [S.tileShape, S.tileMirror, S.patX, S.patY, S.patRot, w, h, v.mw, v.ppu];
    const key = [S.tileType, S.tileSize, ...base].join('|');
    if (key !== tileKey) {
      drawTileMap(SF.tiling.build(S, w / h, region), tileIdTex, tileDataTex, tileDims, v, 2, 3);
      tileKey = key;
    }
    return true;
  }

  // Upload one tiling's data texture and draw its tile-ID map into idTex.
  function drawTileMap(geo, idTex, dataTex, dims, v, idUnit, dataUnit) {
    const w = v.mw, h = v.mh;
    gl.activeTexture(gl.TEXTURE0 + dataUnit);
    gl.bindTexture(gl.TEXTURE_2D, dataTex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, SF.tiling.DATA_W, geo.rows, 0, gl.RGBA, gl.FLOAT, geo.data);

    gl.activeTexture(gl.TEXTURE0 + idUnit);
    gl.bindTexture(gl.TEXTURE_2D, idTex);
    if (dims[0] !== w || dims[1] !== h) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      dims[0] = w; dims[1] = h;
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, tileFbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, idTex, 0);
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (geo.vertCount > 0) {
      gl.useProgram(tileProg);
      gl.uniform2f(gl.getUniformLocation(tileProg, 'u_clip'), 2 * v.ppu / w, 2 * v.ppu / h);
      gl.uniform2f(gl.getUniformLocation(tileProg, 'u_off'), v.cx, v.cy);
      gl.bindVertexArray(tileVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, tileVbo);
      gl.bufferData(gl.ARRAY_BUFFER, geo.verts, gl.DYNAMIC_DRAW);
      gl.drawArrays(gl.TRIANGLES, 0, geo.vertCount);
      gl.bindVertexArray(vao);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  function makeTexture() {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    return t;
  }

  function uploadImage(src) {
    gl.bindTexture(gl.TEXTURE_2D, userTex);
    if (src) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
    } else {
      const dummy = new Uint8Array([40, 48, 64, 255, 220, 210, 195, 255, 220, 210, 195, 255, 40, 48, 64, 255]);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 2, 2, 0, gl.RGBA, gl.UNSIGNED_BYTE, dummy);
    }
  }

  function uploadMotif(src) {
    gl.bindTexture(gl.TEXTURE_2D, motifTex);
    if (src) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    } else {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([128, 128, 128, 255]));
    }
  }
  // The motif picture (a canvas, or null to remove it).
  R.setMotif = function (srcCanvas) {
    motifSource = srcCanvas;
    if (gl && !gl.isContextLost()) uploadMotif(srcCanvas);
  };

  R.setImage = function (srcCanvas) {
    imageSource = srcCanvas;
    if (gl && !gl.isContextLost()) uploadImage(srcCanvas);
  };

  // Density field for the chaos game, values 0..1 (normalized log hit counts).
  R.setDensity = function (data, w, h) {
    if (!gl || gl.isContextLost()) return;
    gl.bindTexture(gl.TEXTURE_2D, densTex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, w, h, 0, gl.RED, gl.FLOAT, data);
  };

  R.setPath = function (data, w, h) {
    if (!gl || gl.isContextLost()) return;
    gl.bindTexture(gl.TEXTURE_2D, pathTex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, w, h, 0, gl.RED, gl.FLOAT, data);
  };

  function compile(type, src) {
    const vs = gl.createShader(gl.VERTEX_SHADER);
    gl.shaderSource(vs, SF.VERTEX_SRC);
    gl.compileShader(vs);
    const fs = gl.createShader(gl.FRAGMENT_SHADER);
    gl.shaderSource(fs, src);
    gl.compileShader(fs);
    if (!gl.getShaderParameter(fs, gl.COMPILE_STATUS)) {
      const err = gl.getShaderInfoLog(fs) || 'Shader compile error.';
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      return { ok: false, error: err };
    }
    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      const err = gl.getProgramInfoLog(prog) || 'Program link error.';
      gl.deleteProgram(prog);
      return { ok: false, error: err };
    }
    return { ok: true, entry: { prog, loc: {} } };
  }

  function cacheKey(type) {
    return type === 10 ? '10|' + (SF.state.customCode || '') : String(type);
  }

  // Compile (or fetch) the program for a family. For the custom formula,
  // `code` replaces the current step body only if it compiles.
  R.prepare = function (type, code) {
    if (!gl || gl.isContextLost()) return { ok: false, error: 'No WebGL2 context.' };
    if (type === 10 && code !== undefined) {
      const key = '10|' + code;
      if (!cache.has(key)) {
        const res = compile(10, SF.buildFragmentSource(10, code));
        if (!res.ok) return res;
        cache.set(key, res.entry);
      }
      SF.state.customCode = code;
      return { ok: true };
    }
    const key = cacheKey(type);
    if (cache.has(key)) return { ok: true };
    const res = compile(type, SF.buildFragmentSource(type, SF.state.customCode));
    if (!res.ok) {
      R.lastError = res.error;
      return res;
    }
    cache.set(key, res.entry);
    return { ok: true };
  };

  function L(P, name) {
    if (!(name in P.loc)) P.loc[name] = gl.getUniformLocation(P.prog, name);
    return P.loc[name];
  }
  const f1 = (P, n, v) => { const l = L(P, n); if (l) gl.uniform1f(l, v); };
  const i1 = (P, n, v) => { const l = L(P, n); if (l) gl.uniform1i(l, v); };
  const f2 = (P, n, a, b) => { const l = L(P, n); if (l) gl.uniform2f(l, a, b); };
  const v1 = (P, n, a) => { const l = L(P, n); if (l) gl.uniform1fv(l, a); };
  const v2 = (P, n, a) => { const l = L(P, n); if (l) gl.uniform2fv(l, a); };
  const v4 = (P, n, a) => { const l = L(P, n); if (l) gl.uniform4fv(l, a); };
  const f3 = (P, n, a, b, c) => { const l = L(P, n); if (l) gl.uniform3f(l, a, b, c); };

  function setUniforms(P, w, h, pano) {
    const S = SF.state;
    const fam = SF.family();
    const b = SF.viewBasis(w, h);
    const [cxHi, cxLo] = SF.splitDouble(S.cx);
    const [cyHi, cyLo] = SF.splitDouble(S.cy);
    const [axxHi, axxLo] = SF.splitDouble(b.axX);
    const [axyHi, axyLo] = SF.splitDouble(b.axY);
    const [ayxHi, ayxLo] = SF.splitDouble(b.ayX);
    const [ayyHi, ayyLo] = SF.splitDouble(b.ayY);
    const up = Object.assign({ c: [0, 0], p: 0, power: 1, kifsSym: 3 },
      fam.uniforms ? fam.uniforms(S.params[S.type]) : {});

    f2(P, 'u_res', w, h);
    f2(P, 'u_centerHi', cxHi, cyHi);
    f2(P, 'u_centerLo', cxLo, cyLo);
    f2(P, 'u_axisXHi', axxHi, axyHi);
    f2(P, 'u_axisXLo', axxLo, axyLo);
    f2(P, 'u_axisYHi', ayxHi, ayyHi);
    f2(P, 'u_axisYLo', ayxLo, ayyLo);
    f2(P, 'u_rot', b.cosA, b.sinA);
    f1(P, 'u_pixelScale', b.pixelScale);
    f1(P, 'u_zero', 0.0);

    i1(P, 'u_maxIter', S.maxIter);
    i1(P, 'u_useDF64', SF.isDF64Active() ? 1 : 0);
    f2(P, 'u_paramC', up.c[0], up.c[1]);
    f1(P, 'u_paramP', up.p);
    f1(P, 'u_paramPower', up.power);
    i1(P, 'u_kifsSym', up.kifsSym);

    i1(P, 'u_palette', S.palette);
    f1(P, 'u_phase', S.phase);
    f1(P, 'u_freq', S.freq);
    f1(P, 'u_hueShift', S.hue * Math.PI / 180);
    f1(P, 'u_brightness', S.brightness);
    i1(P, 'u_lighting', S.lighting ? 1 : 0);
    f1(P, 'u_relief', S.relief);
    f1(P, 'u_azimuth', S.azimuth);
    i1(P, 'u_deGlow', S.deGlow ? 1 : 0);

    i1(P, 'u_drosteLens', S.drosteLens && S.type !== 11 && !SF.noAddOns() ? 1 : 0);
    f1(P, 'u_drosteScale', S.drosteScale);
    f1(P, 'u_drosteStrands', S.drosteStrands);
    f1(P, 'u_drosteReverse', S.drosteReverse ? 1 : 0);
    f1(P, 'u_drosteRound', S.drosteRound);
    i1(P, 'u_drosteMotif', S.drosteMotif);
    i1(P, 'u_fbOn', (S.drosteFeedback || S.drosteCopies) ? 1 : 0);
    if (S.drosteFeedback || S.drosteCopies) {
      const U = SF.nest.uniforms();
      i1(P, 'u_fbN', U.n);
      i1(P, 'u_fbFold', U.fold);
      v4(P, 'u_fbInvM', U.invM); v2(P, 'u_fbInvT', U.invT); v1(P, 'u_fbS', U.sc);
      const lf = L(P, 'u_fbFwd'); if (lf) gl.uniform4fv(lf, U.fwd);
      f2(P, 'u_fbFwdT', U.fwdT[0], U.fwdT[1]);
    }
    f1(P, 'u_fbLayer', S.drosteLayer || 0);
    f1(P, 'u_edgeSmooth', S.edgeSmooth);
    const tv = tileMapView(w, h);
    f1(P, 'u_tileSeamPx', SF.tilingActive() ? S.edgeSmooth * 0.25 * S.tileSize * tv.ppu : 0);
    f3(P, 'u_tileMap', tv.cx, tv.cy, tv.ppu);
    // Inside a pattern the image simply follows the view, so the crosshair offset is not used.
    f2(P, 'u_focal', SF.patternActive() ? 0 : S.focalX, SF.patternActive() ? 0 : S.focalY);

    i1(P, 'u_kaleidoMode', SF.noAddOns() ? 0 : S.kaleidoMode);
    i1(P, 'u_tileOutline', S.tileOutline ? 1 : 0);
    i1(P, 'u_drosteTiling', S.drosteTiling ? 1 : 0);
    i1(P, 'u_foldOutline', S.foldOutline ? 1 : 0);
    i1(P, 'u_kaleidoN', S.kaleidoN);
    f2(P, 'u_patOff', S.patX, S.patY);
    f2(P, 'u_patRot', Math.cos(S.patRot), Math.sin(S.patRot));
    f1(P, 'u_patScale', S.patScale);

    const hy = SF.hyperTriangle();
    f3(P, 'u_hyp', hy[0], hy[1], hy[2]);
    const mt = SF.motif.uniforms();
    i1(P, 'u_motif', mt.on ? 1 : 0);
    i1(P, 'u_motifN', mt.n);
    const lm = L(P, 'u_motifCell[0]');
    if (lm) gl.uniform3fv(lm, mt.cells);
    f1(P, 'u_tileSize', S.tileSize);
    gl.activeTexture(gl.TEXTURE4);
    gl.bindTexture(gl.TEXTURE_2D, motifTex);
    i1(P, 'u_motifTex', 4);
    i1(P, 'u_pano', pano ? 1 : 0);
    const l = L(P, 'u_panoTile');
    if (l) gl.uniform4f(l, pano ? pano.x : 0, pano ? pano.y : 0, pano ? pano.W : 1, pano ? pano.H : 1);

    i1(P, 'u_useImage', S.useImage && S.hasImage ? 1 : 0);
    f1(P, 'u_texAspect', S.texAspect);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, userTex);
    i1(P, 'u_userTex', 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, densTex);
    i1(P, 'u_density', 1);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, tileIdTex);
    i1(P, 'u_tileId', 2);
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, tileDataTex);
    i1(P, 'u_tileData', 3);
    gl.activeTexture(gl.TEXTURE5);
    gl.bindTexture(gl.TEXTURE_2D, pathTex);
    i1(P, 'u_path', 5);
  }

  // Draw the current state at w×h device pixels. `tiles` splits the draw into
  // smaller pieces (used for big exports) so no single GPU job runs long enough
  // to trip the browser's GPU watchdog.
  // `pano` ({x, y, W, H}): draw this w×h piece of a W×H equirectangular panorama instead.
  R.render = function (w, h, tiles = 1, pano = null) {
    if (!gl || gl.isContextLost()) return false;
    const S = SF.state;
    if (!R.prepare(S.type).ok) return false;
    const P = cache.get(cacheKey(S.type));
    if (R.canvas.width !== w || R.canvas.height !== h) {
      R.canvas.width = w;
      R.canvas.height = h;
    }
    if (SF.tilingActive()) ensureTiles(w, h);
    gl.viewport(0, 0, w, h);
    gl.useProgram(P.prog);
    gl.bindVertexArray(vao);
    setUniforms(P, w, h, pano);
    if (tiles <= 1) {
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    } else {
      gl.enable(gl.SCISSOR_TEST);
      const tw = Math.ceil(w / tiles), th = Math.ceil(h / tiles);
      for (let ty = 0; ty < tiles; ty++) {
        for (let tx = 0; tx < tiles; tx++) {
          gl.scissor(tx * tw, ty * th, tw, th);
          gl.drawArrays(gl.TRIANGLES, 0, 3);
          gl.finish();
        }
      }
      gl.disable(gl.SCISSOR_TEST);
    }
    return true;
  };

  // Read the canvas back as RGBA rows, bottom row first.
  R.read = function (w, h, out) {
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, out);
  };

  R.maxSize = function () {
    if (!gl) return 4096;
    const dims = gl.getParameter(gl.MAX_VIEWPORT_DIMS);
    return Math.min(gl.getParameter(gl.MAX_RENDERBUFFER_SIZE), dims ? dims[0] : 4096);
  };

  R.rendererName = function () {
    if (!gl) return '';
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    return (dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)) || '';
  };
})(window.SF);
