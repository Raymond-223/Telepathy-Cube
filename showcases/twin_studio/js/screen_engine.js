// 480x480 CanvasTexture renderer for Telepathy-Cube front glass screen
// Renders: 16 cream/amber SDF-style expressions, 10 dreamy 4-layer scenes (soft aurora & feathered moon), 9 autonomous activities
import * as THREE from 'three';
import { ACTIVITIES, DREAM_PRESETS } from './constants.js';

function mix(a, b, t) { return a + (b - a) * t; }
function mixRgb(c0, c1, t) {
  return [Math.round(mix(c0[0], c1[0], t)), Math.round(mix(c0[1], c1[1], t)), Math.round(mix(c0[2], c1[2], t))];
}
function rgbStr(c, a = 1) { return `rgba(${c[0]},${c[1]},${c[2]},${a})`; }

export class ScreenEngine {
  constructor() {
    this.size = 480;
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.size;
    this.canvas.height = this.size;
    this.ctx = this.canvas.getContext('2d');
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 4;

    // Offscreen low-res canvas for silky Gaussian-blurred aurora ribbons (zero vertical stripes!)
    this._auroraCanvas = document.createElement('canvas');
    this._auroraCanvas.width = 160;
    this._auroraCanvas.height = 160;
    this._auroraCtx = this._auroraCanvas.getContext('2d');

    this.particles = Array.from({ length: 72 }, (_, i) => ({
      x: ((i * 73) % 480),
      y: ((i * 139) % 480),
      vx: ((i * 31) % 24) - 12,
      vy: -8 - ((i * 19) % 26),
      r: 1.4 + ((i * 11) % 10) * 0.35,
      phase: (i * 0.91) % (Math.PI * 2),
    }));
  }

  _drawRoundRect(ctx, x, y, w, h, r) {
    const rr = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
  }

