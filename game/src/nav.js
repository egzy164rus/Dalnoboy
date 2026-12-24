// Навигация: маршрут по дорожной сети, подсказки манёвров, мини-карта и экран карты, простые рейсы.
import { clamp, lerp, wrapAngle, formatDist, mulberry32 } from './util.js';
import { REGION_NAMES, REG } from './worldmap.js';

export class Navigation {
  constructor(game) {
    this.game = game;
    this.dest = null;        // {routeId, s, dir, name}
    this.routeInfo = null;   // список участков: {route, s0, dir, len}
    this.remaining = 0;
    this.next = null;        // {text, arrow:'left'|'right'|'straight', dist}
    this.offRoute = false;
    this.jobs = [];
    this.currentJob = null;
    this.compassMode = false;
    this.mapCanvas = document.createElement('canvas');
    this.mapScale = 0.06; // пикс/м
  }

  init() {
    const map = this.game.map;
    this.buildJobs();
    this.renderBaseMap();
  }

  // ------------------------------------------------------------------ рейсы (простые заказы)
  buildJobs() {
    const map = this.game.map;
    const mk = (from, to, cargo, trailer, dist) => ({ from, to, cargo, trailer, dist, id: cargo });
    const loc = (id) => map.locations.find((l) => l.id === id);
    this.locations = map.locations.filter((l) => l.id !== 'crash');
    // рейсы от каждой стартовой точки и дальше по кругу (погрузка → выгрузка)
    const order = ['autobahn', 'alps', 'fjord', 'port', 'village', 'hamlet'];
    const names = ['Строительные материалы', 'Контейнер с оборудованием', 'Молочная продукция (цистерна)', 'Пиломатериалы', 'Запчасти, 20 палет', 'Оборудование для порта'];
    const trailers = ['curtain', 'container', 'tanker', 'curtain', 'curtain', 'flatbed'];
    const pays = [1260, 1480, 1720, 1190, 980, 1380];
    this.jobs = order.map((from, i) => ({ from, to: order[(i + 1) % order.length], cargo: names[i], trailer: trailers[i], pay: pays[i] }));
    this.jobIndex = 0;
    this.delivered = 0;
    this.earned = 0;
  }

  jobStart(job) {
    const map = this.game.map;
    this.currentJob = { ...job, state: 'pickup', t: 0, time: 0, startOdo: this.game.sim.odo };
    const from = map.locations.find((l) => l.id === job.from), to = map.locations.find((l) => l.id === job.to);
    this.currentJob.fromLoc = from; this.currentJob.toLoc = to;
    this.setDestination({ routeId: from.route, s: from.s, dir: from.dir, name: 'Погрузка: ' + from.name });
  }

  // ------------------------------------------------------------------ построение маршрута
  setDestination(dest) {
    this.dest = dest;
    this.rebuild();
  }

  // кратчайший путь по кольцу: возвращает {dir, dist}
  mainDirTo(route, sFrom, dirFrom, sTo) {
    const main = this.game.map.main;
    let a = sFrom, b = sTo;
    // если обе точки на кольце — едем в сторону кратчайшего пути; если дорога не кольцевая — через примыкание
    if (route.loop) {
      let d1 = ((b - a) % main.length + main.length) % main.length; // движение по +s
      let d2 = main.length - d1;                                      // по -s
      return d1 <= d2 ? { dir: 1, dist: d1 } : { dir: -1, dist: d2 };
    }
    const j = this.game.map.routes.find((q) => q.id === route.id).junctions[0];
    const sj = j.s;
    // выезжаем к примыканию в ближайшем направлении
    const distToJ = sFrom; // примыкание в s=0
    let d1 = ((b - sj) % main.length + main.length) % main.length;
    let d2 = main.length - d1;
    if (d1 <= d2) return { dir: 1, dist: distToJ + d1, exitDir: -1 }; else return { dir: -1, dist: distToJ + d2, exitDir: -1 };
  }

