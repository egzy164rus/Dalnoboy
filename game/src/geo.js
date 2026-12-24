// Мелкие строительные блоки для процедурных моделей (объединение геометрий, скруглённые коробки, профили).
import * as THREE from '../lib/three.module.min.js';

const _v = new THREE.Vector3(), _n = new THREE.Vector3(), _m3 = new THREE.Matrix3(), _nm = new THREE.Matrix3();
const _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3(), _p = new THREE.Vector3();

export class GeoBuilder {
  constructor() {
    this.pos = []; this.nor = []; this.uv = []; this.idx = []; this.col = [];
    this.hasCol = false;
    this.count = 0;
  }

  // добавить геометрию с матрицей (или позиция/поворот/масштаб)
  add(geo, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1, color = null, uvScale = null) {
    let mat;
    if (x instanceof THREE.Matrix4) mat = x;
    else {
      _e.set(rx, ry, rz, 'YXZ'); _q.setFromEuler(_e);
      mat = new THREE.Matrix4().compose(_p.set(x, y, z), _q, _s.set(sx, sy, sz));
    }
    this.addMatrix(geo, mat, color, uvScale);
    return this;
  }

  addMatrix(geo, mat, color = null, uvScale = null) {
    const g = geo.index ? geo : geo;
    const pos = g.attributes.position, nor = g.attributes.normal, uv = g.attributes.uv;
    _nm.getNormalMatrix(mat);
    const base = this.count;
    const n = pos.count;
    const c = color ? (Array.isArray(color) ? color : [color.r, color.g, color.b]) : null;
    if (c) this.hasCol = true;
    for (let i = 0; i < n; i++) {
      _v.fromBufferAttribute(pos, i).applyMatrix4(mat);
      this.pos.push(_v.x, _v.y, _v.z);
      if (nor) { _n.fromBufferAttribute(nor, i).applyMatrix3(_nm).normalize(); this.nor.push(_n.x, _n.y, _n.z); } else this.nor.push(0, 1, 0);
      if (uv) this.uv.push(uv.getX(i) * (uvScale ? uvScale[0] : 1), uv.getY(i) * (uvScale ? uvScale[1] : 1)); else this.uv.push(0, 0);
      if (c) this.col.push(c[0], c[1], c[2]); else this.col.push(1, 1, 1);
    }
    if (g.index) {
      const ix = g.index.array;
      for (let i = 0; i < ix.length; i++) this.idx.push(base + ix[i]);
    } else {
      for (let i = 0; i < n; i++) this.idx.push(base + i);
    }
    this.count += n;
    return this;
  }

  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    if (this.hasCol) g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.count > 65535 ? new THREE.Uint32BufferAttribute(this.idx, 1) : new THREE.Uint16BufferAttribute(this.idx, 1));
    g.computeBoundingSphere(); g.computeBoundingBox();
    return g;
  }
}

// скруглённая коробка с гладкими нормалями
export function roundedBox(w, h, d, r = 0.05, seg = 3) {
  r = Math.min(r, w / 2 - 1e-4, h / 2 - 1e-4, d / 2 - 1e-4);
  const geo = new THREE.BoxGeometry(w, h, d, seg * 2 + 1, seg * 2 + 1, seg * 2 + 1);
  const pos = geo.attributes.position, nor = geo.attributes.normal;
  const hw = w / 2 - r, hh = h / 2 - r, hd = d / 2 - r;
  // сгущаем сетку к краям
  const map = (v, half, inner) => {
    const t = v / half; // -1..1
    const a = Math.abs(t);
    const s = a < 1 / (seg * 2 + 1) * 1.0001 ? 0 : (a - 1 / (seg * 2 + 1)) / (1 - 1 / (seg * 2 + 1));
    return Math.sign(t) * (inner + r * Math.max(0, s));
  };
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const vx = map(x, w / 2, hw), vy = map(y, h / 2, hh), vz = map(z, d / 2, hd);
    const cx = Math.max(-hw, Math.min(hw, vx)), cy = Math.max(-hh, Math.min(hh, vy)), cz = Math.max(-hd, Math.min(hd, vz));
    let dx = vx - cx, dy = vy - cy, dz = vz - cz;
    const l = Math.hypot(dx, dy, dz) || 1;
    dx /= l; dy /= l; dz /= l;
    pos.setXYZ(i, cx + dx * r, cy + dy * r, cz + dz * r);
    nor.setXYZ(i, dx, dy, dz);
  }
  geo.computeBoundingSphere();
  return geo;
}

