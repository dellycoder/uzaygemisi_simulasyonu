import { noiseGLSL } from './noise.js';

// Tüm küresel gövdeler için ortak vertex shader (görünüm uzayında çalışır;
// böylece milyonlarca birimlik dünya koordinatlarında bile hassasiyet kaybolmaz).
export const sphereVert = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
uniform float uRadius;
varying vec3 vObj;
varying vec3 vView;
varying vec3 vNormalV;
void main() {
  vObj = position / uRadius;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vView = mv.xyz;
  vNormalV = normalize(normalMatrix * normal);
  gl_Position = projectionMatrix * mv;
  #include <logdepthbuf_vertex>
}
`;

export const planetFrag = /* glsl */ `
#include <logdepthbuf_pars_fragment>
uniform int uType;
uniform vec3 uSeed;
uniform vec3 uSunDirV;
uniform float uRadius;
uniform float uTime;
uniform float uBump;
uniform int uOctaves;
uniform vec3 uCol1;
uniform vec3 uCol2;
uniform vec3 uCol3;
uniform vec3 uCol4;
uniform vec3 uCol5;
uniform vec3 uAtmColor;
varying vec3 vObj;
varying vec3 vView;
varying vec3 vNormalV;

${noiseGLSL}

vec3 perturbNormal(vec3 N, float hWorld) {
  vec3 dpdx = dFdx(vView);
  vec3 dpdy = dFdy(vView);
  float dhdx = dFdx(hWorld);
  float dhdy = dFdy(hWorld);
  vec3 r1 = cross(dpdy, N);
  vec3 r2 = cross(N, dpdx);
  float det = dot(dpdx, r1);
  if (abs(det) < 1e-12) return N;
  vec3 grad = sign(det) * (dhdx * r1 + dhdy * r2);
  return normalize(abs(det) * N - grad);
}

