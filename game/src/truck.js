// Сборка грузовика: три оригинальных тягача, четыре полуприцепа, комплектация гаража.
// Система координат тягача: +Z вперёд, +X — влево по ходу, Y вверх. Колёса стоят на y=0.
import * as THREE from '../lib/three.module.min.js';
import { GeoBuilder, roundedBox, pillowBox, tubeAlong, box, cyl, sphere, plane } from './geo.js';
import { patchDirt } from './materials.js';
import { clamp, lerp, mulberry32 } from './util.js';

export const TRUCKS = [
  {
    id: 'vela', name: 'VELA 440S', brand: 'VELA', year: 2024, axle: '4×2', power: 440, dims: { front: 1.95, rear: 4.35 },
    desc: 'Высокая аэродинамичная кабина, мягкий пластик, серебристые вставки. Универсальный тягач для магистралей.',
    cab: { len: 2.38, width: 2.44, roof: 'high', roofY: 3.86, r: 0.16, slopeF: 0.05, slopeB: 0.03, bulge: 0.035, nose: 0.03 },
    wheelbase: 3.75, tandem: false, wheelR: 0.52, tyreW: 0.31, steer: 0.31,
    paint: 0x123c73, interior: 'vela', glassTint: 0x9fb4c4, tank: 0xc9ced4, disc: 'alloy',
    hoodFrontY: 1.06, wheelWell: { z: 0.30, r: 0.62 },
  },
  {
    id: 'karst', name: 'KARST T6', brand: 'KARST', year: 2022, axle: '6×4', power: 510, dims: { front: 1.88, rear: 4.25 },
    desc: 'Угловатый «рабочий» тягач с тандемом. Простая тканевая отделка, высокая посадка.',
    cab: { len: 2.08, width: 2.46, roof: 'flat', roofY: 3.42, r: 0.07, slopeF: 0.015, slopeB: 0.01, bulge: 0.012, nose: 0.0 },
    wheelbase: 3.45, tandem: true, wheelR: 0.53, tyreW: 0.32, steer: 0.31,
    paint: 0x9e2a22, interior: 'karst', glassTint: 0xaab6b8, tank: 0xb9bec2, disc: 'steel',
    hoodFrontY: 1.02, wheelWell: { z: 0.30, r: 0.63 },
  },
  {
    id: 'nordvik', name: 'NORDVIK FH16', brand: 'NORDVIK', year: 2025, axle: '4×2', power: 500, dims: { front: 2.05, rear: 4.5 },
    desc: 'Северный флагман: самая просторная кабина, премиальная отделка, цифровой щиток приборов.',
    cab: { len: 2.62, width: 2.46, roof: 'globe', roofY: 4.02, r: 0.24, slopeF: 0.09, slopeB: 0.07, bulge: 0.05, nose: 0.06 },
    wheelbase: 3.85, tandem: false, wheelR: 0.52, tyreW: 0.31, steer: 0.31,
    paint: 0xe8e9ea, interior: 'nordvik', glassTint: 0x9bb0bc, tank: 0xd6d9dc, disc: 'alloy',
    hoodFrontY: 1.0, wheelWell: { z: 0.30, r: 0.62 },
  },
];
export const PAINTS = [
  { name: 'Океан', color: 0x123c73 }, { name: 'Рубин', color: 0x9e2a22 }, { name: 'Снег', color: 0xe8e9ea }, { name: 'Графит', color: 0x2b2e33 },
  { name: 'Лес', color: 0x1f4a36 }, { name: 'Охра', color: 0xc9872a }, { name: 'Небо', color: 0x5f93c4 }, { name: 'Баклажан', color: 0x4a2546 },
  { name: 'Песок', color: 0xb9a27c }, { name: 'Мята', color: 0x6fb3a0 },
];
export const DISCS = [{ id: 'alloy', name: 'Литые, полировка' }, { id: 'steel', name: 'Стальные, серые' }, { id: 'dark', name: 'Литые, тёмные' }];
export const TRAILERS = [
  { id: 'curtain', name: 'Тентованный', desc: 'Шторный полуприцеп 13,6 м', len: 13.6, kingpin: 1.35, wheels: 3 },
  { id: 'tanker', name: 'Цистерна', desc: 'Автоцистерна для топлива', len: 11.4, kingpin: 1.35, wheels: 3 },
  { id: 'container', name: 'Контейнеровоз', desc: 'Площадка с 40-футовым контейнером', len: 12.4, kingpin: 1.3, wheels: 3 },
  { id: 'flatbed', name: 'Низкорамная платформа', desc: 'Без груза, для техники', len: 12.2, kingpin: 1.4, wheels: 3 },
];
export const DEFAULT_CUSTOM = { color: null, disc: 'alloy', extraLights: false, bullbar: false, beacons: false, accessories: 'classic', interiorColor: 0x2a2d33, trailerColor: null, accessoriesSet: 'full' };
export const ACCESSORY_SETS = [{ id: 'full', name: 'Полный набор' }, { id: 'classic', name: 'Только необходимое' }, { id: 'none', name: 'Без аксессуаров' }];
export const TRAILER_PAINTS = [{ name: 'Белый', color: 0xe8e9ea }, { name: 'Синий', color: 0x2a4f8a }, { name: 'Красный', color: 0x9e2a22 }, { name: 'Зелёный', color: 0x1f4a36 }, { name: 'Серый', color: 0x6a6f76 }, { name: 'Охра', color: 0xc9872a }];
export const INTERIOR_COLORS = [{ name: 'Графит', color: 0x2a2d33 }, { name: 'Песок', color: 0x7a6a54 }, { name: 'Коричневая кожа', color: 0x5a3a26 }, { name: 'Светлый', color: 0x8a8d92 }];
export const TRUCK_LENGTHS = { vela: { front: 1.95, rear: 4.35 }, karst: { front: 1.88, rear: 4.25 }, nordvik: { front: 2.05, rear: 4.5 } };

const std = (o) => new THREE.MeshStandardMaterial(o);

// ----------------------------------------------------------------------------------- колёса
export function buildWheel(assets, R = 0.52, W = 0.31, discStyle = 'alloy', side = 1) {
  // side: +1 — левое колесо (наружная сторона +X), -1 — правое
  const g = new THREE.Group();
  const T = assets.tex;
  const rRim = R * 0.66;
  // покрышка: профиль вращения
  const prof = [];
  const w2 = W / 2;
  prof.push(new THREE.Vector2(rRim * 1.0, -w2 * 0.92));
  prof.push(new THREE.Vector2(rRim * 1.1, -w2 * 1.0));
  prof.push(new THREE.Vector2(R * 0.9, -w2 * 1.04));
  prof.push(new THREE.Vector2(R * 0.985, -w2 * 0.86));
  prof.push(new THREE.Vector2(R, -w2 * 0.6));
  prof.push(new THREE.Vector2(R, w2 * 0.6));
  prof.push(new THREE.Vector2(R * 0.985, w2 * 0.86));
  prof.push(new THREE.Vector2(R * 0.9, w2 * 1.04));
  prof.push(new THREE.Vector2(rRim * 1.1, w2 * 1.0));
  prof.push(new THREE.Vector2(rRim * 1.0, w2 * 0.92));
  const tyreGeo = new THREE.LatheGeometry(prof, 28);
  // лате вращается вокруг Y -> поворачиваем, чтобы ось колеса была X
  tyreGeo.rotateZ(-Math.PI / 2);
  const uv = tyreGeo.attributes.uv;
  // UV: u по окружности, v вдоль профиля -> для протектора
  const tyreMat = std({ map: T.tyreTread, normalMap: T.tyreTreadN, roughness: 0.92, metalness: 0.0, color: 0xffffff, normalScale: new THREE.Vector2(1.5, 1.5) });
  tyreMat.map.repeat.set(10, 1); tyreMat.normalMap.repeat.set(10, 1);
  const tyre = new THREE.Mesh(tyreGeo, tyreMat);
  g.add(tyre);
  // боковины с надписями
  const sideMat = std({ map: T.tyreSide, roughness: 0.9, color: 0xffffff });
  const sg = new THREE.RingGeometry(rRim * 1.02, R * 0.97, 28, 1);
  for (const s of [1, -1]) {
    const m = new THREE.Mesh(sg, sideMat);
    m.rotation.y = s > 0 ? Math.PI / 2 : -Math.PI / 2;
    m.position.x = s * w2 * 1.035;
    g.add(m);
  }
  // диск
  const discCol = discStyle === 'dark' ? 0x1c1e22 : discStyle === 'steel' ? 0x8f9499 : 0xd5dade;
  const discMat = std({ color: discCol, metalness: discStyle === 'steel' ? 0.55 : 0.95, roughness: discStyle === 'alloy' ? 0.22 : 0.42 });
  const discG = new GeoBuilder();
  const dprof = [
    new THREE.Vector2(0.0, w2 * 0.86), new THREE.Vector2(rRim * 0.22, w2 * 0.86), new THREE.Vector2(rRim * 0.3, w2 * 0.7),
    new THREE.Vector2(rRim * 0.52, w2 * 0.62), new THREE.Vector2(rRim * 0.6, w2 * 0.8), new THREE.Vector2(rRim * 0.9, w2 * 0.84),
    new THREE.Vector2(rRim * 1.04, w2 * 0.95), new THREE.Vector2(rRim * 1.04, w2 * 0.6),
  ];
  const dgeo = new THREE.LatheGeometry(dprof, 28);
  dgeo.rotateZ(-Math.PI / 2);
  discG.add(dgeo);
  // отверстия диска (тёмные вставки)
  const holeMat = std({ color: 0x050506, roughness: 0.9 });
  const disc = new THREE.Group();
  const dm = new THREE.Mesh(discG.build(), discMat);
  if (side < 0) dm.rotation.y = Math.PI;
  disc.add(dm);
  const hb = new GeoBuilder();
  const nh = discStyle === 'steel' ? 8 : 10;
  for (let i = 0; i < nh; i++) {
    const a = (i / nh) * Math.PI * 2;
    hb.add(new THREE.CircleGeometry(rRim * 0.085, 10), w2 * 0.815 * side, Math.sin(a) * rRim * 0.73, Math.cos(a) * rRim * 0.73, 0, side > 0 ? Math.PI / 2 : -Math.PI / 2, 0);
  }
  // гайки
  const nutMat = std({ color: 0xc8ccd0, metalness: 1.0, roughness: 0.3 });
  const nb = new GeoBuilder();
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    nb.add(new THREE.CylinderGeometry(rRim * 0.045, rRim * 0.05, 0.06, 6), w2 * 0.74 * side, Math.sin(a) * rRim * 0.43, Math.cos(a) * rRim * 0.43, 0, 0, Math.PI / 2);
  }
  nb.add(new THREE.CylinderGeometry(rRim * 0.24, rRim * 0.28, 0.1, 20), w2 * 0.9 * side, 0, 0, 0, 0, Math.PI / 2); // ступица
  const holes = new THREE.Mesh(hb.build(), holeMat);
  const nuts = new THREE.Mesh(nb.build(), nutMat);
  disc.add(holes, nuts);
  g.add(disc);
  // тормозной барабан и суппорт (видны сквозь диск и с внутренней стороны)
  const brake = new THREE.Group();
  const drum = new THREE.Mesh(new THREE.CylinderGeometry(rRim * 0.86, rRim * 0.86, W * 0.5, 20).rotateZ(-Math.PI / 2), std({ color: 0x5a5d61, roughness: 0.6, metalness: 0.8 }));
  brake.add(drum);
  const cal = new THREE.Mesh(roundedBox(0.16, rRim * 0.7, rRim * 0.45, 0.03), std({ color: 0x3d4045, roughness: 0.6, metalness: 0.5 }));
  cal.position.set(0, rRim * 0.35, -rRim * 0.45);
  cal.rotation.x = 0.6;
  brake.add(cal);
  g.add(brake);
  g.userData = { disc, tyre, R, side };
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return g;
}

