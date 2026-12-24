// Управление: сенсорное (руль, педали), клавиатура, геймпад, жесты камеры.
import { clamp, lerp, damp } from './util.js';

export class Input {
  constructor(game, root) {
    this.game = game;
    this.root = root;
    this.keys = new Set();
    this.steerTouch = 0; this.steerKey = 0; this.throttle = 0; this.brake = 0;
    this.reverse = false; this.handbrake = false; this.jake = false; this.parking = false;
    this.wheelAngle = 0;
    this.anyKey = false;
    this.touch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
    this.enabled = true;
    this.state = { steer: 0, throttle: 0, brake: 0, handbrake: true, reverse: false, jake: false };
    this.bindKeyboard();
    this.bindGestures();
    this.buildTouchControls();
  }

  isTouch() { return this.touch; }

  bindKeyboard() {
    const g = this.game;
    window.addEventListener('keydown', (e) => {
      if (e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
      if (g.ui && g.ui.textInputOpen) return;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Tab'].includes(e.code)) e.preventDefault();
      this.keys.add(e.code);
      this.anyKey = true;
      if (!e.repeat) this.onKey(e.code, true);
    });
    window.addEventListener('keyup', (e) => { this.keys.delete(e.code); if (!e.repeat) this.onKey(e.code, false); });
    window.addEventListener('blur', () => this.keys.clear());
  }

  onKey(code, down) {
    const g = this.game, sim = g.sim;
    if (g.ui && g.ui.handleKey(code)) return;
    if (!down) return;
    if (!sim || !g.running) return;
    switch (code) {
      case 'KeyE': sim.toggleEngine(); break;
      case 'KeyL': sim.cycleLights(); break;
      case 'KeyB': sim.toggleHazards(); break;
      case 'BracketLeft': sim.toggleBlink(-1); break;
      case 'BracketRight': sim.toggleBlink(1); break;
      case 'KeyV': sim.cycleWiper(); break;
      case 'KeyH': sim.hornPress(); break;
      case 'KeyF': g.cameras.cycle(); break;
      case 'KeyP': g.ui.togglePhoto(); break;
      case 'KeyC': g.ui.toggleCinematic(); break;
      case 'KeyM': g.ui.toggleMap(); break;
      case 'KeyG': g.ui.openGarage(); break;
      case 'KeyN': g.ui.openNavigator(); break;
      case 'KeyJ': g.ui.openJobs(); break;
      case 'KeyT': this.reverse = !this.reverse; g.audio.uiClick && g.audio.uiClick(); break;
      case 'KeyX': this.handbrake = !this.handbrake; break;
      case 'KeyI': g.ui.toggleHud(); break;
      case 'KeyR': g.recover(); break;
      case 'KeyU': g.ui.openDemo(); break;
      case 'KeyO': g.ui.openSettings(); break;
      case 'Digit1': g.cameras.setMode('cabin'); break;
      case 'Digit2': g.cameras.setMode('external'); break;
      case 'Digit3': g.cameras.setMode('front'); break;
      case 'Digit4': g.cameras.setMode('wheel'); break;
      case 'Digit5': g.cameras.setMode('roof'); break;
      case 'Digit6': g.cameras.setMode('flyby'); break;
      case 'Digit7': g.cameras.setMode('orbit'); break;
      case 'Digit8': g.cameras.setMode('free'); break;
      case 'KeyK': g.autopilot.toggle(); break;
      case 'KeyY': g.crashTest.toggle(); break;
      default: break;
    }
  }

  bindGestures() {
    const el = this.root;
    const g = this.game;
    const pts = new Map();
    let lastDist = 0;
    let last = null;
    el.addEventListener('pointerdown', (e) => {
      if (e.target.closest && e.target.closest('.ui-interactive')) return;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      last = { x: e.clientX, y: e.clientY };
      this.dragging = true;
    });
    el.addEventListener('pointermove', (e) => {
      if (!pts.has(e.pointerId)) return;
      const p = pts.get(e.pointerId);
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      p.x = e.clientX; p.y = e.clientY;
      if (!g.cameras) return;
      if (pts.size === 2) {
        const a = [...pts.values()];
        const d = Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y);
        if (lastDist > 0) g.cameras.pinch(d / lastDist);
        lastDist = d;
      } else {
        g.cameras.drag(dx, dy);
      }
    });
    const up = (e) => { pts.delete(e.pointerId); lastDist = 0; if (!pts.size) this.dragging = false; };
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    el.addEventListener('wheel', (e) => { if (g.cameras) g.cameras.pinch(e.deltaY > 0 ? 0.93 : 1.07); }, { passive: true });
    el.addEventListener('dblclick', () => { if (g.cameras && g.cameras.mode === 'cabin' && g.truck) g.truck.cabin.lookCenter(); });
  }

