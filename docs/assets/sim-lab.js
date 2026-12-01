// Simulator tabs and the three lab experiments (observer, digital twin, clot alert).
import { Balance, SCENARIOS, T0, build, simulate } from './model.js';
import { SIGMA, clotRun, fitTwin, observer } from './lab.js';
import { clotEquations, observerEquations, twinEquations } from './sim-equations.js';
import { lineChart as drawChart } from './chart.js';

const $ = (id) => document.getElementById(id);
const fmt = (v, d = 1) => (v == null ? '–' : v.toFixed(d));

// ------------------------------------------------------------------ tabs
const TABS = ['balance', 'observer', 'twin', 'clot'];
const init = { observer: initObserver, twin: initTwin, clot: initClot };
const started = new Set(['balance']);

function show(name) {
  for (const t of TABS) {
    const on = t === name;
    $(`t-${t}`).setAttribute('aria-selected', String(on));
    $(`t-${t}`).tabIndex = on ? 0 : -1;
    $(`tab-${t}`).hidden = !on;
  }
  if (!started.has(name)) { started.add(name); init[name](); }
}
for (const t of TABS) {
  $(`t-${t}`).addEventListener('click', () => { show(t); history.replaceState(null, '', t === 'balance' ? '#' : `#${t}`); });
  $(`t-${t}`).addEventListener('keydown', (e) => {
    const i = TABS.indexOf(t);
    const next = e.key === 'ArrowRight' ? TABS[(i + 1) % TABS.length] : e.key === 'ArrowLeft' ? TABS[(i + TABS.length - 1) % TABS.length] : null;
    if (next) { show(next); $(`t-${next}`).focus(); history.replaceState(null, '', next === 'balance' ? '#' : `#${next}`); }
  });
}

function bindSliders(ids, formatters, onChange) {
  for (const id of ids) {
    const el = $(id), out = $(`${id}-out`);
    const update = () => { out.textContent = formatters[id](+el.value); };
    el.addEventListener('input', () => { update(); onChange(); });
    update();
  }
}
// On narrow screens draw the chart at the card's real width so labels stay readable.
const lineChart = (el, o) => {
  const w = el.clientWidth;
  drawChart(el, w > 0 && w < 600 ? { ...o, width: Math.max(300, w), height: Math.round(o.height * 1.15) } : o);
};
const debounce = (fn) => { let raf = 0; return () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(fn); }; };

// ------------------------------------------------------------------ observer (idea 9)
function initObserver() {
  const sel = $('ob-scenario');
  sel.innerHTML = SCENARIOS.map((s) => `<option value="${s.id}">${s.name}</option>`).join('');
  sel.value = 'svr';
  const model = build(Balance.AXIAL);
  const runs = {};
  const render = () => {
    const sc = SCENARIOS.find((s) => s.id === sel.value);
    runs[sc.id] ||= simulate(model, sc, { sampleDt: 0.1 });
    const recal = $('ob-recal').checked ? 180 : null;
    const ob = observer(runs[sc.id], model.dev.dP_atrial0, { gainErr: +$('ob-gain').value / 100, noiseMmhg: +$('ob-noise').value, recalT: recal });
    const events = [{ x: T0, label: 'disturbance' }, ...(recal ? [{ x: recal, label: 'twin recalibrates', dy: 14 }] : [])];
    const lo = Math.floor(Math.min(...ob.true, ...ob.est) - 1), hi = Math.ceil(Math.max(...ob.true, ...ob.est) + 1);
    lineChart($('ob-chart'), {
      title: 'Left minus right atrial pressure', unit: 'mmHg', xMax: sc.t_end, yMin: lo, yMax: hi, height: 220, events,
      series: [{ x: ob.t, y: ob.true, color: 'var(--flow)' }, { x: ob.t, y: ob.est, color: 'var(--best)', width: 1.6, dash: '5 3' }],
    });
    lineChart($('ob-err'), {
      title: 'Estimation error', unit: 'mmHg', xMax: sc.t_end, yMin: -6, yMax: 6, height: 170, xLabel: 'Time (s)',
      events: events.map((e) => ({ x: e.x })),
      limits: [{ y: 2, label: '±2 mmHg target', color: 'var(--good)' }, { y: -2, label: '', color: 'var(--good)' }],
      series: [{ x: ob.t, y: ob.err, color: 'var(--warn)', width: 1.4 }],
    });
    const cls = (ok) => (ok ? 'good' : 'bad');
    $('ob-results').innerHTML = `
      <tr><td>RMS error</td><td class="${cls(ob.rms < 2)}">${fmt(ob.rms, 2)} mmHg</td><td>under 2 mmHg</td></tr>
      <tr><td>Largest error</td><td class="${ob.max_abs < 2 ? 'good' : 'warn'}">${fmt(ob.max_abs, 2)} mmHg</td><td>–</td></tr>
      <tr><td>Time within ±2 mmHg</td><td class="${ob.within2 > 0.95 ? 'good' : 'warn'}">${Math.round(100 * ob.within2)}%</td><td>–</td></tr>`;
    const g = +$('ob-gain').value;
    $('eq-observer').innerHTML = observerEquations({ ob, dP0: model.dev.dP_atrial0, gainErr: (recal ? 0 : g / 100), noise: +$('ob-noise').value });
    $('ob-summary').textContent = ob.rms < 2
      ? `The bearing estimate tracks the true pressure difference with an RMS error of ${fmt(ob.rms, 2)} mmHg, inside the Gate A target.`
      : `With a ${g}% calibration error the estimate drifts to ${fmt(ob.rms, 2)} mmHg RMS, outside the target. Turn on the twin recalibration to see it recover.`;
  };
  const go = debounce(render);
  bindSliders(['ob-gain', 'ob-noise'], { 'ob-gain': (v) => `${v > 0 ? '+' : ''}${v}%`, 'ob-noise': (v) => `±${v.toFixed(1)} mmHg` }, go);
  sel.addEventListener('change', go);
  $('ob-recal').addEventListener('change', go);
  render();
}

