// Custom GLSL shaders & procedural CanvasTexture generators for the 8 AAA 3D scenes
// Tuned for Three.js r174 (ACESFilmic + UnrealBloomPass + OutputPass) and AMD Radeon 780M perf.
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

// =============================================================================
// Shared GLSL Noise Helpers
// =============================================================================
const GLSL_NOISE = /* glsl */ `
  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }
  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }
  float fbm3(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
    for (int i = 0; i < 3; i++) {
      v += a * vnoise(p);
      p = rot * p * 2.04 + vec2(13.7, 7.1);
      a *= 0.5;
    }
    return v;
  }
  float fbm4(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
    for (int i = 0; i < 4; i++) {
      v += a * vnoise(p);
      p = rot * p * 2.03 + vec2(19.3, 11.9);
      a *= 0.5;
    }
    return v;
  }
`;

// =============================================================================
// 1. Atmospheric Sky Gradient Dome Shader
// =============================================================================
export function createSkyGradientShader(topHex, midHex, botHex, horizonPow = 2.6, glowDir = [0, 0.25, -1], glowHex = 0x000000, glowPower = 6.0) {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uTop: { value: new THREE.Color(topHex) },
      uMid: { value: new THREE.Color(midHex) },
      uBot: { value: new THREE.Color(botHex) },
      uPow: { value: horizonPow },
      uGlowDir: { value: new THREE.Vector3(...glowDir).normalize() },
      uGlowCol: { value: new THREE.Color(glowHex) },
      uGlowPow: { value: glowPower },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uTop;
      uniform vec3 uMid;
      uniform vec3 uBot;
      uniform float uPow;
      uniform vec3 uGlowDir;
      uniform vec3 uGlowCol;
      uniform float uGlowPow;
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        float h = clamp(d.y * 0.5 + 0.5, 0.0, 1.0);
        float up = clamp(d.y, 0.0, 1.0);
        vec3 col = mix(uBot, uMid, smoothstep(0.32, 0.54, h));
        col = mix(col, uTop, pow(clamp(up, 0.0001, 1.0), 1.0 / max(uPow, 0.5)));
        float sunDot = max(dot(d, uGlowDir), 0.0);
        col += uGlowCol * pow(sunDot, uGlowPow) * 0.55;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

// =============================================================================
// 2. Orbital Earth Surface Shader (day/night terminator + ocean spec + clouds)
// =============================================================================
export function createEarthSurfaceShader(earthTexture, sunDir = [-0.62, 0.42, -0.35]) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: earthTexture },
      uSunDir: { value: new THREE.Vector3(...sunDir).normalize() },
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      ${GLSL_NOISE}
      uniform sampler2D uMap;
      uniform vec3 uSunDir;
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;
      void main() {
        vec3 N = normalize(vWorldNormal);
        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 L = normalize(uSunDir);
        vec3 tex = texture2D(uMap, vUv).rgb;
        float ndl = dot(N, L);
        float day = smoothstep(-0.18, 0.35, ndl);
        float twilight = exp(-pow((ndl + 0.02) * 5.0, 2.0));

        // Swirling subtle cloud drift
        float c = fbm3(vec2(vUv.x * 14.0 + uTime * 0.006, vUv.y * 7.0));
        float cloud = smoothstep(0.50, 0.78, c) * 0.52;
        vec3 albedo = mix(tex, vec3(0.92, 0.96, 1.0), cloud);

        // Day lit Earth + night blue-ambient & warm city light clusters
        vec3 lit = albedo * (0.10 + 1.12 * max(ndl, 0.0));
        vec3 night = tex * vec3(0.08, 0.16, 0.32);
        float cityMask = smoothstep(0.28, 0.55, tex.r - tex.b * 0.4) * (1.0 - day) * (1.0 - cloud * 0.8);
        night += vec3(1.15, 0.76, 0.34) * cityMask * 0.85;

        vec3 col = mix(night, lit, day);
        // Ocean specular glint
        vec3 H = normalize(L + V);
        float spec = pow(max(dot(N, H), 0.0), 42.0) * day * (1.0 - cloud);
        col += vec3(0.55, 0.82, 1.0) * spec * 0.38;
        // Sunset rim scattering band along terminator
        col += vec3(0.32, 0.58, 1.0) * twilight * 0.16;
        // Soft orbital Fresnel atmospheric haze across limb
        float fres = pow(clamp(1.0 - max(dot(N, V), 0.0), 0.0001, 1.0), 3.4);
        col += vec3(0.28, 0.68, 1.0) * fres * (0.35 + 0.75 * smoothstep(-0.35, 0.4, ndl));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

// =============================================================================
// 3. Orbital Fresnel Rayleigh Atmosphere Rim Halo Shell
// =============================================================================
export function createAtmosphereHaloShader(colorHex = 0x3b9eff, sunDir = [-0.62, 0.42, -0.35]) {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uSunDir: { value: new THREE.Vector3(...sunDir).normalize() },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vNormal = normalize(mat3(modelMatrix) * normal);
        vViewDir = normalize(cameraPosition - wp.xyz);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform vec3 uSunDir;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        // BackSide normal points away from center; dot(-N, V) approaches 0 at edge
        float rim = 1.0 - clamp(dot(-vNormal, vViewDir), 0.0, 1.0);
        float glow = pow(clamp(rim, 0.0001, 1.0), 4.2);
        float sunSide = 0.25 + 0.75 * smoothstep(-0.35, 0.55, dot(vNormal, uSunDir));
        float alpha = glow * sunSide * 0.95;
        gl_FragColor = vec4(uColor * (0.9 + 0.65 * glow) * alpha, alpha);
      }
    `,
  });
}

// =============================================================================
// 4. Orbital Sun Flare Shader
// =============================================================================
export function createSunFlareShader() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vUv;
      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float r = length(p);
        float core = exp(-r * r * 28.0);
        float halo = exp(-r * 3.8) * 0.65;
        float streakH = exp(-abs(p.y) * 22.0) * exp(-abs(p.x) * 1.9) * 0.55;
        float streakV = exp(-abs(p.x) * 26.0) * exp(-abs(p.y) * 2.8) * 0.26;
        float pulse = 0.94 + 0.06 * sin(uTime * 1.4);
        vec3 col = (vec3(1.15, 0.98, 0.85) * core + vec3(0.45, 0.76, 1.1) * (halo + streakH + streakV)) * pulse;
        float a = clamp(core + halo + streakH + streakV, 0.0, 1.0);
        gl_FragColor = vec4(col, a);
      }
    `,
  });
}

