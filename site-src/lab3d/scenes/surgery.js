// Scene 8: the implant operation, step by step.
import * as THREE from 'three';
import { anatomy, setOpacity } from '../anatomy.js';
import { anchors, circulation, driveline, grafts, implantedDevice, toWorld } from '../placement.js';
import { makeFlow } from '../particles.js';
import { reducedMotion, standardLights, pickable } from '../engine.js';

const $ = (id) => document.getElementById(id);
const REMOVED = ['wall_v', 'papillary', 'v_mitral', 'v_tricuspid', 'v_aortic', 'v_pulmonary', 'coronary_a', 'coronary_v'];
const KEYS = ['wall_la', 'wall_ra', 'asc_aorta', 'arch_aorta', 'desc_aorta', 'arch_branches', 'pulm_trunk', 'pulm_arteries', 'pulm_veins', 'svc', 'ivc', 'bc_veins', 'trachea', 'diaphragm', 'esophagus'];

// Each step sets targets for the animated parameters. 0..1 unless noted.
const P0 = { skin: 1, incision: 0, open: 0, lungs: 0.45, bypass: 0, vent: 1, cuffs: 0, grafts: 0, device: 0, run: 0, wires: 0, dl: 0, xray: 0 };
const STEPS = [
  { title: 'Patient prepared', caption: 'The patient is asleep and on their back. The heart is failing on both sides, so both ventricles will be replaced.', set: {}, pose: 'wide' },
  { title: 'Median sternotomy', caption: 'A cut down the middle of the chest, then the breastbone is split and spread with a retractor.', set: { incision: 1, skin: 0.25, open: 1 }, pose: 'open' },
  { title: 'Cardiopulmonary bypass', caption: 'Cannulas in the aorta and both venae cavae hand the circulation to a heart-lung machine, so the heart can be stopped.', set: { xray: 1, incision: 1, skin: 0.12, open: 1, bypass: 1 }, pose: 'heart' },
  { title: 'Ventricles removed', caption: 'Both ventricles are cut away with all four valves. The atria, aorta and pulmonary trunk stay, with a rim of tissue to sew to.', set: { xray: 1, incision: 1, skin: 0.12, open: 1, bypass: 1, vent: 0 }, pose: 'heart' },
  { title: 'Inflow cuffs sewn on', caption: 'Silicone cuffs are sewn to the left and right atria where the mitral and tricuspid valves were.', set: { xray: 1, incision: 1, skin: 0.12, open: 1, bypass: 1, vent: 0, cuffs: 1 }, pose: 'heart' },
  { title: 'Outflow grafts sewn on', caption: 'Woven grafts are sewn to the aorta and to the pulmonary trunk, then cut to length for this patient (idea 1 plans the lengths before surgery).', set: { xray: 1, incision: 1, skin: 0.12, open: 1, bypass: 1, vent: 0, cuffs: 1, grafts: 1 }, pose: 'heart' },
  { title: 'Device connected', caption: 'CardiaNova clicks into both cuffs and both grafts. The driveline is tunnelled down and out through the upper abdomen.', set: { xray: 1, incision: 1, skin: 0.12, open: 1, bypass: 1, vent: 0, cuffs: 1, grafts: 1, device: 1, dl: 1 }, pose: 'heart' },
  { title: 'De-airing and start', caption: 'Air is removed, the rotor starts and the patient is weaned off bypass. Blood now runs through the device.', set: { xray: 1, incision: 1, skin: 0.12, open: 1, vent: 0, cuffs: 1, grafts: 1, device: 1, run: 1, dl: 1 }, pose: 'heart' },
  { title: 'Chest closed', caption: 'The breastbone is wired back together and the skin closed. Only the driveline leaves the body.', set: { incision: 1, skin: 0.55, open: 0, vent: 0, cuffs: 1, grafts: 1, device: 1, run: 1, wires: 1, dl: 1 }, pose: 'wide' },
];

