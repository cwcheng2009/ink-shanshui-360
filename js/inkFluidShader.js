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
uniform float uSmokeClock;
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

// 物理動量風場（平滑累積位移，絕不隨音量起伏倒帶閃跳！）
uniform vec2 uWindPos;     // 累積風吹偏移 (x: 橫向吹拂, y: 向上蒸騰)
uniform vec2 uWindVel;     // 即時風速向量 (帶方向與慣性)
uniform float uWindSpeed;  // 歸一化風力強度 (0 = 微風靜裊, 1+ = 強陣風斜吹翻捲)
uniform float uGustWave;   // 陣風鋒面橫掃位置 (0..1.6)
uniform float uGustFront;  // 陣風鋒面強度
uniform float uDisperse;   // 大音量吹散係數 (0 = 完整彎繞水面水氣煙絲, 1 = 強風吹散撕裂淡去)

uniform vec2 uPointer;
uniform vec2 uPointerVel;
uniform float uPointerEnergy;

// 最多 6 組點擊／聲波激發的物理液態水波（x, y, age, strength）
uniform vec4 uRipples[6];

// 即時場景畫布貼圖（用於水線以下景物倒影的真實液態光學折射波紋！）
uniform sampler2D uSceneA;
uniform sampler2D uSceneB;
uniform float uSceneMix;
uniform float uHasScene;
uniform float uHorizonY;

mat2 rot2(float a) {
  float c = cos(a);
  float s = sin(a);
  return mat2(c, -s, s, c);
}