void main() {
  #include <logdepthbuf_fragment>
  vec3 p = normalize(vObj);
  vec3 Ng = normalize(vNormalV);
  vec3 V = normalize(-vView);
  vec3 L = normalize(uSunDirV);
  int oct = uOctaves;

  vec3 albedo = vec3(0.5);
  float h = 0.0;          // yükseklik (0..1 civarı)
  float spec = 0.0;       // okyanus parlaması
  float nightLights = 0.0;
  float bumpAmt = uBump;
  bool gas = false;

  if (uType == 0) {
    // ---------------- Dünya benzeri ----------------
    vec3 q = p * 1.4 + uSeed;
    vec3 warp = vec3(fbm(q, 4), fbm(q + 5.2, 4), fbm(q + 9.1, 4));
    float cont = fbm(q + warp * 0.6, oct);
    float mountains = ridged(p * 5.0 + uSeed * 1.3, max(oct - 2, 2));
    h = cont + mountains * 0.35 * smoothstep(0.02, 0.25, cont);
    float sea = 0.04;
    float lat = abs(p.y) + fbm(p * 6.0 + uSeed, 3) * 0.08;
    if (h < sea) {
      float depth = smoothstep(sea - 0.35, sea, h);
      albedo = mix(uCol1, uCol2, depth * depth);
      spec = 1.0;
      bumpAmt = 0.0;
      if (lat > 0.86) { albedo = vec3(0.85, 0.9, 0.95); spec = 0.2; }
    } else {
      float t = h - sea;
      float moist = fbm(p * 3.0 + uSeed * 2.0, 4) * 0.5 + 0.5;
      vec3 low = mix(uCol4 * vec3(1.2, 1.05, 0.8), uCol3, smoothstep(0.35, 0.6, moist));
      albedo = mix(vec3(0.76, 0.7, 0.5), low, smoothstep(0.0, 0.015, t));
      albedo = mix(albedo, vec3(0.38, 0.32, 0.26), smoothstep(0.18, 0.32, t));
      albedo = mix(albedo, vec3(0.95, 0.96, 1.0), smoothstep(0.38, 0.46, t + lat * 0.25));
      if (lat > 0.8) albedo = mix(albedo, vec3(0.92, 0.95, 1.0), smoothstep(0.8, 0.86, lat));
      // şehir ışıkları
      float city = snoise(p * 60.0 + uSeed) * 0.5 + 0.5;
      city *= smoothstep(0.55, 0.9, snoise(p * 7.0 - uSeed) * 0.5 + 0.5);
      nightLights = pow(city, 3.0) * step(t, 0.15) * (1.0 - step(0.75, lat)) * 3.0;
    }
    h = max(h, sea);
  } else if (uType == 1) {
    // ---------------- Kayalık, kraterli ----------------
    float base = fbm(p * 2.5 + uSeed, oct);
    float cr = craters(p * 5.0 + uSeed) * 0.9 + craters(p * 13.0 + uSeed) * 0.45
             + craters(p * 34.0 + uSeed) * 0.22;
    if (oct > 6) cr += craters(p * 90.0 + uSeed) * 0.1;
    h = base * 0.5 + cr;
    float maria = smoothstep(0.1, 0.3, fbm(p * 1.3 + uSeed * 3.0, 4));
    albedo = mix(uCol1, uCol2, base * 0.5 + 0.5);
    albedo = mix(albedo, uCol3, maria * 0.7);
    albedo *= 0.85 + 0.3 * smoothstep(0.1, 0.35, cr);
  } else if (uType == 2) {
    // ---------------- Çöl / Mars benzeri ----------------
    float base = fbm(p * 2.2 + uSeed, oct);
    float rid = ridged(p * 4.0 + uSeed, max(oct - 2, 2));
    float cr = craters(p * 7.0 + uSeed) * 0.5 + craters(p * 20.0 + uSeed) * 0.2;
    h = base * 0.6 + rid * 0.25 + cr;
    float dark = smoothstep(-0.1, 0.25, fbm(p * 1.7 + uSeed * 2.0, 5));
    albedo = mix(uCol1, uCol2, dark);
    albedo = mix(albedo, uCol3, smoothstep(0.3, 0.6, rid) * 0.5);
    float lat = abs(p.y) + fbm(p * 5.0, 3) * 0.06;
    albedo = mix(albedo, vec3(0.95, 0.93, 0.9), smoothstep(0.86, 0.9, lat));
  } else if (uType == 3) {
    // ---------------- Gaz devi ----------------
    gas = true;
    bumpAmt = 0.0;
    float t = uTime * 0.004;
    vec3 q = p * vec3(2.5, 9.0, 2.5) + uSeed;
    float turb = fbm(q + vec3(t, 0.0, -t), oct) * 0.07;
    float lat = p.y + turb + fbm(p * 18.0 + uSeed, 3) * 0.01;
    float b = sin(lat * 26.0) * 0.5 + 0.5;
    float b2 = sin(lat * 61.0 + 1.3) * 0.5 + 0.5;
    albedo = mix(uCol1, uCol2, b);
    albedo = mix(albedo, uCol3, b2 * 0.35);
    albedo = mix(albedo, uCol4, smoothstep(0.55, 0.95, abs(p.y)));
    // büyük fırtına
    float lon = atan(p.z, p.x);
    float la = asin(clamp(p.y, -1.0, 1.0));
    vec2 sp = vec2((lon - 1.0) * cos(la) / 0.2, (la + 0.38) / 0.085);
    float r = length(sp);
    float swirl = fbm(vec3(sp * 1.5, t * 3.0) + uSeed, 4);
    float spot = smoothstep(1.0, 0.5, r + swirl * 0.25);
    albedo = mix(albedo, uCol5, spot);
    albedo = mix(albedo, albedo * 1.25, smoothstep(1.2, 0.9, r) * (1.0 - spot) * 0.6);
  } else {
    // ---------------- Buz devi ----------------
    gas = true;
    bumpAmt = 0.0;
    float t = uTime * 0.003;
    float turb = fbm(p * vec3(2.0, 6.0, 2.0) + uSeed + t, oct) * 0.05;
    float lat = p.y + turb;
    float b = sin(lat * 14.0) * 0.5 + 0.5;
    albedo = mix(uCol1, uCol2, b * 0.6);
    albedo = mix(albedo, uCol3, smoothstep(0.6, 0.95, abs(p.y)));
    float storm = smoothstep(0.75, 0.9, fbm(p * 3.0 + uSeed + t * 2.0, 4) * 0.5 + 0.5);
    albedo = mix(albedo, vec3(0.9, 0.97, 1.0), storm * 0.6);
  }

  vec3 N = Ng;
  if (bumpAmt > 0.0) N = perturbNormal(Ng, h * bumpAmt * uRadius);

  float ndlG = dot(Ng, L);
  float ndl = dot(N, L);
  float diffuse;
  if (gas) diffuse = smoothstep(-0.12, 1.0, ndl);
  else diffuse = max(ndl, 0.0) * smoothstep(-0.08, 0.06, ndlG);

  vec3 sunCol = vec3(1.0, 0.97, 0.92) * 1.25;
  vec3 col = albedo * (diffuse * sunCol + 0.012);

  // alacakaranlık kızıllığı
  float twilight = exp(-pow(ndlG * 7.0, 2.0));
  col += albedo * uAtmColor * twilight * 0.25;

  if (spec > 0.0) {
    vec3 H = normalize(L + V);
    float s = pow(max(dot(Ng, H), 0.0), 90.0) * 1.4 + pow(max(dot(Ng, H), 0.0), 12.0) * 0.08;
    col += sunCol * s * spec * smoothstep(0.0, 0.1, ndlG);
  }
  // atmosferik kenar parlaması (yüzeyde)
  float fres = pow(1.0 - max(dot(Ng, V), 0.0), 3.0);
  col = mix(col, uAtmColor * (diffuse + 0.02) * 1.2, fres * 0.55 * length(uAtmColor));

  float night = 1.0 - smoothstep(-0.12, 0.05, ndlG);
  col += vec3(1.0, 0.72, 0.38) * nightLights * night * 0.35;

  gl_FragColor = vec4(col, 1.0);
}
`;

export const cloudFrag = /* glsl */ `
#include <logdepthbuf_pars_fragment>
uniform vec3 uSunDirV;
uniform vec3 uSeed;
uniform float uTime;
uniform int uOctaves;
varying vec3 vObj;
varying vec3 vView;
varying vec3 vNormalV;
${noiseGLSL}
void main() {
  #include <logdepthbuf_fragment>
  vec3 p = normalize(vObj);
  float t = uTime * 0.002;
  vec3 q = p * 2.2 + uSeed;
  vec3 w = vec3(fbm(q + t, 4), fbm(q + 3.7 - t, 4), fbm(q + 7.3, 4));
  float n = fbm(q * 1.6 + w * 1.2, uOctaves);
  float band = 0.75 + 0.25 * cos(p.y * 9.0);
  float a = smoothstep(0.12, 0.5, n * band) * 0.9;
  a *= 1.0 - smoothstep(0.92, 1.0, abs(p.y)) * 0.5;
  vec3 N = normalize(vNormalV);
  vec3 L = normalize(uSunDirV);
  float d = dot(N, L);
  float lit = smoothstep(-0.15, 0.6, d);
  vec3 col = vec3(0.95) * (lit * 0.95 + 0.005);
  col = mix(col, vec3(1.0, 0.6, 0.35) * 1.2, exp(-pow(d * 6.0, 2.0)) * 0.5);
  gl_FragColor = vec4(col, a);
}
`;

// Atmosfer kabuğu: kamera → piksel ışınının gezegene en yakın geçiş mesafesine
// göre optik kalınlığı yaklaşık hesaplar (limb glow + gün batımı rengi).
export const atmosphereFrag = /* glsl */ `
#include <logdepthbuf_pars_fragment>
uniform vec3 uCenterV;
uniform vec3 uSunDirV;
uniform float uR;
uniform float uRa;
uniform vec3 uColor;
uniform vec3 uSunset;
uniform float uIntensity;
varying vec3 vObj;
varying vec3 vView;
varying vec3 vNormalV;
void main() {
  #include <logdepthbuf_fragment>
  vec3 dir = normalize(vView);
  vec3 C = uCenterV;
  float camDist = length(C);
  float t = max(dot(C, dir), 0.0);
  vec3 P = dir * t;
  float d = length(P - C);
  float R = uR, Ra = uRa;
  float maxChord = 2.0 * sqrt(Ra * Ra - R * R);
  float Lpath;
  if (d < R) Lpath = sqrt(max(Ra * Ra - d * d, 0.0)) - sqrt(max(R * R - d * d, 0.0));
  else Lpath = 2.0 * sqrt(max(Ra * Ra - d * d, 0.0));
  if (camDist < Ra) Lpath = max(Lpath, (Ra - camDist) * 0.8);
  float h = clamp((d - R) / (Ra - R), 0.0, 1.0);
  float dens = exp(-h * 3.2);
  float glow = clamp(Lpath / maxChord, 0.0, 1.0) * dens;
  vec3 n = normalize(P - C);
  vec3 L = normalize(uSunDirV);
  float sl = dot(n, L);
  float sunF = smoothstep(-0.35, 0.25, sl);
  vec3 col = mix(uSunset, uColor, smoothstep(-0.3, 0.08, sl));
  float mie = pow(max(dot(dir, L), 0.0), 12.0) * 0.8;
  vec3 c = col * glow * sunF * uIntensity * (1.0 + mie);
  // atmosferin içindeyken gökyüzü
  float inside = 1.0 - smoothstep(R * 1.0, Ra, camDist);
  float camSun = smoothstep(-0.2, 0.3, dot(normalize(-C), L));
  c += uColor * inside * camSun * 0.35 * (0.4 + 0.6 * (1.0 - abs(dot(dir, normalize(-C)))));
  gl_FragColor = vec4(c, 1.0);
}
`;

export const ringVert = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
varying vec3 vLocal;
varying vec3 vView;
void main() {
  vLocal = position;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vView = mv.xyz;
  gl_Position = projectionMatrix * mv;
  #include <logdepthbuf_vertex>
}
`;

