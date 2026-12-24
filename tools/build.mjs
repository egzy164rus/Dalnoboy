// Сборка «ЕвроРейс»: объединяет модули в один скрипт (работает и по file://), собирает папку build/web.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(ROOT, 'game', 'src');
const ORDER = ['util', 'assets', 'worldmap', 'terrain', 'weather', 'materials', 'geo', 'terrainmesh', 'sky', 'truck', 'cabin', 'physics', 'truckentity', 'road', 'traffic', 'audio', 'camera', 'vegetation', 'world', 'nav', 'input', 'autopilot', 'game', 'ui', 'ui2', 'main'];

function strip(src, file) {
  const names = [];
  let exportClass = null;
  let s = src;
  // import * as THREE from '...'  ->  const THREE = EH.THREE;
  s = s.replace(/^import\s+\*\s+as\s+(\w+)\s+from\s+['"][^'"]+['"];?\s*$/gm, (m, n) => `const ${n} = EH.${n};`);
  s = s.replace(/^import\s+\{([^}]+)\}\s+from\s+['"][^'"]+['"];?\s*$/gm, (m, list) => {
    const parts = list.split(',').map((x) => x.trim()).filter(Boolean).map((x) => x.replace(/\s+as\s+/, ': '));
    return `const { ${parts.join(', ')} } = EH;`;
  });
  s = s.replace(/^export\s+default\s+/gm, 'const _default = ');
  s = s.replace(/^export\s+(const|let|var)\s+/gm, (m, k) => k + ' ');
  s = s.replace(/^export\s+function\s+(\w+)/gm, (m, n) => { names.push(n); return 'function ' + n; });
  s = s.replace(/^export\s+class\s+(\w+)/gm, (m, n) => { names.push(n); if (n === 'UI' || n === 'Game' || n === 'Route') exportClass = n; return 'class ' + n; });
  // const/let в начале строки экспортируемые: собираем имена из исходника
  const re = /^export\s+(?:const|let|var)\s+(\w+)/gm;
  let mm; const src2 = src.replace(/\r/g, '');
  while ((mm = re.exec(src2))) names.push(mm[1]);
  s = s.replace(/^export\s*\{([^}]+)\};?\s*$/gm, (m, list) => { list.split(',').map((x) => x.trim().split(/\s+as\s+/)).filter((a) => a[0]).forEach((a) => names.push(a[1] || a[0])); return ''; });
  if (/^export\s/m.test(s)) throw new Error('Необработанный export в ' + file + ': ' + s.split('\n').filter((l) => /^export/.test(l)).join(' || ').slice(0, 400));
  return { code: s, names, exportClass };
}

export function bundleThree() {
  let three = fs.readFileSync(path.join(ROOT, 'game', 'lib', 'three.module.min.js'), 'utf8');
  // преобразование ES-модуля three.js в обычный скрипт: export{a as X, b as Y}; -> объект exports
  const m = three.match(/export\s*\{([^}]*)\}\s*;?\s*$/);
  if (!m) throw new Error('three: не найден export{...}');
  const pairs = m[1].split(',').map((x) => x.trim()).filter(Boolean).map((x) => { const p = x.split(/\s+as\s+/); return [p[0], p[1] || p[0]]; });
  three = three.slice(0, m.index) + '\nObject.assign(exports, { ' + pairs.map(([a, b]) => `${b}: ${a}`).join(', ') + ' });\n';
  const out = `(function(){\nvar EH = window.EH = window.EH || {};\nvar exports = {};\n${three}\nEH.THREE = exports;\n})();\n`;
  fs.writeFileSync(path.join(ROOT, 'game', 'lib', 'three.bundle.js'), out);
}

export function buildAll({ minify = false } = {}) {
  bundleThree();
  const missing = ORDER.filter((n) => !fs.existsSync(path.join(SRC, n + '.js')));
  if (missing.length) throw new Error('Нет модулей: ' + missing.join(', '));
  let out = '// «ЕвроРейс» / Euro Haul — сборка всех модулей. Создано tools/build.mjs, не редактировать вручную.\n(function(){\n"use strict";\nvar EH = window.EH = window.EH || {};\n';
  const all = ORDER.map((n) => {
    const file = path.join(SRC, n + '.js');
    const r = strip(fs.readFileSync(file, 'utf8'), n);
    out += `\n// ===== ${n}.js =====\n(function(){\n${r.code}\n${r.names.length ? 'Object.assign(EH, { ' + r.names.join(', ') + ' });' : ''}\n})();\n`;
    return { n, names: r.names };
  });
  out += '\n})();\n';
  fs.writeFileSync(path.join(SRC, 'all.js'), out);
  return out.length;
}

function copyDir(a, b) { fs.mkdirSync(b, { recursive: true }); for (const f of fs.readdirSync(a)) { const p = path.join(a, f); if (fs.statSync(p).isDirectory()) copyDir(p, path.join(b, f)); else fs.copyFileSync(p, path.join(b, f)); } }

function buildWeb() {
  const dst = path.join(ROOT, 'build', 'web');
  fs.rmSync(dst, { recursive: true, force: true });
  fs.mkdirSync(dst, { recursive: true });
  const g = path.join(ROOT, 'game');
  fs.copyFileSync(path.join(g, 'index.html'), path.join(dst, 'index.html'));
  fs.copyFileSync(path.join(g, 'manifest.webmanifest'), path.join(dst, 'manifest.webmanifest'));
  copyDir(path.join(g, 'css'), path.join(dst, 'css'));
  fs.mkdirSync(path.join(dst, 'lib'), { recursive: true });
  fs.copyFileSync(path.join(g, 'lib', 'three.bundle.js'), path.join(dst, 'lib', 'three.bundle.js'));
  fs.mkdirSync(path.join(dst, 'src'), { recursive: true });
  fs.copyFileSync(path.join(g, 'src', 'all.js'), path.join(dst, 'src', 'all.js'));
  copyDir(path.join(g, 'assets'), path.join(dst, 'assets'));
  // сервис-воркер для работы без сети (при установке как веб-приложения)
  const files = [];
  (function walk(d, rel) { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); if (fs.statSync(p).isDirectory()) walk(p, rel + f + '/'); else if (f !== 'sw.js') files.push('./' + rel + f); } })(dst, '');
  const ver = Date.now().toString(36);
  fs.writeFileSync(path.join(dst, 'sw.js'), `// «ЕвроРейс»: офлайн-кэш\nconst CACHE = 'eurohaul-${ver}';\nconst FILES = ${JSON.stringify(files)};\nself.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())); });\nself.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });\nself.addEventListener('fetch', (e) => { if (e.request.method !== 'GET') return; e.respondWith(caches.match(e.request, { ignoreSearch: true }).then((r) => r || fetch(e.request))); });\n`);
  let size = 0; (function sz(d) { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); const s = fs.statSync(p); if (s.isDirectory()) sz(p); else size += s.size; } })(dst);
  return { dst, files: files.length, size };
}

const len = buildAll();
const w = buildWeb();
console.log('src/all.js:', (len / 1024).toFixed(0), 'КБ');
console.log('build/web:', w.dst, '— файлов:', w.files, '— объём:', (w.size / 1048576).toFixed(2), 'МБ');