vec3 sampleScene(vec2 uv) {
  vec3 cA = texture2D(uSceneA, uv).rgb;
  if (uSceneMix > 0.005) {
    vec3 cB = texture2D(uSceneB, uv).rgb;
    return mix(cA, cB, uSceneMix);
  }
  return cA;
}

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
  float w1 = sin(dot(wp, vec2(2.15, 4.8)) + t * 1.45);
  float w2 = sin(dot(wp, vec2(-2.75, 4.1)) - t * 1.25 + 1.4);
  float w3 = cos(dot(wp, vec2(4.4, 2.35)) + t * 1.95 + 2.8);
  float w4 = sin(dot(wp, vec2(-1.4, 6.2)) + t * 1.65);

  vec2 warp = vec2(
    fbm3(wp * 0.55 + vec2(t * 0.22, -t * 0.16)),
    fbm3(wp * 0.55 + vec2(-t * 0.18, t * 0.24) + 4.7)
  );
  float turb = fbm3(wp * 1.05 + warp * (1.2 + uMid * 0.9) + vec2(t * 0.28, -t * 0.35));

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
  // A. 透視 3D 液態水波紋理 ＋ 真實水面倒影光學折射（屋宇、石橋、山巒倒影隨水波與漣漪即時晃動！）
  // ==========================================================
  float oceanP = clamp(uOcean, 0.0, 1.0);
  float villageVis = 1.0 - smoothstep(0.10, 0.72, oceanP);
  float horizonY = clamp(uHorizonY, 0.28, 0.80);
  float waterMask = smoothstep(horizonY - 0.010, horizonY + 0.085, suv.y) * villageVis;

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
    float ripActivity = 0.0;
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
        ripActivity += ringEnv;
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

    // 真實景物倒影折射：將水線以下的屋宇、古橋、桃樹與遠山倒影依水波法線與透視水平碎波即時蕩漾！
    float refractMask = smoothstep(horizonY + 0.004, horizonY + 0.075, suv.y) * villageVis;
    float refractDrive = clamp(sndEnergy * 1.15 + ripActivity * 1.50 + uWindSpeed * 0.25, 0.0, 1.85);
    float refractBlend = smoothstep(0.02, 0.28, refractDrive) * refractMask;

    if (uHasScene > 0.5 && refractBlend > 0.005) {
      // 近景透視放大但設柔飽和上限，避免高音量聲擾時前景倒影折疊成不自然的旋渦
      float depthScale = 0.38 + nearWeight * 0.62;
      float amp = clamp(refractDrive * 0.72, 0.16, 1.05);
      float gxSoft = gx / (1.0 + abs(gx) * 0.75);
      float gzSoft = gz / (1.0 + abs(gz) * 0.75);
      float rxSoft = ripGradX / (1.0 + abs(ripGradX) * 0.65);
      float rySoft = ripGradY / (1.0 + abs(ripGradY) * 0.65);

      // 真實湖面透視壓縮下的水平細微波紋（橫向輕曳、縱向微顫），讓屋簷、白牆、石橋倒影維持辨識度且粼粼生動
      float waveBand1 = sin(wp.y * 8.6 + wp.x * 1.35 - tw * 2.55 + h0 * 1.8);
      float waveBand2 = sin(wp.y * 16.5 - wp.x * 2.10 + tw * 3.20 - h0 * 1.4);
      float fineRipX = (waveBand1 * 0.62 + waveBand2 * 0.38) * clamp(sndEnergy * 0.92 + 0.15, 0.0, 1.25);
      float fineRipY = cos(wp.y * 11.2 + wp.x * 0.95 - tw * 2.15 + h0 * 1.2) * clamp(sndEnergy * 0.80 + 0.10, 0.0, 1.10);

      float rawDx = (gxSoft * 0.0068 + fineRipX * 0.0064 + rxSoft * 0.0072) * depthScale * amp;
      float rawDy = (gzSoft * 0.0036 + fineRipY * 0.0026 + rySoft * 0.0046) * depthScale * amp;
      float dxRef = clamp(rawDx, -0.024, 0.024);
      float dyRef = clamp(rawDy, -0.011, 0.011);

      float minRefY = min(0.992, horizonY + 0.008);
      vec2 refUv1 = vec2(
        clamp(suv.x + dxRef, 0.002, 0.998),
        clamp(suv.y + dyRef, minRefY, 0.998)
      );
      // 第二組微偏水平碎波採樣，呈現水墨倒影微微暈散晃動的質感
      float shimmerX = waveBand2 * 0.0028 * amp * depthScale;
      vec2 refUv2 = vec2(
        clamp(suv.x + dxRef * 0.55 + shimmerX, 0.002, 0.998),
        clamp(suv.y + dyRef * 0.45, minRefY, 0.998)
      );
      vec3 refCol = mix(sampleScene(refUv1), sampleScene(refUv2), 0.32);

      // 將水面波脊天光與波谷墨影直接融於折射後的真實倒影之上
      vec3 waterLit = refCol;
      waterLit = mix(waterLit, lightCol, clamp(lightAlpha * 1.05, 0.0, 0.36));
      waterLit = mix(waterLit, inkCol, clamp(inkAlpha * 0.95, 0.0, 0.28));

      // 在岸線柔化過渡區平滑混入折射倒影，同時保留純表層微瀾高光
      float surfSum = lightAlpha + inkAlpha;
      float surfA = clamp(surfSum, 0.0, isPortrait ? 0.36 : 0.48);
      float surfNorm = surfSum > surfA && surfSum > 0.0001 ? (surfA / surfSum) : 1.0;
      vec3 surfPremul = (lightCol * lightAlpha + inkCol * inkAlpha) * surfNorm;

      alpha = mix(surfA, 1.0, refractBlend);
      wPremul = mix(surfPremul, waterLit, refractBlend);
    } else {
      float rawSum = lightAlpha + inkAlpha;
      float wTotalA = clamp(rawSum, 0.0, isPortrait ? 0.36 : 0.48);
      float normScale = rawSum > wTotalA && rawSum > 0.0001 ? (wTotalA / rawSum) : 1.0;
      wPremul = (lightCol * lightAlpha + inkCol * inkAlpha) * normScale;
      alpha = wTotalA;
    }
  }

  // ==========================================================
  // B. 水面蒸騰「彎彎繞繞」水氣煙絲 ＋ 大音量吹散撕裂效果（靜時如湖面嫋嫋彎煙，大聲即被打散淡去！）
  // ==========================================================
  float windSpd = clamp(uWindSpeed, 0.0, 2.2);
  float windDir = uWindVel.x >= 0.0 ? 1.0 : -1.0;
  float disp = clamp(uDisperse, 0.0, 1.0);

  // 1. 水面以上高度係數（0 = 湖面水氣源頭, 1 = 山腰高空；越高處彎擺越寬、隨風斜仰越強）
  float vaporBaseY = clamp(uHorizonY + 0.14, 0.56, 0.84);
  float riseH = clamp((vaporBaseY - suv.y) / max(0.25, vaporBaseY - 0.22), 0.0, 1.0);
  float shear = 0.36 + riseH * 1.35;

  // 2. 陣風鋒面橫掃（大聲來襲時一道有方向性的風浪掠過湖面把煙絲推彎吹斷）
  float sweepCoord = windDir > 0.0 ? suv.x : (1.0 - suv.x);
  float frontDelta = (sweepCoord - uGustWave) * 3.2;
  float gustBand = exp(-(frontDelta * frontDelta)) * uGustFront;

  // 3. 彎彎繞繞的水氣座標（從水面緩緩蛇行上升，微風斜曳、大聲被吹開拉扯）
  float sc = uSmokeClock;
  vec2 sp = vec2(
    (suv.x - 0.5) * smokeAspect * 1.75 - uWindPos.x * shear - uYawScroll * 0.72,
    (suv.y - vaporBaseY) * 2.35 + uWindPos.y * (0.72 + riseH * 0.58)
  );
  // 高度風切斜推與自然 S 形蛇行扭轉（讓水氣呈彎彎繞繞的絲帶身形！）
  float windTilt = clamp(uWindVel.x * 1.05, -0.52, 0.52);
  sp.x -= riseH * windTilt * (1.25 + gustBand * 0.85);
  sp.x += sin(suv.y * 9.5 + sc * 1.15 - uYawScroll * 0.85) * (0.18 + riseH * 0.28);
  sp.x -= windDir * gustBand * 0.32 * shear;
  sp.y += gustBand * 0.12;

  // 指標揮手撥煙互動（撥過即分開打旋）
  vec2 toPtr = suv - uPointer;
  toPtr.x *= aspect;
  float ptrDist2 = dot(toPtr, toPtr);
  float ptrInf = exp(-ptrDist2 * 13.0) * uPointerEnergy;
  sp -= uPointerVel * ptrInf * 0.68;
  sp += vec2(-toPtr.y, toPtr.x) * ptrInf * 0.60;

  // 4. 雙層旋度扭曲場（塑造線香／晨霧般彎彎繞繞的螺旋捲曲軌跡！）
  vec2 q = vec2(
    fbm3(sp * 0.92 + vec2(-windDir * sc * 0.42, sc * 0.48)),
    fbm3(sp * 0.92 + vec2(4.7 - windDir * sc * 0.30, 1.9 + sc * 0.62))
  );
  float curlAng = windDir * (0.75 + windSpd * 0.85 + disp * 1.10 + gustBand * 0.70);
  vec2 qCurl = rot2(curlAng) * (q - 0.5) + 0.5;

  float warpGain = 1.55 + riseH * 0.85 + windSpd * 0.85 + disp * 1.05;
  vec2 r = vec2(
    fbm3(sp * 1.12 + warpGain * qCurl + vec2(1.9 - windDir * sc * 0.45, 7.4 + sc * 0.74)),
    fbm3(sp * 1.12 + warpGain * qCurl + vec2(8.1 - windDir * sc * 0.38, 3.2 + sc * 0.82))
  );
  vec2 eddy = vec2(-(r.y - 0.5), r.x - 0.5) * (0.72 + windSpd * 0.95 + disp * 1.15);

  // 5. 三道彎彎繞繞的水氣煙絲（Ridge Filaments：清晰辨識為嫋嫋捲煙，絕非一整塊平霧！）
  float f1 = fbm4(sp * vec2(0.88, 1.38) + r * 1.32 + eddy * 0.85 + vec2(-windDir * sc * 0.25, sc * 0.56));
  float f2 = fbm3(sp * vec2(1.42, 2.05) + r * 1.65 - eddy * 1.10 + vec2(3.4 - windDir * sc * 0.52, sc * 0.72));

  // 利用平滑脊線函式 (1 - |2f - 1|) 切出纖細蜿蜒的捲曲水氣絲帶（全程無 pow 負值，手機零 NaN！）
  float ridge1 = clamp(1.0 - abs(f1 * 2.0 - 1.02), 0.0, 1.0);
  float ridge2 = clamp(1.0 - abs(f2 * 2.0 - 1.04), 0.0, 1.0);
  // 疊加一道沿水面蜿蜒盤旋的 S 形水氣主脈，讓彎繞形體一眼可辨
  float windPhase = sp.x * 1.65 + sin(sp.y * 2.25 + (q.x - 0.5) * 3.8) * 1.35 + (r.x - 0.5) * 2.6;
  float curlRibbon = clamp(1.0 - abs(sin(windPhase)), 0.0, 1.0);
  curlRibbon = (curlRibbon * curlRibbon * curlRibbon) * smoothstep(0.32, 0.74, f1);

  float strandA = ridge1 * ridge1 * ridge1;
  float strandB = ridge2 * ridge2 * ridge2 * ridge2;
  float cohesiveSmoke = clamp(
    strandA * 0.68 +
    strandB * 0.48 +
    curlRibbon * 0.56 +
    smoothstep(0.60, 0.88, f1) * 0.18,
    0.0,
    1.0
  );

  // 6. 大音量「打散」物理撕裂（音量越大 disp 越高：高頻湍流將完整煙絲切斷成零星殘縷並吹淡消散！）
  float shredField = fbm3(sp * vec2(2.65, 3.15) + eddy * 2.35 + vec2(-windDir * sc * 1.25, sc * 1.10));
  float breakCut = disp * 0.64 + gustBand * 0.24;
  float shredMask = smoothstep(breakCut, breakCut + 0.34, shredField);
  // 音量大時：連續煙絲被撕開成散碎餘煙，同時整體濃度明顯稀釋（最多吹散約 74%），聲止再緩緩重聚！
  float brokenWisps = strandB * smoothstep(0.45, 0.86, shredField) * (0.45 + disp * 0.40);
  float smokeDensity = mix(cohesiveSmoke, cohesiveSmoke * shredMask * 0.48 + brokenWisps * 0.42, clamp(disp * 1.15 + gustBand * 0.35, 0.0, 1.0));
  smokeDensity *= (1.0 - clamp(disp * 0.62 + gustBand * 0.18, 0.0, 0.74));
  smokeDensity *= (1.0 - ptrInf * 0.82);

  // 7. 水面水氣垂直分佈：從湖面 (suv.y ≈ 0.84) 嫋嫋蒸騰至屋簷與山腰 (suv.y ≈ 0.24)，湖面與岸際最清晰
  float bandTop = mix(0.24, 0.16, clamp(windSpd * 0.55, 0.0, 1.0));
  float waterVaporMask =
    smoothstep(bandTop, bandTop + 0.20, suv.y) *
    (1.0 - smoothstep(0.72, 0.90, suv.y));
  // 近水面處多一層柔潤蒸騰權重
  float lakeLift = 0.78 + 0.36 * smoothstep(0.44, 0.68, suv.y);
  float seamMask = mix(waterVaporMask * lakeLift, 1.0, clamp(uSeamMist * 1.15, 0.0, 1.0));

  float portraitRelief = isPortrait ? 0.74 : 1.0;
  // 靜時與微風皆保留清晰優雅的彎繞水氣煙絲；大音量時已由上方 shredMask 與濃度衰減真正吹散！
  float baseSmokeVis = (0.20 + uAmbientMist * 0.42 + clamp(windSpd, 0.0, 0.45) * 0.18) * portraitRelief;
  float smokeAlpha = smokeDensity * seamMask * (baseSmokeVis + uSeamMist * 0.58) * villageVis;

  // 出海／歸岸轉場瞬間掠過一道短暫輕煙雲氣（過場完畢即完全消散，絕不殘留霧罩）
  float transitWisp = sin(oceanP * 3.14159) * smoothstep(0.42, 0.86, f1) * 0.28;
  float seamVeil = uSeamMist * 0.36 * (0.68 + 0.32 * f1) * villageVis;
  float maxMistAlpha = mix(isPortrait ? 0.34 : 0.44, 0.68, clamp(uSeamMist, 0.0, 1.0));
  smokeAlpha = clamp(smokeAlpha + seamVeil + transitWisp, 0.0, maxMistAlpha);

  // 捲煙層次色澤：亮部呈水氣宣白微光、彎折陰面帶淡青墨煙韻，呈現真實「煙」的立體捲紋！
  float inkFold = smoothstep(0.42, 1.02, length(q)) * (0.20 + (1.0 - disp) * 0.08 + uBass * 0.06);
  vec3 smokeCol = mix(min(vec3(1.0), uMistColor + vec3(0.05)), uInkColor, inkFold);

  // 標準 Premultiplied Alpha 輸出：徹底杜絕 iOS Safari / Android 行動端 WebGL 合成器將淡煙誤合成為純白遮蔽物！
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
    this.smokeClock = 0;
    this.yawScroll = 0;
    this.prevYaw = -250;
    this.smoothedSeamMist = 0;
    this.acousticGust = 0;

    // 物理動量風場狀態（供真煙流體、遠山邊緣高斯微粒與雨雪同步共用同一陣山風！）
    this.windDir = 1;
    this.windVelX = 0.05;
    this.windVelY = 0.04;
    this.windPosX = 0;
    this.windPosY = 0;
    this.windSpeed = 0;
    this.gustWave = 2.0;
    this.gustFront = 0;
    this.gustCooldown = 0;
    this.smokeDisperse = 0;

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

  getWindState() {
    return {
      vx: this.windVelX,
      vy: this.windVelY,
      speed: this.windSpeed,
      dir: this.windDir,
      gust: this.acousticGust,
      front: this.gustFront,
      posX: this.windPosX,
      posY: this.windPosY,
    };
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
      'uSmokeClock',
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
      'uWindPos',
      'uWindVel',
      'uWindSpeed',
      'uGustWave',
      'uGustFront',
      'uDisperse',
      'uPointer',
      'uPointerVel',
      'uPointerEnergy',
      'uRipples',
      'uSceneA',
      'uSceneB',
      'uSceneMix',
      'uHasScene',
      'uHorizonY',
    ];
    for (const n of names) {
      this.uniforms[n] = gl.getUniformLocation(prog, n);
    }

    const createSceneTex = () => {
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA,
        1,
        1,
        0,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        new Uint8Array([0, 0, 0, 0])
      );
      return tex;
    };
    this.sceneTexA = createSceneTex();
    this.sceneTexB = createSceneTex();
    gl.uniform1i(this.uniforms.uSceneA, 0);
    gl.uniform1i(this.uniforms.uSceneB, 1);

    gl.disable(gl.DEPTH_TEST);
    gl.clearColor(0, 0, 0, 0);
    this.ready = true;
    this.resize();
  }

  resize() {
    if (!this.gl || this.gl.isContextLost()) return;
    // 柔霧與水面倒影折射以 0.42–0.82 比例渲染，兼顧倒影清晰度與一般電腦／手機流暢度
    const scale = this.isSoftware ? 0.42 : this.isMobile ? 0.60 : 0.80;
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

  updateAndRender({
    dt,
    yaw,
    seamMist = 0,
    pendingSegment = false,
    sound = null,
    seasonCfg = null,
    oceanProgress = 0,
    sceneCanvases = null,
    horizonY = 0.555,
  }) {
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

    const peakVal = Math.max(snd.peak || 0, (snd.micPeak || 0) * 1.2);
    if (peakVal > 0.12) {
      // 敲擊／拍掌等短促突波以柔和阻尼轉化為一陣舒緩推動的風勢，絕不瞬跳暴衝！
      this.acousticGust = Math.min(1.0, this.acousticGust + peakVal * 0.42);
    }
    this.acousticGust *= Math.exp(-dt * 1.15);

    // === 「如煙遇風」舒緩物理動量風場（確保手機窄屏敲擊或吹氣時煙縷仍清晰可辨、慢韻飄捲不暴走！）===
    this.gustCooldown = Math.max(0, this.gustCooldown - dt);
    const windEnergy = clamp(
      (snd.level || 0) * 0.72 + (snd.bass || 0) * 0.36 + (snd.mid || 0) * 0.28 + this.acousticGust * 0.45,
      0,
      1.15
    );

    // 陣風突波來臨時觸發一道舒緩橫掃山谷的風浪鋒面（約 2.2 秒從容掠過畫面，清晰看見煙絲被推彎打旋）
    if ((peakVal > 0.14 || (snd.level || 0) > 0.22) && this.gustCooldown <= 0) {
      if (Math.sin(this.time * 0.19) < -0.35 && this.windSpeed < 0.18) {
        this.windDir = -this.windDir;
      }
      this.gustWave = -0.18;
      this.gustFront = clamp(0.40 + windEnergy * 0.45, 0.38, 0.92);
      this.gustCooldown = 1.35;
    }

    // 手機直屏畫面較窄，橫向速度再降 ~28%，讓每縷捲煙在螢幕上皆保持每秒約 12%–22% 畫寬的優雅飄速！
    const mobilePace = window.innerWidth < window.innerHeight ? 0.72 : 1.0;
    const targetVx = this.windDir * (0.032 + windEnergy * 0.28 + this.gustFront * 0.14) * mobilePace;
    const targetVy = (0.028 + (snd.bass || 0) * 0.14 + windEnergy * 0.09) * mobilePace;
    // 空氣黏滯慣性：敲擊瞬間平滑加速（2.8）、聲止緩緩滑行消散（0.95），如線香遇微風般優雅
    const vxRate = Math.abs(targetVx) > Math.abs(this.windVelX) ? 2.8 : 0.95;
    const vyRate = targetVy > this.windVelY ? 2.6 : 1.05;
    this.windVelX += (targetVx - this.windVelX) * (1 - Math.exp(-dt * vxRate));
    this.windVelY += (targetVy - this.windVelY) * (1 - Math.exp(-dt * vyRate));

    this.windPosX += this.windVelX * dt;
    this.windPosY += this.windVelY * dt;
    if (Math.abs(this.windPosX) > 240) this.windPosX = this.windPosX % 120;
    if (Math.abs(this.windPosY) > 240) this.windPosY = this.windPosY % 120;

    // 將實際風速映射為 0..1.15 的視覺捲動強度（讓捲曲、斜拉清晰可見，但位移保持從容不刺眼！）
    const rawSpeed = clamp(Math.max(0, Math.hypot(this.windVelX, this.windVelY) - 0.035) * 2.4, 0, 1.15);
    this.windSpeed += (rawSpeed - this.windSpeed) * (1 - Math.exp(-dt * 3.0));
    // 捲動時鐘慢韻推進（0.09..0.34/s），讓肉眼能清楚追蹤每一縷煙捲與渦旋！
    this.smokeClock += (0.09 + this.windSpeed * 0.18 + (snd.high || 0) * 0.07) * dt;

    if (this.gustFront > 0.005) {
      this.gustWave += (0.42 + this.windSpeed * 0.28) * dt;
      this.gustFront *= Math.exp(-dt * 0.85);
      if (this.gustWave > 1.55) this.gustFront = 0;
    }

    // 音量大時快速將水面煙絲打散淡去（4.8/s），安靜後緩緩重新聚起彎繞水氣（0.52/s）！
    const targetDisperse = clamp(
      Math.max(0, (snd.level || 0) - 0.16) * 1.48 + this.acousticGust * 0.62,
      0,
      1.0
    );
    const dispRate = targetDisperse > this.smokeDisperse ? 4.8 : 0.52;
    this.smokeDisperse += (targetDisperse - this.smokeDisperse) * (1 - Math.exp(-dt * dispRate));

    // 麥克風聲音突波自動於湖面／海面激起物理液態擴散波環（無聲時不觸發）
    this.soundRippleCooldown = Math.max(0, this.soundRippleCooldown - dt);
    const trig = Math.max(snd.peak || 0, (snd.micPeak || 0) * 1.35);
    if ((trig > 0.09 || (snd.level || 0) > 0.16) && this.soundRippleCooldown <= 0) {
      const rx = window.innerWidth * (0.16 + Math.random() * 0.68);
      const minY = lerp(0.60, 0.50, oceanProgress);
      const ry = window.innerHeight * (minY + Math.random() * (0.91 - minY));
      this.addLiquidRipple(rx, ry, 0.72 + (snd.bass || 0) * 0.95 + trig * 0.55);
      this.soundRippleCooldown = (snd.level || 0) > 0.45 ? 0.22 : 0.36;
    }

    // 衰減撥煙速度與能量
    const decay = Math.exp(-dt * 2.1);
    this.pointerEnergy *= decay;
    this.pointerVel[0] *= decay;
    this.pointerVel[1] *= decay;

    // 更新液態水波環壽命與 360° 視差
    const ripFlat = new Float32Array(24);
    let maxRippleStr = 0;
    for (let i = 0; i < 6; i++) {
      const rp = this.ripples[i];
      if (rp.strength > 0.005) {
        rp.age += dt;
        rp.x -= yawDelta * 0.003;
        if (rp.age > 3.6) rp.strength = 0;
        else if (rp.strength > maxRippleStr) maxRippleStr = rp.strength;
      }
      ripFlat[i * 4 + 0] = rp.x;
      ripFlat[i * 4 + 1] = rp.y;
      ripFlat[i * 4 + 2] = rp.age;
      ripFlat[i * 4 + 3] = rp.strength;
    }

    if (!this.ready || !this.gl || this.gl.isContextLost()) return;

    const gl = this.gl;
    const u = this.uniforms;
    gl.useProgram(this.program);
    gl.clear(gl.COLOR_BUFFER_BIT);

    // 僅於有聲擾、山風或擴散波環時上傳即時場景貼圖，供水面倒影光學折射（靜止無聲時零拷貝開銷！）
    const refractNeed =
      (snd.level || 0) * 1.35 + this.acousticGust * 0.42 + maxRippleStr * 1.2 + this.windSpeed * 0.25;
    let hasScene = 0;
    let sceneMix = 0;
    if (oceanProgress < 0.72 && refractNeed > 0.015 && sceneCanvases && sceneCanvases.canvasA) {
      try {
        const cA = sceneCanvases.canvasA;
        if (cA.width > 0 && cA.height > 0) {
          gl.activeTexture(gl.TEXTURE0);
          gl.bindTexture(gl.TEXTURE_2D, this.sceneTexA);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, cA);
          hasScene = 1;
          if (sceneCanvases.canvasB && sceneCanvases.mixWeight > 0.005) {
            const cB = sceneCanvases.canvasB;
            if (cB.width > 0 && cB.height > 0) {
              gl.activeTexture(gl.TEXTURE1);
              gl.bindTexture(gl.TEXTURE_2D, this.sceneTexB);
              gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, cB);
              sceneMix = clamp(sceneCanvases.mixWeight, 0, 1);
            }
          }
        }
      } catch {
        hasScene = 0;
        sceneMix = 0;
      }
    }

    gl.uniform2f(u.uRes, this.canvas.width, this.canvas.height);
    gl.uniform1f(u.uTime, this.time);
    gl.uniform1f(u.uSmokeClock, this.smokeClock);
    gl.uniform1f(u.uYawScroll, this.yawScroll);
    gl.uniform1f(u.uSeamMist, this.smoothedSeamMist);
    gl.uniform1f(u.uAmbientMist, seasonCfg ? seasonCfg.ambientMist * 1.45 : 0.34);
    gl.uniform1f(u.uOcean, clamp(oceanProgress, 0, 1));
    gl.uniform1f(u.uHasScene, hasScene);
    gl.uniform1f(u.uSceneMix, sceneMix);
    gl.uniform1f(u.uHorizonY, clamp(horizonY, 0.28, 0.80));

    gl.uniform3fv(u.uMistColor, this.mistColor);
    gl.uniform3fv(u.uInkColor, this.inkColor);

    gl.uniform1f(u.uSoundLevel, snd.level || 0);
    gl.uniform1f(u.uBass, snd.bass || 0);
    gl.uniform1f(u.uMid, snd.mid || 0);
    gl.uniform1f(u.uHigh, snd.high || 0);
    gl.uniform1f(u.uGust, this.acousticGust);

    gl.uniform2f(u.uWindPos, this.windPosX, this.windPosY);
    gl.uniform2f(u.uWindVel, this.windVelX, this.windVelY);
    gl.uniform1f(u.uWindSpeed, this.windSpeed);
    gl.uniform1f(u.uGustWave, this.gustWave);
    gl.uniform1f(u.uGustFront, this.gustFront);
    gl.uniform1f(u.uDisperse, this.smokeDisperse);

    gl.uniform2fv(u.uPointer, this.pointer);
    gl.uniform2fv(u.uPointerVel, this.pointerVel);
    gl.uniform1f(u.uPointerEnergy, this.pointerEnergy);
    gl.uniform4fv(u.uRipples, ripFlat);

    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }
}