// выпуклая коробка (пухлая панель): середина граней выгибается наружу
export function pillowBox(w, h, d, r = 0.1, bulge = 0.05, seg = 6) {
  const g = new THREE.BoxGeometry(w, h, d, seg, seg, seg);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const nx = x / (w / 2), ny = y / (h / 2), nz = z / (d / 2);
    const k = 1 - Math.max(Math.abs(nx) * (Math.abs(ny) < 0.99 ? 0 : 1), 0);
    const bx = bulge * (1 - ny * ny) * (1 - nz * nz);
    const by = bulge * (1 - nx * nx) * (1 - nz * nz);
    const bz = bulge * (1 - nx * nx) * (1 - ny * ny);
    x += Math.sign(nx) * bx * (Math.abs(nx) > 0.999 ? 1 : 0);
    y += Math.sign(ny) * by * (Math.abs(ny) > 0.999 ? 1 : 0);
    z += Math.sign(nz) * bz * (Math.abs(nz) > 0.999 ? 1 : 0);
    pos.setXYZ(i, x, y, z);
  }
  g.computeVertexNormals();
  return g;
}

// геометрия «профиль вдоль кривой» — трубы, шланги, дуги
export function tubeAlong(points, radius, radial = 8, tubular = 24, closed = false) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => (p.isVector3 ? p : new THREE.Vector3(p[0], p[1], p[2]))), closed, 'centripetal');
  return new THREE.TubeGeometry(curve, tubular, radius, radial, closed);
}

// экструдированный контур (Shape в XY) на глубину d с фаской
export function extrudeShape(points, d, bevel = 0.0, bevelSeg = 2, curveSeg = 6) {
  const shape = new THREE.Shape(points.map((p) => new THREE.Vector2(p[0], p[1])));
  const g = new THREE.ExtrudeGeometry(shape, { depth: d, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: bevelSeg, curveSegments: curveSeg });
  g.translate(0, 0, -d / 2);
  g.computeVertexNormals();
  return g;
}

// боковая стенка-профиль: задаётся контуром (x=вперёд, y=вверх) и шириной по z
export function profileExtrude(profileXY, width, bevel = 0.04, bevelSeg = 3) {
  // profileXY — массив [x,y] (x вперёд по ходу, y вверх); экструдируем по Z
  const g = extrudeShape(profileXY, Math.max(0.01, width - bevel * 2), bevel, bevelSeg);
  return g;
}

// коробка с разными UV-размерами граней в метрах (для кирпича, бетона)
export function boxUV(w, h, d, scale = 1, anchorY = 0) {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv;
  const pos = g.attributes.position;
  const nor = g.attributes.normal;
  for (let i = 0; i < uv.count; i++) {
    const nx = Math.abs(nor.getX(i)), ny = Math.abs(nor.getY(i));
    const x = pos.getX(i), y = pos.getY(i) + anchorY, z = pos.getZ(i);
    let u, v;
    if (ny > 0.5) { u = x; v = z; } else if (nx > 0.5) { u = z; v = y; } else { u = x; v = y; }
    uv.setXY(i, u * scale, v * scale);
  }
  return g;
}

export const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
export const cyl = (r0, r1, h, seg = 12, open = false) => new THREE.CylinderGeometry(r0, r1, h, seg, 1, open);
export const sphere = (r, ws = 12, hs = 8) => new THREE.SphereGeometry(r, ws, hs);
export const plane = (w, h, sw = 1, sh = 1) => new THREE.PlaneGeometry(w, h, sw, sh);

// Плоское освещение-«окружение» для иерархии: назначить тени всем мешам
export function enableShadows(obj, cast = true, receive = true) {
  obj.traverse((o) => { if (o.isMesh) { o.castShadow = cast; o.receiveShadow = receive; } });
  return obj;
}
export function setLayer(obj, layer) { obj.traverse((o) => o.layers.set(layer)); return obj; }