// ----------------------------------------------------------------------------------- фары
function headlampUnit(assets, w, h, style) {
  const g = new THREE.Group();
  const dark = std({ color: 0x0a0b0d, roughness: 0.25, metalness: 0.6 });
  const housing = new THREE.Mesh(roundedBox(w, h, 0.1, 0.04), dark);
  g.add(housing);
  const lensMat = std({ color: 0xffffff, emissive: 0xfff4dc, emissiveIntensity: 0.0, roughness: 0.15, metalness: 0.1 });
  const lens = new THREE.Mesh(new THREE.CircleGeometry(Math.min(w, h) * 0.28, 16), lensMat);
  lens.position.z = 0.052;
  lens.position.x = -w * 0.12;
  g.add(lens);
  const lens2 = new THREE.Mesh(new THREE.CircleGeometry(Math.min(w, h) * 0.19, 16), lensMat);
  lens2.position.set(w * 0.2, -h * 0.08, 0.052);
  g.add(lens2);
  const drlMat = std({ color: 0xffffff, emissive: 0xf4f8ff, emissiveIntensity: 2.2, roughness: 0.2 });
  const drl = new THREE.Mesh(roundedBox(w * 0.9, h * 0.12, 0.03, 0.012), drlMat);
  drl.position.set(0, h * 0.32, 0.055);
  g.add(drl);
  if (style === 'angle' || style === 'nordvik') {
    const v = new THREE.Mesh(roundedBox(w * 0.12, h * 0.62, 0.03, 0.012), drlMat);
    v.position.set(-w * 0.42, -h * 0.08, 0.055);
    g.add(v);
  }
  const indMat = std({ color: 0x3a2006, emissive: 0xff8a10, emissiveIntensity: 0, roughness: 0.3 });
  const ind = new THREE.Mesh(roundedBox(w * 0.2, h * 0.55, 0.03, 0.012), indMat);
  ind.position.set(w * 0.36, -h * 0.02, 0.054);
  g.add(ind);
  g.userData = { lensMat, drlMat, indMat };
  return g;
}

