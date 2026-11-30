// CardiaNova 0D model, ported line for line from cardianova_0d.py.
// Units as in the Python: pressure mmHg, volume mL, flow mL/s, time s, speed rpm.
// Values marked PLACEHOLDER in the Python are placeholders here too.

export const RHO = 1060.0;
export const PA_PER_MMHG = 133.322;
export const LPM = 1000.0 / 60.0;          // mL/s in 1 L/min
export const WU = 60.0 / 1000.0;           // mmHg*s/mL in 1 Wood unit
export const RAD_S_PER_RPM = (2.0 * Math.PI) / 60.0;
export const W_PER_MMHG_ML_S = PA_PER_MMHG * 1e-6;
export const LAP_CONGESTION = 20.0;
export const RAP_CONGESTION = 15.0;
export const T0 = 60.0;

export const Balance = Object.freeze({
  NONE: 'none',
  AXIAL: 'axial',
  SPEED: 'speed',
  SPEED_AS_PRINTED: 'printed',
  PI: 'pi',
});

export const BALANCE_LABEL = {
  none: 'Fixed speed',
  axial: 'Shared rotor + axial shift',
  speed: 'LAP feedback (corrected Eq. 71)',
  printed: 'Eq. 71 as printed',
  pi: 'PI + suction guard (idea 10)',
};

export function impeller(overrides = {}) {
  const p = {
    r2_mm: 20.0, b2_mm: 2.0, beta2_deg: 30.0, slip: 0.85, eta_hyd: 0.70,
    k_loss_lpm2: 0.68, reverse_loss_factor: 4.0, ...overrides,
  };
  p.a = (p.eta_hyd * RHO * p.slip * (p.r2_mm / 1e3) ** 2) / PA_PER_MMHG;
  const cot = 1.0 / Math.tan((p.beta2_deg * Math.PI) / 180);
  p.b = ((p.eta_hyd * RHO * cot) / (2 * Math.PI * (p.b2_mm / 1e3))) * 1e-6 / PA_PER_MMHG;
  p.k = p.k_loss_lpm2 / LPM ** 2;
  return p;
}

// Flow (mL/s) at which the head equals dpSystem + rSeries*Q; negative means backflow.
export function pumpFlow(imp, dpSystem, rpm, rSeries, aScale = 1.0) {
  const w = rpm * RAD_S_PER_RPM;
  const h0 = aScale * imp.a * w * w - dpSystem;
  const lin = imp.b * w + rSeries;
  const k = h0 >= 0 ? imp.k : imp.k * imp.reverse_loss_factor;
  const mag = (2 * Math.abs(h0)) / (lin + Math.sqrt(lin * lin + 4 * k * Math.abs(h0)));
  return h0 >= 0 ? mag : -mag;
}

export function circulation(overrides = {}) {
  return {
    R_sys_wu: 18.0, R_pul_wu: 2.0, R_bronch_wu: 870.0,
    C_sa: 1.5, C_sv: 90.0, C_pa: 4.0, C_pv: 25.0,
    V0_sa: 600.0, V0_sv: 3175.0, V0_pa: 60.0, V0_pv: 300.0, V_total: 5000.0,
    R_cannula: 0.02, P_suction: 1.0, suction_slope: 3.5, ...overrides,
  };
}

const suctionR = (c, p) => c.suction_slope * Math.max(0.0, c.P_suction - p);

