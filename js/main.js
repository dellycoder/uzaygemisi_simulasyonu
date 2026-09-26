import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { ImprovedNoise } from 'three/addons/math/ImprovedNoise.js';

import { createSolarSystem } from './bodies.js';
import { Sky } from './sky.js';
import { Ship } from './ship.js';
import { AsteroidField, createDustCloud } from './asteroids.js';
import { HUD } from './hud.js';
import { SpaceAudio } from './audio.js';

// ------------------------------------------------------------------
// Ayarlar
// ------------------------------------------------------------------
const CFG = {
  maxSpeed: 1500,        // m/s — normal seyir
  turboSpeed: 14000,     // m/s — turbo
  warpSpeed: 180000,     // m/s — hiperhız
  kCruise: 1.2,          // hız takibi (yerçekimi bununla yarışır)
  kTurbo: 2.4,
  kBrake: 2.8,
  kWarp: 3.0,
  turboDrain: 0.11,      // saniyede
  turboRegen: 0.06,
  warpCharge: 1.6,       // saniye
  pitchRate: 1.3, yawRate: 1.0, rollRate: 2.4,
};
const BELT_IN = 1.12e6, BELT_OUT = 1.28e6, BELT_H = 5000;

// ------------------------------------------------------------------
// Renderer / sahne
// ------------------------------------------------------------------
const container = document.getElementById('app');
const renderer = new THREE.WebGLRenderer({
  antialias: true, logarithmicDepthBuffer: true, powerPreference: 'high-performance',
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
container.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.3, 1e8);
scene.add(camera);
scene.add(new THREE.AmbientLight(0x6080a0, 0.2));

const pmrem = new THREE.PMREMGenerator(renderer);
const envMap = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

const sky = new Sky(scene, renderer);
const system = createSolarSystem(scene);
const { bodies, byName, sun } = system;
const terra = byName.Terra;

// Başlangıç noktası: Terra'nın gündüz tarafına bakan, asteroit sürüsünün arkası
const toSun = terra.position.clone().negate().normalize();
const startDir = toSun.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), 1.0).normalize();
const START_POS = terra.position.clone().addScaledVector(startDir, 98000).add(new THREE.Vector3(0, 9000, 0));
const FIELD_CENTER = terra.position.clone().addScaledVector(startDir, 64000).add(new THREE.Vector3(0, 5000, 0));
const FIELD_R = 20000;

// ------------------------------------------------------------------
// Asteroitler
// ------------------------------------------------------------------
const perlin = new ImprovedNoise();
function asteroidDensity(p) {
  let d = 0;
  const r = Math.hypot(p.x, p.z);
  if (r > BELT_IN && r < BELT_OUT && Math.abs(p.y) < BELT_H * 3) {
    const radial = THREE.MathUtils.smoothstep(r, BELT_IN, BELT_IN + 30000)
      * (1 - THREE.MathUtils.smoothstep(r, BELT_OUT - 30000, BELT_OUT));
    const vert = Math.exp(-((p.y / BELT_H) ** 2));
    const clump = 0.5 + 0.5 * perlin.noise(p.x / 50000, p.y / 50000, p.z / 50000) * 1.6;
    d += radial * vert * THREE.MathUtils.clamp(0.3 + clump * 0.7, 0, 1);
  }
  const fd = p.distanceTo(FIELD_CENTER) / FIELD_R;
  if (fd < 1) d += (1 - fd * fd) * 0.95;
  return Math.min(d, 1);
}
const field = new AsteroidField(scene, asteroidDensity);
const gauss = () => {
  let u = 0, w = 0;
  while (u === 0) u = Math.random();
  while (w === 0) w = Math.random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * w);
};
const beltDust = createDustCloud(scene, 160000, (out) => {
  const r = BELT_IN + 20000 + Math.random() * (BELT_OUT - BELT_IN - 40000);
  const a = Math.random() * Math.PI * 2;
  out.set(Math.cos(a) * r, gauss() * BELT_H * 0.8, Math.sin(a) * r);
});
const fieldDust = createDustCloud(scene, 1200, (out) => {
  let x, y, z;
  do { x = Math.random() * 2 - 1; y = Math.random() * 2 - 1; z = Math.random() * 2 - 1; } while (x * x + y * y + z * z > 1);
  out.set(x, y, z).multiplyScalar(FIELD_R * 0.9).add(FIELD_CENTER);
});