  rebuild() {
    const g = this.game, truck = g.truck, map = g.map;
    if (!this.dest || !truck) { this.routeInfo = null; return; }
    const destRoute = map.routeById(this.dest.routeId);
    const cur = truck.route;
    const segs = [];
    const d = this.dest;
    const add = (route, s0, s1, dir, name) => {
      let len;
      if (route.loop) { len = dir > 0 ? ((s1 - s0) % route.length + route.length) % route.length : ((s0 - s1) % route.length + route.length) % route.length; }
      else len = Math.abs(s1 - s0);
      if (len < 3) return;
      segs.push({ route, s0, s1, dir, len, name });
    };
    if (cur === destRoute) {
      if (cur.loop) {
        const r = this.mainDirTo(cur, truck.routeS, truck.dir, d.s);
        add(cur, truck.routeS, d.s, r.dir, null);
      } else {
        add(cur, truck.routeS, d.s, d.s >= truck.routeS ? 1 : -1, null);
      }
    } else if (!cur.loop && !destRoute.loop) {
      // две примыкающие дороги: через кольцо
      const jA = cur.junctions[0].s, jB = destRoute.junctions[0].s;
      const exitDir = truck.routeS < cur.length / 2 ? -1 : 1;
      add(cur, truck.routeS, exitDir < 0 ? 0 : cur.length, exitDir, 'Выезд на магистраль');
      const m = this.mainDirTo(map.main, jA, 1, jB);
      add(map.main, jA, jB, m.dir, 'Магистраль');
      add(destRoute, 0, d.s, 1, 'Съезд: ' + destRoute.name);
    } else if (!cur.loop) {
      // с примыкающей дороги на кольцо
      const jA = cur.junctions[0].s;
      const exitDir = truck.routeS < cur.length / 2 ? -1 : 1;
      add(cur, truck.routeS, exitDir < 0 ? 0 : cur.length, exitDir, 'Выезд на магистраль');
      const m = this.mainDirTo(map.main, jA, 1, d.s);
      add(map.main, jA, d.s, m.dir, null);
    } else if (!destRoute.loop) {
      // с кольца на примыкающую дорогу
      const jB = destRoute.junctions[0].s;
      const m = this.mainDirTo(cur, truck.routeS, truck.dir, jB);
      add(cur, truck.routeS, jB, m.dir, 'Магистраль');
      add(destRoute, 0, d.s, 1, 'Съезд: ' + destRoute.name);
    }
    this.routeInfo = segs;
    this.offRoute = false;
  }

  update(dt) {
    const g = this.game, truck = g.truck;
    if (!truck) return;
    this.timer = (this.timer || 0) - dt;
    if (this.timer > 0) return;
    this.timer = 0.2;
    if (!this.dest) { this.next = null; return; }
    // проверка: игрок на маршруте?
    const onSeg = this.routeInfo && this.routeInfo.find((sg) => sg.route === truck.route && sg.dir === truck.dir && this.inSeg(sg, truck.routeS));
    if (!onSeg) { this.rebuild(); this.offRoute = true; } else this.offRoute = false;
    if (!this.routeInfo) return;
    let rem = 0, next = null;
    for (let k = 0; k < this.routeInfo.length; k++) {
      const sg = this.routeInfo[k];
      let d;
      if (sg.route === truck.route) {
        d = sg.dir > 0 ? sg.s1 - truck.routeS : truck.routeS - sg.s1;
        if (sg.route.loop) d = ((d % sg.route.length) + sg.route.length) % sg.route.length;
        else d = Math.max(0, d);
        if (!this.inSeg(sg, truck.routeS) && k === 0 && this.routeInfo.length > 1) d = sg.len;
      } else d = sg.len;
      if (d < 0) d = 0;
      rem += d;
      if (!next && sg.name) next = { text: sg.name + ' · ' + formatDist(rem), dist: rem, arrow: k === 0 && !sg.name ? 'straight' : 'right' };
      if (!next && k === this.routeInfo.length - 1) next = { text: this.dest.name + ' · ' + formatDist(rem), dist: rem, arrow: 'flag' };
    }
    this.remaining = rem;
    this.next = next;
    // прибытие
    const dd = Math.hypot(truck.pos.x - this.destPos().x, truck.pos.z - this.destPos().z);
    this.atDest = dd < 60;
    if (this.currentJob) this.updateJob(dd, dt);
  }

  inSeg(sg, s) {
    if (sg.route.loop) {
      let d = sg.dir > 0 ? s - sg.s0 : sg.s0 - s;
      d = ((d % sg.route.length) + sg.route.length) % sg.route.length;
      return d <= sg.len + 5;
    }
    const lo = Math.min(sg.s0, sg.s1), hi = Math.max(sg.s0, sg.s1);
    return s >= lo - 3 && s <= hi + 3;
  }

