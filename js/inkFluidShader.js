// WebGL GPU 水墨流體層：雙層 Domain-Warped 捲動真煙 ＋ 3D 透視多向干涉立體水波（無條紋線條）
const VERT_SRC = `
attribute vec2 aPos;
varying vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

const FRAG_SRC = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif

varying vec2 vUv;

uniform vec2 uRes;
uniform float uTime;
uniform float uYawScroll;
uniform float uSeamMist;
uniform float uAmbientMist;
uniform float uOcean;

uniform vec3 uMistColor;
uniform vec3 uInkColor;

uniform float uSoundLevel;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uGust;

uniform vec2 uPointer;
uniform vec2 uPointerVel;
uniform float uPointerEnergy;

// 最多 6 組點擊／聲波激發的物理液態水波（x, y, age, strength）
uniform vec4 uRipples[6];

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

float fbm4(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
  for (int i = 0; i < 4; i++) {
    v += a * vnoise(p);
    p = rot * p * 2.03 + vec2(19.7, 31.3);
    a *= 0.5;
  }
  return v;
}

float fbm3(vec2 p) {
  float v = 0.0;
  float a = 0.52;
  mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
  for (int i = 0; i < 3; i++) {
    v += a * vnoise(p);
    p = rot * p * 2.05 + vec2(11.3, 27.1);
    a *= 0.48;
  }
  return v;
}

// ==========================================================
// 1. 多向交錯液態水波高度場（絕非平行條紋，呈自然碎波粼粼質感）
// ==========================================================
float waterHeight(vec2 wp, float t, float energy) {
  // 四個不同斜角波向自然交錯成有機水紋網格
  float w1 = sin(dot(wp, vec2(2.15, 4.8)) + t * 1.45);
  float w2 = sin(dot(wp, vec2(-2.75, 4.1)) - t * 1.25 + 1.4);
  float w3 = cos(dot(wp, vec2(4.4, 2.35)) + t * 1.95 + 2.8);
  float w4 = sin(dot(wp, vec2(-1.4, 6.2)) + t * 1.65);

  // 加入柔和域扭曲的有機微瀾，徹底打破任何規律幾何重複感
  vec2 warp = vec2(
    fbm3(wp * 0.55 + vec2(t * 0.22, -t * 0.16)),
    fbm3(wp * 0.55 + vec2(-t * 0.18, t * 0.24) + 4.7)
  );
  float turb = fbm3(wp * 1.05 + warp * (1.2 + uMid * 0.9) + vec2(t * 0.28, -t * 0.35));

  // 三個隨聲音律動的湖面聲波干涉源（如水盆共振般有機交織的水波紋）
  float dA = length(wp - vec2(-1.35 + sin(t * 0.21) * 0.4, 2.35));
  float dB = length(wp - vec2(1.45 + cos(t * 0.19) * 0.4, 2.75));
  float dC = length(wp - vec2(0.05, 1.55 + sin(t * 0.25) * 0.25));
  float freq = 5.4 + uMid * 3.8 + uHigh * 2.4;
  float cymatic =
    sin(dA * freq - t * (3.2 + uBass * 2.4)) * exp(-dA * 0.42) +
    sin(dB * (freq * 1.12) - t * (3.5 + uMid * 2.2)) * exp(-dB * 0.42) +
    sin(dC * (freq * 0.88) - t * (2.9 + uBass * 2.0)) * exp(-dC * 0.48);

  float baseWaves = (w1 * 0.28 + w2 * 0.26 + w3 * 0.22 + w4 * 0.18) * (0.32 + uBass * 1.15);
  float organicRipple = (turb - 0.5) * (0.85 + uMid * 1.65 + uHigh * 1.1);
  float soundInterf = cymatic * (uSoundLevel * 1.28 + uBass * 0.78 + uGust * 0.58);

  return (baseWaves + organicRipple + soundInterf) * (0.4 + energy * 1.05);
}

void main() {
  // screenUv.y: 0 = 畫面頂端, 1 = 畫面底端
  vec2 suv = vec2(vUv.x, 1.0 - vUv.y);
  float aspect = uRes.x / max(1.0, uRes.y);
  // 手機直屏 (aspect < 1) 時保持與橫屏一致的細緻水紋與捲煙頻率，杜絕單一巨大白霧團或寬條紋遮蔽半個畫面！
  float waterAspect = max(aspect, 1.20);
  float smokeAspect = max(aspect, 1.45);
  bool isPortrait = aspect < 0.85;

  vec3 wPremul = vec3(0.0);
  float alpha = 0.0;

  // ==========================================================
  // A. 透視 3D 液態水波紋理（水鄉模式活躍；進入真 3D 重構山海世界後柔順淡出交棒）
  // ==========================================================
  float oceanP = clamp(uOcean, 0.0, 1.0);
  float villageVis = 1.0 - smoothstep(0.10, 0.72, oceanP);
  float horizonY = 0.545;
  float waterMask = smoothstep(horizonY - 0.012, horizonY + 0.09, suv.y) * villageVis;

  if (waterMask > 0.002) {
    float wy = max(0.015, suv.y - (horizonY - 0.02));
    float perspZ = 0.44 / wy;
    vec2 wp = vec2((suv.x - 0.5) * waterAspect * perspZ - uYawScroll * 2.6, perspZ * 1.12);

    float sndEnergy = clamp(uSoundLevel * 1.35 + uGust * 0.42, 0.0, 1.65);
    float tw = uTime * (0.68 + sndEnergy * 0.95);

    vec2 eps = vec2(0.06, 0.0);
    float h0 = waterHeight(wp, tw, sndEnergy);
    float hx = waterHeight(wp + eps.xy, tw, sndEnergy);
    float hz = waterHeight(wp + eps.yx, tw, sndEnergy);

    float ripGradX = 0.0;
    float ripGradY = 0.0;
    for (int i = 0; i < 6; i++) {
      vec4 rp = uRipples[i];
      if (rp.w > 0.01) {
        vec2 dv = suv - rp.xy;
        dv.x *= aspect;
        dv.y *= 2.85;
        float dist = length(dv);
        float radius = rp.z * 0.24;
        // 絕不使用 pow(負值, 2.0)，避免 iOS Metal / Android GPU 產生 NaN 導致整個下半畫面變白塊！
        float ringD = (dist - radius) * 14.0;
        float ringEnv = exp(-(ringD * ringD)) * exp(-rp.z * 0.72) * rp.w;
        float waveSlope = cos((dist - radius) * 44.0) * ringEnv;
        vec2 dir = dv / max(0.002, dist);
        ripGradX += dir.x * waveSlope * 1.55;
        ripGradY += dir.y * waveSlope * 1.55;
      }
    }

    float gx = (hx - h0) * 2.0 + ripGradX;
    float gz = (hz - h0) * 2.35 + ripGradY;

    float nearWeight = smoothstep(horizonY, 0.96, suv.y);
    float activeVis = (0.08 + sndEnergy * (isPortrait ? 0.62 : 0.88)) * waterMask;

    float patchMod = fbm3(wp * 0.65 + vec2(tw * 0.15, -tw * 0.12));
    float crestLight = smoothstep(0.20, 0.72, gz * 0.85 + gx * 0.42) * (0.42 + patchMod * 0.75);
    float spkBase = clamp(gz * 0.95 + gx * 0.35, 0.0, 1.0);
    float sparkle = (spkBase * spkBase * sqrt(spkBase + 0.0001)) * (0.24 + uHigh * 0.95);
    float troughInk = smoothstep(0.16, 0.68, -gz * 0.82 - gx * 0.38) * (0.45 + (1.0 - patchMod) * 0.75);

    vec3 lightCol = min(vec3(1.0), uMistColor + vec3(0.07));
    vec3 inkCol = uInkColor;

    float lightAlpha = (crestLight * 0.22 + sparkle * 0.22) * activeVis * (0.50 + nearWeight * 0.50);
    float inkAlpha = troughInk * 0.20 * activeVis * (0.45 + nearWeight * 0.55);

    float rawSum = lightAlpha + inkAlpha;
    float wTotalA = clamp(rawSum, 0.0, isPortrait ? 0.36 : 0.48);
    float normScale = rawSum > wTotalA && rawSum > 0.0001 ? (wTotalA / rawSum) : 1.0;
    wPremul = (lightCol * lightAlpha + inkCol * inkAlpha) * normScale;
    alpha = wTotalA;
  }

  // ==========================================================
  // B. 輕盈清透的真煙流體（呈現嫋嫋捲煙絲縷，絕不形成整片白霧遮蔽山水！）
  // ==========================================================
  vec2 sp = vec2(suv.x * smokeAspect * 1.65 - uYawScroll * 0.72, suv.y * 1.85);

  vec2 toPtr = suv - uPointer;
  toPtr.x *= aspect;
  float ptrDist2 = dot(toPtr, toPtr);
  float ptrInf = exp(-ptrDist2 * 13.0) * uPointerEnergy;
  sp -= uPointerVel * ptrInf * 0.65;
  sp += vec2(-toPtr.y, toPtr.x) * ptrInf * 0.55;

  float tSmoke = uTime * (0.12 + uSoundLevel * 0.36 + uGust * 0.18);
  vec2 q = vec2(
    fbm4(sp + vec2(tSmoke * 0.45, tSmoke * 0.32)),
    fbm4(sp + vec2(5.2 - tSmoke * 0.28, 1.3 + tSmoke * 0.56))
  );

  float curlGain = 1.48 + uMid * 1.7 + uHigh * 1.2 + uGust * 1.1;
  vec2 r = vec2(
    fbm4(sp + curlGain * q + vec2(1.7 + tSmoke * 0.36, 9.2 + tSmoke * 0.68)),
    fbm4(sp + curlGain * q + vec2(8.3 - tSmoke * 0.31, 2.8 + tSmoke * 0.78))
  );

  float riseSpeed = tSmoke * (0.52 + uBass * 1.45);
  float f = fbm4(sp + (1.40 + uBass * 1.35) * r + vec2(0.0, riseSpeed));

  // 以流線脊絲 (ridge filaments) 與高閾值雲核交織出通透留白的捲煙，杜絕大面積均勻白塊！
  float smokeCore = smoothstep(0.56, 0.88, f);
  float ridge = 1.0 - abs(f * 2.0 - 1.12);
  float wispStrands = clamp(ridge, 0.0, 1.0);
  wispStrands = wispStrands * wispStrands * wispStrands * smoothstep(0.42, 0.74, f);
  float curlHighlight = smoothstep(0.76, 1.08, length(r)) * smoothstep(0.48, 0.80, f);
  float smokeDensity = clamp(smokeCore * 0.65 + wispStrands * (0.52 + uHigh * 0.25) + curlHighlight * 0.35, 0.0, 1.0);

  smokeDensity *= (1.0 - ptrInf * 0.78);

  // 靜態時僅在山腰低谷保留極淡清煙，絕不遮擋背景山巒與屋瓦；麥克風聲響時柔順湧現細緻煙絲
  float valleyBand = smoothstep(0.34, 0.50, suv.y) * (1.0 - smoothstep(0.64, 0.84, suv.y));
  float seamMask = mix(valleyBand, 1.0, clamp(uSeamMist * 1.15, 0.0, 1.0));

  float portraitRelief = isPortrait ? 0.65 : 1.0;
  float quietMist = uAmbientMist * 0.22 * portraitRelief;
  float soundSmokeBoost = (uSoundLevel * 0.38 + uBass * 0.24 + uGust * 0.16) * portraitRelief;
  float smokeAlpha = smokeDensity * seamMask * (quietMist + soundSmokeBoost + uSeamMist * 0.62) * villageVis;

  // 出海／歸岸轉場瞬間掠過一道短暫輕煙雲氣（過場完畢即完全消散，絕不殘留霧罩）
  float transitWisp = sin(oceanP * 3.14159) * smoothstep(0.42, 0.86, f) * 0.28;
  float seamVeil = uSeamMist * 0.36 * (0.68 + 0.32 * f) * villageVis;
  float maxMistAlpha = mix(isPortrait ? 0.34 : 0.44, 0.68, clamp(uSeamMist, 0.0, 1.0));
  smokeAlpha = clamp(smokeAlpha + seamVeil + transitWisp, 0.0, maxMistAlpha);

  float inkTint = smoothstep(0.55, 1.15, length(q)) * (0.14 + uBass * 0.12);
  vec3 smokeCol = mix(min(vec3(1.0), uMistColor + vec3(0.03)), uInkColor, inkTint);

  // 標準 Premultiplied Alpha 輸出：徹底杜絕 iOS Safari / Android 行動端 WebGL 合成器將淡霧誤合成為整片純白遮蔽物！
  float outAlpha = clamp(smokeAlpha + alpha * (1.0 - smokeAlpha), 0.0, 1.0);
  vec3 outPremul = smokeCol * smokeAlpha + wPremul * (1.0 - smokeAlpha);
  outPremul = clamp(outPremul, vec3(0.0), vec3(outAlpha));

  gl_FragColor = vec4(outPremul, outAlpha);
}
`;

