// Интерфейс «ЕвроРейс»: HUD, сенсорные кнопки, меню, гараж, карта, съёмка, фото, настройки.
const EH = window.EH;
const {
  TRUCKS, PAINTS, DISCS, TRAILERS, WEATHER_PRESETS, TIMES_OF_DAY, QUALITY_PRESETS, DEFAULT_CUSTOM, REG, REGION_NAMES,
} = EH;
const CAMERA_MODES = EH.CAMERA_MODES;
const ACCESSORY_SETS = EH.ACCESSORY_SETS, TRAILER_PAINTS = EH.TRAILER_PAINTS, INTERIOR_COLORS = EH.INTERIOR_COLORS;

const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const COL = (c) => '#' + c.toString(16).padStart(6, '0');

class UI {
  constructor(game, root) {
    this.game = game;
    this.root = root;
    this.hudOn = true;
    this.photo = false;
    this.cinematic = false;
    this.touchMove = { x: 0, y: 0, up: 0 };
    this.toastT = 0;
    this.t = 0;
    this.hudTimer = 0;
    this.mapTimer = 0;
    this.panel = null; // открытая боковая панель
    this.modals = new Set();
    this.caption = null;
  }

  // ----------------------------------------------------------------------------------------- построение
  build() {
    const r = this.root;
    r.innerHTML = '';
    // HUD
    const hud = this.hud = el('div'); hud.id = 'hud';
    hud.innerHTML = `
      <div class="hud-top">
        <div class="chip" id="h-region"></div>
        <div class="chip hidden" id="h-nav"></div>
        <div class="chip hidden" id="h-job"></div>
      </div>
      <div class="hud-right">
        <div class="chip" id="h-clock"></div>
        <div id="h-mapwrap" class="ui-interactive"><canvas id="h-map"></canvas></div>
        <div class="chip hidden" id="h-fps"></div>
      </div>
      <div class="chip" id="h-speed">
        <div class="v">0</div><div class="u">КМ/Ч</div>
        <div class="row"><span id="h-limit">80</span><span id="h-gear">N</span></div>
        <div id="h-inds"><span id="i-bl">◀</span><span id="i-br">▶</span><span id="i-lt">☼</span><span id="i-hb">(P)</span><span id="i-wn">!</span><span id="i-rv">R</span></div>
        <div id="h-dmg"><i></i></div>
      </div>
      <div id="h-crash" class="chip hidden"></div>
      <div id="h-toast"></div>
      <div id="h-caption" class="hidden"></div>`;
    r.appendChild(hud);
    this.$ = (id) => r.querySelector('#' + id);
    this.$('h-mapwrap').addEventListener('click', () => this.toggleMap());

    // сенсорное управление
    const c = this.controls = el('div'); c.id = 'controls';
    c.innerHTML = `
      <div id="tc-wheel" class="tc ui-interactive"><div class="ring"></div><div id="tc-knob"><div class="spoke"></div><div class="hub"></div></div></div>
      <div id="tc-gas" class="pedal tc ui-interactive"><span>ГАЗ</span></div>
      <div id="tc-brake" class="pedal tc ui-interactive"><span>ТОРМОЗ</span></div>
      <div id="tc-topleft">
        <button class="tbtn" data-act="pause" title="Меню">☰</button>
        <button class="tbtn" data-act="camera" title="Камера">📷</button>
        <button class="tbtn" data-act="photo" title="Фоторежим">🖼</button>
        <button class="tbtn" data-act="demo" title="Съёмка">🎬</button>
      </div>
      <div id="tc-leftcol">
        <button class="tbtn" data-act="engine" title="Двигатель">ДВИГ</button>
        <button class="tbtn" data-act="handbrake" title="Ручник">РУЧН</button>
        <button class="tbtn" data-act="reverse" title="Задняя передача">R</button>
        <button class="tbtn" data-act="horn" title="Гудок">ГУДОК</button>
        <button class="tbtn" data-act="hazards" title="Аварийка">△</button>
      </div>
      <div id="tc-rightcol">
        <button class="tbtn" data-act="light" title="Свет">☼</button>
        <button class="tbtn" data-act="wiper" title="Дворники">≋</button>
        <button class="tbtn" data-act="blinkL" title="Поворотник влево">◀</button>
        <button class="tbtn" data-act="blinkR" title="Поворотник вправо">▶</button>
        <button class="tbtn" data-act="recover" title="Вернуть на дорогу">↺</button>
      </div>
      <div id="tc-mid">
        <button class="tbtn" data-act="map" title="Карта">КАРТА</button>
        <button class="tbtn" data-act="jobs" title="Рейсы">РЕЙСЫ</button>
        <button class="tbtn" data-act="garage" title="Гараж">ГАРАЖ</button>
        <button class="tbtn" data-act="navigator" title="Навигатор">НАВ</button>
      </div>`;
    r.appendChild(c);
    c.addEventListener('pointerdown', (e) => e.stopPropagation());
    c.addEventListener('click', (e) => {
      const b = e.target.closest('[data-act]');
      if (!b) return;
      e.stopPropagation();
      this.game.audio.uiClick && this.game.audio.uiClick();
      this.action(b.dataset.act);
    });
    this.btns = {};
    c.querySelectorAll('[data-act]').forEach((b) => { this.btns[b.dataset.act] = b; });
    this.applySettings();
    // панели создаются по требованию
    this.toastEl = this.$('h-toast');
    this.mapCanvas = this.$('h-map');
    this.bindEvents();
  }