  destPos() {
    const d = this.dest;
    const r = this.game.map.routeById(d.routeId);
    return r.at(d.s);
  }

  updateJob(dist, dt) {
    const job = this.currentJob;
    const g = this.game;
    job.time += dt;
    const stopped = Math.abs(g.sim.speed) < 0.5;
    if (dist < 90 && stopped && job.state !== 'done') {
      job.t += dt;
      if (job.t > 3.0) {
        job.t = 0;
        if (job.state === 'pickup') {
          job.state = 'deliver';
          g.onJobPickup && g.onJobPickup(job);
          const to = job.toLoc;
          this.setDestination({ routeId: to.route, s: to.s, dir: to.dir, name: 'Выгрузка: ' + to.name });
        } else if (job.state === 'deliver') {
          job.state = 'done';
          this.delivered++; this.earned += job.pay;
          g.onJobDone && g.onJobDone(job);
          this.currentJob = null; this.dest = null; this.routeInfo = null; this.next = null;
        }
      }
    } else job.t = Math.max(0, job.t - dt * 0.5);
  }

  statusLine() {
    if (!this.dest) return this.currentJob ? '' : 'Свободная езда';
    const km = this.remaining / 1000;
    const eta = this.game.weather ? this.game.weather.hour + km / 62 * 60 : 0;
    const hh = Math.floor(eta) % 24, mm = Math.floor((eta % 1) * 60);
    return 'Остаток ' + formatDist(this.remaining) + ' · ' + (hh < 10 ? '0' : '') + hh + ':' + (mm < 10 ? '0' : '') + mm;
  }

  // ------------------------------------------------------------------ отрисовка карт
  renderBaseMap() {
    const map = this.game.map;
    const c = this.base = document.createElement('canvas');
    // границы мира
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (const r of map.routes) for (let i = 0; i < r.N; i += 10) { x0 = Math.min(x0, r.x[i]); x1 = Math.max(x1, r.x[i]); z0 = Math.min(z0, r.z[i]); z1 = Math.max(z1, r.z[i]); }
    const pad = 500;
    this.bounds = { x0: x0 - pad, x1: x1 + pad, z0: z0 - pad, z1: z1 + pad };
    const sc = this.mapScale;
    c.width = Math.ceil((this.bounds.x1 - this.bounds.x0) * sc);
    c.height = Math.ceil((this.bounds.z1 - this.bounds.z0) * sc);
    const x = c.getContext('2d');
    this.drawWorld(x, sc, this.bounds.x0, this.bounds.z0, { detail: true });
  }

