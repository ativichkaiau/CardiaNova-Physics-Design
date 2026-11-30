// The CardiaNova device, in millimetres, with its axis along local +Y.
// -Y end: left inflow (from the left atrium). +Y end: right inflow (from the right atrium).
// Schematic: proportions follow the model's 20 mm / 12.5 mm impellers, not a CAD drawing.
import * as THREE from 'three';
import { pickable } from './engine.js';

export const DEV = {
  L_OUT_Y: -8, L_OUT_Z: 21, R_OUT_Y: 8, R_OUT_Z: -14,
  L_IN_Y: -34, R_IN_Y: 30,
  PROFILE: [[6, -34], [6, -15], [25, -15], [25, 3.5], [17, 6.5], [17, 12], [5, 12], [5, 30]],
};
export const LEFT = 0xff8a5b, RIGHT = 0x5cb8ff;

const INFO = {
  leftCap: ['Left housing', 'Titanium shell around the left impeller. Its outlet volute collects blood and sends it to the aorta.'],
  midRing: ['Motor housing', 'Holds the motor stator and the magnetic bearing around the rotor waist.'],
  rightCap: ['Right housing', 'Shell around the smaller right impeller. Its outlet sends blood to the pulmonary artery.'],
  hub: ['Rotor', 'One maglev rotor, about 42 mm across, with no contact anywhere: no wear, no seals.'],
  magnets: ['Rotor magnets', 'Permanent magnets the stator grips to spin and levitate the rotor.'],
  leftImp: ['Left impeller (20 mm)', 'Seven backswept blades. Pumps oxygenated blood to the body at about 100 mmHg.'],
  rightImp: ['Right impeller (12.5 mm)', 'Six smaller blades on the same rotor. Pumps to the lungs at about 20 mmHg.'],
  stator: ['Motor stator', 'Copper coils that turn the rotor. Motor current is the power signal used for clot alerts (ideas 8, 14).'],
  bearing: ['Magnetic bearing coils', 'Hold the rotor centred. The force they need is a measure of left minus right atrial pressure (idea 9).'],
  sensors: ['Position sensors', 'Eddy-current sensors read the rotor’s axial position to a few micrometres.'],
  cuffL: ['Left inflow cuff', 'Soft silicone cuff sewn to the left atrium where the mitral valve was.'],
  cuffR: ['Right inflow cuff', 'Soft silicone cuff sewn to the right atrium where the tricuspid valve was.'],
  outL: ['Left outflow connector', 'Joins the woven graft that runs to the ascending aorta.'],
  outR: ['Right outflow connector', 'Joins the woven graft that runs to the pulmonary trunk. Carries a flow restrictor.'],
  connector: ['Driveline connector', 'Power and sensor cable leaves here and runs through the abdominal wall to the controller.'],
};

const titanium = (opacity = 1) => new THREE.MeshPhysicalMaterial({
  color: 0xaeb7c3, metalness: 0.75, roughness: 0.32, clearcoat: 0.3,
  transparent: opacity < 1, opacity, side: THREE.DoubleSide, depthWrite: opacity >= 0.6,
});
const metal = (color, rough = 0.28) => new THREE.MeshStandardMaterial({ color, metalness: 0.85, roughness: rough });

