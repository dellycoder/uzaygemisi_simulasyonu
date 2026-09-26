import * as THREE from 'three';
import {
  sphereVert, planetFrag, cloudFrag, atmosphereFrag, ringVert, ringFrag, sunFrag,
} from './shaders/planetShaders.js';

// Ölçek: 1 birim = 1 metre. Gemi ~14 m, gezegenler binlerce kat büyük.
// gSurf: yüzeydeki çekim ivmesi (m/s²), oyun dengesi için ayarlanmıştır.
const c = (hex) => new THREE.Color(hex);

export const BODY_DEFS = [
  {
    name: 'Helios', kind: 'star', typeLabel: 'Sarı cüce yıldız',
    radius: 80000, orbit: 0, angle: 0, gSurf: 14000, gravRangeK: 4.5, spin: 0.002,
  },
  {
    name: 'Hermes', kind: 'planet', typeLabel: 'Kayalık gezegen', type: 1,
    radius: 6000, orbit: 300000, angle: 2.3, gSurf: 2600, gravRangeK: 4.5, spin: 0.004, tilt: 0.02,
    colors: [c('#8a8580'), c('#b3aca3'), c('#5d5751'), c('#000'), c('#000')],
    atm: null, bump: 0.012, seed: [3.1, 7.7, 1.2],
  },
  {
    name: 'Terra', kind: 'planet', typeLabel: 'Yaşanabilir okyanus dünyası', type: 0,
    radius: 20000, orbit: 600000, angle: 0.4, gSurf: 5200, gravRangeK: 4.5, spin: 0.0035, tilt: 0.41,
    colors: [c('#031a45'), c('#0e5a8a'), c('#2f6a24'), c('#6d7f35'), c('#000')],
    atm: { color: c('#4d9dff'), sunset: c('#ff7a3d'), scale: 1.06, intensity: 1.8 },
    clouds: true, bump: 0.006, seed: [11.3, 2.2, 5.9],
  },
  {
    name: 'Selene', kind: 'moon', parent: 'Terra', typeLabel: 'Uydu', type: 1,
    radius: 5200, orbit: 78000, angle: 1.6, orbitSpeed: 0.0012, gSurf: 1800, gravRangeK: 4.0,
    spin: 0.0012, tilt: 0.1,
    colors: [c('#77736e'), c('#a9a49e'), c('#46433f'), c('#000'), c('#000')],
    atm: null, bump: 0.015, seed: [5.5, 1.3, 8.8],
  },
  {
    name: 'Ares', kind: 'planet', typeLabel: 'Çöl gezegeni', type: 2,
    radius: 12000, orbit: 900000, angle: -0.6, gSurf: 3600, gravRangeK: 4.5, spin: 0.0033, tilt: 0.44,
    colors: [c('#b4552a'), c('#5e2c18'), c('#d8925d'), c('#000'), c('#000')],
    atm: { color: c('#d88a5a'), sunset: c('#4a78c4'), scale: 1.04, intensity: 0.9 },
    bump: 0.012, seed: [2.4, 6.6, 3.3],
  },
  {
    name: 'Zeus', kind: 'planet', typeLabel: 'Gaz devi', type: 3,
    radius: 60000, orbit: 1700000, angle: 1.1, gSurf: 8000, gravRangeK: 4.0, spin: 0.006, tilt: 0.05,
    colors: [c('#c9a67c'), c('#e8dcc4'), c('#8a5a3a'), c('#7b6a5c'), c('#b5462a')],
    atm: { color: c('#e0c49a'), sunset: c('#a0603a'), scale: 1.03, intensity: 0.8 },
    rings: { inner: 1.35, outer: 2.4, colA: c('#b8a58a'), colB: c('#e4d6bd'), opacity: 0.85 },
    seed: [4.4, 8.1, 2.7],
  },
  {
    name: 'Poseidon', kind: 'planet', typeLabel: 'Buz devi', type: 4,
    radius: 35000, orbit: 2400000, angle: -2.2, gSurf: 6000, gravRangeK: 4.0, spin: 0.005, tilt: 0.5,
    colors: [c('#4fa3c7'), c('#7fd0e6'), c('#2e6f9e'), c('#000'), c('#000')],
    atm: { color: c('#7fd8ff'), sunset: c('#3a7aff'), scale: 1.05, intensity: 1.3 },
    rings: { inner: 1.6, outer: 1.9, colA: c('#6a7c86'), colB: c('#a0b4c0'), opacity: 0.35 },
    seed: [9.9, 3.3, 6.1],
  },
];

