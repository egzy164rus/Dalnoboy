// Шейдерные правки материалов: влажный асфальт с лужами и отражениями, снег, колыхание растительности, износ краски.
import * as THREE from '../lib/three.module.min.js';

// Общие униформы, разделяемые всеми материалами (обновляются один раз за кадр).
export const G = {
  uWetness: { value: 0 },      // 0..1 влажность покрытия
  uPuddle: { value: 0 },       // 0..1 заполнение луж
  uSnow: { value: 0 },         // 0..1 снежный покров
  uTime: { value: 0 },
  uWind: { value: 0.3 },
  uRainRipple: { value: 0 },   // рябь от дождя на лужах
  uNight: { value: 0 },
  uSkyRefl: { value: new THREE.Color(0.5, 0.6, 0.8) }, // цвет неба для отражений в лужах
  uTruckPos: { value: new THREE.Vector3(0, -1000, 0) }, // для брызг/колей
  uLampOn: { value: 0 },
};

const COMMON_FRAG_PARS = /* glsl */`
uniform float uWetness; uniform float uPuddle; uniform float uSnow; uniform float uTime; uniform float uRainRipple; uniform float uNight; uniform vec3 uSkyRefl;
float whash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
float wnoise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(whash(i),whash(i+vec2(1,0)),f.x), mix(whash(i+vec2(0,1)), whash(i+vec2(1,1)),f.x), f.y); }
`;

const ROAD_VERT_PARS = /* glsl */`
varying vec3 vWPos; varying vec2 vRoadUV;
`;
const ROAD_VERT_MAIN = /* glsl */`
  vec4 wposR = vec4( transformed, 1.0 );
  #ifdef USE_INSTANCING
    wposR = instanceMatrix * wposR;
  #endif
  wposR = modelMatrix * wposR;
  vWPos = wposR.xyz;
  vRoadUV = uv;
`;

