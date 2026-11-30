// Scene 3: the native heart beside CardiaNova, or morphing from one to the other.
import * as THREE from 'three';
import { anatomy, LIGHT_KEYS, setOpacity } from '../anatomy.js';
import { anchors, grafts, implantedDevice } from '../placement.js';
import { reducedMotion, standardLights } from '../engine.js';

const $ = (id) => document.getElementById(id);
const REMOVED = ['wall_v', 'papillary', 'v_mitral', 'v_tricuspid', 'v_aortic', 'v_pulmonary', 'coronary_a', 'coronary_v', 'cav_lv', 'cav_rv'];
const KEPT = ['wall_ra', 'wall_la', 'asc_aorta', 'arch_aorta', 'arch_branches', 'pulm_trunk', 'pulm_arteries', 'pulm_veins', 'svc', 'ivc', 'desc_aorta'];
const SIDE = 0.16;   // metres between the two hearts in side-by-side mode

export default {
  id: 'native',
  title: 'Native heart vs CardiaNova',
  blurb: 'The real heart from the atlas, beating. Slide to cut away both ventricles and sew CardiaNova in their place; the atria and great vessels stay.',
  needsAnatomy: true,
  panel: `
    <div class="segmented" role="group" aria-label="View" id="nv-mode">
      <button type="button" data-m="morph" aria-pressed="true">Replace</button>
      <button type="button" data-m="side" aria-pressed="false">Side by side</button>
    </div>
    <div class="slider" id="nv-slider"><label for="nv-f">Native heart → CardiaNova <output id="nv-f-out"></output></label><input type="range" id="nv-f" min="0" max="1" step="0.01" value="0"></div>
    <label class="toggle"><input type="checkbox" id="nv-xray"> X-ray the atria</label>
    <table class="results compare">
      <thead><tr><th></th><th>Native heart</th><th>CardiaNova</th></tr></thead>
      <tbody>
        <tr><td>Pumps</td><td>2 ventricles</td><td>1 rotor, 2 impellers</td></tr>
        <tr><td>Flow</td><td>Pulsatile, 60–100 beats/min</td><td>Continuous, about 2,000–2,500 rpm</td></tr>
        <tr><td>Valves</td><td>4</td><td>None needed</td></tr>
        <tr><td>Left–right balance</td><td>Frank–Starling, beat by beat</td><td>Rotor slides axially (idea 9)</td></tr>
        <tr><td>Kept</td><td colspan="2">Both atria, aorta, pulmonary trunk, veins</td></tr>
      </tbody>
    </table>`,

  build(ctx) {
    const a = anchors();
    const scene = new THREE.Scene();
    standardLights(scene, 1);
    const clip = [new THREE.Plane(new THREE.Vector3(0, 1, 0), -1.215), new THREE.Plane(new THREE.Vector3(0, -1, 0), 1.44)];
    const mk = (offsetX) => {
      const g = new THREE.Group();
      const set = anatomy.set([...REMOVED, ...KEPT, 'cav_la', 'cav_ra'], (k) => ({ clip, opacity: k.startsWith('cav_') ? 0 : undefined }));
      g.add(set.group);
      g.position.x = offsetX;
      return { g, m: set.byKey };
    };
    this.native = mk(0);
    this.implant = mk(0);
    for (const k of REMOVED) this.implant.m[k].visible = false;
    const dev = implantedDevice();
    const gr = grafts();
    this.implant.g.add(dev, gr);
    this.dev = dev; this.gr = gr;
    // In morph mode one copy changes in place; in side-by-side mode both show
    this.morphSet = this.native;
    this.morphDev = implantedDevice();
    this.morphGr = grafts();
    this.native.g.add(this.morphDev, this.morphGr);
    scene.add(this.native.g, this.implant.g);
    // Pivot for the beat: the centre of the ventricles
    this.pivotV = anatomy.centroid('wall_v');
    this.pivotA = a.LA.clone().lerp(a.RA, 0.5);
    const L = (t, p, cls, parent) => { const o = ctx.eng.label(t, cls); o.position.copy(p); (parent || scene).add(o); return o; };
    this.labels = {
      la: L('Left atrium', a.LA.clone().add(new THREE.Vector3(0.03, 0.03, -0.02)), 'left'),
      ra: L('Right atrium', a.RA.clone().add(new THREE.Vector3(-0.04, 0.02, 0.01)), 'right'),
      ao: L('Aorta', anatomy.centroid('arch_aorta').add(new THREE.Vector3(0, 0.02, 0)), 'left'),
      pa: L('Pulmonary trunk', a.trunk.clone().add(new THREE.Vector3(0.03, 0.01, 0.03)), 'right'),
      v: L('Ventricles', this.pivotV.clone().add(new THREE.Vector3(0.05, -0.04, 0.03)), ''),
      dev: L('CardiaNova', a.centre.clone().add(new THREE.Vector3(0.06, -0.04, 0.03)), ''),
    };
    this.scene = scene;
    this.home = { pos: [a.centre.x - 0.12, a.centre.y + 0.09, a.centre.z + 0.34], target: [a.centre.x, a.centre.y + 0.02, a.centre.z], min: 0.08, max: 0.9 };
    this.sideHome = { pos: [a.centre.x + SIDE / 2 - 0.12, a.centre.y + 0.1, a.centre.z + 0.5], target: [a.centre.x + SIDE / 2, a.centre.y + 0.02, a.centre.z], min: 0.1, max: 1.2 };
    this.mode = 'morph'; this.f = 0; this.target = 0; this.t = 0; this.xray = false;
    this.apply();
  },

  apply() {
    const side = this.mode === 'side';
    this.implant.g.visible = side;
    this.implant.g.position.x = side ? SIDE : 0;
    const f = side ? 0 : this.f;
    for (const k of REMOVED) setOpacity(this.native.m[k], k.startsWith('cav_') ? 0 : Math.max(0, 1 - f * 1.6));
    const devOn = side ? 0 : Math.min(1, Math.max(0, (f - 0.45) / 0.45));
    this.morphDev.visible = this.morphGr.visible = devOn > 0.02;
    this.morphDev.position.copy(anchors().centre).add(new THREE.Vector3(0, 0, (1 - devOn) * 0.18));
    for (const s of [this.native, this.implant]) {
      for (const k of ['wall_la', 'wall_ra']) setOpacity(s.m[k], this.xray ? 0.28 : 1);
      for (const k of ['cav_la', 'cav_ra']) setOpacity(s.m[k], this.xray ? 0.85 : 0);
    }
    const l = this.labels;
    l.v.visible = side || f < 0.4;
    l.dev.visible = side || f > 0.7;
    l.dev.position.copy(anchors().centre).add(new THREE.Vector3(0.045 + (side ? SIDE : 0), -0.032, 0.03));
    l.v.element.textContent = side ? 'Native ventricles' : f > 0.05 ? 'Ventricles (removed)' : 'Ventricles';
  },

  enter(ctx) {
    const mode = $('nv-mode');
    const sync = () => {
      for (const b of mode.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.m === this.mode));
      $('nv-slider').hidden = this.mode === 'side';
    };
    mode.addEventListener('click', (e) => {
      const m = e.target.closest('button')?.dataset.m; if (!m) return;
      this.setMode(m, ctx); sync();
    });
    const f = $('nv-f'); f.value = String(this.target);
    const out = () => { $('nv-f-out').textContent = +f.value < 0.05 ? 'native' : +f.value > 0.95 ? 'implanted' : `${Math.round(100 * +f.value)}%`; };
    out();
    f.addEventListener('input', () => { this.target = +f.value; out(); });
    $('nv-xray').checked = this.xray;
    $('nv-xray').addEventListener('change', (e) => { this.xray = e.target.checked; this.apply(); });
    sync();
    this.ctx = ctx;
  },

  setMode(m, ctx = this.ctx) {
    this.mode = m;
    this.apply();
    ctx?.eng.fly(m === 'side' ? this.sideHome : this.home);
    const mode = $('nv-mode');
    if (mode) for (const b of mode.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.m === m));
    if ($('nv-slider')) $('nv-slider').hidden = m === 'side';
  },
  setMorph(v) { this.target = v; const f = $('nv-f'); if (f) { f.value = String(v); f.dispatchEvent(new Event('input')); } },

  update(dt) {
    if (Math.abs(this.f - this.target) > 1e-3) { this.f += (this.target - this.f) * (reducedMotion ? 1 : Math.min(1, dt * 3)); this.apply(); }
    // Heartbeat at 72 per minute: atria contract, then the ventricles
    this.t += dt;
    const ph = (this.t * 72 / 60) % 1;
    const vS = reducedMotion ? 0 : Math.max(0, Math.sin(Math.PI * Math.min(1, Math.max(0, (ph - 0.12) / 0.38)))) ** 1.5;
    const aS = reducedMotion ? 0 : Math.max(0, Math.sin(Math.PI * Math.min(1, Math.max(0, (ph - 0.88) / 0.12))));
    const sv = 1 - 0.07 * vS, sa = 1 - 0.05 * aS;
    const beat = (set, alive) => {
      for (const k of REMOVED) { const m = set.m[k]; const s = alive ? sv : 1; m.scale.setScalar(s); m.position.copy(this.pivotV).multiplyScalar(1 - s); }
      for (const k of ['wall_la', 'wall_ra', 'cav_la', 'cav_ra']) {
        const m = set.m[k]; const s = alive ? sa : 1; m.scale.setScalar(s); m.position.copy(this.pivotA).multiplyScalar(1 - s);
      }
    };
    beat(this.native, this.mode === 'side' || this.f < 0.3);
    beat(this.implant, false);
    // the implanted rotor spins
    if (!reducedMotion) {
      this.ang = (this.ang || 0) + dt * 2.2;
      this.dev.userData.spin(this.ang, this.ang);
      this.morphDev.userData.spin(this.ang, this.ang);
    }
  },

  tour: [
    { caption: 'A real adult heart from the BodyParts3D atlas, beating. Both ventricles fail in the patients CardiaNova is for.', pose: null, run(s) { s.setMode('morph'); s.setMorph(0); } },
    { caption: 'The ventricles, all four valves and the coronary arteries come out. The atria and great vessels stay.', pose: null, run(s) { s.setMorph(0.42); } },
    { caption: 'CardiaNova goes in: inflow cuffs on the atria, grafts to the aorta and pulmonary trunk.', pose: null, run(s) { s.setMorph(1); } },
    { caption: 'Side by side: what the device replaces, and what is left of the heart.', pose: null, run(s) { s.setMode('side'); } },
  ],
};
