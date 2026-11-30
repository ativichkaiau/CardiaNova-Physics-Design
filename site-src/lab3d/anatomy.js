// Loads the BodyParts3D packs built by tools/build_anatomy.py and makes meshes from them.
// Coordinates: metres, Y up, +X = patient's left, +Z = anterior.
import * as THREE from 'three';
import { pickable } from './engine.js';

const BASE = new URL('./anatomy/', import.meta.url.replace(/[^/]*$/, ''));

// Atlas-style colours per group
export const GROUP_STYLE = {
  skin: { color: 0xd8a88f, roughness: 0.75, opacity: 1 },
  bone: { color: 0xe6dcc6, roughness: 0.62 },
  sternum: { color: 0xe6dcc6, roughness: 0.62 },
  cartilage: { color: 0xc7d6d0, roughness: 0.5 },
  muscle: { color: 0xa5453d, roughness: 0.68 },
  atrium: { color: 0xb8473f, roughness: 0.55 },
  ventricle: { color: 0xa83b34, roughness: 0.55 },
  cavity: { color: 0x5e0d12, roughness: 0.4, opacity: 0.9 },
  valve: { color: 0xead2ad, roughness: 0.55 },
  artery: { color: 0xd8463b, roughness: 0.45 },
  pulm_artery: { color: 0x5b7fd4, roughness: 0.45 },
  pulm_vein: { color: 0xd8463b, roughness: 0.45 },
  vein: { color: 0x4b6bc9, roughness: 0.45 },
  airway: { color: 0xdcc9ad, roughness: 0.6 },
  lung: { color: 0xdf8f8b, roughness: 0.5, opacity: 0.5 },
  organ: { color: 0x9c6553, roughness: 0.6 },
};

export const GROUP_NAME = {
  skin: 'Skin', bone: 'Skeleton', sternum: 'Sternum', cartilage: 'Cartilage', muscle: 'Muscle',
  atrium: 'Atria', ventricle: 'Ventricles', cavity: 'Heart chambers (blood)', valve: 'Valves',
  artery: 'Arteries', pulm_artery: 'Pulmonary arteries', pulm_vein: 'Pulmonary veins', vein: 'Veins',
  airway: 'Airways', lung: 'Lungs', organ: 'Organs',
};

const packs = {};

async function loadPack(name) {
  if (packs[name]) return packs[name];
  packs[name] = (async () => {
    const manifest = await (await fetch(new URL(`${name}.json`, BASE))).json();
    const buf = await (await fetch(new URL(manifest.bin, BASE))).arrayBuffer();
    const geos = {};
    for (const p of manifest.parts) {
      const g = new THREE.BufferGeometry();
      const q = new Int16Array(buf, p.positions, p.vertexCount * 3);
      const pos = new Float32Array(q.length);
      const [lo, hi] = p.bounds;
      for (let i = 0; i < q.length; i++) {
        const k = i % 3;
        pos[i] = lo[k] + ((q[i] + 32767) / 65534) * (hi[k] - lo[k]);
      }
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(buf, p.normals, p.vertexCount * 3), 3, true));
      g.setIndex(new THREE.BufferAttribute(p.index32 ? new Uint32Array(buf, p.indices, p.indexCount) : new Uint16Array(buf, p.indices, p.indexCount), 1));
      g.computeBoundingSphere();
      g.computeBoundingBox();
      geos[p.key] = { geo: g, meta: p };
    }
    return { manifest, geos };
  })();
  return packs[name];
}

