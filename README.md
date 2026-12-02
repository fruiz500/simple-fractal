# Simple Fractal

A fractal explorer that runs in the browser, on computers, tablets and phones, using the graphics chip (WebGL2). You drag
to move, pinch or scroll to zoom, and the picture is redrawn live. It is one of the "simple" apps: few controls, everything
local, nothing to install or sign up for. It can also be installed as an app on Android and works offline.

## What it shows

- **Escape-time and convergent fractals:** Mandelbrot, Julia, Burning Ship, Tricorn, Celtic, Multibrot, Phoenix, Newton, Nova,
  Magnet, and your own formula (type one, such as `z^2 + sin(z) + c`; the derivative is worked out for you).
- **Patterns and transformations:** Droste spirals and feedback nesting (copies that turn left or right, mirror or slide aside, like a camera pointed at its own screen, as in Fraksl, with Fraksl-style gestures and whole-picture mirrors; one or up to eight copies from a box of affine maps, with endless zoom), kaleidoscopic IFS, Apollonian gaskets, Kleinian limit sets, and the
  kaleidoscope pattern.
- **Chaos and attractors:** affine IFS (ferns, dragons, trees, with maps you can edit), logistic bifurcation diagram, Hénon,
  Clifford and de Jong attractors, Lyapunov fractal.
- **Moiré and quasicrystals:** the vertices of any two patterns laid over each other (Penrose, Ammann–Beenker, hat,
  square, triangular, honeycomb, kagome lattices), and quasicrystal waves.
- **Turtle graphics:** L-systems such as the Koch snowflake, dragon, Hilbert curve and plants, with rules you can edit.
- **Add-ons for any fractal:** wrap it in a mirror kaleidoscope, an aperiodic tiling (Penrose, spectre, hat and others), a
  hyperbolic tiling in the Poincaré disk, or a Droste / feedback pattern; or load a photo to see it through the fractal. Tilings can be
  filled with a picture you make with an AI image tool (Escher-style motifs).
- **Output:** a clean full-screen PNG (up to the device's limit), or an 8192×4096 equirectangular **360° panorama** that opens
  in panorama viewers.
- **Optional AI help** (your own key, or a local Ollama): suggests fractals from a description, explains the current view,
  writes a formula from words, and refines what is on screen. Without a key everything else works the same.

The built-in **Help** (button in the app, also `help/index.html`) is a calculus-level guide to the mathematics behind every
family, with "Try this" links that open the app at a chosen view.

## How to use it

- **Move:** drag to pan; scroll, pinch, or double-tap to zoom; hold the right mouse button and drag to rotate and zoom, or twist
  two fingers on a touch screen. When a pattern is on (mirrors, a tiling, or a Droste / feedback nest), these move the whole
  pattern, and the same moves with Shift held (or with *Touch Moves the Picture Inside* ticked) move the picture inside it.
- **Choose a fractal:** the controls panel (right) has a family menu, presets, a palette, and a few sliders for that family. Drag
  the panel by its title bar, or hide everything with the ☰ button. The box at the top shows the rule and, for many families,
  an estimate of the fractal dimension under the pointer.
- **Share a view:** the address bar always holds the exact view, so copying the link shares it (edited IFS maps and L-system
  rules travel in the link too). Your own saved IFS maps and rules are kept in this browser.
- **Go deep:** zoom is limited by number precision; the app switches to double-float arithmetic when you go deep (see the
  Precision section of the Help).
- **Save:** *Shot* saves the picture; *360° Panorama* saves the panorama.

## Run, install and license

- **Run it:** open `index.html` from disk, or put the folder on any web server. There is no build step and no downloads from
  other sites.
- **Install on Android (or desktop):** serve the folder over https, for example with GitHub Pages (upload the contents to the repository
  root, then Settings → Pages → deploy from the `main` branch, `/ (root)`). Chrome then offers *Install app*. The app works offline;
  when online it briefly asks the server for a newer version and otherwise uses its stored copy.
- **Releasing an update:** raise `VERSION` in `sw.js` (for example `simple-fractal-v28`) whenever any file changes, so installed
  copies drop their old cache; if you add or remove a file, update its `FILES` list too.
- **Source:** <https://github.com/fruiz500/simple-fractal>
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
| `js/shader-common.js` | GLSL shared by all programs: complex math, DF64, palettes, Droste map and feedback nesting, kaleidoscope folds, the hyperbolic (Poincaré disk, {p,q}) fold, lighting |
| `js/shader-fractals.js` | One GLSL iteration routine per family + shading + `main()`; assembles each family's program |
| `js/renderer.js` | WebGL2 setup, per-family program cache, uniforms, textures, tiled drawing, GPU-reset recovery |
| `js/nest.js` | Droste & Feedback: the list of copies (sliders or the Copies box), the data sent to the shader, and renormalizing the view so zoom into a nested picture never ends |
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
