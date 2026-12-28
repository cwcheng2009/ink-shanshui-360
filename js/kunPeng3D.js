// 真 3D 體積雕塑巨鯤、真 3D 多關節骨架大鵬與一體成形水墨海灣全景引擎
import * as THREE from 'three';
import { OceanWorld3D } from './oceanWorld3D.js';
import { PengRig3D } from './pengRig3D.js';

const clamp = (x, a, b) => Math.min(Math.max(x, a), b);
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (e0, e1, x) => {
  const t = clamp((x - e0) / Math.max(1e-5, e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};

// =========================================================================
// 共用 GLSL 著色器：3D 關節／脊骨變形 + 法線即時隨動 + 水墨立體光影／水光／濕背高光／遠近空氣透視
// =========================================================================

const SCULPTED_VERT = /* glsl */ `
  uniform float uTime;
  uniform int uKind;        // 0 = 巨鯤 (Kun), 1 = 大鵬 (Peng)
  uniform float uFlapPhase; // 展翅／擺尾相位
  uniform float uFlapAmp;   // 展翅／擺尾幅度
  uniform float uArch;      // 巨鯤躍空拱背弧度
  uniform float uSwoop;     // 大鵬俯衝收翼係數

  attribute vec4 aAnim;     // Kun: (u, finNearW, finFarW, tailW) | Peng: (leftWingW, rightWingW, tailW, spanDist)

  varying vec2 vUv;
  varying vec3 vNormalW;
  varying vec3 vViewDirW;
  varying float vDepthFactor;
  varying float vSideSign;

  mat2 rot2(float a) {
    float c = cos(a);
    float s = sin(a);
    return mat2(c, -s, s, c);
  }

  void main() {
    vUv = uv;
    vec3 p = position;
    vec3 n = normal;
    vSideSign = sign(n.z + 0.0001);

    if (uKind == 0) {
      // === 巨鯤 (Kun) 3D 脊骨波動、躍空拱背與立體胸鰭擺動 ===
      float u = aAnim.x; // 0 = 鯤首, 1 = 尾鰭尖
      float finNear = aAnim.y;
      float finFar = aAnim.z;
      float tailW = aAnim.w;

      // 3D 橫向 S 型游動擺尾（Z 軸真正立體左右擺動，而非紙片平面位移！）
      float bodyFlex = pow(u, 1.45);
      float swimPhase = uFlapPhase - u * 4.5;
      float swayZ = sin(swimPhase) * 0.24 * uFlapAmp * bodyFlex;
      float swayY = cos(swimPhase * 0.65) * 0.045 * uFlapAmp * bodyFlex;

      // 躍空時魚背自然向上弓起並微幅扭轉尾鰭
      float archY = sin(u * 3.14159) * 0.19 * uArch;
      float tailTwist = sin(swimPhase - 0.5) * 0.38 * uFlapAmp * tailW;

      p.z += swayZ;
      p.y += swayY + archY;

      // 尾鰭繞脊骨軸做 3D 扭轉
      if (tailW > 0.01) {
        vec2 yz = rot2(tailTwist) * vec2(p.y, p.z);
        p.y = mix(p.y, yz.x, tailW * 0.55);
        p.z = mix(p.z, yz.y, tailW * 0.55);
        vec2 nyz = rot2(tailTwist * 0.7) * vec2(n.y, n.z);
        n.y = mix(n.y, nyz.x, tailW * 0.55);
        n.z = mix(n.z, nyz.y, tailW * 0.55);
      }

      // 左右立體胸鰭隨游動／躍空在 3D 空間優雅划動
      float finBeat = sin(uFlapPhase * 0.75 - 0.9) * 0.22 * uFlapAmp;
      if (finNear > 0.01) {
        p.z += finNear * (0.06 + finBeat * 0.45);
        p.y += finNear * finBeat * 0.22;
      }
      if (finFar > 0.01) {
        p.z -= finFar * (0.05 + finBeat * 0.35);
        p.y -= finFar * finBeat * 0.16;
      }

      // 依脊骨斜率微調法線，讓光影隨魚身波動流動
      float dSway = cos(swimPhase) * (-4.5) * 0.24 * uFlapAmp * bodyFlex;
      n.x -= dSway * 0.35;
      n = normalize(n);
    } else {
      // === 大鵬 (Peng) 乾淨無變形的 3D 展翅與尾羽流風 ===
      // 頭、頸、鷹胸、爪子 (lw=0, rw=0, tw=0) 維持 100% 完整雕塑形體，絕不擠壓折疊！
      float lw = aAnim.x;    // 左翼（遠側翼）權重
      float rw = aAnim.y;    // 右翼（主翼，嚴格與尾羽分離）權重
      float tw = aAnim.z;    // 鳳尾飄帶權重
      float dist = aAnim.w;  // 距軀幹核心之歸一化翼展距離

      float flex = pow(dist, 1.55);
      // 由肩至羽尖帶有優雅氣動波浪延遲
      float strokeL = sin(uFlapPhase - dist * 1.15 + 0.14);
      float strokeR = sin(uFlapPhase - dist * 1.15);

      // 軀幹隨雙翼下拍產生輕盈自然的上升起伏
      float bodyBob = sin(uFlapPhase + 0.7) * 0.03 * uFlapAmp;
      p.y += bodyBob;

      // 左翼：純淨繞真實左肩關節 (-0.52, 0.06) 做上下揮拍＋極柔和 3D 弧線
      if (lw > 0.001) {
        vec3 pivotL = vec3(-0.52, 0.06, 0.0);
        vec3 rel = p - pivotL;
        float angZ = (-strokeL * 0.28 * uFlapAmp) * flex;
        float angY = (strokeL * 0.06 * uFlapAmp + uSwoop * 0.06) * flex;

        rel.xy = rot2(angZ) * rel.xy;
        rel.xz = rot2(angY) * rel.xz;
        // 順著展翅弧度加上自然 3D 翼尖微捲
        rel.z += strokeL * 0.07 * flex;

        p = mix(p, pivotL + rel, lw);

        vec3 nr = n;
        nr.xy = rot2(angZ) * nr.xy;
        nr.xz = rot2(angY) * nr.xz;
        n = normalize(mix(n, nr, lw));
      }

      // 右翼：純淨繞真實右肩關節 (-0.04, 0.10) 做優雅宏偉的上下展翅揮拍
      if (rw > 0.001) {
        vec3 pivotR = vec3(-0.04, 0.10, 0.0);
        vec3 rel = p - pivotR;
        float angZ = (strokeR * 0.30 * uFlapAmp) * flex;
        float angY = (-strokeR * 0.06 * uFlapAmp - uSwoop * 0.06) * flex;

        rel.xy = rot2(angZ) * rel.xy;
        rel.xz = rot2(angY) * rel.xz;
        rel.z += strokeR * 0.08 * flex;

        p = mix(p, pivotR + rel, rw);

        vec3 nr = n;
        nr.xy = rot2(angZ) * nr.xy;
        nr.xz = rot2(angY) * nr.xz;
        n = normalize(mix(n, nr, rw));
      }

      // 飄逸鳳尾長羽順高空海風柔順波浪飄拂
      if (tw > 0.001) {
        float w1 = sin(uTime * 2.8 - dist * 4.2) * 0.055 * tw;
        float w2 = cos(uTime * 2.2 - dist * 3.2) * 0.055 * tw;
        p.y += w1;
        p.z += w2;
      }
    }

    vec4 worldPos = modelMatrix * vec4(p, 1.0);
    vec4 mvPos = viewMatrix * worldPos;
    vNormalW = normalize(mat3(modelMatrix) * n);
    vViewDirW = normalize(cameraPosition - worldPos.xyz);
    // 僅於飛至極遠外海時微微融入青嵐，確保大鵬出海時墨羽與桃紅翼尖始終濃郁立體
    vDepthFactor = clamp((-mvPos.z - 22.0) / 28.0, 0.0, 1.0);

    gl_Position = projectionMatrix * mvPos;
  }
`;

const SCULPTED_FRAG = /* glsl */ `
  uniform sampler2D uMap;
  uniform vec2 uTexel;
  uniform float uOpacity;
  uniform float uDissolve;    // 0.0 = 完整實體, 0..1 = 自尾至首有機水墨粒子化消融！
  uniform float uSubmerged;   // 1.0 = 巨鯤深水潛游, 0.0 = 躍空／翱翔
  uniform float uWetSpec;     // 巨鯤躍空時背脊濕潤水光強度
  uniform float uPassMode;    // 0.0 = 實心立體主體 (depthWrite), 1.0 = 柔邊羽尖水墨 (blend)
  uniform vec3 uMistColor;
  uniform vec3 uWaterBounce;
  uniform float uOcean;
  uniform float uTime;

  varying vec2 vUv;
  varying vec3 vNormalW;
  varying vec3 vViewDirW;
  varying float vDepthFactor;
  varying float vSideSign;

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
    vec4 tex = texture2D(uMap, vUv);

    // 雙通道完美解決 3D 自遮擋與毛筆飛白半透明羽尖的衝突（無任何白邊光暈）
    if (uPassMode < 0.5) {
      if (tex.a < 0.52) discard;
    } else {
      if (tex.a >= 0.52 || tex.a < 0.06) discard;
    }

    // 有機自尾至首水墨消融（巨鯤尾巴先崩解成墨粒，金桃靈韻邊光一路掃向鯤首！）
    float dissolveGlow = 0.0;
    float dissolveMask = 1.0;
    if (uDissolve > 0.005) {
      float n = vnoise(vUv * 18.0 + vec2(0.0, uTime * 0.45)) * 0.65 +
                vnoise(vUv * 42.0 - vec2(uTime * 0.8, 0.0)) * 0.35;
      // 巨鯤尾在右側 (vUv.x ≈ 1)、頭在左側 (vUv.x ≈ 0)，由尾向首柔和掃過
      float field = (1.0 - vUv.x) * 0.68 + n * 0.52;
      float cut = uDissolve * 1.24;
      if (field < cut - 0.04) discard;
      dissolveMask = smoothstep(cut - 0.04, cut + 0.07, field);
      dissolveGlow = (1.0 - smoothstep(cut, cut + 0.14, field)) * smoothstep(0.0, 0.08, uDissolve);
    }

    // 依水墨筆觸明暗計算細緻鱗片／羽毛浮雕微凹凸法線
    vec3 N = normalize(vNormalW);
    vec3 V = normalize(vViewDirW);

    float lC = dot(tex.rgb, vec3(0.299, 0.587, 0.114));
    float lX = dot(texture2D(uMap, vUv + vec2(uTexel.x * 2.2, 0.0)).rgb, vec3(0.299, 0.587, 0.114));
    float lY = dot(texture2D(uMap, vUv + vec2(0.0, uTexel.y * 2.2)).rgb, vec3(0.299, 0.587, 0.114));
    vec3 bump = vec3((lC - lX) * 0.9 * vSideSign, (lC - lY) * 0.9, 0.0);
    N = normalize(N + bump * 0.34);

    // 1. 天光主光源（來自左上前上方，雕塑出濃厚水墨 3D 體積光影對比）
    vec3 L = normalize(vec3(-0.46, 0.72, 0.64));
    float ndl = dot(N, L);
    float diffuse = smoothstep(-0.62, 0.92, ndl);
    float shadowShade = mix(0.56, 1.08, diffuse);

    // 2. 下方海面／江面青黛反光（映照於躍空巨鯤腹部與大鵬立體翼底）
    float underMask = clamp(-N.y * 0.8 + 0.15, 0.0, 1.0);
    vec3 bounceCol = mix(vec3(0.68, 0.75, 0.78), uWaterBounce, uOcean);

    // 3. 3D 雕塑輪廓光（僅作用於實心體積內側，不使羽尖邊緣泛白）
    float solidEdgeMask = smoothstep(0.35, 0.88, tex.a);
    float fres = pow(1.0 - clamp(abs(dot(N, V)), 0.0, 1.0), 3.1) * solidEdgeMask;
    vec3 rimCol = mix(uMistColor, vec3(0.96, 0.94, 0.91), 0.25);

    // 4. 濕潤水光高光（巨鯤破水而出時背脊滑過一道水潤光澤）
    vec3 H = normalize(L + V);
    float spec = pow(max(dot(N, H), 0.0), 28.0) * uWetSpec * solidEdgeMask * smoothstep(0.15, 0.85, N.y + 0.3);

    vec3 col = tex.rgb * shadowShade;
    col = mix(col, col * 0.72 + bounceCol * 0.34, underMask * (0.22 + uOcean * 0.14) * solidEdgeMask);
    col += rimCol * fres * (0.20 + uWetSpec * 0.12);
    col += vec3(0.96, 0.98, 0.99) * spec * 0.36;

    // 消融邊界綻出溫潤桃紅流金靈韻（呼應墨粒幻化之美！）
    if (dissolveGlow > 0.01) {
      vec3 emberCol = mix(vec3(0.95, 0.74, 0.78), vec3(0.98, 0.91, 0.76), 0.45);
      col = mix(col, emberCol, dissolveGlow * 0.82);
    }

    // 5. 深水潛游模式：加上水波折射光影與柔霧溶入水下深度
    if (uSubmerged > 0.01) {
      float caustic = sin(vUv.x * 26.0 + uTime * 2.4 + sin(vUv.y * 14.0 - uTime * 1.6)) * 0.5 + 0.5;
      vec3 waterTint = mix(uMistColor * 0.76, vec3(0.38, 0.46, 0.50), 0.55);
      col = mix(col, waterTint + caustic * 0.06, uSubmerged * 0.44);
    }

    // 6. 3D 遠近空氣透視（飛遠接近遠山時輕柔蒙霧，中近景保持墨韻清晰）
    float aerial = vDepthFactor * (0.34 + uOcean * 0.12);
    col = mix(col, uMistColor, aerial);

    float finalAlpha = (uPassMode < 0.5 ? 1.0 : smoothstep(0.06, 0.52, tex.a)) * uOpacity * dissolveMask;
    gl_FragColor = vec4(col, finalAlpha);
  }
`;

// =========================================================================
// 3D 慢韻水墨、流金與桃紅幻化粒子著色器（1,400 顆三態筆觸粒子太極盤旋編織成鵬！）
// =========================================================================

const MORPH_VERT = /* glsl */ `
  uniform float uTime;
  uniform float uProgress;
  uniform float uPostFade;
  uniform float uPixelRatio;

  attribute vec3 aTarget;
  attribute vec3 aSrcColor;
  attribute vec3 aDstColor;
  attribute vec4 aMeta; // (phase, swirlRadius, swirlSpeed, delay)
  attribute float aKind; // 0 = 水墨暈點, 1 = 流金星微, 2 = 桃紅羽花

  varying vec3 vColor;
  varying float vAlpha;
  varying float vKind;
  varying float vAngle;

  void main() {
    float delay = aMeta.w;
    // 粒子依序自巨鯤尾部釋出，經寬廣太極氣旋再優雅匯流成大鵬羽翼
    float localP = clamp((uProgress - delay) / max(0.08, 1.0 - delay), 0.0, 1.0);
    // 慢韻三段緩動：初散柔緩、中段飄舞停駐、終段絲滑凝羽
    float s1 = smoothstep(0.0, 0.45, localP);
    float gather = smoothstep(0.34, 1.0, localP);
    gather = gather * gather * (3.0 - 2.0 * gather);

    vec3 pos = mix(position, aTarget, gather);

    // 3D 太極雙螺旋氣旋：在空中優雅展開大弧度墨粒流帶，呈現極致粒子美感！
    float swirlEnv = sin(localP * 3.14159) * smoothstep(0.0, 0.12, localP);
    float ang = aMeta.x + uTime * aMeta.z * 0.62 + localP * 4.2 * sign(aMeta.z);
    float rad = aMeta.y * swirlEnv * (1.0 - gather * 0.52);

    pos.x += cos(ang) * rad * 1.18 + sin(ang * 0.5 + localP * 3.14) * rad * 0.35;
    pos.y += sin(ang * 0.85) * rad * 0.78 + swirlEnv * (0.42 + s1 * 0.22);
    pos.z += sin(ang) * rad * 1.25;

    // 粒子化後段保留部分星塵飄散於翼尖周圍，增添神鳥出世靈氣
    if (uPostFade < 0.99) {
      float drift = (1.0 - uPostFade);
      pos.x += cos(aMeta.x * 2.0) * drift * 0.85;
      pos.y += sin(aMeta.x * 1.7) * drift * 0.45;
      pos.z += drift * (1.2 + fract(aMeta.x) * 1.6);
    }

    vec3 baseCol = mix(aSrcColor, aDstColor, smoothstep(0.25, 0.85, localP));
    if (aKind > 0.5 && aKind < 1.5) {
      // 流金宣輝微塵
      baseCol = mix(baseCol, vec3(0.98, 0.92, 0.78), 0.68 * swirlEnv + 0.22);
    } else if (aKind >= 1.5) {
      // 淡雅桃紅羽花
      baseCol = mix(baseCol, vec3(0.96, 0.70, 0.77), 0.72 * swirlEnv + 0.25);
    }
    vColor = baseCol;
    vKind = aKind;
    vAngle = ang;

    // 消融瞬間綻出、旋舞最盛、凝羽完成後緩慢融進大鵬羽翼
    float birth = smoothstep(0.0, 0.14, localP);
    float settle = 1.0 - smoothstep(0.86, 1.0, localP) * 0.55;
    vAlpha = uPostFade * birth * settle * (0.38 + swirlEnv * 0.62);

    vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mvPos;

    float kindSize = aKind < 0.5 ? (7.0 + fract(aMeta.x * 3.7) * 11.5)
                   : aKind < 1.5 ? (4.5 + fract(aMeta.x * 5.3) * 7.5)
                   : (6.5 + fract(aMeta.x * 4.1) * 9.5);
    gl_PointSize = clamp((kindSize * uPixelRatio * (0.68 + swirlEnv * 0.58)) / max(1.2, -mvPos.z * 0.21), 2.0, 26.0);
  }
`;

const MORPH_FRAG = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  varying float vKind;
  varying float vAngle;

  void main() {
    vec2 p = gl_PointCoord - 0.5;
    // 旋轉每個粒子呈現靈動毛筆飛墨／飄旋花瓣的有機方向感
    float cs = cos(vAngle);
    float sn = sin(vAngle);
    vec2 rp = vec2(p.x * cs - p.y * sn, p.x * sn + p.y * cs);

    float mask = 0.0;
    if (vKind < 0.5) {
      // 0: 宣紙水墨筆觸滴（柔滑墨韻暈散，無生硬邊框）
      vec2 ep = vec2(rp.x * 1.15, rp.y * 1.55);
      float r = length(ep) * 2.0;
      if (r > 1.0) discard;
      mask = smoothstep(1.0, 0.18, r) * (0.72 + 0.28 * (1.0 - r * r));
    } else if (vKind < 1.5) {
      // 1: 細膩流金星微（銳亮光心＋柔輝微暈）
      float r = length(p) * 2.0;
      if (r > 1.0) discard;
      float core = exp(-r * r * 10.0);
      float halo = smoothstep(1.0, 0.05, r) * 0.55;
      mask = clamp(core + halo, 0.0, 1.0);
    } else {
      // 2: 桃紅羽毛微瓣（柔滑水彩羽瓣，徹底消除暗緣！）
      vec2 fp = vec2(rp.x * 0.95, rp.y * 2.15);
      float r = length(fp) * 2.0;
      if (r > 1.0) discard;
      mask = smoothstep(1.0, 0.25, r);
    }

    float a = mask * vAlpha * 0.88;
    if (a < 0.04) discard;
    gl_FragColor = vec4(vColor, a);
  }
`;

export class KunPeng3D {
  constructor(canvas) {
    this.canvas = canvas;
    this.ready = false;
    this.assetsLoaded = { kun: false, peng: false };

    try {
      this.renderer = new THREE.WebGLRenderer({
        canvas,
        alpha: true,
        antialias: true,
        powerPreference: 'high-performance',
        premultipliedAlpha: false,
      });
    } catch (err) {
      console.warn('[KunPeng3D] WebGL 初始化失敗，將自動沿用 2D 渲染：', err);
      return;
    }

    const gl = this.renderer.getContext();
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const rendererStr = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '') : '';
    this.isSoftwareWebGL = /swiftshader|llvmpipe|software/i.test(rendererStr);

    this.dpr = this.isSoftwareWebGL ? 1.0 : Math.min(window.devicePixelRatio || 1, 1.5);
    this.renderer.setPixelRatio(this.dpr);
    this.renderer.setClearColor(0x000000, 0);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(42, window.innerWidth / Math.max(1, window.innerHeight), 0.1, 460);
    this.camera.position.set(0, 0, 8.2);
    this.camera.lookAt(0, 0, 0);

    // 無盡奔流 3D 水墨滄海世界（共用同一個 Three.js 場景與動態廣角跟拍透視相機！）
    this.oceanWorld = new OceanWorld3D(this.scene);
    this.oceanEntryYaw = null;
    this.oceanLookYaw = 0;
    this.oceanLookPitch = 0;
    this.skimCooldown = 0;
    this.pengWorldPos = new THREE.Vector3(0, 0.8, -6);

    // 高速前向巡航與動態跟拍鏡頭狀態
    this.forwardSpeed = 12;
    this.lateralSpeed = 0;
    this.departureBlend = 1.0;
    this.camRoll = 0;
    this.camFov = 42;
    this.camPosSmooth = new THREE.Vector3(0, 0, 8.2);
    this.camLookSmooth = new THREE.Vector3(0, 0, 0);

    this.time = 0;
    this.kunGroup = null;
    this.kunMaterials = [];
    this.kunSurfaceSamples = [];

    // 真 3D 多關節骨架大鵬（不依賴單張 2D 貼片翻轉，可 360° 飛向遠海、真實兩段振翅與自然壓坡盤旋！）
    this.pengRig = new PengRig3D();
    this.pengRig.group.visible = false;
    this.scene.add(this.pengRig.group);
    this.assetsLoaded.peng = true;
    this.pengSurfaceSamples = this._createPengRigMorphTargets(1400);

    // 雙翼尖 3D 墨韻流雲氣軌（真實隨大鵬高速前飛向後拉出飄逸空氣渦流！）
    this._initWingtipTrails();

    // 3D 立體粒子幻化群組
    this.morphPoints = null;
    this.morphMaterial = null;
    this.morphActive = false;
    this.lastPhase = 'kun';

    // 平滑 3D 空間位置與速度狀態
    this.pose = {
      x: -1.8,
      y: -1.6,
      z: 0.0,
      yaw: Math.PI,
      pitch: 0,
      roll: 0,
      prevX: -1.8,
      prevY: -1.6,
      prevZ: 0,
    };
    this.pengPos = new THREE.Vector3(0, 1.2, 0.5);
    this.pengVel = new THREE.Vector3(1.5, 0.2, -16.0);
    this._tipL = new THREE.Vector3();
    this._tipR = new THREE.Vector3();

    this.resize();
    this._loadAndSculpt('./assets/sprites/kun.png', 'kun');
    this.ready = true;
  }

  _initWingtipTrails() {
    const segs = 24;
    this.wingTrails = [];
    for (let side = 0; side < 2; side++) {
      const pts = Array.from({ length: segs }, () => new THREE.Vector3(0, 0, -6));
      const positions = new Float32Array(segs * 2 * 3);
      const colors = new Float32Array(segs * 2 * 4);
      const indices = [];
      for (let i = 0; i < segs - 1; i++) {
        const a = i * 2;
        const b = a + 1;
        const c = (i + 1) * 2;
        const d = c + 1;
        indices.push(a, c, b, b, c, d);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geo.setAttribute('color', new THREE.BufferAttribute(colors, 4));
      geo.setIndex(indices);

      const mat = new THREE.ShaderMaterial({
        uniforms: {
          uOpacity: { value: 0 },
        },
        vertexShader: `
          attribute vec4 color;
          varying vec4 vCol;
          void main() {
            vCol = color;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          uniform float uOpacity;
          varying vec4 vCol;
          void main() {
            gl_FragColor = vec4(vCol.rgb, vCol.a * uOpacity);
          }
        `,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
      });

      const mesh = new THREE.Mesh(geo, mat);
      mesh.frustumCulled = false;
      mesh.visible = false;
      mesh.renderOrder = 5;
      this.scene.add(mesh);
      this.wingTrails.push({ pts, geo, mat, mesh, initialized: false });
    }
  }

  _resetWingtipTrails() {
    for (const tr of this.wingTrails) {
      tr.initialized = false;
      tr.mesh.visible = false;
    }
  }

  _updateWingtipTrails(dt, active, opacity, forwardSpeed, lateralSpeed) {
    if (!active || opacity < 0.02) {
      for (const tr of this.wingTrails) tr.mesh.visible = false;
      return;
    }

    this.pengRig.getWingtipWorldPositions(this._tipL, this._tipR);
    const tips = [this._tipL, this._tipR];

    for (let s = 0; s < 2; s++) {
      const tr = this.wingTrails[s];
      const tip = tips[s];
      const pts = tr.pts;
      const n = pts.length;

      if (!tr.initialized) {
        for (let i = 0; i < n; i++) {
          pts[i].set(tip.x, tip.y, tip.z + i * 0.45);
        }
        tr.initialized = true;
      } else {
        // 將舊氣軌節點依大鵬真實前飛速度向後 (+Z) 與反向側移 (-X) 推送，拉出真實空氣渦流！
        for (let i = n - 1; i > 0; i--) {
          pts[i].copy(pts[i - 1]);
          pts[i].z += forwardSpeed * dt * 0.85;
          pts[i].x -= lateralSpeed * dt * 0.45;
        }
        pts[0].copy(tip);
      }

      const posArr = tr.geo.attributes.position.array;
      const colArr = tr.geo.attributes.color.array;
      for (let i = 0; i < n; i++) {
        const t = i / (n - 1); // 0 = 翼尖, 1 = 尾端消散
        // 寬度由翼尖極細 → 中段舒展 → 末端溶入長風
        const halfW = (0.04 + Math.sin(t * Math.PI) * 0.14) * (1.0 - t * 0.45);
        const alpha = Math.pow(1.0 - t, 1.75) * smoothstep(0.0, 0.12, t) * 0.44;
        // 翼尖微帶桃紅宣白氣韻 → 漸淡入清朗宣紙白雲
        const r = lerp(0.95, 0.94, t);
        const g = lerp(0.84, 0.94, t);
        const b = lerp(0.86, 0.91, t);

        const p = pts[i];
        const v0 = i * 6;
        posArr[v0] = p.x - halfW;
        posArr[v0 + 1] = p.y;
        posArr[v0 + 2] = p.z;
        posArr[v0 + 3] = p.x + halfW;
        posArr[v0 + 4] = p.y;
        posArr[v0 + 5] = p.z;

        const c0 = i * 8;
        colArr[c0] = r;
        colArr[c0 + 1] = g;
        colArr[c0 + 2] = b;
        colArr[c0 + 3] = alpha;
        colArr[c0 + 4] = r;
        colArr[c0 + 5] = g;
        colArr[c0 + 6] = b;
        colArr[c0 + 7] = alpha;
      }

      tr.geo.attributes.position.needsUpdate = true;
      tr.geo.attributes.color.needsUpdate = true;
      tr.mat.uniforms.uOpacity.value = opacity;
      tr.mesh.visible = true;
    }
  }

  _createPengRigMorphTargets(count = 280) {
    const out = [];
    for (let i = 0; i < count; i++) {
      const r = i / count;
      let x = 0;
      let y = 0;
      let z = 0;
      let cr = 0.16;
      let cg = 0.18;
      let cb = 0.20;

      if (r < 0.72) {
        // 左右雙翼 3D 羽毛目標點（翼尖帶淡桃紅）
        const side = i % 2 === 0 ? 1 : -1;
        const span = 0.28 + Math.random() * 2.45;
        const chord = (Math.random() - 0.3) * 0.95;
        x = side * span;
        y = 0.08 + Math.sin((span / 2.75) * Math.PI) * 0.25 + (Math.random() - 0.5) * 0.14;
        z = -0.25 + chord + span * 0.12;
        if (span > 2.15) {
          cr = 0.92; cg = 0.72; cb = 0.76; // 桃紅翼尖
        } else {
          const g = 0.14 + Math.random() * 0.26;
          cr = g; cg = g + 0.01; cb = g + 0.02;
        }
      } else if (r < 0.88) {
        // 胸廓與昂首（宣白胸羽＋墨背）
        x = (Math.random() - 0.5) * 0.52;
        y = (Math.random() - 0.5) * 0.42;
        z = -1.25 + Math.random() * 2.1;
        const white = y < 0 ? 0.90 : 0.18;
        cr = white; cg = white; cb = white * 0.98;
      } else {
        // 5 條鳳尾飄帶（末端帶淡桃紅）
        const t = Math.random();
        x = (Math.random() - 0.5) * (0.4 + t * 1.4);
        y = -0.05 + (Math.random() - 0.5) * 0.25;
        z = 0.9 + t * 2.2;
        if (t > 0.75) {
          cr = 0.93; cg = 0.73; cb = 0.77;
        } else {
          cr = 0.28; cg = 0.30; cb = 0.32;
        }
      }
      out.push({ x, y, z, r: cr, g: cg, b: cb });
    }
    return out;
  }

  isLoaded() {
    return this.ready && this.assetsLoaded.kun && this.assetsLoaded.peng;
  }

  resize() {
    if (!this.renderer) return;
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.dpr = this.isSoftwareWebGL ? 1.0 : Math.min(window.devicePixelRatio || 1, 1.5);
    this.renderer.setPixelRatio(this.dpr);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
  }

  _loadAndSculpt(url, kind) {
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

      const built = this._buildSculptedMesh(img, tex, kind);
      if (kind === 'kun') {
        this.kunGroup = built.group;
        this.kunMaterials = built.materials;
        this.kunSurfaceSamples = built.samples;
        this.kunGroup.visible = false;
        this.scene.add(this.kunGroup);
        this.assetsLoaded.kun = true;
      } else {
        this.pengGroup = built.group;
        this.pengMaterials = built.materials;
        this.pengSurfaceSamples = built.samples;
        this.pengGroup.visible = false;
        this.scene.add(this.pengGroup);
        this.assetsLoaded.peng = true;
      }

      if (this.assetsLoaded.kun && this.assetsLoaded.peng) {
        this._initMorphCloud();
      }
    };
    img.onerror = () => {
      console.warn(`[KunPeng3D] 無法載入 ${url}`);
    };
    img.src = url;
  }

  /**
   * 核心演算法：由手繪透明圖層計算平滑 2D 歐氏距離場（EDT），
   * 並依據解剖區域塑形為「雙面閉合、具圓潤體積與立體翼／鰭夾角」的真 3D 雕塑網格！
   */
  _buildSculptedMesh(img, tex, kind) {
    const isKun = kind === 'kun';
    const aspect = img.naturalWidth / Math.max(1, img.naturalHeight);

    // 1. 讀取像素透明遮罩以計算精準輪廓距離場
    const gw = isKun ? 128 : 136;
    const gh = Math.max(40, Math.round(gw / aspect));
    const c = document.createElement('canvas');
    c.width = gw;
    c.height = gh;
    const g = c.getContext('2d');
    g.drawImage(img, 0, 0, gw, gh);
    const px = g.getImageData(0, 0, gw, gh).data;

    const alphaGrid = new Float32Array(gw * gh);
    const dist = new Float32Array(gw * gh);
    const INF = 1e6;
    for (let i = 0; i < gw * gh; i++) {
      const a = px[i * 4 + 3] / 255;
      alphaGrid[i] = a;
      dist[i] = a > 0.12 ? INF : 0;
    }

    // 兩遍 Chamfer 距離變換（極快且精準）
    for (let y = 0; y < gh; y++) {
      for (let x = 0; x < gw; x++) {
        const idx = y * gw + x;
        let d = dist[idx];
        if (d === 0) continue;
        if (x > 0) d = Math.min(d, dist[idx - 1] + 1);
        if (y > 0) d = Math.min(d, dist[idx - gw] + 1);
        if (x > 0 && y > 0) d = Math.min(d, dist[idx - gw - 1] + 1.414);
        if (x < gw - 1 && y > 0) d = Math.min(d, dist[idx - gw + 1] + 1.414);
        dist[idx] = d;
      }
    }
    for (let y = gh - 1; y >= 0; y--) {
      for (let x = gw - 1; x >= 0; x--) {
        const idx = y * gw + x;
        let d = dist[idx];
        if (d === 0) continue;
        if (x < gw - 1) d = Math.min(d, dist[idx + 1] + 1);
        if (y < gh - 1) d = Math.min(d, dist[idx + gw] + 1);
        if (x < gw - 1 && y < gh - 1) d = Math.min(d, dist[idx + gw + 1] + 1.414);
        if (x > 0 && y < gh - 1) d = Math.min(d, dist[idx + gw - 1] + 1.414);
        dist[idx] = d;
      }
    }

    // 3 遍柔化濾波，確保 3D 雕塑曲面如宣玉般圓潤流暢、毫無生硬折線
    let tmp = new Float32Array(gw * gh);
    let maxD = 1;
    for (let pass = 0; pass < 3; pass++) {
      for (let y = 1; y < gh - 1; y++) {
        for (let x = 1; x < gw - 1; x++) {
          const idx = y * gw + x;
          if (alphaGrid[idx] <= 0.04) {
            tmp[idx] = 0;
            continue;
          }
          const sum =
            dist[idx] * 4 +
            dist[idx - 1] +
            dist[idx + 1] +
            dist[idx - gw] +
            dist[idx + gw] +
            (dist[idx - gw - 1] + dist[idx - gw + 1] + dist[idx + gw - 1] + dist[idx + gw + 1]) * 0.5;
          tmp[idx] = sum / 10;
        }
      }
      dist.set(tmp);
    }
    for (let i = 0; i < dist.length; i++) {
      if (dist[i] > maxD) maxD = dist[i];
    }

    const sampleField = (u, v) => {
      const fx = clamp(u * (gw - 1), 0, gw - 1);
      const fy = clamp(v * (gh - 1), 0, gh - 1);
      const x0 = Math.floor(fx);
      const y0 = Math.floor(fy);
      const x1 = Math.min(gw - 1, x0 + 1);
      const y1 = Math.min(gh - 1, y0 + 1);
      const tx = fx - x0;
      const ty = fy - y0;
      const i00 = y0 * gw + x0;
      const i10 = y0 * gw + x1;
      const i01 = y1 * gw + x0;
      const i11 = y1 * gw + x1;
      const d = lerp(lerp(dist[i00], dist[i10], tx), lerp(dist[i01], dist[i11], tx), ty);
      const a = lerp(lerp(alphaGrid[i00], alphaGrid[i10], tx), lerp(alphaGrid[i01], alphaGrid[i11], tx), ty);
      return { dNorm: clamp(d / maxD, 0, 1), a };
    };

    // 2. 構建雙面閉合 3D 網格（兼顧細膩曲面與高幀率）
    const segX = isKun ? 54 : 58;
    const segY = isKun ? 28 : 32;
    const worldW = isKun ? 3.15 : 3.25;
    const worldH = worldW / aspect;

    const cols = segX + 1;
    const rows = segY + 1;
    const gridCount = cols * rows;

    const positions = new Float32Array(gridCount * 2 * 3);
    const uvs = new Float32Array(gridCount * 2 * 2);
    const anims = new Float32Array(gridCount * 2 * 4);
    const validCell = new Uint8Array(gridCount);

    for (let iy = 0; iy < rows; iy++) {
      const v = iy / segY; // 0 = 頂部, 1 = 底部
      for (let ix = 0; ix < cols; ix++) {
        const u = ix / segX; // 0 = 左側, 1 = 右側
        const idx = iy * cols + ix;
        const { dNorm, a } = sampleField(u, v);
        if (a > 0.025) validCell[idx] = 1;

        const x = (u - 0.5) * worldW;
        const y = (0.5 - v) * worldH;

        // 圓潤橢球斷面膨脹（sqrt(2d - d^2) 呈現飽滿渾圓的立體曲線，絕非尖銳稜角或扁平紙片）
        const roundProfile = Math.sqrt(clamp(2 * dNorm - dNorm * dNorm, 0, 1));
        let halfThick = 0;
        let centerZ = 0;
        let a0 = 0;
        let a1 = 0;
        let a2 = 0;
        let a3 = 0;

        if (isKun) {
          // 巨鯤解剖區域立體塑形：
          const headTorso = smoothstep(0.0, 0.16, u) * (1 - smoothstep(0.56, 0.78, u)) * (1 - smoothstep(0.46, 0.72, v));
          const finNear = smoothstep(0.24, 0.34, u) * (1 - smoothstep(0.55, 0.68, u)) * smoothstep(0.42, 0.62, v);
          const finFar = smoothstep(0.12, 0.18, u) * (1 - smoothstep(0.25, 0.31, u)) * smoothstep(0.48, 0.66, v);
          const tailW = smoothstep(0.68, 0.84, u);

          const thickScale = lerp(0.12, 0.44, clamp(headTorso * 0.95 + 0.18, 0, 1)) * (1 - tailW * 0.66);
          halfThick = roundProfile * worldH * thickScale;

          centerZ = finNear * 0.26 - finFar * 0.22 + Math.sin(u * Math.PI) * 0.05;
          a0 = u;
          a1 = finNear;
          a2 = finFar;
          a3 = tailW;
        } else {
          // 大鵬解剖區域乾淨立體塑形（頭頸胸廓飽滿立體、雙翼與尾羽嚴格分區不互相拉扯）：
          const bodyDist = Math.hypot((u - 0.39) / 0.15, (v - 0.42) / 0.26);
          const torsoCore = clamp(1 - bodyDist, 0, 1);

          // 嚴格分離尾羽 (u > 0.47, v > 0.56)、左翼 (u < 0.33, v < 0.72)、右翼 (u > 0.47, v < 0.58)
          const tailW = smoothstep(0.47, 0.59, u) * smoothstep(0.55, 0.68, v);
          const leftWingW = (1 - smoothstep(0.24, 0.35, u)) * (1 - smoothstep(0.68, 0.80, v));
          const rightWingW = smoothstep(0.47, 0.57, u) * (1 - smoothstep(0.52, 0.64, v));

          // 胸廓厚實圓潤、羽翼柔和氣動弧厚，確保任何角度都自然飽滿無擠壓折痕
          const wingCamber = Math.sin(clamp(v * 1.45, 0, 1) * Math.PI) * 0.045;
          const thickScale = lerp(0.055, 0.25, torsoCore * torsoCore) + (leftWingW + rightWingW) * wingCamber;
          halfThick = roundProfile * worldH * thickScale;

          // 柔和自然的 3D 雙翼縱深弧度（±0.11，展現立體遠近層次而絕不造成側轉脫節）
          const spanDist = clamp(Math.abs(u - 0.40) / 0.58, 0, 1);
          const wingArc = Math.pow(spanDist, 1.35);
          centerZ =
            rightWingW * (0.11 * wingArc) -
            leftWingW * (0.11 * wingArc) -
            tailW * (0.09 * smoothstep(0.54, 0.92, u));

          a0 = leftWingW;
          a1 = rightWingW;
          a2 = tailW;
          a3 = spanDist;
        }

        // 前殼頂點 (+Z)
        const f3 = idx * 3;
        positions[f3] = x;
        positions[f3 + 1] = y;
        positions[f3 + 2] = centerZ + halfThick;

        const f2 = idx * 2;
        uvs[f2] = u;
        uvs[f2 + 1] = 1 - v;

        const f4 = idx * 4;
        anims[f4] = a0;
        anims[f4 + 1] = a1;
        anims[f4 + 2] = a2;
        anims[f4 + 3] = a3;

        // 後殼頂點 (-Z)
        const bIdx = gridCount + idx;
        const b3 = bIdx * 3;
        positions[b3] = x;
        positions[b3 + 1] = y;
        positions[b3 + 2] = centerZ - halfThick;

        const b2 = bIdx * 2;
        uvs[b2] = u;
        uvs[b2 + 1] = 1 - v;

        const b4 = bIdx * 4;
        anims[b4] = a0;
        anims[b4 + 1] = a1;
        anims[b4 + 2] = a2;
        anims[b4 + 3] = a3;
      }
    }

    const indices = [];
    for (let iy = 0; iy < segY; iy++) {
      for (let ix = 0; ix < segX; ix++) {
        const a = iy * cols + ix;
        const b = a + 1;
        const cIdx = a + cols;
        const d = cIdx + 1;
        if (!validCell[a] && !validCell[b] && !validCell[cIdx] && !validCell[d]) continue;

        indices.push(a, cIdx, b);
        indices.push(b, cIdx, d);

        const ba = gridCount + a;
        const bb = gridCount + b;
        const bc = gridCount + cIdx;
        const bd = gridCount + d;
        indices.push(ba, bb, bc);
        indices.push(bb, bd, bc);
      }
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geometry.setAttribute('aAnim', new THREE.BufferAttribute(anims, 4));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();

    // 採樣 280 顆 3D 表面實色頂點，供「鯤化為鵬」真 3D 立體粒子漩渦使用
    const samples = [];
    const cand = [];
    for (let iy = 0; iy < rows; iy++) {
      for (let ix = 0; ix < cols; ix++) {
        const idx = iy * cols + ix;
        if (!validCell[idx]) continue;
        const u = ix / segX;
        const v = iy / segY;
        const pxX = clamp(Math.floor(u * (gw - 1)), 0, gw - 1);
        const pxY = clamp(Math.floor(v * (gh - 1)), 0, gh - 1);
        const pOff = (pxY * gw + pxX) * 4;
        if (px[pOff + 3] < 85) continue;
        const side = (ix + iy) % 2 === 0 ? 0 : gridCount;
        const vIdx = (side + idx) * 3;
        cand.push({
          x: positions[vIdx],
          y: positions[vIdx + 1],
          z: positions[vIdx + 2],
          r: px[pOff] / 255,
          g: px[pOff + 1] / 255,
          b: px[pOff + 2] / 255,
        });
      }
    }
    const targetN = 1400;
    const step = Math.max(1, cand.length / targetN);
    for (let i = 0; i < targetN && cand.length; i++) {
      samples.push(cand[Math.min(cand.length - 1, Math.floor(i * step + Math.random() * step * 0.6))]);
    }
    // 依尾至首排序（巨鯤尾在 +X），讓粒子釋出與消融波浪完全同步！
    samples.sort((a, b) => b.x - a.x);

    const makeMat = (passMode) =>
      new THREE.ShaderMaterial({
        uniforms: {
          uMap: { value: tex },
          uTexel: { value: new THREE.Vector2(1 / img.naturalWidth, 1 / img.naturalHeight) },
          uTime: { value: 0 },
          uKind: { value: isKun ? 0 : 1 },
          uFlapPhase: { value: 0 },
          uFlapAmp: { value: 1.0 },
          uArch: { value: 0.0 },
          uSwoop: { value: 0.0 },
          uOpacity: { value: 1.0 },
          uDissolve: { value: 0.0 },
          uSubmerged: { value: 0.0 },
          uWetSpec: { value: isKun ? 0.85 : 0.0 },
          uPassMode: { value: passMode },
          uMistColor: { value: new THREE.Color(0.925, 0.933, 0.929) },
          uWaterBounce: { value: new THREE.Color(0.56, 0.65, 0.70) },
          uOcean: { value: 0.0 },
        },
        vertexShader: SCULPTED_VERT,
        fragmentShader: SCULPTED_FRAG,
        transparent: true,
        depthTest: true,
        depthWrite: passMode < 0.5,
        side: THREE.FrontSide,
      });

    const coreMat = makeMat(0.0);
    const fringeMat = makeMat(1.0);
    const coreMesh = new THREE.Mesh(geometry, coreMat);
    coreMesh.renderOrder = 1;
    const fringeMesh = new THREE.Mesh(geometry, fringeMat);
    fringeMesh.renderOrder = 2;

    const group = new THREE.Group();
    group.add(coreMesh);
    group.add(fringeMesh);
    return { group, materials: [coreMat, fringeMat], samples };
  }

  _initMorphCloud() {
    const count = Math.min(this.kunSurfaceSamples.length, this.pengSurfaceSamples.length, 1400);
    if (!count) return;

    const srcPos = new Float32Array(count * 3);
    const dstPos = new Float32Array(count * 3);
    const srcCol = new Float32Array(count * 3);
    const dstCol = new Float32Array(count * 3);
    const meta = new Float32Array(count * 4);
    const kinds = new Float32Array(count);

    for (let i = 0; i < count; i++) {
      const ks = this.kunSurfaceSamples[i];
      const ps = this.pengSurfaceSamples[i];
      const frac = i / Math.max(1, count - 1); // 0 = 巨鯤尾先崩解, 1 = 鯤首後化粒

      srcPos[i * 3] = ks.x;
      srcPos[i * 3 + 1] = ks.y;
      srcPos[i * 3 + 2] = ks.z;
      dstPos[i * 3] = ps.x;
      dstPos[i * 3 + 1] = ps.y;
      dstPos[i * 3 + 2] = ps.z;

      srcCol[i * 3] = ks.r;
      srcCol[i * 3 + 1] = ks.g;
      srcCol[i * 3 + 2] = ks.b;
      dstCol[i * 3] = ps.r;
      dstCol[i * 3 + 1] = ps.g;
      dstCol[i * 3 + 2] = ps.b;

      meta[i * 4] = Math.random() * Math.PI * 2;
      meta[i * 4 + 1] = 0.45 + Math.random() * 1.65; // 寬闊流暢的太極旋舞半徑
      meta[i * 4 + 2] = (i % 2 === 0 ? 1 : -1) * (1.8 + Math.random() * 2.2);
      // 尾至首循序釋放延遲（0.00..0.34），清楚展現巨鯤「寸寸化粒、漫天旋舞、凝羽成鵬」的層次美感！
      meta[i * 4 + 3] = frac * 0.28 + Math.random() * 0.08;

      // 三態筆觸：約 62% 宣紙水墨滴、18% 流金星微、20% 桃紅羽花（原畫羽尖桃紅粒子特別多！）
      const isPinkDst = ps.r > 0.78 && ps.r - ps.g > 0.12;
      const roll = Math.random();
      kinds[i] = isPinkDst || roll > 0.82 ? 2.0 : roll > 0.64 ? 1.0 : 0.0;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(srcPos, 3));
    geo.setAttribute('aTarget', new THREE.BufferAttribute(dstPos, 3));
    geo.setAttribute('aSrcColor', new THREE.BufferAttribute(srcCol, 3));
    geo.setAttribute('aDstColor', new THREE.BufferAttribute(dstCol, 3));
    geo.setAttribute('aMeta', new THREE.BufferAttribute(meta, 4));
    geo.setAttribute('aKind', new THREE.BufferAttribute(kinds, 1));

    this.morphMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uProgress: { value: 0 },
        uPostFade: { value: 1 },
        uPixelRatio: { value: this.dpr },
      },
      vertexShader: MORPH_VERT,
      fragmentShader: MORPH_FRAG,
      transparent: true,
      depthWrite: false,
    });

    this.morphPoints = new THREE.Points(geo, this.morphMaterial);
    this.morphPoints.renderOrder = 6;
    this.morphPoints.visible = false;
    this.morphPoints.renderOrder = 3;
    this.scene.add(this.morphPoints);
  }

  /**
   * 將正規化螢幕座標 (nx, ny) 與景深倍率 zScale 轉換為透視相機下的精準 3D 世界座標。
   */
  _screenToWorld(nx, ny, worldZ) {
    const camZ = this.camera.position.z;
    const dist = Math.max(1.5, camZ - worldZ);
    const halfH = Math.tan(THREE.MathUtils.degToRad(this.camera.fov * 0.5)) * dist;
    const halfW = halfH * this.camera.aspect;
    return {
      x: (nx * 2 - 1) * halfW,
      y: (1 - ny * 2) * halfH,
      z: worldZ,
    };
  }

  /**
   * 在重構 3D 海灣世界點擊水面時，將螢幕點擊投射至海平面並於全景水波上激起擴散液態波環。
   */
  addOceanRippleAtScreen(screenX, screenY, strength = 1.25) {
    if (!this.oceanWorld || this.oceanWorld.opacity < 0.15) return;
    const ndcX = (screenX / Math.max(1, window.innerWidth)) * 2 - 1;
    const ndcY = -(screenY / Math.max(1, window.innerHeight)) * 2 + 1;
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(ndcX, ndcY), this.camera);
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -this.oceanWorld.waterY);
    const hit = new THREE.Vector3();
    if (ray.ray.intersectPlane(plane, hit)) {
      if (hit.z < 6 && hit.z > -95) {
        this.oceanWorld.addRippleAtWorld(hit.x, hit.z, this.camera.position, strength);
      }
    }
  }

  /**
   * 同步更新並繪製無盡奔流 3D 滄海、3D 雕塑巨鯤、3D 粒子幻化、真 3D 多關節骨架大鵬與翼尖氣軌。
   * 飛行方向與景觀奔退方向 100% 物理一致：大鵬破風前飛 (-Z)，滄海波濤、流雲、風線與遠岸同步向後 (+Z) 高速奔湧，
   * 搭配動態廣角跟拍鏡頭與同步壓坡側傾，呈現「水擊三千里，摶扶搖而上者九萬里」的極致遼闊與速度感！
   */
  updateAndRender({
    dt,
    mythState,
    oceanProgress = 0,
    mistRgb = [236, 238, 237],
    inkRgb = [38, 43, 46],
    yaw = -250,
    pitch = 0,
    push = 0,
    soundLevel = 0,
  }) {
    if (!this.ready || !this.renderer) return;
    if (!this.isLoaded()) {
      this.renderer.clear();
      return;
    }

    this.time += dt;
    this.skimCooldown = Math.max(0, this.skimCooldown - dt);

    const m = mythState;
    if (!m || !m.enabled) {
      if (this.kunGroup) this.kunGroup.visible = false;
      this.pengRig.group.visible = false;
      if (this.morphPoints) this.morphPoints.visible = false;
      if (this.oceanWorld) this.oceanWorld.root.visible = false;
      this._resetWingtipTrails();
      this.renderer.clear();
      return;
    }

    const mistColor = new THREE.Color(mistRgb[0] / 255, mistRgb[1] / 255, mistRgb[2] / 255);
    const inkColor = new THREE.Color(inkRgb[0] / 255, inkRgb[1] / 255, inkRgb[2] / 255);
    const phase = m.phase;

    if (phase === 'morph' && this.lastPhase !== 'morph') {
      this.morphActive = true;
      const wp0 = this._screenToWorld(m.x, m.y, 0.6);
      this.pengPos.set(wp0.x, wp0.y, wp0.z);
      this.pengVel.set(m.dir * 2.4, 0.4, -12.0);
      this.pengRig.smoothedForward.copy(this.pengVel).normalize();
      this.pengRig.prevForward.copy(this.pengRig.smoothedForward);
      this.pengRig.smoothedBank = 0;
      this.forwardSpeed = 10;
      this.lateralSpeed = 0;
      this.departureBlend = 1.0;
      this._resetWingtipTrails();
    }
    if (phase === 'kun') {
      this.morphActive = false;
      this.oceanEntryYaw = null;
      this.departureBlend = 1.0;
      this._resetWingtipTrails();
    }
    if (oceanProgress > 0.05 && this.oceanEntryYaw === null) {
      this.oceanEntryYaw = yaw;
    }
    this.lastPhase = phase;

    const oceanSmooth = oceanProgress * oceanProgress * (3 - 2 * oceanProgress);

    // === 1. 先計算大鵬「前向高速破風」3D 飛行狀態與真實空速（確保跟拍鏡頭與景觀奔流同幀嚴格同步！）===
    // 慢韻幻化第三幕（t = 2.35s 起）大鵬自漫天墨粒漩渦中徐徐展翼凝形！
    const showPeng =
      (phase === 'morph' && m.t > 2.35) ||
      phase === 'soar_out' ||
      phase === 'sea_voyage' ||
      phase === 'return_shore';

    this.pengRig.group.visible = showPeng;

    let targetForwardSpeed = 10;
    let targetLateralSpeed = 0;
    let targetDeparture = 1.0;
    let glideTarget = 0;
    let swoopTarget = 0;
    let bankHint = 0;
    let pengAlpha = 0;
    const targetPos = new THREE.Vector3(this.pengPos.x, this.pengPos.y, this.pengPos.z);

    if (showPeng) {
      const fadeIn = phase === 'morph' ? clamp((m.t - 2.35) / 1.65, 0, 1) : 1;
      const fadeOut = phase === 'return_shore' ? clamp(1 - Math.max(0, m.t - 1.7) / 0.9, 0, 1) : 1;
      pengAlpha = fadeIn * fadeOut;

      if (phase === 'morph') {
        const wp = this._screenToWorld(m.x, m.y, 0.45);
        targetPos.set(wp.x, wp.y + 0.18, wp.z - Math.max(0, m.t - 2.35) * 0.35);
        targetForwardSpeed = 11;
        targetLateralSpeed = 0;
        targetDeparture = 1.0;
        glideTarget = 0.0;
      } else if (phase === 'soar_out') {
        // 第四幕：振翅加速衝出村口海灣、直奔無邊南冥！
        const p = clamp(m.t / 3.8, 0, 1);
        const ease = p * p * (3 - 2 * p);
        targetPos.set(
          lerp(-1.2, 0.4, ease) + Math.sin(p * Math.PI) * 1.15,
          lerp(1.1, 2.2, ease) + Math.sin(p * Math.PI) * 0.8,
          lerp(-0.5, -7.2, ease)
        );
        targetForwardSpeed = lerp(12, 30, ease);
        targetLateralSpeed = Math.cos(p * Math.PI) * 3.8;
        // 前半段清楚見村莊海灣在身後，後半段隨衝出港口順勢拉遠淡入雲水
        targetDeparture = p < 0.45 ? 1.0 : lerp(1.0, 0.45, (p - 0.45) / 0.55);
        glideTarget = p > 0.72 ? 0.55 : 0.0;
        bankHint = clamp(targetLateralSpeed * 0.04, -0.35, 0.35);
      } else if (phase === 'sea_voyage') {
        // 第五幕：無盡北冥滄海高速御風前飛（大鵬永往開闊海天 -Z 疾衝，滄海波濤與流雲同步向後 +Z 奔退！）
        // 離岸 2.4 秒內村莊海岸自然退入身後海霧，之後全境展現 360° 無盡遼闊海天！
        targetDeparture = clamp(0.45 * (1.0 - m.t / 2.4), 0, 0.45);

        if (m.swoopTimer > 0) {
          // 點擊海面觸發「水擊三千里」極速俯衝掠海加速！
          const sp = 1 - m.swoopTimer / 2.6;
          const dive = Math.sin(sp * Math.PI);
          const aimX = (m.swoopTargetX - 0.5) * 6.5;
          targetPos.set(
            lerp(this.pengPos.x, aimX, 0.45),
            lerp(2.5, -1.85, dive),
            lerp(-6.8, -8.8, dive)
          );
          targetForwardSpeed = lerp(34, 54, dive);
          targetLateralSpeed = (aimX - this.pengPos.x) * 2.2;
          swoopTarget = sp < 0.50 ? dive : 0.0;
          glideTarget = 0.0;
          bankHint = clamp(targetLateralSpeed * 0.045, -0.58, 0.58);

          if (dive > 0.68 && this.skimCooldown <= 0) {
            this.oceanWorld.addRippleAtWorld(this.pengPos.x, this.pengPos.z, this.camera.position, 1.65);
            this.skimCooldown = 0.22;
          }
        } else {
          // 宏闊大洋 S 形壓坡切風巡航＋高低熱氣流俯衝掠海交替！
          const carve = m.t * 0.40 + 0.25;
          const altWave = Math.sin(m.t * 0.32 + 0.5); // +1 = 高空展翼滑翔, -1 = 低空高速掠浪！
          const skimFactor = clamp((-altWave + 0.15) * 0.75, 0, 1);

          targetLateralSpeed = Math.cos(carve) * 12.5 + Math.cos(carve * 0.5 + 0.8) * 4.5;
          targetForwardSpeed = lerp(27.0, 42.0, skimFactor) + soundLevel * 7.5;

          targetPos.set(
            Math.sin(carve) * 3.1,
            1.45 + altWave * 2.25,
            -6.8 - skimFactor * 1.4
          );

          // 爬升時有力拍翼，高空順風展翼滑翔，低飛俯衝微微收掠加速！
          const climbing = Math.cos(m.t * 0.32 + 0.5) > 0.22;
          glideTarget = !climbing && altWave > -0.1 ? 0.88 : 0.0;
          swoopTarget = skimFactor > 0.75 && !climbing ? (skimFactor - 0.75) * 1.6 : 0.0;
          // 右切風 (lateralSpeed > 0) → 右翼自然下壓 (bankHint > 0)；左切風 → 左翼自然下壓！
          bankHint = clamp(targetLateralSpeed * 0.040, -0.54, 0.54);

          // 低飛掠過奔流墨海時自動激起隨浪向後奔退的 V 形水擊浪尾！
          if (this.pengPos.y < -0.15 && this.skimCooldown <= 0) {
            this.oceanWorld.addRippleAtWorld(this.pengPos.x, this.pengPos.z, this.camera.position, 1.35);
            this.skimCooldown = 0.42;
          }
        }
      } else if (phase === 'return_shore') {
        targetPos.set(-2.2, 2.0, -7.0);
        targetForwardSpeed = 14;
        targetLateralSpeed = -6.0;
        targetDeparture = clamp(m.t / 1.8, 0, 1);
        glideTarget = 0.5;
        bankHint = -0.32;
      }

      const speedSmooth = 1 - Math.exp(-dt * 3.0);
      this.forwardSpeed += (targetForwardSpeed - this.forwardSpeed) * speedSmooth;
      this.lateralSpeed += (targetLateralSpeed - this.lateralSpeed) * speedSmooth;
      this.departureBlend += (targetDeparture - this.departureBlend) * (1 - Math.exp(-dt * 2.4));

      const prevP = this.pengPos.clone();
      const follow = 1 - Math.exp(-dt * (phase === 'morph' ? 6.0 : 3.2));
      this.pengPos.lerp(targetPos, follow);

      const instVy = (this.pengPos.y - prevP.y) / Math.max(0.008, dt);
      // 傳給 3D 骨架的「真實大氣空速向量」：(側向切風, 升降, -前向高速)，讓大鵬永遠昂首破風前飛！
      this.pengVel.set(this.lateralSpeed * 0.62, instVy * 2.2, -this.forwardSpeed);

      const rigScale = phase === 'morph' ? lerp(0.55, 0.92, fadeIn) : 1.02;
      this.pengRig.group.scale.setScalar(rigScale);
      this.pengWorldPos.copy(this.pengPos);

      this.pengRig.update({
        dt,
        time: this.time,
        position: this.pengPos,
        velocity: this.pengVel,
        glideTarget,
        swoopTarget,
        bankHint,
        opacity: pengAlpha,
        mistColor,
        oceanProgress,
      });
    }

    // === 2. 更新動態廣角跟拍相機（隨速度擴張廣角視野 FOV 42°→61°、同步微幅壓坡側傾、3/4 跟拍長鏡頭！）===
    let userYawRad = 0;
    if (this.oceanEntryYaw !== null && oceanProgress > 0.05) {
      let dy = yaw - this.oceanEntryYaw;
      while (dy > 180) dy -= 360;
      while (dy < -180) dy += 360;
      userYawRad = THREE.MathUtils.degToRad(clamp(dy * 0.85, -58, 58));
    }
    this.oceanLookYaw += (userYawRad - this.oceanLookYaw) * (1 - Math.exp(-dt * 5.0));
    const userPitchRad = THREE.MathUtils.degToRad(clamp(pitch * 0.8, -14, 14));
    this.oceanLookPitch += (userPitchRad - this.oceanLookPitch) * (1 - Math.exp(-dt * 5.0));

    // 電影感高空後側 3/4 動態跟拍擺幅：略微俯瞰大鵬寬闊雙翼與昂首方向，同時一眼望盡無邊奔流滄海與遠天！
    const chaseSide = phase === 'sea_voyage' ? Math.sin(m.t * 0.24 + 0.65) * 4.8 : 1.4;
    const chaseBack = 7.8 - clamp(push, -0.35, 0.65) * 3.8 + clamp((this.forwardSpeed - 26) * 0.045, -0.5, 1.1);

    const oceanCamX = this.pengPos.x * 0.52 + chaseSide + Math.sin(this.oceanLookYaw) * 5.0;
    const oceanCamY = Math.max(this.oceanWorld.waterY + 2.2, this.pengPos.y + 2.25 - clamp(this.pengPos.y * 0.10, -0.3, 0.6));
    const oceanCamZ = this.pengPos.z + chaseBack;

    const targetCamPos = new THREE.Vector3(
      lerp(0.0, oceanCamX, oceanSmooth),
      lerp(0.0, oceanCamY, oceanSmooth),
      lerp(8.2, oceanCamZ, oceanSmooth)
    );

    const lookDist = 48.0;
    const oceanLookX = this.pengPos.x * 0.62 + this.lateralSpeed * 0.26 - Math.sin(this.oceanLookYaw) * lookDist;
    const oceanLookY = this.pengPos.y * 0.36 - 0.15 + Math.sin(this.oceanLookPitch) * 14.0;
    const oceanLookZ = this.pengPos.z - Math.cos(this.oceanLookYaw) * lookDist;

    const targetCamLook = new THREE.Vector3(
      lerp(0.0, oceanLookX, oceanSmooth),
      lerp(0.0, oceanLookY, oceanSmooth),
      lerp(0.0, oceanLookZ, oceanSmooth)
    );

    const camFollow = 1 - Math.exp(-dt * 4.8);
    this.camPosSmooth.lerp(targetCamPos, camFollow);
    this.camLookSmooth.lerp(targetCamLook, camFollow);
    this.camera.position.copy(this.camPosSmooth);

    // 速度廣角呼吸：靜觀水鄉維持 42° 黃金透視，出海高速巡航展寬至 54°～61° 帶來震撼遼闊與極速張力！
    const speedFovBoost = clamp((this.forwardSpeed - 22) * 0.34, 0, 10);
    const targetFov = lerp(42, 52 + speedFovBoost, oceanSmooth);
    this.camFov += (targetFov - this.camFov) * (1 - Math.exp(-dt * 3.4));
    if (Math.abs(this.camera.fov - this.camFov) > 0.02) {
      this.camera.fov = this.camFov;
      this.camera.updateProjectionMatrix();
    }

    // 同步微幅地平線壓坡側傾（與大鵬轉彎方向完全一致，增強沉浸御風感而不頭暈！）
    const targetCamRoll = clamp(this.lateralSpeed * 0.0065, -0.095, 0.095) * oceanSmooth;
    this.camRoll += (targetCamRoll - this.camRoll) * (1 - Math.exp(-dt * 3.6));
    this.camera.up.set(Math.sin(this.camRoll), Math.cos(this.camRoll), 0);
    this.camera.lookAt(this.camLookSmooth);

    // === 3. 更新雙翼尖 3D 墨韻流雲氣軌（於大鵬出航與滄海高速疾飛時拖曳出飄逸渦流！）===
    const trailOpacity =
      showPeng && (phase === 'soar_out' || phase === 'sea_voyage')
        ? pengAlpha * clamp((this.forwardSpeed - 12) / 16, 0.15, 1.0)
        : 0;
    this._updateWingtipTrails(dt, showPeng && trailOpacity > 0.02, trailOpacity, this.forwardSpeed, this.lateralSpeed);

    // === 4. 更新 3D 雕塑巨鯤（水鄉潛游、躍空，以及幻化初段 0..1.95s 自尾至首緩緩粒子化消融！）===
    const showKun =
      this.kunGroup &&
      ((phase === 'kun' && oceanProgress < 0.35) || phase === 'breach' || (phase === 'morph' && m.t < 2.0));

    if (this.kunGroup) {
      this.kunGroup.visible = showKun;
      if (showKun) {
        let wZ = -0.85;
        if (phase === 'breach') {
          const bp = clamp(m.t / 1.35, 0, 1);
          wZ = lerp(-0.85, 0.95, Math.sin(bp * Math.PI * 0.65));
        } else if (phase === 'morph') {
          wZ = 0.72;
        }
        const wp = this._screenToWorld(m.x, m.y, wZ);
        const follow = 1 - Math.exp(-dt * 9.5);
        this.pose.x += (wp.x - this.pose.x) * follow;
        this.pose.y += (wp.y - this.pose.y) * follow;
        this.pose.z += (wp.z - this.pose.z) * follow;

        const desiredYaw = m.dir > 0 ? Math.PI - 0.24 : 0.24;
        let dYaw = desiredYaw - this.pose.yaw;
        while (dYaw > Math.PI) dYaw -= Math.PI * 2;
        while (dYaw < -Math.PI) dYaw += Math.PI * 2;
        this.pose.yaw += dYaw * (1 - Math.exp(-dt * 3.4));
        const targetPitch = phase === 'breach' ? clamp(m.pitch * 0.78, -0.68, 0.35) : clamp(m.pitch * 0.45, -0.18, 0.18);
        this.pose.pitch += (targetPitch - this.pose.pitch) * (1 - Math.exp(-dt * 5.0));

        const isAirborne = phase !== 'kun';
        const kunDissolve = phase === 'morph' ? clamp(m.t / 1.95, 0, 1) : 0;
        const morphFade = phase === 'morph' ? clamp(1 - Math.max(0, m.t - 1.35) / 0.65, 0, 1) : 1;
        const kunAlpha = (isAirborne ? 1.0 : 0.68 * clamp(1 - oceanProgress * 3, 0, 1)) * morphFade;
        const kunScale = isAirborne ? 0.98 : 0.76;

        this.kunGroup.position.set(this.pose.x, this.pose.y, this.pose.z);
        this.kunGroup.scale.setScalar(kunScale);
        const breachRoll = phase === 'breach' ? Math.sin(clamp(m.t / 1.35, 0, 1) * Math.PI) * 0.34 : 0;
        this.kunGroup.rotation.order = 'YXZ';
        this.kunGroup.rotation.set(Math.sin(this.time * 1.4) * 0.08 + breachRoll, this.pose.yaw, this.pose.pitch);

        const flapFreq = isAirborne ? (phase === 'morph' ? 2.4 : 5.2) : 2.6;
        for (const mat of this.kunMaterials) {
          mat.uniforms.uTime.value = this.time;
          mat.uniforms.uFlapPhase.value = this.time * flapFreq;
          mat.uniforms.uFlapAmp.value = isAirborne ? 1.25 : 0.85;
          mat.uniforms.uArch.value = isAirborne ? 1.0 : 0.12;
          mat.uniforms.uOpacity.value = kunAlpha;
          mat.uniforms.uDissolve.value = kunDissolve;
          mat.uniforms.uSubmerged.value = isAirborne ? 0.0 : 0.82;
          mat.uniforms.uWetSpec.value = isAirborne ? 0.92 : 0.25;
          mat.uniforms.uMistColor.value.copy(mistColor);
          mat.uniforms.uOcean.value = oceanProgress;
        }
      }
    }

    // === 5. 更新 1,400 顆慢韻 3D 水墨／流金／桃紅粒子幻化（鯤 → 太極漩渦 → 鵬） ===
    if (this.morphPoints && this.morphMaterial) {
      const inMorph = phase === 'morph' || (phase === 'soar_out' && m.t < 1.45 && this.morphActive);
      this.morphPoints.visible = inMorph;
      if (inMorph) {
        const progress = phase === 'morph' ? clamp(m.t / 4.2, 0, 1) : 1.0;
        const postFade = phase === 'morph' ? 1.0 : clamp(1 - m.t / 1.45, 0, 1);
        const posBlend = smoothstep(0.25, 0.80, progress);
        this.morphPoints.position.set(
          lerp(this.pose.x, this.pengPos.x, posBlend),
          lerp(this.pose.y, this.pengPos.y, posBlend),
          lerp(this.pose.z, this.pengPos.z, posBlend)
        );
        if (this.kunGroup) {
          this.morphPoints.quaternion.copy(this.kunGroup.quaternion).slerp(this.pengRig.group.quaternion, posBlend);
        } else {
          this.morphPoints.quaternion.copy(this.pengRig.group.quaternion);
        }
        this.morphMaterial.uniforms.uTime.value = this.time;
        this.morphMaterial.uniforms.uProgress.value = progress;
        this.morphMaterial.uniforms.uPostFade.value = postFade;
        this.morphMaterial.uniforms.uPixelRatio.value = this.dpr;
      }
    }

    // === 6. 更新無盡奔流 3D 水墨滄海、360° 遼闊天際遠山、離岸長卷與高速飛雲流風 ===
    if (this.oceanWorld) {
      this.oceanWorld.update({
        dt,
        oceanProgress,
        departureBlend: this.departureBlend,
        forwardSpeed: this.forwardSpeed,
        lateralSpeed: this.lateralSpeed,
        headingRad: this.oceanLookYaw,
        soundLevel,
        mistColor,
        inkColor,
        pengWorldPos: this.pengWorldPos,
        cameraPos: this.camera.position,
      });
    }

    this.renderer.render(this.scene, this.camera);
  }
}