// ---------------- асфальт с лужами
export function patchRoad(material) {
  material.userData.road = true;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uWetness = G.uWetness; shader.uniforms.uPuddle = G.uPuddle; shader.uniforms.uSnow = G.uSnow; shader.uniforms.uTime = G.uTime;
    shader.uniforms.uRainRipple = G.uRainRipple; shader.uniforms.uNight = G.uNight; shader.uniforms.uSkyRefl = G.uSkyRefl;
    shader.uniforms.uTruckPos = G.uTruckPos;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n' + ROAD_VERT_PARS + '\nattribute float aTrack; varying float vTrack;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + ROAD_VERT_MAIN + '\n vTrack = aTrack;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + COMMON_FRAG_PARS + '\nuniform vec3 uTruckPos; varying vec3 vWPos; varying vec2 vRoadUV; varying float vTrack;\nfloat gPuddle = 0.0; float gWet = 0.0; float gSnowR = 0.0;')
      .replace('#include <map_fragment>', /* glsl */`#include <map_fragment>
        {
          vec2 wp = vWPos.xz;
          // маска луж: крупные низкочастотные пятна + накопление в колее
          float pm = wnoise(wp * 0.11) * 0.55 + wnoise(wp * 0.31 + 7.0) * 0.3 + wnoise(wp * 0.9 + 3.0) * 0.15;
          pm += vTrack * 0.22;
          gPuddle = smoothstep(0.78 - uPuddle * 0.5, 0.86 - uPuddle * 0.5, pm) * step(0.02, uPuddle);
          gWet = clamp(uWetness * (0.75 + 0.25 * wnoise(wp * 0.4)), 0.0, 1.0);
          // влажный асфальт темнее и насыщеннее, лужа — почти чёрная
          diffuseColor.rgb *= mix(1.0, 0.50, gWet);
          diffuseColor.rgb *= mix(1.0, 0.38, gPuddle);
          // колея: потёртый блестящий асфальт на траектории колёс
          diffuseColor.rgb *= mix(1.0, 0.86, vTrack * 0.55);
          // снег на дороге: по краям и островками на полотне
          float sn = wnoise(wp * 0.35) * 0.6 + wnoise(wp * 1.3 + 5.0) * 0.4;
          float edge = abs(vRoadUV.x);
          float cov = uSnow * smoothstep(0.42, 0.7, sn + edge * 0.55 + vTrack * -0.25 + uSnow * 0.35);
          gSnowR = clamp(cov, 0.0, 1.0);
          vec3 snowCol = vec3(0.86, 0.89, 0.95) * (0.9 + 0.1 * sn);
          diffuseColor.rgb = mix(diffuseColor.rgb, snowCol, gSnowR * 0.93);
        }`)
      .replace('#include <roughnessmap_fragment>', /* glsl */`#include <roughnessmap_fragment>
        {
          float r0 = roughnessFactor;
          r0 = mix(r0, r0 * 0.42, gWet);                 // мокрый асфальт более гладкий
          r0 = mix(r0, 0.045, gPuddle);                  // лужа — зеркало
          r0 = mix(r0, r0 * 0.7, vTrack * 0.3);
          r0 = mix(r0, 0.55, gSnowR);
          roughnessFactor = r0;
        }`)
      .replace('#include <normal_fragment_maps>', /* glsl */`#include <normal_fragment_maps>
        {
          // лужа: почти плоская поверхность с рябью от дождя
          if (gPuddle > 0.01) {
            vec2 wp = vWPos.xz;
            vec2 rp = vec2(0.0);
            if (uRainRipple > 0.01) {
              vec2 cell = floor(wp * 2.2);
              for (int k = 0; k < 2; k++) {
                vec2 c2 = cell + vec2(float(k) * 0.5, float(k) * 0.37);
                vec2 f2 = fract(wp * 2.2) - vec2(whash(c2), whash(c2 + 3.7)) * 0.6 - 0.2;
                float ph = fract(uTime * 1.7 + whash(c2 + 9.1));
                float rr = length(f2);
                float w = sin((rr - ph * 0.5) * 70.0) * smoothstep(0.5, 0.0, rr) * (1.0 - ph) * uRainRipple;
                rp += normalize(f2 + 1e-4) * w;
              }
            }
            vec3 pn = normalize( (viewMatrix * vec4(normalize(vec3(rp.x * 0.25, 1.0, rp.y * 0.25)), 0.0)).xyz );
            normal = normalize(mix(normal, pn, gPuddle * 0.97));
          }
          if (gSnowR > 0.01) { normal = normalize(mix(normal, nonPerturbedNormal, gSnowR * 0.6)); }
        }`)
      .replace('#include <emissivemap_fragment>', /* glsl */`#include <emissivemap_fragment>
        {
          // дешёвое отражение неба и огней в лужах (дополняет карту окружения)
          if (gPuddle > 0.02) {
            vec3 V = normalize(cameraPosition - vWPos);
            float fres = pow(1.0 - clamp(V.y, 0.0, 1.0), 4.0);
            totalEmissiveRadiance += uSkyRefl * gPuddle * (0.12 + 0.88 * fres) * 0.55;
          }
        }`);
  };
  material.customProgramCacheKey = () => 'road_v1';
  return material;
}

// ---------------- грунт / трава / гравий с мокрым затемнением и снегом
export function patchGround(material, opts = {}) {
  const snowAmt = opts.snow != null ? opts.snow : 1.0;
  const wetAmt = opts.wet != null ? opts.wet : 0.5;
  const key = 'ground_' + snowAmt + '_' + wetAmt + (opts.key || '');
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uWetness = G.uWetness; shader.uniforms.uSnow = G.uSnow; shader.uniforms.uTime = G.uTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n' + ROAD_VERT_PARS)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + ROAD_VERT_MAIN);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + COMMON_FRAG_PARS + '\nvarying vec3 vWPos; varying vec2 vRoadUV;')
      .replace('#include <map_fragment>', /* glsl */`#include <map_fragment>
        {
          vec2 wp = vWPos.xz;
          float gW = clamp(uWetness, 0.0, 1.0) * ${wetAmt.toFixed(3)};
          diffuseColor.rgb *= mix(1.0, 0.62, gW);
          float sn = wnoise(wp * 0.23) * 0.55 + wnoise(wp * 0.8 + 5.0) * 0.3 + wnoise(wp * 3.1) * 0.15;
          float cov = uSnow * ${snowAmt.toFixed(3)} * smoothstep(0.62 - uSnow * 0.6, 0.74 - uSnow * 0.6, sn + uSnow * 0.25);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.88, 0.91, 0.96) * (0.9 + 0.12 * sn), clamp(cov, 0.0, 1.0) * 0.96);
        }`);
  };
  material.customProgramCacheKey = () => key;
  return material;
}

