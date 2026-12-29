// 無盡奔流 3D 水墨滄海世界（萬里南冥・四境流轉）：
// 1. 閉合 360° 全天穹球體＋四境天光流轉（煙波初晴 → 金霞破雲 → 青綠雲海 → 月映天池，隨航程無縫演變！）
// 2. 無盡 3D 實時奔流墨海（隨大鵬速度向後疾湧、隨四境變換海色與日金／月銀波光、大鵬翼影與 V 形後退浪尾）
// 3. 3D 宋畫皴法雕塑海島奇景（蓬萊仙峰、臨海孤亭、雙峰海岬，山腳自然溶入海霧零貼片感，沿左右航道連綿推移）
// 4. 遠洋孤帆（5 艘古風片帆點綴遠海顯現萬里尺度）、破雲天光柱（丁達爾柔光）、伴飛白鷗群（9 隻遠空飛鳥）
// 5. 多層立體飛雲帶、72 條高速流風氣線與離岸退遠水鄉長卷
import * as THREE from 'three';

const clamp = (x, a, b) => Math.min(Math.max(x, a), b);
const lerp = (a, b, t) => a + (b - a) * t;

// 四境天光色彩配置（隨航程 travelZ 循環柔和過渡，讓每次飛越遠海皆如展開長卷新篇！）
const REALM_PALETTES = [
  // 0: 煙波初晴（宣紙淡青・清朗晨暉）
  {
    zenith: new THREE.Color(0.84, 0.88, 0.88),
    midSky: new THREE.Color(0.92, 0.94, 0.92),
    horizon: new THREE.Color(0.96, 0.95, 0.91),
    deepSea: new THREE.Color(0.24, 0.32, 0.36),
    midSea: new THREE.Color(0.56, 0.66, 0.68),
    sunTint: new THREE.Color(1.0, 0.96, 0.86),
    mtnTint: new THREE.Color(0.32, 0.38, 0.41),
    moonVis: 0.0,
    rayVis: 0.55,
  },
  // 1: 金霞破雲（赭石暖金・破雲日暉）
  {
    zenith: new THREE.Color(0.76, 0.80, 0.84),
    midSky: new THREE.Color(0.95, 0.89, 0.82),
    horizon: new THREE.Color(0.99, 0.90, 0.78),
    deepSea: new THREE.Color(0.24, 0.28, 0.35),
    midSea: new THREE.Color(0.58, 0.56, 0.55),
    sunTint: new THREE.Color(1.0, 0.84, 0.62),
    mtnTint: new THREE.Color(0.36, 0.34, 0.36),
    moonVis: 0.0,
    rayVis: 0.95,
  },
  // 2: 青綠雲海（千里江山・石青石綠）
  {
    zenith: new THREE.Color(0.74, 0.85, 0.86),
    midSky: new THREE.Color(0.88, 0.93, 0.91),
    horizon: new THREE.Color(0.94, 0.96, 0.93),
    deepSea: new THREE.Color(0.18, 0.34, 0.36),
    midSea: new THREE.Color(0.46, 0.64, 0.63),
    sunTint: new THREE.Color(0.96, 0.98, 0.92),
    mtnTint: new THREE.Color(0.22, 0.38, 0.37),
    moonVis: 0.0,
    rayVis: 0.65,
  },
  // 3: 月映天池（花青黛暮・宣銀滿月）
  {
    zenith: new THREE.Color(0.32, 0.39, 0.48),
    midSky: new THREE.Color(0.56, 0.64, 0.70),
    horizon: new THREE.Color(0.80, 0.84, 0.86),
    deepSea: new THREE.Color(0.14, 0.20, 0.28),
    midSea: new THREE.Color(0.38, 0.47, 0.55),
    sunTint: new THREE.Color(0.92, 0.95, 1.0),
    mtnTint: new THREE.Color(0.20, 0.26, 0.34),
    moonVis: 1.0,
    rayVis: 0.22,
  },
];

// =========================================================================
// 1. 閉合 360° 全天穹與四境天光遠山著色器（水天一色、破雲日暉／宣銀明月、緩退連綿遠岸）
// =========================================================================

const SKY_VERT = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    vec4 wp = modelMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const SKY_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uOpacity;
  uniform float uTravelZ;
  uniform vec3 uZenithCol;
  uniform vec3 uMidSkyCol;
  uniform vec3 uHorizonCol;
  uniform vec3 uSunTint;
  uniform vec3 uMtnTint;
  uniform float uMoonVis;

  varying vec3 vDir;

  float hash11(float p) {
    p = fract(p * 0.1031);
    p *= p + 33.33;
    p *= p + p;
    return fract(p);
  }

  float vnoise1(float x) {
    float i = floor(x);
    float f = fract(x);
    float u = f * f * (3.0 - 2.0 * f);
    return mix(hash11(i), hash11(i + 1.0), u);
  }

  float fbm1(float x) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * vnoise1(x);
      x = x * 2.04 + 13.7;
      a *= 0.5;
    }
    return v;
  }

  float hash21(vec2 p) {
    p = fract(p * vec2(127.1, 311.7));
    p += dot(p, p + 34.5);
    return fract(p.x * p.y);
  }

  float vnoise2(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
      mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }

  void main() {
    vec3 d = normalize(vDir);
    float elev = d.y;
    float az = atan(d.x, -d.z);

    // 1. 四境流轉天光漸層（水天無縫一色）
    vec3 col = mix(uHorizonCol, uMidSkyCol, smoothstep(0.0, 0.19, elev));
    col = mix(col, uZenithCol, smoothstep(0.16, 0.62, elev));

    // 正前方遠海破雲柔光暈（初晴柔暉／金霞紅暉／月映銀暈；避免 pow(負值, 2.0) 於行動端 GPU 產生 NaN）
    float azG = az * 1.45;
    float elG = (elev - 0.085) * 5.6;
    float sunGlow = exp(-(azG * azG)) * exp(-(elG * elG));
    col += uSunTint * (0.095 + (1.0 - uMoonVis) * 0.04) * sunGlow;

    // 月映天池境域：遠海天際升起一輪溫潤宣銀滿月與柔月華！
    if (uMoonVis > 0.02 && elev > 0.01) {
      vec2 moonOff = vec2(az - 0.08, elev - 0.145);
      float md = length(moonOff * vec2(1.0, 1.02));
      float moonDisc = 1.0 - smoothstep(0.030, 0.036, md);
      float moonHalo = exp(-md * 9.5) * 0.34;
      col += vec3(0.96, 0.97, 0.99) * (moonDisc * 0.85 + moonHalo) * uMoonVis;
    }

    // 2. 高空極遼闊絲綢雲層（隨前進穩定流過穹頂）
    if (elev > 0.015) {
      vec2 skyUv = vec2(d.x / (elev + 0.22), (-d.z / (elev + 0.22)) + uTravelZ * 0.015);
      float c1 = vnoise2(skyUv * 0.82 + vec2(0.0, -uTime * 0.04));
      float c2 = vnoise2(skyUv * 1.85 - vec2(uTime * 0.02, uTime * 0.06));
      float cloud = smoothstep(0.42, 0.80, c1 * 0.62 + c2 * 0.38) *
                    smoothstep(0.015, 0.16, elev) * (1.0 - smoothstep(0.58, 0.92, elev));
      vec3 cloudLight = min(vec3(1.0), mix(uHorizonCol, uSunTint, 0.32) + vec3(0.05));
      vec3 cloudShade = mix(uMidSkyCol, uMtnTint, 0.22);
      col = mix(col, mix(cloudShade, cloudLight, smoothstep(0.42, 0.78, c1)), cloud * 0.66);
    }

    // 3. 左右遠岸連綿宋畫青墨海山（完全連續於天際線；中央航道開闊留白顯萬里遼闊）
    float openChannel = smoothstep(0.22, 0.64, abs(az));
    float flankSign = az >= 0.0 ? 1.0 : -1.0;
    float drift = uTravelZ * 0.010 * flankSign;

    float rFar = fbm1(az * 3.6 + drift * 0.65 + 2.4) * 0.108 * openChannel;
    float mFar = (1.0 - smoothstep(rFar - 0.008, rFar + 0.010, elev)) * smoothstep(-0.004, 0.018, elev);
    vec3 farMtnCol = mix(uHorizonCol, uMtnTint, 0.44);
    col = mix(col, farMtnCol, mFar * 0.78);

    float outerCoast = smoothstep(0.44, 0.98, abs(az));
    float rMid = (fbm1(az * 5.0 + drift * 1.55 + 7.1) * 0.135 + 0.012) * outerCoast;
    float mMid = (1.0 - smoothstep(rMid - 0.005, rMid + 0.008, elev)) * smoothstep(-0.004, 0.020, elev);
    float mHeightShade = clamp((rMid - elev) / max(0.02, rMid), 0.0, 1.0);
    vec3 midMtnCol = mix(uMtnTint, uHorizonCol, smoothstep(0.0, 0.82, mHeightShade) * 0.62);
    col = mix(col, midMtnCol, mMid * 0.82);

    // 地平線以下與無盡海面遠處完全統一，水天一色零接縫
    col = mix(uHorizonCol, col, smoothstep(-0.012, 0.008, elev));

    gl_FragColor = vec4(col, uOpacity);
  }