// =============================================================================
// 5. Silky Dual-Layer Aurora Borealis Curtain Shader (ZERO vertical stripe noise)
// =============================================================================
export function createAuroraCurtainShader(primaryHex = 0x22f2b4, secondaryHex = 0x4ca8ff, tipHex = 0x9b5cff, seed = 0.0) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uPrimary: { value: new THREE.Color(primaryHex) },
      uSecondary: { value: new THREE.Color(secondaryHex) },
      uTip: { value: new THREE.Color(tipHex) },
      uSeed: { value: seed },
      uIntensity: { value: 0.78 },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uSeed;
      varying vec2 vUv;
      varying float vFold;
      void main() {
        vUv = uv;
        vec3 p = position;
        float t = uTime * 0.22 + uSeed;
        float wave1 = sin(uv.x * 5.2 + t * 1.1) * 7.5;
        float wave2 = sin(uv.x * 11.4 - t * 0.75 + uSeed * 2.1) * 3.8;
        float wave3 = cos(uv.x * 2.8 + t * 0.45) * 9.0;
        p.z += (wave1 + wave2 + wave3) * (0.35 + 0.65 * uv.y);
        p.y += sin(uv.x * 6.0 + t * 0.5) * 2.2 * uv.y;
        vFold = 0.5 + 0.5 * sin(uv.x * 9.4 + t * 0.9);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      ${GLSL_NOISE}
      uniform float uTime;
      uniform vec3 uPrimary;
      uniform vec3 uSecondary;
      uniform vec3 uTip;
      uniform float uSeed;
      uniform float uIntensity;
      varying vec2 vUv;
      varying float vFold;
      void main() {
        float t = uTime * 0.14 + uSeed * 3.7;
        // Soft silky FBM domain-warped ribbons (low horizontal frequency -> NO harsh vertical bars!)
        float drift = fbm4(vec2(vUv.x * 3.2 - t * 0.42, vUv.y * 0.9 + t * 0.12));
        float flow = fbm3(vec2(vUv.x * 6.0 + drift * 1.65 + t * 0.28, vUv.y * 0.55 - t * 0.08));
        float silk = smoothstep(0.24, 0.86, flow * 0.7 + drift * 0.42);
        // Gentle broad shimmer curtain fold
        float veil = 0.68 + 0.32 * sin((vUv.x * 7.5 + drift * 2.4) * 1.0 + t * 1.2);
        float bottomEdge = smoothstep(0.0, 0.16, vUv.y);
        float topFade = pow(clamp(1.0 - smoothstep(0.18, 1.0, vUv.y), 0.0001, 1.0), 1.55);
        float sideFade = smoothstep(0.0, 0.14, vUv.x) * smoothstep(1.0, 0.86, vUv.x);

        // Spectral vertical gradient: luminous emerald bottom -> teal mid -> violet-indigo upper tip
        vec3 col = mix(uPrimary, uSecondary, smoothstep(0.12, 0.58, vUv.y + drift * 0.16));
        col = mix(col, uTip, smoothstep(0.46, 0.92, vUv.y));
        // Subtle lower emission ribbon edge
        float lowerBright = exp(-pow((vUv.y - 0.14) * 7.5, 2.0)) * 0.72;
        // Soft luminous silkiness tuned below bloom blowout threshold
        float alpha = (silk * veil + lowerBright * 0.58) * bottomEdge * topFade * sideFade * uIntensity;
        gl_FragColor = vec4(col * (0.58 + lowerBright * 0.50) * alpha, alpha);
      }
    `,
  });
}

// =============================================================================
// 6. Real-Time Raindrop & Condensation Trail Window Glass Shader (Cyber Tokyo)
// =============================================================================
export function createRainGlassShader() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uCyan: { value: new THREE.Color(0x38e4ff) },
      uMagenta: { value: new THREE.Color(0xff4fa3) },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      ${GLSL_NOISE}
      uniform float uTime;
      uniform vec3 uCyan;
      uniform vec3 uMagenta;
      varying vec2 vUv;

      float rainLayer(vec2 uv, float cols, float speed, float seed) {
        vec2 grid = vec2(cols, cols * 0.24);
        vec2 st = uv * grid;
        vec2 id = floor(st);
        float rnd = hash21(id + seed);
        float rnd2 = hash21(id * 1.7 + seed + 3.1);
        float t = uTime * speed * (0.75 + rnd * 0.6) + rnd * 12.0;

        vec2 gv = fract(st) - 0.5;
        float xOff = (rnd2 - 0.5) * 0.55;
        xOff += sin(uv.y * 18.0 + rnd * 6.28) * 0.08 * (0.4 + rnd);

        // Sliding droplet head (jerky stick-slip easing)
        float dropY = 0.42 - fract(t * 0.22 + rnd) * 0.92;
        vec2 dp = (gv - vec2(xOff, dropY)) * vec2(1.0, 2.2);
        float head = smoothstep(0.16, 0.02, length(dp));

        // Wet condensation trail behind droplet
        float inTrail = step(dropY, gv.y) * smoothstep(dropY + 0.52, dropY, gv.y);
        float trailW = smoothstep(0.065, 0.01, abs(gv.x - xOff));
        float bead = smoothstep(0.62, 0.95, sin(gv.y * 46.0 + rnd * 19.0)) * 0.5 + 0.5;
        float trail = inTrail * trailW * bead * 0.55;

        // Occasional static clinging micro-drops
        float staticDrop = smoothstep(0.11, 0.02, length((gv - vec2(-xOff * 0.7, rnd2 - 0.5)) * vec2(1.0, 1.35)));
        return clamp(head + trail + staticDrop * 0.45 * step(0.45, rnd), 0.0, 1.0);
      }

      void main() {
        float r1 = rainLayer(vUv, 26.0, 0.95, 1.1);
        float r2 = rainLayer(vUv, 44.0, 0.65, 7.7);
        float drops = max(r1, r2 * 0.72);

        // Subtle falling rain streak lines outside glass
        float streak = smoothstep(0.88, 0.99, sin((vUv.x * 160.0 + vUv.y * 18.0) + hash21(floor(vec2(vUv.x * 90.0, 0.0))) * 6.28));
        float streakEnv = vnoise(vec2(vUv.x * 38.0, vUv.y * 4.5 + uTime * 3.8));
        float streaks = streak * smoothstep(0.55, 0.95, streakEnv) * 0.22;

        // Fine edge condensation vignette framing the glass pane
        float edgeFog = pow(clamp(max(abs(vUv.x - 0.5) * 1.9, abs(vUv.y - 0.5) * 1.95), 0.0, 1.0), 3.0) * 0.20;

        // Subtle glassy raindrop refraction tinted cyan/magenta (zero milky fog blowout!)
        float mixNeon = smoothstep(0.15, 0.85, vUv.x + sin(vUv.y * 5.0 + uTime * 0.25) * 0.12);
        vec3 neon = mix(uCyan, uMagenta, mixNeon);
        vec3 col = neon * (drops * 0.52 + streaks * 0.42 + edgeFog * 0.20);
        col += vec3(0.88, 0.94, 1.0) * pow(clamp(drops, 0.0001, 1.0), 3.0) * 0.34;

        // Keep glass mostly crystal transparent so 3D skyscrapers shine through!
        float alpha = clamp(drops * 0.42 + streaks * 0.24 + edgeFog * 0.28, 0.0, 0.48);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

// =============================================================================
// 7. Billowing Cloud Sea Shader (Floating Sky Sanctuary)
// =============================================================================
export function createCloudSeaShader() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uSunCol: { value: new THREE.Color(0xffcf88) },
      uCloudTop: { value: new THREE.Color(0xfff0dc) },
      uCloudMid: { value: new THREE.Color(0xa694b8) },
      uCloudDeep: { value: new THREE.Color(0x3a385c) },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec2 vPos;
      void main() {
        vUv = uv;
        vPos = position.xy;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      ${GLSL_NOISE}
      uniform float uTime;
      uniform vec3 uSunCol;
      uniform vec3 uCloudTop;
      uniform vec3 uCloudMid;
      uniform vec3 uCloudDeep;
      varying vec2 vUv;
      varying vec2 vPos;
      void main() {
        vec2 p = vUv * 5.2 + vec2(uTime * 0.018, uTime * 0.011);
        float warp = fbm3(p * 0.72 - vec2(uTime * 0.012, 0.0));
        float h = fbm4(p + warp * 0.85);
        float hSun = fbm3(p + warp * 0.85 + vec2(0.06, -0.09));
        // Lit crest vs valley shadow gradient
        float lit = clamp((h - hSun) * 3.4 + 0.55, 0.0, 1.0);
        vec3 col = mix(uCloudDeep, uCloudMid, smoothstep(0.26, 0.62, h));
        col = mix(col, uCloudTop, smoothstep(0.55, 0.88, h) * (0.45 + 0.55 * lit));
        // Warm golden horizon rim scatter toward back sun (-Z => vUv.y == 1)
        float backGlow = smoothstep(0.25, 0.92, vUv.y);
        col += uSunCol * pow(clamp(h, 0.0001, 1.0), 1.8) * backGlow * 0.42;

        float dist = length(vUv - 0.5) * 2.0;
        float alpha = smoothstep(1.0, 0.35, dist) * (0.78 + 0.22 * smoothstep(0.22, 0.75, h));
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

// =============================================================================
// 8. Soft Feathered Volumetric God Ray / Lamp Cone Shader
// =============================================================================
export function createGodRayShader(colorHex = 0xffd288, opacity = 0.20, power = 1.6) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uOpacity: { value: opacity },
      uPower: { value: power },
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vNormal = normalize(mat3(modelMatrix) * normal);
        vViewDir = normalize(cameraPosition - wp.xyz);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uOpacity;
      uniform float uPower;
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        // Grazing edge fade so cylinder/cone volumetric beams never show hard geometry edges
        float ndv = abs(dot(normalize(vNormal), normalize(vViewDir)));
        float edge = pow(clamp(ndv, 0.0001, 1.0), uPower);
        float vertical = smoothstep(0.0, 0.32, vUv.y) * smoothstep(1.0, 0.12, vUv.y);
        float shimmer = 0.88 + 0.12 * sin(uTime * 0.9 + vUv.x * 12.56);
        float a = edge * vertical * uOpacity * shimmer;
        gl_FragColor = vec4(uColor * a, a);
      }
    `,
  });
}

