# CardiaNova Physics Design

Physics models for CardiaNova, a rotary total artificial heart built from two centrifugal pumps.

| File | What it does |
|---|---|
| `cardianova_0d.py` | 0D closed-loop model: pump curves from the Euler equation, a four-compartment circulation, and left–right balance with fixed speed, a shared rotor with axial self-balancing, or independent rotors with LAP feedback. Runs the validation scenarios (low preload, high afterload, speed step, sensor failure, power loss), the Eq. 71 stability check and the steady-state balance window. Writes `figures/`. |
| `tah_model_compare.py` | Steady-state comparison of a one-chamber (parallel, mixing) and a two-chamber (series) TAH. Writes `tah_model_compare.png`. |

## Run

```bash
python3 -m pip install numpy scipy matplotlib
python3 cardianova_0d.py
python3 tah_model_compare.py
```

Pump geometry, losses, the axial-shift gain and the suction model are placeholders, marked `PLACEHOLDER` in the code, until measured pump maps are available.

## Website

`docs/` is a static site with no build step: an overview, the 20 scored ideas, references, and a browser
simulator that runs a JavaScript port of `cardianova_0d.py` (`docs/assets/model.js`).

```bash
python3 -m http.server -d docs 8000      # preview at http://localhost:8000
node tools/check_js_model.mjs            # JS model: scenario table and Eq. 71 crossover, to compare with the Python
```

`docs/pump3d.html` is a 3D cutaway of the rotor driven by the same model. Its script is bundled from
`site-src/pump3d.js` with Three.js; after editing it, run `npm install && npm run build:3d` and commit
`docs/assets/pump3d.bundle.js`.

Hosting: Vercel serves `docs/` as configured in `vercel.json`. GitHub Pages can also serve it from `/docs` on `main`.
