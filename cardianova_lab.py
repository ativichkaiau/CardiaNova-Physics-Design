#!/usr/bin/env python3
"""CardiaNova lab: experiments built on cardianova_0d.py, mirrored in the website (docs/assets/lab.js).

  observer()    idea 9   estimate LAP - RAP from the axial bearing force, with noise and a calibration error
  fit_twin()    idea 16  recover a patient's SVR, PVR and blood volume from MAP, pump flows and axial position
  clot_run()    ideas 8 and 14  a growing left-impeller deposit, and when power and vibration alerts fire

Every number here inherits the PLACEHOLDERS of cardianova_0d.py, plus the monitoring placeholders in
Device (power, vibration, deposit effects). The pseudo-noise is a fixed sum of sines so that Python and
JavaScript give identical results.

Run:  python cardianova_lab.py           prints the lab results
      python cardianova_lab.py --json    the same as JSON, for tools/check_js_model.mjs --compare
"""
from __future__ import annotations

import json
import math
import sys
from dataclasses import replace

import numpy as np

from cardianova_0d import LPM, SCENARIOS, T0, Balance, Scenario, build, metrics

TWO_PI = 2 * math.pi


# ------------------------------------------------------------------------------------- observer (idea 9)

def observer(r, dP0, gain_err=0.10, noise_mmhg=1.5, recal_t=None, tau_s=5.0):
    """Bearing-force estimate of LAP - RAP from a simulated run r (shared-rotor strategy).

    The axial bearing current measures the net hydraulic force, which is proportional to
    (LAP - RAP - dP0) even when the rotor sits at its travel limit. gain_err is a calibration error
    (viscosity, haematocrit), noise is breathing-like, and a first-order filter smooths the estimate.
    From recal_t on, the twin has recalibrated the gain.
    """
    t = np.asarray(r["t"])
    true = np.asarray(r["LAP"]) - np.asarray(r["RAP"])
    est = np.empty_like(true)
    y = 0.0
    for i, ti in enumerate(t):
        g = 0.0 if (recal_t is not None and ti >= recal_t) else gain_err
        noise = noise_mmhg * (0.7 * math.sin(TWO_PI * 0.25 * ti) + 0.3 * math.sin(TWO_PI * 1.1 * ti + 1.0))
        meas = (1.0 + g) * (true[i] - dP0) + noise
        if i == 0:
            y = meas
        else:
            y += (meas - y) * (1.0 - math.exp(-(ti - t[i - 1]) / tau_s))
        est[i] = dP0 + y
    err = est - true
    after = t >= T0
    return dict(t=t, true=true, est=est, err=err,
                rms=float(np.sqrt(np.mean(err[after] ** 2))), max_abs=float(np.abs(err[after]).max()),
                within2=float(np.mean(np.abs(err[after]) <= 2.0)))


# ------------------------------------------------------------------------------------ digital twin (idea 16)

def _solve3(A, b):
    """Gaussian elimination with partial pivoting, written out so the JavaScript port matches it."""
    n = len(b)
    M = [list(map(float, A[i])) + [float(b[i])] for i in range(n)]
    for c in range(n):
        p = max(range(c, n), key=lambda i: abs(M[i][c]))
        M[c], M[p] = M[p], M[c]
        for i in range(c + 1, n):
            f = M[i][c] / M[c][c]
            for j in range(c, n + 1):
                M[i][j] -= f * M[c][j]
    x = [0.0] * n
    for i in range(n - 1, -1, -1):
        x[i] = (M[i][n] - sum(M[i][j] * x[j] for j in range(i + 1, n))) / M[i][i]
    return x


