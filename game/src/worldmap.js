// Маршруты игры: сплайны дорог, высотные профили, туннели, регионы, населённые пункты.
// Мир связный: две магистрали, соединённые двумя перемычками (кольцо), ~33 км дорог.
import * as THREE from '../lib/three.module.min.js';
import { clamp, lerp, smoothstep, vnoise, fbm, mulberry32 } from './util.js';

export const REG = { AUTOBAHN: 0, ALPS: 1, FJORD: 2, VILLAGE: 3, PORT: 4 };
export const REGION_NAMES = ['Немецкий автобан', 'Альпы', 'Скандинавский фьорд', 'Европейская деревня', 'Грузовой порт'];

const DS = 2.0; // шаг выборки, м

function catmull(p0, p1, p2, p3, t) {
  const t2 = t * t, t3 = t2 * t;
  return 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
}

export class Route {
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
export class WorldMap {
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

export function halfWidthOf(type, lanes) {
  // половина ширины от осевой до края асфальта (без обочины)
  if (type === 'autobahn') return lanes === 2 ? 7.6 : 4.6; // с разделителем 1.2 м уже учтён в 7.6
  if (type === 'port') return 7.0;
  if (type === 'village') return 3.6;
  if (type === 'mountain') return 4.1;
  return 3.7;
}

// ---- география для рельефа: береговая линия фьорда и гавань порта
export function fjordShoreZ(x) {
  // южная вода фьорда: к западу мелководье заканчивается
  const edge = smoothstep(400, 1100, x);
  return 1560 + 150 * (1 - edge) + 130 * (vnoise(x / 420, 3.1, 11) - 0.5) + 70 * (vnoise(x / 150, 7.7, 12) - 0.5);
}
export function portShoreX(z) {
  // вода порта: к востоку от линии причала; гавань — прямоугольник в пределах z 1100..2300
  const base = 3990 + 110 * (vnoise(z / 380, 1.7, 13) - 0.5);
  const k = smoothstep(1330, 1180, z) + smoothstep(1860, 2010, z); // 1 вне гавани, 0 в гавани
  return lerp(3560, base, clamp(k, 0, 1));
}
