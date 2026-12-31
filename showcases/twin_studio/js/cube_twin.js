// High-precision 3D Telepathy-Cube Digital Twin
// Prioritizes Blender 5.0.1 high-poly GLB (assets/telepathy_cube.glb) with seamless procedural fallback.
// Supports: dynamic 480x480 IPS CanvasTexture, clearcoat optical cover glass, 16-LED GLSL desk Halo bounce,
// holographic Yaw/Pitch telemetry arcs, bus signal flow particles, smooth explode (0-100%), shell X-Ray (0-100%),
// and raycast BOM part inspection with highlight.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { CUBE_DIM } from './constants.js';
import { resolveBomEntry } from './bom_data.js';
import {
  createBraidedCableTexture,
  createBrushedMetalTexture,
  createCharcoalTextures,
  createPcbTexture,
} from './textures.js';

const PART_GROUPS = {
  // Stationary base layer (never rotates when turning head)
  PART_AluPlate:     'base',
  PART_AcrylicRing:  'base',
  PART_RingPCB:      'base',
  PART_BaseShell:    'base',
  PART_UsbCable:     'base',
  PART_YawServo:     'base',
  PART_YawGearA:     'base',
  PART_YawGearB:     'base',
  PART_Harness:      'base',
  // Yaw turret layer
  PART_Neck:         'yaw',
  // Pitch hinge layer
  PART_PitchServo:   'pitch',
  // Upper cube head layer
  PART_CubeShell:       'cube',
  PART_TopCopperPad:    'cube',
  PART_FrontGlass:      'cube',
  PART_ScreenIPS:       'cube',
  PART_ScreenBackFrame: 'cube',
  PART_FPC:             'cube',
  PART_Mainboard:       'cube',
  PART_Speaker:         'cube',
};

// Bottom-grounded explosion stack: PART_AluPlate stays at y=0 (zero tabletop clipping!)
const EXPLODE_OFFSETS = {
  PART_AluPlate:        new THREE.Vector3(0, 0.00, 0),
  PART_AcrylicRing:     new THREE.Vector3(0, 0.60, 0),
  PART_RingPCB:         new THREE.Vector3(0, 1.25, 0),
  PART_BaseShell:       new THREE.Vector3(0, 2.05, 0),
  PART_YawServo:        new THREE.Vector3(0, 1.80, 0),
  PART_YawGearA:        new THREE.Vector3(0.32, 2.38, 0.24),
  PART_YawGearB:        new THREE.Vector3(0, 2.52, 0),
  PART_Harness:         new THREE.Vector3(0, 2.35, -0.25),
  PART_UsbCable:        new THREE.Vector3(0, 0.00, -3.0),
  PART_Neck:            new THREE.Vector3(0, 2.85, 0),
  PART_PitchServo:      new THREE.Vector3(0, 3.25, 0),
  PART_CubeShell:       new THREE.Vector3(0, 3.45, 0),
  PART_TopCopperPad:    new THREE.Vector3(0, 6.20, 0),
  PART_FrontGlass:      new THREE.Vector3(0, 3.45, 8.6),
  PART_ScreenIPS:       new THREE.Vector3(0, 3.45, 6.6),
  PART_ScreenBackFrame: new THREE.Vector3(0, 3.45, 4.9),
  PART_FPC:             new THREE.Vector3(0, 3.45, 2.9),
  PART_Mainboard:       new THREE.Vector3(0, 3.45, 0.5),
  PART_Speaker:         new THREE.Vector3(0, 3.45, -4.6),
};

function canonicalPartName(rawName) {
  if (!rawName) return null;
  if (PART_GROUPS[rawName]) return rawName;
  const stripped = rawName.replace(/(\.\d+|_\d+)$/, '');
  if (PART_GROUPS[stripped]) return stripped;
  const keys = Object.keys(PART_GROUPS);
  for (const k of keys) {
    if (rawName.startsWith(k)) return k;
  }
  return null;
}

