// Ресурсы: загрузка процедурных текстур и общие материалы (PBR, с подстройкой под погоду).
import * as THREE from '../lib/three.module.min.js';

const TEX_NAMES = [
  ['asphalt.jpg', 'asphalt', { srgb: true }], ['asphalt_n.jpg', 'asphaltN', {}], ['asphalt_orm.jpg', 'asphaltORM', {}],
  ['paint.png', 'paint', { srgb: true, repeat: true }],
  ['grass.jpg', 'grass', { srgb: true }], ['grass_n.jpg', 'grassN', {}],
  ['gravel.jpg', 'gravel', { srgb: true }], ['gravel_n.jpg', 'gravelN', {}],
  ['dirt.jpg', 'dirt', { srgb: true }], ['dirt_n.jpg', 'dirtN', {}],
  ['rock.jpg', 'rock', { srgb: true }], ['rock_n.jpg', 'rockN', {}],
  ['snow.jpg', 'snow', { srgb: true }], ['snow_n.jpg', 'snowN', {}],
  ['brick.jpg', 'brick', { srgb: true }], ['brick_n.jpg', 'brickN', {}],
  ['plaster.jpg', 'plaster', { srgb: true }], ['plaster_n.jpg', 'plasterN', {}],
  ['roof.jpg', 'roof', { srgb: true }], ['roof_n.jpg', 'roofN', {}],
  ['concrete.jpg', 'concrete', { srgb: true }], ['concrete_n.jpg', 'concreteN', {}],
  ['metal_corr.jpg', 'metalCorr', { srgb: true }], ['metal_corr_n.jpg', 'metalCorrN', {}], ['metal_worn.jpg', 'metalWorn', { srgb: true }],
  ['wood.jpg', 'wood', { srgb: true }], ['wood_n.jpg', 'woodN', {}],
  ['cobble.jpg', 'cobble', { srgb: true }], ['cobble_n.jpg', 'cobbleN', {}],
  ['windows.jpg', 'windows', { srgb: true, clamp: true }], ['windows_lit.jpg', 'windowsLit', { srgb: true, clamp: true }],
  ['facade_0.jpg', 'facade0', { srgb: true, clamp: true }], ['facade_1.jpg', 'facade1', { srgb: true, clamp: true }], ['facade_2.jpg', 'facade2', { srgb: true, clamp: true }],
  ['leaf_cluster.png', 'leaf', { srgb: true, clamp: true }], ['pine_branch.png', 'pineBranch', { srgb: true, clamp: true }],
  ['bark.jpg', 'bark', { srgb: true }], ['bark_n.jpg', 'barkN', {}],
  ['grass_blades.png', 'grassBlades', { srgb: true, clamp: true }],
  ['smoke.png', 'smoke', { srgb: true, clamp: true }], ['spray.png', 'spray', { srgb: true, clamp: true }],
  ['blob.png', 'blob', { srgb: true, clamp: true }], ['glow.png', 'glow', { srgb: true, clamp: true }],
  ['raindrop.png', 'raindrop', { srgb: true, clamp: true }], ['snowflake.png', 'snowflake', { srgb: true, clamp: true }],
  ['cloud.png', 'cloud', { srgb: true, clamp: true }], ['water_n.jpg', 'waterN', {}], ['puddle.png', 'puddle', { clamp: true }],
  ['plate.jpg', 'plate', { srgb: true, clamp: true }], ['tarp.jpg', 'tarp', { srgb: true }], ['tarp_n.jpg', 'tarpN', {}],
  ['mud.png', 'mud', { srgb: true, clamp: true }], ['plastic.jpg', 'plastic', { srgb: true }], ['plastic_n.jpg', 'plasticN', {}],
  ['leather.jpg', 'leather', { srgb: true }], ['leather_n.jpg', 'leatherN', {}],
  ['tyre_side.jpg', 'tyreSide', { srgb: true, clamp: true }], ['tyre_tread.jpg', 'tyreTread', { srgb: true }], ['tyre_tread_n.jpg', 'tyreTreadN', {}],
  ['grille.jpg', 'grille', { srgb: true }], ['logo.png', 'logo', { srgb: true, clamp: true }],
  ['sign_autobahn.png', 'signAutobahn', { srgb: true, clamp: true }], ['sign_ausfahrt.png', 'signAusfahrt', { srgb: true, clamp: true }],
  ['sign_alps.png', 'signAlps', { srgb: true, clamp: true }], ['sign_fjord.png', 'signFjord', { srgb: true, clamp: true }],
  ['sign_dorf.png', 'signDorf', { srgb: true, clamp: true }], ['sign_port.png', 'signPort', { srgb: true, clamp: true }],
  ['sign_tunnel.png', 'signTunnel', { srgb: true, clamp: true }], ['sign_accident.png', 'signAccident', { srgb: true, clamp: true }],
  ['sign_a7.png', 'signA7', { srgb: true, clamp: true }], ['sign_80.png', 'sign80', { srgb: true, clamp: true }],
  ['sign_priority.png', 'signPriority', { srgb: true, clamp: true }], ['sign_warn.png', 'signWarn', { srgb: true, clamp: true }],
  ['sign_chevron.png', 'signChevron', { srgb: true, clamp: true }], ['post_km.png', 'postKm', { srgb: true, clamp: true }],
];

