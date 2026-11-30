// Scene 7: three report ideas in 3D, each driven by the same model and lab code as the simulator.
//   clot      ideas 8 and 14: a deposit grows on the left impeller; power and vibration alerts
//   observer  idea 9: the bearing force reads left minus right atrial pressure
//   fit       idea 1: CT-style virtual fit, with clearances measured for smaller and larger patients
import * as THREE from 'three';
import { Balance, BALANCE_LABEL, SCENARIOS, T0, build, simulate } from '../../../docs/assets/model.js';
import { clotRun, observer } from '../../../docs/assets/lab.js';
import { lineChart } from '../../../docs/assets/chart.js';
import { anatomy, setOpacity } from '../anatomy.js';
import { anchors, grafts, implantedDevice, toWorld } from '../placement.js';
import { makeDevice, DEV } from '../device.js';
import { reducedMotion, standardLights, pickable } from '../engine.js';

const $ = (id) => document.getElementById(id);
const SUB = {
  clot: { name: 'Clot alert', ideas: 'Ideas 8 and 14' },
  observer: { name: 'Bearing observer', ideas: 'Idea 9' },
  fit: { name: 'CT virtual fit', ideas: 'Idea 1' },
};

function cutawayStage(ctx) {
  const scene = new THREE.Scene();
  standardLights(scene, 100);
  const dev = makeDevice({ cutaway: true, housingOpacity: 0.16 });
  dev.rotation.z = -Math.PI / 2;
  scene.add(dev);
  return { scene, dev };
}

