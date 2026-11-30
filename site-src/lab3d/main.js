// CardiaNova 3D lab: one renderer, eight scenes, a guided tour and image export.
// Build: npm install && npm run build:3d   ->   docs/assets/lab3d.bundle.js
import { createEngine, reducedMotion } from './engine.js';
import { anatomy } from './anatomy.js';
import pump from './scenes/pump.js';
import exploded from './scenes/exploded.js';
import native from './scenes/native.js';
import chest from './scenes/chest.js';
import flow from './scenes/flow.js';
import system from './scenes/system.js';
import ideas from './scenes/ideas.js';
import surgery from './scenes/surgery.js';

const SCENES = [pump, exploded, native, chest, flow, system, ideas, surgery];
const $ = (id) => document.getElementById(id);

const stage = $('stage');
let eng;
try {
  eng = createEngine(stage);
} catch (e) {
  stage.innerHTML = '<p class="note" style="padding:24px">The 3D lab needs WebGL, which this browser has turned off. The <a href="simulator.html">simulator</a> runs the same model in 2D.</p>';
  throw e;
}

// ------------------------------------------------------------------ UI helpers
const info = $('info-card');
function showInfo(pick) {
  if (!pick) { info.hidden = true; return; }
  info.querySelector('h3').textContent = pick.name;
  info.querySelector('p').textContent = pick.info || '';
  info.hidden = false;
}
info.querySelector('button').addEventListener('click', () => { info.hidden = true; });
const cap = $('stage-caption');
function caption(text) { cap.textContent = text || ''; cap.hidden = !text; }
const loading = $('stage-loading');
function busy(text) { loading.textContent = text || ''; loading.hidden = !text; }

const ctx = {
  eng, anatomy, showInfo, caption,
  set onPick(fn) { ctx._pick = fn; },
  get onPick() { return ctx._pick; },
};
eng.onPick = (pick, hit) => { showInfo(pick); ctx._pick?.(pick, hit); };

// ------------------------------------------------------------------ tabs
const tabs = $('lab-tabs');
tabs.innerHTML = SCENES.map((s, i) => `<button role="tab" type="button" id="tab-${s.id}" aria-selected="false" aria-controls="stage" tabindex="-1"><span class="n">${i + 1}</span>${s.title}</button>`).join('');
let current = null;
const built = new Set();

async function open(id, { fly = true, fromTour = false } = {}) {
  const s = SCENES.find((x) => x.id === id) || SCENES[0];
  if (!fromTour) stopTour();
  if (current && current !== s) current.exit?.(ctx);
  ctx._pick = null;
  showInfo(null);
  if (!fromTour) caption('');
  for (const b of tabs.children) { const on = b.id === `tab-${s.id}`; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; }
  $('scene-title').textContent = s.title;
  $('scene-blurb').textContent = s.blurb;
  current = s;
  eng.current = null;
  if (!built.has(s.id)) {
    if (s.needsAnatomy && !anatomy.light) {
      busy('Loading the anatomy (3 MB)…');
      try { await anatomy.loadLight(); } catch (e) { busy('The anatomy files could not load. Check your connection and reload.'); throw e; }
    }
    busy('Building the scene…');
    await new Promise((r) => setTimeout(r, 20));
    s.build(ctx);
    built.add(s.id);
    busy('');
  }
  if (current !== s) return;   // another tab was chosen while this one loaded
  $('scene-panel').innerHTML = s.panel;
  eng.setUnits(s.units || 'm');
  eng.show(s.scene);
  s.enter?.(ctx);
  eng.show(s.scene);           // a scene may swap its THREE.Scene in enter (Ideas)
  eng.current = s;
  if (fly) eng.fly(s.home, 0);
  if (!fromTour) history.replaceState(null, '', `#${s.id}`);
}
tabs.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) open(b.id.slice(4)); });
tabs.addEventListener('keydown', (e) => {
  const i = SCENES.indexOf(current);
  const n = e.key === 'ArrowRight' ? (i + 1) % SCENES.length : e.key === 'ArrowLeft' ? (i + SCENES.length - 1) % SCENES.length : null;
  if (n == null) return;
  e.preventDefault();
  open(SCENES[n].id).then(() => $(`tab-${SCENES[n].id}`).focus());
});

