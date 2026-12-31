// Procedural PBR texture generators (zero external image files needed)
import * as THREE from 'three';

function hash2(x, y) {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

export function createCharcoalTextures() {
  const size = 256;
  const roughC = makeCanvas(size, size);
  const bumpC = makeCanvas(size, size);
  const rc = roughC.getContext('2d');
  const bc = bumpC.getContext('2d');
  const rImg = rc.createImageData(size, size);
  const bImg = bc.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const n1 = hash2(x * 0.7, y * 0.7);
      const n2 = hash2(x * 2.1 + 19, y * 2.1 + 37);
      const grain = n1 * 0.65 + n2 * 0.35;
      // Matte bead-blasted dark charcoal finish (roughness around 0.62 - 0.78)
      const rv = Math.floor(156 + grain * 44);
      const bv = Math.floor(108 + grain * 42);
      rImg.data[i] = rImg.data[i + 1] = rImg.data[i + 2] = rv;
      rImg.data[i + 3] = 255;
      bImg.data[i] = bImg.data[i + 1] = bImg.data[i + 2] = bv;
      bImg.data[i + 3] = 255;
    }
  }
  rc.putImageData(rImg, 0, 0);
  bc.putImageData(bImg, 0, 0);

  const roughMap = new THREE.CanvasTexture(roughC);
  const bumpMap = new THREE.CanvasTexture(bumpC);
  [roughMap, bumpMap].forEach((t) => {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(3, 3);
  });
  return { roughMap, bumpMap };
}

export function createWalnutTextures() {
  const w = 512, h = 512;
  const colC = makeCanvas(w, h);
  const roughC = makeCanvas(w, h);
  const bumpC = makeCanvas(w, h);
  const cc = colC.getContext('2d');
  const rc = roughC.getContext('2d');
  const bc = bumpC.getContext('2d');

  const cImg = cc.createImageData(w, h);
  const rImg = rc.createImageData(w, h);
  const bImg = bc.createImageData(w, h);

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const u = x / w;
      const v = y / h;
      const warp = Math.sin(u * 6.283 + Math.sin(v * 18.0) * 0.28) * 0.6;
      const rings = Math.sin((v * 34.0 + warp * 4.5 + Math.sin(u * 12.56) * 1.4));
      const fiber = hash2(Math.floor(x * 0.45), y * 2.2) * 0.22;
      const g = Math.max(0, Math.min(1, 0.5 + 0.34 * rings + (fiber - 0.11)));

      // Rich dark smoked walnut plank tones
      cImg.data[i]     = Math.floor(38 + g * 34);
      cImg.data[i + 1] = Math.floor(26 + g * 22);
      cImg.data[i + 2] = Math.floor(19 + g * 15);
      cImg.data[i + 3] = 255;

      const rv = Math.floor(92 + (1 - g) * 76);
      rImg.data[i] = rImg.data[i + 1] = rImg.data[i + 2] = rv;
      rImg.data[i + 3] = 255;

      const bv = Math.floor(90 + g * 80);
      bImg.data[i] = bImg.data[i + 1] = bImg.data[i + 2] = bv;
      bImg.data[i + 3] = 255;
    }
  }
  cc.putImageData(cImg, 0, 0);
  rc.putImageData(rImg, 0, 0);
  bc.putImageData(bImg, 0, 0);

  const map = new THREE.CanvasTexture(colC);
  const roughMap = new THREE.CanvasTexture(roughC);
  const bumpMap = new THREE.CanvasTexture(bumpC);
  map.colorSpace = THREE.SRGBColorSpace;
  [map, roughMap, bumpMap].forEach((t) => {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(3, 2);
  });
  return { map, roughMap, bumpMap };
}

