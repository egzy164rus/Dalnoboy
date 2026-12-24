// Точка входа «ЕвроРейс»
(function () {
  const EH = window.EH;
  const q = (n, d) => {
    try { const v = new URLSearchParams(location.search).get(n); return v == null ? d : v; } catch (e) { return d; }
  };
  const loading = document.getElementById('loading');
  const fill = document.getElementById('load-fill');
  const text = document.getElementById('load-text');
  const tip = document.getElementById('load-tip');
  const startBtn = document.getElementById('load-start');
  const TIPS = [
    'Потяните по экрану, чтобы оглядеться. Двойное касание — взгляд прямо.',
    'Крутите сенсорный руль или нажимайте A/D. W — газ, S — тормоз.',
    'Клавиша E — двигатель, F — камера, L — свет, B — «аварийка», H — гудок.',
    'В меню «Съёмка» можно выбрать место, погоду, время суток и камеру.',
    'Регионы: автобан A7, Альпы, фьорд Нордвик, деревня Дорфбрюк и порт Нордкай.',
  ];
  tip.textContent = TIPS[Math.floor(Math.random() * TIPS.length)];
  const progress = (p, label) => {
    fill.style.width = Math.round(p * 100) + '%';
    if (label) text.textContent = label + ' · ' + Math.round(p * 100) + ' %';
  };
  const game = new EH.Game(document.getElementById('game'), { get: q });
  window.__game = game;
  // PWA: офлайн-кэш через service worker (только по http/https; file:// не поддерживается браузерами)
  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    window.addEventListener('load', () => { navigator.serviceWorker.register('./sw.js').catch((e) => console.warn('sw:', e && e.message)); });
  }
  const fail = (e) => {
    try { console.error(e && e.stack ? e.stack : e); } catch (x) { console.error(e); }
    text.textContent = 'Ошибка запуска: ' + (e && e.message ? e.message : e);
    text.classList.add('error');
  };
  const begin = () => {
    loading.classList.add('fade');
    setTimeout(() => loading.classList.add('hidden'), 600);
    game.start();
    if (game.ui && q('menu', null) === 'demo') game.ui.openDemo();
  };
  game.init(progress).then(() => {
    window.__ready = true;
    const autoS = q('autostart', '1');
    if ((autoS === '1' || autoS === 'force') && q('menu', null) !== 'manual') {
      // на телефонах звук разрешается только после касания: показываем кнопку
      const touch = ('ontouchstart' in window) || navigator.maxTouchPoints > 0;
      if (touch && q('autostart', '') !== 'force') { startBtn.classList.remove('hidden'); text.textContent = 'Готово. Коснитесь, чтобы начать.'; startBtn.onclick = begin; }
      else begin();
    } else { startBtn.classList.remove('hidden'); startBtn.onclick = begin; }
  }).catch(fail);
  window.addEventListener('error', (e) => { if (!window.__ready) fail(e.error || e.message); });
  // системные жесты браузера не должны мешать игре
  document.addEventListener('gesturestart', (e) => e.preventDefault());
  document.addEventListener('contextmenu', (e) => e.preventDefault());
})();
