// Рельеф: аналитическая функция высоты + сетка, «пришитая» к дорогам (полотно коридоров).
import * as THREE from '../lib/three.module.min.js';
import { clamp, lerp, smoothstep, vnoise, fbm, ridged, hash2 } from './util.js';
import { REG, fjordShoreZ, portShoreX } from './worldmap.js';

export const WATER_Y = 0.0;
const CELL = 200;
export const WORLD = { x0: -4200, x1: 6400, z0: -4900, z1: 4700, cell: CELL };

export function isViaduct(r, s, margin = 0) {
  for (const v of r.viaducts) if (s > v.s0 - margin && s < v.s1 + margin) return v;
  return null;
}
function inRange(s, a, b, margin) { return s > a - margin && s < b + margin; }

export class HeightField {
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
