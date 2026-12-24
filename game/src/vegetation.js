// Растительность и мелкие объекты обочин: хвойные и лиственные деревья, кусты, трава, камни, стога, птицы, самолёты, дым.
import * as THREE from '../lib/three.module.min.js';
import { GeoBuilder, roundedBox, box, cyl, plane, sphere } from './geo.js';
import { patchWind, patchGround, G as GU } from './materials.js';
import { clamp, lerp, smoothstep, fbm, vnoise, mulberry32, damp } from './util.js';
import { REG } from './worldmap.js';
import { WORLD } from './terrain.js';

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

export class Vegetation {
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
export function isVillageArea(x, z, map) {
  const r = map.village;
  if (!r) return false;
  const n = r.nearest(x, z);
  return n.dist < 150 && n.s > 200 && n.s < r.length - 200;
}
