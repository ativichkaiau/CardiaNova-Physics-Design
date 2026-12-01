// "Equations behind this tab" panels for the simulator. Each function takes the numbers the tab
// has just computed and returns HTML with those numbers substituted, so the maths updates as the
// sliders move. Symbols follow cardianova_0d.py and the report (Eqs. 57-59, 60-65, 71, 235-236).
import { tex } from './physics.js';
import { LPM, RAD_S_PER_RPM, T0 } from './model.js';

const f = (v, d = 1) => (Number.isFinite(v) ? v.toFixed(d) : '–');
const sg = (v, d = 1) => (v < 0 && f(-v, d) !== f(0, d) ? `-${f(-v, d)}` : f(Math.abs(v) < 10 ** -d ? 0 : v, d));
const block = (src, plain) => `<div class="eq"><div class="eq-tex">${tex(src, true)}</div>${plain ? `<p class="eq-plain">${plain}</p>` : ''}</div>`;
const live = (src) => `<div class="eq-live eq-tex">${tex(src, true)}</div>`;
const last = (a) => a[a.length - 1];

// ------------------------------------------------------------------ balance tab
export function balanceEquations({ model, run, scenario: sc, strategy, k, growth }) {
  const d = model.dev, c = model.circ;
  const t = last(run.t);
  const MAP = last(run.MAP), LAP = last(run.LAP), RAP = last(run.RAP), PAP = last(run.PAP);
  const QL = last(run.Q_L), QR = last(run.Q_R), CO = last(run.CO);
  const rpmL = last(run.rpm_L), wL = rpmL * RAD_S_PER_RPM;
  const qL = QL * LPM;
  const head = d.left.a * wL * wL - d.left.b * wL * qL - d.left.k * qL * Math.abs(qL);
  const svr = c.R_sys_wu * sc.svr_scale(t), pvr = c.R_pul_wu * sc.pvr_scale(t);
  const parts = [];

  parts.push(block(String.raw`\Delta P=a\,\omega^{2}-b\,\omega Q-k\,Q|Q|`,
    'Pump map of each impeller (report Eqs. 57–59): head rises with speed squared and falls as flow rises. ω in rad/s, Q in mL/s.'));
  parts.push(live(String.raw`\Delta P_L=${f(d.left.a, 5)}\cdot${f(wL, 1)}^{2}-${f(d.left.b, 6)}\cdot${f(wL, 1)}\cdot${f(qL, 1)}-${f(d.left.k, 5)}\cdot${f(qL, 1)}^{2}=${f(head, 1)}\ \text{mmHg}`));

  parts.push(block(String.raw`C_i\,\dot P_i=Q_{\text{in},i}-Q_{\text{out},i},\qquad Q=\frac{\Delta P}{R}`,
    'Four compliant compartments joined by resistances (report Eqs. 60–65). Pressure in each rises when more blood enters than leaves.'));
  parts.push(live(String.raw`Q_{\text{sys}}=\frac{\text{MAP}-\text{RAP}}{R_{\text{sys}}}=\frac{${f(MAP)}-${f(RAP)}}{${f(svr, 1)}\ \text{WU}}=${f((MAP - RAP) / svr, 2)}\ \text{L/min},\qquad Q_{\text{pul}}=\frac{${f(PAP)}-${f(LAP)}}{${f(pvr, 1)}}=${f((PAP - LAP) / pvr, 2)}`));

  const K = k, w0 = d.rpm0;
  if (strategy === 'none') {
    parts.push(block(String.raw`\omega_L=\omega_R=\omega_0\,s(t)`, 'Fixed speed: no feedback, so only the pump curves rebalance the two sides.'));
    parts.push(live(String.raw`\omega_L=${f(rpmL, 0)}\ \text{rpm}`));
  } else if (strategy === 'axial') {
    const x = last(run.x_mm);
    parts.push(block(String.raw`x=\operatorname{clip}\!\big(G_x(\text{LAP}-\text{RAP}-\Delta P_0),\,\pm x_{\max}\big),\qquad a_R'=a_R(1-\kappa x)`,
      'Shared rotor (report Eqs. 235–236): an imbalance pushes the rotor axially, which narrows the right aperture.'));
    parts.push(live(String.raw`x=${f(d.G_x_mm_per_mmhg, 2)}\,(${f(LAP)}-${f(RAP)}-${f(d.dP_atrial0)})\to${sg(x, 3)}\ \text{mm},\qquad 1-\kappa x=1-${f(d.kappa_per_mm, 3)}\cdot${sg(x, 3)}=${f(1 - d.kappa_per_mm * x, 3)}`));
  } else if (strategy === 'speed') {
    parts.push(block(String.raw`\omega_{\text{cmd}}=\omega_0+K_{\text{bal}}\,(\text{LAP}-\text{LAP}^{*})`,
      'Eq. 71 corrected to feed back on left atrial pressure.'));
    parts.push(live(String.raw`\omega_{\text{cmd}}=${f(w0, 0)}+${K}\,(${f(LAP)}-${f(d.lap_target, 0)})=${f(w0 + K * (LAP - d.lap_target), 0)}\ \text{rpm}`));
  } else if (strategy === 'printed') {
    parts.push(block(String.raw`\omega_{\text{cmd}}=\omega_0+K_{\text{bal}}\,(\text{RAP}-\text{RAP}_0)`,
      'Eq. 71 as printed: it speeds the left pump when the right atrium fills, which is the wrong sign for balance.'));
    parts.push(live(String.raw`\omega_{\text{cmd}}=${f(w0, 0)}+${K}\,(${f(RAP)}-${f(d.printed_target)})=${f(w0 + K * (RAP - d.printed_target), 0)}\ \text{rpm}`));
  } else {
    parts.push(block(String.raw`\omega_{\text{cmd}}=\omega_0+K_p e+K_i\!\int e\,dt-K_g\max(0,P_g-\text{LAP}),\quad e=\text{LAP}-\text{LAP}^{*}`,
      'Idea 10: integral action removes the steady error; the guard slows the pump near suction; the integrator freezes at the limits.'));
    parts.push(live(String.raw`e=${f(LAP)}-${f(d.lap_target, 0)}=${sg(LAP - d.lap_target, 2)}\ \text{mmHg},\quad K_p=${K},\ K_i=${f(d.Ki_rpm_per_mmhg_s, 0)},\ \omega_L=${f(rpmL, 0)}\ \text{rpm}`));
  }
  parts.push(block(String.raw`\lambda_{\max}=\max\operatorname{Re}\,\operatorname{eig}\Big(\frac{\partial\mathbf f}{\partial\mathbf y}\Big|_{\mathbf y_0}\Big)`,
    'Linearise the whole circulation at the design point: below zero every disturbance dies away.'));
  parts.push(live(String.raw`\lambda_{\max}=${sg(growth, 3)}\ \text{s}^{-1}\;\Rightarrow\;${growth < 0 ? String.raw`\text{stable, }\tau=${f(-1 / growth, 1)}\ \text{s}` : String.raw`\text{unstable}`}`));
  parts.push(`<p class="eq-plain">Values at t = ${f(t, 0)} s, the end of the run. Total flow ${f(CO, 2)} L/min.</p>`);
  return parts.join('');
}

