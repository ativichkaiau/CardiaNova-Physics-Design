// CardiaNova 3D pump cutaway, driven by the same 0D model as the 2D simulator.
// Build: npm install && npm run build:3d   ->   docs/assets/pump3d.bundle.js
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CSS2DRenderer, CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { BALANCE_LABEL, LAP_CONGESTION, RAP_CONGESTION, SCENARIOS, T0, build, simulate } from '../docs/assets/model.js';
import { lineChart } from '../docs/assets/chart.js';

const $ = (id) => document.getElementById(id);
const SLOW = 40;            // visual rotation is slowed this many times
const SHIFT_SCALE = 6;      // axial shift drawn this many times larger (1 scene unit = 1 mm)
const LEFT = 0xff8a5b, RIGHT = 0x5cb8ff;

// ------------------------------------------------------------------ scene
const stage = $('stage');
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
} catch (e) {
  stage.innerHTML = '<p class="note" style="padding:24px">This page needs WebGL, which your browser has turned off. The <a href="simulator.html">2D simulator</a> runs the same model.</p>';
  throw e;
}
renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
renderer.setClearColor(0x15181d);
stage.appendChild(renderer.domElement);
const labels = new CSS2DRenderer();
labels.domElement.className = 'labels-layer';
stage.appendChild(labels.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(38, 1, 1, 1000);
camera.position.set(-105, 48, 98);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.target.set(0, 0, 0);
controls.minDistance = 50;
controls.maxDistance = 260;

scene.add(new THREE.HemisphereLight(0xdfe7f2, 0x1a1d22, 1.4));
const key = new THREE.DirectionalLight(0xffffff, 2.2);
key.position.set(-60, 80, 90);
scene.add(key);
const rim = new THREE.DirectionalLight(0x9fb4ff, 0.8);
rim.position.set(80, -30, -60);
scene.add(rim);

// The pump is built along +Y (its axis), then turned so the axis runs left to right on screen.
const pump = new THREE.Group();
pump.rotation.z = -Math.PI / 2;
scene.add(pump);

// Housing: a lathe of the side profile, cut away by a quarter so the inside shows
const profile = [[6, -34], [6, -15], [25, -15], [25, 3.5], [17, 6.5], [17, 12], [5, 12], [5, 30]]
  .map(([r, y]) => new THREE.Vector2(r, y));
const cutStart = Math.PI * 0.25, cutLength = Math.PI * 1.5;
const housing = new THREE.Mesh(
  new THREE.LatheGeometry(profile, 96, cutStart, cutLength),
  new THREE.MeshPhysicalMaterial({
    color: 0x9aa6b6, metalness: 0.6, roughness: 0.35, transparent: true, opacity: 0.2,
    side: THREE.DoubleSide, depthWrite: false,
  }),
);
pump.add(housing);
// Cut edges, drawn bright like a section line on an engineering drawing
const edgeMat = new THREE.LineBasicMaterial({ color: 0xc9d1dc, transparent: true, opacity: 0.85 });
for (const phi of [cutStart, cutStart + cutLength]) {
  const pts = profile.map((p) => new THREE.Vector3(p.x * Math.sin(phi), p.y, p.x * Math.cos(phi)));
  pump.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), edgeMat));
}

// Outlet volute tubes, tangent to each chamber
function tube(radius, from, to, color) {
  const dir = new THREE.Vector3().subVectors(to, from);
  const mesh = new THREE.Mesh(
    new THREE.CylinderGeometry(radius, radius, dir.length(), 32, 1, true),
    new THREE.MeshPhysicalMaterial({ color, metalness: 0.4, roughness: 0.4, transparent: true, opacity: 0.18, side: THREE.DoubleSide, depthWrite: false }),
  );
  mesh.position.copy(from).add(to).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  pump.add(mesh);
}
const L_OUT_Y = -8, L_OUT_Z = 21, R_OUT_Y = 8, R_OUT_Z = -14;
tube(4, new THREE.Vector3(0, L_OUT_Y, L_OUT_Z), new THREE.Vector3(-42, L_OUT_Y, L_OUT_Z), 0x9aa6b6);
tube(3.5, new THREE.Vector3(0, R_OUT_Y, R_OUT_Z), new THREE.Vector3(42, R_OUT_Y, R_OUT_Z), 0x9aa6b6);

