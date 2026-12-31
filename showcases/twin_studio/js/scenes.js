// 8 AAA-grade procedural 3D environments for Telepathy-Cube Twin Studio
// Unit convention: 1 unit = 1 cm. Floor/desk top strictly at y = 0.00.
// Clearance guarantee: NO vertical props inside (z > -22 && |x| < 12) or rear camera quadrant (-9.2, 8.6, -16.8).
import * as THREE from 'three';
import { SCENES } from './constants.js';
import {
  createEarthTexture,
  createGridLabTexture,
  createWalnutTextures,
  createZenSandTexture,
} from './textures.js';
import {
  createAtmosphereHaloShader,
  createAuroraCurtainShader,
  createCarvedStoneTextures,
  createCausticsShader,
  createCloudSeaShader,
  createCoffeeTexture,
  createCyberTowerTexture,
  createDeckPlateTextures,
  createEarthSurfaceShader,
  createGodRayShader,
  createJellyfishShader,
  createMoonTexture,
  createNeonBillboardTexture,
  createPetalTexture,
  createRainGlassShader,
  createRivetMetalTextures,
  createShojiTexture,
  createSkyGradientShader,
  createSoftParticleShader,
  createSunFlareShader,
  createTwinRadarShader,
  createUltrawideMonitorTexture,
  createWetStoneTextures,
  createBasaltTextures,
} from './scene_shaders.js';

function rand(seed) {
  const s = Math.sin(seed * 91.3458 + 14.13) * 47453.5453;
  return s - Math.floor(s);
}

function makeStarfield(count, radiusMin, radiusMax, colorPalette = [0xffffff, 0xc8e0ff, 0xffe4be]) {
  const pos = new Float32Array(count * 3);
  const col = new Float32Array(count * 3);
  const scales = new Float32Array(count);
  const phases = new Float32Array(count);
  const c = new THREE.Color();

  for (let i = 0; i < count; i++) {
    const theta = rand(i * 3.1 + 1.0) * Math.PI * 2;
    const u = rand(i * 5.7 + 2.0) * 1.4 - 0.15; // Mostly upper hemisphere
    const phi = Math.acos(Math.max(-0.98, Math.min(0.98, u)));
    const r = radiusMin + rand(i * 7.3 + 4.0) * (radiusMax - radiusMin);
    pos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    pos[i * 3 + 1] = r * Math.cos(phi);
    pos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);

    c.setHex(colorPalette[Math.floor(rand(i * 11.9) * colorPalette.length)]);
    col[i * 3] = c.r;
    col[i * 3 + 1] = c.g;
    col[i * 3 + 2] = c.b;
    scales[i] = 0.55 + rand(i * 13.7) * 1.35;
    phases[i] = rand(i * 17.3);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('aScale', new THREE.BufferAttribute(scales, 1));
  geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));

  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexColors: true,
    uniforms: { uTime: { value: 0 } },
    vertexShader: /* glsl */ `
      attribute float aScale;
      attribute float aPhase;
      uniform float uTime;
      varying vec3 vColor;
      varying float vAlpha;
      void main() {
        vColor = color;
        vAlpha = 0.52 + 0.48 * sin(uTime * (1.2 + aPhase * 1.8) + aPhase * 6.2831);
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = clamp(aScale * 3.1, 1.2, 5.2);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      varying float vAlpha;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        if (d > 1.0) discard;
        float g = exp(-d * d * 4.5);
        gl_FragColor = vec4(vColor * (g * vAlpha * 1.15), g * vAlpha);
      }
    `,
  });
  return { points: new THREE.Points(geo, mat), mat };
}

