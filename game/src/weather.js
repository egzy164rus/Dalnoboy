// Погода и время суток: небо, солнце/луна, облака, туман, дождь, снег, гроза, влажность дороги.
import * as THREE from '../lib/three.module.min.js';
import { clamp, lerp, smoothstep, damp, mulberry32 } from './util.js';

export const WEATHER_PRESETS = [
  { id: 'sunny', name: 'Солнечно', icon: 'sun', cloud: 0.18, cover: 0.35, fog: 0.00035, fogColor: 0xc4d3e2, rain: 0, snow: 0, wet: 0, snowGround: 0, storm: 0, wind: 0.25, light: 1.0 },
  { id: 'partly', name: 'Переменная облачность', icon: 'cloud', cloud: 0.55, cover: 0.5, fog: 0.0005, fogColor: 0xbfc9d2, rain: 0, snow: 0, wet: 0, snowGround: 0, storm: 0, wind: 0.4, light: 0.95 },
  { id: 'overcast', name: 'Пасмурно', icon: 'overcast', cloud: 1.0, cover: 0.86, fog: 0.0009, fogColor: 0xaeb6bd, rain: 0, snow: 0, wet: 0.05, snowGround: 0, storm: 0, wind: 0.45, light: 0.8 },
  { id: 'fog', name: 'Густой туман', icon: 'fog', cloud: 0.9, cover: 0.8, fog: 0.0085, fogColor: 0xc8ced2, rain: 0, snow: 0, wet: 0.15, snowGround: 0, storm: 0, wind: 0.1, light: 0.85 },
  { id: 'rain', name: 'Мелкий дождь', icon: 'rain', cloud: 0.95, cover: 0.9, fog: 0.0018, fogColor: 0x8f9aa4, rain: 0.45, snow: 0, wet: 0.8, snowGround: 0, storm: 0, wind: 0.5, light: 0.7 },
  { id: 'storm', name: 'Гроза, ливень', icon: 'storm', cloud: 1.0, cover: 1.0, fog: 0.0026, fogColor: 0x59636e, rain: 1.0, snow: 0, wet: 1.0, snowGround: 0, storm: 1.0, wind: 0.95, light: 0.5 },
  { id: 'snow', name: 'Снегопад в горах', icon: 'snow', cloud: 0.9, cover: 0.92, fog: 0.0032, fogColor: 0xd3d9e0, rain: 0, snow: 1.0, wet: 0.25, snowGround: 1.0, storm: 0, wind: 0.5, light: 0.85 },
  { id: 'afterrain', name: 'Рассвет после дождя', icon: 'sunrise', cloud: 0.45, cover: 0.45, fog: 0.0022, fogColor: 0xd8b9a0, rain: 0, snow: 0, wet: 0.75, snowGround: 0, storm: 0, wind: 0.2, light: 0.95, fixedHour: 6.1 },
];
const tintOf = (hex) => new THREE.Color(hex);
export const TIMES_OF_DAY = [
  { id: 'dawn', name: 'Рассвет', hour: 6.3 },
  { id: 'morning', name: 'Утро', hour: 9.0 },
  { id: 'noon', name: 'Полдень', hour: 12.5 },
  { id: 'evening', name: 'Вечер', hour: 18.6 },
  { id: 'sunset', name: 'Закат', hour: 20.6 },
  { id: 'night', name: 'Ночь', hour: 23.2 },
];

