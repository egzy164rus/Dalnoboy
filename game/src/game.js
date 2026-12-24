// «ЕвроРейс» — основной игровой цикл: сборка мира, физика, камеры, погода, звук, интерфейс.
import * as THREE from '../lib/three.module.min.js';
import { Assets } from './assets.js';
import { WorldMap, REG, REGION_NAMES } from './worldmap.js';
import { HeightField, WATER_Y } from './terrain.js';
import { TerrainBuilder } from './terrainmesh.js';
import { buildFarMountains } from './sky.js';
import { WeatherSystem, WEATHER_PRESETS, TIMES_OF_DAY } from './weather.js';
import { updateSharedUniforms } from './materials.js';
import { TRUCKS, PAINTS, DISCS, TRAILERS, DEFAULT_CUSTOM, ACCESSORY_SETS, TRAILER_PAINTS, INTERIOR_COLORS } from './truck.js';
import { CAMERA_MODES } from './camera.js';
import { G } from './materials.js';
import { TruckSim, initTrailerState } from './physics.js';
import { Truck } from './truckentity.js';
import { RoadBuilder, laneCenterOffset } from './road.js';
import { TrafficSystem } from './traffic.js';
import { AudioEngine } from './audio.js';
import { CameraRig } from './camera.js';
import { Vegetation } from './vegetation.js';
import { WorldBuilder } from './world.js';
import { Navigation } from './nav.js';
import { Input } from './input.js';
import { Autopilot, CrashTest } from './autopilot.js';
import { clamp, lerp, damp, smoothstep, wrapAngle, formatTime } from './util.js';

export const VERSION = '1.0.0';
export const PROFILE_NAME = 'eurohaul-profile';

// на низком качестве мелкие инстансы (столбики ограждения) строятся простыми боксами: флаг в assets.lowGeo
const QUALITY_PRESETS = {
  low: { label: 'Низкое', dpr: 1.0, maxDpr: 1.25, shadows: 1024, shadowSize: 90, terrainRadius: 260, vegRadius: 230, grass: 70, trafficScale: 0.6, precip: 900, spray: 60, trafficSpray: 20, mirrorScale: 0.35, mirrorEvery: 3, mirrorOn: true, pointLights: false, sprayAll: true, envRefresh: 4.0, far: 2400 },
  medium: { label: 'Среднее', dpr: 1.5, maxDpr: 1.5, shadows: 2048, shadowSize: 140, terrainRadius: 340, vegRadius: 320, grass: 140, trafficScale: 0.85, precip: 1600, spray: 110, trafficSpray: 40, mirrorScale: 0.5, mirrorEvery: 2, mirrorOn: true, pointLights: true, sprayAll: true, envRefresh: 2.5, far: 2600 },
  high: { label: 'Высокое', dpr: 2.0, maxDpr: 2.0, shadows: 2048, shadowSize: 200, terrainRadius: 420, vegRadius: 420, grass: 240, trafficScale: 1.0, precip: 2600, spray: 170, trafficSpray: 60, mirrorScale: 0.66, mirrorEvery: 1, mirrorOn: true, pointLights: true, sprayAll: true, envRefresh: 2.0, far: 2800 },
  ultra: { label: 'Ультра', dpr: 2.5, maxDpr: 2.5, shadows: 4096, shadowSize: 240, terrainRadius: 480, vegRadius: 520, grass: 340, trafficScale: 1.25, precip: 3600, spray: 240, trafficSpray: 90, mirrorScale: 0.8, mirrorEvery: 1, mirrorOn: true, pointLights: true, sprayAll: true, envRefresh: 1.5, far: 3000 },
};

const DEFAULT_SETTINGS = {
  quality: 'high', mirrorQuality: 'auto', fov: 1.0, headFx: true, glassDirt: 0.35, autoLights: true, orbitDir: 1,
  drawDistanceScale: 1.0, volume: 0.8, muted: false, hud: true, units: 'kmh', touchControls: 'auto', steerSide: 'left', steerMode: 'wheel',
  showFps: false, trafficDensity: 0.6, language: 'ru', driveAssist: true, reverseHold: true, timeFlow: 1.0, hints: true, invertLookY: false,
};

function storeGet(key, def) {
  try { const v = localStorage.getItem(PROFILE_NAME + ':' + key); return v == null ? def : JSON.parse(v); } catch (e) { return def; }
}
function storeSet(key, val) {
  try { localStorage.setItem(PROFILE_NAME + ':' + key, JSON.stringify(val)); } catch (e) { /* нет доступа к хранилищу */ }
}

class Emitter {
  constructor() { this.l = {}; }
  on(n, f) { (this.l[n] = this.l[n] || []).push(f); return this; }
  emit(n, d) { const a = this.l[n]; if (a) for (const f of a) { try { f(d); } catch (e) { console.error(e); } } }
}

export class Game {
  constructor(container, params = {}) {
    this.container = container;
    this.params = params;
    this.events = new Emitter();
    this.time = 0; this.real = 0;
    this.running = false;
    this.paused = false;
    this.slowmo = 1;
    this.accidentActive = true;
    this.autodrive = false;
    this.accelOverride = 1;
    this.listeners = {};
    this.fps = 60; this.frameMs = 16; this.frames = 0;
    this.settings = { ...DEFAULT_SETTINGS, ...storeGet('settings', {}) };
    // адрес вида index.html?new=1 — запуск с чистого профиля
    const fresh = params && params.get ? (params.get('new', '0') === '1') : (params && params.new);
    this.profile = { truck: 'vela', trailer: 'curtain', custom: {}, odo: 0, delivered: 0, earned: 0, region: 0, pos: null };
    if (fresh) { this.settings = { ...DEFAULT_SETTINGS }; this.profile.custom = {}; }
    else Object.assign(this.profile, storeGet('profile', {}));
    this.accidentEnabled = storeGet('accident', true);
    this.accidentActive = this.accidentEnabled;
    this.crash = null;
    this.exposure = 1;
    this.inTunnelT = 0;
    this.regionName = '';
    this.damageFlash = 0;
    this.errors = [];
  }

