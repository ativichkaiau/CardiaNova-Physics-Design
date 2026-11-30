// Puts the device into the BodyParts3D chest and builds what connects it to the body:
// outflow grafts, the driveline, the belt with controller and batteries, and the blood paths.
import * as THREE from 'three';
import { anatomy } from './anatomy.js';
import { makeDevice } from './device.js';
import { pickable } from './engine.js';
import { OXY, DEOXY, blend, solid } from './particles.js';

const MM = 0.001;
let cache = null;

// Anchor points from the atlas: where the valves were is where the cuffs and grafts are sewn.
export function anchors() {
  if (cache) return cache;
  const c = (k) => anatomy.centroid(k);
  const M = c('v_mitral'), T = c('v_tricuspid'), A = c('v_aortic'), P = c('v_pulmonary');
  const mid = M.clone().add(T).multiplyScalar(0.5);
  const centre = mid.clone().add(new THREE.Vector3(0.0, -0.008, 0.006));
  const axis = T.clone().sub(M).normalize();                   // local +Y points to the right inflow
  cache = { M, T, A, P, centre, axis, LA: c('cav_la'), RA: c('cav_ra'), asc: c('asc_aorta'), trunk: c('pulm_trunk') };
  // Roll the device about its axis so the outlets point at the aortic and pulmonary roots
  const q0 = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis);
  const dev = makeDevice();
  let best = null;
  for (let i = 0; i < 72; i++) {
    const roll = (i / 72) * Math.PI * 2;
    const q = q0.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), roll));
    const w = (v) => v.clone().multiplyScalar(MM).applyQuaternion(q).add(centre);
    const score = w(dev.userData.outletL).distanceTo(A) + w(dev.userData.outletR).distanceTo(P)
      - 0.5 * w(dev.userData.drivelineStart).y;   // prefer the connector facing down
    if (!best || score < best.score) best = { score, q };
  }
  cache.quat = best.q;
  return cache;
}

export function toWorld(local) {
  const a = anchors();
  return local.clone().multiplyScalar(MM).applyQuaternion(a.quat).add(a.centre);
}

// The device placed in the chest (a new copy each call)
export function implantedDevice(opts = {}) {
  const a = anchors();
  const dev = makeDevice(opts);
  dev.scale.setScalar(MM);
  dev.quaternion.copy(a.quat);
  dev.position.copy(a.centre);
  return dev;
}

const graftMat = () => new THREE.MeshStandardMaterial({ color: 0xe8e1d0, roughness: 0.85, side: THREE.DoubleSide });

function tube(points, radius, mat, name, info) {
  const curve = new THREE.CatmullRomCurve3(points, false, 'centripetal');
  const m = new THREE.Mesh(new THREE.TubeGeometry(curve, 48, radius, 16, false), mat);
  m.userData.curve = curve;
  return pickable(m, name, info);
}

// Woven outflow grafts from the device outlets to the aorta and the pulmonary trunk
export function grafts() {
  const a = anchors();
  const dev = makeDevice();
  const oL = toWorld(dev.userData.outletL.clone().add(new THREE.Vector3(-7, 0, 0)));
  const oR = toWorld(dev.userData.outletR.clone().add(new THREE.Vector3(7, 0, 0)));
  const dL = toWorld(dev.userData.outletL.clone().add(new THREE.Vector3(-20, 0, 0)));
  const dR = toWorld(dev.userData.outletR.clone().add(new THREE.Vector3(20, 0, 0)));
  const g = new THREE.Group();
  const aortaTop = a.asc.clone().lerp(a.A, -0.2);
  const left = tube([oL, dL, a.A.clone().add(new THREE.Vector3(0, -0.006, 0.004)), a.A, aortaTop], 0.0055, graftMat(),
    'Left outflow graft', 'Woven polyester graft from the left outlet to the ascending aorta, sewn just above where the aortic valve was.');
  const right = tube([oR, dR, a.P.clone().add(new THREE.Vector3(0, -0.006, 0.004)), a.P, a.trunk], 0.005, graftMat(),
    'Right outflow graft', 'Graft from the right outlet to the pulmonary trunk. It carries a restrictor so the right side cannot over-pump the lungs.');
  g.add(left, right);
  g.userData = { left, right, oL, oR };
  return g;
}