// =============================================================================
// 9. Animated Underwater Caustics Shader (Abyssal Vault)
// =============================================================================
export function createCausticsShader(intensity = 0.65, isFloorDecal = false) {
  return new THREE.ShaderMaterial({
    transparent: isFloorDecal,
    depthWrite: !isFloorDecal,
    blending: isFloorDecal ? THREE.AdditiveBlending : THREE.NormalBlending,
    uniforms: {
      uTime: { value: 0 },
      uIntensity: { value: intensity },
      uDeep: { value: new THREE.Color(0x03182b) },
      uMid: { value: new THREE.Color(0x09486d) },
      uCaustic: { value: new THREE.Color(0x52e6ff) },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      ${GLSL_NOISE}
      uniform float uTime;
      uniform float uIntensity;
      uniform vec3 uDeep;
      uniform vec3 uMid;
      uniform vec3 uCaustic;
      varying vec2 vUv;

      float causticPattern(vec2 p, float t) {
        vec2 a = p * 5.2 + vec2(t * 0.28, -t * 0.21);
        vec2 b = p * 6.8 + vec2(-t * 0.24, t * 0.32);
        float n1 = sin(a.x * 1.4 + sin(a.y * 1.9 + t * 0.6));
        float n2 = cos(b.y * 1.5 + sin(b.x * 1.7 - t * 0.5));
        float ridge = 1.0 - abs(n1 + n2) * 0.52;
        return pow(clamp(ridge, 0.0001, 1.0), 4.5);
      }

      void main() {
        float c1 = causticPattern(vUv, uTime);
        float c2 = causticPattern(vUv * 1.45 + 2.3, uTime * 0.85 + 4.1);
        float c = clamp((c1 * 0.65 + c2 * 0.55) * uIntensity, 0.0, 1.25);

        ${isFloorDecal ? `
          float d = length((vUv - 0.5) * 2.0);
          float ringMask = smoothstep(0.16, 0.42, d) * smoothstep(1.0, 0.45, d);
          float a = c * ringMask * 0.32;
          gl_FragColor = vec4(uCaustic * a, a);
        ` : `
          float vertGrad = smoothstep(0.05, 0.96, vUv.y);
          vec3 col = mix(uDeep, uMid, vertGrad * 0.9);
          // Volumetric sunbeam ribbons descending from surface
          float shafts = pow(clamp(0.5 + 0.5 * sin(vUv.x * 14.0 + vUv.y * 3.5 - uTime * 0.18), 0.0001, 1.0), 5.0);
          col += uCaustic * (shafts * vertGrad * 0.28 + c * (0.28 + 0.72 * vertGrad) * 0.62);
          gl_FragColor = vec4(col, 1.0);
        `}
      }
    `,
  });
}

// =============================================================================
// 10. Bioluminescent Jellyfish Dome Shader (Abyssal Vault)
// =============================================================================
export function createJellyfishShader(coreHex = 0x3ce8ff, rimHex = 0xa86eff, phase = 0) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uPhase: { value: phase },
      uCore: { value: new THREE.Color(coreHex) },
      uRim: { value: new THREE.Color(rimHex) },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uPhase;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec3 p = position;
        float pulse = sin(uTime * 1.9 + uPhase);
        // Smooth radial bell contraction near rim (uv.y == 0 at bell lip)
        float lip = smoothstep(0.7, 0.0, uv.y);
        p.xz *= 1.0 + pulse * 0.14 * lip;
        p.y -= pulse * 0.10 * lip;
        vec4 wp = modelMatrix * vec4(p, 1.0);
        vNormal = normalize(mat3(modelMatrix) * normal);
        vViewDir = normalize(cameraPosition - wp.xyz);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uPhase;
      uniform vec3 uCore;
      uniform vec3 uRim;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      varying vec2 vUv;
      void main() {
        float fres = pow(clamp(1.0 - abs(dot(normalize(vNormal), normalize(vViewDir))), 0.0001, 1.0), 2.1);
        float ribs = 0.72 + 0.28 * sin(vUv.x * 50.26);
        float lipGlow = smoothstep(0.32, 0.0, vUv.y) * 0.85;
        float pulse = 0.85 + 0.25 * sin(uTime * 1.9 + uPhase);
        vec3 col = mix(uCore, uRim, smoothstep(0.25, 0.92, fres)) * (0.35 + fres * 1.25 + lipGlow) * ribs * pulse;
        float a = clamp((0.18 + fres * 0.70 + lipGlow * 0.55) * 0.82, 0.0, 0.92);
        gl_FragColor = vec4(col, a);
      }
    `,
  });
}

// =============================================================================
// 11. Precision Twin Lab Radar Sweep & Concentric Calibration Rings Shader
// =============================================================================
export function createTwinRadarShader() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    uniforms: {
      uTime: { value: 0 },
      uCyan: { value: new THREE.Color(0x4ce8ff) },
      uAccent: { value: new THREE.Color(0xffc068) },
    },
    vertexShader: /* glsl */ `
      varying vec2 vPos;
      void main() {
        vPos = position.xy;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uCyan;
      uniform vec3 uAccent;
      varying vec2 vPos;
      void main() {
        float r = length(vPos);
        if (r > 32.0 || r < 4.2) discard;
        float ang = atan(vPos.y, vPos.x);

        // Crisp restrained concentric calibration rings (laser-clean, zero bloom wash)
        float ring1 = smoothstep(0.10, 0.02, abs(r - 9.0)) * 0.28;
        float ring2 = smoothstep(0.10, 0.02, abs(r - 14.0)) * 0.24;
        float ring3 = smoothstep(0.12, 0.02, abs(r - 20.5)) * 0.32;
        float ring4 = smoothstep(0.14, 0.02, abs(r - 28.0)) * 0.20;

        // Subtle radial angular degree ticks on R=14 and R=20.5
        float tickA = abs(sin(ang * 18.0));
        float ticks = smoothstep(0.965, 0.998, tickA) * (step(13.3, r) * step(r, 14.7) + step(19.6, r) * step(r, 21.4)) * 0.32;
        float cardinal = smoothstep(0.992, 0.9995, max(abs(sin(ang)), abs(cos(ang)))) * step(5.2, r) * step(r, 29.0) * 0.16;

        // Rotating radar phosphor sweep sector
        float sweepAng = mod(-uTime * 0.72, 6.2831853) - 3.1415926;
        float diff = mod(ang - sweepAng + 9.424778, 6.2831853);
        float sector = exp(-diff * 3.0) * step(diff, 2.0) * smoothstep(28.2, 5.5, r) * 0.15;
        float leadLine = smoothstep(0.032, 0.004, diff) * smoothstep(28.2, 5.5, r) * 0.36;

        // Subtle breathing pulse wave traveling outward
        float pulseR = mod(uTime * 6.5, 24.0) + 5.0;
        float pulse = exp(-pow((r - pulseR) * 1.1, 2.0)) * 0.10 * smoothstep(29.0, 20.0, r);

        vec3 col = uCyan * (ring1 + ring2 + ring3 + ring4 + ticks + cardinal + sector + leadLine + pulse);
        // Amber cardinal highlight notches at outer ring
        col += uAccent * smoothstep(0.995, 0.9998, abs(cos(ang * 2.0))) * step(20.0, r) * step(r, 21.2) * 0.28;

        float fade = smoothstep(32.0, 26.5, r);
        float a = clamp(length(col) * 1.05 * fade, 0.0, 0.72);
        gl_FragColor = vec4(col * fade, a);
      }
    `,
  });
}