  _renderDream(ctx, sim, t) {
    const p0 = DREAM_PRESETS[sim.prevDreamIdx];
    const p1 = DREAM_PRESETS[sim.dreamIdx];
    const k = sim.dreamFade;
    const skyTop = mixRgb(p0.skyTop, p1.skyTop, k);
    const skyBot = mixRgb(p0.skyBot, p1.skyBot, k);
    const ridgeFar = mixRgb(p0.ridgeFar, p1.ridgeFar, k);
    const ridgeNear = mixRgb(p0.ridgeNear, p1.ridgeNear, k);
    const accent = mixRgb(p0.accent, p1.accent, k);
    const partCol = mixRgb(p0.particle, p1.particle, k);
    const auroraAmt = mix(p0.aurora, p1.aurora, k);
    const isRain = k > 0.5 ? p1.rain : p0.rain;

    // Layer 0: deep atmospheric sky gradient
    const gSky = ctx.createLinearGradient(0, 0, 0, 480);
    gSky.addColorStop(0, rgbStr(skyTop));
    gSky.addColorStop(1, rgbStr(skyBot));
    ctx.fillStyle = gSky;
    ctx.fillRect(0, 0, 480, 480);

    // Feathered soft moon glow (smooth radial falloff — no harsh disk edge)
    const mx = 342, my = 118;
    const gMoon = ctx.createRadialGradient(mx, my, 4, mx, my, 78);
    gMoon.addColorStop(0, rgbStr(partCol, 0.78));
    gMoon.addColorStop(0.24, rgbStr(accent, 0.42));
    gMoon.addColorStop(0.58, rgbStr(accent, 0.10));
    gMoon.addColorStop(1, rgbStr(accent, 0));
    ctx.fillStyle = gMoon;
    ctx.fillRect(0, 0, 480, 260);

    // Layer 1A: Silky continuous Gaussian aurora curtains (smooth filled bezier ribbons + offscreen blur, zero vertical bars!)
    if (auroraAmt > 0.05) {
      const aw = this._auroraCanvas.width;
      const ah = this._auroraCanvas.height;
      const actx = this._auroraCtx;
      const scale = aw / 480;
      actx.clearRect(0, 0, aw, ah);
      const secondary = [
        Math.min(255, Math.round(accent[0] * 0.55 + 90)),
        Math.min(255, Math.round(accent[1] * 0.45 + 110)),
        Math.min(255, Math.round(accent[2] * 0.85 + 70)),
      ];

      for (let band = 0; band < 3; band++) {
        const ptsTop = [];
        const ptsBot = [];
        const segs = 12;
        for (let i = 0; i <= segs; i++) {
          const u = i / segs;
          const x = (-24 + u * 528) * scale;
          const wave = Math.sin(u * 5.2 + t * (0.42 + band * 0.14) + band * 2.0) * 32
                     + Math.cos(u * 3.1 - t * 0.28 + band * 1.3) * 18;
          const cy = (118 + band * 34 + wave) * scale;
          const thick = (36 + Math.sin(u * 4.5 + t * 0.7 + band) * 14 + band * 4) * scale;
          ptsTop.push([x, cy - thick * 1.15]);
          ptsBot.push([x, cy + thick * 0.78]);
        }

        actx.beginPath();
        actx.moveTo(ptsTop[0][0], ptsTop[0][1]);
        for (let i = 1; i < ptsTop.length; i++) {
          const px = (ptsTop[i - 1][0] + ptsTop[i][0]) * 0.5;
          const py = (ptsTop[i - 1][1] + ptsTop[i][1]) * 0.5;
          actx.quadraticCurveTo(ptsTop[i - 1][0], ptsTop[i - 1][1], px, py);
        }
        const lastT = ptsTop[ptsTop.length - 1];
        actx.lineTo(lastT[0], lastT[1]);
        for (let i = ptsBot.length - 1; i >= 0; i--) {
          if (i === ptsBot.length - 1) {
            actx.lineTo(ptsBot[i][0], ptsBot[i][1]);
          } else {
            const px = (ptsBot[i + 1][0] + ptsBot[i][0]) * 0.5;
            const py = (ptsBot[i + 1][1] + ptsBot[i][1]) * 0.5;
            actx.quadraticCurveTo(ptsBot[i + 1][0], ptsBot[i + 1][1], px, py);
          }
        }
        actx.closePath();

        const gBand = actx.createLinearGradient(0, (55 + band * 26) * scale, aw, (240 + band * 30) * scale);
        const alpha = Math.min(0.68, auroraAmt * (0.38 - band * 0.06));
        gBand.addColorStop(0, rgbStr(accent, 0.0));
        gBand.addColorStop(0.28, rgbStr(accent, alpha));
        gBand.addColorStop(0.62, rgbStr(partCol, alpha * 0.92));
        gBand.addColorStop(0.86, rgbStr(secondary, alpha * 0.65));
        gBand.addColorStop(1, rgbStr(secondary, 0.0));
        actx.fillStyle = gBand;
        actx.fill();
      }

      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      if ('filter' in ctx) ctx.filter = 'blur(14px)';
      ctx.globalAlpha = 0.88;
      ctx.drawImage(this._auroraCanvas, -16, -16, 512, 512);
      // Second softer wide veil for dreamy northern-lights atmospheric depth
      if ('filter' in ctx) ctx.filter = 'blur(26px)';
      ctx.globalAlpha = 0.42;
      ctx.drawImage(this._auroraCanvas, -24, -20, 528, 520);
      if ('filter' in ctx) ctx.filter = 'none';
      ctx.restore();
    }

    // Layer 1B: Parallax silhouettes
    ctx.fillStyle = rgbStr(ridgeFar);
    ctx.beginPath(); ctx.moveTo(0, 480);
    for (let x = 0; x <= 480; x += 12) {
      const y = 328 + Math.sin(x * 0.013 + t * 0.08) * 24 + Math.cos(x * 0.029) * 12;
      ctx.lineTo(x, y);
    }
    ctx.lineTo(480, 480); ctx.closePath(); ctx.fill();

    ctx.fillStyle = rgbStr(ridgeNear);
    ctx.beginPath(); ctx.moveTo(0, 480);
    for (let x = 0; x <= 480; x += 12) {
      const y = 378 + Math.sin(x * 0.019 - t * 0.14 + 1.2) * 22 + Math.cos(x * 0.041) * 10;
      ctx.lineTo(x, y);
    }
    ctx.lineTo(480, 480); ctx.closePath(); ctx.fill();

    // Layer 2: Particles (fireflies / petals / slanted rain)
    ctx.save();
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      if (isRain) {
        const rx = ((p.x + t * -60) % 480 + 480) % 480;
        const ry = ((p.y + t * 320) % 480 + 480) % 480;
        ctx.strokeStyle = rgbStr(partCol, 0.34);
        ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.moveTo(rx, ry); ctx.lineTo(rx - 6, ry + 26); ctx.stroke();
      } else {
        const px = ((p.x + Math.sin(t * 0.6 + p.phase) * 26 + t * p.vx * 0.35) % 480 + 480) % 480;
        const py = ((p.y + t * p.vy * 0.6) % 480 + 480) % 480;
        const tw = 0.38 + 0.52 * Math.sin(t * 2.1 + p.phase);
        const rad = p.r * 2.4;
        const gp = ctx.createRadialGradient(px, py, 0, px, py, rad);
        gp.addColorStop(0, rgbStr(partCol, 0.78 * tw));
        gp.addColorStop(0.45, rgbStr(accent, 0.25 * tw));
        gp.addColorStop(1, rgbStr(accent, 0));
        ctx.fillStyle = gp;
        ctx.beginPath(); ctx.arc(px, py, rad, 0, Math.PI * 2); ctx.fill();
      }
    }
    ctx.restore();