  // ------------------------------------------------------------------ сенсорные элементы
  buildTouchControls() {
    const ui = this.game.ui;
    if (!ui) return;
    const c = ui.controls;
    if (!c) return;
    // руль
    const wheel = c.querySelector('#tc-wheel');
    const knob = c.querySelector('#tc-knob');
    let activeId = null, startAng = 0, base = 0, val = 0;
    const ang = (e) => {
      const r = wheel.getBoundingClientRect();
      return Math.atan2(e.clientY - (r.top + r.height / 2), e.clientX - (r.left + r.width / 2));
    };
    wheel.addEventListener('pointerdown', (e) => {
      e.preventDefault(); e.stopPropagation();
      activeId = e.pointerId; wheel.setPointerCapture(e.pointerId);
      startAng = ang(e); base = val;
      wheel.classList.add('active');
    });
    wheel.addEventListener('pointermove', (e) => {
      if (e.pointerId !== activeId) return;
      let d = ang(e) - startAng;
      while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2;
      val = clamp(base - d / (Math.PI * 0.62), -1, 1);
      this.steerTouch = val;
      knob.style.transform = `rotate(${val * 118}deg)`;
    });
    const wup = (e) => {
      if (e.pointerId !== activeId) return;
      activeId = null; val = 0; this.steerTouch = 0;
      knob.style.transform = 'rotate(0deg)'; wheel.classList.remove('active');
    };
    wheel.addEventListener('pointerup', wup); wheel.addEventListener('pointercancel', wup);
    this.setSteerVisual = (v) => { if (activeId == null) knob.style.transform = `rotate(${v * 118}deg)`; };
    // педали
    const pedal = (id, set) => {
      const el = c.querySelector(id);
      let pid = null;
      const upd = (e) => {
        const r = el.getBoundingClientRect();
        const v = clamp((e.clientY - r.top) / r.height, 0.12, 1);
        set(v);
        el.style.setProperty('--fill', (v * 100) + '%');
      };
      el.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); pid = e.pointerId; el.setPointerCapture(pid); el.classList.add('active'); this.anyKey = true; upd(e); });
      el.addEventListener('pointermove', (e) => { if (e.pointerId === pid) upd(e); });
      const up = (e) => { if (e.pointerId !== pid) return; pid = null; set(0); el.style.setProperty('--fill', '0%'); el.classList.remove('active'); };
      el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    };
    this.pedalVal = { t: 0, b: 0 };
    pedal('#tc-gas', (v) => { this.pedalVal.t = v; });
    pedal('#tc-brake', (v) => { this.pedalVal.b = v; });
  }

  setVisible(v) { if (this.game.ui && this.game.ui.controls) this.game.ui.controls.classList.toggle('hidden', !v); }

  // ------------------------------------------------------------------ опрос
  update(dt) {
    const k = this.keys;
    const st = this.state;
    let steer = 0, thr = 0, brk = 0;
    if (this.enabled) {
      if (k.has('KeyA') || k.has('ArrowLeft')) steer += 1;
      if (k.has('KeyD') || k.has('ArrowRight')) steer -= 1;
      if (k.has('KeyW') || k.has('ArrowUp')) thr = 1;
      if (k.has('KeyS') || k.has('ArrowDown')) brk = 1;
      if (k.has('Space')) brk = 1;
    }
    // геймпад
    let gpActive = false;
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const p of pads) {
      if (!p || !p.connected) continue;
      gpActive = true;
      const dz = (v) => (Math.abs(v) < 0.12 ? 0 : (v - Math.sign(v) * 0.12) / 0.88);
      steer += -dz(p.axes[0] || 0);
      if (p.buttons[7]) thr = Math.max(thr, p.buttons[7].value);
      if (p.buttons[6]) brk = Math.max(brk, p.buttons[6].value);
      if (p.buttons[0] && p.buttons[0].pressed && !this._gpA) { this.game.sim && this.game.sim.hornPress(); this._gpA = true; }
      if (p.buttons[2] && p.buttons[2].pressed && !this._gpX) { this.reverse = !this.reverse; this._gpX = true; }
      if (p.buttons[3] && p.buttons[3].pressed && !this._gpY) { this.game.cameras && this.game.cameras.cycle(); this._gpY = true; }
      if (p.buttons[9] && p.buttons[9].pressed && !this._gpS) { this.handbrake = !this.handbrake; this._gpS = true; }
      if (!p.buttons[0].pressed) this._gpA = false;
      if (!p.buttons[2].pressed) this._gpX = false;
      if (!p.buttons[3].pressed) this._gpY = false;
      if (!p.buttons[9].pressed) this._gpS = false;
      break;
    }
    if (this.pedalVal) { thr = Math.max(thr, this.pedalVal.t); brk = Math.max(brk, this.pedalVal.b); }
    steer = clamp(steer + this.steerTouch, -1, 1);
    // плавность клавиатуры
    this.steerKey = damp(this.steerKey, steer, Math.abs(steer) < Math.abs(this.steerKey) ? 5.5 : 3.2, dt);
    if (this.setSteerVisual && Math.abs(this.steerTouch) < 0.01 && Math.abs(steer) > 0.01) this.setSteerVisual(steer);
    st.steer = this.steerKey;
    st.throttle = thr; st.brake = brk;
    // задняя передача: кнопка или удержание тормоза на остановке
    st.reverse = this.reverse;
    st.handbrake = this.handbrake || this.parking;
    st.jake = k.has('ShiftLeft') || k.has('ShiftRight');
    if (gpActive) this.anyKey = true;
    return st;
  }
}