// ------------------------------------------------------------------
// Gemi
// ------------------------------------------------------------------
const shipView = new Ship(scene, envMap);
const ship = {
  pos: shipView.root.position,
  quat: shipView.root.quaternion,
  vel: new THREE.Vector3(),
  angVel: new THREE.Vector3(),
  throttle: 0.25,
  turboEnergy: 1,
  hull: 100,
  lastDamage: -99,
};
function resetShip() {
  ship.pos.copy(START_POS);
  const m = new THREE.Matrix4().lookAt(START_POS, terra.position, new THREE.Vector3(0, 1, 0));
  ship.quat.setFromRotationMatrix(m);
  ship.vel.set(0, 0, 0);
  ship.angVel.set(0, 0, 0);
  ship.throttle = 0.25;
  ship.turboEnergy = 1;
  ship.hull = 100;
  shipView.root.visible = true;
  shipView.clearExhaust();
  state.dead = false;
  state.landed = false;
  warp.active = false; warp.charging = false; warp.spool = 0;
  camRel.set(0, 6, 30).applyQuaternion(ship.quat);
}

// ------------------------------------------------------------------
// Uzay tozu (hız hissi için çizgiler)
// ------------------------------------------------------------------
const DUST_N = 700, DUST_B = 700;
const dustRel = new Float32Array(DUST_N * 3);
for (let i = 0; i < DUST_N * 3; i++) dustRel[i] = (Math.random() - 0.5) * DUST_B;
const dustGeo = new THREE.BufferGeometry();
const dustPos = new Float32Array(DUST_N * 6);
const dustCol = new Float32Array(DUST_N * 6);
dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3).setUsage(THREE.DynamicDrawUsage));
dustGeo.setAttribute('color', new THREE.BufferAttribute(dustCol, 3).setUsage(THREE.DynamicDrawUsage));
const dustLines = new THREE.LineSegments(dustGeo, new THREE.LineBasicMaterial({
  vertexColors: true, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false,
}));
dustLines.frustumCulled = false;
scene.add(dustLines);

function updateDust(dt, effVel, warpK, turboK) {
  const sp = effVel.length();
  const vis = THREE.MathUtils.smoothstep(sp, 100, 1500);
  const streak = Math.min(0.02 + warpK * 0.05, 0.08);
  const maxLen = 40 + turboK * 120 + warpK * 500;
  const h = DUST_B / 2;
  const cr = 0.6 + warpK * 0.5, cg = 0.75 - warpK * 0.2, cb = 1.0;
  for (let i = 0; i < DUST_N; i++) {
    const i3 = i * 3;
    let x = dustRel[i3] - effVel.x * dt;
    let y = dustRel[i3 + 1] - effVel.y * dt;
    let z = dustRel[i3 + 2] - effVel.z * dt;
    x = ((x + h) % DUST_B + DUST_B) % DUST_B - h;
    y = ((y + h) % DUST_B + DUST_B) % DUST_B - h;
    z = ((z + h) % DUST_B + DUST_B) % DUST_B - h;
    dustRel[i3] = x; dustRel[i3 + 1] = y; dustRel[i3 + 2] = z;
    let tx = effVel.x * streak, ty = effVel.y * streak, tz = effVel.z * streak;
    const tl = Math.hypot(tx, ty, tz);
    if (tl > maxLen) { const s = maxLen / tl; tx *= s; ty *= s; tz *= s; }
    const i6 = i * 6;
    dustPos[i6] = x; dustPos[i6 + 1] = y; dustPos[i6 + 2] = z;
    dustPos[i6 + 3] = x + tx; dustPos[i6 + 4] = y + ty; dustPos[i6 + 5] = z + tz;
    const edge = 1 - Math.min(Math.hypot(x, y, z) / h, 1);
    const b = vis * edge * (0.5 + warpK);
    dustCol[i6] = cr * b; dustCol[i6 + 1] = cg * b; dustCol[i6 + 2] = cb * b;
    dustCol[i6 + 3] = 0; dustCol[i6 + 4] = 0; dustCol[i6 + 5] = 0;
  }
  dustLines.position.copy(ship.pos);
  dustGeo.attributes.position.needsUpdate = true;
  dustGeo.attributes.color.needsUpdate = true;
}

