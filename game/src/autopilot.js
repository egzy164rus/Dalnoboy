// Управление автопилотом (для съёмки «на проезд») и краш-тест.
import * as THREE from '../lib/three.module.min.js';
import { clamp, lerp, damp, wrapAngle, smoothstep } from './util.js';
import { laneCenterOffset } from './road.js';
import { G as GU } from './materials.js';

// ------------------------------------------------------------------------------------------- автопилот
export class Autopilot {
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
export class CrashTest {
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
