// Камеры: кабина (строго за рулём), внешние (следящая, «с носа», у колеса, крыша, придорожная, облёт, свободная).
import * as THREE from '../lib/three.module.min.js';
import { CABIN_L } from './cabin.js';
import { clamp, lerp, damp, dampAngle, wrapAngle, smoothstep } from './util.js';

export const CAMERA_MODES = [
  { id: 'cabin', name: 'Кабина' },
  { id: 'external', name: 'Снаружи (следящая)' },
  { id: 'front', name: 'Спереди' },
  { id: 'wheel', name: 'У колеса' },
  { id: 'roof', name: 'На крыше' },
  { id: 'flyby', name: 'Придорожная' },
  { id: 'orbit', name: 'Автооблёт' },
  { id: 'free', name: 'Свободная' },
];

export class CameraRig {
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
