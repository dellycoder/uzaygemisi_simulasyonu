import * as THREE from 'three';

// Gemi -Z yönüne bakar. Boyu ~15 m.

function hullTexture() {
  const S = 1024;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const g = cv.getContext('2d');
  g.fillStyle = '#a4a9b1';
  g.fillRect(0, 0, S, S);
  // hafif kir/leke
  for (let i = 0; i < 3000; i++) {
    const x = Math.random() * S, y = Math.random() * S, r = Math.random() * 18 + 2;
    g.fillStyle = `rgba(${60 + Math.random() * 40},${60 + Math.random() * 40},${70 + Math.random() * 40},${Math.random() * 0.05})`;
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  }
  // paneller
  const rows = 16;
  for (let r = 0; r < rows; r++) {
    const y = (r / rows) * S;
    let x = 0;
    while (x < S) {
      const w = 40 + Math.random() * 160;
      const shade = 190 + Math.random() * 30;
      g.fillStyle = `rgba(${shade},${shade + 3},${shade + 8},0.35)`;
      g.fillRect(x + 2, y + 2, w - 4, S / rows - 4);
      g.strokeStyle = 'rgba(40,45,55,0.55)';
      g.lineWidth = 2;
      g.strokeRect(x + 1, y + 1, w - 2, S / rows - 2);
      // perçinler
      g.fillStyle = 'rgba(50,55,60,0.5)';
      for (let k = 6; k < w - 4; k += 14) {
        g.fillRect(x + k, y + 5, 2, 2);
        g.fillRect(x + k, y + S / rows - 7, 2, 2);
      }
      x += w;
    }
  }
  // uyarı şeritleri
  g.fillStyle = 'rgba(210,90,30,0.85)';
  g.fillRect(0, S * 0.495, S, S * 0.012);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  return tex;
}