// Stator ring (motor and magnetic bearing coils) around the waist
const stator = new THREE.Mesh(
  new THREE.TorusGeometry(27.5, 1.5, 14, 96),
  new THREE.MeshStandardMaterial({ color: 0xb87333, metalness: 0.6, roughness: 0.5, transparent: true, opacity: 0.32, depthWrite: false }),
);
stator.rotation.x = Math.PI / 2;
pump.add(stator);

// Rotor: hub with the left impeller on one face and the right impeller on the other
const rotor = new THREE.Group();
pump.add(rotor);
const metal = (color) => new THREE.MeshStandardMaterial({ color, metalness: 0.85, roughness: 0.28 });
const leftImp = new THREE.Group(), rightImp = new THREE.Group();
rotor.add(leftImp, rightImp);
const hub = new THREE.Mesh(new THREE.CylinderGeometry(21, 21, 3, 64), metal(0xc8ced6));
leftImp.add(hub);
const magnetRing = new THREE.Mesh(new THREE.TorusGeometry(21, 0.9, 10, 64), new THREE.MeshStandardMaterial({ color: 0x6b7280, metalness: 0.9, roughness: 0.3 }));
magnetRing.rotation.x = Math.PI / 2;
leftImp.add(magnetRing);

function blades(group, count, rIn, rOut, height, y, color) {
  const len = rOut - rIn;
  for (let i = 0; i < count; i++) {
    const th = (i / count) * Math.PI * 2;
    const b = new THREE.Mesh(new THREE.BoxGeometry(len, height, 1.1), metal(color));
    const rc = rIn + len / 2;
    b.position.set(Math.cos(th) * rc, y, Math.sin(th) * rc);
    b.rotation.y = -th + 0.38;   // backswept
    group.add(b);
  }
  const eye = new THREE.Mesh(new THREE.CylinderGeometry(rIn, rIn, height, 32), metal(0xaab2bd));
  eye.position.y = y;
  group.add(eye);
}
blades(leftImp, 7, 5, 20, 4, -3.5, 0xd9a27f);   // 20 mm left impeller
blades(rightImp, 6, 3, 12.5, 3, 3, 0x8fbbe0);   // 12.5 mm right impeller

// ------------------------------------------------------------------ labels
function label(text, pos, cls = '') {
  const el = document.createElement('div');
  el.className = `pump-label ${cls}`;
  el.textContent = text;
  const obj = new CSS2DObject(el);
  obj.position.copy(pos);
  pump.add(obj);
  return el;
}
label('From left atrium', new THREE.Vector3(0, -38, 0), 'left');
label('To aorta', new THREE.Vector3(-47, L_OUT_Y, L_OUT_Z), 'left');
label('From right atrium', new THREE.Vector3(0, 34, 0), 'right');
label('To pulmonary artery', new THREE.Vector3(47, R_OUT_Y, R_OUT_Z), 'right');
label('Stator and magnetic bearing', new THREE.Vector3(-26, 0, -22));
const shiftLabel = label('Axial shift 0.00 mm', new THREE.Vector3(30, -24, 18), 'quiet');

// ------------------------------------------------------------------ blood particles
function dotTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.4, 'rgba(255,255,255,0.6)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}
const sprite = dotTexture();

