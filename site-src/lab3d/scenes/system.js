// Scene 6: the whole system on a patient: device, driveline, skin exit, belt controller and batteries.
import * as THREE from 'three';
import { Balance, build, scenario, simulate } from '../../../docs/assets/model.js';
import { anatomy, setOpacity } from '../anatomy.js';
import { anchors, driveline, grafts, implantedDevice } from '../placement.js';
import { reducedMotion, standardLights } from '../engine.js';

const $ = (id) => document.getElementById(id);

export default {
  id: 'system',
  title: 'Full system',
  blurb: 'The whole implant on a patient: the pump, a driveline tunnelled out through the upper abdomen (idea 4), and the controller and two batteries on a belt.',
  needsAnatomy: true,
  panel: `
    <div class="segmented" role="group" aria-label="View" id="sy-view">
      <button type="button" data-v="home" aria-pressed="true">Whole body</button>
      <button type="button" data-v="exit" aria-pressed="false">Exit site</button>
      <button type="button" data-v="belt" aria-pressed="false">Belt</button>
    </div>
    <div class="slider"><label for="sy-skin">Skin <output id="sy-skin-out"></output></label><input type="range" id="sy-skin" min="0" max="1" step="0.01" value="0.35"></div>
    <h3 class="panel-sub">Battery time</h3>
    <div class="slider"><label for="sy-wh">Each battery <output id="sy-wh-out"></output></label><input type="range" id="sy-wh" min="40" max="160" step="10" value="90"></div>
    <p class="status" id="sy-runtime"></p>
    <p class="note">Pump power comes from the circulation model at rest; the 2 W controller draw and the battery sizes are placeholders.</p>`,

  build(ctx) {
    const scene = new THREE.Scene();
    standardLights(scene, 2);
    this.skin = anatomy.set(['skin'], { opacity: 0.35 }).byKey.skin;
    scene.add(this.skin);
    const faint = (keys, o) => { const s = anatomy.set(keys, { opacity: o }); scene.add(s.group); return s; };
    faint(['ribs', 'sternum', 'cartilage', 't_spine', 'l_spine', 'clavicles', 'scapulae', 'pelvis'], 0.5);
    faint(['lung_r', 'lung_l'], 0.25);
    faint(['diaphragm', 'stomach', 'kidneys', 'spleen'], 0.55);
    faint(['wall_la', 'wall_ra', 'asc_aorta', 'arch_aorta', 'desc_aorta', 'abd_aorta', 'arch_branches', 'pulm_trunk', 'pulm_arteries', 'pulm_veins', 'svc', 'ivc', 'iliac_a', 'iliac_v'], 1);
    this.dev = implantedDevice();
    scene.add(this.dev, grafts());
    const dl = driveline();
    scene.add(dl);
    const u = dl.userData;
    const L = (t, p, cls) => { const o = ctx.eng.label(t, cls); o.position.copy(p); scene.add(o); return o; };
    L('CardiaNova', anchors().centre.clone().add(new THREE.Vector3(0.09, 0.02, 0.06)));
    L('Driveline exit (idea 4)', u.exit.clone().add(new THREE.Vector3(-0.07, 0.03, 0.03)), 'left');
    L('Controller', u.ctrl.clone().add(new THREE.Vector3(-0.05, -0.04, 0.05)));
    L('Battery', u.batteries[0].position.clone().add(new THREE.Vector3(-0.05, -0.05, 0.02)), 'quiet');
    L('Battery', u.batteries[1].position.clone().add(new THREE.Vector3(0.05, -0.05, 0.02)), 'quiet');
    this.scene = scene;
    this.views = {
      home: { pos: [-0.75, 1.35, 1.6], target: [0, 1.0, 0.02], min: 0.1, max: 4 },
      exit: { pos: [u.exit.x - 0.1, u.exit.y + 0.05, u.exit.z + 0.17], target: [u.exit.x + 0.02, u.exit.y + 0.02, u.exit.z - 0.02], min: 0.05, max: 4 },
      belt: { pos: [u.ctrl.x - 0.25, u.ctrl.y + 0.15, u.ctrl.z + 0.5], target: [u.belt.cx, u.belt.y, u.belt.cz], min: 0.1, max: 4 },
    };
    this.home = this.views.home;
    this.close = this.views.exit;
    this.view = 'home';
    this.skinO = 0.35;
    const r = simulate(build(Balance.AXIAL), scenario({ name: 'rest', t_end: 5 }), { sampleDt: 0.5 });
    this.pumpW = r.power_W[r.power_W.length - 1];
  },

  enter(ctx) {
    const view = $('sy-view');
    const sync = () => { for (const b of view.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.v === this.view)); };
    view.addEventListener('click', (e) => { const v = e.target.closest('button')?.dataset.v; if (v) { this.view = v; sync(); ctx.eng.fly(this.views[v]); } });
    sync();
    const sk = $('sy-skin'); sk.value = String(this.skinO);
    const skOut = () => { $('sy-skin-out').textContent = `${Math.round(100 * +sk.value)}%`; };
    skOut();
    sk.addEventListener('input', () => { this.skinO = +sk.value; setOpacity(this.skin, Math.min(0.999, this.skinO)); skOut(); });
    const wh = $('sy-wh');
    const calc = () => {
      const total = this.pumpW + 2.0;
      const each = +wh.value;
      $('sy-wh-out').textContent = `${each} Wh`;
      $('sy-runtime').innerHTML = `Pump ${this.pumpW.toFixed(1)} W + controller 2.0 W = <b>${total.toFixed(1)} W</b>. Two batteries last about <b>${(2 * each * 0.9 / total).toFixed(1)} h</b> (one alone ${(each * 0.9 / total).toFixed(1)} h, 90% usable).`;
    };
    wh.addEventListener('input', calc);
    calc();
  },

  setView(v, ctx) { this.view = v; ctx.eng.fly(this.views[v]); const view = $('sy-view'); if (view) for (const b of view.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.v === v)); },

  update(dt) {
    if (!reducedMotion) { this.ang = (this.ang || 0) + dt * 2.2; this.dev.userData.spin(this.ang, this.ang); }
  },

  tour: [
    { caption: 'The whole system. Only the driveline crosses the skin; everything outside fits on a belt.', pose: 'home' },
    { caption: 'Idea 4: only smooth silicone crosses the skin, the velour stays underneath, and a belt anchor takes the tugs.', pose: 'close' },
  ],
};
