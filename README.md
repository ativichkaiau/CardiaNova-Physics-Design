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