export class CubeTwin {
  constructor(screenTexture) {
    this.screenTexture = screenTexture;
    this.root = new THREE.Group();
    this.shakeGroup = new THREE.Group();
    this.root.add(this.shakeGroup);

    // Motion hierarchy
    this.baseGroup = new THREE.Group();
    this.yawGroup = new THREE.Group();
    this.pitchGroup = new THREE.Group();
    this.pitchGroup.position.y = CUBE_DIM.neckPivotY;
    this.cubeGroup = new THREE.Group();
    this.cubeGroup.position.y = CUBE_DIM.cubeCenterAbovePivot;

    this.shakeGroup.add(this.baseGroup);
    this.shakeGroup.add(this.yawGroup);
    this.yawGroup.add(this.pitchGroup);
    this.pitchGroup.add(this.cubeGroup);

    this.explode = 0;
    this.targetExplode = 0;
    this.xray = 0;
    this.targetXray = 0;
    this.holoVisible = false;
    this.guidesVisible = true;
    this.modelMode = 'fallback'; // 'fallback' | 'glb'

    // Part registry (for explode, xray, raycasting, BOM highlight)
    this.partEntries = new Map(); // partKey -> { key, node, group, restPos, baseScale }
    this.pickableMeshes = [];
    this.shellMaterials = []; // [{ mat, baseOpacity, baseTransparent, baseDepthWrite }]
    this.acrylicMaterials = [];
    this.ledEmissiveMaterials = [];
    this.screenMaterial = null;
    this.yawGearAPivot = null;
    this.yawGearBPivot = null;
    this.gearABaseRotY = 0;
    this.gearBBaseRotY = 0;
    this.selectedPartKey = null;
    this.hoveredPartKey = null;
    this.highlightColorSelect = new THREE.Color(0x4ce8ff);
    this.highlightColorHover = new THREE.Color(0xffcf78);
    this._matOriginals = new WeakMap();
    this._partMaterials = new Map(); // partKey -> Set<Material>
    this._tmpColor = new THREE.Color();

    // Pure unlit OLED display surface (zero specular/env glare from scene lights; front sheen comes only from PART_FrontGlass)
    this.screenTexture.wrapS = THREE.ClampToEdgeWrapping;
    this.screenTexture.wrapT = THREE.ClampToEdgeWrapping;
    this.matScreen = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      map: this.screenTexture,
      toneMapped: false,
      side: THREE.DoubleSide,
    });

    // Ultra-clear AR-coated optical cover glass (zero grey haze, pure black OLED face!)
    this.matClearGlass = new THREE.MeshPhysicalMaterial({
      color: 0x000000,
      roughness: 0.05,
      metalness: 0.0,
      clearcoat: 0.34,
      clearcoatRoughness: 0.08,
      reflectivity: 0.18,
      specularIntensity: 0.16,
      envMapIntensity: 0.10,
      transparent: true,
      opacity: 0.045,
      depthWrite: false,
    });

    // Shared invisible top hit zone for easy petting
    this.petHitMesh = new THREE.Mesh(
      new THREE.BoxGeometry(CUBE_DIM.cubeSize * 0.96, 1.35, CUBE_DIM.cubeSize * 0.96),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    this.petHitMesh.position.y = CUBE_DIM.cubeSize * 0.5 + 0.18;
    this.petHitMesh.userData.hitPart = 'top';
    this.cubeGroup.add(this.petHitMesh);

    // Persistent desk bounce glow shader + dynamic point lights + holo overlay
    this._buildHaloBounceAndLights();
    this._buildHoloOverlay();

    // Build immediate procedural fallback so viewport is rich from frame 0
    this._buildFallbackAssembly();
  }

  _clearAssemblyParts() {
    for (const entry of this.partEntries.values()) {
      if (entry.node && entry.node.parent) {
        entry.node.parent.remove(entry.node);
      }
    }
    this.partEntries.clear();
    this.pickableMeshes = [];
    this.shellMaterials = [];
    this.acrylicMaterials = [];
    this.ledEmissiveMaterials = [];
    this._partMaterials.clear();
    this.yawGearAPivot = null;
    this.yawGearBPivot = null;
    this.selectedPartKey = null;
    this.hoveredPartKey = null;
    this.screenMaterial = null;
  }

  _registerPart(partKey, node, groupName) {
    const targetGroup = this._getMotionGroup(groupName);
    targetGroup.attach(node);
    const entry = {
      key: partKey,
      node,
      group: groupName,
      restPos: node.position.clone(),
    };
    this.partEntries.set(partKey, entry);

    const matSet = new Set();
    node.traverse((child) => {
      if (!child.isMesh) return;
      child.userData.partKey = partKey;
      child.userData.hitPart =
        partKey === 'PART_ScreenIPS' || partKey === 'PART_FrontGlass'
          ? 'screen'
          : partKey === 'PART_CubeShell'
            ? 'body'
            : partKey === 'PART_TopCopperPad'
              ? 'top'
              : 'part';
      child.castShadow = partKey !== 'PART_FrontGlass' && partKey !== 'PART_ScreenIPS' && partKey !== 'PART_AcrylicRing';
      child.receiveShadow = partKey !== 'PART_ScreenIPS';
      this.pickableMeshes.push(child);

      // Clone material instances so highlight / X-Ray stays isolated per PART_*
      const mats = Array.isArray(child.material) ? child.material : [child.material];
      const cloned = mats.map((m) => {
        if (!m) return m;
        // Skip already owned special materials
        if (m === this.matScreen || m === this.matClearGlass) return m;
        const c = m.clone();
        // Prevent bright studio env reflections from blowing metallic internal frames into Bloom whiteout
        if ('envMapIntensity' in c) {
          const mn = (c.name || '').toLowerCase();
          if (partKey === 'PART_ScreenBackFrame' || mn.includes('lcdmetal') || mn.includes('shield')) {
            c.envMapIntensity = 0.24;
            if ('roughness' in c && c.roughness < 0.44) c.roughness = 0.44;
            if (c.color) c.color.multiplyScalar(0.62);
          } else if (partKey === 'PART_AluPlate' || mn.includes('aluminum')) {
            c.envMapIntensity = 0.48;
          } else if (partKey === 'PART_CubeShell' || partKey === 'PART_BaseShell' || partKey === 'PART_Neck') {
            c.envMapIntensity = 0.24;
            if ('roughness' in c && c.roughness < 0.65) c.roughness = 0.65;
          } else {
            c.envMapIntensity = 0.36;
          }
        }
        if (!this._matOriginals.has(c)) {
          this._matOriginals.set(c, {
            emissive: c.emissive ? c.emissive.clone() : null,
            emissiveIntensity: c.emissiveIntensity ?? 1,
            opacity: c.opacity ?? 1,
            transparent: Boolean(c.transparent),
            depthWrite: c.depthWrite ?? true,
          });
        }
        return c;
      });
      child.material = Array.isArray(child.material) ? cloned : cloned[0];
      cloned.forEach((m) => { if (m) matSet.add(m); });
    });

    this._partMaterials.set(partKey, matSet);

    // Track shells for smooth X-Ray transparency (keep brass inserts & bezels crisp!)
    if (partKey === 'PART_CubeShell' || partKey === 'PART_BaseShell') {
      matSet.forEach((m) => {
        const nm = (m.name || '').toLowerCase();
        if (nm.includes('brass') || nm.includes('copper') || nm.includes('steel') || nm.includes('bezel')) {
          return;
        }
        this.shellMaterials.push({
          mat: m,
          baseOpacity: m.opacity ?? 1,
          baseTransparent: Boolean(m.transparent),
          baseDepthWrite: m.depthWrite ?? true,
        });
      });
    }
    return entry;
  }

  _getMotionGroup(groupName) {
    if (groupName === 'yaw') return this.yawGroup;
    if (groupName === 'pitch') return this.pitchGroup;
    if (groupName === 'cube') return this.cubeGroup;
    return this.baseGroup;
  }

  _wrapCenteredSpinPivot(node, groupName) {
    const parentGroup = this._getMotionGroup(groupName);
    node.updateWorldMatrix(true, true);
    const box = new THREE.Box3().setFromObject(node);
    const center = new THREE.Vector3();
    box.getCenter(center);

    // Create pivot at gear's world center in parentGroup space
    const localCenter = parentGroup.worldToLocal(center.clone());
    const pivot = new THREE.Group();
    pivot.position.set(localCenter.x, localCenter.y, localCenter.z);
    pivot.name = `${node.name}_SpinPivot`;
    parentGroup.add(pivot);
    parentGroup.updateWorldMatrix(true, true);
    pivot.attach(node);
    return pivot;
  }

  _configureScreenUVOrientation(screenObj) {
    // Check whether vertex Y correlates with UV V (+V up => flipY=true for CanvasTexture)
    let yTopSum = 0, vTopSum = 0, topN = 0;
    let yBotSum = 0, vBotSum = 0, botN = 0;
    const tmp = new THREE.Vector3();
    const box = new THREE.Box3().setFromObject(screenObj);
    const midY = (box.min.y + box.max.y) * 0.5;
    let uLeftSum = 0, xLeftSum = 0, leftN = 0;
    let uRightSum = 0, xRightSum = 0, rightN = 0;
    const midX = (box.min.x + box.max.x) * 0.5;

    screenObj.traverse((c) => {
      if (!c.isMesh || !c.geometry?.attributes?.uv || !c.geometry?.attributes?.position) return;
      const pos = c.geometry.attributes.position;
      const uv = c.geometry.attributes.uv;
      for (let i = 0; i < pos.count; i++) {
        tmp.fromBufferAttribute(pos, i).applyMatrix4(c.matrixWorld);
        const u = uv.getX(i);
        const v = uv.getY(i);
        if (tmp.y >= midY) { yTopSum += tmp.y; vTopSum += v; topN++; }
        else { yBotSum += tmp.y; vBotSum += v; botN++; }
        if (tmp.x <= midX) { xLeftSum += tmp.x; uLeftSum += u; leftN++; }
        else { xRightSum += tmp.x; uRightSum += u; rightN++; }
      }
    });

    if (topN && botN) {
      const avgVTop = vTopSum / topN;
      const avgVBot = vBotSum / botN;
      this.screenTexture.flipY = avgVTop >= avgVBot;
    }
    if (leftN && rightN) {
      const avgULeft = uLeftSum / leftN;
      const avgURight = uRightSum / rightN;
      if (avgURight < avgULeft) {
        this.screenTexture.repeat.x = -1;
        this.screenTexture.offset.x = 1;
      } else {
        this.screenTexture.repeat.x = 1;
        this.screenTexture.offset.x = 0;
      }
    }
    this.screenTexture.needsUpdate = true;
  }

  async loadGLB(url = './assets/telepathy_cube.glb') {
    const loader = new GLTFLoader();
    try {
      const gltf = await new Promise((resolve, reject) => {
        loader.load(url, resolve, undefined, reject);
      });
      const sceneRoot = gltf.scene;
      sceneRoot.updateWorldMatrix(true, true);

      // Detect unit scale: expected height ~11.4 cm (if ~0.114 m, scale by 100)
      const rawBox = new THREE.Box3().setFromObject(sceneRoot);
      const rawSize = new THREE.Vector3();
      rawBox.getSize(rawSize);
      const scaleFactor = rawSize.y > 0 && rawSize.y < 1.2 ? 100 : 1.0;
      if (scaleFactor !== 1.0) {
        sceneRoot.scale.multiplyScalar(scaleFactor);
        sceneRoot.updateWorldMatrix(true, true);
      }

      // Snap bottom to y=0 in case of tiny exporter offset
      const scaledBox = new THREE.Box3().setFromObject(sceneRoot);
      if (Math.abs(scaledBox.min.y) > 0.005 && Math.abs(scaledBox.min.y) < 5.0) {
        sceneRoot.position.y -= scaledBox.min.y;
        sceneRoot.updateWorldMatrix(true, true);
      }

      // Collect all nodes matching PART_* (deepest first so nested PART_* peel off cleanly)
      const found = [];
      sceneRoot.traverse((obj) => {
        const key = canonicalPartName(obj.name);
        if (key) {
          let depth = 0;
          let p = obj.parent;
          while (p) { depth++; p = p.parent; }
          found.push({ key, obj, depth });
        }
      });

      if (found.length === 0) {
        throw new Error('GLB contains no PART_* nodes');
      }

      // Sort deepest first, deduplicate if parent/child share identical canonical key (prefer outer node when child is mesh of same part)
      const chosen = new Map();
      found.sort((a, b) => a.depth - b.depth);
      for (const item of found) {
        if (!chosen.has(item.key)) {
          chosen.set(item.key, item.obj);
        }
      }

      // Reset motion pivots before attaching so world transforms match rest state
      const prevYaw = this.yawGroup.rotation.y;
      const prevPitch = this.pitchGroup.rotation.x;
      const prevShakeY = this.shakeGroup.position.y;
      const prevShakeRotX = this.shakeGroup.rotation.x;
      this.yawGroup.rotation.set(0, 0, 0);
      this.pitchGroup.rotation.set(0, 0, 0);
      this.shakeGroup.position.set(0, 0, 0);
      this.shakeGroup.rotation.set(0, 0, 0);
      this.root.updateWorldMatrix(true, true);

      // Clear fallback and mount GLB parts
      this._clearAssemblyParts();

      // Order by descending depth so nested PART_* detach from parent PART_* before parent moves
      const attachList = Array.from(chosen.entries()).map(([key, obj]) => {
        let depth = 0;
        let p = obj.parent;
        while (p) { depth++; p = p.parent; }
        return { key, obj, depth };
      }).sort((a, b) => b.depth - a.depth);

      // Temporary stage to keep world matrices intact during reparent
      const tempStage = new THREE.Group();
      tempStage.add(sceneRoot);
      tempStage.updateWorldMatrix(true, true);

      for (const { key, obj } of attachList) {
        const groupName = PART_GROUPS[key] || 'base';
        if (key === 'PART_YawGearA' || key === 'PART_YawGearB') {
          const pivot = this._wrapCenteredSpinPivot(obj, groupName);
          this._registerPart(key, pivot, groupName);
          if (key === 'PART_YawGearA') {
            this.yawGearAPivot = pivot;
            this.gearABaseRotY = pivot.rotation.y;
          } else {
            this.yawGearBPivot = pivot;
            this.gearBBaseRotY = pivot.rotation.y;
          }
        } else {
          this._registerPart(key, obj, groupName);
        }
      }

      // Special optical/emissive treatments on key GLB parts
      const scrEntry = this.partEntries.get('PART_ScreenIPS');
      if (scrEntry) {
        scrEntry.node.updateWorldMatrix(true, true);
        // Find the actual front emissive display quad vs metallic backplate if PART_ScreenIPS has multiple meshes
        const screenMeshes = [];
        scrEntry.node.traverse((c) => {
          if (c.isMesh) screenMeshes.push(c);
        });
        let frontMesh = screenMeshes[0];
        if (screenMeshes.length > 1) {
          // Pick mesh whose frontmost world Z is largest (closest to +Z viewer) or has "panel/display/screen/face/ips" name
          let bestScore = -Infinity;
          for (const m of screenMeshes) {
            const b = new THREE.Box3().setFromObject(m);
            const nm = (m.name || '').toLowerCase();
            const isMetalFrame = nm.includes('frame') || nm.includes('back') || nm.includes('tape') || nm.includes('shield');
            const score = b.max.z - (isMetalFrame ? 10 : 0);
            if (score > bestScore) { bestScore = score; frontMesh = m; }
          }
        }
        if (frontMesh) {
          this._configureScreenUVOrientation(frontMesh);
          frontMesh.material = this.matScreen;
          frontMesh.renderOrder = 1;
          frontMesh.castShadow = false;
          frontMesh.receiveShadow = false;
          this.screenMaterial = this.matScreen;
          this._partMaterials.get('PART_ScreenIPS')?.add(this.matScreen);
        }
      }

      const glassEntry = this.partEntries.get('PART_FrontGlass');
      if (glassEntry) {
        glassEntry.node.traverse((c) => {
          if (!c.isMesh) return;
          const nm = (c.name || '').toLowerCase();
          if (nm.includes('bezel') || nm.includes('frame') || nm.includes('border') || nm.includes('silk')) {
            // Keep opaque black bezel border crisp
            c.material = new THREE.MeshPhysicalMaterial({
              color: 0x050608,
              roughness: 0.08,
              metalness: 0.06,
              clearcoat: 1.0,
              clearcoatRoughness: 0.04,
            });
          } else {
            c.material = this.matClearGlass;
            c.renderOrder = 3;
          }
          c.castShadow = false;
          c.receiveShadow = false;
        });
      }

      const acrylicEntry = this.partEntries.get('PART_AcrylicRing');
      if (acrylicEntry) {
        acrylicEntry.node.traverse((c) => {
          if (!c.isMesh) return;
          const m = new THREE.MeshPhysicalMaterial({
            color: 0x3b2c1d,
            emissive: 0xffa838,
            emissiveIntensity: 0.72,
            roughness: 0.46,
            metalness: 0.0,
            envMapIntensity: 0.08,
            transparent: true,
            opacity: 0.94,
          });
          c.material = m;
          this.acrylicMaterials.push(m);
          this._matOriginals.set(m, {
            emissive: m.emissive.clone(),
            emissiveIntensity: m.emissiveIntensity,
            opacity: m.opacity,
            transparent: true,
            depthWrite: true,
          });
          this._partMaterials.get('PART_AcrylicRing')?.add(m);
        });
      }

      const ringPcbEntry = this.partEntries.get('PART_RingPCB');
      if (ringPcbEntry) {
        let ledCount = 0;
        ringPcbEntry.node.traverse((c) => {
          if (!c.isMesh) return;
          const nm = (c.name || '').toLowerCase();
          const mName = (c.material?.name || '').toLowerCase();
          const isBody = mName.includes('body') || nm.includes('body') || mName.includes('pcb') || mName.includes('cap');
          const isLed = !isBody && (mName.includes('emitter') || mName.includes('emit') || nm.includes('emitter') || (nm.includes('led') && c.material?.emissive));
          if (isLed && c.material && c.material.emissive) {
            c.material.emissiveIntensity = 1.05;
            this.ledEmissiveMaterials.push(c.material);
            ledCount++;
          }
        });
        if (ledCount === 0) {
          ringPcbEntry.node.traverse((c) => {
            if (c.isMesh && c.material && c.material.emissive) {
              const e = c.material.emissive;
              if (e.r + e.g + e.b > 0.2) this.ledEmissiveMaterials.push(c.material);
            }
          });
        }
      }

      // Position invisible top pet zone accurately from PART_CubeShell bbox
      const shellEntry = this.partEntries.get('PART_CubeShell');
      if (shellEntry) {
        shellEntry.node.updateWorldMatrix(true, true);
        const sb = new THREE.Box3().setFromObject(shellEntry.node);
        const sz = new THREE.Vector3();
        sb.getSize(sz);
        const localMaxY = this.cubeGroup.worldToLocal(new THREE.Vector3(0, sb.max.y, 0)).y;
        this.petHitMesh.position.y = localMaxY + 0.15;
        this.petHitMesh.scale.set(
          Math.max(0.8, sz.x / (CUBE_DIM.cubeSize * 0.96)),
          1,
          Math.max(0.8, sz.z / (CUBE_DIM.cubeSize * 0.96))
        );
      }

      // Ensure double-sided safety isn't needed but avoid missing inner cutaway faces if thin
      this.cubeGroup.updateWorldMatrix(true, true);

      // Restore runtime transforms
      this.yawGroup.rotation.y = prevYaw;
      this.pitchGroup.rotation.x = prevPitch;
      this.shakeGroup.position.y = prevShakeY;
      this.shakeGroup.rotation.x = prevShakeRotX;

      this.modelMode = 'glb';
      return {
        mode: 'glb',
        partCount: this.partEntries.size,
        parts: Array.from(this.partEntries.keys()),
        scaleFactor,
        rawSize: [rawSize.x, rawSize.y, rawSize.z],
      };
    } catch (err) {
      console.warn('[CubeTwin] GLB load failed, using procedural fallback:', err);
      this.modelMode = 'fallback';
      return {
        mode: 'fallback',
        error: String(err?.message || err),
        partCount: this.partEntries.size,
        parts: Array.from(this.partEntries.keys()),
      };
    }
  }

  _buildFallbackAssembly() {
    this._clearAssemblyParts();

    const charcoalTex = createCharcoalTextures();
    const brushedTex = createBrushedMetalTexture();
    const cableTex = createBraidedCableTexture();
    const pcbTex = createPcbTexture();

    const matCharcoal = new THREE.MeshStandardMaterial({
      color: 0x262930, roughness: 0.72, metalness: 0.08,
      roughnessMap: charcoalTex.roughMap, bumpMap: charcoalTex.bumpMap, bumpScale: 0.035,
      transparent: true, opacity: 1.0,
    });
    const matBaseCharcoal = matCharcoal.clone();
    const matNeck = new THREE.MeshStandardMaterial({ color: 0x2d3139, roughness: 0.62, metalness: 0.18 });
    const matAlu = new THREE.MeshStandardMaterial({ color: 0xc2c8d0, roughness: 0.30, metalness: 0.88, map: brushedTex });
    const matCopper = new THREE.MeshStandardMaterial({ color: 0xd08846, roughness: 0.28, metalness: 0.90 });
    const matBrass = new THREE.MeshStandardMaterial({ color: 0xd9b35a, roughness: 0.30, metalness: 0.92 });
    const matPcb = new THREE.MeshStandardMaterial({ map: pcbTex, roughness: 0.42, metalness: 0.25 });
    const matServo = new THREE.MeshStandardMaterial({ color: 0x1a1c22, roughness: 0.55, metalness: 0.28 });
    const matSteel = new THREE.MeshStandardMaterial({ color: 0x9ea7b2, roughness: 0.26, metalness: 0.92 });
    const matCable = new THREE.MeshStandardMaterial({ map: cableTex, color: 0xffffff, roughness: 0.86, metalness: 0.06 });
    const matFpc = new THREE.MeshStandardMaterial({ color: 0xd4761c, roughness: 0.38, metalness: 0.32, side: THREE.DoubleSide });
    const matAcrylic = new THREE.MeshPhysicalMaterial({
      color: 0xffffff, emissive: 0xffb85c, emissiveIntensity: 0.95,
      roughness: 0.26, metalness: 0.0, transparent: true, opacity: 0.92,
    });

    // 1. Aluminum foot plate
    const alu = new THREE.Mesh(
      new THREE.CylinderGeometry(CUBE_DIM.aluRadius, CUBE_DIM.aluRadius + 0.06, CUBE_DIM.aluHeight, 64),
      matAlu
    );
    alu.position.y = 0.15;
    this._registerPart('PART_AluPlate', alu, 'base');

    // 2. Acrylic Halo diffuser ring
    const acrylic = new THREE.Mesh(
      new THREE.CylinderGeometry(CUBE_DIM.haloRadius, CUBE_DIM.haloRadius + 0.02, CUBE_DIM.haloTopY - CUBE_DIM.haloBottomY, 64),
      matAcrylic
    );
    acrylic.position.y = 0.51;
    this._registerPart('PART_AcrylicRing', acrylic, 'base');
    this._partMaterials.get('PART_AcrylicRing').forEach((m) => this.acrylicMaterials.push(m));

    // 3. Green ring sub-PCB + 16 downward LEDs
    const ringGrp = new THREE.Group();
    ringGrp.position.y = 0.72;
    const ringBoard = new THREE.Mesh(
      new THREE.RingGeometry(1.75, 3.68, 48),
      new THREE.MeshStandardMaterial({ color: 0x0e5437, roughness: 0.45, metalness: 0.25, side: THREE.DoubleSide })
    );
    ringBoard.rotation.x = -Math.PI / 2;
    ringGrp.add(ringBoard);
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const lm = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffb85c, emissiveIntensity: 2.0, roughness: 0.2 });
      const led = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.14, 0.42), lm);
      led.position.set(Math.sin(a) * CUBE_DIM.ledRingRadius, -0.08, Math.cos(a) * CUBE_DIM.ledRingRadius);
      led.rotation.y = a;
      ringGrp.add(led);
      this.ledEmissiveMaterials.push(lm);
    }
    this._registerPart('PART_RingPCB', ringGrp, 'base');

    // 4. Base shell
    const baseShell = new THREE.Mesh(
      new THREE.CylinderGeometry(CUBE_DIM.baseRadius, CUBE_DIM.baseRadius + 0.04, 1.40, 64),
      matBaseCharcoal
    );
    baseShell.position.y = 1.42;
    this._registerPart('PART_BaseShell', baseShell, 'base');

    // 5. Yaw Servo + Gears
    const yawServo = new THREE.Group();
    yawServo.position.set(0, 1.24, 0.05);
    yawServo.add(new THREE.Mesh(new THREE.BoxGeometry(2.15, 1.05, 1.22), matServo));
    this._registerPart('PART_YawServo', yawServo, 'base');

    const gearA = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 0.24, 16), matSteel);
    gearA.position.set(0, 1.86, 0.05);
    this.yawGearAPivot = this._registerPart('PART_YawGearA', gearA, 'base').node;
    this.gearABaseRotY = 0;

    const gearB = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.24, 12), matBrass);
    gearB.position.set(0.88, 1.86, 0.05);
    this.yawGearBPivot = this._registerPart('PART_YawGearB', gearB, 'base').node;
    this.gearBBaseRotY = 0;

    // 6. Stationary rear braided USB-C plug & cable
    const usbGrp = new THREE.Group();
    const plug = new THREE.Mesh(new RoundedBoxGeometry(0.96, 0.52, 1.45, 3, 0.14), matCable);
    plug.position.set(0, 0.80, -4.28);
    usbGrp.add(plug);
    const cableCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.78, -4.85),
      new THREE.Vector3(0, 0.38, -5.85),
      new THREE.Vector3(-0.08, 0.22, -7.20),
      new THREE.Vector3(-0.55, 0.22, -13.0),
      new THREE.Vector3(-1.35, 0.22, -21.0),
    ]);
    usbGrp.add(new THREE.Mesh(new THREE.TubeGeometry(cableCurve, 32, 0.21, 12, false), matCable));
    this._registerPart('PART_UsbCable', usbGrp, 'base');

    // 7. 4-core axial silicone harness
    const harnessCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.85, 0),
      new THREE.Vector3(0, 2.2, -0.15),
      new THREE.Vector3(0, 4.1, -0.35),
      new THREE.Vector3(0, 5.2, -0.65),
    ]);
    const harness = new THREE.Mesh(new THREE.TubeGeometry(harnessCurve, 24, 0.19, 10, false), matServo);
    this._registerPart('PART_Harness', harness, 'base');

    // 8. Neck U-bracket
    const neckGrp = new THREE.Group();
    const turntable = new THREE.Mesh(new THREE.CylinderGeometry(1.88, 1.94, 0.38, 48), matNeck);
    turntable.position.y = 2.22;
    neckGrp.add(turntable);
    const uBracket = new THREE.Mesh(new RoundedBoxGeometry(2.70, 1.05, 1.80, 3, 0.22), matNeck);
    uBracket.position.y = 2.55;
    neckGrp.add(uBracket);
    this._registerPart('PART_Neck', neckGrp, 'yaw');

    // 9. Pitch servo
    const pitchServo = new THREE.Group();
    pitchServo.position.set(0, CUBE_DIM.neckPivotY + 1.25, -0.1);
    pitchServo.add(new THREE.Mesh(new THREE.BoxGeometry(2.05, 1.15, 1.22), matServo));
    const horn = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.18, 16), matSteel);
    horn.rotation.z = Math.PI / 2;
    horn.position.set(1.12, 0, 0);
    pitchServo.add(horn);
    this._registerPart('PART_PitchServo', pitchServo, 'pitch');

    const headY = CUBE_DIM.neckPivotY + CUBE_DIM.cubeCenterAbovePivot;

    // 10. Cube shell
    const cubeShell = new THREE.Mesh(
      new RoundedBoxGeometry(CUBE_DIM.cubeSize, CUBE_DIM.cubeSize, CUBE_DIM.cubeSize, 5, CUBE_DIM.cubeCornerRadius),
      matCharcoal
    );
    cubeShell.position.y = headY;
    this._registerPart('PART_CubeShell', cubeShell, 'cube');

    // 11. Top copper pad
    const copperPad = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.08, 4.4), matCopper);
    copperPad.position.set(0, headY + 3.85, 0);
    this._registerPart('PART_TopCopperPad', copperPad, 'cube');

    // 12. Front flush glass
    const bezelGlass = new THREE.Mesh(
      new RoundedBoxGeometry(CUBE_DIM.glassSize, CUBE_DIM.glassSize, 0.20, 4, 0.72),
      this.matClearGlass
    );
    bezelGlass.position.set(0, headY, CUBE_DIM.cubeSize / 2 - 0.02);
    bezelGlass.renderOrder = 3;
    this._registerPart('PART_FrontGlass', bezelGlass, 'cube');

    // 13. Rounded IPS luminous screen + metal backplate
    const scrGrp = new THREE.Group();
    scrGrp.position.set(0, headY, 0);
    const shape = new THREE.Shape();
    const hs = CUBE_DIM.screenSize / 2, sr = 0.42;
    shape.moveTo(-hs + sr, -hs);
    shape.lineTo(hs - sr, -hs);
    shape.quadraticCurveTo(hs, -hs, hs, -hs + sr);
    shape.lineTo(hs, hs - sr);
    shape.quadraticCurveTo(hs, hs, hs - sr, hs);
    shape.lineTo(-hs + sr, hs);
    shape.quadraticCurveTo(-hs, hs, -hs, hs - sr);
    shape.lineTo(-hs, -hs + sr);
    shape.quadraticCurveTo(-hs, -hs, -hs + sr, -hs);
    const scrGeo = new THREE.ShapeGeometry(shape, 12);
    const pos = scrGeo.attributes.position;
    const uvs = new Float32Array(pos.count * 2);
    for (let i = 0; i < pos.count; i++) {
      uvs[i * 2] = (pos.getX(i) + hs) / CUBE_DIM.screenSize;
      uvs[i * 2 + 1] = (pos.getY(i) + hs) / CUBE_DIM.screenSize;
    }
    scrGeo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    const screenMesh = new THREE.Mesh(scrGeo, this.matScreen);
    screenMesh.position.z = CUBE_DIM.cubeSize / 2 + 0.095;
    screenMesh.renderOrder = 1;
    scrGrp.add(screenMesh);
    const ipsFrame = new THREE.Mesh(new THREE.BoxGeometry(6.55, 6.55, 0.34), matSteel);
    ipsFrame.position.z = CUBE_DIM.cubeSize / 2 - 0.42;
    scrGrp.add(ipsFrame);
    this._registerPart('PART_ScreenIPS', scrGrp, 'cube');
    this.screenMaterial = this.matScreen;

    // 14. Orange FPC ribbon
    const fpcCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.1, 3.2),
      new THREE.Vector3(0.15, 0.25, 2.2),
      new THREE.Vector3(-0.15, 0.15, 1.15),
      new THREE.Vector3(0, 0.0, 0.25),
    ]);
    const fpc = new THREE.Mesh(new THREE.TubeGeometry(fpcCurve, 20, 0.14, 6, false), matFpc);
    fpc.scale.set(5.2, 0.22, 1.0);
    fpc.position.y = headY;
    this._registerPart('PART_FPC', fpc, 'cube');

    // 15. Mainboard
    const mb = new THREE.Group();
    mb.position.y = headY;
    mb.add(new THREE.Mesh(new THREE.BoxGeometry(5.6, 5.4, 0.22), matPcb));
    const soc = new THREE.Mesh(
      new THREE.BoxGeometry(1.55, 1.55, 0.18),
      new THREE.MeshStandardMaterial({ color: 0x16181e, roughness: 0.4, metalness: 0.5 })
    );
    soc.position.set(0.1, 0.15, 0.16);
    mb.add(soc);
    const zif = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.38, 0.24), new THREE.MeshStandardMaterial({ color: 0xe6e4dc, roughness: 0.5 }));
    zif.position.set(-1.7, 0, 0.18);
    mb.add(zif);
    const jst = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.45, 0.32), new THREE.MeshStandardMaterial({ color: 0xf0ece2, roughness: 0.5 }));
    jst.position.set(0, -2.0, 0.20);
    mb.add(jst);
    [[-2.3, -2.2], [2.3, -2.2], [-2.3, 2.2], [2.3, 2.2]].forEach(([sx, sy]) => {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 1.4, 16), matBrass);
      post.rotation.x = Math.PI / 2;
      post.position.set(sx, sy, -0.78);
      mb.add(post);
    });
    this._registerPart('PART_Mainboard', mb, 'cube');

    // 16. Rear 20mm cavity speaker
    const spk = new THREE.Group();
    spk.position.set(0, headY - 0.1, -2.65);
    spk.add(new THREE.Mesh(new THREE.BoxGeometry(3.4, 2.6, 0.95), matServo));
    const cone = new THREE.Mesh(new THREE.CylinderGeometry(0.92, 0.48, 0.45, 24), new THREE.MeshStandardMaterial({ color: 0x2c303a, roughness: 0.85 }));
    cone.rotation.x = Math.PI / 2;
    cone.position.z = -0.35;
    spk.add(cone);
    this._registerPart('PART_Speaker', spk, 'cube');

    this.modelMode = 'fallback';
  }

  _buildHaloBounceAndLights() {
    this.haloUniforms = {
      uColors: { value: Array.from({ length: 16 }, () => new THREE.Vector3(1.0, 0.72, 0.36)) },
      uIntensity: { value: 1.0 },
    };
    const haloMat = new THREE.ShaderMaterial({
      uniforms: this.haloUniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: `
        varying vec2 vPos;
        void main() {
          vPos = position.xy;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 uColors[16];
        uniform float uIntensity;
        varying vec2 vPos;
        void main() {
          vec3 col = vec3(0.0);
          float r = 3.58;
          for (int i = 0; i < 16; i++) {
            float a = float(i) / 16.0 * 6.2831853;
            vec2 lp = vec2(sin(a) * r, -cos(a) * r);
            float d2 = dot(vPos - lp, vPos - lp);
            // Smooth per-LED amber bounce lobe (normalized so 16 LEDs never clip to white!)
            float att = exp(-d2 * 0.14) * 0.14 + exp(-d2 * 0.032) * 0.045;
            col += uColors[i] * att;
          }
          float rad = length(vPos);
          float fade = 1.0 - smoothstep(8.2, 16.5, rad);
          // Delicate frosted diffuser contact halo right around aluminum base edge
          float rim = exp(-pow((rad - 4.05) * 0.90, 2.0)) * 0.34;
          col *= (0.42 + rim) * fade * uIntensity;
          // Soft shoulder keeps rich golden-amber hue without blowing into pure white
          col = col / (1.0 + col * 0.85);
          float peak = max(max(col.r, col.g), col.b);
          gl_FragColor = vec4(col, clamp(peak * 1.15, 0.0, 0.72));
        }
      `,
    });
    this.deskHaloPlane = new THREE.Mesh(new THREE.PlaneGeometry(36, 36), haloMat);
    this.deskHaloPlane.rotation.x = -Math.PI / 2;
    this.deskHaloPlane.position.y = 0.035;
    this.deskHaloPlane.renderOrder = 0;
    this.shakeGroup.add(this.deskHaloPlane);

    this.haloPointLight = new THREE.PointLight(0xffa83e, 1.8, 22, 1.85);
    this.haloPointLight.position.set(0, 0.85, 0);
    this.shakeGroup.add(this.haloPointLight);

    this.screenPointLight = new THREE.PointLight(0xffe0b2, 0.75, 16, 2.0);
    this.screenPointLight.position.set(0, 0.25, 6.4);
    this.cubeGroup.add(this.screenPointLight);
  }

  _buildHoloOverlay() {
    this.holoGroup = new THREE.Group();
    this.holoGroup.visible = false;
    this.shakeGroup.add(this.holoGroup);

    const cyanMat = new THREE.LineBasicMaterial({ color: 0x4ce8ff, transparent: true, opacity: 0.72 });
    const amberMat = new THREE.LineBasicMaterial({ color: 0xffb84d, transparent: true, opacity: 0.88 });

    // Yaw ±60° soft-limit arc + ±65° hard stops
    const yawArcPts = [];
    for (let i = -60; i <= 60; i += 4) {
      const a = (i * Math.PI) / 180;
      yawArcPts.push(new THREE.Vector3(Math.sin(a) * 6.8, 0.14, Math.cos(a) * 6.8));
    }
    this.holoGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(yawArcPts), cyanMat));

    [-65, -60, 0, 60, 65].forEach((deg) => {
      const a = (deg * Math.PI) / 180;
      const pts = [
        new THREE.Vector3(Math.sin(a) * 6.1, 0.14, Math.cos(a) * 6.1),
        new THREE.Vector3(Math.sin(a) * 7.5, 0.14, Math.cos(a) * 7.5),
      ];
      this.holoGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), Math.abs(deg) === 65 ? amberMat : cyanMat));
    });

    // Pitch elevation arc driven directly by LIMITS
    const pitchPts = [];
    for (let i = LIMITS.pitchSoftMin; i <= LIMITS.pitchSoftMax; i += 2) {
      const a = (i * Math.PI) / 180;
      pitchPts.push(new THREE.Vector3(6.2, CUBE_DIM.neckPivotY + 4.5 + Math.sin(a) * 5.2, Math.cos(a) * 5.2));
    }
    this.holoGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pitchPts), cyanMat));

    // Rotating calibration ring
    this.holoCalibRing = new THREE.Mesh(
      new THREE.RingGeometry(8.2, 8.34, 96),
      new THREE.MeshBasicMaterial({ color: 0x4ce8ff, transparent: true, opacity: 0.36, side: THREE.DoubleSide })
    );
    this.holoCalibRing.rotation.x = -Math.PI / 2;
    this.holoCalibRing.position.y = 0.08;
    this.holoGroup.add(this.holoCalibRing);

    // 16-LED Current Telemetry Bars circling base (restrained brightness, crisp engineering look)
    this.ledBars = [];
    const barGeo = new THREE.BoxGeometry(0.20, 1.0, 0.20);
    barGeo.translate(0, 0.5, 0);
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const m = new THREE.MeshBasicMaterial({ color: 0xd9923e, transparent: true, opacity: 0.66, toneMapped: true });
      const bar = new THREE.Mesh(barGeo, m);
      bar.position.set(Math.sin(a) * 5.45, 0.08, Math.cos(a) * 5.45);
      bar.rotation.y = a;
      this.holoGroup.add(bar);
      this.ledBars.push(bar);
    }

    // Data bus flow particles (4-core axial harness -> mainboard + Halo ring)
    this.flowCount = 36;
    const flowPos = new Float32Array(this.flowCount * 3);
    this.flowMesh = new THREE.Points(
      new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(flowPos, 3)),
      new THREE.PointsMaterial({
        color: 0x4ce8ff,
        size: 0.34,
        transparent: true,
        opacity: 0.92,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    this.holoGroup.add(this.flowMesh);

    // Explosion dashed guide lines
    const guidePts = [
      new THREE.Vector3(0, 0.0, 0), new THREE.Vector3(0, 16.5, 0),
      new THREE.Vector3(0, 7.15, 0), new THREE.Vector3(0, 7.15, 13.0),
      new THREE.Vector3(0, 7.15, 0), new THREE.Vector3(0, 7.15, -11.5),
      new THREE.Vector3(0, 0.8, 0), new THREE.Vector3(0, 0.8, -11.5),
    ];
    this.explodeGuides = new THREE.LineSegments(
      new THREE.BufferGeometry().setFromPoints(guidePts),
      new THREE.LineDashedMaterial({ color: 0x4ce8ff, dashSize: 0.45, gapSize: 0.35, transparent: true, opacity: 0.56 })
    );
    this.explodeGuides.computeLineDistances();
    this.explodeGuides.visible = false;
    this.shakeGroup.add(this.explodeGuides);
  }

  getHitObjects() {
    return [this.petHitMesh, ...this.pickableMeshes];
  }

  getBomPartObjects() {
    return this.pickableMeshes;
  }

  setSelectedPart(partKey) {
    if (this.selectedPartKey === partKey) return;
    this.selectedPartKey = partKey;
    this._refreshHighlights();
  }

  setHoveredPart(partKey) {
    if (this.hoveredPartKey === partKey) return;
    this.hoveredPartKey = partKey;
    this._refreshHighlights();
  }

  _refreshHighlights() {
    for (const [key, matSet] of this._partMaterials.entries()) {
      const isSelected = key === this.selectedPartKey;
      const isHovered = key === this.hoveredPartKey && !isSelected;
      matSet.forEach((m) => {
        if (!m || m === this.matScreen || m === this.matClearGlass) return;
        const orig = this._matOriginals.get(m);
        if (!orig || !m.emissive) return;
        if (isSelected) {
          m.emissive.copy(orig.emissive).lerp(this.highlightColorSelect, 0.72);
          m.emissiveIntensity = Math.max(orig.emissiveIntensity, 0.55);
        } else if (isHovered) {
          m.emissive.copy(orig.emissive).lerp(this.highlightColorHover, 0.38);
          m.emissiveIntensity = Math.max(orig.emissiveIntensity, 0.25);
        } else if (!this.acrylicMaterials.includes(m) && !this.ledEmissiveMaterials.includes(m)) {
          m.emissive.copy(orig.emissive);
          m.emissiveIntensity = orig.emissiveIntensity;
        }
      });
    }
  }

  getPartInfo(partKey) {
    return resolveBomEntry(partKey);
  }

  update(sim, dt, t) {
    // Smoothly damp explode & xray
    const k = Math.min(1, dt * 6.5);
    this.explode += (this.targetExplode - this.explode) * k;
    this.xray += (this.targetXray - this.xray) * k;

    const ex = this.explode;
    const shellAlpha = Math.max(0.13, 1.0 - Math.max(this.xray, ex * 0.70));
    for (const s of this.shellMaterials) {
      s.mat.opacity = s.baseOpacity * shellAlpha;
      s.mat.transparent = shellAlpha < 0.99 || s.baseTransparent;
      s.mat.depthWrite = shellAlpha > 0.74;
    }

    // Apply smooth exploded offsets relative to cached restPos
    for (const [key, entry] of this.partEntries.entries()) {
      const off = EXPLODE_OFFSETS[key];
      if (!off) continue;
      entry.node.position.set(
        entry.restPos.x + off.x * ex,
        entry.restPos.y + off.y * ex,
        entry.restPos.z + off.z * ex
      );
    }
    // Update explosion dashed guide lines height to follow current explode factor
    this.explodeGuides.visible = this.guidesVisible && ex > 0.04;
    if (this.explodeGuides.visible) {
      const pAttr = this.explodeGuides.geometry.attributes.position;
      const headCenterY = 7.15 + 3.45 * ex;
      pAttr.setXYZ(0, 0, 0.0, 0);          pAttr.setXYZ(1, 0, 11.2 + 6.4 * ex, 0);
      pAttr.setXYZ(2, 0, headCenterY, 0);  pAttr.setXYZ(3, 0, headCenterY, 4.5 + 9.0 * ex);
      pAttr.setXYZ(4, 0, headCenterY, 0);  pAttr.setXYZ(5, 0, headCenterY, -4.5 - 5.0 * ex);
      pAttr.setXYZ(6, 0, 0.8, 0);          pAttr.setXYZ(7, 0, 0.8, -4.5 - 4.6 * ex);
      pAttr.needsUpdate = true;
      this.explodeGuides.computeLineDistances();
    }

    // Physical shake & upside-down kinematics
    const shakeX = sim.state === 'PhysReact' && sim.physReact === 'ShakeDizzy' ? Math.sin(t * 42) * 0.32 : 0;
    this.shakeGroup.position.x = shakeX;
    if (sim.upsideDown) {
      this.shakeGroup.rotation.x = THREE.MathUtils.lerp(this.shakeGroup.rotation.x, Math.PI, Math.min(1, dt * 8));
      this.shakeGroup.position.y = THREE.MathUtils.lerp(this.shakeGroup.position.y, 11.4, Math.min(1, dt * 8));
    } else {
      this.shakeGroup.rotation.x = THREE.MathUtils.lerp(this.shakeGroup.rotation.x, 0, Math.min(1, dt * 8));
      this.shakeGroup.position.y = THREE.MathUtils.lerp(this.shakeGroup.position.y, 0, Math.min(1, dt * 8));
    }

    const yawRad = THREE.MathUtils.degToRad(sim.yawDeg);
    const pitchRad = THREE.MathUtils.degToRad(sim.pitchDeg);
    this.yawGroup.rotation.y = yawRad;
    this.pitchGroup.rotation.x = -pitchRad;

    // Spin meshing metal gears around their own centers
    if (this.yawGearAPivot) this.yawGearAPivot.rotation.y = this.gearABaseRotY + yawRad * 2.0;
    if (this.yawGearBPivot) this.yawGearBPivot.rotation.y = this.gearBBaseRotY - yawRad * 3.1;

    // Sync Halo diffuser ring + 16 SMD LEDs + GLSL desk bounce + dynamic point lights
    // CRITICAL: convert sRGB 0..255 telemetry properly into linear RGB (prevents pale washed-out white-blue amber!)
    const avg = sim.halo.avgRgb;
    const avgColor = this._tmpColor.setRGB(avg.r / 255, avg.g / 255, avg.b / 255, THREE.SRGBColorSpace);
    const maRatioTotal = sim.halo.estMa / 450;

    for (const am of this.acrylicMaterials) {
      if (this.selectedPartKey === 'PART_AcrylicRing') continue;
      am.emissive.copy(avgColor);
      am.color.copy(avgColor).multiplyScalar(0.28);
      am.emissiveIntensity = 0.52 + maRatioTotal * 0.58;
    }

    this.haloPointLight.color.copy(avgColor);
    this.haloPointLight.intensity = 1.6 + maRatioTotal * 2.8;
    this.haloUniforms.uIntensity.value = 0.58 + maRatioTotal * 0.68;

    const ledCol = new THREE.Color();
    for (let i = 0; i < 16; i++) {
      const p = sim.halo.pixels[i];
      ledCol.setRGB(p.r / 255, p.g / 255, p.b / 255, THREE.SRGBColorSpace);
      this.haloUniforms.uColors.value[i].set(ledCol.r, ledCol.g, ledCol.b);
      const maRatio = (p.r + p.g + p.b) / 765;
      this.ledBars[i].scale.y = 0.22 + maRatio * 2.8;
      this.ledBars[i].material.color.setRGB(ledCol.r * 0.85, ledCol.g * 0.85, ledCol.b * 0.85);
    }

    if (this.ledEmissiveMaterials.length === 1) {
      this.ledEmissiveMaterials[0].emissive.copy(avgColor);
    } else if (this.ledEmissiveMaterials.length > 1) {
      for (let i = 0; i < this.ledEmissiveMaterials.length; i++) {
        const p = sim.halo.pixels[i % 16];
        this.ledEmissiveMaterials[i].emissive.setRGB(p.r / 255, p.g / 255, p.b / 255, THREE.SRGBColorSpace);
      }
    }

    // Screen HDR emissive boost & gentle front cast light (crisp cream eyes, pure black OLED)
    if (this.screenMaterial) {
      const gain = sim.state === 'Dream' ? 1.00 : 1.04 + sim.petBurst * 0.14;
      this.screenMaterial.color.setScalar(gain);
    }
    if (sim.state === 'Dream') {
      this.screenPointLight.color.copy(avgColor);
      this.screenPointLight.intensity = 0.90;
    } else {
      this.screenPointLight.color.setHex(0xffe0b2);
      this.screenPointLight.intensity = 0.55 + sim.petBurst * 0.45;
    }

    // Holographic overlay animation
    this.holoGroup.visible = this.holoVisible || ex > 0.12;
    if (this.holoGroup.visible) {
      this.holoCalibRing.rotation.z = t * 0.25;
      const fp = this.flowMesh.geometry.attributes.position.array;
      for (let i = 0; i < this.flowCount; i++) {
        const u = (t * 0.45 + i / this.flowCount) % 1;
        if (i < 18) {
          // 4-core harness power/UART flow up to mainboard
          fp[i * 3] = Math.sin(u * 6.283 + i) * 0.22;
          fp[i * 3 + 1] = 0.78 + u * 6.4;
          fp[i * 3 + 2] = Math.cos(u * 6.283 + i) * 0.22;
        } else {
          // Halo LED ring data circulation
          const a = u * Math.PI * 2 + (i - 18) * 0.35;
          fp[i * 3] = Math.sin(a) * 3.55;
          fp[i * 3 + 1] = 0.52;
          fp[i * 3 + 2] = Math.cos(a) * 3.55;
        }
      }
      this.flowMesh.geometry.attributes.position.needsUpdate = true;
    }
  }
}