// ----------------------------------------------------------------------------------- тягач
export function buildTractor(assets, def, custom = DEFAULT_CUSTOM, opts = {}) {
  const M = assets.m, T = assets.tex;
  const C = def.cab;
  const g = new THREE.Group();
  const paintColor = custom.color != null ? custom.color : def.paint;
  const paint = patchDirt(new THREE.MeshPhysicalMaterial({ color: paintColor, metalness: 0.62, roughness: 0.38, clearcoat: 0.75, clearcoatRoughness: 0.16 }), 0.42);
  const paintPlain = patchDirt(std({ color: paintColor, metalness: 0.5, roughness: 0.45 }), 0.6);
  const black = std({ color: 0x0c0d0f, roughness: 0.62, metalness: 0.15 });
  const blackGloss = std({ color: 0x0a0b0d, roughness: 0.22, metalness: 0.4 });
  const chrome = std({ color: 0xe6eaee, roughness: 0.14, metalness: 1.0 });
  const alu = std({ color: 0xc9ced3, roughness: 0.3, metalness: 0.95 });
  const frameMat = std({ map: T.metalWorn, color: 0x1b1c1f, roughness: 0.75, metalness: 0.3 });
  const rubber = std({ color: 0x0b0b0c, roughness: 0.95 });
  const glass = std({ color: def.glassTint, transparent: true, opacity: 0.28, roughness: 0.03, metalness: 0.2, envMapIntensity: 1.6, side: THREE.DoubleSide, depthWrite: false });
  const glassDark = std({ color: 0x10161c, transparent: true, opacity: 0.55, roughness: 0.05, metalness: 0.4, envMapIntensity: 1.4, side: THREE.DoubleSide, depthWrite: false });
  const grilleMat = std({ map: T.grille, color: 0x9aa0a6, roughness: 0.5, metalness: 0.7 });
  const rust = std({ map: T.metalWorn, color: 0x6b5a4c, roughness: 0.8, metalness: 0.3 });

  const cab = new THREE.Group(); // всё, что качается вместе с кабиной
  g.add(cab);

  const W = C.width, L = C.len;
  const zb = 0.02, zf = zb + L;         // задняя и передняя плоскости кабины
  const hoodY = def.hoodFrontY;
  const sillY = 1.06;
  const wsTop = C.roof === 'flat' ? 2.42 : C.roof === 'globe' ? 2.56 : 2.5;
  const winBot = 1.74;
  const gTop = C.roofY - (C.roof === 'flat' ? 0.26 : 0.36);

  // ---------- каркас, шасси
  const chassis = new GeoBuilder();
  const wb = def.wheelbase;
  const zRearAxle = wb; // задняя ось от переднего бампера (z отсчитываем от задней стенки кабины? см. ниже)
  // колёса: передняя ось под кабиной, задняя — сзади
  const zAxF = 0.62;                   // передняя ось (передняя ось чуть позади бампера)
  const zAxR = zAxF + wb;
  def._zAxF = zAxF; def._zAxR = zAxR;
  const frameTop = 0.98;
  for (const sx of [-0.43, 0.43]) chassis.add(roundedBox(0.1, 0.26, zAxR + 1.25 - 0.75, 0.02), sx, frameTop - 0.15, (zAxR + 1.25 + 0.75) / 2);
  // поперечины
  for (let k = 0; k < 6; k++) chassis.add(box(0.9, 0.14, 0.08), 0, frameTop - 0.15, 0.95 + k * (zAxR + 0.9 - 0.95) / 5);
  // бампер (под кабиной)
  chassis.add(roundedBox(W - 0.08, 0.42, 0.34, 0.07), 0, hoodY - 0.2, zf - 0.02);
  chassis.add(roundedBox(W - 0.5, 0.2, 0.3, 0.04), 0, 0.5, zf - 0.05); // нижняя губа
  // защита от въезда спереди
  chassis.add(roundedBox(W - 0.9, 0.16, 0.2, 0.04), 0, 0.72, zf + 0.02);
  const chassisMesh = new THREE.Mesh(chassis.build(), frameMat);
  g.add(chassisMesh);
  // бампер окрашен
  const bumper = new THREE.Mesh(roundedBox(W - 0.1, 0.36, 0.3, 0.08), paintPlain);
  bumper.position.set(0, hoodY - 0.22, zf + 0.0);
  g.add(bumper);
  // противоподкатный брус сзади, брызговики
  const mud = new THREE.Mesh(roundedBox(2.3, 0.08, 0.12, 0.02), black);
  mud.position.set(0, 0.42, zAxR + 1.2);
  g.add(mud);

  // ---------- колёса и подвеска
  const wheels = [];
  const axleXs = [-(W / 2 - def.tyreW / 2 - 0.03), (W / 2 - def.tyreW / 2 - 0.03)];
  const steers = [];
  const addWheel = (x, z, side, steerable, dual) => {
    const pivot = new THREE.Group();
    pivot.position.set(x, def.wheelR, z);
    const spin = new THREE.Group();
    pivot.add(spin);
    const w = buildWheel(assets, def.wheelR, def.tyreW, custom.disc, side);
    spin.add(w);
    g.add(pivot);
    const rec = { pivot, spin, wheel: w, x, z, side, steerable, dual };
    wheels.push(rec);
    if (steerable) steers.push(pivot);
    return rec;
  };
  // передняя ось — одинарные управляемые
  addWheel(axleXs[0], zAxF, -1, true);
  addWheel(axleXs[1], zAxF, 1, true);
  // задние — двойные
  const rearZs = def.tandem ? [zAxR - 0.68, zAxR + 0.68] : [zAxR];
  for (const z of rearZs) {
    for (const side of [-1, 1]) {
      const xo = side * (W / 2 - def.tyreW / 2 - 0.03);
      addWheel(xo, z, side, false, true);
      addWheel(side * (W / 2 - def.tyreW * 1.5 - 0.07), z, -side, false, true);
    }
  }
  // мосты и рессоры (неподвижная часть)
  const axG = new GeoBuilder();
  axG.add(cyl(0.09, 0.09, W - 0.5, 10), 0, def.wheelR, zAxF, 0, 0, Math.PI / 2);
  for (const z of rearZs) {
    axG.add(cyl(0.13, 0.13, W - 0.9, 10), 0, def.wheelR, z, 0, 0, Math.PI / 2);
    axG.add(sphere(0.26, 12, 8), 0, def.wheelR, z, 0, 0, 0, 1, 1, 1.2); // редуктор
    for (const sx of [-0.5, 0.5]) axG.add(box(0.12, 0.3, 1.1), sx, def.wheelR + 0.35, z); // пневмобаллоны/рессоры
  }
  g.add(new THREE.Mesh(axG.build(), frameMat));
  // крылья над задними колёсами
  const fw = new GeoBuilder();
  for (const z of rearZs) {
    for (const side of [-1, 1]) {
      const arc = new THREE.CylinderGeometry(def.wheelR + 0.1, def.wheelR + 0.1, 0.95, 14, 1, true, -Math.PI * 0.55, Math.PI * 1.1);
      fw.add(arc, side * (W / 2 - 0.47), def.wheelR, z, 0, 0, side > 0 ? -Math.PI / 2 : Math.PI / 2);
    }
  }
  g.add(new THREE.Mesh(fw.build(), std({ color: 0x141518, roughness: 0.55, metalness: 0.2, side: THREE.DoubleSide })));

  // ---------- рама: бак, аккумуляторы, седло, шланги
  const tankGeo = new GeoBuilder();
  const tankZ0 = L + 0.35, tankZ1 = def.tandem ? zAxR - 1.75 : zAxR - 0.95;
  const tankLen = Math.max(0.6, tankZ1 - tankZ0);
  if (tankLen > 0.5) {
    const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, tankLen, 20), std({ color: def.tank, metalness: 0.95, roughness: 0.28 }));
    tank.rotation.x = Math.PI / 2;
    tank.position.set(-(W / 2 - 0.42), 0.68, (tankZ0 + tankZ1) / 2);
    g.add(tank);
    for (const zz of [tankZ0 + tankLen * 0.2, tankZ0 + tankLen * 0.8]) {
      const strap = new THREE.Mesh(new THREE.TorusGeometry(0.305, 0.012, 6, 20), black);
      strap.position.set(-(W / 2 - 0.42), 0.68, zz);
      g.add(strap);
    }
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.06, 12), chrome);
    cap.position.set(-(W / 2 - 0.42), 1.0, tankZ0 + tankLen * 0.3);
    g.add(cap);
  }
  // ящик АКБ / AdBlue справа, выхлоп
  const sideBox = new THREE.Mesh(roundedBox(0.5, 0.6, Math.max(0.5, tankLen), 0.04), std({ map: T.metalWorn, color: 0xb8bcc0, roughness: 0.5, metalness: 0.6 }));
  sideBox.position.set((W / 2 - 0.42), 0.68, (tankZ0 + tankZ1) / 2);
  g.add(sideBox);
  const tank2 = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, Math.max(0.4, tankLen * 0.5), 16), std({ color: 0xe8e8e4, roughness: 0.5 }));
  tank2.rotation.x = Math.PI / 2;
  tank2.position.set((W / 2 - 0.42), 1.2, tankZ0 + tankLen * 0.3);
  if (C.roof !== 'globe') g.add(tank2);
  // седло
  const saddleY = 1.18;
  const saddleZ = zAxR + (def.tandem ? 0.0 : 0.35);
  def._saddleY = saddleY; def._saddleZ = saddleZ;
  const saddle = new THREE.Group();
  const sad = new THREE.Mesh(roundedBox(0.9, 0.14, 1.0, 0.06), std({ color: 0x24262a, roughness: 0.5, metalness: 0.6 }));
  saddle.add(sad);
  const sadB = new GeoBuilder();
  sadB.add(box(0.14, 0.3, 0.7), -0.3, -0.2, 0); sadB.add(box(0.14, 0.3, 0.7), 0.3, -0.2, 0);
  saddle.add(new THREE.Mesh(sadB.build(), frameMat));
  saddle.position.set(0, saddleY, saddleZ);
  g.add(saddle);
  const catwalk = new THREE.Mesh(box(1.7, 0.04, Math.max(0.4, saddleZ - 0.6 - (L + 0.05))), std({ map: T.metalWorn, color: 0x8b9096, roughness: 0.6, metalness: 0.7 }));
  catwalk.position.set(0, 1.02, (L + 0.05 + saddleZ - 0.6) / 2);
  g.add(catwalk);
  // задние крылья-«юбки» на 4x2
  if (!def.tandem) {
    for (const side of [-1, 1]) {
      const skirt = new THREE.Mesh(roundedBox(0.06, 0.56, zAxR - L - 0.25, 0.02), paintPlain);
      skirt.position.set(side * (W / 2 - 0.03), 0.66, (L + 0.25 + zAxR - 0.7) / 2 + 0.15);
      g.add(skirt);
      const skirtL = new THREE.Mesh(roundedBox(0.06, 0.36, 0.9, 0.02), paintPlain);
      skirtL.position.set(side * (W / 2 - 0.03), 0.6, L + 0.9);
    }
  }
  // вертикальный выхлоп
  const exGeo = new GeoBuilder();
  for (const sx of C.roof === 'flat' ? [W / 2 - 0.2] : [-(W / 2 - 0.2), (W / 2 - 0.2)]) {
    exGeo.add(cyl(0.075, 0.075, 2.3, 12), sx, 2.05, -0.12);
    exGeo.add(cyl(0.1, 0.1, 0.9, 12), sx, 1.5, -0.12); // кожух
  }
  g.add(new THREE.Mesh(exGeo.build(), std({ color: 0xcfd4d8, metalness: 1.0, roughness: 0.22 })));
  // шланги к прицепу (качаются)
  const hoses = new THREE.Group();
  const hoseMat = std({ color: 0x15171a, roughness: 0.8 });
  const hoseCols = [0x1a1a1c, 0xb0201c, 0xd8a020];
  hoseCols.forEach((c, i) => {
    const pts = [[(i - 1) * 0.22, 1.75, 0.02], [(i - 1) * 0.2, 1.55, 0.5], [(i - 1) * 0.16, 1.3, 0.95], [(i - 1) * 0.1, 1.22, 1.25]];
    hoses.add(new THREE.Mesh(tubeAlong(pts, 0.024, 6, 14), std({ color: c, roughness: 0.7 })));
  });
  g.add(hoses);
  // задние фонари тягача
  const tailMat = std({ color: 0x3a0505, emissive: 0xff1a10, emissiveIntensity: 0.1, roughness: 0.3 });
  for (const sx of [-0.95, 0.95]) {
    const tl = new THREE.Mesh(roundedBox(0.26, 0.12, 0.06, 0.03), tailMat);
    tl.position.set(sx, 0.72, zAxR + 1.22);
    g.add(tl);
  }

  // ---------- кабина: основные объёмы
  const cabPaint = new GeoBuilder();
  // нижняя часть (до линии ветрового стекла) и верхняя — отдельно для точной стыковки
  const frontY0 = hoodY;
  // боковые панели с вырезом арки переднего колеса — экструзия профиля
  const sideProfile = [];
  const archC = { z: def.wheelWell.z, r: def.wheelWell.r, y: def.wheelR };
  // контур в плоскости (z, y): низ с аркой -> перед -> лобовое -> крыша -> зад
  const pts = [];
  pts.push([zb, sillY]);
  // арка колеса: идём сзади наперёд
  const a0 = Math.PI * 1.02, a1 = Math.PI * -0.02;
  pts.push([archC.z - archC.r * 1.02, sillY]);
  for (let i = 0; i <= 12; i++) {
    const a = lerp(Math.PI, 0, i / 12);
    const zz = archC.z + Math.cos(a) * archC.r * 1.02;
    const yy = Math.max(sillY - 0.02, archC.y + Math.sin(a) * archC.r * 1.02);
    if (zz > zb + 0.05 && zz < zf - 0.05) pts.push([zz, yy]);
  }
  pts.push([zf - 0.04, sillY]);
  pts.push([zf - 0.04, winBot - 0.06]);
  pts.push([zf - 0.04 - C.slopeF * (wsTop - winBot), wsTop]);
  pts.push([zf - 0.25 - C.slopeF * (wsTop - winBot), gTop]);
  if (C.roof === 'globe') { pts.push([zf - 0.6, C.roofY - 0.12]); pts.push([zf - 1.2, C.roofY - 0.02]); }
  else if (C.roof === 'high') { pts.push([zf - 0.5, C.roofY - 0.1]); pts.push([zf - 1.1, C.roofY]); }
  else { pts.push([zf - 0.3, C.roofY - 0.04]); }
  pts.push([zb + 0.35, C.roofY - 0.02]);
  pts.push([zb + C.slopeB * (gTop - wsTop) + 0.02, gTop - 0.02]);
  pts.push([zb, 2.3]);
  pts.push([zb, sillY]);
  // профиль строим в XY (x=z вдоль машины, y вверх), экструзия по X(=z профиля)
  const shape = new THREE.Shape(pts.map((p) => new THREE.Vector2(p[0], p[1])));
  const sideGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.07, bevelEnabled: true, bevelThickness: 0.035, bevelSize: 0.03, bevelSegments: 3, curveSegments: 4 });
  // экструзия идёт по +Z профиля -> повернём так, чтобы z профиля стал x машины
  sideGeo.rotateY(-Math.PI / 2); // x -> z? проверим: rotateY(-90): (x,y,z)->(-z,y,x) => профиль x вдоль +Z машины
  // rotateY(-90°) отображает (x,y,z) в (-z, y, x): x_профиля -> +Z машины, глубина экструзии -> -X.
  const sx = W / 2 - 0.07;
  const leftSide = new THREE.Mesh(sideGeo, paint);   // занимает x от sx до sx+0.07
  leftSide.position.set(sx + 0.07, 0, 0);
  const rightGeo = sideGeo.clone();
  rightGeo.scale(-1, 1, 1);                           // отражение для правого борта
  const rightSide = new THREE.Mesh(rightGeo, paint);
  rightSide.position.set(-sx, 0, 0);
  // нормали у правой стороны вывернуты при отражении — используем отдельный материал с DoubleSide
  const paintDS = paint.clone(); paintDS.side = THREE.DoubleSide; paintDS.onBeforeCompile = paint.onBeforeCompile; paintDS.customProgramCacheKey = paint.customProgramCacheKey;
  rightSide.material = paintDS; leftSide.material = paintDS;
  cab.add(leftSide, rightSide);

  // передняя панель: от капота (hoodY) до лобового стекла
  const front = new GeoBuilder();
  const noseY0 = hoodY;
  // капот/облицовка над решёткой и под стеклом
  front.add(roundedBox(W - 0.12, winBot - 0.06 - noseY0, 0.22, C.r * 0.8), 0, (winBot - 0.06 + noseY0) / 2, zf - 0.1);
  // верхняя часть над лобовым стеклом (козырёк)
  const visor = new THREE.Mesh(roundedBox(W - 0.18, C.roof === 'flat' ? 0.2 : 0.3, 0.42, 0.08), paint);
  visor.position.set(0, gTop + 0.12, zf - 0.25);
  visor.rotation.x = -0.12;
  cab.add(visor);
  // крыша
  const roofLen = L - 0.28;
  const roofH = C.roofY - gTop;
  const roof = new THREE.Mesh(C.roof === 'flat' ? roundedBox(W - 0.12, roofH, roofLen, 0.07) : pillowBox(W - 0.1, roofH * 2, roofLen, 0.1, C.bulge * 1.5, 8), paint);
  if (C.roof !== 'flat') roof.scale.y = 0.5;
  roof.position.set(0, gTop + roofH / 2, zb + roofLen / 2 + 0.12);
  cab.add(roof);
  // аэродинамический обтекатель крыши и боковые дефлекторы
  if (C.roof !== 'flat') {
    const defl = new THREE.Mesh(roundedBox(W - 0.3, 0.5, 0.9, 0.2), paint);
    defl.position.set(0, C.roofY + 0.12, zb + 0.6);
    defl.rotation.x = 0.28;
    cab.add(defl);
  } else {
    const bar = new THREE.Mesh(roundedBox(1.9, 0.1, 0.12, 0.03), black);
    bar.position.set(0, C.roofY + 0.07, zf - 0.5);
    cab.add(bar);
  }
  for (const side of [-1, 1]) {
    const d = new THREE.Mesh(roundedBox(0.05, 1.5, 0.7, 0.02), paintPlain);
    d.position.set(side * (W / 2 + 0.02), 2.45, zb - 0.3);
    d.rotation.y = side * 0.12;
    cab.add(d);
  }
  // задняя стенка кабины
  const back = new THREE.Mesh(roundedBox(W - 0.1, gTop - sillY + roofH, 0.12, 0.05), paintPlain);
  back.position.set(0, (gTop + roofH + sillY) / 2, zb + 0.05);
  cab.add(back);
  // пол кабины (под кабиной виден снаружи)
  const floor = new THREE.Mesh(box(W - 0.2, 0.06, L - 0.3), black);
  floor.position.set(0, sillY - 0.03, (zb + zf) / 2);
  cab.add(floor);

  // ---------- лобовое стекло
  const glassZ0 = zf - 0.03, glassZ1 = zf - 0.03 - C.slopeF * (wsTop - winBot);
  const wsW = W - 0.3;
  const wsH = wsTop - winBot;
  const wsGeo = new THREE.BufferGeometry();
  {
    // слегка выгнутое стекло: сетка 8x4 с выгибом вперёд
    const nx = 10, ny = 4;
    const pos = [], idx = [], uv2 = [];
    for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) {
      const u = i / nx, v = j / ny;
      const x = (u - 0.5) * wsW;
      const y = winBot + v * wsH;
      const bow = (1 - Math.pow((u - 0.5) * 2, 2)) * 0.05 * (C.roof === 'karst' ? 0.3 : 1);
      const z = lerp(glassZ0, glassZ1, v) + bow - 0.02;
      pos.push(x, y, z); uv2.push(u, v);
    }
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1;
      idx.push(a, b, d, a, d, c);
    }
    wsGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    wsGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uv2, 2));
    wsGeo.setIndex(idx);
    wsGeo.computeVertexNormals();
  }
  const ws = new THREE.Mesh(wsGeo, glass);
  ws.renderOrder = 2;
  cab.add(ws);
  // резиновая рамка стекла
  const frameGeo = new GeoBuilder();
  frameGeo.add(roundedBox(wsW + 0.1, 0.07, 0.12, 0.02), 0, winBot - 0.01, glassZ0);
  frameGeo.add(roundedBox(wsW + 0.1, 0.07, 0.12, 0.02), 0, wsTop + 0.0, glassZ1);
  for (const side of [-1, 1]) {
    const post = roundedBox(0.16, wsH + 0.1, 0.2, 0.04);
    const g2 = post.clone();
    const m = new THREE.Matrix4().makeRotationX(-Math.atan2(glassZ0 - glassZ1, wsH) * -1);
    frameGeo.addMatrix(g2, new THREE.Matrix4().makeTranslation(side * (wsW / 2 + 0.03), (winBot + wsTop) / 2, (glassZ0 + glassZ1) / 2).multiply(new THREE.Matrix4().makeRotationX(Math.atan2(glassZ1 - glassZ0, wsH))));
  }
  cab.add(new THREE.Mesh(frameGeo.build(), black));

  // ---------- боковые стёкла, двери
  const doorZ0 = archC.z + 0.45, doorZ1 = zf - 0.12; // дверь над аркой — смещаем окно назад от стойки
  for (const side of [-1, 1]) {
    const wx = side * (W / 2 + 0.005);
    // окно двери
    const winLen = Math.min(1.05, doorZ1 - doorZ0 + 0.3);
    const wz0 = zf - 0.2 - winLen, wz1 = zf - 0.2;
    const winY0 = winBot + 0.02, winY1 = wsTop - 0.04;
    const sw = new THREE.Mesh(plane(winLen, winY1 - winY0), glassDark);
    sw.rotation.y = side > 0 ? Math.PI / 2 : -Math.PI / 2;
    sw.position.set(wx, (winY0 + winY1) / 2, (wz0 + wz1) / 2);
    sw.renderOrder = 2;
    cab.add(sw);
    // форточка/доп. окно сзади
    const bw0 = wz0 - 0.75, bw1 = wz0 - 0.08;
    const sw2 = new THREE.Mesh(plane(Math.max(0.2, bw1 - bw0), (winY1 - winY0) * 0.8), glassDark);
    sw2.rotation.y = side > 0 ? Math.PI / 2 : -Math.PI / 2;
    sw2.position.set(wx, (winY0 + winY1) / 2 - 0.05, (bw0 + bw1) / 2);
    sw2.renderOrder = 2;
    cab.add(sw2);
    // рамки окон и стойка между ними
    const fr = new GeoBuilder();
    fr.add(box(0.05, winY1 - winY0 + 0.1, 0.06), wx, (winY0 + winY1) / 2, wz1 + 0.02);
    fr.add(box(0.05, winY1 - winY0 + 0.1, 0.06), wx, (winY0 + winY1) / 2, wz0 - 0.04);
    fr.add(box(0.05, 0.06, winLen + 0.1), wx, winY1 + 0.02, (wz0 + wz1) / 2);
    fr.add(box(0.05, 0.06, winLen + 0.1), wx, winY0 - 0.02, (wz0 + wz1) / 2);
    cab.add(new THREE.Mesh(fr.build(), black));
    // панель двери под окном (объём чуть выступает, с выштамповкой)
    const dp = new THREE.Mesh(roundedBox(0.05, winY0 - sillY - 0.05, winLen + 0.25, 0.025), paint);
    dp.position.set(wx + side * 0.01, (winY0 + sillY) / 2 + 0.02, (wz0 + wz1) / 2 + 0.05);
    cab.add(dp);
    // линия стыка двери и ручка
    const dl = new THREE.Mesh(box(0.012, winY1 - sillY + 0.4, 0.014), black);
    dl.position.set(wx + side * 0.035, (winY1 + sillY) / 2 + 0.1, wz0 - 0.16);
    cab.add(dl);
    const handle = new THREE.Mesh(roundedBox(0.04, 0.05, 0.2, 0.02), blackGloss);
    handle.position.set(wx + side * 0.04, winY0 - 0.22, wz0 + 0.1);
    cab.add(handle);
    // подножки
    const st = new GeoBuilder();
    st.add(box(0.26, 0.04, 0.5), side * (W / 2 - 0.13), 0.78, archC.z - 0.72);
    st.add(box(0.26, 0.04, 0.5), side * (W / 2 - 0.13), 0.55, archC.z - 0.72);
    cab.add(new THREE.Mesh(st.build(), alu));
    // зеркала наружные (корпус) — сами отражения в кабине; снаружи — тёмное стекло
    const mir = new THREE.Group();
    const armMat = black;
    const arm = new GeoBuilder();
    arm.add(roundedBox(0.05, 0.06, 0.1, 0.02), 0, 0, 0);
    const upper = new THREE.Group();
    const housing1 = new THREE.Mesh(roundedBox(0.2, 0.46, 0.17, 0.05), blackGloss);
    housing1.position.set(side * 0.34, 0, 0);
    upper.add(housing1);
    const glass1 = new THREE.Mesh(plane(0.16, 0.4), std({ color: 0x8a9aa8, metalness: 1, roughness: 0.05 }));
    glass1.position.set(side * 0.34, 0, -0.088);
    glass1.rotation.y = Math.PI;
    upper.add(glass1);
    const housing2 = new THREE.Mesh(roundedBox(0.2, 0.28, 0.17, 0.05), blackGloss);
    housing2.position.set(side * 0.34, -0.4, 0);
    upper.add(housing2);
    const glass2 = new THREE.Mesh(plane(0.16, 0.22), std({ color: 0x8a9aa8, metalness: 1, roughness: 0.05 }));
    glass2.position.set(side * 0.34, -0.4, -0.088);
    glass2.rotation.y = Math.PI;
    upper.add(glass2);
    // кронштейны
    const br = new GeoBuilder();
    br.add(roundedBox(0.4, 0.05, 0.1, 0.02), side * 0.17, 0.12, 0.0);
    br.add(roundedBox(0.4, 0.05, 0.1, 0.02), side * 0.17, -0.34, 0.0);
    upper.add(new THREE.Mesh(br.build(), armMat));
    upper.position.set(side * (W / 2 + 0.02), winY1 - 0.12, zf - 0.12);
    upper.rotation.y = side * -0.05;
    cab.add(upper);
    // поворотник на зеркале
    const mi = new THREE.Mesh(roundedBox(0.16, 0.04, 0.02, 0.01), std({ color: 0x3a2006, emissive: 0xff8a10, emissiveIntensity: 0 }));
    mi.position.set(side * 0.34, -0.16, 0.09);
    upper.add(mi);
    if (!cab.userData.mirrorInd) cab.userData.mirrorInd = [];
    cab.userData.mirrorInd.push(mi.material);
  }

  // ---------- передок: решётка, фары, бампер
  const faceZ = zf + 0.03;
  const grilleTop = winBot - 0.16, grilleBot = hoodY + 0.32;
  const grilleW = def.id === 'karst' ? 1.9 : def.id === 'nordvik' ? 1.7 : 1.78;
  const grille = new THREE.Mesh(roundedBox(grilleW, grilleTop - grilleBot + 0.5, 0.1, 0.06), blackGloss);
  grille.position.set(0, (grilleTop + grilleBot - 0.3) / 2, faceZ - 0.06);
  cab.add(grille);
  const meshG = new THREE.Mesh(plane(grilleW * 0.94, grilleTop - grilleBot + 0.42), grilleMat);
  meshG.position.set(0, (grilleTop + grilleBot - 0.3) / 2, faceZ);
  cab.add(meshG);
  // горизонтальные планки
  const slats = new GeoBuilder();
  const nSlats = def.id === 'karst' ? 4 : def.id === 'nordvik' ? 6 : 5;
  for (let i = 0; i < nSlats; i++) {
    const y = lerp(grilleBot - 0.12, grilleTop - 0.05, i / (nSlats - 1));
    slats.add(roundedBox(grilleW * 0.92, 0.045, 0.05, 0.015), 0, y, faceZ + 0.02);
  }
  cab.add(new THREE.Mesh(slats.build(), def.id === 'karst' ? black : chrome));
  // логотип — оригинальная эмблема (щит с буквой)
  const logoTex = makeLogoTexture(def.brand);
  const logo = new THREE.Mesh(plane(0.42, 0.13), new THREE.MeshBasicMaterial({ map: logoTex, transparent: true, color: 0xffffff }));
  logo.position.set(0, grilleTop + 0.12, faceZ + 0.012);
  cab.add(logo);
  // фары
  const lamps = [];
  const lampStyle = def.id === 'karst' ? 'angle' : def.id === 'nordvik' ? 'nordvik' : 'vela';
  for (const side of [-1, 1]) {
    const lu = headlampUnit(assets, 0.42, 0.26, lampStyle);
    lu.position.set(side * (W / 2 - 0.36), hoodY + 0.06, faceZ + 0.0);
    lu.rotation.y = side * 0.14;
    cab.add(lu);
    lamps.push(lu);
    // ПТФ в бампере
    const fog = new THREE.Mesh(roundedBox(0.3, 0.1, 0.05, 0.03), std({ color: 0xffffff, emissive: 0xfff0d0, emissiveIntensity: 0 }));
    fog.position.set(side * (W / 2 - 0.4), hoodY - 0.25, zf + 0.16);
    cab.add(fog);
    if (!cab.userData.fogs) cab.userData.fogs = [];
    cab.userData.fogs.push(fog.material);
  }
  // LED-полоса под стеклом (VELA/NORDVIK)
  let lightBar = null;
  if (def.id !== 'karst') {
    lightBar = new THREE.Mesh(roundedBox(W - 0.5, 0.035, 0.04, 0.015), std({ color: 0xffffff, emissive: 0xf4f8ff, emissiveIntensity: 2.0 }));
    lightBar.position.set(0, winBot - 0.1, faceZ + 0.03);
    cab.add(lightBar);
  }
  // номерной знак
  const plate = new THREE.Mesh(plane(0.52, 0.11), std({ map: T.plate, roughness: 0.5 }));
  plate.position.set(0, hoodY - 0.24, zf + 0.165);
  cab.add(plate);
  // буксировочные проушины, дефлекторы
  const tow = new GeoBuilder();
  tow.add(box(0.12, 0.12, 0.12), -0.55, hoodY - 0.4, zf + 0.05);
  tow.add(box(0.12, 0.12, 0.12), 0.55, hoodY - 0.4, zf + 0.05);
  cab.add(new THREE.Mesh(tow.build(), black));
  // противосолнечный козырёк с подсветкой
  const visorLights = [];
  if (C.roof !== 'flat') {
    for (const sx2 of [-0.85, 0, 0.85]) {
      const vl = new THREE.Mesh(roundedBox(0.2, 0.07, 0.06, 0.02), std({ color: 0xffffff, emissive: 0xfff4dc, emissiveIntensity: 0.0 }));
      vl.position.set(sx2, gTop + 0.2, zf - 0.03);
      cab.add(vl);
      visorLights.push(vl);
    }
  }

  // ---------- дворники
  const wipers = new THREE.Group();
  const wiperArms = [];
  for (const side of [1, -1]) {
    const piv = new THREE.Group();
    piv.position.set(side * 0.72, winBot + 0.03, glassZ0 + 0.03);
    const arm = new THREE.Group();
    const armM = new THREE.Mesh(roundedBox(0.025, 0.6, 0.02, 0.008), black);
    armM.position.y = 0.3;
    arm.add(armM);
    const blade = new THREE.Mesh(roundedBox(0.03, 0.55, 0.03, 0.01), rubber);
    blade.position.set(0.02, 0.42, 0.012);
    arm.add(blade);
    piv.add(arm);
    piv.rotation.x = -0.12;
    wipers.add(piv);
    wiperArms.push({ piv, arm, side });
  }
  cab.add(wipers);

  // ---------- комплектация гаража
  const extras = buildExtras(assets, def, custom, { cab, zf, W, hoodY, C });

  // ---------- грязь и мелкие детали
  const mudTex = T.mud;
  // брызговики за передними колёсами
  for (const side of [-1, 1]) {
    const mg = new THREE.Mesh(plane(0.42, 0.42), std({ color: 0x0c0c0d, roughness: 0.95, side: THREE.DoubleSide }));
    mg.position.set(side * (W / 2 - 0.22), 0.32, archC.z - archC.r - 0.02);
    mg.rotation.y = Math.PI / 2;
    g.add(mg);
  }
  // антенны на крыше
  const ant = new GeoBuilder();
  ant.add(cyl(0.008, 0.012, 0.7, 5), -0.9, C.roofY + 0.55, zf - 0.6);
  ant.add(sphere(0.03, 6, 4), -0.9, C.roofY + 0.2, zf - 0.6);
  cab.add(new THREE.Mesh(ant.build(), black));

  // голова водителя (видна снаружи через стекло; в виде из кабины скрыта)
  if (!opts.noDriver) {
    const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.125, 14, 10), std({ color: 0xc99a78, roughness: 0.6 }));
    helmet.scale.set(0.9, 1.1, 1.0);
    helmet.position.set(0.56, 2.27, C.len - 1.22);
    const hair = new THREE.Mesh(new THREE.SphereGeometry(0.13, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), std({ color: 0x2a211b, roughness: 0.9 }));
    hair.position.set(0.56, 2.29, C.len - 1.24);
    const shoulders = new THREE.Mesh(roundedBox(0.5, 0.22, 0.26, 0.1), std({ color: 0x1e2a3a, roughness: 0.95 }));
    shoulders.position.set(0.56, 2.02, C.len - 1.2);
    const dh = new THREE.Group();
    dh.add(helmet, hair, shoulders);
    cab.add(dh);
    g.userData.driverHead = dh;
  }
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  ws.castShadow = false; ws.renderOrder = 3;
  sw_setShadow(g);

  g.userData = {
    def, custom, cab, wheels, steers, wiperArms, lamps, lightBar, visorLights, tailMat, paint, paintPlain, glass,
    extras, hoses, saddleY, saddleZ, zAxF, zAxR, rearZs,
    mirrorInd: cab.userData.mirrorInd, fogs: cab.userData.fogs,
    dims: { W, L, zf, zb, hoodY, sillY, winBot, wsTop, gTop, front: zf + 0.2, rear: zAxR + 1.3 },
  };
  return g;
}

