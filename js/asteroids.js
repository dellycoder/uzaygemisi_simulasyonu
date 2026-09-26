import * as THREE from 'three';
import { ImprovedNoise } from 'three/addons/math/ImprovedNoise.js';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

const perlin = new ImprovedNoise();

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hash3(x, y, z) {
  let h = (x * 374761393) ^ (y * 668265263) ^ (z * 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return h ^ (h >>> 16);
}

function makeRockGeometry(seed) {
  let g = new THREE.IcosahedronGeometry(1, 5);
  g.deleteAttribute('normal');
  g.deleteAttribute('uv');
  g = mergeVertices(g);
  const rnd = mulberry32(seed);
  const stretch = new THREE.Vector3(0.75 + rnd() * 0.5, 0.6 + rnd() * 0.35, 0.8 + rnd() * 0.4);
  const pos = g.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const v = new THREE.Vector3();
  const o = seed * 13.7;
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    let n = 0;
    let amp = 0.35, f = 1.3;
    for (let k = 0; k < 5; k++) {
      n += perlin.noise(v.x * f + o, v.y * f + o, v.z * f) * amp;
      amp *= 0.5; f *= 2.1;
    }
    // birkaç yumuşak krater
    const cr = Math.max(0, perlin.noise(v.x * 2.5 + o, v.y * 2.5, v.z * 2.5 - o) - 0.25) * 0.8;
    const r = 1 + n - cr;
    v.multiplyScalar(r).multiply(stretch);
    pos.setXYZ(i, v.x, v.y, v.z);
    const shade = THREE.MathUtils.clamp(0.55 + n * 1.1 - cr * 1.5, 0.25, 1.0);
    colors[i * 3] = shade;
    colors[i * 3 + 1] = shade * 0.95;
    colors[i * 3 + 2] = shade * 0.9;
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

const VARIANTS = 5;
const CAPACITY = 1600;

export class AsteroidField {
  /**
   * @param densityFn (Vector3) => 0..1 kaya yoğunluğu
   */
  constructor(scene, densityFn) {
    this.densityFn = densityFn;
    this.cellSize = 4000;
    this.range = 4;
    this.viewDist = this.cellSize * this.range;
    this.anchor = new THREE.Vector3();
    this.group = new THREE.Group();
    scene.add(this.group);
    this.rocks = [];
    this.currentCell = null;

    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 0.93, metalness: 0.08, color: 0xffffff,
    });
    this.meshes = [];
    for (let i = 0; i < VARIANTS; i++) {
      const m = new THREE.InstancedMesh(makeRockGeometry(i * 97 + 11), mat, CAPACITY);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.count = 0;
      m.frustumCulled = false;
      m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(CAPACITY * 3), 3);
      this.group.add(m);
      this.meshes.push(m);
    }
    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._q2 = new THREE.Quaternion();
    this._s = new THREE.Vector3();
    this._p = new THREE.Vector3();
  }

  _rebuild(cx, cy, cz) {
    const C = this.cellSize;
    const R = this.range;
    this.anchor.set((cx + 0.5) * C, (cy + 0.5) * C, (cz + 0.5) * C);
    this.group.position.copy(this.anchor);
    this.rocks.length = 0;
    const center = new THREE.Vector3();
    const palette = [
      [0.62, 0.58, 0.54], [0.5, 0.45, 0.4], [0.7, 0.62, 0.52], [0.45, 0.43, 0.42], [0.6, 0.5, 0.42],
    ];
    const perVariant = new Array(VARIANTS).fill(0);
    for (let x = cx - R; x <= cx + R; x++)
      for (let y = cy - R; y <= cy + R; y++)
        for (let z = cz - R; z <= cz + R; z++) {
          center.set((x + 0.5) * C, (y + 0.5) * C, (z + 0.5) * C);
          const dens = this.densityFn(center);
          if (dens <= 0.001) continue;
          const rnd = mulberry32(hash3(x, y, z));
          const n = Math.floor(dens * 2.6 + rnd());
          for (let k = 0; k < n; k++) {
            const variant = Math.floor(rnd() * VARIANTS);
            if (perVariant[variant] >= CAPACITY) continue;
            perVariant[variant]++;
            const u = rnd();
            const size = 12 + Math.pow(u, 5) * 900 + rnd() * 40;
            const rel = new THREE.Vector3(
              (x + rnd()) * C, (y + rnd()) * C, (z + rnd()) * C,
            ).sub(this.anchor);
            const axis = new THREE.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize();
            const q0 = new THREE.Quaternion().setFromEuler(
              new THREE.Euler(rnd() * 6.28, rnd() * 6.28, rnd() * 6.28),
            );
            const pc = palette[Math.floor(rnd() * palette.length)];
            const tint = 0.8 + rnd() * 0.4;
            this.rocks.push({
              rel, size, variant, axis, q0,
              spin: (rnd() - 0.5) * 0.4 / Math.sqrt(size / 30),
              color: [pc[0] * tint, pc[1] * tint, pc[2] * tint],
              world: new THREE.Vector3(),
              scale: 0,
            });
          }
        }
  }

  update(shipPos, time) {
    const C = this.cellSize;
    const cx = Math.floor(shipPos.x / C);
    const cy = Math.floor(shipPos.y / C);
    const cz = Math.floor(shipPos.z / C);
    const key = `${cx},${cy},${cz}`;
    if (key !== this.currentCell) {
      this.currentCell = key;
      this._rebuild(cx, cy, cz);
    }
    const counts = new Array(VARIANTS).fill(0);
    const { _m, _q, _q2, _s } = this;
    for (const r of this.rocks) {
      r.world.copy(r.rel).add(this.anchor);
      const d = r.world.distanceTo(shipPos);
      const fade = 1 - THREE.MathUtils.smoothstep(d, this.viewDist * 0.7, this.viewDist);
      r.scale = r.size * fade;
      if (fade <= 0) continue;
      const mesh = this.meshes[r.variant];
      const idx = counts[r.variant]++;
      _q2.setFromAxisAngle(r.axis, time * r.spin);
      _q.copy(r.q0).multiply(_q2);
      _s.setScalar(r.scale);
      _m.compose(r.rel, _q, _s);
      mesh.setMatrixAt(idx, _m);
      mesh.instanceColor.setXYZ(idx, r.color[0], r.color[1], r.color[2]);
    }
    for (let i = 0; i < VARIANTS; i++) {
      const m = this.meshes[i];
      m.count = counts[i];
      m.instanceMatrix.needsUpdate = true;
      m.instanceColor.needsUpdate = true;
    }
  }

  /** Gemiye en yakın çarpışan kayayı döndürür (yoksa null) */
  collide(shipPos, shipRadius) {
    let hit = null;
    for (const r of this.rocks) {
      if (r.scale <= 0) continue;
      const rad = r.scale * 0.82 + shipRadius;
      const dx = shipPos.x - r.world.x, dy = shipPos.y - r.world.y, dz = shipPos.z - r.world.z;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 < rad * rad) {
        const d = Math.sqrt(d2) || 1;
        hit = { rock: r, normal: new THREE.Vector3(dx / d, dy / d, dz / d), depth: rad - d };
        break;
      }
    }
    return hit;
  }

  /** En yakın kaya mesafesi (HUD yakınlık uyarısı için) */
  nearestDistance(shipPos) {
    let best = Infinity;
    for (const r of this.rocks) {
      if (r.scale <= 0) continue;
      const d = r.world.distanceTo(shipPos) - r.scale;
      if (d < best) best = d;
    }
    return best;
  }
}