export function createBrushedMetalTexture() {
  const c = makeCanvas(256, 256);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#aeb6c0';
  ctx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y++) {
    const a = 0.04 + hash2(y, 13.7) * 0.14;
    ctx.fillStyle = y % 2 === 0 ? `rgba(255,255,255,${a})` : `rgba(20,26,34,${a * 0.8})`;
    ctx.fillRect(0, y, 256, 1);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

export function createBraidedCableTexture() {
  const c = makeCanvas(128, 128);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#181a1f';
  ctx.fillRect(0, 0, 128, 128);
  ctx.lineWidth = 4;
  for (let i = -128; i < 256; i += 10) {
    ctx.strokeStyle = 'rgba(72,78,88,0.65)';
    ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i + 128, 128); ctx.stroke();
    ctx.strokeStyle = 'rgba(54,58,66,0.55)';
    ctx.beginPath(); ctx.moveTo(i + 128, 0); ctx.lineTo(i, 128); ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(8, 2);
  return tex;
}

export function createPcbTexture() {
  const c = makeCanvas(512, 512);
  const ctx = c.getContext('2d');
  // Deep aerospace matte emerald solder mask
  ctx.fillStyle = '#0d4a31';
  ctx.fillRect(0, 0, 512, 512);

  // Subtle fiberglass weave
  ctx.strokeStyle = 'rgba(28, 118, 80, 0.25)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 512; i += 8) {
    ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, 512); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(512, i); ctx.stroke();
  }

  // Copper routing traces
  ctx.strokeStyle = '#1e7e53';
  ctx.lineWidth = 2.4;
  for (let i = 0; i < 42; i++) {
    const x0 = 40 + (hash2(i, 1.3) * 430);
    const y0 = 40 + (hash2(i, 7.1) * 430);
    const len = 40 + hash2(i, 3.7) * 140;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    if (i % 2 === 0) {
      ctx.lineTo(x0 + len * 0.5, y0);
      ctx.lineTo(x0 + len * 0.7, y0 + 28);
      ctx.lineTo(x0 + len, y0 + 28);
    } else {
      ctx.lineTo(x0, y0 + len * 0.5);
      ctx.lineTo(x0 + 24, y0 + len * 0.75);
      ctx.lineTo(x0 + 24, y0 + len);
    }
    ctx.stroke();
  }

  // Gold plated vias & perimeter pads
  ctx.fillStyle = '#d4af5a';
  for (let i = 0; i < 64; i++) {
    const vx = 24 + hash2(i, 9.2) * 464;
    const vy = 24 + hash2(i, 4.4) * 464;
    ctx.beginPath(); ctx.arc(vx, vy, 3.2, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#072419';
    ctx.beginPath(); ctx.arc(vx, vy, 1.4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#d4af5a';
  }

  // White silkscreen outlines & real labels
  ctx.strokeStyle = 'rgba(235, 245, 240, 0.72)';
  ctx.lineWidth = 2;
  ctx.strokeRect(18, 18, 476, 476);
  ctx.strokeRect(160, 150, 192, 192);
  ctx.fillStyle = 'rgba(240, 248, 244, 0.88)';
  ctx.font = 'bold 20px monospace';
  ctx.fillText('ESP32-P4 MAIN', 36, 56);
  ctx.font = '14px monospace';
  ctx.fillText('32MB PSRAM · PPA2D', 36, 78);
  ctx.fillText('ICM-42688-P IMU', 176, 376);
  ctx.fillText('UART SERVO · 5V/2A', 36, 472);
  ctx.fillText('I2S 20MM SPK', 340, 472);
  ctx.fillText('J_FPC_IPS', 26, 260);

  // Corner mounting copper rings
  [[40, 40], [472, 40], [40, 472], [472, 472]].forEach(([mx, my]) => {
    ctx.fillStyle = '#d9b562';
    ctx.beginPath(); ctx.arc(mx, my, 16, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#061a12';
    ctx.beginPath(); ctx.arc(mx, my, 9, 0, Math.PI * 2); ctx.fill();
  });

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createCityFacadeTexture() {
  const c = makeCanvas(256, 512);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#0a0f1c';
  ctx.fillRect(0, 0, 256, 512);

  for (let row = 8; row < 504; row += 16) {
    for (let col = 8; col < 248; col += 18) {
      const r = hash2(col * 0.31, row * 0.57);
      if (r > 0.58) {
        if (r > 0.90) ctx.fillStyle = '#ff4fa3';
        else if (r > 0.78) ctx.fillStyle = '#4ee2ff';
        else if (r > 0.68) ctx.fillStyle = '#ffd28c';
        else ctx.fillStyle = '#9ac0ff';
        ctx.globalAlpha = 0.45 + (r - 0.58) * 1.1;
        ctx.fillRect(col, row, 10, 8);
      }
    }
  }
  ctx.globalAlpha = 1;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

export function createZenSandTexture() {
  const c = makeCanvas(512, 512);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#26252a';
  ctx.fillRect(0, 0, 512, 512);
  for (let r = 12; r < 340; r += 9) {
    ctx.strokeStyle = r % 18 === 0 ? 'rgba(92,88,98,0.45)' : 'rgba(18,17,22,0.55)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(256, 256, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  for (let y = 0; y < 512; y += 2) {
    for (let x = 0; x < 512; x += 6) {
      if (hash2(x, y) > 0.85) {
        ctx.fillStyle = 'rgba(200,195,210,0.06)';
        ctx.fillRect(x, y, 2, 2);
      }
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createEarthTexture() {
  const c = makeCanvas(512, 256);
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, '#c8dfff');
  g.addColorStop(0.14, '#184e82');
  g.addColorStop(0.5, '#0b2d59');
  g.addColorStop(0.86, '#144472');
  g.addColorStop(1, '#b8d4f4');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 512, 256);

  // Stylized continents
  ctx.fillStyle = '#255a4a';
  for (let i = 0; i < 42; i++) {
    const x = hash2(i, 2.2) * 512;
    const y = 38 + hash2(i, 5.5) * 180;
    const rx = 18 + hash2(i, 8.8) * 44;
    const ry = 10 + hash2(i, 3.1) * 26;
    ctx.globalAlpha = 0.55;
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, hash2(i, 1.1) * 2, 0, Math.PI * 2);
    ctx.fill();
  }

  // City night lights cluster
  ctx.fillStyle = '#ffcb74';
  for (let i = 0; i < 160; i++) {
    const x = hash2(i, 11.4) * 512;
    const y = 55 + hash2(i, 14.9) * 145;
    ctx.globalAlpha = 0.25 + hash2(i, 17.2) * 0.55;
    ctx.fillRect(x, y, 2, 2);
  }

  // Soft swirling clouds
  ctx.fillStyle = '#ffffff';
  for (let i = 0; i < 58; i++) {
    const x = hash2(i, 22.3) * 512;
    const y = 20 + hash2(i, 29.7) * 216;
    const rx = 20 + hash2(i, 31.1) * 65;
    const ry = 4 + hash2(i, 33.9) * 12;
    ctx.globalAlpha = 0.16 + hash2(i, 37.5) * 0.22;
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, (hash2(i, 39.2) - 0.5) * 0.35, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createGridLabTexture() {
  const c = makeCanvas(512, 512);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#060c14';
  ctx.fillRect(0, 0, 512, 512);
  ctx.strokeStyle = 'rgba(42, 168, 220, 0.16)';
  ctx.lineWidth = 1;
  for (let i = 0; i <= 512; i += 32) {
    ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, 512); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(512, i); ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(76, 232, 255, 0.42)';
  ctx.lineWidth = 2;
  for (let i = 0; i <= 512; i += 256) {
    ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, 512); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(512, i); ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(14, 14);
  return tex;
}

export function createRadialHaloSpriteTexture() {
  const c = makeCanvas(128, 128);
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.28, 'rgba(255,255,255,0.55)');
  g.addColorStop(0.65, 'rgba(255,255,255,0.12)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}
