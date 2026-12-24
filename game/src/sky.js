// Дальние горы, лес на склонах, облака-гряды на горизонте.
import * as THREE from '../lib/three.module.min.js';
import { clamp, smoothstep, fbm, ridged } from './util.js';
import { G as GU } from './materials.js';

export function buildFarMountains(game) {
  const A = game.assets;
  const N = 160, SIZE = 14000;
  const pos = new Float32Array((N + 1) * (N + 1) * 3);
  const blend = new Float32Array((N + 1) * (N + 1) * 4);
  const col = new Float32Array((N + 1) * (N + 1) * 3);
  let p = 0, b = 0, c = 0;
  for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
    const x = -2200 + (i / N - 0.5) * SIZE, z = -400 + (j / N - 0.5) * SIZE;
    // вокруг игрового мира — плоская «чаша», дальше — горы
    const inX = smoothstep(-3600, -4400, x) + smoothstep(4900, 5800, x);
    const inZ = smoothstep(-4200, -5000, z) + smoothstep(4100, 5000, z);
    const outside = clamp(inX + inZ, 0, 1);
    let m = 0;
    // горы на севере/западе (Альпы) выше
    const north = smoothstep(400, -1800, z);
    const n = ridged(x / 1500 + 2.0, z / 1500 + 5.0, 4, 121);
    const r = ridged(x / 520 + 7.1, z / 520 + 1.3, 3, 122);
    m = Math.pow(n, 1.8) * (500 + 500 * north) + Math.pow(r, 2.2) * 180;
    const fjordSide = smoothstep(0, 900, x) * smoothstep(-900, 200, z) * smoothstep(4300, 3500, z) * (z > 0 ? 1 : 0);
    m *= (1 - fjordSide * 0.8);
    const h = outside * m - (1 - outside) * 40 + (north > 0 ? smoothstep(-3400, -4800, z) * 300 * n : 0);
    pos[p++] = x; pos[p++] = h; pos[p++] = z;
    const rock = smoothstep(120, 330, h + (r - 0.5) * 160);
    blend[b++] = 0; blend[b++] = Math.max(0.15, rock); blend[b++] = 0; blend[b++] = 0;
    const k = 0.8 + 0.35 * fbm(x / 300, z / 300, 2, 9);
    col[c++] = k; col[c++] = k; col[c++] = k;
  }
  const idx = new Uint32Array(N * N * 6);
  let q = 0;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const a = j * (N + 1) + i, bb = a + 1, cc = a + N + 1, d = cc + 1;
    idx[q++] = a; idx[q++] = cc; idx[q++] = bb; idx[q++] = bb; idx[q++] = cc; idx[q++] = d;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aBlend', new THREE.BufferAttribute(blend, 4));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeVertexNormals();
  // тот же шейдер рельефа, что и у земли (снег на вершинах)
  const mat = game.terrainBuilder.material.clone();
  mat.onBeforeCompile = game.terrainBuilder.material.onBeforeCompile;
  mat.customProgramCacheKey = game.terrainBuilder.material.customProgramCacheKey;
  mat.vertexColors = true;
  const mesh = new THREE.Mesh(g, mat);
  mesh.receiveShadow = false;
  mesh.castShadow = false;
  mesh.frustumCulled = false;
  game.scene.add(mesh);
  return mesh;
}