export default {
  id: 'surgery',
  title: 'Surgical implant',
  blurb: 'The operation in nine steps, from the first cut to a closed chest. Step through it, or let it play.',
  needsAnatomy: true,
  panel: `
    <div class="actions" style="margin-top:0"><button class="btn" type="button" id="sg-prev">Back</button><button class="btn btn-primary" type="button" id="sg-next">Next step</button><button class="btn" type="button" id="sg-play">Play all</button></div>
    <ol class="step-list" id="sg-steps"></ol>
    <p class="note">Simplified for illustration; timings, cannula sites and suture technique vary by surgeon. Not surgical guidance.</p>`,

  build(ctx) {
    const a = anchors();
    const scene = new THREE.Scene();
    standardLights(scene, 1);
    const clip = [new THREE.Plane(new THREE.Vector3(0, 1, 0), -1.0), new THREE.Plane(new THREE.Vector3(0, -1, 0), 1.55)];
    this.m = {};
    const add = (keys, opts = {}) => { const s = anatomy.set(keys, { clip, ...opts }); scene.add(s.group); Object.assign(this.m, s.byKey); return s; };
    add(['skin']);
    add(['ribs', 't_spine', 'clavicles', 'cartilage']);
    add(['lung_r', 'lung_l'], { opacity: 0.45 });
    add(KEYS);
    add(REMOVED);
    // Sternum in two halves (left and right of the midline), so it can be split and spread
    const halves = [-1, 1].map((side) => {
      const m = anatomy.mesh('sternum', { clip: [...clip, new THREE.Plane(new THREE.Vector3(side, 0, 0), 0)] });
      m.material.side = THREE.DoubleSide;
      scene.add(m);
      return m;
    });
    this.halves = halves;
    // Incision line on the skin
    const skinZ = (y) => Math.max(...anatomy.vertices('skin').filter((v) => Math.abs(v.y - y) < 0.006 && Math.abs(v.x) < 0.012).map((v) => v.z));
    const inc = [];
    for (let y = 1.24; y <= 1.41; y += 0.01) inc.push(new THREE.Vector3(0.001, y, skinZ(y) + 0.001));
    this.incision = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(inc), 40, 0.0012, 6), new THREE.MeshBasicMaterial({ color: 0x9b111e }));
    scene.add(this.incision);
    // Retractor
    const steel = () => new THREE.MeshStandardMaterial({ color: 0xc9ced6, metalness: 0.9, roughness: 0.25, transparent: true });
    this.retractor = new THREE.Group();
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.004, 0.004), steel());
    bar.position.set(0, 1.405, 0.128);
    this.retractor.add(bar);
    for (const s of [-1, 1]) { const arm = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.022, 0.03), steel()); arm.position.set(s * 0.05, 1.392, 0.114); arm.userData.side = s; this.retractor.add(arm); }
    this.retractor.traverse((o) => { if (o.isMesh) pickable(o, 'Sternal retractor', 'Holds the split breastbone open.'); });
    scene.add(this.retractor);
    // Bypass cannulas
    const cannula = (pts, color, name) => pickable(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 40, 0.0035, 10), new THREE.MeshPhysicalMaterial({ color, roughness: 0.2, clearcoat: 1, transparent: true, opacity: 0.9 })), name, 'Part of cardiopulmonary bypass: the heart-lung machine pumps and oxygenates the blood while the heart is out of circulation.');
    const asc = anatomy.centroid('asc_aorta'), svc = anatomy.centroid('svc'), ivcTop = anatomy.box('ivc').max.clone().setX(anatomy.centroid('ivc').x).setZ(anatomy.centroid('ivc').z).add(new THREE.Vector3(0, -0.03, 0));
    this.bypass = new THREE.Group();
    this.bypass.add(
      cannula([asc, asc.clone().add(new THREE.Vector3(0.005, 0.02, 0.04)), new THREE.Vector3(0.02, 1.48, 0.16), new THREE.Vector3(0.05, 1.62, 0.2)], 0xc0262d, 'Aortic cannula'),
      cannula([svc, svc.clone().add(new THREE.Vector3(-0.02, 0.01, 0.05)), new THREE.Vector3(-0.05, 1.46, 0.17), new THREE.Vector3(-0.07, 1.62, 0.2)], 0x3a2f7a, 'Venous cannula (upper)'),
      cannula([ivcTop, ivcTop.clone().add(new THREE.Vector3(-0.03, 0.02, 0.05)), new THREE.Vector3(-0.07, 1.4, 0.17), new THREE.Vector3(-0.1, 1.6, 0.2)], 0x3a2f7a, 'Venous cannula (lower)'),
    );
    scene.add(this.bypass);
    // Cuffs (sewing rings at the annuli), grafts, device, driveline, sternal wires
    const ring = (p, n, name) => { const r = pickable(new THREE.Mesh(new THREE.TorusGeometry(0.014, 0.0025, 10, 40), new THREE.MeshPhysicalMaterial({ color: 0xeef2f5, roughness: 0.4, clearcoat: 0.8 })), name, 'Silicone inflow cuff with a felt sewing ring, sewn to what is left of the atrium.'); r.position.copy(p); r.lookAt(p.clone().add(n)); return r; };
    this.cuffs = new THREE.Group();
    this.cuffs.add(ring(a.M, a.axis.clone().negate(), 'Left inflow cuff'), ring(a.T, a.axis, 'Right inflow cuff'));
    scene.add(this.cuffs);
    this.gr = grafts();
    scene.add(this.gr);
    for (const g of this.gr.children) g.userData.count = g.geometry.index.count;
    this.dev = implantedDevice();
    scene.add(this.dev);
    this.dl = driveline();
    this.dl.children.forEach((c, i) => { if (i >= 5) c.visible = false; });   // no belt in theatre
    scene.add(this.dl);
    this.wires = new THREE.Group();
    for (const y of [1.27, 1.3, 1.33, 1.36, 1.39]) {
      const w = pickable(new THREE.Mesh(new THREE.TorusGeometry(0.02, 0.0008, 6, 30), new THREE.MeshStandardMaterial({ color: 0xd9dde3, metalness: 1, roughness: 0.2 })), 'Sternal wire', 'Steel wires hold the breastbone together while it heals.');
      w.position.set(0, y, 0.09); w.rotation.y = Math.PI / 2; w.scale.set(1, 0.35, 1);
      this.wires.add(w);
    }
    scene.add(this.wires);
    // Short blood paths through the device for the start step
    this.flow = makeFlow(circulation({ native: false }).map((p, i) => ({ ...p, seed: [2, 1, 4, 4, 4, 4, 0, 0, 0][i] ?? 0 })), { count: reducedMotion ? 250 : 600, size: 0.004, opacity: 0.8 });
    scene.add(this.flow.points);
    this.scene = scene;
    this.poses = {
      wide: { pos: [-0.35, 1.5, 0.75], target: [0, 1.28, 0.03], min: 0.1, max: 2 },
      open: { pos: [-0.12, 1.5, 0.45], target: [0.01, 1.31, 0.06], min: 0.08, max: 2 },
      heart: { pos: [a.centre.x - 0.08, a.centre.y + 0.11, a.centre.z + 0.3], target: [a.centre.x, a.centre.y + 0.01, a.centre.z], min: 0.06, max: 2 },
    };
    this.home = this.poses.wide;
    this.p = { ...P0 }; this.target = { ...P0 };
    this.step = 0; this.playing = false; this.timer = 0;
    this.apply();
  },

  apply() {
    const p = this.p;
    setOpacity(this.m.skin, Math.min(0.999, p.skin));
    this.incision.visible = p.incision > 0.5 && p.skin > 0.1 && p.open < 0.3;
    for (const [i, h] of this.halves.entries()) { h.position.x = (i ? 1 : -1) * 0.042 * p.open; h.visible = p.skin < 0.9; setOpacity(h, 1 - 0.8 * p.xray); }
    setOpacity(this.m.cartilage, (1 - 0.6 * p.open) * (1 - 0.85 * p.xray));
    for (const k of ['ribs', 'clavicles']) setOpacity(this.m[k], 1 - 0.75 * p.xray);
    for (const c of this.retractor.children) { c.material.opacity = 1 - 0.75 * p.xray; c.material.depthWrite = p.xray < 0.5; }
    this.retractor.visible = p.open > 0.05;
    for (const c of this.retractor.children) if (c.userData.side) c.position.x = c.userData.side * (0.012 + 0.05 * p.open);
    for (const k of ['lung_r', 'lung_l']) setOpacity(this.m[k], 0.45 - 0.15 * p.open);
    this.bypass.visible = p.bypass > 0.02;
    for (const c of this.bypass.children) setOpacity(c, 0.9 * p.bypass);
    for (const k of REMOVED) { setOpacity(this.m[k], p.vent); this.m[k].position.z = (1 - p.vent) * 0.06; }
    this.cuffs.visible = p.cuffs > 0.02;
    this.cuffs.scale.setScalar(Math.max(0.001, p.cuffs));
    for (const g of this.gr.children) { g.visible = p.grafts > 0.01; g.geometry.setDrawRange(0, Math.floor(g.userData.count * p.grafts / 3) * 3); }
    this.dev.visible = p.device > 0.01;
    this.dev.position.copy(anchors().centre).add(new THREE.Vector3(0, 0.02 * (1 - p.device), 0.16 * (1 - p.device)));
    this.dl.visible = p.dl > 0.5;
    this.wires.visible = p.wires > 0.5;
    this.flow.points.visible = p.run > 0.5;
  },

  goto(i, ctx = this.ctx) {
    this.step = Math.max(0, Math.min(STEPS.length - 1, i));
    const s = STEPS[this.step];
    this.target = { ...P0, ...s.set };
    if (reducedMotion) { this.p = { ...this.target }; this.apply(); }
    ctx?.eng.fly(this.poses[s.pose]);
    ctx?.caption(`${this.step + 1}. ${s.title}: ${s.caption}`);
    const list = $('sg-steps');
    if (list) for (const [k, li] of [...list.children].entries()) li.classList.toggle('current', k === this.step), li.classList.toggle('done', k < this.step);
    if ($('sg-next')) $('sg-next').disabled = this.step === STEPS.length - 1;
    if ($('sg-prev')) $('sg-prev').disabled = this.step === 0;
  },

  enter(ctx) {
    this.ctx = ctx;
    $('sg-steps').innerHTML = STEPS.map((s, i) => `<li><button type="button" class="link-btn" data-i="${i}">${s.title}</button></li>`).join('');
    $('sg-steps').addEventListener('click', (e) => { const i = e.target.closest('button')?.dataset.i; if (i != null) { this.playing = false; this.goto(+i); } });
    $('sg-next').addEventListener('click', () => { this.playing = false; this.goto(this.step + 1); });
    $('sg-prev').addEventListener('click', () => { this.playing = false; this.goto(this.step - 1); });
    $('sg-play').addEventListener('click', () => { this.playing = !this.playing; this.timer = 0; if (this.playing && this.step === STEPS.length - 1) this.goto(0); $('sg-play').textContent = this.playing ? 'Pause' : 'Play all'; });
    this.goto(this.step);
  },
  exit(ctx) { this.playing = false; ctx.caption(''); },

  update(dt) {
    const k = Math.min(1, dt * 1.6);
    let moving = false;
    for (const key of Object.keys(this.p)) {
      const d = this.target[key] - this.p[key];
      if (Math.abs(d) > 1e-3) { this.p[key] += d * k; moving = true; } else this.p[key] = this.target[key];
    }
    if (moving) this.apply();
    if (this.p.run > 0.5 && !reducedMotion) {
      this.ang = (this.ang || 0) + dt * 2.4;
      this.dev.userData.spin(this.ang, this.ang);
      this.flow.update(dt, (p) => ({ body: 0.2, right: 0.07, left: 0.07, lung: 0.09 }[p.group]));
    }
    if (this.playing) {
      this.timer += dt;
      if (this.timer > 6.5) {
        this.timer = 0;
        if (this.step < STEPS.length - 1) this.goto(this.step + 1);
        else { this.playing = false; if ($('sg-play')) $('sg-play').textContent = 'Play all'; }
      }
    }
  },

  tour: STEPS.filter((_, i) => [1, 3, 6, 8].includes(i)).map((s) => ({ caption: null, pose: null, run(scene) { scene.goto(STEPS.indexOf(s)); } })),
};