// =============================================================================
// 12. Soft Bokeh / Dust / Snow / Spore / Bubble / Petal Particle Shader
// =============================================================================
export function createSoftParticleShader(baseSize = 18.0, colorHex = 0xffffff, opacity = 0.75, mapTex = null) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: mapTex ? THREE.NormalBlending : THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uSize: { value: baseSize },
      uColor: { value: new THREE.Color(colorHex) },
      uOpacity: { value: opacity },
      uHasMap: { value: mapTex ? 1.0 : 0.0 },
      uMap: { value: mapTex || new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1) },
    },
    vertexShader: /* glsl */ `
      attribute float aScale;
      attribute float aPhase;
      uniform float uTime;
      uniform float uSize;
      varying float vTwinkle;
      varying float vPhase;
      void main() {
        vPhase = aPhase;
        vTwinkle = 0.62 + 0.38 * sin(uTime * 1.9 + aPhase * 6.2831);
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = clamp((uSize * aScale * 18.0) / max(-mv.z, 1.0), 1.5, 48.0);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uOpacity;
      uniform float uHasMap;
      uniform sampler2D uMap;
      varying float vTwinkle;
      varying float vPhase;
      void main() {
        if (uHasMap > 0.5) {
          float ang = vPhase * 6.2831;
          vec2 c = gl_PointCoord - 0.5;
          vec2 rotUv = vec2(c.x * cos(ang) - c.y * sin(ang), c.x * sin(ang) + c.y * cos(ang)) + 0.5;
          vec4 tx = texture2D(uMap, rotUv);
          if (tx.a < 0.05) discard;
          gl_FragColor = vec4(tx.rgb * uColor, tx.a * uOpacity);
        } else {
          float d = length(gl_PointCoord - 0.5) * 2.0;
          if (d > 1.0) discard;
          float glow = exp(-d * d * 3.8);
          float a = glow * uOpacity * vTwinkle;
          gl_FragColor = vec4(uColor * (0.85 + glow * 0.45) * a, a);
        }
      }
    `,
  });
}