`;

// =========================================================================
// 2. 無盡 3D 奔流墨海著色器（隨四境流轉海色、日金／月銀波光長帶、翼影與後退 V 形浪尾）
// =========================================================================

const OCEAN_VERT = /* glsl */ `
  varying vec3 vWorldPos;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const OCEAN_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uOpacity;
  uniform vec2 uTravel;
  uniform float uSpeedNorm;
  uniform float uSound;
  uniform vec3 uDeepSea;
  uniform vec3 uMidSea;
  uniform vec3 uHorizonCol;
  uniform vec3 uSunTint;
  uniform vec3 uCamPos;
  uniform vec2 uPengWorldXZ;
  uniform float uPengAlt;
  uniform vec4 uWakes[8];

  varying vec3 vWorldPos;

  float hash21(vec2 p) {
    p = fract(p * vec2(127.1, 311.7));
    p += dot(p, p + 34.5);
    return fract(p.x * p.y);
  }

  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
      mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }

  void main() {
    vec3 toFrag = vWorldPos - uCamPos;
    float dist = length(toFrag.xz);

    vec2 seaP = vec2(vWorldPos.x + uTravel.x, vWorldPos.z - uTravel.y);
    float nearDetail = 1.0 - smoothstep(22.0, 145.0, dist);
    float midDetail = 1.0 - smoothstep(65.0, 210.0, dist);

    float t = uTime * (1.2 + uSound * 0.8);
    float nBase = vnoise(seaP * vec2(0.075, 0.055) + vec2(0.0, t * 0.14));
    float swell1 = sin(seaP.y * 0.32 + seaP.x * 0.06 + nBase * 3.2 + t * 0.85);
    float swell2 = cos(seaP.y * 0.56 - seaP.x * 0.14 + nBase * 2.4 - t * 0.65);

    float streakScale = mix(0.24, 0.17, clamp(uSpeedNorm, 0.0, 1.0));
    float nFast = vnoise(seaP * vec2(0.28, streakScale) + vec2(nBase * 1.4, 0.0));
    float waveH = swell1 * 0.45 + swell2 * 0.30 + (nFast - 0.5) * 0.55 * nearDetail;
    float slope = (swell1 * 0.55 + swell2 * 0.45) * midDetail + (nFast - 0.5) * 0.65 * nearDetail;

    vec3 viewDir = normalize(toFrag);
    float fresnel = pow(max(0.0001, 1.0 - clamp(abs(viewDir.y), 0.0, 1.0)), 2.5);
    vec3 col = mix(uDeepSea, uMidSea, clamp(fresnel * 0.78 + smoothstep(-0.6, 0.9, slope) * 0.25, 0.0, 1.0));

    float inkCrest = smoothstep(0.18, 0.75, -waveH) * nearDetail;
    col = mix(col, uDeepSea * 0.72, inkCrest * 0.38);

    float foamMask = smoothstep(0.46, 0.92, waveH + uSpeedNorm * 0.08) * (0.28 + nearDetail * 0.72);
    col = mix(col, min(vec3(1.0), uHorizonCol + vec3(0.06)), foamMask * 0.46);

    // 遠海日金／月銀波光長帶
    float az = atan(viewDir.x, -viewDir.z);
    float azT = az * 2.1;
    float sunTrack = exp(-(azT * azT)) * smoothstep(14.0, 128.0, dist);
    float glint = smoothstep(0.10, 0.76, slope + 0.26) * sunTrack;
    col += uSunTint * 0.18 * glint * (0.55 + 0.45 * midDetail);

    // 大鵬移動翼影
    vec2 dPeng = vWorldPos.xz - uPengWorldXZ;
    float shScale = 1.0 + clamp(uPengAlt, 0.0, 12.0) * 0.18;
    vec2 sd = vec2(dPeng.x / (3.2 * shScale), dPeng.y / (2.0 * shScale));
    float shadow = exp(-dot(sd, sd)) * clamp(1.15 - uPengAlt / 10.5, 0.0, 0.85);
    col = mix(col, uDeepSea * 0.50, shadow * 0.48);

    // 隨海浪向後奔退的 V 形水擊白浪波環
    float wakeLight = 0.0;
    float wakeInk = 0.0;
    for (int i = 0; i < 8; i++) {
      vec4 wk = uWakes[i];
      if (wk.w > 0.01) {
        vec2 dw = vWorldPos.xz - wk.xy;
        dw.y *= 0.68;
        float d = length(dw);
        float rad = 0.8 + wk.z * 5.2;
        float rd = (d - rad) * 0.72;
        float ring = exp(-(rd * rd)) * exp(-wk.z * 0.68) * wk.w;
        float osc = cos((d - rad) * 2.4);
        wakeLight += max(osc, 0.0) * ring * 0.68;
        wakeInk += max(-osc, 0.0) * ring * 0.34;
        float splash = exp(-d * d * 0.18) * exp(-wk.z * 1.45) * wk.w;
        wakeLight += splash * 0.72;
      }
    }
    col = mix(col, vec3(0.98, 0.97, 0.94), clamp(wakeLight, 0.0, 0.78));
    col = mix(col, uDeepSea * 0.58, clamp(wakeInk, 0.0, 0.38));

    // 遠海與天際線 1:1 絲滑溶合
    float horizonFog = smoothstep(52.0, 215.0, dist);
    col = mix(col, uHorizonCol, horizonFog);

    gl_FragColor = vec4(col, uOpacity);
  }