def steady_measurements(model, svr, pvr, dV):
    """Steady state of the fixed-speed pumps for given SVR and PVR multipliers and a blood-volume change.
    Returns the measurements a twin can see: MAP (cuff), left and right pump flow (L/min), axial shift (mm)."""
    c = model.circ
    sc = Scenario("twin", svr_scale=lambda t: svr, pvr_scale=lambda t: pvr)
    y = list(model.y0)
    z = [y[0], y[2], y[3]]
    vtot = c.V_total + dV

    def f(zz):
        yy = list(y)
        yy[0], yy[2], yy[3] = zz
        yy[1] = vtot - zz[0] - zz[1] - zz[2]
        dy = model.evaluate(0.0, yy, sc)[0]
        return [dy[0], dy[2], dy[3]], yy

    for _ in range(60):
        f0, _yy = f(z)
        if max(abs(v) for v in f0) < 1e-9:
            break
        J = [[0.0] * 3 for _ in range(3)]
        for j in range(3):
            h = 1e-3
            zp, zm = list(z), list(z)
            zp[j] += h
            zm[j] -= h
            fp, fm = f(zp)[0], f(zm)[0]
            for i in range(3):
                J[i][j] = (fp[i] - fm[i]) / (2 * h)
        dz = _solve3(J, [-v for v in f0])
        step = max(abs(v) for v in dz)
        scale = min(1.0, 200.0 / step) if step > 0 else 1.0   # keep volume steps physical
        z = [z[i] + scale * dz[i] for i in range(3)]
    obs = model.evaluate(0.0, f(z)[1], sc)[1]
    return [obs["MAP"], obs["Q_L"], obs["Q_R"], obs["x_mm"]]


SIGMA = [2.0, 0.05, 0.05, 0.01]   # residual scales: mmHg, L/min, L/min, mm


def fit_twin(true_svr=1.3, true_pvr=1.8, true_dV=250.0, map_bias=0.0, max_iter=40):
    """Levenberg-Marquardt fit of (ln SVR, ln PVR, dV/100) starting from the population baseline."""
    model = build(Balance.AXIAL)
    meas = steady_measurements(model, true_svr, true_pvr, true_dV)
    meas[0] += map_bias

    def unpack(th):
        return math.exp(th[0]), math.exp(th[1]), 100.0 * th[2]

    def resid(th):
        m = steady_measurements(model, *unpack(th))
        return [(m[i] - meas[i]) / SIGMA[i] for i in range(4)]

    th = [0.0, 0.0, 0.0]
    r = resid(th)
    cost = sum(v * v for v in r)
    lam = 1e-2
    history = [dict(iter=0, svr=1.0, pvr=1.0, dV=0.0, cost=cost)]
    for it in range(1, max_iter + 1):
        J = [[0.0] * 3 for _ in range(4)]
        for j in range(3):
            tp = list(th)
            tp[j] += 1e-4
            rp = resid(tp)
            for i in range(4):
                J[i][j] = (rp[i] - r[i]) / 1e-4
        JtJ = [[sum(J[k][i] * J[k][j] for k in range(4)) for j in range(3)] for i in range(3)]
        Jtr = [sum(J[k][i] * r[k] for k in range(4)) for i in range(3)]
        improved = False
        for _ in range(12):
            A = [[JtJ[i][j] + (lam * JtJ[i][i] if i == j else 0.0) for j in range(3)] for i in range(3)]
            step = _solve3(A, [-v for v in Jtr])
            cand = [th[i] + step[i] for i in range(3)]
            rc = resid(cand)
            cc = sum(v * v for v in rc)
            if cc < cost:
                th, r, cost, lam, improved = cand, rc, cc, max(lam / 3, 1e-9), True
                break
            lam *= 3
        svr, pvr, dV = unpack(th)
        history.append(dict(iter=it, svr=svr, pvr=pvr, dV=dV, cost=cost))
        if not improved or max(abs(v) for v in step) < 1e-7:
            break
    svr, pvr, dV = unpack(th)
    return dict(true=dict(svr=true_svr, pvr=true_pvr, dV=true_dV), fit=dict(svr=svr, pvr=pvr, dV=dV),
                measured=meas, history=history, clipped=abs(meas[3]) >= 0.4999)


# ------------------------------------------------------------------------------ clot alerts (ideas 8, 14)

