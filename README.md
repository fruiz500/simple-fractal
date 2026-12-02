# Simple Fractal

GPU fractal explorer for computers, tablets and phones (WebGL2). Open `index.html` directly
or serve the folder from any web server; no build step and no external downloads.

## Install and license

- **Android / desktop:** serve the folder over https (GitHub Pages works). Chrome then offers *Install app*; `manifest.webmanifest`
  and `sw.js` make it installable and available offline. Opened from disk (`file://`) the app runs but is not installable.
- **GitHub Pages:** upload the folder's contents to the repository root (the web page's *Add file → Upload files* works), then Settings → Pages →
  deploy from the `main` branch, `/ (root)`. No build step or special file is needed.
- **Releases:** raise `VERSION` in `sw.js` (for example `simple-fractal-v22`) whenever any file changes, so installed copies drop
  their old cache. If you add or remove a file, update its `FILES` list too.
- **License:** GNU General Public License, version 3 or (at your option) any later version. See `LICENSE`; every source file
  carries an SPDX line.

## Files

| File | What it holds |
|---|---|
| `index.html` | Page markup and the controls panel |
| `css/app.css` | All app styles |
| `manifest.webmanifest`, `sw.js`, `js/pwa.js`, `icons/` | Installable-app manifest, offline service worker (asks the server for up to 1.2 s, else uses the cache), its registration and the app icons |
| `js/util.js` | Small helpers shared by every script (global `SF` object) |
| `js/state.js` | **Fractal registry** (names, formulas, default views, per-family parameters and presets), app state, view math |
| `js/formula.js` | Custom-formula parser → GLSL, with automatic derivative (dual numbers) |
| `js/shader-common.js` | GLSL shared by all programs: complex math, DF64, palettes, Droste map, kaleidoscope folds, the hyperbolic (Poincaré disk, {p,q}) fold, lighting |
| `js/shader-fractals.js` | One GLSL iteration routine per family + shading + `main()`; assembles each family's program |
| `js/renderer.js` | WebGL2 setup, per-family program cache, uniforms, textures, tiled drawing, GPU-reset recovery |
| `js/tiling.js` | Aperiodic tilings for the kaleidoscope add-on: generators (de Bruijn multigrid for Penrose rhombs and Ammann–Beenker; Robinson-triangle subdivision for kites and darts; pinwheel substitution; the hat/turtle Tile(a, b) family by metatile substitution on an Eisenstein-integer lattice; the spectre by its nine-metatile substitution; the Droste spiral can also wrap the whole tiling, with the ID maps then covering just the spiral's source disk) and tile → GPU data |
| `js/ifs.js` | Point-count families: Affine IFS / chaos game (cached random walk), Hénon, Clifford and de Jong attractors (cached orbits), logistic bifurcation diagram (recomputed per view); colored on the GPU |
| `js/turtle.js` | Turtle graphics family (24): L-system table and parser for custom rules, string rewriting (capped at 1.5M characters), turtle interpreter, fit to the window, per-view rasterizing into the density grid plus a path-position grid (colored along the curve in the shader); loaded before `state.js` because the family list needs the system names |
| `js/saved.js` | Saved custom IFS maps and L-system rules in `localStorage` (key `fractal-saved`), used by the Save/Delete rows in `controls.js` |
| `js/moire.js` | Lattice Moiré family: vertices of any two patterns (aperiodic tilings from `tiling.js` or periodic lattices: square, triangular, honeycomb, kagome) drawn as soft dots and overlaid; the moiré average is taken in the shader |
| `js/pano.js` | Save 360° Panorama: renders the stereographically wrapped plane in supersampled pieces into an 8192×4096 equirectangular JPEG with the GPano tag (the mapping itself is in the shader, `u_pano`) |
| `js/motif.js` | Motif pictures: template of tile outlines (tile types from the tiling generators, the hyperbolic fundamental triangle, or the fundamental triangle of the periodic mirror folds, `FOLD_TRI`), loading the filled picture, per-type cell layout for the shader |
| `js/ai.js` | AI text client (OpenAI, Gemini, OpenRouter, local Ollama); keys stored as in Simple Photo (`stitch-ai-keys`) |
| `js/ask.js` | Ask AI dialog: Suggest Fractals (catalog of the app's families sent to the AI, answers are view addresses) Explain This View, Write a Formula (checked by the formula compiler, one retry), and refinement of the current view |
| `js/dimension.js` | Readout in the formula box: local fractal dimension near the pointer (box counting or mass–radius), or the Lyapunov exponent |
| `js/orbit.js` | Orbit viewer overlay |
| `js/panels.js` | Panel layout, dragging, resizing, scroll rail, show/hide, full screen |
| `js/gestures.js` | Mouse, touch, wheel, keyboard, inertia |
| `js/urlstate.js` | View ↔ address bar (`#f=0&x=…`), Copy Link |
| `js/controls.js` | Builds family sliders from the registry and wires every control |
| `js/main.js` | Render loop, HUD, PNG export, Shot, startup |
| `help/` | The guide (`index.html`, `help.css`, `help.js` with search and two interactive figures) |

Scripts are plain `<script>` files (not ES modules) and shaders are JS strings (not `.glsl` files)
so the app still works when opened from disk (`file://`), where modules and `fetch` are blocked.

## Adding a fractal family

1. Add an entry to `SF.FAMILIES` in `js/state.js` (pick an unused number), with its `params`
   and a `uniforms(p)` function mapping them to `c`, `p`, `power`, `kifsSym`.
2. Add it to `SF.MENU`.
3. Add its `iterate()` GLSL to `ITER` in `js/shader-fractals.js`.

The controls, address links and HUD pick it up automatically.

## Bugs fixed relative to v20

- Brightness ignored under WebGPU (WebGPU and WebGL1 removed; one WebGL2 shader source).
- WebGL1 shader could never compile; switching WebGL1 ↔ WebGL2 failed.
- Kaleidoscope vanished in deep zoom (DF64 path ignored the fold).
- “Balanced” and “Full Retina” DF64 options were identical (replaced by *Resolution While Moving*).
- Whole shader recompiled on every family switch (now one cached program per family).
- No recovery from a GPU reset (context loss now handled; big exports drawn in tiles).
- IFS: 2× export came out 1×; Band Frequency slider wiped unsaved map edits; maps rounded to
  2 decimals; palettes 7–10 missing; HUD said “WebGL1”; random walk recomputed every frame;
  density readout mismatch.
- Formula HUD overlapped the top-right buttons on narrower windows.
- Custom-formula converter produced wrong complex products (e.g. `3*z*z`) and used the
  Mandelbrot derivative for every formula.
- Families shared parameter slots (Julia after Kleinian/Phoenix came out empty).
- Panel layout recomputed every frame.
- Tap-to-reset rotation badge swallowed by the HUD drag handler.
- Keyboard shortcuts stopped after touching any slider.
- Inside any pattern (tiling, kaleidoscope, Droste lens) a loaded image now follows the normal view gestures like the fractal does; the image crosshair offset is ignored there. It only applies to an image on a plain fractal, or to the Droste Spiral family (plain drag moves the image, Shift moves the spiral).
- Two-finger drag both panned and moved the crosshairs. (Now: normal gestures move the fractal, Shift or "Touch Moves the Pattern" moves the mirrors, tiling or Droste spiral.)
- Lighting direction rotated with the view; relief sign differed between families.
- Wheel zoom very slow in Firefox; zoom allowed far beyond the precision limit.
- Shot captured before full screen had finished resizing.
- iOS: text fields zoomed the page; full-screen button shown where unsupported.