// Trim the design point (CO, LAP) with both impellers at one speed; see build() in the Python.
export function build(balance, opts = {}) {
  const circ = circulation(opts.circ);
  const left = impeller(opts.left);
  const co = opts.co_lpm ?? 5.0;
  const lap = opts.lap ?? 8.0;
  const kx = opts.kx_lpm_per_mm ?? 0.8;
  const q = co * LPM;
  const rSys = circ.R_sys_wu * WU, rPul = circ.R_pul_wu * WU, rBr = circ.R_bronch_wu * WU;
  const stressed = circ.V_total - (circ.V0_sa + circ.V0_sv + circ.V0_pa + circ.V0_pv);
  const pap = lap + q * rPul;
  const rap = (stressed - circ.C_sa * q * rSys - circ.C_pa * pap - circ.C_pv * lap) / (circ.C_sa + circ.C_sv);
  const map = rap + q * rSys;
  const qLeft = q + (map - lap) / rBr;

  const need = map - lap + circ.R_cannula * qLeft + left.k * qLeft ** 2;
  const w = (left.b * qLeft + Math.sqrt((left.b * qLeft) ** 2 + 4 * left.a * need)) / (2 * left.a);
  const aRight = (pap - rap + circ.R_cannula * q + left.b * w * q + left.k * q ** 2) / w ** 2;
  const right = impeller({
    ...opts.left,
    r2_mm: 1e3 * Math.sqrt((aRight * PA_PER_MMHG) / (left.eta_hyd * RHO * left.slip)),
  });
  const slopeRight = right.b * w + 2 * right.k * q + circ.R_cannula;
  const kappa = (kx * LPM * slopeRight) / (right.a * w ** 2);

  const dev = {
    left, right, rpm0: w / RAD_S_PER_RPM, balance,
    tau_speed_s: 2.0, G_x_mm_per_mmhg: 0.10, x_max_mm: 0.5,
    kappa_per_mm: kappa, dP_atrial0: lap - rap,
    K_bal_rpm_per_mmhg: 40.0, lap_target: lap, printed_target: rap,
    rpm_min: 1200.0, rpm_max: 3600.0,
    Ki_rpm_per_mmhg_s: 4.0, P_guard: 3.0, K_guard_rpm_per_mmhg: 150.0,
    eta_total: 0.30, P_fixed_w: 2.0, deposit_head_loss: 0.35, deposit_power_w: 3.0,
    vib0_um: 2.0, deposit_vib_um: 6.0, ...opts.device,
  };
  const y0 = [
    circ.V0_sa + circ.C_sa * map, circ.V0_sv + circ.C_sv * rap, circ.V0_pa + circ.C_pa * pap,
    circ.V0_pv + circ.C_pv * lap, dev.rpm0, dev.rpm0, 0.0,
  ];
  return { circ, dev, y0 };
}

const one = () => 1.0, zero = () => 0.0, on = () => true;

// A scenario is a set of functions of time; anything left out keeps its baseline value.
export function scenario(s) {
  return {
    name: 'baseline', t_end: 360.0, svr_scale: one, pvr_scale: one, bleed_ml_s: zero,
    speed_scale: one, powered: on, lap_sensor_offset: zero, deposit: zero, dV_ml: 0.0, ...s,
  };
}

export const step = (t0, before, after) => (t) => (t >= t0 ? after : before);

export const SCENARIOS = [
  scenario({ id: 'bleed', name: 'Low preload: 500 mL bleed over 60 s',
    bleed_ml_s: (t) => (t >= T0 && t < T0 + 60 ? 500.0 / 60.0 : 0.0) }),
  scenario({ id: 'svr', name: 'High systemic afterload: SVR ×1.6', svr_scale: step(T0, 1.0, 1.6) }),
  scenario({ id: 'pvr', name: 'High pulmonary afterload: PVR ×3', pvr_scale: step(T0, 1.0, 3.0) }),
  scenario({ id: 'speed', name: 'Speed transition: +10% speed', speed_scale: step(T0, 1.0, 1.1) }),
  scenario({ id: 'sensor', name: 'Sensor failure: LAP sensor reads +8 mmHg', lap_sensor_offset: step(T0, 0.0, 8.0) }),
  scenario({ id: 'power', name: 'Power loss: 20 s outage', powered: (t) => !(t >= T0 && t < T0 + 20) }),
];

