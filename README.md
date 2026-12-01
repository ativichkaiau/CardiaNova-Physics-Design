# CardiaNova Physics Design

Physics models for CardiaNova, a rotary total artificial heart built from two centrifugal pumps.

| File | What it does |
|---|---|
| `cardianova_0d.py` | 0D closed-loop model: pump curves from the Euler equation, a four-compartment circulation, and left–right balance with fixed speed, a shared rotor with axial self-balancing, or independent rotors with LAP feedback (proportional, or PI with a suction guard). Also models motor power, rotor vibration and a growing impeller deposit. Runs the validation scenarios (low preload, high afterload, speed step, sensor failure, power loss), the Eq. 71 stability check and the steady-state balance window. Writes `figures/`. |
| `cardianova_lab.py` | Experiments on top of the 0D model: a sensorless LAP − RAP observer from the axial bearing force (idea 9), a digital twin that fits SVR, PVR and blood volume to implant measurements (idea 16), and power and vibration clot alerts (ideas 8 and 14). `--json` prints the results. |
| `tah_model_compare.py` | Steady-state comparison of a one-chamber (parallel, mixing) and a two-chamber (series) TAH. Writes `tah_model_compare.png`. |

## Run

```bash
python3 -m pip install numpy scipy matplotlib
python3 cardianova_0d.py
python3 cardianova_lab.py
python3 tah_model_compare.py
```

Pump geometry, losses, the axial-shift gain and the suction model are placeholders, marked `PLACEHOLDER` in the code, until measured pump maps are available.

## Website

`docs/` is a static site with no build step: an overview, the 20 scored ideas, references, and a browser
simulator that runs a JavaScript port of `cardianova_0d.py` (`docs/assets/model.js`).

```bash
python3 -m http.server -d docs 8000      # preview at http://localhost:8000
node tools/check_js_model.mjs            # JS model: scenario table and Eq. 71 crossover, to compare with the Python
python3 cardianova_lab.py --json > /tmp/lab.json && node tools/check_js_model.mjs --compare /tmp/lab.json
```

The simulator has four tabs: left–right balance, the bearing observer, the digital twin and the clot alert.
The lab tabs run `docs/assets/lab.js`, a port of `cardianova_lab.py`; the second command above checks they agree.
Each tab has an "Equations behind this tab" panel (`docs/assets/sim-equations.js`) that substitutes the current
slider values into the model's equations.

### Physics behind the ideas

Every idea card has a Physics block: governing equations, a plain-English line under each, a worked example and
the parameters it used, each tagged `model`, `placeholder` (marked PLACEHOLDER in `cardianova_0d.py`), `assumed`
(not in the model) or `literature`. The worked numbers come from the model itself:

```bash
python3 tools/physics.py --check   # print the 20 worked examples
python3 tools/physics.py           # write them into docs/content/site.json (rerun after changing the model)
```

Equations render with KaTeX, vendored in `docs/assets/katex` (`npm run vendor:katex` refreshes it).

### Editing the text

All page text, the 20 ideas, their scores and the references live in `docs/content/site.json`. Open
`/edit.html` on the site (linked in every footer) to change them with a live preview. The editor keeps a
draft in your browser only; download `site.json`, replace `docs/content/site.json` on GitHub and commit,
and Vercel redeploys. Add `?preview=draft` to any page to see your draft in place.

`docs/pump3d.html` is the 3D lab: eight scenes on one Three.js engine (pump cutaway, exploded device,
native heart vs CardiaNova, device in the chest, blood flow, full system with driveline and belt, report ideas
in 3D, and the surgical sequence), with a guided tour and PNG export. Its script is bundled from
`site-src/lab3d/`; after editing it, run `npm install && npm run build:3d` and commit
`docs/assets/lab3d.bundle.js`.

The anatomy is BodyParts3D 4.0 (© The Database Center for Life Science, CC BY 4.0), taken from the
browser-ready copy in [ashemag/human-atlas](https://github.com/ashemag/human-atlas).
`tools/build_anatomy.py` selects the chest and trunk structures, merges small branches, simplifies and quantises
them into `docs/assets/anatomy/light.*` (about 3 MB, loaded by default) and `detail.*` (about 3 MB, loaded
by the High detail button). BodyParts3D has no lung tissue, so the script generates lung shapes that fill the
real rib cage above the real diaphragm; they are marked as generated wherever they appear.

```bash
git clone --depth 1 https://github.com/ashemag/human-atlas /tmp/human-atlas
pip install numpy scipy scikit-image trimesh fast-simplification
python3 tools/build_anatomy.py /tmp/human-atlas/public/models
```

Hosting: Vercel serves `docs/` as configured in `vercel.json`. GitHub Pages can also serve it from `/docs` on `main`.
