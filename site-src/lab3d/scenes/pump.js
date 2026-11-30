// Scene 1: the pump cutaway driven live by the 0D model (the original 3D page).
import * as THREE from 'three';
import { BALANCE_LABEL, LAP_CONGESTION, RAP_CONGESTION, SCENARIOS, T0, build, simulate } from '../../../docs/assets/model.js';
import { lineChart } from '../../../docs/assets/chart.js';
import { makeDevice, DEV, LEFT, RIGHT } from '../device.js';
import { dotSprite } from '../particles.js';
import { reducedMotion, standardLights } from '../engine.js';

const SLOW = 40, SHIFT_SCALE = 6;
const $ = (id) => document.getElementById(id);

export default {
  id: 'pump',
  title: 'Pump cutaway',
  blurb: 'The single maglev rotor, cut open. The circulation model drives every frame: rotor speed, axial shift and the flow through each side.',
  home: { pos: [-135, 62, 128], target: [0, 0, 0], min: 50, max: 320 },
  units: 'mm',
  panel: `
    <p class="num" id="h-time" style="margin:0">0.0 s</p>
    <div class="readouts">
      <div class="readout" id="h-lap"><span class="label">Left atrium</span><span class="value">–</span><span class="unit">mmHg</span></div>
      <div class="readout" id="h-rap"><span class="label">Right atrium</span><span class="value">–</span><span class="unit">mmHg</span></div>
      <div class="readout" id="h-ql"><span class="label">Left pump flow</span><span class="value">–</span><span class="unit">L/min</span></div>
      <div class="readout" id="h-qr"><span class="label">Right pump flow</span><span class="value">–</span><span class="unit">L/min</span></div>
      <div class="readout" id="h-rpml"><span class="label">Left impeller</span><span class="value">–</span><span class="unit">rpm</span></div>
      <div class="readout" id="h-rpmr"><span class="label">Right impeller</span><span class="value">–</span><span class="unit">rpm</span></div>
    </div>
    <p id="h-note" class="warn-note" aria-live="polite"></p>
    <div id="chart3d"></div>
    <div class="legend"><span><i style="background:var(--left)"></i>Left atrium</span><span><i style="background:var(--right)"></i>Right atrium</span></div>
    <div class="transport">
      <button class="btn" type="button" id="play">Pause</button>
      <input type="range" id="scrub" min="0" max="360" step="0.1" value="0" aria-label="Simulation time">
    </div>
    <label class="field">Playback<select id="speed"><option value="2">2×</option><option value="8" selected>8×</option><option value="24">24×</option></select></label>
    <label class="field">Disturbance at 60 s<select id="scenario"></select></label>
    <label class="field">Control strategy<select id="balance"></select></label>
    <p class="note" id="balance-note" hidden>In the feedback strategies each impeller gets its own speed, as if on separate rotors.</p>
    <p class="note">Rotation slowed 40×; axial shift drawn 6× larger. Particle speed follows each side’s flow.</p>`,

  build(ctx) {
    const scene = new THREE.Scene();
    standardLights(scene, 100);
    const dev = makeDevice({ cutaway: true });
    dev.rotation.z = -Math.PI / 2;
    scene.add(dev);
    const L = (t, pos, cls) => { const o = ctx.eng.label(t, cls); o.position.copy(pos); dev.add(o); return o; };
    L('From left atrium', new THREE.Vector3(0, -38, 0), 'left');
    L('To aorta', new THREE.Vector3(-47, DEV.L_OUT_Y, DEV.L_OUT_Z), 'left');
    L('From right atrium', new THREE.Vector3(0, 34, 0), 'right');
    L('To pulmonary artery', new THREE.Vector3(47, DEV.R_OUT_Y, DEV.R_OUT_Z), 'right');
    L('Stator and magnetic bearing', new THREE.Vector3(-26, 0, -22));
    this.shiftLabel = L('Axial shift 0.00 mm', new THREE.Vector3(30, -24, 18), 'quiet').element;

    const makeStream = (isL, count) => {
      const p = {
        count, s: new Float32Array(count), jit: new Float32Array(count * 3),
        inY0: isL ? -34 : 30, inY1: isL ? -7 : 5, rEye: isL ? 5 : 3, rTip: isL ? 21 : 14,
        planeY: isL ? -3.5 : 3, outY: isL ? DEV.L_OUT_Y : DEV.R_OUT_Y, outZ: isL ? DEV.L_OUT_Z : DEV.R_OUT_Z,
        phiOut: isL ? Math.PI / 2 : -Math.PI / 2, outDir: isL ? -1 : 1,
      };
      for (let i = 0; i < count; i++) { p.s[i] = Math.random(); for (let k = 0; k < 3; k++) p.jit[3 * i + k] = k ? Math.random() * 2 - 1 : Math.random(); }
      p.geo = new THREE.BufferGeometry();
      p.geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
      dev.add(new THREE.Points(p.geo, new THREE.PointsMaterial({ color: isL ? LEFT : RIGHT, size: isL ? 2 : 1.8, map: dotSprite(), transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending })));
      return p;
    };
    this.streams = { L: makeStream(true, 520), R: makeStream(false, 420) };
    this.dev = dev;
    this.scene = scene;
    this.state = { balance: 'axial', scenario: 'svr', speed: 8, playing: !reducedMotion, t: 0, run: null };
    this.ang = [0, 0];
    this.recompute();
  },

  placeStream(p, shiftY) {
    const pos = p.geo.attributes.position.array;
    for (let i = 0; i < p.count; i++) {
      const s = p.s[i], a = p.jit[3 * i], b = p.jit[3 * i + 1], c = p.jit[3 * i + 2];
      let x, y, z;
      if (s < 0.33) {
        const u = s / 0.33, r = p.rEye * 0.85 * Math.sqrt(a), th = a * 40;
        x = r * Math.cos(th); z = r * Math.sin(th); y = p.inY0 + (p.inY1 + shiftY - p.inY0) * u;
      } else if (s < 0.72) {
        const u = (s - 0.33) / 0.39, r = p.rEye + (p.rTip - p.rEye) * u + b * 0.8;
        const phi = p.phiOut - (1 - u) * (Math.PI * 1.7 + a * 1.2);
        x = r * Math.cos(phi); z = r * Math.sin(phi); y = p.planeY + shiftY + c * 1.4;
      } else {
        const u = (s - 0.72) / 0.28;
        x = p.outDir * 44 * u + b * 0.6; y = p.outY + c * 2.2 * (1 - 0.3 * u); z = p.outZ + b * 2.2;
      }
      pos[3 * i] = x; pos[3 * i + 1] = y; pos[3 * i + 2] = z;
    }
    p.geo.attributes.position.needsUpdate = true;
  },

  recompute() {
    const st = this.state;
    const sc = SCENARIOS.find((s) => s.id === st.scenario);
    st.run = simulate(build(st.balance), sc, { sampleDt: 0.05 });
    st.t = 0;
    this.lastChart = -1;
    if ($('scrub')) $('scrub').max = String(sc.t_end);
  },

  sample(key) {
    const r = this.state.run, i = Math.min(r.t.length - 2, Math.floor(this.state.t / 0.05));
    const f = Math.min(1, Math.max(0, (this.state.t - r.t[i]) / 0.05));
    return r[key][i] + (r[key][i + 1] - r[key][i]) * f;
  },

  enter(ctx) {
    const st = this.state;
    $('scenario').innerHTML = SCENARIOS.map((s) => `<option value="${s.id}">${s.name}</option>`).join('');
    $('scenario').value = st.scenario;
    $('balance').innerHTML = Object.entries(BALANCE_LABEL).map(([k, v]) => `<option value="${k}">${v}</option>`).join('');
    $('balance').value = st.balance;
    $('speed').value = String(st.speed);
    $('scrub').max = String(st.run.t[st.run.t.length - 1]);
    const setPlaying = (on) => {
      st.playing = on;
      $('play').textContent = on ? 'Pause' : (st.t >= st.run.t[st.run.t.length - 1] ? 'Replay' : 'Play');
    };
    this.setPlaying = setPlaying;
    $('play').addEventListener('click', () => {
      if (!st.playing && st.t >= st.run.t[st.run.t.length - 1]) st.t = 0;
      setPlaying(!st.playing);
    });
    $('scrub').addEventListener('input', (e) => { st.t = +e.target.value; this.lastChart = -1; });
    $('speed').addEventListener('change', (e) => { st.speed = +e.target.value; });
    $('scenario').addEventListener('change', (e) => { st.scenario = e.target.value; this.recompute(); setPlaying(true); });
    $('balance').addEventListener('change', (e) => {
      st.balance = e.target.value;
      $('balance-note').hidden = !['speed', 'printed', 'pi'].includes(st.balance);
      this.recompute(); setPlaying(true);
    });
    setPlaying(st.playing);
    this.lastChart = -1;
  },

  setScenario(id, balance) {
    this.state.scenario = id;
    if (balance) this.state.balance = balance;
    this.recompute();
    if ($('scenario')) { $('scenario').value = id; $('balance').value = this.state.balance; }
    this.setPlaying?.(true);
  },

  update(dt) {
    const st = this.state;
    const end = st.run.t[st.run.t.length - 1];
    if (st.playing) { st.t += dt * st.speed; if (st.t >= end) { st.t = end; this.setPlaying?.(false); } }
    const v = { LAP: this.sample('LAP'), RAP: this.sample('RAP'), QL: this.sample('Q_L'), QR: this.sample('Q_R'), rpmL: this.sample('rpm_L'), rpmR: this.sample('rpm_R'), x: this.sample('x_mm') };
    this.hud(v);
    const shiftY = v.x * SHIFT_SCALE;
    this.dev.userData.shift(shiftY);
    const spin = reducedMotion ? 0 : 1;
    this.ang[0] += spin * (v.rpmL / 60) * 2 * Math.PI * dt / SLOW;
    this.ang[1] += spin * (v.rpmR / 60) * 2 * Math.PI * dt / SLOW;
    this.dev.userData.spin(this.ang[0], this.ang[1]);
    for (const [k, q] of [['L', v.QL], ['R', v.QR]]) {
      const p = this.streams[k];
      const ds = spin * 0.12 * (q / 5) * dt;
      for (let i = 0; i < p.count; i++) p.s[i] = (((p.s[i] + ds) % 1) + 1) % 1;
      this.placeStream(p, shiftY);
    }
  },

  hud(v) {
    const st = this.state;
    if (!$('h-lap')) return;
    const fmt = (x, lo, hi, wl, wh) => (x > hi || x < lo ? 'bad' : x > wh || x < wl ? 'warn' : 'good');
    const ro = (id, x, d, s) => { const el = $(id); el.querySelector('.value').textContent = x.toFixed(d); if (s) el.dataset.state = s; else delete el.dataset.state; };
    ro('h-lap', v.LAP, 1, fmt(v.LAP, 1, LAP_CONGESTION, 3, 15));
    ro('h-rap', v.RAP, 1, fmt(v.RAP, 1, RAP_CONGESTION, 2, 12));
    ro('h-ql', v.QL, 2, v.QL < 0 ? 'bad' : v.QL < 4 ? 'warn' : 'good');
    ro('h-qr', v.QR, 2, v.QR < 0 ? 'bad' : v.QR < 4 ? 'warn' : 'good');
    ro('h-rpml', v.rpmL, 0); ro('h-rpmr', v.rpmR, 0);
    $('h-time').textContent = `${st.t.toFixed(1)} s ${st.t < T0 ? '· before the disturbance' : '· after the disturbance'}`;
    const xs = Math.abs(v.x) < 0.005 ? '0.00' : `${v.x > 0 ? '+' : '−'}${Math.abs(v.x).toFixed(2)}`;
    this.shiftLabel.textContent = `Axial shift ${xs} mm (drawn ${SHIFT_SCALE}× larger)`;
    $('scrub').value = String(st.t);
    const notes = [];
    if (v.QL < 0 || v.QR < 0) notes.push('Blood is flowing backward through the stopped pump.');
    if (v.LAP > LAP_CONGESTION) notes.push('Left atrial pressure is past the congestion line.');
    if (v.LAP < 1 || v.RAP < 1) notes.push('An atrium is in suction against the inflow.');
    if (Math.abs(v.x) >= 0.499) notes.push('The rotor has hit its axial travel limit.');
    $('h-note').textContent = notes.join(' ');
    if (Math.abs(st.t - this.lastChart) >= 0.4 || this.lastChart < 0) {
      this.lastChart = st.t;
      const r = st.run;
      lineChart($('chart3d'), {
        title: 'Atrial pressures', unit: 'mmHg', xMax: r.t[r.t.length - 1], yMin: 0, yMax: 30, width: 320, height: 170,
        series: [{ x: r.t, y: r.LAP, color: 'var(--left)', width: 1.6 }, { x: r.t, y: r.RAP, color: 'var(--right)', width: 1.6 }],
        limits: [{ y: LAP_CONGESTION, label: 'congestion', color: 'var(--bad)' }, { y: 1, label: 'suction', color: 'var(--warn)' }],
        events: [{ x: T0 }, { x: st.t, label: `${st.t.toFixed(0)} s` }],
      });
    }
  },

  tour: [
    { caption: 'One rotor, two impellers. The big left impeller feeds the body, the small right one feeds the lungs.', pose: 'home' },
    { caption: 'Systemic resistance jumps at 60 s. Watch the rotor slide sideways and rebalance the two sides on its own.', pose: { pos: [0, 40, 160], target: [0, 0, 0] }, run(s) { s.setScenario('svr', 'axial'); s.state.speed = 24; } },
  ],
};