// ---------------- растительность: колыхание на ветру
export function patchWind(material, strength = 0.12, key = 'wind') {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = G.uTime; shader.uniforms.uWind = G.uWind;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime; uniform float uWind;')
      .replace('#include <begin_vertex>', /* glsl */`#include <begin_vertex>
        {
          vec4 wpos = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            wpos = instanceMatrix * wpos;
          #endif
          wpos = modelMatrix * wpos;
          float ph = wpos.x * 0.35 + wpos.z * 0.27;
          float sway = sin(uTime * 1.7 + ph) * 0.6 + sin(uTime * 3.1 + ph * 1.7) * 0.25 + sin(uTime * 7.3 + ph * 3.1) * 0.1 * uWind;
          float k = ${strength.toFixed(4)} * (0.3 + uWind * 1.6);
          transformed.x += sway * k;
          transformed.z += cos(uTime * 1.3 + ph) * k * 0.5;
        }`);
  };
  material.customProgramCacheKey = () => key + strength;
  return material;
}

// ---------------- окрашенный металл (кузов) с дорожной грязью снизу
export function patchDirt(material, amount = 1.0) {
  material.userData.dirt = amount;
  material.userData.dirtU = { value: amount };
  material.customProgramCacheKey = () => 'dirt_v1';
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uDirt = material.userData.dirtU || (material.userData.dirtU = { value: amount });
    shader.uniforms.uWetness = G.uWetness;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLPos; varying vec3 vWPosD;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n vLPos = position; vWPosD = (modelMatrix * vec4(position, 1.0)).xyz;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uDirt; varying vec3 vLPos; varying vec3 vWPosD;\n' + COMMON_FRAG_PARS)
      .replace('#include <map_fragment>', /* glsl */`#include <map_fragment>
        {
          // грязь: больше внизу, пятнами, сильнее при дожде
          float hz = clamp(vLPos.y / 2.2, 0.0, 1.0);
          float n = wnoise(vWPosD.xz * 3.0 + vWPosD.y * 2.0) * 0.6 + wnoise(vWPosD.xz * 11.0 + vWPosD.y * 7.0) * 0.4;
          float d = uDirt * (1.0 + uWetness * 0.6) * (1.0 - smoothstep(0.05, 0.75, hz)) * smoothstep(0.25, 0.7, n + (1.0 - hz) * 0.45);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.24, 0.19, 0.13) * (0.7 + 0.6 * n), clamp(d, 0.0, 0.85));
        }`)
      .replace('#include <roughnessmap_fragment>', /* glsl */`#include <roughnessmap_fragment>
        {
          float hz2 = clamp(vLPos.y / 2.2, 0.0, 1.0);
          float n2 = wnoise(vWPosD.xz * 3.0 + vWPosD.y * 2.0) * 0.6 + wnoise(vWPosD.xz * 11.0 + vWPosD.y * 7.0) * 0.4;
          float d2 = uDirt * (1.0 + uWetness * 0.6) * (1.0 - smoothstep(0.05, 0.75, hz2)) * smoothstep(0.25, 0.7, n2 + (1.0 - hz2) * 0.45);
          roughnessFactor = mix(roughnessFactor, 0.95, clamp(d2, 0.0, 1.0));
          // мокрый кузов блестит сильнее
          roughnessFactor = mix(roughnessFactor, roughnessFactor * 0.45, uWetness * (1.0 - d2) * 0.8);
        }`);
  };
  return material;
}

export function updateSharedUniforms(weather, dt) {
  G.uTime.value = weather.time;
  G.uWetness.value = weather.wetness;
  G.uPuddle.value = Math.max(0, (weather.wetness - 0.35) / 0.65);
  G.uSnow.value = weather.snowCover;
  G.uWind.value = weather.current.wind;
  G.uRainRipple.value = weather.current.rain;
  G.uNight.value = weather.nightFactor || 0;
  if (weather.fogColorNow) G.uSkyRefl.value.copy(weather.fogColorNow).lerp(weather.skyLightColor || weather.fogColorNow, 0.4);
  G.uLampOn.value = weather.lampOn;
}