/* ---------- Uzaktan görünen asteroit kuşağı (nokta bulutu) ---------- */
const dustVert = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
attribute float aSize;
attribute vec3 aColor;
uniform float uScale;
uniform float uNearFade;
varying vec3 vColor;
varying float vAlpha;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  float dist = -mv.z;
  float px = aSize * uScale / max(dist, 1.0);
  vAlpha = clamp(px, 0.0, 1.0) * smoothstep(uNearFade * 0.6, uNearFade, length(mv.xyz));
  gl_PointSize = clamp(px, 1.0, 2.5);
  vColor = aColor;
  gl_Position = projectionMatrix * mv;
  #include <logdepthbuf_vertex>
}
`;
const dustFrag = /* glsl */ `
#include <logdepthbuf_pars_fragment>
varying vec3 vColor;
varying float vAlpha;
void main() {
  #include <logdepthbuf_fragment>
  float d = length(gl_PointCoord - 0.5);
  if (d > 0.5) discard;
  gl_FragColor = vec4(vColor, vAlpha);
}
`;

export function createDustCloud(scene, count, sampler) {
  const pos = new Float32Array(count * 3);
  const col = new Float32Array(count * 3);
  const size = new Float32Array(count);
  const v = new THREE.Vector3();
  let anchor = null;
  for (let i = 0; i < count; i++) {
    sampler(v);
    if (!anchor) anchor = v.clone();
    pos.set([v.x - anchor.x, v.y - anchor.y, v.z - anchor.z], i * 3);
    const s = 0.12 + Math.random() * 0.14;
    col.set([s * 1.05, s * 0.95, s * 0.85], i * 3);
    size[i] = 150 + Math.pow(Math.random(), 4) * 1500;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
  g.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
  const uniforms = { uScale: { value: 800 }, uNearFade: { value: 14000 } };
  const pts = new THREE.Points(g, new THREE.ShaderMaterial({
    vertexShader: dustVert, fragmentShader: dustFrag, uniforms,
    transparent: true, depthWrite: false,
  }));
  pts.position.copy(anchor);
  pts.frustumCulled = false;
  scene.add(pts);
  return { points: pts, uniforms };
}
