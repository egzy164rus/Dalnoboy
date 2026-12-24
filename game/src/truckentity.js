// Сущность грузовика: объединяет физику, модель тягача, полуприцеп, кабину, свет, эффекты и повреждения.
import * as THREE from '../lib/three.module.min.js';
import { buildTractor, buildTrailer, TRUCKS, TRAILERS, DEFAULT_CUSTOM } from './truck.js';
import { Cabin, CABIN_L } from './cabin.js';
import { initTrailerState, trailerDims } from './physics.js';
import { clamp, lerp, damp, smoothstep, mulberry32 } from './util.js';
import { G as GU } from './materials.js';

export class Truck {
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

export function wrapPi(a) { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; }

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