    // Layer 3: Serene breathing vignette + closed sleeping eyelashes
    const vig = ctx.createRadialGradient(240, 240, 120, 240, 240, 320);
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, 'rgba(2,4,10,0.58)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, 480, 480);

    ctx.save();
    ctx.strokeStyle = rgbStr(partCol, 0.72);
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(178, 256, 30, 0.28 * Math.PI, 0.72 * Math.PI); ctx.stroke();
    ctx.beginPath(); ctx.arc(302, 256, 30, 0.28 * Math.PI, 0.72 * Math.PI); ctx.stroke();
    ctx.restore();
  }

  _renderActivityBackdrop(ctx, actId, t, prog) {
    ctx.save();
    if (actId === 'StarCatch') {
      const sx = 240 + Math.sin(t * 1.45) * 145;
      const sy = 128 + Math.cos(t * 2.15) * 52;
      for (let i = 1; i <= 6; i++) {
        const tx = 240 + Math.sin((t - i * 0.14) * 1.45) * 145;
        const ty = 128 + Math.cos((t - i * 0.14) * 2.15) * 52;
        ctx.fillStyle = `rgba(255,214,122,${0.55 - i * 0.08})`;
        ctx.beginPath(); ctx.arc(tx, ty, 5.5 - i * 0.6, 0, Math.PI * 2); ctx.fill();
      }
      const g = ctx.createRadialGradient(sx, sy, 2, sx, sy, 34);
      g.addColorStop(0, 'rgba(255,250,218,0.95)');
      g.addColorStop(0.4, 'rgba(255,196,86,0.45)');
      g.addColorStop(1, 'rgba(255,196,86,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(sx, sy, 34, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#fff5cf'; ctx.lineWidth = 3.2; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(sx - 12, sy); ctx.lineTo(sx + 12, sy);
      ctx.moveTo(sx, sy - 12); ctx.lineTo(sx, sy + 12); ctx.stroke();
    } else if (actId === 'Plant') {
      const grow = Math.min(1, prog * 1.3);
      ctx.strokeStyle = 'rgba(136,226,144,0.85)'; ctx.lineWidth = 6; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(240, 420);
      ctx.quadraticCurveTo(234, 390, 240, 420 - grow * 82); ctx.stroke();
      if (grow > 0.35) {
        ctx.fillStyle = 'rgba(146,232,148,0.75)';
        ctx.beginPath(); ctx.ellipse(222, 384, 18 * grow, 9 * grow, -0.5, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.ellipse(258, 378, 18 * grow, 9 * grow, 0.5, 0, Math.PI * 2); ctx.fill();
      }
      if (grow > 0.72) {
        const fg = ctx.createRadialGradient(240, 336, 2, 240, 336, 26);
        fg.addColorStop(0, 'rgba(255,222,196,0.95)');
        fg.addColorStop(1, 'rgba(255,148,186,0)');
        ctx.fillStyle = fg; ctx.beginPath(); ctx.arc(240, 336, 26, 0, Math.PI * 2); ctx.fill();
      }
    } else if (actId === 'Bubbles') {
      for (let i = 0; i < 8; i++) {
        const bx = 90 + ((i * 53 + Math.sin(t * 1.3 + i) * 32) % 300);
        const by = 460 - (((t * 48 + i * 74) % 440));
        const br = 8 + (i % 4) * 5;
        ctx.strokeStyle = 'rgba(156,232,255,0.62)'; ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.arc(bx, by, br, 0, Math.PI * 2); ctx.stroke();
        ctx.fillStyle = 'rgba(255,255,255,0.45)';
        ctx.beginPath(); ctx.arc(bx - br * 0.35, by - br * 0.35, br * 0.22, 0, Math.PI * 2); ctx.fill();
      }
    } else if (actId === 'Read') {
      ctx.strokeStyle = 'rgba(255,214,148,0.68)'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(182, 396); ctx.quadraticCurveTo(212, 382, 240, 398);
      ctx.quadraticCurveTo(268, 382, 298, 396); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(240, 398); ctx.lineTo(240, 424); ctx.stroke();
    } else if (actId === 'Fish') {
      ctx.strokeStyle = 'rgba(118,198,242,0.52)'; ctx.lineWidth = 3;
      ctx.beginPath();
      for (let x = 80; x <= 400; x += 12) {
        const y = 398 + Math.sin(x * 0.045 + t * 2.5) * 6;
        if (x === 80) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,232,178,0.7)'; ctx.lineWidth = 2.2;
      const bx = 304 + Math.sin(t * 2) * 8;
      ctx.beginPath(); ctx.moveTo(350, 310); ctx.lineTo(bx, 396); ctx.stroke();
      ctx.fillStyle = '#ff9868'; ctx.beginPath(); ctx.arc(bx, 396, 6, 0, Math.PI * 2); ctx.fill();
    } else if (actId === 'Paint') {
      ctx.strokeStyle = `rgba(255,168,198,0.52)`; ctx.lineWidth = 10; ctx.lineCap = 'round';
      ctx.beginPath();
      for (let i = 0; i < 18; i++) {
        const u = i / 17;
        const x = 140 + u * 200;
        const y = 396 + Math.sin(u * Math.PI * 2 + t * 1.4) * 18;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
    } else if (actId === 'Sculpt') {
      ctx.fillStyle = 'rgba(228,186,138,0.45)';
      this._drawRoundRect(ctx, 212, 366, 56, 52, 14);
      ctx.fill();
    } else if (actId === 'Nap') {
      ctx.fillStyle = 'rgba(255,220,162,0.55)';
      ctx.font = 'bold 28px system-ui';
      const off = (t * 24) % 80;
      ctx.fillText('z', 330, 175 - off);
      ctx.font = 'bold 20px system-ui';
      ctx.fillText('z', 356, 200 - off * 0.7);
    }
    ctx.restore();
  }

  _drawEye(ctx, ex, ey, w, h, expr, open, pupilScale, dizzyPhase, isLeft, gazeX, gazeY) {
    ctx.save();
    ctx.shadowColor = 'rgba(255,176,74,0.85)';
    ctx.shadowBlur = 28;
    ctx.fillStyle = '#fff5dc';
    ctx.strokeStyle = '#fff5dc';
    ctx.lineCap = 'round';

    if (expr === 'Dizzy') {
      ctx.lineWidth = 6.5;
      ctx.beginPath();
      for (let i = 0; i <= 32; i++) {
        const u = i / 32;
        const ang = dizzyPhase + u * 13.5 + (isLeft ? 0 : 1.5);
        const rad = 4 + u * 30;
        const px = ex + Math.cos(ang) * rad;
        const py = ey + Math.sin(ang) * rad;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.stroke();
    } else if (expr === 'ClosedSleep' || open < 0.14) {
      ctx.lineWidth = 9.5;
      ctx.beginPath();
      ctx.arc(ex, ey - 10, 32, 0.25 * Math.PI, 0.75 * Math.PI);
      ctx.stroke();
    } else if (expr === 'ContentSquint' || expr === 'Happy') {
      ctx.lineWidth = 10.5;
      ctx.beginPath();
      ctx.arc(ex, ey + 18, 34, 1.24 * Math.PI, 1.76 * Math.PI);
      ctx.stroke();
    } else {
      let hh = h;
      if (expr === 'Confused') hh *= isLeft ? 1.14 : 0.70;
      const eh = Math.max(10, hh * 2);
      const ew = w * 2;
      this._drawRoundRect(ctx, ex - ew / 2, ey - eh / 2, ew, eh, Math.min(ew / 2, eh / 2));
      ctx.fill();

      // Subtle glossy cornea specular highlights
      if (open > 0.35) {
        ctx.shadowBlur = 0;
        ctx.fillStyle = '#fffdf4';
        ctx.beginPath();
        ctx.arc(ex + gazeX * 5 - ew * 0.22, ey + gazeY * 3 - eh * 0.24, Math.max(4, ew * 0.13 * pupilScale), 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(255,253,244,0.58)';
        ctx.beginPath();
        ctx.arc(ex + gazeX * 3 + ew * 0.20, ey + eh * 0.24, Math.max(2, ew * 0.06 * pupilScale), 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  render(sim, t) {
    const ctx = this.ctx;

    if (sim.state === 'Dream') {
      this._renderDream(ctx, sim, t);
      this.texture.needsUpdate = true;
      return;
    }

    // Exact pure OLED black (zero green quantization artifact)
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, 480, 480);

    // Subtle warm ambient aura behind face
    const breath = 0.5 + 0.5 * Math.sin(t * 1.65);
    const floatY = Math.sin(t * 1.65 - 0.6) * 4.2;
    const aura = ctx.createRadialGradient(240, 240 + floatY, 16, 240, 240 + floatY, 205);
    aura.addColorStop(0, `rgba(255,168,68,${0.14 + 0.04 * breath})`);
    aura.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = aura;
    ctx.fillRect(0, 0, 480, 480);

    if (sim.state === 'IdleLife' && !sim.overrides.forceExpression) {
      this._renderActivityBackdrop(ctx, ACTIVITIES[sim.activityIdx].id, t, sim.activityProgress);
    }

    const cx = 240 + sim.spGazeX.x * 26;
    const cy = 236 + sim.spGazeY.x * 20 + floatY;
    const sx = Math.max(0.75, Math.min(1.3, sim.spSquashX.x));
    const sy = Math.max(0.75, Math.min(1.3, sim.spSquashY.x));
    const eyeSep = 88 * sx;
    const eyeY = -20 * sy;
    const eyeHW = 36 * sx;
    const eyeHH = 46 * sy * Math.max(0, Math.min(1.28, sim.spEyeOpen.x));

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(sim.spTilt.x);

    // Warm cheeks blush
    if (sim.spBlush.x > 0.06) {
      [-118, 118].forEach((bx) => {
        const bg = ctx.createRadialGradient(bx, 34, 4, bx, 34, 48);
        bg.addColorStop(0, `rgba(255,134,76,${0.48 * sim.spBlush.x})`);
        bg.addColorStop(1, 'rgba(255,134,76,0)');
        ctx.fillStyle = bg;
        ctx.beginPath(); ctx.arc(bx, 34, 48, 0, Math.PI * 2); ctx.fill();
      });
    }

    this._drawEye(ctx, -eyeSep, eyeY, eyeHW, eyeHH, sim.expression, sim.spEyeOpen.x, sim.spPupil.x, sim.dizzyPhase, true, sim.spGazeX.x, sim.spGazeY.x);
    this._drawEye(ctx,  eyeSep, eyeY, eyeHW, eyeHH, sim.expression, sim.spEyeOpen.x, sim.spPupil.x, sim.dizzyPhase, false, sim.spGazeX.x, sim.spGazeY.x);

    // Special expression accents
    if (sim.expression === 'Panic') {
      ctx.strokeStyle = '#fff5dc'; ctx.lineWidth = 7; ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-eyeSep - 26, -82); ctx.lineTo(-eyeSep + 24, -98);
      ctx.moveTo( eyeSep - 24, -98); ctx.lineTo( eyeSep + 26, -82);
      ctx.stroke();
    } else if (sim.expression === 'Eureka') {
      const pulse = 0.85 + 0.15 * Math.sin(t * 10);
      ctx.strokeStyle = '#fff8dc'; ctx.lineWidth = 5; ctx.lineCap = 'round';
      ctx.shadowColor = '#ffb84a'; ctx.shadowBlur = 18;
      ctx.beginPath();
      ctx.moveTo(92 - 18 * pulse, -118); ctx.lineTo(92 + 18 * pulse, -118);
      ctx.moveTo(92, -118 - 18 * pulse); ctx.lineTo(92, -118 + 18 * pulse);
      ctx.stroke(); ctx.shadowBlur = 0;
    }

    // Minimalist mouth curve
    ctx.strokeStyle = '#fff4d6';
    ctx.lineWidth = 6.5;
    ctx.lineCap = 'round';
    ctx.shadowColor = 'rgba(255,176,74,0.55)';
    ctx.shadowBlur = 12;
    const sm = sim.spSmile.x;
    if (sim.expression === 'Yawn') {
      ctx.beginPath(); ctx.ellipse(0, 62, 16, 22, 0, 0, Math.PI * 2); ctx.stroke();
    } else if (sim.expression === 'Whistle') {
      ctx.beginPath(); ctx.arc(16, 58, 9, 0, Math.PI * 2); ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.moveTo(-22, 54);
      ctx.quadraticCurveTo(0, 54 + sm * 26, 22, 54);
      ctx.stroke();
    }
    ctx.restore();

    // Subtle floating heart/star particles on pet burst
    if (sim.petBurst > 0.05) {
      ctx.save();
      for (let i = 0; i < 6; i++) {
        const px = 120 + i * 48 + Math.sin(t * 3 + i) * 14;
        const py = 120 - (1 - sim.petBurst) * 75 - (i % 3) * 16;
        ctx.fillStyle = `rgba(255,212,130,${sim.petBurst * 0.8})`;
        ctx.beginPath(); ctx.arc(px, py, 4.5, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    }

    this.texture.needsUpdate = true;
  }
}