  bindEvents() {
    const g = this.game;
    g.events.on('camera', () => this.flashCamera && this.flashCamera());
    g.events.on('start', () => { this.toast('Двигатель запущен. Снимите с ручника (РУЧН) и поезжайте.'); });
    g.events.on('crashhit', () => { this.toast('Удар! Записаны скорость и повреждения.'); });
    g.events.on('impact', (i) => { if (i.strength > 0.25 && !this.game.crashTest.running) this.toast('Столкновение: ' + Math.round(i.strength * 100) + ' %'); });
    g.events.on('tunnel', (v) => { if (v) this.toast('Тоннель. Фары включены, глаза привыкают к темноте…'); });
    g.events.on('region', (n) => { if (g.running) this.toast(n); });
    g.events.on('location', (id) => { this.toast('Место: ' + ((this.game.map.locations.find((l) => l.id === id) || {}).name || id)); });
  }

  action(a) {
    const g = this.game, sim = g.sim, inp = g.input;
    switch (a) {
      case 'pause': this.openPause(); break;
      case 'camera': g.cameras.cycle(); this.toast('Камера: ' + (CAMERA_MODES.find((m) => m.id === g.cameras.mode) || {}).name); break;
      case 'photo': this.togglePhoto(); break;
      case 'demo': this.openDemo(); break;
      case 'engine': if (!sim.engineDamaged) sim.toggleEngine(); else this.toast('Двигатель повреждён. Верните грузовик на дорогу (↺).'); break;
      case 'handbrake': inp.handbrake = !inp.handbrake; if (!inp.handbrake && sim.engineOn) g.audio.airBrake && g.audio.airBrake(); break;
      case 'reverse': if (Math.abs(sim.speed) < 1) inp.reverse = !inp.reverse; else this.toast('Задняя передача — только после остановки'); break;
      case 'horn': sim.hornPress(); break;
      case 'hazards': sim.toggleHazards(); break;
      case 'light': sim.cycleLights(); this.toast(['Свет выключен', 'Габариты', 'Ближний свет', 'Дальний свет'][sim.lights]); break;
      case 'wiper': sim.cycleWiper(); this.toast(['Дворники выключены', 'Прерывистый режим', 'Медленно', 'Быстро'][sim.wiperMode]); break;
      case 'blinkL': sim.toggleBlink(-1); break;
      case 'blinkR': sim.toggleBlink(1); break;
      case 'recover': this.quickRecovery(); break;
      case 'map': this.toggleMap(); break;
      case 'jobs': this.openJobs(); break;
      case 'garage': this.openGarage(); break;
      case 'navigator': this.openNavigator(); break;
      default: break;
    }
  }

