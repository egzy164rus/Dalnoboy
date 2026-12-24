// Симуляция тягача с полуприцепом: продольная динамика с КПП, руление, «крюк» прицепа, повреждения, краш-тест.
import { clamp, lerp, damp, dampAngle, wrapAngle, smoothstep, moveTowards } from './util.js';

export class TruckSim {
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
export function initTrailerState(len, mass) {
  return { yaw: 0, d: null, len, mass, on: true, jackknife: 0, yawRate: 0, pitch: 0, roll: 0, vlat: 0, initialized: false, slide: 0, osc: 0 };
}

// длины (от центра седла): передний свес, задний свес
export function trailerDims(typeId) {
  switch (typeId) {
    case 'tanker': return { front: 1.0, rear: 10.4, mass: 26000 };
    case 'container': return { front: 0.95, rear: 11.45, mass: 29500 };
    case 'flatbed': return { front: 0.5, rear: 11.7, mass: 10500 };
    default: return { front: 1.1, rear: 12.5, mass: 19500 };
  }
}
