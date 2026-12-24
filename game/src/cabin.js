// Кабина: интерьер трёх тягачей, приборы, навигатор, руль с руками водителя, зеркала.
// Камера водителя строится строго по ТЗ: на уровне глаз, на продольной оси кресла, прямо за центром руля.
import * as THREE from '../lib/three.module.min.js';
import { GeoBuilder, roundedBox, pillowBox, tubeAlong, box, cyl, sphere, plane, enableShadows } from './geo.js';
import { clamp, lerp, damp, TAU } from './util.js';

export const CABIN_L = 1; // слой: интерьер виден только основной камере

// Параметры посадки для каждого тягача. Всё — в системе координат кабины (x влево, z вперёд от задней стенки, y от земли).
export const CABIN_SPECS = {
  vela: {
    seatX: 0.56, eyeY: 2.36, eyeZ: 1.30, wheelX: 0.56, wheelY: 2.08, wheelZ: 1.80, wheelR: 0.235, wheelTilt: 26,
    dashTop: 1.86, dashFrontZ: 2.12, wsBotY: 1.74, wsBotZ: 2.27, wsTopY: 2.5, wsTopZ: 2.23, floorY: 1.1, roofY: 2.66,
    width: 2.44, depth: 2.38, dashStyle: 'wrap', trim: 0x9aa3ad, dial: 'dual', screen: 'landscape', headliner: 0x5b5f66,
  },
  karst: {
    seatX: 0.57, eyeY: 2.46, eyeZ: 1.20, wheelX: 0.57, wheelY: 2.05, wheelZ: 1.67, wheelR: 0.25, wheelTilt: 33,
    dashTop: 1.95, dashFrontZ: 1.92, wsBotY: 1.82, wsBotZ: 2.03, wsTopY: 2.42, wsTopZ: 1.99, floorY: 1.12, roofY: 2.78,
    width: 2.46, depth: 2.08, dashStyle: 'flat', trim: 0x4d5054, dial: 'classic', screen: 'portrait', headliner: 0x3f4042,
  },
  nordvik: {
    seatX: 0.57, eyeY: 2.40, eyeZ: 1.50, wheelX: 0.57, wheelY: 2.14, wheelZ: 2.04, wheelR: 0.228, wheelTilt: 22,
    dashTop: 1.90, dashFrontZ: 2.4, wsBotY: 1.78, wsBotZ: 2.5, wsTopY: 2.56, wsTopZ: 2.42, floorY: 1.1, roofY: 2.72,
    width: 2.46, depth: 2.62, dashStyle: 'wide', trim: 0xb9a98e, dial: 'digital', screen: 'wide', headliner: 0x6a665e,
  },
};

const std = (o) => new THREE.MeshStandardMaterial(o);

export class Cabin {
  constructor(game, assets, truckDef, custom) {
    this.game = game;
    this.assets = assets;
    this.def = truckDef;
    this.spec = CABIN_SPECS[truckDef.id];
    this.custom = custom;
    this.group = new THREE.Group();       // крепится к кабине тягача
    this.camLocal = new THREE.Vector3(); // положение камеры в системе кабины
    this.lookLocal = new THREE.Vector3();
    this.yaw = 0; this.pitch = 0; this.yawT = 0; this.pitchT = 0;
    this.zoom = 1; this.zoomT = 1;
    this.eyeOffset = new THREE.Vector3();
    this.visible = false;
    this.sway = new THREE.Vector3();
    this.wiperPhase = 0;
    this.blinkPhase = 0;
    this.build();
  }