function sw_setShadow(g) {
  // стёкла не отбрасывают тень
  g.traverse((o) => { if (o.isMesh && o.material && o.material.transparent) o.castShadow = false; });
}

function makeLogoTexture(brand) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 160;
  const x = c.getContext('2d');
  x.clearRect(0, 0, 512, 160);
  // эмблема: шеврон в кольце + название
  x.strokeStyle = '#e8edf2'; x.fillStyle = '#e8edf2'; x.lineWidth = 8;
  x.beginPath(); x.arc(70, 80, 52, 0, Math.PI * 2); x.stroke();
  x.beginPath(); x.moveTo(40, 100); x.lineTo(70, 40); x.lineTo(100, 100); x.lineTo(70, 82); x.closePath(); x.fill();
  x.font = 'bold 86px DejaVu Sans, Arial, sans-serif';
  x.textBaseline = 'middle';
  x.fillText(brand, 140, 86);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function buildExtras(assets, def, custom, ctx) {
  const g = new THREE.Group();
  const { cab, zf, W, hoodY, C } = ctx;
  const chrome = std({ color: 0xe6eaee, roughness: 0.14, metalness: 1.0 });
  const black = std({ color: 0x0c0d0f, roughness: 0.5, metalness: 0.3 });
  const out = {};
  // дополнительные фары на крыше и в бампере
  if (custom.extraLights) {
    const eb = new GeoBuilder();
    const lights = [];
    for (const x of [-0.6, -0.2, 0.2, 0.6]) {
      const housing = new THREE.Mesh(cyl(0.1, 0.1, 0.12, 12).rotateX(Math.PI / 2), black);
      housing.position.set(x, C.roofY + (C.roof === 'flat' ? 0.2 : 0.02) + 0.05, zf - 0.25);
      g.add(housing);
      const lens = new THREE.Mesh(new THREE.CircleGeometry(0.085, 14), std({ color: 0xffffff, emissive: 0xfff4dc, emissiveIntensity: 0.0 }));
      lens.position.set(x, housing.position.y, zf - 0.19);
      g.add(lens);
      lights.push(lens);
    }
    out.extraLights = lights;
    // дополнительные «противотуманки» в бампере
    for (const x of [-1.05, 1.05]) {
      const housing = new THREE.Mesh(cyl(0.09, 0.09, 0.1, 12).rotateX(Math.PI / 2), black);
      housing.position.set(x, hoodY - 0.22, zf + 0.2);
      g.add(housing);
      const lens = new THREE.Mesh(new THREE.CircleGeometry(0.075, 12), std({ color: 0xffffff, emissive: 0xfff0d0, emissiveIntensity: 0.0 }));
      lens.position.set(x, hoodY - 0.22, zf + 0.255);
      g.add(lens);
      lights.push(lens);
    }
  }
  // защитная дуга (кенгурятник)
  if (custom.bullbar) {
    const pts = [[-1.1, hoodY - 0.5, zf + 0.32], [-1.2, hoodY + 0.1, zf + 0.4], [-0.9, hoodY + 0.42, zf + 0.42], [0, hoodY + 0.46, zf + 0.42], [0.9, hoodY + 0.42, zf + 0.42], [1.2, hoodY + 0.1, zf + 0.4], [1.1, hoodY - 0.5, zf + 0.32]];
    const bb = new THREE.Mesh(tubeAlong(pts, 0.035, 8, 40), chrome);
    g.add(bb);
    const pts2 = [[-1.1, hoodY - 0.3, zf + 0.36], [0, hoodY - 0.32, zf + 0.4], [1.1, hoodY - 0.3, zf + 0.36]];
    g.add(new THREE.Mesh(tubeAlong(pts2, 0.03, 8, 20), chrome));
  }
  // проблесковые маячки
  if (custom.beacons) {
    out.beacons = [];
    const roofY = C.roofY + (C.roof === 'flat' ? 0.15 : 0.28);
    for (const x of [-0.75, 0.75]) {
      const base = new THREE.Mesh(cyl(0.08, 0.09, 0.05, 12), black);
      base.position.set(x, roofY + 0.02, zf - 0.55);
      g.add(base);
      const dome = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.085, 0.16, 14), std({ color: 0xff8a00, emissive: 0xff7a00, emissiveIntensity: 0.4, transparent: true, opacity: 0.85, roughness: 0.2 }));
      dome.position.set(x, roofY + 0.12, zf - 0.55);
      g.add(dome);
      out.beacons.push(dome.material);
    }
  }
  cab.add(g);
  out.group = g;
  return out;
}