// Skin lookups for the driveline exit and the belt
function skinRing(y, maxAbsX = 0.18) {
  const vs = anatomy.vertices('skin').filter((v) => Math.abs(v.y - y) < 0.008 && Math.abs(v.x) < maxAbsX);
  const xs = vs.map((v) => v.x), zs = vs.map((v) => v.z);
  return { cx: (Math.min(...xs) + Math.max(...xs)) / 2, cz: (Math.min(...zs) + Math.max(...zs)) / 2, rx: (Math.max(...xs) - Math.min(...xs)) / 2, rz: (Math.max(...zs) - Math.min(...zs)) / 2 };
}
function skinFront(x, y) {
  const vs = anatomy.vertices('skin').filter((v) => Math.abs(v.y - y) < 0.01 && Math.abs(v.x - x) < 0.01);
  return Math.max(...vs.map((v) => v.z));
}

// Driveline: device connector, down through the diaphragm, a tunnel under the skin, out of the right upper abdomen
export function driveline() {
  const a = anchors();
  const dev = makeDevice();
  const start = toWorld(dev.userData.drivelineStart);
  const exitX = -0.07, exitY = 1.045;
  const exitZ = skinFront(exitX, exitY);
  const exit = new THREE.Vector3(exitX, exitY, exitZ);
  const ring = skinRing(0.965);
  const belt = { y: 0.965, ...ring };
  const ctrl = new THREE.Vector3(belt.cx - 0.09, belt.y, belt.cz + belt.rz * 0.93 + 0.018);
  const inside = [
    start,
    start.clone().add(new THREE.Vector3(-0.004, -0.02, 0.012)),
    new THREE.Vector3(-0.01, 1.215, 0.075),            // under the diaphragm's front edge
    new THREE.Vector3(-0.035, 1.14, exitZ - 0.012),     // tunnel in the abdominal wall
    new THREE.Vector3(-0.06, 1.07, exitZ - 0.006),
    exit.clone().add(new THREE.Vector3(0.003, 0.006, -0.003)),
  ];
  const outside = [exit, exit.clone().add(new THREE.Vector3(-0.012, -0.02, 0.025)), new THREE.Vector3(ctrl.x + 0.01, ctrl.y + 0.03, ctrl.z + 0.01), ctrl.clone().add(new THREE.Vector3(0, 0.022, 0))];
  const g = new THREE.Group();
  const cable = new THREE.MeshStandardMaterial({ color: 0xf2f2ef, roughness: 0.5 });
  const velour = new THREE.MeshStandardMaterial({ color: 0xc8b48c, roughness: 0.95 });
  const inner = tube(inside.slice(0, 4), 0.0028, cable, 'Driveline (inside the body)', 'Carries power to the motor and sensor signals back. Its route is tunnelled to keep the exit far from the device.');
  const velourPart = tube(inside.slice(3), 0.0036, velour, 'Velour layer (idea 4)', 'Velour lets tissue grow into the cable and seal it. Kept fully under the skin.');
  const sleeve = tube([exit.clone().add(new THREE.Vector3(0.002, 0.004, -0.004)), exit, outside[1]], 0.0033, new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.25, clearcoat: 1 }),
    'Silicone skin interface (idea 4)', 'Only smooth silicone crosses the skin, so the skin seal is not broken by moving velour.');
  const outer = tube(outside.slice(1), 0.0028, cable, 'Driveline (outside)', 'Runs to the controller on the belt.');
  const anchor = pickable(new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.0015, 24), new THREE.MeshStandardMaterial({ color: 0x8fa3b8, roughness: 0.5 })),
    'Belt anchor (idea 4)', 'Takes pulls on the cable so they do not tug the exit site.');
  anchor.position.copy(outside[1]).add(new THREE.Vector3(0, 0, 0.004));
  anchor.rotation.x = Math.PI / 2;
  g.add(inner, velourPart, sleeve, outer, anchor);

  // Belt, controller and two batteries
  const beltMesh = pickable(new THREE.Mesh(new THREE.TorusGeometry(1, 0.06, 10, 72), new THREE.MeshStandardMaterial({ color: 0x2a2f37, roughness: 0.8 })),
    'Belt', 'Carries the controller and two batteries; the patient is never attached to a wall socket.');
  beltMesh.scale.set(belt.rx + 0.016, belt.rz + 0.016, 0.22);
  beltMesh.rotation.x = Math.PI / 2;
  beltMesh.position.set(belt.cx, belt.y, belt.cz);
  const box = (w, h, d, color, name, info) => pickable(new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color, roughness: 0.45, metalness: 0.2 })), name, info);
  const controller = box(0.075, 0.05, 0.024, 0x39404b, 'Controller', 'Runs the speed and balance control, logs power and vibration, and raises alarms (ideas 8, 10, 14).');
  controller.position.copy(ctrl);
  controller.lookAt(new THREE.Vector3(belt.cx, belt.y, belt.cz));
  controller.rotateY(Math.PI);
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.04, 0.022), new THREE.MeshBasicMaterial({ color: 0x39d07c }));
  screen.position.set(0, 0.004, 0.0125);
  controller.add(screen);
  g.add(beltMesh, controller);
  const batteries = [];
  for (const side of [-1, 1]) {
    const th = Math.PI / 2 + side * 1.15;
    const b = box(0.06, 0.09, 0.03, 0x4a5462, 'Battery', 'Two hot-swappable batteries; one can be changed while the other runs the pump.');
    b.position.set(belt.cx + Math.cos(th) * (belt.rx + 0.03), belt.y - 0.01, belt.cz + Math.sin(th) * (belt.rz + 0.03));
    b.lookAt(new THREE.Vector3(belt.cx, belt.y - 0.01, belt.cz));
    g.add(b);
    batteries.push(b);
    const lead = tube([ctrl.clone().add(new THREE.Vector3(side * 0.035, -0.01, 0)), new THREE.Vector3((ctrl.x + b.position.x) / 2, belt.y - 0.035, (ctrl.z + b.position.z) / 2 + 0.02), b.position.clone().add(new THREE.Vector3(0, -0.035, 0))],
      0.0018, new THREE.MeshStandardMaterial({ color: 0x1d2128, roughness: 0.6 }), 'Battery lead', '');
    g.add(lead);
  }
  g.userData = { exit, ctrl, belt, start, batteries, controller, sleeve, anchor };
  return g;
}

