// Застройка и объекты регионов: деревня, грузовой порт, придорожная инфраструктура автобана, Альпы и фьорд.
import * as THREE from '../lib/three.module.min.js';
import { GeoBuilder, roundedBox, box, cyl, plane, sphere } from './geo.js';
import { patchGround, G as GU } from './materials.js';
import { clamp, lerp, smoothstep, fbm, mulberry32, damp } from './util.js';
import { REG, fjordShoreZ, portShoreX } from './worldmap.js';
import { laneCenterOffset } from './road.js';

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
export class WorldBuilder {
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