`;

// =========================================================================
// 3. 3D 宋畫皴法雕塑海島奇景著色器（蓬萊仙峰／臨海孤亭，山腳自動溶霧零生硬切邊！）
// =========================================================================

const ISLAND_VERT = /* glsl */ `
  varying vec3 vNormalW;
  varying vec3 vWorldPos;
  varying float vLocalY;
  varying vec3 vLocalPos;
  void main() {
    vLocalPos = position;
    vLocalY = position.y;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    vNormalW = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const ISLAND_FRAG = /* glsl */ `
  uniform float uOpacity;
  uniform float uHeightNorm;
  uniform vec3 uMtnTint;
  uniform vec3 uHorizonCol;
  uniform vec3 uSunTint;
  uniform vec3 uCamPos;

  varying vec3 vNormalW;
  varying vec3 vWorldPos;
  varying float vLocalY;
  varying vec3 vLocalPos;

  float hash21(vec2 p) {
    p = fract(p * vec2(127.1, 311.7));
    p += dot(p, p + 34.5);
    return fract(p.x * p.y);
  }

  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
      mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }

  void main() {
    float hNorm = clamp(vLocalY / max(1.0, uHeightNorm), 0.0, 1.0);
    vec3 N = normalize(vNormalW);
    vec3 L = normalize(vec3(-0.32, 0.68, -0.66));
    float ndl = smoothstep(-0.55, 0.92, dot(N, L));

    // 宋畫強烈斧劈皴與披麻皴縱向筆觸肌理（絕非平滑塑膠圓錐！）
    float strata = vnoise(vec2(vLocalPos.x * 0.45 + vLocalPos.z * 0.35, vLocalPos.y * 0.95));
    float cun = vnoise(vec2(vLocalPos.x * 1.9 + vLocalPos.z * 1.7 + strata * 1.4, vLocalPos.y * 0.36));
    float fine = vnoise(vec2(vLocalPos.x * 4.8 + vLocalPos.z * 4.2, vLocalPos.y * 1.8));
    float ridgeDot = smoothstep(0.54, 0.86, fine) * smoothstep(0.45, 0.92, hNorm);

    // 鮮明宋畫墨色層次：陰面濃松煙青黛、脊線乾筆飛白、山巔點苔松林、山腰雲氣環繞！
    vec3 deepInk = uMtnTint * 0.36;
    vec3 midInk = uMtnTint * 0.88;
    vec3 litPaper = mix(uHorizonCol, uSunTint, 0.18);
    float lightMix = clamp(ndl * 0.78 + (cun - 0.5) * 0.55 + (strata - 0.5) * 0.28, 0.0, 1.0);
    vec3 col = mix(deepInk, mix(midInk, litPaper, 0.52), lightMix);

    // 山脊與崖面點苔松林濃墨筆觸
    col = mix(col, deepInk * 0.62, ridgeDot * 0.68);
    // 山腰留白雲帶（宋畫招牌「雲斷山腰」，徹底打破生硬山體塊面感！）
    float wmD = (hNorm - 0.34) * 5.2;
    float waistMist = exp(-(wmD * wmD)) * smoothstep(0.32, 0.78, strata);
    col = mix(col, uHorizonCol, waistMist * 0.56);

    // 迎光面吃進日霞／月銀微光邊緣
    float rim = pow(max(0.0001, 1.0 - clamp(abs(dot(N, normalize(uCamPos - vWorldPos))), 0.0, 1.0)), 2.5);
    col += uSunTint * rim * 0.18 * hNorm;

    // 山腳柔和溶入海霧
    float baseMist = 1.0 - smoothstep(0.0, 0.32, hNorm);
    col = mix(col, uHorizonCol, baseMist * 0.84);

    float dist = length(vWorldPos.xz - uCamPos.xz);
    float aerial = smoothstep(55.0, 215.0, dist);
    float nearFade = smoothstep(14.0, 32.0, dist);
    col = mix(col, uHorizonCol, aerial * 0.86);

    float alpha = uOpacity * (1.0 - smoothstep(185.0, 222.0, dist)) * nearFade * smoothstep(-0.02, 0.12, hNorm);
    if (alpha < 0.01) discard;
    gl_FragColor = vec4(col, alpha);
  }
`;

// =========================================================================
// 4. 離岸過渡長卷著色器（出海時村莊海灣順勢退遠溶入雲水）
// =========================================================================

const DEPART_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const DEPART_FRAG = /* glsl */ `
  uniform sampler2D uPano;
  uniform float uOpacity;
  uniform float uMistWash;
  uniform vec3 uMistColor;
  varying vec2 vUv;

  void main() {
    vec3 col = texture2D(uPano, vUv).rgb;
    col = mix(col, uMistColor, uMistWash * 0.55);
    float edgeFade = smoothstep(0.0, 0.14, vUv.y) * (1.0 - smoothstep(0.86, 1.0, vUv.y));
    gl_FragColor = vec4(col, uOpacity * edgeFade);
  }
`;

// =========================================================================
// 5. 程式手繪立體飛雲帶與破雲天光柱貼圖（精準縱橫比例，100% 柔雲無任何矩形邊線！）
// =========================================================================

function createInkCloudTexture() {
  const w = 512;
  const h = 192;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  g.clearRect(0, 0, w, h);

  const puffs = [
    { x: 0.26, y: 0.54, rx: 0.16, ry: 0.28, a: 0.42 },
    { x: 0.41, y: 0.46, rx: 0.21, ry: 0.34, a: 0.54 },
    { x: 0.56, y: 0.50, rx: 0.22, ry: 0.32, a: 0.56 },
    { x: 0.70, y: 0.55, rx: 0.16, ry: 0.26, a: 0.40 },
    { x: 0.48, y: 0.60, rx: 0.26, ry: 0.22, a: 0.28 },
  ];
  for (const p of puffs) {
    const cx = p.x * w;
    const cy = p.y * h;
    const rxPx = p.rx * w;
    const ryPx = p.ry * h; // 嚴格以畫布高度 h 計算縱向半徑，絕不碰觸上下邊界！
    g.save();
    g.translate(cx, cy);
    g.scale(1, ryPx / rxPx);
    const grad = g.createRadialGradient(0, -rxPx * 0.14, rxPx * 0.04, 0, 0, rxPx);
    grad.addColorStop(0, `rgba(252, 250, 245, ${Math.min(0.88, p.a * 1.25)})`);
    grad.addColorStop(0.48, `rgba(226, 232, 234, ${p.a * 0.78})`);
    grad.addColorStop(0.76, `rgba(176, 188, 194, ${p.a * 0.28})`);
    grad.addColorStop(1, 'rgba(176, 188, 194, 0)');
    g.fillStyle = grad;
    g.beginPath();
    g.arc(0, 0, rxPx, 0, Math.PI * 2);
    g.fill();
    g.restore();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createSunbeamTexture() {
  const w = 128;
  const h = 256;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  g.clearRect(0, 0, w, h);

  // 使用柔焦徑向光柱避免任何硬直矩形邊
  g.save();
  g.translate(w * 0.5, h * 0.5);
  g.scale(0.5, 1.0);
  const grad = g.createRadialGradient(0, 0, 4, 0, 0, h * 0.48);
  grad.addColorStop(0.0, 'rgba(255, 248, 232, 0.30)');
  grad.addColorStop(0.45, 'rgba(255, 247, 228, 0.16)');
  grad.addColorStop(0.82, 'rgba(255, 246, 226, 0.04)');
  grad.addColorStop(1.0, 'rgba(255, 246, 226, 0.0)');
  g.fillStyle = grad;
  g.beginPath();
  g.arc(0, 0, h * 0.48, 0, Math.PI * 2);
  g.fill();
  g.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * 建構巉巖層疊的宋畫雕塑列島幾何（多脊錯落＋自然崖階，絕非生硬平滑圓錐！）
 */
function createInkIslandGeometry(seed = 1, style = 'spire') {
  const geo = new THREE.PlaneGeometry(42, 36, 38, 34);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;

  const peaks =
    style === 'spire'
      ? [
          { x: -1.5, z: -0.6, rx: 6.4, rz: 5.0, h: 14.8, p: 1.35 },
          { x: 6.8, z: 1.8, rx: 7.2, rz: 5.6, h: 10.6, p: 1.25 },
          { x: -8.6, z: 2.2, rx: 6.8, rz: 5.2, h: 8.8, p: 1.30 },
          { x: 12.2, z: -1.5, rx: 5.4, rz: 4.6, h: 6.2, p: 1.25 },
          { x: -13.5, z: -2.0, rx: 4.8, rz: 4.4, h: 4.8, p: 1.25 },
        ]
      : style === 'twin'
      ? [
          { x: -7.2, z: -1.2, rx: 6.8, rz: 5.6, h: 13.8, p: 1.32 },
          { x: 7.4, z: 1.4, rx: 7.4, rz: 5.4, h: 12.2, p: 1.28 },
          { x: 0.4, z: 0.8, rx: 8.4, rz: 5.8, h: 5.8, p: 1.15 },
          { x: -13.4, z: 2.0, rx: 5.2, rz: 4.6, h: 6.6, p: 1.25 },
          { x: 13.8, z: -1.6, rx: 5.0, rz: 4.5, h: 5.4, p: 1.25 },
        ]
      : [
          // cape（廣闊連綿海岬，中央主肩平緩適宜托起臨海古亭！）
          { x: 0.0, z: 0.0, rx: 9.8, rz: 7.2, h: 10.6, p: 1.18 },
          { x: -9.5, z: 2.0, rx: 7.4, rz: 5.8, h: 8.2, p: 1.25 },
          { x: 9.2, z: -1.6, rx: 6.6, rz: 5.2, h: 6.4, p: 1.25 },
          { x: -14.8, z: -1.5, rx: 4.8, rz: 4.4, h: 4.2, p: 1.2 },
        ];

  let maxH = 1;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    let h = 0;
    for (const pk of peaks) {
      const dx = (x - pk.x) / pk.rx;
      const dz = (z - pk.z) / pk.rz;
      const d2 = dx * dx + dz * dz;
      const gVal = Math.exp(-Math.pow(d2, pk.p * 0.5));
      h = Math.max(h, gVal * pk.h);
    }
    // 宋畫山石層疊峻峭岩脊（多頻折稜＋階梯崖感）
    const crag1 = Math.abs(Math.sin(x * 0.42 + seed * 2.1 + Math.cos(z * 0.36 + seed))) * 0.28;
    const crag2 = Math.abs(Math.cos(z * 0.68 - x * 0.48 + seed * 4.3)) * 0.16;
    const terrace = Math.sin(h * 0.85) * 0.06;
    const edgeMask = clamp(1 - Math.hypot(x / 20.2, z / 17.2), 0, 1);
    const finalY = Math.max(-0.4, h * (0.80 + crag1 + crag2 + terrace) * smoothstep01(edgeMask) - 0.35);
    pos.setY(i, finalY);
    if (finalY > maxH) maxH = finalY;
  }
  geo.computeVertexNormals();
  return { geo, maxH };
}

function smoothstep01(t) {
  const c = clamp(t, 0, 1);
  return c * c * (3 - 2 * c);
}

/**
 * 在海岬山頂點綴一座精緻剪影 3D 臨海古亭（飛簷雙重屋頂＋細柱，極具宋畫萬里孤亭意境！）
 */
function createCliffPavilionMesh(mat) {
  const group = new THREE.Group();
  // 底座石台
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.15, 0.45, 6), mat);
  base.position.y = 0.22;
  group.add(base);
  // 亭身柱體
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.68, 1.15, 6), mat);
  body.position.y = 1.0;
  group.add(body);
  // 下層飛簷
  const roof1 = new THREE.Mesh(new THREE.ConeGeometry(1.55, 0.72, 6), mat);
  roof1.position.y = 1.82;
  group.add(roof1);
  // 上層重簷攢尖頂
  const roof2 = new THREE.Mesh(new THREE.ConeGeometry(1.05, 0.85, 6), mat);
  roof2.position.y = 2.48;
  group.add(roof2);
  return group;
}