// ------------------------------------------------------------------ clot
const clot = {
  build(ctx) {
    const { scene, dev } = cutawayStage(ctx);
    // Deposit: dark red nodules at the blade roots of the left impeller, growing with the deposit fraction
    const dep = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({ color: 0x5a0d10, roughness: 0.85 });
    for (const b of dev.userData.leftImp.children) {
      if (!b.userData.blade) continue;
      const { th } = b.userData.blade;
      for (let j = 0; j < 4; j++) {
        const r = 6.5 + j * 2.6 + Math.random();
        const s = new THREE.Mesh(new THREE.SphereGeometry(1.4 - j * 0.22, 12, 10), mat);
        const a = th + 0.25 + j * 0.06;
        s.position.set(Math.cos(a) * r, -1.6 - Math.random() * 1.5, Math.sin(a) * r);
        s.userData.grow = (j + 1) / 4;
        dep.add(pickable(s, 'Deposit (thrombus)', 'Clot building up at the blade roots, where flow is slowest. It costs head, adds drag and unbalances the rotor.'));
      }
    }
    dev.userData.leftImp.add(dep);
    const L = (t, p, cls) => { const o = ctx.eng.label(t, cls); o.position.copy(p); dev.add(o); return o; };
    L('Deposit grows here', new THREE.Vector3(14, -10, 16), 'left');
    this.status = L('', new THREE.Vector3(-20, 34, 0), '');
    Object.assign(this, { scene, dev, dep, balance: 'axial', t: 0, playing: !reducedMotion, ang: 0 });
    this.home = { pos: [-100, -50, 120], target: [0, -4, 0], min: 40, max: 300 };
    this.recompute();
  },
  recompute() { this.run = clotRun(this.balance, {}); this.t = 0; this.lastChart = -1; },
  panel: `
    <label class="field">Control strategy<select id="cl3-bal"></select></label>
    <div class="transport"><button class="btn" type="button" id="cl3-play">Pause</button><input type="range" id="cl3-t" min="0" max="360" step="0.25" aria-label="Time"></div>
    <div class="readouts">
      <div class="readout" id="cl3-p"><span class="label">Motor power</span><span class="value">–</span><span class="unit">W</span></div>
      <div class="readout" id="cl3-v"><span class="label">Vibration</span><span class="value">–</span><span class="unit">µm</span></div>
      <div class="readout" id="cl3-q"><span class="label">Systemic flow</span><span class="value">–</span><span class="unit">L/min</span></div>
      <div class="readout" id="cl3-d"><span class="label">Deposit</span><span class="value">–</span><span class="unit">%</span></div>
    </div>
    <div id="cl3-chart"></div>
    <p class="status" id="cl3-msg" aria-live="polite"></p>
    <p class="note">Time is compressed: a real deposit builds over days. Alert rules as in the simulator’s Clot alert tab.</p>`,
  enter() {
    $('cl3-bal').innerHTML = ['none', 'axial', 'speed', 'pi'].map((k) => `<option value="${k}">${BALANCE_LABEL[k]}</option>`).join('');
    $('cl3-bal').value = this.balance;
    $('cl3-bal').addEventListener('change', (e) => { this.balance = e.target.value; this.recompute(); this.playing = true; });
    $('cl3-t').max = String(this.run.t[this.run.t.length - 1]);
    $('cl3-t').addEventListener('input', (e) => { this.t = +e.target.value; this.lastChart = -1; });
    $('cl3-play').addEventListener('click', () => { if (!this.playing && this.t >= this.run.t[this.run.t.length - 1] - 0.3) this.t = 0; this.playing = !this.playing; });
  },
  update(dt) {
    const r = this.run, end = r.t[r.t.length - 1];
    if (this.playing) { this.t = Math.min(end, this.t + dt * 12); if (this.t >= end) this.playing = false; }
    const i = Math.min(r.t.length - 1, Math.round(this.t / 0.25));
    const d = Math.min(1, Math.max(0, (this.t - T0) / 240));
    for (const s of this.dep.children) { const g = Math.min(1, Math.max(0, (d - (s.userData.grow - 0.25)) / 0.25)); s.scale.setScalar(Math.max(0.001, g)); s.visible = g > 0.01; }
    // spin, with an orbit (whirl) whose size follows the vibration amplitude
    const rpm = r.rpm_L[i];
    if (!reducedMotion) this.ang += (rpm / 60) * 2 * Math.PI * dt / 40;
    this.dev.userData.spin(this.ang, this.ang);
    const orbit = r.vib[i] * 0.35;
    this.dev.userData.rotor.position.set(Math.cos(this.ang) * orbit, 0, Math.sin(this.ang) * orbit);
    const vibAlert = r.t_vib != null && this.t >= r.t_vib, powAlert = r.t_power != null && this.t >= r.t_power, low = r.t_low != null && this.t >= r.t_low;
    const st = (id, v, dgt, s) => { const el = $(id); if (!el) return; el.querySelector('.value').textContent = v.toFixed(dgt); if (s) el.dataset.state = s; else delete el.dataset.state; };
    st('cl3-p', r.power[i], 2, powAlert ? 'warn' : 'good');
    st('cl3-v', r.vib[i], 1, vibAlert ? 'warn' : 'good');
    st('cl3-q', r.CO[i], 2, low ? 'bad' : r.CO[i] < 4.5 ? 'warn' : 'good');
    st('cl3-d', 100 * d, 0, d > 0 ? 'warn' : undefined);
    const msg = low ? 'Flow is below 4 L/min: the patient now feels it.' : powAlert && vibAlert ? 'Both alerts are on. The care team is called in for anticoagulation review.' : vibAlert ? 'Vibration alert: the rotor has started to whirl.' : powAlert ? 'Power alert: the motor is working harder.' : d > 0 ? 'A deposit is growing. Nothing has crossed a threshold yet.' : 'Clean rotor.';
    if ($('cl3-msg')) $('cl3-msg').textContent = msg;
    this.status.element.textContent = vibAlert || powAlert ? `ALERT: ${[vibAlert && 'vibration', powAlert && 'power'].filter(Boolean).join(' + ')}` : 'Monitoring';
    this.status.element.className = `pump-label ${vibAlert || powAlert ? 'alert' : 'quiet'}`;
    if ($('cl3-t')) $('cl3-t').value = String(this.t);
    if ($('cl3-play')) $('cl3-play').textContent = this.playing ? 'Pause' : this.t >= end - 0.3 ? 'Replay' : 'Play';
    if ($('cl3-chart') && (Math.abs(this.t - this.lastChart) > 1 || this.lastChart < 0)) {
      this.lastChart = this.t;
      const ev = [{ x: T0, label: 'deposit starts' }, ...(r.t_vib != null ? [{ x: r.t_vib, label: 'vib', dy: 12 }] : []), ...(r.t_power != null ? [{ x: r.t_power, label: 'power', dy: 24 }] : []), { x: this.t }];
      const vibN = r.vib.map((v) => v / r.vib_base), powN = r.power.map((v) => v / r.power_base);
      lineChart($('cl3-chart'), {
        title: 'Signal relative to baseline', unit: '×', xMax: end, yMin: 0.8, yMax: Math.max(2.2, ...vibN) + 0.1, width: 320, height: 160, events: ev,
        series: [{ x: r.t, y: powN, color: 'var(--best)', width: 1.4 }, { x: r.t, y: vibN, color: '#4fd1c5', width: 1.4 }],
      });
    }
  },
};