const SKY_VERT = /* glsl */`
varying vec3 vDir;
void main(){
  vDir = position;
  vec4 p = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * p;
  gl_Position.z = gl_Position.w; // на дальней плоскости
}`;
const SKY_FRAG = /* glsl */`
precision highp float;
varying vec3 vDir;
uniform vec3 uSunDir; uniform vec3 uMoonDir;
uniform vec3 uZenith; uniform vec3 uHorizon; uniform vec3 uGround; uniform vec3 uSunColor; uniform vec3 uGlowColor;
uniform float uSunSize; uniform float uCover; uniform vec3 uCloudLight; uniform vec3 uCloudDark; uniform float uTime; uniform float uCloudSpeed;
uniform sampler2D uNoise; uniform float uStars; uniform float uLightning; uniform float uNight; uniform float uSunDisc; uniform float uEnv;
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
float noise(vec2 p){
  vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y);
}
float fbm(vec2 p){
  float s = 0.0, a = 0.5;
  for(int i=0;i<5;i++){ s += a*noise(p); p = p*2.03 + vec2(1.7,9.2); a *= 0.5; }
  return s;
}
void main(){
  vec3 d = normalize(vDir);
  float h = d.y;
  float hz = max(h, 0.0);
  vec3 col = mix(uHorizon, uZenith, pow(hz, 0.42));
  col = mix(col, uGround, smoothstep(0.0, -0.08, h));
  float sd = max(dot(d, uSunDir), 0.0);
  // рассеяние у солнца (Мie)
  col += uGlowColor * (pow(sd, 6.0) * 0.22 + pow(sd, 48.0) * 0.45) * (1.0 - 0.6*uCover);
  col += uSunColor * smoothstep(uSunSize, uSunSize + 0.0006, sd) * uSunDisc;
  // луна
  float md = max(dot(d, uMoonDir), 0.0);
  col += vec3(0.75,0.8,0.95) * (smoothstep(0.9993, 0.9996, md) * 0.9 + pow(md, 300.0)*0.25) * uNight * (1.0-uCover*0.85);
  // звёзды
  if (uStars > 0.01 && h > 0.0){
    vec2 sp = d.xz / (d.y + 0.25) * 220.0;
    vec2 ip = floor(sp); vec2 fp = fract(sp);
    float r = hash(ip);
    float st = step(0.985, r) * smoothstep(0.5, 0.0, length(fp - 0.5)) * (0.4 + 0.6*hash(ip+3.1));
    col += vec3(0.9,0.95,1.0) * st * uStars * smoothstep(0.02,0.2,h) * (1.0-uCover);
  }
  // облака: проекция на плоскость
  if (h > 0.0 && uCover > 0.01){
    vec2 uv = d.xz / (h + 0.12) * 0.55 + vec2(uTime * uCloudSpeed, uTime * uCloudSpeed * 0.35);
    float n = fbm(uv * 1.6);
    float n2 = fbm(uv * 3.7 + 11.0);
    float c = n * 0.75 + n2 * 0.25;
    float thr = 1.0 - uCover;
    float dens = smoothstep(thr * 0.75, thr * 0.75 + 0.22, c);
    float shade = smoothstep(0.35, 0.85, fbm(uv * 1.6 + vec2(0.05, 0.08)));
    vec3 cc = mix(uCloudLight, uCloudDark, clamp(shade * 0.8 + 0.1, 0.0, 1.0));
    float sl = pow(max(dot(d, uSunDir), 0.0), 4.0);
    cc += uGlowColor * sl * (1.0 - uCover * 0.7) * 0.5;
    cc += vec3(0.75,0.8,1.0) * uLightning * (0.4 + 0.6*dens);
    float fadeH = smoothstep(0.0, 0.16, h);
    col = mix(col, cc, dens * fadeH * clamp(uCover * 1.6, 0.0, 1.0));
  }
  col += vec3(0.8,0.85,1.0) * uLightning * 0.35 * (0.3 + 0.7*hz);
  gl_FragColor = vec4(col, 1.0);
}`;

export class WeatherSystem {
  constructor(game) {
    this.game = game;
    this.current = { ...WEATHER_PRESETS[0] };
    this.target = { ...WEATHER_PRESETS[0] };
    this.hour = 12.5;
    this.hourTarget = 12.5;
    this.timeScale = 0; // 1 = игровое время идёт (1 игровой час = 1 мин 20 с)
    this.time = 0;
    this.wetness = 0;
    this.snowCover = 0;
    this.lampOn = 0; // 0..1 включение фонарей/фар
    this.headlightAuto = true;
    this.flash = 0;
    this.nextFlash = 3;
    this.rng = mulberry32(99);
    this.inTunnel = 0; // 0..1 насколько глубоко в тоннеле (для экспозиции)
    // значения до первого кадра (полный набор заполняется в updateSky / updateLights)
    const initColor = (v) => new THREE.Color(v);
    this.presetId = 'partly'; this.dayFactor = 1; this.nightFactor = 0; this.duskFactor = 0; this.greyFactor = 0.3; this.sunElev = 0.6; this.sunElevFactor = 1;
    this.nightLights = 0; this.sunDir = new THREE.Vector3(0.3, 0.8, -0.5).normalize(); this.moonDir = new THREE.Vector3(-0.2, 0.4, 0.3).normalize();
    this.sunColorNow = initColor(0xfff2e0); this.skyLightColor = initColor(0xbfd4ff); this.fogColorNow = initColor(0xbfc9d2); this.fogCol = initColor(0xbfc9d2);
    this.glassWet = 0; this.cumulusFactor = 1; this.flashSeq = 0; this.timeOfDay = null;
    this.exposure = 1.0;
    this.boltT = 0;
    this.enabled = true;
  }

  init(scene, renderer, quality) {
    this.scene = scene;
    this.renderer = renderer;
    // --- небо
    const geo = new THREE.SphereGeometry(1, 32, 16);
    this.skyMat = new THREE.ShaderMaterial({
      vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
      uniforms: {
        uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uMoonDir: { value: new THREE.Vector3(0, -1, 0) },
        uZenith: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() }, uGround: { value: new THREE.Color() },
        uSunColor: { value: new THREE.Color() }, uGlowColor: { value: new THREE.Color() }, uSunSize: { value: 0.9994 },
        uCover: { value: 0.3 }, uCloudLight: { value: new THREE.Color() }, uCloudDark: { value: new THREE.Color() },
        uTime: { value: 0 }, uCloudSpeed: { value: 0.004 }, uNoise: { value: null }, uStars: { value: 0 }, uLightning: { value: 0 },
        uNight: { value: 0 }, uSunDisc: { value: 1 }, uEnv: { value: 0 },
      },
    });
    this.sky = new THREE.Mesh(geo, this.skyMat);
    this.sky.renderOrder = -1000;
    this.sky.frustumCulled = false;
    scene.add(this.sky);