// =============================================================================
// Procedural Environment CanvasTextures
// =============================================================================
export function createUltrawideMonitorTexture() {
  const w = 1024, h = 384;
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');

  // Deep matte slate-navy IDE background
  const bg = ctx.createLinearGradient(0, 0, w, h);
  bg.addColorStop(0, '#070d16');
  bg.addColorStop(1, '#0b1422');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Subtle top title bar
  ctx.fillStyle = '#0f1c2e';
  ctx.fillRect(0, 0, w, 26);
  ['#e86c6c', '#e6b85c', '#5cc88e'].forEach((col, i) => {
    ctx.fillStyle = col;
    ctx.beginPath(); ctx.arc(18 + i * 16, 13, 4.5, 0, Math.PI * 2); ctx.fill();
  });
  ctx.fillStyle = 'rgba(148, 210, 240, 0.72)';
  ctx.font = '12px monospace';
  ctx.fillText('TELEPATHY_CUBE // ESP32-S3 FIRMWARE & OSC MONITOR', 82, 17);

  // Panel dividers
  ctx.strokeStyle = 'rgba(72, 168, 210, 0.22)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(14, 38, 360, 330);
  ctx.strokeRect(388, 38, 390, 210);
  ctx.strokeRect(388, 260, 390, 108);
  ctx.strokeRect(792, 38, 218, 330);

  // Left panel: colored code syntax lines
  const codeCols = ['#5ce1ff', '#ffd080', '#8fa8c8', '#c892ff', '#6de6a8'];
  for (let i = 0; i < 20; i++) {
    const y = 60 + i * 15;
    const indent = (i % 4 === 1 || i % 4 === 2) ? 24 : 0;
    let x = 28 + indent;
    const tokens = 2 + Math.floor(hash2(i, 3.1) * 4);
    for (let k = 0; k < tokens; k++) {
      const tw = 22 + hash2(i * 7 + k, 1.9) * 68;
      if (x + tw > 358) break;
      ctx.fillStyle = codeCols[(i + k) % codeCols.length];
      ctx.globalAlpha = 0.58 + hash2(i, k) * 0.25;
      ctx.fillRect(x, y, tw, 6);
      x += tw + 8;
    }
  }
  ctx.globalAlpha = 1;

  // Middle top: dual oscilloscope sine waveforms
  ctx.fillStyle = 'rgba(130, 195, 225, 0.1)';
  for (let gx = 408; gx < 770; gx += 32) ctx.fillRect(gx, 52, 1, 182);
  for (let gy = 52; gy < 236; gy += 30) ctx.fillRect(398, gy, 368, 1);

  ctx.strokeStyle = '#3de8ff';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  for (let x = 0; x <= 368; x += 3) {
    const y = 112 + Math.sin(x * 0.045) * 32 + Math.sin(x * 0.11) * 8;
    if (x === 0) ctx.moveTo(398 + x, y); else ctx.lineTo(398 + x, y);
  }
  ctx.stroke();

  ctx.strokeStyle = '#ffb868';
  ctx.lineWidth = 2.0;
  ctx.beginPath();
  for (let x = 0; x <= 368; x += 3) {
    const y = 178 + Math.cos(x * 0.032 + 0.8) * 26 + Math.sin(x * 0.09) * 10;
    if (x === 0) ctx.moveTo(398 + x, y); else ctx.lineTo(398 + x, y);
  }
  ctx.stroke();

  // Middle bottom: telemetry bars (Halo 450mA, Yaw, Pitch, IMU)
  const labels = ['HALO mA', 'YAW °', 'PITCH °', 'PSRAM %'];
  const vals = [0.62, 0.48, 0.56, 0.38];
  labels.forEach((lb, i) => {
    const y = 278 + i * 21;
    ctx.fillStyle = 'rgba(170, 210, 232, 0.72)';
    ctx.font = '11px monospace';
    ctx.fillText(lb, 404, y + 9);
    ctx.fillStyle = '#102235';
    ctx.fillRect(472, y + 1, 286, 10);
    ctx.fillStyle = i === 0 ? '#ffb868' : '#3ee4ff';
    ctx.fillRect(472, y + 1, 286 * vals[i], 10);
  });

  // Right panel: mini radar / cube schematic
  const cx = 901, cy = 148;
  ctx.strokeStyle = 'rgba(76, 232, 255, 0.52)';
  ctx.lineWidth = 1.6;
  [30, 52, 74].forEach((r) => { ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke(); });
  ctx.strokeStyle = '#ffb868';
  ctx.strokeRect(cx - 26, cy - 26, 52, 52);
  ctx.fillStyle = 'rgba(160, 230, 255, 0.78)';
  ctx.font = '12px monospace';
  ctx.fillText('BUS: 1MBPS OK', 826, 268);
  ctx.fillText('TEMP: 36.4 C', 826, 290);
  ctx.fillText('FPS : 60.0', 826, 312);
  ctx.fillStyle = '#ffb868';
  ctx.fillText('MODE: DIGITAL TWIN', 816, 344);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createDeckPlateTextures() {
  const s = 512;
  const colC = makeCanvas(s, s);
  const bumpC = makeCanvas(s, s);
  const cc = colC.getContext('2d');
  const bc = bumpC.getContext('2d');

  cc.fillStyle = '#181e28';
  cc.fillRect(0, 0, s, s);
  bc.fillStyle = '#808080';
  bc.fillRect(0, 0, s, s);

  // Panel seams
  cc.strokeStyle = '#0c1016';
  cc.lineWidth = 6;
  bc.strokeStyle = '#202020';
  bc.lineWidth = 6;
  for (let i = 0; i <= s; i += 256) {
    cc.beginPath(); cc.moveTo(i, 0); cc.lineTo(i, s); cc.stroke();
    cc.beginPath(); cc.moveTo(0, i); cc.lineTo(s, i); cc.stroke();
    bc.beginPath(); bc.moveTo(i, 0); bc.lineTo(i, s); bc.stroke();
    bc.beginPath(); bc.moveTo(0, i); bc.lineTo(s, i); bc.stroke();
  }

  // Diagonal anti-slip diamond tread ribs
  cc.fillStyle = '#232b38';
  bc.fillStyle = '#c8c8c8';
  for (let y = 18; y < s; y += 32) {
    for (let x = 18; x < s; x += 32) {
      if ((x + y) % 64 === 0) {
        cc.save(); cc.translate(x, y); cc.rotate(Math.PI / 4); cc.fillRect(-7, -2, 14, 4); cc.restore();
        bc.save(); bc.translate(x, y); bc.rotate(Math.PI / 4); bc.fillRect(-7, -2, 14, 4); bc.restore();
      } else {
        cc.save(); cc.translate(x, y); cc.rotate(-Math.PI / 4); cc.fillRect(-7, -2, 14, 4); cc.restore();
        bc.save(); bc.translate(x, y); bc.rotate(-Math.PI / 4); bc.fillRect(-7, -2, 14, 4); bc.restore();
      }
    }
  }

  // Corner hex bolts
  cc.fillStyle = '#384456';
  [20, 236, 276, 492].forEach((px) => {
    [20, 236, 276, 492].forEach((py) => {
      cc.beginPath(); cc.arc(px, py, 5, 0, Math.PI * 2); cc.fill();
      bc.fillStyle = '#f0f0f0';
      bc.beginPath(); bc.arc(px, py, 5, 0, Math.PI * 2); bc.fill();
    });
  });

  const map = new THREE.CanvasTexture(colC);
  const bumpMap = new THREE.CanvasTexture(bumpC);
  map.colorSpace = THREE.SRGBColorSpace;
  [map, bumpMap].forEach((t) => {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(6, 5);
  });
  return { map, bumpMap };
}

export function createBasaltTextures() {
  const s = 512;
  const colC = makeCanvas(s, s);
  const rghC = makeCanvas(s, s);
  const cc = colC.getContext('2d');
  const rc = rghC.getContext('2d');
  const cImg = cc.createImageData(s, s);
  const rImg = rc.createImageData(s, s);

  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      const i = (y * s + x) * 4;
      const u = x / s, v = y / s;
      // Organic low-contrast obsidian mottling (zero bold zebra/wave lines!)
      const m1 = Math.sin(u * 6.28 + Math.cos(v * 6.28) * 1.2) * 0.5 + 0.5;
      const m2 = Math.sin((u * 13.0 - v * 9.0) + m1 * 2.2) * 0.5 + 0.5;
      const grain = hash2(x * 1.3, y * 1.3);
      const speck = hash2(x * 3.7 + 11, y * 3.7 + 23) > 0.97 ? 10 : 0;
      const base = 7 + m1 * 3.5 + m2 * 2.5 + grain * 4.5 + speck;
      cImg.data[i] = Math.floor(base * 0.86);
      cImg.data[i + 1] = Math.floor(base * 1.02);
      cImg.data[i + 2] = Math.floor(base * 1.14);
      cImg.data[i + 3] = 255;

      // Mirror-polished volcanic obsidian roughness (0.07 .. 0.19)
      const rv = Math.floor(18 + m2 * 16 + grain * 14);
      rImg.data[i] = rImg.data[i + 1] = rImg.data[i + 2] = rv;
      rImg.data[i + 3] = 255;
    }
  }
  cc.putImageData(cImg, 0, 0);
  rc.putImageData(rImg, 0, 0);

  const map = new THREE.CanvasTexture(colC);
  const roughMap = new THREE.CanvasTexture(rghC);
  map.colorSpace = THREE.SRGBColorSpace;
  [map, roughMap].forEach((t) => {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(2, 2);
  });
  return { map, roughMap };
}