def clot_run(balance=Balance.AXIAL, growth_s=240.0, thr_power=0.08, thr_vib=0.30, hold_s=10.0, flow_alarm=4.0):
    """A left-impeller deposit grows linearly from T0 over growth_s (days compressed into minutes).
    Power and vibration alerts fire when the signal stays above baseline*(1 + threshold) for hold_s.
    The low-flow time (systemic flow below flow_alarm L/min) stands in for when the patient feels it."""
    model = build(balance)
    t_end = T0 + growth_s + 60.0
    sc = Scenario("clot", t_end=t_end, deposit=lambda t: min(1.0, max(0.0, (t - T0) / growth_s)))
    r = model.simulate(sc, dt=0.25)
    t = r["t"]
    power = r["power_W"] * (1 + 0.010 * np.sin(TWO_PI * 0.05 * t) + 0.006 * np.sin(TWO_PI * 0.31 * t + 2.0))
    vib = r["vib_um"] * (1 + 0.05 * np.sin(TWO_PI * 0.13 * t + 1.0))
    before = t < T0

    def first_alert(sig, thr):
        base = float(sig[before].mean())
        level = base * (1 + thr)
        run_start = None
        for ti, v in zip(t, sig):
            if v > level:
                run_start = ti if run_start is None else run_start
                if ti - run_start >= hold_s:
                    return float(ti), base, level
            else:
                run_start = None
        return None, base, level

    t_power, p_base, p_level = first_alert(power, thr_power)
    t_vib, v_base, v_level = first_alert(vib, thr_vib)
    low = np.where((t >= T0) & (r["CO"] < flow_alarm))[0]
    t_low = float(t[low[0]]) if len(low) else None
    return dict(t=t, power=power, vib=vib, CO=r["CO"], Q_L=r["Q_L"], rpm_L=r["rpm_L"],
                t_power=t_power, t_vib=t_vib, t_low=t_low,
                power_base=p_base, power_level=p_level, vib_base=v_base, vib_level=v_level)


# --------------------------------------------------------------------------------------------------- main

def results():
    out = {}
    pi = build(Balance.PI)
    out["pi"] = {sc.name: {k: round(float(v), 2) for k, v in metrics(pi.simulate(sc), pi.circ).items()}
                 for sc in SCENARIOS}
    ax = build(Balance.AXIAL)
    run = ax.simulate(SCENARIOS[1], dt=0.1)   # SVR x1.6
    ob = observer(run, ax.dev.dP_atrial0)
    ob_cal = observer(run, ax.dev.dP_atrial0, recal_t=180.0)
    out["observer"] = {"rms": round(ob["rms"], 3), "max_abs": round(ob["max_abs"], 3),
                       "rms_recal": round(ob_cal["rms"], 3), "within2_recal": round(ob_cal["within2"], 3)}
    tw = fit_twin()
    out["twin"] = {"fit": {k: round(v, 3) for k, v in tw["fit"].items()}, "iters": len(tw["history"]) - 1,
                   "measured": [round(v, 3) for v in tw["measured"]], "clipped": tw["clipped"]}
    out["clot"] = {}
    for b in (Balance.NONE, Balance.AXIAL, Balance.SPEED, Balance.PI):
        c = clot_run(b)
        out["clot"][b.name] = {k: (None if c[k] is None else round(c[k], 2)) for k in ("t_power", "t_vib", "t_low")}
    return out


if __name__ == "__main__":
    res = results()
    if "--json" in sys.argv:
        print(json.dumps(res, indent=1))
    else:
        print("PI with suction guard (idea 10)")
        for name, m in res["pi"].items():
            print(f"  {name:42s} LAP {m['LAP_min']:5.1f}-{m['LAP_max']:5.1f}, ends {m['LAP_end']:5.1f}; "
                  f"RAP min {m['RAP_min']:4.1f}; suction {m['suction_s']:5.1f} s")
        o = res["observer"]
        print(f"\nObserver, SVR x1.6, 10% gain error: RMS {o['rms']:.2f} mmHg, max {o['max_abs']:.2f}; "
              f"recalibrated at 180 s: RMS {o['rms_recal']:.2f}, {100 * o['within2_recal']:.0f}% within 2 mmHg")
        tw = res["twin"]
        print(f"\nTwin fit (true SVR x1.3, PVR x1.8, +250 mL): SVR x{tw['fit']['svr']:.3f}, "
              f"PVR x{tw['fit']['pvr']:.3f}, {tw['fit']['dV']:+.1f} mL after {tw['iters']} iterations")
        print("\nClot alerts (deposit from 60 s, full at 300 s): power / vibration / flow below 4 L/min")
        for name, c in res["clot"].items():
            print(f"  {name:6s} {c['t_power']} / {c['t_vib']} / {c['t_low']}")