// ------------------------------------------------------------------ digital twin (idea 16)
function initTwin() {
  const f = { 'tw-svr': (v) => `×${v.toFixed(2)}`, 'tw-pvr': (v) => `×${v.toFixed(1)}`, 'tw-dv': (v) => `${v > 0 ? '+' : ''}${v} mL`, 'tw-bias': (v) => `${v > 0 ? '+' : ''}${v} mmHg` };
  let anim = 0;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const draw = (res, upTo) => {
    const h = res.history.slice(0, upTo + 1);
    const it = h.map((p) => p.iter);
    const xMax = Math.max(4, res.history.length - 1);
    const panel = (el, key, title, unit, trueVal) => {
      const ys = res.history.map((p) => p[key]).concat(trueVal);
      const pad = Math.max(0.05 * Math.abs(trueVal), key === 'dV' ? 25 : 0.05);
      lineChart($(el), {
        title, unit, xMax, yMin: Math.min(...ys) - pad, yMax: Math.max(...ys) + pad, height: 150,
        xLabel: el === 'tw-dv-chart' ? 'Fit iteration' : undefined,
        limits: [{ y: trueVal, label: 'hidden value', color: 'var(--good)' }],
        series: [{ x: it, y: h.map((p) => p[key]), color: 'var(--best)' }],
      });
    };
    panel('tw-svr-chart', 'svr', 'Systemic resistance estimate', '× baseline', res.true.svr);
    panel('tw-pvr-chart', 'pvr', 'Pulmonary resistance estimate', '× baseline', res.true.pvr);
    panel('tw-dv-chart', 'dV', 'Blood volume change estimate', 'mL', res.true.dV);
  };
  const run = () => {
    cancelAnimationFrame(anim);
    const res = fitTwin({ trueSvr: +$('tw-svr').value, truePvr: +$('tw-pvr').value, trueDV: +$('tw-dv').value, mapBias: +$('tw-bias').value });
    const err = (a, b) => (b === 0 ? Math.abs(a - b) : Math.abs(a - b) / Math.abs(b));
    const rows = [
      ['Systemic resistance', `×${res.true.svr.toFixed(2)}`, `×${res.fit.svr.toFixed(3)}`, err(res.fit.svr, res.true.svr), true],
      ['Pulmonary resistance', `×${res.true.pvr.toFixed(2)}`, `×${res.fit.pvr.toFixed(3)}`, err(res.fit.pvr, res.true.pvr), true],
      ['Blood volume change', `${res.true.dV.toFixed(0)} mL`, `${res.fit.dV.toFixed(0)} mL`, Math.abs(res.fit.dV - res.true.dV), false],
    ];
    $('tw-results').innerHTML = rows.map(([n, a, b, e, rel]) => {
      const ok = rel ? e <= 0.10 : e <= 50;
      return `<tr><td>${n}</td><td>${a}</td><td>${b}</td><td class="${ok ? 'good' : 'bad'}">${rel ? `${(100 * e).toFixed(1)}%` : `${e.toFixed(0)} mL`}</td></tr>`;
    }).join('');
    const [map, ql, qr, x] = res.measured;
    const notes = [`The twin saw MAP ${map.toFixed(1)} mmHg, pump flows ${ql.toFixed(2)} and ${qr.toFixed(2)} L/min, and an axial shift of ${x.toFixed(3)} mm, and converged in ${res.history.length - 1} steps.`];
    if (res.clipped) notes.push('The rotor is at its travel limit, so its position no longer reports the pressure difference and the fit cannot be trusted. A pressure sensor anchor (idea 15) would fill the gap.');
    else if (+$('tw-bias').value !== 0) notes.push('A cuff error leaks into every parameter: the twin is only as good as its inputs.');
    $('tw-summary').textContent = notes.join(' ');
    $('eq-twin').innerHTML = twinEquations({ res, sigma: SIGMA });
    if (reduced) { draw(res, res.history.length - 1); return; }
    let k = 0, last = 0;
    const step = (now) => {
      if (now - last > 220) { draw(res, k); k++; last = now; }
      if (k < res.history.length) anim = requestAnimationFrame(step);
    };
    anim = requestAnimationFrame(step);
  };
  bindSliders(Object.keys(f), f, () => {});
  $('tw-run').addEventListener('click', run);
  run();
}