  // рисует мир (вода, рельеф по тону, дороги) в контексте: мировая точка (wx,wz) -> ((wx-ox)*scale, (wz-oz)*scale)
  drawWorld(x, scale, ox, oz, opts = {}) {
    const g = this.game, map = g.map, terrain = g.terrain;
    const W = x.canvas.width, H = x.canvas.height;
    const px = (wx) => (wx - ox) * scale, pz = (wz) => (wz - oz) * scale;
    // фон: суша по регионам (грубая раскраска по сетке)
    const step = opts.detail ? 40 : Math.max(12, 60 / scale);
    if (opts.fill !== false) {
      x.fillStyle = '#2a3a2c'; x.fillRect(0, 0, W, H);
      for (let py = 0; py < H; py += step * scale) for (let pxx = 0; pxx < W; pxx += step * scale) {
        const wx = ox + pxx / scale, wz = oz + py / scale;
        const h = terrain.sample(wx, wz);
        let col;
        if (h < 0.2) col = '#27465a';
        else {
          const reg = terrain.regionAt(wx, wz);
          if (reg === REG.ALPS) col = h > 200 ? '#8f96a0' : h > 110 ? '#4e5a4e' : '#3a4a38';
          else if (reg === REG.FJORD) col = h < 3 ? '#5a6a4a' : '#34452f';
          else if (reg === REG.PORT) col = '#4a4a4c';
          else if (reg === REG.VILLAGE) col = '#4b5a36';
          else col = '#35462f';
        }
        x.fillStyle = col;
        x.fillRect(pxx, py, step * scale + 1, step * scale + 1);
      }
    }
    // дороги
    for (const r of map.routes) {
      x.lineCap = 'round'; x.lineJoin = 'round';
      const widthM = r.type === 'autobahn' ? 9 : r.type === 'port' ? 8 : 6;
      x.strokeStyle = '#15171a'; x.lineWidth = Math.max(1.5, (widthM + 4) * scale);
      x.beginPath();
      for (let i = 0; i < r.N; i += 4) { const X = px(r.x[i]), Z = pz(r.z[i]); if (i === 0) x.moveTo(X, Z); else x.lineTo(X, Z); }
      if (r.loop) x.closePath();
      x.stroke();
      x.strokeStyle = r.type === 'autobahn' ? '#e8c060' : r.type === 'port' ? '#c8c8c0' : '#d8d8d0';
      x.lineWidth = Math.max(0.8, widthM * scale);
      x.stroke();
    }
    // населённые пункты и объекты
    x.font = `${Math.max(9, 150 * scale)}px DejaVu Sans, Arial, sans-serif`;
    x.textAlign = 'center';
    const locs = this.locationMarkers();
    for (const l of locs) {
      const X = px(l.x), Z = pz(l.z);
      if (X < -50 || Z < -50 || X > W + 50 || Z > H + 50) continue;
      x.fillStyle = l.color;
      x.beginPath(); x.arc(X, Z, Math.max(3, 90 * scale), 0, Math.PI * 2); x.fill();
      if (opts.labels !== false) { x.fillStyle = '#fff'; x.strokeStyle = 'rgba(0,0,0,0.7)'; x.lineWidth = 3; x.strokeText(l.name, X, Z - Math.max(6, 150 * scale)); x.fillText(l.name, X, Z - Math.max(6, 150 * scale)); }
    }
  }

  locationMarkers() {
    const map = this.game.map;
    const out = [];
    const vp = map.village.at(map.village.length * 0.5);
    out.push({ x: vp.x, z: vp.z, name: 'Дорфбрюк', color: '#ffb060' });
    const pp = map.port.at(map.port.length * 0.8);
    out.push({ x: pp.x, z: pp.z, name: 'Порт Нордкай', color: '#60b0ff' });
    const ap = map.alps.at(map.alps.length * 0.55);
    out.push({ x: ap.x, z: ap.z, name: 'Альпы', color: '#e8e8f0' });
    const fp = map.fjord.at(map.fjord.length * 0.5);
    out.push({ x: fp.x, z: fp.z, name: 'Фьорд Нордвик', color: '#70d0e0' });
    const t = map.zones.find((z) => z.type === 'start');
    const sp = map.main.at(t.s);
    out.push({ x: sp.x, z: sp.z, name: 'Грузовой двор', color: '#ffd040' });
    return out;
  }

  // мини-карта: канвас нужного размера, в центре — грузовик; курс вверх
  renderMapCanvas(W, H, opts = {}) {
    const g = this.game, truck = g.truck, map = g.map;
    const c = this.tmpCanvas || (this.tmpCanvas = document.createElement('canvas'));
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
    const x = c.getContext('2d');
    const range = opts.range || 520; // метров в ширину
    const scale = W / (range * 2);
    x.save();
    x.fillStyle = '#16201a';
    x.fillRect(0, 0, W, H);
    x.translate(W / 2, H / 2);
    const northUp = !!opts.northUp;
    const yaw = truck.sim.yaw;
    if (!northUp) x.rotate(yaw - Math.PI); // курс вверх
    const ox = truck.pos.x, oz = truck.pos.z;
    x.translate(0, northUp ? 0 : H * 0.18);
    this.drawWorld(x, scale, ox, oz, { detail: false, labels: false });
    // маршрут
    if (this.routeInfo) {
      x.strokeStyle = '#3aa0ff'; x.lineWidth = Math.max(3, 2.5 * scale * 40); x.lineCap = 'round'; x.lineJoin = 'round';
      x.beginPath();
      let started = false;
      const segList = this.routeInfo;
      for (let k = 0; k < segList.length; k++) {
        const sg = segList[k];
        const stepS = 12;
        const n = Math.ceil(sg.len / stepS);
        for (let i = 0; i <= n; i++) {
          let s = sg.s0 + sg.dir * (i / n) * sg.len;
          if (sg.route.loop) s = ((s % sg.route.length) + sg.route.length) % sg.route.length;
          const p = sg.route.at(s);
          const X = (p.x - ox) * scale, Z = (p.z - oz) * scale;
          if (!started) { x.moveTo(X, Z); started = true; } else x.lineTo(X, Z);
        }
      }
      x.stroke();
    }
    // цель
    if (this.dest) {
      const dp = this.destPos();
      const X = (dp.x - ox) * scale, Z = (dp.z - oz) * scale;
      x.fillStyle = '#ff5040';
      x.beginPath(); x.arc(X, Z, Math.max(5, 30 * scale), 0, Math.PI * 2); x.fill();
      x.strokeStyle = '#fff'; x.lineWidth = 2; x.stroke();
    }
    x.restore();
    // значок грузовика
    x.save();
    x.translate(W / 2, H / 2 + (northUp ? 0 : H * 0.18));
    if (northUp) x.rotate(yaw - Math.PI);
    x.fillStyle = '#fff'; x.strokeStyle = '#103060'; x.lineWidth = 2;
    x.beginPath(); x.moveTo(0, -11); x.lineTo(8, 9); x.lineTo(0, 4); x.lineTo(-8, 9); x.closePath(); x.fill(); x.stroke();
    x.restore();
    return c;
  }