// ------------------------------------------------------------------
// Patlama efekti
// ------------------------------------------------------------------
class Explosion {
  constructor(pos, scale = 1) {
    this.t = 0;
    this.group = new THREE.Group();
    this.group.position.copy(pos);
    scene.add(this.group);
    const N = 600;
    this.vel = new Float32Array(N * 3);
    const p = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      const d = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
      const s = (20 + Math.random() * 120) * scale;
      this.vel.set([d.x * s, d.y * s, d.z * s], i * 3);
    }
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(p, 3));
    this.pts = new THREE.Points(this.geo, new THREE.PointsMaterial({
      color: new THREE.Color(3, 1.6, 0.6), size: 2.2 * scale, blending: THREE.AdditiveBlending,
      transparent: true, depthWrite: false,
    }));
    this.pts.frustumCulled = false;
    this.group.add(this.pts);
    this.ball = new THREE.Mesh(
      new THREE.SphereGeometry(1, 32, 16),
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(4, 2.2, 0.8), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
      }),
    );
    this.group.add(this.ball);
    this.light = new THREE.PointLight(0xffaa55, 5000, 800 * scale, 2);
    this.group.add(this.light);
    this.scale = scale;
  }
  update(dt) {
    this.t += dt;
    const pa = this.geo.attributes.position;
    for (let i = 0; i < pa.count; i++) {
      pa.array[i * 3] += this.vel[i * 3] * dt;
      pa.array[i * 3 + 1] += this.vel[i * 3 + 1] * dt;
      pa.array[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
    }
    pa.needsUpdate = true;
    const k = Math.max(0, 1 - this.t / 3);
    this.pts.material.opacity = k;
    const bs = (8 + this.t * 90) * this.scale;
    this.ball.scale.setScalar(bs);
    this.ball.material.opacity = Math.max(0, 1 - this.t * 1.5);
    this.light.intensity = 5000 * k * k;
    return this.t < 3;
  }
  dispose() {
    scene.remove(this.group);
    this.geo.dispose();
    this.pts.material.dispose();
    this.ball.geometry.dispose();
    this.ball.material.dispose();
  }
}
let explosions = [];

// ------------------------------------------------------------------
// Post-processing
// ------------------------------------------------------------------
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.7, 0.5, 0.92);
composer.addPass(bloom);
composer.addPass(new OutputPass());

// ------------------------------------------------------------------
// Girdi
// ------------------------------------------------------------------
const keys = new Set();
const mouse = { x: 0, y: 0, inside: false };
let started = false;
let paused = false;
let camMode = 0;
let camZoom = 1;
let targetIdx = bodies.indexOf(terra);

const hud = new HUD(bodies, [BELT_IN, BELT_OUT]);
const audio = new SpaceAudio();

addEventListener('keydown', (e) => {
  if (e.code === 'Tab') e.preventDefault();
  if (e.code === 'Space') e.preventDefault();
  if (!started) return;
  if (e.repeat) { keys.add(e.code); return; }
  keys.add(e.code);
  switch (e.code) {
    case 'KeyC':
      camMode = (camMode + 1) % 3;
      hud.message(['Takip kamerası', 'Uzak takip kamerası', 'Kokpit kamerası'][camMode], 1.5);
      break;
    case 'Tab':
      targetIdx = (targetIdx + 1) % bodies.length;
      hud.message(`Hedef: ${bodies[targetIdx].name}`, 1.5);
      break;
    case 'KeyJ': toggleWarp(); break;
    case 'KeyH': document.getElementById('help').classList.toggle('hidden'); break;
    case 'KeyM': hud.toggleMap(); break;
    case 'KeyP': paused = !paused; hud.message(paused ? 'DURAKLATILDI' : 'Devam', paused ? 999 : 1); break;
    case 'KeyR': if (!state.dead) { resetShip(); hud.message('Başlangıç noktasına dönüldü', 2); } break;
    case 'KeyX': ship.throttle = 0; break;
  }
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());
addEventListener('mousemove', (e) => {
  mouse.x = (e.clientX / innerWidth) * 2 - 1;
  mouse.y = -((e.clientY / innerHeight) * 2 - 1);
  mouse.inside = true;
});
document.addEventListener('mouseleave', () => { mouse.inside = false; });
addEventListener('wheel', (e) => {
  camZoom = THREE.MathUtils.clamp(camZoom * (e.deltaY > 0 ? 1.1 : 0.9), 0.5, 4);
}, { passive: true });

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  composer.setSize(innerWidth, innerHeight);
});