// ------------------------------------------------------------------ clot alert (ideas 8, 14)
function initClot() {
  const f = { 'cl-growth': (v) => `${v} s`, 'cl-power': (v) => `+${v}%`, 'cl-vib': (v) => `+${v}%` };
  const render = () => {
    const growthS = +$('cl-growth').value;
    const c = clotRun($('cl-balance').value, { growthS, thrPower: +$('cl-power').value / 100, thrVib: +$('cl-vib').value / 100 });
    const tEnd = c.t[c.t.length - 1];
    const full = T0 + growthS;
    const ev = (label, t, dy = 0) => (t == null ? [] : [{ x: t, label, dy }]);
    const base = [{ x: T0, label: 'deposit starts' }, { x: full, label: 'full deposit', dy: 14 }];
    lineChart($('cl-power-chart'), {
      title: 'Motor power', unit: 'W', xMax: tEnd, yMin: Math.floor(Math.min(...c.power) - 0.5), yMax: Math.ceil(Math.max(...c.power, c.power_level) + 0.5), height: 170,
      events: [...base, ...ev('power alert', c.t_power, 28)],
      limits: [{ y: c.power_level, label: 'alert threshold', color: 'var(--warn)' }],
      series: [{ x: c.t, y: c.power, color: 'var(--best)' }],
    });
    lineChart($('cl-vib-chart'), {
      title: 'Rotor vibration', unit: 'orbit, µm', xMax: tEnd, yMin: 0, yMax: Math.ceil(Math.max(...c.vib, c.vib_level) + 1), height: 170,
      events: [{ x: T0 }, { x: full }, ...ev('vibration alert', c.t_vib)],
      limits: [{ y: c.vib_level, label: 'alert threshold', color: 'var(--warn)' }],
      series: [{ x: c.t, y: c.vib, color: '#4fd1c5' }],
    });
    lineChart($('cl-flow-chart'), {
      title: 'Systemic flow', unit: 'L/min', xMax: tEnd, yMin: 0, yMax: 7, height: 170, xLabel: 'Time (s)',
      events: [{ x: T0 }, { x: full }, ...ev('flow drops', c.t_low)],
      limits: [{ y: 4, label: '4 L/min: the patient starts to feel it', color: 'var(--bad)', anchor: 'start' }],
      series: [{ x: c.t, y: c.CO, color: 'var(--flow)' }],
    });
    const lead = (t) => (t == null || c.t_low == null ? '–' : `${(c.t_low - t).toFixed(0)} s`);
    const after = (t) => (t == null ? '–' : `${(t - T0).toFixed(0)} s`);
    $('cl-results').innerHTML = `
      <tr><td>Vibration alert</td><td>${fmt(c.t_vib, 0)}</td><td>${after(c.t_vib)}</td><td class="${c.t_vib != null ? 'good' : 'bad'}">${lead(c.t_vib)}</td></tr>
      <tr><td>Power alert</td><td>${fmt(c.t_power, 0)}</td><td>${after(c.t_power)}</td><td class="${c.t_power != null ? 'good' : 'bad'}">${lead(c.t_power)}</td></tr>
      <tr><td>Flow below 4 L/min</td><td>${fmt(c.t_low, 0)}</td><td>${after(c.t_low)}</td><td>–</td></tr>`;
    const parts = [];
    const first = [c.t_vib, c.t_power].filter((v) => v != null);
    if (first.length) parts.push(`The first alert fires ${(Math.min(...first) - T0).toFixed(0)} s after the deposit starts.`);
    else parts.push('Neither alert fires at these thresholds. Lower them, and watch for false alarms before the deposit starts.');
    if (c.t_low == null) parts.push(`Flow never drops below 4 L/min here${$('cl-balance').value === 'speed' || $('cl-balance').value === 'pi' ? ': the controller speeds up to hide the deposit, so without monitoring nobody would notice until the pump fails' : ''}.`);
    $('cl-summary').textContent = parts.join(' ');
    $('eq-clot').innerHTML = clotEquations({ c, dev: build($('cl-balance').value).dev, growthS, thrPower: +$('cl-power').value / 100, thrVib: +$('cl-vib').value / 100 });
  };
  const go = debounce(render);
  bindSliders(Object.keys(f), f, go);
  $('cl-balance').addEventListener('change', go);
  render();
}

// Open the tab named in the URL (#observer, #twin, #clot) once everything above is defined.
const fromHash = location.hash.slice(1);
if (TABS.includes(fromHash)) show(fromHash);
addEventListener('hashchange', () => { const h = location.hash.slice(1); show(TABS.includes(h) ? h : 'balance'); });