  build() {
    const S = this.spec, T = this.assets.tex, M = this.assets.m;
    const g = this.group;
    const W = S.width, hw = W / 2;
    const style = this.def.id;
    const interiorColor = this.custom.interiorColor != null ? this.custom.interiorColor : 0x2a2d33;
    const plastic = std({ map: T.plastic, normalMap: T.plasticN, color: new THREE.Color(interiorColor).multiplyScalar(2.2), roughness: 0.82, metalness: 0.05, normalScale: new THREE.Vector2(0.6, 0.6) });
    const plasticDark = std({ map: T.plastic, normalMap: T.plasticN, color: 0x8a8d92, roughness: 0.8 });
    const trimMat = std({ color: S.trim, roughness: style === 'nordvik' ? 0.55 : 0.4, metalness: style === 'nordvik' ? 0.05 : 0.85, map: style === 'nordvik' ? T.wood : null });
    const rubber = std({ color: 0x0b0b0c, roughness: 0.9 });
    const fabric = std({ map: T.leather, color: 0x6b6f76, roughness: 1.0 });
    const leather = std({ map: T.leather, normalMap: T.leatherN, roughness: 0.62, color: 0xffffff, normalScale: new THREE.Vector2(1.2, 1.2) });
    const chrome = std({ color: 0xe4e8ec, roughness: 0.18, metalness: 1.0 });
    const headliner = std({ color: S.headliner, roughness: 1.0 });
    this.mats = { plastic, plasticDark, trimMat, rubber, fabric, leather, chrome, headliner };

    const zf = S.depth;          // передняя плоскость кабины
    const zb = 0.0;
    const wsTilt = Math.atan2(S.wsTopZ - S.wsBotZ, S.wsTopY - S.wsBotY); // наклон стекла

    // ---------- лобовое стекло (прозрачное, с лёгким тонированием и отражением неба)
    {
      const dy = S.wsTopY - S.wsBotY, dz = S.wsTopZ - S.wsBotZ;
      const L = Math.hypot(dy, dz);
      const wsMat = new THREE.MeshPhysicalMaterial({ color: 0xcfdde8, transparent: true, opacity: 0.12, roughness: 0.04, metalness: 0.0, envMapIntensity: 1.0, depthWrite: false, side: THREE.DoubleSide });
      const ws = new THREE.Mesh(plane(W - 0.42, L), wsMat);
      ws.position.set(0, (S.wsTopY + S.wsBotY) / 2, (S.wsTopZ + S.wsBotZ) / 2);
      ws.rotation.x = Math.atan2(dz, dy);
      ws.renderOrder = 5;
      g.add(ws);
      this.windshield = ws;
    }

    // ---------- пол и центральный тоннель
    const floor = new THREE.Mesh(roundedBox(W - 0.12, 0.06, zf - 0.1, 0.02), std({ map: T.plastic, color: 0x4a4d52, roughness: 1.0 }));
    floor.position.set(0, S.floorY, zf / 2);
    g.add(floor);
    const tunnel = new THREE.Mesh(roundedBox(0.5, 0.34, zf - 1.0, 0.08), plasticDark);
    tunnel.position.set(0, S.floorY + 0.15, zf / 2 - 0.2);
    g.add(tunnel);

    // ---------- передняя панель (торпедо)
    const dash = new THREE.Group();
    g.add(dash);
    const dW = W - 0.16;
    const dz0 = S.dashFrontZ;          // передний край (у стекла)
    const dashDepth = style === 'karst' ? 0.78 : style === 'nordvik' ? 0.8 : 0.66;
    const dashLen = dz0 - dashDepth;   // задний край (к водителю)
    // основной корпус: экструзия бокового профиля по ширине
    const prof = [];
    const yF = S.wsBotY + 0.02, yR = S.dashTop - 0.2;
    prof.push([dz0 + 0.1, S.floorY + 0.1]);
    prof.push([dz0 + 0.1, yF + 0.06]);
    prof.push([dz0 - 0.02, yF + 0.09]);
    if (style === 'wrap' || style === 'wide') {
      // плавный скат к водителю с «полкой»
      prof.push([dz0 - 0.28, S.dashTop + 0.03]);
      prof.push([dashLen + 0.1, S.dashTop]);
      prof.push([dashLen - 0.04, S.dashTop - 0.06]);
    } else {
      prof.push([dz0 - 0.05, S.dashTop]);
      prof.push([dashLen + 0.02, S.dashTop]);
      prof.push([dashLen, S.dashTop - 0.04]);
    }
    prof.push([dashLen, yR]);
    prof.push([dashLen + 0.1, yR - 0.12]);
    prof.push([dz0 - 0.3, S.floorY + 0.1]);
    const shape = new THREE.Shape(prof.map((p) => new THREE.Vector2(p[0], p[1])));
    const dg = new THREE.ExtrudeGeometry(shape, { depth: dW, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.04, bevelSegments: 4, curveSegments: 4 });
    // профиль: x=глубина (z машины), y=вверх, экструзия по z -> повёрнем: rotateY(-90°): (x,y,z)->(-z,y,x)
    dg.rotateY(-Math.PI / 2);
    dg.translate(dW / 2, 0, 0); // теперь глубина по X (ширина), профиль: x_проф -> +Z машины
    // UV: растянуть по пластику
    const duv = dg.attributes.uv;
    for (let i = 0; i < duv.count; i++) duv.setXY(i, duv.getX(i) * 2.0, duv.getY(i) * 2.0);
    const dashMesh = new THREE.Mesh(dg, plastic);
    dash.add(dashMesh);
    // декоративная вставка поперёк панели
    const trimY = yR + 0.1;
    const trimZ = dashLen + 0.02;
    const trimLen = style === 'wide' ? dW - 0.3 : style === 'wrap' ? 1.9 : dW - 0.5;
    const trim = new THREE.Mesh(roundedBox(trimLen, style === 'wide' ? 0.1 : 0.07, 0.03, 0.01), trimMat);
    trim.position.set(style === 'wrap' ? -0.15 : 0, trimY, trimZ - 0.04);
    dash.add(trim);
    // дефлекторы обдува лобового стекла у основания
    const dv = new GeoBuilder();
    for (let i = 0; i < 3; i++) dv.add(roundedBox(0.5, 0.025, 0.1, 0.01), -0.8 + i * 0.8, yF + 0.1, dz0 - 0.06);
    dash.add(new THREE.Mesh(dv.build(), rubber));
    this.buildVents(dash, dashLen, trimY - 0.12, style);
    this.buildDashButtons(dash, dashLen, yR - 0.2, style);
    // вещевая полка/ящик у пассажира
    const glove = new THREE.Mesh(roundedBox(0.7, 0.24, 0.05, 0.02), plasticDark);
    glove.position.set(-0.72, yR - 0.22, dashLen + 0.02);
    dash.add(glove);

    // ---------- щиток приборов (перед водителем)
    this.cluster = new THREE.Group();
    g.add(this.cluster);
    const clW = style === 'karst' ? 0.56 : style === 'nordvik' ? 0.78 : 0.66;
    const clH = style === 'karst' ? 0.26 : 0.25;
    const clZ = dashLen + 0.22;
    const clY = S.dashTop + 0.08;
    this.cluster.position.set(S.seatX, clY, clZ);
    this.cluster.rotation.x = -0.32; // слегка наклонён к водителю
    // козырёк щитка
    const hoodG = new GeoBuilder();
    hoodG.add(roundedBox(clW + 0.14, 0.04, 0.3, 0.02), 0, clH / 2 + 0.03, 0.02);
    hoodG.add(roundedBox(0.04, clH + 0.08, 0.26, 0.02), -(clW / 2 + 0.05), 0.02, 0.02);
    hoodG.add(roundedBox(0.04, clH + 0.08, 0.26, 0.02), (clW / 2 + 0.05), 0.02, 0.02);
    hoodG.add(roundedBox(clW + 0.12, 0.04, 0.05, 0.02), 0, -clH / 2 - 0.01, 0.14);
    this.cluster.add(new THREE.Mesh(hoodG.build(), plasticDark));
    // экран приборов (канвас) и стекло
    this.clusterCanvas = document.createElement('canvas');
    this.clusterCanvas.width = 512; this.clusterCanvas.height = Math.round(512 * clH / clW);
    this.clusterTex = new THREE.CanvasTexture(this.clusterCanvas);
    this.clusterTex.colorSpace = THREE.SRGBColorSpace;
    this.clusterTex.anisotropy = 4;
    this.clusterMat = new THREE.MeshBasicMaterial({ map: this.clusterTex, toneMapped: false });
    const face = new THREE.Mesh(plane(clW, clH), this.clusterMat);
    face.position.z = -0.11;
    face.rotation.y = Math.PI;
    this.cluster.add(face);
    const bezel = new THREE.Mesh(roundedBox(clW + 0.02, clH + 0.02, 0.03, 0.01), std({ color: 0x050607, roughness: 0.2 }));
    bezel.position.z = -0.09;
    this.cluster.add(bezel);
    this.clusterGlow = new THREE.PointLight(0x9fd0ff, 0.0, 1.2, 2);
    this.clusterGlow.position.set(0, 0.05, -0.3);
    this.cluster.add(this.clusterGlow);

    // ---------- мультимедиа/навигатор по центру
    this.nav = new THREE.Group();
    g.add(this.nav);
    const navW = style === 'portrait' ? 0.28 : style === 'wide' ? 0.42 : 0.36;
    const navH = style === 'portrait' ? 0.4 : style === 'wide' ? 0.25 : 0.23;
    const navX = style === 'portrait' ? 0.02 : 0.0;
    const navY = S.dashTop - 0.06 - (style === 'portrait' ? 0.18 : 0);
    const navZ = dashLen - 0.03;
    this.nav.position.set(navX, navY, navZ);
    this.nav.rotation.y = Math.PI;
    this.nav.rotation.x = -0.1;
    const navFrame = new THREE.Mesh(roundedBox(navW + 0.06, navH + 0.06, 0.05, 0.02), std({ color: 0x0a0b0d, roughness: 0.3, metalness: 0.4 }));
    this.nav.add(navFrame);
    this.navCanvas = document.createElement('canvas');
    this.navCanvas.width = 256; this.navCanvas.height = Math.round(256 * navH / navW);
    this.navTex = new THREE.CanvasTexture(this.navCanvas);
    this.navTex.colorSpace = THREE.SRGBColorSpace;
    this.navTex.anisotropy = 4;
    this.navMat = new THREE.MeshBasicMaterial({ map: this.navTex, toneMapped: false });
    const ns = new THREE.Mesh(plane(navW, navH), this.navMat);
    ns.position.z = 0.027;
    this.nav.add(ns);
    this.navGlow = new THREE.PointLight(0x7fb0ff, 0, 1.4, 2);
    this.navGlow.position.set(0, 0, 0.2);
    this.nav.add(this.navGlow);

    // ---------- рулевая колонка и руль
    this.buildWheel();

    // ---------- кресло (водителя — частично видно, пассажирское)
    this.buildSeats(plastic, fabric);

    // ---------- стойки, боковины, двери, потолок
    this.buildShell(plastic, plasticDark, rubber, trimMat, headliner, fabric);

    // ---------- руки водителя
    this.arms = this.buildArms();

    // ---------- бытовые детали
    this.buildClutter();

    // ---------- зеркала
    this.buildMirrors();

    // ---------- освещение кабины ночью
    this.interiorLight = new THREE.PointLight(0xffd9a8, 0, 3.5, 1.6);
    this.interiorLight.position.set(S.seatX - 0.2, S.roofY - 0.25, S.eyeZ + 0.3);
    g.add(this.interiorLight);
    this.footLight = new THREE.PointLight(0xbfd6ff, 0, 2.0, 2);
    this.footLight.position.set(S.seatX, S.floorY + 0.35, S.eyeZ + 0.4);
    g.add(this.footLight);

    g.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = true; o.layers.set(CABIN_L); } });
    this.clusterGlow.layers.set(CABIN_L); this.navGlow.layers.set(CABIN_L); this.interiorLight.layers.set(CABIN_L); this.footLight.layers.set(CABIN_L);
    this.buildPanelLabels();
  }

  buildVents(dash, dashLen, y, style) {
    const S = this.spec;
    const rubber = this.mats.rubber;
    const ventMat = std({ color: 0x0d0e10, roughness: 0.5 });
    const xs = style === 'wrap' ? [S.seatX - 0.55, S.seatX + 0.52, -0.25, -0.95] : style === 'flat' ? [S.seatX - 0.5, S.seatX + 0.5, 0.02, -0.8] : [S.seatX - 0.6, S.seatX + 0.6, -0.3, -1.0];
    const slat = new GeoBuilder();
    for (const x of xs) {
      const frame = new THREE.Mesh(roundedBox(0.2, 0.11, 0.04, 0.02), ventMat);
      frame.position.set(x, y, dashLen - 0.01);
      dash.add(frame);
      for (let k = 0; k < 5; k++) slat.add(box(0.17, 0.012, 0.02), x, y - 0.04 + k * 0.02, dashLen - 0.035);
      const knob = new THREE.Mesh(roundedBox(0.03, 0.03, 0.02, 0.005), std({ color: 0x2a2c30, roughness: 0.4 }));
      knob.position.set(x + 0.07, y, dashLen - 0.04);
      dash.add(knob);
    }
    dash.add(new THREE.Mesh(slat.build(), std({ color: 0x26282c, roughness: 0.6 })));
  }

  buildDashButtons(dash, dashLen, y, style) {
    const S = this.spec;
    // блок климата и переключателей под навигатором
    const col = std({ color: 0x111214, roughness: 0.45 });
    const g = new GeoBuilder();
    const cx = style === 'portrait' ? -0.02 : -0.05;
    g.add(roundedBox(0.46, 0.15, 0.04, 0.015), cx, y - 0.12, dashLen - 0.0);
    const btn = new GeoBuilder();
    const btns = [];
    for (let r = 0; r < 2; r++) for (let c = 0; c < 6; c++) {
      btn.add(roundedBox(0.05, 0.035, 0.02, 0.006), cx - 0.17 + c * 0.068, y - 0.08 - r * 0.055, dashLen - 0.025);
    }
    dash.add(new THREE.Mesh(g.build(), col));
    this.buttonMat = std({ color: 0x2c2f34, roughness: 0.4, emissive: 0x9fd0ff, emissiveIntensity: 0.0 });
    dash.add(new THREE.Mesh(btn.build(), this.buttonMat));
    // «крутилки» климата
    for (let k = 0; k < 2; k++) {
      const kn = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.028, 0.025, 16).rotateX(Math.PI / 2), std({ color: 0x33363b, roughness: 0.4 }));
      kn.position.set(cx + (k ? 0.12 : -0.12), y - 0.24, dashLen - 0.02);
      dash.add(kn);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.004, 6, 18), new THREE.MeshBasicMaterial({ color: 0x000000 }));
      ring.position.set(cx + (k ? 0.12 : -0.12), y - 0.24, dashLen - 0.035);
      ring.userData.glowRing = true;
      dash.add(ring);
      btns.push(ring);
    }
    this.knobRings = btns;
    // кнопка аварийки (треугольник) — мигает вместе с поворотниками «аварийка»
    this.hazardMat = std({ color: 0x8a1010, emissive: 0xff2020, emissiveIntensity: 0.3 });
    const hz = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.02, 3).rotateX(Math.PI / 2), this.hazardMat);
    hz.position.set(cx + 0.27, y - 0.02, dashLen - 0.02);
    dash.add(hz);
    // переключатели слева от руля (свет, дворники)
    const sw = new GeoBuilder();
    sw.add(roundedBox(0.16, 0.12, 0.04, 0.01), S.seatX + 0.5, y + 0.05, dashLen);
    const swb = new GeoBuilder();
    for (let r = 0; r < 3; r++) for (let c = 0; c < 2; c++) swb.add(roundedBox(0.06, 0.03, 0.025, 0.005), S.seatX + 0.47 + c * 0.065, y + 0.1 - r * 0.04, dashLen - 0.025);
    dash.add(new THREE.Mesh(sw.build(), col));
    dash.add(new THREE.Mesh(swb.build(), this.buttonMat));
  }

  buildWheel() {
    const S = this.spec, T = this.assets.tex;
    this.column = new THREE.Group();
    this.column.position.set(S.wheelX, S.wheelY, S.wheelZ);
    // руль наклонён: верх от водителя (вперёд) -> поворот вокруг X на -tilt
    this.column.rotation.x = S.wheelTilt * Math.PI / 180;
    this.group.add(this.column);
    // колонка (оборачивает рулевой вал, уходит в панель)
    const colMat = std({ map: T.plastic, color: 0x9a9da2, roughness: 0.8 });
    const colBody = new THREE.Mesh(roundedBox(0.2, 0.18, 0.55, 0.05), colMat);
    colBody.position.set(0, -0.06, 0.3);
    this.column.add(colBody);
    // подрулевые переключатели (поворотники, дворники)
    const stalkMat = std({ color: 0x151618, roughness: 0.5 });
    this.stalkL = new THREE.Group();
    const sl = new THREE.Mesh(roundedBox(0.16, 0.025, 0.03, 0.01), stalkMat);
    sl.position.x = 0.14;
    this.stalkL.add(sl);
    const slEnd = new THREE.Mesh(roundedBox(0.05, 0.035, 0.05, 0.01), stalkMat);
    slEnd.position.x = 0.22;
    this.stalkL.add(slEnd);
    this.stalkL.position.set(0.08, 0.02, 0.12);
    this.column.add(this.stalkL);
    this.stalkR = this.stalkL.clone();
    this.stalkR.position.x = -0.08;
    this.stalkR.children[0].position.x = -0.14;
    this.stalkR.children[1].position.x = -0.22;
    this.column.add(this.stalkR);

    // сам руль — вращается вокруг своей оси Z
    this.wheel = new THREE.Group();
    this.column.add(this.wheel);
    const R = S.wheelR;
    const rim = new THREE.Mesh(new THREE.TorusGeometry(R, 0.0195, 14, 64), this.mats.leather);
    this.wheel.add(rim);
    // шов-отстрочка (светлые стежки) — чуть снаружи обода
    const stitch = new THREE.Mesh(new THREE.TorusGeometry(R + 0.004, 0.0205, 6, 64), std({ color: 0x3a2e22, roughness: 0.9, map: T.leather }));
    stitch.scale.z = 0.98;
    this.wheel.add(stitch);
    // спицы
    const spokeMat = this.mats.plasticDark;
    const trimMat = this.mats.trimMat;
    const spokes = new GeoBuilder();
    const trimS = new GeoBuilder();
    const style = this.def.id;
    const spokeAngles = style === 'karst' ? [0.12, Math.PI - 0.12, -Math.PI / 2] : [0.18, Math.PI - 0.18, -Math.PI / 2];
    spokeAngles.forEach((a, i) => {
      const len = R * (i === 2 ? 0.78 : 0.62);
      const w = i === 2 ? 0.07 : 0.085;
      const geo = roundedBox(len, w, 0.028, 0.012);
      const m = new THREE.Matrix4().makeRotationZ(a).multiply(new THREE.Matrix4().makeTranslation(R - len / 2 - 0.01, 0, -0.004));
      spokes.addMatrix(geo, m);
      if (style !== 'karst') {
        const tg = roundedBox(len * 0.8, w * 0.55, 0.01, 0.004);
        const tm = new THREE.Matrix4().makeRotationZ(a).multiply(new THREE.Matrix4().makeTranslation(R - len / 2 - 0.01, 0, -0.02));
        trimS.addMatrix(tg, tm);
      }
    });
    this.wheel.add(new THREE.Mesh(spokes.build(), spokeMat));
    this.wheel.add(new THREE.Mesh(trimS.build(), trimMat));
    // кнопки на спицах
    const kb = new GeoBuilder();
    for (const side of [0.18, Math.PI - 0.18]) {
      for (let k = 0; k < 3; k++) {
        const m = new THREE.Matrix4().makeRotationZ(side).multiply(new THREE.Matrix4().makeTranslation(R - 0.07 - k * 0.035, 0.018, -0.022));
        kb.addMatrix(roundedBox(0.026, 0.026, 0.01, 0.005), m);
      }
    }
    this.wheel.add(new THREE.Mesh(kb.build(), this.buttonMat));
    // ступица (подушка безопасности) — центр строго на оси
    const hubW = style === 'karst' ? 0.2 : 0.19, hubH = style === 'karst' ? 0.15 : 0.165;
    const hub = new THREE.Mesh(pillowBox(hubW, hubH, 0.07, 0.03, 0.012, 4), this.mats.leather);
    hub.position.z = -0.02;
    this.wheel.add(hub);
    // эмблема в центре ступицы
    const logo = makeHubLogo(this.def.brand);
    const lm = new THREE.Mesh(plane(0.085, 0.055), new THREE.MeshStandardMaterial({ map: logo, transparent: true, metalness: 0.6, roughness: 0.35 }));
    lm.position.z = -0.058;
    lm.rotation.y = Math.PI;
    this.wheel.add(lm);
    this.hub = hub;
    this.columnGroup = this.column;
    this.wheelR = R;

    // подушка-«колено» под рулём
    const knee = new THREE.Mesh(roundedBox(0.5, 0.28, 0.35, 0.08), this.mats.plastic);
    knee.position.set(S.wheelX, S.wheelY - 0.42, S.wheelZ + 0.25);
    this.group.add(knee);
  }

  buildSeats(plastic, fabric) {
    const S = this.spec;
    const g = new THREE.Group();
    const colSeat = this.def.id === 'karst' ? 0x3d3f44 : this.def.id === 'nordvik' ? 0x6a4e3a : 0x2f3238;
    const seatMat = this.def.id === 'karst' ? std({ map: this.assets.tex.tarp, color: 0x8a8d92, roughness: 1.0 }) : std({ map: this.assets.tex.leather, normalMap: this.assets.tex.leatherN, color: new THREE.Color(colSeat).multiplyScalar(3.2), roughness: 0.7 });
    const seatGroup = (x) => {
      const s = new THREE.Group();
      const cush = new THREE.Mesh(pillowBox(0.56, 0.14, 0.55, 0.05, 0.03, 4), seatMat);
      cush.position.y = 0.08;
      s.add(cush);
      const back = new THREE.Mesh(pillowBox(0.54, 0.78, 0.15, 0.05, 0.03, 4), seatMat);
      back.position.set(0, 0.5, -0.28);
      back.rotation.x = -0.12;
      s.add(back);
      const head = new THREE.Mesh(pillowBox(0.34, 0.24, 0.12, 0.05, 0.02, 4), seatMat);
      head.position.set(0, 0.98, -0.33);
      s.add(head);
      for (const sx of [-0.29, 0.29]) {
        const arm = new THREE.Mesh(roundedBox(0.07, 0.07, 0.38, 0.03), seatMat);
        arm.position.set(sx, 0.28, -0.08);
        s.add(arm);
      }
      const base = new THREE.Mesh(roundedBox(0.4, 0.3, 0.4, 0.04), std({ color: 0x111214, roughness: 0.7 }));
      base.position.y = -0.12;
      s.add(base);
      s.position.set(x, S.floorY + 0.42, S.eyeZ - 0.12);
      return s;
    };
    this.seatDriver = seatGroup(S.seatX);
    this.seatPassenger = seatGroup(-0.6);
    g.add(this.seatDriver, this.seatPassenger);
    this.group.add(g);
  }

  buildShell(plastic, plasticDark, rubber, trimMat, headliner, fabric) {
    const S = this.spec;
    const g = new THREE.Group();
    const hw = S.width / 2;
    const style = this.def.id;
    const zb = 0.05;
    // лобовое стекло изнутри — тонированная плёнка не нужна; рамка/стойки
    const post = style === 'karst' ? 0.16 : style === 'nordvik' ? 0.2 : 0.17;
    const pillarMat = std({ map: this.assets.tex.plastic, color: new THREE.Color(S.headliner).multiplyScalar(1.9), roughness: 0.95 });
    for (const side of [-1, 1]) {
      // передние стойки A (внутри кабины, закрывают края стекла)
      const a = new THREE.Mesh(roundedBox(post, S.wsTopY - S.wsBotY + 0.2, 0.2, 0.05), pillarMat);
      a.position.set(side * (hw - 0.14), (S.wsTopY + S.wsBotY) / 2, (S.wsTopZ + S.wsBotZ) / 2);
      a.rotation.x = -Math.atan2(S.wsTopZ - S.wsBotZ, S.wsTopY - S.wsBotY) * 0.0;
      g.add(a);
    }
    // приборная панель у основания стекла (полка с дефлекторами уже есть) — обивка стойки лобового
    const header = new THREE.Mesh(roundedBox(S.width - 0.2, 0.18, 0.3, 0.06), pillarMat);
    header.position.set(0, S.wsTopY + 0.05, S.wsTopZ - 0.05);
    g.add(header);
    // боковые двери (изнутри) и подоконники
    const doorPanel = std({ map: this.assets.tex.plastic, normalMap: this.assets.tex.plasticN, color: 0x8c9096, roughness: 0.85 });
    for (const side of [-1, 1]) {
      const x = side * (hw - 0.05);
      const sillY = S.wsBotY - 0.02;
      // панель двери ниже окна
      const dp = new THREE.Mesh(roundedBox(0.08, sillY - S.floorY + 0.1, S.wsBotZ - 0.25, 0.03), doorPanel);
      dp.position.set(x, (sillY + S.floorY) / 2 + 0.05, S.wsBotZ / 2 + 0.05);
      g.add(dp);
      // подоконник (глубокий, с динамиком и ручкой)
      const sill = new THREE.Mesh(roundedBox(0.16, 0.07, S.wsBotZ - 0.3, 0.03), plastic);
      sill.position.set(side * (hw - 0.11), sillY + 0.02, S.wsBotZ / 2 + 0.12);
      g.add(sill);
      // кнопки стеклоподъёмника на подлокотнике двери
      const arm = new THREE.Mesh(roundedBox(0.1, 0.09, 0.6, 0.04), plasticDark);
      arm.position.set(side * (hw - 0.12), sillY - 0.28, S.eyeZ + 0.25);
      g.add(arm);
      const btns = new GeoBuilder();
      for (let k = 0; k < 3; k++) btns.add(roundedBox(0.035, 0.012, 0.06, 0.004), side * (hw - 0.12), sillY - 0.23, S.eyeZ + 0.4 - k * 0.08);
      g.add(new THREE.Mesh(btns.build(), this.buttonMat));
      // ручка открывания двери, динамик
      const handle = new THREE.Mesh(roundedBox(0.03, 0.04, 0.16, 0.015), this.mats.chrome);
      handle.position.set(side * (hw - 0.11), sillY - 0.12, S.eyeZ + 0.55);
      g.add(handle);
      const spk = new THREE.Mesh(new THREE.CircleGeometry(0.08, 18), std({ color: 0x0c0d0e, roughness: 0.9 }));
      spk.rotation.y = side > 0 ? -Math.PI / 2 : Math.PI / 2;
      spk.position.set(side * (hw - 0.095), S.floorY + 0.4, S.eyeZ + 0.6);
      g.add(spk);
      // верхняя рамка окна и стойка B (за водителем)
      const bPost = new THREE.Mesh(roundedBox(0.14, S.wsTopY - S.wsBotY + 0.5, 0.2, 0.04), pillarMat);
      bPost.position.set(side * (hw - 0.08), (S.wsTopY + S.floorY) / 2, zb + 0.55);
      g.add(bPost);
      const winTop = new THREE.Mesh(roundedBox(0.1, 0.14, S.wsBotZ - 0.5, 0.04), pillarMat);
      winTop.position.set(side * (hw - 0.06), S.wsTopY + 0.02, (S.wsTopZ + 0.6) / 2);
      g.add(winTop);
    }
    // крыша/потолок, полки, спальное место сзади
    const roof = new THREE.Mesh(roundedBox(S.width - 0.1, 0.1, S.depth - 0.1, 0.04), headliner);
    roof.position.set(0, S.roofY, S.depth / 2);
    g.add(roof);
    // солнцезащитная шторка свёрнутая над стеклом
    const blind = new THREE.Mesh(cyl(0.05, 0.05, S.width - 0.4, 12).rotateZ(Math.PI / 2), std({ color: 0x1b1c1f, roughness: 0.9 }));
    blind.position.set(0, S.wsTopY - 0.04, S.wsTopZ - 0.08);
    g.add(blind);
    // верхние консоли/полки над лобовым стеклом
    const shelfD = 0.42;
    const shelf = new THREE.Mesh(roundedBox(S.width - 0.3, 0.06, shelfD, 0.02), plastic);
    // полка НАД верхней кромкой стекла (не в поле зрения водителя), без закрывающей панели
    shelf.position.set(0, S.roofY - 0.10, S.wsTopZ + 0.12);
    g.add(shelf);
    // тахограф / радио на верхней консоли
    const tacho = new THREE.Mesh(roundedBox(0.19, 0.12, 0.1, 0.02), std({ color: 0x0b0c0e, roughness: 0.4 }));
    tacho.position.set(S.seatX - 0.1, S.roofY - 0.27, S.wsTopZ - 0.24);
    g.add(tacho);
    this.tachoScreen = new THREE.Mesh(plane(0.14, 0.07), new THREE.MeshBasicMaterial({ color: 0x0c1a24 }));
    this.tachoScreen.position.set(S.seatX - 0.1, S.roofY - 0.27, S.wsTopZ - 0.292);
    this.tachoScreen.rotation.y = Math.PI;
    g.add(this.tachoScreen);
    this.tachoTex = makeTachoTexture();
    this.tachoScreen.material.map = this.tachoTex.tex;
    this.tachoScreen.material.needsUpdate = true;
    // заднюю стенку и спальник (видно, если обернуться)
    const bunk = new THREE.Mesh(roundedBox(S.width - 0.3, 0.2, 0.9, 0.08), std({ map: this.assets.tex.tarp, color: 0x6a6f78, roughness: 1 }));
    bunk.position.set(0, S.floorY + 0.85, zb + 0.5);
    g.add(bunk);
    const back = new THREE.Mesh(roundedBox(S.width - 0.1, S.roofY - S.floorY, 0.06, 0.02), headliner);
    back.position.set(0, (S.roofY + S.floorY) / 2, zb + 0.03);
    g.add(back);
    // шторка-«гармошка» по бокам спального места
    for (const side of [-1, 1]) {
      const cur = new THREE.Mesh(roundedBox(0.05, S.roofY - S.floorY - 0.1, 0.5, 0.02), std({ map: this.assets.tex.tarp, color: 0x3a4250, roughness: 1 }));
      cur.position.set(side * (hw - 0.12), (S.roofY + S.floorY) / 2, zb + 0.8);
      g.add(cur);
    }
    this.group.add(g);
    this.shell = g;
  }

  buildArms() {
    // Руки водителя на руле: предплечья в рукавах + кисти в перчатках (или голые).
    const S = this.spec;
    const arms = new THREE.Group();
    this.wheel.add(arms);
    const sleeve = std({ color: 0x1e2a3a, roughness: 0.95, map: this.assets.tex.tarp });
    const skin = std({ color: 0xc99a78, roughness: 0.6 });
    const R = S.wheelR;
    const out = { hands: [], arms: [] };
    for (const side of [1, -1]) {
      // кисть: обхватывает обод в положении «10 и 2» (в системе руля)
      const a = side > 0 ? 0.95 : Math.PI - 0.95; // угол на ободе
      const hx = Math.cos(a) * R, hy = Math.sin(a) * R;
      const hand = new THREE.Group();
      hand.position.set(hx, hy, 0);
      hand.rotation.z = a;
      const palm = new THREE.Mesh(roundedBox(0.07, 0.1, 0.075, 0.03), skin);
      palm.position.set(0.03, 0, -0.01);
      hand.add(palm);
      // пальцы, обхватывающие обод
      const fb = new GeoBuilder();
      for (let k = 0; k < 4; k++) {
        const fg = new THREE.CapsuleGeometry(0.011, 0.035, 3, 6);
        const m = new THREE.Matrix4().makeRotationY(Math.PI / 2).multiply(new THREE.Matrix4().makeTranslation(0, 0, 0));
        fb.addMatrix(fg, new THREE.Matrix4().makeTranslation(0.005, -0.03 + k * 0.02, -0.032).multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2)).multiply(new THREE.Matrix4().makeRotationZ(Math.PI / 2)));
      }
      const thumb = new THREE.CapsuleGeometry(0.013, 0.04, 3, 6);
      fb.addMatrix(thumb, new THREE.Matrix4().makeTranslation(0.045, 0.045, 0.0).multiply(new THREE.Matrix4().makeRotationZ(-0.9)));
      hand.add(new THREE.Mesh(fb.build(), skin));
      arms.add(hand);
      out.hands.push(hand);
      // предплечье: от кисти к локтю (уходит вниз и назад к водителю) — крепится к кабине, не к рулю
    }
    this.group.add(arms);
    // предплечья (капсулы), каждый кадр ориентируются от кисти к локтю
    for (let i = 0; i < 2; i++) {
      const fore = new THREE.Group();
      const armMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.065, 1.0, 10, 1).translate(0, -0.5, 0), sleeve);
      fore.add(armMesh);
      const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.055, 0.05, 10).translate(0, -0.03, 0), sleeve);
      fore.add(cuff);
      this.group.add(fore);
      out.arms.push(fore);
    }
    return out;
  }

  buildClutter() {
    // Кофе, документы, телефон, очки, ароматизатор — бытовые детали из ТЗ.
    const S = this.spec;
    const g = new THREE.Group();
    const top = S.dashTop + 0.03;
    const dashZ = S.dashFrontZ - 0.22;
    const black = std({ color: 0x0b0c0d, roughness: 0.5 });
    // кружка с кофе в подстаканнике на панели
    const mug = new THREE.Group();
    const mugBody = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.04, 0.11, 18), std({ color: 0x121315, roughness: 0.4 }));
    mug.add(mugBody);
    const handle = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.008, 6, 14, Math.PI), std({ color: 0x121315, roughness: 0.4 }));
    handle.position.set(0.05, 0, 0);
    handle.rotation.z = -Math.PI / 2;
    mug.add(handle);
    const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.044, 0.012, 18), black);
    lid.position.y = 0.058;
    mug.add(lid);
    const holder = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.03, 18), std({ color: 0x1c1e21, roughness: 0.6 }));
    holder.position.y = -0.065;
    mug.add(holder);
    mug.position.set(S.seatX - 0.62, top + 0.07, dashZ + 0.04);
    g.add(mug);
    this.mug = mug;
    // документы: стопка скреплённых листов
    const paperTex = makePaperTexture();
    const papers = new THREE.Group();
    for (let i = 0; i < 4; i++) {
      const p = new THREE.Mesh(plane(0.21, 0.297), std({ map: paperTex, roughness: 0.95, side: THREE.DoubleSide }));
      p.rotation.x = -Math.PI / 2;
      p.rotation.z = (i - 1.5) * 0.07;
      p.position.y = i * 0.0015;
      papers.add(p);
    }
    papers.position.set(-0.55, top + 0.004, dashZ - 0.05);
    papers.rotation.y = 0.2;
    g.add(papers);
    // телефон в держателе на панели (экран с «сообщением»)
    const phone = new THREE.Group();
    const pb = new THREE.Mesh(roundedBox(0.075, 0.15, 0.01, 0.01), std({ color: 0x08090a, roughness: 0.25, metalness: 0.6 }));
    phone.add(pb);
    const ptex = makePhoneTexture();
    const ps = new THREE.Mesh(plane(0.068, 0.14), new THREE.MeshBasicMaterial({ map: ptex, toneMapped: false }));
    ps.position.z = -0.006;
    ps.rotation.y = Math.PI;
    phone.add(ps);
    const stand = new THREE.Mesh(roundedBox(0.05, 0.05, 0.04, 0.01), black);
    stand.position.set(0, -0.08, 0.02);
    phone.add(stand);
    phone.position.set(-0.34, top + 0.11, dashZ + 0.02);
    phone.rotation.x = -0.15;
    g.add(phone);
    this.phoneScreen = ps;
    // очки
    const glasses = new THREE.Group();
    const gl = std({ color: 0x1a1a1c, roughness: 0.3, metalness: 0.5 });
    for (const sx of [-0.03, 0.03]) {
      const r = new THREE.Mesh(new THREE.TorusGeometry(0.022, 0.003, 6, 18), gl);
      r.rotation.x = Math.PI / 2;
      r.position.x = sx;
      glasses.add(r);
    }
    const bridge = new THREE.Mesh(box(0.02, 0.004, 0.004), gl);
    glasses.add(bridge);
    for (const sx of [-0.055, 0.055]) {
      const t = new THREE.Mesh(box(0.004, 0.004, 0.12), gl);
      t.position.set(sx, 0, -0.06);
      glasses.add(t);
    }
    glasses.position.set(-0.1, top + 0.012, dashZ - 0.08);
    glasses.rotation.y = -0.3;
    g.add(glasses);
    // ароматизатор-ёлочка на зеркале заднего вида
    const tree = new THREE.Group();
    const tg = new THREE.BufferGeometry();
    tg.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0.05, -0.05, 0, 0.025, -0.05, 0, 0.065, -0.11, 0, -0.065, -0.11, 0, -0.025, -0.05, 0, -0.05, -0.05, 0], 3));
    tg.setIndex([0, 1, 2, 0, 2, 5, 0, 5, 6, 2, 3, 4, 2, 4, 5]);
    tg.computeVertexNormals();
    tree.add(new THREE.Mesh(tg, std({ color: 0x1f7a3a, roughness: 0.9, side: THREE.DoubleSide })));
    const str = new THREE.Mesh(box(0.002, 0.07, 0.002), std({ color: 0xdddddd }));
    str.position.y = 0.035;
    tree.add(str);
    tree.position.set(0, S.wsTopY - 0.17, S.wsTopZ - 0.12);
    g.add(tree);
    this.tree = tree;
    // внутреннее зеркало заднего вида (салонное)
    const rv = new THREE.Group();
    const rb = new THREE.Mesh(roundedBox(0.26, 0.07, 0.02, 0.02), black);
    rv.add(rb);
    this.rearView = new THREE.Mesh(plane(0.24, 0.055), new THREE.MeshBasicMaterial({ color: 0x223040 }));
    this.rearView.position.z = -0.011;
    this.rearView.rotation.y = Math.PI;
    rv.add(this.rearView);
    rv.position.set(-0.05, S.wsTopY - 0.1, S.wsTopZ - 0.1);
    g.add(rv);
    this.group.add(g);
    this.clutter = g;
  }

  buildMirrors() {
    // Боковые зеркала: настоящая дорога и прицеп (рендер в текстуру). Корпуса — снаружи; внутри видим отражающую плоскость.
    const S = this.spec;
    const hw = S.width / 2;
    this.mirrors = [];
    const side = 1;
    for (const s of [1, -1]) {
      const grp = new THREE.Group();
      // положение: у передней стойки снаружи, чуть впереди линии стекла
      const z = S.wsBotZ + 0.02;
      const y = S.wsTopY - 0.12;
      const x = s * (hw + 0.34);
      grp.position.set(x, y, z);
      grp.rotation.y = s * -0.1;
      this.group.add(grp);
      const mk = (h, yy, fov, near) => {
        const rt = new THREE.WebGLRenderTarget(256, Math.round(256 * h / 0.17), { depthBuffer: true, samples: 0 });
        rt.texture.colorSpace = THREE.LinearSRGBColorSpace;
        const mat = new THREE.MeshBasicMaterial({ map: rt.texture, toneMapped: true, fog: false });
        const glassM = new THREE.Mesh(plane(0.165, h), mat);
        glassM.position.set(0, yy, -0.09);
        glassM.rotation.y = Math.PI; // смотрит назад (к водителю)
        glassM.layers.set(CABIN_L);
        grp.add(glassM);
        // рамка внутри (резина вокруг стекла зеркала)
        const fr = new THREE.Mesh(roundedBox(0.2, h + 0.04, 0.02, 0.02), std({ color: 0x0a0b0c, roughness: 0.6 }));
        fr.position.set(0, yy, -0.082);
        fr.layers.set(CABIN_L);
        grp.add(fr);
        const cam = new THREE.PerspectiveCamera(fov, 0.165 / h, 0.3, 1400);
        this.mirrors.push({ rt, cam, mesh: glassM, side: s, upper: yy === 0, fov });
      };
      mk(0.42, 0, 34);
      mk(0.22, -0.39, 46);
    }
    // «бордюрное» зеркало над лобовым стеклом со стороны пассажира
    const cm = new THREE.Group();
    cm.position.set(-0.95, S.wsTopY - 0.04, S.wsTopZ + 0.02);
    this.group.add(cm);
    const rt = new THREE.WebGLRenderTarget(192, 96, { depthBuffer: true });
    rt.texture.colorSpace = THREE.LinearSRGBColorSpace;
    const mat = new THREE.MeshBasicMaterial({ map: rt.texture, toneMapped: true, fog: false });
    const gm = new THREE.Mesh(plane(0.2, 0.1), mat);
    gm.position.z = -0.02; gm.rotation.y = Math.PI;
    gm.layers.set(CABIN_L);
    cm.add(gm);
    const cam = new THREE.PerspectiveCamera(70, 2, 0.2, 600);
    this.mirrors.push({ rt, cam, mesh: gm, side: -1, upper: false, curb: true });
  }

  buildPanelLabels() {
    // Подсветка символов на кнопках: тонкие светящиеся точки. Отдельный канвас не нужен — используем emissive.
    this.labelGlow = this.buttonMat;
  }

  // ------------------------------------------------------------------------- управление
  setVisible(v) {
    this.visible = v;
    this.group.visible = v;
  }

  look(dx, dy) {
    this.yawT = clamp(this.yawT + dx, -1.9, 1.9);
    this.pitchT = clamp(this.pitchT + dy, -0.7, 0.8);
  }
  lookCenter() { this.yawT = 0; this.pitchT = 0; this.zoomT = 1; }
  zoomBy(d) { this.zoomT = clamp(this.zoomT * d, 0.55, 1.25); }
  // выглянуть из окна водителя
  leanOut(on) { this.lean = on; }

  update(dt, st) {
    // st: {steer, speed, rpm, gear, blinkL, blinkR, hazards, night, mapState, route, time, ...}
    const S = this.spec;
    this.yaw = damp(this.yaw, this.yawT, 10, dt);
    this.pitch = damp(this.pitch, this.pitchT, 10, dt);
    this.zoom = damp(this.zoom, this.zoomT, 8, dt);
    // покачивание головы: неровности + инерция + наклон кабины + вибрация двигателя
    const fx = this.game.settings.headFx !== false;
    const t = st.time;
    let sx = 0, sy = 0, sz = 0, roll = 0, pitch = 0, yawv = 0;
    if (fx) {
      const v = st.speed / 25;
      const road = st.rough || 0;
      const bumpy = st.bump || 0;
      sy += (Math.sin(t * 11.3) * 0.5 + Math.sin(t * 17.9 + 1.2) * 0.3 + Math.sin(t * 29.1) * 0.2) * 0.004 * (0.4 + v * 1.5) * (0.5 + road * 2);
      sx += Math.sin(t * 9.7 + 2.1) * 0.003 * (0.3 + v) * (0.5 + road * 2);
      // одиночные неровности
      sy += -bumpy * 0.03;
      // инерция: при разгоне голова вдавливается в кресло, при торможении — подаётся вперёд
      sz += st.accel * -0.004;
      pitch += st.accel * 0.006;
      // наклон кабины в поворотах — голова клонится чуть в сторону
      sx += st.latAccel * 0.004;
      roll += st.cabRoll * 0.25 + st.latAccel * -0.004;
      // вибрация двигателя
      const vib = (st.engineOn ? 1 : 0) * (0.0009 + 0.0012 * clamp((st.rpm - 500) / 1500, 0, 1));
      sx += (Math.sin(t * 71.0) + Math.sin(t * 53.3)) * vib;
      sy += (Math.sin(t * 67.1 + 1.0) + Math.sin(t * 47.7)) * vib;
      roll += Math.sin(t * 31.0) * vib * 2.0;
      // лёгкое «дыхание»
      sy += Math.sin(t * 1.3) * 0.002;
    }
    // выглядывание из окна: камера смещается влево к окну
    const leanK = this.lean ? 1 : 0;
    this.leanK = damp(this.leanK || 0, leanK, 5, dt);
    this.eyeOffset.set(sx + this.leanK * 0.42, sy + this.leanK * -0.12, sz + this.leanK * 0.1);
    this.headRoll = roll; this.headPitchOff = pitch; this.headYawOff = yawv;
    this.steerVisual = damp(this.steerVisual || 0, st.steer, 10, dt);
    this.updateWheel(dt, st);
    this.updateArms();
    this.updateLights(dt, st);
    this.blinkPhase = (this.blinkPhase + dt * 1.6) % 1;
    this.drawCluster(st);
    this.navTimer = (this.navTimer || 0) - dt;
    if (this.navTimer <= 0) { this.navTimer = 0.12; this.drawNav(st); this.drawTacho(st); }
    // мелкие вещи: ёлочка качается, кружка подрагивает
    this.tree.rotation.z = Math.sin(t * 1.9) * (0.08 + 0.25 * (this.game.weather ? this.game.weather.current.wind : 0)) + (fx ? st.latAccel * 0.03 : 0);
    this.mug.rotation.z = fx ? Math.sin(t * 23) * 0.004 * (st.engineOn ? 1 : 0) + st.latAccel * 0.01 : 0;
  }

  // положение и ориентация камеры в системе кабины (вызывается камерой игры)
  getCameraLocal(outPos, outQuat) {
    const S = this.spec;
    // КАМЕРА: на уровне глаз водителя, на продольной оси кресла, прямо за центром руля, взгляд вперёд.
    // Центр ступицы руля: (wheelX, wheelY, wheelZ). Ось кресла — x = seatX = wheelX.
    outPos.set(S.wheelX, S.eyeY, S.eyeZ).add(this.eyeOffset);
    const leanYaw = this.leanK > 0.01 ? this.leanK * 1.1 : 0;
    const yaw = this.yaw + leanYaw + (this.headYawOff || 0);
    const pitch = this.pitch + (this.headPitchOff || 0) - this.leanK * 0.12;
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, this.headRoll || 0, 'YXZ'));
    // базовая ориентация: камера смотрит ВПЕРЁД по ходу тягача (перед кабины = +z в её системе, камера по умолчанию смотрит в -z → разворот на π)
    // лёгкий наклон вниз (≈11°): руль с ступицей в нижней части кадра, горизонт в верхней трети
    // наклон считается от положения глаза до ступицы руля: ступица — примерно на 0.34 рад ниже оси (NDC y ≈ −0.57 при fov 64)
    const hubDown = Math.atan2(S.eyeY - S.wheelY, S.wheelZ - S.eyeZ) - 0.34;
    const base = new THREE.Quaternion().setFromEuler(new THREE.Euler(-hubDown, Math.PI, 0, 'YXZ'));
    outQuat.copy(q).multiply(base);
    return { fov: this.baseFov() / this.zoom };
  }
  baseFov() { return 64; }

  updateWheel(dt, st) {
    // руль поворачивается пропорционально углу поворота колёс (передаточное ~18)
    const ang = -this.steerVisual * 18;
    this.wheel.rotation.z = ang;
    // указатель поворота: рычаг отклоняется
    const b = st.blinkL ? 1 : st.blinkR ? -1 : 0;
    this.stalkL.rotation.z = damp(this.stalkL.rotation.z, b * 0.25, 14, dt);
    this.wheelAngle = ang;
  }

  updateArms() {
    // предплечья идут от кистей на руле к локтям у тела водителя
    const S = this.spec;
    this.wheel.updateMatrix();
    const R = S.wheelR;
    const up = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i < 2; i++) {
      const hand = this.arms.hands[i];
      const a = hand.position.clone().applyMatrix4(this.wheel.matrix).applyMatrix4(this.column.matrix);
      const side = i === 0 ? 1 : -1;
      // локоть: у тела, ниже руля, чуть в сторону
      const elbow = new THREE.Vector3(S.wheelX + side * 0.2, S.wheelY - 0.42, S.wheelZ - 0.42);
      const fore = this.arms.arms[i];
      const dir = new THREE.Vector3().subVectors(a, elbow);
      const len = dir.length();
      fore.position.copy(a);
      fore.quaternion.setFromUnitVectors(up, dir.clone().normalize().negate().negate());
      // цилиндр растёт вдоль -Y от начала -> повернём так, чтобы -Y смотрел к локтю
      // локальный -Y цилиндра должен смотреть от кисти К ЛОКТЮ (dir = кисть − локоть → берём −dir)
      const yAxis = dir.clone().normalize().negate();
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), yAxis);
      fore.quaternion.copy(q);
      fore.scale.set(1, len, 1);
    }
  }

  updateLights(dt, st) {
    const night = st.night || 0;
    // подсветка приборов и кнопок
    this.clusterMat.color.setScalar(0.82 + 0.25 * night);
    this.clusterGlow.intensity = 0.05 + 0.25 * night;
    this.navGlow.intensity = 0.04 + 0.2 * night;
    // днём крыша закрывает салон от солнца: мягкая заливка неба внутрь кабины (экспозиция камеры не должна «вытягивать» чёрный салон)
    const nightF = this.game.weather ? (this.game.weather.nightFactor || 0) : night;
    const dayK = clamp(1 - nightF, 0, 1);
    this.interiorLight.intensity = 0.02 + 0.22 * night + 0.9 * dayK;
    this.footLight.intensity = 0.0 + 0.12 * night + 0.25 * dayK;
    this.buttonMat.emissiveIntensity = 0.05 + 1.2 * night;
    const lit = 0.2 + 1.0 * night;
    for (const r of this.knobRings) r.material.color.setRGB(0.35 * lit, 0.7 * lit, 1.0 * lit);
    // аварийка мигает
    const hz = st.hazards && this.blinkPhase < 0.5;
    this.hazardMat.emissiveIntensity = hz ? 3.0 : 0.2 + night * 0.6;
    // экран телефона
    this.phoneScreen.material.color.setScalar(0.5 + 0.4 * night);
  }

  // ------------------------------------------------------------------------- приборы
  drawCluster(st) {
    const c = this.clusterCanvas, x = c.getContext('2d');
    const W = c.width, H = c.height;
    const night = st.night || 0;
    const style = this.def.id;
    x.clearRect(0, 0, W, H);
    // фон: тёмный экран с лёгким градиентом
    const bg = x.createLinearGradient(0, 0, 0, H);
    if (style === 'karst') { bg.addColorStop(0, '#0b0c0d'); bg.addColorStop(1, '#050506'); } else { bg.addColorStop(0, '#0a1016'); bg.addColorStop(1, '#04070a'); }
    x.fillStyle = bg; x.fillRect(0, 0, W, H);
    x.save();
    x.translate(W, 0); x.scale(-1, 1); // канвас отзеркален плоскостью (face смотрит назад) — компенсируем
    const lit = 0.78 + 0.22 * night;
    const accent = style === 'nordvik' ? '#ffb347' : style === 'karst' ? '#ff5a3c' : '#e8f4ff';
    const dim = style === 'karst' ? '#b9bec4' : '#9fb4c4';
    const cx1 = W * 0.2, cx2 = W * 0.8, cy = H * 0.56, r = H * 0.38;
    const digital = style !== 'karst';
    // --- спидометр (слева) и тахометр (справа)
    drawDial(x, cx1, cy, r, 0, 140, 20, st.speed * 3.6, 'км/ч', digital, accent, dim, lit);
    drawDial(x, cx2, cy, r, 0, 30, 5, st.rpm / 100, '×100 об/мин', digital, accent, dim, lit, [[23, 30, '#ff4030']]);
    // --- центральный дисплей
    const mx = W * 0.5;
    x.fillStyle = '#05090d'; x.fillRect(W * 0.36, H * 0.1, W * 0.28, H * 0.8);
    x.strokeStyle = '#1c2a36'; x.lineWidth = 2; x.strokeRect(W * 0.36, H * 0.1, W * 0.28, H * 0.8);
    x.textAlign = 'center';
    // скорость цифрами
    x.fillStyle = accent; x.globalAlpha = lit;
    x.font = `bold ${Math.round(H * 0.3)}px DejaVu Sans, Arial, sans-serif`;
    x.fillText(String(Math.round(st.speed * 3.6)), mx, H * 0.45);
    x.fillStyle = dim; x.font = `${Math.round(H * 0.09)}px DejaVu Sans, Arial, sans-serif`;
    x.fillText('км/ч', mx, H * 0.57);
    // передача
    x.fillStyle = accent; x.font = `bold ${Math.round(H * 0.14)}px DejaVu Sans, Arial, sans-serif`;
    x.fillText(st.gearLabel || '', mx, H * 0.73);
    // одометр и время
    x.fillStyle = dim; x.font = `${Math.round(H * 0.085)}px DejaVu Sans Mono, monospace`;
    x.fillText((st.odo != null ? st.odo : 0).toFixed(1).replace('.', ',') + ' км', mx, H * 0.86);
    x.fillText(st.clock || '', mx, H * 0.22);
    x.globalAlpha = 1;
    // индикаторы поворота (зелёные стрелки) сверху
    const blinkOn = this.blinkPhase < 0.5;
    if (st.blinkL && blinkOn) { x.fillStyle = '#2dff7a'; arrow(x, W * 0.4, H * 0.06, -1, H * 0.08); }
    if (st.blinkR && blinkOn) { x.fillStyle = '#2dff7a'; arrow(x, W * 0.6, H * 0.06, 1, H * 0.08); }
    // контрольные лампы: фары, дальний, стояночный тормоз, давление, двигатель
    let ix = W * 0.27;
    const iy = H * 0.1;
    x.font = `${Math.round(H * 0.1)}px DejaVu Sans, Arial, sans-serif`; x.textAlign = 'left';
    const lamp = (on, col, txt) => { if (!on) return; x.fillStyle = col; x.fillText(txt, ix, iy + H * 0.04); ix += H * 0.17; };
    lamp(st.lights, '#4aa3ff', '≡D');
    lamp(st.highBeam, '#4aa3ff', '≡D≡');
    lamp(st.handbrake, '#ff3b30', '(P)');
    lamp(st.pneumo, '#ffb020', '(!)');
    lamp(st.engineWarn, '#ff8a20', 'ENG');
    lamp(st.wiperOn, '#8ab4d8', 'W');
    if (st.trailerOn) { x.fillStyle = '#8ab4d8'; x.fillText('▭', ix, iy + H * 0.04); }
    x.restore();
    this.clusterTex.needsUpdate = true;
  }

  drawNav(st) {
    const c = this.navCanvas, x = c.getContext('2d');
    const W = c.width, H = c.height;
    x.save();
    x.clearRect(0, 0, W, H);
    // экран навигатора: вид сверху по курсу
    x.fillStyle = '#18242c'; x.fillRect(0, 0, W, H);
    const nav = st.nav;
    if (nav) {
      const view = nav.renderMapCanvas(W, H, { simple: true, northUp: false });
      x.drawImage(view, 0, 0, W, H);
    }
    // верхняя строка: манёвр и расстояние
    if (nav && nav.next) {
      x.fillStyle = '#123a72'; x.fillRect(0, 0, W, H * 0.2);
      x.fillStyle = '#ffffff'; x.font = `bold ${Math.round(H * 0.13)}px DejaVu Sans, Arial, sans-serif`; x.textBaseline = 'middle';
      x.textAlign = 'left';
      x.fillText(nav.next.text, 8, H * 0.105);
    }
    // нижняя строка: остаток пути и время прибытия
    if (nav && nav.dest) {
      x.fillStyle = 'rgba(8,14,20,0.82)'; x.fillRect(0, H * 0.84, W, H * 0.16);
      x.fillStyle = '#d8e8f4'; x.font = `${Math.round(H * 0.1)}px DejaVu Sans, Arial, sans-serif`; x.textBaseline = 'middle'; x.textAlign = 'center';
      x.fillText(nav.statusLine(), W / 2, H * 0.92);
    } else {
      x.fillStyle = 'rgba(8,14,20,0.82)'; x.fillRect(0, H * 0.84, W, H * 0.16);
      x.fillStyle = '#d8e8f4'; x.font = `${Math.round(H * 0.1)}px DejaVu Sans, Arial, sans-serif`; x.textBaseline = 'middle'; x.textAlign = 'center';
      x.fillText(st.clock || '', W / 2, H * 0.92);
    }
    x.restore();
    this.navTex.needsUpdate = true;
  }

  drawTacho(st) { if (this.tachoTex) this.tachoTex.draw(st); }

  // позиции камер зеркал в мире (вызывается игром перед рендером зеркал)
  updateMirrorCameras(worldMatrix, truckYaw) {
    const S = this.spec;
    const camPos = new THREE.Vector3(), camQ = new THREE.Quaternion();
    for (const m of this.mirrors) {
      m.mesh.getWorldPosition(camPos);
      const yaw = truckYaw;
      m.cam.position.copy(camPos);
      if (m.curb) {
        // бордюрное зеркало смотрит вниз-вперёд на правый передний угол
        const dir = new THREE.Vector3(-0.35, -0.75, 0.6).applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
        m.cam.up.set(0, 0, 1);
        m.cam.lookAt(camPos.clone().add(dir));
        m.cam.up.set(0, 1, 0);
      } else {
        // основное зеркало: смотрит назад вдоль прицепа, немного в сторону (ближе к водителю — центр кадра)
        const dir = new THREE.Vector3(-m.side * (m.upper ? 0.1 : 0.06), m.upper ? -0.06 : -0.2, -1).applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
        m.cam.up.set(0, 1, 0);
        m.cam.lookAt(camPos.clone().add(dir));
      }
    }
  }
}