const tmpV = new THREE.Vector3();
const tmpV2 = new THREE.Vector3();

function sphereMaterial(frag, uniforms, extra = {}) {
  return new THREE.ShaderMaterial({
    vertexShader: sphereVert,
    fragmentShader: frag,
    uniforms,
    ...extra,
  });
}

export class Body {
  constructor(def) {
    this.def = def;
    this.name = def.name;
    this.radius = def.radius;
    this.gravRange = def.radius * def.gravRangeK;
    this.group = new THREE.Group();        // konum
    this.tilt = new THREE.Group();         // eksen eğikliği
    this.tilt.rotation.z = def.tilt || 0;
    this.group.add(this.tilt);
    this.position = this.group.position;
    this.orbitAngle = def.angle;
    this.parent = null;
    this.velocity = new THREE.Vector3();
    this.sunDirV = new THREE.Vector3();
    this.centerV = new THREE.Vector3();

    const segs = def.radius > 30000 ? 256 : 192;
    const geo = new THREE.SphereGeometry(def.radius, segs, segs / 2);

    if (def.kind === 'star') {
      this.uniforms = { uRadius: { value: def.radius }, uTime: { value: 0 } };
      this.surface = new THREE.Mesh(geo, sphereMaterial(sunFrag, this.uniforms));
      this.tilt.add(this.surface);
      this._buildCorona();
      this.light = new THREE.PointLight(0xfff2e0, 2.0, 0, 0);
      this.group.add(this.light);
    } else {
      const col = def.colors;
      this.uniforms = {
        uType: { value: def.type },
        uSeed: { value: new THREE.Vector3(...def.seed) },
        uSunDirV: { value: this.sunDirV },
        uRadius: { value: def.radius },
        uTime: { value: 0 },
        uBump: { value: def.bump || 0 },
        uOctaves: { value: 6 },
        uCol1: { value: col[0] }, uCol2: { value: col[1] }, uCol3: { value: col[2] },
        uCol4: { value: col[3] }, uCol5: { value: col[4] },
        uAtmColor: { value: def.atm ? def.atm.color.clone().multiplyScalar(0.6) : new THREE.Color(0, 0, 0) },
      };
      this.surface = new THREE.Mesh(geo, sphereMaterial(planetFrag, this.uniforms, {
        extensions: { derivatives: true },
      }));
      this.tilt.add(this.surface);

      if (def.clouds) {
        this.cloudUniforms = {
          uRadius: { value: def.radius * 1.012 },
          uSunDirV: { value: this.sunDirV },
          uSeed: { value: new THREE.Vector3(...def.seed).multiplyScalar(1.7) },
          uTime: { value: 0 },
          uOctaves: { value: 6 },
        };
        this.clouds = new THREE.Mesh(
          new THREE.SphereGeometry(def.radius * 1.012, segs, segs / 2),
          sphereMaterial(cloudFrag, this.cloudUniforms, { transparent: true, depthWrite: false }),
        );
        this.clouds.renderOrder = 1;
        this.tilt.add(this.clouds);
      }

      if (def.atm) {
        const Ra = def.radius * def.atm.scale;
        this.atmUniforms = {
          uRadius: { value: Ra },
          uCenterV: { value: this.centerV },
          uSunDirV: { value: this.sunDirV },
          uR: { value: def.radius },
          uRa: { value: Ra },
          uColor: { value: def.atm.color },
          uSunset: { value: def.atm.sunset },
          uIntensity: { value: def.atm.intensity },
        };
        this.atmosphere = new THREE.Mesh(
          new THREE.SphereGeometry(Ra, 128, 64),
          sphereMaterial(atmosphereFrag, this.atmUniforms, {
            side: THREE.BackSide, transparent: true, depthWrite: false,
            blending: THREE.AdditiveBlending,
          }),
        );
        this.atmosphere.renderOrder = 2;
        this.group.add(this.atmosphere);
      }

      if (def.rings) {
        const r = def.rings;
        this.ringUniforms = {
          uInner: { value: def.radius * r.inner },
          uOuter: { value: def.radius * r.outer },
          uCenterV: { value: this.centerV },
          uSunDirV: { value: this.sunDirV },
          uPlanetR: { value: def.radius },
          uColA: { value: r.colA }, uColB: { value: r.colB },
          uSeed: { value: def.seed[0] },
          uOpacity: { value: r.opacity },
        };
        const ring = new THREE.Mesh(
          new THREE.RingGeometry(def.radius * r.inner, def.radius * r.outer, 256, 1),
          new THREE.ShaderMaterial({
            vertexShader: ringVert, fragmentShader: ringFrag, uniforms: this.ringUniforms,
            side: THREE.DoubleSide, transparent: true, depthWrite: false,
          }),
        );
        ring.rotation.x = -Math.PI / 2;
        ring.renderOrder = 3;
        this.tilt.add(ring);
        this.ring = ring;
      }
    }
  }

