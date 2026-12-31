// Telepathy-Cube InteriorGS 0750_840887 Digital Twin Showcase
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { SparkRenderer, SplatMesh } from '@sparkjsdev/spark';
import { PetSim } from './pet_sim.js';
import { ScreenEngine } from './screen_engine.js';
import { SoundSynth } from './audio_synth.js';
import { CubeRig } from './cube_rig.js';
import { Semantic0750 } from './semantic_0750.js';

window.__ready = false;
window.__fatal = null;

const state = {
  anchors: null,
  splatMesh: null,
  dollhouseMesh: null,
  dollhouseLoading: false,
  spotId: 'coffee_table', // densest, razor-sharp 0.8mm flat surface for heroic first impression!
  overviewMode: false,
  wideMode: false,
  mood: 'greet',
  exploded: false,
  nightMode: false,
  boxesOn: false,
  scaleMult: 1.0,
  hudHidden: false,
  nightBlend: 0.0,
  camAnim: null,
  fpsFrames: 0,
  fpsLast: performance.now(),
  fpsVal: 0,
  splatCount: 0,
  roomSplatCount: 0,
  dollhouseSplatCount: 0,
  time: 0,
};

const viewport = document.getElementById('viewport');
const labelsLayer = document.getElementById('labels-layer');
const loadingEl = document.getElementById('loading');
const loadingSub = document.getElementById('loading-sub');
const hudEl = document.getElementById('hud');
const photoToast = document.getElementById('photo-toast');

