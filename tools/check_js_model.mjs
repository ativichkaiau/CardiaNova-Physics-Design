// Runs the browser model (docs/assets/model.js) through the same checks as cardianova_0d.py,
// so its numbers can be compared with the Python output.  Usage: node tools/check_js_model.mjs
import {
  Balance, BALANCE_LABEL, LPM, RAD_S_PER_RPM, SCENARIOS, build, evaluate, growthRate, metrics, scenario, simulate,
} from '../docs/assets/model.js';

const configs = [Balance.NONE, Balance.AXIAL, Balance.SPEED];
const m0 = build(Balance.NONE);
const base = evaluate(m0, 0, m0.y0, scenario({}));
const resid = Math.max(...base.dy.slice(0, 4).map(Math.abs));
const o = base.obs, d = m0.dev;
console.log(`trim residual ${resid.toExponential(1)}`);
console.log(`speed ${d.rpm0.toFixed(0)} rpm  left r2 ${d.left.r2_mm.toFixed(1)}  right r2 ${d.right.r2_mm.toFixed(1)}  kappa ${d.kappa_per_mm.toFixed(3)}`);
console.log(`MAP ${o.MAP.toFixed(1)} PAP ${o.PAP.toFixed(1)} LAP ${o.LAP.toFixed(1)} RAP ${o.RAP.toFixed(1)} CO ${o.CO.toFixed(2)} Q_L ${o.Q_L.toFixed(2)} Q_R ${o.Q_R.toFixed(2)}`);
for (const [side, imp] of [['left', d.left], ['right', d.right]]) {
  const w = d.rpm0 * RAD_S_PER_RPM;
  console.log(`${side}: shut-off ${(imp.a * w * w).toFixed(0)} mmHg, preload sensitivity ${(1 / (imp.b * w + 2 * imp.k * 5 * LPM + m0.circ.R_cannula) / LPM).toFixed(3)}`);
}
console.log('');
const models = Object.fromEntries(configs.map((b) => [b, build(b)]));
for (const sc of SCENARIOS) {
  for (const b of configs) {
    const m = metrics(simulate(models[b], sc), m0.circ);
    const f = (v, n = 1) => v.toFixed(n).padStart(7);
    console.log(`${sc.name.padEnd(42)} ${BALANCE_LABEL[b].padEnd(34)}${f(m.LAP_max)}${f(m.LAP_min)}${f(m.RAP_max)}${f(m.RAP_min)}${f(m.CO_min, 2)}${f(m.CO_end, 2)}${f(m.suction_s)}`);
  }
}
const gains = Array.from({ length: 61 }, (_, i) => i * 5);
const printed = gains.map((k) => growthRate(build(Balance.SPEED_AS_PRINTED, { device: { K_bal_rpm_per_mmhg: k } })));
const corrected = gains.map((k) => growthRate(build(Balance.SPEED, { device: { K_bal_rpm_per_mmhg: k } })));
let kCrit = NaN;
for (let i = 1; i < gains.length; i++) {
  if (printed[i - 1] <= 0 && printed[i] > 0) {
    kCrit = gains[i - 1] + (gains[i] - gains[i - 1]) * (-printed[i - 1]) / (printed[i] - printed[i - 1]);
  }
}
console.log(`\nno-control rate ${printed[0].toFixed(3)} 1/s; Eq. 71 as printed unstable above ${kCrit.toFixed(0)} rpm/mmHg; corrected worst ${Math.max(...corrected).toFixed(3)} 1/s`);