export function evaluate(model, t, y, sc) {
  const c = model.circ, d = model.dev;
  const [V_sa, V_sv, V_pa, V_pv, rpmL, rpmR, integ] = y;
  const P_sa = (V_sa - c.V0_sa) / c.C_sa;
  const P_sv = (V_sv - c.V0_sv) / c.C_sv;   // RAP
  const P_pa = (V_pa - c.V0_pa) / c.C_pa;
  const P_pv = (V_pv - c.V0_pv) / c.C_pv;   // LAP
  const Q_sys = (P_sa - P_sv) / (c.R_sys_wu * WU * sc.svr_scale(t));
  const Q_pul = (P_pa - P_pv) / (c.R_pul_wu * WU * sc.pvr_scale(t));
  const Q_br = (P_sa - P_pv) / (c.R_bronch_wu * WU);

  let x = 0.0;
  if (d.balance === Balance.AXIAL) {
    x = Math.min(d.x_max_mm, Math.max(-d.x_max_mm, d.G_x_mm_per_mmhg * (P_pv - P_sv - d.dP_atrial0)));
  }
  const dep = sc.deposit(t);
  const Q_L = pumpFlow(d.left, P_sa - P_pv, rpmL, c.R_cannula + suctionR(c, P_pv), 1.0 - d.deposit_head_loss * dep);
  const Q_R = pumpFlow(d.right, P_pa - P_sv, rpmR, c.R_cannula + suctionR(c, P_sv), 1.0 - d.kappa_per_mm * x);

  let cmdL, cmdR, dInteg = 0.0;
  if (sc.powered(t)) {
    cmdL = cmdR = d.rpm0 * sc.speed_scale(t);
    if (d.balance === Balance.SPEED) {
      cmdL += d.K_bal_rpm_per_mmhg * (P_pv + sc.lap_sensor_offset(t) - d.lap_target);
    } else if (d.balance === Balance.SPEED_AS_PRINTED) {
      cmdL += d.K_bal_rpm_per_mmhg * (P_sv - d.printed_target);
    } else if (d.balance === Balance.PI) {
      const err = P_pv + sc.lap_sensor_offset(t) - d.lap_target;
      cmdL += d.K_bal_rpm_per_mmhg * err + d.Ki_rpm_per_mmhg_s * integ
        - d.K_guard_rpm_per_mmhg * Math.max(0.0, d.P_guard - P_pv);
      const saturated = (cmdL > d.rpm_max && err > 0) || (cmdL < d.rpm_min && err < 0);
      dInteg = saturated || P_pv < d.P_guard ? 0.0 : err;
    }
    cmdL = Math.min(d.rpm_max, Math.max(d.rpm_min, cmdL));
  } else {
    cmdL = cmdR = 0.0;
  }

  const dy = [
    Q_L - Q_sys - Q_br,
    Q_sys - Q_R - sc.bleed_ml_s(t),
    Q_R - Q_pul,
    Q_pul + Q_br - Q_L,
    (cmdL - rpmL) / d.tau_speed_s,
    (cmdR - rpmR) / d.tau_speed_s,
    dInteg,
  ];
  let power = 0.0, vib = 0.0;
  if (sc.powered(t)) {
    const hyd = Math.max(0.0, (P_sa - P_pv) * Q_L) + Math.max(0.0, (P_pa - P_sv) * Q_R);
    const speed2 = ((rpmL / d.rpm0) ** 2 + (rpmR / d.rpm0) ** 2) / 2;
    power = (hyd * W_PER_MMHG_ML_S) / d.eta_total + d.P_fixed_w * speed2 + d.deposit_power_w * dep;
    vib = (d.vib0_um + d.deposit_vib_um * dep) * (rpmL / d.rpm0) ** 2;
  }
  const obs = {
    MAP: P_sa, RAP: P_sv, PAP: P_pa, LAP: P_pv, CO: Q_sys / LPM,
    Q_L: Q_L / LPM, Q_R: Q_R / LPM, x_mm: x, rpm_L: rpmL, rpm_R: rpmR, power_W: power, vib_um: vib,
  };
  return { dy, obs };
}

// Fixed-step RK4. The Python uses LSODA; dt = 0.01 s matches it to well under 0.1 mmHg.
export function simulate(model, sc, { dt = 0.01, sampleDt = 0.25 } = {}) {
  let y = model.y0.slice();
  y[1] += sc.dV_ml;
  const n = Math.round(sc.t_end / dt);
  const every = Math.max(1, Math.round(sampleDt / dt));
  const out = { t: [] };
  const record = (t) => {
    const { obs } = evaluate(model, t, y, sc);
    out.t.push(t);
    for (const k in obs) (out[k] ||= []).push(obs[k]);
  };
  const f = (t, s) => evaluate(model, t, s, sc).dy;
  const add = (a, b, h) => a.map((v, i) => v + h * b[i]);
  record(0);
  for (let i = 0; i < n; i++) {
    const t = i * dt;
    const k1 = f(t, y);
    const k2 = f(t + dt / 2, add(y, k1, dt / 2));
    const k3 = f(t + dt / 2, add(y, k2, dt / 2));
    const k4 = f(t + dt, add(y, k3, dt));
    y = y.map((v, j) => v + (dt / 6) * (k1[j] + 2 * k2[j] + 2 * k3[j] + k4[j]));
    if ((i + 1) % every === 0) record((i + 1) * dt);
  }
  return out;
}