/**
 * 建構遠洋古風墨影帆船（船身＋微拱古帆，於大鵬翼下數百尺海面緩緩點綴出萬里空間尺度！）
 */
function createInkSailboatGroup(hullMat, sailMat) {
  const g = new THREE.Group();
  const hullGeo = new THREE.BoxGeometry(0.45, 0.24, 1.95);
  const hull = new THREE.Mesh(hullGeo, hullMat);
  hull.position.y = 0.12;
  g.add(hull);

  // 微微受風鼓起的紙帆
  const sailGeo = new THREE.PlaneGeometry(1.25, 1.75, 4, 4);
  const sp = sailGeo.attributes.position;
  for (let i = 0; i < sp.count; i++) {
    const x = sp.getX(i);
    const y = sp.getY(i);
    const bulge = Math.cos((x / 0.65) * Math.PI * 0.5) * Math.cos((y / 0.9) * Math.PI * 0.5) * 0.26;
    sp.setZ(i, bulge);
  }
  sailGeo.computeVertexNormals();
  const sail = new THREE.Mesh(sailGeo, sailMat);
  sail.position.set(0, 1.18, 0.05);
  sail.rotation.y = Math.PI * 0.32;
  g.add(sail);
  return g;
}

export class OceanWorld3D {
  constructor(scene) {
    this.scene = scene;
    this.waterY = -3.2;
    this.root = new THREE.Group();
    this.root.visible = false;
    this.scene.add(this.root);

    this.time = 0;
    this.opacity = 0;
    this.travelX = 0;
    this.travelZ = 0;

    // 實時四境混合色彩緩衝
    this.curZenith = new THREE.Color();
    this.curMidSky = new THREE.Color();
    this.curHorizon = new THREE.Color();
    this.curDeepSea = new THREE.Color();
    this.curMidSea = new THREE.Color();
    this.curSunTint = new THREE.Color();
    this.curMtnTint = new THREE.Color();
    this.curMoonVis = 0;
    this.curRayVis = 0.55;

    this.wakes = Array.from({ length: 8 }, () => ({ x: 0, z: -20, age: 20, strength: 0 }));
    this.wakeCursor = 0;

    this._buildSkyHorizonDome();
    this._buildEndlessOceanPlane();
    this._buildDeparturePanorama();
    this._buildPassingIslands();
    this._buildPassingSailboats();
    this._buildSunbeams();
    this._buildCompanionFlock();
    this._buildPassingCloudBanks();
    this._buildWindStreaks();
  }