const flameVert = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
varying vec2 vUv;
varying vec3 vN;
varying vec3 vV;
void main() {
  vUv = uv;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vN = normalize(normalMatrix * normal);
  vV = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
  #include <logdepthbuf_vertex>
}
`;
const flameFrag = /* glsl */ `
#include <logdepthbuf_pars_fragment>
uniform float uTime;
uniform float uPower;
uniform vec3 uColorCore;
uniform vec3 uColorOuter;
varying vec2 vUv;
varying vec3 vN;
varying vec3 vV;
void main() {
  #include <logdepthbuf_fragment>
  // along: 1 = nozül, 0 = uç
  float along = 1.0 - vUv.y;
  float flick = 0.85 + 0.15 * sin(uTime * 60.0 + vUv.x * 30.0) * sin(uTime * 37.0);
  float edge = pow(abs(dot(normalize(vN), normalize(vV))), 1.5);
  float shock = 0.75 + 0.25 * sin(along * 40.0 - uTime * 80.0);
  float a = pow(along, 1.6) * edge * flick * shock;
  vec3 col = mix(uColorOuter, uColorCore, pow(along, 3.0) * edge);
  gl_FragColor = vec4(col * a * uPower * 1.3, 1.0);
}
`;

function makeFlame(radius, colorCore, colorOuter) {
  const geo = new THREE.ConeGeometry(radius, 1, 24, 1, true);
  geo.translate(0, 0.5, 0);
  geo.rotateX(Math.PI / 2); // taban nozülde (z=0), uç +Z (geriye) doğru
  const uniforms = {
    uTime: { value: 0 }, uPower: { value: 0 },
    uColorCore: { value: colorCore }, uColorOuter: { value: colorOuter },
  };
  const mat = new THREE.ShaderMaterial({
    vertexShader: flameVert, fragmentShader: flameFrag, uniforms,
    blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, side: THREE.DoubleSide,
  });
  const m = new THREE.Mesh(geo, mat);
  m.renderOrder = 10;
  m.frustumCulled = false;
  return m;
}

function glowSprite(color, size) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 64;
  const g = cv.getContext('2d');
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.25, 'rgba(255,255,255,0.6)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(cv);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({
    map: tex, color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
  }));
  s.scale.setScalar(size);
  return s;
}

export class Ship {
  constructor(scene, envMap) {
    this.root = new THREE.Group();          // fizik konumu/yönelimi
    this.model = new THREE.Group();         // görsel (yatış animasyonu için)
    this.root.add(this.model);
    scene.add(this.root);

    const hullTex = hullTexture();
    const hull = new THREE.MeshStandardMaterial({
      map: hullTex, metalness: 0.75, roughness: 0.32, envMap, envMapIntensity: 0.9,
    });
    const dark = new THREE.MeshStandardMaterial({
      color: 0x30353d, metalness: 0.85, roughness: 0.4, envMap, envMapIntensity: 0.8,
    });
    const accent = new THREE.MeshStandardMaterial({
      color: 0xd8662a, metalness: 0.4, roughness: 0.45, envMap, envMapIntensity: 0.6,
    });
    const glass = new THREE.MeshStandardMaterial({
      color: 0x0a1a2a, metalness: 1.0, roughness: 0.05, envMap, envMapIntensity: 1.6,
      emissive: 0x0a3a55, emissiveIntensity: 0.6,
    });
    const glowBlue = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.6, 1.6, 3.0) });

    // --- Gövde (lathe) ---
    const prof = [
      [0.0, 7.6], [0.28, 7.0], [0.62, 5.8], [0.98, 4.0], [1.25, 2.0], [1.4, 0.0],
      [1.42, -2.2], [1.3, -4.4], [1.1, -5.8], [0.95, -6.4], [0.0, -6.4],
    ].map(([r, y]) => new THREE.Vector2(r, y));
    const fus = new THREE.LatheGeometry(prof, 48);
    fus.rotateX(-Math.PI / 2);
    const fuselage = new THREE.Mesh(fus, hull);
    fuselage.scale.set(1.1, 0.72, 1);
    this.model.add(fuselage);

    // Sırt çıkıntısı
    const spine = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.5, 7.5, 1, 1, 1), hull);
    spine.position.set(0, 0.95, 1.8);
    this.model.add(spine);
    const spineStripe = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.08, 7.3), accent);
    spineStripe.position.set(0, 1.22, 1.8);
    this.model.add(spineStripe);

    // --- Kokpit ---
    const canopy = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), glass);
    canopy.scale.set(0.72, 0.6, 2.1);
    canopy.position.set(0, 0.62, -2.6);
    this.model.add(canopy);
    const frame = new THREE.Mesh(new THREE.TorusGeometry(0.72, 0.06, 8, 32, Math.PI), dark);
    frame.position.set(0, 0.62, -2.2);
    frame.scale.set(1, 0.85, 1);
    this.model.add(frame);

    // --- Kanatlar ---
    const wingShape = new THREE.Shape();
    wingShape.moveTo(0.9, -3.2);
    wingShape.lineTo(3.2, -1.2);
    wingShape.lineTo(7.4, 2.2);
    wingShape.lineTo(7.6, 3.6);
    wingShape.lineTo(6.9, 3.9);
    wingShape.lineTo(1.0, 3.4);
    wingShape.lineTo(0.9, -3.2);
    const wingGeo = new THREE.ExtrudeGeometry(wingShape, {
      depth: 0.22, bevelEnabled: true, bevelThickness: 0.08, bevelSize: 0.08, bevelSegments: 2,
    });
    wingGeo.rotateX(Math.PI / 2);
    wingGeo.translate(0, 0.1, 0);
    const wingR = new THREE.Mesh(wingGeo, hull);
    wingR.rotation.z = -0.07;
    this.model.add(wingR);
    const wingL = wingR.clone();
    wingL.scale.x = -1;
    wingL.rotation.z = 0.07;
    this.model.add(wingL);

    // Kanat şeritleri
    for (const sx of [1, -1]) {
      const st = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.05, 0.35), accent);
      st.position.set(sx * 5.2, 0.02 - 0.3 * 0.07 * 5, 2.4);
      st.rotation.z = sx * -0.07;
      this.model.add(st);
    }

    // Kanat ucu podları + seyir ışıkları
    this.navLights = [];
    for (const sx of [1, -1]) {
      const pod = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.28, 3.6, 12), dark);
      pod.rotation.x = Math.PI / 2;
      pod.position.set(sx * 7.45, -0.45, 2.2);
      this.model.add(pod);
      const gun = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 2.2, 8), dark);
      gun.rotation.x = Math.PI / 2;
      gun.position.set(sx * 7.45, -0.45, -0.6);
      this.model.add(gun);
      const col = sx > 0 ? new THREE.Color(0.2, 2, 0.3) : new THREE.Color(2, 0.15, 0.1);
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 8), new THREE.MeshBasicMaterial({ color: col }));
      lamp.position.set(sx * 7.6, -0.45, 3.9);
      this.model.add(lamp);
      const spr = glowSprite(col, 1.1);
      lamp.add(spr);
      this.navLights.push({ lamp, spr });
    }

    // Kuyruk kanatçıkları
    const finShape = new THREE.Shape();
    finShape.moveTo(0, 0);
    finShape.lineTo(1.6, 0);
    finShape.lineTo(2.6, 2.4);
    finShape.lineTo(2.1, 2.5);
    finShape.lineTo(0, 0);
    const finGeo = new THREE.ExtrudeGeometry(finShape, { depth: 0.14, bevelEnabled: true, bevelThickness: 0.04, bevelSize: 0.04, bevelSegments: 1 });
    finGeo.rotateY(-Math.PI / 2);
    for (const sx of [1, -1]) {
      const fin = new THREE.Mesh(finGeo, hull);
      fin.position.set(sx * 1.25, 0.6, 3.4);
      fin.rotation.z = sx * -0.45;
      this.model.add(fin);
    }

    // --- Motorlar ---
    this.nozzles = [];
    const nacelleGeo = new THREE.CylinderGeometry(0.72, 0.88, 6.2, 24);
    nacelleGeo.rotateX(Math.PI / 2);
    const nozzleGeo = new THREE.CylinderGeometry(0.95, 0.72, 1.0, 24, 1, true);
    nozzleGeo.rotateX(Math.PI / 2);
    const intakeGeo = new THREE.TorusGeometry(0.72, 0.1, 8, 24);
    const addEngine = (x, y, z, s) => {
      const nac = new THREE.Mesh(nacelleGeo, hull);
      nac.position.set(x, y, z);
      nac.scale.setScalar(s);
      this.model.add(nac);
      const ring = new THREE.Mesh(intakeGeo, dark);
      ring.position.set(x, y, z - 3.1 * s);
      ring.scale.setScalar(s);
      this.model.add(ring);
      const noz = new THREE.Mesh(nozzleGeo, dark);
      noz.position.set(x, y, z + 3.6 * s);
      noz.scale.setScalar(s);
      this.model.add(noz);
      const disc = new THREE.Mesh(new THREE.CircleGeometry(0.7 * s, 24), glowBlue.clone());
      disc.position.set(x, y, z + 3.4 * s);
      this.model.add(disc);
      const core = makeFlame(0.45 * s, new THREE.Color(1.0, 1.0, 1.0), new THREE.Color(0.25, 0.6, 1.4));
      core.position.set(x, y, z + 3.9 * s);
      this.model.add(core);
      const outer = makeFlame(0.85 * s, new THREE.Color(0.5, 0.8, 1.6), new THREE.Color(0.1, 0.2, 0.9));
      outer.position.set(x, y, z + 3.9 * s);
      this.model.add(outer);
      const glow = glowSprite(new THREE.Color(0.5, 0.8, 1.6), 3.5 * s);
      glow.position.set(x, y, z + 4.2 * s);
      this.model.add(glow);
      this.nozzles.push({ disc, core, outer, glow, pos: new THREE.Vector3(x, y, z + 4.2 * s), s });
    };
    addEngine(2.05, -0.2, 2.6, 1.0);
    addEngine(-2.05, -0.2, 2.6, 1.0);
    addEngine(0, 0.05, 4.1, 0.9);

    // Motor ışığı
    this.engineLight = new THREE.PointLight(0x66aaff, 0, 60, 2);
    this.engineLight.position.set(0, 0, 9);
    this.model.add(this.engineLight);

    // Atmosfer girişi ısı kalkanı
    this.heatUniforms = { uHeat: { value: 0 }, uTime: { value: 0 } };
    const heatGeo = new THREE.SphereGeometry(1, 32, 16);
    heatGeo.scale(4.2, 2.4, 9.5);
    this.heat = new THREE.Mesh(heatGeo, new THREE.ShaderMaterial({
      vertexShader: flameVert,
      fragmentShader: /* glsl */ `
        #include <logdepthbuf_pars_fragment>
        uniform float uHeat; uniform float uTime;
        varying vec2 vUv; varying vec3 vN; varying vec3 vV;
        void main() {
          #include <logdepthbuf_fragment>
          float f = 1.0 - abs(dot(normalize(vN), normalize(vV)));
          float front = 1.0;
          float fl = 0.7 + 0.3 * sin(uTime * 50.0 + vUv.x * 40.0);
          vec3 c = mix(vec3(1.6, 0.5, 0.1), vec3(2.2, 1.6, 1.0), f);
          gl_FragColor = vec4(c * pow(f, 1.5) * uHeat * fl * (0.4 + front), 1.0);
        }`,
      uniforms: this.heatUniforms,
      blending: THREE.AdditiveBlending, transparent: true, depthWrite: false,
    }));
    this.heat.position.z = -1.5;
    this.heat.visible = false;
    this.model.add(this.heat);

    // Kalkan çarpma efekti
    this.shieldUniforms = { uHit: { value: 0 }, uDir: { value: new THREE.Vector3(0, 0, -1) } };
    const shGeo = new THREE.SphereGeometry(1, 32, 16);
    shGeo.scale(9, 4, 10);
    this.shield = new THREE.Mesh(shGeo, new THREE.ShaderMaterial({
      vertexShader: /* glsl */ `
        #include <common>
        #include <logdepthbuf_pars_vertex>
        varying vec3 vLocalN; varying vec3 vN; varying vec3 vV;
        void main() {
          vLocalN = normalize(position);
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz);
          gl_Position = projectionMatrix * mv;
          #include <logdepthbuf_vertex>
        }`,
      fragmentShader: /* glsl */ `
        #include <logdepthbuf_pars_fragment>
        uniform float uHit; uniform vec3 uDir;
        varying vec3 vLocalN; varying vec3 vN; varying vec3 vV;
        void main() {
          #include <logdepthbuf_fragment>
          float f = pow(1.0 - abs(dot(vN, vV)), 2.0);
          float spot = pow(max(dot(vLocalN, uDir), 0.0), 3.0);
          float hex = 0.6 + 0.4 * sin(vLocalN.x * 60.0) * sin(vLocalN.y * 60.0) * sin(vLocalN.z * 60.0);
          vec3 c = vec3(0.3, 1.2, 2.4) * (f * 0.5 + spot * 1.5) * hex * uHit;
          gl_FragColor = vec4(c, 1.0);
        }`,
      uniforms: this.shieldUniforms,
      blending: THREE.AdditiveBlending, transparent: true, depthWrite: false,
    }));
    this.shield.visible = false;
    this.model.add(this.shield);

    this._buildExhaust(scene);
    this.radius = 7;
  }

  _buildExhaust(scene) {
    const N = 1200;
    this.exN = N;
    this.exPos = new Float64Array(N * 3);     // dünya konumu (çift hassasiyet)
    this.exVel = new Float32Array(N * 3);
    this.exLife = new Float32Array(N);
    this.exMax = new Float32Array(N);
    this.exNext = 0;
    const g = new THREE.BufferGeometry();
    this.exBuf = new Float32Array(N * 3);
    this.exAlpha = new Float32Array(N);
    this.exSize = new Float32Array(N);
    g.setAttribute('position', new THREE.BufferAttribute(this.exBuf, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(this.exAlpha, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aSize', new THREE.BufferAttribute(this.exSize, 1).setUsage(THREE.DynamicDrawUsage));
    this.exUniforms = { uColor: { value: new THREE.Color(0.4, 0.7, 1.6) }, uScale: { value: 600 } };
    this.exhaust = new THREE.Points(g, new THREE.ShaderMaterial({
      vertexShader: /* glsl */ `
        #include <common>
        #include <logdepthbuf_pars_vertex>
        attribute float aAlpha; attribute float aSize;
        uniform float uScale;
        varying float vA;
        void main() {
          vA = aAlpha;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = clamp(aSize * uScale / max(-mv.z, 0.1), 0.0, 64.0);
          gl_Position = projectionMatrix * mv;
          #include <logdepthbuf_vertex>
        }`,
      fragmentShader: /* glsl */ `
        #include <logdepthbuf_pars_fragment>
        uniform vec3 uColor;
        varying float vA;
        void main() {
          #include <logdepthbuf_fragment>
          float d = length(gl_PointCoord - 0.5);
          float a = smoothstep(0.5, 0.0, d) * vA;
          gl_FragColor = vec4(uColor * a, 1.0);
        }`,
      uniforms: this.exUniforms,
      blending: THREE.AdditiveBlending, transparent: true, depthWrite: false,
    }));
    this.exhaust.frustumCulled = false;
    this.exhaust.renderOrder = 9;
    scene.add(this.exhaust);
    this._tmp = new THREE.Vector3();
    this._tmp2 = new THREE.Vector3();
  }

  _emit(worldPos, vel, life, size) {
    const i = this.exNext;
    this.exNext = (this.exNext + 1) % this.exN;
    this.exPos[i * 3] = worldPos.x; this.exPos[i * 3 + 1] = worldPos.y; this.exPos[i * 3 + 2] = worldPos.z;
    this.exVel[i * 3] = vel.x; this.exVel[i * 3 + 1] = vel.y; this.exVel[i * 3 + 2] = vel.z;
    this.exLife[i] = life; this.exMax[i] = life;
    this.exSize[i] = size;
  }

  /**
   * @param power  0..1 motor gücü
   * @param turbo  0..1 turbo yoğunluğu
   * @param shipVel dünya hızı
   */
  updateVisuals(dt, time, power, turbo, warp, shipVel) {
    const p = Math.min(1, power + turbo * 0.6);
    const lenBase = 1.2 + power * 6 + turbo * 14 + warp * 10;
    const coreCol = turbo > 0.05
      ? new THREE.Color().setRGB(1.0, 0.9 + 0.1 * (1 - turbo), 1.0)
      : new THREE.Color(1, 1, 1);
    for (const n of this.nozzles) {
      const flick = 1 + Math.sin(time * 45 + n.pos.x) * 0.06;
      n.core.scale.set(1, 1, lenBase * 0.6 * flick * n.s);
      const w = 0.55 + p * 0.45 + turbo * 0.25;
      n.outer.scale.set(w, w, lenBase * flick * n.s);
      n.core.material.uniforms.uTime.value = time;
      n.outer.material.uniforms.uTime.value = time;
      n.core.material.uniforms.uPower.value = 0.12 + p * 0.9;
      n.outer.material.uniforms.uPower.value = 0.05 + p * 0.7;
      n.core.material.uniforms.uColorCore.value.copy(coreCol);
      n.outer.material.uniforms.uColorOuter.value.setRGB(0.1 + turbo * 0.9, 0.2 + turbo * 0.2, 0.9 - turbo * 0.4);
      n.disc.material.color.setRGB(0.4 + turbo * 1.2, 0.7 + p * 0.7, 1.2 + p * 1.2);
      n.glow.material.opacity = 0.12 + p * 0.3 + turbo * 0.3;
      n.glow.scale.setScalar((1.8 + p * 1.6 + turbo * 2.5) * n.s);
    }
    this.engineLight.intensity = 8 + p * 40 + turbo * 80;
    this.engineLight.color.setRGB(0.4 + turbo * 0.6, 0.6, 1.0 - turbo * 0.4);

    // seyir ışıkları yanıp söner
    const blink = (time % 1.2) < 0.12 ? 1 : 0.15;
    for (const l of this.navLights) l.spr.material.opacity = blink;

    // egzoz parçacıkları
    this.exUniforms.uColor.value.setRGB(0.3 + turbo * 1.3, 0.55 + turbo * 0.2, 1.4 - turbo * 0.6);
    const emitCount = Math.floor((20 + p * 140 + turbo * 200) * dt * 10);
    const q = this.root.quaternion;
    const back = this._tmp2.set(0, 0, 1).applyQuaternion(q);
    for (let k = 0; k < emitCount; k++) {
      const n = this.nozzles[k % this.nozzles.length];
      const wp = this._tmp.copy(n.pos);
      wp.z += Math.random() * lenBase * 0.5;
      this.model.localToWorld(wp);
      const ev = back.clone().multiplyScalar(40 + p * 120 + turbo * 250).add(shipVel);
      ev.x += (Math.random() - 0.5) * 12; ev.y += (Math.random() - 0.5) * 12; ev.z += (Math.random() - 0.5) * 12;
      this._emit(wp, ev, 0.25 + Math.random() * 0.35 + turbo * 0.4, (0.6 + Math.random() * 0.9) * n.s * (1 + turbo));
    }
    const origin = this.root.position;
    this.exhaust.position.copy(origin);
    for (let i = 0; i < this.exN; i++) {
      if (this.exLife[i] <= 0) { this.exAlpha[i] = 0; continue; }
      this.exLife[i] -= dt;
      const i3 = i * 3;
      this.exPos[i3] += this.exVel[i3] * dt;
      this.exPos[i3 + 1] += this.exVel[i3 + 1] * dt;
      this.exPos[i3 + 2] += this.exVel[i3 + 2] * dt;
      this.exBuf[i3] = this.exPos[i3] - origin.x;
      this.exBuf[i3 + 1] = this.exPos[i3 + 1] - origin.y;
      this.exBuf[i3 + 2] = this.exPos[i3 + 2] - origin.z;
      const t = Math.max(this.exLife[i], 0) / this.exMax[i];
      this.exAlpha[i] = t * t * 0.6;
    }
    const ga = this.exhaust.geometry.attributes;
    ga.position.needsUpdate = true;
    ga.aAlpha.needsUpdate = true;
    ga.aSize.needsUpdate = true;
  }

  setHeat(h, time) {
    this.heat.visible = h > 0.01;
    this.heatUniforms.uHeat.value = h;
    this.heatUniforms.uTime.value = time;
  }

  shieldHit(localDir) {
    this.shieldUniforms.uDir.value.copy(localDir).normalize();
    this.shieldUniforms.uHit.value = 1;
    this.shield.visible = true;
  }

  updateShield(dt) {
    const u = this.shieldUniforms.uHit;
    if (u.value > 0) {
      u.value = Math.max(0, u.value - dt * 1.8);
      this.shield.visible = u.value > 0;
    }
  }

  clearExhaust() {
    this.exLife.fill(0);
  }
}