export const ringFrag = /* glsl */ `
#include <logdepthbuf_pars_fragment>
uniform float uInner;
uniform float uOuter;
uniform vec3 uCenterV;
uniform vec3 uSunDirV;
uniform float uPlanetR;
uniform vec3 uColA;
uniform vec3 uColB;
uniform float uSeed;
uniform float uOpacity;
varying vec3 vLocal;
varying vec3 vView;
float h11(float x) { return fract(sin(x * 127.1 + uSeed) * 43758.5453); }
float vnoise(float x) { float i = floor(x); float f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(h11(i), h11(i + 1.0), f); }
void main() {
  #include <logdepthbuf_fragment>
  float r = length(vLocal.xy);
  float t = (r - uInner) / (uOuter - uInner);
  if (t < 0.0 || t > 1.0) discard;
  float bands = vnoise(t * 40.0) * 0.5 + vnoise(t * 130.0) * 0.3 + vnoise(t * 400.0) * 0.2;
  float gap = smoothstep(0.02, 0.0, abs(t - 0.62)) + smoothstep(0.01, 0.0, abs(t - 0.83)) * 0.7;
  float a = bands * smoothstep(0.0, 0.05, t) * smoothstep(1.0, 0.9, t) * (1.0 - gap) * uOpacity;
  vec3 col = mix(uColA, uColB, vnoise(t * 25.0 + 3.0));
  // gezegen gölgesi
  vec3 L = normalize(uSunDirV);
  vec3 toC = uCenterV - vView;
  float tc = dot(toC, L);
  float shadow = 1.0;
  if (tc > 0.0) {
    float dist = length(toC - L * tc);
    shadow = smoothstep(uPlanetR * 0.97, uPlanetR * 1.03, dist);
  }
  vec3 V = normalize(-vView);
  float fwd = pow(max(dot(-V, L), 0.0), 6.0) * 0.8;
  col *= (0.15 + 1.4 * shadow) * (1.0 + fwd);
  gl_FragColor = vec4(col, a);
}
`;

