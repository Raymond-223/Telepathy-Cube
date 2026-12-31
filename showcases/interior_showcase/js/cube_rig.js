// Telepathy-Cube 1:1 PBR Mechanical Rig (38 real CAD parts, ±60° Yaw, -10°..+22° Pitch, Exploded DFM View)
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

const PITCH_PIVOT = new THREE.Vector3(0.0, 0.048, -0.008); // exact cube_meta.json (in meters, bottom of silicone ring = 0)

const YAW_PARTS = new Set([
  '04_yaw_turntable', 'PART_YawHorn', '03_neck_u_bracket',
  'PART_PitchServo_STS3032', 'PART_PitchHorn',
]);

const HEAD_PARTS = new Set([
  '01_head_front_shell', '02_head_rear_shell', '08_display_retainer_175',
  '10_tof_poron_gasket', 'PART_CoverGlass', 'PART_ScreenCanvas',
  'PART_AMOLED_175', 'PART_BH1750', 'PART_ESP32S3_Can', 'PART_FPC_Envelope',
  'PART_Mainboard_RearEnv', 'PART_Mainboard_S3', 'PART_Speaker_20mm',
  'PART_TopCopperPad', 'PART_VL53L5CX_Board', 'PART_VL53L5CX_Chip',
  'PART_VL53L5CX_SH10', 'PART_M2_Insert_0', 'PART_M2_Insert_1',
  'PART_M2_Insert_2', 'PART_M2_Insert_3', 'VIS_Mainboard_Components',
  'VIS_Speaker_Cone',
]);

// Engineered explode offsets (meters, in Three.js Y-up: +Z front, +Y up, +X right)
const EXPLODE_OFFSETS = {
  'PART_CoverGlass':         [0.0,    0.045,  0.118],
  'PART_ScreenCanvas':       [0.0,    0.045,  0.095],
  'PART_AMOLED_175':         [0.0,    0.045,  0.072],
  '08_display_retainer_175': [0.0,    0.045,  0.052],
  '10_tof_poron_gasket':     [0.0,    0.068,  0.088],
  'PART_VL53L5CX_Chip':      [0.0,    0.078,  0.066],
  'PART_VL53L5CX_Board':     [0.0,    0.078,  0.050],
  'PART_VL53L5CX_SH10':      [0.0,    0.078,  0.036],
  'PART_BH1750':             [0.022,  0.072,  0.058],
  '01_head_front_shell':     [0.0,    0.045,  0.018],
  'PART_TopCopperPad':       [0.0,    0.098,  0.0],
  'PART_FPC_Envelope':       [0.0,    0.042,  0.012],
  'PART_Mainboard_S3':       [0.0,    0.045, -0.026],
  'PART_ESP32S3_Can':        [0.0,    0.045, -0.010],
  'PART_Mainboard_RearEnv':  [0.0,    0.045, -0.040],
  'VIS_Mainboard_Components':[0.0,    0.045, -0.016],
  'PART_Speaker_20mm':       [0.0,    0.045, -0.066],
  'VIS_Speaker_Cone':        [0.0,    0.045, -0.056],
  'PART_M2_Insert_0':        [-0.014, 0.045, -0.045],
  'PART_M2_Insert_1':        [ 0.014, 0.045, -0.045],
  'PART_M2_Insert_2':        [-0.014, 0.045, -0.045],
  'PART_M2_Insert_3':        [ 0.014, 0.045, -0.045],
  '02_head_rear_shell':      [0.0,    0.045, -0.095],

  'PART_PitchHorn':          [0.0,    0.012,  0.0],
  'PART_PitchServo_STS3032': [0.0,   -0.004, -0.010],
  '03_neck_u_bracket':       [0.0,   -0.012,  0.0],
  '04_yaw_turntable':        [0.0,   -0.024,  0.0],

  'PART_Bearing_6706':       [0.0,   -0.036,  0.0],
  'PART_YawHorn':            [0.0,   -0.044,  0.0],
  '05_base_shell':           [0.0,   -0.054,  0.0],
  'PART_Harness_6Core':      [0.028, -0.052, -0.018],
  'PART_YawServo_STS3032':   [0.0,   -0.068,  0.0],
  'PART_USBC_Receptacle':    [0.0,   -0.072, -0.032],
  'PART_RingPCB':            [0.0,   -0.088,  0.0],
  'VIS_Ring_16_LEDs':        [0.0,   -0.096,  0.0],
  '06_acrylic_halo_ring':    [0.0,   -0.110,  0.0],
  '07_base_steel_plate':     [0.0,   -0.130,  0.0],
  '09_silicone_foot_ring':   [0.0,   -0.148,  0.0],
};