  _buildCorona() {
    const size = 256;
    const cv = document.createElement('canvas');
    cv.width = cv.height = size;
    const g = cv.getContext('2d');
    const grd = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    grd.addColorStop(0.0, 'rgba(255,245,220,1)');
    grd.addColorStop(0.18, 'rgba(255,220,150,0.9)');
    grd.addColorStop(0.3, 'rgba(255,170,80,0.35)');
    grd.addColorStop(0.55, 'rgba(255,120,40,0.08)');
    grd.addColorStop(1.0, 'rgba(0,0,0,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, size, size);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.SpriteMaterial({
      map: tex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
      color: new THREE.Color(1.3, 1.1, 0.85),
    });
    this.corona = new THREE.Sprite(mat);
    this.corona.scale.setScalar(this.radius * 7);
    this.group.add(this.corona);
    const mat2 = mat.clone();
    mat2.color = new THREE.Color(0.3, 0.22, 0.15);
    this.corona2 = new THREE.Sprite(mat2);
    this.corona2.scale.setScalar(this.radius * 22);
    this.group.add(this.corona2);
  }

  // Yörünge (uydular ebeveynlerinin etrafında döner)
  updateOrbit(dt) {
    const d = this.def;
    if (this.parent) {
      const prev = tmpV2.copy(this.position);
      this.orbitAngle += (d.orbitSpeed || 0) * dt;
      this.position.set(
        Math.cos(this.orbitAngle) * d.orbit,
        Math.sin(this.orbitAngle * 0.7) * d.orbit * 0.05,
        Math.sin(this.orbitAngle) * d.orbit,
      ).add(this.parent.position);
      if (dt > 0) this.velocity.subVectors(this.position, prev).divideScalar(dt);
    } else if (!this._placed) {
      this.position.set(Math.cos(d.angle) * d.orbit, 0, Math.sin(d.angle) * d.orbit);
      this._placed = true;
    }
  }

  update(dt, time, camera, sunPos, pixelScale) {
    this.surface.rotation.y += this.def.spin * dt;
    this.uniforms.uTime.value = time;
    if (this.clouds) {
      this.clouds.rotation.y += this.def.spin * 1.25 * dt;
      this.cloudUniforms.uTime.value = time;
    }
    // Görünüm uzayında güneş yönü ve merkez
    const view = camera.matrixWorldInverse;
    tmpV.subVectors(sunPos, this.position).normalize();
    this.sunDirV.copy(tmpV).transformDirection(view);
    this.centerV.copy(this.position).applyMatrix4(view);

    // Mesafeye göre gürültü oktavı (yakında daha fazla detay)
    const dist = Math.max(this.centerV.length() - this.radius, 1);
    const pixR = (this.radius / dist) * pixelScale;
    const oct = THREE.MathUtils.clamp(Math.round(Math.log2(Math.max(pixR, 1)) - 0.5), 3, 10);
    if (this.uniforms.uOctaves) this.uniforms.uOctaves.value = oct;
    if (this.cloudUniforms) this.cloudUniforms.uOctaves.value = Math.min(oct, 7);
  }

  // Yerçekimi ivmesi (dünya yönünde vektör) — out'a yazar, büyüklüğü döndürür
  gravityAt(pos, out) {
    out.subVectors(this.position, pos);
    const r = out.length();
    if (r > this.gravRange || r < 1) { out.set(0, 0, 0); return 0; }
    const R = this.radius;
    const fade = 1 - THREE.MathUtils.smoothstep(r, this.gravRange * 0.65, this.gravRange);
    const g = this.def.gSurf * (R * R) / (Math.max(r, R) ** 2) * fade;
    out.multiplyScalar(g / r);
    return g;
  }
}

export function createSolarSystem(scene) {
  const bodies = BODY_DEFS.map((d) => new Body(d));
  const byName = Object.fromEntries(bodies.map((b) => [b.name, b]));
  for (const b of bodies) {
    if (b.def.parent) b.parent = byName[b.def.parent];
  }
  // önce ebeveynler
  for (const b of bodies) if (!b.parent) b.updateOrbit(0);
  for (const b of bodies) if (b.parent) b.updateOrbit(0);
  for (const b of bodies) scene.add(b.group);
  return { bodies, byName, sun: byName.Helios };
}
