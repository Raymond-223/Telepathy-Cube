// Faithful JS mirror of libs/pet_core (5-state FSM, 2nd-order springs, 450mA Halo budget, live telemetry override)
import { ACTIVITIES, DREAM_PRESETS, LIMITS } from './constants.js';

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

class Spring {
  constructor(x = 0) {
    this.x = x;
    this.v = 0;
  }
  step(target, k, c, dt) {
    const a = k * (target - this.x) - c * this.v;
    this.v += a * dt;
    this.x += this.v * dt;
    return this.x;
  }
}

export class PetSim {
  constructor(soundSynth) {
    this.sound = soundSynth;
    this.reset();
  }

  reset() {
    this.state = 'IdleLife';
    this.physReact = 'None';
    this.interact = 'None';
    this.sleepPhase = 'None';
    this.simTime = 0;
    this.frame = 0;
    this.stateTimer = 0;
    this.interactTimer = 0;
    this.sleepTimer = 0;
    this.activityTimer = 0;
    this.activityIdx = 0;
    this.activityProgress = 0;
    this.dreamIdx = 3; // Start dream showcase on Aurora
    this.prevDreamIdx = 3;
    this.dreamFade = 1;
    this.dreamCycleTimer = 0;

    this.mood = { valence: 0.68, arousal: 0.36, energy: 0.88 };
    this.ambientLux = 180;
    this.timeScale = 1.0;

    this.overrides = {
      forceExpression: null,
      forceActivity: null,
      forceDream: null,
    };

    this.expression = 'Neutral';
    this.spGazeX = new Spring(0);
    this.spGazeY = new Spring(0);
    this.spEyeOpen = new Spring(1);
    this.spSmile = new Spring(0.38);
    this.spBlush = new Spring(0.08);
    this.spTilt = new Spring(0);
    this.spSquashX = new Spring(1);
    this.spSquashY = new Spring(1);
    this.spPupil = new Spring(1);

    this.yawDeg = 0;
    this.pitchDeg = LIMITS.companionPitchDeg;
    this.yawVel = 0;
    this.pitchVel = 0;
    this.targetYaw = 0;
    this.targetPitch = LIMITS.companionPitchDeg;
    this.torqueRatio = 1.0;
    this.complianceActive = false;
    this.stallProtected = false;
    this.externalTwistActive = false;
    this.externalTwistYaw = 0;
    this.externalTwistPitch = LIMITS.companionPitchDeg;
    this.twistReleaseTimer = 0;

    this.userBearingX = 0;
    this.userBearingY = 0;
    this.touchDown = false;
    this.touchHoldS = 0;
    this.upsideDown = false;
    this.purrTimer = 0;
    this.blinkTimer = 2.8;
    this.blinkPhase = 0;
    this.blinking = false;
    this.dizzyPhase = 0;
    this.petBurst = 0;

    this.haloPhase = 0;
    this.haloCurR = 255;
    this.haloCurG = 184;
    this.haloCurB = 96;
    this.haloCurI = 0.56;
    this.haloAccentAngle = 0;
    this.halo = {
      pixels: Array.from({ length: 16 }, () => ({ r: 255, g: 184, b: 96 })),
      rawMa: 0,
      estMa: 0,
      scale: 1,
      avgRgb: { r: 255, g: 184, b: 96 },
    };

    // Live WebSocket override mode (from sim_desktop.exe)
    this.liveActive = false;
    this.liveSnap = null;
    this.liveLastMs = 0;
  }

  ingestLiveSnapshot(snap) {
    this.liveSnap = snap;
    this.liveLastMs = performance.now();
    this.liveActive = true;
  }

  clearLive() {
    this.liveActive = false;
    this.liveSnap = null;
  }