  // ------------------------------------------------------------------------------------------ загрузка
  async init(progress) {
    const q = this.params.get ? (n, d) => this.params.get(n, d) : (n, d) => (this.params[n] != null ? this.params[n] : d);
    this.getParam = q;
    // качество: по умолчанию — «высокое», на телефонах — по возможностям устройства
    // телефон: сенсорный экран и малая сторона экрана; если игрок сам не выбирал качество, ставим «низкое»
    const isPhone = (navigator.maxTouchPoints || 0) > 0 && Math.min(window.screen ? window.screen.width : 9999, window.screen ? window.screen.height : 9999) < 1024;
    const savedQuality = storeGet('settings', {}).quality;
    let qk = q('quality', savedQuality || (isPhone ? 'low' : this.settings.quality));
    if (!QUALITY_PRESETS[qk]) qk = 'high';
    this.qualityName = qk;
    this.quality = { ...QUALITY_PRESETS[qk] };
    if (this.assets) this.assets.lowGeo = qk === 'low';
    progress && progress(0.02, 'Создание графики');
    const renderer = this.renderer = new THREE.WebGLRenderer({ antialias: !/android|iphone|mobile/i.test(navigator.userAgent), powerPreference: 'high-performance', preserveDrawingBuffer: !!q('capture', false), alpha: false, stencil: false });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.0;
    renderer.shadowMap.enabled = this.quality.shadows > 0;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.info.autoReset = false;
    this.container.appendChild(renderer.domElement);
    renderer.domElement.id = 'game-canvas';
    renderer.domElement.tabIndex = 0;
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0xc4d3e2, 0.0004);
    this.assets = new Assets();
    this.assets.lowGeo = this.qualityName === 'low';
    progress && progress(0.05, 'Загрузка текстур');
    await this.assets.load(renderer, (p) => progress && progress(0.05 + p * 0.2, 'Загрузка текстур'));
    progress && progress(0.27, 'Построение дорог');
    await tick();
    this.map = new WorldMap(7);
    this.terrain = new HeightField(this.map);
    this.terrain.build();
    this.terrainBuilder = new TerrainBuilder(this, this.map, this.terrain, this.assets);
    this.terrainBuilder.buildWater();
    progress && progress(0.36, 'Погода и небо');
    await tick();
    this.weather = new WeatherSystem(this);
    this.weather.init(this.scene, renderer, this.quality);
    this.weather.fog = this.scene.fog;
    buildFarMountains(this);
    this.scene.fog = this.weather.fog;
    progress && progress(0.42, 'Дорожное полотно');
    await tick();
    this.road = new RoadBuilder(this, this.map, this.terrain, this.assets);
    progress && progress(0.58, 'Деревни, порт, горы');
    await tick();
    this.vegetation = new Vegetation(this, this.map, this.terrain, this.assets);
    this.world = new WorldBuilder(this, this.map, this.terrain, this.assets);
    this.world.build();
    this.vegetation.buildSmoke();
    progress && progress(0.76, 'Тягач и полуприцеп');
    await tick();
    this.sim = new TruckSim(this);
    this.audio = new AudioEngine(this);
    this.audio.game = this;
    this.traffic = new TrafficSystem(this);
    this.traffic.init();
    this.traffic.density = this.settings.trafficDensity;
    this.nav = new Navigation(this);
    this.nav.init();
    this.autopilot = new Autopilot(this);
    this.crashTest = new CrashTest(this);
    // тягач, прицеп, комплектация (из профиля или из параметров)
    const truckId = q('truck', this.profile.truck) || 'vela';
    const trailerId = q('trailer', this.profile.trailer) || 'curtain';
    const custom = { ...DEFAULT_CUSTOM, ...(this.profile.custom || {}) };
    if (q('color', null) != null) custom.color = parseInt(q('color'), 16);
    this.truckDef = TRUCKS.find((t) => t.id === truckId) || TRUCKS[0];
    this.trailerId = TRAILERS.find((t) => t.id === trailerId) ? trailerId : 'curtain';
    this.custom = custom;
    this.truck = new Truck(this, this.assets, this.truckDef, this.trailerId, custom);
    this.sim.odo = this.profile.odo || 0;
    this.sim.driveTime = this.profile.driveTime || 0;
    this.sim.pneumo = 1;
    this.sim.lights = 2;
    this.sim.wiperMode = 0;
    this.input = new Input(this, renderer.domElement);
    this.cameras = new CameraRig(this);
    this.camera = this.cameras.camera;
    this.camera.aspect = this.container.clientWidth / Math.max(1, this.container.clientHeight);
    this.camera.updateProjectionMatrix();
    this.ui = new EH.UI(this, document.getElementById('ui'));
    this.ui.build();
    this.input.buildTouchControls();
    this.applySettings();
    this.resize();
    window.addEventListener('resize', () => this.resize());
    window.addEventListener('orientationchange', () => setTimeout(() => this.resize(), 250));
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.onHidden(); else this.onVisible(); });
    progress && progress(0.86, 'Подготовка старта');
    await tick();
    // стартовая позиция и условия
    const loc = q('loc', null);
    if (loc && this.map.locations.find((l) => l.id === loc)) {
      this.goToLocation(loc);
    } else if (this.profile.pos && !q('new', false) && this.restoreSavedPos()) {
      // позиция восстановлена по маршруту
    } else {
      this.placeAtStart();
    }
    this.accidentActive = this.accidentEnabled || loc === 'accident';
    // часы/погода
    const w = q('weather', 'partly');
    this.setWeather(w, true);
    const tod = q('time', null);
    if (tod) this.setTime(tod, true);
    else { this.weather.setHour(16.4, true); }
    if (q('traffic', null) != null) this.setTraffic(parseFloat(q('traffic')));
    if (q('camera', null)) this.cameras.setMode(q('camera'), true);
    if (q('hud', null) === '0') this.ui.setHud(false);
    this.input.enabled = false;
    // прогреть мир вокруг
    await this.warmup(progress);
    progress && progress(1, 'Готово');
    this.ready = true;
  }

  async warmup(progress) {
    const t0 = performance.now();
    let n = 0;
    const pos = this.truck.pos;
    while (performance.now() - t0 < 6000) {
      const rem = this.terrainBuilder.ensureAround(pos.x, pos.z, this.quality.terrainRadius, 30);
      this.vegetation.updateAround(pos, 30);
      n++;
      progress && progress(0.86 + Math.min(0.12, n * 0.004), 'Подготовка старта');
      if (rem === 0 && n > 30) break;
      await tick();
    }
    if (!this._primed) {
      this._primed = true;
      this.truck.update(0, { time: 0, night: 0, inTunnel: 0, cameraMode: 'external' });
      this.cameras.update(1 / 60);
      const cam = this.cameras.camera;
      this.terrainBuilder.ensureAround(cam.position.x, cam.position.z, this.quality.terrainRadius, 30);
      this.vegetation.updateAround(cam.position, 30);
      this.updateCabinState(0);
      this.frame(1 / 60, true);
    }
    for (let i = 0; i < 3; i++) this.frame(1 / 60, true);
  }

  // ------------------------------------------------------------------------------------------ размещение
  placeAt(routeId, s, dir, lane = 0) {
    const r = this.map.routeById(routeId);
    const p = r.at(s);
    const i = p.i;
    const d = laneCenterOffset(r, i, lane, dir);
    const x = p.x + p.rx * d, z = p.z + p.rz * d;
    const yaw = Math.atan2(p.tx * dir, p.tz * dir);
    this.sim.place(x, z, yaw);
    this.truck.y = this.terrain.groundHeight(x, z, {}, true);
    this.truck.route = r; this.truck.routeS = s; this.truck.dir = dir; this.truck.lane = lane;
    this.input.handbrake = true; this.input.reverse = false;
    this.cameras.first = true;
    return { x, z, yaw };
  }

  // восстановление позиции из сохранения: старые сохранения без маршрута и битые данные не должны ронять запуск
  restoreSavedPos() {
    const pp = this.profile.pos;
    try {
      if (pp.routeId && this.map.routeById(pp.routeId) && Number.isFinite(pp.s)) {
        this.placeAt(pp.routeId, pp.s, pp.dir || 1, pp.lane || 0);
        return true;
      }
    } catch (e) { console.warn('restoreSavedPos:', e && e.message); }
    return false;
  }

  placeAtStart() {
    const z = this.map.zones.find((q) => q.type === 'start');
    const r = this.map.routeById(z.route);
    const dir = this.map.mainDirWest;
    // центр правой полосы по ходу движения
    const p = r.at(z.s);
    const off = laneCenterOffset(r, p.i, 0, dir);
    const x = p.x + p.rx * off, zz = p.z + p.rz * off;
    const yaw = Math.atan2(p.tx * dir, p.tz * dir);
    this.sim.place(x, zz, yaw);
    this.truck.y = p.y;
    this.truck.route = r; this.truck.routeS = z.s; this.truck.dir = dir; this.truck.lane = 0;
    this.input.handbrake = true;
    this.cameras.first = true;
    this.startPoint = { x, z: zz, yaw };
  }

  goToLocation(id) {
    const L = this.map.locations.find((l) => l.id === id);
    if (!L) return;
    this.autopilot.enabled = false;
    const r = this.map.routeById(L.route);
    let s = L.s;
    if (r.loop) s = ((s % r.length) + r.length) % r.length; else s = clamp(s, 20, r.length - 30);
    // полоса: правая по ходу (для аварии — левая, чтобы можно было проехать мимо)
    let lane = 0;
    if (id === 'accident') lane = 1;
    if (id === 'tunnel') { /* направление тоннеля */ }
    this.placeAt(L.route, s, L.dir, lane);
    // очистить повреждения и прицеп
    this.sim.dmg.front = this.sim.dmg.cab = this.sim.dmg.glass = this.sim.dmg.trailer = this.sim.dmg.cargo = this.sim.dmg.total = 0;
    this.sim.dmg.wheel.fill(0); this.sim.dmg.air = 0; this.sim.engineDamaged = false; this.sim.impact = null; this.truck.crashed = false; this.input.reverse = false; this.sim.reverse = false; this.sim._revLatch = false;
    this.sim.speed = 0; this.sim.pneumo = 1;
    if (id === 'accident') this.accidentActive = true;
    if (id === 'alps' || id === 'tunnel') this.sim.lights = 2;
    this.traffic.cars.slice().forEach((c) => this.traffic.removeCar(c));
    this.nav.rebuild();
    this.events.emit('location', id);
  }

  setWeather(id, instant = false) {
    this.weather.setPreset(id, instant);
    this.settings.weather = id;
    storeSet('settings', this.settings);
    this.events.emit('weather', id);
  }
  setTime(id, instant = false) {
    const t = TIMES_OF_DAY.find((q) => q.id === id);
    if (t) this.weather.setHour(t.hour, instant); else if (!isNaN(parseFloat(id))) this.weather.setHour(parseFloat(id), instant);
  }
  setTraffic(v) { this.traffic.density = clamp(v, 0, 1); this.settings.trafficDensity = this.traffic.density; }

  // смена тягача/прицепа/комплектации на месте — сразу готов к движению
  setTruck(id, custom) {
    const def = TRUCKS.find((t) => t.id === id) || this.truckDef;
    const was = this.truck;
    this.cameras.setMode(this.cameras.mode, true);
    const mode = this.cameras.mode;
    was.dispose();
    this.truckDef = def;
    this.custom = { ...this.custom, ...(custom || {}) };
    const t = new Truck(this, this.assets, def, this.trailerId, this.custom);
    t.y = was.y; t.pos.copy(was.pos);
    t.route = was.route; t.routeS = was.routeS; t.dir = was.dir; t.lane = was.lane;
    this.truck = t;
    this.sim.dmg.front = this.sim.dmg.cab = this.sim.dmg.glass = 0; this.sim.dmg.total = 0;
    this.profile.truck = def.id; this.profile.custom = this.custom;
    this.saveProfile();
    this.cameras.setMode(mode, true);
    this.events.emit('truck', def.id);
  }
  setTrailer(id) {
    this.truck.setTrailer(id, true);
    this.trailerId = id;
    this.profile.trailer = id;
    this.saveProfile();
    this.events.emit('trailer', id);
  }
  saveProfile() {
    this.profile.odo = this.sim.odo; this.profile.driveTime = this.sim.driveTime;
    this.profile.delivered = this.nav.delivered; this.profile.earned = this.nav.earned;
    const rt = this.truck.route;
    this.profile.pos = { x: this.sim.x, z: this.sim.z, yaw: this.sim.yaw,
      routeId: rt ? rt.id : null, s: this.truck.routeS, dir: this.truck.dir, lane: this.truck.lane };
    storeSet('profile', this.profile);
  }
  saveSettings() { storeSet('settings', this.settings); }
  setAccident(v) { this.accidentEnabled = v; storeSet('accident', v); this.accidentActive = v; this.events.emit('accident', v); }

  applySettings() {
    const s = this.settings;
    this.audio && this.audio.setMuted(!!s.muted);
    if (this.audio && this.audio.master && this.audio.ready && !s.muted) this.audio.master.gain.value = s.volume;
    if (this.traffic) this.traffic.density = s.trafficDensity;
    if (this.ui) this.ui.applySettings();
  }
  setQuality(name) {
    if (!QUALITY_PRESETS[name]) return;
    this.qualityName = name; this.settings.quality = name; this.saveSettings();
    this.quality = { ...QUALITY_PRESETS[name] };
    if (this.assets) this.assets.lowGeo = name === 'low';
    const r = this.renderer;
    renderer.shadowMap.enabled = this.quality.shadows > 0;
    if (this.weather) { this.weather.sun.castShadow = this.quality.shadows > 0; if (this.weather.sun.shadow.map) { this.weather.sun.shadow.map.dispose(); this.weather.sun.shadow.map = null; } }
    this.resize();
  }

  resize() {
    const w = Math.max(1, this.container.clientWidth), h = Math.max(1, this.container.clientHeight);
    this.width = w; this.height = h;
    const dpr = Math.min(window.devicePixelRatio || 1, this.quality.maxDpr) * this.quality.dpr / this.quality.maxDpr * (this.pixelScale || 1);
    this.renderer.setPixelRatio(Math.max(0.5, dpr));
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = w + 'px'; this.renderer.domElement.style.height = h + 'px';
    if (this.camera) { this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); this.camera.userData.force = true; }
    if (this.weather && this.weather.dropMat) this.weather.dropMat.uniforms.uAspect.value = w / h;
    this.events.emit('resize', { w, h });
  }

  start() {
    if (!this.ready) return;
    this.running = true;
    this.input.enabled = true;
    this.sim.engineStarting = 0;
    if (!this.sim.engineOn) this.sim.toggleEngine();
    this.input.handbrake = true; this.input.reverse = false; this.sim.reverse = false; this.sim._revLatch = false;
    this.sim.brake = 0; this.sim.throttle = 0; this.sim.steer = 0;
    this.audio.init();
    this.audio.resume();
    this.last = performance.now();
    this.events.emit('start');
    const loop = (now) => {
      if (!this.running) return;
      this.raf = requestAnimationFrame(loop);
      let rdt = (now - this.last) / 1000; this.last = now;
      if (rdt > 0.25) rdt = 0.25;
      this.frameMs = lerp(this.frameMs, rdt * 1000, 0.05);
      this.fps = 1000 / this.frameMs;
      try { this.frame(rdt, false); } catch (e) {
        if (!this.errors.includes(String(e))) { this.errors.push(String(e)); console.error(e); }
      }
    };
    this.raf = requestAnimationFrame(loop);
  }

  onHidden() { if (this.running && !this.paused && !this.params.get('nopause')) this.ui && this.ui.openPause(true); this.saveProfile(); this.suspendAudio(true); }
  onVisible() { this.last = performance.now(); this.suspendAudio(false); }
  suspendAudio(v) { if (this.audio.ctx) { try { if (v) this.audio.ctx.suspend(); else this.audio.ctx.resume(); } catch (e) { /* */ } } }

  // ------------------------------------------------------------------------------------------ кадр
  frame(rdt, warm) {
    const g = this;
    const sim = this.sim, truck = this.truck, W = this.weather;
    this.real += rdt;
    if (this.accelOverride !== 1) { /* отладка */ }
    const ts = (this.paused ? 0 : this.slowmo) * this.accelOverride;
    let dt = rdt * ts;
    // разбиение длинных шагов физики
    if (dt > 0) {
      const steps = Math.max(1, Math.ceil(dt / 0.02));
      const h = dt / steps;
      for (let i = 0; i < steps; i++) this.stepPhysics(h);
      this.time += dt;
    }
    const tdt = warm ? 1 / 60 : dt;
    const night = W.nightLights != null ? W.nightLights : (W.nightFactor || 0);
    // сущность тягача
    const inT = this.inTunnelT;
    const cabExtra = this.cabFx || 0;
    truck.update(Math.max(tdt, 0), { time: this.time, night, inTunnel: inT, cameraMode: this.cameraMode, cabPitchExtra: this.cabPitchExtra || 0, cabRollExtra: this.cabRollExtra || 0 });
    this.updateLane();
    this.updateTunnel(dt);
    this.updateCollisions(dt);
    this.crashTest.stepDebris(dt);
    const cam = this.cameras.camera;
    const camPos = this.cameraMode === 'cabin' ? truck.pos : cam.position;
    this.terrainBuilder.ensureAround(camPos.x, camPos.z, this.quality.terrainRadius, warm ? 40 : 4);
    this.vegetation.updateAround(camPos, warm ? 40 : 4);
    this.road.update(Math.max(tdt, 0), { time: this.time, lampOn: W.lampOn, night, camera: cam, truck: { route: truck.route, routeS: truck.routeS, dir: truck.dir }, accidentActive: this.accidentActive, inTunnel: inT, tunnelLightScale: 1 });
    this.traffic.update(Math.max(tdt, 0), { truck, accidentActive: this.accidentActive, night, inTunnel: inT, camera: cam });
    this.world.update(Math.max(tdt, 0), { time: this.time, night: W.nightFactor || 0, lampOn: W.lampOn, camera: cam });
    this.vegetation.update(Math.max(tdt, 0), { time: this.time, wind: W.current.wind, camera: cam, night: W.nightFactor || 0, groundY: (x, z) => this.terrain.sample(x, z) });
    this.nav.update(Math.max(dt, 0));
    // кабина: приборы, навигатор, руки
    if (truck.cabin.visible) this.updateCabinState(Math.max(tdt, 0));
    // камера
    if (!warm) this.updateFreeCam(dt);
    this.cameras.update(Math.max(rdt, 0.0001) * (this.paused ? 0 : 1) || 0.0001);
    if (this.cameras.mode === 'cabin') this.applyFovSetting();
    W.inTunnel = this.inTunnelT;
    W.update(Math.max(tdt, 0), cam, truck);
    // тоннель: адаптация экспозиции (глаза привыкают к темноте и обратно к свету)
    this.updateExposure(Math.max(rdt, 0));
    this.terrainBuilder.update(Math.max(tdt, 0), W);
    updateSharedUniforms(W, Math.max(tdt, 0));
    // звук
    if (!warm) this.audio.update(Math.max(rdt, 0), { sim, weather: W, cameraMode: this.cameraMode, inTunnel: this.inTunnelT, camDist: this.cameraMode === 'cabin' ? 0 : cam.position.distanceTo(truck.pos), time: this.time, trafficNear: this.traffic.cars.length });
    // отрисовка
    this.render(Math.max(rdt, 0), warm);
    this.frames++;
  }

  stepPhysics(h) {
    const sim = this.sim, truck = this.truck, W = this.weather;
    const inp = this.input.update(h);
    let use = inp;
    if (this.crashTest.running) use = this.crashTest.update(h, inp);
    else if (this.autopilot.enabled || this.autodrive) use = this.autopilot.enabled ? this.autopilot.update(h, inp) : this.autoInput(h, inp);
    if (this.parkHold) { use = { ...use, throttle: 0, brake: 0.6, steer: 0, reverse: false }; }
    // окружение
    const r = truck.route;
    let slope = 0;
    if (r) slope = r.gradeAt(truck.routeS + 1) * (truck.dir || 1);
    const offRoad = !truck.onRoad;
    const rough = (offRoad ? 0.8 : (r && r.type === 'village' ? 0.25 : 0.08)) + (this.quality.roughness || 0);
    const wet = W.wetness, sleet = W.snowCover * 0.8 + (W.current.snow > 0.3 ? 0.2 : 0);
    sim.update(h, use, { rough, slope, wet, sleet, time: this.time });
  }

  autoInput(h, inp) { return this.autopilot.update(h, inp); }

  updateLane() {
    const truck = this.truck, sim = this.sim, map = this.map;
    let best = null;
    for (const r of map.routes) {
      const n = r.nearest(sim.x, sim.z);
      if (!best || n.dist < best.dist) best = { r, n };
    }
    const r = best.r, n = best.n;
    truck.route = r; truck.routeS = n.s;
    const p = r.at(n.s);
    if (!p || !Number.isFinite(p.x)) return;
    const fx = Math.sin(sim.yaw), fz = Math.cos(sim.yaw);
    const dot = fx * p.tx + fz * p.tz;
    truck.dir = dot >= 0 ? 1 : -1;
    const hw = r.hw ? r.hw[p.i] : 4;
    const d = (sim.x - p.x) * p.rx + (sim.z - p.z) * p.rz; // >0 — в стороне +r
    // полоса: для dir>0 полосы на +d, полоса 0 — ближняя к осевой
    const lanes = r.lanes[p.i];
    let lane, frac;
    if (r.type === 'autobahn' && lanes >= 2) {
      const ad = d * truck.dir - 0.6;
      lane = ad < 3.7 ? 0 : 1; frac = ad < 3.7 ? ad / 3.7 : (ad - 3.7) / 3.7;
    } else if (r.type === 'port') { const ad = d * truck.dir; lane = ad < 3.5 ? 0 : 1; frac = (ad - lane * 3.5) / 3.5; }
    else { const ad = d * truck.dir; lane = 0; frac = ad / hw; }
    truck.lane = lane; truck.laneFrac = frac;
    truck.offDist = best.dist;
    truck.onRoad = best.dist < hw + 0.3;
    // тип покрытия для тряски
    if (best.dist > hw + 0.3) truck.offType = 'dirt'; else truck.offType = r.type;
    const reg = r.region[p.i];
    const name = REGION_NAMES[reg] || '';
    if (name !== this.regionName) { this.regionName = name; this.regionId = reg; this.events.emit('region', name); }
    truck.region = reg;
  }

  updateTunnel(dt) {
    const truck = this.truck, map = this.map, W = this.weather;
    let inT = false;
    for (const r of map.routes) {
      if (!r.tunnels || !r.tunnels.length) continue;
      const n = r.nearest(truck.pos.x, truck.pos.z);
      if (n.dist < 30 && map.isInTunnel(r, n.s, 8)) { inT = true; break; }
    }
    this.inTunnelNow = inT;
    // плавно входим/выходим
    const target = inT ? 1 : 0;
    this.inTunnelT = damp(this.inTunnelT, target, target > this.inTunnelT ? 2.2 : 4.0, Math.max(dt, 0.0001));
    if (inT && !this._wasTunnel) { this.events.emit('tunnel', true); this.tunnelEnterT = this.real; }
    if (!inT && this._wasTunnel) { this.events.emit('tunnel', false); }
    this._wasTunnel = inT;
    W.lampOn = Math.max(W.lampOn, this.inTunnelT);
  }

  updateExposure(rdt) {
    // целевая экспозиция: яркий день 0.95, ночь 1.5, в тоннеле 2.3 (привыкание к темноте), после выхода — возврат к 1
    const W = this.weather;
    const day = W.dayFactor != null ? W.dayFactor : 1, night = W.nightFactor || 0;
    const inside = this.inTunnelT;
    let target = 1.0 + night * 0.55 + (1 - day) * 0.25;
    // тоннель: сначала темно (глаза не привыкли), затем светлеет
    if (inside > 0.01) {
      const since = this.real - (this.tunnelEnterT || 0);
      const adapt = smoothstep(0.2, 3.0, since);
      target = lerp(target, 1.25 + adapt * 1.05, inside);
    }
    if (this._wasTunnel) this.outT = 0;
    else this.outT = (this.outT || 0) + rdt;
    const rate = this._wasTunnel ? 1.6 : (this.outT < 3 ? 1.4 : 1.2);
    this.exposure = damp(this.exposure, target, rate, rdt);
    // «ослепление» при выходе из тоннеля днём: короткое затемнение, затем возврат
    this.renderer.toneMappingExposure = this.exposure;
    if (W.exposure != null) W.exposure = this.exposure;
  }

  updateCollisions(dt) {
    const g = this, sim = this.sim, truck = this.truck;
    if (dt <= 0) return;
    const yaw = sim.yaw, fx = Math.sin(yaw), fz = Math.cos(yaw);
    const def = truck.def;
    const halfW = def.cab.width / 2 + 0.05;
    const front = def.dims.front, rear = def.dims.rear;
    const impactSide = (dx, dz) => {
      // направление от машины к препятствию -> сторона удара
      const along = dx * fx + dz * fz, lat = dx * Math.cos(yaw) - dz * Math.sin(yaw);
      if (Math.abs(along) >= Math.abs(lat) * 1.2) return along > 0 ? 'front' : 'rear';
      return lat > 0 ? 'left' : 'right';
    };
    const strengthOf = (v) => clamp(Math.abs(v) / 18, 0.05, 1);
    // --- краш-тест: бетонный блок
    const cr = this.road.crash;
    if (cr && cr.grp.visible) {
      const { along, lat } = this.crashTest.gapToBarrier();
      if (Math.abs(lat) < cr.wallW / 2 + halfW * 0.6) {
        const nose = along - front;
        if (nose < cr.wallT / 2 + 0.05 && nose > -3.5) {
          if (!this.barrierHit || this.real - this.barrierHit > 0.8) {
            this.barrierHit = this.real;
            const v = sim.speed;
            const s = clamp(Math.abs(v) / 21, 0.08, 1);
            const hit = { side: 'front', strength: s, dv: Math.abs(v), obstacle: 'concrete' };
            sim.applyImpact(hit);
            // отброс назад, кабина клюёт, прицеп «догоняет»
            sim.speed = -Math.abs(v) * 0.07;
            sim.cabPitchV += s * 4.5; sim.cabBounceV += s * 3.0;
            if (sim.tp) { sim.tp.yawRate += (Math.random() - 0.5) * 0.3 * s; sim.tp.osc += s * 0.8; }
            truck.crashed = true;
            this.cameraShake = Math.min(1.5, 0.4 + s * 1.2);
            this.damageFlash = s;
            if (this.crashTest.running) this.crashTest.onImpact(hit);
          } else {
            // стена держит: не даём пройти сквозь
            if (sim.speed > 0.05) sim.speed = -sim.speed * 0.1;
          }
          // выталкиваем из стены
          const push = (cr.wallT / 2 + 0.05) - nose;
          sim.x -= fx * push; sim.z -= fz * push;
        } else this.barrierHit = 0;
      } else this.barrierHit = 0;
    }
    // --- придорожные объекты: столбы, деревья, дома (по сетке растительности)
    if (Math.abs(sim.speed) > 0.5) {
      const veg = this.vegetation;
      const C = veg.CELL;
      const ci = Math.floor(sim.x / C), cj = Math.floor(sim.z / C);
      const cell = veg.cells.get(ci + ',' + cj);
      const pts = [0, def.dims.rear * 0.55, def.dims.rear * 1.1];
      if (cell) {
        const list = cell.pine.concat(cell.dec);
        for (const o of list) {
          for (const z of [front - 0.4, rear * 0.6]) {
            const px = sim.x + fx * z, pz = sim.z + fz * z;
            const dx = o.x - px, dz = o.z - pz;
            const dist = Math.hypot(dx, dz);
            if (dist < halfW + 0.35) {
              if (!this.obHit || this.real - this.obHit > 0.9) {
                this.obHit = this.real;
                const s = strengthOf(sim.speed) * 0.8;
                sim.applyImpact({ side: impactSide(dx, dz), strength: s, dv: Math.abs(sim.speed), obstacle: 'tree' });
                this.cameraShake = s;
              }
              // отскок
              const push = (halfW + 0.36) - dist;
              sim.x -= fx * push * Math.sign(Math.abs(sim.speed) > 0.1 ? 1 : 0) * (sim.speed >= 0 ? 1 : -1) * (z > 0 ? 1 : 0.5); sim.z -= fz * push * (sim.speed >= 0 ? 1 : -1) * (z > 0 ? 1 : 0.5);
              sim.speed *= 0.3;
            }
          }
        }
      }
      // столбы отбойника? — отбойник мягкий: трение
      const r = truck.route;
      if (r && r.type !== 'village') {
        const p = r.at(truck.routeS);
        const hw = r.hw ? r.hw[p.i] : 4;
        const d = (sim.x - p.x) * p.rx + (sim.z - p.z) * p.rz;
        const onBridge = r.viaducts.some((v) => truck.routeS > v.s0 && truck.routeS < v.s1) || this.inTunnelNow;
        const lim = hw + (onBridge || r.type === 'port' ? 1.0 : r.type === 'autobahn' ? 2.1 : 1.4);
        if (Math.abs(d) > lim && Math.abs(d) < lim + 2.2) {
          // трение об отбойник, лёгкие искры/удар
          sim.speed *= (1 - dt * 0.9);
          sim.yaw -= Math.sign(d) * truck.dir * dt * 0.25 * Math.sign(sim.speed || 1);
          if (Math.random() < dt * 0.5 && Math.abs(sim.speed) > 6 && (!this.railHit || this.real - this.railHit > 2.5)) {
            this.railHit = this.real;
            const s = clamp(Math.abs(sim.speed) / 40, 0.05, 0.4);
            sim.applyImpact({ side: impactSide(p.rx * Math.sign(d), p.rz * Math.sign(d)), strength: s, dv: Math.abs(sim.speed) * 0.3, obstacle: 'rail' });
            this.cameraShake = s * 0.6;
          }
        }
      }
      // вода: съезд в фьорд — остановка и «застревание»
      const gy = this.terrain.sample(sim.x, sim.z);
      if (gy < WATER_Y - 0.6 && truck.pos.y < WATER_Y + 0.2) {
        sim.speed *= 0.9;
        if (!this.inWater) { this.inWater = true; this.ui.toast('Грузовик ушёл в воду. Нажмите «Вернуть на дорогу» (R).'); }
      } else this.inWater = false;
    }
    // --- урон от скорости на препятствии (стены деревни, дома) — по упрощённому радиусу: дома ближе к дороге, чем 3 м, не строятся
  }

  updateCabinState(dt) {
    const g = this, sim = this.sim, truck = this.truck, cab = truck.cabin, W = this.weather;
    const b = truck.blinkState || { L: false, R: false, hazard: false };
    const hours = W.hour;
    const hh = Math.floor(hours) % 24, mm = Math.floor((hours % 1) * 60);
    const secs = (this.time * 60) % 60;
    const blinkOn = (Math.floor(this.time * 2.6) % 2) === 0;
    const on = sim.engineOn || sim.engineStarting > 0;
    const t = sim.driveTime || 0;
    const nav = this.nav;
    if ((this.navTimer = (this.navTimer || 0) - dt) <= 0) { this.navTimer = 0.25; this.navCanvas = nav.renderMapCanvas(220, 150, { simple: true, northUp: false, range: 420 }); }
    const navObj = {
      renderMapCanvas: () => this.navCanvas,
      next: nav.next,
      dest: nav.dest ? nav.dest.name : null,
      statusLine: () => nav.statusLine(),
    };
    const st = {
      time: this.time, steer: sim.steer, speed: sim.speed, rpm: sim.rpm, gearLabel: sim.gearLabel,
      blinkL: (sim.blink === -1 || sim.hazards) && blinkOn, blinkR: (sim.blink === 1 || sim.hazards) && blinkOn, hazards: sim.hazards,
      night: W.nightLights || 0, nav: navObj, odo: sim.odo,
      clock: (hh < 10 ? '0' : '') + hh + ':' + (mm < 10 ? '0' : '') + mm,
      lights: sim.lights > 0, highBeam: sim.lights === 3, handbrake: this.input.handbrake,
      pneumo: sim.pneumo, engineWarn: sim.pneumoWarn || sim.dmg.air > 0 || sim.dmg.total > 0.5, wiperOn: sim.wiper.active,
      trailerOn: sim.trailerOn, rough: sim.rough, bump: sim.bump, accel: sim.accelLong, latAccel: sim.latAccel,
      cabRoll: sim.cabRoll, engineOn: on, driveTime: Math.floor(t / 3600) + ':' + String(Math.floor(t / 60) % 60).padStart(2, '0'),
    };
    cab.update(dt, st);
    this.cabinSt = st;
  }

  applyFovSetting() {
    const c = this.cameras.camera;
    const s = this.settings.fov || 1;
    const base = (this.truck.cabin.baseFov || 64) * s;
    const want = clamp(base, 40, 105);
    if (Math.abs((this.fovApplied || 0) - want) > 0.01 && !this.fovLocked) { this.fovApplied = want; c.fov = want; c.updateProjectionMatrix(); c.userData.force = false; }
  }

  updateFreeCam(dt) {
    if (this.cameras.mode !== 'free' || !this.ui) return;
    const k = this.input.keys;
    const mx = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    const mz = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
    const my = (k.has('KeyR') ? 1 : 0) - (k.has('KeyF') && !this.ui.photo ? 1 : 0);
    const ts = this.ui.touchMove || { x: 0, y: 0, up: 0 };
    this.cameras.freeMove(clamp(mx + ts.x, -1, 1), clamp(my + ts.up, -1, 1), clamp(mz - ts.y, -1, 1), Math.max(dt, 0.0001) * (k.has('ShiftLeft') ? 3 : 1));
    const f = this.cameras.free;
    const gy = this.terrain.sample(f.x, f.z);
    if (f.y < gy + 0.3) f.y = gy + 0.3;
    const ax = (k.has('KeyQ') ? 1 : 0) - (k.has('KeyE') ? 1 : 0);
    if (ax) f.yaw += ax * dt * 1.5;
  }

  render(rdt, warm) {
    const r = this.renderer, cam = this.cameras.camera, truck = this.truck;
    r.info.reset();
    // зеркала заднего вида — реальный рендер мира
    const cabin = truck.cabin;
    const Q = this.quality;
    const mirrorOn = Q.mirrorOn && (this.settings.mirrorQuality !== 'off');
    if (cabin.visible && mirrorOn && !warm) {
      this.mirrorFrame = (this.mirrorFrame || 0) + 1;
      const every = this.settings.mirrorQuality === 'high' ? 1 : Q.mirrorEvery;
      if (this.mirrorFrame % every === 0 || !this.mirrorDone) {
        this.mirrorDone = true;
        truck.cabinMatrix();
        cabin.updateMirrorCameras(null, this.sim.yaw);
        const oldAuto = r.shadowMap.autoUpdate;
        r.shadowMap.autoUpdate = false;
        for (const m of cabin.mirrors) {
          const rt = m.rt;
          if (!rt) continue;
          r.setRenderTarget(rt);
          r.render(this.scene, m.cam);
        }
        r.setRenderTarget(null);
        r.shadowMap.autoUpdate = oldAuto;
      }
    } else if (cabin.visible && !mirrorOn) this.applyStaticMirrors(cabin);
    this.terrainBuilder.water && (this.terrainBuilder.water.visible = true);
    r.render(this.scene, cam);
    if (!warm && this.ui) this.ui.frame(rdt);
  }

  applyStaticMirrors(cabin) { /* зеркала без отражений (экономия): оставим последний кадр */ }

  // ------------------------------------------------------------------------------------------ рейсы
  onJobPickup(job) {
    this.truck.setTrailer(job.trailer, true);
    this.sim.dmg.cargo = 0;
    this.audio.uiOk && this.audio.uiOk();
    this.ui.toast('Груз принят: ' + job.cargo + '. Курс: ' + job.toLoc.name);
    this.events.emit('job', 'pickup');
  }
  onJobDone(job) {
    this.audio.arrive && this.audio.arrive();
    this.ui.toast('Рейс выполнен! Оплата ' + job.pay + ' €');
    this.events.emit('job', 'done');
    this.saveProfile();
  }

  recover() {
    const truck = this.truck;
    if (!truck || !truck.route) { this.placeAtStart(); return; }
    const r = truck.route;
    const s = clamp(truck.routeS, 12, r.length - 14);
    this.placeAt(r.id, s, truck.dir, 0);
    this.sim.dmg.front = Math.min(this.sim.dmg.front, 0.15); this.sim.dmg.total = Math.min(this.sim.dmg.total, 0.1); this.sim.engineDamaged = false; this.sim.dmg.air = 0;
    this.input.handbrake = true; this.input.reverse = false; this.sim.reverse = false; this.sim._revLatch = false;
    this.sim.dmg.cab = Math.min(this.sim.dmg.cab, 0.1); this.sim.dmg.glass = Math.min(this.sim.dmg.glass, 0.25); this.sim.dmg.trailer = Math.min(this.sim.dmg.trailer, 0.1); this.sim.dmg.cargo = 0;
    if (!this.sim.engineOn) this.sim.toggleEngine();
    this.cameraShake = 0; truck.crashed = false;
    this.ui.toast('Грузовик возвращён на дорогу');
  }

  // ------------------------------------------------------------------------------------------ данные для интерфейса
  hudData() {
    const sim = this.sim, W = this.weather;
    const truck = this.truck;
    const kmh = Math.abs(sim.speed) * 3.6;
    const r = truck.route;
    let limit = r ? (r.speedLimit || 80) : 80;
    const blinkOn = (Math.floor(this.time * 2.6) % 2) === 0;
    const hh = Math.floor(W.hour) % 24, mm = Math.floor((W.hour % 1) * 60);
    const d = sim.dmg;
    const job = this.nav.currentJob;
    const blinkL = (sim.blink === -1 || sim.hazards) && blinkOn, blinkR = (sim.blink === 1 || sim.hazards) && blinkOn;
    return {
      blinkL, blinkR, reverse: sim.reverse, routeName: r ? r.name : '',
      job: job ? { state: job.state, cargo: job.cargo, fromLoc: job.fromLoc || job.from, toLoc: job.toLoc || job.to, pay: job.pay, t: job.t, time: job.time } : null,
      kmh, rpm: sim.rpm, gear: sim.gearLabel, engine: sim.engineOn || sim.engineStarting > 0, starting: sim.engineStarting > 0,
      hazards: sim.hazards,
      lights: sim.lights, wiper: sim.wiperMode, handbrake: this.input.handbrake,
      pneumo: sim.pneumo, warn: sim.pneumoWarn || d.total > 0.5 || d.air > 0, damage: d.total, front: d.front, glass: d.glass, cab: d.cab, trailer: d.trailer, air: d.air,
      engineDamaged: !!sim.engineDamaged, odo: sim.odo, limit, over: kmh > limit + 4,
      clock: (hh < 10 ? '0' : '') + hh + ':' + (mm < 10 ? '0' : '') + mm,
      weather: W.presetId, weatherName: W.current.name, region: this.regionName, inTunnel: this.inTunnelNow,
      routeS: truck.routeS, navNext: this.nav.next,
      dest: this.nav.dest, remaining: this.nav.remaining, delivered: this.nav.delivered, earned: this.nav.earned,
      camera: this.cameras.mode, autopilot: this.autopilot.enabled, crash: this.crashTest.running ? this.crashTest.phase : null,
      slowmo: this.slowmo, speedMs: sim.speed, truckName: truck.def.name, trailerName: (TRAILERS.find((t) => t.id === this.trailerId) || {}).name,
      onRoad: truck.onRoad, fps: this.fps, throttle: sim.throttle, brake: sim.brake, steer: sim.steer,
      lightsAuto: this.settings.autoLights, blink: sim.blink, highBeam: sim.lights === 3, snow: W.snowCover, wet: W.wetness, exposure: this.exposure,
    };
  }

  // служебные методы для проверок и съёмки
  teleport(routeId, s, dir, lane = 0) { return this.placeAt(routeId, s, dir, lane); }
  // уклон поверхности вдоль направления движения (рад, + — подъём)
  slopeAt(x, z, fx, fz) {
    const t = this.terrain, h = 1.6;
    const a = t.sample(x + fx * h, z + fz * h), b = t.sample(x - fx * h, z - fz * h);
    if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
    return clamp(Math.atan2(a - b, 2 * h), -0.6, 0.6);
  }
  setSlowmo(v) { this.slowmo = clamp(v, 0.1, 1); this.events.emit('slowmo', this.slowmo); }
}

function tick() { return new Promise((r) => setTimeout(r, 0)); }
export { TRUCKS, PAINTS, DISCS, TRAILERS, WEATHER_PRESETS, TIMES_OF_DAY, QUALITY_PRESETS, DEFAULT_CUSTOM, REG, REGION_NAMES, storeGet, storeSet };
