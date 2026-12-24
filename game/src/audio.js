// Звук: полностью синтезированный (WebAudio) — дизель, турбина, КПП, пневматика, гудок, дождь, дворники, ветер, тоннель.
// При смене камеры включается фильтр «приглушения» (кабина) или эхо (тоннель).
import { clamp, lerp } from './util.js';

export class AudioEngine {
  constructor(game) {
    this.game = game;
    this.ready = false;
    this.muted = false;
    this.interior = 1; this.interiorT = 1;
    this.tunnel = 0; this.tunnelT = 0;
    this.master = null;
    this.on = false;
    this.lastGear = 0;
  }

  init() {
    if (this.ready) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      const ctx = new AC({ latencyHint: 'interactive' });
      this.ctx = ctx;
      this.build();
      this.ready = true;
    } catch (e) { console.warn('audio init failed', e); }
  }

  resume() {
    if (!this.ready) this.init();
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
    this.on = true;
  }

  build() {
    const ctx = this.ctx;
    const G = () => ctx.createGain();
    // общая цепочка: master -> comp -> dest
    this.master = G(); this.master.gain.value = 0.8;
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -16; comp.ratio.value = 3; comp.attack.value = 0.01; comp.release.value = 0.25;
    this.master.connect(comp); comp.connect(ctx.destination);
    // шина «снаружи» — проходит через фильтр кабины и ревербератор тоннеля
    this.bus = G(); this.bus.gain.value = 1;
    this.cabinLP = ctx.createBiquadFilter(); this.cabinLP.type = 'lowpass'; this.cabinLP.frequency.value = 1200; this.cabinLP.Q.value = 0.5;
    this.cabinShelf = ctx.createBiquadFilter(); this.cabinShelf.type = 'highshelf'; this.cabinShelf.frequency.value = 1800; this.cabinShelf.gain.value = -12;
    this.cabinGain = G(); this.cabinGain.gain.value = 1;
    this.bus.connect(this.cabinLP); this.cabinLP.connect(this.cabinShelf); this.cabinShelf.connect(this.cabinGain); this.cabinGain.connect(this.master);
    // реверберация тоннеля: задержки с обратной связью
    this.echoSend = G(); this.echoSend.gain.value = 0;
    const d1 = ctx.createDelay(1.0); d1.delayTime.value = 0.21;
    const fb = G(); fb.gain.value = 0.55;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2200;
    const pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    this.bus.connect(this.echoSend); this.echoSend.connect(d1); d1.connect(lp); lp.connect(fb); fb.connect(d1);
    this.echoOut = G(); this.echoOut.gain.value = 0;
    lp.connect(this.echoOut);
    if (pan) { pan.pan.value = 0.35; this.echoOut.connect(pan); pan.connect(this.master); } else this.echoOut.connect(this.master);
    const d2 = ctx.createDelay(1.0); d2.delayTime.value = 0.34;
    const g2 = G(); g2.gain.value = 0.5;
    this.echoSend.connect(d2); d2.connect(g2); g2.connect(this.master);
    // шина «внутри кабины» (приборы, дворники, гудок изнутри)
    this.cabinBus = G(); this.cabinBus.gain.value = 1; this.cabinBus.connect(this.master);
    // шумовой буфер
    const len = ctx.sampleRate * 2;
    const nb = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = nb.getChannelData(0);
    let seed = 12345;
    for (let i = 0; i < len; i++) { seed = (seed * 16807) % 2147483647; d[i] = (seed / 2147483647) * 2 - 1; }
    this.noiseBuf = nb;
    // ---- двигатель: пульсирующий шум + гармоники
    this.eng = {};
    const engBus = G(); engBus.gain.value = 0; this.eng.bus = engBus;
    engBus.connect(this.bus);
    // импульсы сгорания: сумма пилообразных + шума через амплитудную модуляцию
    this.eng.o1 = ctx.createOscillator(); this.eng.o1.type = 'sawtooth';
    this.eng.o2 = ctx.createOscillator(); this.eng.o2.type = 'square';
    this.eng.o3 = ctx.createOscillator(); this.eng.o3.type = 'sawtooth';
    this.eng.n1 = ctx.createBufferSource(); this.eng.n1.buffer = nb; this.eng.n1.loop = true;
    this.eng.nbp = ctx.createBiquadFilter(); this.eng.nbp.type = 'bandpass'; this.eng.nbp.Q.value = 1.2; this.eng.nbp.frequency.value = 400;
    this.eng.lp = ctx.createBiquadFilter(); this.eng.lp.type = 'lowpass'; this.eng.lp.frequency.value = 600; this.eng.lp.Q.value = 0.7;
    this.eng.g1 = G(); this.eng.g1.gain.value = 0.5; this.eng.g2 = G(); this.eng.g2.gain.value = 0.25; this.eng.g3 = G(); this.eng.g3.gain.value = 0.22;
    this.eng.gn = G(); this.eng.gn.gain.value = 0.5;
    // амплитудная модуляция «тарахтение»
    this.eng.lfo = ctx.createOscillator(); this.eng.lfo.type = 'square';
    this.eng.lfoG = G(); this.eng.lfoG.gain.value = 0.45;
    this.eng.mod = G(); this.eng.mod.gain.value = 0.55;
    this.eng.o1.connect(this.eng.g1); this.eng.o2.connect(this.eng.g2); this.eng.o3.connect(this.eng.g3);
    this.eng.n1.connect(this.eng.nbp); this.eng.nbp.connect(this.eng.gn);
    const sum = G();
    this.eng.g1.connect(sum); this.eng.g2.connect(sum); this.eng.g3.connect(sum); this.eng.gn.connect(sum);
    sum.connect(this.eng.mod); this.eng.lfo.connect(this.eng.lfoG); this.eng.lfoG.connect(this.eng.mod.gain);
    this.eng.mod.connect(this.eng.lp); this.eng.lp.connect(engBus);
    for (const o of [this.eng.o1, this.eng.o2, this.eng.o3, this.eng.n1, this.eng.lfo]) o.start();
    // ---- турбина
    this.tur = {};
    this.tur.o = ctx.createOscillator(); this.tur.o.type = 'sine';
    this.tur.o2 = ctx.createOscillator(); this.tur.o2.type = 'triangle';
    this.tur.n = ctx.createBufferSource(); this.tur.n.buffer = nb; this.tur.n.loop = true;
    this.tur.bp = ctx.createBiquadFilter(); this.tur.bp.type = 'bandpass'; this.tur.bp.Q.value = 3;
    this.tur.g = G(); this.tur.g.gain.value = 0; this.tur.g2 = G(); this.tur.g2.gain.value = 0;
    this.tur.o.connect(this.tur.g); this.tur.o2.connect(this.tur.g2); this.tur.n.connect(this.tur.bp); this.tur.bp.connect(this.tur.g);
    this.tur.mix = G(); this.tur.g.connect(this.tur.mix); this.tur.g2.connect(this.tur.mix); this.tur.mix.connect(this.bus);
    this.tur.o.start(); this.tur.o2.start(); this.tur.n.start();
    // ---- свист/вой трансмиссии и шин от скорости
    this.road = {};
    this.road.n = ctx.createBufferSource(); this.road.n.buffer = nb; this.road.n.loop = true; this.road.n.playbackRate.value = 0.7;
    this.road.lp = ctx.createBiquadFilter(); this.road.lp.type = 'lowpass'; this.road.lp.frequency.value = 300;
    this.road.hp = ctx.createBiquadFilter(); this.road.hp.type = 'highpass'; this.road.hp.frequency.value = 90;
    this.road.g = G(); this.road.g.gain.value = 0;
    this.road.n.connect(this.road.lp); this.road.lp.connect(this.road.hp); this.road.hp.connect(this.road.g); this.road.g.connect(this.bus); this.road.n.start();
    // ветер
    this.wind = {};
    this.wind.n = ctx.createBufferSource(); this.wind.n.buffer = nb; this.wind.n.loop = true; this.wind.n.playbackRate.value = 1.1;
    this.wind.bp = ctx.createBiquadFilter(); this.wind.bp.type = 'bandpass'; this.wind.bp.Q.value = 0.4; this.wind.bp.frequency.value = 600;
    this.wind.g = G(); this.wind.g.gain.value = 0;
    this.wind.n.connect(this.wind.bp); this.wind.bp.connect(this.wind.g); this.wind.g.connect(this.bus); this.wind.n.start();
    // дождь по крыше (внутри кабины) и снаружи
    this.rain = {};
    this.rain.n = ctx.createBufferSource(); this.rain.n.buffer = nb; this.rain.n.loop = true; this.rain.n.playbackRate.value = 1.3;
    this.rain.hp = ctx.createBiquadFilter(); this.rain.hp.type = 'highpass'; this.rain.hp.frequency.value = 1800;
    this.rain.lp = ctx.createBiquadFilter(); this.rain.lp.type = 'lowpass'; this.rain.lp.frequency.value = 6500;
    this.rain.g = G(); this.rain.g.gain.value = 0;
    this.rain.n.connect(this.rain.hp); this.rain.hp.connect(this.rain.lp); this.rain.lp.connect(this.rain.g); this.rain.g.connect(this.cabinBus); this.rain.n.start();
    // стук капель по крыше: серия коротких импульсов (генерируется в update)
    this.roof = { timer: 0 };
    // дворники: шорох стекла
    this.wip = {};
    this.wip.n = ctx.createBufferSource(); this.wip.n.buffer = nb; this.wip.n.loop = true;
    this.wip.bp = ctx.createBiquadFilter(); this.wip.bp.type = 'bandpass'; this.wip.bp.Q.value = 1.5; this.wip.bp.frequency.value = 900;
    this.wip.g = G(); this.wip.g.gain.value = 0;
    this.wip.n.connect(this.wip.bp); this.wip.bp.connect(this.wip.g); this.wip.g.connect(this.cabinBus); this.wip.n.start();
    // ремень/скрип кабины (неровности)
    // фоновые звуки трафика (гул)
    this.amb = {};
    this.amb.n = ctx.createBufferSource(); this.amb.n.buffer = nb; this.amb.n.loop = true; this.amb.n.playbackRate.value = 0.5;
    this.amb.lp = ctx.createBiquadFilter(); this.amb.lp.type = 'lowpass'; this.amb.lp.frequency.value = 180;
    this.amb.g = G(); this.amb.g.gain.value = 0;
    this.amb.n.connect(this.amb.lp); this.amb.lp.connect(this.amb.g); this.amb.g.connect(this.bus); this.amb.n.start();
  }

  setMuted(m) { this.muted = m; if (this.master) this.master.gain.setTargetAtTime(m ? 0 : 0.8, this.ctx.currentTime, 0.05); }

  // ------------------------------------------------------------------ одноразовые звуки
  burst(dur, filterType, freq, q, gain, to, attack = 0.005, decayCurve = 'exp', delay = 0) {
    if (!this.ready) return;
    const ctx = this.ctx, t0 = ctx.currentTime + delay;
    const src = ctx.createBufferSource(); src.buffer = this.noiseBuf;
    src.loopStart = Math.random(); src.loop = true;
    const f = ctx.createBiquadFilter(); f.type = filterType; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(gain, t0 + attack); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(f); f.connect(g); g.connect(to || this.bus);
    src.start(t0, Math.random() * 1.5); src.stop(t0 + dur + 0.05);
  }
  tone(type, f0, f1, dur, gain, to, delay = 0, attack = 0.01) {
    if (!this.ready) return;
    const ctx = this.ctx, t0 = ctx.currentTime + delay;
    const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(f0, t0); if (f1) o.frequency.exponentialRampToValueAtTime(f1, t0 + dur);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(gain, t0 + attack); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(to || this.bus); o.start(t0); o.stop(t0 + dur + 0.05);
  }

  engineStart() {
    if (!this.ready) return;
    const cb = this.cabinBus;
    // стартер: жужжание и вращение
    this.tone('sawtooth', 90, 160, 1.0, 0.16, this.bus, 0, 0.05);
    this.tone('square', 180, 300, 1.0, 0.06, this.bus, 0, 0.05);
    this.burst(0.25, 'bandpass', 2200, 2, 0.18, cb, 0.002); // щёлчок реле
    this.burst(1.2, 'lowpass', 500, 1, 0.35, this.bus, 0.3);
    // схватывание
    this.burst(0.5, 'lowpass', 300, 1, 0.5, this.bus, 1.0, 0.02);
    this.tone('sawtooth', 40, 62, 0.6, 0.25, this.bus, 1.0, 0.03);
    this.burst(0.35, 'bandpass', 3200, 1.5, 0.3, this.bus, 1.25, 0.01); // пшик при запуске
  }
  engineStop() {
    if (!this.ready) return;
    this.tone('sawtooth', 62, 28, 0.7, 0.25, this.bus, 0, 0.02);
    this.burst(0.4, 'lowpass', 350, 1, 0.35, this.bus, 0.1);
    this.burst(0.22, 'bandpass', 2800, 1.5, 0.2, this.bus, 0.5);
  }
  shift(gear) {
    if (!this.ready) return;
    // переключение: лязг синхронизатора + пшик воздуха сцепления
    this.burst(0.12, 'bandpass', 700, 1.2, 0.4, this.cabinBus, 0.002);
    this.tone('triangle', 180, 90, 0.1, 0.25, this.cabinBus);
    this.burst(0.18, 'highpass', 2600, 0.8, 0.25, this.bus, 0.04, 0.01);
  }
  airBrake() {
    if (!this.ready) return;
    // сброс давления: резкий «пш-ш» с затуханием
    this.burst(0.9, 'highpass', 2400, 0.6, 0.55, this.bus, 0.01);
    this.burst(0.5, 'bandpass', 5200, 1.0, 0.3, this.bus, 0.03, 0.01);
    this.burst(0.4, 'bandpass', 1500, 1.0, 0.25, this.cabinBus, 0.0, 0.005);
  }
  horn() {
    if (!this.ready) return;
    // пневматический гудок: два расстроенных тона с «рычанием»
    const ctx = this.ctx;
    const dur = 0.95;
    for (const [f, g] of [[196, 0.5], [247, 0.42], [392, 0.2], [294, 0.25]]) {
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(f * 0.94, ctx.currentTime); o.frequency.linearRampToValueAtTime(f, ctx.currentTime + 0.06);
      const o2 = ctx.createOscillator(); o2.type = 'square'; o2.frequency.value = f * 1.005;
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1700; lp.Q.value = 1.2;
      const gg = ctx.createGain(); gg.gain.setValueAtTime(0.0001, ctx.currentTime); gg.gain.exponentialRampToValueAtTime(g * 0.5, ctx.currentTime + 0.05); gg.gain.setValueAtTime(g * 0.5, ctx.currentTime + dur * 0.75); gg.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + dur);
      o.connect(lp); o2.connect(lp); lp.connect(gg); gg.connect(this.bus);
      o.start(); o2.start(); o.stop(ctx.currentTime + dur + 0.1); o2.stop(ctx.currentTime + dur + 0.1);
    }
    this.burst(0.2, 'bandpass', 2500, 1, 0.15, this.bus, 0.02);
  }
  hornFar() {
    if (!this.ready) return;
    // чужой гудок вдалеке (тише, с другим тоном)
    const ctx = this.ctx;
    for (const f of [330, 415]) {
      const o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = f;
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1100;
      const gg = ctx.createGain(); gg.gain.setValueAtTime(0.0001, ctx.currentTime); gg.gain.exponentialRampToValueAtTime(0.07, ctx.currentTime + 0.04); gg.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.5);
      o.connect(lp); lp.connect(gg); gg.connect(this.master);
      o.start(); o.stop(ctx.currentTime + 0.6);
    }
  }
  wiper() {
    if (!this.ready) return;
    this.burst(0.28, 'bandpass', 1100, 1.4, 0.22, this.cabinBus, 0.06);
    this.tone('sine', 240, 180, 0.18, 0.05, this.cabinBus, 0, 0.04);
    this.burst(0.06, 'highpass', 3000, 1, 0.12, this.cabinBus, 0.005);
  }
  thunder(scale = 1) {
    if (!this.ready) return;
    const d = 1.8 + scale * 1.4;
    this.burst(d, 'lowpass', 160 + scale * 60, 0.7, 0.9, this.master, 0.05);
    this.burst(0.5, 'bandpass', 900, 0.8, 0.5 / scale, this.master, 0.005);
    this.tone('sine', 55, 28, d * 0.8, 0.5, this.master, 0.05, 0.03);
  }
  crash(s) {
    if (!this.ready) return;
    this.burst(0.6, 'lowpass', 420, 0.8, Math.min(1, 0.5 + s), this.master, 0.002);
    this.burst(0.9, 'bandpass', 1700, 0.9, 0.6 * s, this.master, 0.002);
    this.tone('sine', 90, 30, 0.5, 0.8 * s, this.master);
    for (let i = 0; i < 6; i++) this.burst(0.08, 'highpass', 3500 + Math.random() * 2500, 1, 0.35 * s, this.master, 0.002, 'exp', 0.05 + i * 0.05 + Math.random() * 0.05); // звон стекла
    this.burst(0.5, 'bandpass', 2600, 1.2, 0.4, this.bus, 0.25, 0.02); // шипение радиатора
    this.burst(0.7, 'highpass', 2600, 0.6, 0.5, this.bus, 0.4, 0.02); // сброс воздуха
  }
  impact(s) { if (this.ready && s < 0.4) { this.burst(0.25, 'lowpass', 300, 1, 0.3 + s, this.master, 0.002); this.burst(0.12, 'bandpass', 1300, 1, 0.25, this.master); } }
  blinkTick() { if (this.ready) { this.tone('square', 1800, 1500, 0.03, 0.035, this.cabinBus, 0, 0.002); } }
  uiClick() { if (this.ready) this.tone('sine', 900, 1300, 0.05, 0.05, this.cabinBus, 0, 0.003); }
  uiOk() { if (this.ready) { this.tone('sine', 660, 660, 0.1, 0.06, this.cabinBus); this.tone('sine', 990, 990, 0.14, 0.06, this.cabinBus, 0.1); } }
  uiDeny() { if (this.ready) this.tone('square', 200, 150, 0.16, 0.05, this.cabinBus); }
  arrive() { if (this.ready) { [660, 880, 1100, 1320].forEach((f, i) => this.tone('triangle', f, f, 0.3, 0.08, this.cabinBus, i * 0.12)); } }
  rattle(s) { if (this.ready) { this.burst(0.12, 'bandpass', 1800 + Math.random() * 900, 2, 0.08 * s, this.cabinBus, 0.002); this.tone('triangle', 150, 100, 0.08, 0.08 * s, this.cabinBus); } }
  glassBreak() { if (this.ready) for (let i = 0; i < 9; i++) this.burst(0.07, 'highpass', 4000 + Math.random() * 3000, 1, 0.25, this.cabinBus, 0.002, 'exp', i * 0.025 + Math.random() * 0.02); }

  // ------------------------------------------------------------------ кадровое обновление
  update(dt, st) {
    if (!this.ready) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const sim = st.sim, w = st.weather;
    const cam = st.cameraMode;
    this.interiorT = cam === 'cabin' ? 1 : 0;
    this.tunnelT = st.inTunnel || 0;
    this.interior = lerp(this.interior, this.interiorT, 1 - Math.exp(-dt * 8));
    this.tunnel = lerp(this.tunnel, this.tunnelT, 1 - Math.exp(-dt * 4));
    const I = this.interior;
    const k = 1 - Math.exp(-dt * 10);
    // кабина приглушает: НЧ-фильтр и ослабление высоких; снаружи звук полный
    this.cabinLP.frequency.setTargetAtTime(lerp(14000, 1500, I), t, 0.06);
    this.cabinShelf.gain.setTargetAtTime(lerp(0, -11, I), t, 0.06);
    this.cabinGain.gain.setTargetAtTime(lerp(0.95, 1.05, I), t, 0.06);
    this.cabinBus.gain.setTargetAtTime(lerp(0.25, 1.0, I), t, 0.06);
    // эхо в тоннеле
    this.echoSend.gain.setTargetAtTime(this.tunnel * 0.75, t, 0.1);
    this.echoOut.gain.setTargetAtTime(this.tunnel * 0.9, t, 0.1);
    // двигатель
    const rpm = sim.rpm;
    const firing = (rpm / 60) * 3; // 6 цилиндров, 4 такта -> 3 импульса на оборот
    const on = sim.engineOn || sim.engineStarting > 0;
    const load = sim.throttle;
    this.eng.o1.frequency.setTargetAtTime(firing, t, 0.03);
    this.eng.o2.frequency.setTargetAtTime(firing * 0.5, t, 0.03);
    this.eng.o3.frequency.setTargetAtTime(firing * 2.0 + 1.5, t, 0.03);
    this.eng.lfo.frequency.setTargetAtTime(firing * 0.5, t, 0.03);
    this.eng.nbp.frequency.setTargetAtTime(180 + rpm * 0.22, t, 0.05);
    this.eng.lp.frequency.setTargetAtTime(320 + rpm * 0.55 + load * 300, t, 0.05);
    this.eng.g1.gain.setTargetAtTime(0.5, t, 0.05);
    this.eng.g2.gain.setTargetAtTime(0.18 + load * 0.12, t, 0.05);
    this.eng.g3.gain.setTargetAtTime(0.10 + load * 0.2, t, 0.05);
    this.eng.gn.gain.setTargetAtTime(0.25 + load * 0.5, t, 0.05);
    const ext = cam === 'external' || cam === 'wheel' || cam === 'roof' || cam === 'flyby' || cam === 'orbit' || cam === 'free' ? 1.0 : cam === 'bumper' ? 1.15 : 0.0;
    const far = st.camDist || 0;
    const distK = clamp(1 - far / 40, 0.15, 1);
    const engVol = on ? (0.2 + 0.2 * load + 0.1 * clamp((rpm - 600) / 1500, 0, 1)) * (0.75 + 0.5 * ext) * distK : 0;
    this.eng.bus.gain.setTargetAtTime(engVol, t, 0.08);
    // турбина: свист при нагрузке и «разгрузка»
    const turboN = sim.turbo || 0;
    const tf = 2400 + rpm * 1.2 + turboN * 1800;
    this.tur.o.frequency.setTargetAtTime(tf, t, 0.08);
    this.tur.o2.frequency.setTargetAtTime(tf * 1.503, t, 0.08);
    this.tur.bp.frequency.setTargetAtTime(tf * 0.9, t, 0.08);
    this.tur.g.gain.setTargetAtTime(on ? 0.035 * turboN * (0.5 + ext) * distK : 0, t, 0.1);
    this.tur.g2.gain.setTargetAtTime(on ? 0.018 * turboN * (0.5 + ext) * distK : 0, t, 0.1);
    // свист при сбросе газа (разгрузка)
    this.blow = lerp(this.blow || 0, (on && load < 0.05 && rpm > 1150) ? 1 : 0, 1 - Math.exp(-dt * 6));
    this.tur.mix.gain.setTargetAtTime(1 + this.blow * 1.4, t, 0.1);
    // дорога и шины
    const v = Math.abs(sim.speed);
    this.road.g.gain.setTargetAtTime(clamp(v / 25, 0, 1) * (0.16 + 0.1 * (w ? w.wetness : 0)) * (0.6 + 0.6 * I) * distK, t, 0.1);
    this.road.lp.frequency.setTargetAtTime(200 + v * 38, t, 0.1);
    // ветер (снаружи сильнее)
    const windK = w ? w.current.wind : 0;
    this.wind.g.gain.setTargetAtTime(clamp(v / 28, 0, 1) * (0.05 + 0.22 * (1 - I)) + windK * 0.05 * (1 - I * 0.6), t, 0.1);
    this.wind.bp.frequency.setTargetAtTime(400 + v * 30, t, 0.1);
    // дождь: шум + отдельные удары по крыше
    const rain = w ? w.current.rain : 0;
    const inC = I;
    this.rain.g.gain.setTargetAtTime(rain * (0.1 + 0.25 * inC), t, 0.2);
    if (rain > 0.05) {
      this.roof.timer -= dt;
      const rate = 3 + rain * 70;
      while (this.roof.timer <= 0) {
        this.roof.timer += (1 / rate) * (0.4 + Math.random() * 1.4);
        const f = 300 + Math.random() * 900;
        this.burst(0.03 + Math.random() * 0.03, 'bandpass', f, 3 + Math.random() * 3, (0.05 + 0.2 * Math.random()) * rain * (0.4 + 0.8 * inC), this.cabinBus, 0.001);
      }
    }
    // дворники (шорох во время движения щёток)
    const wp = sim.wiper;
    const wvel = wp.active ? Math.abs(Math.sin(wp.phase * Math.PI * 2)) : 0;
    this.wip.g.gain.setTargetAtTime(wvel * 0.1 * I, t, 0.03);
    this.wip.bp.frequency.setTargetAtTime(700 + wvel * 900, t, 0.03);
    // гул дороги (трафик/окружение)
    this.amb.g.gain.setTargetAtTime(0.05 + (st.trafficNear || 0) * 0.2, t, 0.2);
    // стрекот поворотников
    const blink = (sim.hazards || sim.blink !== 0);
    if (blink) {
      const on = (Math.floor(st.time * 2.8) % 2) === 0;
      if (on !== this.lastBlink) { this.lastBlink = on; if (on) this.blinkTick(); }
    }
    // предупреждение о низком давлении
    if (sim.pneumoWarn && sim.engineOn) { this.warnT = (this.warnT || 0) - dt; if (this.warnT <= 0) { this.warnT = 1.2; this.tone('square', 1400, 1400, 0.12, 0.05, this.cabinBus); } }
    // неровности: дребезг в кабине
    if (sim.rough > 0.2 && I > 0.5 && v > 3) { this.ratT = (this.ratT || 0) - dt; if (this.ratT <= 0) { this.ratT = 0.08 + Math.random() * 0.3 / (0.3 + sim.rough * v * 0.05); this.rattle(0.3 + sim.rough * 0.8); } }
    // сброс воздуха при снятии с ручника / торможении
    const braking = sim.brake > 0.25;
    if (braking && !this.wasBraking && v > 0.5 && sim.pneumo > 0.3) this.airBrakeSoft();
    this.wasBraking = braking;
    if (this.lastHb !== sim.handbrake) { if (!sim.handbrake && sim.pneumo > 0.3) this.airBrake(); else if (sim.handbrake) this.burst(0.5, 'bandpass', 3000, 1, 0.3, this.bus, 0.01); this.lastHb = sim.handbrake; }
  }
  airBrakeSoft() { if (this.ready) { this.burst(0.35, 'highpass', 2200, 0.7, 0.22, this.bus, 0.01); this.burst(0.15, 'bandpass', 3000, 1.5, 0.12, this.cabinBus, 0.004); } }
}