  triggerPetPulse() {
    if (this.state === 'PhysReact') return;
    if (this.state === 'Sleep' || this.state === 'Dream') {
      this.mood.valence = Math.min(1, this.mood.valence + 0.08);
      this.petBurst = 1.0;
      this.sound?.play('purr');
      return;
    }
    this.state = 'Interact';
    this.interact = 'PetPat';
    this.interactTimer = 2.1;
    this.petBurst = 1.0;
    this.spSquashX.v += 1.8;
    this.spSquashY.v -= 1.5;
    this.sound?.play('purr');
  }

  triggerShake() {
    this.state = 'PhysReact';
    this.physReact = 'ShakeDizzy';
    this.stateTimer = 3.2;
    this.sleepPhase = 'None';
    this.interact = 'None';
    this.spSquashX.v += 2.4;
    this.spSquashY.v -= 2.4;
    this.sound?.play('dizzy');
  }

  setUpsideDown(flag) {
    if (flag && !this.upsideDown) {
      this.state = 'PhysReact';
      this.physReact = 'UpsideDownPanic';
      this.stateTimer = 0;
      this.sound?.play('panic');
    } else if (!flag && this.upsideDown) {
      this.state = 'PhysReact';
      this.physReact = 'RightedRelief';
      this.stateTimer = 1.8;
      this.sound?.play('relief');
    }
    this.upsideDown = flag;
  }

  triggerSleepNow() {
    if (this.state === 'PhysReact') return;
    this.state = 'Sleep';
    this.sleepPhase = 'Yawning';
    this.sleepTimer = 0;
    this.sound?.play('yawn');
  }

  triggerDream(idx) {
    this.overrides.forceDream = idx;
    this.prevDreamIdx = this.dreamIdx;
    this.dreamIdx = idx;
    this.dreamFade = 0;
    this.state = 'Dream';
    this.sleepPhase = 'Sleeping';
    this.sound?.play('chirp');
  }

  triggerActivity(idx) {
    this.overrides.forceActivity = idx;
    this.overrides.forceDream = null;
    this.overrides.forceExpression = null;
    this.activityIdx = idx;
    this.activityProgress = 0;
    this.activityTimer = 0;
    if (this.state !== 'PhysReact') {
      this.state = 'IdleLife';
      this.sleepPhase = 'None';
      this.interact = 'None';
    }
    this.sound?.play('switch');
  }

  triggerWake() {
    this.overrides.forceDream = null;
    this.state = 'Interact';
    this.sleepPhase = 'None';
    this.interact = 'GreetApproach';
    this.interactTimer = 2.0;
    this.mood.energy = Math.max(this.mood.energy, 0.55);
    this.ambientLux = Math.max(this.ambientLux, 140);
    this.sound?.play('greet');
  }

  setExternalTwist(active, yawDeg = 0, pitchDeg = LIMITS.companionPitchDeg) {
    if (active && !this.externalTwistActive) {
      this.complianceActive = true;
      this.twistReleaseTimer = 0.55;
      if (this.state === 'IdleLife' || this.state === 'Interact') {
        this.state = 'Interact';
        this.interact = 'HeadTwistYield';
        this.interactTimer = 2.0;
        this.sound?.play('confused');
      }
    }
    this.externalTwistActive = active;
    this.externalTwistYaw = clamp(yawDeg, LIMITS.yawSoftMin, LIMITS.yawSoftMax);
    this.externalTwistPitch = clamp(pitchDeg, LIMITS.pitchSoftMin, LIMITS.pitchSoftMax);
  }

  _stepScurve(target, pos, vel, maxSpd, maxAcc, dt) {
    const err = target - pos;
    const absErr = Math.abs(err);
    let desiredSpd = Math.min(maxSpd, Math.sqrt(Math.max(0, 2 * maxAcc * absErr)));
    if (absErr < 2.0) desiredSpd = Math.min(desiredSpd, absErr * 6.5);
    const desiredVel = err >= 0 ? desiredSpd : -desiredSpd;
    const dv = clamp(desiredVel - vel, -maxAcc * dt, maxAcc * dt);
    vel += dv;
    pos += vel * dt;
    if (Math.abs(target - pos) < 0.02 && Math.abs(vel) < 0.1) {
      pos = target;
      vel = 0;
    }
    return [pos, vel];
  }