// ------------------------------------------------------------------------------- рисование приборов
function arrow(x, cx, cy, dir, s) {
  x.beginPath();
  x.moveTo(cx - dir * s * 0.6, cy);
  x.lineTo(cx + dir * s * 0.1, cy - s * 0.45);
  x.lineTo(cx + dir * s * 0.1, cy - s * 0.18);
  x.lineTo(cx + dir * s * 0.7, cy - s * 0.18);
  x.lineTo(cx + dir * s * 0.7, cy + s * 0.18);
  x.lineTo(cx + dir * s * 0.1, cy + s * 0.18);
  x.lineTo(cx + dir * s * 0.1, cy + s * 0.45);
  x.closePath(); x.fill();
}

function drawDial(x, cx, cy, r, min, max, step, value, unit, digital, accent, dim, lit, redZones) {
  const a0 = Math.PI * 0.75, a1 = Math.PI * 2.25; // 270°
  x.lineWidth = r * 0.07;
  x.strokeStyle = '#1d2a35';
  x.beginPath(); x.arc(cx, cy, r, a0, a1); x.stroke();
  if (redZones) for (const [z0, z1, col] of redZones) {
    x.strokeStyle = col; x.lineWidth = r * 0.09;
    x.beginPath(); x.arc(cx, cy, r, a0 + (a1 - a0) * (z0 - min) / (max - min), a0 + (a1 - a0) * (z1 - min) / (max - min)); x.stroke();
  }
  const n = Math.round((max - min) / step);
  x.textAlign = 'center'; x.textBaseline = 'middle';
  x.font = `${Math.round(r * 0.17)}px DejaVu Sans, Arial, sans-serif`;
  for (let i = 0; i <= n; i++) {
    const v = min + i * step;
    const a = a0 + (a1 - a0) * (v - min) / (max - min);
    const major = i % 2 === 0;
    x.strokeStyle = v >= (redZones ? redZones[0][0] : 1e9) ? '#ff5040' : (digital ? accent : dim);
    x.globalAlpha = lit;
    x.lineWidth = major ? r * 0.04 : r * 0.02;
    x.beginPath();
    x.moveTo(cx + Math.cos(a) * r * 0.93, cy + Math.sin(a) * r * 0.93);
    x.lineTo(cx + Math.cos(a) * r * (major ? 0.8 : 0.85), cy + Math.sin(a) * r * (major ? 0.8 : 0.85));
    x.stroke();
    if (major) {
      x.fillStyle = digital ? '#d8e6f2' : '#d0d4d8';
      x.fillText(String(v), cx + Math.cos(a) * r * 0.64, cy + Math.sin(a) * r * 0.64);
    }
  }
  x.globalAlpha = 1;
  // заполненная дуга (цифровые щитки) или стрелка
  const va = a0 + (a1 - a0) * clamp((value - min) / (max - min), 0, 1);
  if (digital) {
    x.strokeStyle = accent; x.lineWidth = r * 0.06;
    x.beginPath(); x.arc(cx, cy, r * 0.98, a0, Math.max(a0 + 0.001, va)); x.stroke();
    x.fillStyle = accent;
    x.beginPath(); x.arc(cx + Math.cos(va) * r * 0.98, cy + Math.sin(va) * r * 0.98, r * 0.06, 0, Math.PI * 2); x.fill();
  } else {
    x.strokeStyle = '#ff3b30'; x.lineWidth = r * 0.06; x.lineCap = 'round';
    x.beginPath(); x.moveTo(cx - Math.cos(va) * r * 0.15, cy - Math.sin(va) * r * 0.15); x.lineTo(cx + Math.cos(va) * r * 0.82, cy + Math.sin(va) * r * 0.82); x.stroke();
    x.fillStyle = '#1a1c20'; x.beginPath(); x.arc(cx, cy, r * 0.12, 0, Math.PI * 2); x.fill();
  }
  x.fillStyle = dim; x.font = `${Math.round(r * 0.15)}px DejaVu Sans, Arial, sans-serif`;
  x.fillText(unit, cx, cy + r * 0.42);
  x.textBaseline = 'alphabetic';
}