// ------------------------------------------------------------------
// Durum
// ------------------------------------------------------------------
const state = {
  dead: false, deadTimer: 0, landed: false,
  gravity: 0, atmoHeat: 0, sunHeat: 0, turboActive: false, shake: 0,
  nearest: null,
};
const warp = { active: false, charging: false, charge: 0, spool: 0 };
const camRel = new THREE.Vector3(0, 6, 30);

function inGravityWell(margin = 1.0) {
  for (const b of bodies) {
    if (b.position.distanceTo(ship.pos) < b.gravRange * margin) return b;
  }
  return null;
}

function toggleWarp() {
  if (state.dead) return;
  if (warp.active || warp.charging) {
    warp.active = false; warp.charging = false;
    hud.message('Hiperhız kapatıldı', 1.5);
    return;
  }
  const well = inGravityWell(1.15);
  if (well) {
    hud.message(`${well.name} yerçekimi kuyusunda hiperhız kullanılamaz!`, 2.5);
    audio.beep(220, 0.2, 0.15);
    return;
  }
  warp.charging = true;
  warp.charge = 0;
  hud.message('Hiperhız motoru şarj ediliyor…', 1.5);
}

function destroyShip(reason) {
  if (state.dead) return;
  state.dead = true;
  state.deadTimer = 4;
  shipView.root.visible = false;
  warp.active = false; warp.charging = false;
  explosions.push(new Explosion(ship.pos, 1.5));
  audio.boom(1);
  hud.flash(0.9);
  hud.message(`${reason} — gemi imha edildi. Yeniden doğuluyor…`, 4);
  state.shake = 3;
}

function damage(amount, t) {
  ship.hull -= amount;
  ship.lastDamage = t;
  if (ship.hull <= 0) destroyShip('Gövde bütünlüğü kayboldu');
}

// ------------------------------------------------------------------
// Fizik adımı
// ------------------------------------------------------------------
const _g = new THREE.Vector3();
const _gTot = new THREE.Vector3();
const _fwd = new THREE.Vector3();
const _tmp = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const effVel = new THREE.Vector3();

function steer(dt) {
  let pitch = 0, yaw = 0, roll = 0;
  if (mouse.inside && started) {
    const dz = 0.06;
    const f = (x) => (Math.abs(x) < dz ? 0 : (x - Math.sign(x) * dz) / (1 - dz));
    pitch += THREE.MathUtils.clamp(f(mouse.y) * 1.6, -1, 1);
    yaw -= THREE.MathUtils.clamp(f(mouse.x) * 1.6, -1, 1);
  }
  if (keys.has('ArrowUp')) pitch += 1;
  if (keys.has('ArrowDown')) pitch -= 1;
  if (keys.has('ArrowLeft') || keys.has('KeyQ')) yaw += 1;
  if (keys.has('ArrowRight') || keys.has('KeyE')) yaw -= 1;
  if (keys.has('KeyA')) roll += 1;
  if (keys.has('KeyD')) roll -= 1;

  // Otomatik hedefe yönelme
  if (keys.has('KeyT')) {
    const tgt = bodies[targetIdx];
    _tmp.copy(tgt.position).sub(ship.pos).normalize();
    _q.copy(ship.quat).invert();
    _tmp.applyQuaternion(_q);
    if (_tmp.z > 0.2) { yaw = _tmp.x >= 0 ? -1 : 1; pitch = 0; }
    else {
      yaw = THREE.MathUtils.clamp(-_tmp.x * 4, -1, 1);
      pitch = THREE.MathUtils.clamp(_tmp.y * 4, -1, 1);
    }
  }

  let agility = 1;
  if (state.turboActive) agility = 0.6;
  if (warp.active) agility = 0.12;
  const target = _tmp.set(pitch * CFG.pitchRate, yaw * CFG.yawRate, roll * CFG.rollRate).multiplyScalar(agility);
  ship.angVel.lerp(target, 1 - Math.exp(-5 * dt));
  _e.set(ship.angVel.x * dt, ship.angVel.y * dt, ship.angVel.z * dt, 'XYZ');
  _q.setFromEuler(_e);
  ship.quat.multiply(_q).normalize();

  // Görsel yatış
  shipView.model.rotation.z = THREE.MathUtils.lerp(shipView.model.rotation.z, ship.angVel.y * 0.35, 1 - Math.exp(-4 * dt));
  shipView.model.rotation.x = THREE.MathUtils.lerp(shipView.model.rotation.x, ship.angVel.x * 0.08, 1 - Math.exp(-4 * dt));
}