// ------------------------------------------------------------------ observer tab (idea 9)
export function observerEquations({ ob, dP0, gainErr, noise, tauS = 5 }) {
  const dpEnd = last(ob.true);
  const bias = gainErr * (dpEnd - dP0);
  return [
    block(String.raw`m(t)=(1+g)\,\big(\Delta P(t)-\Delta P_0\big)+n(t),\qquad \tau\,\dot y=m-y,\qquad \widehat{\Delta P}=\Delta P_0+y`,
      'The bearing current reads the pressure difference with a gain error g and breathing noise n; a first-order filter smooths it.'),
    live(String.raw`g=${sg(gainErr, 2)},\quad |n|\le${f(noise, 1)}\ \text{mmHg},\quad \tau=${f(tauS, 0)}\ \text{s},\quad \Delta P_0=${f(dP0, 2)}\ \text{mmHg}`),
    block(String.raw`\text{steady error}\approx g\,(\Delta P-\Delta P_0)`, 'A calibration error only matters in proportion to how far the imbalance moves from baseline, which is why the twin recalibrates g.'),
    live(String.raw`${sg(gainErr, 2)}\times(${f(dpEnd, 2)}-${f(dP0, 2)})=${sg(bias, 2)}\ \text{mmHg},\qquad \text{RMS}=${f(ob.rms, 2)}\ \text{mmHg}`),
  ].join('');
}

