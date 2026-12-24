// Меши рельефа: чанки с точным «пришиванием» к дорогам, вода, дальние горы.
import * as THREE from '../lib/three.module.min.js';
import { patchGround, G as GU } from './materials.js';
import { clamp, lerp, smoothstep, fbm, ridged } from './util.js';
import { REG, fjordShoreZ, portShoreX } from './worldmap.js';
import { WORLD, WATER_Y, isViaduct } from './terrain.js';

const STEP = 40;        // размер чанка, м
const INNER = 2.5;      // шаг сетки вблизи дорог, м
const INNER_R = 60;     // радиус подробной зоны от дороги, м
const VERT_RES = 48;    // вершин на сторону для «обычных» чанков

export class TerrainBuilder {
  constructor(game, map, terrain, assets) {
    this.game = game; this.map = map; this.terrain = terrain; this.assets = assets;
    this.chunks = new Map();
    this.group = new THREE.Group();
    game.scene.add(this.group);
    this.buildMaterial();
    this.waterY = WATER_Y;
  }

  buildMaterial() {
    const A = this.assets, T = A.tex;
    const mat = new THREE.MeshStandardMaterial({ map: T.grass, normalMap: T.grassN, roughness: 1.0, metalness: 0.0, vertexColors: true });
    const regNoise = T.rock;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uGrass = { value: T.grass };
      shader.uniforms.uDirt = { value: T.dirt };
      shader.uniforms.uRock = { value: T.rock };
      shader.uniforms.uSnowT = { value: T.snow };
      shader.uniforms.uRockN = { value: T.rockN };
      shader.uniforms.uDirtN = { value: T.dirtN };
      shader.uniforms.uSnowN = { value: T.snowN };
      shader.uniforms.uWetness = GU.uWetness; shader.uniforms.uSnow = GU.uSnow; shader.uniforms.uTime = GU.uTime;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec4 aBlend; varying vec4 vBlend; varying vec3 vWPosT; varying vec3 vWN;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\n vBlend = aBlend; vec4 wpT = modelMatrix * vec4(transformed, 1.0); vWPosT = wpT.xyz; vWN = normalize(mat3(modelMatrix) * normal);');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', /* glsl */`#include <common>
          uniform sampler2D uGrass, uDirt, uRock, uSnowT, uRockN, uDirtN, uSnowN;
          uniform float uWetness, uSnow, uTime;
          varying vec4 vBlend; varying vec3 vWPosT; varying vec3 vWN;
          float thash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
          float tnoise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(thash(i),thash(i+vec2(1,0)),f.x), mix(thash(i+vec2(0,1)), thash(i+vec2(1,1)),f.x), f.y); }
          vec3 tN; float gSnowT = 0.0;`)
        .replace('#include <map_fragment>', /* glsl */`
          {
            vec2 wp = vWPosT.xz;
            float slope = 1.0 - normalize(vWN).y;
            float n1 = tnoise(wp * 0.045), n2 = tnoise(wp * 0.21 + 3.0), n3 = tnoise(wp * 1.1 + 9.0);
            // четыре текстуры в разных масштабах, чтобы не было заметного тайлинга
            vec3 grassA = texture2D(uGrass, wp / 5.5).rgb;
            vec3 grassB = texture2D(uGrass, wp / 23.0 + 0.37).rgb;
            vec3 grass = mix(grassA, grassB, 0.45) * (0.8 + 0.4 * n2);
            vec3 dirt = texture2D(uDirt, wp / 4.2).rgb * (0.8 + 0.4 * n3);
            vec3 rock = texture2D(uRock, vec2(wp.x + wp.y, vWPosT.y * 1.6) / 7.5).rgb * (0.75 + 0.5 * n2);
            vec3 rockTop = texture2D(uRock, wp / 8.5).rgb;
            rock = mix(rockTop, rock, smoothstep(0.25, 0.6, slope) * 0.8);
            vec3 snowT = texture2D(uSnowT, wp / 6.0).rgb;
            float wDirt = clamp(vBlend.x + (n2 - 0.5) * 0.35, 0.0, 1.0);
            float wRock = clamp(vBlend.y + smoothstep(0.28, 0.5, slope + (n1 - 0.5) * 0.2) , 0.0, 1.0);
            float wField = vBlend.z;      // пашня / поле
            float wSand = vBlend.w;       // берег
            // поле: борозды
            float furrow = 0.85 + 0.25 * sin((wp.x * 0.8 + wp.y * 0.6) * 6.5 + n1 * 3.0);
            vec3 fieldCol = vec3(0.42, 0.33, 0.22) * furrow * (0.8 + 0.3 * n2);
            if (vBlend.z > 1.2) fieldCol = vec3(0.62, 0.52, 0.28) * furrow;  // спелое поле
            if (vBlend.z > 1.7) fieldCol = vec3(0.30, 0.40, 0.16) * furrow;  // озимые
            vec3 col = mix(grass, dirt, wDirt);
            col = mix(col, fieldCol, clamp(wField, 0.0, 1.0) * (1.0 - wDirt));
            col = mix(col, vec3(0.62, 0.56, 0.44) * (0.85 + 0.3 * n3), wSand);
            col = mix(col, rock, wRock);
            col *= vColor.rgb;
            // снег: высоко в горах и/или по погоде, но не на крутых скалах
            float alt = vWPosT.y;
            float altSnow = smoothstep(170.0, 260.0, alt + (n1 - 0.5) * 120.0 + (n2 - 0.5) * 30.0);
            float wS = max(altSnow, uSnow * smoothstep(0.18, 0.36, n2 * 0.5 + n3 * 0.2 + uSnow * 0.65) * (1.0 - wSand));
            wS *= (1.0 - smoothstep(0.55, 0.8, slope + (n3 - 0.5) * 0.2) * (1.0 - altSnow * 0.55));
            gSnowT = clamp(wS, 0.0, 1.0);
            col = mix(col, snowT, gSnowT);
            diffuseColor.rgb *= col * 1.08;
            // мокрый грунт темнеет
            diffuseColor.rgb *= mix(1.0, 0.66, uWetness * 0.8 * (1.0 - gSnowT));
            tN = mix(vec3(0.0, 0.0, 1.0), texture2D(uRockN, wp / 7.5).xyz * 2.0 - 1.0, wRock);
          }`)
        .replace('#include <normal_fragment_maps>', /* glsl */`#include <normal_fragment_maps>
          {
            vec3 dn = texture2D(uDirtN, vWPosT.xz / 4.2).xyz * 2.0 - 1.0;
            vec3 rn = texture2D(uRockN, vec2(vWPosT.x + vWPosT.z, vWPosT.y * 1.6) / 7.5).xyz * 2.0 - 1.0;
            float wr = clamp(vBlend.y + smoothstep(0.28, 0.5, 1.0 - normalize(vWN).y), 0.0, 1.0);
            vec3 nt = normalize(mix(normal, normalize(normal + (viewMatrix * vec4(mix(dn.x, rn.x, wr), 0.0, mix(dn.y, rn.y, wr), 0.0)).xyz * 0.45), 1.0 - gSnowT * 0.7));
            normal = nt;
          }`);
    };
    mat.customProgramCacheKey = () => 'terrain_v1';
    this.material = mat;
  }

  // ------------------------------------------------------------------ чанки
  ensureAround(x, z, radius, budgetMs = 6) {
    const cx0 = Math.floor((x - radius) / STEP), cx1 = Math.floor((x + radius) / STEP);
    const cz0 = Math.floor((z - radius) / STEP), cz1 = Math.floor((z + radius) / STEP);
    const t0 = performance.now();
    const centerI = Math.floor(x / STEP), centerJ = Math.floor(z / STEP);
    // строим от центра к краям
    const todo = [];
    for (let j = cz0; j <= cz1; j++) for (let i = cx0; i <= cx1; i++) {
      const k = i + ',' + j;
      if (this.chunks.has(k)) continue;
      const d = Math.hypot(i - centerI, j - centerJ) * STEP;
      if (d > radius) continue;
      todo.push([d, i, j]);
    }
    todo.sort((a, b) => a[0] - b[0]);
    for (const [, i, j] of todo) {
      this.buildChunk(i, j);
      if (performance.now() - t0 > budgetMs) break;
    }
    // выгрузить далёкие
    if (this.chunks.size > 620) {
      for (const [k, c] of this.chunks) {
        const d = Math.hypot(c.x - x, c.z - z);
        if (d > radius + 140) { this.group.remove(c.mesh); c.mesh.geometry.dispose(); this.chunks.delete(k); }
      }
    }
    return todo.length;
  }

  buildChunk(i, j) {
    const x0 = i * STEP, z0 = j * STEP;
    const T = this.terrain;
    const ri = {};
    // ближайшая дорога к центру чанка
    T.roadInfo(x0 + STEP / 2, z0 + STEP / 2, ri);
    const roadNear = ri.dist < 150;
    let pos, blend, idx;
    const far = ri.dist > 260;
    const res = roadNear ? 0 : far ? 10 : 22;
    let n;
    if (roadNear) {
      // подробная сетка: вершины на регулярной сетке (INNER) вблизи дороги, крупнее вдали
      const m = STEP / INNER; // 16
      const half = m;
      // уровни: -half..half в «внутренней» области (вокруг дороги) и ещё наружу с шагом 5
      n = 0;
      const xs = [], zs = [];
      // координаты: от x0 до x0+STEP; находим область чанка вблизи дороги
      const N1 = m + 1;
      const gridN = N1;
      pos = new Float32Array(gridN * gridN * 3); blend = new Float32Array(gridN * gridN * 4);
      let p = 0, b = 0;
      for (let jj = 0; jj < gridN; jj++) for (let ii = 0; ii < gridN; ii++) {
        const x = x0 + ii * INNER, z = z0 + jj * INNER;
        const h = T.groundHeight(x, z, ri, true);
        pos[p++] = x; pos[p++] = h; pos[p++] = z;
        this.blendAt(x, z, h, ri, blend, b); b += 4;
      }
      idx = new Uint16Array((gridN - 1) * (gridN - 1) * 6);
      let q = 0;
      for (let jj = 0; jj < gridN - 1; jj++) for (let ii = 0; ii < gridN - 1; ii++) {
        const a = jj * gridN + ii, bb = a + 1, c = a + gridN, d = c + 1;
        idx[q++] = a; idx[q++] = c; idx[q++] = bb; idx[q++] = bb; idx[q++] = c; idx[q++] = d;
      }
      n = gridN;
    } else {
      const N1 = res + 1;
      const st = STEP / res;
      pos = new Float32Array(N1 * N1 * 3); blend = new Float32Array(N1 * N1 * 4);
      let p = 0, b = 0;
      for (let jj = 0; jj < N1; jj++) for (let ii = 0; ii < N1; ii++) {
        const x = x0 + ii * st, z = z0 + jj * st;
        const h = far ? this.farHeight(x, z) : T.groundHeight(x, z, ri, true);
        pos[p++] = x; pos[p++] = h; pos[p++] = z;
        this.blendAt(x, z, h, ri, blend, b); b += 4;
      }
      idx = new Uint16Array(res * res * 6);
      let q = 0;
      for (let jj = 0; jj < res; jj++) for (let ii = 0; ii < res; ii++) {
        const a = jj * N1 + ii, bb = a + 1, c = a + N1, d = c + 1;
        idx[q++] = a; idx[q++] = c; idx[q++] = bb; idx[q++] = bb; idx[q++] = c; idx[q++] = d;
      }
      n = N1;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const col = new Float32Array(n * n * 3);
    this.colors(pos, col);
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('aBlend', new THREE.BufferAttribute(blend, 4));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.computeVertexNormals();
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, this.material);
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    this.group.add(mesh);
    this.chunks.set(i + ',' + j, { mesh, x: x0 + STEP / 2, z: z0 + STEP / 2 });
  }

  farHeight(x, z) {
    const T = this.terrain;
    return T.sample(x, z);
  }

  colors(pos, col) {
    // оттенок травы/земли зависит от положения — пятна разного тона
    for (let k = 0, i = 0; k < pos.length; k += 3, i += 3) {
      const x = pos[k], z = pos[k + 2];
      const n = fbm(x / 160, z / 160, 3, 71);
      const n2 = fbm(x / 37, z / 37, 2, 72);
      col[i] = 0.86 + 0.26 * n + 0.06 * n2;
      col[i + 1] = 0.9 + 0.16 * n;
      col[i + 2] = 0.82 + 0.18 * n2;
    }
  }

  // веса материалов в точке: грязь, скала, поле, песок
  blendAt(x, z, h, ri, out, b) {
    const T = this.terrain;
    const r = ri.route;
    const dist = ri.dist;
    let dirt = 0, rock = 0, field = 0, sand = 0;
    const reg = T.regionAt(x, z, ri);
    const n = fbm(x / 60, z / 60, 2, 81);
    if (r) {
      const hw = r.hw ? r.hw[ri.i] : 4;
      const verge = smoothstep(hw + 1.0, hw + 3.0, dist) * smoothstep(hw + 13, hw + 5, dist);
      dirt = Math.max(dirt, verge * (0.25 + 0.5 * n) * (reg === REG.ALPS ? 0.8 : 1.0));
      if (r.type === 'port' || reg === REG.PORT) dirt = Math.max(dirt, 0.5);
    }
    // скалы: крутые склоны и высота
    const e = 6;
    const hx = T.groundHeight(x + e, z, {}, false) - T.groundHeight(x - e, z, {}, false);
    const hz = T.groundHeight(x, z + e, {}, false) - T.groundHeight(x, z - e, {}, false);
    const slope = Math.hypot(hx, hz) / (2 * e);
    rock = smoothstep(0.28, 0.6, slope + (n - 0.5) * 0.25);
    if (reg === REG.ALPS) rock = Math.max(rock, smoothstep(70, 150, h + (n - 0.5) * 60) * 0.8);
    // поля: в деревне и на автобане, пятнами
    const fn = fbm(x / 240, z / 240, 2, 91);
    if (reg === REG.VILLAGE || (reg === REG.AUTOBAHN && dist > 40 && ri.route && ri.route.type === 'autobahn')) {
      const f = smoothstep(0.5, 0.6, fn) * smoothstep(32, 60, dist) * (1 - rock);
      field = f * (1 + Math.floor(fbm(x / 400, z / 400, 2, 92) * 2.99) * 0.5);
    }
    // берег у воды
    const shore = fjordShoreZ(x);
    if (x > 500) {
      const d = z - shore;
      if (d > -60 && d < 90) sand = Math.max(sand, smoothstep(90, 20, Math.abs(d - 15)) * 0.9);
    }
    if (z > 600 && x > 2000 && h < 2.2 && h > -1.5) sand = Math.max(sand, smoothstep(2.2, 0.4, h) * 0.8);
    out[b] = dirt; out[b + 1] = rock; out[b + 2] = field; out[b + 3] = sand;
  }

  // ------------------------------------------------------------------ вода
  buildWater() {
    const T = this.terrain;
    const A = this.assets;
    // фьорд: полоса воды южнее берега
    const g = new THREE.Group();
    this.waterMat = new THREE.MeshStandardMaterial({ color: 0x1a3a4a, roughness: 0.14, metalness: 0.55, normalMap: A.tex.waterN, normalScale: new THREE.Vector2(0.35, 0.35) });
    const mat = this.waterMat;
    // общий огромный прямоугольник воды на уровне WATER_Y, скрытый рельефом там, где суша
    const W = new THREE.PlaneGeometry(9000, 9000, 1, 1).rotateX(-Math.PI / 2);
    const uv = W.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 600, uv.getY(i) * 600);
    const water = new THREE.Mesh(W, mat);
    water.position.set(650, WATER_Y, -100);
    water.receiveShadow = false;
    g.add(water);
    this.water = water;
    // прибрежная пена у берега фьорда и порта — тонкие светлые полосы
    this.group.add(g);
    this.waterGroup = g;
  }

  update(dt, weather) {
    // рябь воды движется
    const t = weather ? weather.time : 0;
    const nm = this.waterMat.normalMap;
    nm.offset.set(t * 0.012, t * 0.008);
    if (weather) {
      const d = weather.dayFactor, night = weather.nightFactor;
      const c = new THREE.Color().setRGB(0.10, 0.22, 0.28).multiplyScalar(0.15 + 0.85 * d);
      this.waterMat.color.copy(c);
      this.waterMat.roughness = 0.1 + 0.1 * weather.current.wind + 0.25 * weather.current.rain;
    }
  }
}