  _enforceHaloBudget(pixels) {
    let activeMa = 0;
    for (let i = 0; i < pixels.length; i++) {
      activeMa += ((pixels[i].r + pixels[i].g + pixels[i].b) / 255) * LIMITS.ledMaxChannelMa;
    }
    const rawTotal = LIMITS.haloQuiescentMa + activeMa;
    const maxActive = LIMITS.haloBudgetMa - LIMITS.haloQuiescentMa;
    let scale = 1.0;
    if (activeMa > maxActive && activeMa > 1e-4) {
      scale = clamp(maxActive / activeMa, 0, 1);
      for (let i = 0; i < pixels.length; i++) {
        pixels[i].r = Math.floor(pixels[i].r * scale);
        pixels[i].g = Math.floor(pixels[i].g * scale);
        pixels[i].b = Math.floor(pixels[i].b * scale);
      }
    }
    let estActive = 0;
    let sr = 0, sg = 0, sb = 0;
    for (let i = 0; i < pixels.length; i++) {
      estActive += ((pixels[i].r + pixels[i].g + pixels[i].b) / 255) * LIMITS.ledMaxChannelMa;
      sr += pixels[i].r; sg += pixels[i].g; sb += pixels[i].b;
    }
    this.halo.rawMa = rawTotal;
    this.halo.estMa = LIMITS.haloQuiescentMa + estActive;
    this.halo.scale = scale;
    this.halo.avgRgb = {
      r: Math.round(sr / 16),
      g: Math.round(sg / 16),
      b: Math.round(sb / 16),
    };
  }

  _expressionTarget(expr) {
    switch (expr) {
      case 'Happy':         return { open: 1.0, smile: 0.92, blush: 0.56, tilt: 0.0, pupil: 1.0 };
      case 'ContentSquint': return { open: 0.45, smile: 0.88, blush: 0.72, tilt: 0.0, pupil: 1.0 };
      case 'Curious':       return { open: 1.15, smile: 0.42, blush: 0.14, tilt: 0.16, pupil: 1.12 };
      case 'Sleepy':        return { open: 0.46, smile: 0.18, blush: 0.10, tilt: -0.05, pupil: 0.9 };
      case 'Yawn':          return { open: 0.25, smile: -0.2, blush: 0.12, tilt: 0.0, pupil: 0.8 };
      case 'ClosedSleep':   return { open: 0.0, smile: 0.24, blush: 0.16, tilt: 0.0, pupil: 1.0 };
      case 'Dizzy':         return { open: 1.0, smile: -0.25, blush: 0.35, tilt: 0.0, pupil: 1.0 };
      case 'Panic':         return { open: 1.24, smile: -0.45, blush: 0.10, tilt: 0.0, pupil: 0.65 };
      case 'Relief':        return { open: 0.78, smile: 0.62, blush: 0.30, tilt: 0.0, pupil: 1.0 };
      case 'Confused':      return { open: 0.95, smile: -0.10, blush: 0.22, tilt: 0.22, pupil: 1.0 };
      case 'Shy':           return { open: 0.85, smile: 0.52, blush: 0.78, tilt: -0.10, pupil: 1.0 };
      case 'Eureka':        return { open: 1.20, smile: 0.75, blush: 0.42, tilt: 0.08, pupil: 1.18 };
      case 'Playful':       return { open: 1.08, smile: 0.72, blush: 0.38, tilt: 0.12, pupil: 1.05 };
      case 'Focused':       return { open: 0.90, smile: 0.28, blush: 0.08, tilt: -0.06, pupil: 0.95 };
      case 'Whistle':       return { open: 0.88, smile: 0.15, blush: 0.24, tilt: 0.10, pupil: 0.92 };
      default:              return { open: 1.0, smile: 0.36, blush: 0.08, tilt: 0.0, pupil: 1.0 };
    }
  }