// ------------------------------------------------------------------ twin tab (idea 16)
export function twinEquations({ res, sigma }) {
  const [map, ql, qr, x] = res.measured;
  const h = last(res.history);
  return [
    block(String.raw`J(\boldsymbol\theta)=\sum_{i=1}^{4}\Big(\frac{y_i-h_i(\boldsymbol\theta)}{\sigma_i}\Big)^{2},\qquad \boldsymbol\theta=(\ln\text{SVR},\ \ln\text{PVR},\ \Delta V/100)`,
      'The twin finds the patient whose steady state best explains the four implant measurements, each weighted by its noise.'),
    live(String.raw`\mathbf y=(\text{MAP},Q_L,Q_R,x)=(${f(map, 1)},\ ${f(ql, 2)},\ ${f(qr, 2)},\ ${f(x, 3)}),\quad \boldsymbol\sigma=(${sigma.join(',\\ ')})`),
    block(String.raw`\big(J^{\mathsf T}J+\lambda\,\mathrm{diag}\,J^{\mathsf T}J\big)\Delta\boldsymbol\theta=-J^{\mathsf T}\mathbf r`, 'Each Levenberg–Marquardt step; λ shrinks when a step helps and grows when it does not.'),
    live(String.raw`\widehat{\text{SVR}}=\times${f(res.fit.svr, 3)},\ \widehat{\text{PVR}}=\times${f(res.fit.pvr, 3)},\ \widehat{\Delta V}=${f(res.fit.dV, 0)}\ \text{mL},\quad J${h.cost < 1e-6 ? String.raw`\approx 0` : `=${f(h.cost, 3)}`}`),
  ].join('');
}

// ------------------------------------------------------------------ clot tab (ideas 8, 14)
export function clotEquations({ c, dev, growthS, thrPower, thrVib }) {
  return [
    block(String.raw`d(t)=\operatorname{clip}\!\Big(\frac{t-T_0}{T_g},0,1\Big)`, 'Deposit fraction grows linearly from the start time (time is compressed).'),
    live(String.raw`T_0=${T0}\ \text{s},\quad T_g=${growthS}\ \text{s}`),
    block(String.raw`P=\frac{P_{\text{hyd}}}{\eta}+P_{\text{fixed}}\Big(\frac{\omega}{\omega_0}\Big)^{2}+P_{\text{dep}}\,d,\qquad v=(v_0+v_{\text{dep}}\,d)\Big(\frac{\omega}{\omega_0}\Big)^{2}`,
      'Motor power and rotor orbit. The deposit costs head, adds drag and unbalances the rotor.'),
    live(String.raw`\eta=${f(dev.eta_total, 2)},\ P_{\text{fixed}}=${f(dev.P_fixed_w, 0)}\ \text{W},\ P_{\text{dep}}=${f(dev.deposit_power_w, 0)}\ \text{W},\ v_0=${f(dev.vib0_um, 0)}\ \mu\text{m},\ v_{\text{dep}}=${f(dev.deposit_vib_um, 0)}\ \mu\text{m}`),
    block(String.raw`\text{alert when }s(t)>s_0(1+\theta)\ \text{for}\ 10\ \text{s}`, 'Each alert compares its signal with the pre-deposit baseline.'),
    live(String.raw`P:\ ${f(c.power_base, 2)}\times(1+${f(thrPower, 2)})=${f(c.power_level, 2)}\ \text{W},\qquad v:\ ${f(c.vib_base, 2)}\times(1+${f(thrVib, 2)})=${f(c.vib_level, 2)}\ \mu\text{m}`),
  ].join('');
}