export function createCoffeeTexture() {
  const s = 128;
  const c = makeCanvas(s, s);
  const ctx = c.getContext('2d');
  const cx = s / 2, cy = s / 2;
  const g = ctx.createRadialGradient(cx, cy, 4, cx, cy, 62);
  g.addColorStop(0, '#120804');
  g.addColorStop(0.68, '#261208');
  g.addColorStop(0.84, '#6e3f1c');
  g.addColorStop(0.95, '#b67d42');
  g.addColorStop(1, '#583016');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, s, s);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createWetStoneTextures() {
  const s = 512;
  const colC = makeCanvas(s, s);
  const rghC = makeCanvas(s, s);
  const cc = colC.getContext('2d');
  const rc = rghC.getContext('2d');
  const cImg = cc.createImageData(s, s);
  const rImg = rc.createImageData(s, s);

  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      const i = (y * s + x) * 4;
      const u = x / s, v = y / s;
      // Large glossy puddle blotches vs damp stone grain
      const puddle = Math.sin(u * 11.2 + Math.cos(v * 9.5) * 1.5) * Math.cos(v * 8.4 - u * 5.0);
      const isWet = Math.max(0, Math.min(1, 0.5 + puddle * 0.9));
      const g = hash2(x * 0.9, y * 0.9);
      const base = 18 + g * 14 - isWet * 6;
      cImg.data[i] = Math.floor(base * 0.95);
      cImg.data[i + 1] = Math.floor(base * 1.0);
      cImg.data[i + 2] = Math.floor(base * 1.24);
      cImg.data[i + 3] = 255;

      // Wet puddles near mirror (roughness ~0.07), damp areas ~0.46
      const rv = Math.floor(18 + (1 - isWet) * 98 + g * 18);
      rImg.data[i] = rImg.data[i + 1] = rImg.data[i + 2] = rv;
      rImg.data[i + 3] = 255;
    }
  }
  cc.putImageData(cImg, 0, 0);
  rc.putImageData(rImg, 0, 0);

  const map = new THREE.CanvasTexture(colC);
  const roughMap = new THREE.CanvasTexture(rghC);
  map.colorSpace = THREE.SRGBColorSpace;
  [map, roughMap].forEach((t) => {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(3, 2);
  });
  return { map, roughMap };
}