export const sunFrag = /* glsl */ `
#include <logdepthbuf_pars_fragment>
uniform float uTime;
varying vec3 vObj;
varying vec3 vView;
varying vec3 vNormalV;
${noiseGLSL}
void main() {
  #include <logdepthbuf_fragment>
  vec3 p = normalize(vObj);
  float t = uTime * 0.02;
  float n = fbm(p * 5.0 + vec3(t, -t, t * 0.5), 5);
  float g = snoise(p * 70.0 + t * 4.0) * 0.5 + 0.5;
  float spots = smoothstep(0.55, 0.7, fbm(p * 2.0 - t * 0.3, 4));
  vec3 hot = vec3(1.0, 0.92, 0.75);
  vec3 warm = vec3(1.0, 0.55, 0.15);
  vec3 col = mix(warm, hot, smoothstep(-0.4, 0.6, n) * 0.7 + g * 0.3);
  col *= 1.0 - spots * 0.6;
  float mu = max(dot(normalize(vNormalV), normalize(-vView)), 0.0);
  col *= pow(mu, 0.35) * 0.8 + 0.2;
  col = mix(vec3(1.0, 0.4, 0.1) * 2.0, col, smoothstep(0.0, 0.35, mu));
  gl_FragColor = vec4(col * 3.5, 1.0);
}
`;