  // ----------------------------------------------------------------------------------------- кадр
  frame(rdt) {
    const g = this.game;
    this.t += rdt;
    // тост
    if (this.toastT > 0) { this.toastT -= rdt; if (this.toastT <= 0) this.toastEl.classList.remove('show'); }
    // HUD 10 раз в секунду
    this.hudTimer -= rdt;
    if (this.hudTimer <= 0) { this.hudTimer = 0.1; this.updateHud(); }
    // мини-карта
    this.mapTimer -= rdt;
    if (this.mapTimer <= 0 && this.hudOn && !this.photo) { this.mapTimer = 0.2; this.drawMiniMap(); }
    if (this.mapOpen && (this.fullMapTimer = (this.fullMapTimer || 0) - rdt) <= 0) { this.fullMapTimer = 0.4; this.drawFullMap(); }
    if (this.cineOpen) this.updateCine(rdt);
  }

  updateHud() {
    const g = this.game;
    if (!g.truck) return;
    const d = g.hudData();
    const $ = this.$;
    $('h-region').innerHTML = `<b>${esc(d.region || '—')}</b> <span class="dim">· ${esc(d.routeName || '')}</span>`;
    const navEl = $('h-nav');
    if (d.dest && d.navNext) { navEl.classList.remove('hidden'); navEl.innerHTML = `<span class="arrow"></span>${esc(d.navNext.text)}`; } else navEl.classList.add('hidden');
    const jobEl = $('h-job');
    if (d.job) {
      jobEl.classList.remove('hidden');
      const j = d.job;
      jobEl.innerHTML = j.state === 'pickup' ? `<b>Рейс</b> ${esc(j.cargo)}<br><span class="dim">Погрузка: ${esc(j.fromLoc ? j.fromLoc.name : '')}</span>` : `<b>Груз на борту</b> ${esc(j.cargo)}<br><span class="dim">Выгрузка: ${esc(j.toLoc ? j.toLoc.name : '')} · ${j.pay} €</span>`;
    } else jobEl.classList.add('hidden');
    const v = Math.round(d.kmh);
    $('h-speed').querySelector('.v').textContent = v;
    $('h-speed').querySelector('.u').textContent = g.settings.units === 'mph' ? 'МИЛЬ/Ч' : 'КМ/Ч';
    $('h-speed').classList.toggle('over', d.over);
    $('h-limit').textContent = d.limit;
    $('h-gear').textContent = d.starting ? 'СТАРТ' : (d.engine ? d.gear : 'ВЫКЛ');
    const on = (id, c, cls) => $(id).classList.toggle(cls || 'on', !!c);
    on('i-bl', d.blinkL, 'amb'); on('i-br', d.blinkR, 'amb'); on('i-lt', d.lights >= 2, 'on'); on('i-hb', d.handbrake, 'amb'); on('i-wn', d.warn, 'warn'); on('i-rv', d.reverse, 'amb');
    $('i-lt').classList.toggle('amb', d.highBeam);
    $('h-dmg').firstElementChild.style.width = Math.round(d.damage * 100) + '%';
    $('h-clock').innerHTML = `${this.weatherIcon(d.weather)} <b>${esc(d.clock)}</b> <span class="dim">${esc(d.weatherName || '')}</span>`;
    const fps = $('h-fps');
    if (g.settings.showFps) {
      fps.classList.remove('hidden');
      const info = g.renderer.info;
      fps.textContent = `${d.fps.toFixed(0)} к/с · ${info.render.calls} выз. · ${(info.render.triangles / 1000).toFixed(0)}k треуг.`;
    } else fps.classList.add('hidden');
    // кнопки
    const b = this.btns;
    if (b.engine) {
      b.engine.classList.toggle('on', d.engine);
      b.handbrake.classList.toggle('on', d.handbrake);
      b.reverse.classList.toggle('on', d.reverse);
      b.hazards.classList.toggle('on', d.hazards); b.hazards.classList.add('red');
      b.light.classList.toggle('on', d.lights > 0);
      b.wiper.classList.toggle('on', d.wiper > 0);
      b.blinkL.classList.toggle('on', d.blink === -1); b.blinkR.classList.toggle('on', d.blink === 1);
    }
    const cr = $('h-crash');
    const ct = g.crashTest;
    if (ct.running) {
      cr.classList.remove('hidden');
      const kmh = Math.abs(g.sim.speed) * 3.6;
      if (ct.phase === 'run') cr.innerHTML = `Краш-тест: разгон <b>${kmh.toFixed(0)} км/ч</b> → цель ${ct.speed} км/ч`;
      else cr.innerHTML = `Краш-тест: удар на <b>${(ct.vImpact * 3.6).toFixed(0)} км/ч</b>`;
    } else cr.classList.add('hidden');
  }