function physics(dt, t) {
  // Gaz
  if (keys.has('KeyW')) ship.throttle = Math.min(1, ship.throttle + dt * 0.6);
  if (keys.has('KeyS')) ship.throttle = Math.max(0, ship.throttle - dt * 0.6);

  // Turbo
  const wantTurbo = (keys.has('ShiftLeft') || keys.has('ShiftRight')) && !warp.active;
  state.turboActive = wantTurbo && ship.turboEnergy > 0.01;
  if (state.turboActive) ship.turboEnergy = Math.max(0, ship.turboEnergy - CFG.turboDrain * dt);
  else if (!wantTurbo) ship.turboEnergy = Math.min(1, ship.turboEnergy + CFG.turboRegen * dt);

  // Hiperhız
  if (warp.charging) {
    warp.charge += dt / CFG.warpCharge;
    if (inGravityWell(1.15)) { warp.charging = false; hud.message('Hiperhız iptal: yerçekimi alanı', 2); }
    else if (warp.charge >= 1) {
      warp.charging = false; warp.active = true;
      hud.message('HİPERHIZ!', 1.5);
      audio.beep(440, 0.15, 0.1);
    }
  }
  if (warp.active) {
    warp.spool = Math.min(1, warp.spool + dt * 0.5);
    // gezegene yaklaşınca otomatik çıkış
    for (const b of bodies) {
      const d = b.position.distanceTo(ship.pos);
      if (d < b.gravRange * 1.6) {
        warp.active = false;
        hud.message(`${b.name} yakınında hiperhızdan çıkıldı`, 3);
        ship.vel.setLength(Math.min(ship.vel.length(), CFG.maxSpeed * 2));
        audio.beep(330, 0.2, 0.12);
        break;
      }
    }
  } else warp.spool = Math.max(0, warp.spool - dt * 2.5);

  const brake = keys.has('Space');
  let targetSpeed = ship.throttle * CFG.maxSpeed;
  let k = CFG.kCruise;
  if (state.turboActive) { targetSpeed = CFG.turboSpeed; k = CFG.kTurbo; }
  if (warp.active) { targetSpeed = CFG.warpSpeed * warp.spool; k = CFG.kWarp; }
  if (brake && !warp.active) { targetSpeed = 0; k = CFG.kBrake; }

  const speedNow = ship.vel.length();
  const steps = THREE.MathUtils.clamp(Math.ceil((speedNow * dt) / 60), 1, 24);
  const h = dt / steps;
  let gMaxRatio = 0;
  state.atmoHeat = 0;
  state.sunHeat = 0;
  state.landed = false;
  let nearest = null;

  for (let s = 0; s < steps && !state.dead; s++) {
    _fwd.set(0, 0, -1).applyQuaternion(ship.quat);
    // İtki: hız vektörü, burnun gösterdiği yöne ve hedef hıza doğru yakınsar
    _tmp.copy(_fwd).multiplyScalar(targetSpeed);
    ship.vel.lerp(_tmp, 1 - Math.exp(-k * h));

    // Yerçekimi
    _gTot.set(0, 0, 0);
    if (!warp.active) {
      for (const b of bodies) {
        const g = b.gravityAt(ship.pos, _g);
        if (g > 0) {
          _gTot.add(_g);
          // "kaçış zorluğu": çekimin normal motor gücüne oranı
          gMaxRatio = Math.max(gMaxRatio, g / (CFG.kCruise * CFG.maxSpeed));
        }
      }
    }
    ship.vel.addScaledVector(_gTot, h);
    ship.pos.addScaledVector(ship.vel, h);

    // Gezegen yüzeyi / atmosfer
    for (const b of bodies) {
      _tmp.subVectors(ship.pos, b.position);
      const d = _tmp.length();
      const alt = d - b.radius;
      if (!nearest || alt < nearest.alt) nearest = { body: b, alt, g: b.def.gSurf * (b.radius / Math.max(d, b.radius)) ** 2 };
      if (b.def.kind === 'star') {
        if (alt < b.radius * 1.5) state.sunHeat = Math.max(state.sunHeat, 1 - alt / (b.radius * 1.5));
        if (alt < shipView.radius) { destroyShip(`${b.name} yıldızına düştün`); break; }
        continue;
      }
      const atm = b.def.atm;
      if (atm) {
        const top = b.radius * (atm.scale - 1);
        if (alt < top) {
          const dens = 1 - Math.max(alt, 0) / top;
          ship.vel.multiplyScalar(Math.exp(-dens * dens * 0.35 * h));
          const heat = dens * THREE.MathUtils.smoothstep(ship.vel.length(), 900, 5000);
          state.atmoHeat = Math.max(state.atmoHeat, heat);
        }
      }
      if (alt < shipView.radius * 0.6) {
        const n = _tmp.divideScalar(d);
        const vr = -ship.vel.dot(n);
        if (vr > 380) { destroyShip(`${b.name} yüzeyine çakıldın`); break; }
        // yumuşak temas: yüzeyde kal
        ship.pos.copy(b.position).addScaledVector(n, b.radius + shipView.radius * 0.6);
        if (vr > 0) ship.vel.addScaledVector(n, vr);
        ship.vel.multiplyScalar(Math.exp(-2 * h));
        state.landed = true;
      }
    }

    // Asteroit çarpışması (hiperhızda saptırıcı kalkan korur)
    if (!warp.active && !state.dead) {
      const hit = field.collide(ship.pos, shipView.radius * 0.8);
      if (hit) {
        const vn = -ship.vel.dot(hit.normal);
        ship.pos.addScaledVector(hit.normal, hit.depth + 0.5);
        if (vn > 0) {
          ship.vel.addScaledVector(hit.normal, vn * 1.5);
          const dmg = vn * 0.022;
          const local = hit.normal.clone().negate().applyQuaternion(_q.copy(ship.quat).invert());
          shipView.shieldHit(local);
          hud.collisionWarning();
          audio.thud(Math.min(vn / 2000, 1));
          state.shake = Math.min(2.5, state.shake + vn / 800);
          damage(dmg, t);
          if (ship.hull > 0 && dmg > 1) hud.flash(Math.min(0.5, dmg / 60));
        }
      }
    }
  }

  // Güneş ısısı hasarı
  if (state.sunHeat > 0.35) damage(state.sunHeat * 12 * dt, t);
  if (state.atmoHeat > 0.75) damage((state.atmoHeat - 0.75) * 30 * dt, t);
  // Onarım
  if (!state.dead && t - ship.lastDamage > 5) ship.hull = Math.min(100, ship.hull + 2 * dt);

  state.gravity = gMaxRatio;
  state.nearest = nearest;
}