export function createCarvedStoneTextures() {
  const s = 512;
  const colC = makeCanvas(s, s);
  const emC = makeCanvas(s, s);
  const cc = colC.getContext('2d');
  const ec = emC.getContext('2d');

  // Weathered warm sandstone-granite base
  cc.fillStyle = '#4e4845';
  cc.fillRect(0, 0, s, s);
  for (let i = 0; i < 4200; i++) {
    const x = hash2(i, 1.3) * s;
    const y = hash2(i, 4.7) * s;
    const sz = 1 + hash2(i, 9.1) * 4;
    const v = 58 + Math.floor(hash2(i, 2.9) * 34);
    cc.fillStyle = `rgb(${v + 4},${v},${v - 4})`;
    cc.fillRect(x, y, sz, sz);
  }

  // Radial masonry slab joints
  const cx = s / 2, cy = s / 2;
  cc.strokeStyle = 'rgba(26, 22, 22, 0.7)';
  cc.lineWidth = 3;
  [105, 168, 224, 250].forEach((r) => {
    cc.beginPath(); cc.arc(cx, cy, r, 0, Math.PI * 2); cc.stroke();
  });
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI * 2;
    cc.beginPath();
    cc.moveTo(cx + Math.cos(a) * 105, cy + Math.sin(a) * 105);
    cc.lineTo(cx + Math.cos(a) * 252, cy + Math.sin(a) * 252);
    cc.stroke();
  }

  // Golden engraved sacred rune emission ring strictly outside cube radius
  ec.fillStyle = '#000000';
  ec.fillRect(0, 0, s, s);
  ec.strokeStyle = '#ffcb68';
  ec.lineWidth = 3;
  ec.beginPath(); ec.arc(cx, cy, 152, 0, Math.PI * 2); ec.stroke();
  ec.lineWidth = 2;
  ec.beginPath(); ec.arc(cx, cy, 206, 0, Math.PI * 2); ec.stroke();
  ec.strokeStyle = '#ffaa44';
  for (let k = 0; k < 24; k++) {
    const a = (k / 24) * Math.PI * 2;
    ec.save();
    ec.translate(cx + Math.cos(a) * 179, cy + Math.sin(a) * 179);
    ec.rotate(a + Math.PI / 2);
    ec.strokeRect(-6, -12, 12, 24);
    ec.beginPath(); ec.moveTo(0, -16); ec.lineTo(0, 16); ec.stroke();
    ec.restore();
  }

  const map = new THREE.CanvasTexture(colC);
  const emissiveMap = new THREE.CanvasTexture(emC);
  map.colorSpace = THREE.SRGBColorSpace;
  emissiveMap.colorSpace = THREE.SRGBColorSpace;
  return { map, emissiveMap };
}