const clamp = (x, a, b) => Math.min(Math.max(x, a), b);
const lerp = (a, b, t) => a + (b - a) * t;

export class InkFluidShader {
  constructor(canvas) {
    this.canvas = canvas;
    this.gl = null;
    this.program = null;
    this.uniforms = {};
    this.ready = false;

    this.time = 0;
    this.yawScroll = 0;
    this.prevYaw = -250;
    this.smoothedSeamMist = 0;
    this.acousticGust = 0;

    this.mistColor = [236 / 255, 238 / 255, 237 / 255];
    this.inkColor = [38 / 255, 43 / 255, 46 / 255];

    // 指標揮動流體場狀態
    this.pointer = [0.5, 0.5];
    this.pointerVel = [0, 0];
    this.pointerEnergy = 0;

    // 最多 6 組液態水波環
    this.ripples = Array.from({ length: 6 }, () => ({ x: 0.5, y: 0.75, age: 10, strength: 0 }));
    this.rippleCursor = 0;
    this.soundRippleCooldown = 0;

    this.isMobile = /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent);
    this.isSoftware = false;

    this._initGL();
  }

  _initGL() {
    const gl = this.canvas.getContext('webgl', {
      alpha: true,
      antialias: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: true,
      powerPreference: 'high-performance',
    });
    if (!gl) {
      console.warn('InkFluidShader: WebGL 不可用，自動略過流體著色器');
      return;
    }
    this.gl = gl;

    try {
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      if (dbg) {
        const r = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '');
        this.isSoftware = /swiftshader|llvmpipe|softpipe|software|mesa offscreen|subzero/i.test(r);
      }
    } catch {}

    const compile = (type, src) => {
      const sh = gl.createShader(type);
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        console.error('InkFluidShader compile error:', gl.getShaderInfoLog(sh));
        gl.deleteShader(sh);
        return null;
      }
      return sh;
    };

    const vs = compile(gl.VERTEX_SHADER, VERT_SRC);
    const fs = compile(gl.FRAGMENT_SHADER, FRAG_SRC);
    if (!vs || !fs) return;

    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      console.error('InkFluidShader link error:', gl.getProgramInfoLog(prog));
      return;
    }

    this.program = prog;
    gl.useProgram(prog);

    // 全螢幕雙三角面
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
      gl.STATIC_DRAW
    );
    const locPos = gl.getAttribLocation(prog, 'aPos');
    gl.enableVertexAttribArray(locPos);
    gl.vertexAttribPointer(locPos, 2, gl.FLOAT, false, 0, 0);

    const names = [
      'uRes',
      'uTime',
      'uYawScroll',
      'uSeamMist',
      'uAmbientMist',
      'uOcean',
      'uMistColor',
      'uInkColor',
      'uSoundLevel',
      'uBass',
      'uMid',
      'uHigh',
      'uGust',
      'uPointer',
      'uPointerVel',
      'uPointerEnergy',
      'uRipples',
    ];
    for (const n of names) {
      this.uniforms[n] = gl.getUniformLocation(prog, n);
    }

    gl.disable(gl.DEPTH_TEST);
    gl.clearColor(0, 0, 0, 0);
    this.ready = true;
    this.resize();
  }

  resize() {
    if (!this.gl || this.gl.isContextLost()) return;
    // 柔霧與水波光影以 0.42–0.78 比例渲染再由瀏覽器硬體雙線性放大，更柔美且極致流暢
    const scale = this.isSoftware ? 0.36 : this.isMobile ? 0.58 : 0.72;
    const cssW = this.canvas.clientWidth || window.innerWidth;
    const cssH = this.canvas.clientHeight || window.innerHeight;
    const w = Math.max(160, Math.round(cssW * scale));
    const h = Math.max(120, Math.round(cssH * scale));
    this.canvas.width = w;
    this.canvas.height = h;
    this.gl.viewport(0, 0, w, h);
  }

  addPointerSweep(x, y, vx, vy) {
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    this.pointer[0] = x / w;
    this.pointer[1] = y / h;
    this.pointerVel[0] = clamp(this.pointerVel[0] * 0.5 + (vx / w) * 14, -2.5, 2.5);
    this.pointerVel[1] = clamp(this.pointerVel[1] * 0.5 + (vy / h) * 14, -2.5, 2.5);
    const spd = Math.hypot(vx, vy);
    if (spd > 1.2) {
      this.pointerEnergy = Math.min(1.4, this.pointerEnergy + Math.min(0.45, spd * 0.014));
    }
  }

  addLiquidRipple(x, y, strength = 1.0) {
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    const slot = this.ripples[this.rippleCursor % this.ripples.length];
    this.rippleCursor++;
    slot.x = x / w;
    slot.y = y / h;
    slot.age = 0.02;
    slot.strength = clamp(strength, 0.25, 1.8);
  }

  updateAndRender({ dt, yaw, seamMist = 0, pendingSegment = false, sound = null, seasonCfg = null, oceanProgress = 0 }) {
    if (!this.ready || !this.gl || this.gl.isContextLost()) return;

    const snd = sound || { level: 0, bass: 0, mid: 0, high: 0, peak: 0, micPeak: 0 };
    this.time += dt;

    let yawDelta = yaw - this.prevYaw;
    if (yawDelta > 180) yawDelta -= 360;
    if (yawDelta < -180) yawDelta += 360;
    this.prevYaw = yaw;
    this.yawScroll += yawDelta * 0.012;

    // 柔和過渡四季霧墨色盤
    if (seasonCfg) {
      const ease = 1 - Math.exp(-dt * 1.8);
      for (let i = 0; i < 3; i++) {
        this.mistColor[i] = lerp(this.mistColor[i], seasonCfg.mistRgb[i] / 255, ease);
        this.inkColor[i] = lerp(this.inkColor[i], seasonCfg.inkRgb[i] / 255, ease);
      }
    }

    const targetMist = pendingSegment ? Math.max(seamMist, 0.92) : seamMist;
    this.smoothedSeamMist += (targetMist - this.smoothedSeamMist) * (1 - Math.exp(-dt * 5.5));

    if (snd.peak > 0.14) {
      this.acousticGust = Math.min(1.6, this.acousticGust + snd.peak * 0.9);
    }
    this.acousticGust *= Math.exp(-dt * 2.0);

    // 麥克風聲音突波自動於湖面／海面激起物理液態擴散波環（無聲時不觸發）
    this.soundRippleCooldown = Math.max(0, this.soundRippleCooldown - dt);
    const trig = Math.max(snd.peak, (snd.micPeak || 0) * 1.35);
    if ((trig > 0.09 || snd.level > 0.16) && this.soundRippleCooldown <= 0) {
      const rx = window.innerWidth * (0.16 + Math.random() * 0.68);
      const minY = lerp(0.60, 0.50, oceanProgress);
      const ry = window.innerHeight * (minY + Math.random() * (0.91 - minY));
      this.addLiquidRipple(rx, ry, 0.72 + snd.bass * 0.95 + trig * 0.55);
      this.soundRippleCooldown = snd.level > 0.45 ? 0.22 : 0.36;
    }

    // 衰減撥煙速度與能量
    const decay = Math.exp(-dt * 2.1);
    this.pointerEnergy *= decay;
    this.pointerVel[0] *= decay;
    this.pointerVel[1] *= decay;

    // 更新液態水波環壽命與 360° 視差
    const ripFlat = new Float32Array(24);
    for (let i = 0; i < 6; i++) {
      const rp = this.ripples[i];
      if (rp.strength > 0.005) {
        rp.age += dt;
        rp.x -= yawDelta * 0.003;
        if (rp.age > 3.6) rp.strength = 0;
      }
      ripFlat[i * 4 + 0] = rp.x;
      ripFlat[i * 4 + 1] = rp.y;
      ripFlat[i * 4 + 2] = rp.age;
      ripFlat[i * 4 + 3] = rp.strength;
    }

    const gl = this.gl;
    const u = this.uniforms;
    gl.useProgram(this.program);
    gl.clear(gl.COLOR_BUFFER_BIT);

    gl.uniform2f(u.uRes, this.canvas.width, this.canvas.height);
    gl.uniform1f(u.uTime, this.time);
    gl.uniform1f(u.uYawScroll, this.yawScroll);
    gl.uniform1f(u.uSeamMist, this.smoothedSeamMist);
    gl.uniform1f(u.uAmbientMist, seasonCfg ? seasonCfg.ambientMist * 1.45 : 0.34);
    gl.uniform1f(u.uOcean, clamp(oceanProgress, 0, 1));

    gl.uniform3fv(u.uMistColor, this.mistColor);
    gl.uniform3fv(u.uInkColor, this.inkColor);

    gl.uniform1f(u.uSoundLevel, snd.level || 0);
    gl.uniform1f(u.uBass, snd.bass || 0);
    gl.uniform1f(u.uMid, snd.mid || 0);
    gl.uniform1f(u.uHigh, snd.high || 0);
    gl.uniform1f(u.uGust, this.acousticGust);

    gl.uniform2fv(u.uPointer, this.pointer);
    gl.uniform2fv(u.uPointerVel, this.pointerVel);
    gl.uniform1f(u.uPointerEnergy, this.pointerEnergy);
    gl.uniform4fv(u.uRipples, ripFlat);

    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }
}