// One side's path: in along the axis, spiral out through the impeller, out through the volute
function makeStream(side, count) {
  const isL = side === 'L';
  const p = {
    count, s: new Float32Array(count), jit: new Float32Array(count * 3),
    inY0: isL ? -34 : 30, inY1: isL ? -7 : 5, rEye: isL ? 5 : 3, rTip: isL ? 21 : 14,
    planeY: isL ? -3.5 : 3, outY: isL ? L_OUT_Y : R_OUT_Y, outZ: isL ? L_OUT_Z : R_OUT_Z,
    phiOut: isL ? Math.PI / 2 : -Math.PI / 2, outDir: isL ? -1 : 1,
  };
  for (let i = 0; i < count; i++) {
    p.s[i] = Math.random();
    p.jit[3 * i] = Math.random(); p.jit[3 * i + 1] = Math.random() * 2 - 1; p.jit[3 * i + 2] = Math.random() * 2 - 1;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  const pts = new THREE.Points(geo, new THREE.PointsMaterial({
    color: isL ? LEFT : RIGHT, size: isL ? 2.0 : 1.8, map: sprite, transparent: true, opacity: 0.9,
    depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  pump.add(pts);
  p.geo = geo;
  p.points = pts;
  return p;
}
const streams = { L: makeStream('L', 520), R: makeStream('R', 420) };

function placeStream(p, shiftY) {
  const pos = p.geo.attributes.position.array;
  for (let i = 0; i < p.count; i++) {
    const s = p.s[i], a = p.jit[3 * i], b = p.jit[3 * i + 1], c = p.jit[3 * i + 2];
    let x, y, z;
    if (s < 0.33) {                       // inlet, along the axis
      const u = s / 0.33, r = p.rEye * 0.85 * Math.sqrt(a), th = a * 40;
      x = r * Math.cos(th); z = r * Math.sin(th);
      y = p.inY0 + (p.inY1 + shiftY - p.inY0) * u;
    } else if (s < 0.72) {                // spiral through the impeller
      const u = (s - 0.33) / 0.39;
      const r = p.rEye + (p.rTip - p.rEye) * u + b * 0.8;
      const phi = p.phiOut - (1 - u) * (Math.PI * 1.7 + a * 1.2);
      x = r * Math.cos(phi); z = r * Math.sin(phi);
      y = p.planeY + shiftY + c * 1.4;
    } else {                              // volute and outlet tube
      const u = (s - 0.72) / 0.28;
      x = p.outDir * 44 * u + b * 0.6;
      y = p.outY + c * 2.2 * (1 - 0.3 * u);
      z = p.outZ + b * 2.2;
    }
    pos[3 * i] = x; pos[3 * i + 1] = y; pos[3 * i + 2] = z;
  }
  p.geo.attributes.position.needsUpdate = true;
}

// ------------------------------------------------------------------ model playback
const state = { balance: 'axial', scenario: 'svr', speed: 8, playing: true, t: 0, run: null };
const scSel = $('scenario');
scSel.innerHTML = SCENARIOS.map((s) => `<option value="${s.id}">${s.name}</option>`).join('');
scSel.value = state.scenario;

function recompute() {
  const sc = SCENARIOS.find((s) => s.id === state.scenario);
  state.run = simulate(build(state.balance), sc, { sampleDt: 0.05 });
  state.t = 0;
  $('scrub').max = String(sc.t_end);
  drawChart(true);
}

function sample(key) {
  const r = state.run, i = Math.min(r.t.length - 2, Math.floor(state.t / 0.05));
  const f = Math.min(1, Math.max(0, (state.t - r.t[i]) / 0.05));
  return r[key][i] + (r[key][i + 1] - r[key][i]) * f;
}

const fmtState = (v, lo, hi, warnLo, warnHi) => (v > hi || v < lo ? 'bad' : v > warnHi || v < warnLo ? 'warn' : 'good');
function setRo(id, v, d, st) {
  const el = $(id);
  el.querySelector('.value').textContent = v.toFixed(d);
  if (st) el.dataset.state = st; else delete el.dataset.state;
}

let lastChart = -1;
function drawChart(force = false) {
  if (!force && Math.abs(state.t - lastChart) < 0.4) return;
  lastChart = state.t;
  const r = state.run;
  lineChart($('chart3d'), {
    title: 'Atrial pressures', unit: 'mmHg', xMax: r.t[r.t.length - 1], yMin: 0, yMax: 30, width: 320, height: 170,
    series: [{ x: r.t, y: r.LAP, color: 'var(--left)', width: 1.6 }, { x: r.t, y: r.RAP, color: 'var(--right)', width: 1.6 }],
    limits: [{ y: LAP_CONGESTION, label: 'congestion', color: 'var(--bad)' }, { y: 1, label: 'suction', color: 'var(--warn)' }],
    events: [{ x: T0 }, { x: state.t, label: `${state.t.toFixed(0)} s` }],
  });
}

function updateHud() {
  const LAP = sample('LAP'), RAP = sample('RAP'), QL = sample('Q_L'), QR = sample('Q_R');
  const rpmL = sample('rpm_L'), rpmR = sample('rpm_R'), x = sample('x_mm');
  setRo('h-lap', LAP, 1, fmtState(LAP, 1, LAP_CONGESTION, 3, 15));
  setRo('h-rap', RAP, 1, fmtState(RAP, 1, RAP_CONGESTION, 2, 12));
  setRo('h-ql', QL, 2, QL < 0 ? 'bad' : QL < 4 ? 'warn' : 'good');
  setRo('h-qr', QR, 2, QR < 0 ? 'bad' : QR < 4 ? 'warn' : 'good');
  setRo('h-rpml', rpmL, 0);
  setRo('h-rpmr', rpmR, 0);
  $('h-time').textContent = `${state.t.toFixed(1)} s ${state.t < T0 ? '· before the disturbance' : '· after the disturbance'}`;
  const xs = Math.abs(x) < 0.005 ? '0.00' : `${x > 0 ? '+' : '−'}${Math.abs(x).toFixed(2)}`;
  shiftLabel.textContent = `Axial shift ${xs} mm (drawn ${SHIFT_SCALE}× larger)`;
  $('scrub').value = String(state.t);
  const notes = [];
  if (QL < 0 || QR < 0) notes.push('Blood is flowing backward through the stopped pump.');
  if (LAP > LAP_CONGESTION) notes.push('Left atrial pressure is past the congestion line.');
  if (LAP < 1 || RAP < 1) notes.push('An atrium is in suction against the inflow.');
  if (Math.abs(x) >= 0.499) notes.push('The rotor has hit its axial travel limit.');
  $('h-note').textContent = notes.join(' ');
  return { QL, QR, rpmL, rpmR, x };
}

// ------------------------------------------------------------------ loop
let lastNow = performance.now();
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
let angL = 0, angR = 0;
function resize() {
  const w = stage.clientWidth, h = stage.clientHeight;
  renderer.setSize(w, h, false);
  labels.setSize(w, h);
  camera.aspect = w / h;
  camera.fov = camera.aspect < 1 ? 50 : 38;   // pull back on tall, narrow screens
  camera.updateProjectionMatrix();
}
new ResizeObserver(resize).observe(stage);

function frame() {
  const now = performance.now();
  const dt = Math.min(0.05, (now - lastNow) / 1000);
  lastNow = now;
  const end = state.run.t[state.run.t.length - 1];
  if (state.playing) {
    state.t += dt * state.speed;
    if (state.t >= end) { state.t = end; setPlaying(false); }
  }
  const v = updateHud();
  drawChart();
  const shiftY = v.x * SHIFT_SCALE;
  rotor.position.y = shiftY;
  const spin = reduced ? 0 : 1;
  angL += spin * (v.rpmL / 60) * 2 * Math.PI * dt / SLOW;
  angR += spin * (v.rpmR / 60) * 2 * Math.PI * dt / SLOW;
  leftImp.rotation.y = -angL;
  rightImp.rotation.y = -angR;
  // particles move at a rate set by each side's flow; negative flow runs them backward
  for (const [k, q] of [['L', v.QL], ['R', v.QR]]) {
    const p = streams[k];
    const ds = (reduced ? 0 : 1) * 0.12 * (q / 5) * dt;   // one full pass in about 8 s at 5 L/min
    for (let i = 0; i < p.count; i++) p.s[i] = (((p.s[i] + ds) % 1) + 1) % 1;
    placeStream(p, shiftY);
  }
  controls.update();
  renderer.render(scene, camera);
  labels.render(scene, camera);
  requestAnimationFrame(frame);
}

// ------------------------------------------------------------------ controls
function setPlaying(on) {
  state.playing = on;
  $('play').textContent = on ? 'Pause' : (state.t >= state.run.t[state.run.t.length - 1] ? 'Replay' : 'Play');
}
$('play').addEventListener('click', () => {
  if (!state.playing && state.t >= state.run.t[state.run.t.length - 1]) state.t = 0;
  setPlaying(!state.playing);
});
$('scrub').addEventListener('input', (e) => { state.t = +e.target.value; drawChart(true); });
$('speed').addEventListener('change', (e) => { state.speed = +e.target.value; });
scSel.addEventListener('change', () => { state.scenario = scSel.value; recompute(); setPlaying(true); });
$('balance').addEventListener('change', (e) => {
  state.balance = e.target.value;
  $('balance-note').hidden = !(state.balance === 'speed' || state.balance === 'printed');
  recompute();
  setPlaying(true);
});
$('balance').innerHTML = Object.entries(BALANCE_LABEL).map(([k, v]) => `<option value="${k}">${v}</option>`).join('');
$('balance').value = state.balance;

recompute();
resize();
setPlaying(!reduced);
requestAnimationFrame(frame);
