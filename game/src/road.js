// Дороги, полосы разметки, обочины, отбойники, тоннели, виадуки, знаки, фонари, развязки.
// Вся дорожная геометрия генерируется процедурно вдоль сплайнов маршрутов (worldmap.js).
import * as THREE from '../lib/three.module.min.js';
import { GeoBuilder, roundedBox, box, cyl, plane, sphere } from './geo.js';
import { patchRoad, patchGround, G as GU } from './materials.js';
import { clamp, lerp, smoothstep, mulberry32, damp } from './util.js';
import { REG } from './worldmap.js';
import { isViaduct } from './terrain.js';

const LANE_W = 3.7;
const MEDIAN = 1.2;

// смещение центра полосы вправо по ходу при движении в направлении dir (+1 = вдоль s, -1 = против)
export function laneCenterOffset(route, i, laneIndex, dir) {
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
export function roadHalfWidth(route, i) {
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

export class RoadBuilder {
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