export const anatomy = {
  light: null,
  detail: null,
  async loadLight() { this.light = await loadPack('light'); return this.light; },
  async loadDetail() { this.detail = await loadPack('detail'); return this.detail; },
  has(key) { return !!(this.light?.geos[key] || this.detail?.geos[key]); },
  entry(key) { return this.light?.geos[key] || this.detail?.geos[key]; },
  detailKeys() { return this.detail ? Object.keys(this.detail.geos) : []; },
  // Centre of a part's vertices (not its bounding box): better for curved vessels
  centroid(key) {
    const e = this.entry(key);
    if (!e.centroid) {
      const a = e.geo.attributes.position, c = new THREE.Vector3();
      for (let i = 0; i < a.count; i++) c.x += a.getX(i), c.y += a.getY(i), c.z += a.getZ(i);
      e.centroid = c.multiplyScalar(1 / a.count);
    }
    return e.centroid.clone();
  },
  box(key) { return this.entry(key).geo.boundingBox.clone(); },
  vertices(key) { const a = this.entry(key).geo.attributes.position; return Array.from({ length: a.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(a, i)); },
  // Approximate centreline of a tube-like vessel: bin vertices along one axis and average each bin
  centreline(key, axis = 'y', bins = 10, reverse = false) {
    const vs = this.vertices(key);
    const lo = Math.min(...vs.map((v) => v[axis])), hi = Math.max(...vs.map((v) => v[axis]));
    const acc = Array.from({ length: bins }, () => ({ v: new THREE.Vector3(), n: 0 }));
    for (const v of vs) {
      const b = Math.min(bins - 1, Math.floor(((v[axis] - lo) / (hi - lo)) * bins));
      acc[b].v.add(v); acc[b].n++;
    }
    const pts = acc.filter((a) => a.n).map((a) => a.v.multiplyScalar(1 / a.n));
    return reverse ? pts.reverse() : pts;
  },
  // A fresh mesh that shares the geometry but has its own material
  mesh(key, opts = {}) {
    const e = this.entry(key);
    const st = GROUP_STYLE[e.meta.group] || GROUP_STYLE.organ;
    const opacity = opts.opacity ?? st.opacity ?? 1;
    const mat = new THREE.MeshPhysicalMaterial({
      color: opts.color ?? st.color, roughness: st.roughness, metalness: 0,
      clearcoat: e.meta.group === 'lung' || e.meta.group === 'atrium' || e.meta.group === 'ventricle' ? 0.35 : 0.1,
      clearcoatRoughness: 0.5,
      transparent: opacity < 1, opacity, depthWrite: opacity >= 0.6,
      side: opts.side ?? (e.meta.group === 'skin' ? THREE.DoubleSide : THREE.FrontSide),
      clippingPlanes: opts.clip || null,
    });
    const m = new THREE.Mesh(e.geo, mat);
    m.name = key;
    m.userData.group = e.meta.group;
    m.renderOrder = opacity < 1 ? 2 : 0;
    const info = [e.meta.info, e.meta.generated ? '' : 'Source: BodyParts3D 4.0 (CC BY 4.0).'].filter(Boolean).join(' ');
    return pickable(m, e.meta.name, info);
  },
  // Meshes for many keys at once, grouped; returns { group, byKey }
  set(keys, opts = {}) {
    const group = new THREE.Group(), byKey = {};
    for (const k of keys) {
      if (!this.has(k)) continue;
      const m = this.mesh(k, typeof opts === 'function' ? opts(k) : opts);
      byKey[k] = m;
      group.add(m);
    }
    return { group, byKey };
  },
};

export function setOpacity(mesh, o) {
  const m = mesh.material;
  m.opacity = o;
  if (m.transparent !== o < 1) m.needsUpdate = true;   // the shader is compiled with or without alpha
  m.transparent = o < 1;
  m.depthWrite = o >= 0.6;
  mesh.visible = o > 0.01;
  mesh.renderOrder = o < 1 ? 2 : 0;
}

export const LIGHT_KEYS = {
  heart: ['wall_ra', 'wall_la', 'wall_v', 'papillary', 'v_mitral', 'v_tricuspid', 'v_aortic', 'v_pulmonary', 'coronary_a', 'coronary_v'],
  cavities: ['cav_lv', 'cav_rv', 'cav_la', 'cav_ra'],
  vessels: ['asc_aorta', 'arch_aorta', 'desc_aorta', 'abd_aorta', 'arch_branches', 'pulm_trunk', 'pulm_arteries', 'pulm_veins', 'svc', 'ivc', 'bc_veins', 'azygos'],
  lowerVessels: ['iliac_a', 'iliac_v'],
  airway: ['trachea', 'bronchi'],
  lungs: ['lung_r', 'lung_l'],
  organs: ['esophagus', 'stomach', 'kidneys', 'spleen', 'thymus'],
  cage: ['sternum', 'cartilage', 'ribs', 't_spine', 'clavicles', 'scapulae'],
  lowerSkeleton: ['l_spine', 'pelvis'],
  wall: ['diaphragm'],
  skin: ['skin'],
};