// ----------------------------------------------------------------------------------- полуприцепы
export function buildTrailer(assets, typeId, opts = {}) {
  const M = assets.m, T = assets.tex;
  const def = TRAILERS.find((t) => t.id === typeId) || TRAILERS[0];
  const g = new THREE.Group();
  const W = 2.55;
  const len = def.len;
  const bedY = 1.22; // высота рамы (опорная площадка)
  const frameMat = std({ map: T.metalWorn, color: 0x202226, roughness: 0.7, metalness: 0.3 });
  const alu = std({ color: 0xcfd3d7, roughness: 0.35, metalness: 0.9 });
  const dark = std({ color: 0x101113, roughness: 0.6, metalness: 0.3 });
  const rub = std({ color: 0x0b0b0c, roughness: 0.95 });
  const bodyCol = opts.color != null ? opts.color : 0xd9dde1;
  const paint = patchDirt(std({ color: bodyCol, roughness: 0.5, metalness: 0.25 }), 0.5);
  const res = { wheels: [], tail: [], ind: [] };
  // рама
  const fr = new GeoBuilder();
  for (const sx of [-0.45, 0.45]) fr.add(roundedBox(0.1, 0.26, len - 0.3, 0.02), sx, bedY - 0.13, -len / 2 + 0.15);
  for (let k = 0; k <= 8; k++) fr.add(box(0.9, 0.12, 0.08), 0, bedY - 0.13, -0.3 - k * (len - 0.6) / 8);
  // опорная плита под шкворень (спереди) — идёт в сторону тягача (+Z)
  fr.add(box(2.3, 0.06, 3.2), 0, bedY - 0.02, -1.6);
  // опорные ноги
  for (const sx of [-0.85, 0.85]) { fr.add(roundedBox(0.12, 0.95, 0.14, 0.02), sx, bedY - 0.52, -4.6); fr.add(box(0.22, 0.05, 0.22), sx, bedY - 1.0, -4.6); }
  // задний противоподкатный брус
  fr.add(roundedBox(2.3, 0.16, 0.1, 0.02), 0, 0.5, -len + 0.05);
  fr.add(box(0.12, 0.5, 0.1), -0.9, 0.76, -len + 0.08); fr.add(box(0.12, 0.5, 0.1), 0.9, 0.76, -len + 0.08);
  g.add(new THREE.Mesh(fr.build(), frameMat));
  // оси (три) у задней части
  const zAx = [];
  const axleZ0 = -len + 1.9;
  for (let k = 0; k < def.wheels; k++) zAx.push(axleZ0 + k * 1.31);
  const R = 0.5, TW = 0.3;
  const axg = new GeoBuilder();
  for (const z of zAx) {
    axg.add(cyl(0.1, 0.1, 2.0, 10), 0, R, z, 0, 0, Math.PI / 2);
    axg.add(box(1.8, 0.16, 0.1), 0, R + 0.05, z + 0.25);
    for (const side of [-1, 1]) {
      const pivot = new THREE.Group();
      pivot.position.set(side * (W / 2 - TW / 2 - 0.02), R, z);
      const spin = new THREE.Group();
      pivot.add(spin);
      const w = buildWheel(assets, R, TW, opts.disc || 'alloy', side);
      spin.add(w);
      g.add(pivot);
      res.wheels.push({ pivot, spin, z, side });
      // крыло
      const arc = new THREE.CylinderGeometry(R + 0.09, R + 0.09, 1.2, 12, 1, true, -Math.PI * 0.5, Math.PI);
      const fw = new THREE.Mesh(arc, std({ color: 0x141518, roughness: 0.6, side: THREE.DoubleSide }));
      fw.rotation.z = side > 0 ? -Math.PI / 2 : Math.PI / 2;
      fw.position.set(side * (W / 2 - 0.17), R, z);
      g.add(fw);
    }
  }
  g.add(new THREE.Mesh(axg.build(), frameMat));
  // брызговики
  for (const side of [-1, 1]) {
    const mg = new THREE.Mesh(box(0.6, 0.5, 0.02), rub);
    mg.position.set(side * (W / 2 - 0.33), 0.3, zAx[0] - 0.75);
    g.add(mg);
  }
  // габаритные огни по бокам
  const sideMat = std({ color: 0x3a2006, emissive: 0xff8a10, emissiveIntensity: 0.2 });
  const sb = new GeoBuilder();
  for (let k = 0; k < 5; k++) for (const side of [-1, 1]) sb.add(box(0.03, 0.05, 0.12), side * (W / 2 + 0.01), bedY - 0.14, -1.5 - k * (len - 3) / 4);
  const sm = new THREE.Mesh(sb.build(), sideMat);
  g.add(sm);
  res.sideMarker = sideMat;
  // задние фонари
  const tailMat = std({ color: 0x3a0505, emissive: 0xff1a10, emissiveIntensity: 0.1, roughness: 0.3 });
  const indL = std({ color: 0x3a2006, emissive: 0xff8a10, emissiveIntensity: 0 });
  const indR = std({ color: 0x3a2006, emissive: 0xff8a10, emissiveIntensity: 0 });
  const revMat = std({ color: 0x2a2a2a, emissive: 0xffffff, emissiveIntensity: 0 });
  for (const side of [-1, 1]) {
    const housing = new THREE.Mesh(roundedBox(0.5, 0.14, 0.06, 0.02), dark);
    housing.position.set(side * 0.98, 0.85, -len - 0.02);
    g.add(housing);
    const t1 = new THREE.Mesh(box(0.18, 0.1, 0.02), tailMat);
    t1.position.set(side * 0.82, 0.85, -len - 0.06); g.add(t1);
    const t2 = new THREE.Mesh(box(0.1, 0.1, 0.02), side < 0 ? indL : indR);
    t2.position.set(side * 1.02, 0.85, -len - 0.06); g.add(t2);
    const t3 = new THREE.Mesh(box(0.12, 0.1, 0.02), revMat);
    t3.position.set(side * 1.16, 0.85, -len - 0.06); g.add(t3);
    // треугольники и светоотражатели
    const tri = new THREE.Mesh(new THREE.CircleGeometry(0.1, 3), std({ color: 0xb01812, roughness: 0.4, emissive: 0x300000 }));
    tri.position.set(side * 0.6, 0.9, -len - 0.03);
    tri.rotation.z = Math.PI;
    g.add(tri);
  }
  res.tailMat = tailMat; res.indL = indL; res.indR = indR; res.revMat = revMat;
  // полоса светоотражающей плёнки сзади
  const stripe = new THREE.Mesh(box(2.4, 0.08, 0.02), std({ color: 0xa8141a, roughness: 0.35, emissive: 0x200000 }));
  stripe.position.set(0, bedY + 0.02, -len - 0.03);
  if (typeId !== 'tanker') g.add(stripe);

  // ------------- кузов по типу
  const H = 2.85; // высота тента
  if (typeId === 'curtain') {
    const tarpMat = std({ map: T.tarp, normalMap: T.tarpN, color: opts.color != null ? opts.color : 0x2a3a55, roughness: 0.85, metalness: 0.0 });
    tarpMat.map.repeat.set(6, 1); tarpMat.normalMap.repeat.set(6, 1);
    tarpMat.map.wrapS = tarpMat.map.wrapT = THREE.RepeatWrapping;
    // тент: боковины со складками (волнистая поверхность)
    const bl = len - 0.4;
    for (const side of [-1, 1]) {
      const pg = new THREE.PlaneGeometry(bl, H, Math.floor(bl * 4), 6);
      const pos = pg.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i), y = pos.getY(i);
        const fold = Math.sin(x * 3.1) * 0.012 + Math.sin(x * 7.3 + y * 2) * 0.006 + Math.sin(x * 1.3) * 0.02;
        pos.setZ(i, fold + Math.sin((y / H + 0.5) * Math.PI) * 0.03);
      }
      pg.computeVertexNormals();
      const pm = new THREE.Mesh(pg, tarpMat);
      pm.rotation.y = side > 0 ? Math.PI / 2 : -Math.PI / 2;
      pm.position.set(side * (W / 2 - 0.02), bedY + H / 2, -len / 2);
      g.add(pm);
    }
    // крыша тента (слегка выпуклая)
    const rg = new THREE.PlaneGeometry(bl, W, 20, 4);
    const rp = rg.attributes.position;
    for (let i = 0; i < rp.count; i++) rp.setZ(i, (1 - Math.pow(rp.getY(i) / (W / 2), 2)) * 0.05);
    rg.computeVertexNormals();
    const roof = new THREE.Mesh(rg, tarpMat);
    roof.rotation.x = -Math.PI / 2;
    roof.position.set(0, bedY + H, -len / 2);
    g.add(roof);
    // передняя стенка
    const fw = new THREE.Mesh(roundedBox(W, H, 0.06, 0.02), paint);
    fw.position.set(0, bedY + H / 2, -0.22);
    g.add(fw);
    // задние ворота
    const doorG = new GeoBuilder();
    for (const sx of [-0.6, 0.6]) {
      doorG.add(roundedBox(1.18, H, 0.06, 0.02), sx, bedY + H / 2, -len + 0.1);
    }
    g.add(new THREE.Mesh(doorG.build(), std({ map: T.metalCorr, normalMap: T.metalCorrN, color: 0xdfe3e7, roughness: 0.45, metalness: 0.5 })));
    // стойка-каркас, ремни, люверсы
    const trim = new GeoBuilder();
    for (const sx of [-1, 1]) {
      trim.add(box(0.06, 0.1, len), sx * (W / 2 + 0.0), bedY + 0.03, -len / 2);
      trim.add(box(0.06, 0.08, len), sx * (W / 2 + 0.0), bedY + H - 0.02, -len / 2);
      trim.add(box(0.1, H + 0.1, 0.1), sx * (W / 2 - 0.02), bedY + H / 2, -len + 0.08);
      trim.add(box(0.1, H + 0.1, 0.1), sx * (W / 2 - 0.02), bedY + H / 2, -0.15);
    }
    g.add(new THREE.Mesh(trim.build(), alu));
    const buckles = new GeoBuilder();
    for (let k = 0; k < 22; k++) for (const side of [-1, 1]) buckles.add(box(0.04, 0.07, 0.05), side * (W / 2 + 0.03), bedY + 0.1, -0.6 - k * (len - 1.2) / 21);
    g.add(new THREE.Mesh(buckles.build(), alu));
    // баннер с названием (оригинальная ливрея)
    const banner = new THREE.Mesh(plane(3.2, 0.8), std({ map: T.logo, transparent: true, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -2 }));
    for (const side of [-1, 1]) {
      const b = banner.clone();
      b.rotation.y = side > 0 ? Math.PI / 2 : -Math.PI / 2;
      b.position.set(side * (W / 2 + 0.06), bedY + H * 0.55, -len * 0.5);
      g.add(b);
    }
    const rearLogo = new THREE.Mesh(plane(1.3, 0.34), std({ map: T.logo, transparent: true, roughness: 0.8 }));
    rearLogo.position.set(0, bedY + H * 0.55, -len + 0.04);
    rearLogo.rotation.y = Math.PI;
    g.add(rearLogo);
    res.load = { type: 'curtain', mass: 18000 };
  } else if (typeId === 'tanker') {
    const r = 1.18, tl = len - 1.3;
    const tankGeo = new THREE.CapsuleGeometry(r, tl - 2 * r + 0.6, 10, 24);
    tankGeo.rotateX(Math.PI / 2);
    tankGeo.scale(1.0, 0.94, 1);
    const tm = new THREE.Mesh(tankGeo, std({ color: 0xd8dde2, metalness: 0.9, roughness: 0.3 }));
    tm.position.set(0, bedY + r + 0.08, -len / 2);
    g.add(tm);
    const bands = new GeoBuilder();
    for (let k = 0; k < 4; k++) bands.add(new THREE.TorusGeometry(r + 0.012, 0.03, 6, 28), 0, bedY + r + 0.08, -len * 0.2 - k * len * 0.2, 0, 0, 0, 1, 0.94, 1);
    g.add(new THREE.Mesh(bands.build(), alu));
    // люки, лестница, ящики, надпись «огнеопасно»
    const hats = new GeoBuilder();
    for (let k = 0; k < 3; k++) hats.add(cyl(0.3, 0.3, 0.18, 14), 0, bedY + r * 1.94 + 0.14, -len * 0.3 - k * len * 0.2);
    g.add(new THREE.Mesh(hats.build(), alu));
    const walkway = new THREE.Mesh(box(0.7, 0.04, len * 0.7), std({ map: T.metalWorn, color: 0x9aa0a6, metalness: 0.7, roughness: 0.5 }));
    walkway.position.set(0, bedY + r * 1.94 + 0.02, -len / 2);
    g.add(walkway);
    const lad = new GeoBuilder();
    for (let y = 0.9; y < bedY + r * 1.9; y += 0.3) lad.add(box(0.4, 0.03, 0.03), 0.5, y, -len + 0.35);
    lad.add(box(0.03, 2.9, 0.03), 0.28, bedY + 0.5, -len + 0.35); lad.add(box(0.03, 2.9, 0.03), 0.72, bedY + 0.5, -len + 0.35);
    g.add(new THREE.Mesh(lad.build(), alu));
    // «нефтебаза»: оранжевые таблички знака опасности
    const placard = std({ color: 0xd96a10, roughness: 0.5 });
    for (const side of [-1, 1]) {
      const p = new THREE.Mesh(plane(0.4, 0.3), placard);
      p.rotation.y = side > 0 ? Math.PI / 2 : -Math.PI / 2;
      p.position.set(side * (r + 0.02), bedY + r, -len * 0.5);
      g.add(p);
    }
    const rear = new THREE.Mesh(plane(0.6, 0.45), placard);
    rear.position.set(0, bedY + r, -len + 0.02);
    rear.rotation.y = Math.PI;
    g.add(rear);
    const boxes = new GeoBuilder();
    boxes.add(roundedBox(0.5, 0.6, 1.4, 0.04), 0.95, 0.85, -len * 0.45);
    boxes.add(roundedBox(0.5, 0.6, 1.4, 0.04), -0.95, 0.85, -len * 0.45);
    g.add(new THREE.Mesh(boxes.build(), alu));
    res.load = { type: 'tanker', mass: 24000 };
  } else if (typeId === 'container') {
    const cl = 12.19, ch = 2.59;
    const cont = new THREE.Mesh(box(2.44, ch, cl), std({ map: T.metalCorr, normalMap: T.metalCorrN, color: opts.containerColor != null ? opts.containerColor : 0xa8432e, roughness: 0.6, metalness: 0.35 }));
    cont.position.set(0, bedY + 0.12 + ch / 2, -len / 2 + 0.1);
    g.add(cont);
    // угловой каркас и двери
    const cg = new GeoBuilder();
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) cg.add(box(0.16, ch + 0.04, 0.16), sx * 1.14, bedY + 0.12 + ch / 2, -len / 2 + 0.1 + sz * (cl / 2 - 0.07));
    for (const yy of [bedY + 0.16, bedY + 0.08 + ch]) for (const side of [-1, 1]) cg.add(box(0.14, 0.16, cl), side * 1.15, yy, -len / 2 + 0.1);
    g.add(new THREE.Mesh(cg.build(), std({ color: opts.containerColor != null ? opts.containerColor : 0x8a3a2a, roughness: 0.6, metalness: 0.4 })));
    // двери и запоры
    const locks = new GeoBuilder();
    for (const x of [-0.9, -0.35, 0.35, 0.9]) locks.add(cyl(0.025, 0.025, ch - 0.3, 6), x, bedY + 0.12 + ch / 2, -len / 2 + 0.1 - cl / 2 - 0.03);
    g.add(new THREE.Mesh(locks.build(), alu));
    const dl = new THREE.Mesh(box(0.02, ch - 0.1, 0.02), dark);
    dl.position.set(0, bedY + 0.12 + ch / 2, -len / 2 + 0.1 - cl / 2 - 0.02);
    g.add(dl);
    const logo = new THREE.Mesh(plane(4.0, 1.0), std({ map: T.logo, transparent: true, roughness: 0.7 }));
    for (const side of [-1, 1]) {
      const l = logo.clone();
      l.rotation.y = side > 0 ? Math.PI / 2 : -Math.PI / 2;
      l.position.set(side * 1.23, bedY + ch * 0.6, -len * 0.5);
      g.add(l);
    }
    res.load = { type: 'container', mass: 22000 };
  } else {
    // низкорамная платформа: передний «гусак» и пониженная грузовая площадка
    const lowY = bedY - 0.35;
    const deck = new THREE.Mesh(roundedBox(2.5, 0.24, len - 3.6, 0.03), std({ map: T.wood, color: 0x9a8a74, roughness: 0.85 }));
    deck.position.set(0, lowY, -3.4 - (len - 3.6) / 2);
    g.add(deck);
    const gooseneck = new THREE.Mesh(roundedBox(2.5, 0.4, 3.4, 0.04), paint);
    gooseneck.position.set(0, bedY + 0.2, -1.75);
    g.add(gooseneck);
    // аппарели сзади (подняты)
    const ramps = new GeoBuilder();
    for (const sx of [-0.75, 0.75]) ramps.add(roundedBox(1.1, 2.2, 0.14, 0.03), sx, lowY + 1.05, -len + 0.15);
    g.add(new THREE.Mesh(ramps.build(), std({ map: T.metalWorn, color: 0x4a4f56, roughness: 0.6, metalness: 0.6 })));
    // стойки по краям, цепи, крепления
    const st = new GeoBuilder();
    for (let k = 0; k < 6; k++) for (const side of [-1, 1]) st.add(box(0.1, 0.5, 0.1), side * 1.2, lowY + 0.37, -4.0 - k * 1.5);
    g.add(new THREE.Mesh(st.build(), std({ map: T.metalWorn, color: 0x3a3d42, roughness: 0.7, metalness: 0.5 })));
    // колёса прицепа уходят выше: платформа ниже осей -> колёса стоят за площадкой
    res.load = { type: 'flatbed', mass: 9000 };
  }
  // задний номер
  const plate = new THREE.Mesh(plane(0.52, 0.11), std({ map: T.plate, roughness: 0.5 }));
  plate.position.set(0, 0.6, -len - 0.05);
  plate.rotation.y = Math.PI;
  g.add(plate);
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  g.userData = { def, len, bedY, res };
  return g;
}