// Blood paths for the whole circulation with the device in place (or the native heart)
export function circulation({ native = false } = {}) {
  const a = anchors();
  const al = (k, axis, bins, rev) => anatomy.centreline(k, axis, bins, rev);
  const dev = makeDevice();
  const w = (v) => toWorld(v);
  const RA = a.RA, LA = a.LA;
  const svc = al('svc', 'y', 6, true);                  // top to bottom
  const ivc = al('ivc', 'y', 10);                       // bottom to top
  const asc = al('asc_aorta', 'y', 6);
  const arch = al('arch_aorta', 'z', 8, true);         // front to back
  const desc = al('desc_aorta', 'y', 8, true);         // top to bottom
  const abd = al('abd_aorta', 'y', 6, true);
  const trunk = al('pulm_trunk', 'y', 5);
  const rpa = al('pulm_arteries', 'x', 12, true);      // through the trunk to the patient's right
  const lungR = anatomy.centroid('lung_r'), lungL = anatomy.centroid('lung_l');
  const pvR = anatomy.vertices('pulm_veins').filter((v) => v.x < 0.005);
  const pvL = anatomy.vertices('pulm_veins').filter((v) => v.x >= 0.005);
  const avg = (vs) => vs.reduce((s, v) => s.add(v), new THREE.Vector3()).multiplyScalar(1 / vs.length);
  const pvRc = avg(pvR), pvLc = avg(pvL);
  const lungPath = (hilum, lung, side) => [hilum,
    hilum.clone().lerp(lung, 0.5).add(new THREE.Vector3(0, 0.03, -0.01)),
    lung.clone().add(new THREE.Vector3(side * 0.02, 0.02, 0)),
    lung.clone().add(new THREE.Vector3(side * 0.025, -0.04, 0.01)),
    lung.clone().lerp(hilum, 0.4).add(new THREE.Vector3(0, -0.03, 0.005))];
  const hilumR = rpa[rpa.length - 1], hilumL = rpa[0];
  const lower = new THREE.Vector3(0.0, 0.95, 0.0);
  const paths = [];
  const add = (p) => paths.push(p) - 1;
  const BODY = 'body', PUMP_R = 'right', PUMP_L = 'left';
  // indices are wired below once all paths exist
  const iSvc = add({ pts: [svc[0].clone().add(new THREE.Vector3(0, 0.04, 0)), ...svc, RA], radius: 0.006, color: solid(DEOXY), group: BODY, seed: 1 });
  const iIvc = add({ pts: [lower.clone().add(new THREE.Vector3(-0.012, 0, 0.01)), ...ivc, RA], radius: 0.007, color: solid(DEOXY), group: BODY, seed: 2 });
  let iRight, iLeft;
  if (native) {
    iRight = add({ pts: [RA, a.T, anatomy.centroid('cav_rv'), a.P, trunk[trunk.length - 1]], radius: 0.008, color: solid(DEOXY), group: PUMP_R, seed: 1 });
  } else {
    iRight = add({ pts: [RA, a.T, w(dev.userData.inletR), w(new THREE.Vector3(0, 8, 0)), w(new THREE.Vector3(12, 8, -14)), w(dev.userData.outletR), w(dev.userData.outletR.clone().add(new THREE.Vector3(20, 0, 0))), a.P, trunk[trunk.length - 1]],
      radius: 0.004, color: solid(DEOXY), group: PUMP_R, seed: 1 });
  }
  const iLungR = add({ pts: [trunk[trunk.length - 1], ...rpa.slice(Math.floor(rpa.length / 2)), ...lungPath(hilumR, lungR, -1).slice(1), pvRc, LA], radius: (u) => 0.004 + 0.03 * Math.sin(Math.PI * Math.min(1, Math.max(0, (u - 0.25) / 0.5))), color: (u) => blend(DEOXY, OXY)((u - 0.35) / 0.3), group: 'lung', seed: 2 });
  const iLungL = add({ pts: [trunk[trunk.length - 1], ...rpa.slice(0, Math.ceil(rpa.length / 2)).reverse(), ...lungPath(hilumL, lungL, 1).slice(1), pvLc, LA], radius: (u) => 0.004 + 0.03 * Math.sin(Math.PI * Math.min(1, Math.max(0, (u - 0.25) / 0.5))), color: (u) => blend(DEOXY, OXY)((u - 0.35) / 0.3), group: 'lung', seed: 2 });
  if (native) {
    iLeft = add({ pts: [LA, a.M, anatomy.centroid('cav_lv'), a.A, asc[asc.length - 1]], radius: 0.008, color: solid(OXY), group: PUMP_L, seed: 1 });
  } else {
    iLeft = add({ pts: [LA, a.M, w(dev.userData.inletL), w(new THREE.Vector3(0, -3.5, 0)), w(new THREE.Vector3(-14, -8, 21)), w(dev.userData.outletL), w(dev.userData.outletL.clone().add(new THREE.Vector3(-20, 0, 0))), a.A, asc[asc.length - 1]],
      radius: 0.0045, color: solid(OXY), group: PUMP_L, seed: 1 });
  }
  const iArch = add({ pts: [asc[asc.length - 1], ...arch, ...desc, ...abd, lower.clone().add(new THREE.Vector3(0.012, 0, 0))], radius: 0.006, color: solid(OXY), group: BODY, seed: 3 });
  const headTop = new THREE.Vector3(0, 1.5, 0.0);
  const iHead = add({ pts: [arch[1], arch[1].clone().add(new THREE.Vector3(0, 0.05, 0)), headTop, headTop.clone().add(new THREE.Vector3(-0.03, 0.02, 0)), svc[0].clone().add(new THREE.Vector3(0, 0.04, 0))], radius: 0.01, color: (u) => blend(OXY, DEOXY)((u - 0.45) / 0.2), group: BODY, seed: 1 });
  const iLegs = add({ pts: [lower.clone().add(new THREE.Vector3(0.012, 0, 0)), new THREE.Vector3(0.04, 0.8, 0.02), new THREE.Vector3(0.0, 0.72, 0.03), new THREE.Vector3(-0.04, 0.8, 0.02), lower.clone().add(new THREE.Vector3(-0.012, 0, 0.01))], radius: 0.012, color: (u) => blend(OXY, DEOXY)((u - 0.35) / 0.3), group: BODY, seed: 1 });
  paths[iSvc].next = [iRight];
  paths[iIvc].next = [iRight];
  paths[iRight].next = [iLungR, iLungL];
  paths[iLungR].next = [iLeft];
  paths[iLungL].next = [iLeft];
  paths[iLeft].next = [iArch, iHead]; paths[iLeft].weights = [3, 1];
  paths[iHead].next = [iSvc];
  paths[iArch].next = [iLegs];
  paths[iLegs].next = [iIvc];
  return paths;
}