function makeParticleCloud(count, bounds, baseSize, colorHex, opacity, mapTex = null) {
  const pos = new Float32Array(count * 3);
  const scales = new Float32Array(count);
  const phases = new Float32Array(count);
  const basePos = new Float32Array(count * 3);

  for (let i = 0; i < count; i++) {
    const x = bounds.xMin + rand(i * 2.3 + 1) * (bounds.xMax - bounds.xMin);
    const y = bounds.yMin + rand(i * 4.1 + 7) * (bounds.yMax - bounds.yMin);
    const z = bounds.zMin + rand(i * 6.7 + 3) * (bounds.zMax - bounds.zMin);
    pos[i * 3] = basePos[i * 3] = x;
    pos[i * 3 + 1] = basePos[i * 3 + 1] = y;
    pos[i * 3 + 2] = basePos[i * 3 + 2] = z;
    scales[i] = 0.55 + rand(i * 9.3 + 5) * 1.15;
    phases[i] = rand(i * 12.1 + 2);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aScale', new THREE.BufferAttribute(scales, 1));
  geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
  const mat = createSoftParticleShader(baseSize, colorHex, opacity, mapTex);
  const points = new THREE.Points(geo, mat);
  return { points, mat, geo, basePos, phases, bounds, count };
}

const SCENE_THEMES = {
  studio: {
    tint: [255, 206, 152],
    bloom: 0.24,
    threshold: 0.90,
    exposure: 1.02,
    fog: { type: 'exp2', color: 0x070a12, density: 0.0052 },
    background: 0x06080f,
    lights: {
      hemi: { sky: 0x33425c, ground: 0x1d140c, intensity: 0.28 },
      key: { color: 0xffd092, intensity: 1.55, pos: [22, 24, 14] },
      fill: { color: 0x3d5575, intensity: 0.22, pos: [-26, 14, 10] },
      rim: { color: 0x769ac4, intensity: 0.44, pos: [-18, 17, -24] },
      p1: { color: 0xffac52, intensity: 7.5, dist: 42, decay: 1.7, pos: [17, 14.5, -15] },
      p2: { color: 0x3686a8, intensity: 1.4, dist: 34, decay: 2.0, pos: [-23, 11, -29] },
    },
  },
  orbital: {
    tint: [118, 202, 255],
    bloom: 0.30,
    threshold: 0.88,
    exposure: 1.04,
    fog: { type: 'exp2', color: 0x02060e, density: 0.0020 },
    background: 0x02040a,
    lights: {
      hemi: { sky: 0x3969a8, ground: 0x0a1324, intensity: 0.30 },
      key: { color: 0xe6f2ff, intensity: 2.05, pos: [-24, 24, -18] },
      fill: { color: 0x2c6ec8, intensity: 0.48, pos: [22, 8, 18] },
      rim: { color: 0x6cd4ff, intensity: 1.65, pos: [8, 18, -28] },
      p1: { color: 0x4298f5, intensity: 7.5, dist: 50, decay: 1.5, pos: [0, 6, -24] },
      p2: { color: 0xffe4bc, intensity: 3.5, dist: 44, decay: 1.7, pos: [-20, 18, -20] },
    },
  },
  aurora: {
    tint: [94, 242, 196],
    bloom: 0.32,
    threshold: 0.86,
    exposure: 1.02,
    fog: { type: 'exp2', color: 0x030e14, density: 0.0028 },
    background: 0x020a10,
    lights: {
      hemi: { sky: 0x34b49a, ground: 0x091318, intensity: 0.34 },
      key: { color: 0x76ffd0, intensity: 1.65, pos: [-14, 24, -12] },
      fill: { color: 0x325884, intensity: 0.40, pos: [20, 12, 20] },
      rim: { color: 0xbbe0ff, intensity: 1.45, pos: [22, 18, -26] },
      p1: { color: 0xffb25a, intensity: 6.5, dist: 28, decay: 1.8, pos: [19.5, 4.2, -15] },
      p2: { color: 0x2ce8aa, intensity: 6.0, dist: 48, decay: 1.6, pos: [-8, 14, -22] },
    },
  },
  cyber: {
    tint: [238, 108, 194],
    bloom: 0.36,
    threshold: 0.84,
    exposure: 1.04,
    fog: { type: 'exp2', color: 0x05050d, density: 0.0038 },
    background: 0x04030a,
    lights: {
      hemi: { sky: 0x323266, ground: 0x16091a, intensity: 0.28 },
      key: { color: 0x42e0ff, intensity: 1.75, pos: [-22, 16, 12] },
      fill: { color: 0xff4498, intensity: 0.92, pos: [22, 14, -8] },
      rim: { color: 0xff4ea8, intensity: 1.85, pos: [18, 16, -24] },
      p1: { color: 0x2ce0ff, intensity: 10.5, dist: 44, decay: 1.6, pos: [-20, 11, -24] },
      p2: { color: 0xff4498, intensity: 10.5, dist: 44, decay: 1.6, pos: [20, 11, -24] },
    },
  },
  sanctuary: {
    tint: [255, 214, 136],
    bloom: 0.28,
    threshold: 0.89,
    exposure: 1.06,
    fog: { type: 'exp2', color: 0x12101e, density: 0.0020 },
    background: 0x100f1c,
    lights: {
      hemi: { sky: 0xffcf94, ground: 0x28243c, intensity: 0.42 },
      key: { color: 0xffdda0, intensity: 2.15, pos: [22, 26, -12] },
      fill: { color: 0x5c60a8, intensity: 0.46, pos: [-20, 14, 22] },
      rim: { color: 0xffc468, intensity: 1.55, pos: [0, 20, -26] },
      p1: { color: 0xffc058, intensity: 8.0, dist: 44, decay: 1.6, pos: [-4, 13, -24] },
      p2: { color: 0xa090e8, intensity: 4.0, dist: 44, decay: 1.7, pos: [-22, 8, -12] },
    },
  },
  abyss: {
    tint: [82, 218, 246],
    bloom: 0.30,
    threshold: 0.87,
    exposure: 1.02,
    fog: { type: 'exp2', color: 0x010e1a, density: 0.0056 },
    background: 0x010812,
    lights: {
      hemi: { sky: 0x2688ae, ground: 0x03111c, intensity: 0.34 },
      key: { color: 0x5ee0ff, intensity: 1.85, pos: [-8, 26, -14] },
      fill: { color: 0x144572, intensity: 0.46, pos: [20, 10, 18] },
      rim: { color: 0x38d6f5, intensity: 1.65, pos: [-4, 14, -26] },
      p1: { color: 0x32dcff, intensity: 9.5, dist: 46, decay: 1.5, pos: [-6, 11, -24] },
      p2: { color: 0x7c58f5, intensity: 4.5, dist: 38, decay: 1.7, pos: [-18, 10, -22] },
    },
  },
  zen: {
    tint: [236, 198, 214],
    bloom: 0.24,
    threshold: 0.90,
    exposure: 1.02,
    fog: { type: 'exp2', color: 0x0c0f1d, density: 0.0038 },
    background: 0x080b16,
    lights: {
      hemi: { sky: 0x7a92be, ground: 0x1a151c, intensity: 0.34 },
      key: { color: 0xc8daf8, intensity: 1.75, pos: [-22, 24, -14] },
      fill: { color: 0x4e4268, intensity: 0.36, pos: [20, 14, 22] },
      rim: { color: 0xffb262, intensity: 1.40, pos: [20, 10, -22] },
      p1: { color: 0xffa852, intensity: 9.5, dist: 34, decay: 1.7, pos: [16.0, 4.8, -23.0] },
      p2: { color: 0xffba6e, intensity: 5.5, dist: 40, decay: 1.7, pos: [-24, 10, -27] },
    },
  },
  twin: {
    tint: [98, 226, 255],
    bloom: 0.26,
    threshold: 0.90,
    exposure: 1.00,
    fog: { type: 'exp2', color: 0x050912, density: 0.0032 },
    background: 0x04070e,
    lights: {
      hemi: { sky: 0x769ec8, ground: 0x0d1522, intensity: 0.42 },
      key: { color: 0xf2f6ff, intensity: 1.95, pos: [18, 28, 22] },
      fill: { color: 0x4676a8, intensity: 0.48, pos: [-22, 14, 16] },
      rim: { color: 0x4ce8ff, intensity: 1.55, pos: [-10, 18, -26] },
      p1: { color: 0x42d8f5, intensity: 4.5, dist: 44, decay: 1.6, pos: [20, 5, 20] },
      p2: { color: 0x42d8f5, intensity: 4.5, dist: 44, decay: 1.6, pos: [-20, 5, -20] },
    },
  },
};

export class SceneManager {
  constructor(threeScene, renderer = null) {
    this.scene = threeScene;
    this.renderer = renderer;
    this.currentId = 'studio';
    this.stageRoot = new THREE.Group();
    this.stageRoot.name = 'STAGE_ROOT';
    this.scene.add(this.stageRoot);

    this.built = new Map();
    this.animators = new Map();

    // Fixed-count cinematic lighting rig (zero shader recompile hitch when switching scenes!)
    this.hemiLight = new THREE.HemisphereLight(0x5c7ca8, 0x2a1d14, 0.72);
    this.keyLight = new THREE.DirectionalLight(0xffd5a2, 2.35);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(2048, 2048);
    this.keyLight.shadow.camera.near = 2;
    this.keyLight.shadow.camera.far = 96;
    const d = 28;
    this.keyLight.shadow.camera.left = -d;
    this.keyLight.shadow.camera.right = d;
    this.keyLight.shadow.camera.top = d;
    this.keyLight.shadow.camera.bottom = -d;
    this.keyLight.shadow.bias = -0.0004;
    this.keyLight.shadow.normalBias = 0.03;

    this.fillLight = new THREE.DirectionalLight(0x5482b8, 0.78);
    this.rimLight = new THREE.DirectionalLight(0x6cb8ff, 1.05);
    this.accentLight1 = new THREE.PointLight(0xffb86a, 18, 52, 1.5);
    this.accentLight2 = new THREE.PointLight(0x3ec8e8, 8, 46, 1.6);

    this.lightGroup = new THREE.Group();
    this.lightGroup.name = 'STAGE_LIGHTS';
    this.lightGroup.add(
      this.hemiLight,
      this.keyLight,
      this.fillLight,
      this.rimLight,
      this.accentLight1,
      this.accentLight2
    );
    this.scene.add(this.lightGroup);

    this._baseLight1Intensity = 18;
    this.setScene('studio');
  }

  _ensureBuilt(id) {
    if (this.built.has(id)) return this.built.get(id);
    const builders = {
      studio: () => this._buildStudio(),
      orbital: () => this._buildOrbital(),
      aurora: () => this._buildAurora(),
      cyber: () => this._buildCyber(),
      sanctuary: () => this._buildSanctuary(),
      abyss: () => this._buildAbyss(),
      zen: () => this._buildZen(),
      twin: () => this._buildTwin(),
    };
    const fn = builders[id] || builders.studio;
    const { group, update } = fn();
    group.name = `SCENE_${id}`;
    group.visible = false;
    this.stageRoot.add(group);
    this.built.set(id, group);
    this.animators.set(id, update);
    return group;
  }

  setScene(id) {
    const valid = SCENE_THEMES[id] ? id : 'studio';
    this.currentId = valid;
    const targetGroup = this._ensureBuilt(valid);

    for (const [key, grp] of this.built.entries()) {
      grp.visible = key === valid;
    }

    const cfg = SCENE_THEMES[valid];
    const meta = SCENES.find((s) => s.id === valid) || SCENES[0];

    this.scene.background = new THREE.Color(cfg.background);
    this.scene.fog = new THREE.FogExp2(cfg.fog.color, cfg.fog.density);
    if (this.renderer && typeof (cfg.exposure ?? meta.exposure) === 'number') {
      this.renderer.toneMappingExposure = cfg.exposure ?? meta.exposure;
    }

    // Retune shared light rig instantaneously
    const L = cfg.lights;
    this.hemiLight.color.setHex(L.hemi.sky);
    this.hemiLight.groundColor.setHex(L.hemi.ground);
    this.hemiLight.intensity = L.hemi.intensity;

    this.keyLight.color.setHex(L.key.color);
    this.keyLight.intensity = L.key.intensity;
    this.keyLight.position.set(...L.key.pos);

    this.fillLight.color.setHex(L.fill.color);
    this.fillLight.intensity = L.fill.intensity;
    this.fillLight.position.set(...L.fill.pos);

    this.rimLight.color.setHex(L.rim.color);
    this.rimLight.intensity = L.rim.intensity;
    this.rimLight.position.set(...L.rim.pos);

    this.accentLight1.color.setHex(L.p1.color);
    this.accentLight1.intensity = L.p1.intensity;
    this.accentLight1.distance = L.p1.dist;
    this.accentLight1.decay = L.p1.decay;
    this.accentLight1.position.set(...L.p1.pos);
    this._baseLight1Intensity = L.p1.intensity;

    this.accentLight2.color.setHex(L.p2.color);
    this.accentLight2.intensity = L.p2.intensity;
    this.accentLight2.distance = L.p2.dist;
    this.accentLight2.decay = L.p2.decay;
    this.accentLight2.position.set(...L.p2.pos);

    targetGroup.visible = true;
    return this.getCurrentTheme();
  }

  getCurrentTheme() {
    const cfg = SCENE_THEMES[this.currentId] || SCENE_THEMES.studio;
    const meta = SCENES.find((s) => s.id === this.currentId) || SCENES[0];
    // Return canonical SCENES bloom/threshold/exposure so main.js cinematic remap does not double-attenuate
    return {
      id: this.currentId,
      tint: cfg.tint.slice(),
      bloom: meta.bloom,
      threshold: meta.threshold,
      exposure: meta.exposure,
      fog: { ...cfg.fog },
    };
  }

  update(t, dt, sim = null) {
    const anim = this.animators.get(this.currentId);
    if (anim) anim(t, dt, sim);

    // Subtle organic breathing on accent light for selected scenes
    if (this.currentId === 'abyss') {
      this.accentLight1.intensity = this._baseLight1Intensity * (0.86 + 0.14 * Math.sin(t * 1.4));
    } else if (this.currentId === 'aurora') {
      this.accentLight1.intensity = this._baseLight1Intensity * (0.9 + 0.1 * Math.sin(t * 6.5) * Math.cos(t * 2.1));
    } else if (this.currentId === 'zen') {
      this.accentLight1.intensity = this._baseLight1Intensity * (0.92 + 0.08 * Math.sin(t * 4.2));
    }
  }

  dispose() {
    this.stageRoot.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        mats.forEach((m) => {
          if (m.map) m.map.dispose();
          if (m.roughnessMap) m.roughnessMap.dispose();
          if (m.bumpMap) m.bumpMap.dispose();
          if (m.emissiveMap) m.emissiveMap.dispose();
          if (m.uniforms) {
            Object.values(m.uniforms).forEach((u) => {
              if (u && u.value && u.value.isTexture) u.value.dispose();
            });
          }
          m.dispose();
        });
      }
    });
    this.scene.remove(this.stageRoot);
    this.scene.remove(this.lightGroup);
    this.built.clear();
    this.animators.clear();
  }

  // ===========================================================================
  // 1. STUDIO — 深夜工作台 (Deep Walnut Desk, Ultrawide Monitor, Lamp, Props)
  // ===========================================================================
  _buildStudio() {
    const group = new THREE.Group();
    const walnut = createWalnutTextures();

    // Sky/room envelope gradient
    const sky = new THREE.Mesh(
      new THREE.SphereGeometry(220, 24, 16),
      createSkyGradientShader(0x0b1220, 0x101520, 0x06080d, 2.0, [0.5, 0.3, -0.7], 0x423020, 4.0)
    );
    group.add(sky);

    // Wide solid smoked walnut tabletop (top strictly y = 0.00; satin-matte hand-rubbed finish so amber Halo shines cleanly!)
    // Note: roughnessMap in textures.js is 0.36..0.66; avoid multiplying below 0.35 (was 0.38*0.36=0.14 mirror glare!)
    const deskMat = new THREE.MeshPhysicalMaterial({
      color: 0xb09882,
      map: walnut.map,
      bumpMap: walnut.bumpMap,
      bumpScale: 0.032,
      roughness: 0.58,
      metalness: 0.02,
      clearcoat: 0.06,
      clearcoatRoughness: 0.68,
      envMapIntensity: 0.26,
    });
    const desk = new THREE.Mesh(new THREE.BoxGeometry(126, 5.0, 82), deskMat);
    desk.position.set(0, -2.5, -10);
    desk.receiveShadow = true;
    group.add(desk);

    // Subtle dark brushed steel front edge lip
    const trimMat = new THREE.MeshStandardMaterial({ color: 0x1e2228, roughness: 0.36, metalness: 0.85 });
    const frontTrim = new THREE.Mesh(new THREE.BoxGeometry(126.2, 0.65, 0.6), trimMat);
    frontTrim.position.set(0, -0.34, 31.1);
    group.add(frontTrim);

    // Rear acoustic dark walnut slat wall (z = -46)
    const wallBase = new THREE.Mesh(
      new THREE.BoxGeometry(160, 74, 2),
      new THREE.MeshStandardMaterial({ color: 0x0b0e14, roughness: 0.92, metalness: 0.05 })
    );
    wallBase.position.set(0, 32, -47);
    group.add(wallBase);

    const slatGeo = new THREE.BoxGeometry(1.4, 70, 1.3);
    const slatMat = new THREE.MeshStandardMaterial({ color: 0x2a1f18, roughness: 0.68, metalness: 0.06 });
    const slats = new THREE.InstancedMesh(slatGeo, slatMat, 46);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < 46; i++) {
      dummy.position.set(-67.5 + i * 3.0, 31, -45.6);
      dummy.updateMatrix();
      slats.setMatrixAt(i, dummy.matrix);
    }
    slats.receiveShadow = true;
    group.add(slats);

    // Floating shelf silhouette high on rear wall
    const shelf = new THREE.Mesh(new THREE.BoxGeometry(46, 1.2, 7.5), slatMat);
    shelf.position.set(14, 28.5, -42.5);
    group.add(shelf);
    // Tiny warm shelf LED bar glow
    const shelfLed = new THREE.Mesh(
      new THREE.BoxGeometry(42, 0.25, 0.35),
      new THREE.MeshBasicMaterial({ color: 0xffba68, toneMapped: false })
    );
    shelfLed.position.set(14, 27.8, -44.2);
    group.add(shelfLed);

    // Curved Ultrawide Monitor (left-rear: x = -28, z = -33, angled inward — strictly outside clearance zone!)
    const monGroup = new THREE.Group();
    monGroup.position.set(-28, 0, -33);
    monGroup.rotation.y = 0.36;
    const metalDark = new THREE.MeshStandardMaterial({ color: 0x1a1e25, roughness: 0.38, metalness: 0.86 });
    const monBase = new THREE.Mesh(new THREE.CylinderGeometry(5.6, 6.2, 0.5, 32), metalDark);
    monBase.position.y = 0.25;
    monBase.scale.set(1.3, 1, 0.85);
    monBase.receiveShadow = true;
    monBase.castShadow = true;
    monGroup.add(monBase);
    const monStem = new THREE.Mesh(new THREE.BoxGeometry(2.2, 16.5, 1.4), metalDark);
    monStem.position.set(0, 8.4, -2.1);
    monStem.rotation.x = -0.06;
    monStem.castShadow = true;
    monGroup.add(monStem);

    // Curved cylinder segment screen + backing chassis
    const monTex = createUltrawideMonitorTexture();
    const arcAngle = 0.56;
    const arcR = 62;
    const screenGeo = new THREE.CylinderGeometry(arcR, arcR, 14.5, 32, 1, true, -arcAngle / 2, arcAngle);
    // Flip horizontal UV so text reads L->R when viewed on concave inner wall facing +Z
    const sUv = screenGeo.attributes.uv;
    for (let i = 0; i < sUv.count; i++) sUv.setX(i, 1.0 - sUv.getX(i));
    sUv.needsUpdate = true;
    const screenMat = new THREE.MeshBasicMaterial({
      map: monTex,
      side: THREE.BackSide,
      color: 0xd0eeff,
    });
    const screenMesh = new THREE.Mesh(screenGeo, screenMat);
    screenMesh.position.set(0, 15.8, arcR - 1.0);
    screenMesh.rotation.y = Math.PI;
    monGroup.add(screenMesh);

    const chassisMat = metalDark.clone();
    chassisMat.side = THREE.DoubleSide;
    const chassisGeo = new THREE.CylinderGeometry(arcR + 0.85, arcR + 0.85, 15.4, 32, 1, true, -arcAngle / 2 - 0.014, arcAngle + 0.028);
    const chassisMesh = new THREE.Mesh(chassisGeo, chassisMat);
    chassisMesh.position.set(0, 15.8, arcR - 1.0);
    chassisMesh.rotation.y = Math.PI;
    chassisMesh.castShadow = true;
    monGroup.add(chassisMesh);
    group.add(monGroup);

    // Right-rear Minimalist Architectural Desk Lamp (x = +24, z = -24)
    const lampGroup = new THREE.Group();
    lampGroup.position.set(24, 0, -24);
    lampGroup.rotation.y = -0.52;
    const lampBase = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 4.5, 0.9, 32), metalDark);
    lampBase.position.y = 0.45;
    lampBase.castShadow = true;
    lampBase.receiveShadow = true;
    lampGroup.add(lampBase);

    const armLow = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.48, 14.5, 16), metalDark);
    armLow.position.set(-1.5, 7.2, 0);
    armLow.rotation.z = 0.22;
    armLow.castShadow = true;
    lampGroup.add(armLow);

    const joint = new THREE.Mesh(new THREE.SphereGeometry(0.72, 16, 12), new THREE.MeshStandardMaterial({ color: 0xc29854, roughness: 0.28, metalness: 0.9 }));
    joint.position.set(-3.1, 14.1, 0);
    lampGroup.add(joint);

    const armHigh = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.42, 12.0, 16), metalDark);
    armHigh.position.set(-7.6, 17.5, 0);
    armHigh.rotation.z = 1.02;
    armHigh.castShadow = true;
    lampGroup.add(armHigh);

    const shadePivot = new THREE.Group();
    shadePivot.position.set(-12.2, 19.6, 0);
    shadePivot.rotation.z = -0.52;
    const shade = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 4.1, 5.2, 28, 1, true), metalDark);
    shade.material = metalDark.clone();
    shade.material.side = THREE.DoubleSide;
    shade.position.y = -1.2;
    shade.castShadow = true;
    shadePivot.add(shade);
    const bulb = new THREE.Mesh(
      new THREE.CircleGeometry(2.6, 24),
      new THREE.MeshBasicMaterial({ color: 0xffe4aa, toneMapped: false, side: THREE.DoubleSide })
    );
    bulb.rotation.x = Math.PI / 2;
    bulb.position.y = -3.4;
    shadePivot.add(bulb);

    // Warm volumetric lamp light cone
    const lampConeMat = createGodRayShader(0xffc97a, 0.10, 1.6);
    const lampCone = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 14.5, 23, 28, 1, true), lampConeMat);
    lampCone.position.y = -14.8;
    shadePivot.add(lampCone);
    lampGroup.add(shadePivot);
    group.add(lampGroup);

    // Hollow Lathe ceramic espresso mug with crema surface & ergonomic ear handle (x = +16.5, z = -6.5)
    const mugGroup = new THREE.Group();
    mugGroup.position.set(16.5, 0, -6.5);
    mugGroup.rotation.y = -0.62; // Rotate handle profile cleanly into hero silhouette!
    const coaster = new THREE.Mesh(
      new THREE.CylinderGeometry(2.85, 2.95, 0.30, 32),
      new THREE.MeshStandardMaterial({ color: 0x1c1f26, roughness: 0.86, metalness: 0.05 })
    );
    coaster.position.y = 0.15;
    coaster.receiveShadow = true;
    mugGroup.add(coaster);
    const ceramicMat = new THREE.MeshPhysicalMaterial({ color: 0xc9bfb2, roughness: 0.30, metalness: 0.02, clearcoat: 0.72, clearcoatRoughness: 0.22 });
    const mugPts = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(1.48, 0.0),
      new THREE.Vector2(1.66, 0.22),
      new THREE.Vector2(1.88, 1.85),
      new THREE.Vector2(1.94, 4.18),
      new THREE.Vector2(1.86, 4.38),
      new THREE.Vector2(1.72, 4.38),
      new THREE.Vector2(1.64, 4.12),
      new THREE.Vector2(1.56, 0.55),
      new THREE.Vector2(0.0, 0.45),
    ];
    const mugBody = new THREE.Mesh(new THREE.LatheGeometry(mugPts, 36), ceramicMat);
    mugBody.position.y = 0.30;
    mugBody.castShadow = true;
    mugBody.receiveShadow = true;
    mugGroup.add(mugBody);
    const coffee = new THREE.Mesh(
      new THREE.CircleGeometry(1.62, 32),
      new THREE.MeshPhysicalMaterial({ map: createCoffeeTexture(), roughness: 0.08, metalness: 0.04, clearcoat: 1.0, clearcoatRoughness: 0.06 })
    );
    coffee.rotation.x = -Math.PI / 2;
    coffee.position.y = 3.92;
    mugGroup.add(coffee);
    const handleCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(1.82, 3.65, 0),
      new THREE.Vector3(2.85, 3.45, 0),
      new THREE.Vector3(2.92, 2.05, 0),
      new THREE.Vector3(1.74, 1.45, 0),
    ]);
    const handle = new THREE.Mesh(new THREE.TubeGeometry(handleCurve, 20, 0.24, 12, false), ceramicMat);
    handle.castShadow = true;
    mugGroup.add(handle);
    group.add(mugGroup);

    // Hollow matte anodized pen cup with cylindrical machined writing instruments (x = -18.5, z = -10)
    const penGroup = new THREE.Group();
    penGroup.position.set(-18.5, 0, -10);
    const cupPts = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(1.92, 0.0),
      new THREE.Vector2(2.02, 0.20),
      new THREE.Vector2(2.08, 5.95),
      new THREE.Vector2(1.96, 6.18),
      new THREE.Vector2(1.80, 6.18),
      new THREE.Vector2(1.72, 5.95),
      new THREE.Vector2(1.66, 0.40),
      new THREE.Vector2(0.0, 0.35),
    ];
    const cup = new THREE.Mesh(new THREE.LatheGeometry(cupPts, 32), metalDark);
    cup.castShadow = true;
    cup.receiveShadow = true;
    penGroup.add(cup);
    const brassMat = new THREE.MeshStandardMaterial({ color: 0xd4ad56, roughness: 0.28, metalness: 0.92 });
    const silverMat = new THREE.MeshStandardMaterial({ color: 0xc2c8d2, roughness: 0.24, metalness: 0.94 });
    const woodPencilMat = new THREE.MeshStandardMaterial({ color: 0xc49c6e, roughness: 0.72 });
    const makeCylPen = (bodyMat, bodyR, len, x, z, rx, rz, tipMat) => {
      const pg = new THREE.Group();
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(bodyR, bodyR, len, 14), bodyMat);
      shaft.position.y = len * 0.5;
      shaft.castShadow = true;
      pg.add(shaft);
      const cone = new THREE.Mesh(new THREE.ConeGeometry(bodyR, 1.35, 14), tipMat);
      cone.position.y = len + 0.67;
      pg.add(cone);
      const nib = new THREE.Mesh(new THREE.ConeGeometry(bodyR * 0.32, 0.45, 10), metalDark);
      nib.position.y = len + 1.45;
      pg.add(nib);
      const clip = new THREE.Mesh(new THREE.BoxGeometry(0.10, 2.6, 0.22), silverMat);
      clip.position.set(bodyR + 0.08, len * 0.78, 0);
      pg.add(clip);
      pg.position.set(x, 0.35, z);
      pg.rotation.set(rx, 0, rz);
      return pg;
    };
    penGroup.add(makeCylPen(brassMat, 0.24, 9.0, 0.55, 0.25, 0.08, -0.22, woodPencilMat));
    penGroup.add(makeCylPen(new THREE.MeshStandardMaterial({ color: 0x2d3b4e, roughness: 0.42, metalness: 0.65 }), 0.26, 8.2, -0.58, -0.20, -0.06, 0.20, silverMat));
    penGroup.add(makeCylPen(new THREE.MeshStandardMaterial({ color: 0x16181e, roughness: 0.48, metalness: 0.45 }), 0.22, 9.6, -0.10, 0.55, 0.14, 0.06, brassMat));
    group.add(penGroup);

    // Low-profile custom mechanical keyboard silhouette (left foreground flank: x = -24.5, z = +5.5)
    const kbGroup = new THREE.Group();
    kbGroup.position.set(-24.5, 0, 5.5);
    kbGroup.rotation.y = 0.30;
    const kbCase = new THREE.Mesh(new THREE.BoxGeometry(19.0, 1.15, 7.6), metalDark);
    kbCase.position.y = 0.58;
    kbCase.rotation.x = 0.05;
    kbCase.castShadow = true;
    kbCase.receiveShadow = true;
    kbGroup.add(kbCase);
    const kbGlow = new THREE.Mesh(
      new THREE.PlaneGeometry(17.4, 5.8),
      new THREE.MeshBasicMaterial({ color: 0x4ca8c8, transparent: true, opacity: 0.28 })
    );
    kbGlow.rotation.x = -Math.PI / 2 + 0.05;
    kbGlow.position.y = 1.18;
    kbGroup.add(kbGlow);
    const capGeo = new THREE.BoxGeometry(0.92, 0.42, 0.92);
    const capMat = new THREE.MeshStandardMaterial({ color: 0x2a2f38, roughness: 0.55 });
    const caps = new THREE.InstancedMesh(capGeo, capMat, 56);
    let idx = 0;
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 14; c++) {
        dummy.position.set(-7.6 + c * 1.17, 1.32 + (3 - r) * 0.06, -1.8 + r * 1.2);
        dummy.rotation.set(0.05, 0, 0);
        dummy.updateMatrix();
        caps.setMatrixAt(idx++, dummy.matrix);
      }
    }
    kbGroup.add(caps);
    group.add(kbGroup);

    // Minimalist headphone stand silhouette (far right wing: x = +28, z = -15)
    const hpGroup = new THREE.Group();
    hpGroup.position.set(28, 0, -15);
    hpGroup.rotation.y = -0.6;
    const hpBase = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.4, 0.45, 24), metalDark);
    hpBase.position.y = 0.22;
    hpGroup.add(hpBase);
    const hpPole = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.36, 15.8, 12), metalDark);
    hpPole.position.y = 8.1;
    hpGroup.add(hpPole);
    const band = new THREE.Mesh(new THREE.TorusGeometry(3.6, 0.42, 10, 24, Math.PI), new THREE.MeshStandardMaterial({ color: 0x1c1d22, roughness: 0.72 }));
    band.position.y = 12.6;
    hpGroup.add(band);
    [-3.5, 3.5].forEach((ox) => {
      const ear = new THREE.Mesh(new THREE.CylinderGeometry(1.75, 1.65, 1.5, 20), new THREE.MeshStandardMaterial({ color: 0x262830, roughness: 0.55 }));
      ear.rotation.z = Math.PI / 2;
      ear.position.set(ox, 11.4, 0);
      hpGroup.add(ear);
    });
    group.add(hpGroup);

    // 140 floating warm golden dust motes
    const dust = makeParticleCloud(140, { xMin: -28, xMax: 28, yMin: 1.5, yMax: 24, zMin: -28, zMax: 16 }, 3.4, 0xffd292, 0.56);
    group.add(dust.points);

    const update = (t) => {
      lampConeMat.uniforms.uTime.value = t;
      dust.mat.uniforms.uTime.value = t;
      const arr = dust.geo.attributes.position.array;
      for (let i = 0; i < dust.count; i++) {
        const ph = dust.phases[i] * 6.2831;
        arr[i * 3] = dust.basePos[i * 3] + Math.sin(t * 0.25 + ph) * 1.4;
        arr[i * 3 + 1] = dust.basePos[i * 3 + 1] + Math.cos(t * 0.21 + ph * 1.3) * 0.9;
        arr[i * 3 + 2] = dust.basePos[i * 3 + 2] + Math.sin(t * 0.18 + ph * 0.7) * 1.0;
      }
      dust.geo.attributes.position.needsUpdate = true;
    };
    return { group, update };
  }

  // ===========================================================================
  // 2. ORBITAL — 轨道观测站 (Rotating Earth + Fresnel Atmosphere + Cupola)
  // ===========================================================================
  _buildOrbital() {
    const group = new THREE.Group();
    const deck = createDeckPlateTextures();

    // Deep space starfield dome
    const stars = makeStarfield(2000, 150, 260, [0xffffff, 0xc8e4ff, 0xffe6c4, 0x90c8ff]);
    group.add(stars.points);

    // Sci-fi titanium diamond-tread observation deck (top strictly y = 0.00)
    const deckMat = new THREE.MeshStandardMaterial({
      map: deck.map,
      bumpMap: deck.bumpMap,
      bumpScale: 0.08,
      roughness: 0.36,
      metalness: 0.76,
    });
    const floor = new THREE.Mesh(new THREE.BoxGeometry(92, 4.0, 74), deckMat);
    floor.position.set(0, -2.0, -4);
    floor.receiveShadow = true;
    group.add(floor);

    // Recessed cyan deck light trim strips strictly outside clearance core
    const stripMat = new THREE.MeshBasicMaterial({ color: 0x4cd6ff, toneMapped: false });
    [-22, 22].forEach((sx) => {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.04, 54), stripMat);
      strip.position.set(sx, 0.01, -4);
      group.add(strip);
    });
    const arcStrip = new THREE.Mesh(new THREE.RingGeometry(15.2, 15.5, 64, 1, 0, Math.PI * 2), new THREE.MeshBasicMaterial({ color: 0x46b8ff, transparent: true, opacity: 0.45, side: THREE.DoubleSide }));
    arcStrip.rotation.x = -Math.PI / 2;
    arcStrip.position.y = 0.012;
    group.add(arcStrip);

    // Sweeping curved spacecraft cupola observation arch frame (strictly behind cube/rear camera!)
    const frameMat = new THREE.MeshStandardMaterial({ color: 0x1e2530, roughness: 0.34, metalness: 0.88 });
    const cupolaGroup = new THREE.Group();
    // rotation.x = -PI/2 maps XY torus arc (+Y) cleanly into -Z behind the cube
    const sill = new THREE.Mesh(new THREE.TorusGeometry(38, 1.8, 12, 48, Math.PI * 0.72), frameMat);
    sill.rotation.x = -Math.PI / 2;
    sill.rotation.z = Math.PI * 0.14;
    sill.position.set(0, 0.9, 0);
    cupolaGroup.add(sill);

    // Main panoramic curved ribs connecting sill (R=38) to upper beam (R=42)
    [-0.84, -0.44, 0.44, 0.84].forEach((ang) => {
      const rib = new THREE.Mesh(new THREE.BoxGeometry(2.4, 44, 3.0), frameMat);
      rib.position.set(Math.sin(ang) * 39.5, 20, -Math.cos(ang) * 39.5);
      rib.rotation.y = -ang;
      rib.rotation.x = 0.08;
      rib.castShadow = true;
      cupolaGroup.add(rib);
    });
    const upperBeam = new THREE.Mesh(new THREE.TorusGeometry(42, 2.2, 12, 48, Math.PI * 0.76), frameMat);
    upperBeam.rotation.x = -Math.PI / 2;
    upperBeam.rotation.z = Math.PI * 0.12;
    upperBeam.position.set(0, 39, 0);
    cupolaGroup.add(upperBeam);

    // Small amber/cyan telemetry pips along sill flanks
    [-0.70, -0.56, 0.56, 0.70].forEach((ang, i) => {
      const pip = new THREE.Mesh(
        new THREE.BoxGeometry(1.4, 0.32, 0.35),
        new THREE.MeshBasicMaterial({ color: i % 2 === 0 ? 0x4ce8ff : 0xffb85c, toneMapped: false })
      );
      pip.position.set(Math.sin(ang) * 36.2, 2.0, -Math.cos(ang) * 36.2);
      pip.rotation.y = -ang;
      cupolaGroup.add(pip);
    });
    group.add(cupolaGroup);

    // Colossal rotating Earth globe outside cupola (blue limb crests right behind the hero!)
    const sunDir = [-0.62, 0.42, -0.35];
    const earthTex = createEarthTexture();
    const earthMat = createEarthSurfaceShader(earthTex, sunDir);
    const earth = new THREE.Mesh(new THREE.SphereGeometry(52, 48, 36), earthMat);
    earth.position.set(-4, -30, -96);
    earth.rotation.z = 0.34;
    group.add(earth);

    // Fresnel Rayleigh sapphire atmosphere halo shell
    const atmo = new THREE.Mesh(new THREE.SphereGeometry(54.8, 48, 36), createAtmosphereHaloShader(0x3ba2ff, sunDir));
    atmo.position.copy(earth.position);
    group.add(atmo);

    // Sun flare peeking over Earth's upper-left horizon
    const flareMat = createSunFlareShader();
    const flare = new THREE.Mesh(new THREE.PlaneGeometry(38, 38), flareMat);
    flare.position.set(-36, 16, -110);
    group.add(flare);

    // Slow-rotating holographic orbital ring high outside cupola
    const holoRing = new THREE.Mesh(
      new THREE.TorusGeometry(28, 0.22, 8, 96),
      new THREE.MeshBasicMaterial({ color: 0x4cd6ff, transparent: true, opacity: 0.32 })
    );
    holoRing.position.set(0, 18, -58);
    holoRing.rotation.x = 1.24;
    holoRing.rotation.y = 0.22;
    group.add(holoRing);

    const holoRing2 = new THREE.Mesh(
      new THREE.TorusGeometry(33, 0.14, 8, 96, Math.PI * 1.4),
      new THREE.MeshBasicMaterial({ color: 0xffc278, transparent: true, opacity: 0.26 })
    );
    holoRing2.position.copy(holoRing.position);
    holoRing2.rotation.set(1.18, -0.35, 0.4);
    group.add(holoRing2);

    // Distant solar array wing truss silhouettes flanking window
    const trussMat = new THREE.MeshStandardMaterial({ color: 0x16243a, roughness: 0.3, metalness: 0.8 });
    [-46, 46].forEach((tx, idx) => {
      const panel = new THREE.Mesh(new THREE.BoxGeometry(20, 6.2, 0.4), trussMat);
      panel.position.set(tx, 16 + idx * 4, -68);
      panel.rotation.set(0.25, idx === 0 ? 0.45 : -0.45, idx === 0 ? 0.2 : -0.18);
      group.add(panel);
    });

    // Zero-G floating dust specks
    const dust = makeParticleCloud(130, { xMin: -28, xMax: 28, yMin: 1, yMax: 26, zMin: -28, zMax: 18 }, 3.2, 0x9cd8ff, 0.52);
    group.add(dust.points);

    const update = (t) => {
      stars.mat.uniforms.uTime.value = t;
      earthMat.uniforms.uTime.value = t;
      flareMat.uniforms.uTime.value = t;
      earth.rotation.y = t * 0.018;
      holoRing.rotation.z = t * 0.06;
      holoRing2.rotation.z = -t * 0.04;
      dust.mat.uniforms.uTime.value = t;
      const arr = dust.geo.attributes.position.array;
      for (let i = 0; i < dust.count; i++) {
        const ph = dust.phases[i] * 6.2831;
        arr[i * 3] = dust.basePos[i * 3] + Math.sin(t * 0.19 + ph) * 1.6;
        arr[i * 3 + 1] = ((dust.basePos[i * 3 + 1] + t * 0.28) % 25) + 1;
      }
      dust.geo.attributes.position.needsUpdate = true;
    };
    return { group, update };
  }

  // ===========================================================================
  // 3. AURORA — 北欧极光屋 (Polished Basalt + Dual Silky FBM Aurora + Snow)
  // ===========================================================================
  _buildAurora() {
    const group = new THREE.Group();
    const basalt = createBasaltTextures();

    // Arctic night sky gradient dome
    const sky = new THREE.Mesh(
      new THREE.SphereGeometry(240, 24, 16),
      createSkyGradientShader(0x020a14, 0x06202b, 0x0c3438, 2.2, [0.3, 0.35, -0.9], 0x1e6e5c, 4.5)
    );
    group.add(sky);

    const stars = makeStarfield(1400, 140, 220, [0xffffff, 0xb8f0e8, 0xc8deff]);
    group.add(stars.points);

    // Mirror-polished obsidian/basalt tabletop (top strictly y = 0.00, subtle mottling + glossy reflection!)
    const tableMat = new THREE.MeshPhysicalMaterial({
      map: basalt.map,
      roughnessMap: basalt.roughMap,
      roughness: 0.14,
      metalness: 0.24,
      clearcoat: 1.0,
      clearcoatRoughness: 0.08,
      reflectivity: 0.96,
    });
    const table = new THREE.Mesh(new THREE.BoxGeometry(108, 4.2, 70), tableMat);
    table.position.set(0, -2.1, -6);
    table.receiveShadow = true;
    group.add(table);

    // Minimalist Scandinavian black timber panoramic window mullions (z = -36)
    const timberMat = new THREE.MeshStandardMaterial({ color: 0x0f1215, roughness: 0.78, metalness: 0.08 });
    [-34, -20, 20, 34].forEach((mx) => {
      const mullion = new THREE.Mesh(new THREE.BoxGeometry(1.3, 38, 1.8), timberMat);
      mullion.position.set(mx, 18, -36);
      group.add(mullion);
    });
    const header = new THREE.Mesh(new THREE.BoxGeometry(84, 2.2, 2.6), timberMat);
    header.position.set(0, 28, -36);
    group.add(header);
    const sill = new THREE.Mesh(new THREE.BoxGeometry(84, 1.6, 2.4), timberMat);
    sill.position.set(0, -0.8, -36);
    group.add(sill);

    // Minimalist warm brass candle lantern flank accent (x = +19.5, z = -15)
    const lantern = new THREE.Group();
    lantern.position.set(19.5, 0, -15);
    const brassMat = new THREE.MeshStandardMaterial({ color: 0x9c7b42, roughness: 0.35, metalness: 0.85 });
    const lBase = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.5, 3.8), brassMat);
    lBase.position.y = 0.25;
    lantern.add(lBase);
    const lTop = new THREE.Mesh(new THREE.BoxGeometry(3.9, 0.45, 3.9), brassMat);
    lTop.position.y = 6.2;
    lantern.add(lTop);
    [[-1.6, -1.6], [1.6, -1.6], [-1.6, 1.6], [1.6, 1.6]].forEach(([px, pz]) => {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.28, 5.8, 0.28), brassMat);
      post.position.set(px, 3.2, pz);
      lantern.add(post);
    });
    const flame = new THREE.Mesh(
      new THREE.ConeGeometry(0.45, 1.35, 10),
      new THREE.MeshBasicMaterial({ color: 0xffc872, toneMapped: false })
    );
    flame.position.y = 2.6;
    lantern.add(flame);
    const candle = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.65, 1.5, 16), new THREE.MeshStandardMaterial({ color: 0xefe5d4, roughness: 0.6 }));
    candle.position.y = 1.25;
    lantern.add(candle);
    group.add(lantern);

    // 3-layer smooth rolling Nordic snow-capped mountain ridges (zero sharp Math.abs cusps!)
    const makeRidge = (z, width, baseH, amp, colHex, snowColHex, seed) => {
      const segs = 96;
      const geo = new THREE.PlaneGeometry(width, 32, segs, 6);
      const pos = geo.attributes.position;
      const colors = new Float32Array(pos.count * 3);
      const baseC = new THREE.Color(colHex);
      const snowC = new THREE.Color(snowColHex);
      const tmp = new THREE.Color();
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const y = pos.getY(i);
        const vNorm = (y + 16) / 32; // 0 bottom, 1 ridge crest
        const nx = x * 0.028 + seed;
        const w1 = 0.5 + 0.5 * Math.sin(nx);
        const w2 = 0.5 + 0.5 * Math.sin(nx * 1.95 + seed * 1.7);
        const w3 = 0.5 + 0.5 * Math.cos(nx * 3.4 - seed * 0.9);
        const ridge = w1 * 0.56 + w2 * 0.28 + w3 * 0.16;
        const h = (baseH + ridge * amp) * vNorm;
        pos.setY(i, h - 14);
        tmp.copy(baseC).lerp(snowC, Math.pow(Math.max(0, vNorm * ridge), 1.35));
        colors[i * 3] = tmp.r;
        colors[i * 3 + 1] = tmp.g;
        colors[i * 3 + 2] = tmp.b;
      }
      geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      geo.computeVertexNormals();
      const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true }));
      mesh.position.z = z;
      return mesh;
    };
    group.add(makeRidge(-76, 240, 11, 13, 0x06141b, 0x245864, 1.3));
    group.add(makeRidge(-108, 300, 14, 18, 0x081a24, 0x387082, 4.7));
    group.add(makeRidge(-142, 360, 18, 21, 0x0a1c2e, 0x4d88a2, 8.2));

    // Dual-layer silky FBM Aurora Borealis curtains positioned directly in hero sightline!
    const auroraMat1 = createAuroraCurtainShader(0x20f8b4, 0x38b8ff, 0x9b62ff, 0.0);
    auroraMat1.uniforms.uIntensity.value = 0.86;
    const auroraGeo1 = new THREE.PlaneGeometry(185, 38, 64, 16);
    const aurora1 = new THREE.Mesh(auroraGeo1, auroraMat1);
    aurora1.position.set(-8, 17, -76);
    aurora1.rotation.x = 0.16;
    group.add(aurora1);

    const auroraMat2 = createAuroraCurtainShader(0x46ffd4, 0x5098ff, 0xc86aff, 3.4);
    auroraMat2.uniforms.uIntensity.value = 0.62;
    const auroraGeo2 = new THREE.PlaneGeometry(210, 44, 64, 16);
    const aurora2 = new THREE.Mesh(auroraGeo2, auroraMat2);
    aurora2.position.set(-14, 24, -104);
    aurora2.rotation.x = 0.18;
    aurora2.rotation.y = 0.10;
    group.add(aurora2);

    // Feathered glowing Arctic full moon
    const moon = new THREE.Mesh(
      new THREE.PlaneGeometry(24, 24),
      new THREE.MeshBasicMaterial({ map: createMoonTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })
    );
    moon.position.set(-34, 22, -132);
    group.add(moon);

    // 200 drifting & swaying snowflakes
    const snow = makeParticleCloud(200, { xMin: -38, xMax: 38, yMin: 0.5, yMax: 36, zMin: -34, zMax: 20 }, 3.8, 0xdcf4ff, 0.72);
    group.add(snow.points);

    const update = (t) => {
      stars.mat.uniforms.uTime.value = t;
      auroraMat1.uniforms.uTime.value = t;
      auroraMat2.uniforms.uTime.value = t * 0.85;
      snow.mat.uniforms.uTime.value = t;
      flame.scale.y = 0.9 + 0.14 * Math.sin(t * 9.0);
      const arr = snow.geo.attributes.position.array;
      for (let i = 0; i < snow.count; i++) {
        const ph = snow.phases[i] * 6.2831;
        const speed = 1.6 + (snow.phases[i] * 1.4);
        arr[i * 3] = snow.basePos[i * 3] + Math.sin(t * 0.55 + ph) * 2.4;
        arr[i * 3 + 1] = 36.0 - ((36.0 - snow.basePos[i * 3 + 1] + t * speed) % 36.0);
      }
      snow.geo.attributes.position.needsUpdate = true;
    };
    return { group, update };
  }

  // ===========================================================================
  // 4. CYBER — 雨夜东京 (Blade Runner 2049 Rain Glass + 3-Layer Neon Skyline)
  // ===========================================================================
  _buildCyber() {
    const group = new THREE.Group();
    const wet = createWetStoneTextures();

    // Moody rainy indigo-magenta smog sky dome
    const sky = new THREE.Mesh(
      new THREE.SphereGeometry(240, 24, 16),
      createSkyGradientShader(0x050510, 0x160e28, 0x0b1a2e, 2.4, [-0.5, 0.18, -0.85], 0x261238, 3.0)
    );
    group.add(sky);

    // Wet honed slate loft windowsill (top strictly y = 0.00, puddle specular!)
    const sillMat = new THREE.MeshPhysicalMaterial({
      map: wet.map,
      roughnessMap: wet.roughMap,
      roughness: 0.34,
      metalness: 0.24,
      clearcoat: 0.78,
      clearcoatRoughness: 0.16,
    });
    const table = new THREE.Mesh(new THREE.BoxGeometry(114, 4.0, 68), sillMat);
    table.position.set(0, -2.0, -4);
    table.receiveShadow = true;
    group.add(table);

    // Industrial dark steel loft window frame (z = -31, mullions wide flanking center!)
    const steelMat = new THREE.MeshStandardMaterial({ color: 0x181b24, roughness: 0.44, metalness: 0.85 });
    [-34, -22, 22, 34].forEach((mx) => {
      const col = new THREE.Mesh(new THREE.BoxGeometry(1.5, 48, 2.0), steelMat);
      col.position.set(mx, 22, -31.2);
      group.add(col);
    });
    [0.0, 28.0, 42.0].forEach((my) => {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(88, 1.3, 2.2), steelMat);
      beam.position.set(0, my, -31.2);
      group.add(beam);
    });

    // Transparent rain-streaked window glass with live sliding droplet refraction GLSL!
    const rainMat = createRainGlassShader();
    const rainPane = new THREE.Mesh(new THREE.PlaneGeometry(78, 42), rainMat);
    rainPane.position.set(0, 21, -30.5);
    group.add(rainPane);

    // 3-layer Neo-Tokyo skyscraper skyline (z = -52 .. -128) — restrained emissive to prevent fog blowout!
    const facadeMats = [0, 1, 2].map((v) => {
      const t = createCyberTowerTexture(v);
      return new THREE.MeshStandardMaterial({
        map: t,
        emissiveMap: t,
        emissive: 0xffffff,
        emissiveIntensity: 0.56,
        roughness: 0.38,
        metalness: 0.65,
      });
    });

    const beacons = [];
    const beaconGeo = new THREE.SphereGeometry(0.58, 10, 8);
    const beaconMatBase = new THREE.MeshBasicMaterial({ color: 0xff2848, toneMapped: false });
    const layers = [
      { z: -56, count: 10, xSpan: 98, hMin: 24, hMax: 52, wMin: 8, wMax: 13 },
      { z: -84, count: 14, xSpan: 140, hMin: 32, hMax: 72, wMin: 10, wMax: 16 },
      { z: -116, count: 14, xSpan: 185, hMin: 44, hMax: 92, wMin: 12, wMax: 20 },
    ];
    let seed = 1;
    layers.forEach((L) => {
      for (let i = 0; i < L.count; i++) {
        const s = seed++ * 1.73;
        const w = L.wMin + rand(s) * (L.wMax - L.wMin);
        const h = L.hMin + rand(s + 2.1) * (L.hMax - L.hMin);
        const x = -L.xSpan / 2 + (i + 0.5) * (L.xSpan / L.count) + (rand(s + 3.7) - 0.5) * 6;
        // Leave subtle breathing gap dead center behind the hero screen
        if (L.z === -56 && Math.abs(x) < 10) continue;
        const mat = facadeMats[Math.floor(rand(s + 5.1) * 3)];
        const tower = new THREE.Mesh(new THREE.BoxGeometry(w, h, w * 0.85), mat);
        tower.position.set(x, h * 0.5 - 26, L.z + (rand(s + 7.2) - 0.5) * 8);
        group.add(tower);

        if (rand(s + 9.4) > 0.42) {
          const b = new THREE.Mesh(beaconGeo, beaconMatBase.clone());
          b.position.set(x, h - 25.4, tower.position.z);
          b.userData.phase = rand(s + 11.1) * 6.28;
          group.add(b);
          beacons.push(b);
        }
      }
    });

    // Luminous holographic neon kanji/katakana billboards lowered neatly into hero sightline!
    const boards = [
      { title: '電脳工房', sub: 'CYBER LAB // 03', border: '#ff4fa3', bg: '#16061b', pos: [-26, 12.0, -44], rot: 0.24, w: 14, h: 7 },
      { title: 'ネオ東京', sub: 'SECTOR 09 RAIN', border: '#3de8ff', bg: '#051520', pos: [19, 11.5, -46], rot: -0.22, w: 15, h: 7.5 },
      { title: '光影電脳', sub: 'TELEPATHY', border: '#ffb84d', bg: '#1a1004', pos: [-12, 16.5, -56], rot: 0.14, w: 16, h: 8 },
      { title: '夢境回路', sub: 'NEURAL LINK', border: '#c46bff', bg: '#120820', pos: [30, 15.0, -58], rot: -0.18, w: 16, h: 8 },
    ];
    boards.forEach((b) => {
      const mesh = new THREE.Mesh(
        new THREE.PlaneGeometry(b.w, b.h),
        new THREE.MeshBasicMaterial({ map: createNeonBillboardTexture(b.title, b.sub, b.border, '#eef6ff', b.bg), toneMapped: true })
      );
      mesh.position.set(...b.pos);
      mesh.rotation.y = b.rot;
      group.add(mesh);
    });

    // 3 slow-sweeping volumetric distant searchlight cones
    const searchlights = [];
    [
      { x: -32, z: -90, col: 0x3de8ff },
      { x: 6, z: -102, col: 0xff5eb4 },
      { x: 38, z: -88, col: 0x76e8ff },
    ].forEach((sl, i) => {
      const mat = createGodRayShader(sl.col, 0.12, 1.4);
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(7.5, 1.0, 96, 16, 1, true), mat);
      beam.position.set(sl.x, 36, sl.z);
      beam.userData.phase = i * 2.1;
      group.add(beam);
      searchlights.push({ beam, mat });
    });

    // Rain bokeh specks tinted cyan & magenta
    const rainA = makeParticleCloud(90, { xMin: -32, xMax: 4, yMin: 1, yMax: 28, zMin: -28, zMax: 16 }, 3.4, 0x48e8ff, 0.45);
    const rainB = makeParticleCloud(90, { xMin: -4, xMax: 32, yMin: 1, yMax: 28, zMin: -28, zMax: 16 }, 3.4, 0xff5aa8, 0.45);
    group.add(rainA.points, rainB.points);

    const update = (t) => {
      rainMat.uniforms.uTime.value = t;
      beacons.forEach((b) => {
        const on = Math.sin(t * 2.6 + b.userData.phase) > 0.25 ? 1.0 : 0.16;
        b.material.color.setRGB(1.0 * on, 0.14 * on, 0.28 * on);
      });
      searchlights.forEach((s) => {
        s.mat.uniforms.uTime.value = t;
        s.beam.rotation.z = Math.sin(t * 0.26 + s.beam.userData.phase) * 0.38;
      });
      [rainA, rainB].forEach((rp, k) => {
        rp.mat.uniforms.uTime.value = t;
        const arr = rp.geo.attributes.position.array;
        for (let i = 0; i < rp.count; i++) {
          const sp = 14.0 + rp.phases[i] * 8.0 + k * 2.0;
          arr[i * 3 + 1] = 28.0 - ((28.0 - rp.basePos[i * 3 + 1] + t * sp) % 27.0);
        }
        rp.geo.attributes.position.needsUpdate = true;
      });
    };
    return { group, update };
  }

  // ===========================================================================
  // 5. SANCTUARY — 浮空神殿 (Carved Pedestal + Floating Islands + Cloud Sea + God Rays)
  // ===========================================================================
  _buildSanctuary() {
    const group = new THREE.Group();
    const stone = createCarvedStoneTextures();

    // Sunrise/twilight deep celestial sky dome (rich indigo -> rose -> golden horizon, zero murky gray haze!)
    const sky = new THREE.Mesh(
      new THREE.SphereGeometry(240, 24, 16),
      createSkyGradientShader(0x0c1130, 0x3b2c58, 0xe89e5c, 2.5, [-0.15, 0.22, -0.95], 0xffbe68, 5.2)
    );
    group.add(sky);

    // Grand circular carved limestone pedestal (top strictly y = 0.00)
    const pedMat = new THREE.MeshStandardMaterial({
      map: stone.map,
      emissiveMap: stone.emissiveMap,
      emissive: 0xffc864,
      emissiveIntensity: 0.56,
      roughness: 0.78,
      metalness: 0.14,
    });
    const ped = new THREE.Mesh(new THREE.CylinderGeometry(26, 27.5, 4.0, 64), pedMat);
    ped.position.y = -2.0;
    ped.receiveShadow = true;
    group.add(ped);

    // Stepped lower temple rock skirt beneath pedestal
    const rockMat = new THREE.MeshStandardMaterial({ color: 0x463d44, roughness: 0.90, metalness: 0.06 });
    const skirt = new THREE.Mesh(new THREE.CylinderGeometry(25, 11, 14, 24), rockMat);
    skirt.position.y = -11.0;
    group.add(skirt);

    // 4 sculpted fluted Doric stone columns with stepped plinths & capitals (strictly flanking!)
    const pillarMat = new THREE.MeshStandardMaterial({ color: 0x70645a, roughness: 0.80, metalness: 0.04 });
    const makeFlutedPillar = (px, pz, ph) => {
      const pg = new THREE.Group();
      pg.position.set(px, 0, pz);
      const plinth = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.9, 4.2), pillarMat);
      plinth.position.y = 0.45;
      plinth.receiveShadow = true;
      pg.add(plinth);
      const torusBase = new THREE.Mesh(new THREE.TorusGeometry(1.62, 0.28, 10, 24), pillarMat);
      torusBase.rotation.x = Math.PI / 2;
      torusBase.position.y = 1.05;
      pg.add(torusBase);
      // Fluted shaft via vertex radial modulation
      const shaftGeo = new THREE.CylinderGeometry(1.28, 1.48, ph, 32, 6);
      const sp = shaftGeo.attributes.position;
      for (let i = 0; i < sp.count; i++) {
        const vx = sp.getX(i), vy = sp.getY(i), vz = sp.getZ(i);
        const ang = Math.atan2(vz, vx);
        const flute = 1.0 - 0.065 * Math.pow(Math.max(0, Math.cos(ang * 12.0)), 2.0);
        // Subtle chipped slant top on broken column
        const chip = vy > ph * 0.42 ? Math.sin(ang * 2.0 + px) * 0.28 : 0;
        sp.setXYZ(i, vx * flute, vy + chip, vz * flute);
      }
      shaftGeo.computeVertexNormals();
      const shaft = new THREE.Mesh(shaftGeo, pillarMat);
      shaft.position.y = 1.1 + ph * 0.5;
      shaft.castShadow = true;
      shaft.receiveShadow = true;
      pg.add(shaft);
      if (ph > 12.0) {
        const cap = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.65, 3.4), pillarMat);
        cap.position.y = 1.1 + ph + 0.32;
        pg.add(cap);
        const ech = new THREE.Mesh(new THREE.CylinderGeometry(1.65, 1.32, 0.48, 20), pillarMat);
        ech.position.y = 1.1 + ph - 0.05;
        pg.add(ech);
      }
      return pg;
    };
    group.add(makeFlutedPillar(-20, -12, 11.2));
    group.add(makeFlutedPillar(20, -12, 14.0));
    group.add(makeFlutedPillar(-21, -24, 9.0));
    group.add(makeFlutedPillar(21, -24, 12.8));

    // Stratified organic floating rock islands with sunlit limestone caps & ruins (NO black cones!)
    const islands = [];
    const mossMat = new THREE.MeshStandardMaterial({ color: 0x3b5842, roughness: 0.92 });
    const ruinStone = new THREE.MeshStandardMaterial({ color: 0x807264, roughness: 0.78 });
    const makeRockIsland = (ix, iy, iz, r, h, idx) => {
      const ig = new THREE.Group();
      ig.position.set(ix, iy, iz);
      // Multi-strata organic rock underside (noise-perturbed irregular boulder profile)
      const rockGeo = new THREE.IcosahedronGeometry(r, 2);
      const rp = rockGeo.attributes.position;
      for (let i = 0; i < rp.count; i++) {
        let vx = rp.getX(i), vy = rp.getY(i), vz = rp.getZ(i);
        const n = 0.84 + 0.28 * rand(Math.floor(vx * 3.1 + idx * 7) * 1.3 + Math.floor(vz * 2.9));
        if (vy > 0) vy *= 0.26; // Flatten grassy upper deck
        else vy *= (h / r) * 0.88 * (0.7 + 0.3 * n);
        rp.setXYZ(i, vx * n, vy, vz * n);
      }
      rockGeo.computeVertexNormals();
      const rock = new THREE.Mesh(rockGeo, rockMat);
      ig.add(rock);
      // Mossy stepped turf ledge
      const turf = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.88, r * 0.96, 1.1, 14), mossMat);
      turf.position.y = 0.4;
      ig.add(turf);
      // Small ruin arch / obelisk silhouette
      if (idx % 2 === 0) {
        [-r * 0.28, r * 0.28].forEach((ox) => {
          const p = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.50, r * 0.85, 8), ruinStone);
          p.position.set(ox, r * 0.48, 0);
          ig.add(p);
        });
        const lintel = new THREE.Mesh(new THREE.BoxGeometry(r * 0.86, 0.7, 1.0), ruinStone);
        lintel.position.y = r * 0.92;
        ig.add(lintel);
      } else {
        const mono = new THREE.Mesh(new THREE.BoxGeometry(r * 0.24, r * 0.82, r * 0.20), ruinStone);
        mono.position.y = r * 0.44;
        mono.rotation.y = idx * 0.7;
        ig.add(mono);
      }
      ig.userData.baseY = iy;
      ig.userData.phase = idx * 1.15;
      return ig;
    };
    [
      [-28, 4, -38, 5.2, 7.5],
      [22, 6, -42, 5.8, 8.2],
      [-40, 9, -54, 7.2, 10.5],
      [34, 11, -58, 7.5, 11.0],
      [-8, 12, -62, 8.5, 11.5],
      [-22, 1, -48, 4.2, 6.2],
    ].forEach((cfg, idx) => {
      const ig = makeRockIsland(cfg[0], cfg[1], cfg[2], cfg[3], cfg[4], idx);
      group.add(ig);
      islands.push(ig);
    });

    // Giant counter-rotating bronze-gold sacred astrolabe rings framed cleanly in hero view (z <= -29)
    const goldMat = new THREE.MeshStandardMaterial({ color: 0xe6bf6e, roughness: 0.28, metalness: 0.92, emissive: 0x422a08, emissiveIntensity: 0.35 });
    const ring1 = new THREE.Mesh(new THREE.TorusGeometry(20, 0.34, 12, 96), goldMat);
    ring1.position.set(-4, 11.5, -36);
    ring1.rotation.set(0.20, 0.22, 0);
    group.add(ring1);

    const ring2 = new THREE.Mesh(new THREE.TorusGeometry(24, 0.24, 12, 96), goldMat);
    ring2.position.set(-4, 11.5, -39);
    ring2.rotation.set(-0.24, 0.26, 0);
    group.add(ring2);

    // Billowing golden-twilight GLSL cloud sea below pedestal
    const cloudMat = createCloudSeaShader();
    const cloudSea = new THREE.Mesh(new THREE.PlaneGeometry(320, 320), cloudMat);
    cloudSea.rotation.x = -Math.PI / 2;
    cloudSea.position.y = -18;
    group.add(cloudSea);

    // 4 soft diagonal golden volumetric God Rays pouring directly behind the shrine
    const rays = [];
    [
      { x: -16, z: -34, rotZ: -0.34, wTop: 2.2, wBot: 9.5 },
      { x: -4, z: -38, rotZ: -0.32, wTop: 2.8, wBot: 11.5 },
      { x: 10, z: -34, rotZ: -0.35, wTop: 2.4, wBot: 9.8 },
      { x: 22, z: -42, rotZ: -0.38, wTop: 3.0, wBot: 12.2 },
    ].forEach((r) => {
      const mat = createGodRayShader(0xffd284, 0.14, 1.8);
      const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r.wTop, r.wBot, 58, 18, 1, true), mat);
      mesh.position.set(r.x, 16, r.z);
      mesh.rotation.z = r.rotZ;
      group.add(mesh);
      rays.push(mat);
    });

    // 180 ascending golden stardust spores
    const spores = makeParticleCloud(180, { xMin: -28, xMax: 28, yMin: 1, yMax: 30, zMin: -32, zMax: 16 }, 3.8, 0xffd680, 0.72);
    group.add(spores.points);

    const update = (t) => {
      cloudMat.uniforms.uTime.value = t;
      rays.forEach((m) => (m.uniforms.uTime.value = t));
      ring1.rotation.z = t * 0.08;
      ring2.rotation.z = -t * 0.05;
      ring2.rotation.x = -0.42 + Math.sin(t * 0.18) * 0.08;
      islands.forEach((ig) => {
        ig.position.y = ig.userData.baseY + Math.sin(t * 0.52 + ig.userData.phase) * 1.4;
      });
      spores.mat.uniforms.uTime.value = t;
      const arr = spores.geo.attributes.position.array;
      for (let i = 0; i < spores.count; i++) {
        const ph = spores.phases[i] * 6.2831;
        const rise = ((spores.basePos[i * 3 + 1] + t * (0.9 + spores.phases[i] * 0.8)) % 30) + 0.8;
        arr[i * 3] = spores.basePos[i * 3] + Math.sin(t * 0.4 + ph) * 1.8;
        arr[i * 3 + 1] = rise;
        arr[i * 3 + 2] = spores.basePos[i * 3 + 2] + Math.cos(t * 0.35 + ph) * 1.4;
      }
      spores.geo.attributes.position.needsUpdate = true;
    };
    return { group, update };
  }

  // ===========================================================================
  // 6. ABYSS — 深海潜航舱 (Riveted Viewport + Caustics + Animated Jellyfish)
  // ===========================================================================
  _buildAbyss() {
    const group = new THREE.Group();
    const hull = createRivetMetalTextures();

    // Heavy marine steel riveted console deck (top strictly y = 0.00)
    const deckMat = new THREE.MeshStandardMaterial({
      map: hull.map,
      bumpMap: hull.bumpMap,
      bumpScale: 0.09,
      roughness: 0.34,
      metalness: 0.72,
    });
    const floor = new THREE.Mesh(new THREE.BoxGeometry(96, 4.0, 72), deckMat);
    floor.position.set(0, -2.0, -4);
    floor.receiveShadow = true;
    group.add(floor);

    // Subtle animated underwater floor caustics shimmer decal (y=0.011, beneath deskHaloPlane 0.03)
    const floorCausticsMat = createCausticsShader(0.95, true);
    const floorCaustics = new THREE.Mesh(new THREE.PlaneGeometry(54, 54), floorCausticsMat);
    floorCaustics.rotation.x = -Math.PI / 2;
    floorCaustics.position.set(0, 0.011, 0);
    group.add(floorCaustics);

    // Deep pelagic caustics curved backdrop wall right behind pressure viewports
    const wallCausticsMat = createCausticsShader(1.05, false);
    const backdrop = new THREE.Mesh(new THREE.CylinderGeometry(58, 58, 76, 32, 1, true, Math.PI * 0.62, Math.PI * 0.76), wallCausticsMat);
    backdrop.material.side = THREE.BackSide;
    backdrop.position.set(-4, 14, 0);
    group.add(backdrop);

    // Iconic circular riveted pressure viewport positioned straight in hero sightline (z = -27.5)!
    const gunmetal = new THREE.MeshStandardMaterial({ color: 0x1e2a36, roughness: 0.34, metalness: 0.88 });
    const brassRing = new THREE.MeshStandardMaterial({ color: 0xb08a46, roughness: 0.30, metalness: 0.88 });
    const boltMat = new THREE.MeshStandardMaterial({ color: 0x56687a, roughness: 0.26, metalness: 0.94 });
    const dummy = new THREE.Object3D();

    const makeViewport = (cx, cy, cz, radius, tube, boltCount) => {
      const pg = new THREE.Group();
      pg.position.set(cx, cy, cz);
      pg.add(new THREE.Mesh(new THREE.TorusGeometry(radius, tube, 16, 56), gunmetal));
      const seal = new THREE.Mesh(new THREE.TorusGeometry(radius - tube * 0.92, tube * 0.20, 10, 56), brassRing);
      seal.position.z = tube * 0.45;
      pg.add(seal);
      const boltGeo = new THREE.CylinderGeometry(tube * 0.20, tube * 0.20, tube * 0.48, 6);
      const bolts = new THREE.InstancedMesh(boltGeo, boltMat, boltCount);
      for (let i = 0; i < boltCount; i++) {
        const a = (i / boltCount) * Math.PI * 2;
        dummy.position.set(Math.cos(a) * radius, Math.sin(a) * radius, tube * 0.9);
        dummy.rotation.set(Math.PI / 2, 0, a);
        dummy.updateMatrix();
        bolts.setMatrixAt(i, dummy.matrix);
      }
      pg.add(bolts);
      // Faint etched reticle ring across viewport rim
      const ret = new THREE.Mesh(
        new THREE.RingGeometry(radius - tube * 1.15, radius - tube * 1.08, 48),
        new THREE.MeshBasicMaterial({ color: 0x42e0f8, transparent: true, opacity: 0.24, side: THREE.DoubleSide })
      );
      ret.position.z = 0.2;
      pg.add(ret);
      return pg;
    };

    group.add(makeViewport(-9, 8.8, -27.5, 13.5, 2.2, 20));
    group.add(makeViewport(15.5, 9.5, -27.5, 6.2, 1.35, 12));

    // Pressure bulkhead side plates cleanly framing both portholes (no isolated deck cylinders!)
    [-38, 39].forEach((wx) => {
      const wing = new THREE.Mesh(new THREE.BoxGeometry(28, 48, 3.8), deckMat);
      wing.position.set(wx, 14, -29.0);
      group.add(wing);
    });
    // Low flush bolted inspection trim plates on deck far outside cube core
    [-18, 18].forEach((tx) => {
      const plate = new THREE.Mesh(new THREE.BoxGeometry(8.0, 0.14, 18.0), gunmetal);
      plate.position.set(tx, 0.01, -4);
      plate.receiveShadow = true;
      group.add(plate);
    });

    // 6 graceful translucent bioluminescent jellyfish visible straight through the main viewport!
    const jellies = [];
    const jellyConfigs = [
      { pos: [-14, 9.5, -35], scale: 1.25, core: 0x3ce8ff, rim: 0x8e6bff, phase: 0.2 },
      { pos: [-4, 13.5, -37], scale: 1.10, core: 0x52ffde, rim: 0x36a2ff, phase: 1.9 },
      { pos: [-11, 16.5, -42], scale: 1.45, core: 0x62d8ff, rim: 0xff62d8, phase: 3.3 },
      { pos: [-19, 6.5, -40], scale: 0.85, core: 0x76b8ff, rim: 0x42ffe0, phase: 4.8 },
      { pos: [14, 10.5, -36], scale: 0.90, core: 0x42e8ff, rim: 0xaa70ff, phase: 5.7 },
      { pos: [2, 6.8, -44], scale: 1.05, core: 0x48ffe4, rim: 0x8868ff, phase: 2.5 },
    ];
    jellyConfigs.forEach((jc) => {
      const jg = new THREE.Group();
      jg.position.set(...jc.pos);
      jg.scale.setScalar(jc.scale);
      const domeMat = createJellyfishShader(jc.core, jc.rim, jc.phase);
      const dome = new THREE.Mesh(new THREE.SphereGeometry(2.1, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.56), domeMat);
      jg.add(dome);

      // 6 undulating sine ribbon tentacles per jellyfish
      const tentacles = [];
      const tentMat = new THREE.LineBasicMaterial({ color: jc.core, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending });
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2;
        const pts = [];
        for (let s = 0; s < 10; s++) pts.push(new THREE.Vector3(Math.cos(a) * 1.1, -s * 0.58, Math.sin(a) * 1.1));
        const geo = new THREE.BufferGeometry().setFromPoints(pts);
        const line = new THREE.Line(geo, tentMat);
        line.userData = { a, k };
        jg.add(line);
        tentacles.push(line);
      }
      jg.userData = { basePos: [...jc.pos], phase: jc.phase, domeMat, tentacles };
      group.add(jg);
      jellies.push(jg);
    });

    // 180 rising specular air bubbles & bioluminescent plankton specks
    const bubbles = makeParticleCloud(180, { xMin: -34, xMax: 34, yMin: 0.5, yMax: 32, zMin: -54, zMax: 16 }, 3.4, 0x8ef2ff, 0.58);
    group.add(bubbles.points);

    const update = (t) => {
      floorCausticsMat.uniforms.uTime.value = t;
      wallCausticsMat.uniforms.uTime.value = t;
      jellies.forEach((jg) => {
        const d = jg.userData;
        d.domeMat.uniforms.uTime.value = t;
        jg.position.y = d.basePos[1] + Math.sin(t * 0.65 + d.phase) * 2.2;
        jg.position.x = d.basePos[0] + Math.cos(t * 0.35 + d.phase) * 1.8;
        jg.rotation.z = Math.sin(t * 0.4 + d.phase) * 0.14;
        d.tentacles.forEach((line) => {
          const arr = line.geometry.attributes.position.array;
          const a = line.userData.a;
          for (let s = 0; s < 10; s++) {
            const sway = Math.sin(t * 2.2 - s * 0.6 + d.phase + line.userData.k) * (0.08 + s * 0.085);
            arr[s * 3] = Math.cos(a) * (1.05 - s * 0.05) + sway;
            arr[s * 3 + 1] = -s * 0.58;
            arr[s * 3 + 2] = Math.sin(a) * (1.05 - s * 0.05) + Math.cos(t * 1.8 - s * 0.5 + d.phase) * (0.06 + s * 0.06);
          }
          line.geometry.attributes.position.needsUpdate = true;
        });
      });

      bubbles.mat.uniforms.uTime.value = t;
      const arr = bubbles.geo.attributes.position.array;
      for (let i = 0; i < bubbles.count; i++) {
        const ph = bubbles.phases[i] * 6.2831;
        const speed = 1.6 + bubbles.phases[i] * 2.4;
        arr[i * 3] = bubbles.basePos[i * 3] + Math.sin(t * 1.1 + ph) * 0.9;
        arr[i * 3 + 1] = ((bubbles.basePos[i * 3 + 1] + t * speed) % 32) + 0.5;
      }
      bubbles.geo.attributes.position.needsUpdate = true;
    };
    return { group, update };
  }

  // ===========================================================================
  // 7. ZEN — 月下苔庭 (Karesansui Sand Tray + Shoji + Stone Lantern + Bamboo + Petals)
  // ===========================================================================
  _buildZen() {
    const group = new THREE.Group();

    // Moonlit deep ink-indigo sky dome
    const sky = new THREE.Mesh(
      new THREE.SphereGeometry(240, 24, 16),
      createSkyGradientShader(0x090c1c, 0x161d38, 0x1c2032, 2.2, [-0.26, 0.30, -0.92], 0x5c6898, 5.2)
    );
    group.add(sky);

    // Karesansui raked sand stone tray (top strictly y = 0.00)
    const sandTex = createZenSandTexture();
    const sandMat = new THREE.MeshStandardMaterial({
      map: sandTex,
      bumpMap: sandTex,
      bumpScale: 0.08,
      roughness: 0.92,
      metalness: 0.02,
    });
    const tray = new THREE.Mesh(new THREE.BoxGeometry(92, 3.2, 66), sandMat);
    tray.position.set(0, -1.6, -4);
    tray.receiveShadow = true;
    group.add(tray);

    // Dark hinoki wood border frame around sand tray
    const woodMat = new THREE.MeshStandardMaterial({ color: 0x201814, roughness: 0.72, metalness: 0.06 });
    const borderF = new THREE.Mesh(new THREE.BoxGeometry(96, 1.4, 2.4), woodMat);
    borderF.position.set(0, -0.35, 29.8);
    group.add(borderF);
    [-47.2, 47.2].forEach((bx) => {
      const sideB = new THREE.Mesh(new THREE.BoxGeometry(2.4, 1.4, 68), woodMat);
      sideB.position.set(bx, -0.35, -4);
      group.add(sideB);
    });

    // Organic multi-lobed moss-draped river stone clusters & scattered pebbles (NO frisbee moss pads!)
    const rockMatDark = new THREE.MeshStandardMaterial({ color: 0x34363d, roughness: 0.86, metalness: 0.04 });
    const rockMatLight = new THREE.MeshStandardMaterial({ color: 0x4a4d54, roughness: 0.90, metalness: 0.02 });
    const mossMatA = new THREE.MeshStandardMaterial({ color: 0x264224, roughness: 0.96 });
    const mossMatB = new THREE.MeshStandardMaterial({ color: 0x355830, roughness: 0.95 });

    const makeOrganicRock = (rx, ry, rz, seed, mat) => {
      const geo = new THREE.IcosahedronGeometry(1.0, 2);
      const p = geo.attributes.position;
      for (let i = 0; i < p.count; i++) {
        let vx = p.getX(i), vy = p.getY(i), vz = p.getZ(i);
        const n = 0.80 + 0.34 * rand(Math.abs(vx * 7.3 + vy * 3.1 + vz * 5.7) + seed);
        if (vy < 0) vy *= 0.45;
        p.setXYZ(i, vx * rx * n, vy * ry * n, vz * rz * n);
      }
      geo.computeVertexNormals();
      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      return mesh;
    };

    const makeStoneCluster = (cx, cz, scale, seed) => {
      const cg = new THREE.Group();
      cg.position.set(cx, 0, cz);
      // Primary sculpted garden boulder embedded naturally into sand
      const mainRock = makeOrganicRock(2.1 * scale, 1.35 * scale, 1.65 * scale, seed, rockMatDark);
      mainRock.position.y = 0.32 * scale;
      mainRock.rotation.y = seed * 1.1;
      cg.add(mainRock);
      // Companion side rock
      const sideRock = makeOrganicRock(1.25 * scale, 0.82 * scale, 1.05 * scale, seed + 4.2, rockMatLight);
      sideRock.position.set(-1.7 * scale, 0.20 * scale, 0.85 * scale);
      sideRock.rotation.y = seed * 2.3;
      cg.add(sideRock);
      // Multi-tuft organic moss cushions hugging stone base (irregular sizes & slight overlap)
      for (let m = 0; m < 5; m++) {
        const a = (m / 5) * Math.PI * 2 + seed;
        const mr = (0.55 + rand(seed + m * 2.1) * 0.65) * scale;
        const mh = (0.28 + rand(seed + m * 3.7) * 0.28) * scale;
        const tuft = makeOrganicRock(mr, mh, mr * 0.9, seed + m * 5.1, m % 2 === 0 ? mossMatA : mossMatB);
        tuft.position.set(Math.cos(a) * 1.45 * scale, mh * 0.35, Math.sin(a) * 1.15 * scale);
        cg.add(tuft);
      }
      // Small scattered smooth pebbles
      for (let p = 0; p < 4; p++) {
        const a = p * 1.6 + seed * 0.8;
        const peb = makeOrganicRock(0.42 * scale, 0.20 * scale, 0.36 * scale, seed + p * 9.3, rockMatLight);
        peb.position.set(Math.cos(a) * (2.6 + p * 0.3) * scale, 0.08 * scale, Math.sin(a) * (2.1 + p * 0.25) * scale);
        cg.add(peb);
      }
      return cg;
    };
    group.add(makeStoneCluster(-18.5, -6, 1.15, 1.2));
    group.add(makeStoneCluster(19.5, 1, 0.95, 3.8));
    group.add(makeStoneCluster(22.5, -14, 1.05, 6.4));
    group.add(makeStoneCluster(-22.0, -21, 1.00, 9.1));

    // Warm backlit Japanese Shoji lattice screens lowered neatly into hero sightline (z = -30)
    const shojiTex = createShojiTexture();
    const shojiMat = new THREE.MeshStandardMaterial({
      map: shojiTex,
      emissiveMap: shojiTex,
      emissive: 0xffb25e,
      emissiveIntensity: 0.62,
      roughness: 0.78,
    });
    [-28, 19].forEach((sx) => {
      const screen = new THREE.Mesh(new THREE.BoxGeometry(15, 20, 0.9), shojiMat);
      screen.position.set(sx, 10, -30);
      group.add(screen);
    });
    // Cedar veranda posts & overhanging eaves beam cleanly framing the garden opening
    [-36, -20, 11, 27].forEach((px) => {
      const post = new THREE.Mesh(new THREE.BoxGeometry(1.5, 23, 1.5), woodMat);
      post.position.set(px, 11.5, -29.6);
      post.castShadow = true;
      group.add(post);
    });
    const eave = new THREE.Mesh(new THREE.BoxGeometry(78, 1.8, 5.2), woodMat);
    eave.position.set(-4, 21.8, -28.8);
    group.add(eave);

    // Carved granite Yukimi stone lantern (灯籠) positioned cleanly in hero right-midground (x=16.0, z=-23.0)
    const granMat = new THREE.MeshStandardMaterial({ color: 0x626066, roughness: 0.88 });
    const lant = new THREE.Group();
    lant.position.set(16.0, 0, -23.0);
    const lBase = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 2.2, 0.9, 6), granMat);
    lBase.position.y = 0.45;
    lant.add(lBase);
    const lStem = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.95, 2.8, 8), granMat);
    lStem.position.y = 2.2;
    lant.add(lStem);
    const lBox = new THREE.Mesh(new THREE.CylinderGeometry(1.45, 1.3, 1.9, 6), new THREE.MeshBasicMaterial({ color: 0xffcc7c }));
    lBox.position.y = 4.55;
    lant.add(lBox);
    // Corner carved firebox mullions
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.24, 2.0, 0.24), granMat);
      bar.position.set(Math.cos(a) * 1.42, 4.55, Math.sin(a) * 1.42);
      lant.add(bar);
    }
    const lRoof = new THREE.Mesh(new THREE.ConeGeometry(3.4, 1.65, 6), granMat);
    lRoof.position.y = 6.25;
    lRoof.castShadow = true;
    lant.add(lRoof);
    const lFinial = new THREE.Mesh(new THREE.SphereGeometry(0.42, 10, 8), granMat);
    lFinial.position.y = 7.2;
    lant.add(lFinial);
    group.add(lant);

    // Layered swaying segmented bamboo grove (raised node rings + slender angled leaf clusters!)
    const bambooGroup = new THREE.Group();
    const bambooMat = new THREE.MeshStandardMaterial({ color: 0x243e26, roughness: 0.68 });
    const nodeMat = new THREE.MeshStandardMaterial({ color: 0x365632, roughness: 0.72 });
    const leafMat = new THREE.MeshStandardMaterial({ color: 0x24462a, roughness: 0.78, side: THREE.DoubleSide });
    const leafGeo = new THREE.PlaneGeometry(2.6, 0.48);
    const nodeGeo = new THREE.TorusGeometry(0.56, 0.09, 6, 12);
    const stalks = [];
    for (let i = 0; i < 20; i++) {
      const sg = new THREE.Group();
      const x = -40 + i * 3.8 + (rand(i * 3.3) - 0.5) * 2.0;
      const z = -40 - rand(i * 5.1) * 20;
      const h = 28 + rand(i * 7.7) * 14;
      const rBot = 0.56 + rand(i * 1.7) * 0.16;
      const culm = new THREE.Mesh(new THREE.CylinderGeometry(rBot * 0.76, rBot, h, 10), bambooMat);
      culm.position.y = h * 0.5;
      sg.add(culm);
      // Raised segmented bamboo nodal rings every ~4.6 cm + leaf sprigs upper half
      for (let ny = 3.8; ny < h - 2.0; ny += 4.6) {
        const ring = new THREE.Mesh(nodeGeo, nodeMat);
        const s = 1.0 - (ny / h) * 0.24;
        ring.scale.setScalar(s * (rBot / 0.56));
        ring.rotation.x = Math.PI / 2;
        ring.position.y = ny;
        sg.add(ring);
        if (ny > 6.5 && rand(i * 13.7 + ny) > 0.35) {
          for (let lf = 0; lf < 3; lf++) {
            const leaf = new THREE.Mesh(leafGeo, leafMat);
            const side = (lf % 2 === 0 ? 1 : -1) * (rand(i + ny + lf) > 0.4 ? 1 : -1);
            leaf.position.set(side * 1.2, ny + 0.3 + lf * 0.25, (rand(i + lf) - 0.5) * 0.8);
            leaf.rotation.set(0.18, (rand(i * 3 + lf) - 0.5) * 0.9, side * -0.45);
            sg.add(leaf);
          }
        }
      }
      sg.position.set(x, -2, z);
      sg.userData.phase = rand(i * 2.9) * 6.28;
      sg.userData.baseRot = (rand(i * 4.3) - 0.5) * 0.09;
      bambooGroup.add(sg);
      stalks.push(sg);
    }
    group.add(bambooGroup);

    // Luminous feathered full moon suspended cleanly in courtyard opening behind bamboo!
    const moon = new THREE.Mesh(
      new THREE.PlaneGeometry(24, 24),
      new THREE.MeshBasicMaterial({ map: createMoonTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })
    );
    moon.position.set(-18, 13.5, -94);
    group.add(moon);

    // 120 fluttering pink cherry blossom petals (sakura)
    const petals = makeParticleCloud(120, { xMin: -32, xMax: 32, yMin: 0.6, yMax: 28, zMin: -28, zMax: 18 }, 4.2, 0xffd2e0, 0.85, createPetalTexture());
    group.add(petals.points);

    const update = (t) => {
      stalks.forEach((s) => {
        s.rotation.z = s.userData.baseRot + Math.sin(t * 0.65 + s.userData.phase) * 0.028;
      });
      petals.mat.uniforms.uTime.value = t;
      const arr = petals.geo.attributes.position.array;
      for (let i = 0; i < petals.count; i++) {
        const ph = petals.phases[i] * 6.2831;
        const speed = 1.4 + petals.phases[i] * 1.1;
        arr[i * 3] = petals.basePos[i * 3] + Math.sin(t * 0.72 + ph) * 3.0;
        arr[i * 3 + 1] = 28.0 - ((28.0 - petals.basePos[i * 3 + 1] + t * speed) % 27.4);
        arr[i * 3 + 2] = petals.basePos[i * 3 + 2] + Math.cos(t * 0.54 + ph) * 1.8;
      }
      petals.geo.attributes.position.needsUpdate = true;
    };
    return { group, update };
  }

  // ===========================================================================
  // 8. TWIN — 数字孪生舱 (Precision Lab Bench + Radar GLSL + Calibration Pylons)
  // ===========================================================================
  _buildTwin() {
    const group = new THREE.Group();

    // Clean aerospace infinity cyclorama dome
    const sky = new THREE.Mesh(
      new THREE.SphereGeometry(220, 24, 16),
      createSkyGradientShader(0x060c16, 0x0b1628, 0x050a12, 2.2, [0, 0.4, -0.9], 0x10324d, 4.0)
    );
    group.add(sky);

    // Precision grid optical bench (top strictly y = 0.00)
    const gridTex = createGridLabTexture();
    const benchMat = new THREE.MeshStandardMaterial({
      map: gridTex,
      roughness: 0.34,
      metalness: 0.58,
    });
    const floor = new THREE.Mesh(new THREE.BoxGeometry(118, 4.0, 118), benchMat);
    floor.position.set(0, -2.0, 0);
    floor.receiveShadow = true;
    group.add(floor);

    // Flush precision concentric rings + rotating radar sweep shader (y = 0.012, below deskHaloPlane 0.03)
    const radarMat = createTwinRadarShader();
    const radarPlane = new THREE.Mesh(new THREE.PlaneGeometry(66, 66), radarMat);
    radarPlane.rotation.x = -Math.PI / 2;
    radarPlane.position.y = 0.012;
    group.add(radarPlane);

    // 4 far anodized calibration corner pylons with cyan laser crosshair slits (radius ~38, outside orbit!)
    const pylonMat = new THREE.MeshStandardMaterial({ color: 0x1a2636, roughness: 0.32, metalness: 0.86 });
    const slitMat = new THREE.MeshBasicMaterial({ color: 0x4ce8ff, toneMapped: false });
    [[-27, -27], [27, -27], [-27, 27], [27, 27]].forEach(([px, pz]) => {
      const pg = new THREE.Group();
      pg.position.set(px, 0, pz);
      pg.lookAt(0, 0, 0);
      const body = new THREE.Mesh(new THREE.BoxGeometry(2.2, 11.5, 2.2), pylonMat);
      body.position.y = 5.75;
      body.castShadow = true;
      pg.add(body);
      const cap = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.7, 2.8), pylonMat);
      cap.position.y = 11.6;
      pg.add(cap);
      const slit = new THREE.Mesh(new THREE.BoxGeometry(0.28, 7.2, 0.25), slitMat);
      slit.position.set(0, 6.0, 1.15);
      pg.add(slit);
      group.add(pg);
    });

    // Overhead ultra-slim CAD halo calibration ring
    const overhead = new THREE.Mesh(
      new THREE.TorusGeometry(26, 0.14, 8, 96),
      new THREE.MeshBasicMaterial({ color: 0x4ce8ff, transparent: true, opacity: 0.35 })
    );
    overhead.rotation.x = Math.PI / 2;
    overhead.position.y = 32;
    group.add(overhead);

    // Faint vertical cyclorama reference ticks far behind
    const tickMat = new THREE.MeshBasicMaterial({ color: 0x246894, transparent: true, opacity: 0.26 });
    for (let i = -3; i <= 3; i++) {
      const a = i * 0.28;
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.22, 34, 0.22), tickMat);
      bar.position.set(Math.sin(a) * 52, 17, -Math.cos(a) * 52);
      group.add(bar);
    }

    // 90 ultra-fine cool cyan/white calibration micro-motes
    const motes = makeParticleCloud(90, { xMin: -28, xMax: 28, yMin: 1, yMax: 26, zMin: -28, zMax: 22 }, 2.6, 0x90ebff, 0.45);
    group.add(motes.points);

    const update = (t) => {
      radarMat.uniforms.uTime.value = t;
      overhead.rotation.z = t * 0.08;
      motes.mat.uniforms.uTime.value = t;
      const arr = motes.geo.attributes.position.array;
      for (let i = 0; i < motes.count; i++) {
        const ph = motes.phases[i] * 6.2831;
        arr[i * 3 + 1] = motes.basePos[i * 3 + 1] + Math.sin(t * 0.42 + ph) * 0.8;
      }
      motes.geo.attributes.position.needsUpdate = true;
    };
    return { group, update };
  }
}
