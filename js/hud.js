import * as THREE from 'three';

const $ = (id) => document.getElementById(id);
const v = new THREE.Vector3();

export function fmtDist(m) {
  if (m < 1000) return `${m.toFixed(0)} m`;
  if (m < 100000) return `${(m / 1000).toFixed(1)} km`;
  return `${(m / 1000).toFixed(0)} km`;
}
export function fmtSpeed(ms) {
  if (Math.abs(ms) < 10000) return { val: ms.toFixed(0), unit: 'm/s' };
  return { val: (ms / 1000).toFixed(1), unit: 'km/s' };
}

export class HUD {
  constructor(bodies, beltRange) {
    this.bodies = bodies;
    this.beltRange = beltRange;
    this.labelsEl = $('labels');
    this.labels = bodies.map((b) => {
      const el = document.createElement('div');
      el.className = 'label';
      el.innerHTML = `<div class="name">${b.name.toUpperCase()}</div><div class="dist"></div>`;
      this.labelsEl.appendChild(el);
      return { el, dist: el.querySelector('.dist'), body: b };
    });
    this.bracket = document.createElement('div');
    this.bracket.className = 'target-bracket';
    this.labelsEl.appendChild(this.bracket);
    this.arrow = document.createElement('div');
    this.arrow.className = 'offscreen-arrow';
    this.labelsEl.appendChild(this.arrow);
    this.arrowText = document.createElement('div');
    this.arrowText.className = 'offscreen-text';
    this.labelsEl.appendChild(this.arrowText);

    this.el = {
      hud: $('hud'), speed: $('speed'), speedUnit: $('speed-unit'), mode: $('mode'),
      throttle: $('bar-throttle'), turbo: $('bar-turbo'), hull: $('bar-hull'),
      nearName: $('near-name'), nearAlt: $('near-alt'), nearG: $('near-g'),
      tName: $('target-name'), tType: $('target-type'), tRadius: $('target-radius'),
      tDist: $('target-dist'), tClosing: $('target-closing'), tGrav: $('target-grav'),
      wGrav: $('warn-gravity'), wAtmo: $('warn-atmo'), wHeat: $('warn-heat'), wCol: $('warn-collision'),
      msg: $('msg'), prograde: $('prograde'), stick: $('stick'), mapBox: $('map-box'), flash: $('flash'),
    };
    this.map = $('map');
    this.mapCtx = this.map.getContext('2d');
    this._msgTimer = 0;
    this._colTimer = 0;
    this._mapT = 0;
  }

  message(text, dur = 3) {
    this.el.msg.textContent = text;
    this.el.msg.classList.add('on');
    this._msgTimer = dur;
  }

  collisionWarning() {
    this._colTimer = 1.2;
  }

  flash(strength) {
    const f = this.el.flash;
    f.style.transition = 'none';
    f.style.opacity = String(strength);
    requestAnimationFrame(() => {
      f.style.transition = 'opacity 1.2s';
      f.style.opacity = '0';
    });
  }

  toggleMap() {
    this.el.mapBox.classList.toggle('big');
    const big = this.el.mapBox.classList.contains('big');
    const px = big ? Math.floor(Math.min(innerWidth, innerHeight) * 0.8) : 220;
    const dpr = Math.min(devicePixelRatio, 2);
    this.map.width = this.map.height = px * dpr;
  }