function makeHaloBounceTexture() {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 256;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(128, 128, 14, 128, 128, 126);
  g.addColorStop(0.0,  'rgba(255,255,255,0.42)');
  g.addColorStop(0.28, 'rgba(255,255,255,0.58)');
  g.addColorStop(0.42, 'rgba(255,255,255,0.38)');
  g.addColorStop(0.70, 'rgba(255,255,255,0.10)');
  g.addColorStop(1.0,  'rgba(255,255,255,0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class CubeRig {
  constructor(screenTexture) {
    this.root = new THREE.Group();
    this.root.name = 'TelepathyCube_v33_Root';
    this.liftGroup = new THREE.Group();
    this.baseGroup = new THREE.Group();
    this.yawGroup = new THREE.Group();
    this.pitchGroup = new THREE.Group();
    this.pitchGroup.position.copy(PITCH_PIVOT);

    this.liftGroup.add(this.baseGroup);
    this.liftGroup.add(this.yawGroup);
    this.yawGroup.add(this.pitchGroup);
    this.root.add(this.liftGroup);

    this.screenTexture = screenTexture;
    this.parts = []; // { mesh, restPos, explodeVec, name }
    this.haloMeshes = [];
    this.haloLight = new THREE.PointLight(0xffb86c, 0.35, 0.45, 2.0);
    this.haloLight.position.set(0, 0.012, 0);
    this.liftGroup.add(this.haloLight);

    // Desk glow bounce decal right beneath robot base (fakes real GI onto 3DGS desk!)
    this.deskGlowMat = new THREE.MeshBasicMaterial({
      map: makeHaloBounceTexture(),
      color: new THREE.Color(0xffb86c),
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.deskGlow = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.24), this.deskGlowMat);
    this.deskGlow.rotation.x = -Math.PI / 2;
    this.deskGlow.position.y = 0.0014;
    this.deskGlow.renderOrder = 4;
    this.root.add(this.deskGlow);

    this.explodeCur = 0;
    this.explodeTarget = 0;
    this.yawRad = 0;
    this.pitchRad = 0;
    this.loaded = false;
  }

  async load(url = './assets/telepathy_cube.glb') {
    const loader = new GLTFLoader();
    const gltf = await loader.loadAsync(url);

    const meshes = [];
    gltf.scene.traverse((obj) => {
      if (obj.isMesh) meshes.push(obj);
    });

    for (const mesh of meshes) {
      const name = mesh.name;
      mesh.updateMatrixWorld(true);
      mesh.castShadow = (name !== 'PART_ScreenCanvas' && name !== 'PART_CoverGlass');
      mesh.receiveShadow = true;

      // Upgrade hero materials for photorealism inside Three.js WebGL2
      if (name === 'PART_ScreenCanvas') {
        mesh.material = new THREE.MeshBasicMaterial({
          map: this.screenTexture,
          toneMapped: false,
        });
        mesh.renderOrder = 2;
      } else if (name === '08_display_retainer_175' || name === '10_tof_poron_gasket') {
        mesh.material = mesh.material.clone();
        mesh.material.color = new THREE.Color(0x050608);
        mesh.material.roughness = 0.92;
        mesh.material.metalness = 0.0;
      } else if (name === 'PART_CoverGlass') {
        mesh.material = new THREE.MeshPhysicalMaterial({
          color: 0x030406,
          metalness: 0.06,
          roughness: 0.035,
          transparent: true,
          opacity: 0.30,
          clearcoat: 1.0,
          clearcoatRoughness: 0.02,
          reflectivity: 0.85,
          depthWrite: false,
        });
        mesh.renderOrder = 3;
      } else if (name === '06_acrylic_halo_ring' || name === 'VIS_Ring_16_LEDs') {
        mesh.material = mesh.material.clone();
        mesh.material.emissive = new THREE.Color(0xffb45c);
        mesh.material.emissiveIntensity = name === '06_acrylic_halo_ring' ? 1.5 : 2.6;
        mesh.material.color = new THREE.Color(0xfff1dc);
        mesh.material.roughness = 0.28;
        this.haloMeshes.push(mesh);
      } else if (name === '07_base_steel_plate') {
        mesh.material = mesh.material.clone();
        mesh.material.color = new THREE.Color(0xcfd3d8);
        mesh.material.metalness = 0.95;
        mesh.material.roughness = 0.24;
      } else if (name === '01_head_front_shell' || name === '02_head_rear_shell' || name === '05_base_shell') {
        mesh.material = mesh.material.clone();
        mesh.material.color = new THREE.Color(0x2d3138); // Braun matte dark charcoal
        mesh.material.roughness = 0.56;
        mesh.material.metalness = 0.06;
      } else if (name === '09_silicone_foot_ring') {
        mesh.material = mesh.material.clone();
        mesh.material.color = new THREE.Color(0x16181c);
        mesh.material.roughness = 0.86;
      }

      // Reparent into kinematic hierarchy
      if (HEAD_PARTS.has(name)) {
        mesh.position.sub(PITCH_PIVOT);
        this.pitchGroup.add(mesh);
      } else if (YAW_PARTS.has(name)) {
        this.yawGroup.add(mesh);
      } else {
        this.baseGroup.add(mesh);
      }

      const ev = EXPLODE_OFFSETS[name] || [0, 0, 0];
      this.parts.push({
        name,
        mesh,
        restPos: mesh.position.clone(),
        explodeVec: new THREE.Vector3(ev[0], ev[1], ev[2]),
      });
    }
    this.loaded = true;
    return this.parts.length;
  }

  setExplode(on) {
    this.explodeTarget = on ? 1.0 : 0.0;
  }

  setPose(yawDeg, pitchDeg) {
    const yawC = Math.max(-60, Math.min(60, yawDeg));
    const pitC = Math.max(-10, Math.min(22, pitchDeg));
    this.yawRad = THREE.MathUtils.degToRad(yawC);
    this.pitchRad = THREE.MathUtils.degToRad(pitC);
    this.yawGroup.rotation.y = this.yawRad;
    // Negative X rotation tilts +Z forward face UP (+22°)
    this.pitchGroup.rotation.x = -this.pitchRad;
  }

  setHalo(hexColor, intensity = 1.0, nightBoost = 0.0) {
    const col = new THREE.Color(hexColor);
    for (const m of this.haloMeshes) {
      m.material.emissive.copy(col);
      m.material.emissiveIntensity = (1.1 + nightBoost * 1.1) * intensity;
    }
    this.haloLight.color.copy(col);
    this.haloLight.intensity = (0.48 + nightBoost * 1.45) * intensity;
    this.deskGlowMat.color.copy(col);
    this.deskGlowMat.opacity = Math.min(0.95, (0.50 + nightBoost * 0.44) * intensity);
  }

  update(dt) {
    if (!this.loaded) return;
    const speed = 4.2;
    this.explodeCur += (this.explodeTarget - this.explodeCur) * Math.min(1, dt * speed);
    if (Math.abs(this.explodeCur - this.explodeTarget) < 0.001) this.explodeCur = this.explodeTarget;
    // Smoothstep easing for Apple-keynote motion
    const e = this.explodeCur * this.explodeCur * (3 - 2 * this.explodeCur);
    // Lift entire assembly cleanly above the desk while exploded so bottom steel plate & silicone ring don't clip through desk!
    this.liftGroup.position.y = e * 0.155;
    this.deskGlow.scale.setScalar(1.0 + e * 0.35);
    this.deskGlowMat.opacity *= (1.0 - e * 0.45);
    for (const p of this.parts) {
      p.mesh.position.copy(p.restPos).addScaledVector(p.explodeVec, e);
    }
  }
}
