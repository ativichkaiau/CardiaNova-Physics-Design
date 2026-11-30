// Scene 5: blood flowing through the whole circulation, native heart or CardiaNova.
import * as THREE from 'three';
import { Balance, SCENARIOS, T0, build, simulate, scenario } from '../../../docs/assets/model.js';
import { anatomy, setOpacity } from '../anatomy.js';
import { anchors, circulation, grafts, implantedDevice } from '../placement.js';
import { makeFlow } from '../particles.js';
import { reducedMotion, standardLights } from '../engine.js';

const $ = (id) => document.getElementById(id);
const BASE = { body: 0.2, right: 0.07, left: 0.07, lung: 0.09 };   // m/s on screen at 5 L/min

export default {
  id: 'flow',
  title: 'Blood flow',
  blurb: 'Follow the blood all the way round: body, right pump, lungs, left pump, body. Blue is oxygen-poor, red is oxygen-rich. With CardiaNova, particle speed comes from the circulation model.',
  needsAnatomy: true,
  panel: `
    <div class="segmented" role="group" aria-label="Pump" id="fl-mode">
      <button type="button" data-m="device" aria-pressed="true">CardiaNova</button>
      <button type="button" data-m="native" aria-pressed="false">Native heart</button>
    </div>
    <label class="field" id="fl-sc-wrap">Disturbance at 60 s<select id="fl-sc"></select></label>
    <div class="readouts">
      <div class="readout" id="fl-ql"><span class="label">Left side</span><span class="value">–</span><span class="unit">L/min</span></div>
      <div class="readout" id="fl-qr"><span class="label">Right side</span><span class="value">–</span><span class="unit">L/min</span></div>
    </div>
    <p class="num" id="fl-time"></p>
    <div class="legend"><span><i style="background:#3d7bff"></i>Oxygen-poor</span><span><i style="background:#ff3b30"></i>Oxygen-rich</span></div>
    <p class="note" id="fl-note"></p>`,

  build(ctx) {
    const scene = new THREE.Scene();
    standardLights(scene, 1);
    const a = anchors();
    const clip = [new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.88)];
    const ghost = (keys, o) => { const s = anatomy.set(keys, { clip, opacity: o }); scene.add(s.group); return s.byKey; };
    ghost(['skin'], 0.07);
    ghost(['ribs', 'sternum', 'cartilage', 't_spine', 'l_spine', 'clavicles', 'pelvis'], 0.12);
    ghost(['lung_r', 'lung_l'], 0.16);
    ghost(['asc_aorta', 'arch_aorta', 'desc_aorta', 'abd_aorta', 'arch_branches', 'pulm_trunk', 'pulm_arteries', 'pulm_veins', 'svc', 'ivc', 'iliac_a', 'iliac_v'], 0.32);
    this.atria = ghost(['wall_la', 'wall_ra'], 0.3);
    this.nativeV = ghost(['wall_v', 'coronary_a'], 0.3);
    this.device = implantedDevice({ housingOpacity: 0.55 });
    this.grafts = grafts();
    for (const m of this.grafts.children) setOpacity(m, 0.5);
    scene.add(this.device, this.grafts);
    this.flows = {
      device: makeFlow(circulation({ native: false }), { count: reducedMotion ? 900 : 1800, size: 0.0065 }),
      native: makeFlow(circulation({ native: true }), { count: reducedMotion ? 900 : 1800, size: 0.0065 }),
    };
    scene.add(this.flows.device.points, this.flows.native.points);
    const L = (t, p, cls) => { const o = ctx.eng.label(t, cls); o.position.copy(p); scene.add(o); return o; };
    L('Lungs: blood picks up oxygen', anatomy.centroid('lung_r').add(new THREE.Vector3(-0.05, 0.07, 0.03)), 'quiet');
    L('To the head and arms', new THREE.Vector3(-0.09, 1.44, 0.03), 'quiet');
    L('To the body and legs', new THREE.Vector3(0.03, 0.83, 0.04), 'quiet');
    this.pumpLabel = L('CardiaNova', a.centre.clone().add(new THREE.Vector3(0.07, -0.05, 0.04)));
    this.scene = scene;
    this.home = { pos: [-0.32, 1.32, 0.95], target: [0.0, 1.2, 0.02], min: 0.15, max: 2.4 };
    this.close = { pos: [a.centre.x - 0.12, a.centre.y + 0.06, a.centre.z + 0.3], target: [a.centre.x, a.centre.y + 0.01, a.centre.z], min: 0.08, max: 2.4 };
    this.mode = 'device'; this.sc = 'none'; this.t = 0; this.beat = 0;
    this.runModel();
    this.applyMode();
  },

  runModel() {
    const sc = this.sc === 'none' ? scenario({ id: 'none', name: 'Steady state', t_end: 360 }) : SCENARIOS.find((s) => s.id === this.sc);
    this.run = simulate(build(Balance.AXIAL), sc, { sampleDt: 0.25 });
    this.t = 0;
  },

  applyMode() {
    const dev = this.mode === 'device';
    this.flows.device.points.visible = dev;
    this.flows.native.points.visible = !dev;
    this.device.visible = this.grafts.visible = dev;
    for (const m of Object.values(this.nativeV)) m.visible = !dev;
    this.pumpLabel.element.textContent = dev ? 'CardiaNova' : 'Native ventricles';
    if ($('fl-sc-wrap')) $('fl-sc-wrap').hidden = !dev;
  },

  enter(ctx) {
    const sel = $('fl-sc');
    sel.innerHTML = '<option value="none">None: steady state</option>' + SCENARIOS.map((s) => `<option value="${s.id}">${s.name}</option>`).join('');
    sel.value = this.sc;
    sel.addEventListener('change', () => { this.sc = sel.value; this.runModel(); });
    const mode = $('fl-mode');
    const sync = () => { for (const b of mode.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.m === this.mode)); };
    mode.addEventListener('click', (e) => { const m = e.target.closest('button')?.dataset.m; if (m) { this.mode = m; sync(); this.applyMode(); } });
    sync(); this.applyMode();
  },

  setMode(m, sc) { this.mode = m; if (sc) { this.sc = sc; this.runModel(); if ($('fl-sc')) $('fl-sc').value = sc; } this.applyMode(); const mode = $('fl-mode'); if (mode) for (const b of mode.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.m === m)); },

  sample(key) {
    const r = this.run, i = Math.min(r.t.length - 2, Math.floor(this.t / 0.25));
    const f = Math.min(1, Math.max(0, (this.t - r.t[i]) / 0.25));
    return r[key][i] + (r[key][i + 1] - r[key][i]) * f;
  },

  update(dt) {
    const dev = this.mode === 'device';
    let qL, qR, factor = () => 1;
    if (dev) {
      this.t = Math.min(this.run.t[this.run.t.length - 1] - 0.3, this.t + dt * 6);
      if (this.t >= this.run.t[this.run.t.length - 1] - 0.31) this.t = 0;
      qL = this.sample('Q_L'); qR = this.sample('Q_R');
      if (!reducedMotion) { this.ang = (this.ang || 0) + dt * 2.4 * (this.sample('rpm_L') / 2400); this.device.userData.spin(this.ang, this.ang); }
      $('fl-time') && ($('fl-time').textContent = `Model time ${this.t.toFixed(0)} s${this.sc === 'none' ? '' : this.t < T0 ? ', before the disturbance' : ', after the disturbance'} (6× speed)`);
      const notes = [];
      if (qL < 0 || qR < 0) notes.push('The pump has stopped: blood leaks backward through it.');
      else notes.push('Continuous flow: the particles move at a steady speed, with no beat.');
      $('fl-note') && ($('fl-note').textContent = notes.join(' '));
    } else {
      this.beat += dt;
      const ph = (this.beat * 72 / 60) % 1;
      const ej = Math.max(0, Math.sin(Math.PI * Math.min(1, Math.max(0, (ph - 0.12) / 0.38))));
      qL = qR = 5.0;
      factor = (p) => (p.group === 'left' || p.group === 'right' ? 0.25 + 2.2 * ej : p.group === 'body' ? 0.55 + 0.9 * ej : 0.8 + 0.4 * ej);
      $('fl-time') && ($('fl-time').textContent = '72 beats per minute');
      $('fl-note') && ($('fl-note').textContent = 'Pulsatile flow: the blood surges with each beat and nearly stops between them.');
      // the ventricles squeeze
      const s = 1 - 0.07 * ej ** 1.5, pv = anatomy.centroid('wall_v');
      for (const m of Object.values(this.nativeV)) { m.scale.setScalar(s); m.position.copy(pv).multiplyScalar(1 - s); }
    }
    const ro = (id, v) => { const el = $(id); if (el) { el.querySelector('.value').textContent = v.toFixed(2); el.dataset.state = v < 0 ? 'bad' : v < 4 ? 'warn' : 'good'; } };
    ro('fl-ql', qL); ro('fl-qr', qR);
    if (reducedMotion) return;
    const flow = this.flows[dev ? 'device' : 'native'];
    flow.update(dt, (p) => {
      const q = p.group === 'right' || p.group === 'lung' ? qR : qL;
      return BASE[p.group] * (q / 5) * factor(p);
    });
  },

  tour: [
    { caption: 'Blood returns blue from the body, through the right pump to the lungs, comes back red and leaves through the left pump.', pose: 'home', run(s) { s.setMode('device', 'none'); } },
    { caption: 'The native heart pushes blood in surges, one per beat.', pose: 'close', run(s) { s.setMode('native'); } },
    { caption: 'CardiaNova moves it continuously: no beat, so no pulse at the wrist. Patients and staff are taught to expect that.', pose: 'close', run(s) { s.setMode('device', 'none'); } },
  ],
};
