// Telepathy-Cube — Shared geometry, hardware limits, presets & metadata
export const CUBE_DIM = {
  // Unit: cm (matches apps/sim_desktop/src/desktop_renderer.cpp)
  aluRadius: 3.88,
  aluHeight: 0.30,
  haloRadius: 3.80,
  haloBottomY: 0.30,
  haloTopY: 0.72,
  baseRadius: 3.74,
  baseBottomY: 0.72,
  baseTopY: 2.12,
  neckPivotY: 2.65,
  cubeCenterAbovePivot: 4.50,
  cubeSize: 8.50,
  cubeCornerRadius: 0.88,
  glassSize: 7.42,
  screenSize: 6.24,
  ledRingRadius: 3.55,
  ledCount: 16,
};

export const LIMITS = {
  yawSoftMin: -60,
  yawSoftMax: 60,
  yawHardStop: 65,
  pitchSoftMin: -10,
  pitchSoftMax: 22,
  companionPitchDeg: 7.0,
  sleepDroopPitchDeg: -8.0,
  petNuzzlePitchDeg: 17.5,
  maxYawSpeed: 110,
  maxPitchSpeed: 75,
  maxYawAccel: 280,
  maxPitchAccel: 200,
  haloBudgetMa: 450,
  haloQuiescentMa: 16,
  ledMaxChannelMa: 20,
  darkLux: 20,
  brightWakeLux: 60,
  yawnDurationS: 2.4,
  sleepBeforeDreamS: 30.0,
};

export const SCENES = [
  { id: 'studio',    key: '1', name: '深夜工作台', tag: 'STUDIO DESK',     accent: '#f0b86c', bloom: 0.42, threshold: 0.76, exposure: 1.15 },
  { id: 'orbital',   key: '2', name: '轨道观测站', tag: 'ORBITAL DECK',    accent: '#6cc8ff', bloom: 0.56, threshold: 0.72, exposure: 1.12 },
  { id: 'aurora',    key: '3', name: '北欧极光屋', tag: 'NORDIC AURORA',   accent: '#4ef4ba', bloom: 0.62, threshold: 0.64, exposure: 1.10 },
  { id: 'cyber',     key: '4', name: '雨夜东京',   tag: 'NEO-TOKYO RAIN',  accent: '#ff4fa3', bloom: 0.72, threshold: 0.60, exposure: 1.14 },
  { id: 'sanctuary', key: '5', name: '浮空神殿',   tag: 'SKY SANCTUARY',   accent: '#ffd078', bloom: 0.60, threshold: 0.68, exposure: 1.18 },
  { id: 'abyss',     key: '6', name: '深海潜航舱', tag: 'ABYSSAL VAULT',   accent: '#42d8f5', bloom: 0.58, threshold: 0.62, exposure: 1.08 },
  { id: 'zen',       key: '7', name: '月下苔庭',   tag: 'ZEN COURTYARD',   accent: '#f5b8c8', bloom: 0.45, threshold: 0.74, exposure: 1.12 },
  { id: 'twin',      key: '8', name: '数字孪生舱', tag: 'TWIN LAB',        accent: '#4ce8ff', bloom: 0.58, threshold: 0.64, exposure: 1.10 },
];

export const CAMERA_PRESETS = [
  { id: 'hero',     label: '主角仰拍', pos: [11.5, 9.2, 18.8], target: [0, 5.2, 0] },
  { id: 'orbit',    label: '电影巡航', pos: [14.0, 10.5, 19.5], target: [0, 5.4, 0], autoOrbit: true },
  { id: 'closeup',  label: '屏幕特写', pos: [4.2, 7.6, 12.6],  target: [0, 6.8, 0.8] },
  { id: 'rear',     label: '背面线缆', pos: [-9.2, 8.6, -16.8], target: [0, 4.4, -1.5] },
  { id: 'cutaway',  label: '工程剖面', pos: [15.5, 11.0, 14.5], target: [0, 5.8, 0], explode: 0.82, xray: 0.55 },
  { id: 'wide',     label: '史诗全景', pos: [21.0, 13.8, 28.5], target: [0, 6.2, -2.0] },
  { id: 'topdown',  label: '俯视光环', pos: [0.01, 24.5, 10.5], target: [0, 2.2, 0] },
];

export const ACTIVITIES = [
  { id: 'StarCatch', zh: '捉星星', tint: [255, 204, 112] },
  { id: 'Sculpt',    zh: '雕刻',   tint: [232, 186, 136] },
  { id: 'Plant',     zh: '种花',   tint: [146, 224, 148] },
  { id: 'Read',      zh: '看书',   tint: [255, 210, 142] },
  { id: 'Paint',     zh: '画画',   tint: [255, 166, 196] },
  { id: 'Fish',      zh: '钓鱼',   tint: [122, 198, 242] },
  { id: 'Bubbles',   zh: '吹泡泡', tint: [152, 228, 255] },
  { id: 'Daydream',  zh: '发呆',   tint: [196, 178, 242] },
  { id: 'Nap',       zh: '打盹',   tint: [255, 162, 92] },
];