  weatherIcon(id) {
    return { sunny: '☀', partly: '⛅', overcast: '☁', fog: '🌫', rain: '🌧', storm: '⛈', snow: '❄', afterrain: '🌅' }[id] || '•';
  }

  drawMiniMap() {
    const c = this.mapCanvas;
    if (!c) return;
    const w = this.$('h-mapwrap').clientWidth || 168, h = this.$('h-mapwrap').clientHeight || 132;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = Math.round(w * dpr), H = Math.round(h * dpr);
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
    const src = this.game.nav.renderMapCanvas(W, H, { range: 300 });
    c.getContext('2d').drawImage(src, 0, 0);
  }

  toast(text, sec = 3.2) {
    if (!this.toastEl) return;
    this.toastEl.textContent = text;
    this.toastEl.classList.add('show');
    this.toastT = sec;
  }

  applySettings() {
    const g = this.game, s = g.settings;
    const root = this.root;
    root.classList.toggle('steer-right', s.steerSide === 'right');
    const wantTouch = s.touchControls === 'on' || (s.touchControls === 'auto' && (g.input ? g.input.touch : ('ontouchstart' in window)));
    this.controlsOn = wantTouch && !this.photo && !this.cinematic;
    this.controls.classList.toggle('hidden', !this.controlsOn);
    this.hud.classList.toggle('off', !s.hud);
  }

  setHud(v) { this.hudOn = v; this.game.settings.hud = v; this.hud.classList.toggle('off', !v); }

  toggleHud() { this.setHud(!this.hudOn); }

  quickRecovery() { this.game.recover(); }

  // ----------------------------------------------------------------------------------------- клавиши
  handleKey(code) {
    if (this.textInputOpen) return false;
    switch (code) {
      case 'Escape':
        if (this.photo) this.togglePhoto();
        else if (this.cinematic) this.toggleCinematic();
        else if (this.mapOpen) this.toggleMap();
        else if (this.panel) this.closePanel();
        else if (this.pauseOpen) this.closePause();
        else this.openPause();
        return true;
      case 'Space': if (this.pauseOpen) { this.closePause(); return true; } return false;
      default: return false;
    }
  }

  // ----------------------------------------------------------------------------------------- общие элементы
  makePanel(id, title, cls) {
    let p = this.root.querySelector('#' + id);
    if (p) return p;
    p = el('div', 'panel ui-interactive ' + (cls || '')); p.id = id;
    p.innerHTML = `<div class="head"><h2>${title}</h2><button class="close" data-close>×</button></div><div class="body"></div>`;
    p.addEventListener('pointerdown', (e) => e.stopPropagation());
    p.addEventListener('click', (e) => { e.stopPropagation(); if (e.target.closest('[data-close]')) this.closeModal(p); });
    this.root.appendChild(p);
    return p;
  }
  openModal(p, pause) {
    p.classList.remove('hidden');
    this.modals.add(p);
    if (pause) { this.game.paused = true; this.wasPausedBy = this.wasPausedBy || new Set(); this.wasPausedBy.add(p.id); }
    if (this.game.audio && this.game.audio.uiClick) this.game.audio.uiClick();
  }
  closeModal(p) {
    p.classList.add('hidden');
    this.modals.delete(p);
    if (this.wasPausedBy && this.wasPausedBy.has(p.id)) { this.wasPausedBy.delete(p.id); if (!this.wasPausedBy.size) this.game.paused = false; }
    if (p.id === 'p-map') this.mapOpen = false;
    if (p.id === 'p-pause') this.pauseOpen = false;
  }
  closeAll() { for (const p of [...this.modals]) this.closeModal(p); this.closePanel(); }

