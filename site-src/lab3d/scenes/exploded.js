// Scene 2: the device taken apart, part by part.
import * as THREE from 'three';
import { makeDevice } from '../device.js';
import { reducedMotion, standardLights } from '../engine.js';

const $ = (id) => document.getElementById(id);
const ORDER = ['cuffL', 'leftCap', 'outL', 'bearing', 'leftImp', 'hub', 'magnets', 'stator', 'sensors', 'midRing', 'rightImp', 'rightCap', 'outR', 'cuffR', 'connector'];

export default {
  id: 'exploded',
  title: 'Exploded device',
  blurb: 'Every part of CardiaNova pulled apart along its axis. Click a part, or a name in the list, to read what it does.',
  home: { pos: [-200, 95, 275], target: [0, -5, 0], min: 60, max: 600 },
  units: 'mm',
  panel: `
    <div class="slider"><label for="ex-f">Explode <output id="ex-f-out"></output></label><input type="range" id="ex-f" min="0" max="1" step="0.01" value="1"></div>
    <label class="toggle"><input type="checkbox" id="ex-spin" checked> Spin the rotor</label>
    <h3 class="panel-sub">Parts</h3>
    <ol class="part-list" id="ex-list"></ol>`,

  build(ctx) {
    const scene = new THREE.Scene();
    standardLights(scene, 200);
    const dev = makeDevice({ cutaway: false });
    dev.rotation.z = -Math.PI / 2;
    // own material per mesh so a highlight lights one part only
    dev.traverse((o) => { if (o.isMesh) o.material = o.material.clone(); });
    scene.add(dev);
    const parts = dev.userData.parts;
    this.labels = {};
    const labelAt = { cuffL: [0, -8, 0], leftCap: [0, -20, 26], outL: [-14, 0, 6], bearing: [0, 0, -28], leftImp: [0, -4, 24], hub: [0, 3, -24], magnets: [0, 0, 24],
      stator: [0, 0, 34], sensors: [0, 0, -24], midRing: [0, 0, -30], rightImp: [0, 3, 16], rightCap: [0, 18, 20], outR: [14, 0, 6], cuffR: [0, 8, 0], connector: [0, -1, 38] };
    for (const k of ORDER) {
      const o = ctx.eng.label(dev.userData.INFO[k][0], k.endsWith('L') || k.startsWith('left') ? 'left' : k.endsWith('R') || k.startsWith('right') ? 'right' : '');
      o.position.set(...labelAt[k]);
      parts[k].add(o);
      this.labels[k] = o;
    }
    // A thin axis line so the exploded parts read as one assembly
    const axis = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, -160, 0), new THREE.Vector3(0, 150, 0)]),
      new THREE.LineDashedMaterial({ color: 0x5b6472, dashSize: 4, gapSize: 3 }));
    axis.computeLineDistances();
    dev.add(axis);
    this.dev = dev;
    this.scene = scene;
    this.f = 1; this.target = 1; this.ang = 0; this.spin = true;
    dev.userData.explode(1);
  },

  enter(ctx) {
    $('ex-list').innerHTML = ORDER.map((k) => `<li><button type="button" class="link-btn" data-k="${k}">${this.dev.userData.INFO[k][0]}</button></li>`).join('');
    $('ex-list').addEventListener('click', (e) => {
      const k = e.target.closest('button')?.dataset.k;
      if (!k) return;
      const [name, info] = this.dev.userData.INFO[k];
      ctx.showInfo({ name, info });
      this.highlight(k);
    });
    const f = $('ex-f');
    f.value = String(this.target);
    const out = () => { $('ex-f-out').textContent = `${Math.round(100 * +f.value)}%`; };
    out();
    f.addEventListener('input', () => { this.target = +f.value; out(); });
    $('ex-spin').checked = this.spin;
    $('ex-spin').addEventListener('change', (e) => { this.spin = e.target.checked; });
    ctx.onPick = (pick, hit) => {
      if (!pick || !hit) { this.highlight(null); return; }
      let o = hit.object;
      while (o && !o.userData.partKey) o = o.parent;
      this.highlight(o?.userData.partKey || null);
    };
  },

  exit(ctx) { ctx.onPick = null; this.highlight(null); },

  highlight(key) {
    this.dev.traverse((o) => {
      if (!o.isMesh || !o.material.emissive) return;
      let p = o; while (p && !p.userData.partKey) p = p.parent;
      o.material.emissive?.setHex(p && p.userData.partKey === key ? 0x553311 : 0x000000);
    });
    for (const [k, l] of Object.entries(this.labels)) l.element.classList.toggle('active', k === key);
  },

  setExplode(v) { this.target = v; const f = $('ex-f'); if (f) { f.value = String(v); f.dispatchEvent(new Event('input')); } },

  update(dt) {
    const k = reducedMotion ? 1 : Math.min(1, dt * 4);
    if (Math.abs(this.f - this.target) > 1e-4) { this.f += (this.target - this.f) * k; this.dev.userData.explode(this.f); }
    if (this.spin && !reducedMotion) { this.ang += dt * 1.4; this.dev.userData.spin(this.ang, this.ang); }
    const show = this.f > 0.35;
    for (const [key, l] of Object.entries(this.labels)) l.visible = show || ['leftCap', 'rightCap', 'midRing', 'cuffL', 'cuffR'].includes(key);
  },

  tour: [
    { caption: 'Fifteen parts and only one moves: the rotor, held in mid-blood by magnets. Nothing rubs, so nothing wears out.', pose: 'home', run(s) { s.setExplode(1); } },
    { caption: 'Put back together it is about the size of a fist: 50 mm across and 75 mm end to end with its cuffs.', pose: { pos: [-110, 60, 140], target: [0, 0, 0] }, run(s) { s.setExplode(0); } },
  ],
};