// ------------------------------------------------------------------ observer
const obs = {
  build(ctx) {
    const { scene, dev } = cutawayStage(ctx);
    const arrow = (dir, color) => { const a = new THREE.ArrowHelper(dir, new THREE.Vector3(), 10, color, 5, 3.5); dev.add(a); return a; };
    this.aL = arrow(new THREE.Vector3(0, 1, 0), 0xff8a5b);
    this.aR = arrow(new THREE.Vector3(0, -1, 0), 0x5cb8ff);
    const L = (t, p, cls) => { const o = ctx.eng.label(t, cls); o.position.copy(p); dev.add(o); return o; };
    this.lL = L('', new THREE.Vector3(10, -46, 0), 'left');
    this.lR = L('', new THREE.Vector3(-10, 44, 0), 'right');
    this.lX = L('', new THREE.Vector3(0, 0, 36), '');
    Object.assign(this, { scene, dev, sc: 'svr', t: 0, playing: !reducedMotion, ang: 0 });
    this.home = { pos: [-30, 50, 175], target: [0, 0, 0], min: 40, max: 300 };
    this.recompute();
  },
  recompute() {
    const model = build(Balance.AXIAL);
    const sc = SCENARIOS.find((s) => s.id === this.sc);
    this.run = simulate(model, sc, { sampleDt: 0.1 });
    this.ob = observer(this.run, model.dev.dP_atrial0, { gainErr: 0.10, noiseMmhg: 1.5 });
    this.t = 0; this.lastChart = -1;
  },
  panel: `
    <label class="field">Disturbance at 60 s<select id="ob3-sc"></select></label>
    <div class="transport"><button class="btn" type="button" id="ob3-play">Pause</button><input type="range" id="ob3-t" min="0" max="360" step="0.1" aria-label="Time"></div>
    <div class="readouts">
      <div class="readout" id="ob3-true"><span class="label">True LAP − RAP</span><span class="value">–</span><span class="unit">mmHg</span></div>
      <div class="readout" id="ob3-est"><span class="label">From the bearing</span><span class="value">–</span><span class="unit">mmHg</span></div>
    </div>
    <div id="ob3-chart"></div>
    <p class="note">Arrow length is each atrium’s pressure on its impeller face. The rotor settles where the push is balanced; the bearing current needed to hold it there gives the estimate, with a 10% calibration error and breathing noise.</p>`,
  enter() {
    $('ob3-sc').innerHTML = SCENARIOS.map((s) => `<option value="${s.id}">${s.name}</option>`).join('');
    $('ob3-sc').value = this.sc;
    $('ob3-sc').addEventListener('change', (e) => { this.sc = e.target.value; this.recompute(); this.playing = true; });
    $('ob3-t').max = String(this.run.t[this.run.t.length - 1]);
    $('ob3-t').addEventListener('input', (e) => { this.t = +e.target.value; this.lastChart = -1; });
    $('ob3-play').addEventListener('click', () => { if (!this.playing && this.t >= this.run.t[this.run.t.length - 1] - 0.2) this.t = 0; this.playing = !this.playing; });
  },
  update(dt) {
    const r = this.run, end = r.t[r.t.length - 1];
    if (this.playing) { this.t = Math.min(end, this.t + dt * 10); if (this.t >= end) this.playing = false; }
    const i = Math.min(r.t.length - 1, Math.round(this.t / 0.1));
    const LAP = r.LAP[i], RAP = r.RAP[i], x = r.x_mm[i];
    this.dev.userData.shift(x * 6);
    if (!reducedMotion) this.ang += (r.rpm_L[i] / 60) * 2 * Math.PI * dt / 40;
    this.dev.userData.spin(this.ang, this.ang);
    const len = (p) => 6 + Math.max(0, p) * 2.2;
    this.aL.position.set(0, -34 - len(LAP), 0); this.aL.setLength(len(LAP), 5, 3.5);
    this.aR.position.set(0, 30 + len(RAP), 0); this.aR.setLength(len(RAP), 5, 3.5);
    this.lL.element.textContent = `Left atrium ${LAP.toFixed(1)} mmHg`;
    this.lR.element.textContent = `Right atrium ${RAP.toFixed(1)} mmHg`;
    this.lX.element.textContent = `Rotor shift ${x >= 0 ? '+' : '−'}${Math.abs(x).toFixed(2)} mm (drawn 6×)`;
    const ro = (id, v) => { const el = $(id); if (el) el.querySelector('.value').textContent = v.toFixed(1); };
    ro('ob3-true', this.ob.true[i]); ro('ob3-est', this.ob.est[i]);
    if ($('ob3-t')) $('ob3-t').value = String(this.t);
    if ($('ob3-play')) $('ob3-play').textContent = this.playing ? 'Pause' : this.t >= end - 0.2 ? 'Replay' : 'Play';
    if ($('ob3-chart') && (Math.abs(this.t - this.lastChart) > 0.8 || this.lastChart < 0)) {
      this.lastChart = this.t;
      const ys = [...this.ob.true, ...this.ob.est];
      lineChart($('ob3-chart'), {
        title: 'LAP − RAP', unit: 'mmHg', xMax: end, yMin: Math.floor(Math.min(...ys) - 1), yMax: Math.ceil(Math.max(...ys) + 1), width: 320, height: 160,
        events: [{ x: T0 }, { x: this.t }],
        series: [{ x: this.ob.t, y: this.ob.true, color: 'var(--flow)', width: 1.6 }, { x: this.ob.t, y: this.ob.est, color: 'var(--best)', width: 1.4, dash: '4 3' }],
      });
    }
  },
};

