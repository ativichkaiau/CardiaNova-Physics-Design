// Blood particles that travel along a network of curves.
// Each path: { pts: [Vector3...] | curve, radius, color: (u) => Color, next: [i, ...] | null, group }
// When a particle reaches the end of a path it moves on to one of `next` (weighted by `weights`).
import * as THREE from 'three';

let sprite = null;
export function dotSprite() {
  if (sprite) return sprite;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.45, 'rgba(255,255,255,0.55)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  sprite = new THREE.CanvasTexture(c);
  return sprite;
}

export const OXY = new THREE.Color(0xff3b30), DEOXY = new THREE.Color(0x3d7bff);
export const blend = (a, b) => (u) => a.clone().lerp(b, Math.min(1, Math.max(0, u)));
export const solid = (c) => () => c;

export function makeFlow(paths, { count = 1200, size = 0.004, opacity = 0.95, additive = true } = {}) {
  const P = paths.map((p) => {
    const curve = p.curve || new THREE.CatmullRomCurve3(p.pts, false, 'centripetal');
    const samples = curve.getSpacedPoints(120);
    const len = curve.getLength();
    return { ...p, curve, samples, len, colorAt: p.color || solid(OXY), radius: p.radius ?? 0.003 };
  });
  const s = new Float32Array(count), which = new Uint16Array(count), jit = new Float32Array(count * 3);
  const totalW = P.reduce((a, p) => a + (p.seed ?? 1), 0);
  for (let i = 0; i < count; i++) {
    let r = Math.random() * totalW, k = 0;
    while (k < P.length - 1 && (r -= (P[k].seed ?? 1)) > 0) k++;
    which[i] = k; s[i] = Math.random();
    const a = Math.random() * Math.PI * 2, rr = Math.sqrt(Math.random());
    jit[3 * i] = Math.cos(a) * rr; jit[3 * i + 1] = Math.sin(a) * rr; jit[3 * i + 2] = Math.random() * 2 - 1;
  }
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(count * 3), col = new Float32Array(count * 3);
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const mat = new THREE.PointsMaterial({
    size, map: dotSprite(), vertexColors: true, transparent: true, opacity, depthWrite: false,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending, sizeAttenuation: true,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.renderOrder = 5;

  const tmp = new THREE.Vector3(), c = new THREE.Color();
  function place() {
    for (let i = 0; i < count; i++) {
      const p = P[which[i]];
      const f = s[i] * 120, i0 = Math.min(119, Math.floor(f)), u = f - i0;
      tmp.lerpVectors(p.samples[i0], p.samples[i0 + 1], u);
      const r = typeof p.radius === 'function' ? p.radius(s[i]) : p.radius;
      pos[3 * i] = tmp.x + jit[3 * i] * r;
      pos[3 * i + 1] = tmp.y + jit[3 * i + 2] * r;
      pos[3 * i + 2] = tmp.z + jit[3 * i + 1] * r;
      c.copy(p.colorAt(s[i]));
      col[3 * i] = c.r; col[3 * i + 1] = c.g; col[3 * i + 2] = c.b;
    }
    geo.attributes.position.needsUpdate = true;
    geo.attributes.color.needsUpdate = true;
  }
  // speed(path) -> metres per second along that path (negative runs backwards)
  function update(dt, speed) {
    for (let i = 0; i < count; i++) {
      const p = P[which[i]];
      const v = speed(p) * (p.speedScale ?? 1);
      s[i] += (v * dt) / p.len;
      if (s[i] >= 1) {
        if (p.next && p.next.length) {
          const w = p.weights || p.next.map(() => 1), tot = w.reduce((a, b) => a + b, 0);
          let r = Math.random() * tot, k = 0;
          while (k < w.length - 1 && (r -= w[k]) > 0) k++;
          which[i] = p.next[k]; s[i] = 0;
        } else s[i] -= 1;
      } else if (s[i] < 0) {
        if (p.prev != null) { which[i] = p.prev; s[i] = 1; } else s[i] += 1;
      }
    }
    place();
  }
  place();
  return { points, update, paths: P };
}