const renderer = new THREE.WebGLRenderer({
  antialias: false, // Spark 2.4.0 recommended for maximum 3DGS speed on iGPU
  powerPreference: 'high-performance',
  preserveDrawingBuffer: true,
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.02;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
viewport.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0c0e13);

const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.65;

const camera = new THREE.PerspectiveCamera(48, window.innerWidth / window.innerHeight, 0.03, 60);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.075;
controls.minDistance = 0.18;
controls.maxDistance = 16.0;
controls.maxPolarAngle = Math.PI * 0.56;
controls.addEventListener('start', () => { state.camAnim = null; });

// Lighting tuned for realistic daylight room reflections on matte charcoal + brushed steel + glossy glass
const hemi = new THREE.HemisphereLight(0xf6ecdc, 0x3f3730, 0.95);
scene.add(hemi);

const keyLight = new THREE.DirectionalLight(0xfff4e2, 1.55);
keyLight.position.set(1.5, 3.6, 2.2);
keyLight.castShadow = true;
keyLight.shadow.mapSize.set(1024, 1024);
keyLight.shadow.camera.near = 0.1;
keyLight.shadow.camera.far = 14;
keyLight.shadow.camera.left = -5;
keyLight.shadow.camera.right = 5;
keyLight.shadow.camera.top = 5;
keyLight.shadow.camera.bottom = -5;
keyLight.shadow.bias = -0.0005;
scene.add(keyLight);

const fillLight = new THREE.DirectionalLight(0xc2d4ec, 0.42);
fillLight.position.set(-2.5, 1.8, -2.0);
scene.add(fillLight);

// Spark 3DGS Renderer
const spark = new SparkRenderer({ renderer, sortRadial: true });
scene.add(spark);

const roomRoot = new THREE.Group();
// InteriorGS 0750_840887 is metric Z-up -> Three.js Y-up via rotation.x = -PI/2
roomRoot.rotation.x = -Math.PI / 2;
scene.add(roomRoot);

// Proxy invisible shadow catcher planes aligned exactly to active furniture surfaces
const proxyShadow = new THREE.Mesh(
  new THREE.PlaneGeometry(1.4, 1.4),
  new THREE.ShadowMaterial({ opacity: 0.34 })
);
proxyShadow.rotation.x = -Math.PI / 2;
proxyShadow.receiveShadow = true;
proxyShadow.renderOrder = 1;
scene.add(proxyShadow);

// Subsystems
const sound = new SoundSynth();
const sim = new PetSim(sound);
const screenEngine = new ScreenEngine();
const cubeRig = new CubeRig(screenEngine.texture);
scene.add(cubeRig.root);

const semantic = new Semantic0750(scene, labelsLayer);

// UI helpers
const elSpot = document.getElementById('tel-spot');
const elSplats = document.getElementById('tel-splats');
const elSubSplats = document.getElementById('hud-sub-splats');
const elParts = document.getElementById('tel-parts');
const elFps = document.getElementById('tel-fps');
const elScalePill = document.getElementById('scale-pill');
const elScaleTxt = document.getElementById('scale-txt');
const elAudioTxt = document.getElementById('audio-txt');
const btnExplode = document.getElementById('btn-explode');
const btnNight = document.getElementById('btn-night');
const btnBoxes = document.getElementById('btn-boxes');
const btnWide = document.getElementById('btn-wide');
const btnScale = document.getElementById('btn-scale');
const btnAudio = document.getElementById('btn-audio');
const btnPhoto = document.getElementById('btn-photo');

function getSpot(id) {
  return state.anchors.spots.find((s) => s.id === id) || state.anchors.spots[0];
}

function moveCameraTo(posArr, tgtArr, instant = false) {
  const p = new THREE.Vector3(...posArr);
  const t = new THREE.Vector3(...tgtArr);
  if (instant) {
    camera.position.copy(p);
    controls.target.copy(t);
    controls.update();
    state.camAnim = null;
    return;
  }
  state.camAnim = {
    p0: camera.position.clone(),
    t0: controls.target.clone(),
    p1: p,
    t1: t,
    k: 0,
  };
}

function placeRobotAtSpot(spot) {
  cubeRig.root.position.set(...spot.cubePosThree);
  cubeRig.root.rotation.y = THREE.MathUtils.degToRad(spot.facingYawDeg);
  cubeRig.root.scale.setScalar(state.scaleMult);
  // Align proxy shadow plane tightly to the furniture surface
  const [x0, x1, y0, y1] = spot.surfaceBoundsZup;
  const cx = (x0 + x1) * 0.5;
  const cz = -((y0 + y1) * 0.5);
  const w = x1 - x0;
  const d = y1 - y0;
  proxyShadow.position.set(cx, spot.tableZup + 0.0008, cz);
  proxyShadow.scale.set(w / 1.4, d / 1.4, 1);
  // Place key light near spot for crisp contact shadow
  keyLight.position.set(spot.cubePosThree[0] - 0.55, spot.tableZup + 1.4, spot.cubePosThree[2] + 0.65);
  keyLight.target.position.set(...spot.cubePosThree);
  keyLight.target.updateMatrixWorld();
}

function updateSplatReadout() {
  const isDollhouse = state.overviewMode && Boolean(state.dollhouseMesh);
  const count = isDollhouse ? state.dollhouseSplatCount : state.roomSplatCount;
  if (!count) return;
  state.splatCount = count;
  const k = Math.round(count / 1000);
  elSplats.textContent = `${k}k`;
  if (elSubSplats) {
    elSubSplats.textContent = isDollhouse ? `${k}k 3DGS (Dollhouse)` : `${k}k SH3 3DGS`;
  }
}

async function ensureDollhouse() {
  if (state.dollhouseMesh || state.dollhouseLoading) return;
  state.dollhouseLoading = true;
  elSpot.textContent = '加载去顶鸟瞰...';
  try {
    const dm = new SplatMesh({
      url: './assets/scene_0750_dollhouse.splat',
      onLoad: (loaded) => {
        state.dollhouseSplatCount = loaded.packedSplats?.numSplats || loaded.numSplats || 404993;
        updateSplatReadout();
      },
    });
    roomRoot.add(dm);
    await dm.initialized;
    state.dollhouseSplatCount = dm.packedSplats?.numSplats || dm.numSplats || state.dollhouseSplatCount || 404993;
    dm.visible = state.overviewMode;
    state.dollhouseMesh = dm;
    if (state.overviewMode && state.splatMesh) {
      state.splatMesh.visible = false;
      elSpot.textContent = '户型鸟瞰 (去顶)';
    }
    updateSplatReadout();
  } catch (e) {
    console.warn('dollhouse load failed:', e);
  } finally {
    state.dollhouseLoading = false;
  }
}

function selectSpot(id, instant = false) {
  if (id === 'overview') {
    state.overviewMode = true;
    elSpot.textContent = state.dollhouseMesh ? '户型鸟瞰 (去顶)' : '加载去顶鸟瞰...';
    moveCameraTo(state.anchors.overviewCam.pos, state.anchors.overviewCam.target, instant);
    if (state.dollhouseMesh) {
      if (state.splatMesh) state.splatMesh.visible = false;
      state.dollhouseMesh.visible = true;
    } else {
      ensureDollhouse();
    }
    updateSplatReadout();
  } else {
    state.overviewMode = false;
    if (state.splatMesh) state.splatMesh.visible = true;
    if (state.dollhouseMesh) state.dollhouseMesh.visible = false;
    updateSplatReadout();
    state.spotId = id;
    const spot = getSpot(id);
    placeRobotAtSpot(spot);
    elSpot.textContent = spot.label;
    const pos = state.wideMode ? spot.widePos : spot.camPos;
    const tgt = state.wideMode ? spot.wideTarget : spot.camTarget;
    // Slightly pull back when exploded so full 10-part vertical stack stays framed!
    const effPos = [...pos];
    const effTgt = [...tgt];
    if (state.exploded) {
      const dir = new THREE.Vector3().subVectors(new THREE.Vector3(...pos), new THREE.Vector3(...tgt)).normalize();
      effPos[0] += dir.x * 0.24;
      effPos[1] += dir.y * 0.22 + 0.06;
      effPos[2] += dir.z * 0.24;
      effTgt[1] += 0.14;
    }
    moveCameraTo(effPos, effTgt, instant);
  }
  document.querySelectorAll('.chip.spot').forEach((b) => b.classList.toggle('active', b.dataset.spot === id));
}

function applyMood(moodId) {
  state.mood = moodId;
  document.querySelectorAll('.chip.mood').forEach((b) => b.classList.toggle('active', b.dataset.mood === moodId));
  if (moodId === 'sleep') {
    sim.ambientLux = 6;
    sim.triggerDream(3); // Aurora silky dream!
    sim.overrides.forceExpression = null;
  } else {
    sim.overrides.forceDream = null;
    sim.ambientLux = state.nightMode ? 18 : 240;
    if (moodId === 'pet') {
      sim.triggerWake();
      sim.overrides.forceExpression = 'Happy';
      sim.triggerPetPulse();
    } else if (moodId === 'curious') {
      sim.triggerWake();
      sim.overrides.forceExpression = 'Curious';
      sim.userBearingX = 0.25;
      sim.userBearingY = 0.65;
    } else {
      sim.triggerWake();
      sim.overrides.forceExpression = 'Neutral';
      sim.userBearingX = 0.0;
      sim.userBearingY = 0.1;
    }
  }
}

function toggleExplode(force) {
  state.exploded = typeof force === 'boolean' ? force : !state.exploded;
  cubeRig.setExplode(state.exploded);
  btnExplode.classList.toggle('active', state.exploded);
  if (!state.overviewMode) selectSpot(state.spotId, false);
}

function toggleNight(force) {
  state.nightMode = typeof force === 'boolean' ? force : !state.nightMode;
  btnNight.classList.toggle('active', state.nightMode);
  if (state.nightMode && state.mood === 'greet') applyMood('sleep');
}

function toggleBoxes(force) {
  state.boxesOn = typeof force === 'boolean' ? force : !state.boxesOn;
  semantic.setVisible(state.boxesOn);
  btnBoxes.classList.toggle('active', state.boxesOn);
}

function toggleWide(force) {
  state.wideMode = typeof force === 'boolean' ? force : !state.wideMode;
  btnWide.classList.toggle('active', state.wideMode);
  if (!state.overviewMode) selectSpot(state.spotId, false);
}

function toggleScale() {
  state.scaleMult = state.scaleMult < 1.2 ? 1.8 : 1.0;
  cubeRig.root.scale.setScalar(state.scaleMult);
  const label = state.scaleMult > 1.2 ? '1.8× 观赏' : '1:1 真比例';
  elScaleTxt.textContent = label;
  elScalePill.textContent = state.scaleMult > 1.2 ? '1.8× (21.6cm)' : '1:1 (12.0cm)';
  btnScale.classList.toggle('active', state.scaleMult > 1.2);
}

function togglePhoto() {
  state.hudHidden = !state.hudHidden;
  hudEl.classList.toggle('hidden', state.hudHidden);
  btnPhoto.classList.toggle('active', state.hudHidden);
  photoToast.classList.toggle('show', state.hudHidden);
  if (state.hudHidden) setTimeout(() => photoToast.classList.remove('show'), 2200);
}

// Wire buttons
document.querySelectorAll('.chip.spot').forEach((b) => b.addEventListener('click', () => selectSpot(b.dataset.spot)));
document.querySelectorAll('.chip.mood').forEach((b) => b.addEventListener('click', () => applyMood(b.dataset.mood)));
btnExplode.addEventListener('click', () => toggleExplode());
btnNight.addEventListener('click', () => toggleNight());
btnBoxes.addEventListener('click', () => toggleBoxes());
btnWide.addEventListener('click', () => toggleWide());
btnScale.addEventListener('click', () => toggleScale());
btnAudio.addEventListener('click', () => {
  const on = !sound.enabled;
  sound.setEnabled(on);
  elAudioTxt.textContent = on ? '音效开' : '音效关';
  btnAudio.classList.toggle('active', on);
});
btnPhoto.addEventListener('click', () => togglePhoto());

window.addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if (k === '1') selectSpot('master_desk');
  else if (k === '2') selectSpot('coffee_table');
  else if (k === '3') selectSpot('dining_table');
  else if (k === '4') selectSpot('second_desk');
  else if (k === '5') selectSpot('overview');
  else if (k === 'e') toggleExplode();
  else if (k === 'n') toggleNight();
  else if (k === 'b') toggleBoxes();
  else if (k === 'w') toggleWide();
  else if (k === 'x') toggleScale();
  else if (k === 'h') togglePhoto();
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// Expose verification API for headless Chrome QA
window.__api = {
  selectSpot: (id, instant = true) => selectSpot(id, instant),
  setExplode: (on) => { toggleExplode(on); cubeRig.explodeCur = on ? 1 : 0; cubeRig.update(0.016); },
  setNight: (on) => { toggleNight(on); state.nightBlend = on ? 1 : 0; },
  setBoxes: (on) => toggleBoxes(on),
  setWide: (on) => toggleWide(on),
  setMood: (m) => applyMood(m),
  setHudHidden: (h) => { state.hudHidden = h; hudEl.classList.toggle('hidden', h); },
  setCamera: (pos, target) => moveCameraTo(pos, target, true),
  getInfo: () => ({
    ready: window.__ready,
    fatal: window.__fatal,
    spotId: state.spotId,
    overviewMode: state.overviewMode,
    dollhouseReady: Boolean(state.dollhouseMesh),
    splatCount: state.splatCount,
    roomSplatCount: state.roomSplatCount,
    dollhouseSplatCount: state.dollhouseSplatCount,
    fps: state.fpsVal,
    parts: cubeRig.parts.length,
    camPos: camera.position.toArray().map((n) => +n.toFixed(3)),
    cubePos: cubeRig.root.position.toArray().map((n) => +n.toFixed(3)),
  }),
};

async function init() {
  try {
    loadingSub.textContent = '加载室内锚点与官方 InteriorGS 语义标注 ...';
    const resp = await fetch('./assets/scene_anchors_0750.json');
    state.anchors = await resp.json();
    semantic.init(state.anchors.semanticBoxesZup);

    loadingSub.textContent = '加载 Telepathy-Cube 真实 38 件结构模型 ...';
    const partCount = await cubeRig.load('./assets/telepathy_cube.glb');
    elParts.textContent = String(partCount);

    loadingSub.textContent = '加载 0750_840887 3DGS 压缩点云 (34.1 MB, SH3) ...';
    const splatMesh = new SplatMesh({
      url: state.anchors.splatFile,
      onLoad: (sm) => {
        state.roomSplatCount = sm.packedSplats?.numSplats || sm.numSplats || state.anchors.splatCount;
        updateSplatReadout();
      },
    });
    roomRoot.add(splatMesh);
    await splatMesh.initialized;
    state.splatMesh = splatMesh;
    state.roomSplatCount = splatMesh.packedSplats?.numSplats || splatMesh.numSplats || state.anchors.splatCount;
    updateSplatReadout();

    // Place on hero coffee table (densest 0.8mm flat surface!) and set initial mood
    applyMood('greet');
    selectSpot('coffee_table', true);

    window.__ready = true;
    loadingEl.classList.add('done');
  } catch (err) {
    console.error('[FATAL]', err);
    window.__fatal = String(err?.stack || err);
    loadingSub.textContent = '加载失败：' + (err?.message || String(err));
  }
}

let lastMs = performance.now();
function animate(nowMs) {
  requestAnimationFrame(animate);
  const dt = Math.min(0.05, Math.max(0.001, (nowMs - lastMs) / 1000));
  lastMs = nowMs;
  state.time += dt;

  // Smooth night blend (dims BOTH the real 3DGS room via Spark recolor AND Three.js lights, while keeping robot shell softly readable & Aurora/Halo glowing!)
  const nTarget = state.nightMode ? 1.0 : 0.0;
  state.nightBlend += (nTarget - state.nightBlend) * Math.min(1, dt * 3.5);
  const nb = state.nightBlend;
  renderer.toneMappingExposure = 1.04 - nb * 0.16;
  hemi.intensity = 0.95 - nb * 0.50;
  keyLight.intensity = 1.55 - nb * 1.10;
  fillLight.intensity = 0.42 - nb * 0.12;
  scene.environmentIntensity = 0.65 - nb * 0.30;
  proxyShadow.material.opacity = 0.34 - nb * 0.22;
  if (state.splatMesh?.recolor) {
    state.splatMesh.recolor.setRGB(1.0 - nb * 0.80, 1.0 - nb * 0.77, 1.0 - nb * 0.60);
  }
  if (state.dollhouseMesh?.recolor) {
    state.dollhouseMesh.recolor.setRGB(1.0 - nb * 0.80, 1.0 - nb * 0.77, 1.0 - nb * 0.60);
  }

  // Camera glide
  if (state.camAnim) {
    state.camAnim.k = Math.min(1, state.camAnim.k + dt * 1.65);
    const k = state.camAnim.k;
    const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
    camera.position.lerpVectors(state.camAnim.p0, state.camAnim.p1, e);
    controls.target.lerpVectors(state.camAnim.t0, state.camAnim.t1, e);
    if (k >= 1) state.camAnim = null;
  }

  // Update simulation + robot pose & screen
  sim.tick(dt);
  screenEngine.render(sim, state.time);

  // Drive realistic kinematics matching mood
  let yaw = Math.sin(state.time * 0.55) * 14.0;
  let pit = 5.0 + Math.sin(state.time * 0.9) * 3.0;
  let haloHex = '#f5b864';
  if (state.mood === 'curious') {
    yaw = Math.sin(state.time * 0.8) * 18.0;
    pit = 20.5 + Math.sin(state.time * 1.5) * 1.5; // showcases +22° limit!
    haloHex = '#5eead4';
  } else if (state.mood === 'pet') {
    yaw = Math.sin(state.time * 1.4) * 10.0;
    pit = 16.5 + Math.sin(state.time * 2.2) * 2.5;
    haloHex = '#ff9bb3';
  } else if (state.mood === 'sleep') {
    yaw = Math.sin(state.time * 0.35) * 6.0; // stay facing viewer so glowing Aurora dream shines cleanly!
    pit = -2.0 + Math.sin(state.time * 0.55) * 2.0;
    haloHex = '#9fa8ff';
  }
  cubeRig.setPose(yaw, pit);
  cubeRig.setHalo(haloHex, 1.0, state.nightBlend);
  cubeRig.update(dt);

  controls.update();
  semantic.update(camera, window.innerWidth, window.innerHeight);
  renderer.render(scene, camera);

  // FPS counter
  state.fpsFrames++;
  if (nowMs - state.fpsLast >= 500) {
    state.fpsVal = Math.round((state.fpsFrames * 1000) / (nowMs - state.fpsLast));
    elFps.textContent = String(state.fpsVal);
    state.fpsFrames = 0;
    state.fpsLast = nowMs;
  }
}

init();
requestAnimationFrame(animate);