export const EXPRESSIONS = [
  { id: 'Neutral',       zh: '平静' },
  { id: 'Happy',         zh: '开心' },
  { id: 'ContentSquint', zh: '眯眼呼噜' },
  { id: 'Curious',       zh: '好奇' },
  { id: 'Sleepy',        zh: '犯困' },
  { id: 'Yawn',          zh: '打哈欠' },
  { id: 'ClosedSleep',   zh: '闭眼熟睡' },
  { id: 'Dizzy',         zh: '眩晕' },
  { id: 'Panic',         zh: '惊慌' },
  { id: 'Relief',        zh: '舒缓' },
  { id: 'Confused',      zh: '困惑' },
  { id: 'Shy',           zh: '羞涩' },
  { id: 'Eureka',        zh: '灵光一闪' },
  { id: 'Playful',       zh: '俏皮' },
  { id: 'Focused',       zh: '专注' },
  { id: 'Whistle',       zh: '吹口哨' },
];

// Directly mirrored from libs/pet_core/src/dreams/dream_presets.cpp
export const DREAM_PRESETS = [
  { id: 'StarrySky',      zh: '星空',   skyTop: [6,10,28],   skyBot: [18,28,66],   ridgeFar: [14,18,42],   ridgeNear: [10,12,26],  accent: [142,168,255], particle: [255,236,184], halo: [112,128,255], aurora: 0.18, rain: false },
  { id: 'Wilderness',     zh: '旷野',   skyTop: [20,18,36],  skyBot: [82,46,36],   ridgeFar: [42,28,28],   ridgeNear: [22,16,18],  accent: [255,178,96],  particle: [255,214,122], halo: [255,166,84],  aurora: 0.08, rain: false },
  { id: 'CloudSea',       zh: '云海',   skyTop: [28,38,72],  skyBot: [132,92,108], ridgeFar: [196,166,178],ridgeNear: [122,108,138],accent: [255,218,186], particle: [255,240,224], halo: [196,152,212], aurora: 0.22, rain: false },
  { id: 'Aurora',         zh: '极光',   skyTop: [4,18,26],   skyBot: [12,42,48],   ridgeFar: [10,28,34],   ridgeNear: [6,16,22],   accent: [76,244,186],  particle: [168,255,228], halo: [72,228,178],  aurora: 0.92, rain: false },
  { id: 'DeepSea',        zh: '深海',   skyTop: [4,18,42],   skyBot: [12,58,92],   ridgeFar: [8,36,62],    ridgeNear: [4,20,38],   accent: [68,212,232],  particle: [166,242,255], halo: [64,188,242],  aurora: 0.36, rain: false },
  { id: 'Forest',         zh: '森林',   skyTop: [8,22,20],   skyBot: [22,52,38],   ridgeFar: [14,34,26],   ridgeNear: [8,20,16],   accent: [168,224,118], particle: [228,255,148], halo: [114,208,132], aurora: 0.16, rain: false },
  { id: 'RainyNight',     zh: '雨夜',   skyTop: [10,14,24],  skyBot: [26,36,56],   ridgeFar: [16,22,36],   ridgeNear: [10,14,22],  accent: [255,192,112], particle: [178,206,236], halo: [96,138,204],  aurora: 0.10, rain: true  },
  { id: 'FlowerField',    zh: '花海',   skyTop: [32,22,48],  skyBot: [118,72,102], ridgeFar: [76,46,78],   ridgeNear: [48,28,52],  accent: [255,178,196], particle: [255,204,222], halo: [224,128,186], aurora: 0.20, rain: false },
  { id: 'FloatingIsland', zh: '浮空岛', skyTop: [16,28,58],  skyBot: [116,98,118], ridgeFar: [52,58,92],   ridgeNear: [32,34,58],  accent: [255,212,138], particle: [255,232,168], halo: [168,186,255], aurora: 0.32, rain: false },
  { id: 'Mirage',         zh: '幻境',   skyTop: [24,12,46],  skyBot: [92,42,86],   ridgeFar: [58,32,88],   ridgeNear: [32,18,54],  accent: [255,196,108], particle: [214,178,255], halo: [198,118,255], aurora: 0.68, rain: false },
];

export const STATE_LABELS = {
  IdleLife:  '自主生活 · IdleLife',
  Interact:  '近场互动 · Interact',
  Sleep:     '安静入睡 · Sleep',
  Dream:     '动态梦境 · Dream',
  PhysReact: '物理应激 · PhysReact',
};