export class Assets {
  constructor() {
    this.tex = {};
    this.m = {};
    this.ready = false;
  }

  load(renderer, onProgress) {
    const loader = new THREE.TextureLoader();
    const base = window.__ASSET_BASE || ((typeof window.__ASSET_BASE !== 'undefined') ? window.__ASSET_BASE : null) || 'assets/textures/';
    this.base = base;
    let done = 0;
    return Promise.all(TEX_NAMES.map(([file, key, opt]) => new Promise((resolve) => {
      loader.load(base + file, (t) => {
        if (opt.srgb) t.colorSpace = THREE.SRGBColorSpace;
        if (opt.clamp) {
          t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
        } else {
          t.wrapS = t.wrapT = THREE.RepeatWrapping;
        }
        t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
        this.tex[key] = t;
        done++;
        onProgress && onProgress(done / TEX_NAMES.length);
        resolve();
      }, undefined, () => {
        // запасной путь (некоторые WebView иначе разрешают относительные адреса)
        loader.load(new URL(file, new URL(base, location.href)).href, (t) => {
          if (opt.srgb) t.colorSpace = THREE.SRGBColorSpace;
          if (opt.clamp) { t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; } else { t.wrapS = t.wrapT = THREE.RepeatWrapping; }
          this.tex[key] = t;
          done++; onProgress && onProgress(done / TEX_NAMES.length); resolve();
        }, undefined, () => { console.warn('texture missing', file); done++; resolve(); });
      });
    }))).then(() => { this.buildMaterials(); this.ready = true; });
  }

