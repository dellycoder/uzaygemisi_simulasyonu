import * as THREE from 'three';
import { noiseGLSL } from './shaders/noise.js';

const SKY_R = 5e7;

const skyVert = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  #include <logdepthbuf_vertex>
}
`;

const skyFrag = /* glsl */ `
#include <logdepthbuf_pars_fragment>
varying vec3 vDir;
${noiseGLSL}
void main() {
  #include <logdepthbuf_fragment>
  vec3 d = normalize(vDir);
  vec3 bandN = normalize(vec3(0.25, 1.0, 0.35));
  float b = dot(d, bandN);
  float band = exp(-b * b * 14.0);
  float n1 = fbm(d * 3.0, 6) * 0.5 + 0.5;
  float n2 = fbm(d * 7.0 + 4.0, 5) * 0.5 + 0.5;
  float dust = smoothstep(0.45, 0.75, fbm(d * 9.0 + 1.3, 5) * 0.5 + 0.5);
  vec3 col = vec3(0.0);
  // Samanyolu
  col += vec3(0.55, 0.5, 0.45) * band * n1 * 0.12 * (1.0 - dust * 0.8);
  col += vec3(0.9, 0.85, 0.75) * pow(band, 6.0) * n2 * 0.08;
  // renkli nebulalar
  float neb1 = smoothstep(0.55, 0.9, fbm(d * 1.6 + vec3(2.0, 0.0, 1.0), 6) * 0.5 + 0.5);
  float neb2 = smoothstep(0.58, 0.92, fbm(d * 2.1 + vec3(-3.0, 5.0, 2.0), 6) * 0.5 + 0.5);
  col += vec3(0.35, 0.08, 0.45) * neb1 * 0.10 * n2;
  col += vec3(0.05, 0.2, 0.4) * neb2 * 0.10 * n1;
  col += vec3(0.4, 0.12, 0.08) * neb1 * neb2 * 0.12;
  gl_FragColor = vec4(col, 1.0);
}
`;

const starVert = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
attribute float aSize;
attribute vec3 aColor;
uniform float uTime;
uniform float uPixelRatio;
varying vec3 vColor;
void main() {
  vColor = aColor;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  float tw = 0.85 + 0.15 * sin(uTime * (1.0 + fract(position.x * 0.001) * 3.0) + position.y);
  gl_PointSize = aSize * uPixelRatio * tw;
  #include <logdepthbuf_vertex>
}
`;
const starFrag = /* glsl */ `
#include <logdepthbuf_pars_fragment>
varying vec3 vColor;
void main() {
  #include <logdepthbuf_fragment>
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c);
  float a = smoothstep(0.5, 0.0, d);
  a = a * a;
  gl_FragColor = vec4(vColor * a, 1.0);
}
`;

export class Sky {
  constructor(scene, renderer) {
    this.group = new THREE.Group();
    scene.add(this.group);

    // Nebula/Samanyolu shader'ı bir kez küp haritaya işlenir (her karede hesaplanmaz)
    const skyScene = new THREE.Scene();
    const skyMesh = new THREE.Mesh(
      new THREE.SphereGeometry(100, 64, 32),
      new THREE.ShaderMaterial({
        vertexShader: skyVert, fragmentShader: skyFrag, side: THREE.BackSide, depthWrite: false,
      }),
    );
    skyScene.add(skyMesh);
    const rt = new THREE.WebGLCubeRenderTarget(1024, { type: THREE.HalfFloatType });
    const cubeCam = new THREE.CubeCamera(1, 1000, rt);
    cubeCam.update(renderer, skyScene);
    skyMesh.geometry.dispose();
    skyMesh.material.dispose();
    scene.background = rt.texture;
    this.cubeTexture = rt.texture;

    const N = 18000;
    const pos = new Float32Array(N * 3);
    const col = new Float32Array(N * 3);
    const size = new Float32Array(N);
    const bandN = new THREE.Vector3(0.25, 1.0, 0.35).normalize();
    const v = new THREE.Vector3();
    const temps = [
      new THREE.Color('#9bb0ff'), new THREE.Color('#aabfff'), new THREE.Color('#cad7ff'),
      new THREE.Color('#f8f7ff'), new THREE.Color('#fff4ea'), new THREE.Color('#ffd2a1'),
      new THREE.Color('#ffb56c'),
    ];
    for (let i = 0; i < N; i++) {
      // Samanyolu bandına yoğunlaşan dağılım
      do {
        v.set(Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() * 2 - 1);
      } while (v.lengthSq() > 1 || v.lengthSq() < 0.01);
      v.normalize();
      if (Math.random() < 0.45) {
        const b = v.dot(bandN);
        v.addScaledVector(bandN, -b * (0.85 + Math.random() * 0.1)).normalize();
      }
      v.multiplyScalar(SKY_R * 0.9);
      pos.set([v.x, v.y, v.z], i * 3);
      const m = Math.pow(Math.random(), 7);
      size[i] = 1.2 + m * 5.5;
      const t = temps[Math.floor(Math.random() * temps.length)];
      const br = 0.35 + m * 2.2 + Math.random() * 0.3;
      col.set([t.r * br, t.g * br, t.b * br], i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
    g.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    this.starUniforms = { uTime: { value: 0 }, uPixelRatio: { value: Math.min(window.devicePixelRatio, 2) } };
    const stars = new THREE.Points(g, new THREE.ShaderMaterial({
      vertexShader: starVert, fragmentShader: starFrag, uniforms: this.starUniforms,
      blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
    }));
    stars.renderOrder = -9;
    stars.frustumCulled = false;
    this.group.add(stars);
  }

  update(camera, time) {
    // Gökyüzü sonsuz uzakta: kamerayı takip eder
    this.group.position.copy(camera.position);
    this.starUniforms.uTime.value = time;
  }
}