  // большая карта (экран карты): весь мир
  renderFullMap(c) {
    const g = this.game, truck = g.truck;
    const x = c.getContext('2d');
    const W = c.width, H = c.height;
    const b = this.bounds;
    const scale = Math.min(W / (b.x1 - b.x0), H / (b.z1 - b.z0)) * 0.98;
    const ox = b.x0 - (W / scale - (b.x1 - b.x0)) / 2, oz = b.z0 - (H / scale - (b.z1 - b.z0)) / 2;
    x.fillStyle = '#16201a'; x.fillRect(0, 0, W, H);
    this.drawWorld(x, scale, ox, oz, { detail: true });
    // маршрут
    if (this.routeInfo) {
      x.strokeStyle = '#3aa0ff'; x.lineWidth = 4; x.lineJoin = 'round'; x.lineCap = 'round';
      x.beginPath();
      let started = false;
      for (const sg of this.routeInfo) {
        const n = Math.ceil(sg.len / 30);
        for (let i = 0; i <= n; i++) {
          let s = sg.s0 + sg.dir * (i / n) * sg.len;
          if (sg.route.loop) s = ((s % sg.route.length) + sg.route.length) % sg.route.length;
          const p = sg.route.at(s);
          const X = (p.x - ox) * scale, Z = (p.z - oz) * scale;
          if (!started) { x.moveTo(X, Z); started = true; } else x.lineTo(X, Z);
        }
      }
      x.stroke();
    }
    if (this.dest) {
      const dp = this.destPos();
      x.fillStyle = '#ff5040'; x.strokeStyle = '#fff'; x.lineWidth = 2;
      x.beginPath(); x.arc((dp.x - ox) * scale, (dp.z - oz) * scale, 7, 0, Math.PI * 2); x.fill(); x.stroke();
    }
    // грузовик
    x.save();
    x.translate((truck.pos.x - ox) * scale, (truck.pos.z - oz) * scale);
    x.rotate(Math.PI - truck.sim.yaw);
    x.fillStyle = '#fff'; x.strokeStyle = '#103060'; x.lineWidth = 2;
    x.beginPath(); x.moveTo(0, -12); x.lineTo(9, 10); x.lineTo(0, 5); x.lineTo(-9, 10); x.closePath(); x.fill(); x.stroke();
    x.restore();
    this.fullMapXf = { scale, ox, oz };
  }

  // ближайшая точка маршрута к экранной точке на большой карте (для выбора цели касанием)
  pickDestination(px, py) {
    const xf = this.fullMapXf;
    if (!xf) return null;
    const wx = xf.ox + px / xf.scale, wz = xf.oz + py / xf.scale;
    let best = null;
    for (const r of this.game.map.routes) {
      const n = r.nearest(wx, wz);
      if (!best || n.dist < best.dist) best = { route: r, s: n.s, dist: n.dist };
    }
    return best && best.dist < 400 ? { routeId: best.route.id, s: best.s, dir: 1, name: best.route.name } : null;
  }
}
