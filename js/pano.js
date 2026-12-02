// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Francisco Ruiz. Part of Simple Fractal, free software under the GNU GPL v3 or later (see LICENSE).
// Simple Fractal — 360° panorama export. The plane is wrapped onto a sphere by stereographic
// projection (done per pixel in the shader, see u_pano) and saved as an equirectangular JPEG
// with the Google "GPano" tag, so panorama viewers (Simple Pano, Google Photos…) recognize it.
'use strict';

(function (SF) {
  const S = SF.state;
  const PA = SF.pano = {};
  const PIECE = 512;          // output pixels per piece; each piece is drawn at 2×2 supersampling
  let cancel = false;

  // Why a panorama is not possible right now ('' if it is).
  PA.unsupported = function () {
    if (SF.isDensity()) return 'This family is drawn point by point on the processor, so it can only be saved as a flat picture.';
    if (SF.tilingActive()) return 'Aperiodic tilings are laid out only over the window, so they cannot wrap around a sphere.';
    return '';
  };

  function size() {
    const ios = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    return PA.testW || (ios ? 4096 : 8192);    // testW: smaller output for automated tests                          // Safari limits canvases to about 16 megapixels
  }

  function progressBox(show, frac) {
    let el = SF.$('pano-progress');
    if (!el) {
      el = document.createElement('div');
      el.id = 'pano-progress';
      el.innerHTML = '<div class="pano-card"><div>Rendering the 360° panorama…</div>' +
        '<div class="pano-bar"><div></div></div><button class="action-btn" type="button">Cancel</button></div>';
      el.querySelector('button').addEventListener('click', () => { cancel = true; });
      document.body.appendChild(el);
    }
    el.classList.toggle('hidden', !show);
    el.querySelector('.pano-bar > div').style.width = `${Math.round(100 * (frac || 0))}%`;
  }

  // Insert an XMP block marking the JPEG as a full equirectangular panorama.
  async function tagJPEG(blob, W, H) {
    const buf = new Uint8Array(await blob.arrayBuffer());
    const xmp = '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">' +
      '<rdf:Description rdf:about="" xmlns:GPano="http://ns.google.com/photos/1.0/panorama/" ' +
      'GPano:ProjectionType="equirectangular" GPano:UsePanoramaViewer="True" ' +
      `GPano:FullPanoWidthPixels="${W}" GPano:FullPanoHeightPixels="${H}" ` +
      `GPano:CroppedAreaImageWidthPixels="${W}" GPano:CroppedAreaImageHeightPixels="${H}" ` +
      'GPano:CroppedAreaLeftPixels="0" GPano:CroppedAreaTopPixels="0"/></rdf:RDF></x:xmpmeta>';
    const head = new TextEncoder().encode('http://ns.adobe.com/xap/1.0/\0');
    const body = new TextEncoder().encode(xmp);
    const len = 2 + head.length + body.length;
    const seg = new Uint8Array(2 + len);
    seg.set([0xFF, 0xE1, len >> 8, len & 255]);
    seg.set(head, 4);
    seg.set(body, 4 + head.length);
    // After the start marker and the JFIF block if there is one.
    let at = 2;
    if (buf[2] === 0xFF && buf[3] === 0xE0) at = 4 + ((buf[4] << 8) | buf[5]);
    return new Blob([buf.subarray(0, at), seg, buf.subarray(at)], { type: 'image/jpeg' });
  }

  PA.save = async function () {
    const why = PA.unsupported();
    if (why) { SF.toast(why, 4200); return; }
    if (SF.exporting) return;
    const W = size(), H = W / 2;
    const out = document.createElement('canvas');
    out.width = W; out.height = H;
    const ctx = out.getContext('2d');
    if (!ctx) { SF.toast('This device could not make a canvas that large.'); return; }
    SF.exporting = true;
    cancel = false;
    const S0 = S.interacting;
    S.interacting = false;
    SF.fullQuality = true;
    const n = 2 * PIECE;
    const px = new Uint8Array(n * n * 4);
    const img = ctx.createImageData(PIECE, PIECE);
    const nx = Math.ceil(W / PIECE), ny = Math.ceil(H / PIECE);
    progressBox(true, 0);
    let ok = true;
    try {
      for (let j = 0; j < ny && ok; j++) {
        for (let i = 0; i < nx; i++) {
          if (cancel) { ok = false; break; }
          // Piece (i, j) counted from the top; the shader's y runs up from the bottom.
          const yBottom = H - (j + 1) * PIECE;
          if (!SF.renderer.render(n, n, 2, { x: 2 * i * PIECE, y: 2 * yBottom, W: 2 * W, H: 2 * H })) { ok = false; break; }
          SF.renderer.read(n, n, px);
          // 2×2 box filter, flipping rows (GL rows start at the bottom).
          const d = img.data;
          for (let y = 0; y < PIECE; y++) {
            const r0 = (n - 1 - 2 * y) * n * 4, r1 = r0 - n * 4;
            let o = y * PIECE * 4;
            for (let x = 0; x < PIECE; x++, o += 4) {
              const a = r0 + 8 * x, b = r1 + 8 * x;
              for (let c = 0; c < 3; c++) d[o + c] = (px[a + c] + px[a + 4 + c] + px[b + c] + px[b + 4 + c] + 2) >> 2;
              d[o + 3] = 255;
            }
          }
          ctx.putImageData(img, i * PIECE, j * PIECE);
          progressBox(true, (j * nx + i + 1) / (nx * ny));
          await new Promise((r) => setTimeout(r, 0));
        }
      }
      if (ok) {
        const blob = await new Promise((r) => out.toBlob(r, 'image/jpeg', 0.92));
        if (!blob) throw new Error('JPEG');
        const tagged = await tagJPEG(blob, W, H);
        const name = SF.family().name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/_$/, '');
        const url = URL.createObjectURL(tagged);
        const a = document.createElement('a');
        a.href = url;
        a.download = `simple_fractal_${name}_360_${W}x${H}.jpg`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 4000);
      } else if (cancel) SF.toast('Panorama canceled.');
      else SF.toast('The graphics card stopped while rendering the panorama.');
    } catch (e) {
      SF.toast('Could not save the panorama.');
    } finally {
      progressBox(false);
      SF.exporting = false;
      S.interacting = S0;
      SF.fullQuality = false;
      SF.requestRender(false);
    }
  };
})(window.SF);