// ------------------------------------------------------------------
// Kamera
// ------------------------------------------------------------------
const CAM_OFFSETS = [new THREE.Vector3(0, 5.2, 22), new THREE.Vector3(0, 13, 60), new THREE.Vector3(0, 0.95, -2.2)];
const _camTarget = new THREE.Vector3();
const _camQ = new THREE.Quaternion();
function updateCamera(dt, turboK) {
  const off = _camTarget.copy(CAM_OFFSETS[camMode]);
  if (camMode !== 2) {
    off.multiplyScalar(camZoom);
    off.z += turboK * 5 * camZoom;
  }
  off.applyQuaternion(ship.quat);
  if (camMode === 2) {
    camRel.copy(off);
    camera.quaternion.copy(ship.quat);
  } else {
    camRel.lerp(off, 1 - Math.exp(-7 * dt));
    camera.quaternion.slerp(_camQ.copy(ship.quat), 1 - Math.exp(-9 * dt));
  }
  camera.position.copy(ship.pos).add(camRel);

  // sarsıntı
  const shake = state.shake + state.gravity * 0.15 + turboK * 0.12 + state.atmoHeat * 0.6 + warp.spool * 0.1;
  if (shake > 0.001) {
    const s = shake * (camMode === 2 ? 0.05 : 0.18);
    camera.position.x += (Math.random() - 0.5) * s;
    camera.position.y += (Math.random() - 0.5) * s;
    camera.position.z += (Math.random() - 0.5) * s;
  }
  state.shake = Math.max(0, state.shake - dt * 2.5);

  const fov = 62 + turboK * 14 + warp.spool * 30;
  if (Math.abs(camera.fov - fov) > 0.01) {
    camera.fov = THREE.MathUtils.lerp(camera.fov, fov, 1 - Math.exp(-3 * dt));
    camera.updateProjectionMatrix();
  }
  shipView.model.visible = camMode !== 2;
}

