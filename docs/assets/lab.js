// CardiaNova lab experiments, ported line for line from cardianova_lab.py.
//   observer()   idea 9    LAP - RAP from the axial bearing force
//   fitTwin()    idea 16   recover SVR, PVR and blood volume from pump measurements
//   clotRun()    ideas 8, 14  growing deposit, power and vibration alerts
import { Balance, T0, build, evaluate, scenario, simulate } from './model.js';

const TWO_PI = 2 * Math.PI;

// ------------------------------------------------------------------------------ observer (idea 9)
export function observer(r, dP0, { gainErr = 0.10, noiseMmhg = 1.5, recalT = null, tauS = 5.0 } = {}) {
  const t = r.t;
  const trueDp = r.LAP.map((v, i) => v - r.RAP[i]);
  const est = new Array(t.length);
  let y = 0.0;
  for (let i = 0; i < t.length; i++) {
    const ti = t[i];
    const g = recalT != null && ti >= recalT ? 0.0 : gainErr;
    const noise = noiseMmhg * (0.7 * Math.sin(TWO_PI * 0.25 * ti) + 0.3 * Math.sin(TWO_PI * 1.1 * ti + 1.0));
    const meas = (1.0 + g) * (trueDp[i] - dP0) + noise;
    if (i === 0) y = meas;
    else y += (meas - y) * (1.0 - Math.exp(-(ti - t[i - 1]) / tauS));
    est[i] = dP0 + y;
  }
  const err = est.map((v, i) => v - trueDp[i]);
  const after = err.filter((_, i) => t[i] >= T0);
  return {
    t, true: trueDp, est, err,
    rms: Math.sqrt(after.reduce((s, v) => s + v * v, 0) / after.length),
    max_abs: Math.max(...after.map(Math.abs)),
    within2: after.filter((v) => Math.abs(v) <= 2.0).length / after.length,
  };
}

// ---------------------------------------------------------------------------- digital twin (idea 16)
function solve(A, b) {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let i = c + 1; i < n; i++) if (Math.abs(M[i][c]) > Math.abs(M[p][c])) p = i;
    [M[c], M[p]] = [M[p], M[c]];
    for (let i = c + 1; i < n; i++) {
      const f = M[i][c] / M[c][c];
      for (let j = c; j <= n; j++) M[i][j] -= f * M[c][j];
    }
  }
  const x = new Array(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let s = M[i][n];
    for (let j = i + 1; j < n; j++) s -= M[i][j] * x[j];
    x[i] = s / M[i][i];
  }
  return x;
}

export function steadyMeasurements(model, svr, pvr, dV) {
  const c = model.circ;
  const sc = scenario({ name: 'twin', svr_scale: () => svr, pvr_scale: () => pvr });
  const y = model.y0.slice();
  let z = [y[0], y[2], y[3]];
  const vtot = c.V_total + dV;
  const f = (zz) => {
    const yy = y.slice();
    [yy[0], yy[2], yy[3]] = zz;
    yy[1] = vtot - zz[0] - zz[1] - zz[2];
    const dy = evaluate(model, 0.0, yy, sc).dy;
    return [[dy[0], dy[2], dy[3]], yy];
  };
  for (let it = 0; it < 60; it++) {
    const f0 = f(z)[0];
    if (Math.max(...f0.map(Math.abs)) < 1e-9) break;
    const J = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
    for (let j = 0; j < 3; j++) {
      const h = 1e-3, zp = z.slice(), zm = z.slice();
      zp[j] += h; zm[j] -= h;
      const fp = f(zp)[0], fm = f(zm)[0];
      for (let i = 0; i < 3; i++) J[i][j] = (fp[i] - fm[i]) / (2 * h);
    }
    const dz = solve(J, f0.map((v) => -v));
    const step = Math.max(...dz.map(Math.abs));
    const scale = step > 0 ? Math.min(1.0, 200.0 / step) : 1.0;
    z = z.map((v, i) => v + scale * dz[i]);
  }
  const obs = evaluate(model, 0.0, f(z)[1], sc).obs;
  return [obs.MAP, obs.Q_L, obs.Q_R, obs.x_mm];
}

export const SIGMA = [2.0, 0.05, 0.05, 0.01];