  buildMaterials() {
    const T = this.tex, M = this.m;
    const std = (o) => new THREE.MeshStandardMaterial(o);

    // --- дорожное полотно: лужи и влажность подключаются шейдерными правками (weather.js)
    M.asphalt = std({ map: T.asphalt, normalMap: T.asphaltN, roughnessMap: T.asphaltORM, roughness: 1.0, metalness: 0.0, color: 0xffffff, normalScale: new THREE.Vector2(0.8, 0.8) });
    M.roadShoulder = std({ map: T.gravel, normalMap: T.gravelN, roughness: 0.95, color: 0xcfcac2 });
    M.paintLine = std({ map: T.paint, transparent: true, roughness: 0.75, metalness: 0, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, depthWrite: false, color: 0xffffff });
    M.paintYellow = M.paintLine.clone(); M.paintYellow.color.set(0xe8c23a);
    M.concrete = std({ map: T.concrete, normalMap: T.concreteN, roughness: 0.9, color: 0xdedad4 });
    M.concreteDark = std({ map: T.concrete, normalMap: T.concreteN, roughness: 0.95, color: 0x7d7b78 });
    M.tunnelWall = std({ map: T.concrete, normalMap: T.concreteN, roughness: 0.85, color: 0xb8b6b0, side: THREE.DoubleSide });
    M.tunnelTile = std({ map: T.brick, normalMap: T.brickN, roughness: 0.6, color: 0xc9c4bb, side: THREE.DoubleSide });
    M.guard = std({ map: T.metalWorn, roughness: 0.45, metalness: 0.85, color: 0xc4c8cc });
    M.guardDark = std({ map: T.metalWorn, roughness: 0.6, metalness: 0.7, color: 0x7d8288 });
    M.rubber = std({ color: 0x0d0d0e, roughness: 0.95 });
    M.postWhite = std({ color: 0xe9e9e6, roughness: 0.6 });
    M.signBack = std({ color: 0x8f9499, roughness: 0.5, metalness: 0.7 });
    M.signs = {};
    for (const k of ['signAutobahn', 'signAusfahrt', 'signAlps', 'signFjord', 'signDorf', 'signPort', 'signTunnel', 'signAccident', 'signA7', 'sign80', 'signPriority', 'signWarn', 'signChevron', 'postKm']) {
      M.signs[k] = std({ map: T[k], roughness: 0.55, metalness: 0.05, emissive: 0xffffff, emissiveMap: T[k], emissiveIntensity: 0.06 });
    }
    M.lampPole = std({ color: 0x7b8288, roughness: 0.5, metalness: 0.8 });
    M.lampHead = std({ color: 0x30343a, roughness: 0.5, metalness: 0.4 });
    M.lampGlow = new THREE.MeshBasicMaterial({ color: 0xffe2b0 });
    M.rail = std({ map: T.metalWorn, roughness: 0.4, metalness: 0.9, color: 0x8a8d90 });
    M.sleepers = std({ map: T.wood, roughness: 0.95, color: 0x6b5f52 });
    M.poleWood = std({ map: T.wood, roughness: 0.9, color: 0x8a7a66 });
    M.wire = new THREE.MeshBasicMaterial({ color: 0x15171a });
    M.hay = std({ color: 0xc2a65a, roughness: 1.0, map: T.grass });

    // --- растительность
    M.bark = std({ map: T.bark, normalMap: T.barkN, roughness: 0.95, color: 0xb0a090 });
    M.leaf = std({ map: T.leaf, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.85, color: 0xffffff });
    M.pine = std({ map: T.pineBranch, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.9, color: 0xffffff });
    M.grassBlades = std({ map: T.grassBlades, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.95 });
    M.grassGround = std({ map: T.grass, normalMap: T.grassN, roughness: 1.0 });
    M.flower = std({ color: 0xffffff, roughness: 0.8 });

    // --- здания
    M.brick = std({ map: T.brick, normalMap: T.brickN, roughness: 0.92 });
    M.brickPainted = std({ map: T.brick, normalMap: T.brickN, roughness: 0.92 });
    M.plaster = std({ map: T.plaster, normalMap: T.plasterN, roughness: 0.95 });
    M.roof = std({ map: T.roof, normalMap: T.roofN, roughness: 0.85 });
    M.roofSlate = std({ map: T.roof, normalMap: T.roofN, roughness: 0.8, color: 0x5d6470 });
    M.wood = std({ map: T.wood, normalMap: T.woodN, roughness: 0.85 });
    M.woodDark = std({ map: T.wood, normalMap: T.woodN, roughness: 0.9, color: 0x8a7a6a });
    M.window = std({ map: T.windows, roughness: 0.12, metalness: 0.6, envMapIntensity: 1.3, emissive: 0xffffff, emissiveMap: T.windowsLit, emissiveIntensity: 0.0 });
    M.facades = [T.facade0, T.facade1, T.facade2].map((t) => std({ map: t, roughness: 0.9 }));
    M.door = std({ map: T.wood, color: 0x6a4630, roughness: 0.7 });
    M.corrugated = std({ map: T.metalCorr, normalMap: T.metalCorrN, roughness: 0.6, metalness: 0.35 });
    M.corrugatedRed = std({ map: T.metalCorr, normalMap: T.metalCorrN, roughness: 0.6, metalness: 0.35, color: 0x9c4a3a });
    M.corrugatedBlue = std({ map: T.metalCorr, normalMap: T.metalCorrN, roughness: 0.6, metalness: 0.35, color: 0x3f5f8a });
    M.corrugatedGrey = std({ map: T.metalCorr, normalMap: T.metalCorrN, roughness: 0.6, metalness: 0.35, color: 0x9aa0a4 });
    M.cobble = std({ map: T.cobble, normalMap: T.cobbleN, roughness: 0.85 });
    M.dirtGround = std({ map: T.dirt, normalMap: T.dirtN, roughness: 1.0 });
    M.containerMats = [0x9c3b2e, 0x2f5f8f, 0x2e6b4a, 0xc58a2a, 0x7a7f86, 0x8a4f7a, 0xb5562a, 0xd0d0cc].map((c) => std({ map: T.metalCorr, normalMap: T.metalCorrN, color: c, roughness: 0.6, metalness: 0.3 }));
    M.crane = std({ map: T.metalWorn, color: 0x3c6c9a, roughness: 0.55, metalness: 0.6 });
    M.craneYellow = std({ map: T.metalWorn, color: 0xd8a520, roughness: 0.55, metalness: 0.4 });
    M.shipHull = std({ map: T.metalWorn, color: 0x1d2c3e, roughness: 0.55, metalness: 0.4 });
    M.shipRed = std({ map: T.metalWorn, color: 0x7a2a22, roughness: 0.7, metalness: 0.2 });
    M.shipWhite = std({ color: 0xe8e8e4, roughness: 0.6 });
    M.steel = std({ color: 0xb9bec4, roughness: 0.35, metalness: 0.95 });
    M.darkMetal = std({ color: 0x222427, roughness: 0.5, metalness: 0.7 });
    M.paintedMetal = std({ map: T.metalWorn, color: 0xffffff, roughness: 0.5, metalness: 0.3 });
    M.solarPanel = std({ color: 0x101a30, roughness: 0.2, metalness: 0.8 });
    M.water = std({ color: 0x1d3a4a, roughness: 0.12, metalness: 0.2, normalMap: T.waterN, transparent: false });
    M.black = std({ color: 0x08080a, roughness: 0.6 });
    M.chrome = std({ color: 0xdfe4ea, roughness: 0.12, metalness: 1.0 });
    M.glassDark = std({ color: 0x0b1016, roughness: 0.05, metalness: 0.9 });

    // --- спрайты/эффекты
    M.smoke = new THREE.SpriteMaterial({ map: T.smoke, transparent: true, depthWrite: false, color: 0xd8d8dc });
    M.glowSprite = new THREE.SpriteMaterial({ map: T.glow, transparent: true, depthWrite: false, color: 0xffe0b0, blending: THREE.AdditiveBlending });
    this.setTextureAnisotropy(8);
  }

  setTextureAnisotropy(a) {
    for (const k in this.tex) this.tex[k].anisotropy = a;
  }
}