// shortInlets: the implanted version, whose inflow cuffs must meet the atria about 45 mm apart
export function makeDevice({ cutaway = false, housingOpacity = cutaway ? 0.2 : 1, outletLen = cutaway ? 42 : 18, shortInlets = !cutaway } = {}) {
  const LI = shortInlets ? -21 : DEV.L_IN_Y, RI = shortInlets ? 18 : DEV.R_IN_Y;
  const root = new THREE.Group();
  const parts = {};
  const tag = (key, obj) => {
    parts[key] = obj;
    obj.userData.partKey = key;
    obj.traverse((o) => { if (o.isMesh) pickable(o, INFO[key][0], INFO[key][1]); });
    return obj;
  };
  const cutStart = Math.PI * 0.25, cutLen = cutaway ? Math.PI * 1.5 : Math.PI * 2;
  const lathe = (pts, mat) => new THREE.Mesh(new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), 96, cutStart, cutLen), mat);

  // Housing in three pieces so it can be exploded
  const hMat = titanium(housingOpacity);
  const leftCap = tag('leftCap', new THREE.Group());
  leftCap.add(lathe([[6, LI], [6, -15], [25, -15], [25, -6]], hMat));
  const midRing = tag('midRing', new THREE.Group());
  midRing.add(lathe([[25, -6], [25, 3.5], [17, 6.5]], hMat));
  const rightCap = tag('rightCap', new THREE.Group());
  rightCap.add(lathe([[17, 6.5], [17, 12], [5, 12], [5, RI]], hMat));
  root.add(leftCap, midRing, rightCap);
  if (cutaway) {
    const edge = new THREE.LineBasicMaterial({ color: 0xc9d1dc, transparent: true, opacity: 0.85 });
    for (const phi of [cutStart, cutStart + cutLen]) {
      const pts = DEV.PROFILE.map(([r, y]) => new THREE.Vector3(r * Math.sin(phi), y, r * Math.cos(phi)));
      root.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), edge));
    }
  }

  // Outlet tubes, tangent to each chamber
  const tubeMesh = (radius, from, to, mat) => {
    const dir = new THREE.Vector3().subVectors(to, from);
    const m = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, dir.length(), 32, 1, true), mat);
    m.position.copy(from).add(to).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    return m;
  };
  leftCap.add(tubeMesh(4, new THREE.Vector3(0, DEV.L_OUT_Y, DEV.L_OUT_Z), new THREE.Vector3(-outletLen, DEV.L_OUT_Y, DEV.L_OUT_Z), hMat));
  rightCap.add(tubeMesh(3.5, new THREE.Vector3(0, DEV.R_OUT_Y, DEV.R_OUT_Z), new THREE.Vector3(outletLen, DEV.R_OUT_Y, DEV.R_OUT_Z), hMat));
  root.userData.outletL = new THREE.Vector3(-outletLen, DEV.L_OUT_Y, DEV.L_OUT_Z);
  root.userData.outletR = new THREE.Vector3(outletLen, DEV.R_OUT_Y, DEV.R_OUT_Z);
  root.userData.inletL = new THREE.Vector3(0, LI, 0);
  root.userData.inletR = new THREE.Vector3(0, RI, 0);

  // Stator: copper ring plus twelve coils around the waist
  const copper = new THREE.MeshStandardMaterial({ color: 0xb87333, metalness: 0.7, roughness: 0.42, transparent: cutaway, opacity: cutaway ? 0.35 : 1, depthWrite: !cutaway });
  const stator = tag('stator', new THREE.Group());
  const ring = new THREE.Mesh(new THREE.TorusGeometry(27.5, 1.5, 14, 96), copper);
  ring.rotation.x = Math.PI / 2;
  stator.add(ring);
  if (!cutaway) {
    for (let i = 0; i < 12; i++) {
      const th = (i / 12) * Math.PI * 2;
      const c = new THREE.Mesh(new THREE.BoxGeometry(4.5, 5, 3), copper);
      c.position.set(Math.cos(th) * 27.5, 0, Math.sin(th) * 27.5);
      c.rotation.y = -th;
      stator.add(c);
    }
  }
  root.add(stator);

  // Magnetic bearing coils and position sensors (hidden inside the solid housing, shown when exploded)
  const bearing = tag('bearing', new THREE.Group());
  const bMat = new THREE.MeshStandardMaterial({ color: 0x8a5a2b, metalness: 0.6, roughness: 0.45 });
  for (let i = 0; i < 8; i++) {
    const th = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const c = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.2, 3.2, 16), bMat);
    c.position.set(Math.cos(th) * 23, -6.5, Math.sin(th) * 23);
    bearing.add(c);
  }
  bearing.visible = !cutaway;
  root.add(bearing);
  const sensors = tag('sensors', new THREE.Mesh(new THREE.TorusGeometry(19.5, 0.8, 8, 64), new THREE.MeshStandardMaterial({ color: 0x3d4550, metalness: 0.5, roughness: 0.5 })));
  sensors.rotation.x = Math.PI / 2;
  sensors.position.y = 5;
  sensors.visible = !cutaway;
  root.add(sensors);

  // Rotor: hub with magnets, left impeller below, right impeller above
  const rotor = new THREE.Group();
  root.add(rotor);
  const core = new THREE.Group();
  const leftImp = tag('leftImp', new THREE.Group());
  const rightImp = tag('rightImp', new THREE.Group());
  rotor.add(core, leftImp, rightImp);
  const hub = tag('hub', new THREE.Mesh(new THREE.CylinderGeometry(21, 21, 3, 64), metal(0xc8ced6)));
  const magnets = tag('magnets', new THREE.Mesh(new THREE.TorusGeometry(21, 0.9, 10, 64), new THREE.MeshStandardMaterial({ color: 0x6b7280, metalness: 0.9, roughness: 0.3 })));
  magnets.rotation.x = Math.PI / 2;
  core.add(hub, magnets);
  function blades(group, count, rIn, rOut, height, y, color) {
    const len = rOut - rIn;
    for (let i = 0; i < count; i++) {
      const th = (i / count) * Math.PI * 2;
      const b = new THREE.Mesh(new THREE.BoxGeometry(len, height, 1.1), metal(color));
      const rc = rIn + len / 2;
      b.position.set(Math.cos(th) * rc, y, Math.sin(th) * rc);
      b.rotation.y = -th + 0.38;   // backswept
      b.userData.blade = { th, rc, y };
      group.add(b);
    }
    const eye = new THREE.Mesh(new THREE.CylinderGeometry(rIn, rIn, height, 32), metal(0xaab2bd));
    eye.position.y = y;
    group.add(eye);
  }
  blades(leftImp, 7, 5, 20, 4, -3.5, 0xd9a27f);
  blades(rightImp, 6, 3, 12.5, 3, 3, 0x8fbbe0);
  leftImp.traverse((o) => { if (o.isMesh) pickable(o, ...INFO.leftImp); });
  rightImp.traverse((o) => { if (o.isMesh) pickable(o, ...INFO.rightImp); });

  // Inflow cuffs and outflow connectors (only on the implant version)
  const silicone = new THREE.MeshPhysicalMaterial({ color: 0xe9eef2, roughness: 0.45, transmission: 0, clearcoat: 0.6, side: THREE.DoubleSide });
  const dacron = new THREE.MeshStandardMaterial({ color: 0xe8e1d0, roughness: 0.85, side: THREE.DoubleSide });
  const cuffL = tag('cuffL', lathe([[6, 0], [7, -3], [10, -6], [15, -8], [16, -8.8]].map(([r, y]) => [r, y + LI]), silicone));
  const cuffR = tag('cuffR', lathe([[5, 0], [6, 3], [9, 6], [13, 8], [14, 8.8]].map(([r, y]) => [r, y + RI]), silicone));
  const outL = tag('outL', tubeMesh(4.6, root.userData.outletL, root.userData.outletL.clone().add(new THREE.Vector3(-7, 0, 0)), dacron));
  const outR = tag('outR', tubeMesh(4.1, root.userData.outletR, root.userData.outletR.clone().add(new THREE.Vector3(7, 0, 0)), dacron));
  const connector = tag('connector', new THREE.Group());
  const cBody = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.2, 9, 24), titanium());
  cBody.rotation.x = Math.PI / 2;
  cBody.position.set(0, -1, 29);
  connector.add(cBody);
  root.userData.drivelineStart = new THREE.Vector3(0, -1, 34);
  for (const o of [cuffL, cuffR, outL, outR, connector]) { o.visible = !cutaway; root.add(o); }

  // Exploded view: move each part out along the axis (or sideways), by a factor 0..1
  const home = new Map();
  for (const [k, o] of Object.entries(parts)) home.set(k, o.position.clone());
  const OFFSET = {
    cuffL: [0, -105, 0], leftCap: [0, -62, 0], bearing: [0, -36, -30], leftImp: [0, -24, 0], hub: [0, 0, 0], magnets: [0, 0, 0],
    stator: [0, 6, 42], sensors: [0, 26, -30], midRing: [0, 0, 0], rightImp: [0, 28, 0], rightCap: [0, 58, 0], cuffR: [0, 96, 0],
    outL: [-30, -62, 0], outR: [30, 58, 0], connector: [0, 0, 26],
  };
  root.userData.explode = (f) => {
    for (const [k, o] of Object.entries(parts)) {
      const d = OFFSET[k] || [0, 0, 0];
      const h = home.get(k);
      o.position.set(h.x + d[0] * f, h.y + d[1] * f, h.z + d[2] * f);
    }
    // the impellers ride on the rotor group; the hub stays at the centre
  };
  root.userData.spin = (angL, angR) => { core.rotation.y = -angL; leftImp.rotation.y = -angL; rightImp.rotation.y = -angR; };
  root.userData.shift = (y) => { rotor.position.y = y; };
  root.userData.setHousingOpacity = (o) => {
    hMat.opacity = o; if (hMat.transparent !== o < 1) hMat.needsUpdate = true; hMat.transparent = o < 1; hMat.depthWrite = o >= 0.6;
    bearing.visible = sensors.visible = o < 0.9 || !cutaway;
  };
  root.userData.parts = parts;
  root.userData.rotor = rotor;
  root.userData.leftImp = leftImp;
  root.userData.rightImp = rightImp;
  root.userData.INFO = INFO;
  return root;
}
