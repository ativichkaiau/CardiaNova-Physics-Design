// Scene 4: CardiaNova in the chest, with every layer of the body peelable.
import * as THREE from 'three';
import { anatomy, setOpacity, GROUP_STYLE } from '../anatomy.js';
import { anchors, grafts, implantedDevice } from '../placement.js';
import { reducedMotion, standardLights } from '../engine.js';

const $ = (id) => document.getElementById(id);
const hex = (n) => `#${n.toString(16).padStart(6, '0')}`;

// Peel order, outside in. Each layer: keys from the light pack, plus detail-pack keys added on demand.
export const LAYERS = [
  { id: 'skin', name: 'Skin', keys: ['skin'], swatch: GROUP_STYLE.skin.color, max: 1 },
  { id: 'muscle', name: 'Chest wall muscles', keys: [], detail: ['pectoralis', 'serratus', 'obliques', 'intercostal', 'transversus', 'linea_alba', 'intercostal_v', 'intercostal_ve'], swatch: GROUP_STYLE.muscle.color, max: 1 },
  { id: 'front', name: 'Sternum and cartilage', keys: ['sternum', 'cartilage'], swatch: GROUP_STYLE.bone.color, max: 1 },
  { id: 'lungs', name: 'Lungs (generated)', keys: ['lung_r', 'lung_l'], swatch: GROUP_STYLE.lung.color, max: 0.58 },
  { id: 'ribs', name: 'Ribs, spine, shoulders', keys: ['ribs', 't_spine', 'l_spine', 'clavicles', 'scapulae'], detail: ['disks'], swatch: 0xd9cdb3, max: 1 },
];
const ALWAYS = [
  { id: 'airway', name: 'Airways', keys: ['trachea', 'bronchi'], swatch: GROUP_STYLE.airway.color },
  { id: 'vessels', name: 'Great vessels', keys: ['asc_aorta', 'arch_aorta', 'desc_aorta', 'abd_aorta', 'arch_branches', 'pulm_trunk', 'pulm_arteries', 'pulm_veins', 'svc', 'ivc', 'bc_veins', 'azygos'], swatch: GROUP_STYLE.artery.color },
  { id: 'atria', name: 'Atria', keys: ['wall_la', 'wall_ra'], swatch: GROUP_STYLE.atrium.color },
  { id: 'organs', name: 'Diaphragm and organs', keys: ['diaphragm', 'esophagus', 'stomach', 'spleen', 'kidneys'], detail: ['liver_struct'], swatch: GROUP_STYLE.organ.color },
  { id: 'device', name: 'CardiaNova and grafts', keys: [], swatch: 0xaeb7c3 },
  { id: 'native', name: 'Native ventricles instead', keys: ['wall_v', 'papillary', 'v_mitral', 'v_tricuspid', 'v_aortic', 'v_pulmonary', 'coronary_a', 'coronary_v'], swatch: GROUP_STYLE.ventricle.color, off: true },
];

