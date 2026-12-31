// Telepathy-Cube Twin Studio — Main Orchestrator
// ACES Filmic + PMREM RoomEnvironment + EffectComposer/UnrealBloomPass/OutputPass
// Dual-mode GLB / fallback + SceneManager 8 AAA stages + UDP/WS live telemetry bridge + direct 3D interaction
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

import {
  ACTIVITIES,
  CAMERA_PRESETS,
  DREAM_PRESETS,
  EXPRESSIONS,
  LIMITS,
  SCENES,
  STATE_LABELS,
} from './constants.js';
import { BOM_CATEGORY_LABELS, BOM_LIST_ORDER } from './bom_data.js';
import { SoundSynth } from './audio_synth.js';
import { PetSim } from './pet_sim.js';
import { ScreenEngine } from './screen_engine.js';
import { CubeTwin } from './cube_twin.js';
import { SceneManager } from './scenes.js';

function hexToRgbTuple(hex) {
  const clean = hex.replace('#', '');
  const n = parseInt(clean, 16);
  return `${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}`;
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

class TwinStudioApp {
  constructor() {
    this.canvas = document.getElementById('scene-canvas');
    this.sound = new SoundSynth();
    this.sim = new PetSim(this.sound);
    this.screenEngine = new ScreenEngine();

    this.sceneIdx = 0;
    this.camPresetIdx = 0;
    this.photoMode = false;
    this.autoOrbit = false;
    this.camLerping = false;
    this.camGoalPos = new THREE.Vector3();
    this.camGoalTarget = new THREE.Vector3();
    this.userDragging = false;
    this.swayOffset = new THREE.Vector3();
    this.currentBloom = clamp(SCENES[0].bloom * 0.38, 0.14, 0.28);
    this.currentThreshold = Math.max(0.92, SCENES[0].threshold + 0.20);
    this.currentExposure = clamp(SCENES[0].exposure * 0.88, 0.90, 1.04);
    this.targetBloom = this.currentBloom;
    this.targetThreshold = this.currentThreshold;
    this.targetExposure = this.currentExposure;
    this.sceneTint = null;

    // Direct 3D interaction state
    this.raycaster = new THREE.Raycaster();
    this.pointerNdc = new THREE.Vector2();
    this.pointerDownPos = { x: 0, y: 0 };
    this.draggingTwist = false;
    this.twistStartX = 0;
    this.twistStartY = 0;
    this.twistStartYaw = 0;
    this.twistStartPitch = 0;
    this.petPointerActive = false;

    // Live WebSocket state
    this.ws = null;
    this.wsManualConnect = false;
    this.wsConnected = false;

    // FPS tracking
    this.fpsAccum = 0;
    this.fpsFrames = 0;
    this.fpsLast = performance.now();
    this.lastTime = performance.now();
    this.elapsed = 0;
    this.toastTimer = null;

    this._initThree();
    this._initUI();
    this._bindEvents();
    this._initHaloSvg();

    // Load initial scene immediately and kick off async high-poly GLB swap
    this.applyScene(SCENES[0].id, false);
    this.applyCameraPreset('hero', true);
    this._loadHighPolyGlb();

    // Animate immediately
    this._loop(performance.now());
  }

  _initThree() {
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = this.currentExposure;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.threeScene = new THREE.Scene();
    this.threeScene.background = new THREE.Color(0x090b10);

    // Offline PMREM studio environment reflections (zero HDR download needed!)
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const roomEnv = new RoomEnvironment();
    this.threeScene.environment = pmrem.fromScene(roomEnv, 0.04).texture;
    this.threeScene.environmentIntensity = 0.30;
    roomEnv.dispose();
    pmrem.dispose();

    this.camera = new THREE.PerspectiveCamera(
      38,
      window.innerWidth / Math.max(1, window.innerHeight),
      0.2,
      450
    );
    this.camera.position.set(11.5, 9.2, 18.8);

    this.controls = new OrbitControls(this.camera, this.canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.06;
    this.controls.minDistance = 6.5;
    this.controls.maxDistance = 68;
    this.controls.maxPolarAngle = Math.PI * 0.495;
    this.controls.target.set(0, 5.2, 0);
    this.controls.addEventListener('start', () => {
      // User always wins immediately over preset transition or auto-orbit
      this.userDragging = true;
      this.camLerping = false;
      this.autoOrbit = false;
      this._syncCameraButtons();
    });
    this.controls.addEventListener('end', () => {
      this.userDragging = false;
    });

    // Post-processing pipeline
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.threeScene, this.camera));
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(w, h),
      this.currentBloom,
      0.28,
      this.currentThreshold
    );
    this.composer.addPass(this.bloomPass);
    this.outputPass = new OutputPass();
    this.composer.addPass(this.outputPass);

    // 8-scene AAA stage manager + dual-mode CubeTwin
    this.sceneManager = new SceneManager(this.threeScene, this.renderer);
    this.cubeTwin = new CubeTwin(this.screenEngine.texture);
    this.threeScene.add(this.cubeTwin.root);

    // Expose read-only diagnostics handle for automated checks
    window.__TWIN_STUDIO__ = {
      app: this,
      getStatus: () => ({
        modelMode: this.cubeTwin.modelMode,
        partCount: this.cubeTwin.partEntries.size,
        parts: Array.from(this.cubeTwin.partEntries.keys()),
        scene: SCENES[this.sceneIdx].id,
        state: this.sim.state,
        expr: this.sim.expression,
        explode: Number(this.cubeTwin.targetExplode.toFixed(2)),
        xray: Number(this.cubeTwin.targetXray.toFixed(2)),
        live: this.sim.liveActive,
      }),
    };
  }

  async _loadHighPolyGlb() {
    const badge = document.getElementById('badge-model');
    const result = await this.cubeTwin.loadGLB('./assets/telepathy_cube.glb');
    if (result.mode === 'glb') {
      badge.textContent = `GLB HIGH-POLY · ${result.partCount}`;
      badge.className = 'badge badge-glb';
      this.showToast(`已加载 Blender 5.0.1 高模总成（${result.partCount} 个零件）`);
    } else {
      badge.textContent = 'FALLBACK MESH';
      badge.className = 'badge badge-fallback';
      badge.title = result.error || '未找到 telepathy_cube.glb，已自动回退程序化模型';
      this.showToast('未检测到高模 GLB，当前运行程序化降级模型');
    }
  }

  _initUI() {
    // 8-scene bottom film dock
    const dock = document.getElementById('scene-dock');
    SCENES.forEach((sc, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `scene-chip${idx === 0 ? ' active' : ''}`;
      btn.dataset.sceneId = sc.id;
      btn.style.setProperty('--chip-accent', sc.accent);
      btn.innerHTML = `<div class="scene-chip-top"><span>${sc.name}</span><kbd>${sc.key}</kbd></div><div class="scene-chip-tag">${sc.tag}</div>`;
      btn.addEventListener('click', () => this.applyScene(sc.id));
      dock.appendChild(btn);
    });

    // Camera preset strip
    const camStrip = document.getElementById('camera-strip');
    CAMERA_PRESETS.forEach((cp, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `cam-btn${idx === 0 ? ' active' : ''}`;
      btn.dataset.camId = cp.id;
      btn.textContent = cp.label;
      btn.addEventListener('click', () => this.applyCameraPreset(cp.id));
      camStrip.appendChild(btn);
    });

    // Expression preview grid (16)
    const exprGrid = document.getElementById('grid-expr');
    EXPRESSIONS.forEach((ex) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'preview-item';
      b.dataset.expr = ex.id;
      b.innerHTML = `<span>${ex.zh}</span><small class="mono" style="opacity:.45">${ex.id.slice(0, 4)}</small>`;
      b.addEventListener('click', () => {
        this.sim.overrides.forceExpression = ex.id;
        this.sim.overrides.forceDream = null;
        if (this.sim.state === 'Dream' || this.sim.state === 'Sleep') {
          this.sim.state = 'IdleLife';
        }
        this.sound.play('switch');
        this._syncPreviewHighlights();
      });
      exprGrid.appendChild(b);
    });

    // Activity preview grid (9)
    const actGrid = document.getElementById('grid-act');
    ACTIVITIES.forEach((ac, idx) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'preview-item';
      b.dataset.actIdx = String(idx);
      const rgb = `rgb(${ac.tint[0]},${ac.tint[1]},${ac.tint[2]})`;
      b.innerHTML = `<span>${ac.zh}</span><span class="swatch" style="background:${rgb}"></span>`;
      b.addEventListener('click', () => {
        this.sim.triggerActivity(idx);
        this._syncPreviewHighlights();
      });
      actGrid.appendChild(b);
    });

    // Dream preview grid (10)
    const dreamGrid = document.getElementById('grid-dream');
    DREAM_PRESETS.forEach((dr, idx) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'preview-item';
      b.dataset.dreamIdx = String(idx);
      const rgb = `rgb(${dr.accent[0]},${dr.accent[1]},${dr.accent[2]})`;
      b.innerHTML = `<span>${dr.zh}</span><span class="swatch" style="background:${rgb}"></span>`;
      b.addEventListener('click', () => {
        this.sim.triggerDream(idx);
        this._syncPreviewHighlights();
      });
      dreamGrid.appendChild(b);
    });

    // Cache DOM telemetry references
    this.dom = {
      badgeLink: document.getElementById('badge-link'),
      badgeState: document.getElementById('badge-state'),
      readoutFps: document.getElementById('readout-fps'),
      readoutFrame: document.getElementById('readout-frame'),
      btnLive: document.getElementById('btn-live-connect'),
      btnAudio: document.getElementById('btn-audio'),
      audioLabel: document.getElementById('audio-label'),
      btnPhoto: document.getElementById('btn-photo'),
      btnDrawer: document.getElementById('btn-drawer-toggle'),
      complianceBanner: document.getElementById('compliance-banner'),
      substate: document.getElementById('telemetry-substate'),
      barValence: document.getElementById('bar-valence'),
      valValence: document.getElementById('val-valence'),
      barArousal: document.getElementById('bar-arousal'),
      valArousal: document.getElementById('val-arousal'),
      barEnergy: document.getElementById('bar-energy'),
      valEnergy: document.getElementById('val-energy'),
      lampCompliance: document.getElementById('lamp-compliance'),
      lampStall: document.getElementById('lamp-stall'),
      valYaw: document.getElementById('val-yaw'),
      barYaw: document.getElementById('bar-yaw'),
      valPitch: document.getElementById('val-pitch'),
      barPitch: document.getElementById('bar-pitch'),
      barTorque: document.getElementById('bar-torque'),
      valTorque: document.getElementById('val-torque'),
      valScale: document.getElementById('val-scale'),
      valEstMa: document.getElementById('val-est-ma'),
      valRawMa: document.getElementById('val-raw-ma'),
      barHaloMa: document.getElementById('bar-halo-ma'),
      sliderExplode: document.getElementById('slider-explode'),
      valExplode: document.getElementById('val-explode'),
      sliderXray: document.getElementById('slider-xray'),
      valXray: document.getElementById('val-xray'),
      chkHolo: document.getElementById('chk-holo'),
      chkGuides: document.getElementById('chk-guides'),
      sliderLux: document.getElementById('slider-lux'),
      valLux: document.getElementById('val-lux'),
      sliderSpeed: document.getElementById('slider-speed'),
      valSpeed: document.getElementById('val-speed'),
      quickExplode: document.getElementById('quick-explode'),
      quickXray: document.getElementById('quick-xray'),
      quickHolo: document.getElementById('quick-holo'),
      quickBom: document.getElementById('quick-bom'),
      evUpside: document.getElementById('ev-upside'),
      bomCard: document.getElementById('bom-card'),
      toast: document.getElementById('toast'),
    };
  }

  _initHaloSvg() {
    const svg = document.getElementById('halo-ring-svg');
    const NS = 'http://www.w3.org/2000/svg';
    const baseCircle = document.createElementNS(NS, 'circle');
    baseCircle.setAttribute('cx', '60');
    baseCircle.setAttribute('cy', '60');
    baseCircle.setAttribute('r', '44');
    baseCircle.setAttribute('fill', 'none');
    baseCircle.setAttribute('stroke', 'rgba(255,255,255,0.08)');
    baseCircle.setAttribute('stroke-width', '14');
    svg.appendChild(baseCircle);

    this.haloSvgDots = [];
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2 - Math.PI / 2;
      const cx = 60 + Math.cos(a) * 44;
      const cy = 60 + Math.sin(a) * 44;
      const c = document.createElementNS(NS, 'circle');
      c.setAttribute('cx', cx.toFixed(1));
      c.setAttribute('cy', cy.toFixed(1));
      c.setAttribute('r', '5.6');
      c.setAttribute('fill', '#ffb85c');
      svg.appendChild(c);
      this.haloSvgDots.push(c);
    }

    const txt = document.createElementNS(NS, 'text');
    txt.setAttribute('x', '60');
    txt.setAttribute('y', '64');
    txt.setAttribute('text-anchor', 'middle');
    txt.setAttribute('fill', 'rgba(255,255,255,0.68)');
    txt.setAttribute('font-size', '11');
    txt.setAttribute('font-family', 'ui-monospace, monospace');
    txt.textContent = '16 LED';
    svg.appendChild(txt);
  }

  _bindEvents() {
    window.addEventListener('resize', () => this._onResize());

    // Top bar controls
    this.dom.btnLive.addEventListener('click', () => this.toggleLiveConnection());
    this.dom.btnAudio.addEventListener('click', () => {
      const next = !this.sound.enabled;
      this.sound.setEnabled(next);
      this.dom.audioLabel.textContent = next ? '音效 开' : '音效 关';
      this.dom.btnAudio.classList.toggle('active', next);
      if (next) this.sound.play('chirp');
    });
    this.dom.btnPhoto.addEventListener('click', () => this.togglePhotoMode());
    document.getElementById('photo-exit-pill').addEventListener('click', () => this.togglePhotoMode(false));
    this.dom.btnDrawer.addEventListener('click', () => this.toggleDrawer());

    // Bottom quick tools
    this.dom.quickExplode.addEventListener('click', () => this.toggleExplode());
    this.dom.quickXray.addEventListener('click', () => this.toggleXray());
    this.dom.quickHolo.addEventListener('click', () => this.toggleHolo());
    this.dom.quickBom.addEventListener('click', () => this.openBomCard(this.cubeTwin.selectedPartKey || 'PART_Mainboard'));
    document.getElementById('bom-inspect-trigger').addEventListener('click', () => this.openBomCard(this.cubeTwin.selectedPartKey || 'PART_Mainboard'));

    // BOM card buttons
    document.getElementById('bom-close').addEventListener('click', () => this.closeBomCard());
    document.getElementById('bom-prev').addEventListener('click', () => this.stepBomPart(-1));
    document.getElementById('bom-next').addEventListener('click', () => this.stepBomPart(1));

    // Mechanical sliders & checkboxes
    this.dom.sliderExplode.addEventListener('input', (e) => {
      this.setExplode(Number(e.target.value) / 100);
    });
    this.dom.sliderXray.addEventListener('input', (e) => {
      this.setXray(Number(e.target.value) / 100);
    });
    this.dom.chkHolo.addEventListener('change', (e) => {
      this.cubeTwin.holoVisible = e.target.checked;
      this.dom.quickHolo.classList.toggle('active', e.target.checked);
    });
    this.dom.chkGuides.addEventListener('change', (e) => {
      this.cubeTwin.guidesVisible = e.target.checked;
    });

    // Interaction events
    document.getElementById('ev-pet').addEventListener('click', () => this.sim.triggerPetPulse());
    document.getElementById('ev-shake').addEventListener('click', () => this.sim.triggerShake());
    this.dom.evUpside.addEventListener('click', () => {
      this.sim.setUpsideDown(!this.sim.upsideDown);
      this.dom.evUpside.classList.toggle('active', this.sim.upsideDown);
    });
    document.getElementById('ev-sleep').addEventListener('click', () => this.sim.triggerSleepNow());
    document.getElementById('ev-wake').addEventListener('click', () => {
      this.sim.triggerWake();
      this.dom.sliderLux.value = String(Math.round(this.sim.ambientLux));
      this.dom.valLux.textContent = `${Math.round(this.sim.ambientLux)} lx`;
    });
    document.getElementById('ev-reset').addEventListener('click', () => {
      this.sim.reset();
      this.dom.evUpside.classList.remove('active');
      this.dom.sliderLux.value = '180';
      this.dom.valLux.textContent = '180 lx';
      this.dom.sliderSpeed.value = '1';
      this.dom.valSpeed.textContent = '1×';
      this.setExplode(0);
      this.setXray(0);
      this._syncPreviewHighlights();
      this.showToast('仿真与装配状态已复位');
    });

    this.dom.sliderLux.addEventListener('input', (e) => {
      const lx = Number(e.target.value);
      this.sim.ambientLux = lx;
      this.dom.valLux.textContent = `${lx} lx`;
    });
    this.dom.sliderSpeed.addEventListener('input', (e) => {
      const sp = Number(e.target.value);
      this.sim.timeScale = sp;
      this.dom.valSpeed.textContent = `${sp}×`;
    });

    // Preview Tabs
    document.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.tab-btn').forEach((b) => b.classList.toggle('active', b === btn));
        const t = btn.dataset.tab;
        document.getElementById('grid-expr').classList.toggle('hidden', t !== 'expr');
        document.getElementById('grid-act').classList.toggle('hidden', t !== 'act');
        document.getElementById('grid-dream').classList.toggle('hidden', t !== 'dream');
      });
    });

    document.getElementById('btn-clear-override').addEventListener('click', () => {
      this.sim.overrides.forceExpression = null;
      this.sim.overrides.forceActivity = null;
      this.sim.overrides.forceDream = null;
      if (this.sim.state === 'Dream' || this.sim.state === 'Sleep') {
        this.sim.triggerWake();
      }
      this._syncPreviewHighlights();
      this.showToast('已恢复自主生活循环');
    });

    // Direct 3D canvas interactions (head pet / twist compliance / BOM pick)
    this.canvas.addEventListener('pointerdown', (e) => this._onPointerDown(e));
    window.addEventListener('pointermove', (e) => this._onPointerMove(e));
    window.addEventListener('pointerup', (e) => this._onPointerUp(e));

    // Keyboard shortcuts
    window.addEventListener('keydown', (e) => this._onKeyDown(e));
  }

  _updatePointerNdc(e) {
    const rect = this.canvas.getBoundingClientRect();
    this.pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
  }

  _raycastCube() {
    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
    const hits = this.raycaster.intersectObjects(this.cubeTwin.getHitObjects(), false);
    if (hits.length === 0) return null;
    // In exploded mode, prefer actual visible parts over invisible petHitMesh
    if (this.cubeTwin.explode > 0.12) {
      const partHit = hits.find((h) => h.object !== this.cubeTwin.petHitMesh && h.object.userData.partKey);
      if (partHit) return partHit;
    }
    return hits[0];
  }

  _onPointerDown(e) {
    if (e.button !== 0) return;
    this.pointerDownPos = { x: e.clientX, y: e.clientY };
    this._updatePointerNdc(e);
    const hit = this._raycastCube();
    if (!hit) return;

    const kind = hit.object.userData.hitPart;
    if (this.cubeTwin.explode <= 0.12 && kind === 'top') {
      // Petting top face
      this.petPointerActive = true;
      this.sim.touchDown = true;
      this.sim.triggerPetPulse();
      this.controls.enabled = false;
    } else if (this.cubeTwin.explode <= 0.12 && (kind === 'body' || kind === 'screen')) {
      // Grab cube body to twist head with compliance yielding
      this.draggingTwist = true;
      this.twistStartX = e.clientX;
      this.twistStartY = e.clientY;
      this.twistStartYaw = this.sim.yawDeg;
      this.twistStartPitch = this.sim.pitchDeg;
      this.canvas.classList.add('cursor-twist');
      this.controls.enabled = false;
    }
  }

  _onPointerMove(e) {
    this._updatePointerNdc(e);
    // Feed subtle gaze bearing toward user cursor
    this.sim.userBearingX = clamp(this.pointerNdc.x, -1, 1);
    this.sim.userBearingY = clamp(this.pointerNdc.y, -1, 1);

    if (this.draggingTwist) {
      const dx = e.clientX - this.twistStartX;
      const dy = e.clientY - this.twistStartY;
      if (Math.abs(dx) + Math.abs(dy) > 4) {
        const yaw = this.twistStartYaw + dx * 0.34;
        const pitch = this.twistStartPitch - dy * 0.16;
        this.sim.setExternalTwist(true, yaw, pitch);
      }
      return;
    }

    if (this.cubeTwin.explode > 0.12) {
      const hit = this._raycastCube();
      const pk = hit?.object?.userData?.partKey || null;
      this.cubeTwin.setHoveredPart(pk);
      this.canvas.classList.toggle('cursor-pointer', Boolean(pk));
    } else {
      this.cubeTwin.setHoveredPart(null);
      this.canvas.classList.remove('cursor-pointer');
    }
  }

  _onPointerUp(e) {
    const moveDist = Math.hypot(e.clientX - this.pointerDownPos.x, e.clientY - this.pointerDownPos.y);

    if (this.petPointerActive) {
      this.petPointerActive = false;
      this.sim.touchDown = false;
      this.controls.enabled = true;
      return;
    }

    if (this.draggingTwist) {
      this.draggingTwist = false;
      this.sim.setExternalTwist(false);
      this.canvas.classList.remove('cursor-twist');
      this.controls.enabled = true;
      // Short click on screen/body also triggers BOM inspection when X-Ray is on
      if (moveDist < 5 && this.cubeTwin.xray > 0.25) {
        this._updatePointerNdc(e);
        const hit = this._raycastCube();
        if (hit?.object?.userData?.partKey) {
          this.openBomCard(hit.object.userData.partKey);
        }
      }
      return;
    }

    // Click opens BOM card in exploded/X-Ray mode, or on stationary base/harness parts anytime
    if (moveDist < 6) {
      this._updatePointerNdc(e);
      const hit = this._raycastCube();
      const pk = hit?.object?.userData?.partKey;
      const isBaseClick = pk && hit?.object?.userData?.hitPart === 'part';
      if (pk && (this.cubeTwin.explode > 0.12 || this.cubeTwin.xray > 0.25 || isBaseClick)) {
        this.openBomCard(pk);
      }
    }
  }

  _onKeyDown(e) {
    const tag = e.target?.tagName?.toLowerCase();
    if (tag === 'input' || tag === 'textarea') return;
    const key = e.key;

    if (key >= '1' && key <= '8') {
      const sc = SCENES[Number(key) - 1];
      if (sc) this.applyScene(sc.id);
    } else if (key === 'Tab') {
      e.preventDefault();
      this.toggleDrawer();
    } else if (key === 'x' || key === 'X') {
      this.toggleExplode();
    } else if (key === 'z' || key === 'Z') {
      this.toggleXray();
    } else if (key === ' ') {
      e.preventDefault();
      this.sim.triggerPetPulse();
    } else if (key === 'c' || key === 'C') {
      this.applyCameraPreset('orbit');
    } else if (key === 'h' || key === 'H') {
      this.togglePhotoMode();
    } else if (key === 'Escape') {
      if (!this.dom.bomCard.classList.contains('hidden')) {
        this.closeBomCard();
      } else if (this.photoMode) {
        this.togglePhotoMode(false);
      }
    }
  }

  applyScene(id, toast = true) {
    const idx = SCENES.findIndex((s) => s.id === id);
    if (idx < 0) return;
    this.sceneIdx = idx;
    const sc = SCENES[idx];

    this.sceneManager.setScene(id);
    const theme = this.sceneManager.getCurrentTheme?.() || {};
    this.sceneTint = theme.tint || null;
    const rawBloom = theme.bloom ?? sc.bloom;
    const rawThr = theme.threshold ?? sc.threshold;
    const rawExp = theme.exposure ?? sc.exposure;
    // Remap scene presets into restrained cinema bloom (never washes out matte shell, screen, or halo!)
    this.targetBloom = clamp(rawBloom * 0.38, 0.14, 0.28);
    this.targetThreshold = Math.max(0.92, rawThr + 0.20);
    this.targetExposure = clamp(rawExp * 0.88, 0.90, 1.04);

    // Sync accent CSS variables across HUD
    document.documentElement.style.setProperty('--accent', sc.accent);
    document.documentElement.style.setProperty('--accent-rgb', hexToRgbTuple(sc.accent));

    document.querySelectorAll('.scene-chip').forEach((el) => {
      el.classList.toggle('active', el.dataset.sceneId === id);
    });
    if (toast) this.showToast(`场景：${sc.name} · ${sc.tag}`);
  }

  applyCameraPreset(id, instant = false) {
    const idx = CAMERA_PRESETS.findIndex((c) => c.id === id);
    if (idx < 0) return;
    this.camPresetIdx = idx;
    const cp = CAMERA_PRESETS[idx];

    if (cp.id === 'hero') {
      // Generous breathing room between top HUD bar and bottom scene dock
      this.camGoalPos.set(14.8, 10.6, 26.8);
      this.camGoalTarget.set(0, 5.1, 0);
    } else if (cp.id === 'closeup') {
      this.camGoalPos.set(5.2, 8.0, 16.8);
      this.camGoalTarget.set(0, 6.7, 1.0);
    } else if (cp.id === 'rear') {
      this.camGoalPos.set(-11.5, 9.6, -22.5);
      this.camGoalTarget.set(0, 4.4, -2.5);
    } else if (cp.id === 'cutaway') {
      // Frame the full bottom-grounded exploded stack cleanly (y=0 .. 17.5, z=-8 .. +12.5)
      this.camGoalPos.set(24.5, 15.6, 24.5);
      this.camGoalTarget.set(0, 7.8, 1.2);
    } else {
      this.camGoalPos.set(cp.pos[0], cp.pos[1], cp.pos[2]);
      this.camGoalTarget.set(cp.target[0], cp.target[1], cp.target[2]);
    }
    this.autoOrbit = Boolean(cp.autoOrbit);

    if (instant) {
      this.camera.position.copy(this.camGoalPos);
      this.controls.target.copy(this.camGoalTarget);
      this.controls.update();
      this.camLerping = false;
    } else {
      this.camLerping = true;
    }

    if (typeof cp.explode === 'number') this.setExplode(cp.explode);
    else if (cp.id === 'hero' || cp.id === 'closeup' || cp.id === 'rear') {
      if (this.cubeTwin.targetExplode > 0.2) this.setExplode(0);
    }
    if (typeof cp.xray === 'number') this.setXray(cp.xray);
    else if (cp.id === 'hero' || cp.id === 'closeup' || cp.id === 'rear') {
      if (this.cubeTwin.targetXray > 0.2) this.setXray(0);
    }

    this._syncCameraButtons();
  }

  _syncCameraButtons() {
    document.querySelectorAll('.cam-btn').forEach((btn) => {
      const cp = CAMERA_PRESETS[this.camPresetIdx];
      btn.classList.toggle('active', btn.dataset.camId === cp?.id && (this.camLerping || this.autoOrbit || btn.dataset.camId !== 'orbit'));
    });
  }

  setExplode(val) {
    const v = clamp(val, 0, 1);
    this.cubeTwin.targetExplode = v;
    const pct = Math.round(v * 100);
    this.dom.sliderExplode.value = String(pct);
    this.dom.valExplode.textContent = `${pct}%`;
    this.dom.quickExplode.classList.toggle('active', v > 0.05);
    if (v > 0.15 && this.cubeTwin.targetXray < 0.01) {
      // Slightly invite inspection in exploded view
      this.dom.quickBom.classList.add('active');
    } else if (v <= 0.05) {
      this.dom.quickBom.classList.remove('active');
    }
  }

  toggleExplode() {
    this.setExplode(this.cubeTwin.targetExplode > 0.4 ? 0 : 1.0);
  }

  setXray(val) {
    const v = clamp(val, 0, 1);
    this.cubeTwin.targetXray = v;
    const pct = Math.round(v * 100);
    this.dom.sliderXray.value = String(pct);
    this.dom.valXray.textContent = `${pct}%`;
    this.dom.quickXray.classList.toggle('active', v > 0.05);
  }

  toggleXray() {
    this.setXray(this.cubeTwin.targetXray > 0.35 ? 0 : 0.72);
  }

  toggleHolo() {
    const next = !this.cubeTwin.holoVisible;
    this.cubeTwin.holoVisible = next;
    this.dom.chkHolo.checked = next;
    this.dom.quickHolo.classList.toggle('active', next);
  }

  toggleDrawer() {
    const open = document.body.classList.toggle('drawer-open');
    this.dom.btnDrawer.classList.toggle('active', open);
  }

  togglePhotoMode(force = null) {
    this.photoMode = force === null ? !this.photoMode : Boolean(force);
    document.body.classList.toggle('photo-mode', this.photoMode);
    this.dom.btnPhoto.classList.toggle('active', this.photoMode);
  }

  openBomCard(partKey) {
    const info = this.cubeTwin.getPartInfo(partKey);
    if (!info) return;
    this.cubeTwin.setSelectedPart(info.key);
    document.getElementById('bom-code').textContent = info.code;
    document.getElementById('bom-cat').textContent = BOM_CATEGORY_LABELS[info.category] || info.category;
    document.getElementById('bom-group').textContent = info.group.toUpperCase();
    document.getElementById('bom-name').textContent = info.name;
    document.getElementById('bom-en').textContent = info.enName;
    document.getElementById('bom-node').textContent = info.key;
    document.getElementById('bom-qty').textContent = info.qty;
    document.getElementById('bom-material').textContent = info.material;
    document.getElementById('bom-process').textContent = info.process;
    document.getElementById('bom-specs').textContent = info.specs;
    document.getElementById('bom-dfm').textContent = info.dfm;
    this.dom.bomCard.classList.remove('hidden');
  }

  closeBomCard() {
    this.dom.bomCard.classList.add('hidden');
    this.cubeTwin.setSelectedPart(null);
  }

  stepBomPart(dir) {
    const cur = this.cubeTwin.selectedPartKey || BOM_LIST_ORDER[0];
    const i = Math.max(0, BOM_LIST_ORDER.indexOf(cur));
    const next = BOM_LIST_ORDER[(i + dir + BOM_LIST_ORDER.length) % BOM_LIST_ORDER.length];
    this.openBomCard(next);
  }

  toggleLiveConnection() {
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      this.wsManualConnect = false;
      this.ws.close();
      this.ws = null;
      this.sim.clearLive();
      this.dom.btnLive.classList.remove('connected');
      this.showToast('已断开实机连接，切回本地高保真仿真');
      return;
    }
    this.wsManualConnect = true;
    const host = window.location.hostname || '127.0.0.1';
    const wsUrl = `ws://${host}:8765`;
    try {
      const ws = new WebSocket(wsUrl);
      this.ws = ws;
      ws.onopen = () => {
        this.wsConnected = true;
        this.dom.btnLive.classList.add('connected');
        this.showToast('已连接 WS 8765，等待 sim_desktop UDP 9876 遥测包…');
      };
      ws.onmessage = (ev) => {
        try {
          const snap = JSON.parse(ev.data);
          this.sim.ingestLiveSnapshot(snap);
        } catch {
          // ignore malformed packet
        }
      };
      ws.onerror = () => {
        this.showToast('WS 8765 连接失败：请确认已运行 run_twin_studio.bat');
      };
      ws.onclose = () => {
        this.wsConnected = false;
        this.dom.btnLive.classList.remove('connected');
        this.sim.clearLive();
      };
    } catch {
      this.showToast('当前环境无法创建 WebSocket 连接');
    }
  }

  _syncPreviewHighlights() {
    document.querySelectorAll('#grid-expr .preview-item').forEach((el) => {
      el.classList.toggle('active', this.sim.overrides.forceExpression === el.dataset.expr);
    });
    document.querySelectorAll('#grid-act .preview-item').forEach((el) => {
      el.classList.toggle('active', this.sim.state === 'IdleLife' && Number(el.dataset.actIdx) === this.sim.activityIdx);
    });
    document.querySelectorAll('#grid-dream .preview-item').forEach((el) => {
      el.classList.toggle('active', this.sim.state === 'Dream' && Number(el.dataset.dreamIdx) === this.sim.dreamIdx);
    });
  }

  _updateTelemetryDOM() {
    const s = this.sim;
    const d = this.dom;

    if (s.liveActive) {
      d.badgeLink.textContent = 'LIVE UDP';
      d.badgeLink.className = 'badge badge-live';
    } else {
      d.badgeLink.textContent = 'LOCAL SIM';
      d.badgeLink.className = 'badge badge-local';
    }
    d.badgeState.textContent = `${s.state} · ${s.expression}`;
    d.substate.textContent = STATE_LABELS[s.state] || s.state;
    d.readoutFrame.textContent = String(s.frame);

    d.barValence.style.width = `${Math.round(s.mood.valence * 100)}%`;
    d.valValence.textContent = s.mood.valence.toFixed(2);
    d.barArousal.style.width = `${Math.round(s.mood.arousal * 100)}%`;
    d.valArousal.textContent = s.mood.arousal.toFixed(2);
    d.barEnergy.style.width = `${Math.round(s.mood.energy * 100)}%`;
    d.valEnergy.textContent = s.mood.energy.toFixed(2);

    d.valYaw.textContent = s.yawDeg.toFixed(1);
    d.barYaw.style.left = `${clamp((s.yawDeg - LIMITS.yawHardStop * -1) / (LIMITS.yawHardStop * 2) * 100, 0, 100)}%`;
    d.valPitch.textContent = s.pitchDeg.toFixed(1);
    d.barPitch.style.left = `${clamp((s.pitchDeg - LIMITS.pitchSoftMin) / (LIMITS.pitchSoftMax - LIMITS.pitchSoftMin) * 100, 0, 100)}%`;

    const trqPct = Math.round(s.torqueRatio * 100);
    d.barTorque.style.width = `${trqPct}%`;
    d.valTorque.textContent = `${trqPct}%`;

    d.lampCompliance.classList.toggle('on', s.complianceActive);
    d.lampStall.classList.toggle('on', s.stallProtected);
    d.complianceBanner.classList.toggle('hidden', !s.complianceActive);

    const est = Math.round(s.halo.estMa);
    const raw = Math.round(s.halo.rawMa);
    d.valEstMa.textContent = String(est);
    d.valRawMa.textContent = String(raw);
    d.valScale.textContent = `×${s.halo.scale.toFixed(2)}`;
    const maPct = clamp((est / LIMITS.haloBudgetMa) * 100, 0, 100);
    d.barHaloMa.style.width = `${maPct}%`;
    d.barHaloMa.classList.toggle('fill-warn', s.halo.scale < 0.99);

    for (let i = 0; i < 16; i++) {
      const p = s.halo.pixels[i];
      this.haloSvgDots[i].setAttribute('fill', `rgb(${p.r},${p.g},${p.b})`);
    }
  }

  showToast(msg) {
    this.dom.toast.textContent = msg;
    this.dom.toast.classList.remove('hidden');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => {
      this.dom.toast.classList.add('hidden');
    }, 2600);
  }

  _onResize() {
    const w = window.innerWidth;
    const h = Math.max(1, window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.composer.setSize(w, h);
    this.bloomPass.setSize(w, h);
  }

  _updateCamera(dt, t) {
    if (this.camLerping) {
      const f = 1 - Math.exp(-dt * 4.5);
      this.camera.position.lerp(this.camGoalPos, f);
      this.controls.target.lerp(this.camGoalTarget, f);
      if (this.camera.position.distanceTo(this.camGoalPos) < 0.08) {
        this.camLerping = false;
      }
    // Also pull auto-orbit out slightly so the hero never crowds HUD bars
    } else if (this.autoOrbit) {
      const r = 26.5;
      const ang = t * 0.22;
      this.camera.position.x = Math.sin(ang) * r;
      this.camera.position.z = Math.cos(ang) * r;
      this.camera.position.y = 10.6 + Math.sin(t * 0.35) * 1.1;
      this.controls.target.set(0, 5.2, 0);
    }
    this.controls.update();
  }

  _loop(now) {
    requestAnimationFrame((ts) => this._loop(ts));

    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
    this.lastTime = now;
    this.elapsed += dt;

    // Smoothly blend post-processing settings on scene switch
    const blend = Math.min(1, dt * 3.5);
    this.currentBloom += (this.targetBloom - this.currentBloom) * blend;
    this.currentThreshold += (this.targetThreshold - this.currentThreshold) * blend;
    this.currentExposure += (this.targetExposure - this.currentExposure) * blend;
    this.bloomPass.strength = this.currentBloom;
    this.bloomPass.threshold = this.currentThreshold;
    this.renderer.toneMappingExposure = this.currentExposure;

    // Step simulation -> dynamic 480x480 screen -> 3D CubeTwin -> 3A stage
    this.sim.tick(dt, this.sceneTint);
    this.screenEngine.render(this.sim, this.elapsed);
    this.cubeTwin.update(this.sim, dt, this.elapsed);
    this.sceneManager.update(this.elapsed, dt, this.sim);

    this._updateCamera(dt, this.elapsed);

    // Subtle cinematic breathing handheld sway (added only for render, restored immediately so OrbitControls never drifts)
    const swayAmt = this.userDragging ? 0 : (this.autoOrbit ? 0.08 : 0.045);
    this.swayOffset.set(
      Math.sin(this.elapsed * 0.42) * swayAmt,
      Math.cos(this.elapsed * 0.31) * swayAmt * 0.65,
      Math.sin(this.elapsed * 0.27 + 1.1) * swayAmt * 0.5
    );
    this.camera.position.add(this.swayOffset);
    this.camera.updateMatrixWorld();
    this.composer.render();
    this.camera.position.sub(this.swayOffset);

    // Throttle DOM telemetry updates smoothly (~18 Hz)
    this.fpsAccum += dt;
    this.fpsFrames++;
    if (now - this.fpsLast > 260) {
      const fps = Math.round(this.fpsFrames / Math.max(0.001, this.fpsAccum));
      this.dom.readoutFps.textContent = String(fps);
      this.fpsAccum = 0;
      this.fpsFrames = 0;
      this.fpsLast = now;
    }
    if (this.sim.frame % 3 === 0) {
      this._updateTelemetryDOM();
      this._syncPreviewHighlights();
    }
  }
}

window.addEventListener('DOMContentLoaded', () => {
  new TwinStudioApp();
});
