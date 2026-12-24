// «ЕвроРейс» / Euro Haul — сборка всех модулей. Создано tools/build.mjs, не редактировать вручную.
(function(){
"use strict";
var EH = window.EH = window.EH || {};

// ===== util.js =====
(function(){
// Общие утилиты: математика, шум, генераторы случайных чисел.
const TAU = Math.PI * 2;
const DEG = Math.PI / 180;

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const lerp = (a, b, t) => a + (b - a) * t;
const invLerp = (a, b, x) => clamp((x - a) / (b - a), 0, 1);
const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const damp = (a, b, lambda, dt) => lerp(a, b, 1 - Math.exp(-lambda * dt));
const sign = (x) => (x < 0 ? -1 : 1);
const wrapAngle = (a) => {
  while (a > Math.PI) a -= TAU;
  while (a < -Math.PI) a += TAU;
  return a;
};
const angleLerp = (a, b, t) => a + wrapAngle(b - a) * t;
const dampAngle = (a, b, lambda, dt) => a + wrapAngle(b - a) * (1 - Math.exp(-lambda * dt));
const moveTowards = (a, b, maxDelta) => (Math.abs(b - a) <= maxDelta ? b : a + Math.sign(b - a) * maxDelta);

// Детерминированный ГПСЧ
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hash2(x, y, seed = 0) {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(seed | 0, 2147483647)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

// 2D value noise + fBm (для рельефа)
const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
function vnoise(x, y, seed = 0) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = fade(xf), v = fade(yf);
  const a = hash2(xi, yi, seed), b = hash2(xi + 1, yi, seed);
  const c = hash2(xi, yi + 1, seed), d = hash2(xi + 1, yi + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v; // 0..1
}
function fbm(x, y, oct = 4, seed = 0, gain = 0.5, lac = 2.03) {
  let amp = 1, f = 1, sum = 0, norm = 0;
  for (let i = 0; i < oct; i++) {
    sum += amp * vnoise(x * f, y * f, seed + i * 17);
    norm += amp;
    amp *= gain;
    f *= lac;
  }
  return sum / norm; // 0..1
}
function ridged(x, y, oct = 4, seed = 0) {
  let amp = 1, f = 1, sum = 0, norm = 0;
  for (let i = 0; i < oct; i++) {
    const n = 1 - Math.abs(vnoise(x * f, y * f, seed + i * 31) * 2 - 1);
    sum += amp * n * n;
    norm += amp;
    amp *= 0.5;
    f *= 2.07;
  }
  return sum / norm;
}

function formatDist(m) {
  if (m < 950) return Math.round(m / 10) * 10 + ' м';
  return (m / 1000).toFixed(m < 9950 ? 1 : 0).replace('.', ',') + ' км';
}
function formatTime(sec) {
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60), r = s % 60;
  return m + ':' + (r < 10 ? '0' : '') + r;
}

Object.assign(EH, { mulberry32, hash2, vnoise, fbm, ridged, formatDist, formatTime, TAU, DEG, clamp, lerp, invLerp, smoothstep, damp, sign, wrapAngle, angleLerp, dampAngle, moveTowards });
})();

// ===== assets.js =====
(function(){
// Ресурсы: загрузка процедурных текстур и общие материалы (PBR, с подстройкой под погоду).
const THREE = EH.THREE;
const TEX_NAMES = [
  ['asphalt.jpg', 'asphalt', { srgb: true }], ['asphalt_n.jpg', 'asphaltN', {}], ['asphalt_orm.jpg', 'asphaltORM', {}],
  ['paint.png', 'paint', { srgb: true, repeat: true }],
  ['grass.jpg', 'grass', { srgb: true }], ['grass_n.jpg', 'grassN', {}],
  ['gravel.jpg', 'gravel', { srgb: true }], ['gravel_n.jpg', 'gravelN', {}],
  ['dirt.jpg', 'dirt', { srgb: true }], ['dirt_n.jpg', 'dirtN', {}],
  ['rock.jpg', 'rock', { srgb: true }], ['rock_n.jpg', 'rockN', {}],
  ['snow.jpg', 'snow', { srgb: true }], ['snow_n.jpg', 'snowN', {}],
  ['brick.jpg', 'brick', { srgb: true }], ['brick_n.jpg', 'brickN', {}],
  ['plaster.jpg', 'plaster', { srgb: true }], ['plaster_n.jpg', 'plasterN', {}],
  ['roof.jpg', 'roof', { srgb: true }], ['roof_n.jpg', 'roofN', {}],
  ['concrete.jpg', 'concrete', { srgb: true }], ['concrete_n.jpg', 'concreteN', {}],
  ['metal_corr.jpg', 'metalCorr', { srgb: true }], ['metal_corr_n.jpg', 'metalCorrN', {}], ['metal_worn.jpg', 'metalWorn', { srgb: true }],
  ['wood.jpg', 'wood', { srgb: true }], ['wood_n.jpg', 'woodN', {}],
  ['cobble.jpg', 'cobble', { srgb: true }], ['cobble_n.jpg', 'cobbleN', {}],
  ['windows.jpg', 'windows', { srgb: true, clamp: true }], ['windows_lit.jpg', 'windowsLit', { srgb: true, clamp: true }],
  ['facade_0.jpg', 'facade0', { srgb: true, clamp: true }], ['facade_1.jpg', 'facade1', { srgb: true, clamp: true }], ['facade_2.jpg', 'facade2', { srgb: true, clamp: true }],
  ['leaf_cluster.png', 'leaf', { srgb: true, clamp: true }], ['pine_branch.png', 'pineBranch', { srgb: true, clamp: true }],
  ['bark.jpg', 'bark', { srgb: true }], ['bark_n.jpg', 'barkN', {}],
  ['grass_blades.png', 'grassBlades', { srgb: true, clamp: true }],
  ['smoke.png', 'smoke', { srgb: true, clamp: true }], ['spray.png', 'spray', { srgb: true, clamp: true }],
  ['blob.png', 'blob', { srgb: true, clamp: true }], ['glow.png', 'glow', { srgb: true, clamp: true }],
  ['raindrop.png', 'raindrop', { srgb: true, clamp: true }], ['snowflake.png', 'snowflake', { srgb: true, clamp: true }],
  ['cloud.png', 'cloud', { srgb: true, clamp: true }], ['water_n.jpg', 'waterN', {}], ['puddle.png', 'puddle', { clamp: true }],
  ['plate.jpg', 'plate', { srgb: true, clamp: true }], ['tarp.jpg', 'tarp', { srgb: true }], ['tarp_n.jpg', 'tarpN', {}],
  ['mud.png', 'mud', { srgb: true, clamp: true }], ['plastic.jpg', 'plastic', { srgb: true }], ['plastic_n.jpg', 'plasticN', {}],
  ['leather.jpg', 'leather', { srgb: true }], ['leather_n.jpg', 'leatherN', {}],
  ['tyre_side.jpg', 'tyreSide', { srgb: true, clamp: true }], ['tyre_tread.jpg', 'tyreTread', { srgb: true }], ['tyre_tread_n.jpg', 'tyreTreadN', {}],
  ['grille.jpg', 'grille', { srgb: true }], ['logo.png', 'logo', { srgb: true, clamp: true }],
  ['sign_autobahn.png', 'signAutobahn', { srgb: true, clamp: true }], ['sign_ausfahrt.png', 'signAusfahrt', { srgb: true, clamp: true }],
  ['sign_alps.png', 'signAlps', { srgb: true, clamp: true }], ['sign_fjord.png', 'signFjord', { srgb: true, clamp: true }],
  ['sign_dorf.png', 'signDorf', { srgb: true, clamp: true }], ['sign_port.png', 'signPort', { srgb: true, clamp: true }],
  ['sign_tunnel.png', 'signTunnel', { srgb: true, clamp: true }], ['sign_accident.png', 'signAccident', { srgb: true, clamp: true }],
  ['sign_a7.png', 'signA7', { srgb: true, clamp: true }], ['sign_80.png', 'sign80', { srgb: true, clamp: true }],
  ['sign_priority.png', 'signPriority', { srgb: true, clamp: true }], ['sign_warn.png', 'signWarn', { srgb: true, clamp: true }],
  ['sign_chevron.png', 'signChevron', { srgb: true, clamp: true }], ['post_km.png', 'postKm', { srgb: true, clamp: true }],
];

class Assets {
  constructor() {
    this.tex = {};
    this.m = {};
    this.ready = false;
  }

  load(renderer, onProgress) {
    const loader = new THREE.TextureLoader();
    const base = window.__ASSET_BASE || ((typeof window.__ASSET_BASE !== 'undefined') ? window.__ASSET_BASE : null) || 'assets/textures/';
    this.base = base;
    let done = 0;
    return Promise.all(TEX_NAMES.map(([file, key, opt]) => new Promise((resolve) => {
      loader.load(base + file, (t) => {
        if (opt.srgb) t.colorSpace = THREE.SRGBColorSpace;
        if (opt.clamp) {
          t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
        } else {
          t.wrapS = t.wrapT = THREE.RepeatWrapping;
        }
        t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
        this.tex[key] = t;
        done++;
        onProgress && onProgress(done / TEX_NAMES.length);
        resolve();
      }, undefined, () => {
        // запасной путь (некоторые WebView иначе разрешают относительные адреса)
        loader.load(new URL(file, new URL(base, location.href)).href, (t) => {
          if (opt.srgb) t.colorSpace = THREE.SRGBColorSpace;
          if (opt.clamp) { t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; } else { t.wrapS = t.wrapT = THREE.RepeatWrapping; }
          this.tex[key] = t;
          done++; onProgress && onProgress(done / TEX_NAMES.length); resolve();
        }, undefined, () => { console.warn('texture missing', file); done++; resolve(); });
      });
    }))).then(() => { this.buildMaterials(); this.ready = true; });
  }

  buildMaterials() {
    const T = this.tex, M = this.m;
    const std = (o) => new THREE.MeshStandardMaterial(o);

    // --- дорожное полотно: лужи и влажность подключаются шейдерными правками (weather.js)
    M.asphalt = std({ map: T.asphalt, normalMap: T.asphaltN, roughnessMap: T.asphaltORM, roughness: 1.0, metalness: 0.0, color: 0xffffff, normalScale: new THREE.Vector2(0.8, 0.8) });
    M.roadShoulder = std({ map: T.gravel, normalMap: T.gravelN, roughness: 0.95, color: 0xcfcac2 });
    M.paintLine = std({ map: T.paint, transparent: true, roughness: 0.75, metalness: 0, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, depthWrite: false, color: 0xffffff });
    M.paintYellow = M.paintLine.clone(); M.paintYellow.color.set(0xe8c23a);
    M.concrete = std({ map: T.concrete, normalMap: T.concreteN, roughness: 0.9, color: 0xdedad4 });
    M.concreteDark = std({ map: T.concrete, normalMap: T.concreteN, roughness: 0.95, color: 0x7d7b78 });
    M.tunnelWall = std({ map: T.concrete, normalMap: T.concreteN, roughness: 0.85, color: 0xb8b6b0, side: THREE.DoubleSide });
    M.tunnelTile = std({ map: T.brick, normalMap: T.brickN, roughness: 0.6, color: 0xc9c4bb, side: THREE.DoubleSide });
    M.guard = std({ map: T.metalWorn, roughness: 0.45, metalness: 0.85, color: 0xc4c8cc });
    M.guardDark = std({ map: T.metalWorn, roughness: 0.6, metalness: 0.7, color: 0x7d8288 });
    M.rubber = std({ color: 0x0d0d0e, roughness: 0.95 });
    M.postWhite = std({ color: 0xe9e9e6, roughness: 0.6 });
    M.signBack = std({ color: 0x8f9499, roughness: 0.5, metalness: 0.7 });
    M.signs = {};
    for (const k of ['signAutobahn', 'signAusfahrt', 'signAlps', 'signFjord', 'signDorf', 'signPort', 'signTunnel', 'signAccident', 'signA7', 'sign80', 'signPriority', 'signWarn', 'signChevron', 'postKm']) {
      M.signs[k] = std({ map: T[k], roughness: 0.55, metalness: 0.05, emissive: 0xffffff, emissiveMap: T[k], emissiveIntensity: 0.06 });
    }
    M.lampPole = std({ color: 0x7b8288, roughness: 0.5, metalness: 0.8 });
    M.lampHead = std({ color: 0x30343a, roughness: 0.5, metalness: 0.4 });
    M.lampGlow = new THREE.MeshBasicMaterial({ color: 0xffe2b0 });
    M.rail = std({ map: T.metalWorn, roughness: 0.4, metalness: 0.9, color: 0x8a8d90 });
    M.sleepers = std({ map: T.wood, roughness: 0.95, color: 0x6b5f52 });
    M.poleWood = std({ map: T.wood, roughness: 0.9, color: 0x8a7a66 });
    M.wire = new THREE.MeshBasicMaterial({ color: 0x15171a });
    M.hay = std({ color: 0xc2a65a, roughness: 1.0, map: T.grass });

    // --- растительность
    M.bark = std({ map: T.bark, normalMap: T.barkN, roughness: 0.95, color: 0xb0a090 });
    M.leaf = std({ map: T.leaf, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.85, color: 0xffffff });
    M.pine = std({ map: T.pineBranch, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.9, color: 0xffffff });
    M.grassBlades = std({ map: T.grassBlades, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.95 });
    M.grassGround = std({ map: T.grass, normalMap: T.grassN, roughness: 1.0 });
    M.flower = std({ color: 0xffffff, roughness: 0.8 });

    // --- здания
    M.brick = std({ map: T.brick, normalMap: T.brickN, roughness: 0.92 });
    M.brickPainted = std({ map: T.brick, normalMap: T.brickN, roughness: 0.92 });
    M.plaster = std({ map: T.plaster, normalMap: T.plasterN, roughness: 0.95 });
    M.roof = std({ map: T.roof, normalMap: T.roofN, roughness: 0.85 });
    M.roofSlate = std({ map: T.roof, normalMap: T.roofN, roughness: 0.8, color: 0x5d6470 });
    M.wood = std({ map: T.wood, normalMap: T.woodN, roughness: 0.85 });
    M.woodDark = std({ map: T.wood, normalMap: T.woodN, roughness: 0.9, color: 0x8a7a6a });
    M.window = std({ map: T.windows, roughness: 0.12, metalness: 0.6, envMapIntensity: 1.3, emissive: 0xffffff, emissiveMap: T.windowsLit, emissiveIntensity: 0.0 });
    M.facades = [T.facade0, T.facade1, T.facade2].map((t) => std({ map: t, roughness: 0.9 }));
    M.door = std({ map: T.wood, color: 0x6a4630, roughness: 0.7 });
    M.corrugated = std({ map: T.metalCorr, normalMap: T.metalCorrN, roughness: 0.6, metalness: 0.35 });
    M.corrugatedRed = std({ map: T.metalCorr, normalMap: T.metalCorrN, roughness: 0.6, metalness: 0.35, color: 0x9c4a3a });
    M.corrugatedBlue = std({ map: T.metalCorr, normalMap: T.metalCorrN, roughness: 0.6, metalness: 0.35, color: 0x3f5f8a });
    M.corrugatedGrey = std({ map: T.metalCorr, normalMap: T.metalCorrN, roughness: 0.6, metalness: 0.35, color: 0x9aa0a4 });
    M.cobble = std({ map: T.cobble, normalMap: T.cobbleN, roughness: 0.85 });
    M.dirtGround = std({ map: T.dirt, normalMap: T.dirtN, roughness: 1.0 });
    M.containerMats = [0x9c3b2e, 0x2f5f8f, 0x2e6b4a, 0xc58a2a, 0x7a7f86, 0x8a4f7a, 0xb5562a, 0xd0d0cc].map((c) => std({ map: T.metalCorr, normalMap: T.metalCorrN, color: c, roughness: 0.6, metalness: 0.3 }));
    M.crane = std({ map: T.metalWorn, color: 0x3c6c9a, roughness: 0.55, metalness: 0.6 });
    M.craneYellow = std({ map: T.metalWorn, color: 0xd8a520, roughness: 0.55, metalness: 0.4 });
    M.shipHull = std({ map: T.metalWorn, color: 0x1d2c3e, roughness: 0.55, metalness: 0.4 });
    M.shipRed = std({ map: T.metalWorn, color: 0x7a2a22, roughness: 0.7, metalness: 0.2 });
    M.shipWhite = std({ color: 0xe8e8e4, roughness: 0.6 });
    M.steel = std({ color: 0xb9bec4, roughness: 0.35, metalness: 0.95 });
    M.darkMetal = std({ color: 0x222427, roughness: 0.5, metalness: 0.7 });
    M.paintedMetal = std({ map: T.metalWorn, color: 0xffffff, roughness: 0.5, metalness: 0.3 });
    M.solarPanel = std({ color: 0x101a30, roughness: 0.2, metalness: 0.8 });
    M.water = std({ color: 0x1d3a4a, roughness: 0.12, metalness: 0.2, normalMap: T.waterN, transparent: false });
    M.black = std({ color: 0x08080a, roughness: 0.6 });
    M.chrome = std({ color: 0xdfe4ea, roughness: 0.12, metalness: 1.0 });
    M.glassDark = std({ color: 0x0b1016, roughness: 0.05, metalness: 0.9 });

    // --- спрайты/эффекты
    M.smoke = new THREE.SpriteMaterial({ map: T.smoke, transparent: true, depthWrite: false, color: 0xd8d8dc });
    M.glowSprite = new THREE.SpriteMaterial({ map: T.glow, transparent: true, depthWrite: false, color: 0xffe0b0, blending: THREE.AdditiveBlending });
    this.setTextureAnisotropy(8);
  }

  setTextureAnisotropy(a) {
    for (const k in this.tex) this.tex[k].anisotropy = a;
  }
}

Object.assign(EH, { Assets });
})();

// ===== worldmap.js =====
(function(){
// Маршруты игры: сплайны дорог, высотные профили, туннели, регионы, населённые пункты.
// Мир связный: две магистрали, соединённые двумя перемычками (кольцо), ~33 км дорог.
const THREE = EH.THREE;
const { clamp, lerp, smoothstep, vnoise, fbm, mulberry32 } = EH;
const REG = { AUTOBAHN: 0, ALPS: 1, FJORD: 2, VILLAGE: 3, PORT: 4 };
const REGION_NAMES = ['Немецкий автобан', 'Альпы', 'Скандинавский фьорд', 'Европейская деревня', 'Грузовой порт'];

const DS = 2.0; // шаг выборки, м

function catmull(p0, p1, p2, p3, t) {
  const t2 = t * t, t3 = t2 * t;
  return 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
}

class Route {
  /**
   * pts: [{x, z, y}] — управляющие точки (x,z в метрах; y может быть приблизительной, уточняется позже)
   * opts: {id, name, type:'autobahn'|'mountain'|'coast'|'village'|'port', loop, lanesPerDir, speedLimit}
   */
  constructor(pts, opts) {
    Object.assign(this, opts);
    this.ctrl = pts;
    const n = pts.length;
    const loop = !!opts.loop;
    const P = (i) => (loop ? pts[((i % n) + n) % n] : pts[clamp(i, 0, n - 1)]);
    // предварительная выборка с мелким шагом, затем равномерная передискретизация по длине
    const raw = [];
    const SUB = 60;
    const segs = loop ? n : n - 1;
    for (let i = 0; i < segs; i++) {
      const p0 = P(i - 1), p1 = P(i), p2 = P(i + 1), p3 = P(i + 2);
      for (let k = 0; k < SUB; k++) {
        const t = k / SUB;
        raw.push({
          x: catmull(p0.x, p1.x, p2.x, p3.x, t),
          z: catmull(p0.z, p1.z, p2.z, p3.z, t),
          y: catmull(p0.y || 0, p1.y || 0, p2.y || 0, p3.y || 0, t),
        });
      }
    }
    if (!loop) raw.push({ x: pts[n - 1].x, z: pts[n - 1].z, y: pts[n - 1].y || 0 });
    // длины
    const cum = [0];
    for (let i = 1; i < raw.length; i++) cum.push(cum[i - 1] + Math.hypot(raw[i].x - raw[i - 1].x, raw[i].z - raw[i - 1].z));
    const total = cum[cum.length - 1];
    const N = Math.floor(total / DS) + 1;
    this.N = N;
    this.ds = total / (N - 1);
    this.length = total;
    this.x = new Float32Array(N); this.z = new Float32Array(N); this.y = new Float32Array(N);
    this.tx = new Float32Array(N); this.tz = new Float32Array(N); // касательная (единичная, в плоскости)
    let j = 0;
    for (let i = 0; i < N; i++) {
      const s = i * this.ds;
      while (j < cum.length - 2 && cum[j + 1] < s) j++;
      const t = clamp((s - cum[j]) / (cum[j + 1] - cum[j] + 1e-9), 0, 1);
      this.x[i] = lerp(raw[j].x, raw[j + 1].x, t);
      this.z[i] = lerp(raw[j].z, raw[j + 1].z, t);
      this.y[i] = lerp(raw[j].y, raw[j + 1].y, t);
    }
    // касательные и кривизна
    for (let i = 0; i < N; i++) {
      const a = loop ? (i - 1 + N - 1) % (N - 1) : Math.max(0, i - 1);
      const b = loop ? (i + 1) % (N - 1) : Math.min(N - 1, i + 1);
      let dx = this.x[b] - this.x[a], dz = this.z[b] - this.z[a];
      if (loop && i === N - 1) { dx = this.x[1] - this.x[N - 2]; dz = this.z[1] - this.z[N - 2]; }
      const l = Math.hypot(dx, dz) || 1;
      this.tx[i] = dx / l; this.tz[i] = dz / l;
    }
    if (loop) { this.x[N - 1] = this.x[0]; this.z[N - 1] = this.z[0]; this.y[N - 1] = this.y[0]; this.tx[N - 1] = this.tx[0]; this.tz[N - 1] = this.tz[0]; }
    this.curv = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const b = Math.min(N - 1, i + 2), a = Math.max(0, i - 2);
      const cross = this.tx[a] * this.tz[b] - this.tz[a] * this.tx[b];
      this.curv[i] = cross / (this.ds * (b - a)); // >0 поворот направо (в системе x-right, z-down)
    }
    this.grade = new Float32Array(N);
    this.lanes = new Int8Array(N); // полос в каждом направлении
    this.region = new Int8Array(N);
    this.halfWidth = new Float32Array(N); // половина ширины проезжей части (+ разделитель для автобана)
    this.tunnels = [];
    this.viaducts = [];
    this.zones = []; // {type, s0, s1, ...}
  }

  idx(s) {
    s = this.loop ? ((s % this.length) + this.length) % this.length : clamp(s, 0, this.length - 1e-3);
    const f = s / this.ds;
    const i = Math.floor(f);
    return [i, f - i];
  }

  // положение на осевой линии: x,z,y, касательная, нормаль вправо
  at(s, out = {}) {
    const [i, f] = this.idx(s);
    const j = Math.min(this.N - 1, i + 1);
    out.x = lerp(this.x[i], this.x[j], f);
    out.z = lerp(this.z[i], this.z[j], f);
    out.y = lerp(this.y[i], this.y[j], f);
    let tx = lerp(this.tx[i], this.tx[j], f), tz = lerp(this.tz[i], this.tz[j], f);
    const l = Math.hypot(tx, tz) || 1;
    out.tx = tx / l; out.tz = tz / l;
    out.rx = -out.tz; out.rz = out.tx; // нормаль "вправо" по ходу движения (x right, z down): t=(1,0)->r=(0,1)
    out.slope = Math.atan2(this.y[j] - this.y[i], this.ds);
    out.curv = lerp(this.curv[i], this.curv[j], f);
    out.i = i;
    return out;
  }

  // мировая позиция точки на дороге: смещение d вправо по ходу
  point(s, d, out = {}) {
    this.at(s, out);
    out.x += out.rx * d; out.z += out.rz * d;
    out.d = d;
    return out;
  }

  // проекция точки на маршрут вблизи индекса hint (или полный поиск)
  nearest(px, pz, hint = -1, window = 4000, out = {}) {
    let best = 1e18, bi = 0;
    let i0, i1;
    if (hint >= 0) { i0 = Math.max(0, hint - window); i1 = Math.min(this.N - 1, hint + window); } else { i0 = 0; i1 = this.N - 1; }
    for (let i = i0; i <= i1; i++) {
      const dx = px - this.x[i], dz = pz - this.z[i];
      const d2 = dx * dx + dz * dz;
      if (d2 < best) { best = d2; bi = i; }
    }
    // уточнение по отрезкам
    let bs = bi * this.ds, bd = 0;
    let best2 = 1e18;
    for (let k = -2; k <= 1; k++) {
      let a = bi + k, b = bi + k + 1;
      if (this.loop) { a = ((a % (this.N - 1)) + this.N - 1) % (this.N - 1); b = (a + 1) % (this.N - 1); } else { a = clamp(a, 0, this.N - 1); b = clamp(b, 0, this.N - 1); }
      const ax = this.x[a], az = this.z[a];
      const ex = this.x[b] - ax, ez = this.z[b] - az;
      const el2 = ex * ex + ez * ez || 1;
      const t = clamp(((px - ax) * ex + (pz - az) * ez) / el2, 0, 1);
      const qx = ax + ex * t, qz = az + ez * t;
      const d2 = (px - qx) * (px - qx) + (pz - qz) * (pz - qz);
      if (d2 < best2) {
        best2 = d2;
        let sa = a * this.ds;
        if (this.loop && a === this.N - 2 && b === 0) sa = (this.N - 2) * this.ds;
        bs = sa + t * this.ds;
        const el = Math.sqrt(el2);
        const rxx = -ez / el, rzz = ex / el;
        bd = (px - qx) * rxx + (pz - qz) * rzz;
      }
    }
    if (this.loop) bs = ((bs % this.length) + this.length) % this.length;
    out.s = bs; out.d = bd; out.dist = Math.sqrt(best2); out.i = bi;
    return out;
  }

  gradeAt(s) {
    const [i, f] = this.idx(s);
    return lerp(this.grade[i], this.grade[Math.min(this.N - 1, i + 1)], f);
  }
}

// ---------------------------------------------------------------------------
// Высотные профили
function smoothArray(arr, radius) {
  const n = arr.length;
  const out = new Float32Array(n);
  let acc = 0;
  // скользящее среднее (дважды -> гауссоподобное сглаживание)
  let src = arr;
  for (let pass = 0; pass < 3; pass++) {
    acc = 0;
    const r = Math.min(radius, Math.floor(n / 3));
    for (let i = -r; i <= r; i++) acc += src[clamp(i, 0, n - 1)];
    for (let i = 0; i < n; i++) {
      out[i] = acc / (2 * r + 1);
      if (!Number.isFinite(out[i])) out[i] = arr[i];
      acc += src[clamp(i + r + 1, 0, n - 1)] - src[clamp(i - r, 0, n - 1)];
    }
    src = out.slice();
  }
  return src;
}

function clampGrade(route, maxGrade) {
  // ограничение продольного уклона: проход вперёд и назад
  const y = route.y, ds = route.ds, maxStep = maxGrade * ds;
  const N = y.length;
  for (let i = 1; i < N; i++) {
    if (!route.loop && route.pinStart && i <= route.pinStart) continue;
    const d = y[i] - y[i - 1];
    if (d > maxStep) y[i] = y[i - 1] + maxStep; else if (d < -maxStep) y[i] = y[i - 1] - maxStep;
  }
  for (let i = N - 2; i >= 0; i--) {
    const d = y[i] - y[i + 1];
    if (d > maxStep) y[i] = y[i + 1] + maxStep; else if (d < -maxStep) y[i] = y[i + 1] - maxStep;
  }
  if (route.loop) {
    const dy = y[N - 1] - y[0];
    for (let i = 0; i < N; i++) y[i] -= dy * (i / (N - 1));
    y[N - 1] = y[0];
  }
}

// ---------------------------------------------------------------------------
class WorldMap {
  constructor(seed = 7) {
    this.seed = seed;
    this.routes = [];
    this.buildRoutes();
    this.attachRoutes();
    this.resample();
    this.buildHeights();
    this.buildAttributes();
    this.buildTunnelsViaducts();
  }

  buildRoutes() {
    // ---- Магистраль A: кольцо (по часовой стрелке на карте, x вправо, z вниз)
    const A = [
      [-900, 3800], [-900, 2700], [-880, 1500], [-900, 500], [-1300, -500], [-1500, -1500], [-1100, -2600], [-200, -3200],
      [800, -3500], [1900, -3400], [3000, -3000], [3900, -2300], [4300, -1300], [4350, -200], [4300, 900], [3700, 1900],
      [2600, 2700], [1500, 3300], [300, 3700],
    ].map(([x, z]) => ({ x, z, y: 0 }));
    this.main = new Route(A, { id: 'main', name: 'Магистраль', type: 'autobahn', loop: true, lanesPerDir: 2, speedLimit: 80 });
    this.routes.push(this.main);

    // ---- Альпийская дорога B: от A (западный участок) до A (северо-восток)
    const B = [
      [-905, 1250, 4], [-790, 420, 16], [-640, -420, 75], [-880, -1150, 150], [-560, -1950, 235], [200, -2350, 305], [860, -1880, 360],
      [1330, -2180, 400], [1150, -2620, 385], [1720, -2880, 335],
    ].map(([x, z, y]) => ({ x, z, y }));
    const sB0 = this.findJunction((x, z) => x < -700 && z > 1000 && z < 1400).s, sB1 = this.findJunction((x, z) => x > 1500 && z < -2700).s;
    { const p0 = this.main.at(sB0), p1 = this.main.at(sB1); B[0] = { x: p0.x, z: p0.z, y: p0.y }; B[B.length - 1] = { x: p1.x, z: p1.z, y: p1.y }; }
    this.alps = new Route(B, { id: 'alps', name: 'Альпийская дорога B17', type: 'mountain', loop: false, lanesPerDir: 1, speedLimit: 60, attach0: sB0, attach1: sB1 });
    this.routes.push(this.alps);

    // ---- Прибрежная дорога C: от A (юго-восток) до A (юг) — фьорд
    const C = [
      [2750, 2600, 4], [2700, 1700, 9], [2400, 900, 12], [1900, 400, 8], [1200, 300, 6], [500, 700, 5], [0, 1500, 7], [300, 2200, 5], [900, 2700, 4], [1300, 3250, 4],
    ].map(([x, z, y]) => ({ x, z, y }));
    const sC0 = this.findJunction((x, z) => x > 2550 && x < 3000 && z > 2400).s, sC1 = this.findJunction((x, z) => x > 1100 && x < 1500 && z > 3150).s;
    { const p0 = this.main.at(sC0), p1 = this.main.at(sC1); C[0] = { x: p0.x, z: p0.z, y: p0.y }; C[C.length - 1] = { x: p1.x, z: p1.z, y: p1.y }; }
    this.fjord = new Route(C, { id: 'fjord', name: 'Дорога фьорда E6', type: 'coast', loop: false, lanesPerDir: 1, speedLimit: 70, attach0: sC0, attach1: sC1 });
    this.routes.push(this.fjord);

    // ---- Деревенская дорога D, портовая дорога E и дорога к хутору K: ответвления от магистрали
    // строятся в локальной системе координат магистрали (вперёд по дороге tx,tz; вбок rx,rz — вправо по ходу +s)
    this.branchS = [];
    // деревня: внутри кольца, на северо-восточном участке
    const dv = this.findJunction((x, z) => x > 2600 && x < 3400 && z < -2300 && z > -3200);
    const D = this.branchPoints(dv.s, 1900, [[0, 0], [300, 90], [650, 150], [1000, 200], [1400, 220], [1900, 200]], 1, 5, 6.5);
    this.village = new Route(D, { id: 'village', name: 'Деревенская улица', type: 'village', loop: false, lanesPerDir: 1, speedLimit: 50, deadEnd: true, attach0: dv.s });
    this.routes.push(this.village);

    // порт: внутрь кольца на восточном участке (к гавани у воды)
    const pe = this.findJunction((x, z) => x > 4100 && z > 800 && z < 1500);
    const E = this.branchPoints(pe.s, 0, [[0, 0], [260, 25], [540, 40], [800, 50]], 1, 3.6, 3.45, false);
    this.port = new Route(E, { id: 'port', name: 'Портовый проспект', type: 'port', loop: false, lanesPerDir: 2, speedLimit: 60, deadEnd: true, attach0: pe.s });
    this.routes.push(this.port);

    // хутор: наружу кольца в середине свободного перегона (делает сеть длиннее)
    const hk = this.findFreeArcJunction();
    const K = this.branchPoints(hk.s, 5000, [[0, 0], [420, 120], [860, -90], [1320, -170], [1780, 40], [2250, 210], [2700, 60], [3160, -150], [3620, -60], [4080, 170], [4540, 120], [5000, -40]], -1, 6, 7);
    this.hamlet = new Route(K, { id: 'hamlet', name: 'Дорога к хутору Хохвег', type: 'coast', loop: false, lanesPerDir: 1, speedLimit: 70, deadEnd: true, attach0: hk.s });
    this.routes.push(this.hamlet);
    this.branchS = [dv.s, pe.s, hk.s];
  }

  // точки ответвления: u — расстояние по нормали внутрь кольца (side=+1 — вправо по ходу +s, -1 — влево), v — смещение вдоль магистрали
  branchPoints(s, _len, uv, side, yMid, yEnd, forceInward = true) {
    const p = this.main.at(s);
    const cx = 1700, cz = 200;
    // определить, с какой стороны магистрали находится центр кольца: внутрь = сторона с центром
    const toC = (cx - p.x) * p.rx + (cz - p.z) * p.rz;
    const inward = forceInward ? (toC >= 0 ? 1 : -1) : (toC >= 0 ? -1 : 1);
    const ox = p.x, oz = p.z;
    const pts = uv.map(([u, v], k) => {
      const y = k === 0 ? p.y : (k === uv.length - 1 ? yEnd : yMid);
      return { x: ox + p.rx * inward * u + p.tx * v, z: oz + p.rz * inward * u + p.tz * v, y };
    });
    return pts;
  }

  // примыкания дорог к магистрали: привязка концов к точкам на кольце
  attachRoutes() {
    const main = this.main;
    for (const r of this.routes) {
      if (r === main) continue;
      if (r.attach0) {
        const p = main.at(r.attach0);
        for (let i = 0; i < r.N; i++) {
          const d = Math.hypot(r.x[i] - p.x, r.z[i] - p.z);
          const k = smoothstep(0, 260, d);
          if (k < 1) { r.x[i] = lerp(p.x, r.x[i], k); r.z[i] = lerp(p.z, r.z[i], k); }
        }
        r.x[0] = p.x; r.z[0] = p.z; r.y[0] = p.y;
        // удалить выродившиеся начальные точки (совпавшие с точкой примыкания)
        let c0 = 1; while (c0 < r.N - 3 && Math.hypot(r.x[c0] - p.x, r.z[c0] - p.z) < 2.2) c0++;
        if (c0 > 1) { r.x = r.x.slice(c0 - 1); r.z = r.z.slice(c0 - 1); r.y = r.y.slice(c0 - 1); r.N = r.x.length; r.tx = new Float32Array(r.N); r.tz = new Float32Array(r.N); r.curv = new Float32Array(r.N); r.lanes = new Uint8Array(r.N); r.region = new Uint8Array(r.N); r.halfWidth = new Float32Array(r.N); r.grade = new Float32Array(r.N); r.junctions = [{}, {}]; }
      }
      if (r.attach1) {
        const p = main.at(r.attach1);
        for (let i = 0; i < r.N; i++) {
          const d = Math.hypot(r.x[i] - p.x, r.z[i] - p.z);
          const k = smoothstep(0, 260, d);
          if (k < 1) { r.x[i] = lerp(p.x, r.x[i], k); r.z[i] = lerp(p.z, r.z[i], k); }
        }
        r.x[r.N - 1] = p.x; r.z[r.N - 1] = p.z;
        let c1 = r.N - 2; while (c1 > 2 && Math.hypot(r.x[c1] - p.x, r.z[c1] - p.z) < 2.2) c1--;
        if (c1 < r.N - 2) { r.x = r.x.slice(0, c1 + 2); r.z = r.z.slice(0, c1 + 2); r.y = r.y.slice(0, c1 + 2); r.N = r.x.length; r.tx = new Float32Array(r.N); r.tz = new Float32Array(r.N); r.curv = new Float32Array(r.N); r.lanes = new Uint8Array(r.N); r.region = new Uint8Array(r.N); r.halfWidth = new Float32Array(r.N); r.grade = new Float32Array(r.N); r.junctions = [{}, {}]; }
      }
      // пересчитать длины, касательные и кривизну после привязки
      const N = r.N, loop = false;
      let total = 0;
      for (let i = 1; i < N; i++) total += Math.hypot(r.x[i] - r.x[i - 1], r.z[i] - r.z[i - 1]);
      r.length = total; r.ds = total / (N - 1);
      for (let i = 0; i < N; i++) {
        const a = Math.max(0, i - 1), b = Math.min(N - 1, i + 1);
        let dx = r.x[b] - r.x[a], dz = r.z[b] - r.z[a];
        const l = Math.hypot(dx, dz) || 1;
        r.tx[i] = dx / l; r.tz[i] = dz / l;
      }
      for (let i = 0; i < N; i++) {
        const a = Math.max(0, i - 2), b = Math.min(N - 1, i + 2);
        let d = Math.atan2(r.tx[b] * r.tz[a] - r.tz[b] * r.tx[a], r.tx[b] * r.tx[a] + r.tz[b] * r.tz[a]);
        r.curv[i] = d / Math.max(1, (b - a) * r.ds);
      }
    }
  }

  // равномерная передискретизация всех незамкнутых дорог после привязки (шаг 2 м)
  resample() {
    for (const r of this.routes) {
      if (r.loop) continue;
      const N = r.N;
      const cum = [0];
      for (let i = 1; i < N; i++) cum.push(cum[i - 1] + Math.hypot(r.x[i] - r.x[i - 1], r.z[i] - r.z[i - 1]));
      const total = cum[N - 1];
      const M = Math.max(4, Math.floor(total / DS) + 1);
      const x = new Float32Array(M), z = new Float32Array(M), y = new Float32Array(M);
      let j = 0;
      for (let i = 0; i < M; i++) {
        const s = (i / (M - 1)) * total;
        while (j < N - 2 && cum[j + 1] < s) j++;
        const t = clamp((s - cum[j]) / (cum[j + 1] - cum[j] + 1e-9), 0, 1);
        x[i] = lerp(r.x[j], r.x[j + 1], t); z[i] = lerp(r.z[j], r.z[j + 1], t); y[i] = lerp(r.y[j], r.y[j + 1], t);
      }
      r.N = M; r.ds = total / (M - 1); r.length = total;
      r.x = x; r.z = z; r.y = y;
      r.tx = new Float32Array(M); r.tz = new Float32Array(M); r.curv = new Float32Array(M);
      r.lanes = new Uint8Array(M); r.region = new Uint8Array(M); r.halfWidth = new Float32Array(M); r.grade = new Float32Array(M);
    }
  }

  // точка на магистрали по условию
  findJunction(pred) {
    for (let s = 0; s < this.main.length; s += 20) {
      const p = this.main.at(s);
      if (pred(p.x, p.z)) return { x: p.x, z: p.z, y: p.y, s };
    }
    for (let s = 0; s < this.main.length; s += 20) { const p = this.main.at(s); if (pred(p.x + 300, p.z + 300)) return { x: p.x, z: p.z, y: p.y, s }; }
    let bs = 0, bd = 1e18; for (let s = 0; s < this.main.length; s += 20) { const p = this.main.at(s); const d = Math.abs(p.x) + Math.abs(p.z); if (d < bd) { bd = d; bs = s; } }
    const p = this.main.at(bs);
    return { x: p.x, z: p.z, y: p.y, s: bs };
  }

  buildHeights() {
    const R = this.main;
    const N = R.N, L = R.length;
    // регионы вдоль магистрали задаются позже; здесь базовый профиль
    const rand = mulberry32(this.seed);
    const knots = [];
    const nk = 46;
    for (let i = 0; i < nk; i++) knots.push(rand() * 2 - 1);
    const f = (s, scale) => {
      const u = (s / L) * nk * scale;
      const i = Math.floor(u), t = u - i;
      const k = (j) => knots[((j % nk) + nk) % nk];
      return catmull(k(i - 1), k(i), k(i + 1), k(i + 2), t);
    };
    // "альпийская" часть кольца (северо-запад) выше
    for (let i = 0; i < N; i++) {
      const s = i * R.ds;
      const x = R.x[i], z = R.z[i];
      const alpine = smoothstep(-300, -2600, z) * smoothstep(2600, 600, Math.abs(x - 400) + (z + 3400) * 0.1);
      const fjordy = smoothstep(800, 2600, x) * smoothstep(600, -600, z - 600) * 0;
      let y = 4 + 3 * f(s, 1) + 1.5 * f(s, 3);
      y += alpine * (40 + 22 * f(s + 900, 1) + 9 * f(s, 4));
      y += fjordy * 2;
      R.y[i] = y;
    }
    R.y = smoothArray(R.y, 150);
    R.pinStart = 0;
    clampGrade(R, 0.035);
    this.pins = this.computeJunctionPins();

    // остальные маршруты: профиль из управляющих точек
    for (const r of this.routes) {
      if (r === R) continue;
      // пины на концах = высота магистрали в месте примыкания
      const a = this.main.nearest(r.x[0], r.z[0]);
      let b = this.main.nearest(r.x[r.N - 1], r.z[r.N - 1]);
      if (r.deadEnd) { b = { s: r.length, d: 1e9, dist: 1e9 }; a.deadEnd = true; }
      const ya = this.main.at(a.s).y, yb = r.deadEnd ? (r.type === 'port' ? 3.45 : ya + 0.5) : this.main.at(b.s).y;
      r.y[0] = ya; r.y[r.N - 1] = yb;
      r.y = smoothArray(r.y, r.type === 'mountain' ? 110 : 90);
      r.y[0] = ya; r.y[r.N - 1] = yb;
      r.junctions = [{ s: a.s, dist: a.dist || 0, deadEnd: false }, { s: b.s, dist: b.dist || 0, deadEnd: !!r.deadEnd }];
      if (r.deadEnd) { r.junctions[0].s = this.main.nearest(r.x[0], r.z[0]).s; r.junctions[1].deadEnd = true; }
      r.pinStart = 0;
      clampGrade(r, r.type === 'mountain' ? 0.075 : r.type === 'village' ? 0.04 : 0.04);
      // линейная коррекция, чтобы концы точно совпали
      const e0 = ya - r.y[0], e1 = yb - r.y[r.N - 1];
      for (let i = 0; i < r.N; i++) { const t = i / (r.N - 1); r.y[i] += e0 * (1 - t) + e1 * t; }
    }
    for (const r of this.routes) {
      r.y = smoothArray(r.y, 6);
      for (let i = 0; i < r.N; i++) {
        const a = Math.max(0, i - 1), b = Math.min(r.N - 1, i + 1);
        r.grade[i] = (r.y[b] - r.y[a]) / ((b - a) * r.ds);
      }
    }
  }

  computeJunctionPins() {
    return [];
  }

  buildAttributes() {
    const R = this.main;
    const N = R.N;
    // Регионы вдоль кольца определяются положением (углы/координаты).
    // 0 автобан (запад+юг), 1 альпы (север-запад, север), 2 фьорд (юго-восток), 3 деревня (участок на северо-востоке), 4 порт (восток)
    for (let i = 0; i < N; i++) {
      const x = R.x[i], z = R.z[i];
      let reg = REG.AUTOBAHN;
      if (z < -1900 && x < 1700) reg = REG.ALPS;
      else if (x > 3500 && z > 300 && z < 1900) reg = REG.PORT;
      else if (x > 2000 && z >= 1900) reg = REG.FJORD;
      else if (x >= 1700 && z <= -1900) reg = REG.VILLAGE;
      R.region[i] = reg;
    }
    // сглаживание регионов: убрать короткие вставки (< 300 м)
    const smoothReg = (r) => {
      let i = 0;
      const n = r.N - (r.loop ? 1 : 0);
      for (let guard = 0; guard < 400; guard++) {
        let changed = false;
        i = 0;
        while (i < n) {
          let j = i;
          while (j < n && r.region[j % n] === r.region[i % n]) j++;
          if ((j - i) * r.ds < 400 && j < n) {
            const fill = r.region[j % n];
            for (let k = i; k < j; k++) r.region[k % n] = fill;
            changed = true;
          }
          i = j;
        }
        if (!changed) break;
      }
      if (r.loop) r.region[r.N - 1] = r.region[0];
    };
    smoothReg(R);
    for (const r of this.routes) {
      if (r === R) continue;
      for (let i = 0; i < r.N; i++) {
        if (r.id === 'hamlet') { const dS = Math.min(i, r.N - 1 - i) * r.ds; r.region[i] = dS < 350 ? R.region[Math.floor(r.junctions[0].s / R.ds)] : REG.VILLAGE; }
        else if (r.type === 'mountain') r.region[i] = REG.ALPS;
        else if (r.type === 'coast') r.region[i] = REG.FJORD;
        else if (r.type === 'village') r.region[i] = REG.VILLAGE;
        else if (r.type === 'port') r.region[i] = REG.PORT;
      }
    }
    // полосы: автобан 2+2, в альпах на кольце 1+1; в остальных — по типу
    for (const r of this.routes) {
      for (let i = 0; i < r.N; i++) {
        if (r.type === 'autobahn') {
          let l = 2;
          if (r.region[i] === REG.ALPS) l = 1;
          if (r.region[i] === REG.VILLAGE || r.region[i] === REG.PORT) l = 1;
          r.lanes[i] = l;
        } else r.lanes[i] = r.lanesPerDir;
        r.halfWidth[i] = halfWidthOf(r.type, r.lanes[i]);
        if (r.loop && r.type === 'autobahn' && r.lanes[i] === 1) r.halfWidth[i] = 5.4; // горный участок: одна полоса + широкая обочина, где помещается фура
      }
      if (r.loop) { r.lanes[r.N - 1] = r.lanes[0]; r.halfWidth[r.N - 1] = r.halfWidth[0]; }
      // сгладить ширину (переходы между 2+2 и 1+1)
      r.hw = smoothArray(r.halfWidth, 40);
      // ширина полотна никогда не меньше ширины самих полос движения (без выворота кромок наизнанку)
      if (r.type === 'autobahn') for (let i = 0; i < r.N; i++) r.hw[i] = Math.max(r.hw[i], (r.lanes[i] === 2 ? 6.4 : 4.0));
      if (r.type === 'port') for (let i = 0; i < r.N; i++) r.hw[i] = Math.max(r.hw[i], 6.2);
    }
    // на примыканиях ширина обычной дороги плавно подгоняется под магистраль
    for (const r of this.routes) {
      if (!r.junctions) continue;
      const ends = r.junctions;
      for (let i = 0; i < r.N; i++) {
        const s = i * r.ds;
        for (let e = 0; e < 2; e++) {
          const dEnd = e === 0 ? s : r.length - s;
          if (dEnd < 160 && !ends[e].deadEnd) {
            const mainHw = this.main.hw[this.main.idx(ends[e].s)[0]];
            const k = smoothstep(160, 30, dEnd);
            r.hw[i] = lerp(r.hw[i], mainHw, k);
          }
        }
      }
    }
    // специальные зоны (площадки старта, происшествие, краш-тест, тоннели и т.д.)
    this.zones = [];
    this.placeZones();
  }

  placeZones() {
    const R = this.main;
    // найти s для характерных точек
    const sOf = (x, z) => R.nearest(x, z).s;
    // стартовая площадка (грузовой двор) на автобане, западный прямой участок, едем на север (z убывает => направление -s или +s?)
    const sWest = sOf(-900, 2200);
    const p = R.at(sWest);
    this.mainDirWest = p.tz < 0 ? 1 : -1; // на западном участке движение на север при tz<0 => +s
    this.zones.push({ type: 'start', route: R.id, s: sWest, name: 'Грузовой двор «Рейнтор»' });
    this.zones.push({ type: 'accident', route: R.id, s: sOf(-890, 900) + (this.mainDirWest > 0 ? 650 : -650), name: 'Авария на A7' });
    // авария не должна стоять на примыкании
    const js = this.routes.filter((q) => q !== R && q.attach0 != null).map((q) => q.attach0);
    const za = this.zones.find((q) => q.type === 'accident');
    for (let it = 0; it < 20; it++) { let bad = false; for (const s0 of js) { let d = Math.abs(((za.s - s0) % R.length + R.length) % R.length); d = Math.min(d, R.length - d); if (d < 260) bad = true; } if (!bad) break; za.s += 120 * this.mainDirWest; }
    // краш-тест: длинный прямой участок автобана
    let best = null;
    for (let s = 0; s < R.length; s += 20) {
      let maxc = 0;
      for (let k = -150; k <= 400; k += 10) maxc = Math.max(maxc, Math.abs(R.at(s + k).curv));
      const reg = R.region[Math.floor(s / R.ds)];
      if (reg !== REG.AUTOBAHN) continue;
      let nearJ = false;
      for (const s0 of js) { let d = ((s + 200 - s0) % R.length + R.length) % R.length; d = Math.min(d, R.length - d); if (d < 420) nearJ = true; }
      if (nearJ) continue;
      const pr = maxc + Math.abs(R.gradeAt(s + 100)) * 0.2;
      if (!best || pr < best.pr) best = { s, pr };
    }
    this.zones.push({ type: 'crash', route: R.id, s: best.s, name: 'Полигон (прямой участок автобана)' });
    // тоннели на кольце в альпах
    const alpsS = [];
    for (let s = 0; s < R.length; s += 5) if (R.region[Math.floor(s / R.ds)] === REG.ALPS) alpsS.push(s);
    const sA0 = alpsS[0], sA1 = alpsS[alpsS.length - 1];
    this.zones.push({ type: 'tunnel', route: R.id, s0: sA0 + (sA1 - sA0) * 0.22, s1: sA0 + (sA1 - sA0) * 0.22 + 520 });
    this.zones.push({ type: 'tunnel', route: R.id, s0: sA0 + (sA1 - sA0) * 0.55, s1: sA0 + (sA1 - sA0) * 0.55 + 380 });
    this.zones.push({ type: 'viaduct', route: R.id, s0: sA0 + (sA1 - sA0) * 0.78, s1: sA0 + (sA1 - sA0) * 0.78 + 320 });
    // локации для демо-меню
    const alps = this.alps, fj = this.fjord, vil = this.village, prt = this.port;
    this.locations = [
      { id: 'autobahn', name: 'Автобан A7', route: 'main', s: sOf(-900, 1800), dir: this.mainDirWest, region: REG.AUTOBAHN },
      { id: 'alps', name: 'Альпы, дорога B17', route: 'alps', s: 300, dir: 1, region: REG.ALPS },
      { id: 'fjord', name: 'Скандинавский фьорд', route: 'fjord', s: 500, dir: 1, region: REG.FJORD },
      { id: 'village', name: 'Европейская деревня', route: 'village', s: 500, dir: 1, region: REG.VILLAGE },
      { id: 'port', name: 'Грузовой порт', route: 'port', s: 60, dir: 1, region: REG.PORT },
      { id: 'tunnel', name: 'Альпийский тоннель', route: 'main', s: this.zones.find((z) => z.type === 'tunnel').s0 - 120, dir: 1, region: REG.ALPS },
      { id: 'accident', name: 'Авария на трассе', route: 'main', s: this.zones.find((z) => z.type === 'accident').s - 260 * this.mainDirWest, dir: this.mainDirWest, region: REG.AUTOBAHN },
      { id: 'crash', name: 'Краш-тест (старт разгона)', route: 'main', s: this.zones.find((z) => z.type === 'crash').s, dir: this.mainDirWest, region: REG.AUTOBAHN },
    ];
    this.sOf = sOf;
  }

  buildTunnelsViaducts() {
    for (const z of this.zones) {
      const r = this.routes.find((q) => q.id === z.route);
      if (z.type === 'tunnel') r.tunnels.push({ s0: z.s0, s1: z.s1 });
      if (z.type === 'viaduct') r.viaducts.push({ s0: z.s0, s1: z.s1 });
    }
    // тоннель на альпийской дороге B17
    const B = this.alps;
    let bestS = 1800;
    B.tunnels.push({ s0: bestS, s1: bestS + 340 });
    this.zones.push({ type: 'tunnel', route: 'alps', s0: bestS, s1: bestS + 340 });
    // виадук на фьорде
    const F = this.fjord;
    let b2 = 1500, bc = 1e9;
    for (let s = 300; s < 1500; s += 10) {
      const p = F.at(s);
      const c = Math.abs(p.curv);
      if (c < bc) { bc = c; b2 = s; }
    }
    F.viaducts.push({ s0: b2 - 110, s1: b2 + 110 });
    this.zones.push({ type: 'viaduct', route: 'fjord', s0: b2 - 110, s1: b2 + 110 });
  }

  routeById(id) { return this.routes.find((r) => r.id === id); }

  regionAt(route, s) {
    const [i] = route.idx(s);
    return route.region[i];
  }

  // длина всех дорог, по которым можно проехать (сумма без двойного счёта общих участков)
  drivableKm() {
    let m = 0;
    for (const r of this.routes) {
      if (r.loop) m += r.length;
      else m += Math.max(0, r.length - 12);
    }
    return m / 1000;
  }

  // точка перегона между двумя примыканиями к магистрали (самая длинная дуга, не занятая ответвлениями)
  findFreeArcJunction() {
    const R = this.main;
    const js = this.routes.filter((r) => !r.loop && r !== R && r.junctions && r.junctions[0]).map((r) => r.junctions[0].s).sort((a, b) => a - b);
    if (!js.length) return { x: 0, z: 0, y: 0, s: 0 };
    let best = { len: -1, s: 0 };
    for (let k = 0; k < js.length; k++) {
      const a = js[k], b = k + 1 < js.length ? js[k + 1] : js[0] + R.length;
      const len = b - a;
      if (len > best.len) best = { len, s: ((a + len / 2) % R.length + R.length) % R.length };
    }
    const p = R.at(best.s);
    return { x: p.x, z: p.z, y: p.y, s: best.s };
  }

  isInTunnel(route, s, margin = 0) {
    for (const t of route.tunnels) if (s > t.s0 - margin && s < t.s1 + margin) return t;
    return null;
  }
}

function halfWidthOf(type, lanes) {
  // половина ширины от осевой до края асфальта (без обочины)
  if (type === 'autobahn') return lanes === 2 ? 7.6 : 4.6; // с разделителем 1.2 м уже учтён в 7.6
  if (type === 'port') return 7.0;
  if (type === 'village') return 3.6;
  if (type === 'mountain') return 4.1;
  return 3.7;
}

// ---- география для рельефа: береговая линия фьорда и гавань порта
function fjordShoreZ(x) {
  // южная вода фьорда: к западу мелководье заканчивается
  const edge = smoothstep(400, 1100, x);
  return 1560 + 150 * (1 - edge) + 130 * (vnoise(x / 420, 3.1, 11) - 0.5) + 70 * (vnoise(x / 150, 7.7, 12) - 0.5);
}
function portShoreX(z) {
  // вода порта: к востоку от линии причала; гавань — прямоугольник в пределах z 1100..2300
  const base = 3990 + 110 * (vnoise(z / 380, 1.7, 13) - 0.5);
  const k = smoothstep(1330, 1180, z) + smoothstep(1860, 2010, z); // 1 вне гавани, 0 в гавани
  return lerp(3560, base, clamp(k, 0, 1));
}

Object.assign(EH, { halfWidthOf, fjordShoreZ, portShoreX, Route, WorldMap, REG, REGION_NAMES });
})();

// ===== terrain.js =====
(function(){
// Рельеф: аналитическая функция высоты + сетка, «пришитая» к дорогам (полотно коридоров).
const THREE = EH.THREE;
const { clamp, lerp, smoothstep, vnoise, fbm, ridged, hash2 } = EH;
const { REG, fjordShoreZ, portShoreX } = EH;
const WATER_Y = 0.0;
const CELL = 200;
const WORLD = { x0: -4200, x1: 6400, z0: -4900, z1: 4700, cell: CELL };

function isViaduct(r, s, margin = 0) {
  for (const v of r.viaducts) if (s > v.s0 - margin && s < v.s1 + margin) return v;
  return null;
}
function inRange(s, a, b, margin) { return s > a - margin && s < b + margin; }

class HeightField {
  constructor(map) {
    this.map = map;
    this.nx = Math.ceil((WORLD.x1 - WORLD.x0) / CELL) + 1;
    this.nz = Math.ceil((WORLD.z1 - WORLD.z0) / CELL) + 1;
    this.grid = new Float32Array(this.nx * this.nz);
    this.roadDist = new Float32Array(this.nx * this.nz);
    this.buildRouteIndex();
    this.build();
  }

  // аналитическая (нетронутая дорогами) высота
  raw(x, z) {
    let h = 5.2 + (fbm(x / 700, z / 700, 3, 5) - 0.5) * 3.0;
    // ---- Альпы: северо-запад и север
    let alpMask = smoothstep(500, -700, z) * smoothstep(3600, 1800, x);
    const bx = clamp(x, -640, 1720), bz = clamp(z, -2880, 420);
    const dB = Math.hypot(x - bx, z - bz);
    alpMask *= lerp(0.45, 1.0, smoothstep(120, 900, dB));
    if (alpMask > 0.001) {
      const n1 = ridged(x / 1250 + 3.3, z / 1250 + 1.7, 4, 21);
      const n2 = fbm(x / 330, z / 330, 3, 22);
      const ridge = 1 - Math.abs(n1 * 2 - 1);
      let mount = Math.pow(clamp(ridge * 0.75 + n2 * 0.45, 0, 1), 2.3) * 560 + Math.pow(n1, 1.6) * 190;
      const r2 = ridged(x / 520 + 9.1, z / 520 + 4.4, 3, 23);
      mount += Math.pow(r2, 2.0) * 120;
      h += alpMask * (mount + 8);
    }
    // ---- Фьорд: юго-восток, спуск к воде
    if (x > 300) {
      const shore = fjordShoreZ(x);
      const d = shore - z; // >0 — суша севернее берега
      const fjX = smoothstep(600, 1500, x) * smoothstep(-900, -200, z - 200) ;
      const fjordRegion = smoothstep(500, 1200, x) * smoothstep(-900, 100, z - 300);
      const bank = smoothstep(-40, 120, d);
      let land = 6.5 + (fbm(x / 260, z / 260, 3, 31) - 0.5) * 2.2;
      const cliff = smoothstep(0, 420, d) * (60 + 120 * fbm(x / 500, z / 500, 3, 32));
      const cliffMask = smoothstep(2600, 1300, x) * smoothstep(-400, 200, z - 600);
      land += cliff * cliffMask;
      const bed = -7 - 9 * fbm(x / 300, z / 300, 2, 33);
      const w = lerp(bed, land, bank);
      h = lerp(h, w, fjordRegion);
      if (d > -40 && d < 120) h = lerp(h, 0.6 + d * 0.04, fjordRegion * smoothstep(120, 20, Math.abs(d - 20)) * 0.5);
    }
    // ---- Порт: гавань на востоке
    if (z > 300 && x > 1900) {
      const ps = portShoreX(z);
      const dz = Math.abs(z - 1650);
      const portMask = smoothstep(1400, 1000, dz) * smoothstep(1900, 2300, x);
      const d = ps - x;
      const land = 3.4 + (fbm(x / 200, z / 200, 2, 41) - 0.5) * 0.3;
      const bed = -9;
      const w = d > 0 ? land : bed;
      h = lerp(h, w, portMask * smoothstep(400, 80, Math.abs(d)));
      if (d > -2 && d < 60) h = lerp(h, 3.4, portMask);
    }
    // ---- Дальние горы на севере
    const far = smoothstep(-3500, -4400, z) * (140 + 200 * ridged(x / 900, z / 900, 3, 51));
    h += far;
    return h;
  }

  buildRouteIndex() {
    // грубые списки точек маршрутов в ячейках сетки для быстрого поиска ближайшей дороги
    this.cellPts = new Map();
    for (const r of this.map.routes) {
      for (let i = 0; i < r.N; i += 3) {
        const k = Math.floor(r.x[i] / CELL) + ',' + Math.floor(r.z[i] / CELL);
        let a = this.cellPts.get(k);
        if (!a) { a = []; this.cellPts.set(k, a); }
        a.push(r, i);
      }
    }
  }

  roadInfo(x, z, out) {
    let best = 1e18, by = 0, br = null, bs = 0, bi = 0;
    out = out || {};
    const hint = out.hint;
    if (hint) {
      const r = hint.route;
      const i0 = Math.max(0, hint.i - 90), i1 = Math.min(r.N - 1, hint.i + 90);
      for (let i = i0; i <= i1; i += 2) {
        const dx = x - r.x[i], dz = z - r.z[i];
        const d2 = dx * dx + dz * dz;
        if (d2 < best) { best = d2; bi = i; }
      }
      if (best < 400 * 400) { by = r.y[bi]; br = r; bs = bi * r.ds; out.dist = Math.sqrt(best); out.y = by; out.route = br; out.s = bs; out.i = bi; return out; }
    }
    const gx = Math.floor(x / CELL), gz = Math.floor(z / CELL);
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
      const a = this.cellPts.get((gx + dx) + ',' + (gz + dz));
      if (!a) continue;
      for (let k = 0; k < a.length; k += 2) {
        const r = a[k], i = a[k + 1];
        const ddx = x - r.x[i], ddz = z - r.z[i];
        const d2 = ddx * ddx + ddz * ddz;
        if (d2 < best) { best = d2; br = r; bi = i; }
      }
    }
    if (br) {
      // уточнить по соседним индексам
      let li = bi;
      for (let i = Math.max(0, bi - 3); i <= Math.min(br.N - 1, bi + 3); i++) {
        const ddx = x - br.x[i], ddz = z - br.z[i];
        const d2 = ddx * ddx + ddz * ddz;
        if (d2 < best) { best = d2; li = i; }
      }
      bi = li; by = br.y[bi]; bs = bi * br.ds;
    }
    out.dist = br ? Math.sqrt(best) : 1e9; out.y = by; out.route = br; out.s = bs; out.i = bi;
    return out;
  }

  // точная проекция на дорогу (для полосы, обочины, столкновений): out {route, s, i, dist, y, px, pz, rx, rz, hw}
  roadInfoExact(x, z, out) {
    out = out || {};
    const ri = this.roadInfo(x, z, out);
    const r = ri.route;
    if (!r) return ri;
    const n = r.nearest(x, z);
    const p = r.at(n.s);
    ri.route = r; ri.s = n.s; ri.i = p.i; ri.dist = n.dist; ri.y = p.y; ri.px = p.x; ri.pz = p.z; ri.rx = p.rx; ri.rz = p.rz;
    return ri;
  }

  levelShelf(r, reg, s) {
    if (r.type === 'port') return 60;
    if (r.type === 'village') return 34;
    if (reg === REG.AUTOBAHN) return 26;
    if (reg === REG.PORT) return 50;
    if (reg === REG.VILLAGE) return 30;
    if (reg === REG.FJORD) return 9;
    return 4;
  }
  riseLength(r, reg, s) {
    if (r.type === 'port') return 40;
    if (r.type === 'village') return 50;
    if (reg === REG.AUTOBAHN) return 120;
    if (reg === REG.PORT) return 60;
    if (reg === REG.VILLAGE) return 50;
    if (reg === REG.FJORD) return 50;
    return 95;
  }

  build() {
    const { nx, nz } = this;
    const ri = {};
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) this.grid[j * nx + i] = this.raw(WORLD.x0 + i * CELL, WORLD.z0 + j * CELL);
    for (let j = 0; j < nz; j++) {
      for (let i = 0; i < nx; i++) {
        const x = WORLD.x0 + i * CELL, z = WORLD.z0 + j * CELL;
        const k = j * nx + i;
        this.roadInfo(x, z, ri);
        this.roadDist[k] = ri.dist;
        const r = ri.route;
        if (!r) continue;
        if (this.map.isInTunnel(r, ri.s, 60) || isViaduct(r, ri.s)) continue;
        const reg = r.region[ri.i];
        const hw = r.hw ? r.hw[ri.i] : 4;
        const level = this.levelShelf(r, reg, ri.s);
        const rise = this.riseLength(r, reg, ri.s);
        const shelf = hw + level;
        if (ri.dist < shelf + rise) {
          const t = smoothstep(shelf, shelf + rise, ri.dist);
          this.grid[k] = lerp(ri.y - 0.22, this.grid[k], t);
        }
      }
    }
    const g = this.grid;
    const g2 = g.slice();
    for (let j = 1; j < nz - 1; j++) for (let i = 1; i < nx - 1; i++) {
      const k = j * nx + i;
      if (this.roadDist[k] < 60) continue;
      g2[k] = (g[k] * 4 + g[k - 1] + g[k + 1] + g[k - nx] + g[k + nx]) / 8;
    }
    this.grid = g2;
  }

  sample(x, z) {
    const fx = (x - WORLD.x0) / CELL, fz = (z - WORLD.z0) / CELL;
    let i = Math.floor(fx), j = Math.floor(fz);
    if (i < 0) i = 0; if (j < 0) j = 0; if (i > this.nx - 2) i = this.nx - 2; if (j > this.nz - 2) j = this.nz - 2;
    const u = clamp(fx - i, 0, 1), v = clamp(fz - j, 0, 1);
    const g = this.grid, k = j * this.nx + i;
    return (g[k] * (1 - u) + g[k + 1] * u) * (1 - v) + (g[k + this.nx] * (1 - u) + g[k + this.nx + 1] * u) * v;
  }

  // точная высота земли с учётом дорожного коридора (ri — кэш для избежания выделений памяти)
  groundHeight(x, z, ri, detail = true) {
    ri = this.roadInfo(x, z, ri);
    let h = this.sample(x, z);
    const r = ri.route;
    if (r) {
      const tun = this.map.isInTunnel(r, ri.s, 0);
      const approach = this.map.isInTunnel(r, ri.s, 140);
      const via = isViaduct(r, ri.s);
      if (approach) {
        if (tun) {
          const w = smoothstep(0, 80, ri.dist);
          h = lerp(Math.max(h, ri.y + 7.5), h, w);
        } else {
          const reg = r.region[ri.i];
          const hw = r.hw ? r.hw[ri.i] : 4;
          const shelf = hw + this.levelShelf(r, reg, ri.s);
          const rise = this.riseLength(r, reg, ri.s);
          if (ri.dist < shelf + rise) {
            const t = smoothstep(shelf, shelf + rise, ri.dist);
            h = Math.min(h, lerp(ri.y - 0.22, h, t));
          }
        }
      } else if (!via) {
        const reg = r.region[ri.i];
        const hw = r.hw ? r.hw[ri.i] : 4;
        const level = this.levelShelf(r, reg, ri.s);
        const rise = this.riseLength(r, reg, ri.s);
        const shelf = hw + level;
        if (ri.dist < shelf + rise) {
          const t = smoothstep(shelf, shelf + rise, ri.dist);
          h = lerp(ri.y - 0.22, h, t);
          if (detail) {
            const shoulder = hw + 3.2;
            const k = smoothstep(shoulder - 0.5, shoulder + 2.0, ri.dist);
            if (k > 0) h += (fbm(x / 9, z / 9, 2, 61) - 0.5) * 0.22 * k * (reg === REG.ALPS ? 1.6 : 1);
          }
        }
      }
    }
    return h;
  }

  normal(x, z, e = 3) {
    const hx = this.groundHeight(x + e, z) - this.groundHeight(x - e, z);
    const hz = this.groundHeight(x, z + e) - this.groundHeight(x, z - e);
    const nx = -hx, ny = 2 * e, nz = -hz;
    const l = Math.hypot(nx, ny, nz);
    return [nx / l, ny / l, nz / l];
  }

  regionAt(x, z, ri) {
    ri = ri || this.roadInfo(x, z);
    if (ri.route && ri.dist < 700) return ri.route.region[ri.i];
    if (z < -900 && x < 2600) return REG.ALPS;
    if (x > 300 && z > fjordShoreZ(x) - 900) return REG.FJORD;
    if (x > 2000 && z > 800) return REG.FJORD;
    return REG.AUTOBAHN;
  }
}

Object.assign(EH, { isViaduct, HeightField, WATER_Y, WORLD });
})();

// ===== weather.js =====
(function(){
// Погода и время суток: небо, солнце/луна, облака, туман, дождь, снег, гроза, влажность дороги.
const THREE = EH.THREE;
const { clamp, lerp, smoothstep, damp, mulberry32 } = EH;
const WEATHER_PRESETS = [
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
const TIMES_OF_DAY = [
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

class WeatherSystem {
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

Object.assign(EH, { WeatherSystem, WEATHER_PRESETS, TIMES_OF_DAY });
})();

// ===== materials.js =====
(function(){
// Шейдерные правки материалов: влажный асфальт с лужами и отражениями, снег, колыхание растительности, износ краски.
const THREE = EH.THREE;
// Общие униформы, разделяемые всеми материалами (обновляются один раз за кадр).
const G = {
  uWetness: { value: 0 },      // 0..1 влажность покрытия
  uPuddle: { value: 0 },       // 0..1 заполнение луж
  uSnow: { value: 0 },         // 0..1 снежный покров
  uTime: { value: 0 },
  uWind: { value: 0.3 },
  uRainRipple: { value: 0 },   // рябь от дождя на лужах
  uNight: { value: 0 },
  uSkyRefl: { value: new THREE.Color(0.5, 0.6, 0.8) }, // цвет неба для отражений в лужах
  uTruckPos: { value: new THREE.Vector3(0, -1000, 0) }, // для брызг/колей
  uLampOn: { value: 0 },
};

const COMMON_FRAG_PARS = /* glsl */`
uniform float uWetness; uniform float uPuddle; uniform float uSnow; uniform float uTime; uniform float uRainRipple; uniform float uNight; uniform vec3 uSkyRefl;
float whash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
float wnoise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(whash(i),whash(i+vec2(1,0)),f.x), mix(whash(i+vec2(0,1)), whash(i+vec2(1,1)),f.x), f.y); }
`;

const ROAD_VERT_PARS = /* glsl */`
varying vec3 vWPos; varying vec2 vRoadUV;
`;
const ROAD_VERT_MAIN = /* glsl */`
  vec4 wposR = vec4( transformed, 1.0 );
  #ifdef USE_INSTANCING
    wposR = instanceMatrix * wposR;
  #endif
  wposR = modelMatrix * wposR;
  vWPos = wposR.xyz;
  vRoadUV = uv;
`;

// ---------------- асфальт с лужами
function patchRoad(material) {
  material.userData.road = true;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uWetness = G.uWetness; shader.uniforms.uPuddle = G.uPuddle; shader.uniforms.uSnow = G.uSnow; shader.uniforms.uTime = G.uTime;
    shader.uniforms.uRainRipple = G.uRainRipple; shader.uniforms.uNight = G.uNight; shader.uniforms.uSkyRefl = G.uSkyRefl;
    shader.uniforms.uTruckPos = G.uTruckPos;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n' + ROAD_VERT_PARS + '\nattribute float aTrack; varying float vTrack;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + ROAD_VERT_MAIN + '\n vTrack = aTrack;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + COMMON_FRAG_PARS + '\nuniform vec3 uTruckPos; varying vec3 vWPos; varying vec2 vRoadUV; varying float vTrack;\nfloat gPuddle = 0.0; float gWet = 0.0; float gSnowR = 0.0;')
      .replace('#include <map_fragment>', /* glsl */`#include <map_fragment>
        {
          vec2 wp = vWPos.xz;
          // маска луж: крупные низкочастотные пятна + накопление в колее
          float pm = wnoise(wp * 0.11) * 0.55 + wnoise(wp * 0.31 + 7.0) * 0.3 + wnoise(wp * 0.9 + 3.0) * 0.15;
          pm += vTrack * 0.22;
          gPuddle = smoothstep(0.78 - uPuddle * 0.5, 0.86 - uPuddle * 0.5, pm) * step(0.02, uPuddle);
          gWet = clamp(uWetness * (0.75 + 0.25 * wnoise(wp * 0.4)), 0.0, 1.0);
          // влажный асфальт темнее и насыщеннее, лужа — почти чёрная
          diffuseColor.rgb *= mix(1.0, 0.50, gWet);
          diffuseColor.rgb *= mix(1.0, 0.38, gPuddle);
          // колея: потёртый блестящий асфальт на траектории колёс
          diffuseColor.rgb *= mix(1.0, 0.86, vTrack * 0.55);
          // снег на дороге: по краям и островками на полотне
          float sn = wnoise(wp * 0.35) * 0.6 + wnoise(wp * 1.3 + 5.0) * 0.4;
          float edge = abs(vRoadUV.x);
          float cov = uSnow * smoothstep(0.42, 0.7, sn + edge * 0.55 + vTrack * -0.25 + uSnow * 0.35);
          gSnowR = clamp(cov, 0.0, 1.0);
          vec3 snowCol = vec3(0.86, 0.89, 0.95) * (0.9 + 0.1 * sn);
          diffuseColor.rgb = mix(diffuseColor.rgb, snowCol, gSnowR * 0.93);
        }`)
      .replace('#include <roughnessmap_fragment>', /* glsl */`#include <roughnessmap_fragment>
        {
          float r0 = roughnessFactor;
          r0 = mix(r0, r0 * 0.42, gWet);                 // мокрый асфальт более гладкий
          r0 = mix(r0, 0.045, gPuddle);                  // лужа — зеркало
          r0 = mix(r0, r0 * 0.7, vTrack * 0.3);
          r0 = mix(r0, 0.55, gSnowR);
          roughnessFactor = r0;
        }`)
      .replace('#include <normal_fragment_maps>', /* glsl */`#include <normal_fragment_maps>
        {
          // лужа: почти плоская поверхность с рябью от дождя
          if (gPuddle > 0.01) {
            vec2 wp = vWPos.xz;
            vec2 rp = vec2(0.0);
            if (uRainRipple > 0.01) {
              vec2 cell = floor(wp * 2.2);
              for (int k = 0; k < 2; k++) {
                vec2 c2 = cell + vec2(float(k) * 0.5, float(k) * 0.37);
                vec2 f2 = fract(wp * 2.2) - vec2(whash(c2), whash(c2 + 3.7)) * 0.6 - 0.2;
                float ph = fract(uTime * 1.7 + whash(c2 + 9.1));
                float rr = length(f2);
                float w = sin((rr - ph * 0.5) * 70.0) * smoothstep(0.5, 0.0, rr) * (1.0 - ph) * uRainRipple;
                rp += normalize(f2 + 1e-4) * w;
              }
            }
            vec3 pn = normalize( (viewMatrix * vec4(normalize(vec3(rp.x * 0.25, 1.0, rp.y * 0.25)), 0.0)).xyz );
            normal = normalize(mix(normal, pn, gPuddle * 0.97));
          }
          if (gSnowR > 0.01) { normal = normalize(mix(normal, nonPerturbedNormal, gSnowR * 0.6)); }
        }`)
      .replace('#include <emissivemap_fragment>', /* glsl */`#include <emissivemap_fragment>
        {
          // дешёвое отражение неба и огней в лужах (дополняет карту окружения)
          if (gPuddle > 0.02) {
            vec3 V = normalize(cameraPosition - vWPos);
            float fres = pow(1.0 - clamp(V.y, 0.0, 1.0), 4.0);
            totalEmissiveRadiance += uSkyRefl * gPuddle * (0.12 + 0.88 * fres) * 0.55;
          }
        }`);
  };
  material.customProgramCacheKey = () => 'road_v1';
  return material;
}

// ---------------- грунт / трава / гравий с мокрым затемнением и снегом
function patchGround(material, opts = {}) {
  const snowAmt = opts.snow != null ? opts.snow : 1.0;
  const wetAmt = opts.wet != null ? opts.wet : 0.5;
  const key = 'ground_' + snowAmt + '_' + wetAmt + (opts.key || '');
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uWetness = G.uWetness; shader.uniforms.uSnow = G.uSnow; shader.uniforms.uTime = G.uTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n' + ROAD_VERT_PARS)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + ROAD_VERT_MAIN);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + COMMON_FRAG_PARS + '\nvarying vec3 vWPos; varying vec2 vRoadUV;')
      .replace('#include <map_fragment>', /* glsl */`#include <map_fragment>
        {
          vec2 wp = vWPos.xz;
          float gW = clamp(uWetness, 0.0, 1.0) * ${wetAmt.toFixed(3)};
          diffuseColor.rgb *= mix(1.0, 0.62, gW);
          float sn = wnoise(wp * 0.23) * 0.55 + wnoise(wp * 0.8 + 5.0) * 0.3 + wnoise(wp * 3.1) * 0.15;
          float cov = uSnow * ${snowAmt.toFixed(3)} * smoothstep(0.62 - uSnow * 0.6, 0.74 - uSnow * 0.6, sn + uSnow * 0.25);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.88, 0.91, 0.96) * (0.9 + 0.12 * sn), clamp(cov, 0.0, 1.0) * 0.96);
        }`);
  };
  material.customProgramCacheKey = () => key;
  return material;
}

// ---------------- растительность: колыхание на ветру
function patchWind(material, strength = 0.12, key = 'wind') {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = G.uTime; shader.uniforms.uWind = G.uWind;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime; uniform float uWind;')
      .replace('#include <begin_vertex>', /* glsl */`#include <begin_vertex>
        {
          vec4 wpos = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            wpos = instanceMatrix * wpos;
          #endif
          wpos = modelMatrix * wpos;
          float ph = wpos.x * 0.35 + wpos.z * 0.27;
          float sway = sin(uTime * 1.7 + ph) * 0.6 + sin(uTime * 3.1 + ph * 1.7) * 0.25 + sin(uTime * 7.3 + ph * 3.1) * 0.1 * uWind;
          float k = ${strength.toFixed(4)} * (0.3 + uWind * 1.6);
          transformed.x += sway * k;
          transformed.z += cos(uTime * 1.3 + ph) * k * 0.5;
        }`);
  };
  material.customProgramCacheKey = () => key + strength;
  return material;
}

// ---------------- окрашенный металл (кузов) с дорожной грязью снизу
function patchDirt(material, amount = 1.0) {
  material.userData.dirt = amount;
  material.userData.dirtU = { value: amount };
  material.customProgramCacheKey = () => 'dirt_v1';
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uDirt = material.userData.dirtU || (material.userData.dirtU = { value: amount });
    shader.uniforms.uWetness = G.uWetness;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLPos; varying vec3 vWPosD;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n vLPos = position; vWPosD = (modelMatrix * vec4(position, 1.0)).xyz;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uDirt; varying vec3 vLPos; varying vec3 vWPosD;\n' + COMMON_FRAG_PARS)
      .replace('#include <map_fragment>', /* glsl */`#include <map_fragment>
        {
          // грязь: больше внизу, пятнами, сильнее при дожде
          float hz = clamp(vLPos.y / 2.2, 0.0, 1.0);
          float n = wnoise(vWPosD.xz * 3.0 + vWPosD.y * 2.0) * 0.6 + wnoise(vWPosD.xz * 11.0 + vWPosD.y * 7.0) * 0.4;
          float d = uDirt * (1.0 + uWetness * 0.6) * (1.0 - smoothstep(0.05, 0.75, hz)) * smoothstep(0.25, 0.7, n + (1.0 - hz) * 0.45);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.24, 0.19, 0.13) * (0.7 + 0.6 * n), clamp(d, 0.0, 0.85));
        }`)
      .replace('#include <roughnessmap_fragment>', /* glsl */`#include <roughnessmap_fragment>
        {
          float hz2 = clamp(vLPos.y / 2.2, 0.0, 1.0);
          float n2 = wnoise(vWPosD.xz * 3.0 + vWPosD.y * 2.0) * 0.6 + wnoise(vWPosD.xz * 11.0 + vWPosD.y * 7.0) * 0.4;
          float d2 = uDirt * (1.0 + uWetness * 0.6) * (1.0 - smoothstep(0.05, 0.75, hz2)) * smoothstep(0.25, 0.7, n2 + (1.0 - hz2) * 0.45);
          roughnessFactor = mix(roughnessFactor, 0.95, clamp(d2, 0.0, 1.0));
          // мокрый кузов блестит сильнее
          roughnessFactor = mix(roughnessFactor, roughnessFactor * 0.45, uWetness * (1.0 - d2) * 0.8);
        }`);
  };
  return material;
}

function updateSharedUniforms(weather, dt) {
  G.uTime.value = weather.time;
  G.uWetness.value = weather.wetness;
  G.uPuddle.value = Math.max(0, (weather.wetness - 0.35) / 0.65);
  G.uSnow.value = weather.snowCover;
  G.uWind.value = weather.current.wind;
  G.uRainRipple.value = weather.current.rain;
  G.uNight.value = weather.nightFactor || 0;
  if (weather.fogColorNow) G.uSkyRefl.value.copy(weather.fogColorNow).lerp(weather.skyLightColor || weather.fogColorNow, 0.4);
  G.uLampOn.value = weather.lampOn;
}

Object.assign(EH, { patchRoad, patchGround, patchWind, patchDirt, updateSharedUniforms, G });
})();

// ===== geo.js =====
(function(){
// Мелкие строительные блоки для процедурных моделей (объединение геометрий, скруглённые коробки, профили).
const THREE = EH.THREE;
const _v = new THREE.Vector3(), _n = new THREE.Vector3(), _m3 = new THREE.Matrix3(), _nm = new THREE.Matrix3();
const _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3(), _p = new THREE.Vector3();

class GeoBuilder {
  constructor() {
    this.pos = []; this.nor = []; this.uv = []; this.idx = []; this.col = [];
    this.hasCol = false;
    this.count = 0;
  }

  // добавить геометрию с матрицей (или позиция/поворот/масштаб)
  add(geo, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1, color = null, uvScale = null) {
    let mat;
    if (x instanceof THREE.Matrix4) mat = x;
    else {
      _e.set(rx, ry, rz, 'YXZ'); _q.setFromEuler(_e);
      mat = new THREE.Matrix4().compose(_p.set(x, y, z), _q, _s.set(sx, sy, sz));
    }
    this.addMatrix(geo, mat, color, uvScale);
    return this;
  }

  addMatrix(geo, mat, color = null, uvScale = null) {
    const g = geo.index ? geo : geo;
    const pos = g.attributes.position, nor = g.attributes.normal, uv = g.attributes.uv;
    _nm.getNormalMatrix(mat);
    const base = this.count;
    const n = pos.count;
    const c = color ? (Array.isArray(color) ? color : [color.r, color.g, color.b]) : null;
    if (c) this.hasCol = true;
    for (let i = 0; i < n; i++) {
      _v.fromBufferAttribute(pos, i).applyMatrix4(mat);
      this.pos.push(_v.x, _v.y, _v.z);
      if (nor) { _n.fromBufferAttribute(nor, i).applyMatrix3(_nm).normalize(); this.nor.push(_n.x, _n.y, _n.z); } else this.nor.push(0, 1, 0);
      if (uv) this.uv.push(uv.getX(i) * (uvScale ? uvScale[0] : 1), uv.getY(i) * (uvScale ? uvScale[1] : 1)); else this.uv.push(0, 0);
      if (c) this.col.push(c[0], c[1], c[2]); else this.col.push(1, 1, 1);
    }
    if (g.index) {
      const ix = g.index.array;
      for (let i = 0; i < ix.length; i++) this.idx.push(base + ix[i]);
    } else {
      for (let i = 0; i < n; i++) this.idx.push(base + i);
    }
    this.count += n;
    return this;
  }

  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    if (this.hasCol) g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.count > 65535 ? new THREE.Uint32BufferAttribute(this.idx, 1) : new THREE.Uint16BufferAttribute(this.idx, 1));
    g.computeBoundingSphere(); g.computeBoundingBox();
    return g;
  }
}

// скруглённая коробка с гладкими нормалями
function roundedBox(w, h, d, r = 0.05, seg = 3) {
  r = Math.min(r, w / 2 - 1e-4, h / 2 - 1e-4, d / 2 - 1e-4);
  const geo = new THREE.BoxGeometry(w, h, d, seg * 2 + 1, seg * 2 + 1, seg * 2 + 1);
  const pos = geo.attributes.position, nor = geo.attributes.normal;
  const hw = w / 2 - r, hh = h / 2 - r, hd = d / 2 - r;
  // сгущаем сетку к краям
  const map = (v, half, inner) => {
    const t = v / half; // -1..1
    const a = Math.abs(t);
    const s = a < 1 / (seg * 2 + 1) * 1.0001 ? 0 : (a - 1 / (seg * 2 + 1)) / (1 - 1 / (seg * 2 + 1));
    return Math.sign(t) * (inner + r * Math.max(0, s));
  };
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const vx = map(x, w / 2, hw), vy = map(y, h / 2, hh), vz = map(z, d / 2, hd);
    const cx = Math.max(-hw, Math.min(hw, vx)), cy = Math.max(-hh, Math.min(hh, vy)), cz = Math.max(-hd, Math.min(hd, vz));
    let dx = vx - cx, dy = vy - cy, dz = vz - cz;
    const l = Math.hypot(dx, dy, dz) || 1;
    dx /= l; dy /= l; dz /= l;
    pos.setXYZ(i, cx + dx * r, cy + dy * r, cz + dz * r);
    nor.setXYZ(i, dx, dy, dz);
  }
  geo.computeBoundingSphere();
  return geo;
}

// выпуклая коробка (пухлая панель): середина граней выгибается наружу
function pillowBox(w, h, d, r = 0.1, bulge = 0.05, seg = 6) {
  const g = new THREE.BoxGeometry(w, h, d, seg, seg, seg);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const nx = x / (w / 2), ny = y / (h / 2), nz = z / (d / 2);
    const k = 1 - Math.max(Math.abs(nx) * (Math.abs(ny) < 0.99 ? 0 : 1), 0);
    const bx = bulge * (1 - ny * ny) * (1 - nz * nz);
    const by = bulge * (1 - nx * nx) * (1 - nz * nz);
    const bz = bulge * (1 - nx * nx) * (1 - ny * ny);
    x += Math.sign(nx) * bx * (Math.abs(nx) > 0.999 ? 1 : 0);
    y += Math.sign(ny) * by * (Math.abs(ny) > 0.999 ? 1 : 0);
    z += Math.sign(nz) * bz * (Math.abs(nz) > 0.999 ? 1 : 0);
    pos.setXYZ(i, x, y, z);
  }
  g.computeVertexNormals();
  return g;
}

// геометрия «профиль вдоль кривой» — трубы, шланги, дуги
function tubeAlong(points, radius, radial = 8, tubular = 24, closed = false) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => (p.isVector3 ? p : new THREE.Vector3(p[0], p[1], p[2]))), closed, 'centripetal');
  return new THREE.TubeGeometry(curve, tubular, radius, radial, closed);
}

// экструдированный контур (Shape в XY) на глубину d с фаской
function extrudeShape(points, d, bevel = 0.0, bevelSeg = 2, curveSeg = 6) {
  const shape = new THREE.Shape(points.map((p) => new THREE.Vector2(p[0], p[1])));
  const g = new THREE.ExtrudeGeometry(shape, { depth: d, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: bevelSeg, curveSegments: curveSeg });
  g.translate(0, 0, -d / 2);
  g.computeVertexNormals();
  return g;
}

// боковая стенка-профиль: задаётся контуром (x=вперёд, y=вверх) и шириной по z
function profileExtrude(profileXY, width, bevel = 0.04, bevelSeg = 3) {
  // profileXY — массив [x,y] (x вперёд по ходу, y вверх); экструдируем по Z
  const g = extrudeShape(profileXY, Math.max(0.01, width - bevel * 2), bevel, bevelSeg);
  return g;
}

// коробка с разными UV-размерами граней в метрах (для кирпича, бетона)
function boxUV(w, h, d, scale = 1, anchorY = 0) {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv;
  const pos = g.attributes.position;
  const nor = g.attributes.normal;
  for (let i = 0; i < uv.count; i++) {
    const nx = Math.abs(nor.getX(i)), ny = Math.abs(nor.getY(i));
    const x = pos.getX(i), y = pos.getY(i) + anchorY, z = pos.getZ(i);
    let u, v;
    if (ny > 0.5) { u = x; v = z; } else if (nx > 0.5) { u = z; v = y; } else { u = x; v = y; }
    uv.setXY(i, u * scale, v * scale);
  }
  return g;
}

const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const cyl = (r0, r1, h, seg = 12, open = false) => new THREE.CylinderGeometry(r0, r1, h, seg, 1, open);
const sphere = (r, ws = 12, hs = 8) => new THREE.SphereGeometry(r, ws, hs);
const plane = (w, h, sw = 1, sh = 1) => new THREE.PlaneGeometry(w, h, sw, sh);

// Плоское освещение-«окружение» для иерархии: назначить тени всем мешам
function enableShadows(obj, cast = true, receive = true) {
  obj.traverse((o) => { if (o.isMesh) { o.castShadow = cast; o.receiveShadow = receive; } });
  return obj;
}
function setLayer(obj, layer) { obj.traverse((o) => o.layers.set(layer)); return obj; }

Object.assign(EH, { roundedBox, pillowBox, tubeAlong, extrudeShape, profileExtrude, boxUV, enableShadows, setLayer, GeoBuilder, box, cyl, sphere, plane });
})();

// ===== terrainmesh.js =====
(function(){
// Меши рельефа: чанки с точным «пришиванием» к дорогам, вода, дальние горы.
const THREE = EH.THREE;
const { patchGround, G: GU } = EH;
const { clamp, lerp, smoothstep, fbm, ridged } = EH;
const { REG, fjordShoreZ, portShoreX } = EH;
const { WORLD, WATER_Y, isViaduct } = EH;
const STEP = 40;        // размер чанка, м
const INNER = 2.5;      // шаг сетки вблизи дорог, м
const INNER_R = 60;     // радиус подробной зоны от дороги, м
const VERT_RES = 48;    // вершин на сторону для «обычных» чанков

class TerrainBuilder {
  constructor(game, map, terrain, assets) {
    this.game = game; this.map = map; this.terrain = terrain; this.assets = assets;
    this.chunks = new Map();
    this.group = new THREE.Group();
    game.scene.add(this.group);
    this.buildMaterial();
    this.waterY = WATER_Y;
  }

  buildMaterial() {
    const A = this.assets, T = A.tex;
    const mat = new THREE.MeshStandardMaterial({ map: T.grass, normalMap: T.grassN, roughness: 1.0, metalness: 0.0, vertexColors: true });
    const regNoise = T.rock;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uGrass = { value: T.grass };
      shader.uniforms.uDirt = { value: T.dirt };
      shader.uniforms.uRock = { value: T.rock };
      shader.uniforms.uSnowT = { value: T.snow };
      shader.uniforms.uRockN = { value: T.rockN };
      shader.uniforms.uDirtN = { value: T.dirtN };
      shader.uniforms.uSnowN = { value: T.snowN };
      shader.uniforms.uWetness = GU.uWetness; shader.uniforms.uSnow = GU.uSnow; shader.uniforms.uTime = GU.uTime;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec4 aBlend; varying vec4 vBlend; varying vec3 vWPosT; varying vec3 vWN;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\n vBlend = aBlend; vec4 wpT = modelMatrix * vec4(transformed, 1.0); vWPosT = wpT.xyz; vWN = normalize(mat3(modelMatrix) * normal);');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', /* glsl */`#include <common>
          uniform sampler2D uGrass, uDirt, uRock, uSnowT, uRockN, uDirtN, uSnowN;
          uniform float uWetness, uSnow, uTime;
          varying vec4 vBlend; varying vec3 vWPosT; varying vec3 vWN;
          float thash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
          float tnoise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(thash(i),thash(i+vec2(1,0)),f.x), mix(thash(i+vec2(0,1)), thash(i+vec2(1,1)),f.x), f.y); }
          vec3 tN; float gSnowT = 0.0;`)
        .replace('#include <map_fragment>', /* glsl */`
          {
            vec2 wp = vWPosT.xz;
            float slope = 1.0 - normalize(vWN).y;
            float n1 = tnoise(wp * 0.045), n2 = tnoise(wp * 0.21 + 3.0), n3 = tnoise(wp * 1.1 + 9.0);
            // четыре текстуры в разных масштабах, чтобы не было заметного тайлинга
            vec3 grassA = texture2D(uGrass, wp / 5.5).rgb;
            vec3 grassB = texture2D(uGrass, wp / 23.0 + 0.37).rgb;
            vec3 grass = mix(grassA, grassB, 0.45) * (0.8 + 0.4 * n2);
            vec3 dirt = texture2D(uDirt, wp / 4.2).rgb * (0.8 + 0.4 * n3);
            vec3 rock = texture2D(uRock, vec2(wp.x + wp.y, vWPosT.y * 1.6) / 7.5).rgb * (0.75 + 0.5 * n2);
            vec3 rockTop = texture2D(uRock, wp / 8.5).rgb;
            rock = mix(rockTop, rock, smoothstep(0.25, 0.6, slope) * 0.8);
            vec3 snowT = texture2D(uSnowT, wp / 6.0).rgb;
            float wDirt = clamp(vBlend.x + (n2 - 0.5) * 0.35, 0.0, 1.0);
            float wRock = clamp(vBlend.y + smoothstep(0.28, 0.5, slope + (n1 - 0.5) * 0.2) , 0.0, 1.0);
            float wField = vBlend.z;      // пашня / поле
            float wSand = vBlend.w;       // берег
            // поле: борозды
            float furrow = 0.85 + 0.25 * sin((wp.x * 0.8 + wp.y * 0.6) * 6.5 + n1 * 3.0);
            vec3 fieldCol = vec3(0.42, 0.33, 0.22) * furrow * (0.8 + 0.3 * n2);
            if (vBlend.z > 1.2) fieldCol = vec3(0.62, 0.52, 0.28) * furrow;  // спелое поле
            if (vBlend.z > 1.7) fieldCol = vec3(0.30, 0.40, 0.16) * furrow;  // озимые
            vec3 col = mix(grass, dirt, wDirt);
            col = mix(col, fieldCol, clamp(wField, 0.0, 1.0) * (1.0 - wDirt));
            col = mix(col, vec3(0.62, 0.56, 0.44) * (0.85 + 0.3 * n3), wSand);
            col = mix(col, rock, wRock);
            col *= vColor.rgb;
            // снег: высоко в горах и/или по погоде, но не на крутых скалах
            float alt = vWPosT.y;
            float altSnow = smoothstep(170.0, 260.0, alt + (n1 - 0.5) * 120.0 + (n2 - 0.5) * 30.0);
            float wS = max(altSnow, uSnow * smoothstep(0.18, 0.36, n2 * 0.5 + n3 * 0.2 + uSnow * 0.65) * (1.0 - wSand));
            wS *= (1.0 - smoothstep(0.55, 0.8, slope + (n3 - 0.5) * 0.2) * (1.0 - altSnow * 0.55));
            gSnowT = clamp(wS, 0.0, 1.0);
            col = mix(col, snowT, gSnowT);
            diffuseColor.rgb *= col * 1.08;
            // мокрый грунт темнеет
            diffuseColor.rgb *= mix(1.0, 0.66, uWetness * 0.8 * (1.0 - gSnowT));
            tN = mix(vec3(0.0, 0.0, 1.0), texture2D(uRockN, wp / 7.5).xyz * 2.0 - 1.0, wRock);
          }`)
        .replace('#include <normal_fragment_maps>', /* glsl */`#include <normal_fragment_maps>
          {
            vec3 dn = texture2D(uDirtN, vWPosT.xz / 4.2).xyz * 2.0 - 1.0;
            vec3 rn = texture2D(uRockN, vec2(vWPosT.x + vWPosT.z, vWPosT.y * 1.6) / 7.5).xyz * 2.0 - 1.0;
            float wr = clamp(vBlend.y + smoothstep(0.28, 0.5, 1.0 - normalize(vWN).y), 0.0, 1.0);
            vec3 nt = normalize(mix(normal, normalize(normal + (viewMatrix * vec4(mix(dn.x, rn.x, wr), 0.0, mix(dn.y, rn.y, wr), 0.0)).xyz * 0.45), 1.0 - gSnowT * 0.7));
            normal = nt;
          }`);
    };
    mat.customProgramCacheKey = () => 'terrain_v1';
    this.material = mat;
  }

  // ------------------------------------------------------------------ чанки
  ensureAround(x, z, radius, budgetMs = 6) {
    const cx0 = Math.floor((x - radius) / STEP), cx1 = Math.floor((x + radius) / STEP);
    const cz0 = Math.floor((z - radius) / STEP), cz1 = Math.floor((z + radius) / STEP);
    const t0 = performance.now();
    const centerI = Math.floor(x / STEP), centerJ = Math.floor(z / STEP);
    // строим от центра к краям
    const todo = [];
    for (let j = cz0; j <= cz1; j++) for (let i = cx0; i <= cx1; i++) {
      const k = i + ',' + j;
      if (this.chunks.has(k)) continue;
      const d = Math.hypot(i - centerI, j - centerJ) * STEP;
      if (d > radius) continue;
      todo.push([d, i, j]);
    }
    todo.sort((a, b) => a[0] - b[0]);
    for (const [, i, j] of todo) {
      this.buildChunk(i, j);
      if (performance.now() - t0 > budgetMs) break;
    }
    // выгрузить далёкие
    if (this.chunks.size > 620) {
      for (const [k, c] of this.chunks) {
        const d = Math.hypot(c.x - x, c.z - z);
        if (d > radius + 140) { this.group.remove(c.mesh); c.mesh.geometry.dispose(); this.chunks.delete(k); }
      }
    }
    return todo.length;
  }

  buildChunk(i, j) {
    const x0 = i * STEP, z0 = j * STEP;
    const T = this.terrain;
    const ri = {};
    // ближайшая дорога к центру чанка
    T.roadInfo(x0 + STEP / 2, z0 + STEP / 2, ri);
    const roadNear = ri.dist < 150;
    let pos, blend, idx;
    const far = ri.dist > 260;
    const res = roadNear ? 0 : far ? 10 : 22;
    let n;
    if (roadNear) {
      // подробная сетка: вершины на регулярной сетке (INNER) вблизи дороги, крупнее вдали
      const m = STEP / INNER; // 16
      const half = m;
      // уровни: -half..half в «внутренней» области (вокруг дороги) и ещё наружу с шагом 5
      n = 0;
      const xs = [], zs = [];
      // координаты: от x0 до x0+STEP; находим область чанка вблизи дороги
      const N1 = m + 1;
      const gridN = N1;
      pos = new Float32Array(gridN * gridN * 3); blend = new Float32Array(gridN * gridN * 4);
      let p = 0, b = 0;
      for (let jj = 0; jj < gridN; jj++) for (let ii = 0; ii < gridN; ii++) {
        const x = x0 + ii * INNER, z = z0 + jj * INNER;
        const h = T.groundHeight(x, z, ri, true);
        pos[p++] = x; pos[p++] = h; pos[p++] = z;
        this.blendAt(x, z, h, ri, blend, b); b += 4;
      }
      idx = new Uint16Array((gridN - 1) * (gridN - 1) * 6);
      let q = 0;
      for (let jj = 0; jj < gridN - 1; jj++) for (let ii = 0; ii < gridN - 1; ii++) {
        const a = jj * gridN + ii, bb = a + 1, c = a + gridN, d = c + 1;
        idx[q++] = a; idx[q++] = c; idx[q++] = bb; idx[q++] = bb; idx[q++] = c; idx[q++] = d;
      }
      n = gridN;
    } else {
      const N1 = res + 1;
      const st = STEP / res;
      pos = new Float32Array(N1 * N1 * 3); blend = new Float32Array(N1 * N1 * 4);
      let p = 0, b = 0;
      for (let jj = 0; jj < N1; jj++) for (let ii = 0; ii < N1; ii++) {
        const x = x0 + ii * st, z = z0 + jj * st;
        const h = far ? this.farHeight(x, z) : T.groundHeight(x, z, ri, true);
        pos[p++] = x; pos[p++] = h; pos[p++] = z;
        this.blendAt(x, z, h, ri, blend, b); b += 4;
      }
      idx = new Uint16Array(res * res * 6);
      let q = 0;
      for (let jj = 0; jj < res; jj++) for (let ii = 0; ii < res; ii++) {
        const a = jj * N1 + ii, bb = a + 1, c = a + N1, d = c + 1;
        idx[q++] = a; idx[q++] = c; idx[q++] = bb; idx[q++] = bb; idx[q++] = c; idx[q++] = d;
      }
      n = N1;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const col = new Float32Array(n * n * 3);
    this.colors(pos, col);
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('aBlend', new THREE.BufferAttribute(blend, 4));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.computeVertexNormals();
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, this.material);
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    this.group.add(mesh);
    this.chunks.set(i + ',' + j, { mesh, x: x0 + STEP / 2, z: z0 + STEP / 2 });
  }

  farHeight(x, z) {
    const T = this.terrain;
    return T.sample(x, z);
  }

  colors(pos, col) {
    // оттенок травы/земли зависит от положения — пятна разного тона
    for (let k = 0, i = 0; k < pos.length; k += 3, i += 3) {
      const x = pos[k], z = pos[k + 2];
      const n = fbm(x / 160, z / 160, 3, 71);
      const n2 = fbm(x / 37, z / 37, 2, 72);
      col[i] = 0.86 + 0.26 * n + 0.06 * n2;
      col[i + 1] = 0.9 + 0.16 * n;
      col[i + 2] = 0.82 + 0.18 * n2;
    }
  }

  // веса материалов в точке: грязь, скала, поле, песок
  blendAt(x, z, h, ri, out, b) {
    const T = this.terrain;
    const r = ri.route;
    const dist = ri.dist;
    let dirt = 0, rock = 0, field = 0, sand = 0;
    const reg = T.regionAt(x, z, ri);
    const n = fbm(x / 60, z / 60, 2, 81);
    if (r) {
      const hw = r.hw ? r.hw[ri.i] : 4;
      const verge = smoothstep(hw + 1.0, hw + 3.0, dist) * smoothstep(hw + 13, hw + 5, dist);
      dirt = Math.max(dirt, verge * (0.25 + 0.5 * n) * (reg === REG.ALPS ? 0.8 : 1.0));
      if (r.type === 'port' || reg === REG.PORT) dirt = Math.max(dirt, 0.5);
    }
    // скалы: крутые склоны и высота
    const e = 6;
    const hx = T.groundHeight(x + e, z, {}, false) - T.groundHeight(x - e, z, {}, false);
    const hz = T.groundHeight(x, z + e, {}, false) - T.groundHeight(x, z - e, {}, false);
    const slope = Math.hypot(hx, hz) / (2 * e);
    rock = smoothstep(0.28, 0.6, slope + (n - 0.5) * 0.25);
    if (reg === REG.ALPS) rock = Math.max(rock, smoothstep(70, 150, h + (n - 0.5) * 60) * 0.8);
    // поля: в деревне и на автобане, пятнами
    const fn = fbm(x / 240, z / 240, 2, 91);
    if (reg === REG.VILLAGE || (reg === REG.AUTOBAHN && dist > 40 && ri.route && ri.route.type === 'autobahn')) {
      const f = smoothstep(0.5, 0.6, fn) * smoothstep(32, 60, dist) * (1 - rock);
      field = f * (1 + Math.floor(fbm(x / 400, z / 400, 2, 92) * 2.99) * 0.5);
    }
    // берег у воды
    const shore = fjordShoreZ(x);
    if (x > 500) {
      const d = z - shore;
      if (d > -60 && d < 90) sand = Math.max(sand, smoothstep(90, 20, Math.abs(d - 15)) * 0.9);
    }
    if (z > 600 && x > 2000 && h < 2.2 && h > -1.5) sand = Math.max(sand, smoothstep(2.2, 0.4, h) * 0.8);
    out[b] = dirt; out[b + 1] = rock; out[b + 2] = field; out[b + 3] = sand;
  }

  // ------------------------------------------------------------------ вода
  buildWater() {
    const T = this.terrain;
    const A = this.assets;
    // фьорд: полоса воды южнее берега
    const g = new THREE.Group();
    this.waterMat = new THREE.MeshStandardMaterial({ color: 0x1a3a4a, roughness: 0.14, metalness: 0.55, normalMap: A.tex.waterN, normalScale: new THREE.Vector2(0.35, 0.35) });
    const mat = this.waterMat;
    // общий огромный прямоугольник воды на уровне WATER_Y, скрытый рельефом там, где суша
    const W = new THREE.PlaneGeometry(9000, 9000, 1, 1).rotateX(-Math.PI / 2);
    const uv = W.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 600, uv.getY(i) * 600);
    const water = new THREE.Mesh(W, mat);
    water.position.set(650, WATER_Y, -100);
    water.receiveShadow = false;
    g.add(water);
    this.water = water;
    // прибрежная пена у берега фьорда и порта — тонкие светлые полосы
    this.group.add(g);
    this.waterGroup = g;
  }

  update(dt, weather) {
    // рябь воды движется
    const t = weather ? weather.time : 0;
    const nm = this.waterMat.normalMap;
    nm.offset.set(t * 0.012, t * 0.008);
    if (weather) {
      const d = weather.dayFactor, night = weather.nightFactor;
      const c = new THREE.Color().setRGB(0.10, 0.22, 0.28).multiplyScalar(0.15 + 0.85 * d);
      this.waterMat.color.copy(c);
      this.waterMat.roughness = 0.1 + 0.1 * weather.current.wind + 0.25 * weather.current.rain;
    }
  }
}

Object.assign(EH, { TerrainBuilder });
})();

// ===== sky.js =====
(function(){
// Дальние горы, лес на склонах, облака-гряды на горизонте.
const THREE = EH.THREE;
const { clamp, smoothstep, fbm, ridged } = EH;
const { G: GU } = EH;
function buildFarMountains(game) {
  const A = game.assets;
  const N = 160, SIZE = 14000;
  const pos = new Float32Array((N + 1) * (N + 1) * 3);
  const blend = new Float32Array((N + 1) * (N + 1) * 4);
  const col = new Float32Array((N + 1) * (N + 1) * 3);
  let p = 0, b = 0, c = 0;
  for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
    const x = -2200 + (i / N - 0.5) * SIZE, z = -400 + (j / N - 0.5) * SIZE;
    // вокруг игрового мира — плоская «чаша», дальше — горы
    const inX = smoothstep(-3600, -4400, x) + smoothstep(4900, 5800, x);
    const inZ = smoothstep(-4200, -5000, z) + smoothstep(4100, 5000, z);
    const outside = clamp(inX + inZ, 0, 1);
    let m = 0;
    // горы на севере/западе (Альпы) выше
    const north = smoothstep(400, -1800, z);
    const n = ridged(x / 1500 + 2.0, z / 1500 + 5.0, 4, 121);
    const r = ridged(x / 520 + 7.1, z / 520 + 1.3, 3, 122);
    m = Math.pow(n, 1.8) * (500 + 500 * north) + Math.pow(r, 2.2) * 180;
    const fjordSide = smoothstep(0, 900, x) * smoothstep(-900, 200, z) * smoothstep(4300, 3500, z) * (z > 0 ? 1 : 0);
    m *= (1 - fjordSide * 0.8);
    const h = outside * m - (1 - outside) * 40 + (north > 0 ? smoothstep(-3400, -4800, z) * 300 * n : 0);
    pos[p++] = x; pos[p++] = h; pos[p++] = z;
    const rock = smoothstep(120, 330, h + (r - 0.5) * 160);
    blend[b++] = 0; blend[b++] = Math.max(0.15, rock); blend[b++] = 0; blend[b++] = 0;
    const k = 0.8 + 0.35 * fbm(x / 300, z / 300, 2, 9);
    col[c++] = k; col[c++] = k; col[c++] = k;
  }
  const idx = new Uint32Array(N * N * 6);
  let q = 0;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const a = j * (N + 1) + i, bb = a + 1, cc = a + N + 1, d = cc + 1;
    idx[q++] = a; idx[q++] = cc; idx[q++] = bb; idx[q++] = bb; idx[q++] = cc; idx[q++] = d;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aBlend', new THREE.BufferAttribute(blend, 4));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeVertexNormals();
  // тот же шейдер рельефа, что и у земли (снег на вершинах)
  const mat = game.terrainBuilder.material.clone();
  mat.onBeforeCompile = game.terrainBuilder.material.onBeforeCompile;
  mat.customProgramCacheKey = game.terrainBuilder.material.customProgramCacheKey;
  mat.vertexColors = true;
  const mesh = new THREE.Mesh(g, mat);
  mesh.receiveShadow = false;
  mesh.castShadow = false;
  mesh.frustumCulled = false;
  game.scene.add(mesh);
  return mesh;
}

Object.assign(EH, { buildFarMountains });
})();

// ===== truck.js =====
(function(){
// Сборка грузовика: три оригинальных тягача, четыре полуприцепа, комплектация гаража.
// Система координат тягача: +Z вперёд, +X — влево по ходу, Y вверх. Колёса стоят на y=0.
const THREE = EH.THREE;
const { GeoBuilder, roundedBox, pillowBox, tubeAlong, box, cyl, sphere, plane } = EH;
const { patchDirt } = EH;
const { clamp, lerp, mulberry32 } = EH;
const TRUCKS = [
  {
    id: 'vela', name: 'VELA 440S', brand: 'VELA', year: 2024, axle: '4×2', power: 440, dims: { front: 1.95, rear: 4.35 },
    desc: 'Высокая аэродинамичная кабина, мягкий пластик, серебристые вставки. Универсальный тягач для магистралей.',
    cab: { len: 2.38, width: 2.44, roof: 'high', roofY: 3.86, r: 0.16, slopeF: 0.05, slopeB: 0.03, bulge: 0.035, nose: 0.03 },
    wheelbase: 3.75, tandem: false, wheelR: 0.52, tyreW: 0.31, steer: 0.31,
    paint: 0x123c73, interior: 'vela', glassTint: 0x9fb4c4, tank: 0xc9ced4, disc: 'alloy',
    hoodFrontY: 1.06, wheelWell: { z: 0.30, r: 0.62 },
  },
  {
    id: 'karst', name: 'KARST T6', brand: 'KARST', year: 2022, axle: '6×4', power: 510, dims: { front: 1.88, rear: 4.25 },
    desc: 'Угловатый «рабочий» тягач с тандемом. Простая тканевая отделка, высокая посадка.',
    cab: { len: 2.08, width: 2.46, roof: 'flat', roofY: 3.42, r: 0.07, slopeF: 0.015, slopeB: 0.01, bulge: 0.012, nose: 0.0 },
    wheelbase: 3.45, tandem: true, wheelR: 0.53, tyreW: 0.32, steer: 0.31,
    paint: 0x9e2a22, interior: 'karst', glassTint: 0xaab6b8, tank: 0xb9bec2, disc: 'steel',
    hoodFrontY: 1.02, wheelWell: { z: 0.30, r: 0.63 },
  },
  {
    id: 'nordvik', name: 'NORDVIK FH16', brand: 'NORDVIK', year: 2025, axle: '4×2', power: 500, dims: { front: 2.05, rear: 4.5 },
    desc: 'Северный флагман: самая просторная кабина, премиальная отделка, цифровой щиток приборов.',
    cab: { len: 2.62, width: 2.46, roof: 'globe', roofY: 4.02, r: 0.24, slopeF: 0.09, slopeB: 0.07, bulge: 0.05, nose: 0.06 },
    wheelbase: 3.85, tandem: false, wheelR: 0.52, tyreW: 0.31, steer: 0.31,
    paint: 0xe8e9ea, interior: 'nordvik', glassTint: 0x9bb0bc, tank: 0xd6d9dc, disc: 'alloy',
    hoodFrontY: 1.0, wheelWell: { z: 0.30, r: 0.62 },
  },
];
const PAINTS = [
  { name: 'Океан', color: 0x123c73 }, { name: 'Рубин', color: 0x9e2a22 }, { name: 'Снег', color: 0xe8e9ea }, { name: 'Графит', color: 0x2b2e33 },
  { name: 'Лес', color: 0x1f4a36 }, { name: 'Охра', color: 0xc9872a }, { name: 'Небо', color: 0x5f93c4 }, { name: 'Баклажан', color: 0x4a2546 },
  { name: 'Песок', color: 0xb9a27c }, { name: 'Мята', color: 0x6fb3a0 },
];
const DISCS = [{ id: 'alloy', name: 'Литые, полировка' }, { id: 'steel', name: 'Стальные, серые' }, { id: 'dark', name: 'Литые, тёмные' }];
const TRAILERS = [
  { id: 'curtain', name: 'Тентованный', desc: 'Шторный полуприцеп 13,6 м', len: 13.6, kingpin: 1.35, wheels: 3 },
  { id: 'tanker', name: 'Цистерна', desc: 'Автоцистерна для топлива', len: 11.4, kingpin: 1.35, wheels: 3 },
  { id: 'container', name: 'Контейнеровоз', desc: 'Площадка с 40-футовым контейнером', len: 12.4, kingpin: 1.3, wheels: 3 },
  { id: 'flatbed', name: 'Низкорамная платформа', desc: 'Без груза, для техники', len: 12.2, kingpin: 1.4, wheels: 3 },
];
const DEFAULT_CUSTOM = { color: null, disc: 'alloy', extraLights: false, bullbar: false, beacons: false, accessories: 'classic', interiorColor: 0x2a2d33, trailerColor: null, accessoriesSet: 'full' };
const ACCESSORY_SETS = [{ id: 'full', name: 'Полный набор' }, { id: 'classic', name: 'Только необходимое' }, { id: 'none', name: 'Без аксессуаров' }];
const TRAILER_PAINTS = [{ name: 'Белый', color: 0xe8e9ea }, { name: 'Синий', color: 0x2a4f8a }, { name: 'Красный', color: 0x9e2a22 }, { name: 'Зелёный', color: 0x1f4a36 }, { name: 'Серый', color: 0x6a6f76 }, { name: 'Охра', color: 0xc9872a }];
const INTERIOR_COLORS = [{ name: 'Графит', color: 0x2a2d33 }, { name: 'Песок', color: 0x7a6a54 }, { name: 'Коричневая кожа', color: 0x5a3a26 }, { name: 'Светлый', color: 0x8a8d92 }];
const TRUCK_LENGTHS = { vela: { front: 1.95, rear: 4.35 }, karst: { front: 1.88, rear: 4.25 }, nordvik: { front: 2.05, rear: 4.5 } };

const std = (o) => new THREE.MeshStandardMaterial(o);

// ----------------------------------------------------------------------------------- колёса
function buildWheel(assets, R = 0.52, W = 0.31, discStyle = 'alloy', side = 1) {
  // side: +1 — левое колесо (наружная сторона +X), -1 — правое
  const g = new THREE.Group();
  const T = assets.tex;
  const rRim = R * 0.66;
  // покрышка: профиль вращения
  const prof = [];
  const w2 = W / 2;
  prof.push(new THREE.Vector2(rRim * 1.0, -w2 * 0.92));
  prof.push(new THREE.Vector2(rRim * 1.1, -w2 * 1.0));
  prof.push(new THREE.Vector2(R * 0.9, -w2 * 1.04));
  prof.push(new THREE.Vector2(R * 0.985, -w2 * 0.86));
  prof.push(new THREE.Vector2(R, -w2 * 0.6));
  prof.push(new THREE.Vector2(R, w2 * 0.6));
  prof.push(new THREE.Vector2(R * 0.985, w2 * 0.86));
  prof.push(new THREE.Vector2(R * 0.9, w2 * 1.04));
  prof.push(new THREE.Vector2(rRim * 1.1, w2 * 1.0));
  prof.push(new THREE.Vector2(rRim * 1.0, w2 * 0.92));
  const tyreGeo = new THREE.LatheGeometry(prof, 28);
  // лате вращается вокруг Y -> поворачиваем, чтобы ось колеса была X
  tyreGeo.rotateZ(-Math.PI / 2);
  const uv = tyreGeo.attributes.uv;
  // UV: u по окружности, v вдоль профиля -> для протектора
  const tyreMat = std({ map: T.tyreTread, normalMap: T.tyreTreadN, roughness: 0.92, metalness: 0.0, color: 0xffffff, normalScale: new THREE.Vector2(1.5, 1.5) });
  tyreMat.map.repeat.set(10, 1); tyreMat.normalMap.repeat.set(10, 1);
  const tyre = new THREE.Mesh(tyreGeo, tyreMat);
  g.add(tyre);
  // боковины с надписями
  const sideMat = std({ map: T.tyreSide, roughness: 0.9, color: 0xffffff });
  const sg = new THREE.RingGeometry(rRim * 1.02, R * 0.97, 28, 1);
  for (const s of [1, -1]) {
    const m = new THREE.Mesh(sg, sideMat);
    m.rotation.y = s > 0 ? Math.PI / 2 : -Math.PI / 2;
    m.position.x = s * w2 * 1.035;
    g.add(m);
  }
  // диск
  const discCol = discStyle === 'dark' ? 0x1c1e22 : discStyle === 'steel' ? 0x8f9499 : 0xd5dade;
  const discMat = std({ color: discCol, metalness: discStyle === 'steel' ? 0.55 : 0.95, roughness: discStyle === 'alloy' ? 0.22 : 0.42 });
  const discG = new GeoBuilder();
  const dprof = [
    new THREE.Vector2(0.0, w2 * 0.86), new THREE.Vector2(rRim * 0.22, w2 * 0.86), new THREE.Vector2(rRim * 0.3, w2 * 0.7),
    new THREE.Vector2(rRim * 0.52, w2 * 0.62), new THREE.Vector2(rRim * 0.6, w2 * 0.8), new THREE.Vector2(rRim * 0.9, w2 * 0.84),
    new THREE.Vector2(rRim * 1.04, w2 * 0.95), new THREE.Vector2(rRim * 1.04, w2 * 0.6),
  ];
  const dgeo = new THREE.LatheGeometry(dprof, 28);
  dgeo.rotateZ(-Math.PI / 2);
  discG.add(dgeo);
  // отверстия диска (тёмные вставки)
  const holeMat = std({ color: 0x050506, roughness: 0.9 });
  const disc = new THREE.Group();
  const dm = new THREE.Mesh(discG.build(), discMat);
  if (side < 0) dm.rotation.y = Math.PI;
  disc.add(dm);
  const hb = new GeoBuilder();
  const nh = discStyle === 'steel' ? 8 : 10;
  for (let i = 0; i < nh; i++) {
    const a = (i / nh) * Math.PI * 2;
    hb.add(new THREE.CircleGeometry(rRim * 0.085, 10), w2 * 0.815 * side, Math.sin(a) * rRim * 0.73, Math.cos(a) * rRim * 0.73, 0, side > 0 ? Math.PI / 2 : -Math.PI / 2, 0);
  }
  // гайки
  const nutMat = std({ color: 0xc8ccd0, metalness: 1.0, roughness: 0.3 });
  const nb = new GeoBuilder();
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    nb.add(new THREE.CylinderGeometry(rRim * 0.045, rRim * 0.05, 0.06, 6), w2 * 0.74 * side, Math.sin(a) * rRim * 0.43, Math.cos(a) * rRim * 0.43, 0, 0, Math.PI / 2);
  }
  nb.add(new THREE.CylinderGeometry(rRim * 0.24, rRim * 0.28, 0.1, 20), w2 * 0.9 * side, 0, 0, 0, 0, Math.PI / 2); // ступица
  const holes = new THREE.Mesh(hb.build(), holeMat);
  const nuts = new THREE.Mesh(nb.build(), nutMat);
  disc.add(holes, nuts);
  g.add(disc);
  // тормозной барабан и суппорт (видны сквозь диск и с внутренней стороны)
  const brake = new THREE.Group();
  const drum = new THREE.Mesh(new THREE.CylinderGeometry(rRim * 0.86, rRim * 0.86, W * 0.5, 20).rotateZ(-Math.PI / 2), std({ color: 0x5a5d61, roughness: 0.6, metalness: 0.8 }));
  brake.add(drum);
  const cal = new THREE.Mesh(roundedBox(0.16, rRim * 0.7, rRim * 0.45, 0.03), std({ color: 0x3d4045, roughness: 0.6, metalness: 0.5 }));
  cal.position.set(0, rRim * 0.35, -rRim * 0.45);
  cal.rotation.x = 0.6;
  brake.add(cal);
  g.add(brake);
  g.userData = { disc, tyre, R, side };
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return g;
}

// ----------------------------------------------------------------------------------- фары
function headlampUnit(assets, w, h, style) {
  const g = new THREE.Group();
  const dark = std({ color: 0x0a0b0d, roughness: 0.25, metalness: 0.6 });
  const housing = new THREE.Mesh(roundedBox(w, h, 0.1, 0.04), dark);
  g.add(housing);
  const lensMat = std({ color: 0xffffff, emissive: 0xfff4dc, emissiveIntensity: 0.0, roughness: 0.15, metalness: 0.1 });
  const lens = new THREE.Mesh(new THREE.CircleGeometry(Math.min(w, h) * 0.28, 16), lensMat);
  lens.position.z = 0.052;
  lens.position.x = -w * 0.12;
  g.add(lens);
  const lens2 = new THREE.Mesh(new THREE.CircleGeometry(Math.min(w, h) * 0.19, 16), lensMat);
  lens2.position.set(w * 0.2, -h * 0.08, 0.052);
  g.add(lens2);
  const drlMat = std({ color: 0xffffff, emissive: 0xf4f8ff, emissiveIntensity: 2.2, roughness: 0.2 });
  const drl = new THREE.Mesh(roundedBox(w * 0.9, h * 0.12, 0.03, 0.012), drlMat);
  drl.position.set(0, h * 0.32, 0.055);
  g.add(drl);
  if (style === 'angle' || style === 'nordvik') {
    const v = new THREE.Mesh(roundedBox(w * 0.12, h * 0.62, 0.03, 0.012), drlMat);
    v.position.set(-w * 0.42, -h * 0.08, 0.055);
    g.add(v);
  }
  const indMat = std({ color: 0x3a2006, emissive: 0xff8a10, emissiveIntensity: 0, roughness: 0.3 });
  const ind = new THREE.Mesh(roundedBox(w * 0.2, h * 0.55, 0.03, 0.012), indMat);
  ind.position.set(w * 0.36, -h * 0.02, 0.054);
  g.add(ind);
  g.userData = { lensMat, drlMat, indMat };
  return g;
}

// ----------------------------------------------------------------------------------- тягач
function buildTractor(assets, def, custom = DEFAULT_CUSTOM, opts = {}) {
  const M = assets.m, T = assets.tex;
  const C = def.cab;
  const g = new THREE.Group();
  const paintColor = custom.color != null ? custom.color : def.paint;
  const paint = patchDirt(new THREE.MeshPhysicalMaterial({ color: paintColor, metalness: 0.62, roughness: 0.38, clearcoat: 0.75, clearcoatRoughness: 0.16 }), 0.42);
  const paintPlain = patchDirt(std({ color: paintColor, metalness: 0.5, roughness: 0.45 }), 0.6);
  const black = std({ color: 0x0c0d0f, roughness: 0.62, metalness: 0.15 });
  const blackGloss = std({ color: 0x0a0b0d, roughness: 0.22, metalness: 0.4 });
  const chrome = std({ color: 0xe6eaee, roughness: 0.14, metalness: 1.0 });
  const alu = std({ color: 0xc9ced3, roughness: 0.3, metalness: 0.95 });
  const frameMat = std({ map: T.metalWorn, color: 0x1b1c1f, roughness: 0.75, metalness: 0.3 });
  const rubber = std({ color: 0x0b0b0c, roughness: 0.95 });
  const glass = std({ color: def.glassTint, transparent: true, opacity: 0.28, roughness: 0.03, metalness: 0.2, envMapIntensity: 1.6, side: THREE.DoubleSide, depthWrite: false });
  const glassDark = std({ color: 0x10161c, transparent: true, opacity: 0.55, roughness: 0.05, metalness: 0.4, envMapIntensity: 1.4, side: THREE.DoubleSide, depthWrite: false });
  const grilleMat = std({ map: T.grille, color: 0x9aa0a6, roughness: 0.5, metalness: 0.7 });
  const rust = std({ map: T.metalWorn, color: 0x6b5a4c, roughness: 0.8, metalness: 0.3 });

  const cab = new THREE.Group(); // всё, что качается вместе с кабиной
  g.add(cab);

  const W = C.width, L = C.len;
  const zb = 0.02, zf = zb + L;         // задняя и передняя плоскости кабины
  const hoodY = def.hoodFrontY;
  const sillY = 1.06;
  const wsTop = C.roof === 'flat' ? 2.42 : C.roof === 'globe' ? 2.56 : 2.5;
  const winBot = 1.74;
  const gTop = C.roofY - (C.roof === 'flat' ? 0.26 : 0.36);

  // ---------- каркас, шасси
  const chassis = new GeoBuilder();
  const wb = def.wheelbase;
  const zRearAxle = wb; // задняя ось от переднего бампера (z отсчитываем от задней стенки кабины? см. ниже)
  // колёса: передняя ось под кабиной, задняя — сзади
  const zAxF = 0.62;                   // передняя ось (передняя ось чуть позади бампера)
  const zAxR = zAxF + wb;
  def._zAxF = zAxF; def._zAxR = zAxR;
  const frameTop = 0.98;
  for (const sx of [-0.43, 0.43]) chassis.add(roundedBox(0.1, 0.26, zAxR + 1.25 - 0.75, 0.02), sx, frameTop - 0.15, (zAxR + 1.25 + 0.75) / 2);
  // поперечины
  for (let k = 0; k < 6; k++) chassis.add(box(0.9, 0.14, 0.08), 0, frameTop - 0.15, 0.95 + k * (zAxR + 0.9 - 0.95) / 5);
  // бампер (под кабиной)
  chassis.add(roundedBox(W - 0.08, 0.42, 0.34, 0.07), 0, hoodY - 0.2, zf - 0.02);
  chassis.add(roundedBox(W - 0.5, 0.2, 0.3, 0.04), 0, 0.5, zf - 0.05); // нижняя губа
  // защита от въезда спереди
  chassis.add(roundedBox(W - 0.9, 0.16, 0.2, 0.04), 0, 0.72, zf + 0.02);
  const chassisMesh = new THREE.Mesh(chassis.build(), frameMat);
  g.add(chassisMesh);
  // бампер окрашен
  const bumper = new THREE.Mesh(roundedBox(W - 0.1, 0.36, 0.3, 0.08), paintPlain);
  bumper.position.set(0, hoodY - 0.22, zf + 0.0);
  g.add(bumper);
  // противоподкатный брус сзади, брызговики
  const mud = new THREE.Mesh(roundedBox(2.3, 0.08, 0.12, 0.02), black);
  mud.position.set(0, 0.42, zAxR + 1.2);
  g.add(mud);

  // ---------- колёса и подвеска
  const wheels = [];
  const axleXs = [-(W / 2 - def.tyreW / 2 - 0.03), (W / 2 - def.tyreW / 2 - 0.03)];
  const steers = [];
  const addWheel = (x, z, side, steerable, dual) => {
    const pivot = new THREE.Group();
    pivot.position.set(x, def.wheelR, z);
    const spin = new THREE.Group();
    pivot.add(spin);
    const w = buildWheel(assets, def.wheelR, def.tyreW, custom.disc, side);
    spin.add(w);
    g.add(pivot);
    const rec = { pivot, spin, wheel: w, x, z, side, steerable, dual };
    wheels.push(rec);
    if (steerable) steers.push(pivot);
    return rec;
  };
  // передняя ось — одинарные управляемые
  addWheel(axleXs[0], zAxF, -1, true);
  addWheel(axleXs[1], zAxF, 1, true);
  // задние — двойные
  const rearZs = def.tandem ? [zAxR - 0.68, zAxR + 0.68] : [zAxR];
  for (const z of rearZs) {
    for (const side of [-1, 1]) {
      const xo = side * (W / 2 - def.tyreW / 2 - 0.03);
      addWheel(xo, z, side, false, true);
      addWheel(side * (W / 2 - def.tyreW * 1.5 - 0.07), z, -side, false, true);
    }
  }
  // мосты и рессоры (неподвижная часть)
  const axG = new GeoBuilder();
  axG.add(cyl(0.09, 0.09, W - 0.5, 10), 0, def.wheelR, zAxF, 0, 0, Math.PI / 2);
  for (const z of rearZs) {
    axG.add(cyl(0.13, 0.13, W - 0.9, 10), 0, def.wheelR, z, 0, 0, Math.PI / 2);
    axG.add(sphere(0.26, 12, 8), 0, def.wheelR, z, 0, 0, 0, 1, 1, 1.2); // редуктор
    for (const sx of [-0.5, 0.5]) axG.add(box(0.12, 0.3, 1.1), sx, def.wheelR + 0.35, z); // пневмобаллоны/рессоры
  }
  g.add(new THREE.Mesh(axG.build(), frameMat));
  // крылья над задними колёсами
  const fw = new GeoBuilder();
  for (const z of rearZs) {
    for (const side of [-1, 1]) {
      const arc = new THREE.CylinderGeometry(def.wheelR + 0.1, def.wheelR + 0.1, 0.95, 14, 1, true, -Math.PI * 0.55, Math.PI * 1.1);
      fw.add(arc, side * (W / 2 - 0.47), def.wheelR, z, 0, 0, side > 0 ? -Math.PI / 2 : Math.PI / 2);
    }
  }
  g.add(new THREE.Mesh(fw.build(), std({ color: 0x141518, roughness: 0.55, metalness: 0.2, side: THREE.DoubleSide })));

  // ---------- рама: бак, аккумуляторы, седло, шланги
  const tankGeo = new GeoBuilder();
  const tankZ0 = L + 0.35, tankZ1 = def.tandem ? zAxR - 1.75 : zAxR - 0.95;
  const tankLen = Math.max(0.6, tankZ1 - tankZ0);
  if (tankLen > 0.5) {
    const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, tankLen, 20), std({ color: def.tank, metalness: 0.95, roughness: 0.28 }));
    tank.rotation.x = Math.PI / 2;
    tank.position.set(-(W / 2 - 0.42), 0.68, (tankZ0 + tankZ1) / 2);
    g.add(tank);
    for (const zz of [tankZ0 + tankLen * 0.2, tankZ0 + tankLen * 0.8]) {
      const strap = new THREE.Mesh(new THREE.TorusGeometry(0.305, 0.012, 6, 20), black);
      strap.position.set(-(W / 2 - 0.42), 0.68, zz);
      g.add(strap);
    }
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.06, 12), chrome);
    cap.position.set(-(W / 2 - 0.42), 1.0, tankZ0 + tankLen * 0.3);
    g.add(cap);
  }
  // ящик АКБ / AdBlue справа, выхлоп
  const sideBox = new THREE.Mesh(roundedBox(0.5, 0.6, Math.max(0.5, tankLen), 0.04), std({ map: T.metalWorn, color: 0xb8bcc0, roughness: 0.5, metalness: 0.6 }));
  sideBox.position.set((W / 2 - 0.42), 0.68, (tankZ0 + tankZ1) / 2);
  g.add(sideBox);
  const tank2 = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, Math.max(0.4, tankLen * 0.5), 16), std({ color: 0xe8e8e4, roughness: 0.5 }));
  tank2.rotation.x = Math.PI / 2;
  tank2.position.set((W / 2 - 0.42), 1.2, tankZ0 + tankLen * 0.3);
  if (C.roof !== 'globe') g.add(tank2);
  // седло
  const saddleY = 1.18;
  const saddleZ = zAxR + (def.tandem ? 0.0 : 0.35);
  def._saddleY = saddleY; def._saddleZ = saddleZ;
  const saddle = new THREE.Group();
  const sad = new THREE.Mesh(roundedBox(0.9, 0.14, 1.0, 0.06), std({ color: 0x24262a, roughness: 0.5, metalness: 0.6 }));
  saddle.add(sad);
  const sadB = new GeoBuilder();
  sadB.add(box(0.14, 0.3, 0.7), -0.3, -0.2, 0); sadB.add(box(0.14, 0.3, 0.7), 0.3, -0.2, 0);
  saddle.add(new THREE.Mesh(sadB.build(), frameMat));
  saddle.position.set(0, saddleY, saddleZ);
  g.add(saddle);
  const catwalk = new THREE.Mesh(box(1.7, 0.04, Math.max(0.4, saddleZ - 0.6 - (L + 0.05))), std({ map: T.metalWorn, color: 0x8b9096, roughness: 0.6, metalness: 0.7 }));
  catwalk.position.set(0, 1.02, (L + 0.05 + saddleZ - 0.6) / 2);
  g.add(catwalk);
  // задние крылья-«юбки» на 4x2
  if (!def.tandem) {
    for (const side of [-1, 1]) {
      const skirt = new THREE.Mesh(roundedBox(0.06, 0.56, zAxR - L - 0.25, 0.02), paintPlain);
      skirt.position.set(side * (W / 2 - 0.03), 0.66, (L + 0.25 + zAxR - 0.7) / 2 + 0.15);
      g.add(skirt);
      const skirtL = new THREE.Mesh(roundedBox(0.06, 0.36, 0.9, 0.02), paintPlain);
      skirtL.position.set(side * (W / 2 - 0.03), 0.6, L + 0.9);
    }
  }
  // вертикальный выхлоп
  const exGeo = new GeoBuilder();
  for (const sx of C.roof === 'flat' ? [W / 2 - 0.2] : [-(W / 2 - 0.2), (W / 2 - 0.2)]) {
    exGeo.add(cyl(0.075, 0.075, 2.3, 12), sx, 2.05, -0.12);
    exGeo.add(cyl(0.1, 0.1, 0.9, 12), sx, 1.5, -0.12); // кожух
  }
  g.add(new THREE.Mesh(exGeo.build(), std({ color: 0xcfd4d8, metalness: 1.0, roughness: 0.22 })));
  // шланги к прицепу (качаются)
  const hoses = new THREE.Group();
  const hoseMat = std({ color: 0x15171a, roughness: 0.8 });
  const hoseCols = [0x1a1a1c, 0xb0201c, 0xd8a020];
  hoseCols.forEach((c, i) => {
    const pts = [[(i - 1) * 0.22, 1.75, 0.02], [(i - 1) * 0.2, 1.55, 0.5], [(i - 1) * 0.16, 1.3, 0.95], [(i - 1) * 0.1, 1.22, 1.25]];
    hoses.add(new THREE.Mesh(tubeAlong(pts, 0.024, 6, 14), std({ color: c, roughness: 0.7 })));
  });
  g.add(hoses);
  // задние фонари тягача
  const tailMat = std({ color: 0x3a0505, emissive: 0xff1a10, emissiveIntensity: 0.1, roughness: 0.3 });
  for (const sx of [-0.95, 0.95]) {
    const tl = new THREE.Mesh(roundedBox(0.26, 0.12, 0.06, 0.03), tailMat);
    tl.position.set(sx, 0.72, zAxR + 1.22);
    g.add(tl);
  }

  // ---------- кабина: основные объёмы
  const cabPaint = new GeoBuilder();
  // нижняя часть (до линии ветрового стекла) и верхняя — отдельно для точной стыковки
  const frontY0 = hoodY;
  // боковые панели с вырезом арки переднего колеса — экструзия профиля
  const sideProfile = [];
  const archC = { z: def.wheelWell.z, r: def.wheelWell.r, y: def.wheelR };
  // контур в плоскости (z, y): низ с аркой -> перед -> лобовое -> крыша -> зад
  const pts = [];
  pts.push([zb, sillY]);
  // арка колеса: идём сзади наперёд
  const a0 = Math.PI * 1.02, a1 = Math.PI * -0.02;
  pts.push([archC.z - archC.r * 1.02, sillY]);
  for (let i = 0; i <= 12; i++) {
    const a = lerp(Math.PI, 0, i / 12);
    const zz = archC.z + Math.cos(a) * archC.r * 1.02;
    const yy = Math.max(sillY - 0.02, archC.y + Math.sin(a) * archC.r * 1.02);
    if (zz > zb + 0.05 && zz < zf - 0.05) pts.push([zz, yy]);
  }
  pts.push([zf - 0.04, sillY]);
  pts.push([zf - 0.04, winBot - 0.06]);
  pts.push([zf - 0.04 - C.slopeF * (wsTop - winBot), wsTop]);
  pts.push([zf - 0.25 - C.slopeF * (wsTop - winBot), gTop]);
  if (C.roof === 'globe') { pts.push([zf - 0.6, C.roofY - 0.12]); pts.push([zf - 1.2, C.roofY - 0.02]); }
  else if (C.roof === 'high') { pts.push([zf - 0.5, C.roofY - 0.1]); pts.push([zf - 1.1, C.roofY]); }
  else { pts.push([zf - 0.3, C.roofY - 0.04]); }
  pts.push([zb + 0.35, C.roofY - 0.02]);
  pts.push([zb + C.slopeB * (gTop - wsTop) + 0.02, gTop - 0.02]);
  pts.push([zb, 2.3]);
  pts.push([zb, sillY]);
  // профиль строим в XY (x=z вдоль машины, y вверх), экструзия по X(=z профиля)
  const shape = new THREE.Shape(pts.map((p) => new THREE.Vector2(p[0], p[1])));
  const sideGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.07, bevelEnabled: true, bevelThickness: 0.035, bevelSize: 0.03, bevelSegments: 3, curveSegments: 4 });
  // экструзия идёт по +Z профиля -> повернём так, чтобы z профиля стал x машины
  sideGeo.rotateY(-Math.PI / 2); // x -> z? проверим: rotateY(-90): (x,y,z)->(-z,y,x) => профиль x вдоль +Z машины
  // rotateY(-90°) отображает (x,y,z) в (-z, y, x): x_профиля -> +Z машины, глубина экструзии -> -X.
  const sx = W / 2 - 0.07;
  const leftSide = new THREE.Mesh(sideGeo, paint);   // занимает x от sx до sx+0.07
  leftSide.position.set(sx + 0.07, 0, 0);
  const rightGeo = sideGeo.clone();
  rightGeo.scale(-1, 1, 1);                           // отражение для правого борта
  const rightSide = new THREE.Mesh(rightGeo, paint);
  rightSide.position.set(-sx, 0, 0);
  // нормали у правой стороны вывернуты при отражении — используем отдельный материал с DoubleSide
  const paintDS = paint.clone(); paintDS.side = THREE.DoubleSide; paintDS.onBeforeCompile = paint.onBeforeCompile; paintDS.customProgramCacheKey = paint.customProgramCacheKey;
  rightSide.material = paintDS; leftSide.material = paintDS;
  cab.add(leftSide, rightSide);

  // передняя панель: от капота (hoodY) до лобового стекла
  const front = new GeoBuilder();
  const noseY0 = hoodY;
  // капот/облицовка над решёткой и под стеклом
  front.add(roundedBox(W - 0.12, winBot - 0.06 - noseY0, 0.22, C.r * 0.8), 0, (winBot - 0.06 + noseY0) / 2, zf - 0.1);
  // верхняя часть над лобовым стеклом (козырёк)
  const visor = new THREE.Mesh(roundedBox(W - 0.18, C.roof === 'flat' ? 0.2 : 0.3, 0.42, 0.08), paint);
  visor.position.set(0, gTop + 0.12, zf - 0.25);
  visor.rotation.x = -0.12;
  cab.add(visor);
  // крыша
  const roofLen = L - 0.28;
  const roofH = C.roofY - gTop;
  const roof = new THREE.Mesh(C.roof === 'flat' ? roundedBox(W - 0.12, roofH, roofLen, 0.07) : pillowBox(W - 0.1, roofH * 2, roofLen, 0.1, C.bulge * 1.5, 8), paint);
  if (C.roof !== 'flat') roof.scale.y = 0.5;
  roof.position.set(0, gTop + roofH / 2, zb + roofLen / 2 + 0.12);
  cab.add(roof);
  // аэродинамический обтекатель крыши и боковые дефлекторы
  if (C.roof !== 'flat') {
    const defl = new THREE.Mesh(roundedBox(W - 0.3, 0.5, 0.9, 0.2), paint);
    defl.position.set(0, C.roofY + 0.12, zb + 0.6);
    defl.rotation.x = 0.28;
    cab.add(defl);
  } else {
    const bar = new THREE.Mesh(roundedBox(1.9, 0.1, 0.12, 0.03), black);
    bar.position.set(0, C.roofY + 0.07, zf - 0.5);
    cab.add(bar);
  }
  for (const side of [-1, 1]) {
    const d = new THREE.Mesh(roundedBox(0.05, 1.5, 0.7, 0.02), paintPlain);
    d.position.set(side * (W / 2 + 0.02), 2.45, zb - 0.3);
    d.rotation.y = side * 0.12;
    cab.add(d);
  }
  // задняя стенка кабины
  const back = new THREE.Mesh(roundedBox(W - 0.1, gTop - sillY + roofH, 0.12, 0.05), paintPlain);
  back.position.set(0, (gTop + roofH + sillY) / 2, zb + 0.05);
  cab.add(back);
  // пол кабины (под кабиной виден снаружи)
  const floor = new THREE.Mesh(box(W - 0.2, 0.06, L - 0.3), black);
  floor.position.set(0, sillY - 0.03, (zb + zf) / 2);
  cab.add(floor);

  // ---------- лобовое стекло
  const glassZ0 = zf - 0.03, glassZ1 = zf - 0.03 - C.slopeF * (wsTop - winBot);
  const wsW = W - 0.3;
  const wsH = wsTop - winBot;
  const wsGeo = new THREE.BufferGeometry();
  {
    // слегка выгнутое стекло: сетка 8x4 с выгибом вперёд
    const nx = 10, ny = 4;
    const pos = [], idx = [], uv2 = [];
    for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) {
      const u = i / nx, v = j / ny;
      const x = (u - 0.5) * wsW;
      const y = winBot + v * wsH;
      const bow = (1 - Math.pow((u - 0.5) * 2, 2)) * 0.05 * (C.roof === 'karst' ? 0.3 : 1);
      const z = lerp(glassZ0, glassZ1, v) + bow - 0.02;
      pos.push(x, y, z); uv2.push(u, v);
    }
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1;
      idx.push(a, b, d, a, d, c);
    }
    wsGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    wsGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uv2, 2));
    wsGeo.setIndex(idx);
    wsGeo.computeVertexNormals();
  }
  const ws = new THREE.Mesh(wsGeo, glass);
  ws.renderOrder = 2;
  cab.add(ws);
  // резиновая рамка стекла
  const frameGeo = new GeoBuilder();
  frameGeo.add(roundedBox(wsW + 0.1, 0.07, 0.12, 0.02), 0, winBot - 0.01, glassZ0);
  frameGeo.add(roundedBox(wsW + 0.1, 0.07, 0.12, 0.02), 0, wsTop + 0.0, glassZ1);
  for (const side of [-1, 1]) {
    const post = roundedBox(0.16, wsH + 0.1, 0.2, 0.04);
    const g2 = post.clone();
    const m = new THREE.Matrix4().makeRotationX(-Math.atan2(glassZ0 - glassZ1, wsH) * -1);
    frameGeo.addMatrix(g2, new THREE.Matrix4().makeTranslation(side * (wsW / 2 + 0.03), (winBot + wsTop) / 2, (glassZ0 + glassZ1) / 2).multiply(new THREE.Matrix4().makeRotationX(Math.atan2(glassZ1 - glassZ0, wsH))));
  }
  cab.add(new THREE.Mesh(frameGeo.build(), black));

  // ---------- боковые стёкла, двери
  const doorZ0 = archC.z + 0.45, doorZ1 = zf - 0.12; // дверь над аркой — смещаем окно назад от стойки
  for (const side of [-1, 1]) {
    const wx = side * (W / 2 + 0.005);
    // окно двери
    const winLen = Math.min(1.05, doorZ1 - doorZ0 + 0.3);
    const wz0 = zf - 0.2 - winLen, wz1 = zf - 0.2;
    const winY0 = winBot + 0.02, winY1 = wsTop - 0.04;
    const sw = new THREE.Mesh(plane(winLen, winY1 - winY0), glassDark);
    sw.rotation.y = side > 0 ? Math.PI / 2 : -Math.PI / 2;
    sw.position.set(wx, (winY0 + winY1) / 2, (wz0 + wz1) / 2);
    sw.renderOrder = 2;
    cab.add(sw);
    // форточка/доп. окно сзади
    const bw0 = wz0 - 0.75, bw1 = wz0 - 0.08;
    const sw2 = new THREE.Mesh(plane(Math.max(0.2, bw1 - bw0), (winY1 - winY0) * 0.8), glassDark);
    sw2.rotation.y = side > 0 ? Math.PI / 2 : -Math.PI / 2;
    sw2.position.set(wx, (winY0 + winY1) / 2 - 0.05, (bw0 + bw1) / 2);
    sw2.renderOrder = 2;
    cab.add(sw2);
    // рамки окон и стойка между ними
    const fr = new GeoBuilder();
    fr.add(box(0.05, winY1 - winY0 + 0.1, 0.06), wx, (winY0 + winY1) / 2, wz1 + 0.02);
    fr.add(box(0.05, winY1 - winY0 + 0.1, 0.06), wx, (winY0 + winY1) / 2, wz0 - 0.04);
    fr.add(box(0.05, 0.06, winLen + 0.1), wx, winY1 + 0.02, (wz0 + wz1) / 2);
    fr.add(box(0.05, 0.06, winLen + 0.1), wx, winY0 - 0.02, (wz0 + wz1) / 2);
    cab.add(new THREE.Mesh(fr.build(), black));
    // панель двери под окном (объём чуть выступает, с выштамповкой)
    const dp = new THREE.Mesh(roundedBox(0.05, winY0 - sillY - 0.05, winLen + 0.25, 0.025), paint);
    dp.position.set(wx + side * 0.01, (winY0 + sillY) / 2 + 0.02, (wz0 + wz1) / 2 + 0.05);
    cab.add(dp);
    // линия стыка двери и ручка
    const dl = new THREE.Mesh(box(0.012, winY1 - sillY + 0.4, 0.014), black);
    dl.position.set(wx + side * 0.035, (winY1 + sillY) / 2 + 0.1, wz0 - 0.16);
    cab.add(dl);
    const handle = new THREE.Mesh(roundedBox(0.04, 0.05, 0.2, 0.02), blackGloss);
    handle.position.set(wx + side * 0.04, winY0 - 0.22, wz0 + 0.1);
    cab.add(handle);
    // подножки
    const st = new GeoBuilder();
    st.add(box(0.26, 0.04, 0.5), side * (W / 2 - 0.13), 0.78, archC.z - 0.72);
    st.add(box(0.26, 0.04, 0.5), side * (W / 2 - 0.13), 0.55, archC.z - 0.72);
    cab.add(new THREE.Mesh(st.build(), alu));
    // зеркала наружные (корпус) — сами отражения в кабине; снаружи — тёмное стекло
    const mir = new THREE.Group();
    const armMat = black;
    const arm = new GeoBuilder();
    arm.add(roundedBox(0.05, 0.06, 0.1, 0.02), 0, 0, 0);
    const upper = new THREE.Group();
    const housing1 = new THREE.Mesh(roundedBox(0.2, 0.46, 0.17, 0.05), blackGloss);
    housing1.position.set(side * 0.34, 0, 0);
    upper.add(housing1);
    const glass1 = new THREE.Mesh(plane(0.16, 0.4), std({ color: 0x8a9aa8, metalness: 1, roughness: 0.05 }));
    glass1.position.set(side * 0.34, 0, -0.088);
    glass1.rotation.y = Math.PI;
    upper.add(glass1);
    const housing2 = new THREE.Mesh(roundedBox(0.2, 0.28, 0.17, 0.05), blackGloss);
    housing2.position.set(side * 0.34, -0.4, 0);
    upper.add(housing2);
    const glass2 = new THREE.Mesh(plane(0.16, 0.22), std({ color: 0x8a9aa8, metalness: 1, roughness: 0.05 }));
    glass2.position.set(side * 0.34, -0.4, -0.088);
    glass2.rotation.y = Math.PI;
    upper.add(glass2);
    // кронштейны
    const br = new GeoBuilder();
    br.add(roundedBox(0.4, 0.05, 0.1, 0.02), side * 0.17, 0.12, 0.0);
    br.add(roundedBox(0.4, 0.05, 0.1, 0.02), side * 0.17, -0.34, 0.0);
    upper.add(new THREE.Mesh(br.build(), armMat));
    upper.position.set(side * (W / 2 + 0.02), winY1 - 0.12, zf - 0.12);
    upper.rotation.y = side * -0.05;
    cab.add(upper);
    // поворотник на зеркале
    const mi = new THREE.Mesh(roundedBox(0.16, 0.04, 0.02, 0.01), std({ color: 0x3a2006, emissive: 0xff8a10, emissiveIntensity: 0 }));
    mi.position.set(side * 0.34, -0.16, 0.09);
    upper.add(mi);
    if (!cab.userData.mirrorInd) cab.userData.mirrorInd = [];
    cab.userData.mirrorInd.push(mi.material);
  }

  // ---------- передок: решётка, фары, бампер
  const faceZ = zf + 0.03;
  const grilleTop = winBot - 0.16, grilleBot = hoodY + 0.32;
  const grilleW = def.id === 'karst' ? 1.9 : def.id === 'nordvik' ? 1.7 : 1.78;
  const grille = new THREE.Mesh(roundedBox(grilleW, grilleTop - grilleBot + 0.5, 0.1, 0.06), blackGloss);
  grille.position.set(0, (grilleTop + grilleBot - 0.3) / 2, faceZ - 0.06);
  cab.add(grille);
  const meshG = new THREE.Mesh(plane(grilleW * 0.94, grilleTop - grilleBot + 0.42), grilleMat);
  meshG.position.set(0, (grilleTop + grilleBot - 0.3) / 2, faceZ);
  cab.add(meshG);
  // горизонтальные планки
  const slats = new GeoBuilder();
  const nSlats = def.id === 'karst' ? 4 : def.id === 'nordvik' ? 6 : 5;
  for (let i = 0; i < nSlats; i++) {
    const y = lerp(grilleBot - 0.12, grilleTop - 0.05, i / (nSlats - 1));
    slats.add(roundedBox(grilleW * 0.92, 0.045, 0.05, 0.015), 0, y, faceZ + 0.02);
  }
  cab.add(new THREE.Mesh(slats.build(), def.id === 'karst' ? black : chrome));
  // логотип — оригинальная эмблема (щит с буквой)
  const logoTex = makeLogoTexture(def.brand);
  const logo = new THREE.Mesh(plane(0.42, 0.13), new THREE.MeshBasicMaterial({ map: logoTex, transparent: true, color: 0xffffff }));
  logo.position.set(0, grilleTop + 0.12, faceZ + 0.012);
  cab.add(logo);
  // фары
  const lamps = [];
  const lampStyle = def.id === 'karst' ? 'angle' : def.id === 'nordvik' ? 'nordvik' : 'vela';
  for (const side of [-1, 1]) {
    const lu = headlampUnit(assets, 0.42, 0.26, lampStyle);
    lu.position.set(side * (W / 2 - 0.36), hoodY + 0.06, faceZ + 0.0);
    lu.rotation.y = side * 0.14;
    cab.add(lu);
    lamps.push(lu);
    // ПТФ в бампере
    const fog = new THREE.Mesh(roundedBox(0.3, 0.1, 0.05, 0.03), std({ color: 0xffffff, emissive: 0xfff0d0, emissiveIntensity: 0 }));
    fog.position.set(side * (W / 2 - 0.4), hoodY - 0.25, zf + 0.16);
    cab.add(fog);
    if (!cab.userData.fogs) cab.userData.fogs = [];
    cab.userData.fogs.push(fog.material);
  }
  // LED-полоса под стеклом (VELA/NORDVIK)
  let lightBar = null;
  if (def.id !== 'karst') {
    lightBar = new THREE.Mesh(roundedBox(W - 0.5, 0.035, 0.04, 0.015), std({ color: 0xffffff, emissive: 0xf4f8ff, emissiveIntensity: 2.0 }));
    lightBar.position.set(0, winBot - 0.1, faceZ + 0.03);
    cab.add(lightBar);
  }
  // номерной знак
  const plate = new THREE.Mesh(plane(0.52, 0.11), std({ map: T.plate, roughness: 0.5 }));
  plate.position.set(0, hoodY - 0.24, zf + 0.165);
  cab.add(plate);
  // буксировочные проушины, дефлекторы
  const tow = new GeoBuilder();
  tow.add(box(0.12, 0.12, 0.12), -0.55, hoodY - 0.4, zf + 0.05);
  tow.add(box(0.12, 0.12, 0.12), 0.55, hoodY - 0.4, zf + 0.05);
  cab.add(new THREE.Mesh(tow.build(), black));
  // противосолнечный козырёк с подсветкой
  const visorLights = [];
  if (C.roof !== 'flat') {
    for (const sx2 of [-0.85, 0, 0.85]) {
      const vl = new THREE.Mesh(roundedBox(0.2, 0.07, 0.06, 0.02), std({ color: 0xffffff, emissive: 0xfff4dc, emissiveIntensity: 0.0 }));
      vl.position.set(sx2, gTop + 0.2, zf - 0.03);
      cab.add(vl);
      visorLights.push(vl);
    }
  }

  // ---------- дворники
  const wipers = new THREE.Group();
  const wiperArms = [];
  for (const side of [1, -1]) {
    const piv = new THREE.Group();
    piv.position.set(side * 0.72, winBot + 0.03, glassZ0 + 0.03);
    const arm = new THREE.Group();
    const armM = new THREE.Mesh(roundedBox(0.025, 0.6, 0.02, 0.008), black);
    armM.position.y = 0.3;
    arm.add(armM);
    const blade = new THREE.Mesh(roundedBox(0.03, 0.55, 0.03, 0.01), rubber);
    blade.position.set(0.02, 0.42, 0.012);
    arm.add(blade);
    piv.add(arm);
    piv.rotation.x = -0.12;
    wipers.add(piv);
    wiperArms.push({ piv, arm, side });
  }
  cab.add(wipers);

  // ---------- комплектация гаража
  const extras = buildExtras(assets, def, custom, { cab, zf, W, hoodY, C });

  // ---------- грязь и мелкие детали
  const mudTex = T.mud;
  // брызговики за передними колёсами
  for (const side of [-1, 1]) {
    const mg = new THREE.Mesh(plane(0.42, 0.42), std({ color: 0x0c0c0d, roughness: 0.95, side: THREE.DoubleSide }));
    mg.position.set(side * (W / 2 - 0.22), 0.32, archC.z - archC.r - 0.02);
    mg.rotation.y = Math.PI / 2;
    g.add(mg);
  }
  // антенны на крыше
  const ant = new GeoBuilder();
  ant.add(cyl(0.008, 0.012, 0.7, 5), -0.9, C.roofY + 0.55, zf - 0.6);
  ant.add(sphere(0.03, 6, 4), -0.9, C.roofY + 0.2, zf - 0.6);
  cab.add(new THREE.Mesh(ant.build(), black));

  // голова водителя (видна снаружи через стекло; в виде из кабины скрыта)
  if (!opts.noDriver) {
    const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.125, 14, 10), std({ color: 0xc99a78, roughness: 0.6 }));
    helmet.scale.set(0.9, 1.1, 1.0);
    helmet.position.set(0.56, 2.27, C.len - 1.22);
    const hair = new THREE.Mesh(new THREE.SphereGeometry(0.13, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), std({ color: 0x2a211b, roughness: 0.9 }));
    hair.position.set(0.56, 2.29, C.len - 1.24);
    const shoulders = new THREE.Mesh(roundedBox(0.5, 0.22, 0.26, 0.1), std({ color: 0x1e2a3a, roughness: 0.95 }));
    shoulders.position.set(0.56, 2.02, C.len - 1.2);
    const dh = new THREE.Group();
    dh.add(helmet, hair, shoulders);
    cab.add(dh);
    g.userData.driverHead = dh;
  }
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  ws.castShadow = false; ws.renderOrder = 3;
  sw_setShadow(g);

  g.userData = {
    def, custom, cab, wheels, steers, wiperArms, lamps, lightBar, visorLights, tailMat, paint, paintPlain, glass,
    extras, hoses, saddleY, saddleZ, zAxF, zAxR, rearZs,
    mirrorInd: cab.userData.mirrorInd, fogs: cab.userData.fogs,
    dims: { W, L, zf, zb, hoodY, sillY, winBot, wsTop, gTop, front: zf + 0.2, rear: zAxR + 1.3 },
  };
  return g;
}

function sw_setShadow(g) {
  // стёкла не отбрасывают тень
  g.traverse((o) => { if (o.isMesh && o.material && o.material.transparent) o.castShadow = false; });
}

function makeLogoTexture(brand) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 160;
  const x = c.getContext('2d');
  x.clearRect(0, 0, 512, 160);
  // эмблема: шеврон в кольце + название
  x.strokeStyle = '#e8edf2'; x.fillStyle = '#e8edf2'; x.lineWidth = 8;
  x.beginPath(); x.arc(70, 80, 52, 0, Math.PI * 2); x.stroke();
  x.beginPath(); x.moveTo(40, 100); x.lineTo(70, 40); x.lineTo(100, 100); x.lineTo(70, 82); x.closePath(); x.fill();
  x.font = 'bold 86px DejaVu Sans, Arial, sans-serif';
  x.textBaseline = 'middle';
  x.fillText(brand, 140, 86);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function buildExtras(assets, def, custom, ctx) {
  const g = new THREE.Group();
  const { cab, zf, W, hoodY, C } = ctx;
  const chrome = std({ color: 0xe6eaee, roughness: 0.14, metalness: 1.0 });
  const black = std({ color: 0x0c0d0f, roughness: 0.5, metalness: 0.3 });
  const out = {};
  // дополнительные фары на крыше и в бампере
  if (custom.extraLights) {
    const eb = new GeoBuilder();
    const lights = [];
    for (const x of [-0.6, -0.2, 0.2, 0.6]) {
      const housing = new THREE.Mesh(cyl(0.1, 0.1, 0.12, 12).rotateX(Math.PI / 2), black);
      housing.position.set(x, C.roofY + (C.roof === 'flat' ? 0.2 : 0.02) + 0.05, zf - 0.25);
      g.add(housing);
      const lens = new THREE.Mesh(new THREE.CircleGeometry(0.085, 14), std({ color: 0xffffff, emissive: 0xfff4dc, emissiveIntensity: 0.0 }));
      lens.position.set(x, housing.position.y, zf - 0.19);
      g.add(lens);
      lights.push(lens);
    }
    out.extraLights = lights;
    // дополнительные «противотуманки» в бампере
    for (const x of [-1.05, 1.05]) {
      const housing = new THREE.Mesh(cyl(0.09, 0.09, 0.1, 12).rotateX(Math.PI / 2), black);
      housing.position.set(x, hoodY - 0.22, zf + 0.2);
      g.add(housing);
      const lens = new THREE.Mesh(new THREE.CircleGeometry(0.075, 12), std({ color: 0xffffff, emissive: 0xfff0d0, emissiveIntensity: 0.0 }));
      lens.position.set(x, hoodY - 0.22, zf + 0.255);
      g.add(lens);
      lights.push(lens);
    }
  }
  // защитная дуга (кенгурятник)
  if (custom.bullbar) {
    const pts = [[-1.1, hoodY - 0.5, zf + 0.32], [-1.2, hoodY + 0.1, zf + 0.4], [-0.9, hoodY + 0.42, zf + 0.42], [0, hoodY + 0.46, zf + 0.42], [0.9, hoodY + 0.42, zf + 0.42], [1.2, hoodY + 0.1, zf + 0.4], [1.1, hoodY - 0.5, zf + 0.32]];
    const bb = new THREE.Mesh(tubeAlong(pts, 0.035, 8, 40), chrome);
    g.add(bb);
    const pts2 = [[-1.1, hoodY - 0.3, zf + 0.36], [0, hoodY - 0.32, zf + 0.4], [1.1, hoodY - 0.3, zf + 0.36]];
    g.add(new THREE.Mesh(tubeAlong(pts2, 0.03, 8, 20), chrome));
  }
  // проблесковые маячки
  if (custom.beacons) {
    out.beacons = [];
    const roofY = C.roofY + (C.roof === 'flat' ? 0.15 : 0.28);
    for (const x of [-0.75, 0.75]) {
      const base = new THREE.Mesh(cyl(0.08, 0.09, 0.05, 12), black);
      base.position.set(x, roofY + 0.02, zf - 0.55);
      g.add(base);
      const dome = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.085, 0.16, 14), std({ color: 0xff8a00, emissive: 0xff7a00, emissiveIntensity: 0.4, transparent: true, opacity: 0.85, roughness: 0.2 }));
      dome.position.set(x, roofY + 0.12, zf - 0.55);
      g.add(dome);
      out.beacons.push(dome.material);
    }
  }
  cab.add(g);
  out.group = g;
  return out;
}

// ----------------------------------------------------------------------------------- полуприцепы
function buildTrailer(assets, typeId, opts = {}) {
  const M = assets.m, T = assets.tex;
  const def = TRAILERS.find((t) => t.id === typeId) || TRAILERS[0];
  const g = new THREE.Group();
  const W = 2.55;
  const len = def.len;
  const bedY = 1.22; // высота рамы (опорная площадка)
  const frameMat = std({ map: T.metalWorn, color: 0x202226, roughness: 0.7, metalness: 0.3 });
  const alu = std({ color: 0xcfd3d7, roughness: 0.35, metalness: 0.9 });
  const dark = std({ color: 0x101113, roughness: 0.6, metalness: 0.3 });
  const rub = std({ color: 0x0b0b0c, roughness: 0.95 });
  const bodyCol = opts.color != null ? opts.color : 0xd9dde1;
  const paint = patchDirt(std({ color: bodyCol, roughness: 0.5, metalness: 0.25 }), 0.5);
  const res = { wheels: [], tail: [], ind: [] };
  // рама
  const fr = new GeoBuilder();
  for (const sx of [-0.45, 0.45]) fr.add(roundedBox(0.1, 0.26, len - 0.3, 0.02), sx, bedY - 0.13, -len / 2 + 0.15);
  for (let k = 0; k <= 8; k++) fr.add(box(0.9, 0.12, 0.08), 0, bedY - 0.13, -0.3 - k * (len - 0.6) / 8);
  // опорная плита под шкворень (спереди) — идёт в сторону тягача (+Z)
  fr.add(box(2.3, 0.06, 3.2), 0, bedY - 0.02, -1.6);
  // опорные ноги
  for (const sx of [-0.85, 0.85]) { fr.add(roundedBox(0.12, 0.95, 0.14, 0.02), sx, bedY - 0.52, -4.6); fr.add(box(0.22, 0.05, 0.22), sx, bedY - 1.0, -4.6); }
  // задний противоподкатный брус
  fr.add(roundedBox(2.3, 0.16, 0.1, 0.02), 0, 0.5, -len + 0.05);
  fr.add(box(0.12, 0.5, 0.1), -0.9, 0.76, -len + 0.08); fr.add(box(0.12, 0.5, 0.1), 0.9, 0.76, -len + 0.08);
  g.add(new THREE.Mesh(fr.build(), frameMat));
  // оси (три) у задней части
  const zAx = [];
  const axleZ0 = -len + 1.9;
  for (let k = 0; k < def.wheels; k++) zAx.push(axleZ0 + k * 1.31);
  const R = 0.5, TW = 0.3;
  const axg = new GeoBuilder();
  for (const z of zAx) {
    axg.add(cyl(0.1, 0.1, 2.0, 10), 0, R, z, 0, 0, Math.PI / 2);
    axg.add(box(1.8, 0.16, 0.1), 0, R + 0.05, z + 0.25);
    for (const side of [-1, 1]) {
      const pivot = new THREE.Group();
      pivot.position.set(side * (W / 2 - TW / 2 - 0.02), R, z);
      const spin = new THREE.Group();
      pivot.add(spin);
      const w = buildWheel(assets, R, TW, opts.disc || 'alloy', side);
      spin.add(w);
      g.add(pivot);
      res.wheels.push({ pivot, spin, z, side });
      // крыло
      const arc = new THREE.CylinderGeometry(R + 0.09, R + 0.09, 1.2, 12, 1, true, -Math.PI * 0.5, Math.PI);
      const fw = new THREE.Mesh(arc, std({ color: 0x141518, roughness: 0.6, side: THREE.DoubleSide }));
      fw.rotation.z = side > 0 ? -Math.PI / 2 : Math.PI / 2;
      fw.position.set(side * (W / 2 - 0.17), R, z);
      g.add(fw);
    }
  }
  g.add(new THREE.Mesh(axg.build(), frameMat));
  // брызговики
  for (const side of [-1, 1]) {
    const mg = new THREE.Mesh(box(0.6, 0.5, 0.02), rub);
    mg.position.set(side * (W / 2 - 0.33), 0.3, zAx[0] - 0.75);
    g.add(mg);
  }
  // габаритные огни по бокам
  const sideMat = std({ color: 0x3a2006, emissive: 0xff8a10, emissiveIntensity: 0.2 });
  const sb = new GeoBuilder();
  for (let k = 0; k < 5; k++) for (const side of [-1, 1]) sb.add(box(0.03, 0.05, 0.12), side * (W / 2 + 0.01), bedY - 0.14, -1.5 - k * (len - 3) / 4);
  const sm = new THREE.Mesh(sb.build(), sideMat);
  g.add(sm);
  res.sideMarker = sideMat;
  // задние фонари
  const tailMat = std({ color: 0x3a0505, emissive: 0xff1a10, emissiveIntensity: 0.1, roughness: 0.3 });
  const indL = std({ color: 0x3a2006, emissive: 0xff8a10, emissiveIntensity: 0 });
  const indR = std({ color: 0x3a2006, emissive: 0xff8a10, emissiveIntensity: 0 });
  const revMat = std({ color: 0x2a2a2a, emissive: 0xffffff, emissiveIntensity: 0 });
  for (const side of [-1, 1]) {
    const housing = new THREE.Mesh(roundedBox(0.5, 0.14, 0.06, 0.02), dark);
    housing.position.set(side * 0.98, 0.85, -len - 0.02);
    g.add(housing);
    const t1 = new THREE.Mesh(box(0.18, 0.1, 0.02), tailMat);
    t1.position.set(side * 0.82, 0.85, -len - 0.06); g.add(t1);
    const t2 = new THREE.Mesh(box(0.1, 0.1, 0.02), side < 0 ? indL : indR);
    t2.position.set(side * 1.02, 0.85, -len - 0.06); g.add(t2);
    const t3 = new THREE.Mesh(box(0.12, 0.1, 0.02), revMat);
    t3.position.set(side * 1.16, 0.85, -len - 0.06); g.add(t3);
    // треугольники и светоотражатели
    const tri = new THREE.Mesh(new THREE.CircleGeometry(0.1, 3), std({ color: 0xb01812, roughness: 0.4, emissive: 0x300000 }));
    tri.position.set(side * 0.6, 0.9, -len - 0.03);
    tri.rotation.z = Math.PI;
    g.add(tri);
  }
  res.tailMat = tailMat; res.indL = indL; res.indR = indR; res.revMat = revMat;
  // полоса светоотражающей плёнки сзади
  const stripe = new THREE.Mesh(box(2.4, 0.08, 0.02), std({ color: 0xa8141a, roughness: 0.35, emissive: 0x200000 }));
  stripe.position.set(0, bedY + 0.02, -len - 0.03);
  if (typeId !== 'tanker') g.add(stripe);

  // ------------- кузов по типу
  const H = 2.85; // высота тента
  if (typeId === 'curtain') {
    const tarpMat = std({ map: T.tarp, normalMap: T.tarpN, color: opts.color != null ? opts.color : 0x2a3a55, roughness: 0.85, metalness: 0.0 });
    tarpMat.map.repeat.set(6, 1); tarpMat.normalMap.repeat.set(6, 1);
    tarpMat.map.wrapS = tarpMat.map.wrapT = THREE.RepeatWrapping;
    // тент: боковины со складками (волнистая поверхность)
    const bl = len - 0.4;
    for (const side of [-1, 1]) {
      const pg = new THREE.PlaneGeometry(bl, H, Math.floor(bl * 4), 6);
      const pos = pg.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i), y = pos.getY(i);
        const fold = Math.sin(x * 3.1) * 0.012 + Math.sin(x * 7.3 + y * 2) * 0.006 + Math.sin(x * 1.3) * 0.02;
        pos.setZ(i, fold + Math.sin((y / H + 0.5) * Math.PI) * 0.03);
      }
      pg.computeVertexNormals();
      const pm = new THREE.Mesh(pg, tarpMat);
      pm.rotation.y = side > 0 ? Math.PI / 2 : -Math.PI / 2;
      pm.position.set(side * (W / 2 - 0.02), bedY + H / 2, -len / 2);
      g.add(pm);
    }
    // крыша тента (слегка выпуклая)
    const rg = new THREE.PlaneGeometry(bl, W, 20, 4);
    const rp = rg.attributes.position;
    for (let i = 0; i < rp.count; i++) rp.setZ(i, (1 - Math.pow(rp.getY(i) / (W / 2), 2)) * 0.05);
    rg.computeVertexNormals();
    const roof = new THREE.Mesh(rg, tarpMat);
    roof.rotation.x = -Math.PI / 2;
    roof.position.set(0, bedY + H, -len / 2);
    g.add(roof);
    // передняя стенка
    const fw = new THREE.Mesh(roundedBox(W, H, 0.06, 0.02), paint);
    fw.position.set(0, bedY + H / 2, -0.22);
    g.add(fw);
    // задние ворота
    const doorG = new GeoBuilder();
    for (const sx of [-0.6, 0.6]) {
      doorG.add(roundedBox(1.18, H, 0.06, 0.02), sx, bedY + H / 2, -len + 0.1);
    }
    g.add(new THREE.Mesh(doorG.build(), std({ map: T.metalCorr, normalMap: T.metalCorrN, color: 0xdfe3e7, roughness: 0.45, metalness: 0.5 })));
    // стойка-каркас, ремни, люверсы
    const trim = new GeoBuilder();
    for (const sx of [-1, 1]) {
      trim.add(box(0.06, 0.1, len), sx * (W / 2 + 0.0), bedY + 0.03, -len / 2);
      trim.add(box(0.06, 0.08, len), sx * (W / 2 + 0.0), bedY + H - 0.02, -len / 2);
      trim.add(box(0.1, H + 0.1, 0.1), sx * (W / 2 - 0.02), bedY + H / 2, -len + 0.08);
      trim.add(box(0.1, H + 0.1, 0.1), sx * (W / 2 - 0.02), bedY + H / 2, -0.15);
    }
    g.add(new THREE.Mesh(trim.build(), alu));
    const buckles = new GeoBuilder();
    for (let k = 0; k < 22; k++) for (const side of [-1, 1]) buckles.add(box(0.04, 0.07, 0.05), side * (W / 2 + 0.03), bedY + 0.1, -0.6 - k * (len - 1.2) / 21);
    g.add(new THREE.Mesh(buckles.build(), alu));
    // баннер с названием (оригинальная ливрея)
    const banner = new THREE.Mesh(plane(3.2, 0.8), std({ map: T.logo, transparent: true, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -2 }));
    for (const side of [-1, 1]) {
      const b = banner.clone();
      b.rotation.y = side > 0 ? Math.PI / 2 : -Math.PI / 2;
      b.position.set(side * (W / 2 + 0.06), bedY + H * 0.55, -len * 0.5);
      g.add(b);
    }
    const rearLogo = new THREE.Mesh(plane(1.3, 0.34), std({ map: T.logo, transparent: true, roughness: 0.8 }));
    rearLogo.position.set(0, bedY + H * 0.55, -len + 0.04);
    rearLogo.rotation.y = Math.PI;
    g.add(rearLogo);
    res.load = { type: 'curtain', mass: 18000 };
  } else if (typeId === 'tanker') {
    const r = 1.18, tl = len - 1.3;
    const tankGeo = new THREE.CapsuleGeometry(r, tl - 2 * r + 0.6, 10, 24);
    tankGeo.rotateX(Math.PI / 2);
    tankGeo.scale(1.0, 0.94, 1);
    const tm = new THREE.Mesh(tankGeo, std({ color: 0xd8dde2, metalness: 0.9, roughness: 0.3 }));
    tm.position.set(0, bedY + r + 0.08, -len / 2);
    g.add(tm);
    const bands = new GeoBuilder();
    for (let k = 0; k < 4; k++) bands.add(new THREE.TorusGeometry(r + 0.012, 0.03, 6, 28), 0, bedY + r + 0.08, -len * 0.2 - k * len * 0.2, 0, 0, 0, 1, 0.94, 1);
    g.add(new THREE.Mesh(bands.build(), alu));
    // люки, лестница, ящики, надпись «огнеопасно»
    const hats = new GeoBuilder();
    for (let k = 0; k < 3; k++) hats.add(cyl(0.3, 0.3, 0.18, 14), 0, bedY + r * 1.94 + 0.14, -len * 0.3 - k * len * 0.2);
    g.add(new THREE.Mesh(hats.build(), alu));
    const walkway = new THREE.Mesh(box(0.7, 0.04, len * 0.7), std({ map: T.metalWorn, color: 0x9aa0a6, metalness: 0.7, roughness: 0.5 }));
    walkway.position.set(0, bedY + r * 1.94 + 0.02, -len / 2);
    g.add(walkway);
    const lad = new GeoBuilder();
    for (let y = 0.9; y < bedY + r * 1.9; y += 0.3) lad.add(box(0.4, 0.03, 0.03), 0.5, y, -len + 0.35);
    lad.add(box(0.03, 2.9, 0.03), 0.28, bedY + 0.5, -len + 0.35); lad.add(box(0.03, 2.9, 0.03), 0.72, bedY + 0.5, -len + 0.35);
    g.add(new THREE.Mesh(lad.build(), alu));
    // «нефтебаза»: оранжевые таблички знака опасности
    const placard = std({ color: 0xd96a10, roughness: 0.5 });
    for (const side of [-1, 1]) {
      const p = new THREE.Mesh(plane(0.4, 0.3), placard);
      p.rotation.y = side > 0 ? Math.PI / 2 : -Math.PI / 2;
      p.position.set(side * (r + 0.02), bedY + r, -len * 0.5);
      g.add(p);
    }
    const rear = new THREE.Mesh(plane(0.6, 0.45), placard);
    rear.position.set(0, bedY + r, -len + 0.02);
    rear.rotation.y = Math.PI;
    g.add(rear);
    const boxes = new GeoBuilder();
    boxes.add(roundedBox(0.5, 0.6, 1.4, 0.04), 0.95, 0.85, -len * 0.45);
    boxes.add(roundedBox(0.5, 0.6, 1.4, 0.04), -0.95, 0.85, -len * 0.45);
    g.add(new THREE.Mesh(boxes.build(), alu));
    res.load = { type: 'tanker', mass: 24000 };
  } else if (typeId === 'container') {
    const cl = 12.19, ch = 2.59;
    const cont = new THREE.Mesh(box(2.44, ch, cl), std({ map: T.metalCorr, normalMap: T.metalCorrN, color: opts.containerColor != null ? opts.containerColor : 0xa8432e, roughness: 0.6, metalness: 0.35 }));
    cont.position.set(0, bedY + 0.12 + ch / 2, -len / 2 + 0.1);
    g.add(cont);
    // угловой каркас и двери
    const cg = new GeoBuilder();
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) cg.add(box(0.16, ch + 0.04, 0.16), sx * 1.14, bedY + 0.12 + ch / 2, -len / 2 + 0.1 + sz * (cl / 2 - 0.07));
    for (const yy of [bedY + 0.16, bedY + 0.08 + ch]) for (const side of [-1, 1]) cg.add(box(0.14, 0.16, cl), side * 1.15, yy, -len / 2 + 0.1);
    g.add(new THREE.Mesh(cg.build(), std({ color: opts.containerColor != null ? opts.containerColor : 0x8a3a2a, roughness: 0.6, metalness: 0.4 })));
    // двери и запоры
    const locks = new GeoBuilder();
    for (const x of [-0.9, -0.35, 0.35, 0.9]) locks.add(cyl(0.025, 0.025, ch - 0.3, 6), x, bedY + 0.12 + ch / 2, -len / 2 + 0.1 - cl / 2 - 0.03);
    g.add(new THREE.Mesh(locks.build(), alu));
    const dl = new THREE.Mesh(box(0.02, ch - 0.1, 0.02), dark);
    dl.position.set(0, bedY + 0.12 + ch / 2, -len / 2 + 0.1 - cl / 2 - 0.02);
    g.add(dl);
    const logo = new THREE.Mesh(plane(4.0, 1.0), std({ map: T.logo, transparent: true, roughness: 0.7 }));
    for (const side of [-1, 1]) {
      const l = logo.clone();
      l.rotation.y = side > 0 ? Math.PI / 2 : -Math.PI / 2;
      l.position.set(side * 1.23, bedY + ch * 0.6, -len * 0.5);
      g.add(l);
    }
    res.load = { type: 'container', mass: 22000 };
  } else {
    // низкорамная платформа: передний «гусак» и пониженная грузовая площадка
    const lowY = bedY - 0.35;
    const deck = new THREE.Mesh(roundedBox(2.5, 0.24, len - 3.6, 0.03), std({ map: T.wood, color: 0x9a8a74, roughness: 0.85 }));
    deck.position.set(0, lowY, -3.4 - (len - 3.6) / 2);
    g.add(deck);
    const gooseneck = new THREE.Mesh(roundedBox(2.5, 0.4, 3.4, 0.04), paint);
    gooseneck.position.set(0, bedY + 0.2, -1.75);
    g.add(gooseneck);
    // аппарели сзади (подняты)
    const ramps = new GeoBuilder();
    for (const sx of [-0.75, 0.75]) ramps.add(roundedBox(1.1, 2.2, 0.14, 0.03), sx, lowY + 1.05, -len + 0.15);
    g.add(new THREE.Mesh(ramps.build(), std({ map: T.metalWorn, color: 0x4a4f56, roughness: 0.6, metalness: 0.6 })));
    // стойки по краям, цепи, крепления
    const st = new GeoBuilder();
    for (let k = 0; k < 6; k++) for (const side of [-1, 1]) st.add(box(0.1, 0.5, 0.1), side * 1.2, lowY + 0.37, -4.0 - k * 1.5);
    g.add(new THREE.Mesh(st.build(), std({ map: T.metalWorn, color: 0x3a3d42, roughness: 0.7, metalness: 0.5 })));
    // колёса прицепа уходят выше: платформа ниже осей -> колёса стоят за площадкой
    res.load = { type: 'flatbed', mass: 9000 };
  }
  // задний номер
  const plate = new THREE.Mesh(plane(0.52, 0.11), std({ map: T.plate, roughness: 0.5 }));
  plate.position.set(0, 0.6, -len - 0.05);
  plate.rotation.y = Math.PI;
  g.add(plate);
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  g.userData = { def, len, bedY, res };
  return g;
}

Object.assign(EH, { buildWheel, buildTractor, buildTrailer, TRUCKS, PAINTS, DISCS, TRAILERS, DEFAULT_CUSTOM, ACCESSORY_SETS, TRAILER_PAINTS, INTERIOR_COLORS, TRUCK_LENGTHS });
})();

// ===== cabin.js =====
(function(){
// Кабина: интерьер трёх тягачей, приборы, навигатор, руль с руками водителя, зеркала.
// Камера водителя строится строго по ТЗ: на уровне глаз, на продольной оси кресла, прямо за центром руля.
const THREE = EH.THREE;
const { GeoBuilder, roundedBox, pillowBox, tubeAlong, box, cyl, sphere, plane, enableShadows } = EH;
const { clamp, lerp, damp, TAU } = EH;
const CABIN_L = 1; // слой: интерьер виден только основной камере

// Параметры посадки для каждого тягача. Всё — в системе координат кабины (x влево, z вперёд от задней стенки, y от земли).
const CABIN_SPECS = {
  vela: {
    seatX: 0.56, eyeY: 2.36, eyeZ: 1.30, wheelX: 0.56, wheelY: 2.08, wheelZ: 1.80, wheelR: 0.235, wheelTilt: 26,
    dashTop: 1.86, dashFrontZ: 2.12, wsBotY: 1.74, wsBotZ: 2.27, wsTopY: 2.5, wsTopZ: 2.23, floorY: 1.1, roofY: 2.66,
    width: 2.44, depth: 2.38, dashStyle: 'wrap', trim: 0x9aa3ad, dial: 'dual', screen: 'landscape', headliner: 0x5b5f66,
  },
  karst: {
    seatX: 0.57, eyeY: 2.46, eyeZ: 1.20, wheelX: 0.57, wheelY: 2.05, wheelZ: 1.67, wheelR: 0.25, wheelTilt: 33,
    dashTop: 1.95, dashFrontZ: 1.92, wsBotY: 1.82, wsBotZ: 2.03, wsTopY: 2.42, wsTopZ: 1.99, floorY: 1.12, roofY: 2.78,
    width: 2.46, depth: 2.08, dashStyle: 'flat', trim: 0x4d5054, dial: 'classic', screen: 'portrait', headliner: 0x3f4042,
  },
  nordvik: {
    seatX: 0.57, eyeY: 2.40, eyeZ: 1.50, wheelX: 0.57, wheelY: 2.14, wheelZ: 2.04, wheelR: 0.228, wheelTilt: 22,
    dashTop: 1.90, dashFrontZ: 2.4, wsBotY: 1.78, wsBotZ: 2.5, wsTopY: 2.56, wsTopZ: 2.42, floorY: 1.1, roofY: 2.72,
    width: 2.46, depth: 2.62, dashStyle: 'wide', trim: 0xb9a98e, dial: 'digital', screen: 'wide', headliner: 0x6a665e,
  },
};

const std = (o) => new THREE.MeshStandardMaterial(o);

class Cabin {
  constructor(game, assets, truckDef, custom) {
    this.game = game;
    this.assets = assets;
    this.def = truckDef;
    this.spec = CABIN_SPECS[truckDef.id];
    this.custom = custom;
    this.group = new THREE.Group();       // крепится к кабине тягача
    this.camLocal = new THREE.Vector3(); // положение камеры в системе кабины
    this.lookLocal = new THREE.Vector3();
    this.yaw = 0; this.pitch = 0; this.yawT = 0; this.pitchT = 0;
    this.zoom = 1; this.zoomT = 1;
    this.eyeOffset = new THREE.Vector3();
    this.visible = false;
    this.sway = new THREE.Vector3();
    this.wiperPhase = 0;
    this.blinkPhase = 0;
    this.build();
  }

  build() {
    const S = this.spec, T = this.assets.tex, M = this.assets.m;
    const g = this.group;
    const W = S.width, hw = W / 2;
    const style = this.def.id;
    const interiorColor = this.custom.interiorColor != null ? this.custom.interiorColor : 0x2a2d33;
    const plastic = std({ map: T.plastic, normalMap: T.plasticN, color: new THREE.Color(interiorColor).multiplyScalar(2.2), roughness: 0.82, metalness: 0.05, normalScale: new THREE.Vector2(0.6, 0.6) });
    const plasticDark = std({ map: T.plastic, normalMap: T.plasticN, color: 0x8a8d92, roughness: 0.8 });
    const trimMat = std({ color: S.trim, roughness: style === 'nordvik' ? 0.55 : 0.4, metalness: style === 'nordvik' ? 0.05 : 0.85, map: style === 'nordvik' ? T.wood : null });
    const rubber = std({ color: 0x0b0b0c, roughness: 0.9 });
    const fabric = std({ map: T.leather, color: 0x6b6f76, roughness: 1.0 });
    const leather = std({ map: T.leather, normalMap: T.leatherN, roughness: 0.62, color: 0xffffff, normalScale: new THREE.Vector2(1.2, 1.2) });
    const chrome = std({ color: 0xe4e8ec, roughness: 0.18, metalness: 1.0 });
    const headliner = std({ color: S.headliner, roughness: 1.0 });
    this.mats = { plastic, plasticDark, trimMat, rubber, fabric, leather, chrome, headliner };

    const zf = S.depth;          // передняя плоскость кабины
    const zb = 0.0;
    const wsTilt = Math.atan2(S.wsTopZ - S.wsBotZ, S.wsTopY - S.wsBotY); // наклон стекла

    // ---------- лобовое стекло (прозрачное, с лёгким тонированием и отражением неба)
    {
      const dy = S.wsTopY - S.wsBotY, dz = S.wsTopZ - S.wsBotZ;
      const L = Math.hypot(dy, dz);
      const wsMat = new THREE.MeshPhysicalMaterial({ color: 0xcfdde8, transparent: true, opacity: 0.12, roughness: 0.04, metalness: 0.0, envMapIntensity: 1.0, depthWrite: false, side: THREE.DoubleSide });
      const ws = new THREE.Mesh(plane(W - 0.42, L), wsMat);
      ws.position.set(0, (S.wsTopY + S.wsBotY) / 2, (S.wsTopZ + S.wsBotZ) / 2);
      ws.rotation.x = Math.atan2(dz, dy);
      ws.renderOrder = 5;
      g.add(ws);
      this.windshield = ws;
    }

    // ---------- пол и центральный тоннель
    const floor = new THREE.Mesh(roundedBox(W - 0.12, 0.06, zf - 0.1, 0.02), std({ map: T.plastic, color: 0x4a4d52, roughness: 1.0 }));
    floor.position.set(0, S.floorY, zf / 2);
    g.add(floor);
    const tunnel = new THREE.Mesh(roundedBox(0.5, 0.34, zf - 1.0, 0.08), plasticDark);
    tunnel.position.set(0, S.floorY + 0.15, zf / 2 - 0.2);
    g.add(tunnel);

    // ---------- передняя панель (торпедо)
    const dash = new THREE.Group();
    g.add(dash);
    const dW = W - 0.16;
    const dz0 = S.dashFrontZ;          // передний край (у стекла)
    const dashDepth = style === 'karst' ? 0.78 : style === 'nordvik' ? 0.8 : 0.66;
    const dashLen = dz0 - dashDepth;   // задний край (к водителю)
    // основной корпус: экструзия бокового профиля по ширине
    const prof = [];
    const yF = S.wsBotY + 0.02, yR = S.dashTop - 0.2;
    prof.push([dz0 + 0.1, S.floorY + 0.1]);
    prof.push([dz0 + 0.1, yF + 0.06]);
    prof.push([dz0 - 0.02, yF + 0.09]);
    if (style === 'wrap' || style === 'wide') {
      // плавный скат к водителю с «полкой»
      prof.push([dz0 - 0.28, S.dashTop + 0.03]);
      prof.push([dashLen + 0.1, S.dashTop]);
      prof.push([dashLen - 0.04, S.dashTop - 0.06]);
    } else {
      prof.push([dz0 - 0.05, S.dashTop]);
      prof.push([dashLen + 0.02, S.dashTop]);
      prof.push([dashLen, S.dashTop - 0.04]);
    }
    prof.push([dashLen, yR]);
    prof.push([dashLen + 0.1, yR - 0.12]);
    prof.push([dz0 - 0.3, S.floorY + 0.1]);
    const shape = new THREE.Shape(prof.map((p) => new THREE.Vector2(p[0], p[1])));
    const dg = new THREE.ExtrudeGeometry(shape, { depth: dW, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.04, bevelSegments: 4, curveSegments: 4 });
    // профиль: x=глубина (z машины), y=вверх, экструзия по z -> повёрнем: rotateY(-90°): (x,y,z)->(-z,y,x)
    dg.rotateY(-Math.PI / 2);
    dg.translate(dW / 2, 0, 0); // теперь глубина по X (ширина), профиль: x_проф -> +Z машины
    // UV: растянуть по пластику
    const duv = dg.attributes.uv;
    for (let i = 0; i < duv.count; i++) duv.setXY(i, duv.getX(i) * 2.0, duv.getY(i) * 2.0);
    const dashMesh = new THREE.Mesh(dg, plastic);
    dash.add(dashMesh);
    // декоративная вставка поперёк панели
    const trimY = yR + 0.1;
    const trimZ = dashLen + 0.02;
    const trimLen = style === 'wide' ? dW - 0.3 : style === 'wrap' ? 1.9 : dW - 0.5;
    const trim = new THREE.Mesh(roundedBox(trimLen, style === 'wide' ? 0.1 : 0.07, 0.03, 0.01), trimMat);
    trim.position.set(style === 'wrap' ? -0.15 : 0, trimY, trimZ - 0.04);
    dash.add(trim);
    // дефлекторы обдува лобового стекла у основания
    const dv = new GeoBuilder();
    for (let i = 0; i < 3; i++) dv.add(roundedBox(0.5, 0.025, 0.1, 0.01), -0.8 + i * 0.8, yF + 0.1, dz0 - 0.06);
    dash.add(new THREE.Mesh(dv.build(), rubber));
    this.buildVents(dash, dashLen, trimY - 0.12, style);
    this.buildDashButtons(dash, dashLen, yR - 0.2, style);
    // вещевая полка/ящик у пассажира
    const glove = new THREE.Mesh(roundedBox(0.7, 0.24, 0.05, 0.02), plasticDark);
    glove.position.set(-0.72, yR - 0.22, dashLen + 0.02);
    dash.add(glove);

    // ---------- щиток приборов (перед водителем)
    this.cluster = new THREE.Group();
    g.add(this.cluster);
    const clW = style === 'karst' ? 0.56 : style === 'nordvik' ? 0.78 : 0.66;
    const clH = style === 'karst' ? 0.26 : 0.25;
    const clZ = dashLen + 0.22;
    const clY = S.dashTop + 0.08;
    this.cluster.position.set(S.seatX, clY, clZ);
    this.cluster.rotation.x = -0.32; // слегка наклонён к водителю
    // козырёк щитка
    const hoodG = new GeoBuilder();
    hoodG.add(roundedBox(clW + 0.14, 0.04, 0.3, 0.02), 0, clH / 2 + 0.03, 0.02);
    hoodG.add(roundedBox(0.04, clH + 0.08, 0.26, 0.02), -(clW / 2 + 0.05), 0.02, 0.02);
    hoodG.add(roundedBox(0.04, clH + 0.08, 0.26, 0.02), (clW / 2 + 0.05), 0.02, 0.02);
    hoodG.add(roundedBox(clW + 0.12, 0.04, 0.05, 0.02), 0, -clH / 2 - 0.01, 0.14);
    this.cluster.add(new THREE.Mesh(hoodG.build(), plasticDark));
    // экран приборов (канвас) и стекло
    this.clusterCanvas = document.createElement('canvas');
    this.clusterCanvas.width = 512; this.clusterCanvas.height = Math.round(512 * clH / clW);
    this.clusterTex = new THREE.CanvasTexture(this.clusterCanvas);
    this.clusterTex.colorSpace = THREE.SRGBColorSpace;
    this.clusterTex.anisotropy = 4;
    this.clusterMat = new THREE.MeshBasicMaterial({ map: this.clusterTex, toneMapped: false });
    const face = new THREE.Mesh(plane(clW, clH), this.clusterMat);
    face.position.z = -0.11;
    face.rotation.y = Math.PI;
    this.cluster.add(face);
    const bezel = new THREE.Mesh(roundedBox(clW + 0.02, clH + 0.02, 0.03, 0.01), std({ color: 0x050607, roughness: 0.2 }));
    bezel.position.z = -0.09;
    this.cluster.add(bezel);
    this.clusterGlow = new THREE.PointLight(0x9fd0ff, 0.0, 1.2, 2);
    this.clusterGlow.position.set(0, 0.05, -0.3);
    this.cluster.add(this.clusterGlow);

    // ---------- мультимедиа/навигатор по центру
    this.nav = new THREE.Group();
    g.add(this.nav);
    const navW = style === 'portrait' ? 0.28 : style === 'wide' ? 0.42 : 0.36;
    const navH = style === 'portrait' ? 0.4 : style === 'wide' ? 0.25 : 0.23;
    const navX = style === 'portrait' ? 0.02 : 0.0;
    const navY = S.dashTop - 0.06 - (style === 'portrait' ? 0.18 : 0);
    const navZ = dashLen - 0.03;
    this.nav.position.set(navX, navY, navZ);
    this.nav.rotation.y = Math.PI;
    this.nav.rotation.x = -0.1;
    const navFrame = new THREE.Mesh(roundedBox(navW + 0.06, navH + 0.06, 0.05, 0.02), std({ color: 0x0a0b0d, roughness: 0.3, metalness: 0.4 }));
    this.nav.add(navFrame);
    this.navCanvas = document.createElement('canvas');
    this.navCanvas.width = 256; this.navCanvas.height = Math.round(256 * navH / navW);
    this.navTex = new THREE.CanvasTexture(this.navCanvas);
    this.navTex.colorSpace = THREE.SRGBColorSpace;
    this.navTex.anisotropy = 4;
    this.navMat = new THREE.MeshBasicMaterial({ map: this.navTex, toneMapped: false });
    const ns = new THREE.Mesh(plane(navW, navH), this.navMat);
    ns.position.z = 0.027;
    this.nav.add(ns);
    this.navGlow = new THREE.PointLight(0x7fb0ff, 0, 1.4, 2);
    this.navGlow.position.set(0, 0, 0.2);
    this.nav.add(this.navGlow);

    // ---------- рулевая колонка и руль
    this.buildWheel();

    // ---------- кресло (водителя — частично видно, пассажирское)
    this.buildSeats(plastic, fabric);

    // ---------- стойки, боковины, двери, потолок
    this.buildShell(plastic, plasticDark, rubber, trimMat, headliner, fabric);

    // ---------- руки водителя
    this.arms = this.buildArms();

    // ---------- бытовые детали
    this.buildClutter();

    // ---------- зеркала
    this.buildMirrors();

    // ---------- освещение кабины ночью
    this.interiorLight = new THREE.PointLight(0xffd9a8, 0, 3.5, 1.6);
    this.interiorLight.position.set(S.seatX - 0.2, S.roofY - 0.25, S.eyeZ + 0.3);
    g.add(this.interiorLight);
    this.footLight = new THREE.PointLight(0xbfd6ff, 0, 2.0, 2);
    this.footLight.position.set(S.seatX, S.floorY + 0.35, S.eyeZ + 0.4);
    g.add(this.footLight);

    g.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = true; o.layers.set(CABIN_L); } });
    this.clusterGlow.layers.set(CABIN_L); this.navGlow.layers.set(CABIN_L); this.interiorLight.layers.set(CABIN_L); this.footLight.layers.set(CABIN_L);
    this.buildPanelLabels();
  }

  buildVents(dash, dashLen, y, style) {
    const S = this.spec;
    const rubber = this.mats.rubber;
    const ventMat = std({ color: 0x0d0e10, roughness: 0.5 });
    const xs = style === 'wrap' ? [S.seatX - 0.55, S.seatX + 0.52, -0.25, -0.95] : style === 'flat' ? [S.seatX - 0.5, S.seatX + 0.5, 0.02, -0.8] : [S.seatX - 0.6, S.seatX + 0.6, -0.3, -1.0];
    const slat = new GeoBuilder();
    for (const x of xs) {
      const frame = new THREE.Mesh(roundedBox(0.2, 0.11, 0.04, 0.02), ventMat);
      frame.position.set(x, y, dashLen - 0.01);
      dash.add(frame);
      for (let k = 0; k < 5; k++) slat.add(box(0.17, 0.012, 0.02), x, y - 0.04 + k * 0.02, dashLen - 0.035);
      const knob = new THREE.Mesh(roundedBox(0.03, 0.03, 0.02, 0.005), std({ color: 0x2a2c30, roughness: 0.4 }));
      knob.position.set(x + 0.07, y, dashLen - 0.04);
      dash.add(knob);
    }
    dash.add(new THREE.Mesh(slat.build(), std({ color: 0x26282c, roughness: 0.6 })));
  }

  buildDashButtons(dash, dashLen, y, style) {
    const S = this.spec;
    // блок климата и переключателей под навигатором
    const col = std({ color: 0x111214, roughness: 0.45 });
    const g = new GeoBuilder();
    const cx = style === 'portrait' ? -0.02 : -0.05;
    g.add(roundedBox(0.46, 0.15, 0.04, 0.015), cx, y - 0.12, dashLen - 0.0);
    const btn = new GeoBuilder();
    const btns = [];
    for (let r = 0; r < 2; r++) for (let c = 0; c < 6; c++) {
      btn.add(roundedBox(0.05, 0.035, 0.02, 0.006), cx - 0.17 + c * 0.068, y - 0.08 - r * 0.055, dashLen - 0.025);
    }
    dash.add(new THREE.Mesh(g.build(), col));
    this.buttonMat = std({ color: 0x2c2f34, roughness: 0.4, emissive: 0x9fd0ff, emissiveIntensity: 0.0 });
    dash.add(new THREE.Mesh(btn.build(), this.buttonMat));
    // «крутилки» климата
    for (let k = 0; k < 2; k++) {
      const kn = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.028, 0.025, 16).rotateX(Math.PI / 2), std({ color: 0x33363b, roughness: 0.4 }));
      kn.position.set(cx + (k ? 0.12 : -0.12), y - 0.24, dashLen - 0.02);
      dash.add(kn);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.004, 6, 18), new THREE.MeshBasicMaterial({ color: 0x000000 }));
      ring.position.set(cx + (k ? 0.12 : -0.12), y - 0.24, dashLen - 0.035);
      ring.userData.glowRing = true;
      dash.add(ring);
      btns.push(ring);
    }
    this.knobRings = btns;
    // кнопка аварийки (треугольник) — мигает вместе с поворотниками «аварийка»
    this.hazardMat = std({ color: 0x8a1010, emissive: 0xff2020, emissiveIntensity: 0.3 });
    const hz = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.02, 3).rotateX(Math.PI / 2), this.hazardMat);
    hz.position.set(cx + 0.27, y - 0.02, dashLen - 0.02);
    dash.add(hz);
    // переключатели слева от руля (свет, дворники)
    const sw = new GeoBuilder();
    sw.add(roundedBox(0.16, 0.12, 0.04, 0.01), S.seatX + 0.5, y + 0.05, dashLen);
    const swb = new GeoBuilder();
    for (let r = 0; r < 3; r++) for (let c = 0; c < 2; c++) swb.add(roundedBox(0.06, 0.03, 0.025, 0.005), S.seatX + 0.47 + c * 0.065, y + 0.1 - r * 0.04, dashLen - 0.025);
    dash.add(new THREE.Mesh(sw.build(), col));
    dash.add(new THREE.Mesh(swb.build(), this.buttonMat));
  }

  buildWheel() {
    const S = this.spec, T = this.assets.tex;
    this.column = new THREE.Group();
    this.column.position.set(S.wheelX, S.wheelY, S.wheelZ);
    // руль наклонён: верх от водителя (вперёд) -> поворот вокруг X на -tilt
    this.column.rotation.x = S.wheelTilt * Math.PI / 180;
    this.group.add(this.column);
    // колонка (оборачивает рулевой вал, уходит в панель)
    const colMat = std({ map: T.plastic, color: 0x9a9da2, roughness: 0.8 });
    const colBody = new THREE.Mesh(roundedBox(0.2, 0.18, 0.55, 0.05), colMat);
    colBody.position.set(0, -0.06, 0.3);
    this.column.add(colBody);
    // подрулевые переключатели (поворотники, дворники)
    const stalkMat = std({ color: 0x151618, roughness: 0.5 });
    this.stalkL = new THREE.Group();
    const sl = new THREE.Mesh(roundedBox(0.16, 0.025, 0.03, 0.01), stalkMat);
    sl.position.x = 0.14;
    this.stalkL.add(sl);
    const slEnd = new THREE.Mesh(roundedBox(0.05, 0.035, 0.05, 0.01), stalkMat);
    slEnd.position.x = 0.22;
    this.stalkL.add(slEnd);
    this.stalkL.position.set(0.08, 0.02, 0.12);
    this.column.add(this.stalkL);
    this.stalkR = this.stalkL.clone();
    this.stalkR.position.x = -0.08;
    this.stalkR.children[0].position.x = -0.14;
    this.stalkR.children[1].position.x = -0.22;
    this.column.add(this.stalkR);

    // сам руль — вращается вокруг своей оси Z
    this.wheel = new THREE.Group();
    this.column.add(this.wheel);
    const R = S.wheelR;
    const rim = new THREE.Mesh(new THREE.TorusGeometry(R, 0.0195, 14, 64), this.mats.leather);
    this.wheel.add(rim);
    // шов-отстрочка (светлые стежки) — чуть снаружи обода
    const stitch = new THREE.Mesh(new THREE.TorusGeometry(R + 0.004, 0.0205, 6, 64), std({ color: 0x3a2e22, roughness: 0.9, map: T.leather }));
    stitch.scale.z = 0.98;
    this.wheel.add(stitch);
    // спицы
    const spokeMat = this.mats.plasticDark;
    const trimMat = this.mats.trimMat;
    const spokes = new GeoBuilder();
    const trimS = new GeoBuilder();
    const style = this.def.id;
    const spokeAngles = style === 'karst' ? [0.12, Math.PI - 0.12, -Math.PI / 2] : [0.18, Math.PI - 0.18, -Math.PI / 2];
    spokeAngles.forEach((a, i) => {
      const len = R * (i === 2 ? 0.78 : 0.62);
      const w = i === 2 ? 0.07 : 0.085;
      const geo = roundedBox(len, w, 0.028, 0.012);
      const m = new THREE.Matrix4().makeRotationZ(a).multiply(new THREE.Matrix4().makeTranslation(R - len / 2 - 0.01, 0, -0.004));
      spokes.addMatrix(geo, m);
      if (style !== 'karst') {
        const tg = roundedBox(len * 0.8, w * 0.55, 0.01, 0.004);
        const tm = new THREE.Matrix4().makeRotationZ(a).multiply(new THREE.Matrix4().makeTranslation(R - len / 2 - 0.01, 0, -0.02));
        trimS.addMatrix(tg, tm);
      }
    });
    this.wheel.add(new THREE.Mesh(spokes.build(), spokeMat));
    this.wheel.add(new THREE.Mesh(trimS.build(), trimMat));
    // кнопки на спицах
    const kb = new GeoBuilder();
    for (const side of [0.18, Math.PI - 0.18]) {
      for (let k = 0; k < 3; k++) {
        const m = new THREE.Matrix4().makeRotationZ(side).multiply(new THREE.Matrix4().makeTranslation(R - 0.07 - k * 0.035, 0.018, -0.022));
        kb.addMatrix(roundedBox(0.026, 0.026, 0.01, 0.005), m);
      }
    }
    this.wheel.add(new THREE.Mesh(kb.build(), this.buttonMat));
    // ступица (подушка безопасности) — центр строго на оси
    const hubW = style === 'karst' ? 0.2 : 0.19, hubH = style === 'karst' ? 0.15 : 0.165;
    const hub = new THREE.Mesh(pillowBox(hubW, hubH, 0.07, 0.03, 0.012, 4), this.mats.leather);
    hub.position.z = -0.02;
    this.wheel.add(hub);
    // эмблема в центре ступицы
    const logo = makeHubLogo(this.def.brand);
    const lm = new THREE.Mesh(plane(0.085, 0.055), new THREE.MeshStandardMaterial({ map: logo, transparent: true, metalness: 0.6, roughness: 0.35 }));
    lm.position.z = -0.058;
    lm.rotation.y = Math.PI;
    this.wheel.add(lm);
    this.hub = hub;
    this.columnGroup = this.column;
    this.wheelR = R;

    // подушка-«колено» под рулём
    const knee = new THREE.Mesh(roundedBox(0.5, 0.28, 0.35, 0.08), this.mats.plastic);
    knee.position.set(S.wheelX, S.wheelY - 0.42, S.wheelZ + 0.25);
    this.group.add(knee);
  }

  buildSeats(plastic, fabric) {
    const S = this.spec;
    const g = new THREE.Group();
    const colSeat = this.def.id === 'karst' ? 0x3d3f44 : this.def.id === 'nordvik' ? 0x6a4e3a : 0x2f3238;
    const seatMat = this.def.id === 'karst' ? std({ map: this.assets.tex.tarp, color: 0x8a8d92, roughness: 1.0 }) : std({ map: this.assets.tex.leather, normalMap: this.assets.tex.leatherN, color: new THREE.Color(colSeat).multiplyScalar(3.2), roughness: 0.7 });
    const seatGroup = (x) => {
      const s = new THREE.Group();
      const cush = new THREE.Mesh(pillowBox(0.56, 0.14, 0.55, 0.05, 0.03, 4), seatMat);
      cush.position.y = 0.08;
      s.add(cush);
      const back = new THREE.Mesh(pillowBox(0.54, 0.78, 0.15, 0.05, 0.03, 4), seatMat);
      back.position.set(0, 0.5, -0.28);
      back.rotation.x = -0.12;
      s.add(back);
      const head = new THREE.Mesh(pillowBox(0.34, 0.24, 0.12, 0.05, 0.02, 4), seatMat);
      head.position.set(0, 0.98, -0.33);
      s.add(head);
      for (const sx of [-0.29, 0.29]) {
        const arm = new THREE.Mesh(roundedBox(0.07, 0.07, 0.38, 0.03), seatMat);
        arm.position.set(sx, 0.28, -0.08);
        s.add(arm);
      }
      const base = new THREE.Mesh(roundedBox(0.4, 0.3, 0.4, 0.04), std({ color: 0x111214, roughness: 0.7 }));
      base.position.y = -0.12;
      s.add(base);
      s.position.set(x, S.floorY + 0.42, S.eyeZ - 0.12);
      return s;
    };
    this.seatDriver = seatGroup(S.seatX);
    this.seatPassenger = seatGroup(-0.6);
    g.add(this.seatDriver, this.seatPassenger);
    this.group.add(g);
  }

  buildShell(plastic, plasticDark, rubber, trimMat, headliner, fabric) {
    const S = this.spec;
    const g = new THREE.Group();
    const hw = S.width / 2;
    const style = this.def.id;
    const zb = 0.05;
    // лобовое стекло изнутри — тонированная плёнка не нужна; рамка/стойки
    const post = style === 'karst' ? 0.16 : style === 'nordvik' ? 0.2 : 0.17;
    const pillarMat = std({ map: this.assets.tex.plastic, color: new THREE.Color(S.headliner).multiplyScalar(1.9), roughness: 0.95 });
    for (const side of [-1, 1]) {
      // передние стойки A (внутри кабины, закрывают края стекла)
      const a = new THREE.Mesh(roundedBox(post, S.wsTopY - S.wsBotY + 0.2, 0.2, 0.05), pillarMat);
      a.position.set(side * (hw - 0.14), (S.wsTopY + S.wsBotY) / 2, (S.wsTopZ + S.wsBotZ) / 2);
      a.rotation.x = -Math.atan2(S.wsTopZ - S.wsBotZ, S.wsTopY - S.wsBotY) * 0.0;
      g.add(a);
    }
    // приборная панель у основания стекла (полка с дефлекторами уже есть) — обивка стойки лобового
    const header = new THREE.Mesh(roundedBox(S.width - 0.2, 0.18, 0.3, 0.06), pillarMat);
    header.position.set(0, S.wsTopY + 0.05, S.wsTopZ - 0.05);
    g.add(header);
    // боковые двери (изнутри) и подоконники
    const doorPanel = std({ map: this.assets.tex.plastic, normalMap: this.assets.tex.plasticN, color: 0x8c9096, roughness: 0.85 });
    for (const side of [-1, 1]) {
      const x = side * (hw - 0.05);
      const sillY = S.wsBotY - 0.02;
      // панель двери ниже окна
      const dp = new THREE.Mesh(roundedBox(0.08, sillY - S.floorY + 0.1, S.wsBotZ - 0.25, 0.03), doorPanel);
      dp.position.set(x, (sillY + S.floorY) / 2 + 0.05, S.wsBotZ / 2 + 0.05);
      g.add(dp);
      // подоконник (глубокий, с динамиком и ручкой)
      const sill = new THREE.Mesh(roundedBox(0.16, 0.07, S.wsBotZ - 0.3, 0.03), plastic);
      sill.position.set(side * (hw - 0.11), sillY + 0.02, S.wsBotZ / 2 + 0.12);
      g.add(sill);
      // кнопки стеклоподъёмника на подлокотнике двери
      const arm = new THREE.Mesh(roundedBox(0.1, 0.09, 0.6, 0.04), plasticDark);
      arm.position.set(side * (hw - 0.12), sillY - 0.28, S.eyeZ + 0.25);
      g.add(arm);
      const btns = new GeoBuilder();
      for (let k = 0; k < 3; k++) btns.add(roundedBox(0.035, 0.012, 0.06, 0.004), side * (hw - 0.12), sillY - 0.23, S.eyeZ + 0.4 - k * 0.08);
      g.add(new THREE.Mesh(btns.build(), this.buttonMat));
      // ручка открывания двери, динамик
      const handle = new THREE.Mesh(roundedBox(0.03, 0.04, 0.16, 0.015), this.mats.chrome);
      handle.position.set(side * (hw - 0.11), sillY - 0.12, S.eyeZ + 0.55);
      g.add(handle);
      const spk = new THREE.Mesh(new THREE.CircleGeometry(0.08, 18), std({ color: 0x0c0d0e, roughness: 0.9 }));
      spk.rotation.y = side > 0 ? -Math.PI / 2 : Math.PI / 2;
      spk.position.set(side * (hw - 0.095), S.floorY + 0.4, S.eyeZ + 0.6);
      g.add(spk);
      // верхняя рамка окна и стойка B (за водителем)
      const bPost = new THREE.Mesh(roundedBox(0.14, S.wsTopY - S.wsBotY + 0.5, 0.2, 0.04), pillarMat);
      bPost.position.set(side * (hw - 0.08), (S.wsTopY + S.floorY) / 2, zb + 0.55);
      g.add(bPost);
      const winTop = new THREE.Mesh(roundedBox(0.1, 0.14, S.wsBotZ - 0.5, 0.04), pillarMat);
      winTop.position.set(side * (hw - 0.06), S.wsTopY + 0.02, (S.wsTopZ + 0.6) / 2);
      g.add(winTop);
    }
    // крыша/потолок, полки, спальное место сзади
    const roof = new THREE.Mesh(roundedBox(S.width - 0.1, 0.1, S.depth - 0.1, 0.04), headliner);
    roof.position.set(0, S.roofY, S.depth / 2);
    g.add(roof);
    // солнцезащитная шторка свёрнутая над стеклом
    const blind = new THREE.Mesh(cyl(0.05, 0.05, S.width - 0.4, 12).rotateZ(Math.PI / 2), std({ color: 0x1b1c1f, roughness: 0.9 }));
    blind.position.set(0, S.wsTopY - 0.04, S.wsTopZ - 0.08);
    g.add(blind);
    // верхние консоли/полки над лобовым стеклом
    const shelfD = 0.42;
    const shelf = new THREE.Mesh(roundedBox(S.width - 0.3, 0.06, shelfD, 0.02), plastic);
    // полка НАД верхней кромкой стекла (не в поле зрения водителя), без закрывающей панели
    shelf.position.set(0, S.roofY - 0.10, S.wsTopZ + 0.12);
    g.add(shelf);
    // тахограф / радио на верхней консоли
    const tacho = new THREE.Mesh(roundedBox(0.19, 0.12, 0.1, 0.02), std({ color: 0x0b0c0e, roughness: 0.4 }));
    tacho.position.set(S.seatX - 0.1, S.roofY - 0.27, S.wsTopZ - 0.24);
    g.add(tacho);
    this.tachoScreen = new THREE.Mesh(plane(0.14, 0.07), new THREE.MeshBasicMaterial({ color: 0x0c1a24 }));
    this.tachoScreen.position.set(S.seatX - 0.1, S.roofY - 0.27, S.wsTopZ - 0.292);
    this.tachoScreen.rotation.y = Math.PI;
    g.add(this.tachoScreen);
    this.tachoTex = makeTachoTexture();
    this.tachoScreen.material.map = this.tachoTex.tex;
    this.tachoScreen.material.needsUpdate = true;
    // заднюю стенку и спальник (видно, если обернуться)
    const bunk = new THREE.Mesh(roundedBox(S.width - 0.3, 0.2, 0.9, 0.08), std({ map: this.assets.tex.tarp, color: 0x6a6f78, roughness: 1 }));
    bunk.position.set(0, S.floorY + 0.85, zb + 0.5);
    g.add(bunk);
    const back = new THREE.Mesh(roundedBox(S.width - 0.1, S.roofY - S.floorY, 0.06, 0.02), headliner);
    back.position.set(0, (S.roofY + S.floorY) / 2, zb + 0.03);
    g.add(back);
    // шторка-«гармошка» по бокам спального места
    for (const side of [-1, 1]) {
      const cur = new THREE.Mesh(roundedBox(0.05, S.roofY - S.floorY - 0.1, 0.5, 0.02), std({ map: this.assets.tex.tarp, color: 0x3a4250, roughness: 1 }));
      cur.position.set(side * (hw - 0.12), (S.roofY + S.floorY) / 2, zb + 0.8);
      g.add(cur);
    }
    this.group.add(g);
    this.shell = g;
  }

  buildArms() {
    // Руки водителя на руле: предплечья в рукавах + кисти в перчатках (или голые).
    const S = this.spec;
    const arms = new THREE.Group();
    this.wheel.add(arms);
    const sleeve = std({ color: 0x1e2a3a, roughness: 0.95, map: this.assets.tex.tarp });
    const skin = std({ color: 0xc99a78, roughness: 0.6 });
    const R = S.wheelR;
    const out = { hands: [], arms: [] };
    for (const side of [1, -1]) {
      // кисть: обхватывает обод в положении «10 и 2» (в системе руля)
      const a = side > 0 ? 0.95 : Math.PI - 0.95; // угол на ободе
      const hx = Math.cos(a) * R, hy = Math.sin(a) * R;
      const hand = new THREE.Group();
      hand.position.set(hx, hy, 0);
      hand.rotation.z = a;
      const palm = new THREE.Mesh(roundedBox(0.07, 0.1, 0.075, 0.03), skin);
      palm.position.set(0.03, 0, -0.01);
      hand.add(palm);
      // пальцы, обхватывающие обод
      const fb = new GeoBuilder();
      for (let k = 0; k < 4; k++) {
        const fg = new THREE.CapsuleGeometry(0.011, 0.035, 3, 6);
        const m = new THREE.Matrix4().makeRotationY(Math.PI / 2).multiply(new THREE.Matrix4().makeTranslation(0, 0, 0));
        fb.addMatrix(fg, new THREE.Matrix4().makeTranslation(0.005, -0.03 + k * 0.02, -0.032).multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2)).multiply(new THREE.Matrix4().makeRotationZ(Math.PI / 2)));
      }
      const thumb = new THREE.CapsuleGeometry(0.013, 0.04, 3, 6);
      fb.addMatrix(thumb, new THREE.Matrix4().makeTranslation(0.045, 0.045, 0.0).multiply(new THREE.Matrix4().makeRotationZ(-0.9)));
      hand.add(new THREE.Mesh(fb.build(), skin));
      arms.add(hand);
      out.hands.push(hand);
      // предплечье: от кисти к локтю (уходит вниз и назад к водителю) — крепится к кабине, не к рулю
    }
    this.group.add(arms);
    // предплечья (капсулы), каждый кадр ориентируются от кисти к локтю
    for (let i = 0; i < 2; i++) {
      const fore = new THREE.Group();
      const armMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.065, 1.0, 10, 1).translate(0, -0.5, 0), sleeve);
      fore.add(armMesh);
      const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.055, 0.05, 10).translate(0, -0.03, 0), sleeve);
      fore.add(cuff);
      this.group.add(fore);
      out.arms.push(fore);
    }
    return out;
  }

  buildClutter() {
    // Кофе, документы, телефон, очки, ароматизатор — бытовые детали из ТЗ.
    const S = this.spec;
    const g = new THREE.Group();
    const top = S.dashTop + 0.03;
    const dashZ = S.dashFrontZ - 0.22;
    const black = std({ color: 0x0b0c0d, roughness: 0.5 });
    // кружка с кофе в подстаканнике на панели
    const mug = new THREE.Group();
    const mugBody = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.04, 0.11, 18), std({ color: 0x121315, roughness: 0.4 }));
    mug.add(mugBody);
    const handle = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.008, 6, 14, Math.PI), std({ color: 0x121315, roughness: 0.4 }));
    handle.position.set(0.05, 0, 0);
    handle.rotation.z = -Math.PI / 2;
    mug.add(handle);
    const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.044, 0.012, 18), black);
    lid.position.y = 0.058;
    mug.add(lid);
    const holder = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.03, 18), std({ color: 0x1c1e21, roughness: 0.6 }));
    holder.position.y = -0.065;
    mug.add(holder);
    mug.position.set(S.seatX - 0.62, top + 0.07, dashZ + 0.04);
    g.add(mug);
    this.mug = mug;
    // документы: стопка скреплённых листов
    const paperTex = makePaperTexture();
    const papers = new THREE.Group();
    for (let i = 0; i < 4; i++) {
      const p = new THREE.Mesh(plane(0.21, 0.297), std({ map: paperTex, roughness: 0.95, side: THREE.DoubleSide }));
      p.rotation.x = -Math.PI / 2;
      p.rotation.z = (i - 1.5) * 0.07;
      p.position.y = i * 0.0015;
      papers.add(p);
    }
    papers.position.set(-0.55, top + 0.004, dashZ - 0.05);
    papers.rotation.y = 0.2;
    g.add(papers);
    // телефон в держателе на панели (экран с «сообщением»)
    const phone = new THREE.Group();
    const pb = new THREE.Mesh(roundedBox(0.075, 0.15, 0.01, 0.01), std({ color: 0x08090a, roughness: 0.25, metalness: 0.6 }));
    phone.add(pb);
    const ptex = makePhoneTexture();
    const ps = new THREE.Mesh(plane(0.068, 0.14), new THREE.MeshBasicMaterial({ map: ptex, toneMapped: false }));
    ps.position.z = -0.006;
    ps.rotation.y = Math.PI;
    phone.add(ps);
    const stand = new THREE.Mesh(roundedBox(0.05, 0.05, 0.04, 0.01), black);
    stand.position.set(0, -0.08, 0.02);
    phone.add(stand);
    phone.position.set(-0.34, top + 0.11, dashZ + 0.02);
    phone.rotation.x = -0.15;
    g.add(phone);
    this.phoneScreen = ps;
    // очки
    const glasses = new THREE.Group();
    const gl = std({ color: 0x1a1a1c, roughness: 0.3, metalness: 0.5 });
    for (const sx of [-0.03, 0.03]) {
      const r = new THREE.Mesh(new THREE.TorusGeometry(0.022, 0.003, 6, 18), gl);
      r.rotation.x = Math.PI / 2;
      r.position.x = sx;
      glasses.add(r);
    }
    const bridge = new THREE.Mesh(box(0.02, 0.004, 0.004), gl);
    glasses.add(bridge);
    for (const sx of [-0.055, 0.055]) {
      const t = new THREE.Mesh(box(0.004, 0.004, 0.12), gl);
      t.position.set(sx, 0, -0.06);
      glasses.add(t);
    }
    glasses.position.set(-0.1, top + 0.012, dashZ - 0.08);
    glasses.rotation.y = -0.3;
    g.add(glasses);
    // ароматизатор-ёлочка на зеркале заднего вида
    const tree = new THREE.Group();
    const tg = new THREE.BufferGeometry();
    tg.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0.05, -0.05, 0, 0.025, -0.05, 0, 0.065, -0.11, 0, -0.065, -0.11, 0, -0.025, -0.05, 0, -0.05, -0.05, 0], 3));
    tg.setIndex([0, 1, 2, 0, 2, 5, 0, 5, 6, 2, 3, 4, 2, 4, 5]);
    tg.computeVertexNormals();
    tree.add(new THREE.Mesh(tg, std({ color: 0x1f7a3a, roughness: 0.9, side: THREE.DoubleSide })));
    const str = new THREE.Mesh(box(0.002, 0.07, 0.002), std({ color: 0xdddddd }));
    str.position.y = 0.035;
    tree.add(str);
    tree.position.set(0, S.wsTopY - 0.17, S.wsTopZ - 0.12);
    g.add(tree);
    this.tree = tree;
    // внутреннее зеркало заднего вида (салонное)
    const rv = new THREE.Group();
    const rb = new THREE.Mesh(roundedBox(0.26, 0.07, 0.02, 0.02), black);
    rv.add(rb);
    this.rearView = new THREE.Mesh(plane(0.24, 0.055), new THREE.MeshBasicMaterial({ color: 0x223040 }));
    this.rearView.position.z = -0.011;
    this.rearView.rotation.y = Math.PI;
    rv.add(this.rearView);
    rv.position.set(-0.05, S.wsTopY - 0.1, S.wsTopZ - 0.1);
    g.add(rv);
    this.group.add(g);
    this.clutter = g;
  }

  buildMirrors() {
    // Боковые зеркала: настоящая дорога и прицеп (рендер в текстуру). Корпуса — снаружи; внутри видим отражающую плоскость.
    const S = this.spec;
    const hw = S.width / 2;
    this.mirrors = [];
    const side = 1;
    for (const s of [1, -1]) {
      const grp = new THREE.Group();
      // положение: у передней стойки снаружи, чуть впереди линии стекла
      const z = S.wsBotZ + 0.02;
      const y = S.wsTopY - 0.12;
      const x = s * (hw + 0.34);
      grp.position.set(x, y, z);
      grp.rotation.y = s * -0.1;
      this.group.add(grp);
      const mk = (h, yy, fov, near) => {
        const rt = new THREE.WebGLRenderTarget(256, Math.round(256 * h / 0.17), { depthBuffer: true, samples: 0 });
        rt.texture.colorSpace = THREE.LinearSRGBColorSpace;
        const mat = new THREE.MeshBasicMaterial({ map: rt.texture, toneMapped: true, fog: false });
        const glassM = new THREE.Mesh(plane(0.165, h), mat);
        glassM.position.set(0, yy, -0.09);
        glassM.rotation.y = Math.PI; // смотрит назад (к водителю)
        glassM.layers.set(CABIN_L);
        grp.add(glassM);
        // рамка внутри (резина вокруг стекла зеркала)
        const fr = new THREE.Mesh(roundedBox(0.2, h + 0.04, 0.02, 0.02), std({ color: 0x0a0b0c, roughness: 0.6 }));
        fr.position.set(0, yy, -0.082);
        fr.layers.set(CABIN_L);
        grp.add(fr);
        const cam = new THREE.PerspectiveCamera(fov, 0.165 / h, 0.3, 1400);
        this.mirrors.push({ rt, cam, mesh: glassM, side: s, upper: yy === 0, fov });
      };
      mk(0.42, 0, 34);
      mk(0.22, -0.39, 46);
    }
    // «бордюрное» зеркало над лобовым стеклом со стороны пассажира
    const cm = new THREE.Group();
    cm.position.set(-0.95, S.wsTopY - 0.04, S.wsTopZ + 0.02);
    this.group.add(cm);
    const rt = new THREE.WebGLRenderTarget(192, 96, { depthBuffer: true });
    rt.texture.colorSpace = THREE.LinearSRGBColorSpace;
    const mat = new THREE.MeshBasicMaterial({ map: rt.texture, toneMapped: true, fog: false });
    const gm = new THREE.Mesh(plane(0.2, 0.1), mat);
    gm.position.z = -0.02; gm.rotation.y = Math.PI;
    gm.layers.set(CABIN_L);
    cm.add(gm);
    const cam = new THREE.PerspectiveCamera(70, 2, 0.2, 600);
    this.mirrors.push({ rt, cam, mesh: gm, side: -1, upper: false, curb: true });
  }

  buildPanelLabels() {
    // Подсветка символов на кнопках: тонкие светящиеся точки. Отдельный канвас не нужен — используем emissive.
    this.labelGlow = this.buttonMat;
  }

  // ------------------------------------------------------------------------- управление
  setVisible(v) {
    this.visible = v;
    this.group.visible = v;
  }

  look(dx, dy) {
    this.yawT = clamp(this.yawT + dx, -1.9, 1.9);
    this.pitchT = clamp(this.pitchT + dy, -0.7, 0.8);
  }
  lookCenter() { this.yawT = 0; this.pitchT = 0; this.zoomT = 1; }
  zoomBy(d) { this.zoomT = clamp(this.zoomT * d, 0.55, 1.25); }
  // выглянуть из окна водителя
  leanOut(on) { this.lean = on; }

  update(dt, st) {
    // st: {steer, speed, rpm, gear, blinkL, blinkR, hazards, night, mapState, route, time, ...}
    const S = this.spec;
    this.yaw = damp(this.yaw, this.yawT, 10, dt);
    this.pitch = damp(this.pitch, this.pitchT, 10, dt);
    this.zoom = damp(this.zoom, this.zoomT, 8, dt);
    // покачивание головы: неровности + инерция + наклон кабины + вибрация двигателя
    const fx = this.game.settings.headFx !== false;
    const t = st.time;
    let sx = 0, sy = 0, sz = 0, roll = 0, pitch = 0, yawv = 0;
    if (fx) {
      const v = st.speed / 25;
      const road = st.rough || 0;
      const bumpy = st.bump || 0;
      sy += (Math.sin(t * 11.3) * 0.5 + Math.sin(t * 17.9 + 1.2) * 0.3 + Math.sin(t * 29.1) * 0.2) * 0.004 * (0.4 + v * 1.5) * (0.5 + road * 2);
      sx += Math.sin(t * 9.7 + 2.1) * 0.003 * (0.3 + v) * (0.5 + road * 2);
      // одиночные неровности
      sy += -bumpy * 0.03;
      // инерция: при разгоне голова вдавливается в кресло, при торможении — подаётся вперёд
      sz += st.accel * -0.004;
      pitch += st.accel * 0.006;
      // наклон кабины в поворотах — голова клонится чуть в сторону
      sx += st.latAccel * 0.004;
      roll += st.cabRoll * 0.25 + st.latAccel * -0.004;
      // вибрация двигателя
      const vib = (st.engineOn ? 1 : 0) * (0.0009 + 0.0012 * clamp((st.rpm - 500) / 1500, 0, 1));
      sx += (Math.sin(t * 71.0) + Math.sin(t * 53.3)) * vib;
      sy += (Math.sin(t * 67.1 + 1.0) + Math.sin(t * 47.7)) * vib;
      roll += Math.sin(t * 31.0) * vib * 2.0;
      // лёгкое «дыхание»
      sy += Math.sin(t * 1.3) * 0.002;
    }
    // выглядывание из окна: камера смещается влево к окну
    const leanK = this.lean ? 1 : 0;
    this.leanK = damp(this.leanK || 0, leanK, 5, dt);
    this.eyeOffset.set(sx + this.leanK * 0.42, sy + this.leanK * -0.12, sz + this.leanK * 0.1);
    this.headRoll = roll; this.headPitchOff = pitch; this.headYawOff = yawv;
    this.steerVisual = damp(this.steerVisual || 0, st.steer, 10, dt);
    this.updateWheel(dt, st);
    this.updateArms();
    this.updateLights(dt, st);
    this.blinkPhase = (this.blinkPhase + dt * 1.6) % 1;
    this.drawCluster(st);
    this.navTimer = (this.navTimer || 0) - dt;
    if (this.navTimer <= 0) { this.navTimer = 0.12; this.drawNav(st); this.drawTacho(st); }
    // мелкие вещи: ёлочка качается, кружка подрагивает
    this.tree.rotation.z = Math.sin(t * 1.9) * (0.08 + 0.25 * (this.game.weather ? this.game.weather.current.wind : 0)) + (fx ? st.latAccel * 0.03 : 0);
    this.mug.rotation.z = fx ? Math.sin(t * 23) * 0.004 * (st.engineOn ? 1 : 0) + st.latAccel * 0.01 : 0;
  }

  // положение и ориентация камеры в системе кабины (вызывается камерой игры)
  getCameraLocal(outPos, outQuat) {
    const S = this.spec;
    // КАМЕРА: на уровне глаз водителя, на продольной оси кресла, прямо за центром руля, взгляд вперёд.
    // Центр ступицы руля: (wheelX, wheelY, wheelZ). Ось кресла — x = seatX = wheelX.
    outPos.set(S.wheelX, S.eyeY, S.eyeZ).add(this.eyeOffset);
    const leanYaw = this.leanK > 0.01 ? this.leanK * 1.1 : 0;
    const yaw = this.yaw + leanYaw + (this.headYawOff || 0);
    const pitch = this.pitch + (this.headPitchOff || 0) - this.leanK * 0.12;
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, this.headRoll || 0, 'YXZ'));
    // базовая ориентация: камера смотрит ВПЕРЁД по ходу тягача (перед кабины = +z в её системе, камера по умолчанию смотрит в -z → разворот на π)
    // лёгкий наклон вниз (≈11°): руль с ступицей в нижней части кадра, горизонт в верхней трети
    // наклон считается от положения глаза до ступицы руля: ступица — примерно на 0.34 рад ниже оси (NDC y ≈ −0.57 при fov 64)
    const hubDown = Math.atan2(S.eyeY - S.wheelY, S.wheelZ - S.eyeZ) - 0.34;
    const base = new THREE.Quaternion().setFromEuler(new THREE.Euler(-hubDown, Math.PI, 0, 'YXZ'));
    outQuat.copy(q).multiply(base);
    return { fov: this.baseFov() / this.zoom };
  }
  baseFov() { return 64; }

  updateWheel(dt, st) {
    // руль поворачивается пропорционально углу поворота колёс (передаточное ~18)
    const ang = -this.steerVisual * 18;
    this.wheel.rotation.z = ang;
    // указатель поворота: рычаг отклоняется
    const b = st.blinkL ? 1 : st.blinkR ? -1 : 0;
    this.stalkL.rotation.z = damp(this.stalkL.rotation.z, b * 0.25, 14, dt);
    this.wheelAngle = ang;
  }

  updateArms() {
    // предплечья идут от кистей на руле к локтям у тела водителя
    const S = this.spec;
    this.wheel.updateMatrix();
    const R = S.wheelR;
    const up = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i < 2; i++) {
      const hand = this.arms.hands[i];
      const a = hand.position.clone().applyMatrix4(this.wheel.matrix).applyMatrix4(this.column.matrix);
      const side = i === 0 ? 1 : -1;
      // локоть: у тела, ниже руля, чуть в сторону
      const elbow = new THREE.Vector3(S.wheelX + side * 0.2, S.wheelY - 0.42, S.wheelZ - 0.42);
      const fore = this.arms.arms[i];
      const dir = new THREE.Vector3().subVectors(a, elbow);
      const len = dir.length();
      fore.position.copy(a);
      fore.quaternion.setFromUnitVectors(up, dir.clone().normalize().negate().negate());
      // цилиндр растёт вдоль -Y от начала -> повернём так, чтобы -Y смотрел к локтю
      // локальный -Y цилиндра должен смотреть от кисти К ЛОКТЮ (dir = кисть − локоть → берём −dir)
      const yAxis = dir.clone().normalize().negate();
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), yAxis);
      fore.quaternion.copy(q);
      fore.scale.set(1, len, 1);
    }
  }

  updateLights(dt, st) {
    const night = st.night || 0;
    // подсветка приборов и кнопок
    this.clusterMat.color.setScalar(0.82 + 0.25 * night);
    this.clusterGlow.intensity = 0.05 + 0.25 * night;
    this.navGlow.intensity = 0.04 + 0.2 * night;
    // днём крыша закрывает салон от солнца: мягкая заливка неба внутрь кабины (экспозиция камеры не должна «вытягивать» чёрный салон)
    const nightF = this.game.weather ? (this.game.weather.nightFactor || 0) : night;
    const dayK = clamp(1 - nightF, 0, 1);
    this.interiorLight.intensity = 0.02 + 0.22 * night + 0.9 * dayK;
    this.footLight.intensity = 0.0 + 0.12 * night + 0.25 * dayK;
    this.buttonMat.emissiveIntensity = 0.05 + 1.2 * night;
    const lit = 0.2 + 1.0 * night;
    for (const r of this.knobRings) r.material.color.setRGB(0.35 * lit, 0.7 * lit, 1.0 * lit);
    // аварийка мигает
    const hz = st.hazards && this.blinkPhase < 0.5;
    this.hazardMat.emissiveIntensity = hz ? 3.0 : 0.2 + night * 0.6;
    // экран телефона
    this.phoneScreen.material.color.setScalar(0.5 + 0.4 * night);
  }

  // ------------------------------------------------------------------------- приборы
  drawCluster(st) {
    const c = this.clusterCanvas, x = c.getContext('2d');
    const W = c.width, H = c.height;
    const night = st.night || 0;
    const style = this.def.id;
    x.clearRect(0, 0, W, H);
    // фон: тёмный экран с лёгким градиентом
    const bg = x.createLinearGradient(0, 0, 0, H);
    if (style === 'karst') { bg.addColorStop(0, '#0b0c0d'); bg.addColorStop(1, '#050506'); } else { bg.addColorStop(0, '#0a1016'); bg.addColorStop(1, '#04070a'); }
    x.fillStyle = bg; x.fillRect(0, 0, W, H);
    x.save();
    x.translate(W, 0); x.scale(-1, 1); // канвас отзеркален плоскостью (face смотрит назад) — компенсируем
    const lit = 0.78 + 0.22 * night;
    const accent = style === 'nordvik' ? '#ffb347' : style === 'karst' ? '#ff5a3c' : '#e8f4ff';
    const dim = style === 'karst' ? '#b9bec4' : '#9fb4c4';
    const cx1 = W * 0.2, cx2 = W * 0.8, cy = H * 0.56, r = H * 0.38;
    const digital = style !== 'karst';
    // --- спидометр (слева) и тахометр (справа)
    drawDial(x, cx1, cy, r, 0, 140, 20, st.speed * 3.6, 'км/ч', digital, accent, dim, lit);
    drawDial(x, cx2, cy, r, 0, 30, 5, st.rpm / 100, '×100 об/мин', digital, accent, dim, lit, [[23, 30, '#ff4030']]);
    // --- центральный дисплей
    const mx = W * 0.5;
    x.fillStyle = '#05090d'; x.fillRect(W * 0.36, H * 0.1, W * 0.28, H * 0.8);
    x.strokeStyle = '#1c2a36'; x.lineWidth = 2; x.strokeRect(W * 0.36, H * 0.1, W * 0.28, H * 0.8);
    x.textAlign = 'center';
    // скорость цифрами
    x.fillStyle = accent; x.globalAlpha = lit;
    x.font = `bold ${Math.round(H * 0.3)}px DejaVu Sans, Arial, sans-serif`;
    x.fillText(String(Math.round(st.speed * 3.6)), mx, H * 0.45);
    x.fillStyle = dim; x.font = `${Math.round(H * 0.09)}px DejaVu Sans, Arial, sans-serif`;
    x.fillText('км/ч', mx, H * 0.57);
    // передача
    x.fillStyle = accent; x.font = `bold ${Math.round(H * 0.14)}px DejaVu Sans, Arial, sans-serif`;
    x.fillText(st.gearLabel || '', mx, H * 0.73);
    // одометр и время
    x.fillStyle = dim; x.font = `${Math.round(H * 0.085)}px DejaVu Sans Mono, monospace`;
    x.fillText((st.odo != null ? st.odo : 0).toFixed(1).replace('.', ',') + ' км', mx, H * 0.86);
    x.fillText(st.clock || '', mx, H * 0.22);
    x.globalAlpha = 1;
    // индикаторы поворота (зелёные стрелки) сверху
    const blinkOn = this.blinkPhase < 0.5;
    if (st.blinkL && blinkOn) { x.fillStyle = '#2dff7a'; arrow(x, W * 0.4, H * 0.06, -1, H * 0.08); }
    if (st.blinkR && blinkOn) { x.fillStyle = '#2dff7a'; arrow(x, W * 0.6, H * 0.06, 1, H * 0.08); }
    // контрольные лампы: фары, дальний, стояночный тормоз, давление, двигатель
    let ix = W * 0.27;
    const iy = H * 0.1;
    x.font = `${Math.round(H * 0.1)}px DejaVu Sans, Arial, sans-serif`; x.textAlign = 'left';
    const lamp = (on, col, txt) => { if (!on) return; x.fillStyle = col; x.fillText(txt, ix, iy + H * 0.04); ix += H * 0.17; };
    lamp(st.lights, '#4aa3ff', '≡D');
    lamp(st.highBeam, '#4aa3ff', '≡D≡');
    lamp(st.handbrake, '#ff3b30', '(P)');
    lamp(st.pneumo, '#ffb020', '(!)');
    lamp(st.engineWarn, '#ff8a20', 'ENG');
    lamp(st.wiperOn, '#8ab4d8', 'W');
    if (st.trailerOn) { x.fillStyle = '#8ab4d8'; x.fillText('▭', ix, iy + H * 0.04); }
    x.restore();
    this.clusterTex.needsUpdate = true;
  }

  drawNav(st) {
    const c = this.navCanvas, x = c.getContext('2d');
    const W = c.width, H = c.height;
    x.save();
    x.clearRect(0, 0, W, H);
    // экран навигатора: вид сверху по курсу
    x.fillStyle = '#18242c'; x.fillRect(0, 0, W, H);
    const nav = st.nav;
    if (nav) {
      const view = nav.renderMapCanvas(W, H, { simple: true, northUp: false });
      x.drawImage(view, 0, 0, W, H);
    }
    // верхняя строка: манёвр и расстояние
    if (nav && nav.next) {
      x.fillStyle = '#123a72'; x.fillRect(0, 0, W, H * 0.2);
      x.fillStyle = '#ffffff'; x.font = `bold ${Math.round(H * 0.13)}px DejaVu Sans, Arial, sans-serif`; x.textBaseline = 'middle';
      x.textAlign = 'left';
      x.fillText(nav.next.text, 8, H * 0.105);
    }
    // нижняя строка: остаток пути и время прибытия
    if (nav && nav.dest) {
      x.fillStyle = 'rgba(8,14,20,0.82)'; x.fillRect(0, H * 0.84, W, H * 0.16);
      x.fillStyle = '#d8e8f4'; x.font = `${Math.round(H * 0.1)}px DejaVu Sans, Arial, sans-serif`; x.textBaseline = 'middle'; x.textAlign = 'center';
      x.fillText(nav.statusLine(), W / 2, H * 0.92);
    } else {
      x.fillStyle = 'rgba(8,14,20,0.82)'; x.fillRect(0, H * 0.84, W, H * 0.16);
      x.fillStyle = '#d8e8f4'; x.font = `${Math.round(H * 0.1)}px DejaVu Sans, Arial, sans-serif`; x.textBaseline = 'middle'; x.textAlign = 'center';
      x.fillText(st.clock || '', W / 2, H * 0.92);
    }
    x.restore();
    this.navTex.needsUpdate = true;
  }

  drawTacho(st) { if (this.tachoTex) this.tachoTex.draw(st); }

  // позиции камер зеркал в мире (вызывается игром перед рендером зеркал)
  updateMirrorCameras(worldMatrix, truckYaw) {
    const S = this.spec;
    const camPos = new THREE.Vector3(), camQ = new THREE.Quaternion();
    for (const m of this.mirrors) {
      m.mesh.getWorldPosition(camPos);
      const yaw = truckYaw;
      m.cam.position.copy(camPos);
      if (m.curb) {
        // бордюрное зеркало смотрит вниз-вперёд на правый передний угол
        const dir = new THREE.Vector3(-0.35, -0.75, 0.6).applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
        m.cam.up.set(0, 0, 1);
        m.cam.lookAt(camPos.clone().add(dir));
        m.cam.up.set(0, 1, 0);
      } else {
        // основное зеркало: смотрит назад вдоль прицепа, немного в сторону (ближе к водителю — центр кадра)
        const dir = new THREE.Vector3(-m.side * (m.upper ? 0.1 : 0.06), m.upper ? -0.06 : -0.2, -1).applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
        m.cam.up.set(0, 1, 0);
        m.cam.lookAt(camPos.clone().add(dir));
      }
    }
  }
}

// ------------------------------------------------------------------------------- рисование приборов
function arrow(x, cx, cy, dir, s) {
  x.beginPath();
  x.moveTo(cx - dir * s * 0.6, cy);
  x.lineTo(cx + dir * s * 0.1, cy - s * 0.45);
  x.lineTo(cx + dir * s * 0.1, cy - s * 0.18);
  x.lineTo(cx + dir * s * 0.7, cy - s * 0.18);
  x.lineTo(cx + dir * s * 0.7, cy + s * 0.18);
  x.lineTo(cx + dir * s * 0.1, cy + s * 0.18);
  x.lineTo(cx + dir * s * 0.1, cy + s * 0.45);
  x.closePath(); x.fill();
}

function drawDial(x, cx, cy, r, min, max, step, value, unit, digital, accent, dim, lit, redZones) {
  const a0 = Math.PI * 0.75, a1 = Math.PI * 2.25; // 270°
  x.lineWidth = r * 0.07;
  x.strokeStyle = '#1d2a35';
  x.beginPath(); x.arc(cx, cy, r, a0, a1); x.stroke();
  if (redZones) for (const [z0, z1, col] of redZones) {
    x.strokeStyle = col; x.lineWidth = r * 0.09;
    x.beginPath(); x.arc(cx, cy, r, a0 + (a1 - a0) * (z0 - min) / (max - min), a0 + (a1 - a0) * (z1 - min) / (max - min)); x.stroke();
  }
  const n = Math.round((max - min) / step);
  x.textAlign = 'center'; x.textBaseline = 'middle';
  x.font = `${Math.round(r * 0.17)}px DejaVu Sans, Arial, sans-serif`;
  for (let i = 0; i <= n; i++) {
    const v = min + i * step;
    const a = a0 + (a1 - a0) * (v - min) / (max - min);
    const major = i % 2 === 0;
    x.strokeStyle = v >= (redZones ? redZones[0][0] : 1e9) ? '#ff5040' : (digital ? accent : dim);
    x.globalAlpha = lit;
    x.lineWidth = major ? r * 0.04 : r * 0.02;
    x.beginPath();
    x.moveTo(cx + Math.cos(a) * r * 0.93, cy + Math.sin(a) * r * 0.93);
    x.lineTo(cx + Math.cos(a) * r * (major ? 0.8 : 0.85), cy + Math.sin(a) * r * (major ? 0.8 : 0.85));
    x.stroke();
    if (major) {
      x.fillStyle = digital ? '#d8e6f2' : '#d0d4d8';
      x.fillText(String(v), cx + Math.cos(a) * r * 0.64, cy + Math.sin(a) * r * 0.64);
    }
  }
  x.globalAlpha = 1;
  // заполненная дуга (цифровые щитки) или стрелка
  const va = a0 + (a1 - a0) * clamp((value - min) / (max - min), 0, 1);
  if (digital) {
    x.strokeStyle = accent; x.lineWidth = r * 0.06;
    x.beginPath(); x.arc(cx, cy, r * 0.98, a0, Math.max(a0 + 0.001, va)); x.stroke();
    x.fillStyle = accent;
    x.beginPath(); x.arc(cx + Math.cos(va) * r * 0.98, cy + Math.sin(va) * r * 0.98, r * 0.06, 0, Math.PI * 2); x.fill();
  } else {
    x.strokeStyle = '#ff3b30'; x.lineWidth = r * 0.06; x.lineCap = 'round';
    x.beginPath(); x.moveTo(cx - Math.cos(va) * r * 0.15, cy - Math.sin(va) * r * 0.15); x.lineTo(cx + Math.cos(va) * r * 0.82, cy + Math.sin(va) * r * 0.82); x.stroke();
    x.fillStyle = '#1a1c20'; x.beginPath(); x.arc(cx, cy, r * 0.12, 0, Math.PI * 2); x.fill();
  }
  x.fillStyle = dim; x.font = `${Math.round(r * 0.15)}px DejaVu Sans, Arial, sans-serif`;
  x.fillText(unit, cx, cy + r * 0.42);
  x.textBaseline = 'alphabetic';
}

function makeHubLogo(brand) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 160;
  const x = c.getContext('2d');
  x.fillStyle = '#e6ebf0'; x.strokeStyle = '#e6ebf0'; x.lineWidth = 8;
  x.beginPath(); x.arc(128, 62, 40, 0, Math.PI * 2); x.stroke();
  x.beginPath(); x.moveTo(104, 78); x.lineTo(128, 30); x.lineTo(152, 78); x.lineTo(128, 64); x.closePath(); x.fill();
  x.font = 'bold 40px DejaVu Sans, Arial, sans-serif'; x.textAlign = 'center';
  x.fillText(brand, 128, 144);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makePaperTexture() {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 360;
  const x = c.getContext('2d');
  x.fillStyle = '#f2f0e8'; x.fillRect(0, 0, 256, 360);
  x.fillStyle = '#1a2b4a'; x.font = 'bold 18px DejaVu Sans, Arial, sans-serif';
  x.fillText('НАКЛАДНАЯ № 4827', 18, 34);
  x.font = '11px DejaVu Sans, Arial, sans-serif'; x.fillStyle = '#333';
  const lines = ['Отправитель: Рейнтор Логистик', 'Получатель:  Nordvik Handel', 'Груз: оборудование, 18 т', 'Маршрут: A7 → B17 → E6', 'Отметки: 06:40 / 09:15 / …'];
  lines.forEach((l, i) => x.fillText(l, 18, 62 + i * 18));
  x.strokeStyle = '#555';
  for (let i = 0; i < 12; i++) { x.beginPath(); x.moveTo(18, 170 + i * 14); x.lineTo(238, 170 + i * 14); x.stroke(); }
  for (let i = 0; i < 12; i++) { x.fillStyle = '#444'; x.fillText((1200 + i * 137) + '   ' + (i * 2 + 3) + '   ' + (i * 0.7).toFixed(1), 22, 181 + i * 14); }
  x.strokeStyle = '#2040a0'; x.lineWidth = 2;
  x.strokeRect(150, 320, 80, 28);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makePhoneTexture() {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 256;
  const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, '#1d3557'); g.addColorStop(1, '#0d1b2a');
  x.fillStyle = g; x.fillRect(0, 0, 128, 256);
  x.fillStyle = '#eaf2ff'; x.font = 'bold 34px DejaVu Sans, Arial, sans-serif'; x.textAlign = 'center';
  x.fillText('12:34', 64, 90);
  x.fillStyle = 'rgba(255,255,255,0.9)';
  x.fillRect(8, 140, 112, 56);
  x.fillStyle = '#123'; x.font = 'bold 11px DejaVu Sans, Arial, sans-serif'; x.textAlign = 'left';
  x.fillText('Диспетчер', 14, 156);
  x.font = '10px DejaVu Sans, Arial, sans-serif';
  x.fillText('Груз ждёт на', 14, 172);
  x.fillText('третьем причале.', 14, 186);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeTachoTexture() {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 64;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return {
    tex,
    draw(st) {
      const x = c.getContext('2d');
      x.fillStyle = '#0e1a22'; x.fillRect(0, 0, 128, 64);
      x.fillStyle = '#9fe3ff'; x.font = 'bold 26px DejaVu Sans Mono, monospace'; x.textAlign = 'center'; x.textBaseline = 'middle';
      x.fillText(st.clock || '--:--', 64, 26);
      x.font = '13px DejaVu Sans, Arial, sans-serif';
      x.fillText(' DRIVE  ' + (st.driveTime || '0:00'), 64, 51);
      tex.needsUpdate = true;
    },
  };
}

Object.assign(EH, { Cabin, CABIN_L, CABIN_SPECS });
})();

// ===== physics.js =====
(function(){
// Симуляция тягача с полуприцепом: продольная динамика с КПП, руление, «крюк» прицепа, повреждения, краш-тест.
const { clamp, lerp, damp, dampAngle, wrapAngle, smoothstep, moveTowards } = EH;
class TruckSim {
  constructor(game) {
    this.game = game;
    this.reset();
  }

  reset() {
    this.x = 0; this.z = 0; this.y = 0; this.yaw = 0;
    this.vx = 0; this.vz = 0; this.speed = 0;      // скорость по курсу, м/с
    this.vlat = 0;                                 // боковая скорость (занос)
    this.steer = 0;                                // угол поворота передних колёс, рад (влево +)
    this.steerInput = 0;
    this.throttle = 0; this.brake = 0; this.handbrake = true;
    this.engineOn = false; this.engineStarting = 0;
    this.rpm = 0; this.gear = 0; this.gearLabel = 'N'; this.shiftTimer = 0;
    this.gearRatios = [0, 11.5, 8.6, 6.5, 5.0, 3.9, 3.1, 2.45, 1.96, 1.58, 1.27, 1.0, 0.8]; // 12 передач (индекс = передача), з.х. = -1
    this.reverseRatio = 11.0;
    this.finalDrive = 2.85; this.wheelR = 0.52;
    this.gearAuto = true;
    this.reverse = false; this._revLatch = false; this._revHoldT = 0; this.jake = false; this.engineDamaged = false; this.impact = null; this.odo = 0; this.driveTime = 0;
    this.blink = 0; // -1 лево, 0, 1 право
    this.hazards = false;
    this.lights = 0; // 0 выкл, 1 габариты, 2 ближний, 3 дальний
    this.wiperMode = 0; // 0 выкл, 1 прерывистый, 2 медленный, 3 быстрый
    this.wiper = { active: false, angle: 0, angle2: 0, clear: 0, after: 0, phase: 0, dir: 1 };
    this.pneumo = 0; // давление в контурах 0..1
    this.pneumoWarn = false;
    this.horn = 0;
    this.nightMode = false;
    this.dmg = { front: 0, glass: 0, cab: 0, wheel: [0, 0, 0, 0, 0, 0], trailer: 0, cargo: 0, total: 0, air: 0 };
    this.cabPitch = 0; this.cabRoll = 0; this.cabPitchV = 0; this.cabRollV = 0; this.cabBounce = 0; this.cabBounceV = 0;
    this.susp = 0; this.suspV = 0; this.bump = 0;
    this.accel = 0; this.latAccel = 0; this.accelLong = 0;
    this.parked = true;
    this.trailerOn = true;
    this.tp = null; // состояние прицепа (инициализируется игрой)
    this.impact = null;
    this.odo = 0;
    this.reverseHold = 0;
    this.rough = 0;
    this.crash = null;
    this.abs = false; this.trac = 1; this.skid = 0; this.wheelsLip = 0;
    this.gearHold = 0;
    this.engineTimer = 0;
    this.steerSpeed = 1;
    this.jake = false;
    this.engineTemp = 0.3; this.fuel = 1.0;
    this.driveTime = 0;
    this.engineDamaged = false;
    this.lastShiftRpm = 0;
    this.turbo = 0; this.turboLag = 0;
  }

  place(x, z, yaw) {
    this.x = x; this.z = z; this.yaw = yaw;
    this.vx = 0; this.vz = 0; this.speed = 0; this.vlat = 0;
    this.cabPitch = this.cabRoll = this.cabBounce = 0;
    if (this.tp) { this.tp.initialized = false; }
  }

  get forward() { return { x: Math.sin(this.yaw), z: Math.cos(this.yaw) }; }

  toggleEngine() {
    if (this.engineStarting > 0) return;
    if (this.engineOn) { this.engineOn = false; this.game.audio && this.game.audio.engineStop(); }
    else { this.engineStarting = 1.4; this.game.audio && this.game.audio.engineStart(); }
  }
  toggleBlink(dir) { this.blink = this.blink === dir ? 0 : dir; this.hazards = false; }
  toggleHazards() { this.hazards = !this.hazards; if (this.hazards) this.blink = 0; }
  cycleLights() { this.lights = (this.lights + 1) % 4; if (this.lights === 3) this.lights = 3; }
  cycleWiper() { this.wiperMode = (this.wiperMode + 1) % 4; }

  mass() {
    const tr = this.trailerOn && this.tp ? this.tp.mass : 0;
    return 7500 + 1200 + tr + (this.dmg.cargo > 0 ? 6000 : 0); // тягач + топливо/водитель + груз
  }

  update(dt, inp, env) {
    // inp: {steer -1..1, throttle 0..1, brake 0..1, handbrake bool, reverse bool, parking}
    // env: {rough 0..1, slope (уклон вдоль курса), wet 0..1, sleet 0..1, time}
    const G = this.game;
    const L = G.truckDef || {};
    const maxPower = (L.power || 440) * 1000; // Вт
    const t = env.time;
    this.rough = damp(this.rough, env.rough || 0, 2, dt);
    // запуск двигателя
    if (this.engineStarting > 0) {
      this.engineStarting -= dt;
      this.rpm = lerp(0, 650, 1 - this.engineStarting / 1.4) * (1 + Math.sin(t * 40) * 0.05 * (this.engineStarting > 0.3 ? 1 : 0));
      if (this.engineStarting <= 0) { this.engineOn = true; this.rpm = 620; }
    }
    if (!this.engineOn && this.engineStarting <= 0) this.rpm = damp(this.rpm, 0, 2.5, dt);
    // отпущенный ручник сбрасывается, как только грузовик поехал; на стоянке включается сам
    const wantHb = !!inp.handbrake;
    if (this._hbPrev && !wantHb) this._hbLock = 0.6;
    this._hbPrev = wantHb;
    this._hbLock = Math.max(0, (this._hbLock || 0) - dt);
    if (this._hbLock > 0) this.handbrake = false;
    else if (wantHb && Math.abs(this.speed) < 0.05) this.handbrake = true;
    else if (this.handbrake && (this.throttle > 0.08 || (this.pneumo < 0.2))) this.handbrake = false;
    else if (!wantHb) this.handbrake = false;
    this.pneumo = clamp(this.pneumo + (this.engineOn ? 0.25 : -0.02 * (this.dmg.air > 0 ? 6 : 1) * (this.dmg.total > 0.3 ? 1 : 0.15)) * dt, 0, 1);
    this.pneumoWarn = this.pneumo < 0.45;

    // руление: скорость поворота уменьшается со скоростью
    const spd = Math.abs(this.speed);
    const maxSteer = (35 / (1 + spd * spd * 0.0028 + spd * 0.07)) * Math.PI / 180;
    // помощь в управлении: на скорости руль «острее», чтобы полосу можно было держать большим пальцем
    const assist = this.game && this.game.settings && this.game.settings.driveAssist !== false ? (1 + Math.min(2.4, spd * 0.085)) : 1;
    const steerTarget = clamp(inp.steer * assist, -1, 1) * maxSteer;
    this.steer = damp(this.steer, steerTarget, spd < 3 ? 3.2 : 5.5, dt);
    this.steerInput = inp.steer;

    // педали
    let thr = clamp(inp.throttle || 0, 0, 1), brk = clamp(inp.brake || 0, 0, 1);
    this.throttle = damp(this.throttle, this.engineOn ? thr : 0, 4, dt);
    this.brake = damp(this.brake, brk, 6, dt);
    this.jake = !!inp.jake;

    const mass = this.mass() * (this.massScale || 1);
    // сцепление с дорогой
    const grip = (1 - 0.22 * (env.wet || 0)) * (1 - 0.45 * (env.sleet || 0));
    this.trac = grip;
    const airBrake = this.pneumo > 0.35 ? 1 : 0.5;

    // тяга двигателя через КПП (автомат)
    let Fdrive = 0;
    const rev = this.reverse;
    if (this.engineOn && this.engineStarting <= 0) {
      const rpmIdle = 600, rpmMax = 2300;
      // передача
      if (this.gearAuto) {
        if (this.gear <= 0 && !rev && this.throttle > 0.05 && spd < 3) this.gear = 1;
        if (rev && this.gear !== -1) { this.gear = -1; this.shiftTimer = 0.4; this.onShift(); }
        if (!rev && this.gear === -1) { if (spd < 1) { this.gear = 1; this.onShift(); } }
      }
      const ratio = this.gear === -1 ? this.reverseRatio : this.gear > 0 ? this.gearRatios[this.gear] : 0;
      const wheelOmega = spd / this.wheelR;
      let rpmEng = wheelOmega * ratio * this.finalDrive * 60 / (Math.PI * 2);
      // на 1-й передаче — пробуксовка сцепления при трогании
      if (this.gear === 1 || this.gear === -1) rpmEng = Math.max(rpmEng, rpmIdle + this.throttle * 900 * clamp(1 - spd / 3.5, 0, 1));
      if (this.gear === 0) rpmEng = rpmIdle + this.throttle * (rpmMax - rpmIdle) * 0.6;
      rpmEng = Math.max(rpmIdle - 40, Math.min(rpmMax + 60, rpmEng));
      if (this.shiftTimer > 0) this.shiftTimer -= dt;
      // автопереключение
      if (this.gearAuto && this.gear >= 1 && this.shiftTimer <= 0) {
        const up = 1650 + this.throttle * 250, down = 1020;
        if (rpmEng > up && this.gear < 12) { this.gear++; this.shiftTimer = 0.42; this.onShift(); }
        else if (rpmEng < down && this.gear > 1 && (rpmEng < down - 80 || this.throttle < 0.05)) { this.gear--; this.shiftTimer = 0.35; this.onShift(); }
      }
      this.rpm = damp(this.rpm, rpmEng, 9, dt);
      // момент двигателя: полка 1000–1500 об/мин
      const rn = this.rpm;
      const torqueK = smoothstep(450, 900, rn) * (1 - smoothstep(1750, 2250, rn) * 0.6);
      const maxTorque = maxPower / 140 * 1.15; // Н·м (грубо)
      // турбо-яма
      this.turbo = damp(this.turbo, this.throttle, this.rpm > 950 ? 2.4 : 0.8, dt);
      const torque = maxTorque * torqueK * (0.35 + 0.65 * this.turbo);
      if (this.shiftTimer <= 0 && ratio > 0) {
        Fdrive = torque * ratio * this.finalDrive * 0.95 / this.wheelR * this.throttle;
      }
      Fdrive *= grip * (1 - this.dmg.front * 0.7) * (this.engineDamaged ? 0.25 : 1);
      if (this.reverse && this.gear === -1) Fdrive = -Fdrive;
      // тяга на сцепление: колёса не буксуют
      const maxTrac = mass * 9.81 * 0.62 * grip;
      if (Math.abs(Fdrive) > maxTrac) { this.wheelsLip = 1; Fdrive = Math.sign(Fdrive) * maxTrac; } else this.wheelsLip = Math.max(0, this.wheelsLip - dt * 3);
      if (this.gear === 0 && !rev && spd < 0.3) Fdrive = 0;
      // режим движения вперёд: если скорость <0 и не задняя
      if (!rev && this.speed < -0.2) Fdrive = Math.abs(Fdrive);
    } else if (!this.engineOn) {
      this.gear = 0;
      this.gearLabel = 'N';
    }
    this.gearLabel = this.gear === -1 ? 'R' : this.gear === 0 ? 'N' : String(this.gear);
    // тормоз и газ: при включённой передаче (в том числе задней) педаль тормоза служит и «газом»
    if (this.engineOn && this.gear !== 0) { thr = Math.max(thr, brk); brk = 0; }

    // сопротивление: воздух + качение (+ двигатель)
    const Cd = 0.62, A = 9.6;
    const rho = 1.2;
    const Fdrag = 0.5 * rho * Cd * A * this.speed * Math.abs(this.speed);
    const Froll = (this.speed !== 0 ? 1 : 0) * Math.sign(this.speed) * mass * 9.81 * (0.006 + 0.0008 * Math.abs(this.speed)) * (1 + this.rough * 0.4) * (this.trailerOn ? 1 : 0.6);
    const Ferb = this.engineOn ? Math.sign(this.speed) * mass * (this.jake ? 0.9 : 0.12) * (this.rpm > 800 ? 1 : 0.3) * smoothstep(0, 1.5, spd) : 0;
    // автоматическая коробка: передняя или задняя передача выбираются на остановке по педали (при удержании тормоза) или по флажку
    if (this.engineOn && this.engineStarting <= 0 && this.gearAuto) {
      const spd0 = Math.abs(this.speed), holdRev = this.game.settings && this.game.settings.reverseHold !== false;
      const stopBrake = holdRev && inp.brake > 0.4 && inp.throttle < 0.05 && spd0 < 0.35 && !inp.reverse;
      if (!inp.reverse && !(this._revLatch && inp.brake > 0.4)) this._revLatch = false;
      const wantRev = !!inp.reverse || this._revLatch;
      if (stopBrake && this.gear !== -1) { this._revHoldT = (this._revHoldT || 0) + dt; if (this._revHoldT > 0.45) { this._revLatch = true; this._revHoldT = 0; this.onShift(); } }
      else this._revHoldT = 0;
      const revNow = !!inp.reverse || this._revLatch;
      if (revNow !== this.reverse) { this.reverse = revNow; if (spd0 < 1.2) this.speed = 0; this.onShift(); }
      if (revNow) { this.gear = -1; }
      else if (this.gear === -1 && spd0 < 1.2) { this.gear = 1; this.onShift(); }
    }
    // тормоза
    let Fbrake = 0;
    const brakeForce = mass * 7.5 * grip * airBrake * (this.trailerOn ? 1 : 0.85);
    if (this.brake > 0.01 && this.pneumo > 0.2) Fbrake += Math.sign(this.speed) * Math.min(Math.abs(this.speed) * mass / dt, this.brake * brakeForce);
    if (this.handbrake || this.pneumo < 0.2) {
      const hbF = mass * (this.pneumo < 0.2 ? 3.5 : 4.0);
      Fbrake += Math.sign(this.speed) * Math.min(Math.abs(this.speed) * mass / dt, hbF);
    }
    // уклон (вперёд +)
    const Fgrade = -mass * 9.81 * Math.sin(env.slope || 0);
    let a = (Fdrive - Fdrag - Froll - Ferb - Fbrake + Fgrade) / mass;
    let newSpeed = this.speed + a * dt;
    if ((this.handbrake || this.brake > 0.05 || this.pneumo < 0.2) && this.throttle < 0.02) { if (this.speed > 0 && newSpeed < 0 || this.speed < 0 && newSpeed > 0) newSpeed = 0; }
    if (Math.abs(newSpeed) < 0.02 && thr < 0.02 && Math.abs(env.slope || 0) < 0.1) newSpeed = 0;
    const accLong = (newSpeed - this.speed) / Math.max(dt, 1e-4);
    this.speed = newSpeed;
    this.accelLong = damp(this.accelLong, accLong, 8, dt);
    // пределы скорости
    this.speed = clamp(this.speed, -6, 33);
    if (this.engineOn && !this.reverse && this.gear <= 0 && this.throttle < 0.01 && spd < 0.05) this.gear = 0;

    // рулевая кинематика: прицеп ограничивает поворачиваемость
    const wheelbase = (L.wheelbase || 3.75);
    const tanS = Math.tan(this.steer);
    let yawRate = this.speed * tanS / wheelbase;
    // прицеп «тянет» — лёгкое увеличение радиуса и устойчивости
    const latMax = 9.81 * grip * 0.5;
    const latAcc = yawRate * Math.abs(this.speed);
    if (latAcc > latMax) { yawRate *= latMax / latAcc; this.skid = Math.min(1, this.skid + dt); } else this.skid = Math.max(0, this.skid - dt * 0.7);
    // боковой увод
    this.vlat = damp(this.vlat, -yawRate * spd * 0.03 * (env.sleet || 0), 3, dt);
    this.yaw = wrapAngle(this.yaw + yawRate * dt); // yaw >0 = поворот вправо (влево по ходу — отрицательный)
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    // в локальной системе +Z вперёд; в мире yaw — угол от +Z к +X
    this.x += (fx * this.speed - fz * this.vlat) * dt;
    this.z += (fz * this.speed + fx * this.vlat) * dt;
    this.odo += Math.abs(this.speed) * dt / 1000;
    this.y = this.game && this.game.truck ? this.game.truck.y : this.y;
    this.latAccel = damp(this.latAccel, yawRate * this.speed, 6, dt);
    this.accel = this.accelLong;
    if (this.engineOn) this.driveTime += dt;
    this.yawRate = yawRate;

    // подвеска и качание кабины: пружины-демпферы
    const cabLen = 2.2, cabH = 1.6;
    const fxw = Math.sin(this.yaw), fzw = Math.cos(this.yaw);
    const slopeFront = ((this.game && this.game.slopeAt) ? this.game.slopeAt(this.x + fxw * 2.2, this.z + fzw * 2.2, fxw, fzw) : 0);
    const pitchTarget = clamp(-accLong * 0.012 - slopeFront * 0.55, -0.11, 0.13);
    const rollTarget = clamp(this.latAccel * 0.011, -0.11, 0.11);
    this.cabPitchV += ((pitchTarget - this.cabPitch) * 60 - this.cabPitchV * 7) * dt;
    this.cabPitch += this.cabPitchV * dt;
    this.cabRollV += ((rollTarget - this.cabRoll) * 55 - this.cabRollV * 6.5) * dt;
    this.cabRoll += this.cabRollV * dt;
    // повреждения: кабина перекошена и «просела»
    if (this.dmg.cab > 0) {
      this.cabPitch += this.dmg.cab * 0.06;
      this.cabRoll += this.dmg.cab * 0.03;
    }
    // вертикальная тряска от дороги
    const v = Math.abs(this.speed);
    const roughAmp = (0.25 + this.rough * 2.2) * Math.min(1, v / 12);
    const r = this.rough;
    const bumps = (Math.sin(t * 13.1) * 0.5 + Math.sin(t * 21.7 + 1.3) * 0.3 + Math.sin(t * 33.3 + 2.1) * 0.2) * roughAmp * 0.02;
    this.suspV += ((-this.susp) * 90 - this.suspV * 9) * dt + bumps * 30 * dt * 10;
    this.susp += this.suspV * dt;
    this.cabBounce = this.susp;
    this.bump = Math.max(0, this.bump - dt * 2.5);
    // дворники
    this.updateWiper(dt);
    // гудок
    this.horn = Math.max(0, this.horn - dt);
  }

  onShift() { this.lastShiftRpm = this.rpm; this.game.audio && this.game.audio.shift(this.gear); }

  updateWiper(dt) {
    const w = this.wiper;
    const speed = this.wiperMode === 3 ? 1.35 : this.wiperMode === 2 ? 0.8 : this.wiperMode === 1 ? 0.8 : 0;
    if (this.wiperMode > 0) {
      if (!w.active) { w.phase = 0; w.active = true; w.dir = 1; }
      let period = this.wiperMode === 1 ? 2.6 : 1 / speed * 2.0;
      if (this.wiperMode === 1) {
        w.wait = (w.wait || 0) - dt;
        if (w.wait <= 0) {
          w.phase += dt * 1.25;
          if (w.phase >= 1) { w.phase = 0; w.wait = 1.3; }
        }
      } else w.phase = (w.phase + dt * speed) % 1;
      const p = w.phase < 0.5 ? w.phase * 2 : 2 - w.phase * 2; // 0..1..0
      w.angle = smoothstep(0, 1, p);
      w.angle2 = clamp((w.phase - 0.04) * (w.phase < 0.5 ? 2.17 : 2.08), 0, 1);
      if (w.phase >= 0.5) w.angle2 = clamp(2 - w.phase * 2.04, 0, 1);
      w.clear = w.angle;
      w.after = 1;
      if (w.prevDir !== (w.phase < 0.5)) { w.prevDir = w.phase < 0.5; this.game.audio && this.game.audio.wiper(); }
    } else if (w.active) {
      // доводим щетки в нижнее положение
      w.phase += dt * 1.2;
      if (w.phase >= 1) { w.phase = 0; w.active = false; w.angle = 0; w.angle2 = 0; }
      else {
        const p = w.phase < 0.5 ? w.phase * 2 : 1 - (w.phase - 0.5) * 2 * 2;
        w.angle = clamp(w.phase < 0.5 ? 1 - w.phase * 2 : 0, 0, 1);
        w.angle2 = w.angle;
      }
      w.after = Math.max(0, w.after - dt * 0.3);
    }
  }

  hornPress() { this.horn = 0.6; this.game.audio && this.game.audio.horn(); }

  // удар: скорость и направление (в системе машины: 1 — спереди, -1 — сзади)
  applyImpact(impact) {
    // impact: {dv (потеря скорости м/с), side: 'front'|'rear'|'left'|'right', strength 0..1, obstacle}
    const d = this.dmg;
    const s = impact.strength;
    if (impact.side === 'front') {
      d.front = clamp(d.front + s, 0, 1);
      d.cab = clamp(d.cab + s * 0.8, 0, 1);
      d.glass = clamp(d.glass + s * 1.2, 0, 1);
      if (s > 0.3) { d.wheel[0] = clamp(d.wheel[0] + s, 0, 1); d.wheel[1] = clamp(d.wheel[1] + s, 0, 1); }
      if (s > 0.6) { d.air = 1; this.engineDamaged = true; this.engineOn = false; }
    } else if (impact.side === 'rear') {
      d.trailer = clamp(d.trailer + s, 0, 1);
    } else {
      const i = impact.side === 'left' ? 1 : 0;
      d.wheel[i] = clamp(d.wheel[i] + s * 0.6, 0, 1);
      d.cab = clamp(d.cab + s * 0.3, 0, 1);
      d.trailer = clamp(d.trailer + s * 0.4, 0, 1);
    }
    d.total = clamp(Math.max(d.front, d.cab * 0.8, d.trailer * 0.5, d.cargo * 0.4) + 0.3 * d.glass, 0, 1);
    this.impact = { ...impact, t: 0 };
    this.bump = Math.max(this.bump || 0, s);
    // импульс в подвеску кабины
    this.cabPitchV = (this.cabPitchV || 0) + (impact.side === 'front' ? 1 : -0.5) * s * 3.2;
    this.cabBounceV = (this.cabBounceV || 0) + s * 2.2;
    this.speed *= (1 - s * 0.95);
    if (this.tp) this.tp.osc = (this.tp.osc || 0) + s * 0.6;
    this.game.audio && this.game.audio.crash(s);
    this.game.events && this.game.events.emit('impact', impact);
  }
}

// ------------------------------------------------------------- полуприцеп («крюк» в точке седла)
function initTrailerState(len, mass) {
  return { yaw: 0, d: null, len, mass, on: true, jackknife: 0, yawRate: 0, pitch: 0, roll: 0, vlat: 0, initialized: false, slide: 0, osc: 0 };
}

// длины (от центра седла): передний свес, задний свес
function trailerDims(typeId) {
  switch (typeId) {
    case 'tanker': return { front: 1.0, rear: 10.4, mass: 26000 };
    case 'container': return { front: 0.95, rear: 11.45, mass: 29500 };
    case 'flatbed': return { front: 0.5, rear: 11.7, mass: 10500 };
    default: return { front: 1.1, rear: 12.5, mass: 19500 };
  }
}

Object.assign(EH, { initTrailerState, trailerDims, TruckSim });
})();

// ===== truckentity.js =====
(function(){
// Сущность грузовика: объединяет физику, модель тягача, полуприцеп, кабину, свет, эффекты и повреждения.
const THREE = EH.THREE;
const { buildTractor, buildTrailer, TRUCKS, TRAILERS, DEFAULT_CUSTOM } = EH;
const { Cabin, CABIN_L } = EH;
const { initTrailerState, trailerDims } = EH;
const { clamp, lerp, damp, smoothstep, mulberry32 } = EH;
const { G: GU } = EH;
class Truck {
  constructor(game, assets, def, trailerId, custom) {
    this.game = game;
    this.assets = assets;
    this.def = def;
    this.custom = { ...DEFAULT_CUSTOM, ...custom };
    this.trailerId = trailerId;
    this.sim = game.sim;
    this.pos = new THREE.Vector3();
    this.y = 0;
    this.route = null; this.routeS = 0; this.dir = 1; this.lane = 0; this.laneFrac = 0; this.onRoad = true; this.offDist = 0; this.offType = 'asphalt'; this.region = 0; this.crashed = false;
    this.cabShake = new THREE.Vector3();
    this.time = 0;
    this.build();
  }

  build() {
    const game = this.game, assets = this.assets;
    this.root = new THREE.Group();
    this.tractor = buildTractor(assets, this.def, this.custom);
    this.speed = 0; // зеркало sim.speed для систем, которым передаётся только сущность тягача
    this.root.add(this.tractor);
    this.cabGroup = this.tractor.userData.cab;
    // полуприцеп
    this.setTrailer(this.trailerId, false);
    // кабина
    this.cabin = new Cabin(game, assets, this.def, this.custom);
    this.cabGroup.add(this.cabin.group);
    // свет
    this.buildLights();
    // тень на земле (контакт)
    this.buildBlobs();
    // брызги из-под колёс
    this.buildSpray();
    // кабина тягача качается отдельно: подвеска кабины
    game.scene.add(this.root);
    this.sim.wheelR = this.def.wheelR;
  }

  setTrailer(typeId, reset = true) {
    const game = this.game;
    if (this.trailerObj) { this.root.remove(this.trailerObj); disposeTree(this.trailerObj); this.trailerObj = null; }
    this.trailerId = typeId;
    this.tdims = trailerDims(typeId);
    this.sim.tp = initTrailerState(this.tdims.rear + this.tdims.front, this.tdims.mass);
    this.sim.trailerOn = true;
    this.trailerObj = buildTrailer(this.assets, typeId, { disc: this.custom.disc, color: this.custom.trailerColor != null ? this.custom.trailerColor : null });
    this.root.add(this.trailerObj);
    this.trailerObj.rotation.order = 'YXZ';
    // положение начала прицепа в его системе: шкворень в 1.3 м от передней кромки
    this.kingZ = 1.3;
    // тень
    if (this.trailerBlob) { this.root.remove(this.trailerBlob); }
    const tex = this.assets.tex.blob;
    this.trailerBlob = new THREE.Mesh(new THREE.PlaneGeometry(3.4, this.tdims.rear + 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 0.6, color: 0x000000, polygonOffset: true, polygonOffsetFactor: -6 }));
    this.trailerBlob.renderOrder = 1;
    this.root.add(this.trailerBlob);
  }

  buildLights() {
    const game = this.game;
    this.lamp = new THREE.Group();
    this.cabGroup.add(this.lamp);
    const lamps = [];
    for (const sx of [-0.92, 0.92]) {
      const sp = new THREE.SpotLight(0xfff1d6, 0, 150, 0.62, 0.55, 1.3);
      sp.position.set(sx, this.def.hoodFrontY + 0.06, this.def.cab.len + 0.15);
      sp.target.position.set(sx * 0.4, -0.9, this.def.cab.len + 22);
      this.lamp.add(sp, sp.target);
      sp.castShadow = false;
      lamps.push(sp);
    }
    this.spots = lamps;
    // свет от фар на асфальт вблизи: «конус» проекции (без теней) + ореол на знаках — эмиссия знаков зависит от lampOn
    this.beams = new THREE.Group();
    this.lamp.add(this.beams);
    const beamTex = makeBeamTexture();
    const beamMat = new THREE.MeshBasicMaterial({ map: beamTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.0, polygonOffset: true, polygonOffsetFactor: -3 });
    this.beamMats = beamMat;
    for (const sx of [-0.92, 0.92]) {
      const b = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 26, 1, 1).rotateX(-Math.PI / 2), beamMat);
      b.position.set(sx * 0.6, 0.06 - 0.0, this.def.cab.len + 0.2 + 12.5);
      b.userData.sx = sx;
      b.renderOrder = 2;
      this.beams.add(b);
    }
    // красные отсветы стопов и поворотников на дороге
    const glowTex = this.assets.tex.glow;
    this.groundGlow = [];
    for (const [x, z, col, k] of [[0, -0.5, 0xff2010, 'rear']]) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(4, 3).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: glowTex, color: col, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 }));
      m.position.set(x, 0.07, z);
      m.renderOrder = 2;
      this.root.add(m);
      this.groundGlow.push(m);
    }
    // ореолы вокруг фар (спрайты)
    this.halos = [];
    const haloMat = new THREE.SpriteMaterial({ map: glowTex, color: 0xfff0d0, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 });
    for (const sx of [-0.92, 0.92]) {
      const s = new THREE.Sprite(haloMat);
      s.position.set(sx, this.def.hoodFrontY + 0.06, this.def.cab.len + 0.22);
      s.scale.set(1.1, 1.1, 1);
      this.lamp.add(s);
      this.halos.push(s);
    }
    this.haloMat = haloMat;
    // проблесковые маячки: свет
    if (this.custom.beacons) {
      this.beaconLight = new THREE.PointLight(0xff8a00, 0, 30, 1.6);
      this.beaconLight.position.set(0, this.def.cab.roofY + 0.5, this.def.cab.len - 0.6);
      this.cabGroup.add(this.beaconLight);
    }
  }

  buildBlobs() {
    const tex = this.assets.tex.blob;
    const m = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 0.55, color: 0x000000, polygonOffset: true, polygonOffsetFactor: -6 });
    this.tractorBlob = new THREE.Mesh(new THREE.PlaneGeometry(3.3, 7.2).rotateX(-Math.PI / 2), m);
    this.tractorBlob.position.set(0, 0, 2.3);
    this.tractorBlob.renderOrder = 1;
    this.root.add(this.tractorBlob);
    const tm = m.clone();
    this.trailerBlob = new THREE.Mesh(new THREE.PlaneGeometry(3.3, 12).rotateX(-Math.PI / 2), tm);
    this.trailerBlob.renderOrder = 1;
    this.root.add(this.trailerBlob);
  }

  buildSpray() {
    // брызги из-под колёс и шлейф мокрой дороги — пул спрайтов
    const N = this.game.quality.sprayAll ? this.game.quality.spray : this.game.quality.sprayTruck || 140;
    this.sprayN = N;
    const mat = new THREE.SpriteMaterial({ map: this.assets.tex.spray, transparent: true, depthWrite: false, opacity: 0.0, color: 0xd8dde4 });
    this.spray = [];
    this.sprayPool = new THREE.Group();
    this.root.add(this.sprayPool);
    for (let i = 0; i < N; i++) {
      const s = new THREE.Sprite(mat.clone());
      s.visible = false;
      this.sprayPool.add(s);
      this.spray.push({ s, life: 0, max: 1, vx: 0, vy: 0, vz: 0, size: 1 });
    }
    this.sprayIdx = 0;
    this.sprayRate = 0;
  }

  emitSpray(dt, wet) {
    const v = Math.abs(this.sim.speed);
    const n = this.sprayN;
    if (v < 2 || wet < 0.15) { for (const p of this.spray) if (p.life > 0) this.stepSpray(p, dt); return; }
    const rate = Math.min(1, v / 22) * wet * n * 1.4;
    this.sprayRate += rate * dt;
    const yaw = this.sim.yaw;
    const fx = Math.sin(yaw), fz = Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw);
    // точки выброса: за задними колёсами тягача и прицепа (в мире)
    const sources = [];
    const W = this.def.cab.width / 2;
    const zRear = this.def._zAxR;
    for (const s of [-1, 1]) sources.push([this.sim.x + fx * (zRear - 0.6) - rx * s * (W - 0.3), this.sim.z + fz * (zRear - 0.6) - rz * s * (W - 0.3), 0.55]);
    if (this.sim.tp && this.trailerObj) {
      const tp = this.sim.tp;
      const sx = this.sim.x + fx * this.def._saddleZ, sz = this.sim.z + fz * this.def._saddleZ;
      const ty = tp.yaw;
      const tfx = Math.sin(ty), tfz = Math.cos(ty), trx = Math.cos(ty), trz = -Math.sin(ty);
      const zAx = -this.tdims.rear + 1.3;
      for (const s of [-1, 1]) sources.push([sx + tfx * zAx - trx * s * 1.1, sz + tfz * zAx - trz * s * 1.1, 0.8]);
    }
    while (this.sprayRate >= 1) {
      this.sprayRate -= 1;
      const p = this.spray[this.sprayIdx];
      this.sprayIdx = (this.sprayIdx + 1) % n;
      const src = sources[Math.floor(Math.random() * sources.length)];
      p.max = p.life = 0.5 + Math.random() * 0.5;
      p.size = src[2] * (0.6 + Math.random() * 0.7);
      const back = v * (0.15 + Math.random() * 0.12);
      const lat = (Math.random() - 0.5) * 1.2;
      p.vx = fx * (this.sim.speed - back) * 0.25 + rx * lat;
      p.vz = fz * (this.sim.speed - back) * 0.25 + rz * lat;
      p.vy = 0.6 + Math.random() * 1.4;
      // позиции спрайтов храним в мировых координатах, но группа — дочерняя root -> переводим в локальные
      p.wx = src[0]; p.wz = src[1]; p.wy = this.y + 0.25;
      p.s.visible = true;
    }
    for (const p of this.spray) if (p.life > 0) this.stepSpray(p, dt);
  }

  stepSpray(p, dt) {
    p.life -= dt;
    if (p.life <= 0) { p.s.visible = false; return; }
    p.wx += p.vx * dt; p.wz += p.vz * dt; p.wy += p.vy * dt; p.vy -= 0.8 * dt;
    const k = 1 - p.life / p.max;
    const sz = p.size * (0.8 + k * 3.2);
    p.s.scale.set(sz, sz * 0.7, 1);
    p.s.material.opacity = 0.42 * (1 - k) * (1 - k * 0.3);
    // в локальные координаты root (root не имеет поворота, только положение/поворот по yaw)
    const dx = p.wx - this.sim.x, dz = p.wz - this.sim.z;
    const yaw = this.sim.yaw;
    const c = Math.cos(yaw), s = Math.sin(yaw);
    p.s.position.set(dx * c - dz * s, p.wy - this.y, dx * s + dz * c);
  }

  // -------------------------------------------------------------- основной шаг
  update(dt, ctx) {
    // ctx: {time, night, inTunnel, tunnelFlash, cameraMode, steeringView}
    const sim = this.sim, def = this.def;
    this.time = ctx.time;
    const terrain = this.game.terrain;
    const fx = Math.sin(sim.yaw), fz = Math.cos(sim.yaw);
    // высота: под передней и задней осью — для тангажа
    const zF = def._zAxF, zR = def._zAxR;
    const yaw = sim.yaw;
    const px = (zl) => sim.x + fx * zl, pz = (zl) => sim.z + fz * zl;
    const yF = this.groundAt(px(zF), pz(zF)), yR = this.groundAt(px(zR), pz(zR));
    const yC = this.groundAt(sim.x + fx * 2.2, sim.z + fz * 2.2);
    const baseY = (yF + yR) / 2;
    const pitch = Math.atan2(yF - yR, zR - zF);
    // боковой уклон (дорога с уклоном, обочина)
    const rx = -fz, rz = fx;
    const yL = this.groundAt(sim.x + fx * zF + rx * 1.2, sim.z + fz * zF + rz * 1.2), yRt = this.groundAt(sim.x + fx * zF - rx * 1.2, sim.z + fz * zF - rz * 1.2);
    const roadRoll = Math.atan2(yL - yRt, 2.4);
    this.y = damp(this.y, baseY, 20, dt);
    this.pos.set(sim.x, this.y, sim.z);
    this.speed = sim.speed;
    this.root.position.set(sim.x, this.y, sim.z);
    this.root.rotation.y = yaw;
    this.root.rotation.order = 'YXZ';
    this.root.rotation.x = -pitch; // +Z вперёд: положительный наклон вокруг X опускает нос
    this.root.rotation.z = roadRoll;
    // подвеска: рама чуть приседает, кабина качается сильнее
    const sus = sim.susp * 0.6;
    this.tractor.position.y = sus * 0.5 - sim.dmg.front * 0.0;
    const ud = this.tractor.userData;
    const cabPitch = sim.cabPitch + sim.cabBounce * 0.6 + (ctx.cabPitchExtra || 0);
    const cabRoll = sim.cabRoll + (ctx.cabRollExtra || 0);
    this.cabShake.set(cabRoll, 0, cabPitch); // x=крен, z=тангаж (вокруг X машины — это боковой крен, вокруг Z — тангаж? см. ниже)
    // В системе машины: X — влево, Z — вперёд. Тангаж (клевок носом) — поворот вокруг X. Крен — вокруг Z.
    const cabPivotZ = 1.1, cabPivotY = 1.15;
    this.cabGroup.rotation.x = -cabPitch - sim.dmg.front * 0.05;
    this.cabGroup.rotation.z = cabRoll + sim.dmg.cab * 0.03;
    this.crashed = sim.dmg.front > 0.55 || sim.dmg.cab > 0.7;
    this.cabGroup.position.y = -sim.cabBounce * 1.2 - sim.dmg.cab * 0.05;
    // смещение центра вращения кабины к её подвеске
    this.cabGroup.position.z = 0;

    // колёса
    const steer = sim.steer;
    this.wheelAngle = (this.wheelAngle || 0) + sim.speed / def.wheelR * dt;
    let wi = 0;
    for (const w of ud.wheels) {
      const steerK = w.steerable ? 1 : 0;
      w.pivot.rotation.y = steerK ? steer * (w.side > 0 ? 1 : 1) : 0;
      // повреждённое колесо перекошено
      const dmgIdx = w.steerable ? (w.side > 0 ? 1 : 0) : (w.side > 0 ? 3 : 2);
      const wd = sim.dmg.wheel[dmgIdx] || 0;
      w.spin.rotation.x = this.wheelAngle * (wd > 0.5 ? 0.9 : 1);
      w.pivot.rotation.z = wd * 0.18 * w.side;
      w.pivot.position.y = def.wheelR - wd * 0.07;
    }
    // дворники: угол от 0 (внизу, горизонтально) до 1 (вверх)
    const wp = sim.wiper;
    for (const w of ud.wiperArms) {
      const a = w.side > 0 ? lerp(-1.42, 0.2, wp.angle) : lerp(-1.0, 0.25, wp.angle2);
      w.arm.rotation.z = -w.side * (1.45 - wp.angle * 1.6) * (w.side > 0 ? 1 : 0.85) - (w.side < 0 ? 0.25 : 0);
    }
    // фонари и фары
    this.updateLights(dt, ctx);
    // поворотники
    const blinkOn = (Math.floor(this.time * 2.8) % 2) === 0;
    const bL = sim.hazards || sim.blink === -1, bR = sim.hazards || sim.blink === 1;
    const lampLit = sim.lights >= 1 || ctx.inTunnel > 0.5;
    const lightsOn = sim.lights >= 2 || (ctx.inTunnel > 0.5 && this.game.settings.autoLights !== false) || (sim.lights === 0 && ctx.night > 0.5 && this.game.settings.autoLights !== false);
    const high = sim.lights === 3;
    this.blinkState = { L: bL && blinkOn, R: bR && blinkOn, hazard: sim.hazards };
    const inten = lightsOn ? (high ? 6.0 : 3.2) : 0;
    for (const l of ud.lamps) {
      l.userData.lensMat.emissiveIntensity = inten;
      l.userData.drlMat.emissiveIntensity = (sim.engineOn || lightsOn) ? (ctx.night > 0.3 ? 2.2 : 1.2) : 0;
    }
    if (ud.lightBar) ud.lightBar.material.emissiveIntensity = (sim.engineOn || lightsOn) ? (ctx.night > 0.3 ? 3.0 : 1.4) : 0;
    const turnL = this.blinkState.L ? 4 : 0, turnR = this.blinkState.R ? 4 : 0;
    // lamps[0] — слева по ходу (x<0)? В нашей системе +X — влево по ходу? См. примечание о координатах.
    // В системе тягача +Z вперёд, +X — влево (взгляд по +Z: слева +X при правой системе... фактически для наблюдателя сзади, смотрящего по +Z, +X справа).
    // лампы с положительным x (в кабине водитель сидит при +x) — левые по ходу
    let li = 0, ri = 1;
    if (ud.lamps[0].position.x < 0) { li = 1; ri = 0; }
    ud.lamps[li].userData.indMat.emissiveIntensity = turnL;
    ud.lamps[ri].userData.indMat.emissiveIntensity = turnR;
    let mi = 0, mj = 1;
    if (ud.mirrorInd[0].userData && ud.mirrorInd[0].userData.x < 0) { mi = 1; mj = 0; }
    ud.mirrorInd[mi].emissiveIntensity = turnL;
    ud.mirrorInd[mj].emissiveIntensity = turnR;
    for (const f of ud.fogs) f.emissiveIntensity = lightsOn ? 2.0 : 0;
    for (const v of ud.visorLights) v.material.emissiveIntensity = lightsOn ? (ctx.night > 0.3 ? 3.5 : 0.6) : 0;
    if (ud.extras.extraLights) for (const l of ud.extras.extraLights) l.material.emissiveIntensity = high ? 6 : lightsOn ? 1.2 : 0;
    if (ud.extras.beacons) {
      const ph = (this.time * 1.6) % 1;
      ud.extras.beacons.forEach((m, i) => { m.emissiveIntensity = (ph < 0.12 && i === 0) || (ph > 0.5 && ph < 0.62 && i === 1) ? 9 : 0.6; });
      if (this.beaconLight) this.beaconLight.intensity = (ph < 0.12 || (ph > 0.5 && ph < 0.62)) ? 30 : 3;
    }
    // стопы и габариты
    const braking = sim.brake > 0.05 || sim.handbrake || sim.pneumo < 0.2;
    const tailI = (lampLit || lightsOn ? 1.0 : 0.15) + (braking ? 3.5 : 0);
    ud.tailMat.emissiveIntensity = tailI;
    if (this.trailerObj) {
      const res = this.trailerObj.userData.res;
      res.tailMat.emissiveIntensity = tailI;
      res.indL.emissiveIntensity = turnL;
      res.indR.emissiveIntensity = turnR;
      res.sideMarker.emissiveIntensity = lampLit || lightsOn ? 2.2 : 0.25;
    }
    // фара-прожекторы
    const ql = this.game.quality;
    const spotsOn = ql.pointLights !== false;
    for (const sp of this.spots) {
      sp.visible = spotsOn;
      sp.intensity = lightsOn ? (high ? 260 : 150) * (1 + ctx.night * 0.6) : 0;
    }
    this.lightLevel = lightsOn ? (high ? 1.5 : 1) : 0;
    this.lightsOn = lightsOn;
    // луч на дороге
    const showBeam = lightsOn ? clamp(Math.max(ctx.night, ctx.inTunnel, 0.25), 0, 1) : 0;
    this.beamMats.opacity = showBeam * (0.5 + 0.25 * (this.game.weather ? this.game.weather.current.rain : 0));
    this.haloMat.opacity = lightsOn ? 0.55 + 0.3 * Math.max(ctx.night, ctx.inTunnel) : 0;
    // балки лежат на дороге (не в кабине)
    this.beams.visible = true;
    this.groundGlow[0].visible = ql.pointLights !== false || true;
    // красный отсвет на дороге под стопами
    const gg = this.groundGlow[0];
    if (this.trailerObj) {
      const tp = this.sim.tp;
      const yawT = tp.yaw;
      const fxT = Math.sin(yawT), fzT = Math.cos(yawT);
      const sdx = sim.x + fx * def._saddleZ, sdz = sim.z + fz * def._saddleZ;
      const rx2 = sdx - fxT * this.tdims.rear, rz2 = sdz - fzT * this.tdims.rear;
      // в локальные координаты тягача
      const dx = rx2 - sim.x, dz = rz2 - sim.z;
      const c = Math.cos(yaw), s = Math.sin(yaw);
      gg.position.set(dx * c - dz * s, 0.08, dx * s + dz * c - 0.2);
    }
    gg.material.opacity = (lampLit || lightsOn ? 0.1 : 0) + (braking ? 0.4 : 0);
    // отражения на знаках и асфальте от фар
    GU.uTruckPos.value.set(sim.x, this.y, sim.z);
    // полуприцеп
    this.updateTrailer(dt, ctx, braking, lampLit || lightsOn);
    // брызги
    const wet = this.game.weather ? Math.max(this.game.weather.wetness, this.game.weather.current.rain) : 0;
    this.emitSpray(dt, wet);
    // повреждения: лобовое стекло
    this.updateDamage(dt);
    // тени-пятна
    const gy = Math.min(yF, yR) + 0.04;
    this.tractorBlob.position.set(0, gy - this.y + 0.04, 2.4);
    // водитель виден только снаружи
    if (ud.driverHead) ud.driverHead.visible = ctx.cameraMode !== 'cabin';
    // прицеп включён/выключен (сцепка задаётся в гараже, в игре не меняется)
    if (this.trailerObj) this.trailerObj.visible = sim.trailerOn !== false;
    if (this.trailerBlob) this.trailerBlob.visible = sim.trailerOn !== false;
  }

  groundAt(x, z) {
    const t = this.game.terrain;
    const ri = this._ri || (this._ri = {});
    return t.groundHeight(x, z, ri, true);
  }

  updateTrailer(dt, ctx, braking, lit) {
    const sim = this.sim, tp = sim.tp;
    const def = this.def;
    if (!this.trailerObj || !tp) return;
    const fx = Math.sin(sim.yaw), fz = Math.cos(sim.yaw);
    // точка седла в мире
    const sdx = sim.x + fx * def._saddleZ, sdz = sim.z + fz * def._saddleZ;
    if (!tp.initialized) {
      tp.yaw = sim.yaw; tp.initialized = true; tp.yawRate = 0; tp.roll = 0; tp.pitch = 0; tp.osc = 0;
    }
    // угол между курсом тягача и прицепом
    const hitch = def._saddleZ;
    const lenRear = this.tdims.rear;
    const v = sim.speed;
    const yawRate = sim.yawRate || 0;
    const Lh = Math.hypot(hitch, lenRear);
    const sinG = Math.sin(sim.yaw - tp.yaw);
    let tyawRate = (v / Lh) * sinG - (hitch / Lh) * yawRate * 0.0;
    // динамика: лёгкая инерция и демпфирование
    tp.yawRate = damp(tp.yawRate, tyawRate, 12, dt);
    // «складывание» (jackknife) при торможении на скользкой дороге
    const slideForce = (sim.brake > 0.6 ? 1 : 0) * Math.abs(v) * (1 - sim.trac) * 0.02 * (this.game.weather ? this.game.weather.wetness : 0);
    tp.yaw += tp.yawRate * dt + (Math.random() - 0.5) * slideForce * dt * 10;
    // угол складывания ограничен конструктивно (~95°)
    let g = wrapPi(sim.yaw - tp.yaw);
    const maxG = 1.62;
    if (Math.abs(g) > maxG) { tp.yaw = sim.yaw - Math.sign(g) * maxG; tp.jackknife = 1; } else tp.jackknife = Math.max(0, tp.jackknife - dt * 0.5);
    // инерция груза: раскачивание прицепа (боковой крен)
    const lat = sim.latAccel || 0;
    const targetRoll = clamp(-lat * 0.016 - tp.yawRate * v * 0.004, -0.13, 0.13);
    tp.rollV = (tp.rollV || 0) + ((targetRoll - tp.roll) * 22 - (tp.rollV || 0) * 3.2) * dt;
    tp.roll += tp.rollV * dt;
    // продольная раскачка груза
    let targetPitch = clamp(sim.accelLong * -0.006, -0.03, 0.03) + (tp.osc || 0) * 0.05;
    tp.osc = (tp.osc || 0) * Math.exp(-1.6 * dt);
    tp.pitchV = (tp.pitchV || 0) + ((targetPitch - tp.pitch) * 26 - (tp.pitchV || 0) * 4) * dt;
    tp.pitch += tp.pitchV * dt;
    // высоты по осям прицепа
    const tfx = Math.sin(tp.yaw), tfz = Math.cos(tp.yaw);
    const yKing = this.groundAt(sdx, sdz) + def._saddleY + 0.06;
    const zAxle = -lenRear + 1.9 + 1.31; // середина тележки (в системе прицепа, z<0)
    const axX = sdx + tfx * zAxle, axZ = sdz + tfz * zAxle;
    const yAx = this.groundAt(axX, axZ);
    const yAxL = this.groundAt(axX + tfz * 1.1, axZ - tfx * 1.1), yAxR = this.groundAt(axX - tfz * 1.1, axZ + tfx * 1.1);
    const baseY = (yKing + yAx) / 2;
    tp.y = tp.y == null ? baseY : damp(tp.y, baseY, 20, dt);
    // положение объекта прицепа: шкворень должен оказаться в точке седла
    // объект прицепа: начало координат — передняя кромка, шкворень на z = -kingZ? В модели прицепа передняя кромка при z=0, длина идёт в -Z.
    const kx = sdx - tfx * this.kingZ, kz = sdz - tfz * this.kingZ;
    const dx = kx - sim.x, dz = kz - sim.z;
    const c = Math.cos(sim.yaw), s = Math.sin(sim.yaw);
    const local = this.trailerObj;
    local.position.set(dx * c - dz * s, tp.y - this.y, dx * s + dz * c);
    local.rotation.y = wrapPi(tp.yaw - sim.yaw);
    local.rotation.order = 'YXZ';
    const grade = Math.atan2(yKing - yAx, Math.abs(zAxle));
    const roadRoll = Math.atan2(yAxL - yAxR, 2.2);
    // точный тангаж прицепа: чтобы задняя часть легла на дорогу
    local.rotation.x = -grade + tp.pitch;
    local.rotation.z = -roadRoll + tp.roll;
    // колёса прицепа
    this.trWheelAngle = (this.trWheelAngle || 0) + v / 0.5 * dt;
    const ud = local.userData;
    for (const w of ud.res.wheels) w.spin.rotation.x = this.trWheelAngle;
    // габаритные огни сзади
    if (this.trailerBlob) {
      this.trailerBlob.position.set(local.position.x - tfx * 0 + (sdx + tfx * (-this.tdims.rear / 2 + this.kingZ) - sim.x) * c - (sdz + tfz * (-this.tdims.rear / 2 + this.kingZ) - sim.z) * s, 0.05, (sdx + tfx * (-this.tdims.rear / 2 + this.kingZ) - sim.x) * s + (sdz + tfz * (-this.tdims.rear / 2 + this.kingZ) - sim.z) * c);
      this.trailerBlob.rotation.y = wrapPi(tp.yaw - sim.yaw);
    }
    // шланги
    this.tractor.userData.hoses.rotation.x = -grade * 0.5 + tp.pitch;
  }

  updateLights(dt, ctx) { /* собрано в update */ }

  updateDamage(dt) {
    const sim = this.sim, d = sim.dmg, ud = this.tractor.userData;
    // трещины на лобовом стекле (канвас-текстура) — в виде из кабины
    if (d.glass > 0.02 && this.cabin) this.cabin.setGlassDamage && this.cabin.setGlassDamage(d.glass);
    // деформация переда: кабина смещается вниз-назад, бампер вмятый
    if (d.front > 0) {
      this.cabGroup.position.z = -d.front * 0.22;
      this.cabGroup.position.y -= d.front * 0.1;
      this.cabGroup.rotation.x += d.front * 0.05;
    }
    // разбитые фары
    if (d.front > 0.4) for (const l of ud.lamps) { if (Math.random() < 0.01) l.userData.lensMat.emissiveIntensity *= 0.1; }
  }

  // положение центра руля в мире (для проверки посадки камеры)
  wheelHubWorld(out) {
    if (!this.cabin) return out.set(0, 0, 0);
    this.root.updateMatrixWorld(true);
    this.cabin.hub.getWorldPosition(out);
    return out;
  }
  cabinMatrix() { this.root.updateMatrixWorld(true); return this.cabin.group.matrixWorld; }

  dispose() {
    const g = this.game.scene;
    g.remove(this.root);
    disposeTree(this.root);
  }
}

function wrapPi(a) { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; }

function disposeTree(o) {
  o.traverse((c) => {
    if (c.geometry) c.geometry.dispose && c.geometry.dispose();
  });
}

function makeBeamTexture() {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 256;
  const x = c.getContext('2d');
  x.clearRect(0, 0, 128, 256);
  for (let j = 0; j < 256; j++) for (let i = 0; i < 128; i++) {
    const u = (i / 127 - 0.5) * 2, v = j / 255; // v=0 ближний край, 1 дальний
    const spread = 0.22 + v * 0.85;
    const a = Math.exp(-(u * u) / (spread * spread) * 3.2) * Math.pow(1 - v, 1.3) * Math.min(1, v * 14) ;
    const hot = Math.exp(-((u * 1.4) ** 2 + (v - 0.55) ** 2 * 6) * 4) * 0.5;
    const al = Math.min(1, a * 0.7 + hot);
    x.fillStyle = `rgba(255,244,220,${al.toFixed(3)})`;
    x.fillRect(i, j, 1, 1);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

Object.assign(EH, { wrapPi, Truck });
})();

// ===== road.js =====
(function(){
// Дороги, полосы разметки, обочины, отбойники, тоннели, виадуки, знаки, фонари, развязки.
// Вся дорожная геометрия генерируется процедурно вдоль сплайнов маршрутов (worldmap.js).
const THREE = EH.THREE;
const { GeoBuilder, roundedBox, box, cyl, plane, sphere } = EH;
const { patchRoad, patchGround, G: GU } = EH;
const { clamp, lerp, smoothstep, mulberry32, damp } = EH;
const { REG } = EH;
const { isViaduct } = EH;
const LANE_W = 3.7;
const MEDIAN = 1.2;

// смещение центра полосы вправо по ходу при движении в направлении dir (+1 = вдоль s, -1 = против)
function laneCenterOffset(route, i, laneIndex, dir) {
  const lanes = route.lanes[i];
  const type = route.type;
  if (type === 'autobahn') {
    const w = LANE_W;
    // внутренний край своей проезжей части
    const inner = MEDIAN / 2;
    // для движения вдоль s: правая сторона — положительное смещение
    return dir > 0 ? inner + w * (laneIndex + 0.5) : -(inner + w * (laneIndex + 0.5));
  }
  if (type === 'port') {
    const w = 3.5;
    return dir > 0 ? w * (laneIndex + 0.5) : -(w * (laneIndex + 0.5));
  }
  // обычная двухполосная дорога: одна полоса в каждом направлении
  const off = type === 'village' ? 1.75 : 1.85;
  return dir > 0 ? off : -off;
}
function roadHalfWidth(route, i) {
  const v = route.hw ? route.hw[i] : 4;
  return Number.isFinite(v) && v > 0.5 ? v : 4;
}

function edgeOffsets(route, i) {
  // границы асфальта левая/правая относительно осевой и разделитель
  const type = route.type;
  const hw = roadHalfWidth(route, i);
  const lanes = route.lanes[i];
  let med = 0, paved;
  if (type === 'autobahn') { med = lanes === 2 ? MEDIAN : 0.3; paved = lanes === 2 ? MEDIAN / 2 + 2 * LANE_W : 0.15 + 1 * LANE_W; }
  else if (type === 'port') { paved = hw; }
  else { paved = hw; }
  return { hw, paved, med };
}

class RoadBuilder {
  constructor(game, map, terrain, assets) {
    this.game = game; this.map = map; this.terrain = terrain; this.assets = assets;
    this.group = new THREE.Group();
    game.scene.add(this.group);
    this.materials = {};
    this.buildMaterials();
    this.lampLights = []; this.lampHeads = []; this.lampGlows = [];
    this.tunnelLights = [];
    this.signSprites = [];
    this.accidentProps = null;
    this.buildAll();
  }

  buildMaterials() {
    const M = this.assets.m;
    this.mAsphalt = patchRoad(M.asphalt);
    this.mShoulder = patchGround(M.roadShoulder, { snow: 1.0, wet: 0.6, key: 'sh' });
    this.mGravel = patchGround(M.grassGround, { snow: 1.0, wet: 0.5, key: 'gr' });
    this.mVerge = patchGround(M.dirtGround, { snow: 1.0, wet: 0.7, key: 'vg' });
    this.mPaintW = M.paintLine;
    this.mGuard = M.guard;
    this.mGuardPost = M.guardDark;
    this.mKerb = M.concrete;
    this.mGuardRail = M.steel;
    this.mCobble = patchGround(M.cobble, { snow: 1.0, wet: 0.9, key: 'cb' });
  }

  buildAll() {
    for (const r of this.map.routes) this.buildRoute(r);
    this.buildJunctions();
    this.buildSignsAndFurniture();
    this.buildLights();
    this.buildCrashBarrier();
    this.buildAccidentScene();
  }

  // ------------------------------------------------------------------ один маршрут
  buildRoute(r) {
    const terrain = this.terrain;
    const A = this.assets;
    const N = r.N;
    const ds = r.ds;
    const SEG = 6; // шаг сечения полотна, м
    const step = Math.max(1, Math.round(SEG / ds));
    const mA = this.mAsphalt;
    const group = this.group;
    // для каждого сечения: вычисляем профиль поперёк дороги
    const cross = [];
    const p = {};
    for (let i = 0; i < N; i += step) {
      const s = i * ds;
      r.at(s, p);
      const { hw, paved, med } = edgeOffsets(r, i);
      const reg = r.region[i];
      const type = r.type;
      const tun = this.map.isInTunnel(r, s, 6);
      const via = isViaduct(r, s, 2);
      let yRoad = p.y;
      if (!Number.isFinite(yRoad)) yRoad = 0;
      const yAt = (d) => yRoad - 0.012 * Math.abs(d) + (type === 'autobahn' && med > 1 ? (Math.abs(d) < 1 ? -0.04 : 0) : 0);
      // обочины: тип и ширина
      let shW = 1.6, shType = 'gravel';
      if (type === 'autobahn' && reg === REG.ALPS) { shW = 1.0; shType = 'gravel'; }
      if (type === 'mountain') { shW = 0.9; shType = 'gravel'; }
      if (type === 'coast') { shW = 1.0; shType = 'gravel'; }
      if (type === 'village') { shW = 2.2; shType = 'cobble'; }
      if (type === 'port') { shW = 2.0; shType = 'concrete'; }
      if (reg === REG.PORT && type === 'autobahn') { shW = 2.0; shType = 'concrete'; }
      if (reg === REG.VILLAGE && type === 'autobahn') { shW = 1.8; shType = 'cobble'; }
      if (tun || via) shW = 0.7;
      // высота грунта на краю обочины
      let yEdgeL = yRoad - 0.18, yEdgeR = yRoad - 0.18;
      const outside = (d, yy) => {
        // грунт за обочиной: высота рельефа, но не выше полотна
        const gx = p.x + p.rx * d, gz = p.z + p.rz * d;
        const g = terrain.groundHeight(gx, gz, {}, true);
        return Number.isFinite(g) ? Math.min(yy, g) : yy;
      };
      if (!tun && !via) {
        const sL = -(hw + shW), sR = hw + shW;
        const a = outside(sL, yRoad - 0.1), b = outside(sR, yRoad - 0.1);
        yEdgeL = lerp(yRoad - 0.12, a, 0.5); yEdgeR = lerp(yRoad - 0.12, b, 0.5);
      }
      const dirRight = p.rx, dirRightZ = p.rz;
      const mk = (d, y, u, v, track) => {
        const q = { x: p.x + p.rx * d, y, z: p.z + p.rz * d, u, v, track };
        if (!Number.isFinite(q.x + q.y + q.z + q.u + q.v)) {
          if (!this._nanWarned) { this._nanWarned = true; console.warn('road: non-finite section', r.id, 'i', i, 'hw', hw, 'paved', paved, 'med', med, 'shW', shW, 'y', yRoad, 'p', p.x, p.z, p.rx, p.rz, 'v', v, 'd', d, 'yy', y); }
          return null;
        }
        return q;
      };
      const v = s / 7.0;
      const sec = { i, s, paved, hw, med, shW, shType, tun: !!tun, via: !!via, reg, type };
      // асфальт
      if (type === 'autobahn' && med > 1) {
        const a = med / 2;
        const po = (d) => clamp((Math.abs(d) - (a + LANE_W * 0.5)) / (LANE_W * 0.9), -1, 1);
        const trk = (d) => {
          const ad = Math.abs(d) - a;
          const k = ad < LANE_W ? ad / LANE_W : (ad - LANE_W) / LANE_W;
          return Math.exp(-Math.pow((k - 0.5) / 0.22, 2)) * 0.5 + Math.exp(-Math.pow((k - 0.85) / 0.1, 2)) * 0.3 + Math.exp(-Math.pow((k - 0.15) / 0.1, 2)) * 0.3;
        };
        sec.asphalt = [mk(-paved, yAt(-paved), -1, v, trk(-paved)), mk(-(a + LANE_W), yAt(-(a + LANE_W)), 0, v, trk(-(a + LANE_W))), mk(-a, yAt(-a), 1, v, trk(-a))];
        sec.asphaltR = [mk(a, yAt(a), -1, v, trk(a)), mk(a + LANE_W, yAt(a + LANE_W), 0, v, trk(a + LANE_W)), mk(paved, yAt(paved), 1, v, trk(paved))];
        sec.median = [mk(-a, yRoad - 0.03, 0, s / 4, 0), mk(0, yRoad - 0.1, 0.5, s / 4, 0), mk(a, yRoad - 0.03, 1, s / 4, 0)];
      } else {
        const w = hw;
        const trk = (d) => Math.exp(-Math.pow((Math.abs(d) - 0.92) / 0.25, 2)) * 0.9;
        sec.asphalt = [mk(-w, yAt(-w), -1, v, trk(-w)), mk(-w / 2, yAt(-w / 2), -0.5, v, trk(-w / 2)), mk(0, yAt(0), 0, v, trk(0)), mk(w / 2, yAt(w / 2), 0.5, v, trk(w / 2)), mk(w, yAt(w), 1, v, trk(w))];
      }
      // обочины: левая и правая (от края асфальта наружу)
      const kerb = shType === 'cobble' || shType === 'concrete';
      if (kerb) {
        sec.shL = [mk(-hw, yRoad + 0.12, 0, s / 2, 0), mk(-hw - shW, yRoad + 0.1, 1, s / 2, 0)];
        sec.shR = [mk(hw, yRoad + 0.12, 0, s / 2, 0), mk(hw + shW, yRoad + 0.1, 1, s / 2, 0)];
        sec.kerbL = [mk(-hw, yRoad + 0.12, 0, s / 2, 0), mk(-hw + 0.0, yRoad - 0.01, 1, s / 2, 0)];
        sec.kerbR = [mk(hw - 0.0, yRoad - 0.01, 0, s / 2, 0), mk(hw, yRoad + 0.12, 1, s / 2, 0)];
      } else {
        sec.shL = [mk(-hw, yAt(-hw), 0, s / 3.5, 0), mk(-hw - shW * 0.5, yRoad - 0.1, 0.5, s / 3.5, 0), mk(-hw - shW, yEdgeL, 1, s / 3.5, 0)];
        sec.shR = [mk(hw, yAt(hw), 0, s / 3.5, 0), mk(hw + shW * 0.5, yRoad - 0.1, 0.5, s / 3.5, 0), mk(hw + shW, yEdgeR, 1, s / 3.5, 0)];
      }
      for (const k of ['asphalt', 'asphaltR', 'median', 'shL', 'shR', 'kerbL', 'kerbR']) if (sec[k] && sec[k].some((q) => !q)) sec[k] = null;
      cross.push(sec);
    }
    this.stripMeshes(r, cross, mA, group);
    this.stripShoulders(r, cross, group);
    this.stripMarkings(r, cross, group);
    this.buildGuards(r, cross);
    this.buildTunnelStructures(r);
    this.buildViaducts(r);
  }

  // меш-полотно из последовательности сечений
  meshFromStrips(strips, material, opts = {}) {
    strips = (strips || []).filter((st) => st && st.length > 1 && st[0] && st[0].length && st.every((row) => row && row.every((q) => q && Number.isFinite(q.x + q.y + q.z))));
    if (!strips.length) return null;
    let pos = [], nor = [], uv = [], idx = [], track = [];
    let base = 0;
    for (const strip of strips) {
      const n = strip[0].length;
      for (let k = 0; k < strip.length; k++) {
        for (let j = 0; j < n; j++) {
          const q = strip[k][j];
          if (!q || !Number.isFinite(q.x + q.y + q.z)) continue;
          pos.push(q.x, q.y, q.z); uv.push(q.u, q.v); track.push(q.track || 0);
          nor.push(0, 1, 0);
        }
        if (k > 0) {
          for (let j = 0; j < n - 1; j++) {
            const a = base + (k - 1) * n + j, b = a + 1, c = a + n, d = c + 1;
            // обход: «вправо» по ходу = -X при движении вдоль +Z (rx,rz = -tz,tx) → порядок (a,b,c) даёт нормаль вверх
            idx.push(a, b, c, b, d, c);
          }
        }
      }
      base += strip.length * n;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('aTrack', new THREE.Float32BufferAttribute(track, 1));
    g.setIndex(idx);
    g.computeVertexNormals();
    const mesh = new THREE.Mesh(g, material);
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    this.group.add(mesh);
    return mesh;
  }

  // разбить сечения на полосы с общими свойствами (регион, тип) и построить меши
  segmentsOf(cross, keyFn) {
    const out = [];
    let cur = null, curKey = null;
    for (let k = 0; k < cross.length; k++) {
      const key = keyFn(cross[k]);
      if (key !== curKey || !cur) {
        if (cur && cur.length) { cur.push(cross[k]); out.push({ key: curKey, list: cur }); }
        cur = []; curKey = key;
      }
      cur.push(cross[k]);
    }
    if (cur && cur.length > 1) out.push({ key: curKey, list: cur });
    return out;
  }

  stripMeshes(r, cross, mat) {
    const list = r.loop ? cross.concat([cross[0]]) : cross;
    // проезжие части (левая и правая) могут появляться и пропадать по длине дороги: каждая — отдельной цепочкой
    const collect = (key) => {
      const out = []; let cur = null;
      for (const c of list) { const q = c[key]; if (q) { if (!cur) { cur = []; out.push(cur); } cur.push(q); } else cur = null; }
      return out.filter((x) => x.length > 1);
    };
    this.meshFromStrips(collect('asphalt'), mat);
    this.meshFromStrips(collect('asphaltR'), mat);
    // разделительная полоса автобана: грунт/бетон
    const medMat = patchGround(this.assets.m.dirtGround.clone(), { snow: 1.2, wet: 0.6, key: 'med' });
    medMat.color.set(0x8a8a80);
    this.meshFromStrips(collect('median'), medMat);
  }

  stripShoulders(r, cross, group) {
    const list = r.loop ? cross.concat([cross[0]]) : cross;
    const matFor = (t) => (t === 'cobble' ? this.mCobble : t === 'concrete' ? this.mKerb : this.mShoulder);
    for (const side of ['shL', 'shR']) {
      let cur = null, curKey = null;
      const runs = [];
      for (let k = 0; k < list.length; k++) {
        const c = list[k];
        const key = c.shType;
        if (key !== curKey) {
          if (cur && cur.length > 1) { cur.push(c); runs.push({ key: curKey, list: cur }); }
          cur = [c]; curKey = key;
        } else cur.push(c);
      }
      if (cur && cur.length > 1) runs.push({ key: curKey, list: cur });
      for (const run of runs) this.meshFromStrips([run.list.map((c) => c[side]).filter((q) => q && q.every(Boolean))], matFor(run.key));
    }
    // бордюры
    const kl = [], kr = [];
    let cl = null, cr = null;
    for (const c of list) {
      if (c.kerbL) { if (!cl) { cl = []; kl.push(cl); } cl.push(c.kerbL); if (!cr) { cr = []; kr.push(cr); } cr.push(c.kerbR); } else { cl = null; cr = null; }
    }
    if (kl.length) { this.meshFromStrips(kl, this.mKerb); this.meshFromStrips(kr, this.mKerb); }
  }

  // разметка
  stripMarkings(r, cross, group) {
    const list = r.loop ? cross.concat([cross[0]]) : cross;
    const yOff = 0.014;
    const mkq = (c, d, w, side) => {
      const p = c.asphalt;
      const a = p[0], b = p[p.length - 1];
      const dx = b.x - a.x, dz = b.z - a.z;
      const l = Math.hypot(dx, dz) || 1;
      const rx = -dz / l, rz = dx / l;
      const cx = a.x + dx * ((d - c.from) / (c.to - c.from)) , cz = a.z + dz * ((d - c.from) / (c.to - c.from));
      const yy = lerp(a.y, b.y, (d - c.from) / (c.to - c.from)) + yOff;
      return { x: cx + rx * w * side, y: yy, z: cz + rz * w * side, u: (side + 1) / 2 * 0.3, v: c.s / 3.0 };
    };
    // вычислим границы для каждого сечения
    for (const c of list) {
      const p = c.asphalt;
      c.from = -(c.type === 'autobahn' && c.med > 1 ? c.paved : c.hw);
      c.to = -c.from;
    }
    const dashes = []; const solids = [];
    // для каждого сечения список линий: {d, w, dash (bool), color}
    const linesFor = (c) => {
      const out = [];
      if (c.type === 'autobahn' && c.med > 1) {
        const a = c.med / 2;
        out.push({ d: -c.paved + 0.25, w: 0.16, dash: false, side: -1 });
        out.push({ d: c.paved - 0.25, w: 0.16, dash: false, side: 1 });
        out.push({ d: -(a + LANE_W), w: 0.15, dash: true, side: -1 });
        out.push({ d: a + LANE_W, w: 0.15, dash: true, side: 1 });
      } else if (c.type === 'autobahn') {
        out.push({ d: -c.hw + 0.2, w: 0.15, dash: false, side: -1 });
        out.push({ d: c.hw - 0.2, w: 0.15, dash: false, side: 1 });
        out.push({ d: 0, w: 0.13, dash: true, side: 0 });
      } else if (c.type === 'port') {
        out.push({ d: -c.hw + 0.2, w: 0.15, dash: false, side: -1 });
        out.push({ d: c.hw - 0.2, w: 0.15, dash: false, side: 1 });
        out.push({ d: 0, w: 0.13, dash: true, side: 0 });
      } else {
        out.push({ d: -c.hw + 0.18, w: 0.13, dash: false, side: -1 });
        out.push({ d: c.hw - 0.18, w: 0.13, dash: false, side: 1 });
        out.push({ d: 0, w: 0.12, dash: c.type === 'village', side: 0 });
      }
      return out;
    };
    // строим полосы-линии: соединяем соседние сечения, где линия существует и смещение близко
    const lineStrips = new Map(); // key -> strip[]
    const solidStrips = new Map();
    let prev = null;
    for (const c of list) {
      const lines = linesFor(c);
      const used = new Set();
      for (const ln of lines) {
        const key = ln.side + '_' + ln.dash;
        const strip = [mkq(c, ln.d, ln.w / 2, -1), mkq(c, ln.d, ln.w / 2, 1)];
        const dashOn = !ln.dash || ((c.s % 15) < 6);
        const store = ln.dash ? lineStrips : solidStrips;
        if (ln.dash) {
          // пунктир: каждый штрих — отдельная полоска
          if (dashOn) {
            if (!store.has(key + '_cur')) store.set(key + '_cur', []);
            const cur = store.get(key + '_cur');
            cur.push(strip);
          } else {
            const cur = store.get(key + '_cur');
            if (cur && cur.length > 1) { if (!store.has('done')) store.set('done', []); store.get('done').push(cur.slice()); }
            store.set(key + '_cur', []);
          }
        } else {
          if (!store.has(key)) store.set(key, []);
          store.get(key).push(strip);
        }
        used.add(key);
      }
      // сброс текущих полос для линий, исчезнувших
      for (const [k, v] of [...solidStrips]) if (!used.has(k) && Array.isArray(v) && v.length) { if (!solidStrips.has('done')) solidStrips.set('done', []); solidStrips.get('done').push(v.slice()); solidStrips.set(k, []); }
      prev = c;
    }
    const dashesOut = (lineStrips.get('done') || []).slice();
    for (const [k, v] of lineStrips) if (k.endsWith('_cur') && v.length > 1) dashesOut.push(v);
    const solidsOut = (solidStrips.get('done') || []).slice();
    for (const [k, v] of solidStrips) if (k !== 'done' && v.length > 1) solidsOut.push(v);
    const mat = this.mPaintW;
    if (solidsOut.length) this.meshFromStrips(solidsOut, mat);
    if (dashesOut.length) this.meshFromStrips(dashesOut, mat);
  }

  // отбойники и ограждения
  buildGuards(r, cross) {
    const A = this.assets;
    const M = A.m;
    const list = r.loop ? cross.concat([cross[0]]) : cross;
    const prof = (side) => {
      // W-профиль: 5 точек по высоте, выступ к дороге
      const o = side;
      return [[0.0, 0.42], [0.03, 0.48], [0.0, 0.55], [0.03, 0.62], [0.0, 0.68]];
    };
    // собираем пролёты, где есть отбойник
    const wantGuard = (c, side) => {
      if (c.tun) return false;
      if (c.type === 'autobahn') return true;
      if (c.via) return true;
      if (c.type === 'mountain' || c.type === 'coast') {
        if (side < 0) return true; // левый (внешний к обрыву) борт — всегда
        return c.reg === REG.FJORD || true;
      }
      if (c.type === 'village') return false;
      if (c.type === 'port') return false;
      return false;
    };
    for (const side of [-1, 1]) {
      let cur = null;
      const runs = [];
      for (const c of list) {
        const ok = wantGuard(c, side);
        if (ok) { if (!cur) cur = []; cur.push(c); } else if (cur) { if (cur.length > 1) runs.push(cur); cur = null; }
      }
      if (cur && cur.length > 1) runs.push(cur);
      const strips = [];
      for (const run of runs) {
        const strip = run.map((c) => {
          const edge = side < 0 ? -(c.hw + 0.25) : c.hw + 0.25;
          const a = c.asphalt[0], b = c.asphalt[c.asphalt.length - 1];
          const dx = b.x - a.x, dz = b.z - a.z;
          const l = Math.hypot(dx, dz) || 1;
          const rx = -dz / l, rz = dx / l;
          const t = (edge - c.from) / (c.to - c.from);
          const cx = a.x + dx * t, cz = a.z + dz * t;
          const yy = lerp(a.y, b.y, t);
          // отбойник стоит на обочине; на бордюре (деревня) — нет
          return prof(side).map((q, k) => ({ x: cx + rx * (edge >= 0 ? -q[0] : q[0]), y: yy + q[1] + (c.shType === 'cobble' ? 0.12 : 0), z: cz + rz * (edge >= 0 ? -q[0] : q[0]), u: k * 0.25, v: c.s / 1.2, track: 0 }));
        });
        strips.push(strip);
      }
      if (strips.length) {
        const mat = this.mGuard.clone();
        mat.side = THREE.DoubleSide;
        mat.map = mat.map.clone(); mat.map.needsUpdate = true;
        mat.color.set(0xc9ced4);
        mat.normalMap = null;
        mat.map.repeat.set(1, 1);
        this.meshFromStrips(strips, mat);
      }
      // стойки и болты: инстансы
      const posts = [];
      for (const run of runs) {
        let acc = 0;
        for (let k = 1; k < run.length; k++) {
          const c0 = run[k - 1], c = run[k];
          const dl = c.s - c0.s;
          acc += dl;
          const spacing = c.type === 'autobahn' ? 4 : 3;
          if (acc >= spacing) {
            acc = 0;
            const edge = side < 0 ? -(c.hw + 0.37) : c.hw + 0.37;
            const a = c.asphalt[0], b = c.asphalt[c.asphalt.length - 1];
            const dx = b.x - a.x, dz = b.z - a.z;
            const l = Math.hypot(dx, dz) || 1;
            const rx = -dz / l, rz = dx / l;
            const t = (edge - c.from) / (c.to - c.from);
            posts.push({ x: a.x + dx * t, y: lerp(a.y, b.y, t), z: a.z + dz * t, yaw: Math.atan2(dx, dz), rx, rz, side, bolt: (c.s % 2) < 1 });
          }
        }
      }
      if (posts.length) this.buildGuardPosts(posts, side);
    }
    // разделительное ограждение на автобане (бетонный блок или двойной отбойник)
    this.buildMedianBarrier(r, list);
  }

  buildGuardPosts(posts, side) {
    const A = this.assets.m;
    const g = this.group;
    const postGeo = roundedBox(0.1, 0.85, 0.14, 0.02, this.assets.lowGeo ? 0 : 1);
    const inst = new THREE.InstancedMesh(postGeo, this.mGuardPost, posts.length);
    inst.castShadow = true; inst.receiveShadow = true;
    const boltGeo = box(0.05, 0.035, 0.035);
    const boltInst = new THREE.InstancedMesh(boltGeo, A.steel, posts.length * 2);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3();
    let bi = 0;
    posts.forEach((pp, i) => {
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), pp.yaw);
      m.compose(p.set(pp.x, pp.y + 0.28, pp.z), q, s);
      inst.setMatrixAt(i, m);
      for (const yy of [0.48, 0.62]) {
        const off = -0.02;
        m.compose(p.set(pp.x + pp.rx * pp.side * off, pp.y + yy, pp.z + pp.rz * pp.side * off), q, s);
        boltInst.setMatrixAt(bi++, m);
      }
    });
    boltInst.count = bi;
    g.add(inst, boltInst);
  }

  buildMedianBarrier(r, list) {
    const strips = [];
    const stripsMetal = [];
    let cur = null, curM = null;
    const prof = [[-0.3, 0.0], [-0.28, 0.08], [-0.14, 0.22], [-0.1, 0.82], [0.1, 0.82], [0.14, 0.22], [0.28, 0.08], [0.3, 0.0]];
    for (const c of list) {
      if (c.type === 'autobahn' && c.med > 1 && !c.tun) {
        const a = c.asphalt[0], b = c.asphalt[c.asphalt.length - 1];
        const dx = b.x - a.x, dz = b.z - a.z;
        const l = Math.hypot(dx, dz) || 1;
        const cx = (a.x + b.x) / 2, cz = (a.z + b.z) / 2, yy = (a.y + b.y) / 2;
        if (!cur) { cur = []; strips.push(cur); }
        cur.push(prof.map((q, k) => ({ x: cx - dz / l * q[0], y: yy + q[1], z: cz + dx / l * q[0], u: k / 7, v: c.s / 1.5, track: 0 })));
      } else cur = null;
      if (c.type === 'autobahn' && c.med <= 1 && c.type === 'autobahn' && !c.tun && c.reg === REG.ALPS) {
        // на горном участке кольца — одинарный отбойник по оси
        const a = c.asphalt[0], b = c.asphalt[c.asphalt.length - 1];
        const dx = b.x - a.x, dz = b.z - a.z;
        const l = Math.hypot(dx, dz) || 1;
        const cx = (a.x + b.x) / 2, cz = (a.z + b.z) / 2, yy = (a.y + b.y) / 2;
        if (!curM) { curM = []; stripsMetal.push(curM); }
        curM.push([[0, 0.4], [0.04, 0.5], [0, 0.56], [0.04, 0.62], [0, 0.68]].map((q, k) => ({ x: cx - dz / l * q[0], y: yy + q[1], z: cz + dx / l * q[0], u: k * 0.25, v: c.s / 1.2, track: 0 })));
      } else curM = null;
    }
    if (strips.length) {
      const mat = this.mKerb.clone();
      mat.side = THREE.DoubleSide;
      mat.color.set(0xc2beb6);
      this.meshFromStrips(strips, mat);
    }
    if (stripsMetal.length) {
      const mat = this.mGuard.clone(); mat.side = THREE.DoubleSide; mat.normalMap = null;
      this.meshFromStrips(stripsMetal, mat);
    }
  }

  // ------------------------------------------------------------------ тоннель и виадук
  buildTunnelStructures(r) {
    const M = this.assets.m;
    const terrain = this.terrain;
    for (const t of r.tunnels) {
      const s0 = t.s0, s1 = t.s1;
      const g = new THREE.Group();
      const p = {};
      // внутренняя «труба»: свод и стены
      const HW = 6.2, H = 7.2;
      const profilePts = [];
      profilePts.push([-HW, -0.3]); profilePts.push([-HW, 4.6]);
      for (let k = 0; k <= 10; k++) { const a = Math.PI - (k / 10) * Math.PI; profilePts.push([Math.cos(a) * HW, 4.6 + Math.sin(a) * (H - 4.6)]); }
      profilePts.push([HW, 4.6]); profilePts.push([HW, -0.3]);
      const len = s1 - s0;
      const nseg = Math.ceil(len / 6);
      const pos = [], uv = [], idx = [];
      const nP = profilePts.length;
      for (let k = 0; k <= nseg; k++) {
        const s = lerp(s0, s1, k / nseg);
        r.at(s, p);
        for (let j = 0; j < nP; j++) {
          const [px, py] = profilePts[j];
          pos.push(p.x + p.rx * px, p.y + py, p.z + p.rz * px);
          uv.push(j * 1.2, s / 3);
        }
        if (k > 0) for (let j = 0; j < nP - 1; j++) {
          const a = (k - 1) * nP + j, b = a + 1, c = a + nP, d = c + 1;
          idx.push(a, b, c, b, d, c);
        }
      }
      const tg = new THREE.BufferGeometry();
      tg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      tg.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      tg.setIndex(idx);
      tg.computeVertexNormals();
      const wall = new THREE.Mesh(tg, M.tunnelWall.clone());
      wall.material.side = THREE.DoubleSide;
      wall.receiveShadow = true;
      g.add(wall);
      // нижняя часть стен — плитка (светлая полоса) и тёмная панель
      const band = (y0, y1, mat) => {
        const bp = [], buv = [], bidx = [];
        let base = 0;
        for (const side of [-1, 1]) {
          for (let k = 0; k <= nseg; k++) {
            const s = lerp(s0, s1, k / nseg);
            r.at(s, p);
            for (const yy of [y0, y1]) { bp.push(p.x + p.rx * side * (HW - 0.04), p.y + yy, p.z + p.rz * side * (HW - 0.04)); buv.push(s / 1.2, yy / 1.2); }
            if (k > 0) { const a = base + (k - 1) * 2; bidx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
          }
          base += (nseg + 1) * 2;
        }
        const bg = new THREE.BufferGeometry();
        bg.setAttribute('position', new THREE.Float32BufferAttribute(bp, 3)); bg.setAttribute('uv', new THREE.Float32BufferAttribute(buv, 2)); bg.setIndex(bidx); bg.computeVertexNormals();
        const bm = new THREE.Mesh(bg, mat); bm.receiveShadow = true;
        g.add(bm);
      };
      const tile = M.tunnelTile.clone(); tile.side = THREE.DoubleSide; tile.color.set(0xd9d4c8);
      const dark = M.tunnelTile.clone(); dark.side = THREE.DoubleSide; dark.color.set(0x3a3c40);
      band(0.2, 2.6, tile); band(2.6, 3.1, dark);
      // кабельный лоток, проход, стационарное освещение
      const lampMat = new THREE.MeshBasicMaterial({ color: 0xffe6bf });
      const lampGeo = box(0.5, 0.08, 1.2);
      const nL = Math.floor(len / 12);
      const inst = new THREE.InstancedMesh(lampGeo, lampMat, nL * 2);
      const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(1, 1, 1);
      let li = 0;
      for (let k = 0; k < nL; k++) {
        const s = s0 + 6 + k * 12;
        r.at(s, p);
        q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(p.tx, p.tz));
        for (const sx of [-3.2, 3.2]) { m.compose(new THREE.Vector3(p.x + p.rx * sx, p.y + 6.55, p.z + p.rz * sx), q, sc); inst.setMatrixAt(li++, m); }
      }
      inst.count = li;
      g.add(inst);
      // свет в тоннеле (ограниченное число реальных источников, остальное — «запечённая» яркость материала)
      // порталы: каменная рамка и облицовка
      for (const end of [0, 1]) {
        const s = end === 0 ? s0 : s1;
        r.at(s + (end === 0 ? -0.5 : 0.5), p);
        const portal = new THREE.Group();
        const yaw = Math.atan2(p.tx, p.tz) + (end === 0 ? 0 : Math.PI);
        portal.position.set(p.x, p.y, p.z);
        portal.rotation.y = yaw;
        const stone = M.brick.clone(); stone.color.set(0xb9b2a4); stone.map = stone.map.clone(); stone.map.repeat.set(2, 1); stone.map.needsUpdate = true;
        const fb = new GeoBuilder();
        const outer = 9.4, hh = 10.5;
        // арка из блоков
        fb.add(roundedBox(outer - HW, hh + 2, 1.8, 0.1), -(HW + (outer - HW) / 2), (hh - 2) / 2, 0.9);
        fb.add(roundedBox(outer - HW, hh + 2, 1.8, 0.1), (HW + (outer - HW) / 2), (hh - 2) / 2, 0.9);
        fb.add(roundedBox(outer * 2, hh - H + 2.2, 1.9, 0.1), 0, H + (hh - H + 2.2) / 2 - 1.1, 0.9);
        portal.add(new THREE.Mesh(fb.build(), stone));
        // бетонный козырёк над входом
        const can = new THREE.Mesh(roundedBox(13, 0.7, 5.0, 0.15), M.concrete);
        can.position.set(0, H + 0.9, 2.2);
        portal.add(can);
        const nose = new THREE.Mesh(roundedBox(13, 1.6, 0.6, 0.1), M.concrete);
        nose.position.set(0, H + 0.5, 4.4);
        portal.add(nose);
        // светофор и щиток над порталом
        portal.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
        g.add(portal);
        // предупреждающие полосы на портале
        const band = new THREE.Mesh(plane(12.6, 0.5), new THREE.MeshStandardMaterial({ color: 0xd8b020, roughness: 0.7 }));
        band.position.set(0, H + 1.5, 4.72);
        portal.add(band);
      }
      this.group.add(g);
      // свет тоннеля: точечные источники, перемещаемые к камере (пул)
      this.tunnelLights.push({ route: r, s0, s1 });
    }
    this.buildTunnelLightPool();
  }

  buildTunnelLightPool() {
    const n = 5;
    this.tunnelPool = [];
    for (let i = 0; i < n; i++) {
      const l = new THREE.PointLight(0xffdfb0, 0, 30, 1.4);
      this.game.scene.add(l);
      this.tunnelPool.push(l);
    }
  }

  buildViaducts(r) {
    const M = this.assets.m;
    for (const v of r.viaducts) {
      const g = new THREE.Group();
      const p = {};
      const len = v.s1 - v.s0;
      // балка под дорогой: вертикальные борта
      for (const side of [-1, 1]) {
        const pts = [];
        for (let k = 0; k <= Math.ceil(len / 6); k++) {
          const s = v.s0 + k * len / Math.ceil(len / 6);
          r.at(s, p);
          const hw = 4.3;
          const x = p.x + p.rx * side * hw, z = p.z + p.rz * side * hw;
          pts.push({ x, z, y: p.y });
        }
        const pos = [], uv = [], idx = [];
        pts.forEach((q, k) => {
          pos.push(q.x, q.y - 0.02, q.z, q.x, q.y - 1.6, q.z, q.x - 0.5 * (q.x - pts[0].x) * 0 , q.y - 1.6, q.z);
          uv.push(k * 0.5, 0, k * 0.5, 1, k * 0.5, 1);
          if (k > 0) { const a = (k - 1) * 3; idx.push(a, a + 1, a + 3, a + 1, a + 4, a + 3); }
        });
        const gg = new THREE.BufferGeometry();
        gg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); gg.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); gg.setIndex(idx); gg.computeVertexNormals();
        const bm = new THREE.Mesh(gg, M.concreteDark.clone());
        bm.material.side = THREE.DoubleSide;
        g.add(bm);
        // перила
        const rail = [];
        const railGeo = new GeoBuilder();
        for (let k = 0; k <= Math.ceil(len / 3); k++) {
          const s = v.s0 + k * len / Math.ceil(len / 3);
          r.at(s, p);
          const hw = 4.1;
          railGeo.add(box(0.12, 1.1, 0.12), p.x + p.rx * side * hw, p.y + 0.55, p.z + p.rz * side * hw, 0, Math.atan2(p.tx, p.tz), 0);
        }
        g.add(new THREE.Mesh(railGeo.build(), M.guardDark));
        // горизонтальные поручни
        for (const yy of [0.5, 1.05]) {
          const rp = [], ruv = [], ridx = [];
          const n = Math.ceil(len / 6);
          for (let k = 0; k <= n; k++) {
            const s = v.s0 + k * len / n; r.at(s, p);
            const hw = 4.1;
            rp.push(p.x + p.rx * side * hw - p.rx * 0.03, p.y + yy, p.z + p.rz * side * hw - p.rz * 0.03, p.x + p.rx * side * hw + p.rx * 0.03, p.y + yy + 0.08, p.z + p.rz * side * hw + p.rz * 0.03);
            ruv.push(0, 0, 1, 0);
            if (k > 0) { const a = (k - 1) * 2; ridx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
          }
          const rg = new THREE.BufferGeometry();
          rg.setAttribute('position', new THREE.Float32BufferAttribute(rp, 3)); rg.setAttribute('uv', new THREE.Float32BufferAttribute(ruv, 2)); rg.setIndex(ridx); rg.computeVertexNormals();
          g.add(new THREE.Mesh(rg, M.guard));
        }
      }
      // низ пролётного строения
      const bot = new GeoBuilder();
      const n = Math.ceil(len / 6);
      const bp = [], buv = [], bidx = [];
      for (let k = 0; k <= n; k++) {
        const s = v.s0 + k * len / n; r.at(s, p);
        bp.push(p.x + p.rx * 4.3, p.y - 1.6, p.z + p.rz * 4.3, p.x - p.rx * 4.3, p.y - 1.6, p.z - p.rz * 4.3);
        buv.push(k, 0, k, 1);
        if (k > 0) { const a = (k - 1) * 2; bidx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
      }
      const bgeo = new THREE.BufferGeometry();
      bgeo.setAttribute('position', new THREE.Float32BufferAttribute(bp, 3)); bgeo.setAttribute('uv', new THREE.Float32BufferAttribute(buv, 2)); bgeo.setIndex(bidx); bgeo.computeVertexNormals();
      const bm2 = new THREE.Mesh(bgeo, M.concreteDark); bm2.material.side = THREE.DoubleSide; g.add(bm2);
      // опоры (быки) до земли
      const nP = Math.max(2, Math.round(len / 34));
      for (let k = 1; k <= nP; k++) {
        const s = v.s0 + (k / (nP + 1)) * len;
        r.at(s, p);
        const gy = Math.min(this.terrain.groundHeight(p.x + 3, p.z + 3), this.terrain.groundHeight(p.x - 3, p.z - 3), this.terrain.groundHeight(p.x, p.z));
        const h = p.y - 1.6 - gy;
        if (h < 1) continue;
        const pier = new THREE.Mesh(roundedBox(2.6, h, 3.4, 0.2), M.concrete);
        pier.position.set(p.x, gy + h / 2, p.z);
        pier.rotation.y = Math.atan2(p.tx, p.tz);
        g.add(pier);
        const cap = new THREE.Mesh(roundedBox(8.6, 1.2, 3.0, 0.2), M.concreteDark);
        cap.position.set(p.x, p.y - 2.2, p.z);
        cap.rotation.y = Math.atan2(p.tx, p.tz);
        g.add(cap);
      }
      g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
      this.group.add(g);
    }
  }

  // ------------------------------------------------------------------ развязки (примыкания дорог к магистрали)
  buildJunctions() {
    const M = this.assets.m;
    const A = this.assets;
    const main = this.map.main;
    for (const r of this.map.routes) {
      if (!r.junctions) continue;
      for (let e = 0; e < 2; e++) {
        const j = r.junctions[e];
        if (j.deadEnd) { r.deadEndYaw = 0; continue; }
        const s0 = j.s;
        const eS = e === 0 ? 0 : r.length;
        const rp = r.at(eS);
        const mp = main.at(s0);
        // асфальтовый «язык» на обочине магистрали и стык: плоский диск/трапеция на высоте дорог
        const hwy = mp.y;
        const g = new THREE.Group();
        const yaw = Math.atan2(rp.tx, rp.tz);
        // плита примыкания (треугольник от оси примыкающей дороги до края проезжей части магистрали)
        const dirSign = (rp.tx * mp.rx + rp.tz * mp.rz) >= 0 ? 1 : -1; // с какой стороны магистрали примыкает дорога
        const N = 6;
        const pos = [], uv = [], idx = [];
        const hwM = 7.6;
        const far = hwM + 5.5;
        const near = dirSign * (mp.y === rp.y ? 0 : 0);
        for (let k = 0; k <= N; k++) {
          const t = k / N;
          // вдоль примыкающей дороги (от края магистрали к дороге)
          const sAlong = 1 + t * 26 * (e === 0 ? 1 : -1);
          const q = r.at(eS + sAlong);
          const w = lerp(far, r.hw[Math.round(r.idx(eS + sAlong)[0])] || 4, smoothstep(0, 1, t));
          const yy = q.y + 0.02 - t * 0.015;
          // поперёк магистрали: два угла — на краю магистрали по обе стороны от оси примыкающей дороги
          const cx = q.x, cz = q.z;
          const rr = q.rx, rz = q.rz;
          const sideSign = 1;
          // «раструб»: у магистрали шире
          const d0 = -w, d1 = w;
          pos.push(cx + rr * d0, yy, cz + rz * d0, cx + rr * d1, yy, cz + rz * d1);
          uv.push(0, t * 4, 1, t * 4);
          if (k > 0) { const a = (k - 1) * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setIndex(idx); geo.computeVertexNormals();
        const m = new THREE.Mesh(geo, this.mAsphalt);
        m.receiveShadow = true;
        g.add(m);
        // кромка: соединить край магистрали с началом примыкающей дороги (прямоугольник)
        const zz = new THREE.Vector2(rp.x - mp.x, rp.z - mp.z);
        const sideOfMain = zz.x * mp.rx + zz.y * mp.rz; // >0 примыкание справа от оси магистрали
        const edgeD = sideOfMain >= 0 ? 7.6 : -7.6;
        // асфальт от края проезжей части магистрали до дороги
        const p0 = main.point(s0, edgeD), p1 = main.point(s0 + 11, edgeD), p2 = main.point(s0 - 11, edgeD);
        const hwid = 4.0;
        const poly = [p2, p1, { x: rp.x + rp.rx * hwid, z: rp.z + rp.rz * hwid }, { x: rp.x - rp.rx * hwid, z: rp.z - rp.rz * hwid }];
        const yy = hwy + 0.022;
        const pg = new THREE.BufferGeometry();
        pg.setAttribute('position', new THREE.Float32BufferAttribute([p2.x, yy, p2.z, p1.x, yy, p1.z, rp.x + rp.rx * hwid, yy, rp.z + rp.rz * hwid, rp.x - rp.rx * hwid, yy, rp.z - rp.rz * hwid], 3));
        pg.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
        pg.setIndex([0, 1, 2, 0, 2, 3]);
        pg.computeVertexNormals();
        const pm = new THREE.Mesh(pg, this.mAsphalt);
        pm.receiveShadow = true;
        g.add(pm);
        // на двухполосной в каждую сторону магистрали — разделительный остров и «карман» для поворота
        if (main.lanes[mp.i] === 2) {
          const isl = new THREE.Group();
          const y0 = hwy + 0.03;
          const along = (u, v) => [mp.x + mp.tx * u + mp.rx * v, mp.z + mp.tz * u + mp.rz * v];
          const farSide = Math.abs(edgeD) + 3.0; // край своей проезжей части
          // асфальт от края дороги до примыкающей дороги (расширение обочины)
          const ptsA = [];
          const a1 = along(-16, edgeD), a2 = along(16, edgeD);
          const poly2 = new THREE.BufferGeometry();
          const rp0 = rp, hw2 = 4.2;
          poly2.setAttribute('position', new THREE.Float32BufferAttribute([a1[0], y0, a1[1], a2[0], y0, a2[1], rp.x + rp.rx * hw2, y0, rp.z + rp.rz * hw2, rp.x - rp.rx * hw2, y0, rp.z - rp.rz * hw2], 3));
          poly2.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
          poly2.setIndex(sideOfMain >= 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]);
          poly2.computeVertexNormals();
          const pm2 = new THREE.Mesh(poly2, this.mAsphalt); pm2.receiveShadow = true;
          g.add(pm2);
          // остров: низкий бетонный «нос» с травяной набивкой в створе примыкания
          const islM = new THREE.Mesh(roundedBox(2.2, 0.22, 9, 0.1), M.concrete);
          const ip = along(0, edgeD + Math.sign(edgeD) * 1.6);
          islM.position.set(ip[0], hwy + 0.11, ip[1]); islM.rotation.y = Math.atan2(mp.tx, mp.tz);
          g.add(islM);
          const islG = new THREE.Mesh(roundedBox(1.9, 0.1, 8.4, 0.05), this.mGravel || M.grassGround);
          islG.position.set(ip[0], hwy + 0.24, ip[1]); islG.rotation.y = Math.atan2(mp.tx, mp.tz);
          g.add(islG);
        }
        this.group.add(g);
        this.junctionZones = this.junctionZones || [];
        this.junctionZones.push({ route: main, s: s0, side: Math.sign(sideOfMain), other: r, e, x: rp.x, z: rp.z });
      }
    }
  }

  // ------------------------------------------------------------------ знаки, столбики, табло, километровые знаки
  buildSignsAndFurniture() {
    const A = this.assets, M = A.m;
    const rng = mulberry32(42);
    const g = new THREE.Group();
    const p = {};
    const signs = [];
    const signList = [];
    // километровые столбики (белые, с чёрной секцией и отражателем) вдоль всех дорог
    const postTex = A.tex.postKm;
    const postGeo = roundedBox(0.14, 1.0, 0.1, 0.02, this.assets && this.assets.lowGeo ? 0 : 1);
    const postMats = [];
    const postPos = [];
    for (const r of this.map.routes) {
      for (let s = 40; s < r.length - 40; s += 50) {
        if (this.map.isInTunnel(r, s, 12)) continue;
        r.at(s, p);
        const i = p.i;
        const hw = r.hw[i];
        const side = r.type === 'autobahn' ? 1 : 1;
        for (const sd of (r.type === 'autobahn' ? [1] : [-1, 1])) {
          const d = sd * (hw + 2.0 + (r.type === 'autobahn' ? 1.2 : 0.2));
          const x = p.x + p.rx * d, z = p.z + p.rz * d;
          const y = p.y - 0.05;
          postPos.push({ x, y, z, yaw: Math.atan2(p.tx, p.tz), tex: postTex });
        }
      }
    }
    if (postPos.length) {
      const mat = new THREE.MeshStandardMaterial({ map: postTex, roughness: 0.6, metalness: 0.1 });
      const inst = new THREE.InstancedMesh(postGeo, mat, postPos.length);
      inst.castShadow = true;
      const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(1, 1, 1);
      postPos.forEach((pp, i) => { q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), pp.yaw); m.compose(new THREE.Vector3(pp.x, pp.y + 0.5, pp.z), q, sc); inst.setMatrixAt(i, m); });
      g.add(inst);
    }
    // дорожные знаки
    const addSign = (route, s, side, texKey, w, h, opts = {}) => {
      route.at(s, p);
      if (this.map.isInTunnel(route, s, 25)) return;
      const hw = route.hw[p.i];
      const d = side * (hw + (opts.offset || 2.6));
      const x = p.x + p.rx * d, z = p.z + p.rz * d;
      const y = p.y;
      const yaw = Math.atan2(p.tx, p.tz);
      const grp = new THREE.Group();
      // знак смотрит навстречу движению, идущему вдоль dir (по умолчанию +s, т.е. лицом к -s)
      const faceDir = opts.dir || 1;
      grp.position.set(x, y, z);
      grp.rotation.y = yaw + (faceDir > 0 ? Math.PI : 0) + (side > 0 ? Math.PI * 0.06 : -Math.PI * 0.06) * faceDir;
      const poleH = opts.height || (h > 0.8 ? 2.1 : 2.3);
      const signY = opts.above ? opts.above : poleH + h / 2;
      const mat = M.signs[texKey] || M.signs.signAutobahn;
      const board = new THREE.Mesh(plane(w, h), mat);
      board.position.set(0, signY, 0.03);
      grp.add(board);
      const back = new THREE.Mesh(plane(w, h), M.signBack);
      back.position.set(0, signY, 0.02); back.rotation.y = Math.PI;
      grp.add(back);
      const nb = w > 1.0 ? 2 : 1;
      for (let k = 0; k < nb; k++) {
        const pole = new THREE.Mesh(cyl(0.035, 0.035, signY + h / 2 - 0.2, 8), M.signBack);
        pole.position.set(nb === 1 ? 0 : (k ? 1 : -1) * w * 0.3, (signY + h / 2 - 0.2) / 2, -0.04);
        grp.add(pole);
      }
      if (opts.gantry) {
        // П-образная ферма над дорогой для больших указателей
        this.addGantry(route, s, texKey, w, h, opts);
        return;
      }
      grp.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
      g.add(grp);
      signList.push({ route: route.id, s, texKey });
    };
    const main = this.map.main;
    // щиты над автобаном перед примыканиями, порталом тоннеля и указатели направлений
    for (const jz of this.junctionZones || []) {
      const s0 = jz.s;
      // для каждого направления движения — знак перед съездом
      for (const dir of [1, -1]) {
        const s = s0 - dir * 230;
        const other = jz.other;
        const key = other.type === 'mountain' ? 'signAlps' : other.type === 'coast' ? 'signFjord' : other.type === 'village' ? 'signDorf' : 'signPort';
        addSign(main, s, dir > 0 ? 1 : -1, key, 3.6, 1.35, { dir, offset: 3.4, height: 2.0 });
        addSign(main, s0 - dir * 30, dir > 0 ? 1 : -1, 'signAusfahrt', 2.8, 1.05, { dir, offset: 3.4, height: 2.0 });
      }
      // знак примыкающей дороги (уступить дорогу / главная)
      addSign(jz.other, jz.e === 0 ? 26 : jz.other.length - 26, jz.e === 0 ? 1 : -1, 'signPriority', 0.9, 0.9, { dir: jz.e === 0 ? 1 : -1, offset: 1.4, height: 2.1 });
    }
    // ограничения скорости и предупреждения
    for (const r of this.map.routes) {
      for (let s = 120; s < r.length - 120; s += 420) {
        const reg = r.region[Math.floor(s / r.ds)];
        const dir = 1;
        if (r.type === 'autobahn') {
          const lim = reg === REG.ALPS ? 'sign80' : 'sign80';
          addSign(r, s, 1, lim, 0.8, 0.8, { dir: 1, offset: 2.2, height: 2.2 });
          addSign(r, s + 200, -1, lim, 0.8, 0.8, { dir: -1, offset: 2.2, height: 2.2 });
          if ((s / 420) % 3 === 1) addSign(r, s + 100, 1, 'signAutobahn', 3.2, 1.2, { dir: 1, offset: 3.4, height: 2.0 });
        } else {
          addSign(r, s, 1, 'sign80', 0.7, 0.7, { dir: 1, offset: 1.3, height: 2.1 });
        }
      }
      // шевроны на крутых поворотах горной и прибрежной дороги
      if (r.type === 'mountain' || r.type === 'coast' || (r.type === 'autobahn')) {
        let lastS = -100;
        for (let s = 100; s < r.length - 100; s += 12) {
          const c = r.at(s).curv;
          const lim = r.type === 'autobahn' ? 0.005 : 0.012;
          if (Math.abs(c) > lim && s - lastS > 36 && !this.map.isInTunnel(r, s, 30)) {
            lastS = s;
            const sideSign = c > 0 ? 1 : -1; // поворот направо (curv>0 в нашей системе, см. worldmap) — знак снаружи поворота слева?
            const side = -Math.sign(c);
            addSign(r, s, side, 'signChevron', 0.9, 0.45, { dir: 1, offset: 1.6, height: 1.0 });
          }
        }
      }
    }
    // знаки перед тоннелем, таблички происшествия
    for (const r of this.map.routes) for (const t of r.tunnels) {
      addSign(r, t.s0 - 130, 1, 'signTunnel', 3.0, 1.1, { dir: 1, offset: 3.4, height: 2.0 });
      addSign(r, t.s1 + 130, -1, 'signTunnel', 3.0, 1.1, { dir: -1, offset: 3.4, height: 2.0 });
    }
    // электронные табло (над автобаном)
    this.infoBoards = [];
    for (let s = 600; s < main.length; s += 2300) {
      const j = main.at(s);
      if (this.map.isInTunnel(main, s, 200)) continue;
      if (main.region[j.i] === REG.ALPS) continue;
      for (const dir of [1, -1]) this.addGantry(main, s, 'led', 3.2, 1.1, { dir });
    }
    // километровые камни (большие, на автобане) — для атмосферы
    this.group.add(g);
    this.signList = signList;
  }

  addGantry(route, s, kind, w, h, opts) {
    const M = this.assets.m;
    const p = route.at(s);
    const hw = route.hw[p.i];
    const yaw = Math.atan2(p.tx, p.tz);
    const dir = opts.dir || 1;
    const g = new THREE.Group();
    g.position.set(p.x, p.y, p.z);
    g.rotation.y = yaw + (dir > 0 ? 0 : Math.PI);
    // стойки по краям проезжей части
    const span = hw + 2.2;
    const postM = M.guardDark;
    const posts = new GeoBuilder();
    posts.add(box(0.3, 6.4, 0.3), -span, 3.2, 0);
    posts.add(box(0.3, 6.4, 0.3), span, 3.2, 0);
    posts.add(box(span * 2 + 0.3, 0.34, 0.34), 0, 6.1, 0);
    posts.add(box(span * 2 + 0.3, 0.2, 0.2), 0, 5.4, 0);
    g.add(new THREE.Mesh(posts.build(), postM));
    if (kind === 'led') {
      // светодиодное табло
      const c = document.createElement('canvas');
      c.width = 512; c.height = 176;
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      const mat = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false });
      const board = new THREE.Mesh(plane(w, h), mat);
      board.position.set(-dir * 3.6 * (dir > 0 ? 1 : -1) * -1, 5.1, 0.2);
      board.position.set(-3.6 * (dir > 0 ? 1 : 1), 5.0, 0.2);
      board.rotation.y = Math.PI; // лицом навстречу
      g.add(board);
      const housing = new THREE.Mesh(roundedBox(w + 0.2, h + 0.2, 0.2, 0.04), M.black);
      housing.position.copy(board.position); housing.position.z = 0.12;
      g.add(housing);
      const ib = { canvas: c, tex, text: '', blink: 0 };
      this.infoBoards.push(ib);
    } else {
      const mat = M.signs[kind] || M.signs.signAutobahn;
      for (const sx of [-1.8, 1.8]) {
        const board = new THREE.Mesh(plane(w * 0.95, h), mat);
        board.position.set(sx, 5.0, 0.2);
        board.rotation.y = Math.PI;
        g.add(board);
        const back = new THREE.Mesh(plane(w * 0.95, h), M.signBack);
        back.position.set(sx, 5.0, 0.18);
        g.add(back);
      }
    }
    g.traverse((o) => { if (o.isMesh) { o.castShadow = true; } });
    this.group.add(g);
  }

  // ------------------------------------------------------------------ фонари
  buildLights() {
    const A = this.assets, M = A.m;
    const g = new THREE.Group();
    const poleGeo = cyl(0.06, 0.1, 9, 8);
    const lowSeg = this.assets && this.assets.lowGeo ? 0 : 3;
    const armGeo = roundedBox(0.12, 0.12, 2.0, 0.04, lowSeg);
    const headGeo = roundedBox(0.42, 0.16, 0.9, 0.06, lowSeg);
    const lampPos = [];
    const p = {};
    for (const r of this.map.routes) {
      const spacing = r.type === 'autobahn' ? 42 : r.type === 'village' ? 26 : 34;
      for (let s = 20; s < r.length - 20; s += spacing) {
        r.at(s, p);
        const reg = r.region[p.i];
        if (this.map.isInTunnel(r, s, 15)) continue;
        // фонари: автобан (кроме альп), деревня (всегда, на узких улицах), порт, прибрежная — только у мостов
        let use = false;
        if (r.type === 'autobahn') use = reg !== REG.ALPS && (reg === REG.PORT || reg === REG.VILLAGE || reg === REG.AUTOBAHN);
        else if (r.type === 'village' || r.type === 'port') use = true;
        else if (r.type === 'coast') use = this.map.isInTunnel(r, s, 0) === null && (s > 0) && isViaduct(r, s, 60) != null;
        else if (r.type === 'mountain') use = false;
        if (!use) continue;
        const side = r.type === 'autobahn' ? (Math.floor(s / spacing) % 2 ? 1 : -1) : 1;
        const hw = r.hw[p.i];
        const d = side * (hw + (r.type === 'autobahn' ? 1.9 : 1.2));
        lampPos.push({ x: p.x + p.rx * d, z: p.z + p.rz * d, y: p.y, yaw: Math.atan2(p.tx, p.tz), side, small: r.type === 'village', toward: -side });
      }
    }
    const n = lampPos.length;
    const poles = new THREE.InstancedMesh(poleGeo, M.lampPole, n);
    const arms = new THREE.InstancedMesh(armGeo, M.lampPole, n);
    const heads = new THREE.InstancedMesh(headGeo, M.lampHead, n);
    const glowGeo = new THREE.PlaneGeometry(1.6, 1.6).rotateX(-Math.PI / 2);
    const glowMat = new THREE.MeshBasicMaterial({ map: A.tex.glow, color: 0xffd9a0, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 });
    const glows = new THREE.InstancedMesh(glowGeo, glowMat, n);
    // пятно света на асфальте под фонарём
    const poolGeo = new THREE.PlaneGeometry(13, 20).rotateX(-Math.PI / 2);
    const poolMat = new THREE.MeshBasicMaterial({ map: A.tex.glow, color: 0xffd6a0, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0, polygonOffset: true, polygonOffsetFactor: -5 });
    const pools = new THREE.InstancedMesh(poolGeo, poolMat, n);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(1, 1, 1);
    const headGlowGeo = roundedBox(0.34, 0.03, 0.7, 0.01, lowSeg);
    const headGlowMat = new THREE.MeshBasicMaterial({ color: 0xffe0b0 });
    const headGlow = new THREE.InstancedMesh(headGlowGeo, headGlowMat, n);
    lampPos.forEach((L, i) => {
      const h = L.small ? 6 : 9;
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), L.yaw);
      sc.set(1, h / 9, 1);
      m.compose(new THREE.Vector3(L.x, L.y + h / 2 - 0.1, L.z), q, sc);
      poles.setMatrixAt(i, m);
      const rx = Math.cos(L.yaw), rz = -Math.sin(L.yaw); // ось «вправо по ходу»
      sc.set(1, 1, 1);
      const tx = rx * L.toward, tz = rz * L.toward;
      m.compose(new THREE.Vector3(L.x + tx * 1.0, L.y + h - 0.1, L.z + tz * 1.0), q, new THREE.Vector3(1, 1, 1).multiplyScalar(1));
      // рукава идут поперёк дороги: поворачиваем на 90°
      const q2 = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), L.yaw + Math.PI / 2);
      m.compose(new THREE.Vector3(L.x + tx * 1.0, L.y + h - 0.12, L.z + tz * 1.0), q2, sc);
      arms.setMatrixAt(i, m);
      const hx = L.x + tx * 2.0, hz = L.z + tz * 2.0;
      m.compose(new THREE.Vector3(hx, L.y + h - 0.2, hz), q, sc);
      heads.setMatrixAt(i, m);
      m.compose(new THREE.Vector3(hx, L.y + h - 0.3, hz), q, sc);
      headGlow.setMatrixAt(i, m);
      m.compose(new THREE.Vector3(hx, L.y + h - 0.36, hz), q, sc);
      glows.setMatrixAt(i, m);
      m.compose(new THREE.Vector3(hx + tx * 2.5, L.y + 0.05, hz + tz * 2.5), q, sc);
      pools.setMatrixAt(i, m);
    });
    for (const o of [poles, arms, heads, glows, pools, headGlow]) { o.frustumCulled = false; g.add(o); }
    poles.castShadow = true;
    this.lampGlowMat = glowMat; this.lampPoolMat = poolMat; this.headGlowMat = headGlowMat;
    this.lampPos = lampPos;
    this.group.add(g);
    // реальные источники света у ближайших фонарей (пул)
    this.lampPool = [];
    for (let i = 0; i < 4; i++) {
      const l = new THREE.PointLight(0xffd6a0, 0, 34, 1.6);
      this.game.scene.add(l);
      this.lampPool.push(l);
    }
  }

  // ------------------------------------------------------------------ бетонное препятствие для краш-теста
  buildCrashBarrier() {
    const M = this.assets.m;
    const zone = this.map.zones.find((z) => z.type === 'crash');
    const r = this.map.routeById(zone.route);
    const dir = this.map.mainDirWest;
    const p = r.at(zone.s + dir * 420);
    const i = p.i;
    const hw = r.hw[i];
    // блок стоит поперёк двух полос (в направлении движения), приоткрыт левый край — для объезда
    const grp = new THREE.Group();
    const roadSide = dir > 0 ? 1 : -1; // движение вдоль s: полосы справа от осевой
    const laneOff = roadSide * (hw / 2 + 0.6);
    const x = p.x + p.rx * laneOff, z = p.z + p.rz * laneOff;
    const yaw = Math.atan2(p.tx, p.tz);
    grp.position.set(x, p.y, z);
    grp.rotation.y = yaw;
    const wallW = Math.max(2.5, hw - 1.6), wallH = 1.25, wallT = 0.8;
    const prof = new THREE.Shape();
    prof.moveTo(-wallT / 2, 0); prof.lineTo(wallT / 2, 0); prof.lineTo(wallT / 2, 0.18); prof.lineTo(wallT * 0.26, 0.42); prof.lineTo(wallT * 0.22, wallH); prof.lineTo(-wallT * 0.22, wallH); prof.lineTo(-wallT * 0.26, 0.42); prof.lineTo(-wallT / 2, 0.18); prof.closePath();
    const geo = new THREE.ExtrudeGeometry(prof, { depth: wallW, bevelEnabled: false });
    geo.translate(0, 0, -wallW / 2);
    geo.rotateY(Math.PI / 2); // профиль поперёк дороги
    const mat = M.concrete.clone(); mat.color.set(0xc9c5bc);
    const wall = new THREE.Mesh(geo, mat);
    wall.castShadow = true; wall.receiveShadow = true;
    grp.add(wall);
    // светоотражающие полосы и «краш-площадка»
    const stripeM = new THREE.MeshStandardMaterial({ color: 0xc0201a, roughness: 0.5, emissive: 0x300000 });
    for (let k = 0; k < 6; k++) {
      const st = new THREE.Mesh(box(0.5, 0.22, 0.03), k % 2 ? stripeM : new THREE.MeshStandardMaterial({ color: 0xeeeeea, roughness: 0.5 }));
      st.position.set(-wallW / 2 + 0.3 + k * (wallW - 0.6) / 5, wallH - 0.2, (wallT * 0.25 + 0.03) * (dir > 0 ? -1 : 1));
      grp.add(st);
    }
    // предупреждающие конусы и щиты за 150 м до блока
    const coneGeo = new THREE.ConeGeometry(0.22, 0.7, 10);
    const coneM = new THREE.MeshStandardMaterial({ color: 0xe8641a, roughness: 0.6 });
    const coneW = new THREE.MeshStandardMaterial({ color: 0xf2f2ee, roughness: 0.6 });
    for (let k = 0; k < 14; k++) {
      const sBack = zone.s + dir * (420 - 8 - k * 11);
      const q = r.at(sBack);
      const dOff = roadSide * (hw - 0.5 - Math.min(k * 0.25, 1.4));
      const cone = new THREE.Group();
      cone.position.set(q.x + q.rx * dOff, q.y, q.z + q.rz * dOff);
      const c1 = new THREE.Mesh(coneGeo, coneM); c1.position.y = 0.35; cone.add(c1);
      const c2 = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.16, 0.16, 10), coneW); c2.position.y = 0.42; cone.add(c2);
      grp.userData.cones = grp.userData.cones || [];
      c1.castShadow = true;
      const holder = new THREE.Group(); holder.add(cone);
      this.group.add(holder);
      (this.crashCones = this.crashCones || []).push(cone);
    }
    grp.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    this.group.add(grp);
    this.crash = { grp, x, z, y: p.y, yaw, dir, s: zone.s + dir * 420, wallW, wallH, wallT, route: r, laneOff, contactS: zone.s + dir * 420 - dir * (wallT / 2) };
  }

  // ------------------------------------------------------------------ сцена аварии на трассе
  buildAccidentScene() {
    const A = this.assets, M = A.m;
    const zone = this.map.zones.find((z) => z.type === 'accident');
    const main = this.map.routeById(zone.route);
    const dir = this.map.mainDirWest;
    const sA = main.loop ? zone.s : zone.s;
    // где происходит: полоса по направлению движения dir; перекрыта правая полоса + обочина
    const g = new THREE.Group();
    this.accident = { s: sA, dir, route: main, group: g, lights: [], enabled: true, active: true };
    const p = {};
    const laneOff = (lane) => dir * (MEDIAN / 2 + LANE_W * (lane + 0.5));
    const roadYaw = (q) => Math.atan2(q.tx, q.tz);
    const place = (s, off, yawOff = 0, lift = 0) => {
      main.at(s, p);
      const x = p.x + p.rx * off, z = p.z + p.rz * off;
      return { x, y: p.y + lift, z, yaw: roadYaw(p) + (dir > 0 ? 0 : Math.PI) + yawOff };
    };
    // легковой автомобиль (повреждённый), эвакуатор, две полицейские машины с мигалками, конусы, знаки
    const carColors = [0x8a8f96, 0x223a66, 0xe8e8e4, 0x9e2a22, 0x1f4a36];
    this.carMats = carColors.map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.35, metalness: 0.5 }));
    const wreck = this.buildCar(0x5d2a24, true);
    let q = place(sA, laneOff(1) + dir * 1.4, 0.45);
    wreck.position.set(q.x, q.y, q.z); wreck.rotation.set(0, q.yaw, 0.07);
    g.add(wreck);
    // разбросанные обломки и осколки
    const rng = mulberry32(8);
    const deb = new GeoBuilder();
    for (let k = 0; k < 26; k++) {
      const sz = 0.05 + rng() * 0.22;
      const off = laneOff(1) + dir * (rng() * 3 - 1.5);
      const qq = place(sA - dir * (rng() * 9 - 4.5), off, rng() * 6.28);
      deb.add(box(sz, sz * 0.4, sz * 1.4), qq.x, qq.y + 0.03, qq.z, 0, rng() * 6.28, 0, null);
    }
    const debMesh = new THREE.Mesh(deb.build(), new THREE.MeshStandardMaterial({ color: 0x2a1c1a, roughness: 0.8 }));
    g.add(debMesh);
    // лужа масла/осколков
    const stain = new THREE.Mesh(new THREE.CircleGeometry(2.6, 16).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x0c0b0a, roughness: 0.25, transparent: true, opacity: 0.75 }));
    q = place(sA + dir * 1, laneOff(1)); stain.position.set(q.x, q.y + 0.02, q.z); g.add(stain);
    // вторая машина — пострадавший, на обочине
    const car2 = this.buildCar(0x8a8f96, false);
    q = place(sA + dir * 9, laneOff(1) + dir * 2.6, 0.12);
    car2.position.set(q.x, q.y, q.z); car2.rotation.y = q.yaw;
    g.add(car2);
    // полиция 1: поперёк, перед местом аварии
    const pol1 = this.buildPolice();
    q = place(sA - dir * 26, laneOff(1) + dir * 0.4, 0.55);
    pol1.position.set(q.x, q.y, q.z); pol1.rotation.y = q.yaw;
    g.add(pol1); this.accident.police = this.accident.police || []; this.accident.police.push(pol1);
    const pol2 = this.buildPolice();
    q = place(sA - dir * 52, laneOff(1) + dir * 1.5, 0.18);
    pol2.position.set(q.x, q.y, q.z); pol2.rotation.y = q.yaw;
    g.add(pol2); this.accident.police.push(pol2);
    // эвакуатор
    const tow = this.buildTowTruck();
    q = place(sA + dir * 14, laneOff(1) + dir * 2.2, 0.1);
    tow.position.set(q.x, q.y, q.z); tow.rotation.y = q.yaw;
    g.add(tow);
    // дорожные рабочие (фигуры) у ограждения
    const worker = this.buildWorker(0xe86a1a);
    q = place(sA - dir * 4, laneOff(1) + dir * 3.4); worker.position.set(q.x, q.y, q.z); worker.rotation.y = q.yaw + 1.2; g.add(worker);
    const worker2 = this.buildWorker(0xe86a1a);
    q = place(sA - dir * 10, laneOff(1) + dir * 3.6); worker2.position.set(q.x, q.y, q.z); worker2.rotation.y = q.yaw - 0.6; g.add(worker2);
    // конусы, сужающие правую полосу за 90 м до аварии
    const coneGeo = new THREE.ConeGeometry(0.2, 0.7, 10);
    const coneM = new THREE.MeshStandardMaterial({ color: 0xe8641a, roughness: 0.55, emissive: 0x401000 });
    const coneW = new THREE.MeshStandardMaterial({ color: 0xf2f2ee, roughness: 0.55 });
    for (let k = 0; k < 16; k++) {
      const t = k / 15;
      const s = sA - dir * (95 - k * 6);
      const off = laneOff(1) - dir * (1.85 - t * 1.6) + dir * 0.0;
      const qq = place(s, off + dir * (t * 1.2));
      const cone = new THREE.Group();
      cone.position.set(qq.x, qq.y, qq.z);
      const c1 = new THREE.Mesh(coneGeo, coneM); c1.position.y = 0.35; cone.add(c1);
      const c2 = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.15, 0.15, 10), coneW); c2.position.y = 0.43; cone.add(c2);
      const c3 = new THREE.Mesh(box(0.5, 0.04, 0.5), M.rubber); c3.position.y = 0.02; cone.add(c3);
      c1.castShadow = true;
      g.add(cone);
    }
    // знаки «Авария впереди» и мигающая стрела на прицепе
    const signM = M.signs.signAccident;
    for (const ds of [150, 75]) {
      const qq = place(sA - dir * ds, laneOff(1) + dir * 2.4);
      const sg = new THREE.Group(); sg.position.set(qq.x, qq.y, qq.z); sg.rotation.y = qq.yaw;
      const board = new THREE.Mesh(plane(2.6, 0.95), signM); board.position.y = 2.0; sg.add(board);
      const back = new THREE.Mesh(plane(2.6, 0.95), M.signBack); back.position.set(0, 2.0, -0.02); sg.add(back);
      for (const sx of [-1, 1]) { const pole = new THREE.Mesh(cyl(0.03, 0.03, 1.7, 6), M.signBack); pole.position.set(sx * 1.0, 0.85, -0.03); sg.add(pole); }
      g.add(sg);
    }
    // щит со стрелкой (перестроение влево) — светодиодные «шашечки»
    const arrow = this.buildArrowBoard();
    q = place(sA - dir * 105, laneOff(1) + dir * 0.2, 0.0);
    arrow.position.set(q.x, q.y, q.z); arrow.rotation.y = q.yaw;
    g.add(arrow);
    this.accident.arrow = arrow;
    // реальные источники света у мигалок (пул, включаются при приближении)
    this.accidentFlash = [new THREE.PointLight(0x2040ff, 0, 26, 1.4), new THREE.PointLight(0xff1010, 0, 26, 1.4)];
    for (const l of this.accidentFlash) this.game.scene.add(l);
    g.traverse((o) => { if (o.isMesh && o.castShadow !== false) { o.castShadow = true; o.receiveShadow = true; } });
    this.group.add(g);
  }

  buildCar(color, wrecked) {
    const A = this.assets, M = A.m;
    const g = new THREE.Group();
    const paint = new THREE.MeshStandardMaterial({ color, roughness: 0.32, metalness: 0.55 });
    const glass = new THREE.MeshStandardMaterial({ color: 0x0c1118, roughness: 0.08, metalness: 0.9 });
    const black = M.rubber;
    const body = new THREE.Mesh(roundedBox(1.78, 0.62, 4.3, 0.16), paint); body.position.y = 0.62; g.add(body);
    const cabin = new THREE.Mesh(roundedBox(1.6, 0.58, 2.3, 0.22), paint); cabin.position.set(0, 1.18, -0.2); g.add(cabin);
    const ws = new THREE.Mesh(box(1.5, 0.45, 0.04), glass); ws.position.set(0, 1.2, 0.95); ws.rotation.x = -0.5; g.add(ws);
    const rw = new THREE.Mesh(box(1.5, 0.42, 0.04), glass); rw.position.set(0, 1.2, -1.35); rw.rotation.x = 0.5; g.add(rw);
    for (const sx of [-1, 1]) {
      const sw = new THREE.Mesh(box(0.03, 0.4, 1.8), glass); sw.position.set(sx * 0.81, 1.2, -0.2); g.add(sw);
      const hl = new THREE.Mesh(box(0.34, 0.14, 0.05), new THREE.MeshStandardMaterial({ color: 0xf4f4e8, emissive: wrecked ? 0x000000 : 0xfff4dc, emissiveIntensity: wrecked ? 0 : 1.2 })); hl.position.set(sx * 0.62, 0.72, 2.15); g.add(hl);
      const tl = new THREE.Mesh(box(0.34, 0.14, 0.05), new THREE.MeshStandardMaterial({ color: 0x7a0c08, emissive: 0xff1a10, emissiveIntensity: 0.6 })); tl.position.set(sx * 0.62, 0.72, -2.15); g.add(tl);
      for (const sz of [1, -1]) {
        const w = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.22, 14).rotateZ(Math.PI / 2), black);
        w.position.set(sx * 0.82, 0.32, sz * 1.35);
        if (wrecked && sz > 0 && sx > 0) { w.position.y = 0.26; w.rotation.y = 0.4; w.rotation.z = 0.25; }
        g.add(w);
      }
    }
    if (wrecked) {
      // вмятый капот и разбитое стекло
      const hood = new THREE.Mesh(roundedBox(1.7, 0.16, 1.2, 0.06), paint); hood.position.set(0.15, 0.9, 1.55); hood.rotation.set(0.32, 0.1, -0.12); g.add(hood);
      const crumple = new THREE.Mesh(roundedBox(0.9, 0.3, 0.5, 0.08), new THREE.MeshStandardMaterial({ color: 0x1a1614, roughness: 0.7 })); crumple.position.set(0.4, 0.55, 2.15); g.add(crumple);
      // трещины на стекле (тонкие белые линии)
      const cr = new GeoBuilder();
      const rng = mulberry32(4);
      for (let k = 0; k < 14; k++) cr.add(box(0.5 + rng() * 0.6, 0.006, 0.012), (rng() - 0.5) * 1.1, 0, 0, 0, 0, rng() * 3.14);
      const crm = new THREE.Mesh(cr.build(), new THREE.MeshStandardMaterial({ color: 0xdfe6ee, roughness: 0.4, transparent: true, opacity: 0.8 }));
      crm.position.set(0, 1.2, 0.98); crm.rotation.x = -0.5; g.add(crm);
    }
    g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    return g;
  }

  buildPolice() {
    const A = this.assets;
    const g = this.buildCar(0xe9ebec, false);
    // синяя полоса и надпись POLIZEI-подобная (оригинальная: «POL»)
    const blue = new THREE.MeshStandardMaterial({ color: 0x1b4fa8, roughness: 0.4, metalness: 0.3 });
    for (const sx of [-1, 1]) {
      const st = new THREE.Mesh(box(0.02, 0.22, 3.0), blue); st.position.set(sx * 0.9, 0.72, 0); g.add(st);
    }
    const hoodB = new THREE.Mesh(box(1.6, 0.03, 1.2), blue); hoodB.position.set(0, 0.95, 1.5); g.add(hoodB);
    // «POL» на борту
    const c = document.createElement('canvas'); c.width = 256; c.height = 64;
    const x = c.getContext('2d'); x.fillStyle = '#e9ebec'; x.fillRect(0, 0, 256, 64); x.fillStyle = '#123a80'; x.font = 'bold 46px DejaVu Sans, Arial, sans-serif'; x.textAlign = 'center'; x.fillText('POLIZEI', 128, 50);
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    for (const sx of [-1, 1]) {
      const pl = new THREE.Mesh(plane(1.0, 0.25), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.5 }));
      pl.rotation.y = sx > 0 ? Math.PI / 2 : -Math.PI / 2;
      pl.position.set(sx * 0.91, 1.0, -0.2); g.add(pl);
    }
    // мигалка на крыше: синяя и красная секции
    const bar = new THREE.Group();
    bar.position.set(0, 1.52, 0.1);
    const base = new THREE.Mesh(roundedBox(1.1, 0.06, 0.26, 0.03), A.m.black); bar.add(base);
    const blueM = new THREE.MeshStandardMaterial({ color: 0x0a2a8a, emissive: 0x2050ff, emissiveIntensity: 0 });
    const redM = new THREE.MeshStandardMaterial({ color: 0x6a0a0a, emissive: 0xff1010, emissiveIntensity: 0 });
    const b1 = new THREE.Mesh(roundedBox(0.42, 0.12, 0.22, 0.05), blueM); b1.position.x = 0.3; bar.add(b1);
    const r1 = new THREE.Mesh(roundedBox(0.42, 0.12, 0.22, 0.05), redM); r1.position.x = -0.3; bar.add(r1);
    g.add(bar);
    g.userData.flash = { blue: blueM, red: redM };
    return g;
  }

  buildTowTruck() {
    const A = this.assets, M = A.m;
    const g = new THREE.Group();
    const yellow = new THREE.MeshStandardMaterial({ color: 0xe0a41a, roughness: 0.45, metalness: 0.2 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x1a1b1e, roughness: 0.6, metalness: 0.3 });
    const cab = new THREE.Mesh(roundedBox(1.9, 1.7, 2.0, 0.18), yellow); cab.position.set(0, 1.35, 1.8); g.add(cab);
    const ws = new THREE.Mesh(box(1.7, 0.7, 0.05), new THREE.MeshStandardMaterial({ color: 0x0c1118, roughness: 0.08, metalness: 0.9 })); ws.position.set(0, 1.7, 2.82); ws.rotation.x = -0.1; g.add(ws);
    const bed = new THREE.Mesh(roundedBox(2.3, 0.35, 4.6, 0.05), dark); bed.position.set(0, 0.85, -1.1); g.add(bed);
    // наклонная платформа
    const ramp = new THREE.Mesh(box(2.2, 0.12, 3.4), dark); ramp.position.set(0, 1.25, -1.3); ramp.rotation.x = 0.22; g.add(ramp);
    // кран-стрела
    const boom = new THREE.Mesh(box(0.3, 0.3, 2.4), yellow); boom.position.set(0, 1.9, 0.2); boom.rotation.x = -0.5; g.add(boom);
    for (const sx of [-1, 1]) for (const sz of [1.9, -1.3, -2.3]) {
      const w = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.3, 14).rotateZ(Math.PI / 2), M.rubber);
      w.position.set(sx * 1.0, 0.45, sz); g.add(w);
    }
    const beacon = new THREE.Mesh(roundedBox(0.2, 0.16, 0.2, 0.06), new THREE.MeshStandardMaterial({ color: 0xff8a00, emissive: 0xff8a00, emissiveIntensity: 2.5 }));
    beacon.position.set(0.6, 2.3, 1.6); g.add(beacon);
    g.userData.beacon = beacon.material;
    g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    return g;
  }

  buildWorker(color) {
    const g = new THREE.Group();
    const vest = new THREE.MeshStandardMaterial({ color, roughness: 0.7, emissive: 0x301000 });
    const pants = new THREE.MeshStandardMaterial({ color: 0x1c2230, roughness: 0.9 });
    const skin = new THREE.MeshStandardMaterial({ color: 0xc99a78, roughness: 0.6 });
    const body = new THREE.Mesh(roundedBox(0.48, 0.7, 0.28, 0.1), vest); body.position.y = 1.2; g.add(body);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 8), skin); head.position.y = 1.72; g.add(head);
    const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.15, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.55), new THREE.MeshStandardMaterial({ color: 0xf2f2ee, roughness: 0.4 })); helmet.position.y = 1.74; g.add(helmet);
    for (const sx of [-1, 1]) {
      const leg = new THREE.Mesh(box(0.16, 0.85, 0.18), pants); leg.position.set(sx * 0.12, 0.45, 0); g.add(leg);
      const arm = new THREE.Mesh(box(0.12, 0.6, 0.14), vest); arm.position.set(sx * 0.32, 1.15, 0.05); arm.rotation.x = -0.3; g.add(arm);
    }
    g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    return g;
  }

  buildArrowBoard() {
    const g = new THREE.Group();
    const dark = new THREE.MeshStandardMaterial({ color: 0x1a1b1e, roughness: 0.6 });
    const panel = new THREE.Mesh(roundedBox(2.4, 1.3, 0.2, 0.05), dark); panel.position.y = 1.8; g.add(panel);
    const lights = [];
    const on = new THREE.MeshBasicMaterial({ color: 0xffa020 });
    const off = new THREE.MeshBasicMaterial({ color: 0x3a2408 });
    for (let r = 0; r < 5; r++) for (let c = 0; c < 9; c++) {
      // стрелка влево: точки
      const d = Math.abs(c - (r <= 2 ? 1 + r : 5 - r)) <= 0 || (r === 2 && c >= 1 && c <= 8) || (c === r + 0 && r <= 2) || (c === 4 - r && r > 2);
      const isArrow = (r === 2 && c >= 1) || (r === 1 && (c === 2 || c === 3)) || (r === 3 && (c === 2 || c === 3)) || (r === 0 && c === 4) || (r === 4 && c === 4);
      const m = new THREE.Mesh(new THREE.CircleGeometry(0.085, 8), isArrow ? on : off);
      m.position.set(1.0 - c * 0.25, 1.35 + r * 0.22, 0.11);
      m.userData.on = isArrow;
      g.add(m); lights.push(m);
    }
    for (const sx of [-1, 1]) { const w = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 0.14, 12).rotateZ(Math.PI / 2), this.assets.m.rubber); w.position.set(sx * 1.0, 0.25, 0); g.add(w); const leg = new THREE.Mesh(box(0.08, 1.4, 0.08), dark); leg.position.set(sx * 1.0, 0.7, 0); g.add(leg); }
    g.userData.lights = lights;
    return g;
  }

  // ------------------------------------------------------------------ обновление
  update(dt, ctx) {
    // ctx: {time, lampOn, night, camera, truck, accidentActive, inTunnel}
    const lampOn = ctx.lampOn;
    if (this.lampGlowMat) {
      this.lampGlowMat.opacity = lampOn * 0.9;
      this.lampPoolMat.opacity = lampOn * 0.34;
      this.headGlowMat.color.setRGB(1.0, 0.88, 0.66).multiplyScalar(0.2 + lampOn * 2.2);
    }
    // ближайшие фонари получают реальные источники света
    if (this.lampPool && ctx.camera) {
      const cp = ctx.camera.position;
      const near = this.nearestLamps(cp);
      for (let i = 0; i < this.lampPool.length; i++) {
        const l = this.lampPool[i];
        const L = near[i];
        if (L && lampOn > 0.05) { l.position.set(L.hx, L.hy, L.hz); l.intensity = lampOn * 95; } else l.intensity = 0;
      }
    }
    // тоннель: источники света перемещаются вдоль тоннеля за камерой
    if (this.tunnelPool && ctx.truck) {
      let found = null;
      for (const t of this.tunnelLights) {
        if (t.route !== ctx.truck.route) continue;
        const s = ctx.truck.routeS;
        if (s > t.s0 - 20 && s < t.s1 + 20) { found = t; break; }
      }
      const p = {};
      this.inTunnel = !!found;
      for (let i = 0; i < this.tunnelPool.length; i++) {
        const l = this.tunnelPool[i];
        if (!found) { l.intensity = 0; continue; }
        const sCam = ctx.truck.routeS;
        const base = Math.floor(sCam / 12) * 12;
        const s = base + (i - 1) * 12 * ctx.truck.dir;
        const sClamped = clamp(s, found.s0 + 6, found.s1 - 6);
        found.route.at(sClamped, p);
        const side = i % 2 ? 3.2 : -3.2;
        l.position.set(p.x + p.rx * side, p.y + 6.2, p.z + p.rz * side);
        l.intensity = 60 * ctx.tunnelLightScale;
      }
    }
    // табло
    if (this.infoBoards.length && (this.boardTimer = (this.boardTimer || 0) - dt) <= 0) {
      this.boardTimer = 1.0;
      for (const ib of this.infoBoards) this.drawBoard(ib, ctx);
    }
    // авария: мигалки
    this.updateAccident(dt, ctx);
  }

  nearestLamps(cp) {
    if (!this.lampGrid) {
      // грубая пространственная сетка для поиска ближайших
      this.lampGrid = new Map();
      for (let i = 0; i < this.lampPos.length; i++) {
        const L = this.lampPos[i];
        const k = Math.floor(L.x / 80) + ',' + Math.floor(L.z / 80);
        if (!this.lampGrid.has(k)) this.lampGrid.set(k, []);
        this.lampGrid.get(k).push(i);
      }
      const p = {};
      for (const r of this.map.routes) {
        // позиции плафонов уже сохранены — дополним координатами головы
      }
      for (const L of this.lampPos) {
        const rx = Math.cos(L.yaw), rz = -Math.sin(L.yaw);
        L.hx = L.x + rx * L.toward * 2.0; L.hz = L.z + rz * L.toward * 2.0; L.hy = L.y + (L.small ? 6 : 9) - 0.4;
      }
    }
    const gx = Math.floor(cp.x / 80), gz = Math.floor(cp.z / 80);
    const cands = [];
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
      const a = this.lampGrid.get((gx + dx) + ',' + (gz + dz));
      if (a) for (const i of a) {
        const L = this.lampPos[i];
        const d = (L.hx - cp.x) ** 2 + (L.hz - cp.z) ** 2;
        cands.push([d, L]);
      }
    }
    cands.sort((a, b) => a[0] - b[0]);
    return cands.slice(0, 4).map((c) => c[1]);
  }

  drawBoard(ib, ctx) {
    const c = ib.canvas, x = c.getContext('2d');
    x.fillStyle = '#050505'; x.fillRect(0, 0, c.width, c.height);
    let msg, col = '#ff9a1a';
    const w = this.game.weather;
    if (ctx.accidentActive) { msg = ['АВАРИЯ  500 м', 'ПРАВАЯ ПОЛОСА ЗАКРЫТА']; col = '#ff3a2a'; }
    else if (w && w.current.storm > 0.5) { msg = ['ЛИВЕНЬ', 'СКОРОСТЬ 60']; col = '#ffb020'; }
    else if (w && w.current.fog > 0.004) { msg = ['ТУМАН', 'ДИСТАНЦИЯ!']; col = '#ffb020'; }
    else if (w && w.current.snow > 0.3) { msg = ['СНЕГ', 'ЗН  ·  ЦЕПИ']; col = '#ffb020'; }
    else msg = ['A7  СВОБОДНО', 'БЕРЕГИТЕ СЕБЯ'];
    x.font = 'bold 46px DejaVu Sans Mono, monospace'; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillStyle = col;
    for (let r = 0; r < msg.length; r++) {
      x.fillText(msg[r], 256, 52 + r * 76);
    }
    // светодиодная структура
    x.globalCompositeOperation = 'destination-out';
    for (let y = 0; y < c.height; y += 4) x.fillRect(0, y, c.width, 1);
    for (let xx = 0; xx < c.width; xx += 4) x.fillRect(xx, 0, 1, c.height);
    x.globalCompositeOperation = 'source-over';
    ib.tex.needsUpdate = true;
  }

  updateAccident(dt, ctx) {
    const acc = this.accident;
    if (!acc) return;
    const active = !!ctx.accidentActive;
    acc.active = active;
    acc.group.visible = active;
    if (!active) { for (const l of this.accidentFlash) l.intensity = 0; return; }
    const t = ctx.time;
    const n = ctx.night || 0;
    const cp = ctx.camera.position;
    const dist = Math.hypot(cp.x - acc.group.position.x, cp.z - acc.group.position.z);
    // мигалки: попеременно синий/красный
    const ph = (t * 2.2) % 1;
    const blue = ph < 0.5 && ((t * 7) % 1) < 0.65;
    const red = ph >= 0.5 && ((t * 7 + 0.5) % 1) < 0.65;
    let i = 0;
    for (const pol of acc.police) {
      const f = pol.userData.flash;
      const inv = i === 1;
      f.blue.emissiveIntensity = (inv ? red : blue) ? 14 : 0.3;
      f.red.emissiveIntensity = (inv ? blue : red) ? 12 : 0.3;
      i++;
    }
    if (acc.arrow) {
      const on = ((t * 2.5) % 1) < 0.6;
      for (const m of acc.arrow.userData.lights) if (m.userData.on) m.visible = on || ((t * 6) % 1) < 0.3;
    }
    // реальные источники
    if (dist < 400 && acc.police.length) {
      const p1 = acc.police[0].position, p2 = acc.police[1].position;
      this.accidentFlash[0].position.set(p1.x, p1.y + 1.8, p1.z);
      this.accidentFlash[1].position.set(p1.x, p1.y + 1.8, p1.z);
      const k = 1 + n * 2.5;
      this.accidentFlash[0].intensity = blue ? 60 * k : 0;
      this.accidentFlash[1].intensity = red ? 40 * k : 0;
    } else for (const l of this.accidentFlash) l.intensity = 0;
  }

  // ------------------------------------------------------------------ для физики/ИИ
  // положение полосы в мире
  lanePoint(route, s, lane, dir, out = {}) {
    const p = route.at(s, out);
    const i = p.i;
    const d = laneCenterOffset(route, i, lane, dir);
    p.x += p.rx * d; p.z += p.rz * d; p.d = d;
    return p;
  }
  lanesAt(route, s) {
    return route.lanes[route.idx(s)[0]];
  }
}

Object.assign(EH, { laneCenterOffset, roadHalfWidth, RoadBuilder });
})();

// ===== traffic.js =====
(function(){
// Дорожный трафик: легковые автомобили, фургоны и грузовики, движущиеся по полосам; реагируют на игрока и аварию.
const THREE = EH.THREE;
const { GeoBuilder, roundedBox, box, cyl, plane } = EH;
const { clamp, lerp, damp, dampAngle, wrapAngle, mulberry32 } = EH;
const { REG } = EH;
const LANES_MAX = (road, route, s) => road.lanesAt(route, s);
const PALETTE = [0xb8bcc2, 0x23272d, 0x8f9aa6, 0x7a2a24, 0x1f3f6e, 0xe4e4e0, 0x4a4f58, 0x2c4a7a, 0x9a8a70, 0x365c4a, 0xc8c8c4, 0x15171a];

class TrafficSystem {
  constructor(game) {
    this.game = game;
    this.cars = [];
    this.density = 0.6;
    this.enabled = true;
    this.rng = mulberry32(1234);
    this.pool = [];
    this.time = 0;
    this.audio = { hornTimer: 0 };
  }

  init() {
    const A = this.game.assets, M = A.m, T = A.tex;
    // материалы кузовов
    this.paints = PALETTE.map((c) => new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.34, metalness: 0.55, clearcoat: 0.6, clearcoatRoughness: 0.2 }));
    this.glass = new THREE.MeshStandardMaterial({ color: 0x0b1016, roughness: 0.08, metalness: 0.9 });
    this.rubber = M.rubber;
    this.headMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff4dc, emissiveIntensity: 0.5, roughness: 0.2 });
    this.tailMat = new THREE.MeshStandardMaterial({ color: 0x5a0a08, emissive: 0xff1a10, emissiveIntensity: 0.6, roughness: 0.3 });
    this.indMat = new THREE.MeshStandardMaterial({ color: 0x3a2006, emissive: 0xff8a10, emissiveIntensity: 0 });
    this.lightMats = [this.headMat, this.tailMat];
    // варианты кузовов: хэтчбек, седан, универсал, внедорожник, фургон, грузовик
    this.models = [this.carMesh(0), this.carMesh(1), this.carMesh(2), this.carMesh(3), this.vanMesh(), this.truckMesh()];
    this.root = new THREE.Group();
    this.game.scene.add(this.root);
    this.buildHeadlightPool();
    this.buildSprayPool();
  }

  carMesh(kind) {
    // kind: 0 хэтчбек, 1 седан, 2 универсал, 3 внедорожник — единая геометрия с разными пропорциями; цвет — через instanced/отдельный материал
    const g = new THREE.Group();
    const dims = [
      { w: 1.74, h: 1.46, l: 4.05, cabH: 0.56, cabL: 2.3, cabZ: -0.25, nose: 0.55, r: 0.3 },
      { w: 1.82, h: 1.44, l: 4.6, cabH: 0.52, cabL: 2.2, cabZ: -0.35, nose: 0.8, r: 0.32 },
      { w: 1.84, h: 1.5, l: 4.75, cabH: 0.56, cabL: 2.7, cabZ: -0.5, nose: 0.8, r: 0.32 },
      { w: 1.92, h: 1.74, l: 4.7, cabH: 0.66, cabL: 2.9, cabZ: -0.4, nose: 0.8, r: 0.37 },
    ][kind];
    g.userData.dims = dims;
    return g;
  }

  makeVehicle(type, colorIdx) {
    // строит меш транспорта нужного типа (с клонированными материалами фонарей)
    const g = new THREE.Group();
    const A = this.game.assets, M = A.m;
    const paint = this.paints[colorIdx % this.paints.length];
    const glass = this.glass;
    const black = this.rubber;
    const head = this.headMat.clone(); const tail = this.tailMat.clone(); const ind = this.indMat.clone();
    const v = { head, tail, ind };
    if (type <= 3) {
      const d = [[1.74, 1.46, 4.05, 0.3], [1.82, 1.44, 4.6, 0.32], [1.84, 1.5, 4.75, 0.32], [1.92, 1.74, 4.7, 0.37]][type];
      const [w, h, l, r] = d;
      const bodyH = type === 3 ? 0.78 : 0.64;
      const bodyY = r + 0.12 + bodyH / 2;
      const body = new THREE.Mesh(roundedBox(w, bodyH, l, 0.2), paint); body.position.y = bodyY; g.add(body);
      const cabH = h - bodyY - bodyH / 2 + 0.12;
      const cabL = type === 1 ? 2.25 : type === 0 ? 2.45 : 2.9;
      const cabZ = type === 1 ? -0.2 : -0.45;
      const cabin = new THREE.Mesh(roundedBox(w - 0.16, cabH * 2 * 0.55, cabL, 0.22), paint); cabin.position.set(0, bodyY + bodyH / 2 + cabH * 0.42, cabZ); g.add(cabin);
      // остекление
      const gH = cabH * 0.75;
      const ws = new THREE.Mesh(box(w - 0.3, gH, 0.04), glass); ws.position.set(0, bodyY + bodyH / 2 + cabH * 0.48, cabZ + cabL / 2 + 0.02); ws.rotation.x = -0.42; g.add(ws);
      const rw = new THREE.Mesh(box(w - 0.3, gH, 0.04), glass); rw.position.set(0, bodyY + bodyH / 2 + cabH * 0.48, cabZ - cabL / 2 - 0.02); rw.rotation.x = 0.42; g.add(rw);
      for (const sx of [-1, 1]) {
        const sw = new THREE.Mesh(box(0.03, gH * 0.85, cabL - 0.4), glass); sw.position.set(sx * (w / 2 - 0.06), bodyY + bodyH / 2 + cabH * 0.5, cabZ); g.add(sw);
        const mir = new THREE.Mesh(roundedBox(0.16, 0.1, 0.1, 0.03), paint); mir.position.set(sx * (w / 2 + 0.06), bodyY + bodyH / 2 + cabH * 0.2, cabZ + cabL / 2 - 0.2); g.add(mir);
        const hl = new THREE.Mesh(roundedBox(0.36, 0.14, 0.06, 0.04), head); hl.position.set(sx * (w / 2 - 0.3), bodyY + 0.1, l / 2 + 0.0); g.add(hl);
        const tl = new THREE.Mesh(roundedBox(0.36, 0.15, 0.06, 0.04), tail); tl.position.set(sx * (w / 2 - 0.3), bodyY + 0.12, -l / 2 - 0.0); g.add(tl);
      }
      const gr = new THREE.Mesh(box(w * 0.5, 0.2, 0.04), black); gr.position.set(0, bodyY - 0.08, l / 2 + 0.01); g.add(gr);
      v.wheels = [];
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        const wg = new THREE.Group(); wg.position.set(sx * (w / 2 - 0.1), r, sz * (l * 0.32));
        const tire = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.22, 14).rotateZ(Math.PI / 2), black); wg.add(tire);
        const rim = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.6, r * 0.6, 0.23, 10).rotateZ(Math.PI / 2), M.steel); wg.add(rim);
        g.add(wg); v.wheels.push(wg);
      }
      v.dims = { w, l, h, front: l / 2, rear: l / 2 };
    } else if (type === 4) {
      // фургон
      const w = 2.0, h = 2.5, l = 5.9;
      const body = new THREE.Mesh(roundedBox(w, h - 0.45, l, 0.12), paint); body.position.set(0, 0.45 + (h - 0.45) / 2, -0.2); g.add(body);
      const ws = new THREE.Mesh(box(w - 0.3, 0.8, 0.05), glass); ws.position.set(0, 1.75, l / 2 - 0.05); ws.rotation.x = -0.12; g.add(ws);
      const gr = new THREE.Mesh(box(w * 0.6, 0.4, 0.05), black); gr.position.set(0, 1.05, l / 2 + 0.0); g.add(gr);
      for (const sx of [-1, 1]) {
        const hl = new THREE.Mesh(roundedBox(0.36, 0.2, 0.06, 0.04), head); hl.position.set(sx * 0.72, 1.1, l / 2); g.add(hl);
        const tl = new THREE.Mesh(roundedBox(0.16, 0.5, 0.06, 0.03), tail); tl.position.set(sx * 0.9, 1.4, -l / 2 - 0.2); g.add(tl);
        const sl = new THREE.Mesh(box(0.03, 0.6, 1.2), glass); sl.position.set(sx * (w / 2 + 0.005), 1.85, 1.3); g.add(sl);
      }
      v.wheels = [];
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        const wg = new THREE.Group(); wg.position.set(sx * 0.88, 0.36, sz * 1.9);
        const tire = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.26, 14).rotateZ(Math.PI / 2), black); wg.add(tire);
        g.add(wg); v.wheels.push(wg);
      }
      v.dims = { w, l, h, front: l / 2, rear: l / 2 + 0.2 };
    } else {
      // грузовик с фургоном
      const w = 2.45, h = 3.6, l = 11.5;
      const cab = new THREE.Mesh(roundedBox(w, 2.3, 2.3, 0.18), paint); cab.position.set(0, 1.75, l / 2 - 1.15); g.add(cab);
      const ws = new THREE.Mesh(box(w - 0.3, 0.9, 0.05), glass); ws.position.set(0, 2.3, l / 2 + 0.0); g.add(ws);
      const box_ = new THREE.Mesh(box(w, 2.6, l - 2.7), new THREE.MeshStandardMaterial({ color: [0xe8e8e4, 0xd9dde1, 0xbfc6cc][colorIdx % 3], roughness: 0.6 })); box_.position.set(0, 1.2 + 1.3, -1.3); g.add(box_);
      const fr = new THREE.Mesh(box(2.0, 0.3, l - 1), black); fr.position.set(0, 0.8, -0.5); g.add(fr);
      for (const sx of [-1, 1]) {
        const hl = new THREE.Mesh(roundedBox(0.4, 0.22, 0.06, 0.04), head); hl.position.set(sx * 0.9, 1.0, l / 2); g.add(hl);
        const tl = new THREE.Mesh(roundedBox(0.3, 0.18, 0.06, 0.03), tail); tl.position.set(sx * 1.0, 1.0, -l / 2 - 0.0); g.add(tl);
      }
      v.wheels = [];
      for (const sx of [-1, 1]) for (const sz of [l / 2 - 1.2, -l / 2 + 1.6, -l / 2 + 2.8]) {
        const wg = new THREE.Group(); wg.position.set(sx * 1.05, 0.5, sz);
        const tire = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.34, 14).rotateZ(Math.PI / 2), black); wg.add(tire);
        g.add(wg); v.wheels.push(wg);
      }
      v.dims = { w, l, h, front: l / 2, rear: l / 2 };
    }
    g.userData = v;
    g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    return g;
  }

  vanMesh() { return null; }
  truckMesh() { return null; }

  buildHeadlightPool() {
    // фары ближайших машин: пятна света на дороге и ореолы
    const tex = this.game.assets.tex.glow;
    this.headPool = [];
    for (let i = 0; i < 6; i++) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(5, 16).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: tex, color: 0xfff0d0, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0, polygonOffset: true, polygonOffsetFactor: -5 }));
      m.visible = false;
      m.renderOrder = 2;
      this.game.scene.add(m);
      this.headPool.push(m);
    }
    this.haloPool = [];
    for (let i = 0; i < 12; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color: 0xfff0d0, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 }));
      s.visible = false;
      this.game.scene.add(s);
      this.haloPool.push(s);
    }
    this.tailHaloPool = [];
    for (let i = 0; i < 8; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color: 0xff2010, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 }));
      s.visible = false;
      this.game.scene.add(s);
      this.tailHaloPool.push(s);
    }
  }

  buildSprayPool() {
    const tex = this.game.assets.tex.spray;
    this.sprayPool = [];
    for (let i = 0; i < this.game.quality.trafficSpray; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 0 }));
      s.visible = false;
      this.game.scene.add(s);
      this.sprayPool.push({ s, life: 0 });
    }
    this.sprayIdx = 0;
  }

  // ------------------------------------------------------------------ создание машин
  desiredCount() {
    return Math.round(26 * this.density * this.game.quality.trafficScale);
  }

  pickType(reg) {
    const r = this.rng();
    if (reg === REG.PORT) return r < 0.3 ? 4 : r < 0.55 ? 5 : Math.floor(this.rng() * 4);
    if (reg === REG.AUTOBAHN) return r < 0.16 ? 5 : r < 0.3 ? 4 : Math.floor(this.rng() * 4);
    if (reg === REG.VILLAGE) return r < 0.25 ? 4 : Math.floor(this.rng() * 4);
    if (reg === REG.ALPS) return r < 0.14 ? 5 : r < 0.28 ? 4 : Math.floor(this.rng() * 4);
    return r < 0.2 ? 4 : Math.floor(this.rng() * 4);
  }

  spawn(route, s, dir, lane, opts = {}) {
    const rng = this.rng;
    const reg = this.game.map.regionAt(route, s);
    const type = opts.type != null ? opts.type : this.pickType(reg);
    const colorIdx = opts.color != null ? opts.color : Math.floor(rng() * PALETTE.length);
    const mesh = this.makeVehicle(type, colorIdx);
    this.root.add(mesh);
    const isTruck = type === 5 || type === 4;
    const baseV = opts.speed != null ? opts.speed : isTruck ? 20 + rng() * 4 : 23 + rng() * 11;
    const car = {
      mesh, route, s, dir, lane, type, v: baseV, vTarget: baseV, x: 0, z: 0, y: 0, yaw: 0, latOff: 0, latT: 0,
      len: mesh.userData.dims.l, front: mesh.userData.dims.front, rear: mesh.userData.dims.rear, w: mesh.userData.dims.w,
      passed: false, honk: 0, brakeLight: 0, waited: 0, accidentDone: false, stay: !!opts.stay, aggressive: 0.3 + rng() * 0.7,
    };
    this.cars.push(car);
    this.placeCar(car, 0);
    return car;
  }

  removeCar(car) {
    this.root.remove(car.mesh);
    car.mesh.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
    this.cars.splice(this.cars.indexOf(car), 1);
  }

  clear() { while (this.cars.length) this.removeCar(this.cars[0]); }

  // расставить машины вокруг игрока (телепорт, старт)
  populate(truck, radius = 520) {
    const map = this.game.map;
    const road = this.game.road;
    const route = truck.route, s0 = truck.routeS, dir0 = truck.dir;
    // убрать далёкие
    for (let i = this.cars.length - 1; i >= 0; i--) {
      const c = this.cars[i];
      if (c.route !== route || this.routeDist(c.route, c.s, s0) > radius + 150) this.removeCar(c);
    }
    const want = this.desiredCount();
    let guard = 0;
    while (this.cars.length < want && guard++ < 200) {
      const r = this.rng();
      let rt = route, s, dir, lane;
      if (r < 0.78) {
        // та же дорога: впереди и позади в обоих направлениях
        const ahead = this.rng() < 0.55;
        const dist = 45 + this.rng() * (radius - 60);
        s = route.loop ? (s0 + dir0 * (ahead ? dist : -dist) + route.length * 4) % route.length : clampS(route, s0 + dir0 * (ahead ? dist : -dist));
        dir = this.rng() < 0.5 ? 1 : -1;
        const lanes = road.lanesAt(route, s);
        lane = Math.floor(this.rng() * lanes);
      } else {
        // соседние дороги
        const others = map.routes.filter((q) => q !== route);
        rt = others[Math.floor(this.rng() * others.length)];
        s = this.rng() * rt.length;
        if (Math.hypot(rt.x[Math.floor(s / rt.ds)] - truck.pos.x, rt.z[Math.floor(s / rt.ds)] - truck.pos.z) > radius * 1.2) continue;
        dir = this.rng() < 0.5 ? 1 : -1;
        const lanes = road.lanesAt(rt, s);
        lane = Math.floor(this.rng() * lanes);
      }
      // не ставить слишком близко к игроку и к другим машинам в той же полосе
      if (rt === route && dir === dir0 && lane === truck.lane && Math.abs(this.routeDist(route, s, s0)) < 40) continue;
      let ok = true;
      for (const c of this.cars) {
        if (c.route === rt && c.dir === dir && c.lane === lane && Math.abs(this.routeDist(rt, c.s, s)) < 30) { ok = false; break; }
      }
      if (!ok) continue;
      // не внутри аварии
      const acc = road.accident;
      if (acc.active && rt === acc.route && dir === acc.dir && lane === lanes_max(road, rt, s) - 1 && Math.abs(this.routeDist(rt, s, acc.s)) < 130) continue;
      this.spawn(rt, s, dir, lane);
    }
  }

  routeDist(route, a, b) {
    let d = a - b;
    if (route.loop) { while (d > route.length / 2) d -= route.length; while (d < -route.length / 2) d += route.length; }
    return d;
  }

  // ------------------------------------------------------------------ шаг симуляции
  update(dt, ctx) {
    // ctx: {truck (игрок), density, accidentActive, night, wet, camera}
    this.time += dt;
    const truck = ctx.truck;
    const road = this.game.road;
    const map = this.game.map;
    if (!this.enabled) { for (const c of this.cars) c.mesh.visible = false; return; }
    const want = this.desiredCount();
    // досыпать машины, если их мало (постепенно)
    this.spawnTimer = (this.spawnTimer || 0) - dt;
    if (this.cars.length < want && this.spawnTimer <= 0) {
      this.spawnTimer = 0.25;
      this.spawnEdge(truck);
    } else if (this.cars.length > want + 3 && this.spawnTimer <= 0) {
      this.spawnTimer = 0.25;
      // убрать самую далёкую
      let far = null, fd = 0;
      for (const c of this.cars) { const d = Math.hypot(c.x - truck.pos.x, c.z - truck.pos.z); if (d > fd) { fd = d; far = c; } }
      if (far && !far.stay) this.removeCar(far);
    }
    const p = {};
    for (const c of this.cars) {
      const route = c.route;
      const reg = map.regionAt(route, c.s);
      const typeLimit = route.type === 'autobahn' ? (reg === REG.ALPS ? 22 : 30) : route.type === 'port' ? 16 : route.type === 'village' ? 13.5 : route.type === 'mountain' ? 15 : 18.5;
      let vDes = Math.min(c.vTarget, typeLimit + (route.type === 'autobahn' && reg === REG.AUTOBAHN ? 2 : 0));
      // ограничения поворотов
      const ahead = route.at(c.s + c.dir * (6 + c.v * 2.2), p);
      const curv = Math.abs(ahead.curv);
      if (curv > 0.002) vDes = Math.min(vDes, Math.max(8, Math.sqrt(2.2 / curv)));
      let brake = 0;
      const laneS = c.s;
      // 1) машины впереди в той же полосе
      const look = c.v * 1.5 + 14;
      let gap = 1e9, leader = null;
      for (const o of this.cars) {
        if (o === c || o.route !== route || o.dir !== c.dir || o.lane !== c.lane) continue;
        let d = this.routeDist(route, o.s, c.s) * c.dir;
        if (d > 0 && d < gap) { gap = d; leader = o; }
      }
      // игрок
      const tp = truck;
      if (tp.route === route && tp.dir === c.dir) {
        const tl = tp.lane;
        const d = this.routeDist(route, tp.routeS, c.s) * c.dir;
        if (tl === c.lane && d > 0) { const g2 = d - (tp.def.dims.front + c.rear); if (g2 < gap) { gap = g2; leader = tp; } }
        // полосы впереди могут сужаться: игрок занимает часть соседней полосы
        else if (Math.abs(tl - c.lane) === 1 && d > 0 && d < 40 && tp.laneFrac > 0.25) { const g2 = d - (tp.def.dims.front + c.rear) - 20; if (g2 < gap) { gap = g2; leader = tp; } }
      }
      if (leader) {
        const lv = leader === tp ? tp.sim.speed : leader.v;
        const need = lv + (gap - 9 - c.v * 0.9) * 0.6;
        vDes = Math.min(vDes, Math.max(0, need));
        if (gap < 5) vDes = 0;
        // попытка обгона на многополосной дороге
        if (route.lanes[route.idx(c.s)[0]] > 1 && gap < 26 && lv < c.vTarget - 1.5 && !c.laneChanging && (leader !== tp || tp.sim.speed < c.vTarget - 3)) {
          const lanes = route.lanes[route.idx(c.s)[0]];
          let target = -1;
          if (c.lane > 0) target = c.lane - 1; else if (c.lane < lanes - 1) target = c.lane + 1;
          if (target >= 0 && this.laneFree(route, c, target, 22)) {
            c.lane = target; c.laneChanging = 1;
          } else if (leader === tp && gap < 9) {
            // просит объехать: гудок
            c.honk -= dt;
            if (c.honk <= 0 && gap < 7 && tp.sim.speed < 6) { c.honk = 6 + this.rng() * 6; if (this.game.audio && Math.hypot(c.x - tp.pos.x, c.z - tp.pos.z) < 30) this.game.audio.hornFar(); }
          }
        }
      }
      // 2) авария: сужение — перестроиться в левую полосу заранее, замедлиться
      const acc = road.accident;
      if (acc && ctx.accidentActive && route === acc.route && c.dir === acc.dir) {
        let d = this.routeDist(route, acc.s, c.s) * c.dir;
        const lanes = route.lanes[route.idx(c.s)[0]];
        if (d > -12 && d < 150 && lanes > 1) {
          if (c.lane === lanes - 1 && d < 140) {
            if (this.laneFree(route, c, lanes - 2, 14) || d < 70) { c.lane = lanes - 2; c.laneChanging = 1; c.yielding = true; }
            else vDes = Math.min(vDes, 5);
          }
          if (d < 80) vDes = Math.min(vDes, 12);
        }
        if (d > -12 && d < 120 && lanes <= 1) {
          // встречная полоса? нет, на однополосной: пропускает
        }
      }
      // 3) пробка из-за игрока, стоящего посреди дороги: объезд
      if (c.laneChanging) { c.laneChanging = Math.max(0, c.laneChanging - dt / 2.2); }
      // ручной игрок рядом: держать дистанцию бок о бок
      const dv = clamp(vDes - c.v, -6 * dt * 2, 2.4 * dt);
      if (vDes < c.v - 0.5) c.brakeLight = 1; else c.brakeLight = Math.max(0, c.brakeLight - dt * 3);
      c.v = Math.max(0, c.v + dv);
      if (c.v < 0.05) c.v = 0;
      let ds = c.v * dt * c.dir;
      c.s += ds;
      if (route.loop) c.s = ((c.s % route.length) + route.length) % route.length;
      else if (c.s < 4 || c.s > route.length - 4) { c.s = clampS(route, c.s, 4); c.dir *= -1; }
      // затор: давно стоит? перенести на более дальнее место (кроме stay)
      if (c.v < 0.3) { c.waited += dt; if (c.waited > 45 && !c.stay) { this.relocate(c, truck); c.waited = 0; } } else c.waited = Math.max(0, c.waited - dt * 2);
      // боковое смещение (перестроение)
      this.placeCar(c, dt);
      // столкновение с игроком
      this.collideWithTruck(c, ctx);
    }
    this.updateVisuals(ctx, dt);
  }

  laneFree(route, c, lane, dist) {
    for (const o of this.cars) {
      if (o === c || o.route !== route || o.dir !== c.dir || o.lane !== lane) continue;
      const d = this.routeDist(route, o.s, c.s) * c.dir;
      if (Math.abs(d) < dist) return false;
    }
    const tp = this.game.truck;
    if (tp && tp.route === route && tp.dir === c.dir && tp.lane === lane) {
      const d = this.routeDist(route, tp.routeS, c.s) * c.dir;
      if (Math.abs(d) < dist + 8) return false;
    }
    return true;
  }

  relocate(c, truck) {
    // перенести машину далеко вперёд, чтобы не создавать вечных пробок
    const route = truck.route;
    c.route = route;
    const s = route.loop ? (truck.routeS + truck.dir * (380 + this.rng() * 150) + route.length) % route.length : clampS(route, truck.routeS + truck.dir * (380 + this.rng() * 150));
    c.s = s; c.dir = truck.dir;
    const lanes = this.game.road.lanesAt(route, s);
    c.lane = Math.floor(this.rng() * lanes);
    c.v = c.vTarget * 0.8; c.latOff = 0; c.laneChanging = 0;
    this.placeCar(c, 0);
  }

  spawnEdge(truck) {
    // новая машина появляется у края зоны видимости (сзади по ходу или спереди)
    const route = truck.route;
    const road = this.game.road;
    const dir = this.rng() < 0.5 ? 1 : -1;
    const ahead = this.rng() < 0.4;
    const dist = 360 + this.rng() * 140;
    const s = route.loop ? (truck.routeS + truck.dir * (ahead ? dist : -dist) + route.length * 4) % route.length : clampS(route, truck.routeS + truck.dir * (ahead ? dist : -dist));
    // должно быть достаточно далеко от камеры
    const q = route.at(s);
    if (Math.hypot(q.x - truck.pos.x, q.z - truck.pos.z) < 240) return;
    if (!route.loop && (s < 20 || s > route.length - 20)) return;
    const lanes = road.lanesAt(route, s);
    const lane = Math.floor(this.rng() * lanes);
    for (const c of this.cars) if (c.route === route && c.dir === dir && c.lane === lane && Math.abs(this.routeDist(route, c.s, s)) < 32) return;
    this.spawn(route, s, dir, lane);
  }

  placeCar(c, dt) {
    const road = this.game.road;
    const p = road.lanePoint(c.route, c.s, c.lane, c.dir, {});
    // при перестроении плавно меняем поперечное смещение
    const target = p.d;
    if (c.lastD == null || dt === 0) c.latOff = 0;
    c.curD = c.curD == null || dt === 0 ? target : damp(c.curD, target, 1.8, dt);
    c.latOff = c.curD - target;
    c.x = p.x + p.rx * c.latOff; c.z = p.z + p.rz * c.latOff; c.y = p.y - 0.02;
    c.yaw = Math.atan2(p.tx * c.dir, p.tz * c.dir);
    const m = c.mesh;
    m.position.set(c.x, c.y, c.z);
    m.rotation.set(0, c.yaw, 0);
    // лёгкий наклон кузова в повороте
    const curv = p.curv || 0;
    m.rotation.z = clamp(curv * c.v * c.v * 0.01, -0.05, 0.05);
    // колёса
    if (dt > 0) for (const w of m.userData.wheels) w.rotation.x += c.v * dt / 0.33;
  }

  collideWithTruck(c, ctx) {
    const truck = ctx.truck;
    if (!truck || truck.crashed) return;
    // быстрое отсечение
    const dx = c.x - truck.sim.x, dz = c.z - truck.sim.z;
    if (dx * dx + dz * dz > 260) return;
    // проверка по точкам тягача (перед/зад) и прицепа (центр/зад)
    const fx = Math.sin(truck.sim.yaw), fz = Math.cos(truck.sim.yaw);
    const rx = Math.cos(truck.sim.yaw), rz = -Math.sin(truck.sim.yaw);
    const halfW = truck.def.cab.width / 2;
    const yw = c.yaw, cfx = Math.sin(yw), cfz = Math.cos(yw), crx = Math.cos(yw), crz = -Math.sin(yw);
    const pts = [];
    const zf = truck.def.dims.front - 1.0, zb = truck.def.dims.front - truck.def.dims.rear;
    for (const zl of [zf - 1.0, zf - 3.0, 1.5, 0]) pts.push([truck.sim.x + fx * zl, truck.sim.z + fz * zl, halfW]);
    if (truck.trailerObj && truck.sim.tp) {
      const tp = truck.sim.tp;
      const sx = truck.sim.x + fx * truck.def._saddleZ, sz = truck.sim.z + fz * truck.def._saddleZ;
      const tfx = Math.sin(tp.yaw), tfz = Math.cos(tp.yaw);
      for (let d = 2; d <= truck.tdims.rear; d += 3) pts.push([sx - tfx * d, sz - tfz * d, 1.28]);
    }
    for (const [px, pz, hw] of pts) {
      // в системе машины
      const ex = px - c.x, ez = pz - c.z;
      const along = ex * cfx + ez * cfz, across = ex * crx + ez * crz;
      if (Math.abs(across) < c.w / 2 + hw * 0.8 && Math.abs(along) < c.len / 2 + 1.2) {
        // удар
        const relV = Math.abs(truck.sim.speed - c.v * Math.cos(wrapAngle(truck.sim.yaw - yw)));
        const strength = clamp(0.12 + relV / 22, 0.1, 0.95);
        let side = 'front';
        const alongT = -(along); // если машина спереди по курсу грузовика
        const fwdT = (px === truck.sim.x ? 0 : 0);
        // определить сторону по положению машины относительно грузовика
        const dxc = c.x - truck.sim.x, dzc = c.z - truck.sim.z;
        const lon = dxc * fx + dzc * fz, lat = dxc * rx + dzc * rz;
        if (Math.abs(lon) > Math.abs(lat)) side = lon > 0 ? 'front' : 'rear'; else side = lat > 0 ? 'left' : 'right';
        // мягкий контакт на малой скорости — без повреждений
        if (relV > 2.5 || truck.sim.speed > 4) {
          truck.sim.applyImpact({ side, strength: strength * 0.8, obstacle: 'car', relV });
        } else {
          // упругое расталкивание
          truck.sim.speed *= 0.6;
          c.v = Math.min(c.v, truck.sim.speed);
        }
        c.v *= 0.3;
        // отбросить машину в сторону
        const push = (lat > 0 ? 1 : -1);
        c.latOff += 0.5 * push;
        c.curD += 0.5 * push;
        break;
      }
    }
  }

  updateVisuals(ctx, dt) {
    const night = ctx.night || 0;
    const lit = Math.max(night, ctx.inTunnel ? 1 : 0, (this.game.weather && this.game.weather.current.storm > 0.5) ? 0.6 : 0, (this.game.weather && this.game.weather.current.fog > 0.004) ? 0.7 : 0);
    const near = [];
    for (const c of this.cars) {
      const d = Math.hypot(c.x - ctx.camera.position.x, c.z - ctx.camera.position.z);
      c.dist = d;
      c.mesh.visible = d < 520;
      const v = c.mesh.userData;
      v.head.emissiveIntensity = 0.4 + lit * 3.0;
      v.tail.emissiveIntensity = 0.4 + lit * 1.4 + c.brakeLight * 4.0;
      if (d < 150) near.push(c);
    }
    near.sort((a, b) => a.dist - b.dist);
    // пятна света от фар и ореолы
    const p = {};
    let hi = 0, hl = 0, tl = 0;
    const road = this.game.road;
    const nightK = clamp(lit * 1.2, 0, 1);
    for (const c of near) {
      if (hi < this.headPool.length && nightK > 0.05 && c.type !== undefined) {
        const m = this.headPool[hi++];
        const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw);
        const gy = this.game.terrain.groundHeight(c.x + fx * (c.front + 6), c.z + fz * (c.front + 6), {}, false);
        m.position.set(c.x + fx * (c.front + 6.5), gy + 0.07, c.z + fz * (c.front + 6.5));
        m.rotation.set(0, c.yaw, 0);
        m.material.opacity = nightK * 0.42 * clamp(1 - c.dist / 150, 0, 1);
        m.visible = true;
      }
      // ореолы фар (встречные) и стопов (попутные)
      if (hl + 2 <= this.haloPool.length && nightK > 0.05 && c.dist < 120) {
        const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw), rx = Math.cos(c.yaw), rz = -Math.sin(c.yaw);
        const hw = c.w / 2 - 0.25;
        for (const sd of [-1, 1]) {
          const s = this.haloPool[hl++];
          s.position.set(c.x + fx * c.front + rx * sd * hw, c.y + (c.type >= 4 ? 1.1 : 0.85), c.z + fz * c.front + rz * sd * hw);
          s.scale.set(0.9, 0.9, 1);
          s.material.opacity = nightK * 0.9 * clamp(1 - c.dist / 120, 0, 1);
          s.visible = true;
        }
      }
      if (tl < this.tailHaloPool.length && (nightK > 0.05 || c.brakeLight > 0) && c.dist < 140) {
        const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw), rx = Math.cos(c.yaw), rz = -Math.sin(c.yaw);
        const s = this.tailHaloPool[tl++];
        s.position.set(c.x - fx * c.rear, c.y + (c.type >= 4 ? 1.2 : 0.9), c.z - fz * c.rear);
        s.scale.set(1.6 + c.brakeLight, 0.9, 1);
        s.material.opacity = (nightK * 0.6 + c.brakeLight * 0.5) * clamp(1 - c.dist / 140, 0, 1);
        s.visible = true;
      }
    }
    for (let i = hi; i < this.headPool.length; i++) this.headPool[i].visible = false;
    for (let i = hl; i < this.haloPool.length; i++) this.haloPool[i].visible = false;
    for (let i = tl; i < this.tailHaloPool.length; i++) this.tailHaloPool[i].visible = false;
    // брызги из-под колёс соседних машин в дождь
    const wet = this.game.weather ? Math.max(this.game.weather.wetness * 0.8, this.game.weather.current.rain) : 0;
    if (wet > 0.2) {
      this.sprayAcc = (this.sprayAcc || 0) + dt * 30;
      while (this.sprayAcc >= 1) {
        this.sprayAcc -= 1;
        const cand = near.filter((c) => c.dist < 70 && c.v > 6);
        if (!cand.length) break;
        const c = cand[Math.floor(this.rng() * cand.length)];
        const pS = this.sprayPool[this.sprayIdx++ % this.sprayPool.length];
        const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw);
        pS.life = pS.max = 0.4 + this.rng() * 0.5;
        pS.x = c.x - fx * (c.rear - 0.3) + (this.rng() - 0.5) * c.w; pS.z = c.z - fz * (c.rear - 0.3) + (this.rng() - 0.5) * c.w; pS.y = c.y + 0.25;
        pS.vx = fx * c.v * 0.45; pS.vz = fz * c.v * 0.45;
        pS.s.visible = true;
      }
    }
    for (const pS of this.sprayPool) {
      if (pS.life <= 0) continue;
      pS.life -= dt;
      if (pS.life <= 0) { pS.s.visible = false; continue; }
      pS.x += pS.vx * dt; pS.z += pS.vz * dt; pS.y += dt * 0.8;
      const k = 1 - pS.life / pS.max;
      const sz = 0.5 + k * 2.4;
      pS.s.position.set(pS.x, pS.y, pS.z);
      pS.s.scale.set(sz, sz * 0.7, 1);
      pS.s.material.opacity = 0.4 * (1 - k) * wet;
    }
  }
}

function clampS(route, s, m = 2) { return clamp(s, m, route.length - m); }
function lanes_max(road, route, s) { return road.lanesAt(route, s); }

Object.assign(EH, { TrafficSystem });
})();

// ===== audio.js =====
(function(){
// Звук: полностью синтезированный (WebAudio) — дизель, турбина, КПП, пневматика, гудок, дождь, дворники, ветер, тоннель.
// При смене камеры включается фильтр «приглушения» (кабина) или эхо (тоннель).
const { clamp, lerp } = EH;
class AudioEngine {
  constructor(game) {
    this.game = game;
    this.ready = false;
    this.muted = false;
    this.interior = 1; this.interiorT = 1;
    this.tunnel = 0; this.tunnelT = 0;
    this.master = null;
    this.on = false;
    this.lastGear = 0;
  }

  init() {
    if (this.ready) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      const ctx = new AC({ latencyHint: 'interactive' });
      this.ctx = ctx;
      this.build();
      this.ready = true;
    } catch (e) { console.warn('audio init failed', e); }
  }

  resume() {
    if (!this.ready) this.init();
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
    this.on = true;
  }

  build() {
    const ctx = this.ctx;
    const G = () => ctx.createGain();
    // общая цепочка: master -> comp -> dest
    this.master = G(); this.master.gain.value = 0.8;
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -16; comp.ratio.value = 3; comp.attack.value = 0.01; comp.release.value = 0.25;
    this.master.connect(comp); comp.connect(ctx.destination);
    // шина «снаружи» — проходит через фильтр кабины и ревербератор тоннеля
    this.bus = G(); this.bus.gain.value = 1;
    this.cabinLP = ctx.createBiquadFilter(); this.cabinLP.type = 'lowpass'; this.cabinLP.frequency.value = 1200; this.cabinLP.Q.value = 0.5;
    this.cabinShelf = ctx.createBiquadFilter(); this.cabinShelf.type = 'highshelf'; this.cabinShelf.frequency.value = 1800; this.cabinShelf.gain.value = -12;
    this.cabinGain = G(); this.cabinGain.gain.value = 1;
    this.bus.connect(this.cabinLP); this.cabinLP.connect(this.cabinShelf); this.cabinShelf.connect(this.cabinGain); this.cabinGain.connect(this.master);
    // реверберация тоннеля: задержки с обратной связью
    this.echoSend = G(); this.echoSend.gain.value = 0;
    const d1 = ctx.createDelay(1.0); d1.delayTime.value = 0.21;
    const fb = G(); fb.gain.value = 0.55;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2200;
    const pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    this.bus.connect(this.echoSend); this.echoSend.connect(d1); d1.connect(lp); lp.connect(fb); fb.connect(d1);
    this.echoOut = G(); this.echoOut.gain.value = 0;
    lp.connect(this.echoOut);
    if (pan) { pan.pan.value = 0.35; this.echoOut.connect(pan); pan.connect(this.master); } else this.echoOut.connect(this.master);
    const d2 = ctx.createDelay(1.0); d2.delayTime.value = 0.34;
    const g2 = G(); g2.gain.value = 0.5;
    this.echoSend.connect(d2); d2.connect(g2); g2.connect(this.master);
    // шина «внутри кабины» (приборы, дворники, гудок изнутри)
    this.cabinBus = G(); this.cabinBus.gain.value = 1; this.cabinBus.connect(this.master);
    // шумовой буфер
    const len = ctx.sampleRate * 2;
    const nb = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = nb.getChannelData(0);
    let seed = 12345;
    for (let i = 0; i < len; i++) { seed = (seed * 16807) % 2147483647; d[i] = (seed / 2147483647) * 2 - 1; }
    this.noiseBuf = nb;
    // ---- двигатель: пульсирующий шум + гармоники
    this.eng = {};
    const engBus = G(); engBus.gain.value = 0; this.eng.bus = engBus;
    engBus.connect(this.bus);
    // импульсы сгорания: сумма пилообразных + шума через амплитудную модуляцию
    this.eng.o1 = ctx.createOscillator(); this.eng.o1.type = 'sawtooth';
    this.eng.o2 = ctx.createOscillator(); this.eng.o2.type = 'square';
    this.eng.o3 = ctx.createOscillator(); this.eng.o3.type = 'sawtooth';
    this.eng.n1 = ctx.createBufferSource(); this.eng.n1.buffer = nb; this.eng.n1.loop = true;
    this.eng.nbp = ctx.createBiquadFilter(); this.eng.nbp.type = 'bandpass'; this.eng.nbp.Q.value = 1.2; this.eng.nbp.frequency.value = 400;
    this.eng.lp = ctx.createBiquadFilter(); this.eng.lp.type = 'lowpass'; this.eng.lp.frequency.value = 600; this.eng.lp.Q.value = 0.7;
    this.eng.g1 = G(); this.eng.g1.gain.value = 0.5; this.eng.g2 = G(); this.eng.g2.gain.value = 0.25; this.eng.g3 = G(); this.eng.g3.gain.value = 0.22;
    this.eng.gn = G(); this.eng.gn.gain.value = 0.5;
    // амплитудная модуляция «тарахтение»
    this.eng.lfo = ctx.createOscillator(); this.eng.lfo.type = 'square';
    this.eng.lfoG = G(); this.eng.lfoG.gain.value = 0.45;
    this.eng.mod = G(); this.eng.mod.gain.value = 0.55;
    this.eng.o1.connect(this.eng.g1); this.eng.o2.connect(this.eng.g2); this.eng.o3.connect(this.eng.g3);
    this.eng.n1.connect(this.eng.nbp); this.eng.nbp.connect(this.eng.gn);
    const sum = G();
    this.eng.g1.connect(sum); this.eng.g2.connect(sum); this.eng.g3.connect(sum); this.eng.gn.connect(sum);
    sum.connect(this.eng.mod); this.eng.lfo.connect(this.eng.lfoG); this.eng.lfoG.connect(this.eng.mod.gain);
    this.eng.mod.connect(this.eng.lp); this.eng.lp.connect(engBus);
    for (const o of [this.eng.o1, this.eng.o2, this.eng.o3, this.eng.n1, this.eng.lfo]) o.start();
    // ---- турбина
    this.tur = {};
    this.tur.o = ctx.createOscillator(); this.tur.o.type = 'sine';
    this.tur.o2 = ctx.createOscillator(); this.tur.o2.type = 'triangle';
    this.tur.n = ctx.createBufferSource(); this.tur.n.buffer = nb; this.tur.n.loop = true;
    this.tur.bp = ctx.createBiquadFilter(); this.tur.bp.type = 'bandpass'; this.tur.bp.Q.value = 3;
    this.tur.g = G(); this.tur.g.gain.value = 0; this.tur.g2 = G(); this.tur.g2.gain.value = 0;
    this.tur.o.connect(this.tur.g); this.tur.o2.connect(this.tur.g2); this.tur.n.connect(this.tur.bp); this.tur.bp.connect(this.tur.g);
    this.tur.mix = G(); this.tur.g.connect(this.tur.mix); this.tur.g2.connect(this.tur.mix); this.tur.mix.connect(this.bus);
    this.tur.o.start(); this.tur.o2.start(); this.tur.n.start();
    // ---- свист/вой трансмиссии и шин от скорости
    this.road = {};
    this.road.n = ctx.createBufferSource(); this.road.n.buffer = nb; this.road.n.loop = true; this.road.n.playbackRate.value = 0.7;
    this.road.lp = ctx.createBiquadFilter(); this.road.lp.type = 'lowpass'; this.road.lp.frequency.value = 300;
    this.road.hp = ctx.createBiquadFilter(); this.road.hp.type = 'highpass'; this.road.hp.frequency.value = 90;
    this.road.g = G(); this.road.g.gain.value = 0;
    this.road.n.connect(this.road.lp); this.road.lp.connect(this.road.hp); this.road.hp.connect(this.road.g); this.road.g.connect(this.bus); this.road.n.start();
    // ветер
    this.wind = {};
    this.wind.n = ctx.createBufferSource(); this.wind.n.buffer = nb; this.wind.n.loop = true; this.wind.n.playbackRate.value = 1.1;
    this.wind.bp = ctx.createBiquadFilter(); this.wind.bp.type = 'bandpass'; this.wind.bp.Q.value = 0.4; this.wind.bp.frequency.value = 600;
    this.wind.g = G(); this.wind.g.gain.value = 0;
    this.wind.n.connect(this.wind.bp); this.wind.bp.connect(this.wind.g); this.wind.g.connect(this.bus); this.wind.n.start();
    // дождь по крыше (внутри кабины) и снаружи
    this.rain = {};
    this.rain.n = ctx.createBufferSource(); this.rain.n.buffer = nb; this.rain.n.loop = true; this.rain.n.playbackRate.value = 1.3;
    this.rain.hp = ctx.createBiquadFilter(); this.rain.hp.type = 'highpass'; this.rain.hp.frequency.value = 1800;
    this.rain.lp = ctx.createBiquadFilter(); this.rain.lp.type = 'lowpass'; this.rain.lp.frequency.value = 6500;
    this.rain.g = G(); this.rain.g.gain.value = 0;
    this.rain.n.connect(this.rain.hp); this.rain.hp.connect(this.rain.lp); this.rain.lp.connect(this.rain.g); this.rain.g.connect(this.cabinBus); this.rain.n.start();
    // стук капель по крыше: серия коротких импульсов (генерируется в update)
    this.roof = { timer: 0 };
    // дворники: шорох стекла
    this.wip = {};
    this.wip.n = ctx.createBufferSource(); this.wip.n.buffer = nb; this.wip.n.loop = true;
    this.wip.bp = ctx.createBiquadFilter(); this.wip.bp.type = 'bandpass'; this.wip.bp.Q.value = 1.5; this.wip.bp.frequency.value = 900;
    this.wip.g = G(); this.wip.g.gain.value = 0;
    this.wip.n.connect(this.wip.bp); this.wip.bp.connect(this.wip.g); this.wip.g.connect(this.cabinBus); this.wip.n.start();
    // ремень/скрип кабины (неровности)
    // фоновые звуки трафика (гул)
    this.amb = {};
    this.amb.n = ctx.createBufferSource(); this.amb.n.buffer = nb; this.amb.n.loop = true; this.amb.n.playbackRate.value = 0.5;
    this.amb.lp = ctx.createBiquadFilter(); this.amb.lp.type = 'lowpass'; this.amb.lp.frequency.value = 180;
    this.amb.g = G(); this.amb.g.gain.value = 0;
    this.amb.n.connect(this.amb.lp); this.amb.lp.connect(this.amb.g); this.amb.g.connect(this.bus); this.amb.n.start();
  }

  setMuted(m) { this.muted = m; if (this.master) this.master.gain.setTargetAtTime(m ? 0 : 0.8, this.ctx.currentTime, 0.05); }

  // ------------------------------------------------------------------ одноразовые звуки
  burst(dur, filterType, freq, q, gain, to, attack = 0.005, decayCurve = 'exp', delay = 0) {
    if (!this.ready) return;
    const ctx = this.ctx, t0 = ctx.currentTime + delay;
    const src = ctx.createBufferSource(); src.buffer = this.noiseBuf;
    src.loopStart = Math.random(); src.loop = true;
    const f = ctx.createBiquadFilter(); f.type = filterType; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(gain, t0 + attack); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(f); f.connect(g); g.connect(to || this.bus);
    src.start(t0, Math.random() * 1.5); src.stop(t0 + dur + 0.05);
  }
  tone(type, f0, f1, dur, gain, to, delay = 0, attack = 0.01) {
    if (!this.ready) return;
    const ctx = this.ctx, t0 = ctx.currentTime + delay;
    const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(f0, t0); if (f1) o.frequency.exponentialRampToValueAtTime(f1, t0 + dur);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(gain, t0 + attack); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(to || this.bus); o.start(t0); o.stop(t0 + dur + 0.05);
  }

  engineStart() {
    if (!this.ready) return;
    const cb = this.cabinBus;
    // стартер: жужжание и вращение
    this.tone('sawtooth', 90, 160, 1.0, 0.16, this.bus, 0, 0.05);
    this.tone('square', 180, 300, 1.0, 0.06, this.bus, 0, 0.05);
    this.burst(0.25, 'bandpass', 2200, 2, 0.18, cb, 0.002); // щёлчок реле
    this.burst(1.2, 'lowpass', 500, 1, 0.35, this.bus, 0.3);
    // схватывание
    this.burst(0.5, 'lowpass', 300, 1, 0.5, this.bus, 1.0, 0.02);
    this.tone('sawtooth', 40, 62, 0.6, 0.25, this.bus, 1.0, 0.03);
    this.burst(0.35, 'bandpass', 3200, 1.5, 0.3, this.bus, 1.25, 0.01); // пшик при запуске
  }
  engineStop() {
    if (!this.ready) return;
    this.tone('sawtooth', 62, 28, 0.7, 0.25, this.bus, 0, 0.02);
    this.burst(0.4, 'lowpass', 350, 1, 0.35, this.bus, 0.1);
    this.burst(0.22, 'bandpass', 2800, 1.5, 0.2, this.bus, 0.5);
  }
  shift(gear) {
    if (!this.ready) return;
    // переключение: лязг синхронизатора + пшик воздуха сцепления
    this.burst(0.12, 'bandpass', 700, 1.2, 0.4, this.cabinBus, 0.002);
    this.tone('triangle', 180, 90, 0.1, 0.25, this.cabinBus);
    this.burst(0.18, 'highpass', 2600, 0.8, 0.25, this.bus, 0.04, 0.01);
  }
  airBrake() {
    if (!this.ready) return;
    // сброс давления: резкий «пш-ш» с затуханием
    this.burst(0.9, 'highpass', 2400, 0.6, 0.55, this.bus, 0.01);
    this.burst(0.5, 'bandpass', 5200, 1.0, 0.3, this.bus, 0.03, 0.01);
    this.burst(0.4, 'bandpass', 1500, 1.0, 0.25, this.cabinBus, 0.0, 0.005);
  }
  horn() {
    if (!this.ready) return;
    // пневматический гудок: два расстроенных тона с «рычанием»
    const ctx = this.ctx;
    const dur = 0.95;
    for (const [f, g] of [[196, 0.5], [247, 0.42], [392, 0.2], [294, 0.25]]) {
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(f * 0.94, ctx.currentTime); o.frequency.linearRampToValueAtTime(f, ctx.currentTime + 0.06);
      const o2 = ctx.createOscillator(); o2.type = 'square'; o2.frequency.value = f * 1.005;
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1700; lp.Q.value = 1.2;
      const gg = ctx.createGain(); gg.gain.setValueAtTime(0.0001, ctx.currentTime); gg.gain.exponentialRampToValueAtTime(g * 0.5, ctx.currentTime + 0.05); gg.gain.setValueAtTime(g * 0.5, ctx.currentTime + dur * 0.75); gg.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + dur);
      o.connect(lp); o2.connect(lp); lp.connect(gg); gg.connect(this.bus);
      o.start(); o2.start(); o.stop(ctx.currentTime + dur + 0.1); o2.stop(ctx.currentTime + dur + 0.1);
    }
    this.burst(0.2, 'bandpass', 2500, 1, 0.15, this.bus, 0.02);
  }
  hornFar() {
    if (!this.ready) return;
    // чужой гудок вдалеке (тише, с другим тоном)
    const ctx = this.ctx;
    for (const f of [330, 415]) {
      const o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = f;
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1100;
      const gg = ctx.createGain(); gg.gain.setValueAtTime(0.0001, ctx.currentTime); gg.gain.exponentialRampToValueAtTime(0.07, ctx.currentTime + 0.04); gg.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.5);
      o.connect(lp); lp.connect(gg); gg.connect(this.master);
      o.start(); o.stop(ctx.currentTime + 0.6);
    }
  }
  wiper() {
    if (!this.ready) return;
    this.burst(0.28, 'bandpass', 1100, 1.4, 0.22, this.cabinBus, 0.06);
    this.tone('sine', 240, 180, 0.18, 0.05, this.cabinBus, 0, 0.04);
    this.burst(0.06, 'highpass', 3000, 1, 0.12, this.cabinBus, 0.005);
  }
  thunder(scale = 1) {
    if (!this.ready) return;
    const d = 1.8 + scale * 1.4;
    this.burst(d, 'lowpass', 160 + scale * 60, 0.7, 0.9, this.master, 0.05);
    this.burst(0.5, 'bandpass', 900, 0.8, 0.5 / scale, this.master, 0.005);
    this.tone('sine', 55, 28, d * 0.8, 0.5, this.master, 0.05, 0.03);
  }
  crash(s) {
    if (!this.ready) return;
    this.burst(0.6, 'lowpass', 420, 0.8, Math.min(1, 0.5 + s), this.master, 0.002);
    this.burst(0.9, 'bandpass', 1700, 0.9, 0.6 * s, this.master, 0.002);
    this.tone('sine', 90, 30, 0.5, 0.8 * s, this.master);
    for (let i = 0; i < 6; i++) this.burst(0.08, 'highpass', 3500 + Math.random() * 2500, 1, 0.35 * s, this.master, 0.002, 'exp', 0.05 + i * 0.05 + Math.random() * 0.05); // звон стекла
    this.burst(0.5, 'bandpass', 2600, 1.2, 0.4, this.bus, 0.25, 0.02); // шипение радиатора
    this.burst(0.7, 'highpass', 2600, 0.6, 0.5, this.bus, 0.4, 0.02); // сброс воздуха
  }
  impact(s) { if (this.ready && s < 0.4) { this.burst(0.25, 'lowpass', 300, 1, 0.3 + s, this.master, 0.002); this.burst(0.12, 'bandpass', 1300, 1, 0.25, this.master); } }
  blinkTick() { if (this.ready) { this.tone('square', 1800, 1500, 0.03, 0.035, this.cabinBus, 0, 0.002); } }
  uiClick() { if (this.ready) this.tone('sine', 900, 1300, 0.05, 0.05, this.cabinBus, 0, 0.003); }
  uiOk() { if (this.ready) { this.tone('sine', 660, 660, 0.1, 0.06, this.cabinBus); this.tone('sine', 990, 990, 0.14, 0.06, this.cabinBus, 0.1); } }
  uiDeny() { if (this.ready) this.tone('square', 200, 150, 0.16, 0.05, this.cabinBus); }
  arrive() { if (this.ready) { [660, 880, 1100, 1320].forEach((f, i) => this.tone('triangle', f, f, 0.3, 0.08, this.cabinBus, i * 0.12)); } }
  rattle(s) { if (this.ready) { this.burst(0.12, 'bandpass', 1800 + Math.random() * 900, 2, 0.08 * s, this.cabinBus, 0.002); this.tone('triangle', 150, 100, 0.08, 0.08 * s, this.cabinBus); } }
  glassBreak() { if (this.ready) for (let i = 0; i < 9; i++) this.burst(0.07, 'highpass', 4000 + Math.random() * 3000, 1, 0.25, this.cabinBus, 0.002, 'exp', i * 0.025 + Math.random() * 0.02); }

  // ------------------------------------------------------------------ кадровое обновление
  update(dt, st) {
    if (!this.ready) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const sim = st.sim, w = st.weather;
    const cam = st.cameraMode;
    this.interiorT = cam === 'cabin' ? 1 : 0;
    this.tunnelT = st.inTunnel || 0;
    this.interior = lerp(this.interior, this.interiorT, 1 - Math.exp(-dt * 8));
    this.tunnel = lerp(this.tunnel, this.tunnelT, 1 - Math.exp(-dt * 4));
    const I = this.interior;
    const k = 1 - Math.exp(-dt * 10);
    // кабина приглушает: НЧ-фильтр и ослабление высоких; снаружи звук полный
    this.cabinLP.frequency.setTargetAtTime(lerp(14000, 1500, I), t, 0.06);
    this.cabinShelf.gain.setTargetAtTime(lerp(0, -11, I), t, 0.06);
    this.cabinGain.gain.setTargetAtTime(lerp(0.95, 1.05, I), t, 0.06);
    this.cabinBus.gain.setTargetAtTime(lerp(0.25, 1.0, I), t, 0.06);
    // эхо в тоннеле
    this.echoSend.gain.setTargetAtTime(this.tunnel * 0.75, t, 0.1);
    this.echoOut.gain.setTargetAtTime(this.tunnel * 0.9, t, 0.1);
    // двигатель
    const rpm = sim.rpm;
    const firing = (rpm / 60) * 3; // 6 цилиндров, 4 такта -> 3 импульса на оборот
    const on = sim.engineOn || sim.engineStarting > 0;
    const load = sim.throttle;
    this.eng.o1.frequency.setTargetAtTime(firing, t, 0.03);
    this.eng.o2.frequency.setTargetAtTime(firing * 0.5, t, 0.03);
    this.eng.o3.frequency.setTargetAtTime(firing * 2.0 + 1.5, t, 0.03);
    this.eng.lfo.frequency.setTargetAtTime(firing * 0.5, t, 0.03);
    this.eng.nbp.frequency.setTargetAtTime(180 + rpm * 0.22, t, 0.05);
    this.eng.lp.frequency.setTargetAtTime(320 + rpm * 0.55 + load * 300, t, 0.05);
    this.eng.g1.gain.setTargetAtTime(0.5, t, 0.05);
    this.eng.g2.gain.setTargetAtTime(0.18 + load * 0.12, t, 0.05);
    this.eng.g3.gain.setTargetAtTime(0.10 + load * 0.2, t, 0.05);
    this.eng.gn.gain.setTargetAtTime(0.25 + load * 0.5, t, 0.05);
    const ext = cam === 'external' || cam === 'wheel' || cam === 'roof' || cam === 'flyby' || cam === 'orbit' || cam === 'free' ? 1.0 : cam === 'bumper' ? 1.15 : 0.0;
    const far = st.camDist || 0;
    const distK = clamp(1 - far / 40, 0.15, 1);
    const engVol = on ? (0.2 + 0.2 * load + 0.1 * clamp((rpm - 600) / 1500, 0, 1)) * (0.75 + 0.5 * ext) * distK : 0;
    this.eng.bus.gain.setTargetAtTime(engVol, t, 0.08);
    // турбина: свист при нагрузке и «разгрузка»
    const turboN = sim.turbo || 0;
    const tf = 2400 + rpm * 1.2 + turboN * 1800;
    this.tur.o.frequency.setTargetAtTime(tf, t, 0.08);
    this.tur.o2.frequency.setTargetAtTime(tf * 1.503, t, 0.08);
    this.tur.bp.frequency.setTargetAtTime(tf * 0.9, t, 0.08);
    this.tur.g.gain.setTargetAtTime(on ? 0.035 * turboN * (0.5 + ext) * distK : 0, t, 0.1);
    this.tur.g2.gain.setTargetAtTime(on ? 0.018 * turboN * (0.5 + ext) * distK : 0, t, 0.1);
    // свист при сбросе газа (разгрузка)
    this.blow = lerp(this.blow || 0, (on && load < 0.05 && rpm > 1150) ? 1 : 0, 1 - Math.exp(-dt * 6));
    this.tur.mix.gain.setTargetAtTime(1 + this.blow * 1.4, t, 0.1);
    // дорога и шины
    const v = Math.abs(sim.speed);
    this.road.g.gain.setTargetAtTime(clamp(v / 25, 0, 1) * (0.16 + 0.1 * (w ? w.wetness : 0)) * (0.6 + 0.6 * I) * distK, t, 0.1);
    this.road.lp.frequency.setTargetAtTime(200 + v * 38, t, 0.1);
    // ветер (снаружи сильнее)
    const windK = w ? w.current.wind : 0;
    this.wind.g.gain.setTargetAtTime(clamp(v / 28, 0, 1) * (0.05 + 0.22 * (1 - I)) + windK * 0.05 * (1 - I * 0.6), t, 0.1);
    this.wind.bp.frequency.setTargetAtTime(400 + v * 30, t, 0.1);
    // дождь: шум + отдельные удары по крыше
    const rain = w ? w.current.rain : 0;
    const inC = I;
    this.rain.g.gain.setTargetAtTime(rain * (0.1 + 0.25 * inC), t, 0.2);
    if (rain > 0.05) {
      this.roof.timer -= dt;
      const rate = 3 + rain * 70;
      while (this.roof.timer <= 0) {
        this.roof.timer += (1 / rate) * (0.4 + Math.random() * 1.4);
        const f = 300 + Math.random() * 900;
        this.burst(0.03 + Math.random() * 0.03, 'bandpass', f, 3 + Math.random() * 3, (0.05 + 0.2 * Math.random()) * rain * (0.4 + 0.8 * inC), this.cabinBus, 0.001);
      }
    }
    // дворники (шорох во время движения щёток)
    const wp = sim.wiper;
    const wvel = wp.active ? Math.abs(Math.sin(wp.phase * Math.PI * 2)) : 0;
    this.wip.g.gain.setTargetAtTime(wvel * 0.1 * I, t, 0.03);
    this.wip.bp.frequency.setTargetAtTime(700 + wvel * 900, t, 0.03);
    // гул дороги (трафик/окружение)
    this.amb.g.gain.setTargetAtTime(0.05 + (st.trafficNear || 0) * 0.2, t, 0.2);
    // стрекот поворотников
    const blink = (sim.hazards || sim.blink !== 0);
    if (blink) {
      const on = (Math.floor(st.time * 2.8) % 2) === 0;
      if (on !== this.lastBlink) { this.lastBlink = on; if (on) this.blinkTick(); }
    }
    // предупреждение о низком давлении
    if (sim.pneumoWarn && sim.engineOn) { this.warnT = (this.warnT || 0) - dt; if (this.warnT <= 0) { this.warnT = 1.2; this.tone('square', 1400, 1400, 0.12, 0.05, this.cabinBus); } }
    // неровности: дребезг в кабине
    if (sim.rough > 0.2 && I > 0.5 && v > 3) { this.ratT = (this.ratT || 0) - dt; if (this.ratT <= 0) { this.ratT = 0.08 + Math.random() * 0.3 / (0.3 + sim.rough * v * 0.05); this.rattle(0.3 + sim.rough * 0.8); } }
    // сброс воздуха при снятии с ручника / торможении
    const braking = sim.brake > 0.25;
    if (braking && !this.wasBraking && v > 0.5 && sim.pneumo > 0.3) this.airBrakeSoft();
    this.wasBraking = braking;
    if (this.lastHb !== sim.handbrake) { if (!sim.handbrake && sim.pneumo > 0.3) this.airBrake(); else if (sim.handbrake) this.burst(0.5, 'bandpass', 3000, 1, 0.3, this.bus, 0.01); this.lastHb = sim.handbrake; }
  }
  airBrakeSoft() { if (this.ready) { this.burst(0.35, 'highpass', 2200, 0.7, 0.22, this.bus, 0.01); this.burst(0.15, 'bandpass', 3000, 1.5, 0.12, this.cabinBus, 0.004); } }
}

Object.assign(EH, { AudioEngine });
})();

// ===== camera.js =====
(function(){
// Камеры: кабина (строго за рулём), внешние (следящая, «с носа», у колеса, крыша, придорожная, облёт, свободная).
const THREE = EH.THREE;
const { CABIN_L } = EH;
const { clamp, lerp, damp, dampAngle, wrapAngle, smoothstep } = EH;
const CAMERA_MODES = [
  { id: 'cabin', name: 'Кабина' },
  { id: 'external', name: 'Снаружи (следящая)' },
  { id: 'front', name: 'Спереди' },
  { id: 'wheel', name: 'У колеса' },
  { id: 'roof', name: 'На крыше' },
  { id: 'flyby', name: 'Придорожная' },
  { id: 'orbit', name: 'Автооблёт' },
  { id: 'free', name: 'Свободная' },
];

class CameraRig {
  constructor(game) {
    this.game = game;
    this.camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.12, 2600);
    this.camera.layers.enable(0); this.camera.layers.enable(CABIN_L);
    this.mode = 'cabin';
    this.orbitYaw = Math.PI * 0.8; this.orbitPitch = 0.16; this.orbitDist = 14;
    this.orbitYawT = this.orbitYaw; this.orbitPitchT = this.orbitPitch; this.orbitDistT = this.orbitDist;
    this.pos = new THREE.Vector3(); this.look = new THREE.Vector3();
    this.posCur = new THREE.Vector3(); this.lookCur = new THREE.Vector3();
    this.first = true;
    this.t = 0;
    this.orbitAngle = 0;
    this.free = { x: 0, y: 3, z: 0, yaw: 0, pitch: -0.1, speed: 12 };
    this.flyby = { pos: null, look: null, set: false };
    this.shake = 0;
    this.t = 0;
    this.pinned = null; // закреплённая придорожная камера
  }

  setMode(m, instant = false) {
    if (!CAMERA_MODES.find((c) => c.id === m)) return;
    const prev = this.mode;
    this.mode = m;
    this.game.cameraMode = m;
    if (instant || prev === 'cabin' || m === 'cabin') this.first = true;
    const truck = this.game.truck;
    if (truck && truck.cabin) truck.cabin.setVisible(m === 'cabin');
    if (truck && truck.cabin) { truck.cabin.lookCenter(); }
    if (m === 'flyby') this.flyby.set = false;
    if (m === 'free') this.beginFree();
    this.game.events && this.game.events.emit('camera', m);
  }

  cycle() {
    const i = CAMERA_MODES.findIndex((c) => c.id === this.mode);
    this.setMode(CAMERA_MODES[(i + 1) % CAMERA_MODES.length].id);
  }

  // жесты: перетаскивание
  drag(dx, dy) {
    const k = 0.0055;
    if (this.mode === 'cabin') {
      const cab = this.game.truck.cabin;
      cab.look(-dx * k * 1.1, dy * k * 1.1);
    } else if (this.mode === 'free') {
      this.free.yaw -= dx * k; this.free.pitch = clamp(this.free.pitch - dy * k, -1.5, 1.5);
    } else if (this.mode !== 'flyby') {
      this.orbitYawT -= dx * k; this.orbitPitchT = clamp(this.orbitPitchT + dy * k, -0.08, 1.25);
    }
  }
  pinch(scale) {
    if (this.mode === 'cabin') this.game.truck.cabin.zoomBy(1 / scale);
    else if (this.mode !== 'flyby' && this.mode !== 'free') this.orbitDistT = clamp(this.orbitDistT / scale, 3.5, 45);
  }
  freeMove(mx, my, mz, dt) {
    // mx: вбок, my: вверх, mz: вперёд (-1..1)
    const f = this.free;
    const s = f.speed * dt;
    f.x += (Math.sin(f.yaw) * mz + Math.cos(f.yaw) * mx) * s;
    f.z += (Math.cos(f.yaw) * mz - Math.sin(f.yaw) * mx) * s;
    f.y += my * s;
  }
  beginFree() {
    const c = this.camera;
    const dir = new THREE.Vector3(); c.getWorldDirection(dir);
    this.free.x = c.position.x; this.free.y = c.position.y; this.free.z = c.position.z;
    this.free.yaw = Math.atan2(dir.x, dir.z); this.free.pitch = Math.asin(clamp(dir.y, -1, 1));
  }

  update(dt) {
    const game = this.game;
    const truck = game.truck;
    const cam = this.camera;
    this.t += dt;
    if (!truck) return;
    const sim = truck.sim;
    const yaw = sim.yaw;
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    const rx = -fz, rz = fx; // влево по ходу
    const tp = truck.pos;
    const head = new THREE.Vector3(tp.x + fx * 1.4, tp.y + 1.9, tp.z + fz * 1.4);
    const center = new THREE.Vector3(tp.x + fx * 2.6, tp.y + 1.5, tp.z + fz * 2.6);
    let fov = 62;
    const targetPos = this.pos, targetLook = this.look;
    let smooth = 7;
    const S = truck.cabin.spec;
    switch (this.mode) {
      case 'cabin': {
        // камера прикреплена к кабине: положение = уровень глаз на оси кресла прямо за центром руля
        const cp = new THREE.Vector3(), cq = new THREE.Quaternion();
        const f = truck.cabin.getCameraLocal(cp, cq);
        const m = truck.cabinMatrix();
        cam.position.copy(cp).applyMatrix4(m);
        cam.quaternion.copy(cq).premultiply(new THREE.Quaternion().setFromRotationMatrix(m));
        fov = f.fov;
        // при повреждении — лёгкая «тряска после удара»
        this.applyFov(cam, fov);
        this.posCur.copy(cam.position);
        return;
      }
      case 'external': {
        // следящая камера с орбитальным управлением; по умолчанию — сзади-сбоку
        this.orbitYaw = dampAngle(this.orbitYaw, this.orbitYawT, 6, dt);
        this.orbitPitch = damp(this.orbitPitch, this.orbitPitchT, 6, dt);
        this.orbitDist = damp(this.orbitDist, this.orbitDistT, 4, dt);
        // если машина едет вперёд — камера держится за ней
        const a = this.orbitYaw + yaw;
        const d = this.orbitDist + Math.abs(sim.speed) * 0.12;
        targetPos.set(center.x + Math.sin(a) * Math.cos(this.orbitPitch) * d, center.y + Math.sin(this.orbitPitch) * d + 0.6, center.z + Math.cos(a) * Math.cos(this.orbitPitch) * d);
        targetLook.copy(center);
        fov = 58 + Math.abs(sim.speed) * 0.35;
        smooth = 6;
        break;
      }
      case 'front': {
        const d = 9.5;
        targetPos.set(center.x + fx * d - rx * 2.6, center.y + 1.0, center.z + fz * d - rz * 2.6);
        targetLook.set(center.x - fx * 1.5, center.y + 0.1, center.z - fz * 1.5);
        fov = 52;
        smooth = 9;
        break;
      }
      case 'wheel': {
        // у переднего колеса, снаружи: низко, смотрит вдоль борта назад
        const zAx = truck.def._zAxF;
        const side = 1;
        targetPos.set(tp.x + fx * (zAx + 1.6) + rx * (1.95), tp.y + 0.55, tp.z + fz * (zAx + 1.6) + rz * 1.95);
        targetLook.set(tp.x + fx * (zAx - 2.5) + rx * 1.25, tp.y + 0.6, tp.z + fz * (zAx - 2.5) + rz * 1.25);
        fov = 64;
        smooth = 18;
        break;
      }
      case 'roof': {
        // на крыше кабины, чуть выше и позади, смотрит вперёд-вниз
        const cab = truck.cabGroup;
        const wp = new THREE.Vector3(0.0, truck.def.cab.roofY + 0.45, 0.55).applyMatrix4(truck.tractor.matrixWorld);
        targetPos.copy(wp);
        targetLook.set(tp.x + fx * 30, tp.y + 1.2, tp.z + fz * 30);
        fov = 66 + Math.abs(sim.speed) * 0.2;
        smooth = 22;
        break;
      }
      case 'flyby': {
        // неподвижная придорожная камера: стоит у дороги, грузовик проезжает мимо
        if (!this.flyby.set || this.flybyDist > 140) this.placeFlyby(truck);
        targetPos.copy(this.flyby.pos);
        targetLook.copy(center);
        fov = clamp(38 + this.flybyDist * 0.22, 34, 62);
        smooth = 14;
        break;
      }
      case 'orbit': {
        this.orbitAngle += dt * 0.28 * (game.settings.orbitDir || 1);
        const d = 13 + 3 * Math.sin(this.t * 0.13);
        const a = this.orbitAngle;
        targetPos.set(center.x + Math.sin(a) * d, center.y + 1.4 + Math.sin(this.t * 0.21) * 1.2, center.z + Math.cos(a) * d);
        targetLook.set(center.x - fx * 2.5, center.y, center.z - fz * 2.5);
        fov = 54;
        smooth = 4;
        break;
      }
      case 'free': {
        const f = this.free;
        targetPos.set(f.x, f.y, f.z);
        const cp = Math.cos(f.pitch);
        targetLook.set(f.x + Math.sin(f.yaw) * cp * 10, f.y + Math.sin(f.pitch) * 10, f.z + Math.cos(f.yaw) * cp * 10);
        fov = 58;
        smooth = 30;
        break;
      }
    }
    // камера не уходит под землю
    if (this.mode !== 'free' && this.mode !== 'roof') {
      const gy = game.terrain.groundHeight(targetPos.x, targetPos.z, {}, true);
      if (targetPos.y < gy + 0.35) targetPos.y = gy + 0.35;
    }
    if (this.mode === 'flyby') this.flybyDist = targetPos.distanceTo(center);
    if (this.first) { this.posCur.copy(targetPos); this.lookCur.copy(targetLook); this.first = false; }
    else {
      const k = 1 - Math.exp(-dt * smooth);
      this.posCur.lerp(targetPos, k);
      this.lookCur.lerp(targetLook, 1 - Math.exp(-dt * (smooth + 4)));
    }
    cam.position.copy(this.posCur);
    cam.up.set(0, 1, 0);
    cam.lookAt(this.lookCur);
    this.applyFov(cam, fov);
  }

  placeFlyby(truck) {
    const game = this.game;
    const r = truck.route;
    if (!r) { this.flyby.set = false; return; }
    const s0 = truck.routeS;
    const dir = truck.dir;
    const fwd = 45 + Math.min(60, Math.abs(truck.sim.speed) * 2.2);
    const s = r.loop ? (s0 + dir * fwd + r.length) % r.length : clamp(s0 + dir * fwd, 5, r.length - 5);
    const p = r.at(s);
    const hw = r.hw ? r.hw[p.i] : 4;
    const side = this.pinned ? this.pinned.side : 1;
    const d = side * (hw + 2.4);
    let x = p.x + p.rx * d, z = p.z + p.rz * d;
    if (this.pinned) { x = this.pinned.x; z = this.pinned.z; this.flyby.pos.set(x, this.pinned.y, z); this.flyby.set = true; return; }
    const y = game.terrain.groundHeight(x, z, {}, true);
    this.flyby.pos = new THREE.Vector3(x, y + 1.35, z);
    this.flyby.set = true;
    this.flybyDist = fwd;
  }

  applyFov(cam, fov) {
    if (Math.abs(cam.fov - fov) > 0.05 || cam.userData.force) {
      cam.fov = fov;
      cam.updateProjectionMatrix();
    }
  }
}

Object.assign(EH, { CameraRig, CAMERA_MODES });
})();

// ===== vegetation.js =====
(function(){
// Растительность и мелкие объекты обочин: хвойные и лиственные деревья, кусты, трава, камни, стога, птицы, самолёты, дым.
const THREE = EH.THREE;
const { GeoBuilder, roundedBox, box, cyl, plane, sphere } = EH;
const { patchWind, patchGround, G: GU } = EH;
const { clamp, lerp, smoothstep, fbm, vnoise, mulberry32, damp } = EH;
const { REG } = EH;
const { WORLD } = EH;
// ---------------------------------------------------------------------------- модели деревьев (процедурно)
function makePineVariant(seed, assets) {
  const rng = mulberry32(seed);
  const H = 9 + rng() * 7;
  const g = new GeoBuilder();
  const trunk = new THREE.CylinderGeometry(0.07, 0.2, H * 0.95, 6, 1);
  trunk.translate(0, H * 0.475, 0);
  g.add(trunk);
  const trunkGeo = g.build();
  const b = new GeoBuilder();
  // хвоя: «лапы» — полосы, направленные наружу и вниз, ярусами
  const tiers = 9 + Math.floor(rng() * 4);
  for (let t = 0; t < tiers; t++) {
    const f = t / (tiers - 1);
    const y = H * (0.16 + 0.82 * f);
    const len = (1 - f * 0.86) * (2.4 + rng() * 0.7) + 0.25;
    const nb = 6 + Math.floor(rng() * 3);
    for (let k = 0; k < nb; k++) {
      const a = (k / nb) * Math.PI * 2 + rng() * 0.8 + t * 0.7;
      const tilt = -(0.28 + 0.22 * (1 - f) + rng() * 0.2);
      const m = new THREE.Matrix4().makeRotationY(a).multiply(new THREE.Matrix4().makeTranslation(len * 0.5 + 0.05, 0, 0)).multiply(new THREE.Matrix4().makeRotationZ(tilt));
      // плоскость «лапы»: длинная по X, узкая по Z; две скрещённые
      b.addMatrix(new THREE.PlaneGeometry(len, len * 0.62, 1, 1).rotateX(-Math.PI / 2).translate(len * 0.5, 0, 0), m);
      b.addMatrix(new THREE.PlaneGeometry(len, len * 0.5, 1, 1).rotateX(-Math.PI / 2).rotateX(0.5).translate(len * 0.5, 0, 0), m);
    }
  }
  // верхушка
  b.add(new THREE.ConeGeometry(0.5, 1.8, 6).translate(0, H - 0.2, 0));
  return { trunk: trunkGeo, foliage: b.build(), height: H };
}

function makeDeciduousVariant(seed, assets) {
  const rng = mulberry32(seed);
  const H = 6 + rng() * 4;
  const g = new GeoBuilder();
  const trunk = new THREE.CylinderGeometry(0.1, 0.26, H * 0.55, 7, 1);
  trunk.translate(0, H * 0.275, 0);
  g.add(trunk);
  // ветви
  const nb = 4 + Math.floor(rng() * 3);
  const tops = [];
  for (let k = 0; k < nb; k++) {
    const a = (k / nb) * Math.PI * 2 + rng() * 0.6;
    const l = H * (0.28 + rng() * 0.2);
    const tilt = 0.6 + rng() * 0.4;
    const m = new THREE.Matrix4().makeTranslation(0, H * 0.5, 0).multiply(new THREE.Matrix4().makeRotationY(a)).multiply(new THREE.Matrix4().makeRotationZ(-tilt)).multiply(new THREE.Matrix4().makeTranslation(l / 2, 0, 0));
    g.addMatrix(new THREE.CylinderGeometry(0.05, 0.1, l, 5).rotateZ(-Math.PI / 2), m);
    const tip = new THREE.Vector3(l, 0, 0).applyMatrix4(new THREE.Matrix4().makeTranslation(0, H * 0.5, 0).multiply(new THREE.Matrix4().makeRotationY(a)).multiply(new THREE.Matrix4().makeRotationZ(-tilt)));
    tops.push(tip);
  }
  const trunkGeo = g.build();
  // крона: облако плоскостей-кластеров листьев
  const b = new GeoBuilder();
  const crownY = H * 0.75;
  const rad = H * 0.3;
  const n = 46;
  for (let i = 0; i < n; i++) {
    const u = rng() * Math.PI * 2, v = Math.acos(2 * rng() - 1), rr = rad * Math.cbrt(rng()) * (0.85 + 0.3 * rng());
    const px = Math.sin(v) * Math.cos(u) * rr, py = Math.cos(v) * rr * 0.8 + crownY, pz = Math.sin(v) * Math.sin(u) * rr;
    const s = 1.3 + rng() * 1.1;
    const tint = 0.82 + rng() * 0.36;
    const c = [tint * (0.95 + rng() * 0.1), tint, tint * 0.9];
    for (let k = 0; k < 2; k++) {
      const m = new THREE.Matrix4().makeTranslation(px, py, pz).multiply(new THREE.Matrix4().makeRotationY(rng() * Math.PI)).multiply(new THREE.Matrix4().makeRotationX((rng() - 0.5) * 1.4)).multiply(new THREE.Matrix4().makeScale(s, s, s));
      b.addMatrix(new THREE.PlaneGeometry(1, 1), m, c);
    }
  }
  return { trunk: trunkGeo, foliage: b.build(), height: H };
}

function makeBushVariant(seed) {
  const rng = mulberry32(seed);
  const b = new GeoBuilder();
  const n = 16;
  for (let i = 0; i < n; i++) {
    const a = rng() * Math.PI * 2, r = rng() * 0.8;
    const s = 0.6 + rng() * 0.6;
    const tint = 0.75 + rng() * 0.4;
    const m = new THREE.Matrix4().makeTranslation(Math.cos(a) * r, 0.4 + rng() * 0.5, Math.sin(a) * r).multiply(new THREE.Matrix4().makeRotationY(rng() * 3.14)).multiply(new THREE.Matrix4().makeRotationX((rng() - 0.5) * 1.2)).multiply(new THREE.Matrix4().makeScale(s, s, s));
    b.addMatrix(new THREE.PlaneGeometry(1, 1), m, [tint, tint, tint * 0.9]);
  }
  return b.build();
}

class Vegetation {
  constructor(game, map, terrain, assets) {
    this.game = game; this.map = map; this.terrain = terrain; this.assets = assets;
    this.group = new THREE.Group();
    game.scene.add(this.group);
    this.build();
  }

  build() {
    const A = this.assets, T = A.tex, M = A.m;
    this.mPine = patchWind(new THREE.MeshStandardMaterial({ map: T.pineBranch, alphaTest: 0.35, side: THREE.DoubleSide, roughness: 0.95, color: 0x9fb4a4 }), 0.16, 'pine');
    this.mLeaf = patchWind(new THREE.MeshStandardMaterial({ map: T.leaf, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.9, vertexColors: true }), 0.2, 'leaf');
    this.mBush = patchWind(new THREE.MeshStandardMaterial({ map: T.leaf, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.95, vertexColors: true, color: 0xa8b08a }), 0.12, 'bush');
    this.mBark = new THREE.MeshStandardMaterial({ map: T.bark, normalMap: T.barkN, roughness: 0.95 });
    this.mGrass = patchWind(new THREE.MeshStandardMaterial({ map: T.grassBlades, alphaTest: 0.35, side: THREE.DoubleSide, roughness: 1.0, vertexColors: true }), 0.09, 'grass');
    this.pines = [makePineVariant(11, A), makePineVariant(23, A), makePineVariant(37, A)];
    this.decs = [makeDeciduousVariant(5, A), makeDeciduousVariant(17, A), makeDeciduousVariant(29, A), makeDeciduousVariant(41, A)];
    this.bushGeo = [makeBushVariant(3), makeBushVariant(9)];
    // трава: два скрещённых квада
    const gb = new GeoBuilder();
    gb.addMatrix(new THREE.PlaneGeometry(1.0, 0.6).translate(0, 0.3, 0), new THREE.Matrix4());
    gb.addMatrix(new THREE.PlaneGeometry(1.0, 0.6).translate(0, 0.3, 0), new THREE.Matrix4().makeRotationY(Math.PI / 2));
    this.grassGeo = gb.build();
    this.rockGeo = new THREE.DodecahedronGeometry(0.6, 0);
    const rp = this.rockGeo.attributes.position;
    const rr = mulberry32(4);
    const cache = {};
    for (let i = 0; i < rp.count; i++) {
      const key = rp.getX(i).toFixed(3) + rp.getY(i).toFixed(3) + rp.getZ(i).toFixed(3);
      if (cache[key] == null) cache[key] = 0.75 + rr() * 0.5;
      rp.setXYZ(i, rp.getX(i) * cache[key], rp.getY(i) * cache[key] * 0.7, rp.getZ(i) * cache[key]);
    }
    this.rockGeo.computeVertexNormals();
    this.mRock = patchGround(new THREE.MeshStandardMaterial({ map: T.rock, normalMap: T.rockN, roughness: 0.95, color: 0xb8b2a8 }), { snow: 1.3, wet: 0.5, key: 'rk' });
    // --- пространственная индексация по чанкам мира: где растут деревья (полосы вдоль дорог, леса, кусты)
    this.cells = new Map();
    this.rng = mulberry32(777);
    this.generated = new Set();
    // активные инстансы по ячейкам 120 м
    this.active = new Map();
    this.CELL = 120;
    this.buildBirdsAndPlanes();
    this.buildSmoke();
    this.buildHay();
  }

  // детерминированные объекты для ячейки (120 м)
  generateCell(ci, cj) {
    const key = ci + ',' + cj;
    if (this.cells.has(key)) return this.cells.get(key);
    const C = this.CELL;
    const rng = mulberry32((ci * 73856093) ^ (cj * 19349663) ^ 0x9e37);
    const T = this.terrain;
    const ri = {};
    const out = { pine: [], dec: [], bush: [], grass: [], rock: [], hay: [] };
    const x0 = ci * C, z0 = cj * C;
    // ближайшая дорога
    T.roadInfo(x0 + C / 2, z0 + C / 2, ri);
    const roadDistC = ri.dist;
    // определяем регион и «лесистость»
    const cx = x0 + C / 2, cz = z0 + C / 2;
    let reg = T.regionAt(cx, cz);
    if (isVillageArea(cx, cz, this.map)) reg = REG.VILLAGE;
    const forest = fbm(cx / 260, cz / 260, 3, 31);
    const regRoad = ri.route ? ri.route.region[ri.i] : reg;
    const typeRoad = ri.route ? ri.route.type : null;
    // деревья: случайное распределение с кластеризацией, не ближе обочины
    const pineN = [], decN = [];
    const tryTree = (x, z, list, kind) => {
      T.roadInfo(x, z, ri);
      const r = ri.route;
      if (!r) return;
      const s = ri.s;
      const inTunnel = this.map.isInTunnel(r, s, 50);
      const hw = r.hw ? r.hw[ri.i] : 4;
      const regL = r.region[ri.i];
      const sh = r.type === 'village' ? 3.2 : r.type === 'port' ? 3.0 : 2.6;
      const dmin = hw + sh + 2.6;
      if (inTunnel && !this.map.isInTunnel(r, s, 0)) { /* у портала можно, но не ближе 14 м */ if (ri.dist < 14) return; }
      else if (ri.dist < dmin) return;
      if (this.map.isInTunnel(r, s, 0)) return; // над тоннелем деревья тоже можно
      if (this.map.routeById && this.isViaductNear(r, s)) return;
      const h = T.groundHeight(x, z, ri, true);
      if (h < 0.9) return; // в воде
      const yN = 1 - Math.hypot(T.groundHeight(x + 3, z, {}, false) - h, T.groundHeight(x, z + 3, {}, false) - h) / 3;
      const slope = 1 - Math.max(0, yN);
      if (slope > 0.6) return;
      // в деревне — не во дворах? (упрощённо: не ближе 12 м к дороге на главной улице) — уже учтено
      const scale = 0.72 + rng() * 0.6;
      const v = Math.floor(rng() * (kind === 'pine' ? 3 : 4));
      list.push({ x, y: h - 0.15, z, s: scale, v, r: rng() * 6.28, tint: 0.85 + rng() * 0.3, autumn: rng() });
    };
    // густота по региону
    let nPine = 0, nDec = 0, nBush = 0, nRock = 0;
    if (regL_isAlps(reg, ri)) { nPine = 16 + forest * 30; nDec = 1 + forest * 3; nRock = 2; }
    else if (reg === REG.FJORD) { nPine = 5 + forest * 14; nDec = 3 + forest * 8; nRock = 2; }
    else if (reg === REG.VILLAGE || regL_isVillage(reg, ri)) { nPine = 0.5; nDec = 5 + forest * 7; }
    else if (reg === REG.PORT) { nPine = 0.3; nDec = 1.2; }
    else { nPine = 2 + forest * 7; nDec = 4 + forest * 10; }
    // лесополоса вдоль автобана
    const near = smoothstep(260, 90, roadDistC);
    if (typeRoad === 'autobahn' && regRoad === REG.AUTOBAHN) { nPine += near * 4; nDec += near * 3; }
    if (typeRoad === 'mountain') { nPine += 4; nDec += 1.5; }
    if (typeRoad === 'coast') { nPine += 2; nDec += 2; }
    if (typeRoad === 'village') { nDec += 3; }
    // поля: нет деревьев на пашне (кроме лесополос)
    const fieldN = fbm(cx / 240, cz / 240, 2, 91);
    if ((reg === REG.VILLAGE || (reg === REG.AUTOBAHN && roadDistC > 40)) && fieldN > 0.54 && roadDistC > 45) { nPine *= 0.12; nDec *= 0.2; }
    // в порту и на складах почти нет деревьев
    if (reg === REG.PORT || (regRoad === REG.PORT && roadDistC < 260)) { nPine *= 0.3; nDec *= 0.3; }
    const R2 = (n) => Math.floor(n * (0.5 + rng()));
    for (let i = 0; i < R2(nPine); i++) tryTree(x0 + rng() * C, z0 + rng() * C, pineN, 'pine');
    for (let i = 0; i < R2(nDec); i++) tryTree(x0 + rng() * C, z0 + rng() * C, decN, 'dec');
    out.pine = pineN; out.dec = decN;
    // кусты вдоль обочин и по опушкам
    nBush = (reg === REG.PORT ? 0.4 : 3 + forest * 6) * (near * 0.8 + 0.4);
    for (let i = 0; i < R2(nBush); i++) {
      const x = x0 + rng() * C, z = z0 + rng() * C;
      T.roadInfo(x, z, ri);
      const r = ri.route;
      if (!r) continue;
      const hw = r.hw ? r.hw[ri.i] : 4;
      if (ri.dist < hw + 2.2 || ri.dist > 70) continue;
      if (this.map.isInTunnel(r, ri.s, 0)) continue;
      const h = T.groundHeight(x, z, ri, true);
      if (h < 0.7) continue;
      out.bush.push({ x, y: h - 0.05, z, s: 0.8 + rng() * 0.9, v: Math.floor(rng() * 2), r: rng() * 6.28 });
    }
    // камни на обочине
    nRock = 2 + (reg === REG.ALPS ? 4 : reg === REG.FJORD ? 2 : 0);
    for (let i = 0; i < R2(nRock); i++) {
      const x = x0 + rng() * C, z = z0 + rng() * C;
      T.roadInfo(x, z, ri);
      const r = ri.route;
      if (!r) continue;
      const hw = r.hw ? r.hw[ri.i] : 4;
      if (ri.dist < hw + 1.4 || ri.dist > 45) continue;
      if (this.map.isInTunnel(r, ri.s, 0)) continue;
      const h = T.groundHeight(x, z, ri, true);
      if (h < 0.3) continue;
      out.rock.push({ x, y: h - 0.1, z, s: 0.25 + rng() * 0.9, r: rng() * 6.28 });
    }
    // трава: плотно вдоль обочин и на лугах вблизи
    const gN = this.game.quality.grass;
    const gk = (near * 1.0 + 0.25) * (reg === REG.PORT ? 0.15 : 1) * (reg === REG.VILLAGE ? 0.5 : 1);
    for (let i = 0; i < R2(gN * gk); i++) {
      const x = x0 + rng() * C, z = z0 + rng() * C;
      T.roadInfo(x, z, ri);
      const r = ri.route;
      if (!r) continue;
      const hw = r.hw ? r.hw[ri.i] : 4;
      if (ri.dist < hw + 0.9 || ri.dist > 38) continue;
      if (this.map.isInTunnel(r, ri.s, 0)) continue;
      const h = T.groundHeight(x, z, ri, true);
      if (h < 0.4) continue;
      out.grass.push({ x, y: h - 0.03, z, s: 0.6 + rng() * 0.9, r: rng() * 6.28, tint: rng() });
    }
    // стога и тюки сена на полях
    if ((reg === REG.VILLAGE || reg === REG.AUTOBAHN) && roadDistC > 40 && fieldN > 0.55 && rng() < 0.5) {
      const x = x0 + rng() * C, z = z0 + rng() * C;
      T.roadInfo(x, z, ri);
      const h = T.groundHeight(x, z, ri, true);
      if (h > 1) out.hay.push({ x, y: h, z, r: rng() * 6.28, round: rng() < 0.6 });
    }
    this.cells.set(key, out);
    return out;
  }

  isViaductNear(r, s) { for (const v of r.viaducts) if (s > v.s0 - 8 && s < v.s1 + 8) return true; return false; }

  // -------------------------------------------------------------- загрузка ячеек вокруг камеры (бюджет времени на кадр)
  updateAround(camPos, budgetMs = 5) {
    const C = this.CELL;
    const R = this.game.quality.vegRadius;
    const ci0 = Math.floor((camPos.x - R) / C), ci1 = Math.floor((camPos.x + R) / C);
    const cj0 = Math.floor((camPos.z - R) / C), cj1 = Math.floor((camPos.z + R) / C);
    const t0 = performance.now();
    const ciC = Math.floor(camPos.x / C), cjC = Math.floor(camPos.z / C);
    const todo = [];
    for (let j = cj0; j <= cj1; j++) for (let i = ci0; i <= ci1; i++) {
      const d = Math.hypot((i + 0.5) * C - camPos.x, (j + 0.5) * C - camPos.z);
      if (d > R) continue;
      const k = i + ',' + j;
      const a = this.active.get(k);
      const near = d < R * 0.5;
      if (!a) todo.push([d, i, j, near]); else if (near && !a.grassBuilt) todo.push([d, i, j, near]);
    }
    todo.sort((a, b) => a[0] - b[0]);
    for (const [, i, j, near] of todo) {
      this.buildCellInstances(i, j, near);
      if (performance.now() - t0 > budgetMs) break;
    }
    // выгрузка далёких
    for (const [k, a] of this.active) {
      const d = Math.hypot((a.ci + 0.5) * C - camPos.x, (a.cj + 0.5) * C - camPos.z);
      if (d > R + C * 1.2) {
        this.group.remove(a.group);
        a.group.traverse((o) => { if (o.isInstancedMesh) o.dispose(); });
        this.active.delete(k);
        this.cells.delete(k);
      }
    }
  }

  buildCellInstances(ci, cj, withGrass) {
    const k = ci + ',' + cj;
    const data = this.generateCell(ci, cj);
    let a = this.active.get(k);
    if (a && a.grassBuilt) return;
    const grp = a ? a.group : new THREE.Group();
    const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), P = new THREE.Vector3();
    const yAxis = new THREE.Vector3(0, 1, 0);
    const put = (geo, mat, list, get, colorFn) => {
      if (!list.length) return null;
      const inst = new THREE.InstancedMesh(geo, mat, list.length);
      inst.castShadow = false; inst.receiveShadow = true;
      list.forEach((o, i) => {
        get(o, M, Q, S, P, yAxis);
        inst.setMatrixAt(i, M);
        if (colorFn) { const c = colorFn(o); inst.setColorAt(i, c); }
      });
      inst.computeBoundingSphere();
      grp.add(inst);
      return inst;
    };
    const T = this.assets.tex;
    if (!a) {
      const cols = this._c || (this._c = new THREE.Color());
      for (let v = 0; v < 3; v++) {
        const list = data.pine.filter((o) => o.v === v);
        if (!list.length) continue;
        const vdef = this.pines[v];
        const tint = (o) => cols.setRGB(o.tint * 0.95, o.tint, o.tint * 0.92).clone();
        put(vdef.trunk, this.mBark, list, (o, M, Q, S, P, ya) => { Q.setFromAxisAngle(ya, o.r); M.compose(P.set(o.x, o.y, o.z), Q, S.set(o.s, o.s, o.s)); });
        put(vdef.foliage, this.mPine, list, (o, M, Q, S, P, ya) => { Q.setFromAxisAngle(ya, o.r); M.compose(P.set(o.x, o.y, o.z), Q, S.set(o.s, o.s, o.s)); }, (o) => cols.setRGB(0.75 * o.tint, 0.86 * o.tint, 0.74 * o.tint).clone());
      }
      for (let v = 0; v < 4; v++) {
        const list = data.dec.filter((o) => o.v === v);
        if (!list.length) continue;
        const vdef = this.decs[v];
        // листва: летом зелёная, осенью — жёлто-красная (по «autumn»), в снегу — редкая
        put(vdef.trunk, this.mBark, list, (o, M, Q, S, P, ya) => { Q.setFromAxisAngle(ya, o.r); M.compose(P.set(o.x, o.y, o.z), Q, S.set(o.s, o.s, o.s)); });
        const leafCol = (o) => {
          const c = new THREE.Color();
          if (o.autumn < 0.14) c.setRGB(1.25, 0.95, 0.4); else if (o.autumn < 0.22) c.setRGB(1.2, 0.62, 0.3); else if (o.autumn < 0.27) c.setRGB(1.1, 0.8, 0.45); else c.setRGB(0.9 * o.tint, 1.05 * o.tint, 0.8 * o.tint);
          return c;
        };
        put(vdef.foliage, this.mLeaf, list, (o, M, Q, S, P, ya) => { Q.setFromAxisAngle(ya, o.r); M.compose(P.set(o.x, o.y, o.z), Q, S.set(o.s, o.s, o.s)); }, leafCol);
      }
      for (let v = 0; v < 2; v++) {
        const list = data.bush.filter((o) => o.v === v);
        put(this.bushGeo[v], this.mBush, list, (o, M, Q, S, P, ya) => { Q.setFromAxisAngle(ya, o.r); M.compose(P.set(o.x, o.y, o.z), Q, S.set(o.s, o.s, o.s)); }, () => cols.setRGB(0.95, 1.0, 0.8).clone());
      }
      put(this.rockGeo, this.mRock, data.rock, (o, M, Q, S, P, ya) => { Q.setFromAxisAngle(ya, o.r); M.compose(P.set(o.x, o.y, o.z), Q, S.set(o.s, o.s * 0.8, o.s)); });
      // стога/тюки
      if (data.hay.length) {
        if (!this.hayGeo) this.buildHayGeos();
        const round = data.hay.filter((o) => o.round), sq = data.hay.filter((o) => !o.round);
        put(this.hayGeoR, this.mHayMat, round, (o, M, Q, S, P, ya) => { Q.setFromAxisAngle(ya, o.r); M.compose(P.set(o.x, o.y + 0.65, o.z), Q, S.set(1, 1, 1)); });
        put(this.hayGeoS, this.mHayMat, sq, (o, M, Q, S, P, ya) => { Q.setFromAxisAngle(ya, o.r); M.compose(P.set(o.x, o.y + 0.5, o.z), Q, S.set(1, 1, 1)); });
      }
      this.group.add(grp);
      a = { ci, cj, group: grp, grassBuilt: false };
      this.active.set(k, a);
    }
    if (withGrass && !a.grassBuilt) {
      a.grassBuilt = true;
      const cols = this._c || (this._c = new THREE.Color());
      // трава с оттенками: зелёная и сухая
      put(this.grassGeo, this.mGrass, data.grass, (o, M, Q, S, P, ya) => { Q.setFromAxisAngle(ya, o.r); M.compose(P.set(o.x, o.y, o.z), Q, S.set(o.s * 1.4, o.s, o.s * 1.4)); }, (o) => (o.tint < 0.3 ? cols.setRGB(1.25, 1.1, 0.7) : cols.setRGB(0.95, 1.08, 0.8)).clone());
    }
  }

  buildHayGeos() {
    const A = this.assets;
    this.hayGeoR = new THREE.CylinderGeometry(0.7, 0.7, 1.2, 14).rotateZ(Math.PI / 2);
    this.hayGeoS = roundedBox(1.6, 1.0, 1.1, 0.12);
    const m = new THREE.MeshStandardMaterial({ map: A.tex.grass, color: 0xd2b062, roughness: 1.0 });
    this.mHayMat = patchGround(m, { snow: 1.0, wet: 0.4, key: 'hay' });
  }
  buildHay() {}

  // -------------------------------------------------------------- птицы и самолёты
  buildBirdsAndPlanes() {
    const g = new THREE.Group();
    this.birds = [];
    const mat = new THREE.MeshBasicMaterial({ color: 0x1a1c20, side: THREE.DoubleSide });
    const wingGeo = new THREE.BufferGeometry();
    wingGeo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0.15, 0, 0, -0.15, 0.9, 0, 0.05], 3));
    wingGeo.computeVertexNormals();
    const bodyGeo = new THREE.BufferGeometry();
    bodyGeo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0.3, -0.1, 0, -0.3, 0.1, 0, -0.3], 3));
    bodyGeo.computeVertexNormals();
    const rng = mulberry32(55);
    for (let f = 0; f < 7; f++) {
      const flock = new THREE.Group();
      const n = 5 + Math.floor(rng() * 6);
      const bs = [];
      for (let i = 0; i < n; i++) {
        const b = new THREE.Group();
        const l = new THREE.Mesh(wingGeo, mat); const r = new THREE.Mesh(wingGeo, mat); r.scale.x = -1;
        b.add(l, r, new THREE.Mesh(bodyGeo, mat));
        b.userData = { l, r, off: new THREE.Vector3((rng() - 0.5) * 14, (rng() - 0.5) * 4, (rng() - 0.5) * 14), ph: rng() * 6.28 };
        flock.add(b); bs.push(b);
      }
      this.birds.push({ flock, bs, cx: 0, cz: 0, alt: 35 + rng() * 60, rad: 40 + rng() * 120, sp: 0.15 + rng() * 0.2, ph: rng() * 6.28 });
      g.add(flock);
    }
    this.group.add(g);
    // самолёты с инверсионными следами
    this.planes = [];
    const white = new THREE.MeshStandardMaterial({ color: 0xf0f2f4, roughness: 0.4, metalness: 0.3 });
    const planeGeo = new GeoBuilder();
    planeGeo.add(cyl(0.25, 0.25, 5, 8).rotateX(Math.PI / 2));
    planeGeo.add(box(7, 0.08, 1.1));
    planeGeo.add(box(2.4, 0.08, 0.7), 0, 0.4, -2.4);
    planeGeo.add(box(0.08, 1.0, 1.0), 0, 0.6, -2.4);
    const pg = planeGeo.build();
    for (let i = 0; i < 2; i++) {
      const p = new THREE.Group();
      const body = new THREE.Mesh(pg, white);
      body.scale.setScalar(2.2);
      p.add(body);
      // инверсионный след — длинная мягкая полоса
      const trail = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 520).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.4, depthWrite: false, fog: false }));
      trail.position.set(0, 0, -265);
      p.add(trail);
      this.planes.push({ g: p, trail, alt: 1500 + i * 300, ang: i * 2.4, sp: 0.012 + i * 0.003, dist: 2600 + i * 700 });
      this.group.add(p);
    }
  }

  buildSmoke() {
    this.smokes = [];
    const tex = this.assets.tex.smoke;
    const rng = mulberry32(91);
    this.smokeMat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, color: 0xd8d8dc, opacity: 0.35 });
    this.rngS = rng;
  }

  // дым из труб домов: вызывается застройщиком деревни (список труб)
  addChimney(x, y, z) {
    const puffs = [];
    for (let i = 0; i < 4; i++) {
      const s = new THREE.Sprite(this.smokeMat);
      this.group.add(s);
      puffs.push({ s, t: i * 0.7 });
    }
    this.smokes.push({ x, y, z, puffs });
  }

  update(dt, ctx) {
    const t = ctx.time;
    const wind = ctx.wind || 0.3;
    // птицы кружат над местностью вблизи камеры
    const cam = ctx.camera.position;
    for (const b of this.birds) {
      if (!b.init || Math.hypot(b.cx - cam.x, b.cz - cam.z) > 600) {
        b.init = true;
        b.cx = cam.x + (Math.random() - 0.5) * 300; b.cz = cam.z + (Math.random() - 0.5) * 300;
        b.cy = ctx.groundY(b.cx, b.cz) + b.alt;
      }
      b.ph += dt * b.sp;
      const x = b.cx + Math.cos(b.ph) * b.rad, z = b.cz + Math.sin(b.ph) * b.rad;
      b.flock.position.set(x, b.cy + Math.sin(b.ph * 2.3) * 3, z);
      b.flock.rotation.y = -b.ph;
      const night = ctx.night || 0;
      b.flock.visible = night < 0.5;
      for (const bb of b.bs) {
        bb.position.copy(bb.userData.off);
        const flap = Math.sin(t * 9 + bb.userData.ph);
        bb.userData.l.rotation.z = flap * 0.6; bb.userData.r.rotation.z = -flap * 0.6;
      }
    }
    for (const p of this.planes) {
      p.ang += dt * p.sp;
      p.g.position.set(cam.x + Math.cos(p.ang) * p.dist, p.alt, cam.z + Math.sin(p.ang) * p.dist);
      p.g.rotation.y = -p.ang;
      p.trail.material.opacity = (ctx.night || 0) > 0.5 ? 0 : 0.35;
      p.g.visible = (ctx.night || 0) < 0.5;
    }
    // дым
    for (const sm of this.smokes) {
      const near = Math.hypot(sm.x - cam.x, sm.z - cam.z) < 500;
      for (const p of sm.puffs) {
        p.s.visible = near;
        if (!near) continue;
        p.t += dt;
        const life = 3.2;
        const k = (p.t % life) / life;
        p.s.position.set(sm.x + k * (3 + wind * 8) + Math.sin(t * 2 + p.t) * 0.3, sm.y + k * 5.5, sm.z + k * 1.5);
        const s = 0.6 + k * 2.4;
        p.s.scale.set(s, s, 1);
        p.s.material = this.smokeMat;
      }
    }
    this.smokeMat.opacity = 0.25 + 0.1 * (ctx.night || 0);
    this.mGrass.color.setRGB(1, 1, 1);
  }
}

function regL_isAlps(reg, ri) {
  if (ri.route && ri.dist < 500 && ri.route.type === 'mountain') return true;
  return reg === REG.ALPS;
}
function regL_isVillage(reg, ri) {
  if (ri.route && ri.dist < 300 && ri.route.type === 'village') return true;
  return false;
}
function isVillageArea(x, z, map) {
  const r = map.village;
  if (!r) return false;
  const n = r.nearest(x, z);
  return n.dist < 150 && n.s > 200 && n.s < r.length - 200;
}

Object.assign(EH, { isVillageArea, Vegetation });
})();

// ===== world.js =====
(function(){
// Застройка и объекты регионов: деревня, грузовой порт, придорожная инфраструктура автобана, Альпы и фьорд.
const THREE = EH.THREE;
const { GeoBuilder, roundedBox, box, cyl, plane, sphere } = EH;
const { patchGround, G: GU } = EH;
const { clamp, lerp, smoothstep, fbm, mulberry32, damp } = EH;
const { REG, fjordShoreZ, portShoreX } = EH;
const { laneCenterOffset } = EH;
const LANE_W = 3.7, MEDIAN = 1.2;
const std = (o) => new THREE.MeshStandardMaterial(o);

// ------------------------------------------------------------------------- инстансеры по ячейкам
class CellInstancer {
  constructor(group) { this.group = group; this.cells = new Map(); this.C = 150; }
  add(x, z, geo, mat, matrix, opts = {}) {
    const k = Math.floor(x / this.C) + ',' + Math.floor(z / this.C);
    let c = this.cells.get(k);
    if (!c) { c = { map: new Map(), x: 0, z: 0, n: 0 }; this.cells.set(k, c); }
    const key = geo.uuid + '|' + mat.uuid;
    let e = c.map.get(key);
    if (!e) { e = { geo, mat, list: [], cast: opts.cast !== false, receive: opts.receive !== false }; c.map.set(key, e); }
    e.list.push(matrix);
    c.x += x; c.z += z; c.n++;
    return e;
  }
  build() {
    const grp = this.group;
    let count = 0;
    for (const c of this.cells.values()) {
      for (const e of c.map.values()) {
        const inst = new THREE.InstancedMesh(e.geo, e.mat, e.list.length);
        e.list.forEach((m, i) => inst.setMatrixAt(i, m));
        inst.instanceMatrix.needsUpdate = true;
        inst.castShadow = e.cast; inst.receiveShadow = e.receive;
        inst.computeBoundingSphere();
        grp.add(inst);
        count += e.list.length;
      }
      c.map.clear();
    }
    return count;
  }
}

// ------------------------------------------------------------------------- строитель
class WorldBuilder {
  constructor(game, map, terrain, assets) {
    this.game = game; this.map = map; this.terrain = terrain; this.assets = assets;
    this.group = new THREE.Group();
    game.scene.add(this.group);
    this.inst = new CellInstancer(this.group);
    this.dynamic = []; // обновляемые объекты (ветряки, краны, поезда, корабли, люди)
    this.rng = mulberry32(2026);
    this.M = assets.m;
    this.dummy = new THREE.Object3D();
    this._ri = {};
    this.anims = [];
  }

  mat4(x, y, z, ry = 0, sx = 1, sy = 1, sz = 1, rx = 0, rz = 0) {
    const d = this.dummy;
    d.position.set(x, y, z); d.rotation.set(rx, ry, rz, 'YXZ'); d.scale.set(sx, sy, sz); d.updateMatrix();
    return d.matrix.clone();
  }
  gy(x, z) { return this.terrain.groundHeight(x, z, this._ri, true); }

  build() {
    this.prepareMaterials();
    this.buildVillage();
    this.buildHamlet();
    this.buildPort();
    this.buildWindFarms();
    this.buildAutobahnFurniture();
    this.buildAlps();
    this.buildFjord();
    this.buildRiverside();
    this.buildPeople();
    const n = this.inst.build();
    this.instancedCount = n;
  }

  prepareMaterials() {
    const A = this.assets, M = this.M;
    const T = A.tex;
    this.mBrickRed = patchGround(std({ map: T.brick, normalMap: T.brickN, roughness: 0.93, color: 0xe8b8a0 }), { snow: 1.0, wet: 0.5, key: 'br' });
    this.mBrickDark = patchGround(std({ map: T.brick, normalMap: T.brickN, roughness: 0.93, color: 0xa8908a }), { snow: 1.0, wet: 0.5, key: 'bd' });
    this.mPlasterCols = [0xf0e6cf, 0xe8d9bd, 0xd9cdb8, 0xcfc2ae, 0xe9dfd2, 0xc9b8a0].map((c, i) => patchGround(std({ map: T.plaster, normalMap: T.plasterN, roughness: 0.95, color: c }), { snow: 1.0, wet: 0.5, key: 'pl' + i }));
    this.mRoofRed = patchGround(std({ map: T.roof, normalMap: T.roofN, roughness: 0.88, color: 0xffffff }), { snow: 1.1, wet: 0.6, key: 'rr' });
    this.mRoofBrown = patchGround(std({ map: T.roof, normalMap: T.roofN, roughness: 0.88, color: 0xa88c7c }), { snow: 1.1, wet: 0.6, key: 'rb' });
    this.mRoofGrey = patchGround(std({ map: T.roof, normalMap: T.roofN, roughness: 0.88, color: 0x80858c }), { snow: 1.1, wet: 0.6, key: 'rg' });
    this.mFacade = [T.facade0, T.facade1, T.facade2].map((t, i) => patchGround(std({ map: t, roughness: 0.92 }), { snow: 0.9, wet: 0.5, key: 'fc' + i }));
    this.mWindow = M.window;
    this.mWood = patchGround(std({ map: T.wood, normalMap: T.woodN, roughness: 0.9, color: 0xb0a090 }), { snow: 0.8, wet: 0.7, key: 'wd' });
    this.mWoodDark = patchGround(std({ map: T.wood, normalMap: T.woodN, roughness: 0.9, color: 0x6a5a4c }), { snow: 0.8, wet: 0.7, key: 'wdd' });
    this.mCorr = [0xdfe3e6, 0xc8ccd0, 0x9aa0a6, 0xd8d4c8, 0xb8c0c8].map((c, i) => std({ map: T.metalCorr, normalMap: T.metalCorrN, roughness: 0.6, metalness: 0.3, color: c }));
    this.mContainer = M.containerMats;
    this.mConcrete = patchGround(std({ map: T.concrete, normalMap: T.concreteN, roughness: 0.95, color: 0xd8d4cc }), { snow: 1.0, wet: 0.9, key: 'cc' });
    this.mYard = patchGround(std({ map: T.dirt, normalMap: T.dirtN, roughness: 0.95, color: 0xb8b4ac }), { snow: 1.0, wet: 1.0, key: 'yd' });
    this.mQuay = patchGround(std({ map: T.concrete, normalMap: T.concreteN, roughness: 0.9, color: 0xa8a8a4 }), { snow: 1.0, wet: 1.0, key: 'qy' });
    this.mShipHull = M.shipHull; this.mShipRed = M.shipRed; this.mShipWhite = M.shipWhite;
    this.mCrane = M.crane; this.mCraneY = M.craneYellow;
    this.mTank = std({ color: 0xe4e6e8, roughness: 0.45, metalness: 0.5 });
    this.mTankBand = std({ color: 0xb8bcc0, roughness: 0.5, metalness: 0.6 });
    this.mChurchRoof = std({ map: T.roof, normalMap: T.roofN, color: 0x4a6a58, roughness: 0.7 });
    this.mPaved = patchGround(std({ map: T.cobble, normalMap: T.cobbleN, roughness: 0.9, color: 0xd8d4cc }), { snow: 1.0, wet: 1.0, key: 'pv' });
    this.mPlateMats = { aut: M.signs.signAutobahn, plate: M.signs.signA7, s80: M.signs.sign80 };
    this.mTank2 = std({ color: 0xdfe2e5, roughness: 0.4, metalness: 0.55 });
  }

  // ------------------------------------------------------------------------- общие детали
  houseParts(w, d, h, wall, roofMat, opts = {}) {
    // возвращает список [geo, mat, matrix] — дом: стены, двускатная крыша, фронтоны, труба
    const parts = [];
    const T = this.assets.tex;
    const walls = new THREE.BoxGeometry(w, h, d);
    // UV в метрах
    const uv = walls.attributes.uv;
    const nor = walls.attributes.normal;
    for (let i = 0; i < uv.count; i++) {
      const nx = Math.abs(nor.getX(i)), ny = Math.abs(nor.getY(i));
      const px = walls.attributes.position.getX(i), py = walls.attributes.position.getY(i), pz = walls.attributes.position.getZ(i);
      if (ny > 0.5) uv.setXY(i, px * 0.5, pz * 0.5); else if (nx > 0.5) uv.setXY(i, pz * 0.5, py * 0.5); else uv.setXY(i, px * 0.5, py * 0.5);
    }
    parts.push([walls, wall, this.mat4(0, h / 2, 0)]);
    // крыша: двускатная, конёк вдоль X (фасад с длинной стороны)
    const pitch = opts.pitch || 0.62;
    const rh = Math.tan(pitch) * (d / 2 + 0.45);
    const half = d / 2 + 0.45;
    const slopeLen = Math.hypot(half, rh);
    const roofG = new GeoBuilder();
    for (const s of [-1, 1]) {
      const pg = new THREE.BoxGeometry(w + 0.5, 0.14, slopeLen);
      const u = pg.attributes.uv;
      for (let i = 0; i < u.count; i++) u.setXY(i, u.getX(i) * (w + 0.5) * 0.4, u.getY(i) * slopeLen * 0.4);
      roofG.addMatrix(pg, new THREE.Matrix4().makeTranslation(0, h + rh / 2 + 0.05, s * half / 2).multiply(new THREE.Matrix4().makeRotationX(s * pitch)));
    }
    parts.push([roofG.build(), roofMat, this.mat4(0, 0, 0)]);
    // фронтоны (треугольники) на торцах
    const fg = new GeoBuilder();
    const tri = (ww, hh) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, -d / 2, 0, 0, d / 2, 0, hh, 0], 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, d * 0.5, 0, d * 0.25, hh * 0.5], 2));
      g.setIndex([0, 1, 2, 0, 2, 1]); g.computeVertexNormals();
      return g;
    };
    for (const s of [-1, 1]) {
      const tg = new THREE.BufferGeometry();
      const hh = Math.tan(pitch) * d / 2;
      tg.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, -d / 2, 0, 0, d / 2, 0, hh, 0, 0, 0, -d / 2, 0, 0, d / 2, 0, hh, 0], 3));
      tg.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, d * 0.5, 0, d * 0.25, hh * 0.5, 0, 0, d * 0.5, 0, d * 0.25, hh * 0.5], 2));
      tg.setIndex([0, 1, 2, 3, 5, 4]);
      tg.computeVertexNormals();
      fg.addMatrix(tg, new THREE.Matrix4().makeTranslation(s * w / 2, h, 0));
    }
    parts.push([fg.build(), wall, this.mat4(0, 0, 0)]);
    // труба
    if (opts.chimney !== false) {
      const cx = (this.rng() - 0.5) * w * 0.4, cz = (this.rng() - 0.5) * d * 0.3;
      const ch = new THREE.BoxGeometry(0.55, rh + 1.1, 0.55);
      const cv = ch.attributes.uv;
      for (let i = 0; i < cv.count; i++) cv.setXY(i, cv.getX(i) * 0.5, cv.getY(i) * 0.5);
      parts.push([ch, this.mBrickDark, this.mat4(cx, h + rh * 0.5 + 0.2, cz)]);
      opts.chimneyPos = [cx, h + rh + 0.75, cz];
    }
    return parts;
  }

  windowMatrix(x, y, z, ry) { return this.mat4(x, y, z, ry); }

  addHouse(x, y, z, ry, opts = {}) {
    const rng = this.rng;
    const wallKind = opts.wall != null ? opts.wall : Math.floor(rng() * 5);
    const wall = wallKind === 0 ? this.mBrickRed : wallKind === 1 ? this.mBrickDark : this.mPlasterCols[(wallKind - 2 + this.mPlasterCols.length * 2) % this.mPlasterCols.length];
    const roofM = opts.roof != null ? [this.mRoofRed, this.mRoofBrown, this.mRoofGrey][opts.roof] : [this.mRoofRed, this.mRoofRed, this.mRoofBrown, this.mRoofGrey][Math.floor(rng() * 4)];
    const w = opts.w || (8 + rng() * 4), d = opts.d || (6.5 + rng() * 2), h = opts.h || (5.2 + rng() * 1.6);
    const parts = this.houseParts(w, d, h, wall, roofM, opts);
    const rot = new THREE.Matrix4().makeRotationY(ry);
    const tr = new THREE.Matrix4().makeTranslation(x, y, z);
    const base = tr.multiply(rot);
    for (const [geo, mat, m] of parts) {
      this.inst.add(x, z, geo, mat, base.clone().multiply(m));
    }
    // окна на длинных сторонах (фасад +Z и -Z в системе дома)
    const floors = Math.max(1, Math.round(h / 2.7));
    const nWin = Math.max(2, Math.floor(w / 2.6));
    const winGeo = this.winGeo || (this.winGeo = new THREE.PlaneGeometry(1.0, 1.35));
    const sel = Math.floor(rng() * 8);
    const uvA = winGeo.attributes.uv;
    for (let i = 0; i < uvA.count; i++) {
      const u = uvA.getX(i), v = uvA.getY(i);
      uvA.setXY(i, (sel % 4 + 0.02 + u * 0.96) / 4, 1 - (Math.floor(sel / 4) + 0.02 + (1 - v) * 0.96) / 2);
    }
    const wgeo = winGeo.clone();
    wgeo.attributes.uv.array.set(uvA.array);
    const frameGeo = this.winFrameGeo || (this.winFrameGeo = new THREE.BoxGeometry(1.2, 1.5, 0.1));
    for (const side of [-1, 1]) {
      for (let f = 0; f < floors; f++) for (let k = 0; k < nWin; k++) {
        if (f === 0 && k === Math.floor(nWin / 2) && side === 1 && opts.door !== false) continue; // место двери
        const wx = (k + 0.5) * w / nWin - w / 2;
        const wy = 1.15 + f * (h / floors) + (h / floors - 1.5) * 0.35;
        const m = base.clone().multiply(this.mat4(wx, wy, side * (d / 2 + 0.02), side > 0 ? 0 : Math.PI));
        this.inst.add(x, z, wgeo, this.mWindow, m, { cast: false });
        const mf = base.clone().multiply(this.mat4(wx, wy, side * (d / 2 + 0.0), 0));
        this.inst.add(x, z, frameGeo, this.mWindowFrame || (this.mWindowFrame = std({ color: 0xe8e4da, roughness: 0.7 })), mf);
      }
    }
    // дверь на фасаде
    if (opts.door !== false) {
      const dx = (Math.floor(nWin / 2) + 0.5) * w / nWin - w / 2;
      const dg = this.doorGeo || (this.doorGeo = new THREE.BoxGeometry(1.05, 2.15, 0.12));
      const doorM = this.doorMats || (this.doorMats = [0x6a4630, 0x2f4a6a, 0x2f5a3c, 0x7a2a24, 0xe8e4da].map((c) => std({ color: c, roughness: 0.55 })));
      const dm = doorM[Math.floor(rng() * doorM.length)];
      this.inst.add(x, z, dg, dm, base.clone().multiply(this.mat4(dx, 1.08, d / 2 + 0.04)));
      // ступенька и крыльцо
      this.inst.add(x, z, this.stepGeo || (this.stepGeo = new THREE.BoxGeometry(1.6, 0.18, 0.9)), this.mConcrete, base.clone().multiply(this.mat4(dx, 0.09, d / 2 + 0.5)));
    }
    // наличники/ставни, цветочные ящики на некоторых окнах
    if (rng() < 0.45) {
      const bx = (Math.floor(rng() * nWin) + 0.5) * w / nWin - w / 2;
      const by = 1.15 + (floors - 1) * (h / floors) + (h / floors - 1.5) * 0.35 - 0.78;
      const boxG = this.flowerBoxGeo || (this.flowerBoxGeo = new THREE.BoxGeometry(1.1, 0.22, 0.26));
      this.inst.add(x, z, boxG, this.mWood, base.clone().multiply(this.mat4(bx, by, d / 2 + 0.17)));
      const fl = this.flowerGeo || (this.flowerGeo = new THREE.BoxGeometry(1.0, 0.22, 0.22));
      const fm = this.flowerMats || (this.flowerMats = [0xd8304a, 0xe8c030, 0xe8e8f0, 0xe070a0].map((c) => std({ color: c, roughness: 0.8 })));
      this.inst.add(x, z, fl, fm[Math.floor(rng() * 4)], base.clone().multiply(this.mat4(bx, by + 0.22, d / 2 + 0.18)));
    }
    // антенна на крыше
    if (rng() < 0.6) {
      const ag = this.antennaGeo || (this.antennaGeo = new THREE.BoxGeometry(0.05, 1.8, 0.05));
      this.inst.add(x, z, ag, this.M.steel, base.clone().multiply(this.mat4(w * 0.3, h + 2.4, 0)));
      const ar = this.antennaRGeo || (this.antennaRGeo = new THREE.BoxGeometry(0.9, 0.04, 0.04));
      this.inst.add(x, z, ar, this.M.steel, base.clone().multiply(this.mat4(w * 0.3, h + 3.1, 0)));
    }
    // крыльцо/навес у двери на части домов
    if (rng() < 0.5) {
      const dx = (Math.floor(nWin / 2) + 0.5) * w / nWin - w / 2;
      const cg = this.canopyGeo || (this.canopyGeo = new THREE.BoxGeometry(1.7, 0.08, 0.9));
      this.inst.add(x, z, cg, roofM, base.clone().multiply(this.mat4(dx, 2.45, d / 2 + 0.4, 0, 1, 1, 1, 0.22)));
    }
    // дым из трубы (в деревне)
    if (opts.smoke && opts.chimneyPos && this.game.vegetation) {
      const p = new THREE.Vector3(opts.chimneyPos[0], opts.chimneyPos[1], opts.chimneyPos[2]).applyMatrix4(base);
      this.game.vegetation.addChimney(p.x, p.y, p.z);
    }
    return { w, d, h, base };
  }

  // забор из штакетника/штакетника-досок вдоль отрезка
  addFence(x0, z0, x1, z1, y, kind = 0) {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const n = Math.max(1, Math.round(len / 2.0));
    const yaw = Math.atan2(x1 - x0, z1 - z0);
    if (!this.fenceGeos) {
      const pales = new GeoBuilder();
      for (let k = 0; k < 8; k++) pales.add(box(0.14, 1.05, 0.035), -0.875 + k * 0.25, 0.62, 0);
      pales.add(box(2.0, 0.07, 0.05), 0, 0.3, 0.03); pales.add(box(2.0, 0.07, 0.05), 0, 0.9, 0.03);
      pales.add(box(0.1, 1.15, 0.1), -1.0, 0.57, 0);
      this.fenceGeos = [pales.build()];
      const rail = new GeoBuilder();
      rail.add(box(2.0, 0.12, 0.05), 0, 0.55, 0); rail.add(box(2.0, 0.12, 0.05), 0, 0.95, 0); rail.add(box(0.12, 1.15, 0.12), -1.0, 0.57, 0);
      this.fenceGeos.push(rail.build());
      const hedge = new GeoBuilder(); hedge.add(roundedBox(2.05, 1.1, 0.7, 0.25), 0, 0.55, 0);
      this.fenceGeos.push(hedge.build());
    }
    const mats = [this.mWood, this.mWoodDark, this.hedgeMat || (this.hedgeMat = std({ map: this.assets.tex.leaf, color: 0x6a8a50, roughness: 1.0 }))];
    const geo = this.fenceGeos[kind], mat = mats[kind];
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n;
      const x = lerp(x0, x1, t), z = lerp(z0, z1, t);
      this.inst.add(x, z, geo, mat, this.mat4(x, this.gy(x, z) + y, z, yaw + Math.PI / 2, 1, 1, len / n / 2));
    }
  }

  addMailbox(x, y, z, yaw, color) {
    if (!this.mailGeo) {
      this.mailGeo = roundedBox(0.26, 0.24, 0.48, 0.04);
      this.mailPoleGeo = new THREE.BoxGeometry(0.09, 1.05, 0.09);
      this.mailMats = [0x1f4a8a, 0xb0201c, 0xe0b020, 0x2a6a3a, 0xe8e8e4, 0x2a2c30].map((c) => std({ color: c, roughness: 0.45, metalness: 0.3 }));
    }
    this.inst.add(x, z, this.mailPoleGeo, this.mWoodDark, this.mat4(x, y + 0.52, z, yaw));
    this.inst.add(x, z, this.mailGeo, this.mailMats[color % this.mailMats.length], this.mat4(x, y + 1.16, z, yaw));
  }

  // ------------------------------------------------------------------------- деревня
  buildVillage() {
    const map = this.map;
    const T = this.terrain;
    const r = map.village;
    const rng = mulberry32(101);
    const p = {};
    this.peopleSpots = this.peopleSpots || [];
    this.churchSites = [];
    // осевая деревни: улица с домами по обеим сторонам
    const s0 = 420, s1 = r.length - 300;
    const plots = [];
    for (let side of [-1, 1]) {
      let s = s0 + rng() * 12;
      while (s < s1) {
        const bw = 9 + rng() * 5;
        s += bw / 2;
        r.at(s, p);
        const hw = r.hw[p.i];
        const setback = 5.2 + rng() * 3.4;
        const cx = p.x + p.rx * side * (hw + 2.2 + setback + 3.5);
        const cz = p.z + p.rz * side * (hw + 2.2 + setback + 3.5);
        // дом фасадом к улице: локальный +Z дома смотрит на дорогу
        const yaw = Math.atan2(p.x - cx, p.z - cz);
        plots.push({ s, side, cx, cz, yaw, bw, p: { ...p } });
        s += bw / 2 + 1.4 + rng() * 3.2;
      }
    }
    // церковь: на просторном месте
    let churchPlot = null;
    for (const pl of plots) {
      if (pl.s > r.length * 0.45 && pl.s < r.length * 0.6 && pl.side === 1) { churchPlot = pl; break; }
    }
    for (const pl of plots) {
      const { cx, cz, yaw, side } = pl;
      const y = this.gy(cx, cz);
      if (y < 1) continue;
      if (pl === churchPlot) { this.buildChurch(cx + pl.p.rx * side * 10, cz + pl.p.rz * side * 10, yaw + Math.PI); continue; }
      const isFarm = rng() < 0.22;
      // двор: мощёная площадка у дома
      const yardG = this.yardGeo || (this.yardGeo = new THREE.BoxGeometry(1, 0.12, 1));
      this.inst.add(cx, cz, yardG, this.mPaved, this.mat4(cx, y - 0.02, cz, yaw, pl.bw + 3.5, 1, 10.5));
      if (!isFarm) {
        const tall = rng() < 0.22;
        const h = tall ? 6.8 + rng() * 1.6 : 4.9 + rng() * 1.4;
        const w = Math.min(pl.bw - 1.0, 8.2 + rng() * 1.4), d = 6.2 + rng() * 1.4;
        const hk = { smoke: rng() < 0.55, wall: rng() < 0.45 ? (rng() < 0.5 ? 0 : 1) : 2 + Math.floor(rng() * 6), h, w, d };
        this.addHouse(cx, y, cz, yaw, hk);
        // сарай/гараж за домом
        if (rng() < 0.6) {
          const back = 9 + rng() * 2;
          const sx = cx - Math.sin(yaw) * back + Math.cos(yaw) * (rng() - 0.5) * 3, sz = cz - Math.cos(yaw) * back - Math.sin(yaw) * (rng() - 0.5) * 3;
          const sy = this.gy(sx, sz);
          const gw = 3.6 + rng() * 1.6, gd = 4.4 + rng() * 1.2, gh = 2.4 + rng() * 0.5;
          this.inst.add(sx, sz, this.boxUVCached(gw, gh, gd, 0.5), rng() < 0.5 ? this.mBrickDark : this.mWood, this.mat4(sx, sy + gh / 2, sz, yaw + (rng() - 0.5) * 0.2));
          this.inst.add(sx, sz, this.flatRoofGeo(gw + 0.5, gd + 0.5), this.mRoofGrey, this.mat4(sx, sy + gh + 0.12, sz, yaw + (rng() - 0.5) * 0.2, 1, 1, 1, 0.12));
        }
        // палисадник: забор вдоль улицы с калиткой, почтовый ящик
        const hw = pl.p.rx !== undefined ? 0 : 0;
        const dirToRoad = new THREE.Vector2(Math.sin(yaw), Math.cos(yaw)); // к дороге
        const alongRoad = new THREE.Vector2(-dirToRoad.y, dirToRoad.x);
        const front = 3.5 + 4.4 + 2.2 + (pl.bw > 11 ? 1 : 0);
        const fx = cx + dirToRoad.x * (d / 2 + 3.4), fz = cz + dirToRoad.y * (d / 2 + 3.4);
        const yy = this.gy(fx, fz);
        if (rng() < 0.8) {
          const half = pl.bw / 2 + 0.6;
          const gate = 1.1;
          const kind = Math.floor(rng() * 3);
          const ax = alongRoad.x, az = alongRoad.y;
          this.addFence(fx - ax * half, fz - az * half, fx - ax * gate, fz - az * gate, 0, kind);
          this.addFence(fx + ax * gate, fz + az * gate, fx + ax * half, fz + az * half, 0, kind);
          this.addFence(fx - ax * half, fz - az * half, fx - ax * half - dirToRoad.x * 3.0, fz - az * half - dirToRoad.y * 3.0, 0, kind);
          this.addFence(fx + ax * half, fz + az * half, fx + ax * half - dirToRoad.x * 3.0, fz + az * half - dirToRoad.y * 3.0, 0, kind);
          if (rng() < 0.85) {
            this.addMailbox(fx + ax * (gate + 0.25) + dirToRoad.x * 0.4, this.gy(fx, fz), fz + az * (gate + 0.25) + dirToRoad.y * 0.4, Math.atan2(dirToRoad.x, dirToRoad.y) + Math.PI, Math.floor(rng() * 6));
          }
          // кусты и цветы у забора
          if (this.game.vegetation && rng() < 0.7) {
            const bx = fx - ax * (half - 1.0) - dirToRoad.x * 0.8, bz = fz - az * (half - 1.0) - dirToRoad.y * 0.8;
            this.inst.add(bx, bz, this.flowerGeo || (this.flowerGeo = new THREE.BoxGeometry(1.0, 0.22, 0.22)), this.flowerMats[Math.floor(rng() * 4)] || this.mBrickRed, this.mat4(bx, this.gy(bx, bz) + 0.25, bz, Math.atan2(ax, az)));
          }
        }
      } else {
        this.buildFarm(cx - Math.sin(yaw) * 2, cz - Math.cos(yaw) * 2, yaw + Math.PI / 2, 1);
      }
      // дерево в палисаднике или во дворе
      if (rng() < 0.5) {
        const tx = cx - Math.sin(yaw) * 1 + Math.cos(yaw) * (pl.bw * 0.4) * (rng() < 0.5 ? 1 : -1), tz = cz - Math.cos(yaw) * 1 - Math.sin(yaw) * (pl.bw * 0.4) * 0;
        if (this.game.vegetation) this.game.vegetation.manualTrees = this.game.vegetation.manualTrees || [];
      }
      // фонарный столб-деревяшка и провода вдоль улицы — реже
      if (rng() < 0.18) this.addVillageLamp(pl.p.x + pl.p.rx * side * (pl.p.hw + 1.1), pl.p.y, pl.p.z + pl.p.rz * side * (pl.p.hw + 1.1));
      // место для пешехода
      if (rng() < 0.3) this.peopleSpots.push({ x: pl.p.x + pl.p.rx * side * (pl.p.hw + 1.1), z: pl.p.z + pl.p.rz * side * (pl.p.hw + 1.1), r: r.id, s: pl.s });
    }
    // провода над улицей
    this.buildWires(r, s0, s1);
    // центр деревни: колодец/скамейки у церкви
    // указатель населённого пункта в начале и конце деревни
    const A = this.assets;
    for (const [s, dir] of [[s0 - 60, 1], [s1 + 60, -1]]) {
      r.at(s, p);
      const side = dir;
      const hw = r.hw[p.i];
      const x = p.x + p.rx * (hw + 1.8) * dir, z = p.z + p.rz * (hw + 1.8) * dir;
      const yy = p.y;
      const yaw = Math.atan2(p.tx, p.tz) + (dir > 0 ? Math.PI : 0);
      const g = new THREE.Group(); g.position.set(x, yy, z); g.rotation.y = yaw;
      const tex = A.tex.signDorf;
      const b = new THREE.Mesh(plane(1.9, 0.7), A.m.signs.signDorf); b.position.y = 1.9; g.add(b);
      const bk = new THREE.Mesh(plane(1.9, 0.7), A.m.signBack); bk.position.set(0, 1.9, -0.02); g.add(bk);
      for (const sx of [-0.7, 0.7]) { const po = new THREE.Mesh(cyl(0.03, 0.03, 1.6, 6), A.m.signBack); po.position.set(sx, 0.8, -0.04); g.add(po); }
      g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
      this.group.add(g);
    }
  }

  boxUVCached(w, h, d, s) { const key = 'b' + w.toFixed(2) + h.toFixed(2) + d.toFixed(2) + s; this._boxCache = this._boxCache || {}; return this._boxCache[key] || (this._boxCache[key] = boxUV(w, h, d, s)); }
  flatRoofGeo(w, d) { const key = 'f' + w.toFixed(2) + d.toFixed(2); this._boxCache = this._boxCache || {}; if (!this._boxCache[key]) { const g = new THREE.BoxGeometry(w, 0.12, d); const u = g.attributes.uv; for (let i = 0; i < u.count; i++) u.setXY(i, u.getX(i) * w * 0.4, u.getY(i) * d * 0.4); this._boxCache[key] = g; } return this._boxCache[key]; }

  addVillageLamp(x, y, z) {
    if (!this.vLamp) {
      this.vLamp = { pole: cyl(0.06, 0.08, 4.2, 8), head: roundedBox(0.3, 0.4, 0.3, 0.05), cap: new THREE.ConeGeometry(0.26, 0.18, 8) };
      this.vLampGlow = std({ color: 0xffe0b0, emissive: 0xffd9a0, emissiveIntensity: 0 });
      this.vLampGlass = std({ color: 0xe8e0c8, transparent: true, opacity: 0.5, roughness: 0.1 });
      this.vLampHeads = [];
    }
    const yaw = this.rng() * 6.28;
    this.inst.add(x, z, this.vLamp.pole, this.mWoodDark, this.mat4(x, y + 2.1, z, yaw));
    this.inst.add(x, z, this.vLamp.head, this.vLampGlass, this.mat4(x, y + 4.4, z, yaw));
    this.inst.add(x, z, this.vLamp.cap, this.M.black, this.mat4(x, y + 4.72, z, yaw));
    this.vLampHeads.push([x, y + 4.4, z]);
  }

  buildWires(r, s0, s1) {
    const p = {};
    const poles = [];
    for (let s = s0; s < s1; s += 32) {
      r.at(s, p);
      const side = Math.floor(s / 32) % 2 ? 1 : -1;
      const hw = r.hw[p.i];
      const x = p.x + p.rx * side * (hw + 1.5), z = p.z + p.rz * side * (hw + 1.5);
      poles.push({ x, z, y: p.y, side, yaw: Math.atan2(p.tx, p.tz) });
    }
    const pg = this.telePoleGeo || (this.telePoleGeo = new THREE.CylinderGeometry(0.09, 0.13, 8.0, 7));
    const arm = this.teleArmGeo || (this.teleArmGeo = new THREE.BoxGeometry(1.3, 0.1, 0.1));
    for (const q of poles) {
      this.inst.add(q.x, q.z, pg, this.mWoodDark, this.mat4(q.x, q.y + 4.0, q.z, q.yaw));
      this.inst.add(q.x, q.z, arm, this.mWoodDark, this.mat4(q.x, q.y + 7.5, q.z, q.yaw));
    }
    // провода (тонкие тёмные полосы между столбами)
    const wg = new GeoBuilder();
    for (let k = 1; k < poles.length; k++) {
      const a = poles[k - 1], b = poles[k];
      const segs = 10;
      for (const off of [-0.5, 0.5]) {
        let prev = null;
        const ox = Math.cos(a.yaw) * off, oz = -Math.sin(a.yaw) * off;
        for (let i = 0; i <= segs; i++) {
          const t = i / segs;
          const x = lerp(a.x, b.x, t) + ox, z = lerp(a.z, b.z, t) + oz;
          const y = lerp(a.y, b.y, t) + 7.55 - Math.sin(t * Math.PI) * 0.7;
          if (prev) {
            const len = Math.hypot(x - prev[0], y - prev[1], z - prev[2]);
            const yaw = Math.atan2(x - prev[0], z - prev[2]);
            const pitch = -Math.asin((y - prev[1]) / len);
            const m = this.mat4((x + prev[0]) / 2, (y + prev[1]) / 2, (z + prev[2]) / 2, yaw, 1, 1, 1, pitch);
            wg.addMatrix(new THREE.BoxGeometry(0.025, 0.025, len), m);
          }
          prev = [x, y, z];
        }
      }
    }
    if (wg.count) this.group.add(new THREE.Mesh(wg.build(), this.M.wire));
  }

  buildChurch(x, z, yaw) {
    const y = this.gy(x, z);
    const base = new THREE.Group();
    base.position.set(x, y, z); base.rotation.y = yaw;
    const grp = new THREE.Group();
    const brick = this.mBrickRed, plaster = this.mPlasterCols[0];
    // неф
    const nave = new THREE.Mesh(this.boxUVCached(8, 7, 15, 0.5), plaster); nave.position.set(0, 3.5, -2); grp.add(nave);
    const rh = 4.2;
    const roofG = new GeoBuilder();
    for (const s of [-1, 1]) {
      const pg = new THREE.BoxGeometry(8.8, 0.2, 6.3);
      const u = pg.attributes.uv; for (let i = 0; i < u.count; i++) u.setXY(i, u.getX(i) * 3.5, u.getY(i) * 2.5);
      roofG.addMatrix(pg, new THREE.Matrix4().makeTranslation(s * 2.1, 7 + rh / 2, -2).multiply(new THREE.Matrix4().makeRotationZ(-s * 0.72)));
    }
    grp.add(new THREE.Mesh(roofG.build(), this.mChurchRoof));
    // фронтоны нефа
    const fg = new GeoBuilder();
    for (const s of [-1, 1]) {
      const tg = new THREE.BufferGeometry();
      tg.setAttribute('position', new THREE.Float32BufferAttribute([-4, 0, 0, 4, 0, 0, 0, rh, 0, -4, 0, 0, 4, 0, 0, 0, rh, 0], 3));
      tg.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 4, 0, 2, 2, 0, 0, 4, 0, 2, 2], 2));
      tg.setIndex([0, 1, 2, 3, 5, 4]); tg.computeVertexNormals();
      fg.addMatrix(tg, new THREE.Matrix4().makeTranslation(0, 7, -2 + s * 7.5));
    }
    grp.add(new THREE.Mesh(fg.build(), plaster));
    // башня
    const tw = 4.6, th = 17;
    const tower = new THREE.Mesh(this.boxUVCached(tw, th, tw, 0.5), brick); tower.position.set(0, th / 2, 6.2); grp.add(tower);
    // часы и звонница
    const clock = new THREE.Mesh(new THREE.CircleGeometry(1.0, 24), std({ color: 0xf4f0e0, roughness: 0.6 })); clock.position.set(0, 13.2, 6.2 + tw / 2 + 0.03); grp.add(clock);
    const hand = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.8, 0.05), this.M.black); hand.position.set(0, 13.45, 6.2 + tw / 2 + 0.06); grp.add(hand);
    const hand2 = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.08, 0.05), this.M.black); hand2.position.set(0.3, 13.2, 6.2 + tw / 2 + 0.06); grp.add(hand2);
    for (const sx of [-1.1, 1.1]) {
      const bell = new THREE.Mesh(roundedBox(1.0, 1.9, 0.1, 0.3), this.M.black); bell.position.set(sx, 14.9, 6.2 + tw / 2 + 0.02); grp.add(bell);
    }
    const spire = new THREE.Mesh(new THREE.ConeGeometry(3.4, 7.5, 8), this.mChurchRoof); spire.position.set(0, th + 3.7, 6.2); grp.add(spire);
    const cross = new THREE.Group();
    cross.add(new THREE.Mesh(box(0.1, 1.6, 0.1), this.M.darkMetal)); cross.add(new THREE.Mesh(box(0.8, 0.1, 0.1), this.M.darkMetal));
    cross.position.set(0, th + 8.3, 6.2); grp.add(cross);
    // арочные окна
    const winM = std({ map: this.assets.tex.windows, roughness: 0.1, metalness: 0.5, color: 0x8898a8, emissive: 0xffd9a0, emissiveIntensity: 0 });
    this.churchWinMat = winM;
    for (const zz of [-6, -2, 2]) for (const sx of [-1, 1]) {
      const w = new THREE.Mesh(plane(1.2, 2.8), winM); w.position.set(sx * 4.03, 3.6, zz); w.rotation.y = sx * Math.PI / 2; grp.add(w);
    }
    // дверь
    const door = new THREE.Mesh(roundedBox(1.7, 2.8, 0.2, 0.2), std({ color: 0x4a3222, roughness: 0.7 })); door.position.set(0, 1.4, 6.2 + tw / 2 + 0.05); grp.add(door);
    // ограда кладбища и плиты
    const wallG = new GeoBuilder();
    const hw = 12, hd = 13;
    wallG.add(roundedBox(hw * 2, 0.8, 0.4, 0.05), 0, 0.4, hd - 2); wallG.add(roundedBox(hw * 2, 0.8, 0.4, 0.05), 0, 0.4, -hd - 2);
    wallG.add(roundedBox(0.4, 0.8, hd * 2, 0.05), -hw, 0.4, -2); wallG.add(roundedBox(0.4, 0.8, hd * 2, 0.05), hw, 0.4, -2);
    grp.add(new THREE.Mesh(wallG.build(), this.mBrickDark));
    const rng = mulberry32(9);
    const pg = new THREE.BoxGeometry(0.6, 0.9, 0.14);
    for (let k = 0; k < 18; k++) {
      const sx = (rng() < 0.5 ? -1 : 1) * (6.5 + rng() * 4), sz = -11 + rng() * 16;
      const st = new THREE.Mesh(pg, std({ color: 0x9a9a96, roughness: 0.8 })); st.position.set(sx, 0.45, sz); st.rotation.y = (rng() - 0.5) * 0.3; grp.add(st);
    }
    grp.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    base.add(grp);
    this.group.add(base);
    // площадь перед церковью
    this.inst.add(x, z, new THREE.BoxGeometry(1, 0.14, 1), this.mPaved, this.mat4(x + Math.sin(yaw) * 9, y + 0.02, z + Math.cos(yaw) * 9, yaw, 9, 1, 8));
    // скамейки и колодец
    const bench = new GeoBuilder();
    bench.add(box(1.6, 0.08, 0.45), 0, 0.45, 0); bench.add(box(1.6, 0.5, 0.08), 0, 0.75, -0.22);
    bench.add(box(0.1, 0.45, 0.4), -0.7, 0.22, 0); bench.add(box(0.1, 0.45, 0.4), 0.7, 0.22, 0);
    this.benchGeo = this.benchGeo || bench.build();
    const benchM = this.mWood;
    for (const [dx, dz, a] of [[-2.8, 10, 0.3], [2.8, 10, -0.3]]) {
      const m = this.mat4(x + Math.cos(yaw) * dx + Math.sin(yaw) * dz, y, z - Math.sin(yaw) * dx + Math.cos(yaw) * dz, yaw + a + Math.PI);
      this.inst.add(x, z, this.benchGeo, benchM, m);
    }
    const wellG = new GeoBuilder();
    wellG.add(new THREE.CylinderGeometry(0.9, 1.0, 0.9, 14).translate(0, 0.45, 0));
    this.inst.add(x, z, wellG.build(), this.mBrickRed, this.mat4(x + Math.sin(yaw) * 12, y, z + Math.cos(yaw) * 12, yaw));
    const wellRoof = new GeoBuilder();
    wellRoof.add(box(0.12, 2.2, 0.12), -0.9, 1.1, 0); wellRoof.add(box(0.12, 2.2, 0.12), 0.9, 1.1, 0);
    wellRoof.add(box(2.4, 0.1, 1.5), 0, 2.3, 0);
    this.inst.add(x, z, wellRoof.build(), this.mWoodDark, this.mat4(x + Math.sin(yaw) * 12, y, z + Math.cos(yaw) * 12, yaw));
  }

  buildFarm(x, z, yaw, scale = 1) {
    const y = this.gy(x, z);
    if (y < 0.8) return;
    const w = 11, d = 16, h = 4.6;
    // сарай с двускатной крышей, ворота
    const parts = this.houseParts(w, d, h, this.mWoodDark, this.mRoofGrey, { chimney: false, pitch: 0.5 });
    const base = new THREE.Matrix4().makeTranslation(x, y, z).multiply(new THREE.Matrix4().makeRotationY(yaw)).multiply(new THREE.Matrix4().makeScale(scale, scale, scale));
    for (const [geo, mat, m] of parts) this.inst.add(x, z, geo, mat, base.clone().multiply(m));
    const door = this.doorBigGeo || (this.doorBigGeo = new THREE.BoxGeometry(4.2, 3.4, 0.15));
    this.inst.add(x, z, door, this.mWood, base.clone().multiply(this.mat4(0, 1.7, d / 2 + 0.05)));
    // силос
    if (!this.siloGeo) { this.siloGeo = new THREE.CylinderGeometry(1.8, 1.8, 9, 16).translate(0, 4.5, 0); this.siloRoof = new THREE.ConeGeometry(1.95, 1.6, 16).translate(0, 9.8, 0); }
    const sx = x + Math.cos(yaw) * (w / 2 + 3.2) * scale, sz = z - Math.sin(yaw) * (w / 2 + 3.2) * scale;
    this.inst.add(sx, sz, this.siloGeo, this.mTank2, this.mat4(sx, this.gy(sx, sz), sz, 0, scale, scale, scale));
    this.inst.add(sx, sz, this.siloRoof, this.mTankBand, this.mat4(sx, this.gy(sx, sz), sz, 0, scale, scale, scale));
  }

  // ------------------------------------------------------------------------- хутор Хохвег (дорога к хутору)
  buildHamlet() {
    const map = this.map;
    const r = map.hamlet;
    if (!r) return;
    const rng = mulberry32(303);
    const p = {};
    const L = r.length;
    // у дороги: дворы и фермы, ближе к концу — сам хутор из нескольких домов
    const spots = [];
    for (let s = 420; s < L - 300; s += 150 + rng() * 190) spots.push({ s, kind: 'farm' });
    for (let k = 0; k < 7; k++) spots.push({ s: L - 760 + k * 95 + rng() * 30, kind: 'house' });
    for (const sp of spots) {
      const q = r.at(sp.s, p);
      const hw = r.hw[q.i];
      const side = rng() < 0.5 ? 1 : -1;
      const off = side * (hw + 10 + rng() * 5);
      const x = q.x + q.rx * off, z = q.z + q.rz * off;
      const y = this.gy(x, z);
      if (y < 1.2) continue;
      const yaw = Math.atan2(q.x - x, q.z - z);
      if (sp.kind === 'farm') {
        this.buildFarm(x, z, yaw + Math.PI, 0.8 + rng() * 0.5);
        if (rng() < 0.7) { const hx = x + Math.cos(yaw) * 11, hz = z - Math.sin(yaw) * 11; this.addHouse(hx, this.gy(hx, hz), hz, yaw + Math.PI, { wall: rng() < 0.5 ? 1 : 3, smoke: rng() < 0.5 }); }
      } else {
        this.addHouse(x, y, z, yaw + Math.PI + (rng() - 0.5) * 0.2, { smoke: rng() < 0.6, wall: Math.floor(rng() * 8) });
        const dirToRoad = [Math.sin(yaw), Math.cos(yaw)];
        const ax = -dirToRoad[1], az = dirToRoad[0];
        const fx = x + dirToRoad[0] * 7.2, fz = z + dirToRoad[1] * 7.2;
        const kind = Math.floor(rng() * 3);
        this.addFence(fx - ax * 6, fz - az * 6, fx - ax * 1.1, fz - az * 1.1, 0, kind);
        this.addFence(fx + ax * 1.1, fz + az * 1.1, fx + ax * 6, fz + az * 6, 0, kind);
        if (rng() < 0.8) this.addMailbox(fx + ax * 1.5, this.gy(fx, fz), fz + az * 1.5, Math.atan2(dirToRoad[0], dirToRoad[1]) + Math.PI, Math.floor(rng() * 6));
        if (rng() < 0.4) this.peopleSpots.push({ x: q.x + q.rx * side * (hw + 1.2), z: q.z + q.rz * side * (hw + 1.2), r: r.id, s: sp.s });
      }
    }
    // разворотная площадка в конце дороги и щит с названием хутора
    const e = r.at(L - 14);
    const disc = new THREE.CircleGeometry(9, 24).rotateX(-Math.PI / 2);
    this.inst.add(e.x, e.z, disc, this.game.road.mAsphalt, this.mat4(e.x, this.gy(e.x, e.z) + 0.05, e.z, 0), { cast: false });
    const sgn = r.at(L - 840);
    const yaw = Math.atan2(sgn.tx, sgn.tz);
    const c = document.createElement('canvas'); c.width = 512; c.height = 160;
    const cx = c.getContext('2d');
    cx.fillStyle = '#e8e8e2'; cx.fillRect(0, 0, 512, 160);
    cx.fillStyle = '#1a1a1a'; cx.font = 'bold 76px DejaVu Sans, Arial, sans-serif'; cx.textAlign = 'center'; cx.textBaseline = 'middle'; cx.fillText('Хохвег', 256, 72);
    cx.font = '26px DejaVu Sans, Arial, sans-serif'; cx.fillText('Kuhweide · 6 дворов', 256, 132);
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    const g = new THREE.Group(); g.position.set(sgn.x + sgn.rx * (r.hw[sgn.i] + 1.8), sgn.y, sgn.z + sgn.rz * (r.hw[sgn.i] + 1.8)); g.rotation.y = yaw + Math.PI;
    const b = new THREE.Mesh(plane(2.2, 0.7), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6 })); b.position.y = 1.9; g.add(b);
    for (const sx of [-0.8, 0.8]) { const po = new THREE.Mesh(cyl(0.03, 0.03, 1.6, 6), this.M.signBack); po.position.set(sx, 0.8, -0.04); g.add(po); }
    g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    this.group.add(g);
  }

  // ------------------------------------------------------------------------- порт
  buildPort() {
    const map = this.map, T = this.terrain;
    const r = map.port;
    const rng = mulberry32(202);
    const p = {};
    // прямоугольник порта: от дороги к причалу
    this.portY = 3.4;
    // причал (набережная) вдоль воды: от portShoreX(z) в пределах z 1150..2250
    const quayG = new GeoBuilder();
    const pe = r.at(r.length - 1);
    const cz = pe.z;
    const z0 = cz - 700, z1 = cz + 700;
    this.portC = { x: pe.x, z: cz };
    for (let z = z0; z < z1; z += 50) {
      const sx = portShoreX(z + 25);
      const x0 = pe.x - 180, x1 = sx - 1.0;
      quayG.add(box(x1 - x0, 0.5, 50.2), (x0 + x1) / 2, this.portY - 0.25, z + 25);
      // кромка причала
      quayG.add(box(0.8, 1.2, 50.2), x1 + 0.3, this.portY - 0.4, z + 25);
    }
    const quayMesh = new THREE.Mesh(quayG.build(), this.mQuay); quayMesh.receiveShadow = true;
    this.group.add(quayMesh);
    // плита двора с разметкой: контейнерные штабели
    this.containerGeo = box(2.44, 2.59, 12.19);
    this.containerGeoT = box(12.19, 2.59, 2.44);
    const lotX0 = pe.x - 120, lotX1 = pe.x + 440;
    for (let z = cz - 580; z < cz + 520; z += 20) {
      for (let x = lotX0; x < lotX1; x += 3.0) {
        if (rng() < 0.2) continue;
        const rows = 1 + Math.floor(rng() * 4);
        // штабель из контейнеров (ориентация вдоль Z)
        if ((Math.round((z - (cz - 580)) / 20) % 2) === 0) continue;
        if (Math.abs(z - cz) < 20 && x < pe.x + 40) continue; // проспект
        const n = 1 + Math.floor(rng() * 4);
        if (rng() < 0.55) continue;
        const col = this.mContainer[Math.floor(rng() * this.mContainer.length)];
        const hN = 1 + Math.floor(rng() * rows);
        for (let k = 0; k < hN; k++) this.inst.add(x, z, this.containerGeo, this.mContainer[Math.floor(rng() * this.mContainer.length)], this.mat4(x, this.portY + 1.295 + k * 2.6, z, 0));
      }
    }
    // второй ряд: штабели поперёк
    for (let z = cz - 500; z < cz + 450; z += 15) {
      for (let x = lotX0 + 10; x < lotX1 - 20; x += 14) {
        if (rng() < 0.6) continue;
        if (Math.abs(z - cz) < 22 && x < pe.x + 40) continue;
        const n = 1 + Math.floor(rng() * 3);
        for (let k = 0; k < n; k++) this.inst.add(x, z, this.containerGeoT, this.mContainer[Math.floor(rng() * this.mContainer.length)], this.mat4(x, this.portY + 1.295 + k * 2.6, z, 0));
      }
    }
    // разметка двора: белые линии дорожек
    const lineG = new GeoBuilder();
    for (let z = cz - 600; z <= cz + 600; z += 40) lineG.add(box(lotX1 - lotX0 + 20, 0.02, 0.2), (lotX0 + lotX1) / 2, this.portY + 0.012, z);
    for (let x = lotX0; x <= lotX1; x += 42) lineG.add(box(0.2, 0.02, 1200), x, this.portY + 0.012, cz);
    this.group.add(new THREE.Mesh(lineG.build(), std({ color: 0xd8d8d0, roughness: 0.8, transparent: true, opacity: 0.55 })));
    // склады (ангары) севернее и южнее проспекта
    const halls = [[pe.x + 60, cz - 600, 70, 34, 9], [pe.x + 280, cz - 620, 60, 30, 8], [pe.x + 60, cz + 560, 80, 36, 10], [pe.x + 320, cz + 570, 60, 30, 8.5], [pe.x - 130, cz - 250, 40, 28, 7.5], [pe.x - 130, cz + 330, 40, 28, 7.5]];
    halls.forEach(([x, z, w, d, h], i) => this.buildWarehouse(x, this.portY, z, w, d, h, i));
    // высокие мачты освещения двора
    const ml = this.mastLightGeo || (this.mastLightGeo = cyl(0.25, 0.45, 26, 8));
    const mhead = this.mastHeadGeo || (this.mastHeadGeo = roundedBox(3.2, 0.6, 1.2, 0.15));
    for (let z = cz - 640; z < cz + 640; z += 120) for (let x of [pe.x - 140, pe.x + 180, pe.x + 400]) {
      this.inst.add(x, z, ml, this.M.lampPole, this.mat4(x, this.portY + 13, z, 0));
      this.inst.add(x, z, mhead, this.M.lampHead, this.mat4(x, this.portY + 26.2, z, 0));
      this.portLampHeads = this.portLampHeads || []; this.portLampHeads.push([x, this.portY + 25.8, z]);
    }
    // причальные краны (STS) вдоль воды
    this.cranes = [];
    for (let z = cz - 520; z < cz + 540; z += 340) {
      const sx = portShoreX(z);
      this.buildSTSCrane(sx - 14, this.portY, z);
    }
    // портовые (мобильные) краны на дворе, работают
    this.mobileCranes = [];
    for (const [x, z] of [[pe.x + 180, cz - 200], [pe.x + 260, cz + 300]]) this.buildMobileCrane(x, this.portY, z);
    // корабли у причала
    this.ships = [];
    this.buildShip(portShoreX(cz + 250) + 16, cz + 250, 1.0);
    this.buildShip(portShoreX(cz - 380) + 20, cz - 420, 0.75);
    // буксир в акватории
    this.buildTug(portShoreX(cz + 20) + 90, cz + 40);
    // портал-ворота, КПП, шлагбаум (постоянно открыт — платных дорог нет)
    r.at(140, p);
    this.buildGate(p.x, p.y, p.z, Math.atan2(p.tx, p.tz));
    // лужи на дворе и на проспекте отражают небо — отдельные плоские «зеркала» поверх покрытия
    this.buildPortPuddles();
  }

  buildWarehouse(x, y, z, w, d, h, i) {
    const wallM = this.mCorr[i % this.mCorr.length];
    const g = new THREE.Group(); g.position.set(x, y, z);
    const body = new THREE.Mesh(this.boxUVCached(w, h, d, 0.28), wallM); body.position.y = h / 2; g.add(body);
    const roof = new THREE.Mesh(this.flatRoofGeo(w + 1, d + 1), this.mRoofGrey); roof.position.y = h + 0.25; g.add(roof);
    // рампа и ворота
    const doors = Math.floor(w / 9);
    const dg = new THREE.BoxGeometry(3.6, 4.0, 0.15);
    for (let k = 0; k < doors; k++) {
      const door = new THREE.Mesh(dg, std({ map: this.assets.tex.metalCorr, normalMap: this.assets.tex.metalCorrN, color: 0x5d6874, roughness: 0.5, metalness: 0.5 }));
      door.position.set(-w / 2 + 5 + k * (w - 10) / Math.max(1, doors - 1), 2.1, d / 2 + 0.03);
      g.add(door);
      // отбойники и навес
      const can = new THREE.Mesh(box(5.0, 0.18, 2.6), this.mRoofGrey); can.position.set(door.position.x, 4.9, d / 2 + 1.3); can.rotation.x = 0.12; g.add(can);
      // паллеты и ящики у ворот
      if (this.rng() < 0.8) {
        const pl = new THREE.Mesh(box(1.6, 1.3, 1.3), this.mWood); pl.position.set(door.position.x + 2.8, 0.65, d / 2 + 2.0 + this.rng() * 1.5); pl.rotation.y = (this.rng() - 0.5) * 0.4; g.add(pl);
        if (this.rng() < 0.5) { const pl2 = new THREE.Mesh(box(1.6, 1.3, 1.3), this.mWood); pl2.position.set(pl.position.x, 1.95, pl.position.z); pl2.rotation.y = pl.rotation.y + 0.1; g.add(pl2); }
      }
    }
    // вывеска (оригинальное название)
    const c = document.createElement('canvas'); c.width = 512; c.height = 96;
    const cx = c.getContext('2d');
    cx.fillStyle = '#17324f'; cx.fillRect(0, 0, 512, 96);
    cx.fillStyle = '#f0f4f8'; cx.font = 'bold 54px DejaVu Sans, Arial, sans-serif'; cx.textAlign = 'center'; cx.textBaseline = 'middle';
    cx.fillText(['NORDKAI TERMINAL', 'HAVENLOG', 'РЕЙНТОР СКЛАД', 'EUROSPED', 'КАЙПОРТ'][i % 5], 256, 52);
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    const sign = new THREE.Mesh(plane(Math.min(12, w * 0.5), Math.min(2.25, w * 0.1)), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6 }));
    sign.position.set(0, h - 1.5, d / 2 + 0.06); g.add(sign);
    g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    this.group.add(g);
  }

  buildSTSCrane(x, y, z) {
    // причальный контейнерный кран: портал, стрела над водой, кабина, подвес (спредер) движется
    const g = new THREE.Group(); g.position.set(x, y, z);
    const blue = this.mCrane;
    const H = 40, Wd = 22, legD = 14;
    const b = new GeoBuilder();
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.add(box(1.6, H, 1.6), sx * Wd / 2, H / 2, sz * legD / 2);
    // ригели
    for (const sz of [-1, 1]) b.add(box(Wd + 1.6, 1.4, 1.6), 0, H - 1.5, sz * legD / 2);
    for (const sx of [-1, 1]) { b.add(box(1.4, 1.2, legD), sx * Wd / 2, H - 1.5, 0); b.add(box(1.2, 1.2, legD + 2), sx * Wd / 2, 13, 0); }
    // диагональные раскосы
    for (const sz of [-1, 1]) for (const sx of [-1, 1]) b.add(box(0.6, 12, 0.6), sx * (Wd / 2 - 2.5), H - 8, sz * legD / 2, 0, 0, sx * 0.45);
    // стрела (вылет к воде, +X) и противовес
    b.add(box(52, 2.4, 2.4), 11, H + 1.2, 0);
    b.add(box(9, 3.2, 5.5), -16, H + 1.4, 0);
    // А-образная ферма над стрелой
    for (const sz of [-1, 1]) {
      b.add(box(1.2, 14, 1.2), -2, H + 8.5, sz * 2.6, 0, 0, 0.32);
      b.add(box(1.2, 14, 1.2), 2, H + 8.5, sz * 2.6, 0, 0, -0.32);
    }
    b.add(box(5, 1.2, 6.4), 0, H + 15.5, 0);
    // ванты
    for (const sz of [-1, 1]) {
      b.add(box(0.25, 0.25, 26), 15, H + 8.5, sz * 1.2, 0, Math.PI / 2, 0.0, null, null);
    }
    const m = new THREE.Mesh(b.build(), blue);
    g.add(m);
    // кабина и тележка
    const trolley = new THREE.Group();
    const tb = new GeoBuilder();
    tb.add(box(3.2, 1.2, 3.6), 0, 0, 0);
    tb.add(roundedBox(2.2, 2.2, 2.4, 0.3), 0, -1.9, 2.2);
    const tm = new THREE.Mesh(tb.build(), this.mCraneY); trolley.add(tm);
    const cabGlass = new THREE.Mesh(box(2.0, 1.1, 0.06), std({ color: 0x10161c, roughness: 0.1, metalness: 0.9 })); cabGlass.position.set(0, -1.6, 3.42); trolley.add(cabGlass);
    // канаты и спредер
    const ropes = new GeoBuilder();
    ropes.add(box(0.08, 1, 0.08), -1.2, 0, -0.5); ropes.add(box(0.08, 1, 0.08), 1.2, 0, -0.5); ropes.add(box(0.08, 1, 0.08), -1.2, 0, 0.5); ropes.add(box(0.08, 1, 0.08), 1.2, 0, 0.5);
    const ropeM = new THREE.Mesh(ropes.build(), this.M.darkMetal);
    trolley.add(ropeM);
    const spreader = new THREE.Group();
    const sp = new THREE.Mesh(box(6.4, 0.6, 2.5), this.mCraneY); spreader.add(sp);
    const boxC = new THREE.Mesh(box(6.06, 2.59, 2.44), this.mContainer[Math.floor(this.rng() * 8)]); boxC.position.y = 1.6; spreader.add(boxC);
    trolley.add(spreader);
    trolley.position.set(14, H + 0.2, 0);
    g.add(trolley);
    g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    this.group.add(g);
    this.cranes.push({ g, trolley, spreader, ropeM, H, ph: this.rng() * 6.28, x, z });
  }

  buildMobileCrane(x, y, z) {
    const g = new THREE.Group(); g.position.set(x, y, z);
    const yel = this.mCraneY;
    const b = new GeoBuilder();
    b.add(roundedBox(5.0, 1.6, 3.4, 0.3), 0, 1.6, 0);
    b.add(box(2.6, 1.8, 2.2), -1.2, 3.2, 0);
    b.add(box(0.5, 15, 0.6), 0.8, 8.4, 0, 0, 0, -0.22);
    b.add(box(0.4, 9, 0.5), 3.4, 16.6, 0, 0, 0, -1.25);
    const m = new THREE.Mesh(b.build(), yel); g.add(m);
    const hookG = new THREE.Group();
    const rope = new THREE.Mesh(box(0.06, 1, 0.06), this.M.darkMetal); hookG.add(rope);
    const load = new THREE.Mesh(box(6.06, 2.59, 2.44), this.mContainer[Math.floor(this.rng() * 8)]); load.position.y = -1.6; hookG.add(load);
    hookG.position.set(7.6, 17, 0);
    g.add(hookG);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) { const w = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 0.8, 0.7, 14).rotateZ(Math.PI / 2), this.M.rubber); w.position.set(sx * 1.8, 0.8, sz * 1.5); g.add(w); }
    g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    this.group.add(g);
    this.mobileCranes.push({ g, hookG, rope, baseY: 17, ph: this.rng() * 6.28 });
  }

  buildShip(x, z, scale) {
    const g = new THREE.Group(); g.position.set(x, 0.2, z); g.scale.setScalar(scale);
    const L = 150, W = 24;
    // корпус: экструдированный профиль (нос и корма заострены)
    const sh = new THREE.Shape();
    sh.moveTo(-W / 2, -L / 2 + 12); sh.quadraticCurveTo(-W / 2 - 1, -L / 2 + 2, -W / 2 + 4, -L / 2); sh.lineTo(W / 2 - 4, -L / 2); sh.quadraticCurveTo(W / 2 + 1, -L / 2 + 2, W / 2, -L / 2 + 12);
    sh.lineTo(W / 2, L / 2 - 26); sh.quadraticCurveTo(W / 2 - 3, L / 2 - 8, 0, L / 2); sh.quadraticCurveTo(-W / 2 + 3, L / 2 - 8, -W / 2, L / 2 - 26); sh.closePath();
    const hullG = new THREE.ExtrudeGeometry(sh, { depth: 12, bevelEnabled: true, bevelThickness: 0.6, bevelSize: 0.6, bevelSegments: 2 });
    hullG.rotateX(-Math.PI / 2); hullG.translate(0, -3, 0);
    const hull = new THREE.Mesh(hullG, this.mShipHull); g.add(hull);
    const boot = new THREE.Mesh(new THREE.ExtrudeGeometry(sh, { depth: 2.0, bevelEnabled: false }).rotateX(-Math.PI / 2), this.mShipRed); boot.position.y = -1.2; g.add(boot);
    // надстройка с кормы
    const sup = new THREE.Mesh(roundedBox(16, 14, 14, 0.4), this.mShipWhite); sup.position.set(0, 16, -L / 2 + 14); g.add(sup);
    const brg = new THREE.Mesh(roundedBox(20, 3, 8, 0.3), this.mShipWhite); brg.position.set(0, 24, -L / 2 + 15); g.add(brg);
    const win = new THREE.Mesh(box(19, 1.4, 0.2), std({ color: 0x0a1018, roughness: 0.1, metalness: 0.9, emissive: 0xffe0b0, emissiveIntensity: 0 })); win.position.set(0, 24.3, -L / 2 + 19.05); g.add(win);
    const funnel = new THREE.Mesh(cyl(2.6, 2.9, 8, 12), std({ color: 0xc8c8c4, roughness: 0.5 })); funnel.position.set(0, 22, -L / 2 + 8); g.add(funnel);
    const funnelTop = new THREE.Mesh(cyl(2.65, 2.65, 2.2, 12), this.mShipHull); funnelTop.position.set(0, 25.3, -L / 2 + 8); g.add(funnelTop);
    // мачта и антенны
    const mast = new THREE.Mesh(cyl(0.3, 0.4, 9, 6), this.mShipWhite); mast.position.set(0, 29.5, -L / 2 + 15); g.add(mast);
    // контейнеры на палубе
    const rng = mulberry32(77 + Math.floor(x));
    const cg = new GeoBuilder();
    const rows = 11;
    for (let r = 0; r < rows; r++) for (let c = 0; c < 8; c++) {
      const px = -8.6 + c * 2.44, pz = -L / 2 + 26 + r * 12.6;
      const stack = 1 + Math.floor(rng() * 4);
      for (let s = 0; s < stack; s++) {
        const col = [0x9c3b2e, 0x2f5f8f, 0x2e6b4a, 0xc58a2a, 0x7a7f86, 0x8a4f7a, 0xb5562a, 0xd0d0cc][Math.floor(rng() * 8)];
        cg.add(box(2.44, 2.59, 12.19), px, 9.6 + 1.3 + s * 2.6, pz, 0, 0, 0, 1, 1, 1, new THREE.Color(col).convertSRGBToLinear().toArray());
      }
    }
    const cm = new THREE.Mesh(cg.build(), std({ map: this.assets.tex.metalCorr, normalMap: this.assets.tex.metalCorrN, roughness: 0.6, metalness: 0.3, vertexColors: true })); g.add(cm);
    // якорные клюзы и фальшборт
    g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    this.group.add(g);
    this.ships.push({ g, baseY: 0.2, ph: rng() * 6.28, win });
  }

  buildTug(x, z) {
    const g = new THREE.Group(); g.position.set(x, 0, z);
    const hull = new THREE.Mesh(roundedBox(7, 3, 22, 0.8), this.mShipHull); hull.position.y = 0.8; g.add(hull);
    const sup = new THREE.Mesh(roundedBox(5, 4, 7, 0.4), this.mShipWhite); sup.position.set(0, 4.5, 2); g.add(sup);
    const funnel = new THREE.Mesh(cyl(0.8, 0.9, 3, 10), this.mShipRed); funnel.position.set(0, 5.5, -1.5); g.add(funnel);
    g.traverse((o) => { if (o.isMesh) { o.castShadow = true; } });
    this.group.add(g);
    this.tug = { g, cx: x, cz: z, a: 0 };
  }

  buildGate(x, y, z, yaw) {
    // ворота порта: вышка, КПП, шлагбаум (открыт), знак
    const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = yaw;
    const conc = this.mConcrete;
    const s = 8.2;
    for (const sx of [-1, 1]) {
      const post = new THREE.Mesh(roundedBox(0.9, 6.4, 0.9, 0.1), this.mCrane); post.position.set(sx * s, 3.2, 0); g.add(post);
      const booth = new THREE.Mesh(roundedBox(2.4, 2.8, 3.0, 0.1), this.mShipWhite); booth.position.set(sx * (s + 2.2), 1.4, 1.5); g.add(booth);
      const bw = new THREE.Mesh(box(2.0, 1.0, 0.05), std({ color: 0x10161c, roughness: 0.1, metalness: 0.9 })); bw.position.set(sx * (s + 2.2), 1.9, 3.03); g.add(bw);
      // шлагбаум поднят
      const arm = new THREE.Mesh(box(0.12, 4.2, 0.12), std({ color: 0xe8e8e4, roughness: 0.5 })); arm.position.set(sx * (s - 1.4), 2.1, 1.2); g.add(arm);
      for (let k = 0; k < 4; k++) { const rd = new THREE.Mesh(box(0.13, 0.4, 0.13), std({ color: 0xb0201c, roughness: 0.5 })); rd.position.set(sx * (s - 1.4), 0.6 + k * 1.1, 1.2); g.add(rd); }
      const boxM = new THREE.Mesh(roundedBox(0.5, 1.1, 0.5, 0.05), this.mCraneY); boxM.position.set(sx * (s - 1.4), 0.55, 1.2); g.add(boxM);
    }
    const beam = new THREE.Mesh(roundedBox(s * 2 + 0.9, 1.4, 0.8, 0.1), this.mCrane); beam.position.set(0, 6.3, 0); g.add(beam);
    const c = document.createElement('canvas'); c.width = 512; c.height = 96;
    const cx = c.getContext('2d'); cx.fillStyle = '#0f3a66'; cx.fillRect(0, 0, 512, 96); cx.fillStyle = '#fff'; cx.font = 'bold 52px DejaVu Sans, Arial, sans-serif'; cx.textAlign = 'center'; cx.textBaseline = 'middle'; cx.fillText('HAFEN · ТЕРМИНАЛ 3', 256, 52);
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    for (const f of [-1, 1]) { const sg = new THREE.Mesh(plane(7.0, 1.2), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6 })); sg.position.set(0, 6.3, f * 0.42); sg.rotation.y = f > 0 ? 0 : Math.PI; g.add(sg); }
    g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    this.group.add(g);
  }

  buildPortPuddles() {
    // лужи-«зеркала» на дворе и проспекте порта (плоские, с мокрым блеском отражают небо и огни)
    const A = this.assets;
    const rng = mulberry32(31);
    const mat = std({ color: 0x14181c, roughness: 0.04, metalness: 0.85, transparent: true, opacity: 0.85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 });
    const g = new THREE.Group();
    const C = this.portC || { x: 2600, z: 1700 };
    for (let k = 0; k < 70; k++) {
      const z = C.z - 580 + rng() * 1160;
      const sx = portShoreX(z);
      const x = C.x - 150 + rng() * Math.max(10, sx - C.x - 170);
      const geo = new THREE.CircleGeometry(1, 14).rotateX(-Math.PI / 2);
      // неровные края
      const pos = geo.attributes.position;
      for (let i = 1; i < pos.count; i++) { const f = 0.65 + 0.5 * rng(); pos.setX(i, pos.getX(i) * f); pos.setZ(i, pos.getZ(i) * f); }
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, this.portY + 0.02, z); m.scale.set(1.5 + rng() * 5, 1, 1.5 + rng() * 6); m.rotation.y = rng() * 6.28;
      m.renderOrder = 1;
      g.add(m);
    }
    this.group.add(g);
    this.portPuddles = { g, mat };
  }

  // ------------------------------------------------------------------------- автобан: развязки, АЗС, ветряки, мосты
  buildWindFarms() {
    const map = this.map;
    const rng = mulberry32(404);
    this.turbines = [];
    const sites = [[-1500, 600, 9], [-1650, 1800, 8], [-400, 2400, 6], [1300, 1700, 7], [1500, 2350, 6], [4900, -1500, 6], [4800, 400, 5], [-2300, -900, 6]];
    const towerGeo = new THREE.CylinderGeometry(1.6, 2.9, 78, 14).translate(0, 39, 0);
    const nacGeo = roundedBox(4.2, 3.8, 11, 0.9);
    const rotorGeo = (() => {
      const b = new GeoBuilder();
      for (let k = 0; k < 3; k++) {
        const blade = new GeoBuilder();
        blade.add(roundedBox(2.6, 34, 0.9, 0.4), 0, 19, 0);
        blade.add(roundedBox(1.6, 16, 0.7, 0.3), 0, 44, 0);
        const m = new THREE.Matrix4().makeRotationZ(k * Math.PI * 2 / 3);
        b.addMatrix(blade.build(), m);
      }
      b.add(new THREE.SphereGeometry(2.6, 12, 8), 0, 0, 1.2);
      return b.build();
    })();
    const towerM = std({ color: 0xeceff2, roughness: 0.5, metalness: 0.2 });
    const rotorM = std({ color: 0xf2f4f6, roughness: 0.45, metalness: 0.25 });
    for (const [cx, cz, n] of sites) {
      for (let k = 0; k < n; k++) {
        const x = cx + (rng() - 0.5) * 700, z = cz + (rng() - 0.5) * 700;
        const ri = {};
        this.terrain.roadInfo(x, z, ri);
        if (ri.dist < 60) continue;
        const y = this.gy(x, z);
        if (y < 1.5) continue;
        if (map.regionAt(this.map.main, 0) === 99) continue;
        const yaw = rng() * 0.5 + 0.2;
        const g = new THREE.Group(); g.position.set(x, y - 0.5, z); g.rotation.y = yaw;
        const tower = new THREE.Mesh(towerGeo, towerM); g.add(tower);
        const nac = new THREE.Mesh(nacGeo, towerM); nac.position.set(0, 79, 1); g.add(nac);
        const rotor = new THREE.Mesh(rotorGeo, rotorM); rotor.position.set(0, 79, 7.0); g.add(rotor);
        g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
        this.group.add(g);
        this.turbines.push({ g, rotor, sp: 0.6 + rng() * 0.5, ph: rng() * 6.28 });
      }
    }
  }

  buildAutobahnFurniture() {
    const map = this.map, M = this.M, A = this.assets;
    const main = map.main;
    const p = {};
    const rng = mulberry32(505);
    // 1) АЗС-комплексы на автобане (только пейзаж — заправки как действия нет)
    this.gasStations = [];
    const gasS = [];
    for (let s = 900; s < main.length; s += 350) {
      const i = main.idx(s)[0];
      if (main.region[i] !== REG.AUTOBAHN) continue;
      let maxc = 0;
      for (let k = -120; k <= 120; k += 20) maxc = Math.max(maxc, Math.abs(main.at(s + k).curv));
      if (maxc > 0.0016) continue;
      if (map.isInTunnel(main, s, 300)) continue;
      const last = gasS[gasS.length - 1];
      if (last != null && s - last < 2800) continue;
      gasS.push(s);
    }
    gasS.slice(0, 4).forEach((s, n) => this.buildGasStation(main, s, n % 2 ? 1 : -1, n));
    // 2) мосты над автобаном (путепроводы) и железнодорожный мост с поездом
    this.buildOverpasses(main, rng);
    // 3) километровые щиты, площадки отдыха, рекламные щиты
    this.buildBillboards(main, rng);
    // 4) крупные развязки-«клевер» в двух местах
    this.buildInterchange(main, map.sOf(1500, 3300));
    this.buildInterchange(main, map.sOf(-1300, -500));
  }

  buildGasStation(main, s, side, n) {
    const p = main.at(s);
    const hw = main.hw[p.i];
    const yaw = Math.atan2(p.tx, p.tz);
    const off = side * (hw + 6 + 26);
    const cx = p.x + p.rx * off, cz = p.z + p.rz * off;
    const y = p.y - 0.2;
    const g = new THREE.Group(); g.position.set(cx, y, cz); g.rotation.y = yaw + (side > 0 ? Math.PI : 0) ;
    const rng = mulberry32(600 + n);
    const brand = ['AURIGA', 'SOLAROIL', 'VECTRA'][n % 3];
    const bcol = [0x1f6fb2, 0xd86a1a, 0x2a8a5a][n % 3];
    // площадка
    const lot = new THREE.Mesh(new THREE.BoxGeometry(1, 0.12, 1), patchGround(std({ map: this.assets.tex.asphalt, normalMap: this.assets.tex.asphaltN, roughness: 0.9, color: 0xb0b0ac }), { snow: 1, wet: 1, key: 'gl' }));
    lot.scale.set(46, 1, 70); lot.position.y = 0.02; g.add(lot);
    // остров ТРК и навес
    const canopy = new THREE.Mesh(roundedBox(20, 1.3, 30, 0.3), std({ color: 0xf0f2f4, roughness: 0.5 })); canopy.position.set(-6 * side * -1, 6.0, 0); g.add(canopy);
    const band = new THREE.Mesh(box(20.2, 0.7, 30.2), std({ color: bcol, roughness: 0.4, emissive: bcol, emissiveIntensity: 0.15 })); band.position.copy(canopy.position); band.position.y = 6.1; g.add(band);
    for (const dx of [-8, 8]) for (const dz of [-12, 0, 12]) { const col = new THREE.Mesh(box(0.6, 5.4, 0.6), std({ color: 0xe8eaec, roughness: 0.5 })); col.position.set(canopy.position.x + dx, 2.7, dz); g.add(col); }
    this.gasCanopyLight = this.gasCanopyLight || std({ color: 0xfff4e0, emissive: 0xfff0d0, emissiveIntensity: 0.6 });
    const cl = new THREE.Mesh(box(16, 0.1, 26), this.gasCanopyLight); cl.position.set(canopy.position.x, 5.3, 0); g.add(cl);
    for (const dz of [-10, -3.3, 3.3, 10]) {
      const pump = new THREE.Mesh(roundedBox(1.1, 2.3, 1.5, 0.15), std({ color: 0xe8eaec, roughness: 0.4 })); pump.position.set(canopy.position.x + 3.0, 1.2, dz); g.add(pump);
      const pm = new THREE.Mesh(box(0.9, 0.7, 0.05), std({ color: 0x0c141c, emissive: 0x7fc0ff, emissiveIntensity: 0.8 })); pm.position.set(canopy.position.x + 3.0, 1.9, dz + 0.76); g.add(pm);
      const p2 = pump.clone(); p2.position.x = canopy.position.x - 3.0; g.add(p2);
      const island = new THREE.Mesh(box(2.0, 0.18, 2.6), this.mConcrete); island.position.set(canopy.position.x + 3.0, 0.1, dz); g.add(island);
    }
    // магазин
    const shop = new THREE.Mesh(roundedBox(14, 4.4, 16, 0.2), this.mPlasterCols[1]); shop.position.set(13 * side * -1 * -1 * -1 + 0, 2.2, -14); shop.position.x = -14; g.add(shop);
    const shopWin = new THREE.Mesh(box(0.1, 2.6, 12), this.mWindow); shopWin.position.set(-6.9, 1.9, -14); shopWin.rotation.y = Math.PI / 2; g.add(shopWin);
    const signC = document.createElement('canvas'); signC.width = 512; signC.height = 96;
    const sc = signC.getContext('2d'); sc.fillStyle = '#f4f6f8'; sc.fillRect(0, 0, 512, 96); sc.fillStyle = '#' + bcol.toString(16).padStart(6, '0'); sc.font = 'bold 66px DejaVu Sans, Arial, sans-serif'; sc.textAlign = 'center'; sc.textBaseline = 'middle'; sc.fillText(brand, 256, 52);
    const signT = new THREE.CanvasTexture(signC); signT.colorSpace = THREE.SRGBColorSpace;
    // стела у дороги
    const pole = new THREE.Mesh(box(0.6, 8.5, 0.6), this.M.lampPole); pole.position.set(0, 4.25, 30); g.add(pole);
    const stele = new THREE.Mesh(plane(3.4, 1.6), new THREE.MeshStandardMaterial({ map: signT, emissive: 0xffffff, emissiveMap: signT, emissiveIntensity: 0.35, roughness: 0.5 }));
    stele.position.set(0, 7.6, 30.32); g.add(stele);
    const stele2 = stele.clone(); stele2.position.z = 29.68; stele2.rotation.y = Math.PI; g.add(stele2);
    const price = new THREE.Mesh(box(3.2, 1.1, 0.3), std({ color: 0x0c1218, emissive: 0xffb040, emissiveIntensity: 0.8 })); price.position.set(0, 5.9, 30); g.add(price);
    const cs = new THREE.Mesh(plane(8, 1.5), new THREE.MeshStandardMaterial({ map: signT, roughness: 0.5 })); cs.position.set(canopy.position.x, 6.1, 15.12); g.add(cs);
    const cs2 = cs.clone(); cs2.position.z = -15.12; cs2.rotation.y = Math.PI; g.add(cs2);
    // грузовые стоянки: фуры «отдыхают» (статичные)
    for (let k = 0; k < 2; k++) {
      const tr = this.parkedTruck(rng);
      tr.position.set((rng() < 0.5 ? 12 : -16) + 2, 0, 14 + k * 8);
      tr.rotation.y = Math.PI / 2;
      if (Math.abs(tr.position.x) < 12) g.add(tr);
    }
    g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    this.group.add(g);
    this.gasStations.push({ g, s, side });
  }

  parkedTruck(rng) {
    const g = new THREE.Group();
    const col = [0xe8e8e4, 0x2a4a7a, 0x8a2a22, 0x2a2c30][Math.floor(rng() * 4)];
    const cab = new THREE.Mesh(roundedBox(2.45, 2.9, 2.4, 0.25), std({ color: col, roughness: 0.4, metalness: 0.5 })); cab.position.set(0, 2.0, 0); g.add(cab);
    const trail = new THREE.Mesh(box(2.5, 2.8, 13.6), std({ color: 0xdfe3e6, roughness: 0.6 })); trail.position.set(0, 2.6, -9.2); g.add(trail);
    for (const z of [0.4, -1.2, -13, -11.7]) for (const sx of [-1, 1]) { const w = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.35, 12).rotateZ(Math.PI / 2), this.M.rubber); w.position.set(sx * 1.05, 0.5, z); g.add(w); }
    return g;
  }

  buildOverpasses(main, rng) {
    const p = {};
    const road = this.game.road;
    // путепроводы: бетонный мост поперёк автобана
    const spots = [];
    for (let s = 400; s < main.length; s += 760) {
      const i = main.idx(s)[0];
      if (main.region[i] !== REG.AUTOBAHN || main.lanes[i] < 2) continue;
      let maxc = 0; for (let k = -40; k <= 40; k += 10) maxc = Math.max(maxc, Math.abs(main.at(s + k).curv));
      if (maxc > 0.0015) continue;
      if (road.junctionZones && road.junctionZones.some((j) => Math.abs(road.routeDist ? road.routeDist(main, s, j.s) : s - j.s) < 120)) continue;
      if (main.tunnels.some((t) => s > t.s0 - 150 && s < t.s1 + 150)) continue;
      spots.push(s);
    }
    spots.forEach((s, n) => {
      const q = main.at(s);
      const hw = main.hw[q.i];
      const yaw = Math.atan2(q.tx, q.tz);
      const g = new THREE.Group(); g.position.set(q.x, q.y, q.z); g.rotation.y = yaw;
      const top = 6.4;
      const deck = new THREE.Mesh(roundedBox(hw * 2 + 13, 1.1, 9, 0.2), this.mConcrete); deck.position.y = top; g.add(deck);
      for (const sx of [-1, 1]) {
        const par = new THREE.Mesh(roundedBox(hw * 2 + 13, 1.0, 0.35, 0.08), this.mConcrete); par.position.set(0, top + 1.0, sx * 4.4); g.add(par);
        const rail = new THREE.Mesh(box(hw * 2 + 13, 0.12, 0.12), this.M.guard); rail.position.set(0, top + 1.6, sx * 4.4); g.add(rail);
        // стойки за отбойником
        const ab = hw + 3.6;
        const pier = new THREE.Mesh(roundedBox(1.6, top, 6, 0.2), this.mConcrete); pier.position.set(sx * ab, top / 2 - 0.5, 0); g.add(pier);
        const kerb = new THREE.Mesh(roundedBox(1.8, 1.3, 7, 0.1), this.mConcrete); kerb.position.set(sx * (ab - 0.6), 0.65, 0); kerb.rotation.y = 0; g.add(kerb);
        // насыпь
        const ramp = new THREE.Mesh(new THREE.BoxGeometry(12, 1.2, 9), this.mYard); ramp.position.set(sx * (ab + 6.6), top + 0.1, 0); g.add(ramp);
      }
      // проезжая часть на мосту
      const rd = new THREE.Mesh(box(hw * 2 + 13, 0.1, 6.2), std({ map: this.assets.tex.asphalt, roughness: 0.9, color: 0xb8b8b4 })); rd.position.y = top + 0.6; g.add(rd);
      g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
      this.group.add(g);
    });
    // железнодорожный мост с поездом (2 места)
    this.trains = [];
    for (const s0 of [main.length * 0.21, main.length * 0.63]) {
      let s = s0;
      for (let k = 0; k < 200; k += 20) { const q = main.at(s); if (Math.abs(q.curv) < 0.0012 && main.region[q.i] === REG.AUTOBAHN) break; s += 40; }
      const q = main.at(s);
      const hw = main.hw[q.i];
      const yaw = Math.atan2(q.tx, q.tz);
      const g = new THREE.Group(); g.position.set(q.x, q.y, q.z); g.rotation.y = yaw;
      const top = 7.4;
      const steel = std({ map: this.assets.tex.metalWorn, color: 0x3d4a55, roughness: 0.6, metalness: 0.6 });
      const b = new GeoBuilder();
      const span = hw * 2 + 12;
      b.add(box(span, 0.9, 6), 0, top, 0);
      for (const sz of [-1, 1]) {
        b.add(box(span, 1.6, 0.4), 0, top + 1.6, sz * 3);
        const n = Math.floor(span / 3);
        for (let k = 0; k < n; k++) {
          const x = -span / 2 + (k + 0.5) * span / n;
          b.add(box(0.25, 1.7, 0.25), x, top + 1.0, sz * 2.9);
          b.add(box(2.6, 0.22, 0.22), x, top + 1.0, sz * 2.9, 0, 0, (k % 2 ? 1 : -1) * 0.5);
        }
      }
      b.add(box(span, 0.3, 0.2), 0, top + 2.5, -2.9); b.add(box(span, 0.3, 0.2), 0, top + 2.5, 2.9);
      g.add(new THREE.Mesh(b.build(), steel));
      // шпалы и рельсы
      const sl = new GeoBuilder();
      for (let k = 0; k < span / 0.9; k++) sl.add(box(0.25, 0.12, 2.6), -span / 2 + k * 0.9, top + 0.5, 0);
      g.add(new THREE.Mesh(sl.build(), this.M.sleepers));
      const rl = new GeoBuilder(); rl.add(box(span, 0.16, 0.1), 0, top + 0.62, -0.72); rl.add(box(span, 0.16, 0.1), 0, top + 0.62, 0.72);
      g.add(new THREE.Mesh(rl.build(), this.M.rail));
      for (const sx of [-1, 1]) {
        const ab = hw + 4.2;
        const pier = new THREE.Mesh(roundedBox(2.2, top, 7, 0.2), this.mConcrete); pier.position.set(sx * ab, top / 2 - 0.5, 0); g.add(pier);
        const ramp = new THREE.Mesh(new THREE.BoxGeometry(34, 1.2, 6.2), this.mYard); ramp.position.set(sx * (ab + 18), top + 0.05, 0); g.add(ramp);
      }
      g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
      this.group.add(g);
      // поезд: несколько вагонов, проезжает по расписанию
      const train = new THREE.Group();
      const loco = new THREE.Mesh(roundedBox(4.4, 3.6, 14, 0.6), std({ color: 0x1f4a8a, roughness: 0.45, metalness: 0.4 })); loco.position.set(0, 2.3, 0); train.add(loco);
      const lw = new THREE.Mesh(box(4.0, 1.0, 0.1), std({ color: 0x0c1118, roughness: 0.1, metalness: 0.9 })); lw.position.set(0, 3.1, 7.02); train.add(lw);
      this.trainLightMat = this.trainLightMat || std({ color: 0xfff4dc, emissive: 0xfff0d0, emissiveIntensity: 1.5 });
      for (const sx of [-1, 1]) { const hl = new THREE.Mesh(box(0.5, 0.4, 0.1), this.trainLightMat); hl.position.set(sx * 1.3, 1.6, 7.05); train.add(hl); }
      for (let k = 1; k <= 7; k++) {
        const wg = new THREE.Group();
        const col = k % 3 === 0 ? 0xb02020 : k % 3 === 1 ? 0xe4e6e8 : 0x2a6a4a;
        const w = new THREE.Mesh(roundedBox(4.2, 3.0, 14.6, 0.4), std({ color: k === 4 ? 0xc8a020 : col, roughness: 0.5, metalness: 0.4 })); w.position.y = 2.0; wg.add(w);
        if (k !== 4) for (const sx of [-1, 1]) for (let j = 0; j < 7; j++) { const win = new THREE.Mesh(box(0.05, 0.8, 1.2), this.mWindow); win.position.set(sx * 2.11, 2.6, -6 + j * 2.0); wg.add(win); }
        wg.position.z = -k * 15.4;
        train.add(wg);
      }
      train.traverse((o) => { if (o.isMesh) { o.castShadow = true; } });
      const holder = new THREE.Group(); holder.position.set(q.x, q.y + top + 0.7, q.z); holder.rotation.y = yaw + Math.PI / 2;
      holder.add(train);
      this.group.add(holder);
      this.trains.push({ holder, train, span, dir: rng() < 0.5 ? 1 : -1, t: rng() * 20 });
    }
  }

  buildBillboards(main, rng) {
    const A = this.assets, M = this.M;
    const names = ['AURIGA', 'NORDKAI', 'РЕЙНТОР', 'FJORDVESEN', 'ALPENMOLK', 'KARST'];
    const cols = ['#1f6fb2', '#c8402a', '#17324f', '#2a7a5a', '#d8901a', '#202226'];
    this.billboards = [];
    for (let k = 0; k < 22; k++) {
      const s = 300 + (k + rng() * 0.8) * (main.length - 600) / 22;
      const i = main.idx(s)[0];
      if (main.region[i] !== REG.AUTOBAHN || main.lanes[i] < 2) continue;
      if (main.tunnels.some((t) => s > t.s0 - 200 && s < t.s1 + 200)) continue;
      const q = main.at(s);
      const side = rng() < 0.5 ? 1 : -1;
      const hw = main.hw[q.i];
      const off = side * (hw + 9 + rng() * 6);
      const x = q.x + q.rx * off, z = q.z + q.rz * off;
      const y = this.gy(x, z);
      if (y < 1) continue;
      const g = new THREE.Group(); g.position.set(x, y, z);
      const dirOfTravel = side > 0 ? 1 : -1;
      g.rotation.y = Math.atan2(q.tx, q.tz) + (dirOfTravel > 0 ? Math.PI : 0) + Math.PI * 0.5;
      g.rotation.y = Math.atan2(q.tx * dirOfTravel, q.tz * dirOfTravel) + Math.PI;
      const w = 6, h = 3;
      const c = document.createElement('canvas'); c.width = 512; c.height = 256;
      const cx = c.getContext('2d');
      const n = k % names.length;
      cx.fillStyle = cols[n]; cx.fillRect(0, 0, 512, 256);
      cx.fillStyle = 'rgba(255,255,255,0.14)';
      cx.beginPath(); cx.moveTo(0, 256); cx.lineTo(170, 0); cx.lineTo(250, 0); cx.lineTo(80, 256); cx.fill();
      cx.fillStyle = '#fff'; cx.font = 'bold 92px DejaVu Sans, Arial, sans-serif'; cx.textAlign = 'center'; cx.textBaseline = 'middle';
      cx.fillText(names[n], 256, 110);
      cx.font = '30px DejaVu Sans, Arial, sans-serif'; cx.fillText(['ALLIAGE · 0.24 €', 'LOGISTIK EU', 'ЛОГИСТИКА', 'FRISK LUFT', 'ALPINE QUALITÄT', 'POWER & TORQUE'][n], 256, 196);
      const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
      const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.1 });
      const board = new THREE.Mesh(plane(w, h), mat); board.position.set(0, 4.2, 0.12); g.add(board);
      const back = new THREE.Mesh(roundedBox(w + 0.2, h + 0.2, 0.2, 0.04), M.guardDark); back.position.set(0, 4.2, 0); g.add(back);
      for (const sx of [-1, 1]) { const pole = new THREE.Mesh(box(0.25, 4.2, 0.25), M.guardDark); pole.position.set(sx * 2.2, 2.1, -0.1); g.add(pole); }
      g.traverse((o) => { if (o.isMesh) { o.castShadow = true; } });
      this.group.add(g);
      this.billboards.push(mat);
    }
  }

  buildInterchange(main, s0) {
    // крупная развязка «лист клевера»: четыре петли — дуги асфальта с отбойниками, съезды и въезды с основной дороги
    const p = main.at(s0);
    const hw = main.hw[p.i];
    const yaw = Math.atan2(p.tx, p.tz);
    const g = new THREE.Group(); g.position.set(p.x, p.y, p.z); g.rotation.y = yaw;
    const R = 44;
    const asph = this.game.road.mAsphalt;
    const guard = this.M.guard;
    const loops = [[1, 1], [-1, 1], [1, -1], [-1, -1]];
    for (const [sx, sz] of loops) {
      const n = 26, w = 4.2;
      const pos = [], uv = [], idx = [], posG = [], idxG = [];
      const cx = sx * (hw + 8 + R), cz = sz * (R + 6);
      const a0 = sx > 0 ? (sz > 0 ? Math.PI * 0.5 : 0) : (sz > 0 ? Math.PI : Math.PI * 1.5);
      for (let k = 0; k <= n; k++) {
        const a = a0 + (sx * sz > 0 ? 1 : -1) * (k / n) * Math.PI * 1.45;
        const px = cx + Math.cos(a) * R, pz = cz + Math.sin(a) * R;
        const nx = Math.cos(a), nz = Math.sin(a);
        pos.push(px - nx * w / 2, 0.03 + (k / n) * 0.0, pz - nz * w / 2, px + nx * w / 2, 0.03, pz + nz * w / 2);
        uv.push(0, k * 0.8, 1, k * 0.8);
        if (k > 0) { const a2 = (k - 1) * 2; idx.push(a2, a2 + 1, a2 + 2, a2 + 1, a2 + 3, a2 + 2); }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setAttribute('aTrack', new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3), 1));
      geo.setIndex(idx); geo.computeVertexNormals();
      const m = new THREE.Mesh(geo, asph); m.receiveShadow = true; g.add(m);
      // внешний отбойник петли
      const gb = new GeoBuilder();
      for (let k = 0; k <= n; k += 1) {
        const a = a0 + (sx * sz > 0 ? 1 : -1) * (k / n) * Math.PI * 1.45;
        const px = cx + Math.cos(a) * (R + w / 2 + 0.4), pz = cz + Math.sin(a) * (R + w / 2 + 0.4);
        gb.add(box(0.1, 0.6, 2.6), px, 0.4, pz, 0, -a, 0);
        gb.add(box(0.14, 0.9, 0.14), px + Math.cos(a) * 0.1, 0.4, pz + Math.sin(a) * 0.1, 0, 0, 0);
      }
      g.add(new THREE.Mesh(gb.build(), guard));
      // газон внутри петли и пара деревьев/кустов
      const lawn = new THREE.Mesh(new THREE.CircleGeometry(R - w, 24).rotateX(-Math.PI / 2), this.game.road.mGravel); lawn.position.set(cx, 0.0, cz); g.add(lawn);
    }
    // съезды: трапеции от края проезжей части к петлям
    const sg = new GeoBuilder();
    for (const [sx, sz] of loops) {
      const x0 = sx * hw, z0 = sz * (R * 0.4);
      sg.add(box(12, 0.04, 9), x0 + sx * 6, 0.02, z0);
      sg.add(box(12, 0.04, 9), x0 + sx * 6, 0.02, z0 + sz * 22);
    }
    g.add(new THREE.Mesh(sg.build(), asph));
    g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    this.group.add(g);
    this.interchanges = this.interchanges || [];
    this.interchanges.push({ s: s0, x: p.x, z: p.z });
  }

  // ------------------------------------------------------------------------- Альпы
  buildAlps() {
    const map = this.map, T = this.terrain;
    const rng = mulberry32(707);
    const r = map.alps;
    const p = {};
    // горные шале и хутора вдоль B17 и на альпийском участке магистрали
    const alpineSpots = [];
    for (const route of [r, map.main]) {
      let lastS = -500;
      for (let s = 200; s < route.length - 200; s += 20) {
        const i = route.idx(s)[0];
        if (route.region[i] !== REG.ALPS) continue;
        if (route === r || route.type === 'autobahn') {
          if (s - lastS > 210 + rng() * 260 && !map.isInTunnel(route, s, 60)) { lastS = s; alpineSpots.push({ route, s }); }
        }
      }
    }
    this.alpineRoads = [];
    for (const sp of alpineSpots) {
      const route = sp.route;
      route.at(sp.s, p);
      const hw = route.hw[p.i];
      const side = rng() < 0.5 ? 1 : -1;
      const off = side * (hw + 8 + rng() * 5);
      const x = p.x + p.rx * off, z = p.z + p.rz * off;
      const y = this.gy(x, z);
      if (y < 2) continue;
      const yaw = Math.atan2(p.x - x, p.z - z);
      const n = 1 + Math.floor(rng() * 3);
      for (let k = 0; k < n; k++) {
        const dx = Math.cos(yaw) * (k * 13 + (rng() - 0.5) * 3), dz = -Math.sin(yaw) * (k * 13 + (rng() - 0.5) * 3);
        this.addChalet(x + dx, this.gy(x + dx, z + dz), z + dz, yaw + Math.PI + (rng() - 0.5) * 0.2, rng);
      }
      // сеновал и поленница
      if (rng() < 0.6) {
        const hx = x - Math.sin(yaw) * 10, hz = z - Math.cos(yaw) * 10;
        this.addFarmSimple(hx, hz, yaw + Math.PI);
      }
    }
    // каменная стена и деревянные ограждения на поворотах B17, тоннельная «галерея»
    this.buildAlpineDetails();
    // снежные флажки, указатели высоты
  }

  addChalet(x, y, z, yaw, rng) {
    const w = 8 + rng() * 2, d = 7 + rng() * 1.5, h = 3.2;
    const parts = this.houseParts(w, d, h, this.mPlasterCols[1], this.mWoodDark, { chimney: true, pitch: 0.5 });
    const base = new THREE.Matrix4().makeTranslation(x, y, z).multiply(new THREE.Matrix4().makeRotationY(yaw));
    for (const [geo, mat, m] of parts) this.inst.add(x, z, geo, mat, base.clone().multiply(m));
    // деревянная обшивка верхнего этажа и большой свес балкона
    this.inst.add(x, z, this.boxUVCached(w + 0.1, 1.9, d + 0.1, 0.6), this.mWoodDark, base.clone().multiply(this.mat4(0, h + 0.9, 0)));
    const rng2 = rng;
    const nWin = 3;
    for (const side of [-1, 1]) for (let k = 0; k < nWin; k++) {
      const wx = (k + 0.5) * w / nWin - w / 2;
      this.inst.add(x, z, this.winGeoPlain || (this.winGeoPlain = new THREE.PlaneGeometry(1.0, 1.1)), this.mWindow, base.clone().multiply(this.mat4(wx, 1.5, side * (d / 2 + 0.03), side > 0 ? 0 : Math.PI)), { cast: false });
      this.inst.add(x, z, this.winGeoPlain, this.mWindow, base.clone().multiply(this.mat4(wx, h + 1.0, side * (d / 2 + 0.06), side > 0 ? 0 : Math.PI)), { cast: false });
    }
    if (side0(rng)) {
      const bal = this.balconyGeo || (this.balconyGeo = roundedBox(w + 0.4, 0.14, 1.3, 0.04));
      this.inst.add(x, z, bal, this.mWoodDark, base.clone().multiply(this.mat4(0, h + 0.1, d / 2 + 0.6)));
      const rail = this.balconyRailGeo || (this.balconyRailGeo = (() => { const b = new GeoBuilder(); for (let k = 0; k < 14; k++) b.add(box(0.08, 0.9, 0.05), -w / 2 + k * w / 13, 0.45, 1.2); b.add(box(w, 0.08, 0.08), 0, 0.9, 1.2); return b.build(); })());
      this.inst.add(x, z, rail, this.mWood, base.clone().multiply(this.mat4(0, h + 0.15, d / 2 + 0.6)));
    }
    this.inst.add(x, z, this.doorGeo || (this.doorGeo = new THREE.BoxGeometry(1.05, 2.15, 0.12)), this.mWoodDark, base.clone().multiply(this.mat4(0, 1.08, d / 2 + 0.05)));
  }
  addFarmSimple(x, z, yaw) {
    const y = this.gy(x, z);
    if (y < 2) return;
    const w = 5, d = 6, h = 3.2;
    const parts = this.houseParts(w, d, h, this.mWoodDark, this.mRoofGrey, { chimney: false, pitch: 0.55 });
    const base = new THREE.Matrix4().makeTranslation(x, y, z).multiply(new THREE.Matrix4().makeRotationY(yaw));
    for (const [geo, mat, m] of parts) this.inst.add(x, z, geo, mat, base.clone().multiply(m));
  }
  buildAlpineDetails() {
    // каменная подпорная стена вдоль нижней стороны B17 в некоторых местах и снегозащитные щиты
    const map = this.map;
    const r = map.alps;
    const p = {};
    const wallG = roundedBox(1, 1.4, 1, 0.08);
    const stone = patchGround(std({ map: this.assets.tex.rock, normalMap: this.assets.tex.rockN, roughness: 0.95, color: 0xd8d0c0 }), { snow: 1.2, wet: 0.6, key: 'st' });
    let last = -200;
    for (let s = 200; s < r.length - 200; s += 8) {
      const c = r.at(s, p).curv;
      if (Math.abs(c) > 0.014 && s - last > 60 && !map.isInTunnel(r, s, 30)) {
        last = s;
        const side = c > 0 ? -1 : 1; // внешняя сторона поворота
        const hw = r.hw[p.i];
        for (let k = 0; k < 14; k++) {
          const q = r.at(s + k * 2.2);
          const d = side * (hw + 1.9);
          const x = q.x + q.rx * d, z = q.z + q.rz * d;
          const y = q.y;
          this.inst.add(x, z, wallG, stone, this.mat4(x, y + 0.5, z, Math.atan2(q.tx, q.tz), 0.6, 1, 2.3));
        }
      }
    }
    // снегозащитные заборы на гребнях (короткие участки)
    const fenceG = (() => { const b = new GeoBuilder(); for (let k = 0; k < 10; k++) b.add(box(0.14, 2.2, 0.1), 0, 1.1, -4.5 + k); b.add(box(0.08, 0.2, 10), 0.1, 1.9, 0); b.add(box(0.08, 0.2, 10), 0.1, 1.0, 0); return b.build(); })();
    for (let s = 500; s < r.length - 500; s += 520) {
      const q = r.at(s);
      if (map.isInTunnel(r, s, 60)) continue;
      const x = q.x - q.rx * 14, z = q.z - q.rz * 14;
      const y = this.gy(x, z);
      this.inst.add(x, z, fenceG, this.mWoodDark, this.mat4(x, y, z, Math.atan2(q.tx, q.tz)));
    }
  }

  // ------------------------------------------------------------------------- фьорд
  buildFjord() {
    const map = this.map, T = this.terrain;
    const rng = mulberry32(808);
    const r = map.fjord;
    const p = {};
    // скалистый остров и дальний берег — пейзаж; вдоль дороги: красные деревянные дома, причалы, лодки
    let lastS = -100;
    for (let s = 200; s < r.length - 200; s += 16) {
      if (s - lastS < 70 + rng() * 90) continue;
      const q = r.at(s, p);
      if (map.isInTunnel(r, s, 30)) continue;
      lastS = s;
      const hw = r.hw[q.i];
      const side = rng() < 0.75 ? 1 : -1; // со стороны воды
      const off = side * (hw + 7 + rng() * 5);
      const x = q.x + q.rx * off, z = q.z + q.rz * off;
      const y = this.gy(x, z);
      if (y < 0.9) continue;
      if (this.isOnViaduct(r, s)) continue;
      const yaw = Math.atan2(q.x - x, q.z - z);
      this.addNordicHouse(x, y, z, yaw + Math.PI + (rng() - 0.5) * 0.3, rng);
      // причал к воде
      const shore = fjordShoreZ(x);
      if (rng() < 0.5 && shore - z > -30 && shore - z < 90) {
        const dz = shore - z + 22;
        const pz = z + dz;
        this.addPier(x, pz, rng);
      }
    }
    // фьорд: паром/рыбацкие лодки на воде и бакены
    this.boats = [];
    for (let k = 0; k < 9; k++) {
      const x = 1300 + rng() * 2300, zz = fjordShoreZ(x) + 60 + rng() * 500;
      if (Math.abs(zz - 1700) < 250 && x > 2600) continue;
      if (x > portShoreX(zz) - 20) continue;
      this.addBoat(x, zz, rng);
    }
    this.buildFjordShoreDetails();
  }

  isOnViaduct(r, s) { for (const v of r.viaducts) if (s > v.s0 - 12 && s < v.s1 + 12) return true; return false; }

  addNordicHouse(x, y, z, yaw, rng) {
    const w = 6.5 + rng() * 2, d = 6 + rng() * 1.4, h = 4.2 + rng() * 1.2;
    const red = [0x8a2a22, 0xa83226, 0xe4e4dc, 0xd8c8a8, 0x2f4a5e, 0xb07a3a][Math.floor(rng() * 6)];
    const wallM = this.nordicMats || (this.nordicMats = {});
    const key = String(red);
    if (!wallM[key]) wallM[key] = patchGround(std({ map: this.assets.tex.wood, normalMap: this.assets.tex.woodN, roughness: 0.85, color: red }), { snow: 1.0, wet: 0.8, key: 'nd' + key });
    const roofM = this.mRoofGrey;
    const parts = this.houseParts(w, d, h, wallM[key], roofM, { chimney: true, pitch: 0.78 });
    const base = new THREE.Matrix4().makeTranslation(x, y, z).multiply(new THREE.Matrix4().makeRotationY(yaw));
    for (const [geo, mat, m] of parts) this.inst.add(x, z, geo, mat, base.clone().multiply(m));
    for (const side of [-1, 1]) for (let f = 0; f < 2; f++) for (let k = 0; k < 2; k++) {
      const wx = (k + 0.5) * w / 2 - w / 2;
      this.inst.add(x, z, this.winGeoPlain || (this.winGeoPlain = new THREE.PlaneGeometry(1.0, 1.1)), this.mWindow, base.clone().multiply(this.mat4(wx, 1.4 + f * 2.0, side * (d / 2 + 0.03), side > 0 ? 0 : Math.PI)), { cast: false });
    }
    this.inst.add(x, z, this.doorGeo || (this.doorGeo = new THREE.BoxGeometry(1.05, 2.15, 0.12)), this.mPlasterCols[0], base.clone().multiply(this.mat4(0.2, 1.08, d / 2 + 0.05)));
  }

  addPier(x, z, rng) {
    const len = 14;
    const g = new GeoBuilder();
    g.add(box(2.6, 0.2, len), 0, 0.0, 0);
    for (let k = 0; k < 4; k++) for (const sx of [-1, 1]) g.add(cyl(0.14, 0.14, 3.4, 6), sx * 1.2, -1.4, -len / 2 + 1 + k * (len - 2) / 3);
    this.pierGeo = this.pierGeo || null;
    const m = new THREE.Matrix4().makeTranslation(x, 0.9, z);
    this.inst.add(x, z, g.build(), this.mWood, m);
  }

  addBoat(x, z, rng) {
    const g = new THREE.Group(); g.position.set(x, 0, z);
    const col = [0xf0f0ea, 0x2a5a8a, 0xb02a22, 0xe8c030][Math.floor(rng() * 4)];
    const hull = new THREE.Mesh(roundedBox(3.2, 1.4, 9, 0.5), std({ color: col, roughness: 0.45, metalness: 0.2 })); hull.position.y = 0.4; g.add(hull);
    const cab = new THREE.Mesh(roundedBox(2.2, 1.6, 3, 0.3), std({ color: 0xf0f0ea, roughness: 0.5 })); cab.position.set(0, 1.8, -0.6); g.add(cab);
    const win = new THREE.Mesh(box(1.9, 0.6, 0.1), std({ color: 0x0c1118, roughness: 0.1, metalness: 0.9 })); win.position.set(0, 2.1, 0.92); g.add(win);
    const mast = new THREE.Mesh(box(0.1, 4, 0.1), this.M.steel); mast.position.set(0, 4.0, -0.6); g.add(mast);
    g.rotation.y = rng() * 6.28;
    g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    this.group.add(g);
    this.boats.push({ g, baseY: 0, ph: rng() * 6.28 });
  }

  buildFjordShoreDetails() {
    // бакены, плавучие буи и редкие камни у воды
    const rng = mulberry32(909);
    const buoy = new THREE.ConeGeometry(0.7, 2.2, 10).translate(0, 0.6, 0);
    const buoyM = [std({ color: 0xc82a22, roughness: 0.5 }), std({ color: 0x1f6a3a, roughness: 0.5 })];
    for (let k = 0; k < 22; k++) {
      const x = 1100 + rng() * 2100, z = fjordShoreZ(x) + 30 + rng() * 300;
      if (x > portShoreX(z) - 30) continue;
      this.inst.add(x, z, buoy, buoyM[k % 2], this.mat4(x, 0.1, z, 0));
    }
    // противоположный (южный) берег фьорда — низкие острова и скалы на горизонте
    const rockG = new THREE.IcosahedronGeometry(1, 1);
    const rockM = patchGround(std({ map: this.assets.tex.rock, normalMap: this.assets.tex.rockN, roughness: 0.95, color: 0xb8b4ac }), { snow: 1.1, wet: 0.9, key: 'fr' });
    for (let k = 0; k < 26; k++) {
      const x = 1000 + rng() * 2600, z = 2600 + rng() * 1400;
      const s = 50 + rng() * 170;
      this.inst.add(x, z, rockG, rockM, this.mat4(x, -s * 0.12, z, rng() * 6.28, s, s * (0.5 + rng() * 0.6), s * (0.7 + rng() * 0.5)), { cast: false, receive: false });
    }
  }

  // ------------------------------------------------------------------------- автобан у воды/деревни: берег, река
  buildRiverside() {
    // небольшая река/канал у деревни и мост через неё на деревенской дороге — декоративный пейзаж
  }

  // ------------------------------------------------------------------------- люди
  buildPeople() {
    this.people = [];
    const spots = this.peopleSpots || [];
    const rng = mulberry32(1111);
    const cloth = [0x2a3a5a, 0x8a3a2a, 0x3a5a3a, 0xd8d8d0, 0x5a4a6a, 0x2a2c30, 0xb08a3a];
    const skin = std({ color: 0xc99a78, roughness: 0.6 });
    const hairM = std({ color: 0x2a211b, roughness: 0.9 });
    const n = Math.min(12, spots.length);
    for (let k = 0; k < n; k++) {
      const sp = spots[Math.floor(k * spots.length / n)];
      const g = new THREE.Group();
      const c = std({ color: cloth[k % cloth.length], roughness: 0.9 });
      const legs = std({ color: k % 2 ? 0x1c2230 : 0x3a3630, roughness: 0.9 });
      const body = new THREE.Mesh(roundedBox(0.42, 0.62, 0.26, 0.1), c); body.position.y = 1.18; g.add(body);
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.125, 10, 8), skin); head.position.y = 1.66; g.add(head);
      const hair = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.55), hairM); hair.position.y = 1.69; g.add(hair);
      const armL = new THREE.Group(); const armR = new THREE.Group();
      for (const [a, sx] of [[armL, -1], [armR, 1]]) {
        const m = new THREE.Mesh(box(0.11, 0.6, 0.13), c); m.position.y = -0.3; a.add(m);
        a.position.set(sx * 0.28, 1.46, 0); g.add(a);
      }
      const legL = new THREE.Group(); const legR = new THREE.Group();
      for (const [a, sx] of [[legL, -1], [legR, 1]]) {
        const m = new THREE.Mesh(box(0.15, 0.9, 0.17), legs); m.position.y = -0.45; a.add(m);
        const foot = new THREE.Mesh(box(0.16, 0.1, 0.26), this.M.black); foot.position.set(0, -0.88, 0.04); a.add(foot);
        a.position.set(sx * 0.11, 0.95, 0); g.add(a);
      }
      g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
      const y = this.gy(sp.x, sp.z);
      g.position.set(sp.x, y, sp.z);
      this.group.add(g);
      this.people.push({ g, armL, armR, legL, legR, x0: sp.x, z0: sp.z, ang: rng() * 6.28, dir: rng() < 0.5 ? 1 : -1, sp: 1.0 + rng() * 0.4, r: 2 + rng() * 5, ph: rng() * 6.28 });
    }
  }

  // ------------------------------------------------------------------------- кадр
  update(dt, ctx) {
    const t = ctx.time;
    const cam = ctx.camera.position;
    const night = ctx.night || 0;
    // ветряки
    for (const tb of this.turbines) {
      const d = Math.hypot(tb.g.position.x - cam.x, tb.g.position.z - cam.z);
      tb.g.visible = d < 1900;
      if (tb.g.visible) tb.rotor.rotation.z = -(tb.ph + t * tb.sp);
    }
    // краны порта
    for (const c of this.cranes) {
      const d = Math.hypot(c.x - cam.x, c.z - cam.z);
      c.g.visible = d < 1300;
      if (!c.g.visible) continue;
      const u = (t * 0.05 + c.ph) % 1;
      const swing = 0.5 + 0.5 * Math.sin(t * 0.21 + c.ph);
      c.trolley.position.x = 5 + swing * 28;
      const drop = 3 + 9 * (0.5 + 0.5 * Math.sin(t * 0.33 + c.ph * 2));
      c.spreader.position.y = -drop;
      c.spreader.visible = Math.sin(t * 0.17 + c.ph) > -0.6;
      c.ropeM.position.y = -drop / 2 - 0.5; c.ropeM.scale.y = Math.max(0.1, drop);
    }
    for (const c of this.mobileCranes) {
      c.g.visible = Math.hypot(c.g.position.x - cam.x, c.g.position.z - cam.z) < 800;
      if (!c.g.visible) continue;
      c.hookG.position.y = c.baseY - 4 + 4 * Math.sin(t * 0.4 + c.ph);
      c.hookG.position.x = 7.6 + 1.5 * Math.sin(t * 0.23 + c.ph);
      c.rope.scale.y = 1;
    }
    // корабли слегка качаются, огни иллюминаторов ночью
    for (const s of this.ships) {
      s.g.position.y = s.baseY + Math.sin(t * 0.7 + s.ph) * 0.12;
      s.g.rotation.z = Math.sin(t * 0.5 + s.ph) * 0.006;
      s.win.material.emissiveIntensity = night * 1.5;
    }
    if (this.tug) {
      this.tug.a += dt * 0.012;
      this.tug.g.position.x = this.tug.cx + Math.cos(this.tug.a) * 60;
      this.tug.g.position.z = this.tug.cz + Math.sin(this.tug.a) * 40;
      this.tug.g.position.y = Math.sin(t * 1.1) * 0.1;
      this.tug.g.rotation.y = -this.tug.a + Math.PI / 2;
    }
    for (const b of this.boats) { b.g.position.y = b.baseY + Math.sin(t * 1.2 + b.ph) * 0.1; b.g.rotation.z = Math.sin(t * 0.9 + b.ph) * 0.04; }
    // поезда
    for (const tr of this.trains) {
      const d = Math.hypot(tr.holder.position.x - cam.x, tr.holder.position.z - cam.z);
      tr.holder.visible = d < 1500;
      if (!tr.holder.visible) continue;
      // цикл: поезд проезжает раз в ~50 секунд
      const period = 46;
      const u = (tr.t + t) % period;
      const speed = 17;
      const z = (u * speed - tr.span - 130) * tr.dir * -1;
      tr.train.position.z = z;
      tr.train.visible = z < tr.span + 140 && z > -tr.span - 260;
    }
    // люди гуляют
    for (const pp of this.people) {
      const d = Math.hypot(pp.x0 - cam.x, pp.z0 - cam.z);
      pp.g.visible = d < 260;
      if (!pp.g.visible) continue;
      const walk = Math.sin(t * 0.12 + pp.ph) > -0.3;
      pp.ang += dt * (walk ? pp.sp * 0.12 * pp.dir : 0);
      const x = pp.x0 + Math.cos(pp.ang) * pp.r, z = pp.z0 + Math.sin(pp.ang) * pp.r * 0.3;
      const gy = this.gy(x, z);
      pp.g.position.set(x, gy, z);
      pp.g.rotation.y = -pp.ang + (pp.dir > 0 ? -Math.PI / 2 : Math.PI / 2);
      const sw = walk ? Math.sin(t * 5.5 + pp.ph) * 0.5 : 0;
      pp.legL.rotation.x = sw; pp.legR.rotation.x = -sw;
      pp.armL.rotation.x = -sw * 0.7; pp.armR.rotation.x = sw * 0.7;
      pp.g.position.y = gy + (walk ? Math.abs(Math.sin(t * 5.5 + pp.ph)) * 0.03 : 0);
    }
    // ночью светятся вывески, фонари у церкви, иллюминаторы
    const lampOn = ctx.lampOn || 0;
    if (this.churchWinMat) this.churchWinMat.emissiveIntensity = lampOn * 0.8;
    if (this.gasCanopyLight) this.gasCanopyLight.emissiveIntensity = 0.4 + lampOn * 1.6;
    for (const m of this.billboards || []) m.emissiveIntensity = 0.06 + lampOn * 0.5;
    if (this.vLampGlass) this.vLampGlass.emissive = new THREE.Color(0xffd9a0);
    this.vLampOn = lampOn;
  }
}

function side0(rng) { return rng() < 0.75; }
function boxUV(w, h, d, scale) {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv, pos = g.attributes.position, nor = g.attributes.normal;
  for (let i = 0; i < uv.count; i++) {
    const nx = Math.abs(nor.getX(i)), ny = Math.abs(nor.getY(i));
    let u, v;
    if (ny > 0.5) { u = pos.getX(i); v = pos.getZ(i); } else if (nx > 0.5) { u = pos.getZ(i); v = pos.getY(i); } else { u = pos.getX(i); v = pos.getY(i); }
    uv.setXY(i, u * scale, v * scale);
  }
  return g;
}

Object.assign(EH, { WorldBuilder });
})();

// ===== nav.js =====
(function(){
// Навигация: маршрут по дорожной сети, подсказки манёвров, мини-карта и экран карты, простые рейсы.
const { clamp, lerp, wrapAngle, formatDist, mulberry32 } = EH;
const { REGION_NAMES, REG } = EH;
class Navigation {
  constructor(game) {
    this.game = game;
    this.dest = null;        // {routeId, s, dir, name}
    this.routeInfo = null;   // список участков: {route, s0, dir, len}
    this.remaining = 0;
    this.next = null;        // {text, arrow:'left'|'right'|'straight', dist}
    this.offRoute = false;
    this.jobs = [];
    this.currentJob = null;
    this.compassMode = false;
    this.mapCanvas = document.createElement('canvas');
    this.mapScale = 0.06; // пикс/м
  }

  init() {
    const map = this.game.map;
    this.buildJobs();
    this.renderBaseMap();
  }

  // ------------------------------------------------------------------ рейсы (простые заказы)
  buildJobs() {
    const map = this.game.map;
    const mk = (from, to, cargo, trailer, dist) => ({ from, to, cargo, trailer, dist, id: cargo });
    const loc = (id) => map.locations.find((l) => l.id === id);
    this.locations = map.locations.filter((l) => l.id !== 'crash');
    // рейсы от каждой стартовой точки и дальше по кругу (погрузка → выгрузка)
    const order = ['autobahn', 'alps', 'fjord', 'port', 'village', 'hamlet'];
    const names = ['Строительные материалы', 'Контейнер с оборудованием', 'Молочная продукция (цистерна)', 'Пиломатериалы', 'Запчасти, 20 палет', 'Оборудование для порта'];
    const trailers = ['curtain', 'container', 'tanker', 'curtain', 'curtain', 'flatbed'];
    const pays = [1260, 1480, 1720, 1190, 980, 1380];
    this.jobs = order.map((from, i) => ({ from, to: order[(i + 1) % order.length], cargo: names[i], trailer: trailers[i], pay: pays[i] }));
    this.jobIndex = 0;
    this.delivered = 0;
    this.earned = 0;
  }

  jobStart(job) {
    const map = this.game.map;
    this.currentJob = { ...job, state: 'pickup', t: 0, time: 0, startOdo: this.game.sim.odo };
    const from = map.locations.find((l) => l.id === job.from), to = map.locations.find((l) => l.id === job.to);
    this.currentJob.fromLoc = from; this.currentJob.toLoc = to;
    this.setDestination({ routeId: from.route, s: from.s, dir: from.dir, name: 'Погрузка: ' + from.name });
  }

  // ------------------------------------------------------------------ построение маршрута
  setDestination(dest) {
    this.dest = dest;
    this.rebuild();
  }

  // кратчайший путь по кольцу: возвращает {dir, dist}
  mainDirTo(route, sFrom, dirFrom, sTo) {
    const main = this.game.map.main;
    let a = sFrom, b = sTo;
    // если обе точки на кольце — едем в сторону кратчайшего пути; если дорога не кольцевая — через примыкание
    if (route.loop) {
      let d1 = ((b - a) % main.length + main.length) % main.length; // движение по +s
      let d2 = main.length - d1;                                      // по -s
      return d1 <= d2 ? { dir: 1, dist: d1 } : { dir: -1, dist: d2 };
    }
    const j = this.game.map.routes.find((q) => q.id === route.id).junctions[0];
    const sj = j.s;
    // выезжаем к примыканию в ближайшем направлении
    const distToJ = sFrom; // примыкание в s=0
    let d1 = ((b - sj) % main.length + main.length) % main.length;
    let d2 = main.length - d1;
    if (d1 <= d2) return { dir: 1, dist: distToJ + d1, exitDir: -1 }; else return { dir: -1, dist: distToJ + d2, exitDir: -1 };
  }

  rebuild() {
    const g = this.game, truck = g.truck, map = g.map;
    if (!this.dest || !truck) { this.routeInfo = null; return; }
    const destRoute = map.routeById(this.dest.routeId);
    const cur = truck.route;
    const segs = [];
    const d = this.dest;
    const add = (route, s0, s1, dir, name) => {
      let len;
      if (route.loop) { len = dir > 0 ? ((s1 - s0) % route.length + route.length) % route.length : ((s0 - s1) % route.length + route.length) % route.length; }
      else len = Math.abs(s1 - s0);
      if (len < 3) return;
      segs.push({ route, s0, s1, dir, len, name });
    };
    if (cur === destRoute) {
      if (cur.loop) {
        const r = this.mainDirTo(cur, truck.routeS, truck.dir, d.s);
        add(cur, truck.routeS, d.s, r.dir, null);
      } else {
        add(cur, truck.routeS, d.s, d.s >= truck.routeS ? 1 : -1, null);
      }
    } else if (!cur.loop && !destRoute.loop) {
      // две примыкающие дороги: через кольцо
      const jA = cur.junctions[0].s, jB = destRoute.junctions[0].s;
      const exitDir = truck.routeS < cur.length / 2 ? -1 : 1;
      add(cur, truck.routeS, exitDir < 0 ? 0 : cur.length, exitDir, 'Выезд на магистраль');
      const m = this.mainDirTo(map.main, jA, 1, jB);
      add(map.main, jA, jB, m.dir, 'Магистраль');
      add(destRoute, 0, d.s, 1, 'Съезд: ' + destRoute.name);
    } else if (!cur.loop) {
      // с примыкающей дороги на кольцо
      const jA = cur.junctions[0].s;
      const exitDir = truck.routeS < cur.length / 2 ? -1 : 1;
      add(cur, truck.routeS, exitDir < 0 ? 0 : cur.length, exitDir, 'Выезд на магистраль');
      const m = this.mainDirTo(map.main, jA, 1, d.s);
      add(map.main, jA, d.s, m.dir, null);
    } else if (!destRoute.loop) {
      // с кольца на примыкающую дорогу
      const jB = destRoute.junctions[0].s;
      const m = this.mainDirTo(cur, truck.routeS, truck.dir, jB);
      add(cur, truck.routeS, jB, m.dir, 'Магистраль');
      add(destRoute, 0, d.s, 1, 'Съезд: ' + destRoute.name);
    }
    this.routeInfo = segs;
    this.offRoute = false;
  }

  update(dt) {
    const g = this.game, truck = g.truck;
    if (!truck) return;
    this.timer = (this.timer || 0) - dt;
    if (this.timer > 0) return;
    this.timer = 0.2;
    if (!this.dest) { this.next = null; return; }
    // проверка: игрок на маршруте?
    const onSeg = this.routeInfo && this.routeInfo.find((sg) => sg.route === truck.route && sg.dir === truck.dir && this.inSeg(sg, truck.routeS));
    if (!onSeg) { this.rebuild(); this.offRoute = true; } else this.offRoute = false;
    if (!this.routeInfo) return;
    let rem = 0, next = null;
    for (let k = 0; k < this.routeInfo.length; k++) {
      const sg = this.routeInfo[k];
      let d;
      if (sg.route === truck.route) {
        d = sg.dir > 0 ? sg.s1 - truck.routeS : truck.routeS - sg.s1;
        if (sg.route.loop) d = ((d % sg.route.length) + sg.route.length) % sg.route.length;
        else d = Math.max(0, d);
        if (!this.inSeg(sg, truck.routeS) && k === 0 && this.routeInfo.length > 1) d = sg.len;
      } else d = sg.len;
      if (d < 0) d = 0;
      rem += d;
      if (!next && sg.name) next = { text: sg.name + ' · ' + formatDist(rem), dist: rem, arrow: k === 0 && !sg.name ? 'straight' : 'right' };
      if (!next && k === this.routeInfo.length - 1) next = { text: this.dest.name + ' · ' + formatDist(rem), dist: rem, arrow: 'flag' };
    }
    this.remaining = rem;
    this.next = next;
    // прибытие
    const dd = Math.hypot(truck.pos.x - this.destPos().x, truck.pos.z - this.destPos().z);
    this.atDest = dd < 60;
    if (this.currentJob) this.updateJob(dd, dt);
  }

  inSeg(sg, s) {
    if (sg.route.loop) {
      let d = sg.dir > 0 ? s - sg.s0 : sg.s0 - s;
      d = ((d % sg.route.length) + sg.route.length) % sg.route.length;
      return d <= sg.len + 5;
    }
    const lo = Math.min(sg.s0, sg.s1), hi = Math.max(sg.s0, sg.s1);
    return s >= lo - 3 && s <= hi + 3;
  }

  destPos() {
    const d = this.dest;
    const r = this.game.map.routeById(d.routeId);
    return r.at(d.s);
  }

  updateJob(dist, dt) {
    const job = this.currentJob;
    const g = this.game;
    job.time += dt;
    const stopped = Math.abs(g.sim.speed) < 0.5;
    if (dist < 90 && stopped && job.state !== 'done') {
      job.t += dt;
      if (job.t > 3.0) {
        job.t = 0;
        if (job.state === 'pickup') {
          job.state = 'deliver';
          g.onJobPickup && g.onJobPickup(job);
          const to = job.toLoc;
          this.setDestination({ routeId: to.route, s: to.s, dir: to.dir, name: 'Выгрузка: ' + to.name });
        } else if (job.state === 'deliver') {
          job.state = 'done';
          this.delivered++; this.earned += job.pay;
          g.onJobDone && g.onJobDone(job);
          this.currentJob = null; this.dest = null; this.routeInfo = null; this.next = null;
        }
      }
    } else job.t = Math.max(0, job.t - dt * 0.5);
  }

  statusLine() {
    if (!this.dest) return this.currentJob ? '' : 'Свободная езда';
    const km = this.remaining / 1000;
    const eta = this.game.weather ? this.game.weather.hour + km / 62 * 60 : 0;
    const hh = Math.floor(eta) % 24, mm = Math.floor((eta % 1) * 60);
    return 'Остаток ' + formatDist(this.remaining) + ' · ' + (hh < 10 ? '0' : '') + hh + ':' + (mm < 10 ? '0' : '') + mm;
  }

  // ------------------------------------------------------------------ отрисовка карт
  renderBaseMap() {
    const map = this.game.map;
    const c = this.base = document.createElement('canvas');
    // границы мира
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (const r of map.routes) for (let i = 0; i < r.N; i += 10) { x0 = Math.min(x0, r.x[i]); x1 = Math.max(x1, r.x[i]); z0 = Math.min(z0, r.z[i]); z1 = Math.max(z1, r.z[i]); }
    const pad = 500;
    this.bounds = { x0: x0 - pad, x1: x1 + pad, z0: z0 - pad, z1: z1 + pad };
    const sc = this.mapScale;
    c.width = Math.ceil((this.bounds.x1 - this.bounds.x0) * sc);
    c.height = Math.ceil((this.bounds.z1 - this.bounds.z0) * sc);
    const x = c.getContext('2d');
    this.drawWorld(x, sc, this.bounds.x0, this.bounds.z0, { detail: true });
  }

  // рисует мир (вода, рельеф по тону, дороги) в контексте: мировая точка (wx,wz) -> ((wx-ox)*scale, (wz-oz)*scale)
  drawWorld(x, scale, ox, oz, opts = {}) {
    const g = this.game, map = g.map, terrain = g.terrain;
    const W = x.canvas.width, H = x.canvas.height;
    const px = (wx) => (wx - ox) * scale, pz = (wz) => (wz - oz) * scale;
    // фон: суша по регионам (грубая раскраска по сетке)
    const step = opts.detail ? 40 : Math.max(12, 60 / scale);
    if (opts.fill !== false) {
      x.fillStyle = '#2a3a2c'; x.fillRect(0, 0, W, H);
      for (let py = 0; py < H; py += step * scale) for (let pxx = 0; pxx < W; pxx += step * scale) {
        const wx = ox + pxx / scale, wz = oz + py / scale;
        const h = terrain.sample(wx, wz);
        let col;
        if (h < 0.2) col = '#27465a';
        else {
          const reg = terrain.regionAt(wx, wz);
          if (reg === REG.ALPS) col = h > 200 ? '#8f96a0' : h > 110 ? '#4e5a4e' : '#3a4a38';
          else if (reg === REG.FJORD) col = h < 3 ? '#5a6a4a' : '#34452f';
          else if (reg === REG.PORT) col = '#4a4a4c';
          else if (reg === REG.VILLAGE) col = '#4b5a36';
          else col = '#35462f';
        }
        x.fillStyle = col;
        x.fillRect(pxx, py, step * scale + 1, step * scale + 1);
      }
    }
    // дороги
    for (const r of map.routes) {
      x.lineCap = 'round'; x.lineJoin = 'round';
      const widthM = r.type === 'autobahn' ? 9 : r.type === 'port' ? 8 : 6;
      x.strokeStyle = '#15171a'; x.lineWidth = Math.max(1.5, (widthM + 4) * scale);
      x.beginPath();
      for (let i = 0; i < r.N; i += 4) { const X = px(r.x[i]), Z = pz(r.z[i]); if (i === 0) x.moveTo(X, Z); else x.lineTo(X, Z); }
      if (r.loop) x.closePath();
      x.stroke();
      x.strokeStyle = r.type === 'autobahn' ? '#e8c060' : r.type === 'port' ? '#c8c8c0' : '#d8d8d0';
      x.lineWidth = Math.max(0.8, widthM * scale);
      x.stroke();
    }
    // населённые пункты и объекты
    x.font = `${Math.max(9, 150 * scale)}px DejaVu Sans, Arial, sans-serif`;
    x.textAlign = 'center';
    const locs = this.locationMarkers();
    for (const l of locs) {
      const X = px(l.x), Z = pz(l.z);
      if (X < -50 || Z < -50 || X > W + 50 || Z > H + 50) continue;
      x.fillStyle = l.color;
      x.beginPath(); x.arc(X, Z, Math.max(3, 90 * scale), 0, Math.PI * 2); x.fill();
      if (opts.labels !== false) { x.fillStyle = '#fff'; x.strokeStyle = 'rgba(0,0,0,0.7)'; x.lineWidth = 3; x.strokeText(l.name, X, Z - Math.max(6, 150 * scale)); x.fillText(l.name, X, Z - Math.max(6, 150 * scale)); }
    }
  }

  locationMarkers() {
    const map = this.game.map;
    const out = [];
    const vp = map.village.at(map.village.length * 0.5);
    out.push({ x: vp.x, z: vp.z, name: 'Дорфбрюк', color: '#ffb060' });
    const pp = map.port.at(map.port.length * 0.8);
    out.push({ x: pp.x, z: pp.z, name: 'Порт Нордкай', color: '#60b0ff' });
    const ap = map.alps.at(map.alps.length * 0.55);
    out.push({ x: ap.x, z: ap.z, name: 'Альпы', color: '#e8e8f0' });
    const fp = map.fjord.at(map.fjord.length * 0.5);
    out.push({ x: fp.x, z: fp.z, name: 'Фьорд Нордвик', color: '#70d0e0' });
    const t = map.zones.find((z) => z.type === 'start');
    const sp = map.main.at(t.s);
    out.push({ x: sp.x, z: sp.z, name: 'Грузовой двор', color: '#ffd040' });
    return out;
  }

  // мини-карта: канвас нужного размера, в центре — грузовик; курс вверх
  renderMapCanvas(W, H, opts = {}) {
    const g = this.game, truck = g.truck, map = g.map;
    const c = this.tmpCanvas || (this.tmpCanvas = document.createElement('canvas'));
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
    const x = c.getContext('2d');
    const range = opts.range || 520; // метров в ширину
    const scale = W / (range * 2);
    x.save();
    x.fillStyle = '#16201a';
    x.fillRect(0, 0, W, H);
    x.translate(W / 2, H / 2);
    const northUp = !!opts.northUp;
    const yaw = truck.sim.yaw;
    if (!northUp) x.rotate(yaw - Math.PI); // курс вверх
    const ox = truck.pos.x, oz = truck.pos.z;
    x.translate(0, northUp ? 0 : H * 0.18);
    this.drawWorld(x, scale, ox, oz, { detail: false, labels: false });
    // маршрут
    if (this.routeInfo) {
      x.strokeStyle = '#3aa0ff'; x.lineWidth = Math.max(3, 2.5 * scale * 40); x.lineCap = 'round'; x.lineJoin = 'round';
      x.beginPath();
      let started = false;
      const segList = this.routeInfo;
      for (let k = 0; k < segList.length; k++) {
        const sg = segList[k];
        const stepS = 12;
        const n = Math.ceil(sg.len / stepS);
        for (let i = 0; i <= n; i++) {
          let s = sg.s0 + sg.dir * (i / n) * sg.len;
          if (sg.route.loop) s = ((s % sg.route.length) + sg.route.length) % sg.route.length;
          const p = sg.route.at(s);
          const X = (p.x - ox) * scale, Z = (p.z - oz) * scale;
          if (!started) { x.moveTo(X, Z); started = true; } else x.lineTo(X, Z);
        }
      }
      x.stroke();
    }
    // цель
    if (this.dest) {
      const dp = this.destPos();
      const X = (dp.x - ox) * scale, Z = (dp.z - oz) * scale;
      x.fillStyle = '#ff5040';
      x.beginPath(); x.arc(X, Z, Math.max(5, 30 * scale), 0, Math.PI * 2); x.fill();
      x.strokeStyle = '#fff'; x.lineWidth = 2; x.stroke();
    }
    x.restore();
    // значок грузовика
    x.save();
    x.translate(W / 2, H / 2 + (northUp ? 0 : H * 0.18));
    if (northUp) x.rotate(yaw - Math.PI);
    x.fillStyle = '#fff'; x.strokeStyle = '#103060'; x.lineWidth = 2;
    x.beginPath(); x.moveTo(0, -11); x.lineTo(8, 9); x.lineTo(0, 4); x.lineTo(-8, 9); x.closePath(); x.fill(); x.stroke();
    x.restore();
    return c;
  }

  // большая карта (экран карты): весь мир
  renderFullMap(c) {
    const g = this.game, truck = g.truck;
    const x = c.getContext('2d');
    const W = c.width, H = c.height;
    const b = this.bounds;
    const scale = Math.min(W / (b.x1 - b.x0), H / (b.z1 - b.z0)) * 0.98;
    const ox = b.x0 - (W / scale - (b.x1 - b.x0)) / 2, oz = b.z0 - (H / scale - (b.z1 - b.z0)) / 2;
    x.fillStyle = '#16201a'; x.fillRect(0, 0, W, H);
    this.drawWorld(x, scale, ox, oz, { detail: true });
    // маршрут
    if (this.routeInfo) {
      x.strokeStyle = '#3aa0ff'; x.lineWidth = 4; x.lineJoin = 'round'; x.lineCap = 'round';
      x.beginPath();
      let started = false;
      for (const sg of this.routeInfo) {
        const n = Math.ceil(sg.len / 30);
        for (let i = 0; i <= n; i++) {
          let s = sg.s0 + sg.dir * (i / n) * sg.len;
          if (sg.route.loop) s = ((s % sg.route.length) + sg.route.length) % sg.route.length;
          const p = sg.route.at(s);
          const X = (p.x - ox) * scale, Z = (p.z - oz) * scale;
          if (!started) { x.moveTo(X, Z); started = true; } else x.lineTo(X, Z);
        }
      }
      x.stroke();
    }
    if (this.dest) {
      const dp = this.destPos();
      x.fillStyle = '#ff5040'; x.strokeStyle = '#fff'; x.lineWidth = 2;
      x.beginPath(); x.arc((dp.x - ox) * scale, (dp.z - oz) * scale, 7, 0, Math.PI * 2); x.fill(); x.stroke();
    }
    // грузовик
    x.save();
    x.translate((truck.pos.x - ox) * scale, (truck.pos.z - oz) * scale);
    x.rotate(Math.PI - truck.sim.yaw);
    x.fillStyle = '#fff'; x.strokeStyle = '#103060'; x.lineWidth = 2;
    x.beginPath(); x.moveTo(0, -12); x.lineTo(9, 10); x.lineTo(0, 5); x.lineTo(-9, 10); x.closePath(); x.fill(); x.stroke();
    x.restore();
    this.fullMapXf = { scale, ox, oz };
  }

  // ближайшая точка маршрута к экранной точке на большой карте (для выбора цели касанием)
  pickDestination(px, py) {
    const xf = this.fullMapXf;
    if (!xf) return null;
    const wx = xf.ox + px / xf.scale, wz = xf.oz + py / xf.scale;
    let best = null;
    for (const r of this.game.map.routes) {
      const n = r.nearest(wx, wz);
      if (!best || n.dist < best.dist) best = { route: r, s: n.s, dist: n.dist };
    }
    return best && best.dist < 400 ? { routeId: best.route.id, s: best.s, dir: 1, name: best.route.name } : null;
  }
}

Object.assign(EH, { Navigation });
})();

// ===== input.js =====
(function(){
// Управление: сенсорное (руль, педали), клавиатура, геймпад, жесты камеры.
const { clamp, lerp, damp } = EH;
class Input {
  constructor(game, root) {
    this.game = game;
    this.root = root;
    this.keys = new Set();
    this.steerTouch = 0; this.steerKey = 0; this.throttle = 0; this.brake = 0;
    this.reverse = false; this.handbrake = false; this.jake = false; this.parking = false;
    this.wheelAngle = 0;
    this.anyKey = false;
    this.touch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
    this.enabled = true;
    this.state = { steer: 0, throttle: 0, brake: 0, handbrake: true, reverse: false, jake: false };
    this.bindKeyboard();
    this.bindGestures();
    this.buildTouchControls();
  }

  isTouch() { return this.touch; }

  bindKeyboard() {
    const g = this.game;
    window.addEventListener('keydown', (e) => {
      if (e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
      if (g.ui && g.ui.textInputOpen) return;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Tab'].includes(e.code)) e.preventDefault();
      this.keys.add(e.code);
      this.anyKey = true;
      if (!e.repeat) this.onKey(e.code, true);
    });
    window.addEventListener('keyup', (e) => { this.keys.delete(e.code); if (!e.repeat) this.onKey(e.code, false); });
    window.addEventListener('blur', () => this.keys.clear());
  }

  onKey(code, down) {
    const g = this.game, sim = g.sim;
    if (g.ui && g.ui.handleKey(code)) return;
    if (!down) return;
    if (!sim || !g.running) return;
    switch (code) {
      case 'KeyE': sim.toggleEngine(); break;
      case 'KeyL': sim.cycleLights(); break;
      case 'KeyB': sim.toggleHazards(); break;
      case 'BracketLeft': sim.toggleBlink(-1); break;
      case 'BracketRight': sim.toggleBlink(1); break;
      case 'KeyV': sim.cycleWiper(); break;
      case 'KeyH': sim.hornPress(); break;
      case 'KeyF': g.cameras.cycle(); break;
      case 'KeyP': g.ui.togglePhoto(); break;
      case 'KeyC': g.ui.toggleCinematic(); break;
      case 'KeyM': g.ui.toggleMap(); break;
      case 'KeyG': g.ui.openGarage(); break;
      case 'KeyN': g.ui.openNavigator(); break;
      case 'KeyJ': g.ui.openJobs(); break;
      case 'KeyT': this.reverse = !this.reverse; g.audio.uiClick && g.audio.uiClick(); break;
      case 'KeyX': this.handbrake = !this.handbrake; break;
      case 'KeyI': g.ui.toggleHud(); break;
      case 'KeyR': g.recover(); break;
      case 'KeyU': g.ui.openDemo(); break;
      case 'KeyO': g.ui.openSettings(); break;
      case 'Digit1': g.cameras.setMode('cabin'); break;
      case 'Digit2': g.cameras.setMode('external'); break;
      case 'Digit3': g.cameras.setMode('front'); break;
      case 'Digit4': g.cameras.setMode('wheel'); break;
      case 'Digit5': g.cameras.setMode('roof'); break;
      case 'Digit6': g.cameras.setMode('flyby'); break;
      case 'Digit7': g.cameras.setMode('orbit'); break;
      case 'Digit8': g.cameras.setMode('free'); break;
      case 'KeyK': g.autopilot.toggle(); break;
      case 'KeyY': g.crashTest.toggle(); break;
      default: break;
    }
  }

  bindGestures() {
    const el = this.root;
    const g = this.game;
    const pts = new Map();
    let lastDist = 0;
    let last = null;
    el.addEventListener('pointerdown', (e) => {
      if (e.target.closest && e.target.closest('.ui-interactive')) return;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      last = { x: e.clientX, y: e.clientY };
      this.dragging = true;
    });
    el.addEventListener('pointermove', (e) => {
      if (!pts.has(e.pointerId)) return;
      const p = pts.get(e.pointerId);
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      p.x = e.clientX; p.y = e.clientY;
      if (!g.cameras) return;
      if (pts.size === 2) {
        const a = [...pts.values()];
        const d = Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y);
        if (lastDist > 0) g.cameras.pinch(d / lastDist);
        lastDist = d;
      } else {
        g.cameras.drag(dx, dy);
      }
    });
    const up = (e) => { pts.delete(e.pointerId); lastDist = 0; if (!pts.size) this.dragging = false; };
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    el.addEventListener('wheel', (e) => { if (g.cameras) g.cameras.pinch(e.deltaY > 0 ? 0.93 : 1.07); }, { passive: true });
    el.addEventListener('dblclick', () => { if (g.cameras && g.cameras.mode === 'cabin' && g.truck) g.truck.cabin.lookCenter(); });
  }

  // ------------------------------------------------------------------ сенсорные элементы
  buildTouchControls() {
    const ui = this.game.ui;
    if (!ui) return;
    const c = ui.controls;
    if (!c) return;
    // руль
    const wheel = c.querySelector('#tc-wheel');
    const knob = c.querySelector('#tc-knob');
    let activeId = null, startAng = 0, base = 0, val = 0;
    const ang = (e) => {
      const r = wheel.getBoundingClientRect();
      return Math.atan2(e.clientY - (r.top + r.height / 2), e.clientX - (r.left + r.width / 2));
    };
    wheel.addEventListener('pointerdown', (e) => {
      e.preventDefault(); e.stopPropagation();
      activeId = e.pointerId; wheel.setPointerCapture(e.pointerId);
      startAng = ang(e); base = val;
      wheel.classList.add('active');
    });
    wheel.addEventListener('pointermove', (e) => {
      if (e.pointerId !== activeId) return;
      let d = ang(e) - startAng;
      while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2;
      val = clamp(base - d / (Math.PI * 0.62), -1, 1);
      this.steerTouch = val;
      knob.style.transform = `rotate(${val * 118}deg)`;
    });
    const wup = (e) => {
      if (e.pointerId !== activeId) return;
      activeId = null; val = 0; this.steerTouch = 0;
      knob.style.transform = 'rotate(0deg)'; wheel.classList.remove('active');
    };
    wheel.addEventListener('pointerup', wup); wheel.addEventListener('pointercancel', wup);
    this.setSteerVisual = (v) => { if (activeId == null) knob.style.transform = `rotate(${v * 118}deg)`; };
    // педали
    const pedal = (id, set) => {
      const el = c.querySelector(id);
      let pid = null;
      const upd = (e) => {
        const r = el.getBoundingClientRect();
        const v = clamp((e.clientY - r.top) / r.height, 0.12, 1);
        set(v);
        el.style.setProperty('--fill', (v * 100) + '%');
      };
      el.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); pid = e.pointerId; el.setPointerCapture(pid); el.classList.add('active'); this.anyKey = true; upd(e); });
      el.addEventListener('pointermove', (e) => { if (e.pointerId === pid) upd(e); });
      const up = (e) => { if (e.pointerId !== pid) return; pid = null; set(0); el.style.setProperty('--fill', '0%'); el.classList.remove('active'); };
      el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    };
    this.pedalVal = { t: 0, b: 0 };
    pedal('#tc-gas', (v) => { this.pedalVal.t = v; });
    pedal('#tc-brake', (v) => { this.pedalVal.b = v; });
  }

  setVisible(v) { if (this.game.ui && this.game.ui.controls) this.game.ui.controls.classList.toggle('hidden', !v); }

  // ------------------------------------------------------------------ опрос
  update(dt) {
    const k = this.keys;
    const st = this.state;
    let steer = 0, thr = 0, brk = 0;
    if (this.enabled) {
      if (k.has('KeyA') || k.has('ArrowLeft')) steer += 1;
      if (k.has('KeyD') || k.has('ArrowRight')) steer -= 1;
      if (k.has('KeyW') || k.has('ArrowUp')) thr = 1;
      if (k.has('KeyS') || k.has('ArrowDown')) brk = 1;
      if (k.has('Space')) brk = 1;
    }
    // геймпад
    let gpActive = false;
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const p of pads) {
      if (!p || !p.connected) continue;
      gpActive = true;
      const dz = (v) => (Math.abs(v) < 0.12 ? 0 : (v - Math.sign(v) * 0.12) / 0.88);
      steer += -dz(p.axes[0] || 0);
      if (p.buttons[7]) thr = Math.max(thr, p.buttons[7].value);
      if (p.buttons[6]) brk = Math.max(brk, p.buttons[6].value);
      if (p.buttons[0] && p.buttons[0].pressed && !this._gpA) { this.game.sim && this.game.sim.hornPress(); this._gpA = true; }
      if (p.buttons[2] && p.buttons[2].pressed && !this._gpX) { this.reverse = !this.reverse; this._gpX = true; }
      if (p.buttons[3] && p.buttons[3].pressed && !this._gpY) { this.game.cameras && this.game.cameras.cycle(); this._gpY = true; }
      if (p.buttons[9] && p.buttons[9].pressed && !this._gpS) { this.handbrake = !this.handbrake; this._gpS = true; }
      if (!p.buttons[0].pressed) this._gpA = false;
      if (!p.buttons[2].pressed) this._gpX = false;
      if (!p.buttons[3].pressed) this._gpY = false;
      if (!p.buttons[9].pressed) this._gpS = false;
      break;
    }
    if (this.pedalVal) { thr = Math.max(thr, this.pedalVal.t); brk = Math.max(brk, this.pedalVal.b); }
    steer = clamp(steer + this.steerTouch, -1, 1);
    // плавность клавиатуры
    this.steerKey = damp(this.steerKey, steer, Math.abs(steer) < Math.abs(this.steerKey) ? 5.5 : 3.2, dt);
    if (this.setSteerVisual && Math.abs(this.steerTouch) < 0.01 && Math.abs(steer) > 0.01) this.setSteerVisual(steer);
    st.steer = this.steerKey;
    st.throttle = thr; st.brake = brk;
    // задняя передача: кнопка или удержание тормоза на остановке
    st.reverse = this.reverse;
    st.handbrake = this.handbrake || this.parking;
    st.jake = k.has('ShiftLeft') || k.has('ShiftRight');
    if (gpActive) this.anyKey = true;
    return st;
  }
}

Object.assign(EH, { Input });
})();

// ===== autopilot.js =====
(function(){
// Управление автопилотом (для съёмки «на проезд») и краш-тест.
const THREE = EH.THREE;
const { clamp, lerp, damp, wrapAngle, smoothstep } = EH;
const { laneCenterOffset } = EH;
const { G: GU } = EH;
// ------------------------------------------------------------------------------------------- автопилот
class Autopilot {
  constructor(game) {
    this.game = game;
    this.enabled = false;
    this.inp = { steer: 0, throttle: 0, brake: 0, handbrake: false, reverse: false, jake: false };
    this.limit = 80; // км/ч
    this.lanePref = 0;
    this.route = null; this.s = 0; this.dir = 1;
  }
  toggle() { this.set(!this.enabled); }
  set(v) {
    this.enabled = v;
    if (v) {
      const t = this.game.truck;
      this.route = t.route; this.s = t.routeS; this.dir = t.dir || 1;
      this.game.input.handbrake = false; this.game.input.reverse = false;
    }
    this.game.events.emit('autopilot', v);
  }

  update(dt, inp) {
    const g = this.game, sim = g.sim, truck = g.truck, road = g.road, traffic = g.traffic;
    if (!this.enabled) return inp;
    const r = truck.route || this.route;
    if (!r) return inp;
    const dir = truck.dir || this.dir;
    const hw = r.hw ? r.hw[r.idx(truck.routeS)[0]] : 4;
    const isAuto = r.type === 'autobahn' && r.lanes[r.idx(truck.routeS)[0]] >= 2;
    let lane = this.lanePref;
    if (this.avoid && isAuto) lane = 1;
    const p0 = truck.routeS;
    // в аварийной зоне — перестраиваемся левее
    let accidentAhead = false;
    const acc = road.accident;
    if (acc && acc.active && isAuto && acc.route === r) {
      let ds = (acc.s - p0) * dir; if (r.loop) ds = ((ds % r.length) + r.length) % r.length;
      if (ds < 380) { accidentAhead = true; lane = 1; }
    }
    // ближайшая машина впереди в нашей полосе
    let gap = 1e9, leadV = 0;
    for (const c of traffic.cars) {
      if (c.route !== r || c.dir !== dir || Math.abs(c.lane - lane) > 0.1) continue;
      let ds = (c.s - p0) * dir; if (r.loop) ds = ((ds % r.length) + r.length) % r.length;
      if (ds > 0 && ds < gap) { gap = ds; leadV = c.v; }
    }
    const speedNow = sim.speed;
    let vWant = Math.min(this.limit, r.speedLimit || 80) / 3.6;
    // замедление в поворотах
    const cur = Math.abs(r.at(p0 + dir * 40).curv);
    if (cur > 0.002) vWant = Math.min(vWant, Math.sqrt(2.0 / cur));
    if (gap < 60) {
      const safe = 12 + speedNow * 1.6;
      if (gap < safe) vWant = Math.min(vWant, Math.max(0, leadV - 2));
    }
    if (this.targetSpeed != null) vWant = Math.min(vWant, this.targetSpeed);
    // точка упреждения на полосе
    const Ld = 7 + Math.abs(speedNow) * 1.1;
    let sp = p0 + dir * Ld;
    sp = r.loop ? ((sp % r.length) + r.length) % r.length : clamp(sp, 2, r.length - 2);
    const i = r.idx(sp)[0];
    const d = laneCenterOffset(r, i, lane, dir);
    const q = r.at(sp);
    const tx = q.x + q.rx * d, tz = q.z + q.rz * d;
    const dx = tx - sim.x, dz = tz - sim.z;
    const fx = Math.sin(sim.yaw), fz = Math.cos(sim.yaw);
    // правый вектор (вправо по ходу): (-fz, fx) -> вправо = -(лево). Лево по ходу в системе тягача +X: (fz? ) — используем yaw: поворот вправо увеличивает yaw, значит вправо = (cos yaw, -sin yaw)
    const rxr = Math.cos(sim.yaw), rzr = -Math.sin(sim.yaw);
    const along = dx * fx + dz * fz;
    const lat = dx * rxr + dz * rzr; // >0: цель справа
    const ang = Math.atan2(lat, Math.max(1, along));
    const steer = clamp(ang * 2.4 * (1 + Math.abs(speedNow) * 0.03), -1, 1);
    const o = this.inp;
    o.steer = steer;
    const dv = vWant - speedNow;
    o.throttle = dv > 0 ? clamp(dv * 0.35 + 0.12, 0, 1) : 0;
    o.brake = dv < -0.6 ? clamp(-dv * 0.22, 0, 1) : 0;
    if (vWant < 0.3 && speedNow < 0.4) { o.brake = 0.4; o.throttle = 0; }
    o.handbrake = false; o.reverse = false; o.jake = dv < -3;
    if (!sim.engineOn && sim.engineStarting <= 0) sim.toggleEngine();
    if (sim.engineStarting > 0 || !sim.engineOn) { o.handbrake = true; o.throttle = 0; }
    return o;
  }
}

// ------------------------------------------------------------------------------------------- краш-тест
class CrashTest {
  constructor(game) {
    this.game = game;
    this.active = false; // блок виден
    this.running = false;
    this.done = false;
    this.phase = 'idle'; // idle | run | hit | settled
    this.t = 0;
    this.camT = 0;
    this.speed = 85;
    this.log = [];
    this.chips = [];
  }

  toggle() { if (this.running) this.stop(); else this.start(); }

  start(opts = {}) {
    const g = this.game, sim = g.sim, road = g.road;
    this.active = true; this.running = true; this.done = false; this.phase = 'run'; this.t = 0; this.log = [];
    this.speed = opts.speed || this.speed;
    this.targetSpeed = this.speed / 3.6;
    // убрать аварию с дороги — полигон чистый
    this.prevAccident = g.accidentActive;
    g.accidentActive = false;
    // восстановить тягач и груз
    sim.dmg.front = 0; sim.dmg.cab = 0; sim.dmg.glass = 0; sim.dmg.trailer = 0; sim.dmg.cargo = 0; sim.dmg.air = 0; sim.dmg.total = 0; sim.dmg.wheel.fill(0);
    sim.engineDamaged = false; sim.impact = null;
    this.clearDebris();
    // поставить на старт разгона в полосе, где стоит блок
    const cr = road.crash;
    const r = g.map.routeById(cr.route);
    const zone = g.map.zones.find((z) => z.type === 'crash');
    const dir = cr.dir;
    const laneOff = cr.laneOff;
    const s = zone.s;
    const p = r.at(s);
    const x = p.x + p.rx * laneOff, z = p.z + p.rz * laneOff;
    const yaw = Math.atan2(p.tx, p.tz) + (dir < 0 ? Math.PI : 0);
    sim.place(x, z, yaw);
    g.truck.y = p.y;
    g.input.handbrake = true; g.input.reverse = false;
    sim.speed = 0; sim.pneumo = 1; sim.gear = 0;
    if (!sim.engineOn) { sim.engineOn = true; sim.rpm = 620; }
    g.truck.trailerObj.userData.load.mass = 26000; // полная загрузка
    sim.tp.mass = 26000;
    this.startOdo = { x, z };
    this.camT = 0;
    g.events.emit('crashstart', this);
    this.ready = false;
    this.readyT = 1.5;
  }

  stop() {
    this.running = false; this.phase = 'idle';
    this.game.accidentActive = this.prevAccident != null ? this.prevAccident : true;
    this.game.events.emit('crashstop', this);
  }

  clearDebris() {
    for (const c of this.chips) { this.game.scene.remove(c.m); c.m.geometry.dispose(); }
    this.chips.length = 0;
  }

  update(dt, inp) {
    const g = this.game, sim = g.sim, road = g.road, cr = road.crash;
    const o = this.autoinp || (this.autoinp = { steer: 0, throttle: 0, brake: 0, handbrake: true, reverse: false, jake: false });
    if (!this.running) {
      // блок виден всегда, но после удара остаётся как есть до следующего теста
      return inp;
    }
    this.t += dt;
    if (this.phase === 'run') {
      if (this.readyT > 0) { this.readyT -= dt; o.handbrake = true; o.throttle = 0; o.steer = 0; return o; }
      o.handbrake = false; o.steer = 0; o.reverse = false; o.brake = 0;
      o.throttle = sim.speed < this.targetSpeed - 0.3 ? 1 : 0.25;
      this.logRun = (this.logRun || 0) + dt;
      return o;
    }
    if (this.phase === 'hit' || this.phase === 'settled') {
      o.throttle = 0; o.brake = 1; o.steer = 0; o.handbrake = true;
      return o;
    }
    return inp;
  }

  // расстояние до плоскости блока вдоль направления движения (>0 — ещё не достиг)
  gapToBarrier() {
    const g = this.game, sim = g.sim, cr = g.road.crash;
    const fx = Math.sin(sim.yaw), fz = Math.cos(sim.yaw);
    const dx = cr.x - sim.x, dz = cr.z - sim.z;
    const along = dx * fx + dz * fz;
    const lat = dx * Math.cos(sim.yaw) - dz * Math.sin(sim.yaw);
    return { along, lat };
  }

  onImpact(impact) {
    if (!this.running || this.done) return;
    const g = this.game, sim = g.sim;
    this.done = true; this.phase = 'hit'; this.t = 0;
    this.vImpact = Math.abs(sim.speed) + (impact.dv || 0);
    this.log.push({ t: 0, v: this.vImpact });
    this.spawnDebris(impact.strength);
    g.events.emit('crashhit', this);
    g.ui && g.ui.crashReport && g.ui.crashReport(this);
  }

  spawnDebris(strength) {
    const g = this.game, sim = g.sim, cr = g.road.crash;
    const fx = Math.sin(sim.yaw), fz = Math.cos(sim.yaw);
    const n = Math.round(18 + strength * 34);
    const rng = Math.random;
    const conc = g.assets.m.concrete, glass = new THREE.MeshPhysicalMaterial({ color: 0xcfe6f0, roughness: 0.05, metalness: 0.2, transparent: true, opacity: 0.6, side: THREE.DoubleSide });
    for (let i = 0; i < n; i++) {
      const isGlass = i % 3 === 0;
      const size = isGlass ? 0.05 + rng() * 0.1 : 0.06 + rng() * 0.22;
      const geo = isGlass ? new THREE.PlaneGeometry(size * 1.6, size) : new THREE.DodecahedronGeometry(size, 0);
      const m = new THREE.Mesh(geo, isGlass ? glass : conc);
      const x = sim.x + fx * 2.9 + (rng() - 0.5) * 2.4, z = sim.z + fz * 2.9 + (rng() - 0.5) * 0.5;
      m.position.set(x, g.truck.y + 1.0 + rng() * 1.6, z);
      m.castShadow = true;
      g.scene.add(m);
      const side = (rng() - 0.5) * 2;
      this.chips.push({ m, vx: fx * (2 + rng() * 9) + Math.cos(sim.yaw) * side * (2 + rng() * 7), vy: 2 + rng() * 7 * strength, vz: fz * (2 + rng() * 9) - Math.sin(sim.yaw) * side * (2 + rng() * 7), rx: rng() * 10, rz: rng() * 10, life: 0, isGlass, rest: false, y: g.truck.y });
    }
  }

  stepDebris(dt) {
    const g = this.game;
    if (!this.chips.length) return;
    const ri = {};
    for (const c of this.chips) {
      if (c.rest) continue;
      c.life += dt;
      c.vy -= 9.81 * dt;
      c.m.position.x += c.vx * dt; c.m.position.y += c.vy * dt; c.m.position.z += c.vz * dt;
      c.m.rotation.x += c.rx * dt; c.m.rotation.z += c.rz * dt;
      const gy = g.terrain.groundHeight(c.m.position.x, c.m.position.z, ri, true) + 0.04;
      if (c.m.position.y < gy) {
        c.m.position.y = gy;
        if (Math.abs(c.vy) < 1.2) { c.rest = true; c.m.rotation.x = c.isGlass ? -Math.PI / 2 : c.m.rotation.x; continue; }
        c.vy = -c.vy * 0.3; c.vx *= 0.6; c.vz *= 0.6; c.rx *= 0.5; c.rz *= 0.5;
      }
    }
  }
}

Object.assign(EH, { Autopilot, CrashTest });
})();

// ===== game.js =====
(function(){
// «ЕвроРейс» — основной игровой цикл: сборка мира, физика, камеры, погода, звук, интерфейс.
const THREE = EH.THREE;
const { Assets } = EH;
const { WorldMap, REG, REGION_NAMES } = EH;
const { HeightField, WATER_Y } = EH;
const { TerrainBuilder } = EH;
const { buildFarMountains } = EH;
const { WeatherSystem, WEATHER_PRESETS, TIMES_OF_DAY } = EH;
const { updateSharedUniforms } = EH;
const { TRUCKS, PAINTS, DISCS, TRAILERS, DEFAULT_CUSTOM, ACCESSORY_SETS, TRAILER_PAINTS, INTERIOR_COLORS } = EH;
const { CAMERA_MODES } = EH;
const { G } = EH;
const { TruckSim, initTrailerState } = EH;
const { Truck } = EH;
const { RoadBuilder, laneCenterOffset } = EH;
const { TrafficSystem } = EH;
const { AudioEngine } = EH;
const { CameraRig } = EH;
const { Vegetation } = EH;
const { WorldBuilder } = EH;
const { Navigation } = EH;
const { Input } = EH;
const { Autopilot, CrashTest } = EH;
const { clamp, lerp, damp, smoothstep, wrapAngle, formatTime } = EH;
const VERSION = '1.0.0';
const PROFILE_NAME = 'eurohaul-profile';

// на низком качестве мелкие инстансы (столбики ограждения) строятся простыми боксами: флаг в assets.lowGeo
const QUALITY_PRESETS = {
  low: { label: 'Низкое', dpr: 1.0, maxDpr: 1.25, shadows: 1024, shadowSize: 90, terrainRadius: 260, vegRadius: 230, grass: 70, trafficScale: 0.6, precip: 900, spray: 60, trafficSpray: 20, mirrorScale: 0.35, mirrorEvery: 3, mirrorOn: true, pointLights: false, sprayAll: true, envRefresh: 4.0, far: 2400 },
  medium: { label: 'Среднее', dpr: 1.5, maxDpr: 1.5, shadows: 2048, shadowSize: 140, terrainRadius: 340, vegRadius: 320, grass: 140, trafficScale: 0.85, precip: 1600, spray: 110, trafficSpray: 40, mirrorScale: 0.5, mirrorEvery: 2, mirrorOn: true, pointLights: true, sprayAll: true, envRefresh: 2.5, far: 2600 },
  high: { label: 'Высокое', dpr: 2.0, maxDpr: 2.0, shadows: 2048, shadowSize: 200, terrainRadius: 420, vegRadius: 420, grass: 240, trafficScale: 1.0, precip: 2600, spray: 170, trafficSpray: 60, mirrorScale: 0.66, mirrorEvery: 1, mirrorOn: true, pointLights: true, sprayAll: true, envRefresh: 2.0, far: 2800 },
  ultra: { label: 'Ультра', dpr: 2.5, maxDpr: 2.5, shadows: 4096, shadowSize: 240, terrainRadius: 480, vegRadius: 520, grass: 340, trafficScale: 1.25, precip: 3600, spray: 240, trafficSpray: 90, mirrorScale: 0.8, mirrorEvery: 1, mirrorOn: true, pointLights: true, sprayAll: true, envRefresh: 1.5, far: 3000 },
};

const DEFAULT_SETTINGS = {
  quality: 'high', mirrorQuality: 'auto', fov: 1.0, headFx: true, glassDirt: 0.35, autoLights: true, orbitDir: 1,
  drawDistanceScale: 1.0, volume: 0.8, muted: false, hud: true, units: 'kmh', touchControls: 'auto', steerSide: 'left', steerMode: 'wheel',
  showFps: false, trafficDensity: 0.6, language: 'ru', driveAssist: true, reverseHold: true, timeFlow: 1.0, hints: true, invertLookY: false,
};

function storeGet(key, def) {
  try { const v = localStorage.getItem(PROFILE_NAME + ':' + key); return v == null ? def : JSON.parse(v); } catch (e) { return def; }
}
function storeSet(key, val) {
  try { localStorage.setItem(PROFILE_NAME + ':' + key, JSON.stringify(val)); } catch (e) { /* нет доступа к хранилищу */ }
}

class Emitter {
  constructor() { this.l = {}; }
  on(n, f) { (this.l[n] = this.l[n] || []).push(f); return this; }
  emit(n, d) { const a = this.l[n]; if (a) for (const f of a) { try { f(d); } catch (e) { console.error(e); } } }
}

class Game {
  constructor(container, params = {}) {
    this.container = container;
    this.params = params;
    this.events = new Emitter();
    this.time = 0; this.real = 0;
    this.running = false;
    this.paused = false;
    this.slowmo = 1;
    this.accidentActive = true;
    this.autodrive = false;
    this.accelOverride = 1;
    this.listeners = {};
    this.fps = 60; this.frameMs = 16; this.frames = 0;
    this.settings = { ...DEFAULT_SETTINGS, ...storeGet('settings', {}) };
    // адрес вида index.html?new=1 — запуск с чистого профиля
    const fresh = params && params.get ? (params.get('new', '0') === '1') : (params && params.new);
    this.profile = { truck: 'vela', trailer: 'curtain', custom: {}, odo: 0, delivered: 0, earned: 0, region: 0, pos: null };
    if (fresh) { this.settings = { ...DEFAULT_SETTINGS }; this.profile.custom = {}; }
    else Object.assign(this.profile, storeGet('profile', {}));
    this.accidentEnabled = storeGet('accident', true);
    this.accidentActive = this.accidentEnabled;
    this.crash = null;
    this.exposure = 1;
    this.inTunnelT = 0;
    this.regionName = '';
    this.damageFlash = 0;
    this.errors = [];
  }

  // ------------------------------------------------------------------------------------------ загрузка
  async init(progress) {
    const q = this.params.get ? (n, d) => this.params.get(n, d) : (n, d) => (this.params[n] != null ? this.params[n] : d);
    this.getParam = q;
    // качество: по умолчанию — «высокое», на телефонах — по возможностям устройства
    // телефон: сенсорный экран и малая сторона экрана; если игрок сам не выбирал качество, ставим «низкое»
    const isPhone = (navigator.maxTouchPoints || 0) > 0 && Math.min(window.screen ? window.screen.width : 9999, window.screen ? window.screen.height : 9999) < 1024;
    const savedQuality = storeGet('settings', {}).quality;
    let qk = q('quality', savedQuality || (isPhone ? 'low' : this.settings.quality));
    if (!QUALITY_PRESETS[qk]) qk = 'high';
    this.qualityName = qk;
    this.quality = { ...QUALITY_PRESETS[qk] };
    if (this.assets) this.assets.lowGeo = qk === 'low';
    progress && progress(0.02, 'Создание графики');
    const renderer = this.renderer = new THREE.WebGLRenderer({ antialias: !/android|iphone|mobile/i.test(navigator.userAgent), powerPreference: 'high-performance', preserveDrawingBuffer: !!q('capture', false), alpha: false, stencil: false });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.0;
    renderer.shadowMap.enabled = this.quality.shadows > 0;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.info.autoReset = false;
    this.container.appendChild(renderer.domElement);
    renderer.domElement.id = 'game-canvas';
    renderer.domElement.tabIndex = 0;
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0xc4d3e2, 0.0004);
    this.assets = new Assets();
    this.assets.lowGeo = this.qualityName === 'low';
    progress && progress(0.05, 'Загрузка текстур');
    await this.assets.load(renderer, (p) => progress && progress(0.05 + p * 0.2, 'Загрузка текстур'));
    progress && progress(0.27, 'Построение дорог');
    await tick();
    this.map = new WorldMap(7);
    this.terrain = new HeightField(this.map);
    this.terrain.build();
    this.terrainBuilder = new TerrainBuilder(this, this.map, this.terrain, this.assets);
    this.terrainBuilder.buildWater();
    progress && progress(0.36, 'Погода и небо');
    await tick();
    this.weather = new WeatherSystem(this);
    this.weather.init(this.scene, renderer, this.quality);
    this.weather.fog = this.scene.fog;
    buildFarMountains(this);
    this.scene.fog = this.weather.fog;
    progress && progress(0.42, 'Дорожное полотно');
    await tick();
    this.road = new RoadBuilder(this, this.map, this.terrain, this.assets);
    progress && progress(0.58, 'Деревни, порт, горы');
    await tick();
    this.vegetation = new Vegetation(this, this.map, this.terrain, this.assets);
    this.world = new WorldBuilder(this, this.map, this.terrain, this.assets);
    this.world.build();
    this.vegetation.buildSmoke();
    progress && progress(0.76, 'Тягач и полуприцеп');
    await tick();
    this.sim = new TruckSim(this);
    this.audio = new AudioEngine(this);
    this.audio.game = this;
    this.traffic = new TrafficSystem(this);
    this.traffic.init();
    this.traffic.density = this.settings.trafficDensity;
    this.nav = new Navigation(this);
    this.nav.init();
    this.autopilot = new Autopilot(this);
    this.crashTest = new CrashTest(this);
    // тягач, прицеп, комплектация (из профиля или из параметров)
    const truckId = q('truck', this.profile.truck) || 'vela';
    const trailerId = q('trailer', this.profile.trailer) || 'curtain';
    const custom = { ...DEFAULT_CUSTOM, ...(this.profile.custom || {}) };
    if (q('color', null) != null) custom.color = parseInt(q('color'), 16);
    this.truckDef = TRUCKS.find((t) => t.id === truckId) || TRUCKS[0];
    this.trailerId = TRAILERS.find((t) => t.id === trailerId) ? trailerId : 'curtain';
    this.custom = custom;
    this.truck = new Truck(this, this.assets, this.truckDef, this.trailerId, custom);
    this.sim.odo = this.profile.odo || 0;
    this.sim.driveTime = this.profile.driveTime || 0;
    this.sim.pneumo = 1;
    this.sim.lights = 2;
    this.sim.wiperMode = 0;
    this.input = new Input(this, renderer.domElement);
    this.cameras = new CameraRig(this);
    this.camera = this.cameras.camera;
    this.camera.aspect = this.container.clientWidth / Math.max(1, this.container.clientHeight);
    this.camera.updateProjectionMatrix();
    this.ui = new EH.UI(this, document.getElementById('ui'));
    this.ui.build();
    this.input.buildTouchControls();
    this.applySettings();
    this.resize();
    window.addEventListener('resize', () => this.resize());
    window.addEventListener('orientationchange', () => setTimeout(() => this.resize(), 250));
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.onHidden(); else this.onVisible(); });
    progress && progress(0.86, 'Подготовка старта');
    await tick();
    // стартовая позиция и условия
    const loc = q('loc', null);
    if (loc && this.map.locations.find((l) => l.id === loc)) {
      this.goToLocation(loc);
    } else if (this.profile.pos && !q('new', false) && this.restoreSavedPos()) {
      // позиция восстановлена по маршруту
    } else {
      this.placeAtStart();
    }
    this.accidentActive = this.accidentEnabled || loc === 'accident';
    // часы/погода
    const w = q('weather', 'partly');
    this.setWeather(w, true);
    const tod = q('time', null);
    if (tod) this.setTime(tod, true);
    else { this.weather.setHour(16.4, true); }
    if (q('traffic', null) != null) this.setTraffic(parseFloat(q('traffic')));
    if (q('camera', null)) this.cameras.setMode(q('camera'), true);
    if (q('hud', null) === '0') this.ui.setHud(false);
    this.input.enabled = false;
    // прогреть мир вокруг
    await this.warmup(progress);
    progress && progress(1, 'Готово');
    this.ready = true;
  }

  async warmup(progress) {
    const t0 = performance.now();
    let n = 0;
    const pos = this.truck.pos;
    while (performance.now() - t0 < 6000) {
      const rem = this.terrainBuilder.ensureAround(pos.x, pos.z, this.quality.terrainRadius, 30);
      this.vegetation.updateAround(pos, 30);
      n++;
      progress && progress(0.86 + Math.min(0.12, n * 0.004), 'Подготовка старта');
      if (rem === 0 && n > 30) break;
      await tick();
    }
    if (!this._primed) {
      this._primed = true;
      this.truck.update(0, { time: 0, night: 0, inTunnel: 0, cameraMode: 'external' });
      this.cameras.update(1 / 60);
      const cam = this.cameras.camera;
      this.terrainBuilder.ensureAround(cam.position.x, cam.position.z, this.quality.terrainRadius, 30);
      this.vegetation.updateAround(cam.position, 30);
      this.updateCabinState(0);
      this.frame(1 / 60, true);
    }
    for (let i = 0; i < 3; i++) this.frame(1 / 60, true);
  }

  // ------------------------------------------------------------------------------------------ размещение
  placeAt(routeId, s, dir, lane = 0) {
    const r = this.map.routeById(routeId);
    const p = r.at(s);
    const i = p.i;
    const d = laneCenterOffset(r, i, lane, dir);
    const x = p.x + p.rx * d, z = p.z + p.rz * d;
    const yaw = Math.atan2(p.tx * dir, p.tz * dir);
    this.sim.place(x, z, yaw);
    this.truck.y = this.terrain.groundHeight(x, z, {}, true);
    this.truck.route = r; this.truck.routeS = s; this.truck.dir = dir; this.truck.lane = lane;
    this.input.handbrake = true; this.input.reverse = false;
    this.cameras.first = true;
    return { x, z, yaw };
  }

  // восстановление позиции из сохранения: старые сохранения без маршрута и битые данные не должны ронять запуск
  restoreSavedPos() {
    const pp = this.profile.pos;
    try {
      if (pp.routeId && this.map.routeById(pp.routeId) && Number.isFinite(pp.s)) {
        this.placeAt(pp.routeId, pp.s, pp.dir || 1, pp.lane || 0);
        return true;
      }
    } catch (e) { console.warn('restoreSavedPos:', e && e.message); }
    return false;
  }

  placeAtStart() {
    const z = this.map.zones.find((q) => q.type === 'start');
    const r = this.map.routeById(z.route);
    const dir = this.map.mainDirWest;
    // центр правой полосы по ходу движения
    const p = r.at(z.s);
    const off = laneCenterOffset(r, p.i, 0, dir);
    const x = p.x + p.rx * off, zz = p.z + p.rz * off;
    const yaw = Math.atan2(p.tx * dir, p.tz * dir);
    this.sim.place(x, zz, yaw);
    this.truck.y = p.y;
    this.truck.route = r; this.truck.routeS = z.s; this.truck.dir = dir; this.truck.lane = 0;
    this.input.handbrake = true;
    this.cameras.first = true;
    this.startPoint = { x, z: zz, yaw };
  }

  goToLocation(id) {
    const L = this.map.locations.find((l) => l.id === id);
    if (!L) return;
    this.autopilot.enabled = false;
    const r = this.map.routeById(L.route);
    let s = L.s;
    if (r.loop) s = ((s % r.length) + r.length) % r.length; else s = clamp(s, 20, r.length - 30);
    // полоса: правая по ходу (для аварии — левая, чтобы можно было проехать мимо)
    let lane = 0;
    if (id === 'accident') lane = 1;
    if (id === 'tunnel') { /* направление тоннеля */ }
    this.placeAt(L.route, s, L.dir, lane);
    // очистить повреждения и прицеп
    this.sim.dmg.front = this.sim.dmg.cab = this.sim.dmg.glass = this.sim.dmg.trailer = this.sim.dmg.cargo = this.sim.dmg.total = 0;
    this.sim.dmg.wheel.fill(0); this.sim.dmg.air = 0; this.sim.engineDamaged = false; this.sim.impact = null; this.truck.crashed = false; this.input.reverse = false; this.sim.reverse = false; this.sim._revLatch = false;
    this.sim.speed = 0; this.sim.pneumo = 1;
    if (id === 'accident') this.accidentActive = true;
    if (id === 'alps' || id === 'tunnel') this.sim.lights = 2;
    this.traffic.cars.slice().forEach((c) => this.traffic.removeCar(c));
    this.nav.rebuild();
    this.events.emit('location', id);
  }

  setWeather(id, instant = false) {
    this.weather.setPreset(id, instant);
    this.settings.weather = id;
    storeSet('settings', this.settings);
    this.events.emit('weather', id);
  }
  setTime(id, instant = false) {
    const t = TIMES_OF_DAY.find((q) => q.id === id);
    if (t) this.weather.setHour(t.hour, instant); else if (!isNaN(parseFloat(id))) this.weather.setHour(parseFloat(id), instant);
  }
  setTraffic(v) { this.traffic.density = clamp(v, 0, 1); this.settings.trafficDensity = this.traffic.density; }

  // смена тягача/прицепа/комплектации на месте — сразу готов к движению
  setTruck(id, custom) {
    const def = TRUCKS.find((t) => t.id === id) || this.truckDef;
    const was = this.truck;
    this.cameras.setMode(this.cameras.mode, true);
    const mode = this.cameras.mode;
    was.dispose();
    this.truckDef = def;
    this.custom = { ...this.custom, ...(custom || {}) };
    const t = new Truck(this, this.assets, def, this.trailerId, this.custom);
    t.y = was.y; t.pos.copy(was.pos);
    t.route = was.route; t.routeS = was.routeS; t.dir = was.dir; t.lane = was.lane;
    this.truck = t;
    this.sim.dmg.front = this.sim.dmg.cab = this.sim.dmg.glass = 0; this.sim.dmg.total = 0;
    this.profile.truck = def.id; this.profile.custom = this.custom;
    this.saveProfile();
    this.cameras.setMode(mode, true);
    this.events.emit('truck', def.id);
  }
  setTrailer(id) {
    this.truck.setTrailer(id, true);
    this.trailerId = id;
    this.profile.trailer = id;
    this.saveProfile();
    this.events.emit('trailer', id);
  }
  saveProfile() {
    this.profile.odo = this.sim.odo; this.profile.driveTime = this.sim.driveTime;
    this.profile.delivered = this.nav.delivered; this.profile.earned = this.nav.earned;
    const rt = this.truck.route;
    this.profile.pos = { x: this.sim.x, z: this.sim.z, yaw: this.sim.yaw,
      routeId: rt ? rt.id : null, s: this.truck.routeS, dir: this.truck.dir, lane: this.truck.lane };
    storeSet('profile', this.profile);
  }
  saveSettings() { storeSet('settings', this.settings); }
  setAccident(v) { this.accidentEnabled = v; storeSet('accident', v); this.accidentActive = v; this.events.emit('accident', v); }

  applySettings() {
    const s = this.settings;
    this.audio && this.audio.setMuted(!!s.muted);
    if (this.audio && this.audio.master && this.audio.ready && !s.muted) this.audio.master.gain.value = s.volume;
    if (this.traffic) this.traffic.density = s.trafficDensity;
    if (this.ui) this.ui.applySettings();
  }
  setQuality(name) {
    if (!QUALITY_PRESETS[name]) return;
    this.qualityName = name; this.settings.quality = name; this.saveSettings();
    this.quality = { ...QUALITY_PRESETS[name] };
    if (this.assets) this.assets.lowGeo = name === 'low';
    const r = this.renderer;
    renderer.shadowMap.enabled = this.quality.shadows > 0;
    if (this.weather) { this.weather.sun.castShadow = this.quality.shadows > 0; if (this.weather.sun.shadow.map) { this.weather.sun.shadow.map.dispose(); this.weather.sun.shadow.map = null; } }
    this.resize();
  }

  resize() {
    const w = Math.max(1, this.container.clientWidth), h = Math.max(1, this.container.clientHeight);
    this.width = w; this.height = h;
    const dpr = Math.min(window.devicePixelRatio || 1, this.quality.maxDpr) * this.quality.dpr / this.quality.maxDpr * (this.pixelScale || 1);
    this.renderer.setPixelRatio(Math.max(0.5, dpr));
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = w + 'px'; this.renderer.domElement.style.height = h + 'px';
    if (this.camera) { this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); this.camera.userData.force = true; }
    if (this.weather && this.weather.dropMat) this.weather.dropMat.uniforms.uAspect.value = w / h;
    this.events.emit('resize', { w, h });
  }

  start() {
    if (!this.ready) return;
    this.running = true;
    this.input.enabled = true;
    this.sim.engineStarting = 0;
    if (!this.sim.engineOn) this.sim.toggleEngine();
    this.input.handbrake = true; this.input.reverse = false; this.sim.reverse = false; this.sim._revLatch = false;
    this.sim.brake = 0; this.sim.throttle = 0; this.sim.steer = 0;
    this.audio.init();
    this.audio.resume();
    this.last = performance.now();
    this.events.emit('start');
    const loop = (now) => {
      if (!this.running) return;
      this.raf = requestAnimationFrame(loop);
      let rdt = (now - this.last) / 1000; this.last = now;
      if (rdt > 0.25) rdt = 0.25;
      this.frameMs = lerp(this.frameMs, rdt * 1000, 0.05);
      this.fps = 1000 / this.frameMs;
      try { this.frame(rdt, false); } catch (e) {
        if (!this.errors.includes(String(e))) { this.errors.push(String(e)); console.error(e); }
      }
    };
    this.raf = requestAnimationFrame(loop);
  }

  onHidden() { if (this.running && !this.paused && !this.params.get('nopause')) this.ui && this.ui.openPause(true); this.saveProfile(); this.suspendAudio(true); }
  onVisible() { this.last = performance.now(); this.suspendAudio(false); }
  suspendAudio(v) { if (this.audio.ctx) { try { if (v) this.audio.ctx.suspend(); else this.audio.ctx.resume(); } catch (e) { /* */ } } }

  // ------------------------------------------------------------------------------------------ кадр
  frame(rdt, warm) {
    const g = this;
    const sim = this.sim, truck = this.truck, W = this.weather;
    this.real += rdt;
    if (this.accelOverride !== 1) { /* отладка */ }
    const ts = (this.paused ? 0 : this.slowmo) * this.accelOverride;
    let dt = rdt * ts;
    // разбиение длинных шагов физики
    if (dt > 0) {
      const steps = Math.max(1, Math.ceil(dt / 0.02));
      const h = dt / steps;
      for (let i = 0; i < steps; i++) this.stepPhysics(h);
      this.time += dt;
    }
    const tdt = warm ? 1 / 60 : dt;
    const night = W.nightLights != null ? W.nightLights : (W.nightFactor || 0);
    // сущность тягача
    const inT = this.inTunnelT;
    const cabExtra = this.cabFx || 0;
    truck.update(Math.max(tdt, 0), { time: this.time, night, inTunnel: inT, cameraMode: this.cameraMode, cabPitchExtra: this.cabPitchExtra || 0, cabRollExtra: this.cabRollExtra || 0 });
    this.updateLane();
    this.updateTunnel(dt);
    this.updateCollisions(dt);
    this.crashTest.stepDebris(dt);
    const cam = this.cameras.camera;
    const camPos = this.cameraMode === 'cabin' ? truck.pos : cam.position;
    this.terrainBuilder.ensureAround(camPos.x, camPos.z, this.quality.terrainRadius, warm ? 40 : 4);
    this.vegetation.updateAround(camPos, warm ? 40 : 4);
    this.road.update(Math.max(tdt, 0), { time: this.time, lampOn: W.lampOn, night, camera: cam, truck: { route: truck.route, routeS: truck.routeS, dir: truck.dir }, accidentActive: this.accidentActive, inTunnel: inT, tunnelLightScale: 1 });
    this.traffic.update(Math.max(tdt, 0), { truck, accidentActive: this.accidentActive, night, inTunnel: inT, camera: cam });
    this.world.update(Math.max(tdt, 0), { time: this.time, night: W.nightFactor || 0, lampOn: W.lampOn, camera: cam });
    this.vegetation.update(Math.max(tdt, 0), { time: this.time, wind: W.current.wind, camera: cam, night: W.nightFactor || 0, groundY: (x, z) => this.terrain.sample(x, z) });
    this.nav.update(Math.max(dt, 0));
    // кабина: приборы, навигатор, руки
    if (truck.cabin.visible) this.updateCabinState(Math.max(tdt, 0));
    // камера
    if (!warm) this.updateFreeCam(dt);
    this.cameras.update(Math.max(rdt, 0.0001) * (this.paused ? 0 : 1) || 0.0001);
    if (this.cameras.mode === 'cabin') this.applyFovSetting();
    W.inTunnel = this.inTunnelT;
    W.update(Math.max(tdt, 0), cam, truck);
    // тоннель: адаптация экспозиции (глаза привыкают к темноте и обратно к свету)
    this.updateExposure(Math.max(rdt, 0));
    this.terrainBuilder.update(Math.max(tdt, 0), W);
    updateSharedUniforms(W, Math.max(tdt, 0));
    // звук
    if (!warm) this.audio.update(Math.max(rdt, 0), { sim, weather: W, cameraMode: this.cameraMode, inTunnel: this.inTunnelT, camDist: this.cameraMode === 'cabin' ? 0 : cam.position.distanceTo(truck.pos), time: this.time, trafficNear: this.traffic.cars.length });
    // отрисовка
    this.render(Math.max(rdt, 0), warm);
    this.frames++;
  }

  stepPhysics(h) {
    const sim = this.sim, truck = this.truck, W = this.weather;
    const inp = this.input.update(h);
    let use = inp;
    if (this.crashTest.running) use = this.crashTest.update(h, inp);
    else if (this.autopilot.enabled || this.autodrive) use = this.autopilot.enabled ? this.autopilot.update(h, inp) : this.autoInput(h, inp);
    if (this.parkHold) { use = { ...use, throttle: 0, brake: 0.6, steer: 0, reverse: false }; }
    // окружение
    const r = truck.route;
    let slope = 0;
    if (r) slope = r.gradeAt(truck.routeS + 1) * (truck.dir || 1);
    const offRoad = !truck.onRoad;
    const rough = (offRoad ? 0.8 : (r && r.type === 'village' ? 0.25 : 0.08)) + (this.quality.roughness || 0);
    const wet = W.wetness, sleet = W.snowCover * 0.8 + (W.current.snow > 0.3 ? 0.2 : 0);
    sim.update(h, use, { rough, slope, wet, sleet, time: this.time });
  }

  autoInput(h, inp) { return this.autopilot.update(h, inp); }

  updateLane() {
    const truck = this.truck, sim = this.sim, map = this.map;
    let best = null;
    for (const r of map.routes) {
      const n = r.nearest(sim.x, sim.z);
      if (!best || n.dist < best.dist) best = { r, n };
    }
    const r = best.r, n = best.n;
    truck.route = r; truck.routeS = n.s;
    const p = r.at(n.s);
    if (!p || !Number.isFinite(p.x)) return;
    const fx = Math.sin(sim.yaw), fz = Math.cos(sim.yaw);
    const dot = fx * p.tx + fz * p.tz;
    truck.dir = dot >= 0 ? 1 : -1;
    const hw = r.hw ? r.hw[p.i] : 4;
    const d = (sim.x - p.x) * p.rx + (sim.z - p.z) * p.rz; // >0 — в стороне +r
    // полоса: для dir>0 полосы на +d, полоса 0 — ближняя к осевой
    const lanes = r.lanes[p.i];
    let lane, frac;
    if (r.type === 'autobahn' && lanes >= 2) {
      const ad = d * truck.dir - 0.6;
      lane = ad < 3.7 ? 0 : 1; frac = ad < 3.7 ? ad / 3.7 : (ad - 3.7) / 3.7;
    } else if (r.type === 'port') { const ad = d * truck.dir; lane = ad < 3.5 ? 0 : 1; frac = (ad - lane * 3.5) / 3.5; }
    else { const ad = d * truck.dir; lane = 0; frac = ad / hw; }
    truck.lane = lane; truck.laneFrac = frac;
    truck.offDist = best.dist;
    truck.onRoad = best.dist < hw + 0.3;
    // тип покрытия для тряски
    if (best.dist > hw + 0.3) truck.offType = 'dirt'; else truck.offType = r.type;
    const reg = r.region[p.i];
    const name = REGION_NAMES[reg] || '';
    if (name !== this.regionName) { this.regionName = name; this.regionId = reg; this.events.emit('region', name); }
    truck.region = reg;
  }

  updateTunnel(dt) {
    const truck = this.truck, map = this.map, W = this.weather;
    let inT = false;
    for (const r of map.routes) {
      if (!r.tunnels || !r.tunnels.length) continue;
      const n = r.nearest(truck.pos.x, truck.pos.z);
      if (n.dist < 30 && map.isInTunnel(r, n.s, 8)) { inT = true; break; }
    }
    this.inTunnelNow = inT;
    // плавно входим/выходим
    const target = inT ? 1 : 0;
    this.inTunnelT = damp(this.inTunnelT, target, target > this.inTunnelT ? 2.2 : 4.0, Math.max(dt, 0.0001));
    if (inT && !this._wasTunnel) { this.events.emit('tunnel', true); this.tunnelEnterT = this.real; }
    if (!inT && this._wasTunnel) { this.events.emit('tunnel', false); }
    this._wasTunnel = inT;
    W.lampOn = Math.max(W.lampOn, this.inTunnelT);
  }

  updateExposure(rdt) {
    // целевая экспозиция: яркий день 0.95, ночь 1.5, в тоннеле 2.3 (привыкание к темноте), после выхода — возврат к 1
    const W = this.weather;
    const day = W.dayFactor != null ? W.dayFactor : 1, night = W.nightFactor || 0;
    const inside = this.inTunnelT;
    let target = 1.0 + night * 0.55 + (1 - day) * 0.25;
    // тоннель: сначала темно (глаза не привыкли), затем светлеет
    if (inside > 0.01) {
      const since = this.real - (this.tunnelEnterT || 0);
      const adapt = smoothstep(0.2, 3.0, since);
      target = lerp(target, 1.25 + adapt * 1.05, inside);
    }
    if (this._wasTunnel) this.outT = 0;
    else this.outT = (this.outT || 0) + rdt;
    const rate = this._wasTunnel ? 1.6 : (this.outT < 3 ? 1.4 : 1.2);
    this.exposure = damp(this.exposure, target, rate, rdt);
    // «ослепление» при выходе из тоннеля днём: короткое затемнение, затем возврат
    this.renderer.toneMappingExposure = this.exposure;
    if (W.exposure != null) W.exposure = this.exposure;
  }

  updateCollisions(dt) {
    const g = this, sim = this.sim, truck = this.truck;
    if (dt <= 0) return;
    const yaw = sim.yaw, fx = Math.sin(yaw), fz = Math.cos(yaw);
    const def = truck.def;
    const halfW = def.cab.width / 2 + 0.05;
    const front = def.dims.front, rear = def.dims.rear;
    const impactSide = (dx, dz) => {
      // направление от машины к препятствию -> сторона удара
      const along = dx * fx + dz * fz, lat = dx * Math.cos(yaw) - dz * Math.sin(yaw);
      if (Math.abs(along) >= Math.abs(lat) * 1.2) return along > 0 ? 'front' : 'rear';
      return lat > 0 ? 'left' : 'right';
    };
    const strengthOf = (v) => clamp(Math.abs(v) / 18, 0.05, 1);
    // --- краш-тест: бетонный блок
    const cr = this.road.crash;
    if (cr && cr.grp.visible) {
      const { along, lat } = this.crashTest.gapToBarrier();
      if (Math.abs(lat) < cr.wallW / 2 + halfW * 0.6) {
        const nose = along - front;
        if (nose < cr.wallT / 2 + 0.05 && nose > -3.5) {
          if (!this.barrierHit || this.real - this.barrierHit > 0.8) {
            this.barrierHit = this.real;
            const v = sim.speed;
            const s = clamp(Math.abs(v) / 21, 0.08, 1);
            const hit = { side: 'front', strength: s, dv: Math.abs(v), obstacle: 'concrete' };
            sim.applyImpact(hit);
            // отброс назад, кабина клюёт, прицеп «догоняет»
            sim.speed = -Math.abs(v) * 0.07;
            sim.cabPitchV += s * 4.5; sim.cabBounceV += s * 3.0;
            if (sim.tp) { sim.tp.yawRate += (Math.random() - 0.5) * 0.3 * s; sim.tp.osc += s * 0.8; }
            truck.crashed = true;
            this.cameraShake = Math.min(1.5, 0.4 + s * 1.2);
            this.damageFlash = s;
            if (this.crashTest.running) this.crashTest.onImpact(hit);
          } else {
            // стена держит: не даём пройти сквозь
            if (sim.speed > 0.05) sim.speed = -sim.speed * 0.1;
          }
          // выталкиваем из стены
          const push = (cr.wallT / 2 + 0.05) - nose;
          sim.x -= fx * push; sim.z -= fz * push;
        } else this.barrierHit = 0;
      } else this.barrierHit = 0;
    }
    // --- придорожные объекты: столбы, деревья, дома (по сетке растительности)
    if (Math.abs(sim.speed) > 0.5) {
      const veg = this.vegetation;
      const C = veg.CELL;
      const ci = Math.floor(sim.x / C), cj = Math.floor(sim.z / C);
      const cell = veg.cells.get(ci + ',' + cj);
      const pts = [0, def.dims.rear * 0.55, def.dims.rear * 1.1];
      if (cell) {
        const list = cell.pine.concat(cell.dec);
        for (const o of list) {
          for (const z of [front - 0.4, rear * 0.6]) {
            const px = sim.x + fx * z, pz = sim.z + fz * z;
            const dx = o.x - px, dz = o.z - pz;
            const dist = Math.hypot(dx, dz);
            if (dist < halfW + 0.35) {
              if (!this.obHit || this.real - this.obHit > 0.9) {
                this.obHit = this.real;
                const s = strengthOf(sim.speed) * 0.8;
                sim.applyImpact({ side: impactSide(dx, dz), strength: s, dv: Math.abs(sim.speed), obstacle: 'tree' });
                this.cameraShake = s;
              }
              // отскок
              const push = (halfW + 0.36) - dist;
              sim.x -= fx * push * Math.sign(Math.abs(sim.speed) > 0.1 ? 1 : 0) * (sim.speed >= 0 ? 1 : -1) * (z > 0 ? 1 : 0.5); sim.z -= fz * push * (sim.speed >= 0 ? 1 : -1) * (z > 0 ? 1 : 0.5);
              sim.speed *= 0.3;
            }
          }
        }
      }
      // столбы отбойника? — отбойник мягкий: трение
      const r = truck.route;
      if (r && r.type !== 'village') {
        const p = r.at(truck.routeS);
        const hw = r.hw ? r.hw[p.i] : 4;
        const d = (sim.x - p.x) * p.rx + (sim.z - p.z) * p.rz;
        const onBridge = r.viaducts.some((v) => truck.routeS > v.s0 && truck.routeS < v.s1) || this.inTunnelNow;
        const lim = hw + (onBridge || r.type === 'port' ? 1.0 : r.type === 'autobahn' ? 2.1 : 1.4);
        if (Math.abs(d) > lim && Math.abs(d) < lim + 2.2) {
          // трение об отбойник, лёгкие искры/удар
          sim.speed *= (1 - dt * 0.9);
          sim.yaw -= Math.sign(d) * truck.dir * dt * 0.25 * Math.sign(sim.speed || 1);
          if (Math.random() < dt * 0.5 && Math.abs(sim.speed) > 6 && (!this.railHit || this.real - this.railHit > 2.5)) {
            this.railHit = this.real;
            const s = clamp(Math.abs(sim.speed) / 40, 0.05, 0.4);
            sim.applyImpact({ side: impactSide(p.rx * Math.sign(d), p.rz * Math.sign(d)), strength: s, dv: Math.abs(sim.speed) * 0.3, obstacle: 'rail' });
            this.cameraShake = s * 0.6;
          }
        }
      }
      // вода: съезд в фьорд — остановка и «застревание»
      const gy = this.terrain.sample(sim.x, sim.z);
      if (gy < WATER_Y - 0.6 && truck.pos.y < WATER_Y + 0.2) {
        sim.speed *= 0.9;
        if (!this.inWater) { this.inWater = true; this.ui.toast('Грузовик ушёл в воду. Нажмите «Вернуть на дорогу» (R).'); }
      } else this.inWater = false;
    }
    // --- урон от скорости на препятствии (стены деревни, дома) — по упрощённому радиусу: дома ближе к дороге, чем 3 м, не строятся
  }

  updateCabinState(dt) {
    const g = this, sim = this.sim, truck = this.truck, cab = truck.cabin, W = this.weather;
    const b = truck.blinkState || { L: false, R: false, hazard: false };
    const hours = W.hour;
    const hh = Math.floor(hours) % 24, mm = Math.floor((hours % 1) * 60);
    const secs = (this.time * 60) % 60;
    const blinkOn = (Math.floor(this.time * 2.6) % 2) === 0;
    const on = sim.engineOn || sim.engineStarting > 0;
    const t = sim.driveTime || 0;
    const nav = this.nav;
    if ((this.navTimer = (this.navTimer || 0) - dt) <= 0) { this.navTimer = 0.25; this.navCanvas = nav.renderMapCanvas(220, 150, { simple: true, northUp: false, range: 420 }); }
    const navObj = {
      renderMapCanvas: () => this.navCanvas,
      next: nav.next,
      dest: nav.dest ? nav.dest.name : null,
      statusLine: () => nav.statusLine(),
    };
    const st = {
      time: this.time, steer: sim.steer, speed: sim.speed, rpm: sim.rpm, gearLabel: sim.gearLabel,
      blinkL: (sim.blink === -1 || sim.hazards) && blinkOn, blinkR: (sim.blink === 1 || sim.hazards) && blinkOn, hazards: sim.hazards,
      night: W.nightLights || 0, nav: navObj, odo: sim.odo,
      clock: (hh < 10 ? '0' : '') + hh + ':' + (mm < 10 ? '0' : '') + mm,
      lights: sim.lights > 0, highBeam: sim.lights === 3, handbrake: this.input.handbrake,
      pneumo: sim.pneumo, engineWarn: sim.pneumoWarn || sim.dmg.air > 0 || sim.dmg.total > 0.5, wiperOn: sim.wiper.active,
      trailerOn: sim.trailerOn, rough: sim.rough, bump: sim.bump, accel: sim.accelLong, latAccel: sim.latAccel,
      cabRoll: sim.cabRoll, engineOn: on, driveTime: Math.floor(t / 3600) + ':' + String(Math.floor(t / 60) % 60).padStart(2, '0'),
    };
    cab.update(dt, st);
    this.cabinSt = st;
  }

  applyFovSetting() {
    const c = this.cameras.camera;
    const s = this.settings.fov || 1;
    const base = (this.truck.cabin.baseFov || 64) * s;
    const want = clamp(base, 40, 105);
    if (Math.abs((this.fovApplied || 0) - want) > 0.01 && !this.fovLocked) { this.fovApplied = want; c.fov = want; c.updateProjectionMatrix(); c.userData.force = false; }
  }

  updateFreeCam(dt) {
    if (this.cameras.mode !== 'free' || !this.ui) return;
    const k = this.input.keys;
    const mx = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    const mz = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
    const my = (k.has('KeyR') ? 1 : 0) - (k.has('KeyF') && !this.ui.photo ? 1 : 0);
    const ts = this.ui.touchMove || { x: 0, y: 0, up: 0 };
    this.cameras.freeMove(clamp(mx + ts.x, -1, 1), clamp(my + ts.up, -1, 1), clamp(mz - ts.y, -1, 1), Math.max(dt, 0.0001) * (k.has('ShiftLeft') ? 3 : 1));
    const f = this.cameras.free;
    const gy = this.terrain.sample(f.x, f.z);
    if (f.y < gy + 0.3) f.y = gy + 0.3;
    const ax = (k.has('KeyQ') ? 1 : 0) - (k.has('KeyE') ? 1 : 0);
    if (ax) f.yaw += ax * dt * 1.5;
  }

  render(rdt, warm) {
    const r = this.renderer, cam = this.cameras.camera, truck = this.truck;
    r.info.reset();
    // зеркала заднего вида — реальный рендер мира
    const cabin = truck.cabin;
    const Q = this.quality;
    const mirrorOn = Q.mirrorOn && (this.settings.mirrorQuality !== 'off');
    if (cabin.visible && mirrorOn && !warm) {
      this.mirrorFrame = (this.mirrorFrame || 0) + 1;
      const every = this.settings.mirrorQuality === 'high' ? 1 : Q.mirrorEvery;
      if (this.mirrorFrame % every === 0 || !this.mirrorDone) {
        this.mirrorDone = true;
        truck.cabinMatrix();
        cabin.updateMirrorCameras(null, this.sim.yaw);
        const oldAuto = r.shadowMap.autoUpdate;
        r.shadowMap.autoUpdate = false;
        for (const m of cabin.mirrors) {
          const rt = m.rt;
          if (!rt) continue;
          r.setRenderTarget(rt);
          r.render(this.scene, m.cam);
        }
        r.setRenderTarget(null);
        r.shadowMap.autoUpdate = oldAuto;
      }
    } else if (cabin.visible && !mirrorOn) this.applyStaticMirrors(cabin);
    this.terrainBuilder.water && (this.terrainBuilder.water.visible = true);
    r.render(this.scene, cam);
    if (!warm && this.ui) this.ui.frame(rdt);
  }

  applyStaticMirrors(cabin) { /* зеркала без отражений (экономия): оставим последний кадр */ }

  // ------------------------------------------------------------------------------------------ рейсы
  onJobPickup(job) {
    this.truck.setTrailer(job.trailer, true);
    this.sim.dmg.cargo = 0;
    this.audio.uiOk && this.audio.uiOk();
    this.ui.toast('Груз принят: ' + job.cargo + '. Курс: ' + job.toLoc.name);
    this.events.emit('job', 'pickup');
  }
  onJobDone(job) {
    this.audio.arrive && this.audio.arrive();
    this.ui.toast('Рейс выполнен! Оплата ' + job.pay + ' €');
    this.events.emit('job', 'done');
    this.saveProfile();
  }

  recover() {
    const truck = this.truck;
    if (!truck || !truck.route) { this.placeAtStart(); return; }
    const r = truck.route;
    const s = clamp(truck.routeS, 12, r.length - 14);
    this.placeAt(r.id, s, truck.dir, 0);
    this.sim.dmg.front = Math.min(this.sim.dmg.front, 0.15); this.sim.dmg.total = Math.min(this.sim.dmg.total, 0.1); this.sim.engineDamaged = false; this.sim.dmg.air = 0;
    this.input.handbrake = true; this.input.reverse = false; this.sim.reverse = false; this.sim._revLatch = false;
    this.sim.dmg.cab = Math.min(this.sim.dmg.cab, 0.1); this.sim.dmg.glass = Math.min(this.sim.dmg.glass, 0.25); this.sim.dmg.trailer = Math.min(this.sim.dmg.trailer, 0.1); this.sim.dmg.cargo = 0;
    if (!this.sim.engineOn) this.sim.toggleEngine();
    this.cameraShake = 0; truck.crashed = false;
    this.ui.toast('Грузовик возвращён на дорогу');
  }

  // ------------------------------------------------------------------------------------------ данные для интерфейса
  hudData() {
    const sim = this.sim, W = this.weather;
    const truck = this.truck;
    const kmh = Math.abs(sim.speed) * 3.6;
    const r = truck.route;
    let limit = r ? (r.speedLimit || 80) : 80;
    const blinkOn = (Math.floor(this.time * 2.6) % 2) === 0;
    const hh = Math.floor(W.hour) % 24, mm = Math.floor((W.hour % 1) * 60);
    const d = sim.dmg;
    const job = this.nav.currentJob;
    const blinkL = (sim.blink === -1 || sim.hazards) && blinkOn, blinkR = (sim.blink === 1 || sim.hazards) && blinkOn;
    return {
      blinkL, blinkR, reverse: sim.reverse, routeName: r ? r.name : '',
      job: job ? { state: job.state, cargo: job.cargo, fromLoc: job.fromLoc || job.from, toLoc: job.toLoc || job.to, pay: job.pay, t: job.t, time: job.time } : null,
      kmh, rpm: sim.rpm, gear: sim.gearLabel, engine: sim.engineOn || sim.engineStarting > 0, starting: sim.engineStarting > 0,
      hazards: sim.hazards,
      lights: sim.lights, wiper: sim.wiperMode, handbrake: this.input.handbrake,
      pneumo: sim.pneumo, warn: sim.pneumoWarn || d.total > 0.5 || d.air > 0, damage: d.total, front: d.front, glass: d.glass, cab: d.cab, trailer: d.trailer, air: d.air,
      engineDamaged: !!sim.engineDamaged, odo: sim.odo, limit, over: kmh > limit + 4,
      clock: (hh < 10 ? '0' : '') + hh + ':' + (mm < 10 ? '0' : '') + mm,
      weather: W.presetId, weatherName: W.current.name, region: this.regionName, inTunnel: this.inTunnelNow,
      routeS: truck.routeS, navNext: this.nav.next,
      dest: this.nav.dest, remaining: this.nav.remaining, delivered: this.nav.delivered, earned: this.nav.earned,
      camera: this.cameras.mode, autopilot: this.autopilot.enabled, crash: this.crashTest.running ? this.crashTest.phase : null,
      slowmo: this.slowmo, speedMs: sim.speed, truckName: truck.def.name, trailerName: (TRAILERS.find((t) => t.id === this.trailerId) || {}).name,
      onRoad: truck.onRoad, fps: this.fps, throttle: sim.throttle, brake: sim.brake, steer: sim.steer,
      lightsAuto: this.settings.autoLights, blink: sim.blink, highBeam: sim.lights === 3, snow: W.snowCover, wet: W.wetness, exposure: this.exposure,
    };
  }

  // служебные методы для проверок и съёмки
  teleport(routeId, s, dir, lane = 0) { return this.placeAt(routeId, s, dir, lane); }
  // уклон поверхности вдоль направления движения (рад, + — подъём)
  slopeAt(x, z, fx, fz) {
    const t = this.terrain, h = 1.6;
    const a = t.sample(x + fx * h, z + fz * h), b = t.sample(x - fx * h, z - fz * h);
    if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
    return clamp(Math.atan2(a - b, 2 * h), -0.6, 0.6);
  }
  setSlowmo(v) { this.slowmo = clamp(v, 0.1, 1); this.events.emit('slowmo', this.slowmo); }
}

function tick() { return new Promise((r) => setTimeout(r, 0)); }

Object.assign(EH, { Game, VERSION, PROFILE_NAME, TRUCKS, PAINTS, DISCS, TRAILERS, WEATHER_PRESETS, TIMES_OF_DAY, QUALITY_PRESETS, DEFAULT_CUSTOM, REG, REGION_NAMES, storeGet, storeSet });
})();

// ===== ui.js =====
(function(){
// Интерфейс «ЕвроРейс»: HUD, сенсорные кнопки, меню, гараж, карта, съёмка, фото, настройки.
const EH = window.EH;
const {
  TRUCKS, PAINTS, DISCS, TRAILERS, WEATHER_PRESETS, TIMES_OF_DAY, QUALITY_PRESETS, DEFAULT_CUSTOM, REG, REGION_NAMES,
} = EH;
const CAMERA_MODES = EH.CAMERA_MODES;
const ACCESSORY_SETS = EH.ACCESSORY_SETS, TRAILER_PAINTS = EH.TRAILER_PAINTS, INTERIOR_COLORS = EH.INTERIOR_COLORS;

const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const COL = (c) => '#' + c.toString(16).padStart(6, '0');

class UI {
  constructor(game, root) {
    this.game = game;
    this.root = root;
    this.hudOn = true;
    this.photo = false;
    this.cinematic = false;
    this.touchMove = { x: 0, y: 0, up: 0 };
    this.toastT = 0;
    this.t = 0;
    this.hudTimer = 0;
    this.mapTimer = 0;
    this.panel = null; // открытая боковая панель
    this.modals = new Set();
    this.caption = null;
  }

  // ----------------------------------------------------------------------------------------- построение
  build() {
    const r = this.root;
    r.innerHTML = '';
    // HUD
    const hud = this.hud = el('div'); hud.id = 'hud';
    hud.innerHTML = `
      <div class="hud-top">
        <div class="chip" id="h-region"></div>
        <div class="chip hidden" id="h-nav"></div>
        <div class="chip hidden" id="h-job"></div>
      </div>
      <div class="hud-right">
        <div class="chip" id="h-clock"></div>
        <div id="h-mapwrap" class="ui-interactive"><canvas id="h-map"></canvas></div>
        <div class="chip hidden" id="h-fps"></div>
      </div>
      <div class="chip" id="h-speed">
        <div class="v">0</div><div class="u">КМ/Ч</div>
        <div class="row"><span id="h-limit">80</span><span id="h-gear">N</span></div>
        <div id="h-inds"><span id="i-bl">◀</span><span id="i-br">▶</span><span id="i-lt">☼</span><span id="i-hb">(P)</span><span id="i-wn">!</span><span id="i-rv">R</span></div>
        <div id="h-dmg"><i></i></div>
      </div>
      <div id="h-crash" class="chip hidden"></div>
      <div id="h-toast"></div>
      <div id="h-caption" class="hidden"></div>`;
    r.appendChild(hud);
    this.$ = (id) => r.querySelector('#' + id);
    this.$('h-mapwrap').addEventListener('click', () => this.toggleMap());

    // сенсорное управление
    const c = this.controls = el('div'); c.id = 'controls';
    c.innerHTML = `
      <div id="tc-wheel" class="tc ui-interactive"><div class="ring"></div><div id="tc-knob"><div class="spoke"></div><div class="hub"></div></div></div>
      <div id="tc-gas" class="pedal tc ui-interactive"><span>ГАЗ</span></div>
      <div id="tc-brake" class="pedal tc ui-interactive"><span>ТОРМОЗ</span></div>
      <div id="tc-topleft">
        <button class="tbtn" data-act="pause" title="Меню">☰</button>
        <button class="tbtn" data-act="camera" title="Камера">📷</button>
        <button class="tbtn" data-act="photo" title="Фоторежим">🖼</button>
        <button class="tbtn" data-act="demo" title="Съёмка">🎬</button>
      </div>
      <div id="tc-leftcol">
        <button class="tbtn" data-act="engine" title="Двигатель">ДВИГ</button>
        <button class="tbtn" data-act="handbrake" title="Ручник">РУЧН</button>
        <button class="tbtn" data-act="reverse" title="Задняя передача">R</button>
        <button class="tbtn" data-act="horn" title="Гудок">ГУДОК</button>
        <button class="tbtn" data-act="hazards" title="Аварийка">△</button>
      </div>
      <div id="tc-rightcol">
        <button class="tbtn" data-act="light" title="Свет">☼</button>
        <button class="tbtn" data-act="wiper" title="Дворники">≋</button>
        <button class="tbtn" data-act="blinkL" title="Поворотник влево">◀</button>
        <button class="tbtn" data-act="blinkR" title="Поворотник вправо">▶</button>
        <button class="tbtn" data-act="recover" title="Вернуть на дорогу">↺</button>
      </div>
      <div id="tc-mid">
        <button class="tbtn" data-act="map" title="Карта">КАРТА</button>
        <button class="tbtn" data-act="jobs" title="Рейсы">РЕЙСЫ</button>
        <button class="tbtn" data-act="garage" title="Гараж">ГАРАЖ</button>
        <button class="tbtn" data-act="navigator" title="Навигатор">НАВ</button>
      </div>`;
    r.appendChild(c);
    c.addEventListener('pointerdown', (e) => e.stopPropagation());
    c.addEventListener('click', (e) => {
      const b = e.target.closest('[data-act]');
      if (!b) return;
      e.stopPropagation();
      this.game.audio.uiClick && this.game.audio.uiClick();
      this.action(b.dataset.act);
    });
    this.btns = {};
    c.querySelectorAll('[data-act]').forEach((b) => { this.btns[b.dataset.act] = b; });
    this.applySettings();
    // панели создаются по требованию
    this.toastEl = this.$('h-toast');
    this.mapCanvas = this.$('h-map');
    this.bindEvents();
  }

  bindEvents() {
    const g = this.game;
    g.events.on('camera', () => this.flashCamera && this.flashCamera());
    g.events.on('start', () => { this.toast('Двигатель запущен. Снимите с ручника (РУЧН) и поезжайте.'); });
    g.events.on('crashhit', () => { this.toast('Удар! Записаны скорость и повреждения.'); });
    g.events.on('impact', (i) => { if (i.strength > 0.25 && !this.game.crashTest.running) this.toast('Столкновение: ' + Math.round(i.strength * 100) + ' %'); });
    g.events.on('tunnel', (v) => { if (v) this.toast('Тоннель. Фары включены, глаза привыкают к темноте…'); });
    g.events.on('region', (n) => { if (g.running) this.toast(n); });
    g.events.on('location', (id) => { this.toast('Место: ' + ((this.game.map.locations.find((l) => l.id === id) || {}).name || id)); });
  }

  action(a) {
    const g = this.game, sim = g.sim, inp = g.input;
    switch (a) {
      case 'pause': this.openPause(); break;
      case 'camera': g.cameras.cycle(); this.toast('Камера: ' + (CAMERA_MODES.find((m) => m.id === g.cameras.mode) || {}).name); break;
      case 'photo': this.togglePhoto(); break;
      case 'demo': this.openDemo(); break;
      case 'engine': if (!sim.engineDamaged) sim.toggleEngine(); else this.toast('Двигатель повреждён. Верните грузовик на дорогу (↺).'); break;
      case 'handbrake': inp.handbrake = !inp.handbrake; if (!inp.handbrake && sim.engineOn) g.audio.airBrake && g.audio.airBrake(); break;
      case 'reverse': if (Math.abs(sim.speed) < 1) inp.reverse = !inp.reverse; else this.toast('Задняя передача — только после остановки'); break;
      case 'horn': sim.hornPress(); break;
      case 'hazards': sim.toggleHazards(); break;
      case 'light': sim.cycleLights(); this.toast(['Свет выключен', 'Габариты', 'Ближний свет', 'Дальний свет'][sim.lights]); break;
      case 'wiper': sim.cycleWiper(); this.toast(['Дворники выключены', 'Прерывистый режим', 'Медленно', 'Быстро'][sim.wiperMode]); break;
      case 'blinkL': sim.toggleBlink(-1); break;
      case 'blinkR': sim.toggleBlink(1); break;
      case 'recover': this.quickRecovery(); break;
      case 'map': this.toggleMap(); break;
      case 'jobs': this.openJobs(); break;
      case 'garage': this.openGarage(); break;
      case 'navigator': this.openNavigator(); break;
      default: break;
    }
  }

  // ----------------------------------------------------------------------------------------- кадр
  frame(rdt) {
    const g = this.game;
    this.t += rdt;
    // тост
    if (this.toastT > 0) { this.toastT -= rdt; if (this.toastT <= 0) this.toastEl.classList.remove('show'); }
    // HUD 10 раз в секунду
    this.hudTimer -= rdt;
    if (this.hudTimer <= 0) { this.hudTimer = 0.1; this.updateHud(); }
    // мини-карта
    this.mapTimer -= rdt;
    if (this.mapTimer <= 0 && this.hudOn && !this.photo) { this.mapTimer = 0.2; this.drawMiniMap(); }
    if (this.mapOpen && (this.fullMapTimer = (this.fullMapTimer || 0) - rdt) <= 0) { this.fullMapTimer = 0.4; this.drawFullMap(); }
    if (this.cineOpen) this.updateCine(rdt);
  }

  updateHud() {
    const g = this.game;
    if (!g.truck) return;
    const d = g.hudData();
    const $ = this.$;
    $('h-region').innerHTML = `<b>${esc(d.region || '—')}</b> <span class="dim">· ${esc(d.routeName || '')}</span>`;
    const navEl = $('h-nav');
    if (d.dest && d.navNext) { navEl.classList.remove('hidden'); navEl.innerHTML = `<span class="arrow"></span>${esc(d.navNext.text)}`; } else navEl.classList.add('hidden');
    const jobEl = $('h-job');
    if (d.job) {
      jobEl.classList.remove('hidden');
      const j = d.job;
      jobEl.innerHTML = j.state === 'pickup' ? `<b>Рейс</b> ${esc(j.cargo)}<br><span class="dim">Погрузка: ${esc(j.fromLoc ? j.fromLoc.name : '')}</span>` : `<b>Груз на борту</b> ${esc(j.cargo)}<br><span class="dim">Выгрузка: ${esc(j.toLoc ? j.toLoc.name : '')} · ${j.pay} €</span>`;
    } else jobEl.classList.add('hidden');
    const v = Math.round(d.kmh);
    $('h-speed').querySelector('.v').textContent = v;
    $('h-speed').querySelector('.u').textContent = g.settings.units === 'mph' ? 'МИЛЬ/Ч' : 'КМ/Ч';
    $('h-speed').classList.toggle('over', d.over);
    $('h-limit').textContent = d.limit;
    $('h-gear').textContent = d.starting ? 'СТАРТ' : (d.engine ? d.gear : 'ВЫКЛ');
    const on = (id, c, cls) => $(id).classList.toggle(cls || 'on', !!c);
    on('i-bl', d.blinkL, 'amb'); on('i-br', d.blinkR, 'amb'); on('i-lt', d.lights >= 2, 'on'); on('i-hb', d.handbrake, 'amb'); on('i-wn', d.warn, 'warn'); on('i-rv', d.reverse, 'amb');
    $('i-lt').classList.toggle('amb', d.highBeam);
    $('h-dmg').firstElementChild.style.width = Math.round(d.damage * 100) + '%';
    $('h-clock').innerHTML = `${this.weatherIcon(d.weather)} <b>${esc(d.clock)}</b> <span class="dim">${esc(d.weatherName || '')}</span>`;
    const fps = $('h-fps');
    if (g.settings.showFps) {
      fps.classList.remove('hidden');
      const info = g.renderer.info;
      fps.textContent = `${d.fps.toFixed(0)} к/с · ${info.render.calls} выз. · ${(info.render.triangles / 1000).toFixed(0)}k треуг.`;
    } else fps.classList.add('hidden');
    // кнопки
    const b = this.btns;
    if (b.engine) {
      b.engine.classList.toggle('on', d.engine);
      b.handbrake.classList.toggle('on', d.handbrake);
      b.reverse.classList.toggle('on', d.reverse);
      b.hazards.classList.toggle('on', d.hazards); b.hazards.classList.add('red');
      b.light.classList.toggle('on', d.lights > 0);
      b.wiper.classList.toggle('on', d.wiper > 0);
      b.blinkL.classList.toggle('on', d.blink === -1); b.blinkR.classList.toggle('on', d.blink === 1);
    }
    const cr = $('h-crash');
    const ct = g.crashTest;
    if (ct.running) {
      cr.classList.remove('hidden');
      const kmh = Math.abs(g.sim.speed) * 3.6;
      if (ct.phase === 'run') cr.innerHTML = `Краш-тест: разгон <b>${kmh.toFixed(0)} км/ч</b> → цель ${ct.speed} км/ч`;
      else cr.innerHTML = `Краш-тест: удар на <b>${(ct.vImpact * 3.6).toFixed(0)} км/ч</b>`;
    } else cr.classList.add('hidden');
  }

  weatherIcon(id) {
    return { sunny: '☀', partly: '⛅', overcast: '☁', fog: '🌫', rain: '🌧', storm: '⛈', snow: '❄', afterrain: '🌅' }[id] || '•';
  }

  drawMiniMap() {
    const c = this.mapCanvas;
    if (!c) return;
    const w = this.$('h-mapwrap').clientWidth || 168, h = this.$('h-mapwrap').clientHeight || 132;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = Math.round(w * dpr), H = Math.round(h * dpr);
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
    const src = this.game.nav.renderMapCanvas(W, H, { range: 300 });
    c.getContext('2d').drawImage(src, 0, 0);
  }

  toast(text, sec = 3.2) {
    if (!this.toastEl) return;
    this.toastEl.textContent = text;
    this.toastEl.classList.add('show');
    this.toastT = sec;
  }

  applySettings() {
    const g = this.game, s = g.settings;
    const root = this.root;
    root.classList.toggle('steer-right', s.steerSide === 'right');
    const wantTouch = s.touchControls === 'on' || (s.touchControls === 'auto' && (g.input ? g.input.touch : ('ontouchstart' in window)));
    this.controlsOn = wantTouch && !this.photo && !this.cinematic;
    this.controls.classList.toggle('hidden', !this.controlsOn);
    this.hud.classList.toggle('off', !s.hud);
  }

  setHud(v) { this.hudOn = v; this.game.settings.hud = v; this.hud.classList.toggle('off', !v); }

  toggleHud() { this.setHud(!this.hudOn); }

  quickRecovery() { this.game.recover(); }

  // ----------------------------------------------------------------------------------------- клавиши
  handleKey(code) {
    if (this.textInputOpen) return false;
    switch (code) {
      case 'Escape':
        if (this.photo) this.togglePhoto();
        else if (this.cinematic) this.toggleCinematic();
        else if (this.mapOpen) this.toggleMap();
        else if (this.panel) this.closePanel();
        else if (this.pauseOpen) this.closePause();
        else this.openPause();
        return true;
      case 'Space': if (this.pauseOpen) { this.closePause(); return true; } return false;
      default: return false;
    }
  }

  // ----------------------------------------------------------------------------------------- общие элементы
  makePanel(id, title, cls) {
    let p = this.root.querySelector('#' + id);
    if (p) return p;
    p = el('div', 'panel ui-interactive ' + (cls || '')); p.id = id;
    p.innerHTML = `<div class="head"><h2>${title}</h2><button class="close" data-close>×</button></div><div class="body"></div>`;
    p.addEventListener('pointerdown', (e) => e.stopPropagation());
    p.addEventListener('click', (e) => { e.stopPropagation(); if (e.target.closest('[data-close]')) this.closeModal(p); });
    this.root.appendChild(p);
    return p;
  }
  openModal(p, pause) {
    p.classList.remove('hidden');
    this.modals.add(p);
    if (pause) { this.game.paused = true; this.wasPausedBy = this.wasPausedBy || new Set(); this.wasPausedBy.add(p.id); }
    if (this.game.audio && this.game.audio.uiClick) this.game.audio.uiClick();
  }
  closeModal(p) {
    p.classList.add('hidden');
    this.modals.delete(p);
    if (this.wasPausedBy && this.wasPausedBy.has(p.id)) { this.wasPausedBy.delete(p.id); if (!this.wasPausedBy.size) this.game.paused = false; }
    if (p.id === 'p-map') this.mapOpen = false;
    if (p.id === 'p-pause') this.pauseOpen = false;
  }
  closeAll() { for (const p of [...this.modals]) this.closeModal(p); this.closePanel(); }

  // боковая панель (гараж, рейсы, навигатор)
  openPanel(name, title, side = 'right') {
    if (this.panel === name && this.sidePanel && !this.sidePanel.classList.contains('hidden')) { this.closePanel(); return null; }
    this.panel = name;
    if (!this.sidePanel) {
      const p = this.sidePanel = el('div', 'panel ui-interactive'); p.id = 'side-panel';
      p.innerHTML = `<div class="head"><h2></h2><button class="close" data-close>×</button></div><div class="body"></div>`;
      p.addEventListener('pointerdown', (e) => e.stopPropagation());
      p.addEventListener('click', (e) => { e.stopPropagation(); if (e.target.closest('[data-close]')) this.closePanel(); });
      this.root.appendChild(p);
    }
    const p = this.sidePanel;
    p.querySelector('h2').textContent = title;
    p.classList.toggle('left', side === 'left');
    p.classList.remove('hidden');
    return p.querySelector('.body');
  }
  closePanel() { if (this.sidePanel) this.sidePanel.classList.add('hidden'); this.panel = null; }

  groupTitle(parent, text) { parent.appendChild(el('div', 'group-title', text)); }
  optGrid(parent, items, current, cb, cls) {
    const grid = el('div', cls || 'opts');
    items.forEach((it) => {
      const b = el('button', 'opt' + (it.id === current ? ' on' : ''), (it.html || esc(it.name)) + (it.sub ? `<small>${esc(it.sub)}</small>` : ''));
      b.onclick = () => { this.game.audio.uiClick && this.game.audio.uiClick(); cb(it.id); };
      grid.appendChild(b);
    });
    parent.appendChild(grid);
    return grid;
  }
  toggleRow(parent, label, sub, value, cb) {
    const row = el('div', 'row', `<div><div class="lab">${label}</div>${sub ? `<div class="sub">${sub}</div>` : ''}</div>`);
    const sw = el('div', 'sw' + (value ? ' on' : ''), '<i></i>');
    sw.className = 'sw ui-interactive' + (value ? ' on' : '');
    sw.onclick = () => { const v = !sw.classList.contains('on'); sw.classList.toggle('on', v); cb(v); };
    row.appendChild(sw); parent.appendChild(row);
    return sw;
  }
  segRow(parent, label, sub, options, value, cb) {
    const row = el('div', 'row', `<div><div class="lab">${label}</div>${sub ? `<div class="sub">${sub}</div>` : ''}</div>`);
    const seg = el('div', 'seg ui-interactive');
    options.forEach((o) => {
      const b = el('button', o.id === value ? 'on' : '', esc(o.name));
      b.onclick = () => { seg.querySelectorAll('button').forEach((x) => x.classList.remove('on')); b.classList.add('on'); cb(o.id); };
      seg.appendChild(b);
    });
    row.appendChild(seg); parent.appendChild(row);
    return seg;
  }
  sliderRow(parent, label, min, max, step, value, fmt, cb) {
    const row = el('div', 'row', `<div><div class="lab">${label}</div></div>`);
    const val = el('div', 'val');
    const inp = el('input'); inp.type = 'range'; inp.min = min; inp.max = max; inp.step = step; inp.value = value;
    inp.oninput = () => { cb(parseFloat(inp.value)); out.textContent = fmt(parseFloat(inp.value)); };
    const out = el('span', 'dim', fmt(value));
    val.appendChild(inp); val.appendChild(out); row.appendChild(val); parent.appendChild(row);
    return inp;
  }
}

EH.UI = UI;


})();

// ===== ui2.js =====
(function(){
// Часть интерфейса: пауза, настройки, карта, гараж, рейсы, навигатор, съёмка, фоторежим, отчёт краш-теста.
(function () {
  const EH = window.EH;
  const UI = EH.UI;
  const P = UI.prototype;
  const { TRUCKS, PAINTS, DISCS, TRAILERS, WEATHER_PRESETS, TIMES_OF_DAY, QUALITY_PRESETS, DEFAULT_CUSTOM, REG, REGION_NAMES } = EH;
  const CAMERA_MODES = EH.CAMERA_MODES, ACCESSORY_SETS = EH.ACCESSORY_SETS, TRAILER_PAINTS = EH.TRAILER_PAINTS, INTERIOR_COLORS = EH.INTERIOR_COLORS;
  const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const COL = (c) => '#' + c.toString(16).padStart(6, '0');

  // ----------------------------------------------------------------------------------------- пауза
  P.openPause = function () {
    const g = this.game;
    const p = this.makePanel('p-pause', 'Меню');
    const b = p.querySelector('.body');
    b.innerHTML = '';
    const mk = (label, cls, fn) => { const x = el('button', 'btn ' + (cls || ''), label); x.onclick = fn; b.appendChild(x); return x; };
    mk('Продолжить', 'primary', () => this.closePause());
    mk('Съёмка и демо', '', () => { this.closePause(); this.openDemo(); });
    mk('Гараж', '', () => { this.closePause(); this.openGarage(); });
    mk('Рейсы и навигатор', '', () => { this.closePause(); this.openJobs(); });
    mk('Карта мира', '', () => { this.closePause(); this.toggleMap(); });
    mk('Настройки', '', () => this.openSettings());
    mk('Управление', '', () => this.openHelp());
    const st = g.hudData();
    b.appendChild(el('div', 'note', `${esc(st.truckName)} · ${esc(st.trailerName || '')}<br>Пробег: ${st.odo.toFixed(1)} км · Рейсов: ${st.delivered} · Заработано: ${st.earned} €<br>Регион: ${esc(st.region)} · Погода: ${esc(st.weatherName)}`));
    this.pauseOpen = true;
    this.openModal(p, true);
  };
  P.closePause = function () { const p = this.root.querySelector('#p-pause'); if (p) this.closeModal(p); };

  // ----------------------------------------------------------------------------------------- справка по управлению
  P.openHelp = function () {
    const p = this.makePanel('p-help', 'Управление', '');
    p.id = 'p-help';
    p.style.cssText = 'left:50%;top:50%;transform:translate(-50%,-50%);width:min(560px,94vw);max-height:92vh';
    const b = p.querySelector('.body');
    b.innerHTML = `
      <div class="note"><b>Телефон:</b> сенсорный руль слева (или справа — в настройках), педали «ГАЗ» и «ТОРМОЗ», кнопки света, дворников, поворотников, ручника, двигателя. Перетаскивайте по экрану, чтобы оглядеться; щипок — приблизить. Двойное касание в кабине — взгляд прямо за руль.</div>
      <div class="note"><b>Клавиатура:</b></div>
      <div class="keys">
        <kbd>W / ↑</kbd><span>газ</span><kbd>S / ↓</kbd><span>тормоз</span><kbd>A D / ← →</kbd><span>руль</span><kbd>Пробел</kbd><span>тормоз</span>
        <kbd>E</kbd><span>двигатель</span><kbd>X</kbd><span>стояночный (воздушный) тормоз</span><kbd>T</kbd><span>передний ход / задний</span><kbd>H</kbd><span>гудок</span>
        <kbd>L</kbd><span>свет (выкл → габариты → ближний → дальний)</span><kbd>[ ]</kbd><span>поворотники</span><kbd>B</kbd><span>аварийная сигнализация</span><kbd>V</kbd><span>дворники</span>
        <kbd>F</kbd><span>следующая камера (1–8 — выбор)</span><kbd>мышь</kbd><span>обзор, колесо — зум</span><kbd>P</kbd><span>фоторежим</span><kbd>C</kbd><span>режим кино</span><kbd>I</kbd><span>скрыть интерфейс</span>
        <kbd>M</kbd><span>карта</span><kbd>J</kbd><span>рейсы</span><kbd>N</kbd><span>навигатор</span><kbd>G</kbd><span>гараж</span><kbd>U</kbd><span>меню съёмки</span><kbd>O</kbd><span>настройки</span>
        <kbd>R</kbd><span>вернуть грузовик на дорогу</span><kbd>K</kbd><span>автопилот</span><kbd>Y</kbd><span>краш-тест</span><kbd>Esc</kbd><span>меню</span>
        <kbd>W A S D, Q E, R F</kbd><span>свободная камера: движение вбок/вперёд, поворот, вверх/вниз (Shift — быстрее)</span>
        <kbd>Shift</kbd><span>моторный тормоз (замедлитель)</span>
      </div>
      <div class="note"><b>Геймпад:</b> левый стик — руль, RT/LT — газ/тормоз, A — гудок, X — задний ход, Y — камера, Start — ручник.</div>
      <div class="note">Помощь в управлении и обратный порядок педалей настраиваются в «Настройках».</div>`;
    this.openModal(p, true);
  };

  // ----------------------------------------------------------------------------------------- настройки
  P.openSettings = function () {
    const g = this.game, s = g.settings;
    const p = this.makePanel('p-settings', 'Настройки');
    const b = p.querySelector('.body');
    b.innerHTML = '';
    const save = () => { g.saveSettings(); g.applySettings(); };
    this.groupTitle(b, 'Графика');
    this.segRow(b, 'Качество', 'Детализация, тени, зеркала, растительность. Снижает нагрузку, не меняя замысел сцены.',
      Object.keys(QUALITY_PRESETS).map((k) => ({ id: k, name: QUALITY_PRESETS[k].label })), g.qualityName, (v) => { g.setQuality(v); this.toast('Качество: ' + QUALITY_PRESETS[v].label); });
    this.segRow(b, 'Зеркала заднего вида', 'Реальная дорога в зеркалах (отдельный рендер)', [{ id: 'auto', name: 'Авто' }, { id: 'high', name: 'Чёткие' }, { id: 'off', name: 'Выкл' }], s.mirrorQuality, (v) => { s.mirrorQuality = v; save(); });
    this.sliderRow(b, 'Угол обзора в кабине', 0.8, 1.3, 0.05, s.fov, (v) => Math.round(v * 100) + ' %', (v) => { s.fov = v; save(); });
    this.sliderRow(b, 'Загрязнение стекла', 0, 1, 0.05, s.glassDirt, (v) => Math.round(v * 100) + ' %', (v) => { s.glassDirt = v; save(); });
    this.toggleRow(b, 'Покачивание и инерция камеры', 'Повороты головы на кочках, клевки и крен кабины. Выключите для съёмки.', s.headFx, (v) => { s.headFx = v; save(); });
    this.toggleRow(b, 'Автоматический свет фар', 'Фары включаются в темноте и в тоннелях', s.autoLights, (v) => { s.autoLights = v; save(); });
    this.toggleRow(b, 'Счётчик кадров (FPS)', '', s.showFps, (v) => { s.showFps = v; save(); });
    this.groupTitle(b, 'Управление');
    this.segRow(b, 'Экранные кнопки', '', [{ id: 'auto', name: 'Авто' }, { id: 'on', name: 'Вкл' }, { id: 'off', name: 'Выкл' }], s.touchControls, (v) => { s.touchControls = v; save(); });
    this.segRow(b, 'Сторона сенсорного руля', '', [{ id: 'left', name: 'Слева' }, { id: 'right', name: 'Справа' }], s.steerSide, (v) => { s.steerSide = v; save(); });
    this.toggleRow(b, 'Помощь в управлении', 'Руль становится чувствительнее на скорости — удобнее на телефоне', s.driveAssist, (v) => { s.driveAssist = v; save(); });
    this.toggleRow(b, 'Задняя передача удержанием тормоза', 'Нет: только кнопкой R/T', s.reverseHold, (v) => { s.reverseHold = v; save(); });
    this.groupTitle(b, 'Звук и мир');
    this.sliderRow(b, 'Громкость', 0, 1, 0.05, s.volume, (v) => Math.round(v * 100) + ' %', (v) => { s.volume = v; save(); });
    this.toggleRow(b, 'Без звука', '', s.muted, (v) => { s.muted = v; save(); });
    this.sliderRow(b, 'Плотность трафика', 0, 1, 0.1, s.trafficDensity, (v) => Math.round(v * 100) + ' %', (v) => { s.trafficDensity = v; g.setTraffic(v); save(); });
    this.sliderRow(b, 'Течение времени', 0, 4, 1, s.timeFlow, (v) => (v ? '×' + v : 'стоит'), (v) => { s.timeFlow = v; g.weather.timeScale = v; save(); });
    this.toggleRow(b, 'Авария на трассе', 'Дорожная сцена с полицией и перекрытой полосой на автобане A7', g.accidentEnabled, (v) => g.setAccident(v));
    this.toggleRow(b, 'Подсказки', '', s.hints, (v) => { s.hints = v; save(); });
    b.appendChild(el('div', 'note', 'Профиль: <b>eurohaul-profile</b> (сохраняется на этом устройстве). Версия ' + EH.VERSION + '.'));
    const rb = el('button', 'btn small', 'Сбросить прогресс');
    rb.onclick = () => { try { localStorage.removeItem('eurohaul-profile:profile'); localStorage.removeItem('eurohaul-profile:settings'); localStorage.removeItem('eurohaul-profile:accident'); } catch (e) { /* */ } location.reload(); };
    b.appendChild(rb);
    this.openModal(p, true);
  };

  // ----------------------------------------------------------------------------------------- карта
  P.toggleMap = function () {
    const g = this.game;
    const p = this.makePanel('p-map', 'Карта мира «ЕвроРейс»');
    if (this.mapOpen) { this.closeModal(p); return; }
    const b = p.querySelector('.body');
    if (!b.dataset.built) {
      b.dataset.built = '1';
      b.innerHTML = '<canvas id="map-canvas"></canvas><div class="map-side" id="map-side"></div>';
      const c = b.querySelector('#map-canvas');
      c.addEventListener('pointerdown', (e) => {
        const r = c.getBoundingClientRect();
        const x = (e.clientX - r.left) * c.width / r.width, y = (e.clientY - r.top) * c.height / r.height;
        const dest = g.nav.pickDestination(x, y);
        if (dest) { g.nav.setDestination(dest); this.toast('Цель: ' + dest.name); this.drawFullMap(); this.buildMapSide(); }
      });
      this.buildMapSide();
    }
    this.mapOpen = true;
    this.openModal(p, true);
    requestAnimationFrame(() => this.drawFullMap());
  };
  P.buildMapSide = function () {
    const g = this.game, side = this.root.querySelector('#map-side');
    if (!side) return;
    side.innerHTML = '';
    this.groupTitle(side, 'Поехать в регион');
    g.map.locations.filter((l) => l.id !== 'crash' && l.id !== 'tunnel' && l.id !== 'accident').forEach((l) => {
      const x = el('button', 'opt', esc(l.name));
      x.onclick = () => { g.goToLocation(l.id); this.toast('Место: ' + l.name); this.drawFullMap(); };
      side.appendChild(x);
    });
    this.groupTitle(side, 'Проложить маршрут');
    g.nav.locationMarkers().forEach((m) => {
      const n = g.map.routes.map((r) => ({ r, n: r.nearest(m.x, m.z) })).sort((a, b) => a.n.dist - b.n.dist)[0];
      const x = el('button', 'opt', 'Флажок: ' + esc(m.name));
      x.onclick = () => { g.nav.setDestination({ routeId: n.r.id, s: n.n.s, dir: 1, name: m.name }); this.toast('Маршрут построен: ' + m.name); this.drawFullMap(); };
      side.appendChild(x);
    });
    const clear = el('button', 'opt', 'Убрать маршрут');
    clear.onclick = () => { g.nav.dest = null; g.nav.routeInfo = null; g.nav.next = null; this.drawFullMap(); };
    side.appendChild(clear);
    side.appendChild(el('div', 'note', `Дорог: ${g.map.drivableKm().toFixed(1)} км. Коснитесь дороги на карте, чтобы поставить цель.`));
  };
  P.drawFullMap = function () {
    const c = this.root.querySelector('#map-canvas');
    if (!c || !this.mapOpen) return;
    const r = c.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = Math.round(r.width * dpr), H = Math.round(r.height * dpr);
    if (W < 10) return;
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
    this.game.nav.renderFullMap(c);
  };

  // ----------------------------------------------------------------------------------------- гараж
  P.openGarage = function () {
    const g = this.game, inp = g.input, sim = g.sim;
    if (!g.truck) return;
    const body = this.openPanel('garage', 'Гараж', 'right');
    if (!body) return;
    this.groupTitle(body, 'Тягач');
    const def = g.truckDef;
    const custom = g.custom;
    const trucks = el('div', 'big-choice');
    TRUCKS.forEach((t) => {
      const b = el('button', 'opt' + (t.id === def.id ? ' on' : ''), `<b>${esc(t.name)}</b><small>${esc(t.axle)} · ${t.power} л.с. · ${t.year}</small>`);
      b.onclick = () => { if (t.id !== def.id) { g.setTruck(t.id, {}); this.toast(t.name + ' — готов к движению'); this.openGarageRefresh(); } };
      trucks.appendChild(b);
    });
    body.appendChild(trucks);
    body.appendChild(el('div', 'note', esc(def.desc)));
    this.groupTitle(body, 'Полуприцеп');
    this.optGrid(body, TRAILERS.map((t) => ({ id: t.id, name: t.name, sub: t.desc })), g.trailerId, (id) => { g.setTrailer(id); this.toast('Прицеп: ' + TRAILERS.find((t) => t.id === id).name); this.openGarageRefresh(); });
    this.groupTitle(body, 'Цвет тягача');
    const sw = el('div', 'swatches');
    const cur = custom.color != null ? custom.color : def.paint;
    PAINTS.forEach((c) => {
      const b = el('button', 'swatch' + (c.color === cur ? ' on' : ''));
      b.style.background = COL(c.color); b.title = c.name;
      b.onclick = () => { g.setTruck(def.id, { color: c.color }); this.openGarageRefresh(); };
      sw.appendChild(b);
    });
    const own = el('input'); own.type = 'color'; own.value = COL(cur); own.style.cssText = 'width:44px;height:40px;border:0;background:none;pointer-events:auto';
    own.onchange = () => { g.setTruck(def.id, { color: parseInt(own.value.slice(1), 16) }); };
    sw.appendChild(own);
    body.appendChild(sw);
    this.groupTitle(body, 'Цвет прицепа');
    const sw2 = el('div', 'swatches');
    TRAILER_PAINTS.forEach((c) => {
      const b = el('button', 'swatch' + (custom.trailerColor === c.color ? ' on' : ''));
      b.style.background = COL(c.color); b.title = c.name;
      b.onclick = () => { g.setTruck(def.id, { trailerColor: c.color }); this.openGarageRefresh(); };
      sw2.appendChild(b);
    });
    body.appendChild(sw2);
    this.groupTitle(body, 'Диски колёс');
    this.optGrid(body, DISCS.map((d) => ({ id: d.id, name: d.name })), custom.disc, (id) => { g.setTruck(def.id, { disc: id }); this.openGarageRefresh(); });
    this.groupTitle(body, 'Дополнительное оборудование');
    this.toggleRow(body, 'Дополнительные фары', 'Люстра на крыше и в бампере', custom.extraLights, (v) => { g.setTruck(def.id, { extraLights: v }); });
    this.toggleRow(body, 'Кенгурин (силовой бампер)', '', custom.bullbar, (v) => { g.setTruck(def.id, { bullbar: v }); });
    this.toggleRow(body, 'Проблесковые маячки', '', custom.beacons, (v) => { g.setTruck(def.id, { beacons: v }); });
    this.groupTitle(body, 'Аксессуары в кабине');
    this.optGrid(body, ACCESSORY_SETS.map((a) => ({ id: a.id, name: a.name })), custom.accessoriesSet || 'full', (id) => { g.setTruck(def.id, { accessoriesSet: id }); this.openGarageRefresh(); });
    this.groupTitle(body, 'Цвет отделки салона');
    const sw3 = el('div', 'swatches');
    INTERIOR_COLORS.forEach((c) => {
      const b = el('button', 'swatch' + (custom.interiorColor === c.color ? ' on' : ''));
      b.style.background = COL(c.color); b.title = c.name;
      b.onclick = () => { g.setTruck(def.id, { interiorColor: c.color }); this.openGarageRefresh(); };
      sw3.appendChild(b);
    });
    body.appendChild(sw3);
    this.groupTitle(body, 'Действия');
    const acts = el('div', 'opts');
    const b1 = el('button', 'opt', 'Отремонтировать'); b1.onclick = () => { sim.dmg.front = sim.dmg.cab = sim.dmg.glass = sim.dmg.trailer = sim.dmg.cargo = sim.dmg.total = 0; sim.dmg.wheel.fill(0); sim.dmg.air = 0; sim.engineDamaged = false; g.truck.crashed = false; this.toast('Грузовик отремонтирован'); };
    const b2 = el('button', 'opt', 'На старт'); b2.onclick = () => { g.placeAtStart(); this.toast('Грузовик на грузовом дворе «Рейнтор»'); };
    const b3 = el('button', 'opt', 'Посмотреть снаружи'); b3.onclick = () => { g.cameras.setMode('external'); this.closePanel(); };
    acts.append(b1, b2, b3); body.appendChild(acts);
    body.appendChild(el('div', 'note', 'Сцепка задаётся здесь: выбранный тягач и прицеп сразу готовы к движению. Ручная сцепка и расцепка в игре не предусмотрены.'));
  };
  P.openGarageRefresh = function () { if (this.panel === 'garage') { this.closePanel(); this.openGarage(); } };

  // ----------------------------------------------------------------------------------------- рейсы
  P.openJobs = function () {
    const g = this.game, nav = g.nav;
    const body = this.openPanel('jobs', 'Рейсы и навигатор', 'left');
    if (!body) return;
    body.appendChild(el('div', 'note', `Выполнено рейсов: <b>${nav.delivered}</b> · Заработано: <b>${nav.earned} €</b>. Груз принимается на точке погрузки (остановитесь у отметки), прицеп меняется на нужный тип, выгрузка — на точке назначения.`));
    if (nav.currentJob) {
      const j = nav.currentJob;
      const box = el('div', 'job', `<b>Текущий рейс: ${esc(j.cargo)}</b><div class="meta">${j.state === 'pickup' ? 'Едьте на погрузку: ' + esc(j.fromLoc.name) : 'Везите груз: ' + esc(j.toLoc.name)} · оплата <span class="pay">${j.pay} €</span></div>`);
      const cancel = el('button', 'btn small', 'Отменить рейс');
      cancel.onclick = () => { nav.currentJob = null; nav.dest = null; nav.routeInfo = null; nav.next = null; this.toast('Рейс отменён'); this.openJobsRefresh(); };
      box.appendChild(cancel);
      body.appendChild(box);
    }
    this.groupTitle(body, 'Доступные заказы');
    nav.jobs.forEach((j, i) => {
      const from = g.map.locations.find((l) => l.id === j.from), to = g.map.locations.find((l) => l.id === j.to);
      const box = el('div', 'job', `<b>${esc(j.cargo)}</b><div class="meta">${esc(from.name)} → ${esc(to.name)}<br>Прицеп: ${esc((TRAILERS.find((t) => t.id === j.trailer) || {}).name || '')} · оплата <span class="pay">${j.pay} €</span></div>`);
      const b = el('button', 'btn small primary', 'Взять рейс');
      b.onclick = () => { nav.jobStart(j); g.audio.uiOk && g.audio.uiOk(); this.toast('Рейс принят. Точка погрузки — на навигаторе.'); this.openJobsRefresh(); };
      box.appendChild(b);
      body.appendChild(box);
    });
    this.groupTitle(body, 'Свободная езда');
    body.appendChild(el('div', 'note', 'Можно отказаться от заказов и просто кататься по миру. Заправка, платные дороги и штрафы в игре не имитируются.'));
  };
  P.openJobsRefresh = function () { if (this.panel === 'jobs') { this.closePanel(); this.openJobs(); } };

  // ----------------------------------------------------------------------------------------- навигатор
  P.openNavigator = function () {
    const g = this.game, nav = g.nav;
    const body = this.openPanel('navigator', 'Навигатор', 'left');
    if (!body) return;
    this.groupTitle(body, 'Цель маршрута');
    this.optGrid(body, nav.locationMarkers().map((m) => ({ id: m.name, name: m.name })), nav.dest ? nav.dest.name.replace(/^(Погрузка|Выгрузка): /, '') : null, (id) => {
      const m = nav.locationMarkers().find((q) => q.name === id);
      const n = g.map.routes.map((r) => ({ r, n: r.nearest(m.x, m.z) })).sort((a, b) => a.n.dist - b.n.dist)[0];
      nav.setDestination({ routeId: n.r.id, s: n.n.s, dir: 1, name: m.name });
      this.toast('Маршрут: ' + m.name);
      this.closePanel();
    });
    const clr = el('button', 'opt', 'Убрать маршрут'); clr.style.marginTop = '6px';
    clr.onclick = () => { nav.dest = null; nav.routeInfo = null; nav.next = null; this.toast('Маршрут убран'); };
    body.appendChild(clr);
    this.groupTitle(body, 'Поехать сразу');
    this.optGrid(body, g.map.locations.filter((l) => l.id !== 'crash').map((l) => ({ id: l.id, name: l.name })), null, (id) => { g.goToLocation(id); this.closePanel(); });
    body.appendChild(el('div', 'note', 'Маршрут строится по дорожной сети: через магистраль A7 и съезды. Подсказки появляются слева вверху и на экране навигатора в кабине.'));
  };

  // ----------------------------------------------------------------------------------------- съёмка (демо-меню)
  P.openDemo = function () {
    const g = this.game;
    let p = this.root.querySelector('#p-demo');
    if (!p) {
      p = el('div', 'panel ui-interactive'); p.id = 'p-demo';
      p.innerHTML = `<div class="head"><h2>Съёмка и демо</h2><button class="close" data-close>×</button></div><div class="body"></div>`;
      p.addEventListener('pointerdown', (e) => e.stopPropagation());
      p.addEventListener('click', (e) => { e.stopPropagation(); if (e.target.closest('[data-close]')) this.closeModal(p); });
      this.root.appendChild(p);
      this.buildDemo(p.querySelector('.body'));
    }
    if (!p.classList.contains('hidden')) { this.closeModal(p); return; }
    this.refreshDemo();
    this.openModal(p, false);
  };
  P.buildDemo = function (b) {
    const g = this.game;
    b.innerHTML = '';
    const sec = (id, title) => { const d = el('div'); d.id = 'demo-' + id; b.appendChild(el('div', 'group-title', title)); b.appendChild(d); return d; };
    sec('loc', 'Место');
    sec('weather', 'Погода (8 состояний)');
    sec('time', 'Время суток');
    sec('truck', 'Тягач и прицеп');
    sec('traffic', 'Плотность трафика');
    sec('camera', 'Камера');
    sec('fx', 'Эффекты и съёмка');
    const acts = sec('act', 'Действия');
    const mk = (label, cls, fn) => { const x = el('button', 'btn ' + (cls || ''), label); x.onclick = fn; acts.appendChild(x); return x; };
    const wrap = el('div', 'opts'); acts.appendChild(wrap);
    const mk2 = (label, cls, fn) => { const x = el('button', 'opt', label); x.onclick = fn; wrap.appendChild(x); return x; };
    mk2('Запустить краш-тест', () => { this.closeModal(this.root.querySelector('#p-demo')); this.startCrashDialog(); });
    mk2('Проехать мимо (автопилот)', () => { g.autopilot.toggle(); this.toast(g.autopilot.enabled ? 'Автопилот включён — переключайте камеры' : 'Автопилот выключен'); this.refreshDemo(); });
    mk2('Режим кино', () => { this.closeModal(this.root.querySelector('#p-demo')); this.toggleCinematic(); });
    mk2('Фоторежим', () => { this.closeModal(this.root.querySelector('#p-demo')); this.togglePhoto(); });
    mk2('Скрыть интерфейс', () => { this.closeModal(this.root.querySelector('#p-demo')); this.setHud(false); });
    b.appendChild(el('div', 'note', 'Погода и время суток меняются плавно. Камера «Кабина» всегда занимает штатное место — за рулём по оси кресла. Свободная камера: W A S D, Q/E — поворот, R/F — вверх/вниз, Shift — быстрее (на телефоне — экранные стрелки).'));
  };
  P.refreshDemo = function () {
    const g = this.game, q = (id) => this.root.querySelector('#demo-' + id);
    if (!q('loc')) return;
    const fill = (id, items, cur, cb) => { const d = q(id); d.innerHTML = ''; this.optGrid(d, items, cur, cb); };
    fill('loc', g.map.locations.map((l) => ({ id: l.id, name: l.name })), this.lastLoc || null, (id) => {
      this.lastLoc = id;
      g.goToLocation(id);
      const defW = { autobahn: 'partly', alps: 'snow', fjord: 'rain', village: 'afterrain', port: 'rain', tunnel: 'sunny', accident: 'overcast', crash: 'sunny' }[id];
      if (defW) { g.setWeather(defW, true); }
      if (id === 'accident') g.accidentActive = true;
      this.refreshDemo();
    });
    fill('weather', WEATHER_PRESETS.map((w) => ({ id: w.id, name: w.name })), g.weather.presetId, (id) => { g.setWeather(id, false); this.refreshDemo(); });
    const hrs = g.weather.hourTarget;
    let curT = null; for (const t of TIMES_OF_DAY) if (Math.abs(t.hour - hrs) < 0.2) curT = t.id;
    fill('time', TIMES_OF_DAY.map((t) => ({ id: t.id, name: t.name, sub: String(Math.floor(t.hour)).padStart(2, '0') + ':' + String(Math.floor((t.hour % 1) * 60)).padStart(2, '0') })), curT, (id) => { g.setTime(id, false); this.refreshDemo(); });
    const td = q('truck'); td.innerHTML = '';
    this.optGrid(td, TRUCKS.map((t) => ({ id: t.id, name: t.name, sub: t.axle + ' · ' + t.power + ' л.с.' })), g.truckDef.id, (id) => { g.setTruck(id, {}); this.refreshDemo(); });
    td.appendChild(el('div', 'note', 'Полуприцеп'));
    this.optGrid(td, TRAILERS.map((t) => ({ id: t.id, name: t.name })), g.trailerId, (id) => { g.setTrailer(id); this.refreshDemo(); });
    fill('traffic', [{ id: '0', name: 'Нет' }, { id: '0.3', name: 'Редкий' }, { id: '0.6', name: 'Обычный' }, { id: '1', name: 'Плотный' }], String(g.traffic.density), (id) => { g.setTraffic(parseFloat(id)); g.settings.trafficDensity = parseFloat(id); g.saveSettings(); this.refreshDemo(); });
    fill('camera', CAMERA_MODES.map((c) => ({ id: c.id, name: c.name })), g.cameras.mode, (id) => { g.cameras.setMode(id); if (id === 'cabin' && g.truck) g.truck.cabin.lookCenter(); this.refreshDemo(); });
    const fx = q('fx'); fx.innerHTML = '';
    this.toggleRow(fx, 'Замедление (slow motion)', '', g.slowmo < 1, (v) => { g.setSlowmo(v ? 0.35 : 1); });
    this.toggleRow(fx, 'Убрать интерфейс', '', !this.hudOn, (v) => this.setHud(!v));
    this.toggleRow(fx, 'Автопилот', 'Грузовик сам едет по полосе — можно снимать с любых камер', g.autopilot.enabled, (v) => g.autopilot.set(v));
    this.toggleRow(fx, 'Авария на трассе', 'Полиция, мигалки, закрытая полоса на A7', g.accidentActive, (v) => { g.accidentActive = v; });
    this.toggleRow(fx, 'Покачивание камеры', 'Выключите для «чистой» съёмки из кабины', g.settings.headFx, (v) => { g.settings.headFx = v; g.saveSettings(); });
    this.toggleRow(fx, 'Очистить стёкла и грязь', '', g.settings.glassDirt === 0, (v) => { g.settings.glassDirt = v ? 0 : 0.35; g.saveSettings(); });
  };
  P.startCrashDialog = function () {
    const g = this.game;
    g.crashTest.speed = 85;
    g.cameras.setMode('cabin');
    g.crashTest.start({ speed: 85 });
    this.setCaption('Краш-тест: гружёный тягач разгоняется и врезается в бетонный блок на 85 км/ч', 6);
  };
  P.crashReport = function (ct) {
    const g = this.game, sim = g.sim;
    setTimeout(() => {
      const d = sim.dmg;
      const p = this.makePanel('crash-report', 'Результат краш-теста');
      const b = p.querySelector('.body');
      b.innerHTML = '';
      const stat = (k, v) => b.appendChild(el('div', 'stat', `<span>${k}</span><b>${v}</b>`));
      stat('Скорость в момент удара', (ct.vImpact * 3.6).toFixed(0) + ' км/ч');
      stat('Масса автопоезда', (sim.mass() / 1000).toFixed(1) + ' т');
      stat('Потеря скорости', Math.round(ct.vImpact / Math.max(0.01, ct.vImpact) * 100) + ' %');
      stat('Повреждения переда', Math.round(d.front * 100) + ' %');
      stat('Кабина', Math.round(d.cab * 100) + ' %');
      stat('Лобовое стекло', Math.round(d.glass * 100) + ' %');
      stat('Передние колёса', Math.round(Math.max(d.wheel[0], d.wheel[1]) * 100) + ' %');
      stat('Прицеп', Math.round(d.trailer * 100) + ' %');
      stat('Груз', 'смещение, инерция (' + Math.round((sim.tp ? sim.tp.osc : 0) * 100) + ' %)');
      stat('Двигатель', sim.engineDamaged ? 'заглох' : 'работает');
      b.appendChild(el('div', 'note', 'Упрощённая модель удара: пластическая деформация кабины, осколки стекла и бетона, отскок, рывок прицепа. Это игровая модель, а не инженерный расчёт.'));
      const row = el('div', 'opts');
      const a = el('button', 'opt', 'Повторить'); a.onclick = () => { this.closeModal(p); g.crashTest.start({ speed: ct.speed }); };
      const c = el('button', 'opt', 'Осмотреть снаружи'); c.onclick = () => { this.closeModal(p); g.cameras.setMode('external'); };
      const e = el('button', 'opt', 'Закончить'); e.onclick = () => { this.closeModal(p); g.crashTest.stop(); g.recover(); };
      row.append(a, c, e); b.appendChild(row);
      this.openModal(p, false);
    }, 1400);
  };

  // ----------------------------------------------------------------------------------------- фоторежим
  P.togglePhoto = function () {
    const g = this.game;
    this.photo = !this.photo;
    this.hud.classList.toggle('hidden', this.photo);
    this.controls.classList.toggle('hidden', this.photo || !this.controlsOn);
    if (this.photo) {
      this.closePanel();
      const bar = this.photoBar = el('div', 'ui-interactive'); bar.id = 'photo-bar';
      bar.addEventListener('pointerdown', (e) => e.stopPropagation());
      this.root.appendChild(bar);
      this.buildPhotoBar();
      this.photoPause = g.paused;
    } else {
      if (this.photoBar) { this.photoBar.remove(); this.photoBar = null; }
      this.toast('Выход из фоторежима');
    }
    this.toastT = 0; this.toastEl.classList.remove('show');
  };
  P.buildPhotoBar = function () {
    const g = this.game, bar = this.photoBar;
    if (!bar) return;
    bar.innerHTML = '';
    const sel = el('select');
    CAMERA_MODES.forEach((c) => { const o = el('option', '', esc(c.name)); o.value = c.id; if (c.id === g.cameras.mode) o.selected = true; sel.appendChild(o); });
    sel.onchange = () => { g.cameras.setMode(sel.value); this.syncFreePad(); };
    bar.appendChild(sel);
    const mk = (label, on, fn) => { const b = el('button', 'btn small' + (on ? ' on' : ''), label); b.onclick = () => { fn(); this.buildPhotoBar(); }; bar.appendChild(b); };
    mk(g.paused ? '▶ Движение' : '⏸ Пауза', g.paused, () => { g.paused = !g.paused; });
    mk(g.slowmo < 1 ? 'Замедлено' : 'Замедлить', g.slowmo < 1, () => g.setSlowmo(g.slowmo < 1 ? 1 : 0.25));
    mk('− зум', false, () => g.cameras.pinch(0.85));
    mk('+ зум', false, () => g.cameras.pinch(1.18));
    if (g.cameras.mode === 'cabin') { mk('Прямо', false, () => g.truck.cabin.lookCenter()); }
    const modes = el('select');
    modes.innerHTML = '<option value="">Погода…</option>' + WEATHER_PRESETS.map((w) => `<option value="${w.id}" ${w.id === g.weather.presetId ? 'selected' : ''}>${esc(w.name)}</option>`).join('');
    modes.onchange = () => { if (modes.value) g.setWeather(modes.value, true); };
    bar.appendChild(modes);
    const times = el('select');
    times.innerHTML = '<option value="">Время…</option>' + TIMES_OF_DAY.map((t) => `<option value="${t.id}">${esc(t.name)}</option>`).join('') + '<option value="16.4">День, 16:24</option>';
    times.onchange = () => { if (times.value) g.setTime(times.value, true); };
    bar.appendChild(times);
    mk('Снять кадр', true, () => this.capture());
    mk('Выйти', false, () => this.togglePhoto());
    bar.appendChild(el('span', 'note', ' · свободный ракурс: перетаскивание'));
    this.syncFreePad();
  };
  P.syncFreePad = function () {
    const g = this.game;
    if (this.photoPad) { this.photoPad.remove(); this.photoPad = null; }
    if (g.cameras.mode !== 'free' || (!this.photo && !this.cinematic)) return;
    const pad = this.photoPad = el('div', 'ui-interactive'); pad.id = 'free-pad';
    pad.addEventListener('pointerdown', (e) => e.stopPropagation());
    const tm = this.touchMove;
    const add = (label, x, y, up, col, row) => {
      const b = el('button', 'tbtn', label); b.style.gridColumn = col; b.style.gridRow = row;
      b.addEventListener('pointerdown', (e) => { e.preventDefault(); b.setPointerCapture(e.pointerId); tm.x = x; tm.y = y; tm.up = up; b.classList.add('on'); });
      const off = () => { tm.x = 0; tm.y = 0; tm.up = 0; b.classList.remove('on'); };
      b.addEventListener('pointerup', off); b.addEventListener('pointercancel', off);
      pad.appendChild(b);
    };
    add('▲', 0, -1, 0, 2, 1); add('◀', -1, 0, 0, 1, 2); add('▼', 0, 1, 0, 2, 2); add('▶', 1, 0, 0, 3, 2);
    const up = el('div'); up.style.cssText = 'position:absolute;left:154px;bottom:0;display:flex;flex-direction:column;gap:4px';
    const bu = el('button', 'tbtn', '▲↑'), bd = el('button', 'tbtn', '▼↓');
    bu.addEventListener('pointerdown', (e) => { e.preventDefault(); bu.setPointerCapture(e.pointerId); tm.up = 1; }); bd.addEventListener('pointerdown', (e) => { e.preventDefault(); bd.setPointerCapture(e.pointerId); tm.up = -1; });
    const off2 = () => { tm.up = 0; };
    bu.addEventListener('pointerup', off2); bu.addEventListener('pointercancel', off2); bd.addEventListener('pointerup', off2); bd.addEventListener('pointercancel', off2);
    up.append(bu, bd); pad.appendChild(up);
    this.root.appendChild(pad);
  };
  P.capture = function () {
    const g = this.game;
    try {
      const c = g.renderer.domElement;
      const url = c.toDataURL('image/jpeg', 0.93);
      const a = el('a'); a.href = url; a.download = 'eurohaul-' + Date.now() + '.jpg';
      document.body.appendChild(a); a.click(); a.remove();
    } catch (e) { this.toast('Снимок не сохранён: ' + e.message); }
  };

  // ----------------------------------------------------------------------------------------- режим кино
  P.toggleCinematic = function () {
    const g = this.game;
    this.cinematic = !this.cinematic;
    if (this.cineBar) { this.cineBar.remove(); this.cineBar = null; }
    if (this.cinematic) {
      this.hud.classList.add('hidden'); this.controls.classList.add('hidden');
      const bar = this.cineBar = el('div', 'ui-interactive'); bar.id = 'cine-bar';
      bar.addEventListener('pointerdown', (e) => e.stopPropagation());
      this.root.appendChild(bar);
      this.buildCineBar();
    } else {
      this.applySettings();
      if (this.photoPad) { this.photoPad.remove(); this.photoPad = null; }
      this.setSlowmoOff && this.setSlowmoOff();
    }
  };
  P.setSlowmoOff = function () { this.game.setSlowmo(1); };
  P.buildCineBar = function () {
    const g = this.game, bar = this.cineBar;
    if (!bar) return;
    bar.innerHTML = '';
    const sel = el('select');
    CAMERA_MODES.forEach((c) => { const o = el('option', '', esc(c.name)); o.value = c.id; if (c.id === g.cameras.mode) o.selected = true; sel.appendChild(o); });
    sel.onchange = () => { g.cameras.setMode(sel.value); this.syncFreePad(); };
    bar.appendChild(sel);
    const mk = (label, on, fn) => { const b = el('button', 'btn small' + (on ? ' on' : ''), label); b.onclick = () => { fn(); this.buildCineBar(); }; bar.appendChild(b); };
    mk(g.autopilot.enabled ? '■ Автопилот' : '▶ Автопилот', g.autopilot.enabled, () => g.autopilot.toggle());
    mk(g.paused ? '▶' : '⏸', g.paused, () => { g.paused = !g.paused; });
    mk(g.slowmo < 1 ? '×0.35' : '×1', g.slowmo < 1, () => g.setSlowmo(g.slowmo < 1 ? 1 : 0.35));
    mk(g.settings.headFx ? 'Качка вкл' : 'Качка выкл', g.settings.headFx, () => { g.settings.headFx = !g.settings.headFx; g.saveSettings(); });
    mk('Скрыть панель', false, () => { bar.classList.add('hidden'); const s = el('button', 'btn small ui-interactive', 'Панель'); s.id = 'cine-show'; s.style.cssText = 'position:absolute;right:8px;bottom:8px'; s.onclick = () => { bar.classList.remove('hidden'); s.remove(); }; this.root.appendChild(s); });
    mk('Съёмка', false, () => this.openDemo());
    mk('Выйти', false, () => this.toggleCinematic());
    this.syncFreePad();
  };
  P.updateCine = function () { const g = this.game; if (this.cineBar) { const sel = this.cineBar.querySelector('select'); if (sel && sel.value !== g.cameras.mode) sel.value = g.cameras.mode; } };
  P.setCaption = function (text, sec) {
    const c = this.$('h-caption');
    c.textContent = text || '';
    c.classList.toggle('hidden', !text);
    this.captionT = sec || 4;
    if (text) this.hud.classList.remove('hidden');
  };

  // ----------------------------------------------------------------------------------------- кадр (дополнение)
  const origFrame = P.frame;
  P.frame = function (rdt) {
    origFrame.call(this, rdt);
    if (this.captionT > 0) { this.captionT -= rdt; if (this.captionT <= 0) this.$('h-caption').classList.add('hidden'); }
  };
})();


})();

// ===== main.js =====
(function(){
// Точка входа «ЕвроРейс»
(function () {
  const EH = window.EH;
  const q = (n, d) => {
    try { const v = new URLSearchParams(location.search).get(n); return v == null ? d : v; } catch (e) { return d; }
  };
  const loading = document.getElementById('loading');
  const fill = document.getElementById('load-fill');
  const text = document.getElementById('load-text');
  const tip = document.getElementById('load-tip');
  const startBtn = document.getElementById('load-start');
  const TIPS = [
    'Потяните по экрану, чтобы оглядеться. Двойное касание — взгляд прямо.',
    'Крутите сенсорный руль или нажимайте A/D. W — газ, S — тормоз.',
    'Клавиша E — двигатель, F — камера, L — свет, B — «аварийка», H — гудок.',
    'В меню «Съёмка» можно выбрать место, погоду, время суток и камеру.',
    'Регионы: автобан A7, Альпы, фьорд Нордвик, деревня Дорфбрюк и порт Нордкай.',
  ];
  tip.textContent = TIPS[Math.floor(Math.random() * TIPS.length)];
  const progress = (p, label) => {
    fill.style.width = Math.round(p * 100) + '%';
    if (label) text.textContent = label + ' · ' + Math.round(p * 100) + ' %';
  };
  const game = new EH.Game(document.getElementById('game'), { get: q });
  window.__game = game;
  // PWA: офлайн-кэш через service worker (только по http/https; file:// не поддерживается браузерами)
  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    window.addEventListener('load', () => { navigator.serviceWorker.register('./sw.js').catch((e) => console.warn('sw:', e && e.message)); });
  }
  const fail = (e) => {
    try { console.error(e && e.stack ? e.stack : e); } catch (x) { console.error(e); }
    text.textContent = 'Ошибка запуска: ' + (e && e.message ? e.message : e);
    text.classList.add('error');
  };
  const begin = () => {
    loading.classList.add('fade');
    setTimeout(() => loading.classList.add('hidden'), 600);
    game.start();
    if (game.ui && q('menu', null) === 'demo') game.ui.openDemo();
  };
  game.init(progress).then(() => {
    window.__ready = true;
    const autoS = q('autostart', '1');
    if ((autoS === '1' || autoS === 'force') && q('menu', null) !== 'manual') {
      // на телефонах звук разрешается только после касания: показываем кнопку
      const touch = ('ontouchstart' in window) || navigator.maxTouchPoints > 0;
      if (touch && q('autostart', '') !== 'force') { startBtn.classList.remove('hidden'); text.textContent = 'Готово. Коснитесь, чтобы начать.'; startBtn.onclick = begin; }
      else begin();
    } else { startBtn.classList.remove('hidden'); startBtn.onclick = begin; }
  }).catch(fail);
  window.addEventListener('error', (e) => { if (!window.__ready) fail(e.error || e.message); });
  // системные жесты браузера не должны мешать игре
  document.addEventListener('gesturestart', (e) => e.preventDefault());
  document.addEventListener('contextmenu', (e) => e.preventDefault());
})();


})();

})();
