// Shared renderer, camera, labels, picking and image export for every scene in the 3D lab.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CSS2DRenderer, CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

export const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const ease = (u) => (u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2);

export function createEngine(stage) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: false });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
  renderer.setClearColor(0x15181d);
  renderer.localClippingEnabled = true;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.92;
  stage.prepend(renderer.domElement);

  const labelRenderer = new CSS2DRenderer();
  labelRenderer.domElement.className = 'labels-layer';
  stage.appendChild(labelRenderer.domElement);

  const pmrem = new THREE.PMREMGenerator(renderer);
  const envMap = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

  const camera = new THREE.PerspectiveCamera(38, 1, 0.01, 50);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;

  const eng = {
    renderer, camera, controls, envMap, stage, labelRenderer,
    scene: null, fovWide: 38, fovTall: 50,
    labelsOn: true,
    flight: null,
  };

  function resize() {
    const w = stage.clientWidth, h = stage.clientHeight;
    renderer.setSize(w, h, false);
    labelRenderer.setSize(w, h);
    camera.aspect = w / h;
    camera.fov = camera.aspect < 1 ? eng.fovTall : eng.fovWide;
    camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(stage);
  eng.resize = resize;

  // ---------------------------------------------------------------- camera moves
  // pose = { pos: [x,y,z], target: [x,y,z], min?, max? }  (scene units)
  eng.fly = (pose, seconds = 1.4) => {
    const to = { pos: new THREE.Vector3(...pose.pos), target: new THREE.Vector3(...pose.target) };
    if (pose.min != null) controls.minDistance = pose.min;
    if (pose.max != null) controls.maxDistance = pose.max;
    if (reducedMotion || seconds <= 0) {
      camera.position.copy(to.pos); controls.target.copy(to.target); eng.flight = null; return;
    }
    eng.flight = { from: { pos: camera.position.clone(), target: controls.target.clone() }, to, t: 0, dur: seconds };
  };
  function stepFlight(dt) {
    const f = eng.flight;
    if (!f) return;
    f.t = Math.min(1, f.t + dt / f.dur);
    const u = ease(f.t);
    camera.position.lerpVectors(f.from.pos, f.to.pos, u);
    controls.target.lerpVectors(f.from.target, f.to.target, u);
    if (f.t >= 1) eng.flight = null;
  }
  controls.addEventListener('start', () => { eng.flight = null; eng.onUserInput?.(); });

  // ---------------------------------------------------------------- labels
  eng.label = (text, cls = '') => {
    const el = document.createElement('div');
    el.className = `pump-label ${cls}`;
    el.textContent = text;
    const obj = new CSS2DObject(el);
    obj.userData.isLabel = true;
    return obj;
  };
  eng.setLabels = (on) => { eng.labelsOn = on; labelRenderer.domElement.hidden = !on; };

  // ---------------------------------------------------------------- picking
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const tip = document.createElement('div');
  tip.className = 'pick-tip';
  tip.hidden = true;
  stage.appendChild(tip);
  function pickAt(clientX, clientY) {
    if (!eng.scene) return null;
    const r = renderer.domElement.getBoundingClientRect();
    ndc.set(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const objs = [];
    eng.scene.traverseVisible((o) => { if (o.isMesh && o.userData.pick) objs.push(o); });
    for (const hit of ray.intersectObjects(objs, false)) {
      const m = hit.object.material;
      if (m.opacity < 0.2 || hit.object.userData.noPick) continue;
      // respect clipping planes: skip hits on the clipped-away side
      const planes = m.clippingPlanes || [];
      if (planes.some((p) => p.distanceToPoint(hit.point) < 0)) continue;
      return hit;
    }
    return null;
  }
  let hoverRaf = 0;
  renderer.domElement.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse' || e.buttons) { tip.hidden = true; return; }
    cancelAnimationFrame(hoverRaf);
    hoverRaf = requestAnimationFrame(() => {
      const hit = pickAt(e.clientX, e.clientY);
      if (!hit) { tip.hidden = true; return; }
      const r = stage.getBoundingClientRect();
      tip.textContent = hit.object.userData.pick.name;
      tip.style.left = `${e.clientX - r.left + 14}px`;
      tip.style.top = `${e.clientY - r.top + 12}px`;
      tip.hidden = false;
    });
  });
  renderer.domElement.addEventListener('pointerleave', () => { tip.hidden = true; });
  let down = null;
  renderer.domElement.addEventListener('pointerdown', (e) => { down = [e.clientX, e.clientY]; });
  renderer.domElement.addEventListener('pointerup', (e) => {
    if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 6) return;
    const hit = pickAt(e.clientX, e.clientY);
    eng.onPick?.(hit ? hit.object.userData.pick : null, hit);
  });

  // ---------------------------------------------------------------- loop
  let last = performance.now();
  function frame() {
    const now = performance.now();
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    stepFlight(dt);
    if (eng.scene) {
      eng.current?.update?.(dt);
      controls.update();
      renderer.render(eng.scene, camera);
      if (eng.labelsOn) labelRenderer.render(eng.scene, camera);
    }
    requestAnimationFrame(frame);
  }
  eng.start = () => { resize(); requestAnimationFrame(frame); };

  // Scenes are built in millimetres (device close-ups) or metres (anatomy)
  eng.setUnits = (u) => {
    camera.near = u === 'mm' ? 1 : 0.004;
    camera.far = u === 'mm' ? 4000 : 30;
    camera.updateProjectionMatrix();
  };

  eng.show = (scene) => {
    if (eng.scene) eng.scene.traverse((o) => { if (o.isCSS2DObject) o.element.style.display = 'none'; });
    eng.scene = scene;
    scene.environment = scene.environment ?? envMap;
    scene.traverse((o) => { if (o.isCSS2DObject) o.element.style.display = ''; });
    // CSS2D elements of hidden scenes must leave the layer, or they linger on screen
    for (const el of [...labelRenderer.domElement.children]) el.remove();
  };

  // ---------------------------------------------------------------- image export (labels drawn in)
  eng.snapshot = async (scale = 2) => {
    const w = stage.clientWidth, h = stage.clientHeight;
    const prev = renderer.getPixelRatio();
    renderer.setPixelRatio(scale);
    renderer.setSize(w, h, false);
    renderer.render(eng.scene, camera);
    const c = document.createElement('canvas');
    c.width = w * scale; c.height = h * scale;
    const g = c.getContext('2d');
    g.drawImage(renderer.domElement, 0, 0);
    if (eng.labelsOn) {
      g.scale(scale, scale);
      g.font = '600 13px "Titillium Web", system-ui, sans-serif';
      const v = new THREE.Vector3();
      eng.scene.traverseVisible((o) => {
        if (!o.isCSS2DObject || o.element.style.display === 'none' || !o.element.textContent) return;
        o.getWorldPosition(v).project(camera);
        if (v.z > 1 || Math.abs(v.x) > 1.05 || Math.abs(v.y) > 1.05) return;
        const x = (v.x + 1) / 2 * w, y = (1 - v.y) / 2 * h;
        const text = o.element.textContent, tw = g.measureText(text).width;
        const border = getComputedStyle(o.element).borderLeftColor;
        g.fillStyle = 'rgba(21,24,29,0.82)';
        g.fillRect(x - tw / 2 - 8, y - 11, tw + 16, 22);
        g.fillStyle = border; g.fillRect(x - tw / 2 - 8, y - 11, 3, 22);
        g.fillStyle = getComputedStyle(o.element).color;
        g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText(text, x + 1, y + 1);
      });
    }
    renderer.setPixelRatio(prev);
    resize();
    return new Promise((res) => c.toBlob(res, 'image/png'));
  };

  return eng;
}

// Pickable helper: attach a name and a short explanation to a mesh.
export function pickable(mesh, name, info = '') {
  mesh.userData.pick = { name, info };
  return mesh;
}

export function standardLights(scene, scale = 1) {
  scene.add(new THREE.HemisphereLight(0xe8eef6, 0x23262c, 0.8));
  const key = new THREE.DirectionalLight(0xffffff, 1.8);
  key.position.set(-0.6 * scale, 1.2 * scale, 1.4 * scale);
  scene.add(key, key.target);
  const fill = new THREE.DirectionalLight(0xbfd0ff, 0.7);
  fill.position.set(1.2 * scale, 0.2 * scale, -0.8 * scale);
  scene.add(fill);
  return { key, fill };
}