  // боковая панель (гараж, рейсы, навигатор)
  openPanel(name, title, side = 'right') {
    if (this.panel === name && this.sidePanel && !this.sidePanel.classList.contains('hidden')) { this.closePanel(); return null; }
    this.panel = name;
    if (!this.sidePanel) {
      const p = this.sidePanel = el('div', 'panel ui-interactive'); p.id = 'side-panel';
      p.innerHTML = `<div class="head"><h2></h2><button class="close" data-close>×</button></div><div class="body"></div>`;
      p.addEventListener('pointerdown', (e) => e.stopPropagation());
      p.addEventListener('click', (e) => { e.stopPropagation(); if (e.target.closest('[data-close]')) this.closePanel(); });
      this.root.appendChild(p);
    }
    const p = this.sidePanel;
    p.querySelector('h2').textContent = title;
    p.classList.toggle('left', side === 'left');
    p.classList.remove('hidden');
    return p.querySelector('.body');
  }
  closePanel() { if (this.sidePanel) this.sidePanel.classList.add('hidden'); this.panel = null; }

  groupTitle(parent, text) { parent.appendChild(el('div', 'group-title', text)); }
  optGrid(parent, items, current, cb, cls) {
    const grid = el('div', cls || 'opts');
    items.forEach((it) => {
      const b = el('button', 'opt' + (it.id === current ? ' on' : ''), (it.html || esc(it.name)) + (it.sub ? `<small>${esc(it.sub)}</small>` : ''));
      b.onclick = () => { this.game.audio.uiClick && this.game.audio.uiClick(); cb(it.id); };
      grid.appendChild(b);
    });
    parent.appendChild(grid);
    return grid;
  }
  toggleRow(parent, label, sub, value, cb) {
    const row = el('div', 'row', `<div><div class="lab">${label}</div>${sub ? `<div class="sub">${sub}</div>` : ''}</div>`);
    const sw = el('div', 'sw' + (value ? ' on' : ''), '<i></i>');
    sw.className = 'sw ui-interactive' + (value ? ' on' : '');
    sw.onclick = () => { const v = !sw.classList.contains('on'); sw.classList.toggle('on', v); cb(v); };
    row.appendChild(sw); parent.appendChild(row);
    return sw;
  }
  segRow(parent, label, sub, options, value, cb) {
    const row = el('div', 'row', `<div><div class="lab">${label}</div>${sub ? `<div class="sub">${sub}</div>` : ''}</div>`);
    const seg = el('div', 'seg ui-interactive');
    options.forEach((o) => {
      const b = el('button', o.id === value ? 'on' : '', esc(o.name));
      b.onclick = () => { seg.querySelectorAll('button').forEach((x) => x.classList.remove('on')); b.classList.add('on'); cb(o.id); };
      seg.appendChild(b);
    });
    row.appendChild(seg); parent.appendChild(row);
    return seg;
  }
  sliderRow(parent, label, min, max, step, value, fmt, cb) {
    const row = el('div', 'row', `<div><div class="lab">${label}</div></div>`);
    const val = el('div', 'val');
    const inp = el('input'); inp.type = 'range'; inp.min = min; inp.max = max; inp.step = step; inp.value = value;
    inp.oninput = () => { cb(parseFloat(inp.value)); out.textContent = fmt(parseFloat(inp.value)); };
    const out = el('span', 'dim', fmt(value));
    val.appendChild(inp); val.appendChild(out); row.appendChild(val); parent.appendChild(row);
    return inp;
  }
}

EH.UI = UI;