  _updateHalo(dt, sceneTint = null) {
    this.haloPhase += dt;
    let tr = 255, tg = 186, tb = 92, ti = 0.56, breathHz = 0.24, focus = 0.32;

    if (this.state === 'PhysReact') {
      if (this.physReact === 'ShakeDizzy') {
        tr = 255; tg = 198; tb = 88; ti = 0.82; breathHz = 2.6; focus = 0.75;
      } else if (this.physReact === 'UpsideDownPanic') {
        tr = 255; tg = 98; tb = 58; ti = 0.92; breathHz = 3.2; focus = 0.15;
      } else {
        tr = 255; tg = 196; tb = 116; ti = 0.52; breathHz = 0.45; focus = 0.25;
      }
    } else if (this.state === 'Sleep') {
      tr = 255; tg = 148; tb = 62; ti = this.sleepPhase === 'Yawning' ? 0.36 : 0.26;
      breathHz = 0.14; focus = 0.18;
    } else if (this.state === 'Dream') {
      const p0 = DREAM_PRESETS[this.prevDreamIdx];
      const p1 = DREAM_PRESETS[this.dreamIdx];
      const k = this.dreamFade;
      tr = p0.halo[0] + (p1.halo[0] - p0.halo[0]) * k;
      tg = p0.halo[1] + (p1.halo[1] - p0.halo[1]) * k;
      tb = p0.halo[2] + (p1.halo[2] - p0.halo[2]) * k;
      ti = 0.58; breathHz = 0.14; focus = 0.45;
    } else if (this.state === 'Interact') {
      if (this.interact === 'PetPat' || this.interact === 'PetStroke') {
        tr = 255; tg = 188; tb = 92; ti = 0.92; breathHz = 0.55; focus = 0.28;
      } else if (this.interact === 'HeadTwistYield' || this.interact === 'HeadTwistLookback') {
        tr = 255; tg = 172; tb = 106; ti = 0.68; breathHz = 0.75; focus = 0.60;
      } else {
        tr = 255; tg = 196; tb = 114; ti = 0.70; breathHz = 0.42; focus = 0.52;
      }
    } else {
      const actTint = ACTIVITIES[this.activityIdx].tint;
      tr = actTint[0]; tg = actTint[1]; tb = actTint[2]; ti = 0.60;
      if (sceneTint) {
        tr = tr * 0.72 + sceneTint[0] * 0.28;
        tg = tg * 0.72 + sceneTint[1] * 0.28;
        tb = tb * 0.72 + sceneTint[2] * 0.28;
      }
    }

    if (this.petBurst > 0.01) {
      ti = Math.min(1.0, ti + this.petBurst * 0.45);
      this.petBurst = Math.max(0, this.petBurst - dt * 1.4);
    }

    const blend = clamp(dt * 4.0, 0, 1);
    this.haloCurR += (tr - this.haloCurR) * blend;
    this.haloCurG += (tg - this.haloCurG) * blend;
    this.haloCurB += (tb - this.haloCurB) * blend;
    this.haloCurI += (ti - this.haloCurI) * blend;

    let targetAngle = (this.yawDeg * Math.PI / 180) * 0.65 + this.userBearingX * 0.45;
    if (this.state === 'PhysReact' && this.physReact === 'ShakeDizzy') targetAngle = this.haloPhase * 6.5;
    else if (this.state === 'Dream') targetAngle = this.haloPhase * 0.42;

    let da = targetAngle - this.haloAccentAngle;
    while (da > Math.PI) da -= Math.PI * 2;
    while (da < -Math.PI) da += Math.PI * 2;
    this.haloAccentAngle += da * clamp(dt * 5.0, 0, 1);

    const breath = 0.80 + 0.20 * Math.sin(this.haloPhase * Math.PI * 2 * breathHz);
    const pixels = this.halo.pixels;
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const lobe = 0.5 + 0.5 * Math.cos(a - this.haloAccentAngle);
      const dw = (1 - focus) + focus * (0.45 + 0.85 * lobe * lobe);
      const k = clamp(this.haloCurI * breath * dw, 0, 1.25);
      pixels[i].r = clamp(Math.round(this.haloCurR * k), 0, 255);
      pixels[i].g = clamp(Math.round(this.haloCurG * k), 0, 255);
      pixels[i].b = clamp(Math.round(this.haloCurB * k), 0, 255);
    }
    this._enforceHaloBudget(pixels);
  }

  tick(rawDt, sceneTint = null) {
    // Auto fall back to local simulation if live telemetry hasn't arrived in 2.5s
    if (this.liveActive && performance.now() - this.liveLastMs > 2500) {
      this.liveActive = false;
    }

    if (this.liveActive && this.liveSnap) {
      const s = this.liveSnap;
      this.frame = s.frame ?? this.frame;
      this.simTime = s.t ?? this.simTime;
      this.state = s.state ?? this.state;
      this.expression = s.expr ?? this.expression;
      const ai = ACTIVITIES.findIndex((a) => a.id === s.activity);
      if (ai >= 0) this.activityIdx = ai;
      this.activityProgress = s.act_prog ?? 0;
      const di = DREAM_PRESETS.findIndex((d) => d.id === s.dream);
      if (di >= 0) this.dreamIdx = di;
      const pdi = DREAM_PRESETS.findIndex((d) => d.id === s.prev_dream);
      if (pdi >= 0) this.prevDreamIdx = pdi;
      this.dreamFade = s.dream_fade ?? 1;
      if (s.mood) this.mood = { ...s.mood };
      if (s.motion) {
        this.yawDeg = s.motion.yaw ?? 0;
        this.pitchDeg = s.motion.pitch ?? 7;
        this.spTilt.x = s.motion.tilt ?? 0;
        this.complianceActive = Boolean(s.motion.compliance);
        this.stallProtected = Boolean(s.motion.stall);
        this.torqueRatio = this.stallProtected ? 0 : (this.complianceActive ? 0.12 : 1.0);
      }
      if (s.pose) {
        this.spEyeOpen.x = s.pose.eye_open ?? 1;
        this.spGazeX.x = s.pose.gaze_x ?? 0;
        this.spGazeY.x = s.pose.gaze_y ?? 0;
      }
      if (s.halo) {
        this.haloCurR = s.halo.r ?? 255;
        this.haloCurG = s.halo.g ?? 186;
        this.haloCurB = s.halo.b ?? 92;
        this.halo.rawMa = s.halo.raw_ma ?? 0;
        this.halo.estMa = s.halo.est_ma ?? 0;
        this.halo.scale = s.halo.scale ?? 1;
        this.halo.avgRgb = { r: s.halo.r ?? 0, g: s.halo.g ?? 0, b: s.halo.b ?? 0 };
        for (let i = 0; i < 16; i++) {
          const lobe = 0.72 + 0.28 * Math.cos((i / 16) * Math.PI * 2 - this.yawDeg * 0.02);
          this.halo.pixels[i] = {
            r: Math.min(255, Math.round(this.halo.avgRgb.r * lobe)),
            g: Math.min(255, Math.round(this.halo.avgRgb.g * lobe)),
            b: Math.min(255, Math.round(this.halo.avgRgb.b * lobe)),
          };
        }
      }
      this.ambientLux = s.lux ?? this.ambientLux;
      return;
    }

    const total = clamp(rawDt, 0, 0.08) * this.timeScale;
    const steps = Math.max(1, Math.min(60, Math.ceil(total / 0.02)));
    const dt = total / steps;

    for (let k = 0; k < steps; k++) {
      this.simTime += dt;
      this.dreamFade = Math.min(1, this.dreamFade + dt * 0.5);

      let gxT = this.userBearingX * 0.45;
      let gyT = -this.userBearingY * 0.28;
      let expr = 'Neutral';

      if (this.state === 'PhysReact') {
        if (this.physReact === 'ShakeDizzy') {
          this.stateTimer -= dt;
          this.dizzyPhase += dt * 7.5;
          expr = 'Dizzy';
          gxT = Math.sin(this.simTime * 6.5) * 0.25;
          this.targetYaw = Math.sin(this.simTime * 7.0) * 18;
          this.targetPitch = 2 + Math.cos(this.simTime * 5.0) * 6;
          if (this.stateTimer <= 0) {
            this.physReact = 'RightedRelief';
            this.stateTimer = 1.8;
            this.sound?.play('relief');
          }
        } else if (this.physReact === 'UpsideDownPanic') {
          expr = 'Panic';
          gxT = Math.sin(this.simTime * 14) * 0.28;
          gyT = -0.35;
          this.targetYaw = Math.sin(this.simTime * 10) * 15;
          this.targetPitch = -6;
        } else {
          this.stateTimer -= dt;
          expr = 'Relief';
          this.targetYaw = 0;
          this.targetPitch = LIMITS.companionPitchDeg;
          if (this.stateTimer <= 0) {
            this.physReact = 'None';
            this.state = 'IdleLife';
          }
        }
      } else if (this.state === 'Sleep' || this.state === 'Dream') {
        this.sleepTimer += dt;
        this.mood.energy = Math.min(1, this.mood.energy + 0.012 * dt);
        this.mood.arousal = Math.max(0.08, this.mood.arousal - 0.08 * dt);
        if (this.overrides.forceDream === null && this.ambientLux >= LIMITS.brightWakeLux && this.mood.energy > 0.25) {
          this.triggerWake();
        } else if (this.state === 'Sleep') {
          if (this.sleepPhase === 'Yawning') {
            expr = 'Yawn';
            const u = clamp(this.sleepTimer / LIMITS.yawnDurationS, 0, 1);
            this.targetYaw = 0;
            this.targetPitch = LIMITS.companionPitchDeg + (LIMITS.sleepDroopPitchDeg - LIMITS.companionPitchDeg) * u;
            if (this.sleepTimer >= LIMITS.yawnDurationS) {
              this.sleepPhase = 'Sleeping';
              this.sleepTimer = 0;
            }
          } else {
            expr = 'ClosedSleep';
            this.targetYaw = 0;
            this.targetPitch = LIMITS.sleepDroopPitchDeg;
            if (this.sleepTimer >= LIMITS.sleepBeforeDreamS) {
              this.state = 'Dream';
              this.prevDreamIdx = this.dreamIdx;
              this.dreamIdx = this.overrides.forceDream ?? ((this.dreamIdx + 1) % DREAM_PRESETS.length);
              this.dreamFade = 0;
            }
          }
        } else {
          expr = 'ClosedSleep';
          this.targetYaw = Math.sin(this.simTime * 0.25) * 6;
          this.targetPitch = LIMITS.sleepDroopPitchDeg;
          this.dreamCycleTimer += dt;
          if (this.overrides.forceDream === null && this.dreamCycleTimer > 16) {
            this.dreamCycleTimer = 0;
            this.prevDreamIdx = this.dreamIdx;
            this.dreamIdx = (this.dreamIdx + 1) % DREAM_PRESETS.length;
            this.dreamFade = 0;
          }
        }
      } else if (this.state === 'Interact') {
        this.mood.valence = Math.min(1, this.mood.valence + dt * 0.14);
        if (this.touchDown) {
          this.touchHoldS += dt;
          this.interact = this.touchHoldS > 0.35 ? 'PetStroke' : 'PetPat';
          this.interactTimer = 1.4;
          this.purrTimer -= dt;
          if (this.purrTimer <= 0) {
            this.purrTimer = 1.3;
            this.sound?.play('purr');
          }
        } else {
          this.touchHoldS = 0;
          this.interactTimer -= dt;
        }
        if (this.interact === 'PetPat' || this.interact === 'PetStroke') {
          expr = 'ContentSquint';
          this.targetYaw = this.userBearingX * 22;
          this.targetPitch = LIMITS.petNuzzlePitchDeg + Math.sin(this.simTime * 2.8) * 2.2;
        } else if (this.interact === 'HeadTwistYield') {
          expr = 'Confused';
          gxT = clamp(this.yawDeg / 60, -0.7, 0.7);
        } else if (this.interact === 'HeadTwistLookback') {
          expr = 'Shy';
          this.targetYaw = this.userBearingX * 24;
          this.targetPitch = LIMITS.companionPitchDeg + 4;
        } else {
          expr = 'Happy';
          this.targetYaw = this.userBearingX * 32;
          this.targetPitch = LIMITS.companionPitchDeg + 5.5;
        }
        if (this.interactTimer <= 0 && !this.touchDown && !this.complianceActive) {
          this.state = 'IdleLife';
          this.interact = 'None';
        }
      } else {
        // IdleLife autonomous 9 activities
        if (this.overrides.forceActivity === null && this.ambientLux < LIMITS.darkLux) {
          this.triggerSleepNow();
        } else {
          this.mood.energy = Math.max(0.08, this.mood.energy - 0.0022 * dt);
          const dur = 11.0;
          this.activityTimer += dt;
          this.activityProgress = clamp(this.activityTimer / dur, 0, 1);
          const actId = ACTIVITIES[this.activityIdx].id;

          if (actId === 'StarCatch') {
            expr = 'Happy';
            gxT = Math.sin(this.simTime * 1.4) * 0.42;
            gyT = -0.25 + Math.cos(this.simTime * 2.1) * 0.16;
            this.targetYaw = Math.sin(this.simTime * 0.85) * 20;
            this.targetPitch = 12 + Math.sin(this.simTime * 1.4) * 5;
          } else if (actId === 'Sculpt' || actId === 'Paint') {
            expr = 'Focused';
            gxT = Math.sin(this.simTime * 2.2) * 0.25;
            gyT = 0.22;
            this.targetYaw = Math.sin(this.simTime * 0.6) * 14;
            this.targetPitch = 3.5;
          } else if (actId === 'Plant') {
            expr = 'Playful';
            gxT = Math.sin(this.simTime * 0.9) * 0.18;
            gyT = 0.25;
            this.targetYaw = Math.sin(this.simTime * 0.45) * 10;
            this.targetPitch = 4.5;
          } else if (actId === 'Read') {
            expr = 'Focused';
            gxT = -0.25 + ((this.simTime * 0.8) % 1) * 0.5;
            gyT = 0.22;
            this.targetYaw = 0;
            this.targetPitch = 2.5;
          } else if (actId === 'Fish') {
            expr = 'Curious';
            gxT = 0.25 + Math.sin(this.simTime * 0.7) * 0.1;
            gyT = 0.16;
            this.targetYaw = 12 + Math.sin(this.simTime * 0.4) * 6;
            this.targetPitch = 5;
          } else if (actId === 'Bubbles') {
            expr = 'Happy';
            gxT = Math.sin(this.simTime * 1.1) * 0.35;
            gyT = -0.18;
            this.targetYaw = Math.sin(this.simTime * 0.6) * 18;
            this.targetPitch = 11;
          } else if (actId === 'Nap') {
            expr = 'Sleepy';
            this.targetYaw = Math.sin(this.simTime * 0.3) * 4;
            this.targetPitch = -2.5;
          } else {
            expr = 'Neutral';
            gxT = Math.sin(this.simTime * 0.4) * 0.35 + this.userBearingX * 0.35;
            gyT = -0.05 + Math.cos(this.simTime * 0.32) * 0.12;
            this.targetYaw = Math.sin(this.simTime * 0.38) * 16 + this.userBearingX * 14;
            this.targetPitch = LIMITS.companionPitchDeg + Math.sin(this.simTime * 0.5) * 2.5;
          }

          if (this.activityTimer >= dur) {
            this.activityTimer = 0;
            if (this.overrides.forceActivity === null) {
              this.activityIdx = (this.activityIdx + 1) % ACTIVITIES.length;
            }
          }
        }
      }

      if (this.overrides.forceExpression) expr = this.overrides.forceExpression;
      this.expression = expr;

      // Blinking
      if (expr === 'ClosedSleep' || expr === 'ContentSquint' || expr === 'Dizzy') {
        this.blinking = false;
      } else if (this.blinking) {
        this.blinkPhase += dt;
        if (this.blinkPhase >= 0.19) {
          this.blinking = false;
          this.blinkTimer = 2.6 + Math.random() * 3.4;
        }
      } else {
        this.blinkTimer -= dt;
        if (this.blinkTimer <= 0) {
          this.blinking = true;
          this.blinkPhase = 0;
        }
      }

      const et = this._expressionTarget(expr);
      let eyeOpenT = et.open;
      if (this.blinking) eyeOpenT *= 1 - Math.sin((this.blinkPhase / 0.19) * Math.PI) * 0.94;

      this.spGazeX.step(gxT, 95, 15.5, dt);
      this.spGazeY.step(gyT, 95, 15.5, dt);
      this.spEyeOpen.step(eyeOpenT, 95, 14.8, dt);
      this.spSmile.step(et.smile, 68, 13.5, dt);
      this.spBlush.step(et.blush, 48, 13.5, dt);
      this.spTilt.step(et.tilt, 68, 13.5, dt);
      this.spSquashX.step(1.0, 150, 14.0, dt);
      this.spSquashY.step(1.0, 150, 14.0, dt);
      this.spPupil.step(et.pupil, 68, 13.5, dt);

      // Motion kinematics with bidirectional compliance yielding
      if (this.externalTwistActive) {
        this.complianceActive = true;
        this.twistReleaseTimer = 0.55;
        this.torqueRatio = 0.12;
        const ft = clamp(dt * 14, 0, 1);
        this.yawDeg += (this.externalTwistYaw - this.yawDeg) * ft;
        this.pitchDeg += (this.externalTwistPitch - this.pitchDeg) * ft;
        this.yawVel = 0; this.pitchVel = 0;
      } else if (this.complianceActive) {
        this.twistReleaseTimer -= dt;
        this.torqueRatio = 0.12;
        if (this.twistReleaseTimer <= 0) {
          this.complianceActive = false;
          this.torqueRatio = 1.0;
          if (this.interact === 'HeadTwistYield') {
            this.interact = 'HeadTwistLookback';
            this.interactTimer = 1.6;
            this.sound?.play('chirp');
          }
        }
      } else {
        this.torqueRatio = 1.0;
        const sy = clamp(this.targetYaw, LIMITS.yawSoftMin, LIMITS.yawSoftMax);
        const sp = clamp(this.targetPitch, LIMITS.pitchSoftMin, LIMITS.pitchSoftMax);
        [this.yawDeg, this.yawVel] = this._stepScurve(sy, this.yawDeg, this.yawVel, LIMITS.maxYawSpeed, LIMITS.maxYawAccel, dt);
        [this.pitchDeg, this.pitchVel] = this._stepScurve(sp, this.pitchDeg, this.pitchVel, LIMITS.maxPitchSpeed, LIMITS.maxPitchAccel, dt);
      }

      this._updateHalo(dt, sceneTint);
    }
    this.frame++;
  }
}