// ------------------------------------------------------------------ toolbar
$('tb-labels').addEventListener('click', (e) => {
  const on = e.currentTarget.getAttribute('aria-pressed') !== 'true';
  e.currentTarget.setAttribute('aria-pressed', String(on));
  eng.setLabels(on);
});
$('tb-reset').addEventListener('click', () => { if (current) eng.fly(current.home); });
$('tb-image').addEventListener('click', async () => {
  const blob = await eng.snapshot(2);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `cardianova-${current?.id || '3d'}.png`;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
});
$('tb-detail').addEventListener('click', async (e) => {
  const b = e.currentTarget;
  if (anatomy.detail) return;
  b.disabled = true; b.textContent = 'Loading detail…';
  try {
    if (!anatomy.light) await anatomy.loadLight();
    await anatomy.loadDetail();
    for (const s of SCENES) if (built.has(s.id)) s.addDetail?.();
    b.textContent = 'High detail on';
    b.setAttribute('aria-pressed', 'true');
    if (current?.id === 'chest') $('ch-detail-note') && ($('ch-detail-note').textContent = '');
  } catch {
    b.disabled = false; b.textContent = 'High detail';
  }
});

// ------------------------------------------------------------------ guided tour
let tour = null;
function stopTour() {
  if (!tour) return;
  clearTimeout(tour.timer);
  tour = null;
  $('tb-tour').textContent = 'Play tour';
  $('tb-tour').setAttribute('aria-pressed', 'false');
  caption('');
}
const STEP_S = reducedMotion ? 9 : 8;
async function runTour(i) {
  if (!tour) return;
  const steps = tour.steps;
  if (i >= steps.length) { stopTour(); caption('That’s the tour. Pick any scene to explore it yourself.'); setTimeout(() => { if (!tour) caption(''); }, 5000); return; }
  const { scene, step } = steps[i];
  if (current !== scene) await open(scene.id, { fly: false, fromTour: true });
  if (!tour) return;
  let pose = null;
  if (step.pose === 'close') pose = scene.close || scene.home;
  else if (step.pose === 'home') pose = scene.home;
  else if (step.pose && typeof step.pose === 'object') pose = step.pose;
  if (pose) eng.fly(pose, 1.6);
  else if (i === 0 || steps[i - 1].scene !== scene) eng.fly(scene.home, 1.6);
  step.run?.(scene, ctx);            // after the default move, so a scene's own camera move wins
  if (step.caption) caption(`${scene.title}: ${step.caption}`);
  tour.timer = setTimeout(() => runTour(i + 1), STEP_S * 1000);
}
$('tb-tour').addEventListener('click', () => {
  if (tour) { stopTour(); return; }
  tour = { steps: SCENES.flatMap((s) => (s.tour || []).map((step) => ({ scene: s, step }))) };
  $('tb-tour').textContent = 'Stop tour';
  $('tb-tour').setAttribute('aria-pressed', 'true');
  runTour(0);
});
eng.onUserInput = () => { if (tour) stopTour(); };

// For automated checks and screenshots: window.cardianovaLab.open('chest'), .scene('chest').setPeel(4)
window.cardianovaLab = { open, scene: (id) => SCENES.find((s) => s.id === id), eng };

// ------------------------------------------------------------------ start
eng.start();
const fromHash = location.hash.slice(1);
open(SCENES.some((s) => s.id === fromHash) ? fromHash : 'pump');
addEventListener('hashchange', () => { const h = location.hash.slice(1); if (h && h !== current?.id && SCENES.some((s) => s.id === h)) open(h); });