    // --- свет
    this.sun = new THREE.DirectionalLight(0xffffff, 3);
    this.sun.castShadow = quality.shadows > 0;
    scene.add(this.sun);
    scene.add(this.sun.target);
    this.hemi = new THREE.HemisphereLight(0xbfd4ff, 0x5a5142, 0.8);
    scene.add(this.hemi);
    this.fill = new THREE.AmbientLight(0xffffff, 0.1);
    scene.add(this.fill);
    this.lightning = new THREE.DirectionalLight(0xcfd8ff, 0);
    this.lightning.position.set(-300, 500, 200);
    scene.add(this.lightning);
    this.fog = scene.fog || new THREE.FogExp2(0xc4d3e2, 0.0004);
    scene.fog = this.fog;

    // --- кучевые облака (спрайты) для переменной облачности
    this.cloudGroup = new THREE.Group();
    scene.add(this.cloudGroup);
    this.clouds = [];
    const tex = this.game.assets.tex.cloud || this.game.assets.tex.glow;
    const cr = mulberry32(5);
    for (let i = 0; i < 46; i++) {
      const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, fog: false, opacity: 0.9 });
      const s = new THREE.Sprite(mat);
      const ang = cr() * Math.PI * 2, r = 1800 + cr() * 4200;
      const size = 900 + cr() * 1500;
      s.position.set(Math.cos(ang) * r, 900 + cr() * 500, Math.sin(ang) * r);
      s.scale.set(size, size * 0.42, 1);
      s.userData = { base: s.position.clone(), size, speed: 4 + cr() * 4, th: cr() };
      this.cloudGroup.add(s);
      this.clouds.push(s);
    }

    // --- осадки вокруг камеры
    this.buildPrecip(quality);
    this.buildScreenFx();
    // --- капли на стекле (экранный слой) и блик
    // --- окружение (PMREM) обновляется периодически
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.envScene = new THREE.Scene();
    this.envSky = new THREE.Mesh(geo, this.skyMat);
    this.envSky.frustumCulled = false;
    this.envScene.add(this.envSky);
    this.envRT = null;
    this.envTimer = 0;
  }

  buildPrecip(quality) {
    const A = this.game.assets.tex;
    // дождь: вытянутые спрайты (инстансы)
    const n = quality.precip;
    this.rainN = n;
    const rg = new THREE.PlaneGeometry(0.018, 0.75);
    rg.translate(0, -0.375, 0);
    const rm = new THREE.MeshBasicMaterial({ map: A.raindrop, transparent: true, depthWrite: false, color: 0xcfd8e4, opacity: 0.75, fog: false });
    this.rain = new THREE.InstancedMesh(rg, rm, n);
    this.rain.frustumCulled = false;
    this.rain.visible = false;
    this.rainSeeds = new Float32Array(n * 4);
    const r = mulberry32(3);
    for (let i = 0; i < n; i++) { this.rainSeeds[i * 4] = r(); this.rainSeeds[i * 4 + 1] = r(); this.rainSeeds[i * 4 + 2] = r(); this.rainSeeds[i * 4 + 3] = r(); }
    this.rainBox = new THREE.Vector3(26, 16, 26);
    this.scene.add(this.rain);
    // снег
    const ns = Math.floor(n * 0.6);
    this.snowN = ns;
    const sg = new THREE.PlaneGeometry(0.07, 0.07);
    const sm = new THREE.MeshBasicMaterial({ map: A.snowflake, transparent: true, depthWrite: false, color: 0xffffff, opacity: 0.95, fog: false });
    this.snow = new THREE.InstancedMesh(sg, sm, ns);
    this.snow.frustumCulled = false;
    this.snow.visible = false;
    this.snowSeeds = new Float32Array(ns * 4);
    for (let i = 0; i < ns; i++) { this.snowSeeds[i * 4] = r(); this.snowSeeds[i * 4 + 1] = r(); this.snowSeeds[i * 4 + 2] = r(); this.snowSeeds[i * 4 + 3] = r(); }
    this.scene.add(this.snow);
    this._m4 = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._e = new THREE.Euler();
    this._v = new THREE.Vector3();
    this._s = new THREE.Vector3(1, 1, 1);
  }

  buildScreenFx() {
    // Экранный слой перед камерой кабины: капли дождя, дворники, пыль и блики на лобовом стекле.
    const g = new THREE.PlaneGeometry(2, 2);
    this.dropMat = new THREE.ShaderMaterial({
      transparent: true, depthTest: false, depthWrite: false, fog: false,
      uniforms: {
        uWet: { value: 0 }, uTime: { value: 0 }, uWiper: { value: 0 }, uWipeA: { value: new THREE.Vector2(-1, -1) }, uWipeB: { value: new THREE.Vector2(-1, -1) },
        uSweep: { value: 0 }, uAspect: { value: 1.7 }, uRes: { value: new THREE.Vector2(1, 1) }, uGlass: { value: 1 }, uSpeed: { value: 0 }, uDirt: { value: 0.3 },
        uRain: { value: 0 },
      },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: /* glsl */`
precision highp float;
varying vec2 vUv;
uniform float uWet, uTime, uWiper, uSweep, uAspect, uGlass, uSpeed, uDirt, uRain;
uniform vec2 uWipeA, uWipeB, uRes;
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
float dropLayer(vec2 uv, float scale, float t, out vec2 grad){
  vec2 g = uv * vec2(uAspect, 1.0) * scale;
  vec2 id = floor(g); vec2 f = fract(g);
  float rnd = hash(id);
  float life = fract(t * (0.15 + 0.5*rnd) + rnd * 7.0);
  vec2 c = vec2(0.3 + 0.4*hash(id+1.3), 0.25 + 0.5*hash(id+2.7));
  // капля сползает вниз
  c.y -= life * life * 0.55;
  float r = (0.10 + 0.16*hash(id+4.1)) * smoothstep(0.0, 0.12, life) * (1.0 - smoothstep(0.75, 1.0, life));
  vec2 d = (f - c) * vec2(1.0, 0.78);
  float dist = length(d);
  float m = smoothstep(r, r*0.55, dist);
  // след (хвост)
  float tail = smoothstep(r*0.5, 0.0, abs(f.x - c.x)) * step(c.y, f.y) * smoothstep(c.y + r*3.5, c.y, f.y) * 0.5 * smoothstep(0.0,0.1,life);
  grad = normalize(d + 1e-4) * m + vec2(0.0, 0.3) * tail;
  return clamp(m + tail, 0.0, 1.0);
}
float wiped(vec2 uv){
  // две дуги дворников (положение щеток в NDC: uWipeA, uWipeB — углы)
  float a = 0.0;
  vec2 p1 = vec2(0.36, 0.02) * vec2(uAspect,1.0); vec2 p = uv * vec2(uAspect,1.0);
  vec2 q = p - p1;
  float r = length(q);
  float ang = atan(q.x, q.y);
  float inArc = smoothstep(0.16, 0.2, r) * smoothstep(0.92, 0.88, r);
  // сектор, который очищает щетка: от угла покоя (-1.35) до текущего угла
  float a0 = -1.42, a1 = uWipeA.x;
  float seg = step(a0, ang) * step(ang, a1) * inArc;
  // полоса на самой щётке
  float blade = smoothstep(0.035, 0.0, abs(ang - a1)) * inArc * uWipeA.y;
  vec2 p2 = vec2(0.70, 0.02) * vec2(uAspect,1.0);
  vec2 q2 = p - p2; float r2 = length(q2); float ang2 = atan(q2.x, q2.y);
  float inArc2 = smoothstep(0.14, 0.18, r2) * smoothstep(0.78, 0.74, r2);
  float b0 = -1.0, b1 = uWipeB.x;
  float seg2 = step(b0, ang2) * step(ang2, b1) * inArc2;
  float blade2 = smoothstep(0.035, 0.0, abs(ang2 - b1)) * inArc2 * uWipeB.y;
  return max(max(seg, seg2) * uSweep, max(blade, blade2));
}
void main(){
  if (uGlass < 0.5) { gl_FragColor = vec4(0.0); return; }
  vec2 uv = vUv;
  float w = wiped(uv);
  float wet = uWet * (1.0 - w * 0.92);
  vec2 g1, g2, g3;
  float t = uTime * (0.6 + uSpeed * 0.01);
  float d1 = dropLayer(uv, 26.0, t, g1);
  float d2 = dropLayer(uv + 0.37, 44.0, t * 1.4 + 3.0, g2);
  float d3 = dropLayer(uv + 0.71, 70.0, t * 1.9 + 8.0, g3);
  float dm = clamp(d1 + d2*0.8 + d3*0.6, 0.0, 1.0) * wet;
  vec2 grad = (g1 + g2*0.8 + g3*0.6) * wet;
  // лёгкая мутность мокрого стекла и плёнка
  float film = wet * 0.10;
  vec3 col = vec3(0.82, 0.88, 0.96);
  float spec = clamp(length(grad) * 1.6, 0.0, 1.0);
  // тёмная кайма капли + блик
  vec3 dropCol = mix(vec3(0.05, 0.07, 0.10), vec3(1.0), spec);
  // грязь и разводы по краям
  float edge = smoothstep(0.55, 1.0, length((uv - vec2(0.5, 0.55)) * vec2(1.3, 1.0)) * 1.25);
  float dirt = uDirt * edge * (0.4 + 0.6 * hash(floor(uv * 90.0))) * 0.16;
  // полосы от дворников (грязноватые разводы на краю дуги)
  float smear = w * uWet * 0.06 * (1.0 - uSweep);
  float a = clamp(dm * 0.72 + film + dirt + smear, 0.0, 1.0);
  vec3 outc = mix(col, dropCol, clamp(dm * 1.4, 0.0, 1.0));
  outc = mix(outc, vec3(0.42, 0.38, 0.30), clamp((dirt + smear) * 6.0, 0.0, 1.0));
  // сама щётка дворника
  float bl = max(smoothstep(0.035, 0.012, abs(atan((uv*vec2(uAspect,1.0)).x - 0.36*uAspect, (uv*vec2(uAspect,1.0)).y - 0.02) - uWipeA.x)) * step(0.16, length((uv*vec2(uAspect,1.0)) - vec2(0.36,0.02)*vec2(uAspect,1.0))) * step(length((uv*vec2(uAspect,1.0)) - vec2(0.36,0.02)*vec2(uAspect,1.0)), 0.92) * uWipeA.y,
                  smoothstep(0.035, 0.012, abs(atan((uv*vec2(uAspect,1.0)).x - 0.70*uAspect, (uv*vec2(uAspect,1.0)).y - 0.02) - uWipeB.x)) * step(0.14, length((uv*vec2(uAspect,1.0)) - vec2(0.70,0.02)*vec2(uAspect,1.0))) * step(length((uv*vec2(uAspect,1.0)) - vec2(0.70,0.02)*vec2(uAspect,1.0)), 0.78) * uWipeB.y);
  if (bl > 0.5) { gl_FragColor = vec4(0.02,0.02,0.025,1.0); return; }
  gl_FragColor = vec4(outc, a);
}`,
    });
    this.dropMesh = new THREE.Mesh(g, this.dropMat);
    this.dropMesh.frustumCulled = false;
    this.dropMesh.renderOrder = 9990;
    this.dropMesh.visible = false;
    this.scene.add(this.dropMesh);
  }

  setPreset(id, instant = false) {
    const p = WEATHER_PRESETS.find((w) => w.id === id) || WEATHER_PRESETS[0];
    this.target = { ...p };
    this.presetId = p.id;
    this.targetName = p.name;
    if (p.fixedHour != null) { this.hourTarget = p.fixedHour; this.hour = instant ? p.fixedHour : this.hour; this.hourSet = true; }
    else if (this.game.settings && this.game.settings.timeOfDay != null && !instant) {
      const t = TIMES_OF_DAY.find((q) => q.id === this.game.settings.timeOfDay);
      if (t) this.hourTarget = t.hour;
    }
    if (instant) { this.current = { ...this.current, ...p }; this.wetness = p.wet; this.snowCover = p.snowGround; this.hour = this.hourTarget; this.fogCol && this.fogCol.set(tintOf(p.fogColor)); }
  }

  setHour(h, instant) { if (!Number.isFinite(h)) return; this.hourTarget = clamp(h, 0, 23.99); if (instant) this.hour = this.hourTarget; this.hourSet = true; }

  update(dt, camera, truck) {
    if (!camera || !truck) return;
    this.time += dt;
    const c = this.current, t = this.target;
    const k = 1 - Math.exp(-dt * 0.5); // плавная смена погоды (~5–8 с)
    for (const key of ['cloud', 'cover', 'fog', 'rain', 'snow', 'storm', 'wind', 'light']) c[key] = lerp(c[key], t[key] != null ? t[key] : c[key], k);
    c.name = t.name; c.icon = t.icon; c.id = t.id;
    this.fogTargetColor = new THREE.Color(t.fogColor);
    if (!this.fogCol) this.fogCol = new THREE.Color(t.fogColor);
    this.fogCol.lerp(this.fogTargetColor, k);
    c.wet = t.wet; c.snowGround = t.snowGround;
    if (this.timeScale) { this.hourTarget = (this.hourTarget + dt / 80 * this.timeScale) % 24; }
    let dh = this.hourTarget - this.hour;
    if (Math.abs(dh) > 12) dh -= Math.sign(dh) * 24;
    this.hour = (this.hour + dh * (1 - Math.exp(-dt * 0.9)) + 24) % 24;

    // влажность и снег накапливаются и высыхают постепенно
    if (c.rain > 0.05) this.wetness = clamp(this.wetness + dt * (0.05 + c.rain * 0.25), 0, 1);
    else if (t.wet < 0.5) this.wetness = clamp(this.wetness - dt * 0.012 * (0.5 + this.sunElevFactor), 0, 1);
    else this.wetness = damp(this.wetness, t.wet, 0.05, dt);
    if (c.snow > 0.05) this.snowCover = clamp(this.snowCover + dt * 0.02, 0, 1);
    else this.snowCover = clamp(this.snowCover - dt * 0.004 * (0.5 + this.sunElevFactor), 0, 1);

    this.updateSun();
    this.updateSky(camera);
    this.updateLights(dt, camera, truck);
    this.updatePrecip(dt, camera, truck);
    this.updateLightning(dt);
    this.updateEnvironment(dt);
    this.updateScreenFx(dt, truck);
  }

  updateSun() {
    const h = this.hour;
    // упрощённая небесная механика: восход ~5:40, закат ~21:10 (лето в средних широтах)
    const rise = 5.6, set = 21.1;
    const dayLen = set - rise;
    const t = (h - rise) / dayLen; // 0..1 днём
    let elev, az;
    if (t >= 0 && t <= 1) {
      elev = Math.sin(t * Math.PI) * 58 * Math.PI / 180;
      az = lerp(0.25, Math.PI - 0.25, t); // от востока к западу (север = -z)
    } else {
      const tn = t < 0 ? t + 1 : t - 1;
      elev = -Math.sin(clamp(tn, 0, 1) * Math.PI) * 38 * Math.PI / 180 - 0.05;
      az = Math.PI + Math.PI * clamp(tn, 0, 1);
    }
    const se = Math.sin(elev), ce = Math.cos(elev);
    this.sunDir = new THREE.Vector3(Math.sin(az) * ce * 0.95 + 0.1, se, -Math.cos(az) * ce * 0.75 - 0.35).normalize();
    if (this.sunDir.y < -0.9) this.sunDir.y = -0.9;
    // луна: противоположна солнцу со смещением
    this.moonDir = new THREE.Vector3(-this.sunDir.x * 0.8 + 0.3, Math.max(0.25, -this.sunDir.y * 0.7 + 0.25), -this.sunDir.z * 0.8 - 0.2).normalize();
    this.sunElev = this.sunDir.y; // sin высоты
    this.sunElevFactor = clamp(this.sunElev * 2.2, 0, 1);
  }

  updateSky(camera) {
    const u = this.skyMat.uniforms;
    const c = this.current;
    const e = this.sunElev;
    const day = smoothstep(-0.12, 0.18, e);
    const dusk = smoothstep(-0.16, 0.04, e) * smoothstep(0.35, 0.08, e); // рассвет/закат
    const night = 1 - smoothstep(-0.22, -0.06, e);
    const overcast = clamp(c.cover * c.cloud, 0, 1);
    const grey = clamp(overcast * 1.15, 0, 1);
    const zen = new THREE.Color().setRGB(0.16, 0.36, 0.78).multiplyScalar(day);
    const hor = new THREE.Color().setRGB(0.62, 0.78, 0.95).multiplyScalar(day);
    const zenG = new THREE.Color().setRGB(0.42, 0.46, 0.52).multiplyScalar(day);
    const horG = new THREE.Color().setRGB(0.66, 0.69, 0.72).multiplyScalar(day);
    zen.lerp(zenG, grey); hor.lerp(horG, grey);
    // рассвет/закат
    const zenD = new THREE.Color().setRGB(0.20, 0.22, 0.42);
    const horD = new THREE.Color().setRGB(1.0, 0.50, 0.22);
    const horD2 = new THREE.Color().setRGB(1.0, 0.78, 0.42);
    const horDk = horD.clone().lerp(horD2, smoothstep(0.02, 0.2, e));
    zen.lerp(zenD, dusk * 0.8 * (1 - grey * 0.6));
    hor.lerp(horDk, dusk * 0.9 * (1 - grey * 0.7));
    // ночь
    const zenN = new THREE.Color().setRGB(0.012, 0.02, 0.05);
    const horN = new THREE.Color().setRGB(0.04, 0.06, 0.11);
    zen.lerp(zenN, night); hor.lerp(horN, night);
    // туман подмешивается к горизонту
    const fc = this.fogCol;
    hor.lerp(fc.clone().multiplyScalar(Math.max(0.08, day * (0.5 + 0.5 * (1 - night)))), clamp(c.fog * 120, 0, 0.85));
    u.uZenith.value.copy(zen);
    u.uHorizon.value.copy(hor);
    const ground = hor.clone().lerp(fc, 0.3).multiplyScalar(0.55);
    u.uGround.value.copy(ground);
    // солнце
    const sunCol = new THREE.Color().setRGB(1.0, 0.96, 0.88);
    sunCol.lerp(new THREE.Color().setRGB(1.0, 0.55, 0.25), dusk);
    u.uSunColor.value.copy(sunCol).multiplyScalar(6.0 * (1 - grey * 0.9));
    u.uGlowColor.value.copy(sunCol).multiplyScalar((0.8 + 1.6 * dusk) * (1 - grey * 0.85) * smoothstep(-0.15, 0.05, e));
    u.uSunDir.value.copy(this.sunDir);
    u.uMoonDir.value.copy(this.moonDir);
    u.uSunDisc.value = smoothstep(-0.03, 0.02, e) * (1 - grey * 0.98);
    u.uSunSize.value = 0.99955;
    u.uCover.value = clamp(c.cover * (0.6 + 0.4 * c.cloud), 0, 1);
    const cl = new THREE.Color().setRGB(1, 1, 1).lerp(new THREE.Color().setRGB(0.62, 0.64, 0.68), grey * 0.7).multiplyScalar(Math.max(0.03, day) * c.light);
    cl.lerp(new THREE.Color().setRGB(0.05, 0.06, 0.09), night);
    cl.lerp(new THREE.Color().setRGB(1.0, 0.62, 0.40), dusk * 0.6);
    const cd = new THREE.Color().setRGB(0.45, 0.48, 0.54).lerp(new THREE.Color().setRGB(0.25, 0.27, 0.31), c.storm).multiplyScalar(Math.max(0.03, day) * c.light);
    cd.lerp(new THREE.Color().setRGB(0.02, 0.025, 0.04), night);
    u.uCloudLight.value.copy(cl);
    u.uCloudDark.value.copy(cd);
    u.uTime.value = this.time;
    u.uCloudSpeed.value = 0.004 + 0.012 * c.wind;
    u.uStars.value = night * (1 - grey * 0.8);
    u.uNight.value = night;
    u.uLightning.value = this.flash;
    this.dayFactor = day; this.nightFactor = night; this.duskFactor = dusk; this.greyFactor = grey;
    this.sunColorNow = sunCol;
    this.skyLightColor = zen.clone().lerp(hor, 0.6);
    this.fogColorNow = hor.clone().lerp(fc, 0.25).lerp(fc.clone().multiplyScalar(Math.max(0.06, day)), clamp(c.fog * 60, 0, 0.7));
    this.sky.position.copy(camera.position);
    this.sky.scale.setScalar(900);
    // кучевые облака
    const showCumulus = clamp(1 - Math.abs(c.cloud - 0.45) * 2.2, 0, 1) * (1 - c.storm);
    this.cumulusFactor = showCumulus;
    const cx = camera.position.x, cz = camera.position.z;
    for (const s of this.clouds) {
      const b = s.userData.base;
      let x = b.x + this.time * s.userData.speed * (0.5 + c.wind * 2), z = b.z + this.time * s.userData.speed * 0.4 * c.wind;
      // оборачиваем вокруг камеры, чтобы поле облаков было бесконечным
      const P = 12000;
      x = ((x - cx + P / 2) % P + P) % P - P / 2 + cx;
      z = ((z - cz + P / 2) % P + P) % P - P / 2 + cz;
      s.position.set(x, b.y, z);
      s.material.opacity = showCumulus * (0.55 + 0.45 * s.userData.th) * 0.85;
      s.material.color.copy(cl).multiplyScalar(1.25).lerp(hor, 0.15);
      s.visible = s.material.opacity > 0.02;
    }
  }

  updateLights(dt, camera, truck) {
    const c = this.current;
    const day = this.dayFactor, night = this.nightFactor, dusk = this.duskFactor, grey = this.greyFactor;
    const inT = this.inTunnel;
    const q = this.game.quality;
    // солнце
    const sunI = (1 - grey * 0.88) * smoothstep(-0.04, 0.10, this.sunElev) * 3.4 * c.light;
    this.sun.intensity = sunI * (1 - inT * 0.95);
    const sc = this.sunColorNow.clone().lerp(new THREE.Color(0xffffff), 0.15);
    this.sun.color.copy(sc);
    // ночью — луна как источник
    const moonI = night * (1 - grey * 0.8) * 0.35;
    const dir = this.sunElev > -0.02 ? this.sunDir : this.moonDir;
    this.lightDir = dir;
    const L = this.sun;
    if (sunI + moonI < 0.01) L.intensity = 0;
    else if (this.sunElev <= -0.02) { L.intensity = moonI * (1 - inT * 0.95); L.color.set(0xa9bcff); }
    // положение и тени следуют за камерой
    const size = q.shadowSize;
    const focus = truck ? truck.pos : camera.position;
    L.target.position.set(focus.x, focus.y, focus.z);
    L.position.set(focus.x + dir.x * 300, focus.y + dir.y * 300, focus.z + dir.z * 300);
    if (L.castShadow) {
      const cam = L.shadow.camera;
      if (cam.right !== size / 2) { cam.left = -size / 2; cam.right = size / 2; cam.top = size / 2; cam.bottom = -size / 2; cam.near = 10; cam.far = 700; cam.updateProjectionMatrix(); }
      L.shadow.bias = -0.0006;
      L.shadow.normalBias = 0.05;
      L.castShadow = (sunI + moonI) > 0.02;
    }
    // полусфера + заполняющий
    const skyI = (0.35 + 1.25 * day) * (0.55 + 0.45 * (1 - grey)) * c.light;
    this.hemi.color.copy(this.skyLightColor).lerp(new THREE.Color(0xffffff), 0.25);
    this.hemi.groundColor.setRGB(0.30, 0.27, 0.22).lerp(new THREE.Color(0.55, 0.52, 0.5), this.snowCover);
    this.hemi.intensity = (skyI + night * 0.07) * (1 - inT * 0.8);
    this.fill.intensity = (0.06 + 0.05 * day) * (1 - inT * 0.7);
    // молния
    this.lightning.intensity = this.flash * 9;
    // туман
    this.scene.fog.color.copy(this.fogColorNow);
    let dens = (c.fog || 0.0005) * (1 + 1.5 * night);
    if (this.game.settings.drawDistanceScale) dens *= this.game.settings.drawDistanceScale;
    this.scene.fog.density = dens * (1 - inT * 0.8);
    this.scene.fog.near = 0;
    // включение фонарей/фар
    const need = (night > 0.3 || grey > 0.85 && day < 0.35 || inT > 0.5 || c.storm > 0.5) ? 1 : 0;
    this.lampOn = damp(this.lampOn, this.headlightAuto ? need : 0, 1.5, dt);
    this.nightLights = clamp(Math.max(night, dusk * 0.75, inT, grey * 0.6 * (1 - day * 0.6)), 0, 1);
  }

  updateEnvironment(dt) {
    // отражения в материалах: обновляем PMREM-карту неба (редко)
    this.envTimer -= dt;
    if (this.envTimer <= 0) {
      this.envTimer = 2.5;
      try {
        const old = this.envRT;
        this.envRT = this.pmrem.fromScene(this.envScene, 0.02, 0.1, 100);
        this.scene.environment = this.envRT.texture;
        if (old) old.dispose();
      } catch (e) { /* без карты окружения — не критично */ }
    }
    if (this.scene.environment) {
      const day = this.dayFactor, night = this.nightFactor;
      this.scene.environmentIntensity = (0.25 + 0.95 * day) * (0.6 + 0.4 * (1 - this.greyFactor)) + night * 0.05;
    }
  }

  updatePrecip(dt, camera, truck) {
    const c = this.current;
    const showRain = c.rain > 0.02, showSnow = c.snow > 0.02;
    const cp = camera.position;
    const wind = c.wind * 4;
    if (showRain) {
      this.rain.visible = true;
      const n = Math.floor(this.rainN * clamp(c.rain * 1.3, 0, 1));
      this.rain.count = n;
      const s = this.rainSeeds, B = this.rainBox;
      const m = this._m4, v = this._v, q = this._q, sc = this._s;
      q.setFromEuler(this._e.set(0, 0, 0.08 * (1 + c.wind * 2)));
      const vel = truck ? truck.speed : 0;
      for (let i = 0; i < n; i++) {
        const sp = 1.0 + s[i * 4 + 3] * 0.5;
        let x = ((s[i * 4] * B.x + this.time * wind * sp * 1.5 + cp.x) % B.x + B.x) % B.x - B.x / 2 + cp.x;
        let y = ((s[i * 4 + 1] * B.y - this.time * 13 * sp) % B.y + B.y) % B.y + cp.y - B.y * 0.35;
        let z = ((s[i * 4 + 2] * B.z + cp.z) % B.z + B.z) % B.z - B.z / 2 + cp.z;
        v.set(x, y, z);
        sc.set(1, sp * (1 + vel * 0.02), 1);
        m.compose(v, q, sc);
        this.rain.setMatrixAt(i, m);
      }
      this.rain.instanceMatrix.needsUpdate = true;
      this.rain.material.opacity = 0.35 + 0.5 * c.rain;
    } else this.rain.visible = false;
    if (showSnow) {
      this.snow.visible = true;
      const n = Math.floor(this.snowN * clamp(c.snow, 0, 1));
      this.snow.count = n;
      const s = this.snowSeeds;
      const m = this._m4, v = this._v, q = this._q, sc = this._s;
      const B = 22, H = 14;
      for (let i = 0; i < n; i++) {
        const sp = 0.6 + s[i * 4 + 3];
        const tt = this.time * sp;
        let x = ((s[i * 4] * B + Math.sin(tt * 0.7 + i) * 0.6 + this.time * wind * 0.6 + cp.x) % B + B) % B - B / 2 + cp.x;
        let y = ((s[i * 4 + 1] * H - this.time * 1.4 * sp) % H + H) % H + cp.y - H * 0.4;
        let z = ((s[i * 4 + 2] * B + Math.cos(tt * 0.6 + i * 1.7) * 0.6 + cp.z) % B + B) % B - B / 2 + cp.z;
        v.set(x, y, z);
        const sz = 0.7 + s[i * 4] * 0.9;
        sc.set(sz, sz, 1);
        this._e.set(0, this.time * 0.5 + i, 0);
        q.setFromEuler(this._e);
        m.compose(v, q, sc);
        this.snow.setMatrixAt(i, m);
      }
      this.snow.instanceMatrix.needsUpdate = true;
    } else this.snow.visible = false;
  }

  updateLightning(dt) {
    const c = this.current;
    this.flash = Math.max(0, this.flash - dt * 4.5);
    if (c.storm > 0.4) {
      this.nextFlash -= dt;
      if (this.nextFlash <= 0) {
        this.nextFlash = 4 + this.rng() * 11;
        // двойная вспышка
        this.flash = 1.0;
        this.flashSeq = 1;
        if (this.game.audio) this.game.audio.thunder(0.6 + this.rng() * 0.6);
        this.game.events && this.game.events.emit('lightning');
      }
      if (this.flashSeq === 1 && this.flash < 0.15) { this.flashSeq = 2; this.flash = 0.8; }
    }
  }

  updateScreenFx(dt, truck) {
    const cams = this.game.cameras;
    const inCabin = !!(truck && truck.cabin && truck.cabin.visible && cams && cams.mode === 'cabin');
    const u = this.dropMat.uniforms;
    this.dropMesh.visible = !!inCabin;
    if (!inCabin) return;
    const c = this.current;
    const speed = truck.speed || 0;
    // каплям нужно время, чтобы накопиться
    const targetWet = clamp(c.rain * 1.2 + this.wetness * c.rain, 0, 1);
    this.glassWet = clamp((this.glassWet || 0) + (targetWet > (this.glassWet || 0) ? dt * 0.5 : -dt * 0.05), 0, 1);
    u.uWet.value = this.glassWet;
    u.uTime.value = this.time;
    u.uSpeed.value = speed;
    u.uAspect.value = (cams.camera && cams.camera.aspect) || 1.78;
    u.uGlass.value = 1;
    const w = (this.game.sim && this.game.sim.wiper) || { angle: 0, angle2: 0, active: false, after: 0 };
    u.uWipeA.value.set(-1.42 + (w.angle || 0) * 1.5, w.active ? 1 : 0);
    u.uWipeB.value.set(-1.0 + (w.angle2 || 0) * 1.25, w.active ? 1 : 0);
    u.uSweep.value = w.active ? 1 : Math.max(0, w.after || 0);
    u.uDirt.value = this.game.settings.glassDirt != null ? this.game.settings.glassDirt : 0.35;
  }

  // применяет влажность/лужи к материалам дороги (вызывается миром)
  get roadWetness() { return this.wetness; }
  get snowAmount() { return this.snowCover; }
}