export function createCyberTowerTexture(variant = 0) {
  const w = 256, h = 512;
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');
  ctx.fillStyle = variant === 0 ? '#070a14' : variant === 1 ? '#0c0814' : '#060f16';
  ctx.fillRect(0, 0, w, h);

  // Subtle vertical structural mullion bands
  ctx.fillStyle = 'rgba(255,255,255,0.03)';
  for (let x = 0; x < w; x += 32) ctx.fillRect(x, 0, 3, h);

  const palettes = [
    ['#3de8ff', '#ff4fa3', '#8cb4ff', '#ffd28c'],
    ['#ff4fa3', '#ff8c42', '#ffd28c', '#c880ff'],
    ['#3de8ff', '#48f5b8', '#9ec4ff', '#ffd090'],
  ][variant % 3];

  for (let row = 8; row < h - 8; row += 14) {
    // Occasional lit horizontal office band or neon accent strip
    const bandChance = hash2(row, variant * 13.7);
    if (bandChance > 0.94) {
      ctx.fillStyle = palettes[0];
      ctx.globalAlpha = 0.72;
      ctx.fillRect(0, row, w, 4);
      continue;
    }
    for (let col = 6; col < w - 8; col += 16) {
      const r = hash2(col * 0.41 + variant * 7, row * 0.63);
      if (r > 0.56) {
        const pIdx = Math.floor(hash2(col, row + variant) * palettes.length);
        ctx.fillStyle = palettes[pIdx];
        ctx.globalAlpha = 0.36 + (r - 0.56) * 1.4;
        ctx.fillRect(col, row, 10, 7);
      }
    }
  }
  ctx.globalAlpha = 1;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

export function createNeonBillboardTexture(title, sub, borderHex = '#ff4fa3', textHex = '#ffffff', bgHex = '#14081c') {
  const w = 256, h = 128;
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');
  ctx.fillStyle = bgHex;
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = borderHex;
  ctx.lineWidth = 6;
  ctx.strokeRect(8, 8, w - 16, h - 16);
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(255,255,255,0.4)';
  ctx.strokeRect(18, 18, w - 36, h - 36);

  ctx.textAlign = 'center';
  ctx.shadowColor = borderHex;
  ctx.shadowBlur = 16;
  ctx.fillStyle = textHex;
  ctx.font = 'bold 42px sans-serif';
  ctx.fillText(title, w / 2, 72);
  ctx.shadowBlur = 8;
  ctx.fillStyle = borderHex;
  ctx.font = 'bold 16px monospace';
  ctx.fillText(sub, w / 2, 102);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createShojiTexture() {
  const w = 256, h = 512;
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');

  // Warm backlit washi paper gradient
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, '#c89b6a');
  g.addColorStop(0.55, '#f2ca94');
  g.addColorStop(1, '#d89b62');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  // Subtle paper fibers
  ctx.fillStyle = 'rgba(255,244,220,0.16)';
  for (let i = 0; i < 420; i++) {
    ctx.fillRect(hash2(i, 1.1) * w, hash2(i, 3.3) * h, 14 + hash2(i, 5.5) * 18, 1.2);
  }

  // Dark cedar kumiko lattice bars
  ctx.fillStyle = '#241812';
  for (let x = 0; x <= w; x += 64) ctx.fillRect(x - 3, 0, 6, h);
  for (let y = 0; y <= h; y += 64) ctx.fillRect(0, y - 3, w, 6);
  // Outer thick wood frame
  ctx.lineWidth = 18;
  ctx.strokeStyle = '#1b120e';
  ctx.strokeRect(0, 0, w, h);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createRivetMetalTextures() {
  const s = 512;
  const colC = makeCanvas(s, s);
  const bumpC = makeCanvas(s, s);
  const cc = colC.getContext('2d');
  const bc = bumpC.getContext('2d');

  cc.fillStyle = '#1c2630';
  cc.fillRect(0, 0, s, s);
  bc.fillStyle = '#808080';
  bc.fillRect(0, 0, s, s);

  // Brushed hull grain
  for (let y = 0; y < s; y += 2) {
    const a = hash2(y, 4.1) * 0.08;
    cc.fillStyle = `rgba(180,220,245,${a})`;
    cc.fillRect(0, y, s, 1);
  }
  // Welded seams
  cc.strokeStyle = '#0d131a';
  cc.lineWidth = 6;
  bc.strokeStyle = '#222222';
  bc.lineWidth = 6;
  [0, 256, 512].forEach((p) => {
    cc.beginPath(); cc.moveTo(p, 0); cc.lineTo(p, s); cc.stroke();
    cc.beginPath(); cc.moveTo(0, p); cc.lineTo(s, p); cc.stroke();
    bc.beginPath(); bc.moveTo(p, 0); bc.lineTo(p, s); bc.stroke();
    bc.beginPath(); bc.moveTo(0, p); bc.lineTo(s, p); bc.stroke();
  });
  // Perimeter rivets
  for (let p = 24; p < s; p += 32) {
    [[p, 16], [p, 240], [p, 272], [p, 496], [16, p], [240, p], [272, p], [496, p]].forEach(([rx, ry]) => {
      cc.fillStyle = '#334454';
      cc.beginPath(); cc.arc(rx, ry, 4, 0, Math.PI * 2); cc.fill();
      bc.fillStyle = '#eaeaea';
      bc.beginPath(); bc.arc(rx, ry, 4.5, 0, Math.PI * 2); bc.fill();
    });
  }

  const map = new THREE.CanvasTexture(colC);
  const bumpMap = new THREE.CanvasTexture(bumpC);
  map.colorSpace = THREE.SRGBColorSpace;
  [map, bumpMap].forEach((t) => {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(4, 3);
  });
  return { map, bumpMap };
}

export function createMoonTexture() {
  const s = 256;
  const c = makeCanvas(s, s);
  const ctx = c.getContext('2d');
  const cx = s / 2, cy = s / 2;

  const halo = ctx.createRadialGradient(cx, cy, 34, cx, cy, 126);
  halo.addColorStop(0, 'rgba(255, 250, 236, 1.0)');
  halo.addColorStop(0.32, 'rgba(232, 240, 255, 0.96)');
  halo.addColorStop(0.37, 'rgba(182, 210, 248, 0.42)');
  halo.addColorStop(0.7, 'rgba(116, 158, 224, 0.12)');
  halo.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, s, s);

  // Subtle maria craters
  ctx.fillStyle = 'rgba(165, 178, 198, 0.25)';
  for (let i = 0; i < 14; i++) {
    const a = hash2(i, 1.2) * Math.PI * 2;
    const rad = hash2(i, 5.1) * 32;
    const cr = 5 + hash2(i, 8.8) * 11;
    ctx.beginPath();
    ctx.arc(cx + Math.cos(a) * rad, cy + Math.sin(a) * rad, cr, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createPetalTexture() {
  const s = 64;
  const c = makeCanvas(s, s);
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, s, s);
  ctx.fillStyle = '#ffd6e2';
  ctx.beginPath();
  ctx.moveTo(32, 54);
  ctx.bezierCurveTo(10, 38, 10, 12, 26, 10);
  ctx.lineTo(32, 18);
  ctx.lineTo(38, 10);
  ctx.bezierCurveTo(54, 12, 54, 38, 32, 54);
  ctx.closePath();
  ctx.fill();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