  update(dt, s) {
    const { camera, ship, target } = s;
    const W = innerWidth, H = innerHeight;
    const focal = (H / 2) / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const view = camera.matrixWorldInverse;

    // --- gezegen etiketleri ---
    for (const L of this.labels) {
      const b = L.body;
      v.copy(b.position).applyMatrix4(view);
      const dist = v.length();
      const surf = Math.max(dist - b.radius, 0);
      if (v.z >= 0) { L.el.style.display = 'none'; continue; }
      const sx = (v.x / -v.z) * focal + W / 2;
      const sy = (-v.y / -v.z) * focal + H / 2;
      const sr = (b.radius / Math.max(dist, b.radius * 1.0001)) * focal;
      if (sr > H * 0.35 || sx < -50 || sx > W + 50 || sy < -50 || sy > H + 50) {
        L.el.style.display = 'none';
      } else {
        L.el.style.display = 'block';
        L.el.style.left = `${sx}px`;
        L.el.style.top = `${sy - sr - 4}px`;
        L.dist.textContent = fmtDist(surf);
        L.el.classList.toggle('target', b === target);
      }
      if (b === target) L._screen = { sx, sy, sr };
    }

    // --- hedef işaretleyici ---
    if (target) {
      v.copy(target.position).applyMatrix4(view);
      const dist = v.length();
      const inFront = v.z < 0;
      const sx = inFront ? (v.x / -v.z) * focal + W / 2 : 0;
      const sy = inFront ? (-v.y / -v.z) * focal + H / 2 : 0;
      const onScreen = inFront && sx > 20 && sx < W - 20 && sy > 20 && sy < H - 20;
      if (onScreen) {
        const sr = (target.radius / Math.max(dist, target.radius * 1.0001)) * focal;
        const size = Math.max(sr * 2 + 16, 30);
        if (size < H * 0.8) {
          this.bracket.style.display = 'block';
          this.bracket.style.left = `${sx - size / 2}px`;
          this.bracket.style.top = `${sy - size / 2}px`;
          this.bracket.style.width = `${size}px`;
          this.bracket.style.height = `${size}px`;
        } else this.bracket.style.display = 'none';
        this.arrow.style.display = 'none';
        this.arrowText.style.display = 'none';
      } else {
        this.bracket.style.display = 'none';
        // ekran kenarında yön oku
        let ang = Math.atan2(-v.y, v.x);
        if (!inFront && Math.abs(v.x) < 1e-3 && Math.abs(v.y) < 1e-3) ang = Math.PI / 2;
        const rx = W / 2 - 40, ry = H / 2 - 40;
        const ax = W / 2 + Math.cos(ang) * rx;
        const ay = H / 2 + Math.sin(ang) * ry;
        this.arrow.style.display = 'block';
        this.arrow.style.left = `${ax - 9}px`;
        this.arrow.style.top = `${ay - 8}px`;
        this.arrow.style.transform = `rotate(${ang + Math.PI / 2}rad)`;
        this.arrowText.style.display = 'block';
        this.arrowText.style.left = `${W / 2 + Math.cos(ang) * (rx - 34)}px`;
        this.arrowText.style.top = `${H / 2 + Math.sin(ang) * (ry - 26)}px`;
        this.arrowText.textContent = target.name;
      }
      const toT = v.copy(target.position).sub(ship.pos);
      const d = toT.length();
      const closing = ship.vel.dot(toT.normalize());
      const e = this.el;
      e.tName.textContent = target.name;
      e.tType.textContent = target.def.typeLabel;
      e.tRadius.textContent = fmtDist(target.radius);
      e.tDist.textContent = fmtDist(Math.max(d - target.radius, 0));
      const cs = fmtSpeed(closing);
      e.tClosing.textContent = `${cs.val} ${cs.unit}`;
      e.tGrav.textContent = `${(target.def.gSurf / 1000).toFixed(1)} km/s²`;
    }

    // --- prograde (hız vektörü) ---
    const spd = ship.vel.length();
    if (spd > 5) {
      v.copy(ship.vel).normalize().transformDirection(view);
      if (v.z < 0) {
        const px = (v.x / -v.z) * focal + W / 2;
        const py = (-v.y / -v.z) * focal + H / 2;
        this.el.prograde.style.display = 'block';
        this.el.prograde.style.left = `${px}px`;
        this.el.prograde.style.top = `${py}px`;
      } else this.el.prograde.style.display = 'none';
    } else this.el.prograde.style.display = 'none';

    this.el.stick.style.left = `${W / 2 + s.stick.x * W / 2}px`;
    this.el.stick.style.top = `${H / 2 - s.stick.y * H / 2}px`;

    // --- göstergeler ---
    const sp = fmtSpeed(spd);
    this.el.speed.textContent = sp.val;
    this.el.speedUnit.textContent = sp.unit;
    this.el.throttle.style.height = `${ship.throttle * 100}%`;
    this.el.turbo.style.height = `${ship.turboEnergy * 100}%`;
    this.el.hull.style.height = `${Math.max(ship.hull, 0)}%`;
    this.el.hull.classList.toggle('low', ship.hull < 35);
    const m = this.el.mode;
    m.className = '';
    if (s.dead) m.textContent = 'İMHA EDİLDİ';
    else if (s.warp.active) { m.textContent = 'HİPERHIZ'; m.classList.add('warp'); }
    else if (s.warp.charging) { m.textContent = `HİPERHIZ ${Math.ceil(s.warp.charge * 100)}%`; m.classList.add('warp'); }
    else if (s.turboActive) { m.textContent = 'TURBO'; m.classList.add('turbo'); }
    else if (s.gravity > 0.3) { m.textContent = 'ÇEKİM ALANI'; m.classList.add('grav'); }
    else if (s.landed) m.textContent = 'YÜZEYDE';
    else m.textContent = 'SEYİR';

    if (s.nearest) {
      this.el.nearName.textContent = s.nearest.body.name;
      this.el.nearAlt.textContent = fmtDist(s.nearest.alt);
      this.el.nearG.textContent = `${(s.nearest.g).toFixed(0)} m/s²`;
    }

    // --- uyarılar ---
    this.el.wGrav.classList.toggle('on', s.gravity > 0.55 && !s.dead && !s.landed);
    this.el.wAtmo.classList.toggle('on', s.atmoHeat > 0.15 && !s.dead);
    this.el.wHeat.classList.toggle('on', s.sunHeat > 0.05 && !s.dead);
    this._colTimer -= dt;
    this.el.wCol.classList.toggle('on', this._colTimer > 0);
    if (this._msgTimer > 0) {
      this._msgTimer -= dt;
      if (this._msgTimer <= 0) this.el.msg.classList.remove('on');
    }

    this._mapT -= dt;
    if (this._mapT <= 0) {
      this._mapT = 0.1;
      this.drawMap(ship, target);
    }
  }