// ------------------------------------------------------------------ CT virtual fit
const fit = {
  build(ctx) {
    const scene = new THREE.Scene();
    standardLights(scene, 1);
    const a = anchors();
    this.cut = new THREE.Plane(new THREE.Vector3(0, -1, 0), a.centre.y + 0.02);
    const clip = [this.cut, new THREE.Plane(new THREE.Vector3(0, 1, 0), -1.1)];
    // The chest scales about the device centre to stand in for smaller and larger patients
    this.body = new THREE.Group();
    const pivot = new THREE.Group();
    pivot.position.copy(a.centre);
    this.body.position.copy(a.centre).multiplyScalar(-1);
    pivot.add(this.body);
    scene.add(pivot);
    this.pivot = pivot;
    const s = anatomy.set(['skin', 'ribs', 'sternum', 'cartilage', 't_spine', 'lung_r', 'lung_l', 'diaphragm', 'wall_la', 'wall_ra', 'asc_aorta', 'arch_aorta', 'desc_aorta', 'pulm_trunk', 'pulm_arteries', 'pulm_veins', 'svc', 'ivc', 'esophagus', 'trachea'], (k) => ({ clip, opacity: k === 'skin' ? 0.55 : k.startsWith('lung') ? 0.6 : 1 }));
    this.body.add(s.group);
    this.m = s.byKey;
    const dev = implantedDevice();
    dev.traverse((o) => { if (o.isMesh) { o.material = o.material.clone(); o.material.clippingPlanes = [this.cut]; } });
    scene.add(dev);
    this.dev = dev;
    // CT-style slice plane
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.32), new THREE.MeshBasicMaterial({ color: 0x5cb8ff, transparent: true, opacity: 0.07, side: THREE.DoubleSide, depthWrite: false }));
    plane.rotation.x = -Math.PI / 2;
    plane.position.set(0.0, this.cut.constant, 0.0);
    const rim = new THREE.LineSegments(new THREE.EdgesGeometry(plane.geometry), new THREE.LineBasicMaterial({ color: 0x5cb8ff, transparent: true, opacity: 0.6 }));
    plane.add(rim);
    scene.add(plane);
    this.plane = plane;
    // Measurements
    this.measures = new THREE.Group();
    scene.add(this.measures);
    this.mLabels = [];
    this.stern = anatomy.vertices('sternum');
    this.dia = anatomy.vertices('diaphragm');
    this.lungs = [...anatomy.vertices('lung_r'), ...anatomy.vertices('lung_l')];
    this.ctx = ctx;
    this.scene = scene;
    this.size = 1; this.level = 0.02;
    this.home = { pos: [a.centre.x - 0.04, a.centre.y + 0.26, a.centre.z + 0.2], target: [a.centre.x, a.centre.y, a.centre.z], min: 0.1, max: 1.5 };
    this.apply();
  },
  panel: `
    <div class="slider"><label for="ft-size">Patient size <output id="ft-size-out"></output></label><input type="range" id="ft-size" min="0.8" max="1.15" step="0.01" value="1"></div>
    <div class="slider"><label for="ft-level">Slice level <output id="ft-level-out"></output></label><input type="range" id="ft-level" min="-0.06" max="0.08" step="0.002" value="0.02"></div>
    <table class="results"><thead><tr><th>Check</th><th>Value</th><th>Needs</th></tr></thead><tbody id="ft-table"></tbody></table>
    <p class="status" id="ft-verdict"></p>
    <p class="note">The chest is scaled about the device to stand in for patients of other sizes; a real fit study (idea 1) uses each patient’s own CT. The housing is treated as a 50 mm cylinder, and the clearance limits are illustrative.</p>`,
  enter() {
    const sz = $('ft-size'), lv = $('ft-level');
    sz.value = String(this.size); lv.value = String(this.level);
    const out = () => { $('ft-size-out').textContent = `${Math.round(100 * this.size)}% of the atlas adult`; $('ft-level-out').textContent = `${this.level >= 0 ? '+' : '−'}${Math.abs(this.level * 1000).toFixed(0)} mm`; };
    sz.addEventListener('input', () => { this.size = +sz.value; out(); this.apply(); });
    lv.addEventListener('input', () => { this.level = +lv.value; out(); this.apply(); });
    out(); this.apply();
  },
  setSize(v) { this.size = v; const s = $('ft-size'); if (s) { s.value = String(v); s.dispatchEvent(new Event('input')); } else this.apply(); },
  apply() {
    const a = anchors();
    this.pivot.scale.setScalar(this.size);
    this.cut.constant = a.centre.y + this.level;
    this.plane.position.y = a.centre.y + this.level;
    // device axis segment in world space
    const p0 = toWorld(new THREE.Vector3(0, -15, 0)), p1 = toWorld(new THREE.Vector3(0, 12, 0));
    const seg = new THREE.Line3(p0, p1), tmp = new THREE.Vector3();
    const world = (v) => v.clone().sub(a.centre).multiplyScalar(this.size).add(a.centre);
    const nearest = (vs) => {
      let best = null;
      for (const v0 of vs) { const v = world(v0); seg.closestPointToPoint(v, true, tmp); const d = v.distanceTo(tmp); if (!best || d < best.d) best = { d, v, on: tmp.clone() }; }
      return best;
    };
    const R = 0.025;
    const st = nearest(this.stern), di = nearest(this.dia), lu = nearest(this.lungs);
    const cuffL = toWorld(new THREE.Vector3(0, -42, 0)), cuffR = toWorld(new THREE.Vector3(0, 38, 0));
    const M = world(a.M), T = world(a.T), A = world(a.A), P = world(a.P);
    const oL = toWorld(makeDevice().userData.outletL), oR = toWorld(makeDevice().userData.outletR);
    const rows = [
      ['Gap to the breastbone', (st.d - R) * 1000, '> 5 mm', (v) => v > 5, st.v, st.on],
      ['Gap to the diaphragm', (di.d - R) * 1000, '> 0 mm', (v) => v > 0, di.v, di.on],
      ['Left cuff to mitral annulus', cuffL.distanceTo(M) * 1000, '< 25 mm', (v) => v < 25, cuffL, M],
      ['Right cuff to tricuspid annulus', cuffR.distanceTo(T) * 1000, '< 25 mm', (v) => v < 25, cuffR, T],
      ['Left graft length (straight line)', oL.distanceTo(A) * 1000, 'cut to fit', null, oL, A],
      ['Right graft length (straight line)', oR.distanceTo(P) * 1000, 'cut to fit', null, oR, P],
    ];
    this.measures.clear();
    for (const l of this.mLabels) l.removeFromParent();
    this.mLabels = [];
    let ok = 0;
    const checks = rows.filter((r) => r[3]);
    for (const [name, v, , pass, p, q] of rows) {
      const good = pass ? pass(v) : null;
      if (good) ok++;
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([p, q]), new THREE.LineBasicMaterial({ color: good == null ? 0x9aa3ae : good ? 0x39d07c : 0xff4f5e, depthTest: false }));
      line.renderOrder = 10;
      this.measures.add(line);
      const lab = this.ctx.eng.label(`${v.toFixed(0)} mm`, good == null ? 'quiet' : good ? 'good' : 'alert');
      lab.position.copy(p).lerp(q, 0.5);
      this.measures.add(lab);
      this.mLabels.push(lab);
    }
    if ($('ft-table')) {
      $('ft-table').innerHTML = rows.map(([n, v, need, pass]) => `<tr><td>${n}</td><td class="${pass ? (pass(v) ? 'good' : 'bad') : ''}">${Math.round(v)} mm</td><td>${need}</td></tr>`).join('');
      $('ft-verdict').innerHTML = ok === checks.length ? '<b class="good-text">Fits.</b> All four clearances pass. The two graft lengths go on the cut list for surgery.' : `<b class="bad-text">Does not fit as placed:</b> ${checks.length - ok} of ${checks.length} clearance checks fail. Smaller chests are where body-size rules exclude patients today.`;
    }
  },
  update() {},
};