export function fitTwin({ trueSvr = 1.3, truePvr = 1.8, trueDV = 250.0, mapBias = 0.0, maxIter = 40 } = {}) {
  const model = build(Balance.AXIAL);
  const meas = steadyMeasurements(model, trueSvr, truePvr, trueDV);
  meas[0] += mapBias;
  const unpack = (th) => [Math.exp(th[0]), Math.exp(th[1]), 100.0 * th[2]];
  const resid = (th) => {
    const m = steadyMeasurements(model, ...unpack(th));
    return m.map((v, i) => (v - meas[i]) / SIGMA[i]);
  };
  const sq = (r) => r.reduce((s, v) => s + v * v, 0);
  let th = [0.0, 0.0, 0.0];
  let r = resid(th);
  let cost = sq(r);
  let lam = 1e-2;
  const history = [{ iter: 0, svr: 1.0, pvr: 1.0, dV: 0.0, cost }];
  for (let it = 1; it <= maxIter; it++) {
    const J = [0, 1, 2, 3].map(() => [0, 0, 0]);
    for (let j = 0; j < 3; j++) {
      const tp = th.slice();
      tp[j] += 1e-4;
      const rp = resid(tp);
      for (let i = 0; i < 4; i++) J[i][j] = (rp[i] - r[i]) / 1e-4;
    }
    const JtJ = [0, 1, 2].map((i) => [0, 1, 2].map((j) => J.reduce((s, row) => s + row[i] * row[j], 0)));
    const Jtr = [0, 1, 2].map((i) => J.reduce((s, row, k) => s + row[i] * r[k], 0));
    let improved = false, step = [0, 0, 0];
    for (let k = 0; k < 12; k++) {
      const A = JtJ.map((row, i) => row.map((v, j) => v + (i === j ? lam * JtJ[i][i] : 0)));
      step = solve(A, Jtr.map((v) => -v));
      const cand = th.map((v, i) => v + step[i]);
      const rc = resid(cand);
      const cc = sq(rc);
      if (cc < cost) { th = cand; r = rc; cost = cc; lam = Math.max(lam / 3, 1e-9); improved = true; break; }
      lam *= 3;
    }
    const [svr, pvr, dV] = unpack(th);
    history.push({ iter: it, svr, pvr, dV, cost });
    if (!improved || Math.max(...step.map(Math.abs)) < 1e-7) break;
  }
  const [svr, pvr, dV] = unpack(th);
  return {
    true: { svr: trueSvr, pvr: truePvr, dV: trueDV }, fit: { svr, pvr, dV },
    measured: meas, history, clipped: Math.abs(meas[3]) >= 0.4999,
  };
}

// --------------------------------------------------------------------------- clot alerts (ideas 8, 14)
export function clotRun(balance = Balance.AXIAL,
  { growthS = 240.0, thrPower = 0.08, thrVib = 0.30, holdS = 10.0, flowAlarm = 4.0 } = {}) {
  const model = build(balance);
  const tEnd = T0 + growthS + 60.0;
  const sc = scenario({ name: 'clot', t_end: tEnd, deposit: (t) => Math.min(1.0, Math.max(0.0, (t - T0) / growthS)) });
  const r = simulate(model, sc, { sampleDt: 0.25 });
  const t = r.t;
  const power = r.power_W.map((v, i) => v * (1 + 0.010 * Math.sin(TWO_PI * 0.05 * t[i]) + 0.006 * Math.sin(TWO_PI * 0.31 * t[i] + 2.0)));
  const vib = r.vib_um.map((v, i) => v * (1 + 0.05 * Math.sin(TWO_PI * 0.13 * t[i] + 1.0)));
  const firstAlert = (sig, thr) => {
    const pre = sig.filter((_, i) => t[i] < T0);
    const base = pre.reduce((s, v) => s + v, 0) / pre.length;
    const level = base * (1 + thr);
    let runStart = null;
    for (let i = 0; i < t.length; i++) {
      if (sig[i] > level) {
        if (runStart == null) runStart = t[i];
        if (t[i] - runStart >= holdS) return [t[i], base, level];
      } else runStart = null;
    }
    return [null, base, level];
  };
  const [tPower, pBase, pLevel] = firstAlert(power, thrPower);
  const [tVib, vBase, vLevel] = firstAlert(vib, thrVib);
  const low = t.findIndex((ti, i) => ti >= T0 && r.CO[i] < flowAlarm);
  return {
    t, power, vib, CO: r.CO, Q_L: r.Q_L, rpm_L: r.rpm_L,
    t_power: tPower, t_vib: tVib, t_low: low >= 0 ? t[low] : null,
    power_base: pBase, power_level: pLevel, vib_base: vBase, vib_level: vLevel,
  };
}