  drawMap(ship, target) {
    const ctx = this.mapCtx;
    const S = this.map.width;
    const half = S / 2;
    const Rmax = 2.6e6;
    const k = S / 220;
    const proj = (x, z) => {
      const r = Math.hypot(x, z);
      const rr = Math.sqrt(r / Rmax) * (half - 8 * k);
      const a = Math.atan2(z, x);
      return [half + Math.cos(a) * rr, half + Math.sin(a) * rr];
    };
    const rad = (r) => Math.sqrt(r / Rmax) * (half - 8 * k);
    ctx.clearRect(0, 0, S, S);
    // asteroit kuşağı
    ctx.strokeStyle = 'rgba(180,160,140,0.25)';
    ctx.lineWidth = Math.max(1, rad(this.beltRange[1]) - rad(this.beltRange[0]));
    ctx.beginPath();
    ctx.arc(half, half, (rad(this.beltRange[0]) + rad(this.beltRange[1])) / 2, 0, Math.PI * 2);
    ctx.stroke();
    // yörüngeler
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(127,232,255,0.15)';
    for (const b of this.bodies) {
      if (b.def.kind !== 'planet') continue;
      ctx.beginPath();
      ctx.arc(half, half, rad(b.def.orbit), 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.font = `${10 * k}px sans-serif`;
    for (const b of this.bodies) {
      const [x, y] = proj(b.position.x, b.position.z);
      const r = b.def.kind === 'star' ? 6 * k : Math.max(2 * k, Math.min(6 * k, b.radius / 9000 * k));
      ctx.fillStyle = b.def.kind === 'star' ? '#ffd27a' : b === target ? '#ffd060' : '#bfefff';
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
      if (b.def.kind !== 'moon') {
        ctx.fillStyle = b === target ? '#ffd060' : 'rgba(191,239,255,0.7)';
        ctx.fillText(b.name, x + r + 3, y + 3);
      }
    }
    // gemi
    const [sx, sy] = proj(ship.pos.x, ship.pos.z);
    const fwd = v.set(0, 0, -1).applyQuaternion(ship.quat);
    const a = Math.atan2(fwd.z, fwd.x);
    ctx.save();
    ctx.translate(sx, sy);
    ctx.rotate(a);
    ctx.fillStyle = '#7dff9a';
    ctx.shadowColor = '#7dff9a';
    ctx.shadowBlur = 6;
    ctx.beginPath();
    ctx.moveTo(8 * k, 0);
    ctx.lineTo(-5 * k, 4 * k);
    ctx.lineTo(-3 * k, 0);
    ctx.lineTo(-5 * k, -4 * k);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
}