function makeHubLogo(brand) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 160;
  const x = c.getContext('2d');
  x.fillStyle = '#e6ebf0'; x.strokeStyle = '#e6ebf0'; x.lineWidth = 8;
  x.beginPath(); x.arc(128, 62, 40, 0, Math.PI * 2); x.stroke();
  x.beginPath(); x.moveTo(104, 78); x.lineTo(128, 30); x.lineTo(152, 78); x.lineTo(128, 64); x.closePath(); x.fill();
  x.font = 'bold 40px DejaVu Sans, Arial, sans-serif'; x.textAlign = 'center';
  x.fillText(brand, 128, 144);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makePaperTexture() {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 360;
  const x = c.getContext('2d');
  x.fillStyle = '#f2f0e8'; x.fillRect(0, 0, 256, 360);
  x.fillStyle = '#1a2b4a'; x.font = 'bold 18px DejaVu Sans, Arial, sans-serif';
  x.fillText('НАКЛАДНАЯ № 4827', 18, 34);
  x.font = '11px DejaVu Sans, Arial, sans-serif'; x.fillStyle = '#333';
  const lines = ['Отправитель: Рейнтор Логистик', 'Получатель:  Nordvik Handel', 'Груз: оборудование, 18 т', 'Маршрут: A7 → B17 → E6', 'Отметки: 06:40 / 09:15 / …'];
  lines.forEach((l, i) => x.fillText(l, 18, 62 + i * 18));
  x.strokeStyle = '#555';
  for (let i = 0; i < 12; i++) { x.beginPath(); x.moveTo(18, 170 + i * 14); x.lineTo(238, 170 + i * 14); x.stroke(); }
  for (let i = 0; i < 12; i++) { x.fillStyle = '#444'; x.fillText((1200 + i * 137) + '   ' + (i * 2 + 3) + '   ' + (i * 0.7).toFixed(1), 22, 181 + i * 14); }
  x.strokeStyle = '#2040a0'; x.lineWidth = 2;
  x.strokeRect(150, 320, 80, 28);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makePhoneTexture() {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 256;
  const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, '#1d3557'); g.addColorStop(1, '#0d1b2a');
  x.fillStyle = g; x.fillRect(0, 0, 128, 256);
  x.fillStyle = '#eaf2ff'; x.font = 'bold 34px DejaVu Sans, Arial, sans-serif'; x.textAlign = 'center';
  x.fillText('12:34', 64, 90);
  x.fillStyle = 'rgba(255,255,255,0.9)';
  x.fillRect(8, 140, 112, 56);
  x.fillStyle = '#123'; x.font = 'bold 11px DejaVu Sans, Arial, sans-serif'; x.textAlign = 'left';
  x.fillText('Диспетчер', 14, 156);
  x.font = '10px DejaVu Sans, Arial, sans-serif';
  x.fillText('Груз ждёт на', 14, 172);
  x.fillText('третьем причале.', 14, 186);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeTachoTexture() {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 64;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return {
    tex,
    draw(st) {
      const x = c.getContext('2d');
      x.fillStyle = '#0e1a22'; x.fillRect(0, 0, 128, 64);
      x.fillStyle = '#9fe3ff'; x.font = 'bold 26px DejaVu Sans Mono, monospace'; x.textAlign = 'center'; x.textBaseline = 'middle';
      x.fillText(st.clock || '--:--', 64, 26);
      x.font = '13px DejaVu Sans, Arial, sans-serif';
      x.fillText(' DRIVE  ' + (st.driveTime || '0:00'), 64, 51);
      tex.needsUpdate = true;
    },
  };
}