export function metrics(r, circ) {
  const dt = r.t[1] - r.t[0];
  const idx = r.t.map((t, i) => [t, i]).filter(([t]) => t >= T0).map(([, i]) => i);
  const max = (a) => Math.max(...a), min = (a) => Math.min(...a);
  const last = (a) => a[a.length - 1];
  let suction = 0;
  for (let i = 0; i < r.t.length; i++) if (r.LAP[i] < circ.P_suction || r.RAP[i] < circ.P_suction) suction++;
  return {
    LAP_max: max(r.LAP), LAP_min: min(r.LAP), RAP_max: max(r.RAP), RAP_min: min(r.RAP),
    CO_min: min(idx.map((i) => r.CO[i])), CO_end: last(r.CO),
    LAP_end: last(r.LAP), RAP_end: last(r.RAP), suction_s: dt * suction,
  };
}

// ---------------------------------------------------------------- stability (growth_rate in the Python)

function charPoly(A) {
  // Faddeev-LeVerrier: returns c with det(lambda*I - A) = sum c[k] lambda^(n-k), c[0] = 1
  const n = A.length;
  const I = A.map((r, i) => r.map((_, j) => (i === j ? 1 : 0)));
  const mul = (X, Y) => X.map((r, i) => Y[0].map((_, j) => r.reduce((s, v, k) => s + v * Y[k][j], 0)));
  const c = [1];
  let M = I.map((r) => r.slice());
  for (let k = 1; k <= n; k++) {
    const AM = mul(A, M);
    const ck = -AM.reduce((s, r, i) => s + r[i], 0) / k;
    c.push(ck);
    M = AM.map((r, i) => r.map((v, j) => v + (i === j ? ck : 0)));
  }
  return c;
}

function polyRoots(c) {
  // Durand-Kerner on a monic polynomial; complex numbers as [re, im]
  const n = c.length - 1;
  const cm = (a, b) => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]];
  const cd = (a, b) => { const d = b[0] * b[0] + b[1] * b[1]; return [(a[0] * b[0] + a[1] * b[1]) / d, (a[1] * b[0] - a[0] * b[1]) / d]; };
  const scale = 1 + Math.max(...c.slice(1).map(Math.abs));
  let z = Array.from({ length: n }, (_, i) => {
    const th = (2 * Math.PI * i) / n + 0.4;
    return [scale * Math.cos(th) * 0.5, scale * Math.sin(th) * 0.5];
  });
  const evalP = (x) => c.reduce((acc, ck) => { const m = cm(acc, x); return [m[0] + ck, m[1]]; }, [0, 0]);
  for (let it = 0; it < 500; it++) {
    let delta = 0;
    z = z.map((zi, i) => {
      let den = [1, 0];
      z.forEach((zj, j) => { if (i !== j) den = cm(den, [zi[0] - zj[0], zi[1] - zj[1]]); });
      const corr = cd(evalP(zi), den);
      delta = Math.max(delta, Math.hypot(corr[0], corr[1]));
      return [zi[0] - corr[0], zi[1] - corr[1]];
    });
    if (delta < 1e-13) break;
  }
  return z;
}

// Largest real part of the eigenvalues of the dynamics linearised at baseline (1/s); above 0 the balance runs away.
export function growthRate(model) {
  const sc = scenario({});
  const idx = model.dev.balance === Balance.PI ? [0, 2, 3, 4, 6] : [0, 2, 3, 4];
  const f = (z) => {
    const y = model.y0.slice();
    idx.forEach((k, i) => { y[k] = z[i]; });
    y[1] = model.circ.V_total - y[0] - y[2] - y[3];
    const dy = evaluate(model, 0.0, y, sc).dy;
    return idx.map((k) => dy[k]);
  };
  const z0 = idx.map((k) => model.y0[k]);
  const h = 1e-3;
  const cols = z0.map((_, j) => {
    const zp = z0.slice(), zm = z0.slice();
    zp[j] += h; zm[j] -= h;
    const fp = f(zp), fm = f(zm);
    return fp.map((v, i) => (v - fm[i]) / (2 * h));
  });
  const J = z0.map((_, i) => cols.map((col) => col[i]));
  return Math.max(...polyRoots(charPoly(J)).map((r) => r[0]));
}
