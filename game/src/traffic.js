// Дорожный трафик: легковые автомобили, фургоны и грузовики, движущиеся по полосам; реагируют на игрока и аварию.
import * as THREE from '../lib/three.module.min.js';
import { GeoBuilder, roundedBox, box, cyl, plane } from './geo.js';
import { clamp, lerp, damp, dampAngle, wrapAngle, mulberry32 } from './util.js';
import { REG } from './worldmap.js';

const LANES_MAX = (road, route, s) => road.lanesAt(route, s);
const PALETTE = [0xb8bcc2, 0x23272d, 0x8f9aa6, 0x7a2a24, 0x1f3f6e, 0xe4e4e0, 0x4a4f58, 0x2c4a7a, 0x9a8a70, 0x365c4a, 0xc8c8c4, 0x15171a];

export class TrafficSystem {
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