export default {
  id: 'chest',
  title: 'Device in the chest',
  blurb: 'CardiaNova where the ventricles were, inside a real adult chest. Peel the body away layer by layer, or switch layers on and off.',
  needsAnatomy: true,
  panel: `
    <div class="slider"><label for="ch-peel">Peel <output id="ch-peel-out"></output></label><input type="range" id="ch-peel" min="0" max="5" step="0.01" value="3"></div>
    <h3 class="panel-sub">Layers</h3>
    <div class="layer-list" id="ch-layers"></div>
    <p class="note" id="ch-detail-note"></p>`,

  build(ctx) {
    const scene = new THREE.Scene();
    standardLights(scene, 1);
    this.clip = [new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.92), new THREE.Plane(new THREE.Vector3(0, -1, 0), 1.53)];
    this.root = new THREE.Group();
    scene.add(this.root);
    this.layers = {};
    for (const L of [...LAYERS, ...ALWAYS]) {
      const set = anatomy.set(L.keys, { clip: this.clip });
      this.root.add(set.group);
      this.layers[L.id] = { def: L, group: set.group, meshes: Object.values(set.byKey), on: !L.off };
    }
    const dev = implantedDevice();
    const gr = grafts();
    this.layers.device.group.add(dev, gr);
    this.dev = dev;
    this.addDetail();
    const a = anchors();
    const L = (t, p, cls) => { const o = ctx.eng.label(t, cls); o.position.copy(p); scene.add(o); return o; };
    this.labels = [
      L('CardiaNova', a.centre.clone().add(new THREE.Vector3(0.045, -0.03, 0.04))),
      L('Right lung', anatomy.centroid('lung_r').add(new THREE.Vector3(-0.04, 0.05, 0.04)), 'quiet'),
      L('Left lung', anatomy.centroid('lung_l').add(new THREE.Vector3(0.05, 0.05, 0.03)), 'quiet'),
      L('Diaphragm', anatomy.centroid('diaphragm').add(new THREE.Vector3(0.09, -0.02, 0.06)), 'quiet'),
      L('Aorta', anatomy.centroid('arch_aorta').add(new THREE.Vector3(0.02, 0.03, 0)), 'left'),
    ];
    this.scene = scene;
    this.home = { pos: [a.centre.x - 0.22, a.centre.y + 0.12, a.centre.z + 0.5], target: [a.centre.x - 0.01, a.centre.y - 0.02, a.centre.z], min: 0.12, max: 1.6 };
    this.close = { pos: [a.centre.x - 0.06, a.centre.y + 0.17, a.centre.z + 0.22], target: [a.centre.x, a.centre.y + 0.01, a.centre.z], min: 0.08, max: 1.6 };
    this.peel = 3;
    this.apply();
  },

  addDetail() {
    if (!anatomy.detail) return;
    for (const L of [...LAYERS, ...ALWAYS]) {
      for (const k of L.detail || []) {
        if (!anatomy.has(k) || this.layers[L.id].meshes.some((m) => m.name === k)) continue;
        const m = anatomy.mesh(k, { clip: this.clip });
        this.layers[L.id].group.add(m);
        this.layers[L.id].meshes.push(m);
      }
    }
    this.apply?.();
  },

  apply() {
    LAYERS.forEach((L, i) => {
      const lay = this.layers[L.id];
      const o = Math.min(1, Math.max(0, 1 - (this.peel - i))) * L.max;
      for (const m of lay.meshes) setOpacity(m, lay.on ? (L.id === 'skin' ? Math.min(o, 0.999) : o) : 0);
    });
    for (const L of ALWAYS) {
      const lay = this.layers[L.id];
      lay.group.visible = lay.on;
    }
    // Labels only for what can be seen at this peel depth
    if (this.labels) {
      const [dev, lr, ll, dia, ao] = this.labels;
      dev.visible = dia.visible = ao.visible = this.peel >= 2.5;
      lr.visible = ll.visible = this.peel >= 2.5 && this.peel < 3.9 && this.layers.lungs.on;
    }
    // Native ventricles replace the device
    const native = this.layers.native.on;
    this.layers.device.group.visible = this.layers.device.on && !native;
  },

  enter(ctx) {
    const peel = $('ch-peel');
    peel.value = String(this.peel);
    const names = ['Nothing removed', 'Skin removed', 'Muscles removed', 'Sternum removed', 'Lungs removed', 'Ribs removed'];
    const out = () => { $('ch-peel-out').textContent = names[Math.min(5, Math.round(+peel.value))]; };
    out();
    peel.addEventListener('input', () => { this.peel = +peel.value; out(); this.apply(); });
    $('ch-layers').innerHTML = [...LAYERS, ...ALWAYS].map((L) => `
      <label class="toggle"><input type="checkbox" data-layer="${L.id}" ${this.layers[L.id].on ? 'checked' : ''}><span class="swatch" style="background:${hex(L.swatch)}"></span>${L.name}</label>`).join('');
    $('ch-layers').addEventListener('change', (e) => {
      const id = e.target.dataset.layer; if (!id) return;
      this.layers[id].on = e.target.checked;
      this.apply();
    });
    $('ch-detail-note').textContent = anatomy.detail ? '' : 'Chest wall muscles appear after “High detail” is switched on above the view.';
  },

  setPeel(v) { this.peel = v; const p = $('ch-peel'); if (p) { p.value = String(v); p.dispatchEvent(new Event('input')); } else this.apply(); },

  update(dt) {
    if (!reducedMotion) { this.ang = (this.ang || 0) + dt * 2.2; this.dev.userData.spin(this.ang, this.ang); }
  },

  tour: [
    { caption: 'The patient from the outside. CardiaNova sits behind the breastbone, where the heart’s ventricles were.', pose: 'home', run(s) { s.setPeel(0); } },
    { caption: 'Under the skin and the breastbone: the lungs wrap around the device, and the diaphragm sits just below it.', pose: 'home', run(s) { s.setPeel(3.05); } },
    { caption: 'Lungs off: the device, the two atria it is sewn to, and the aorta and pulmonary artery its grafts feed.', pose: 'close', run(s) { s.setPeel(4.6); } },
  ],
};