const MODES = { clot, observer: obs, fit };

export default {
  id: 'ideas',
  title: 'Ideas in 3D',
  blurb: 'Three report ideas you can watch: a clot caught early by power and vibration (8, 14), the bearing reading atrial pressures (9), and a CT-style virtual fit across patient sizes (1).',
  needsAnatomy: true,
  panel: `
    <div class="segmented" role="group" aria-label="Idea" id="id-mode">
      ${Object.entries(SUB).map(([k, v]) => `<button type="button" data-m="${k}" aria-pressed="false">${v.name}</button>`).join('')}
    </div>
    <p class="note" id="id-tag"></p>
    <div id="id-sub"></div>`,

  build(ctx) {
    for (const m of Object.values(MODES)) m.build(ctx);
    this.mode = 'clot';
    this.scene = MODES.clot.scene;
    this.home = MODES.clot.home;
  },

  enter(ctx) {
    this.ctx = ctx;
    $('id-mode').addEventListener('click', (e) => { const m = e.target.closest('button')?.dataset.m; if (m) this.setMode(m); });
    this.setMode(this.mode, true);
  },

  setMode(m, first = false) {
    const ctx = this.ctx;
    this.mode = m;
    const mod = MODES[m];
    this.scene = mod.scene;
    this.home = mod.home;
    ctx.eng.setUnits(m === 'fit' ? 'm' : 'mm');
    ctx.eng.show(mod.scene);
    ctx.eng.fly(mod.home, first ? 0 : 1.2);
    for (const b of $('id-mode').querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.m === m));
    $('id-tag').textContent = SUB[m].ideas;
    $('id-sub').innerHTML = mod.panel;
    mod.enter();
  },

  update(dt) { MODES[this.mode].update(dt); },

  tour: [
    { caption: 'Ideas 8 and 14: a clot grows on the impeller. Vibration and motor power cross their alert lines minutes before flow falls.', pose: null, run(s) { s.setMode('clot'); MODES.clot.recompute(); MODES.clot.playing = true; } },
    { caption: 'Idea 9: each atrium pushes on its own impeller. The bearing force that holds the rotor reads the difference, with no pressure sensor implanted.', pose: null, run(s) { s.setMode('observer'); MODES.observer.playing = true; } },
    { caption: 'Idea 1: a CT-style virtual fit. In a chest 10% smaller than the atlas adult, the device presses about 2 mm into the diaphragm: a fit problem caught before surgery.', pose: null, run(s) { s.setMode('fit'); MODES.fit.setSize(0.9); } },
  ],
};