// ------------------------------------------------------------------
// Döngü
// ------------------------------------------------------------------
const clock = new THREE.Clock();
let time = 0;
let turboK = 0;
const warpFx = document.getElementById('warp-fx');

function frame() {
  requestAnimationFrame(frame);
  let dt = Math.min(clock.getDelta(), 0.05);
  if (paused) dt = 0;
  time += dt;

  for (const b of bodies) b.updateOrbit(dt);

  if (!state.dead) {
    if (started) steer(dt);
    physics(dt, time);
  } else {
    state.deadTimer -= dt;
    ship.vel.multiplyScalar(Math.exp(-3 * dt));
    if (state.deadTimer <= 0) { resetShip(); hud.message('Yeni gemi hazır', 2); }
  }
  explosions = explosions.filter((e) => (e.update(dt) ? true : (e.dispose(), false)));

  turboK = THREE.MathUtils.lerp(turboK, state.turboActive ? 1 : 0, 1 - Math.exp(-4 * dt));
  const power = keys.has('Space') ? 0 : ship.throttle;
  shipView.updateVisuals(dt, time, state.dead ? 0 : power, state.dead ? 0 : turboK, warp.spool, ship.vel);
  shipView.setHeat(state.dead ? 0 : Math.min(1, state.atmoHeat * 1.3 + state.sunHeat * 0.5), time);
  shipView.updateShield(dt);

  updateCamera(dt, turboK);
  camera.updateMatrixWorld();

  field.update(ship.pos, time);
  effVel.copy(ship.vel);
  if (effVel.length() > 5000) effVel.setLength(5000);
  updateDust(dt, effVel, warp.spool, turboK);

  const pixelScale = (innerHeight / 2) / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  for (const b of bodies) b.update(dt, time, camera, sun.position, pixelScale);
  sky.update(camera, time);

  // Belt tozu, kayaların görünür olduğu yakın mesafede solar
  beltDust.uniforms.uScale.value = pixelScale;
  fieldDust.uniforms.uScale.value = pixelScale;

  warpFx.style.opacity = String(warp.spool * 0.9 + (warp.charging ? warp.charge * 0.3 : 0));
  bloom.strength = 0.7 + warp.spool * 0.4;

  audio.update(dt, {
    power: state.dead ? 0 : power, turbo: state.dead ? 0 : turboK, warp: warp.spool,
    gravity: state.dead ? 0 : state.gravity, atmo: state.atmoHeat,
  });

  if (started) {
    hud.update(dt, {
      camera, ship, target: bodies[targetIdx], stick: mouse.inside ? mouse : { x: 0, y: 0 },
      warp, turboActive: state.turboActive, gravity: state.gravity, atmoHeat: state.atmoHeat,
      sunHeat: state.sunHeat, dead: state.dead, landed: state.landed, nearest: state.nearest,
    });
  }

  composer.render();
}

// ------------------------------------------------------------------
// Başlat
// ------------------------------------------------------------------
resetShip();
ship.throttle = 0.15;
camera.position.copy(ship.pos).add(camRel);
camera.quaternion.copy(ship.quat);
camera.updateMatrixWorld();
field.update(ship.pos, 0);
for (const b of bodies) b.update(0, 0, camera, sun.position, 500);
renderer.compile(scene, camera);
frame();

const startBtn = document.getElementById('start-btn');
document.getElementById('loading').textContent = 'Hazır.';
startBtn.disabled = false;
startBtn.addEventListener('click', () => {
  started = true;
  audio.start();
  const s = document.getElementById('start-screen');
  s.style.opacity = '0';
  setTimeout(() => s.remove(), 800);
  document.getElementById('hud').classList.remove('hidden');
  ship.throttle = 0.3;
  hud.message('Terra\'ya hoş geldin, pilot! Önündeki asteroit sürüsünden geç.', 5);
  const dpr = Math.min(devicePixelRatio, 2);
  hud.map.width = hud.map.height = 220 * dpr;
});

// test/hata ayıklama erişimi
window.__sim = { ship, state, warp, bodies, keys, camera, field, FIELD_CENTER };
