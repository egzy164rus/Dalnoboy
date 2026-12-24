// Часть интерфейса: пауза, настройки, карта, гараж, рейсы, навигатор, съёмка, фоторежим, отчёт краш-теста.
(function () {
  const EH = window.EH;
  const UI = EH.UI;
  const P = UI.prototype;
  const { TRUCKS, PAINTS, DISCS, TRAILERS, WEATHER_PRESETS, TIMES_OF_DAY, QUALITY_PRESETS, DEFAULT_CUSTOM, REG, REGION_NAMES } = EH;
  const CAMERA_MODES = EH.CAMERA_MODES, ACCESSORY_SETS = EH.ACCESSORY_SETS, TRAILER_PAINTS = EH.TRAILER_PAINTS, INTERIOR_COLORS = EH.INTERIOR_COLORS;
  const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const COL = (c) => '#' + c.toString(16).padStart(6, '0');

  // ----------------------------------------------------------------------------------------- пауза
  P.openPause = function () {
    const g = this.game;
    const p = this.makePanel('p-pause', 'Меню');
    const b = p.querySelector('.body');
    b.innerHTML = '';
    const mk = (label, cls, fn) => { const x = el('button', 'btn ' + (cls || ''), label); x.onclick = fn; b.appendChild(x); return x; };
    mk('Продолжить', 'primary', () => this.closePause());
    mk('Съёмка и демо', '', () => { this.closePause(); this.openDemo(); });
    mk('Гараж', '', () => { this.closePause(); this.openGarage(); });
    mk('Рейсы и навигатор', '', () => { this.closePause(); this.openJobs(); });
    mk('Карта мира', '', () => { this.closePause(); this.toggleMap(); });
    mk('Настройки', '', () => this.openSettings());
    mk('Управление', '', () => this.openHelp());
    const st = g.hudData();
    b.appendChild(el('div', 'note', `${esc(st.truckName)} · ${esc(st.trailerName || '')}<br>Пробег: ${st.odo.toFixed(1)} км · Рейсов: ${st.delivered} · Заработано: ${st.earned} €<br>Регион: ${esc(st.region)} · Погода: ${esc(st.weatherName)}`));
    this.pauseOpen = true;
    this.openModal(p, true);
  };
  P.closePause = function () { const p = this.root.querySelector('#p-pause'); if (p) this.closeModal(p); };

  // ----------------------------------------------------------------------------------------- справка по управлению
  P.openHelp = function () {
    const p = this.makePanel('p-help', 'Управление', '');
    p.id = 'p-help';
    p.style.cssText = 'left:50%;top:50%;transform:translate(-50%,-50%);width:min(560px,94vw);max-height:92vh';
    const b = p.querySelector('.body');
    b.innerHTML = `
      <div class="note"><b>Телефон:</b> сенсорный руль слева (или справа — в настройках), педали «ГАЗ» и «ТОРМОЗ», кнопки света, дворников, поворотников, ручника, двигателя. Перетаскивайте по экрану, чтобы оглядеться; щипок — приблизить. Двойное касание в кабине — взгляд прямо за руль.</div>
      <div class="note"><b>Клавиатура:</b></div>
      <div class="keys">
        <kbd>W / ↑</kbd><span>газ</span><kbd>S / ↓</kbd><span>тормоз</span><kbd>A D / ← →</kbd><span>руль</span><kbd>Пробел</kbd><span>тормоз</span>
        <kbd>E</kbd><span>двигатель</span><kbd>X</kbd><span>стояночный (воздушный) тормоз</span><kbd>T</kbd><span>передний ход / задний</span><kbd>H</kbd><span>гудок</span>
        <kbd>L</kbd><span>свет (выкл → габариты → ближний → дальний)</span><kbd>[ ]</kbd><span>поворотники</span><kbd>B</kbd><span>аварийная сигнализация</span><kbd>V</kbd><span>дворники</span>
        <kbd>F</kbd><span>следующая камера (1–8 — выбор)</span><kbd>мышь</kbd><span>обзор, колесо — зум</span><kbd>P</kbd><span>фоторежим</span><kbd>C</kbd><span>режим кино</span><kbd>I</kbd><span>скрыть интерфейс</span>
        <kbd>M</kbd><span>карта</span><kbd>J</kbd><span>рейсы</span><kbd>N</kbd><span>навигатор</span><kbd>G</kbd><span>гараж</span><kbd>U</kbd><span>меню съёмки</span><kbd>O</kbd><span>настройки</span>
        <kbd>R</kbd><span>вернуть грузовик на дорогу</span><kbd>K</kbd><span>автопилот</span><kbd>Y</kbd><span>краш-тест</span><kbd>Esc</kbd><span>меню</span>
        <kbd>W A S D, Q E, R F</kbd><span>свободная камера: движение вбок/вперёд, поворот, вверх/вниз (Shift — быстрее)</span>
        <kbd>Shift</kbd><span>моторный тормоз (замедлитель)</span>
      </div>
      <div class="note"><b>Геймпад:</b> левый стик — руль, RT/LT — газ/тормоз, A — гудок, X — задний ход, Y — камера, Start — ручник.</div>
      <div class="note">Помощь в управлении и обратный порядок педалей настраиваются в «Настройках».</div>`;
    this.openModal(p, true);
  };

  // ----------------------------------------------------------------------------------------- настройки
  P.openSettings = function () {
    const g = this.game, s = g.settings;
    const p = this.makePanel('p-settings', 'Настройки');
    const b = p.querySelector('.body');
    b.innerHTML = '';
    const save = () => { g.saveSettings(); g.applySettings(); };
    this.groupTitle(b, 'Графика');
    this.segRow(b, 'Качество', 'Детализация, тени, зеркала, растительность. Снижает нагрузку, не меняя замысел сцены.',
      Object.keys(QUALITY_PRESETS).map((k) => ({ id: k, name: QUALITY_PRESETS[k].label })), g.qualityName, (v) => { g.setQuality(v); this.toast('Качество: ' + QUALITY_PRESETS[v].label); });
    this.segRow(b, 'Зеркала заднего вида', 'Реальная дорога в зеркалах (отдельный рендер)', [{ id: 'auto', name: 'Авто' }, { id: 'high', name: 'Чёткие' }, { id: 'off', name: 'Выкл' }], s.mirrorQuality, (v) => { s.mirrorQuality = v; save(); });
    this.sliderRow(b, 'Угол обзора в кабине', 0.8, 1.3, 0.05, s.fov, (v) => Math.round(v * 100) + ' %', (v) => { s.fov = v; save(); });
    this.sliderRow(b, 'Загрязнение стекла', 0, 1, 0.05, s.glassDirt, (v) => Math.round(v * 100) + ' %', (v) => { s.glassDirt = v; save(); });
    this.toggleRow(b, 'Покачивание и инерция камеры', 'Повороты головы на кочках, клевки и крен кабины. Выключите для съёмки.', s.headFx, (v) => { s.headFx = v; save(); });
    this.toggleRow(b, 'Автоматический свет фар', 'Фары включаются в темноте и в тоннелях', s.autoLights, (v) => { s.autoLights = v; save(); });
    this.toggleRow(b, 'Счётчик кадров (FPS)', '', s.showFps, (v) => { s.showFps = v; save(); });
    this.groupTitle(b, 'Управление');
    this.segRow(b, 'Экранные кнопки', '', [{ id: 'auto', name: 'Авто' }, { id: 'on', name: 'Вкл' }, { id: 'off', name: 'Выкл' }], s.touchControls, (v) => { s.touchControls = v; save(); });
    this.segRow(b, 'Сторона сенсорного руля', '', [{ id: 'left', name: 'Слева' }, { id: 'right', name: 'Справа' }], s.steerSide, (v) => { s.steerSide = v; save(); });
    this.toggleRow(b, 'Помощь в управлении', 'Руль становится чувствительнее на скорости — удобнее на телефоне', s.driveAssist, (v) => { s.driveAssist = v; save(); });
    this.toggleRow(b, 'Задняя передача удержанием тормоза', 'Нет: только кнопкой R/T', s.reverseHold, (v) => { s.reverseHold = v; save(); });
    this.groupTitle(b, 'Звук и мир');
    this.sliderRow(b, 'Громкость', 0, 1, 0.05, s.volume, (v) => Math.round(v * 100) + ' %', (v) => { s.volume = v; save(); });
    this.toggleRow(b, 'Без звука', '', s.muted, (v) => { s.muted = v; save(); });
    this.sliderRow(b, 'Плотность трафика', 0, 1, 0.1, s.trafficDensity, (v) => Math.round(v * 100) + ' %', (v) => { s.trafficDensity = v; g.setTraffic(v); save(); });
    this.sliderRow(b, 'Течение времени', 0, 4, 1, s.timeFlow, (v) => (v ? '×' + v : 'стоит'), (v) => { s.timeFlow = v; g.weather.timeScale = v; save(); });
    this.toggleRow(b, 'Авария на трассе', 'Дорожная сцена с полицией и перекрытой полосой на автобане A7', g.accidentEnabled, (v) => g.setAccident(v));
    this.toggleRow(b, 'Подсказки', '', s.hints, (v) => { s.hints = v; save(); });
    b.appendChild(el('div', 'note', 'Профиль: <b>eurohaul-profile</b> (сохраняется на этом устройстве). Версия ' + EH.VERSION + '.'));
    const rb = el('button', 'btn small', 'Сбросить прогресс');
    rb.onclick = () => { try { localStorage.removeItem('eurohaul-profile:profile'); localStorage.removeItem('eurohaul-profile:settings'); localStorage.removeItem('eurohaul-profile:accident'); } catch (e) { /* */ } location.reload(); };
    b.appendChild(rb);
    this.openModal(p, true);
  };

  // ----------------------------------------------------------------------------------------- карта
  P.toggleMap = function () {
    const g = this.game;
    const p = this.makePanel('p-map', 'Карта мира «ЕвроРейс»');
    if (this.mapOpen) { this.closeModal(p); return; }
    const b = p.querySelector('.body');
    if (!b.dataset.built) {
      b.dataset.built = '1';
      b.innerHTML = '<canvas id="map-canvas"></canvas><div class="map-side" id="map-side"></div>';
      const c = b.querySelector('#map-canvas');
      c.addEventListener('pointerdown', (e) => {
        const r = c.getBoundingClientRect();
        const x = (e.clientX - r.left) * c.width / r.width, y = (e.clientY - r.top) * c.height / r.height;
        const dest = g.nav.pickDestination(x, y);
        if (dest) { g.nav.setDestination(dest); this.toast('Цель: ' + dest.name); this.drawFullMap(); this.buildMapSide(); }
      });
      this.buildMapSide();
    }
    this.mapOpen = true;
    this.openModal(p, true);
    requestAnimationFrame(() => this.drawFullMap());
  };
  P.buildMapSide = function () {
    const g = this.game, side = this.root.querySelector('#map-side');
    if (!side) return;
    side.innerHTML = '';
    this.groupTitle(side, 'Поехать в регион');
    g.map.locations.filter((l) => l.id !== 'crash' && l.id !== 'tunnel' && l.id !== 'accident').forEach((l) => {
      const x = el('button', 'opt', esc(l.name));
      x.onclick = () => { g.goToLocation(l.id); this.toast('Место: ' + l.name); this.drawFullMap(); };
      side.appendChild(x);
    });
    this.groupTitle(side, 'Проложить маршрут');
    g.nav.locationMarkers().forEach((m) => {
      const n = g.map.routes.map((r) => ({ r, n: r.nearest(m.x, m.z) })).sort((a, b) => a.n.dist - b.n.dist)[0];
      const x = el('button', 'opt', 'Флажок: ' + esc(m.name));
      x.onclick = () => { g.nav.setDestination({ routeId: n.r.id, s: n.n.s, dir: 1, name: m.name }); this.toast('Маршрут построен: ' + m.name); this.drawFullMap(); };
      side.appendChild(x);
    });
    const clear = el('button', 'opt', 'Убрать маршрут');
    clear.onclick = () => { g.nav.dest = null; g.nav.routeInfo = null; g.nav.next = null; this.drawFullMap(); };
    side.appendChild(clear);
    side.appendChild(el('div', 'note', `Дорог: ${g.map.drivableKm().toFixed(1)} км. Коснитесь дороги на карте, чтобы поставить цель.`));
  };
  P.drawFullMap = function () {
    const c = this.root.querySelector('#map-canvas');
    if (!c || !this.mapOpen) return;
    const r = c.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = Math.round(r.width * dpr), H = Math.round(r.height * dpr);
    if (W < 10) return;
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
    this.game.nav.renderFullMap(c);
  };

  // ----------------------------------------------------------------------------------------- гараж
  P.openGarage = function () {
    const g = this.game, inp = g.input, sim = g.sim;
    if (!g.truck) return;
    const body = this.openPanel('garage', 'Гараж', 'right');
    if (!body) return;
    this.groupTitle(body, 'Тягач');
    const def = g.truckDef;
    const custom = g.custom;
    const trucks = el('div', 'big-choice');
    TRUCKS.forEach((t) => {
      const b = el('button', 'opt' + (t.id === def.id ? ' on' : ''), `<b>${esc(t.name)}</b><small>${esc(t.axle)} · ${t.power} л.с. · ${t.year}</small>`);
      b.onclick = () => { if (t.id !== def.id) { g.setTruck(t.id, {}); this.toast(t.name + ' — готов к движению'); this.openGarageRefresh(); } };
      trucks.appendChild(b);
    });
    body.appendChild(trucks);
    body.appendChild(el('div', 'note', esc(def.desc)));
    this.groupTitle(body, 'Полуприцеп');
    this.optGrid(body, TRAILERS.map((t) => ({ id: t.id, name: t.name, sub: t.desc })), g.trailerId, (id) => { g.setTrailer(id); this.toast('Прицеп: ' + TRAILERS.find((t) => t.id === id).name); this.openGarageRefresh(); });
    this.groupTitle(body, 'Цвет тягача');
    const sw = el('div', 'swatches');
    const cur = custom.color != null ? custom.color : def.paint;
    PAINTS.forEach((c) => {
      const b = el('button', 'swatch' + (c.color === cur ? ' on' : ''));
      b.style.background = COL(c.color); b.title = c.name;
      b.onclick = () => { g.setTruck(def.id, { color: c.color }); this.openGarageRefresh(); };
      sw.appendChild(b);
    });
    const own = el('input'); own.type = 'color'; own.value = COL(cur); own.style.cssText = 'width:44px;height:40px;border:0;background:none;pointer-events:auto';
    own.onchange = () => { g.setTruck(def.id, { color: parseInt(own.value.slice(1), 16) }); };
    sw.appendChild(own);
    body.appendChild(sw);
    this.groupTitle(body, 'Цвет прицепа');
    const sw2 = el('div', 'swatches');
    TRAILER_PAINTS.forEach((c) => {
      const b = el('button', 'swatch' + (custom.trailerColor === c.color ? ' on' : ''));
      b.style.background = COL(c.color); b.title = c.name;
      b.onclick = () => { g.setTruck(def.id, { trailerColor: c.color }); this.openGarageRefresh(); };
      sw2.appendChild(b);
    });
    body.appendChild(sw2);
    this.groupTitle(body, 'Диски колёс');
    this.optGrid(body, DISCS.map((d) => ({ id: d.id, name: d.name })), custom.disc, (id) => { g.setTruck(def.id, { disc: id }); this.openGarageRefresh(); });
    this.groupTitle(body, 'Дополнительное оборудование');
    this.toggleRow(body, 'Дополнительные фары', 'Люстра на крыше и в бампере', custom.extraLights, (v) => { g.setTruck(def.id, { extraLights: v }); });
    this.toggleRow(body, 'Кенгурин (силовой бампер)', '', custom.bullbar, (v) => { g.setTruck(def.id, { bullbar: v }); });
    this.toggleRow(body, 'Проблесковые маячки', '', custom.beacons, (v) => { g.setTruck(def.id, { beacons: v }); });
    this.groupTitle(body, 'Аксессуары в кабине');
    this.optGrid(body, ACCESSORY_SETS.map((a) => ({ id: a.id, name: a.name })), custom.accessoriesSet || 'full', (id) => { g.setTruck(def.id, { accessoriesSet: id }); this.openGarageRefresh(); });
    this.groupTitle(body, 'Цвет отделки салона');
    const sw3 = el('div', 'swatches');
    INTERIOR_COLORS.forEach((c) => {
      const b = el('button', 'swatch' + (custom.interiorColor === c.color ? ' on' : ''));
      b.style.background = COL(c.color); b.title = c.name;
      b.onclick = () => { g.setTruck(def.id, { interiorColor: c.color }); this.openGarageRefresh(); };
      sw3.appendChild(b);
    });
    body.appendChild(sw3);
    this.groupTitle(body, 'Действия');
    const acts = el('div', 'opts');
    const b1 = el('button', 'opt', 'Отремонтировать'); b1.onclick = () => { sim.dmg.front = sim.dmg.cab = sim.dmg.glass = sim.dmg.trailer = sim.dmg.cargo = sim.dmg.total = 0; sim.dmg.wheel.fill(0); sim.dmg.air = 0; sim.engineDamaged = false; g.truck.crashed = false; this.toast('Грузовик отремонтирован'); };
    const b2 = el('button', 'opt', 'На старт'); b2.onclick = () => { g.placeAtStart(); this.toast('Грузовик на грузовом дворе «Рейнтор»'); };
    const b3 = el('button', 'opt', 'Посмотреть снаружи'); b3.onclick = () => { g.cameras.setMode('external'); this.closePanel(); };
    acts.append(b1, b2, b3); body.appendChild(acts);
    body.appendChild(el('div', 'note', 'Сцепка задаётся здесь: выбранный тягач и прицеп сразу готовы к движению. Ручная сцепка и расцепка в игре не предусмотрены.'));
  };
  P.openGarageRefresh = function () { if (this.panel === 'garage') { this.closePanel(); this.openGarage(); } };

  // ----------------------------------------------------------------------------------------- рейсы
  P.openJobs = function () {
    const g = this.game, nav = g.nav;
    const body = this.openPanel('jobs', 'Рейсы и навигатор', 'left');
    if (!body) return;
    body.appendChild(el('div', 'note', `Выполнено рейсов: <b>${nav.delivered}</b> · Заработано: <b>${nav.earned} €</b>. Груз принимается на точке погрузки (остановитесь у отметки), прицеп меняется на нужный тип, выгрузка — на точке назначения.`));
    if (nav.currentJob) {
      const j = nav.currentJob;
      const box = el('div', 'job', `<b>Текущий рейс: ${esc(j.cargo)}</b><div class="meta">${j.state === 'pickup' ? 'Едьте на погрузку: ' + esc(j.fromLoc.name) : 'Везите груз: ' + esc(j.toLoc.name)} · оплата <span class="pay">${j.pay} €</span></div>`);
      const cancel = el('button', 'btn small', 'Отменить рейс');
      cancel.onclick = () => { nav.currentJob = null; nav.dest = null; nav.routeInfo = null; nav.next = null; this.toast('Рейс отменён'); this.openJobsRefresh(); };
      box.appendChild(cancel);
      body.appendChild(box);
    }
    this.groupTitle(body, 'Доступные заказы');
    nav.jobs.forEach((j, i) => {
      const from = g.map.locations.find((l) => l.id === j.from), to = g.map.locations.find((l) => l.id === j.to);
      const box = el('div', 'job', `<b>${esc(j.cargo)}</b><div class="meta">${esc(from.name)} → ${esc(to.name)}<br>Прицеп: ${esc((TRAILERS.find((t) => t.id === j.trailer) || {}).name || '')} · оплата <span class="pay">${j.pay} €</span></div>`);
      const b = el('button', 'btn small primary', 'Взять рейс');
      b.onclick = () => { nav.jobStart(j); g.audio.uiOk && g.audio.uiOk(); this.toast('Рейс принят. Точка погрузки — на навигаторе.'); this.openJobsRefresh(); };
      box.appendChild(b);
      body.appendChild(box);
    });
    this.groupTitle(body, 'Свободная езда');
    body.appendChild(el('div', 'note', 'Можно отказаться от заказов и просто кататься по миру. Заправка, платные дороги и штрафы в игре не имитируются.'));
  };
  P.openJobsRefresh = function () { if (this.panel === 'jobs') { this.closePanel(); this.openJobs(); } };

  // ----------------------------------------------------------------------------------------- навигатор
  P.openNavigator = function () {
    const g = this.game, nav = g.nav;
    const body = this.openPanel('navigator', 'Навигатор', 'left');
    if (!body) return;
    this.groupTitle(body, 'Цель маршрута');
    this.optGrid(body, nav.locationMarkers().map((m) => ({ id: m.name, name: m.name })), nav.dest ? nav.dest.name.replace(/^(Погрузка|Выгрузка): /, '') : null, (id) => {
      const m = nav.locationMarkers().find((q) => q.name === id);
      const n = g.map.routes.map((r) => ({ r, n: r.nearest(m.x, m.z) })).sort((a, b) => a.n.dist - b.n.dist)[0];
      nav.setDestination({ routeId: n.r.id, s: n.n.s, dir: 1, name: m.name });
      this.toast('Маршрут: ' + m.name);
      this.closePanel();
    });
    const clr = el('button', 'opt', 'Убрать маршрут'); clr.style.marginTop = '6px';
    clr.onclick = () => { nav.dest = null; nav.routeInfo = null; nav.next = null; this.toast('Маршрут убран'); };
    body.appendChild(clr);
    this.groupTitle(body, 'Поехать сразу');
    this.optGrid(body, g.map.locations.filter((l) => l.id !== 'crash').map((l) => ({ id: l.id, name: l.name })), null, (id) => { g.goToLocation(id); this.closePanel(); });
    body.appendChild(el('div', 'note', 'Маршрут строится по дорожной сети: через магистраль A7 и съезды. Подсказки появляются слева вверху и на экране навигатора в кабине.'));
  };

  // ----------------------------------------------------------------------------------------- съёмка (демо-меню)
  P.openDemo = function () {
    const g = this.game;
    let p = this.root.querySelector('#p-demo');
    if (!p) {
      p = el('div', 'panel ui-interactive'); p.id = 'p-demo';
      p.innerHTML = `<div class="head"><h2>Съёмка и демо</h2><button class="close" data-close>×</button></div><div class="body"></div>`;
      p.addEventListener('pointerdown', (e) => e.stopPropagation());
      p.addEventListener('click', (e) => { e.stopPropagation(); if (e.target.closest('[data-close]')) this.closeModal(p); });
      this.root.appendChild(p);
      this.buildDemo(p.querySelector('.body'));
    }
    if (!p.classList.contains('hidden')) { this.closeModal(p); return; }
    this.refreshDemo();
    this.openModal(p, false);
  };
  P.buildDemo = function (b) {
    const g = this.game;
    b.innerHTML = '';
    const sec = (id, title) => { const d = el('div'); d.id = 'demo-' + id; b.appendChild(el('div', 'group-title', title)); b.appendChild(d); return d; };
    sec('loc', 'Место');
    sec('weather', 'Погода (8 состояний)');
    sec('time', 'Время суток');
    sec('truck', 'Тягач и прицеп');
    sec('traffic', 'Плотность трафика');
    sec('camera', 'Камера');
    sec('fx', 'Эффекты и съёмка');
    const acts = sec('act', 'Действия');
    const mk = (label, cls, fn) => { const x = el('button', 'btn ' + (cls || ''), label); x.onclick = fn; acts.appendChild(x); return x; };
    const wrap = el('div', 'opts'); acts.appendChild(wrap);
    const mk2 = (label, cls, fn) => { const x = el('button', 'opt', label); x.onclick = fn; wrap.appendChild(x); return x; };
    mk2('Запустить краш-тест', () => { this.closeModal(this.root.querySelector('#p-demo')); this.startCrashDialog(); });
    mk2('Проехать мимо (автопилот)', () => { g.autopilot.toggle(); this.toast(g.autopilot.enabled ? 'Автопилот включён — переключайте камеры' : 'Автопилот выключен'); this.refreshDemo(); });
    mk2('Режим кино', () => { this.closeModal(this.root.querySelector('#p-demo')); this.toggleCinematic(); });
    mk2('Фоторежим', () => { this.closeModal(this.root.querySelector('#p-demo')); this.togglePhoto(); });
    mk2('Скрыть интерфейс', () => { this.closeModal(this.root.querySelector('#p-demo')); this.setHud(false); });
    b.appendChild(el('div', 'note', 'Погода и время суток меняются плавно. Камера «Кабина» всегда занимает штатное место — за рулём по оси кресла. Свободная камера: W A S D, Q/E — поворот, R/F — вверх/вниз, Shift — быстрее (на телефоне — экранные стрелки).'));
  };
  P.refreshDemo = function () {
    const g = this.game, q = (id) => this.root.querySelector('#demo-' + id);
    if (!q('loc')) return;
    const fill = (id, items, cur, cb) => { const d = q(id); d.innerHTML = ''; this.optGrid(d, items, cur, cb); };
    fill('loc', g.map.locations.map((l) => ({ id: l.id, name: l.name })), this.lastLoc || null, (id) => {
      this.lastLoc = id;
      g.goToLocation(id);
      const defW = { autobahn: 'partly', alps: 'snow', fjord: 'rain', village: 'afterrain', port: 'rain', tunnel: 'sunny', accident: 'overcast', crash: 'sunny' }[id];
      if (defW) { g.setWeather(defW, true); }
      if (id === 'accident') g.accidentActive = true;
      this.refreshDemo();
    });
    fill('weather', WEATHER_PRESETS.map((w) => ({ id: w.id, name: w.name })), g.weather.presetId, (id) => { g.setWeather(id, false); this.refreshDemo(); });
    const hrs = g.weather.hourTarget;
    let curT = null; for (const t of TIMES_OF_DAY) if (Math.abs(t.hour - hrs) < 0.2) curT = t.id;
    fill('time', TIMES_OF_DAY.map((t) => ({ id: t.id, name: t.name, sub: String(Math.floor(t.hour)).padStart(2, '0') + ':' + String(Math.floor((t.hour % 1) * 60)).padStart(2, '0') })), curT, (id) => { g.setTime(id, false); this.refreshDemo(); });
    const td = q('truck'); td.innerHTML = '';
    this.optGrid(td, TRUCKS.map((t) => ({ id: t.id, name: t.name, sub: t.axle + ' · ' + t.power + ' л.с.' })), g.truckDef.id, (id) => { g.setTruck(id, {}); this.refreshDemo(); });
    td.appendChild(el('div', 'note', 'Полуприцеп'));
    this.optGrid(td, TRAILERS.map((t) => ({ id: t.id, name: t.name })), g.trailerId, (id) => { g.setTrailer(id); this.refreshDemo(); });
    fill('traffic', [{ id: '0', name: 'Нет' }, { id: '0.3', name: 'Редкий' }, { id: '0.6', name: 'Обычный' }, { id: '1', name: 'Плотный' }], String(g.traffic.density), (id) => { g.setTraffic(parseFloat(id)); g.settings.trafficDensity = parseFloat(id); g.saveSettings(); this.refreshDemo(); });
    fill('camera', CAMERA_MODES.map((c) => ({ id: c.id, name: c.name })), g.cameras.mode, (id) => { g.cameras.setMode(id); if (id === 'cabin' && g.truck) g.truck.cabin.lookCenter(); this.refreshDemo(); });
    const fx = q('fx'); fx.innerHTML = '';
    this.toggleRow(fx, 'Замедление (slow motion)', '', g.slowmo < 1, (v) => { g.setSlowmo(v ? 0.35 : 1); });
    this.toggleRow(fx, 'Убрать интерфейс', '', !this.hudOn, (v) => this.setHud(!v));
    this.toggleRow(fx, 'Автопилот', 'Грузовик сам едет по полосе — можно снимать с любых камер', g.autopilot.enabled, (v) => g.autopilot.set(v));
    this.toggleRow(fx, 'Авария на трассе', 'Полиция, мигалки, закрытая полоса на A7', g.accidentActive, (v) => { g.accidentActive = v; });
    this.toggleRow(fx, 'Покачивание камеры', 'Выключите для «чистой» съёмки из кабины', g.settings.headFx, (v) => { g.settings.headFx = v; g.saveSettings(); });
    this.toggleRow(fx, 'Очистить стёкла и грязь', '', g.settings.glassDirt === 0, (v) => { g.settings.glassDirt = v ? 0 : 0.35; g.saveSettings(); });
  };
  P.startCrashDialog = function () {
    const g = this.game;
    g.crashTest.speed = 85;
    g.cameras.setMode('cabin');
    g.crashTest.start({ speed: 85 });
    this.setCaption('Краш-тест: гружёный тягач разгоняется и врезается в бетонный блок на 85 км/ч', 6);
  };
  P.crashReport = function (ct) {
    const g = this.game, sim = g.sim;
    setTimeout(() => {
      const d = sim.dmg;
      const p = this.makePanel('crash-report', 'Результат краш-теста');
      const b = p.querySelector('.body');
      b.innerHTML = '';
      const stat = (k, v) => b.appendChild(el('div', 'stat', `<span>${k}</span><b>${v}</b>`));
      stat('Скорость в момент удара', (ct.vImpact * 3.6).toFixed(0) + ' км/ч');
      stat('Масса автопоезда', (sim.mass() / 1000).toFixed(1) + ' т');
      stat('Потеря скорости', Math.round(ct.vImpact / Math.max(0.01, ct.vImpact) * 100) + ' %');
      stat('Повреждения переда', Math.round(d.front * 100) + ' %');
      stat('Кабина', Math.round(d.cab * 100) + ' %');
      stat('Лобовое стекло', Math.round(d.glass * 100) + ' %');
      stat('Передние колёса', Math.round(Math.max(d.wheel[0], d.wheel[1]) * 100) + ' %');
      stat('Прицеп', Math.round(d.trailer * 100) + ' %');
      stat('Груз', 'смещение, инерция (' + Math.round((sim.tp ? sim.tp.osc : 0) * 100) + ' %)');
      stat('Двигатель', sim.engineDamaged ? 'заглох' : 'работает');
      b.appendChild(el('div', 'note', 'Упрощённая модель удара: пластическая деформация кабины, осколки стекла и бетона, отскок, рывок прицепа. Это игровая модель, а не инженерный расчёт.'));
      const row = el('div', 'opts');
      const a = el('button', 'opt', 'Повторить'); a.onclick = () => { this.closeModal(p); g.crashTest.start({ speed: ct.speed }); };
      const c = el('button', 'opt', 'Осмотреть снаружи'); c.onclick = () => { this.closeModal(p); g.cameras.setMode('external'); };
      const e = el('button', 'opt', 'Закончить'); e.onclick = () => { this.closeModal(p); g.crashTest.stop(); g.recover(); };
      row.append(a, c, e); b.appendChild(row);
      this.openModal(p, false);
    }, 1400);
  };

  // ----------------------------------------------------------------------------------------- фоторежим
  P.togglePhoto = function () {
    const g = this.game;
    this.photo = !this.photo;
    this.hud.classList.toggle('hidden', this.photo);
    this.controls.classList.toggle('hidden', this.photo || !this.controlsOn);
    if (this.photo) {
      this.closePanel();
      const bar = this.photoBar = el('div', 'ui-interactive'); bar.id = 'photo-bar';
      bar.addEventListener('pointerdown', (e) => e.stopPropagation());
      this.root.appendChild(bar);
      this.buildPhotoBar();
      this.photoPause = g.paused;
    } else {
      if (this.photoBar) { this.photoBar.remove(); this.photoBar = null; }
      this.toast('Выход из фоторежима');
    }
    this.toastT = 0; this.toastEl.classList.remove('show');
  };
  P.buildPhotoBar = function () {
    const g = this.game, bar = this.photoBar;
    if (!bar) return;
    bar.innerHTML = '';
    const sel = el('select');
    CAMERA_MODES.forEach((c) => { const o = el('option', '', esc(c.name)); o.value = c.id; if (c.id === g.cameras.mode) o.selected = true; sel.appendChild(o); });
    sel.onchange = () => { g.cameras.setMode(sel.value); this.syncFreePad(); };
    bar.appendChild(sel);
    const mk = (label, on, fn) => { const b = el('button', 'btn small' + (on ? ' on' : ''), label); b.onclick = () => { fn(); this.buildPhotoBar(); }; bar.appendChild(b); };
    mk(g.paused ? '▶ Движение' : '⏸ Пауза', g.paused, () => { g.paused = !g.paused; });
    mk(g.slowmo < 1 ? 'Замедлено' : 'Замедлить', g.slowmo < 1, () => g.setSlowmo(g.slowmo < 1 ? 1 : 0.25));
    mk('− зум', false, () => g.cameras.pinch(0.85));
    mk('+ зум', false, () => g.cameras.pinch(1.18));
    if (g.cameras.mode === 'cabin') { mk('Прямо', false, () => g.truck.cabin.lookCenter()); }
    const modes = el('select');
    modes.innerHTML = '<option value="">Погода…</option>' + WEATHER_PRESETS.map((w) => `<option value="${w.id}" ${w.id === g.weather.presetId ? 'selected' : ''}>${esc(w.name)}</option>`).join('');
    modes.onchange = () => { if (modes.value) g.setWeather(modes.value, true); };
    bar.appendChild(modes);
    const times = el('select');
    times.innerHTML = '<option value="">Время…</option>' + TIMES_OF_DAY.map((t) => `<option value="${t.id}">${esc(t.name)}</option>`).join('') + '<option value="16.4">День, 16:24</option>';
    times.onchange = () => { if (times.value) g.setTime(times.value, true); };
    bar.appendChild(times);
    mk('Снять кадр', true, () => this.capture());
    mk('Выйти', false, () => this.togglePhoto());
    bar.appendChild(el('span', 'note', ' · свободный ракурс: перетаскивание'));
    this.syncFreePad();
  };
  P.syncFreePad = function () {
    const g = this.game;
    if (this.photoPad) { this.photoPad.remove(); this.photoPad = null; }
    if (g.cameras.mode !== 'free' || (!this.photo && !this.cinematic)) return;
    const pad = this.photoPad = el('div', 'ui-interactive'); pad.id = 'free-pad';
    pad.addEventListener('pointerdown', (e) => e.stopPropagation());
    const tm = this.touchMove;
    const add = (label, x, y, up, col, row) => {
      const b = el('button', 'tbtn', label); b.style.gridColumn = col; b.style.gridRow = row;
      b.addEventListener('pointerdown', (e) => { e.preventDefault(); b.setPointerCapture(e.pointerId); tm.x = x; tm.y = y; tm.up = up; b.classList.add('on'); });
      const off = () => { tm.x = 0; tm.y = 0; tm.up = 0; b.classList.remove('on'); };
      b.addEventListener('pointerup', off); b.addEventListener('pointercancel', off);
      pad.appendChild(b);
    };
    add('▲', 0, -1, 0, 2, 1); add('◀', -1, 0, 0, 1, 2); add('▼', 0, 1, 0, 2, 2); add('▶', 1, 0, 0, 3, 2);
    const up = el('div'); up.style.cssText = 'position:absolute;left:154px;bottom:0;display:flex;flex-direction:column;gap:4px';
    const bu = el('button', 'tbtn', '▲↑'), bd = el('button', 'tbtn', '▼↓');
    bu.addEventListener('pointerdown', (e) => { e.preventDefault(); bu.setPointerCapture(e.pointerId); tm.up = 1; }); bd.addEventListener('pointerdown', (e) => { e.preventDefault(); bd.setPointerCapture(e.pointerId); tm.up = -1; });
    const off2 = () => { tm.up = 0; };
    bu.addEventListener('pointerup', off2); bu.addEventListener('pointercancel', off2); bd.addEventListener('pointerup', off2); bd.addEventListener('pointercancel', off2);
    up.append(bu, bd); pad.appendChild(up);
    this.root.appendChild(pad);
  };
  P.capture = function () {
    const g = this.game;
    try {
      const c = g.renderer.domElement;
      const url = c.toDataURL('image/jpeg', 0.93);
      const a = el('a'); a.href = url; a.download = 'eurohaul-' + Date.now() + '.jpg';
      document.body.appendChild(a); a.click(); a.remove();
    } catch (e) { this.toast('Снимок не сохранён: ' + e.message); }
  };

  // ----------------------------------------------------------------------------------------- режим кино
  P.toggleCinematic = function () {
    const g = this.game;
    this.cinematic = !this.cinematic;
    if (this.cineBar) { this.cineBar.remove(); this.cineBar = null; }
    if (this.cinematic) {
      this.hud.classList.add('hidden'); this.controls.classList.add('hidden');
      const bar = this.cineBar = el('div', 'ui-interactive'); bar.id = 'cine-bar';
      bar.addEventListener('pointerdown', (e) => e.stopPropagation());
      this.root.appendChild(bar);
      this.buildCineBar();
    } else {
      this.applySettings();
      if (this.photoPad) { this.photoPad.remove(); this.photoPad = null; }
      this.setSlowmoOff && this.setSlowmoOff();
    }
  };
  P.setSlowmoOff = function () { this.game.setSlowmo(1); };
  P.buildCineBar = function () {
    const g = this.game, bar = this.cineBar;
    if (!bar) return;
    bar.innerHTML = '';
    const sel = el('select');
    CAMERA_MODES.forEach((c) => { const o = el('option', '', esc(c.name)); o.value = c.id; if (c.id === g.cameras.mode) o.selected = true; sel.appendChild(o); });
    sel.onchange = () => { g.cameras.setMode(sel.value); this.syncFreePad(); };
    bar.appendChild(sel);
    const mk = (label, on, fn) => { const b = el('button', 'btn small' + (on ? ' on' : ''), label); b.onclick = () => { fn(); this.buildCineBar(); }; bar.appendChild(b); };
    mk(g.autopilot.enabled ? '■ Автопилот' : '▶ Автопилот', g.autopilot.enabled, () => g.autopilot.toggle());
    mk(g.paused ? '▶' : '⏸', g.paused, () => { g.paused = !g.paused; });
    mk(g.slowmo < 1 ? '×0.35' : '×1', g.slowmo < 1, () => g.setSlowmo(g.slowmo < 1 ? 1 : 0.35));
    mk(g.settings.headFx ? 'Качка вкл' : 'Качка выкл', g.settings.headFx, () => { g.settings.headFx = !g.settings.headFx; g.saveSettings(); });
    mk('Скрыть панель', false, () => { bar.classList.add('hidden'); const s = el('button', 'btn small ui-interactive', 'Панель'); s.id = 'cine-show'; s.style.cssText = 'position:absolute;right:8px;bottom:8px'; s.onclick = () => { bar.classList.remove('hidden'); s.remove(); }; this.root.appendChild(s); });
    mk('Съёмка', false, () => this.openDemo());
    mk('Выйти', false, () => this.toggleCinematic());
    this.syncFreePad();
  };
  P.updateCine = function () { const g = this.game; if (this.cineBar) { const sel = this.cineBar.querySelector('select'); if (sel && sel.value !== g.cameras.mode) sel.value = g.cameras.mode; } };
  P.setCaption = function (text, sec) {
    const c = this.$('h-caption');
    c.textContent = text || '';
    c.classList.toggle('hidden', !text);
    this.captionT = sec || 4;
    if (text) this.hud.classList.remove('hidden');
  };

  // ----------------------------------------------------------------------------------------- кадр (дополнение)
  const origFrame = P.frame;
  P.frame = function (rdt) {
    origFrame.call(this, rdt);
    if (this.captionT > 0) { this.captionT -= rdt; if (this.captionT <= 0) this.$('h-caption').classList.add('hidden'); }
  };
})();