  _buildSkyHorizonDome() {
    const geo = new THREE.SphereGeometry(240, 48, 24);
    geo.scale(-1, 1, 1);

    const p0 = REALM_PALETTES[0];
    this.skyMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uOpacity: { value: 0 },
        uTravelZ: { value: 0 },
        uZenithCol: { value: p0.zenith.clone() },
        uMidSkyCol: { value: p0.midSky.clone() },
        uHorizonCol: { value: p0.horizon.clone() },
        uSunTint: { value: p0.sunTint.clone() },
        uMtnTint: { value: p0.mtnTint.clone() },
        uMoonVis: { value: 0 },
      },
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      transparent: true,
      depthWrite: false,
      side: THREE.FrontSide,
    });

    this.skyDome = new THREE.Mesh(geo, this.skyMat);
    this.skyDome.renderOrder = -30;
    this.root.add(this.skyDome);
  }

  _buildEndlessOceanPlane() {
    const geo = new THREE.PlaneGeometry(520, 440, 1, 1);
    geo.rotateX(-Math.PI / 2);

    const p0 = REALM_PALETTES[0];
    this.oceanMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uOpacity: { value: 0 },
        uTravel: { value: new THREE.Vector2(0, 0) },
        uSpeedNorm: { value: 0.6 },
        uSound: { value: 0 },
        uDeepSea: { value: p0.deepSea.clone() },
        uMidSea: { value: p0.midSea.clone() },
        uHorizonCol: { value: p0.horizon.clone() },
        uSunTint: { value: p0.sunTint.clone() },
        uCamPos: { value: new THREE.Vector3(0, 2.5, 10) },
        uPengWorldXZ: { value: new THREE.Vector2(0, -6) },
        uPengAlt: { value: 5.0 },
        uWakes: { value: this.wakes.map((w) => new THREE.Vector4(w.x, w.z, w.age, w.strength)) },
      },
      vertexShader: OCEAN_VERT,
      fragmentShader: OCEAN_FRAG,
      transparent: true,
      depthWrite: false,
      side: THREE.FrontSide,
    });

    this.oceanMesh = new THREE.Mesh(geo, this.oceanMat);
    this.oceanMesh.position.set(0, this.waterY, -80);
    this.oceanMesh.renderOrder = -22;
    this.root.add(this.oceanMesh);
  }

  _buildDeparturePanorama() {
    const radius = 58.0;
    const arcAngle = THREE.MathUtils.degToRad(126);
    const height = 60.0;
    const geo = new THREE.CylinderGeometry(radius, radius, height, 44, 4, true, Math.PI - arcAngle * 0.5, arcAngle);
    geo.scale(-1, 1, 1);

    const placeholder = new THREE.DataTexture(new Uint8Array([235, 237, 235, 255]), 1, 1);
    placeholder.needsUpdate = true;

    this.departMat = new THREE.ShaderMaterial({
      uniforms: {
        uPano: { value: placeholder },
        uOpacity: { value: 0 },
        uMistWash: { value: 0 },
        uMistColor: { value: new THREE.Color(0.925, 0.933, 0.929) },
      },
      vertexShader: DEPART_VERT,
      fragmentShader: DEPART_FRAG,
      transparent: true,
      depthWrite: false,
      side: THREE.FrontSide,
    });

    this.departMesh = new THREE.Mesh(geo, this.departMat);
    this.departMesh.position.set(0, 2.0, 8.2);
    this.departMesh.renderOrder = -14;
    this.root.add(this.departMesh);

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.onload = () => {
      const tex = new THREE.Texture(img);
      tex.needsUpdate = true;
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.minFilter = THREE.LinearMipmapLinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.generateMipmaps = true;
      this.departMat.uniforms.uPano.value = tex;
    };
    img.src = './assets/sprites/ocean_panorama.jpg';
  }

  _buildPassingIslands() {
    // 7 座各具神態的 3D 宋畫雕塑海島（蓬萊峭峰、雙峰海門、臨海孤亭），沿左右遠航道輪流向後掠過！
    const styles = ['spire', 'cape', 'twin', 'spire', 'cape', 'twin', 'spire'];
    this.islands = [];
    this.islandMats = [];

    this.pavilionMat = new THREE.MeshBasicMaterial({
      color: 0x2a3136,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });

    for (let i = 0; i < styles.length; i++) {
      const style = styles[i];
      const { geo, maxH } = createInkIslandGeometry(i + 1.3, style);
      const mat = new THREE.ShaderMaterial({
        uniforms: {
          uOpacity: { value: 0 },
          uHeightNorm: { value: maxH },
          uMtnTint: { value: REALM_PALETTES[0].mtnTint.clone() },
          uHorizonCol: { value: REALM_PALETTES[0].horizon.clone() },
          uSunTint: { value: REALM_PALETTES[0].sunTint.clone() },
          uCamPos: { value: new THREE.Vector3(0, 2.5, 10) },
        },
        vertexShader: ISLAND_VERT,
        fragmentShader: ISLAND_FRAG,
        transparent: true,
        depthWrite: false,
        side: THREE.FrontSide,
      });
      this.islandMats.push(mat);

      const group = new THREE.Group();
      const mesh = new THREE.Mesh(geo, mat);
      mesh.renderOrder = -18;
      group.add(mesh);

      // 緩坡海岬山頂加建一座臨海古亭剪影，顯現萬里滄海之人文詩意！
      let hasPavilion = false;
      if (style === 'cape') {
        const pav = createCliffPavilionMesh(this.pavilionMat);
        pav.position.set(0, maxH * 0.90, 0);
        pav.scale.setScalar(1.25);
        pav.renderOrder = -17;
        group.add(pav);
        hasPavilion = true;
      }

      const side = i % 2 === 0 ? -1 : 1;
      const x = side * (38 + (i % 3) * 18 + Math.random() * 10);
      const z = -72 - i * 34;
      const scaleXZ = 1.35 + (i % 3) * 0.32;
      const scaleY = 0.68 + (i % 4) * 0.16;
      group.position.set(x, this.waterY - 0.15, z);
      group.scale.set(scaleXZ, scaleY, scaleXZ);
      group.rotation.y = (i * 1.37) % (Math.PI * 2);
      this.root.add(group);

      this.islands.push({
        group,
        mat,
        x,
        z,
        side,
        parallax: 0.62 + (i % 3) * 0.08,
        hasPavilion,
      });
    }
  }

  _buildPassingSailboats() {
    // 6 艘遠海點點古帆（散布於大鵬下方中遠洋面，增添人間煙火與高空萬里比例感）
    this.sailHullMat = new THREE.MeshBasicMaterial({
      color: 0x252a2e,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    this.sailClothMat = new THREE.MeshBasicMaterial({
      color: 0xf4efe4,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    this.sailboats = [];
    for (let i = 0; i < 6; i++) {
      const boat = createInkSailboatGroup(this.sailHullMat, this.sailClothMat);
      const side = i % 2 === 0 ? 1 : -1;
      const x = side * (9 + (i % 3) * 10 + Math.random() * 6);
      const z = -28 - i * 26;
      const sc = 1.45 + Math.random() * 0.55;
      boat.position.set(x, this.waterY + 0.06, z);
      boat.scale.setScalar(sc);
      boat.rotation.y = (side > 0 ? -0.4 : 0.4) + (Math.random() - 0.5) * 0.4;
      boat.renderOrder = -12;
      this.root.add(boat);
      this.sailboats.push({
        mesh: boat,
        x,
        z,
        driftX: -side * (0.4 + Math.random() * 0.6),
        phase: Math.random() * Math.PI * 2,
      });
    }
  }

  _buildSunbeams() {
    // 5 道斜灑遠海的破雲天光柱（於初晴與金霞境域最為動人！）
    const tex = createSunbeamTexture();
    const geo = new THREE.PlaneGeometry(1, 1);
    this.sunbeams = [];
    for (let i = 0; i < 5; i++) {
      const mat = new THREE.MeshBasicMaterial({
        map: tex,
        color: 0xfff4dd,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(geo, mat);
      const x = (i - 2) * 28 + (Math.random() - 0.5) * 10;
      const z = -95 - i * 22;
      mesh.position.set(x, 26, z);
      mesh.scale.set(20 + (i % 2) * 10, 82, 1);
      mesh.rotation.z = -0.24 - (i % 2) * 0.08;
      mesh.renderOrder = -10;
      this.root.add(mesh);
      this.sunbeams.push({ mesh, mat, baseX: x, z, phase: i * 1.4 });
    }
  }

  _buildCompanionFlock() {
    // 9 隻遠空伴飛白鷗／水墨海鳥（V 字編隊在雲層之間振翅飛掠，為無盡長空添入靈動生機！）
    this.flockMat = new THREE.MeshBasicMaterial({
      color: 0x262c30,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const wingGeo = new THREE.PlaneGeometry(0.65, 0.22);
    this.flockGroup = new THREE.Group();
    this.root.add(this.flockGroup);
    this.flockBirds = [];

    for (let i = 0; i < 9; i++) {
      const bird = new THREE.Group();
      const lWing = new THREE.Mesh(wingGeo, this.flockMat);
      lWing.position.x = -0.30;
      lWing.rotation.x = Math.PI * 0.42;
      const rWing = new THREE.Mesh(wingGeo, this.flockMat);
      rWing.position.x = 0.30;
      rWing.rotation.x = Math.PI * 0.42;
      bird.add(lWing, rWing);

      const rank = Math.ceil(i / 2);
      const s = i % 2 === 0 ? 1 : -1;
      bird.position.set(s * rank * 1.45, (Math.random() - 0.5) * 0.8, rank * 1.25);
      bird.renderOrder = -6;
      this.flockGroup.add(bird);
      this.flockBirds.push({ lWing, rWing, phase: i * 0.65 });
    }

    this.flockPos = { x: -20, y: 7.5, z: -72, side: -1 };
  }

  _buildPassingCloudBanks() {
    const tex = createInkCloudTexture();
    const planeGeo = new THREE.PlaneGeometry(1, 1);
    this.clouds = [];

    for (let i = 0; i < 16; i++) {
      const mat = new THREE.MeshBasicMaterial({
        map: tex,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(planeGeo, mat);
      const side = i % 2 === 0 ? -1 : 1;
      const isHigh = i % 3 === 0;
      const x = isHigh ? (Math.random() - 0.5) * 95 : side * (16 + Math.random() * 52);
      const y = isHigh ? 10 + Math.random() * 14 : -0.6 + Math.random() * 9.5;
      const z = -155 + (i / 16) * 172;
      const sx = isHigh ? 34 + Math.random() * 26 : 18 + Math.random() * 20;
      const sy = sx * (0.28 + Math.random() * 0.12);
      mesh.position.set(x, y, z);
      mesh.scale.set(sx, sy, 1);
      mesh.renderOrder = -8;
      this.root.add(mesh);

      this.clouds.push({
        mesh,
        mat,
        baseX: x,
        y,
        z,
        parallax: isHigh ? 0.42 : 0.78 + Math.random() * 0.35,
        baseAlpha: isHigh ? 0.44 : 0.56,
      });
    }
  }

  _buildWindStreaks() {
    const count = 72;
    this.windData = [];
    const positions = new Float32Array(count * 2 * 3);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));

    for (let i = 0; i < count; i++) {
      const ang = (i / count) * Math.PI * 2 + Math.random() * 0.3;
      const rad = 5.5 + Math.random() * 28.0;
      this.windData.push({
        x: Math.cos(ang) * rad * 1.45,
        y: Math.max(this.waterY + 0.6, 2.2 + Math.sin(ang) * rad * 0.58),
        z: -95 + Math.random() * 112,
        len: 4.5 + Math.random() * 7.5,
        speedMul: 1.25 + Math.random() * 0.65,
      });
    }

    this.windMat = new THREE.LineBasicMaterial({
      color: 0xf4f3ec,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    this.windLines = new THREE.LineSegments(geo, this.windMat);
    this.windLines.renderOrder = 6;
    this.root.add(this.windLines);
  }

  addRippleAtWorld(worldX, worldZ, _cameraPos, strength = 1.25) {
    const w = this.wakes[this.wakeCursor];
    this.wakeCursor = (this.wakeCursor + 1) % this.wakes.length;
    w.x = worldX;
    w.z = worldZ;
    w.age = 0.02;
    w.strength = clamp(strength, 0.3, 1.8);
  }

  _updateRealmColors(mistColor) {
    // 每飛行約 420 單位平滑切換一境（約每 14～16 秒展開一幕新天光，4 境循環無窮！）
    const realmSpan = 420.0;
    const raw = (this.travelZ / realmSpan) % REALM_PALETTES.length;
    const idxA = Math.floor(raw);
    const idxB = (idxA + 1) % REALM_PALETTES.length;
    const frac = raw - idxA;
    // 前 58% 沉澱賞景，後 42% 絲滑過渡至下一境
    const blend = smoothstep01((frac - 0.58) / 0.42);

    const a = REALM_PALETTES[idxA];
    const b = REALM_PALETTES[idxB];

    this.curZenith.copy(a.zenith).lerp(b.zenith, blend);
    this.curMidSky.copy(a.midSky).lerp(b.midSky, blend);
    this.curHorizon.copy(a.horizon).lerp(b.horizon, blend);
    this.curDeepSea.copy(a.deepSea).lerp(b.deepSea, blend);
    this.curMidSea.copy(a.midSea).lerp(b.midSea, blend);
    this.curSunTint.copy(a.sunTint).lerp(b.sunTint, blend);
    this.curMtnTint.copy(a.mtnTint).lerp(b.mtnTint, blend);
    this.curMoonVis = lerp(a.moonVis, b.moonVis, blend);
    this.curRayVis = lerp(a.rayVis, b.rayVis, blend);

    // 輕微融入使用者所選四季色調（煙雨／春翠／秋楓／冬雪），保有整體一致性
    if (mistColor) {
      this.curHorizon.lerp(mistColor, 0.14);
      this.curMidSky.lerp(mistColor, 0.10);
    }
  }

  update({
    dt,
    oceanProgress = 0,
    departureBlend = 0,
    forwardSpeed = 24,
    lateralSpeed = 0,
    soundLevel = 0,
    mistColor,
    pengWorldPos = null,
    cameraPos = null,
  }) {
    this.time += dt;
    const op = clamp((oceanProgress - 0.05) / 0.68, 0, 1);
    this.opacity = op * op * (3 - 2 * op);
    this.root.visible = this.opacity > 0.005;
    if (!this.root.visible) return;

    const activeSpeed = forwardSpeed * this.opacity;
    this.travelZ += activeSpeed * dt;
    this.travelX += lateralSpeed * this.opacity * dt;

    this._updateRealmColors(mistColor);

    const camX = cameraPos ? cameraPos.x : 0;
    const camY = cameraPos ? cameraPos.y : 2.0;
    const camZ = cameraPos ? cameraPos.z : 10;

    // 1. 閉合 360° 全天穹與無盡海面
    this.skyDome.position.set(camX, camY, camZ);
    this.oceanMesh.position.set(camX, this.waterY, camZ - 75);

    this.skyMat.uniforms.uTime.value = this.time;
    this.skyMat.uniforms.uOpacity.value = this.opacity;
    this.skyMat.uniforms.uTravelZ.value = this.travelZ;
    this.skyMat.uniforms.uZenithCol.value.copy(this.curZenith);
    this.skyMat.uniforms.uMidSkyCol.value.copy(this.curMidSky);
    this.skyMat.uniforms.uHorizonCol.value.copy(this.curHorizon);
    this.skyMat.uniforms.uSunTint.value.copy(this.curSunTint);
    this.skyMat.uniforms.uMtnTint.value.copy(this.curMtnTint);
    this.skyMat.uniforms.uMoonVis.value = this.curMoonVis;

    this.oceanMat.uniforms.uTime.value = this.time;
    this.oceanMat.uniforms.uOpacity.value = this.opacity;
    this.oceanMat.uniforms.uTravel.value.set(this.travelX, this.travelZ);
    this.oceanMat.uniforms.uSpeedNorm.value = clamp((activeSpeed - 14) / 26, 0, 1.5);
    this.oceanMat.uniforms.uSound.value = soundLevel;
    this.oceanMat.uniforms.uDeepSea.value.copy(this.curDeepSea);
    this.oceanMat.uniforms.uMidSea.value.copy(this.curMidSea);
    this.oceanMat.uniforms.uHorizonCol.value.copy(this.curHorizon);
    this.oceanMat.uniforms.uSunTint.value.copy(this.curSunTint);
    if (cameraPos) this.oceanMat.uniforms.uCamPos.value.copy(cameraPos);

    if (pengWorldPos) {
      this.oceanMat.uniforms.uPengWorldXZ.value.set(pengWorldPos.x, pengWorldPos.z);
      this.oceanMat.uniforms.uPengAlt.value = Math.max(0.2, pengWorldPos.y - this.waterY);
    }

    // 2. 隨海浪向後奔退之水擊波環
    const wakeArr = this.oceanMat.uniforms.uWakes.value;
    for (let i = 0; i < this.wakes.length; i++) {
      const w = this.wakes[i];
      if (w.strength > 0.005) {
        w.age += dt;
        w.z += activeSpeed * dt;
        w.x -= lateralSpeed * this.opacity * dt;
        if (w.age > 5.5 || w.z > camZ + 28) w.strength = 0;
      }
      wakeArr[i].set(w.x, w.z, w.age, w.strength);
    }

    // 3. 離岸過渡長卷
    const depVis = clamp(departureBlend, 0, 1) * this.opacity;
    this.departMesh.visible = depVis > 0.01;
    if (this.departMesh.visible) {
      const recede = 1.0 - clamp(departureBlend, 0, 1);
      this.departMesh.position.set(camX * 0.4, 2.0 - recede * 11.5, camZ + recede * 22.0);
      this.departMat.uniforms.uOpacity.value = depVis;
      this.departMat.uniforms.uMistWash.value = recede;
      this.departMat.uniforms.uMistColor.value.copy(this.curHorizon);
    }

    // 4. 3D 宋畫雕塑海島奇景（蓬萊孤峰、臨海古亭、雙峰海峽沿左右航道連綿掠過！）
    const openSeaVis = this.opacity * clamp(1.0 - departureBlend * 1.15, 0, 1);
    this.pavilionMat.color.copy(this.curMtnTint).multiplyScalar(0.62);
    this.pavilionMat.opacity = openSeaVis * 0.85;

    for (const isl of this.islands) {
      isl.z += activeSpeed * isl.parallax * dt;
      isl.x -= lateralSpeed * this.opacity * isl.parallax * 0.55 * dt;
      if (isl.z > camZ + 28) {
        isl.z = camZ - 205 - Math.random() * 28;
        isl.side = -isl.side;
        isl.x = camX + isl.side * (34 + Math.random() * 42);
        isl.group.rotation.y = Math.random() * Math.PI * 2;
      }
      isl.group.position.set(isl.x, this.waterY - 0.15, isl.z);
      isl.group.visible = openSeaVis > 0.01;
      isl.mat.uniforms.uOpacity.value = openSeaVis;
      isl.mat.uniforms.uMtnTint.value.copy(this.curMtnTint);
      isl.mat.uniforms.uHorizonCol.value.copy(this.curHorizon);
      isl.mat.uniforms.uSunTint.value.copy(this.curSunTint);
      if (cameraPos) isl.mat.uniforms.uCamPos.value.copy(cameraPos);
    }

    // 5. 遠洋點點孤帆（於海面隨波微搖並向後掠過）
    this.sailHullMat.color.copy(this.curDeepSea).multiplyScalar(0.75);
    this.sailHullMat.opacity = openSeaVis * 0.82;
    this.sailClothMat.color.copy(this.curHorizon).lerp(this.curSunTint, 0.25);
    this.sailClothMat.opacity = openSeaVis * 0.86;

    for (const sb of this.sailboats) {
      sb.z += activeSpeed * 0.84 * dt;
      sb.x += (sb.driftX - lateralSpeed * this.opacity * 0.72) * dt;
      if (sb.z > camZ + 18) {
        sb.z = camZ - 145 - Math.random() * 40;
        const side = Math.random() < 0.5 ? -1 : 1;
        sb.x = camX + side * (10 + Math.random() * 38);
      }
      sb.mesh.visible = openSeaVis > 0.02;
      sb.mesh.position.set(sb.x, this.waterY + 0.08 + Math.sin(this.time * 1.6 + sb.phase) * 0.06, sb.z);
      sb.mesh.rotation.z = Math.sin(this.time * 1.4 + sb.phase) * 0.07;
    }

    // 6. 破雲天光柱（隨四境日暉柔亮閃動並緩緩推移）
    for (const ray of this.sunbeams) {
      ray.z += activeSpeed * 0.22 * dt;
      ray.baseX -= lateralSpeed * this.opacity * 0.18 * dt;
      if (ray.z > camZ - 18) {
        ray.z = camZ - 165 - Math.random() * 30;
        ray.baseX = camX + (Math.random() - 0.5) * 110;
      }
      ray.mesh.position.set(ray.baseX, 24, ray.z);
      const pulse = 0.75 + 0.25 * Math.sin(this.time * 0.55 + ray.phase);
      const distFade = clamp((camZ - ray.z - 25) / 45, 0, 1) * clamp((195 - (camZ - ray.z)) / 45, 0, 1);
      ray.mat.color.copy(this.curSunTint);
      ray.mat.opacity = openSeaVis * this.curRayVis * 0.26 * pulse * distFade;
      ray.mesh.visible = ray.mat.opacity > 0.005;
    }

    // 7. 伴飛遠空白鷗群（於大鵬斜前方雲海之間振翅飛掠）
    this.flockMat.color.copy(this.curMtnTint).multiplyScalar(0.75);
    this.flockMat.opacity = openSeaVis * 0.78;
    this.flockGroup.visible = openSeaVis > 0.02;
    if (this.flockGroup.visible) {
      this.flockPos.z += activeSpeed * 0.42 * dt;
      this.flockPos.x -= lateralSpeed * this.opacity * 0.35 * dt;
      if (this.flockPos.z > camZ + 12) {
        this.flockPos.z = camZ - 125 - Math.random() * 25;
        this.flockPos.side = -this.flockPos.side;
        this.flockPos.x = camX + this.flockPos.side * (16 + Math.random() * 26);
        this.flockPos.y = 4.5 + Math.random() * 6.5;
      }
      this.flockGroup.position.set(
        this.flockPos.x + Math.sin(this.time * 0.6) * 2.2,
        this.flockPos.y + Math.cos(this.time * 0.8) * 0.7,
        this.flockPos.z
      );
      for (const b of this.flockBirds) {
        const fl = Math.sin(this.time * 7.8 + b.phase) * 0.62;
        b.lWing.rotation.z = fl;
        b.rWing.rotation.z = -fl;
      }
    }

    // 8. 多層立體飛雲帶
    const cloudFade = this.opacity * clamp(1.0 - departureBlend * 0.55, 0.25, 1.0);
    for (const c of this.clouds) {
      c.z += activeSpeed * c.parallax * dt;
      c.baseX -= lateralSpeed * this.opacity * c.parallax * 0.65 * dt;

      if (c.z > camZ + 18) {
        c.z = camZ - 155 - Math.random() * 25;
        const side = Math.random() < 0.5 ? -1 : 1;
        c.baseX = camX + (c.y > 9 ? (Math.random() - 0.5) * 105 : side * (16 + Math.random() * 54));
      }
      if (c.baseX < camX - 88) c.baseX += 176;
      if (c.baseX > camX + 88) c.baseX -= 176;

      c.mesh.position.set(c.baseX, c.y, c.z);
      c.mat.color.copy(this.curHorizon).lerp(new THREE.Color(1, 1, 1), 0.35);
      const distAhead = camZ - c.z;
      const farFade = clamp((170 - distAhead) / 55, 0, 1);
      const nearFade = clamp((distAhead - 2) / 18, 0, 1);
      c.mat.opacity = c.baseAlpha * cloudFade * farFade * nearFade;
    }

    // 9. 高速流風氣線
    const speedFactor = clamp((activeSpeed - 12) / 26, 0, 1.35);
    this.windMat.color.copy(this.curHorizon).lerp(new THREE.Color(1, 1, 1), 0.45);
    this.windMat.opacity = clamp(0.08 + speedFactor * 0.26, 0, 0.36) * this.opacity * (1.0 - departureBlend * 0.7);
    const posAttr = this.windLines.geometry.attributes.position;
    const arr = posAttr.array;
    const stretch = 0.75 + speedFactor * 0.95;

    for (let i = 0; i < this.windData.length; i++) {
      const wd = this.windData[i];
      wd.z += activeSpeed * wd.speedMul * dt;
      wd.x -= lateralSpeed * this.opacity * 0.85 * dt;
      if (wd.z > camZ + 14) {
        wd.z = camZ - 95 - Math.random() * 24;
        const ang = Math.random() * Math.PI * 2;
        const rad = 5.5 + Math.random() * 28.0;
        wd.x = camX + Math.cos(ang) * rad * 1.45;
        wd.y = Math.max(this.waterY + 0.7, 2.0 + Math.sin(ang) * rad * 0.58);
      }
      const len = wd.len * stretch;
      const base = i * 6;
      arr[base] = wd.x;
      arr[base + 1] = wd.y;
      arr[base + 2] = wd.z;
      arr[base + 3] = wd.x + lateralSpeed * 0.03;
      arr[base + 4] = wd.y;
      arr[base + 5] = wd.z - len;
    }
    posAttr.needsUpdate = true;
  }
}
