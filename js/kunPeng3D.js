// 真 3D 體積雕塑水墨鯤鵬與重構北冥山海引擎：結合 3D 浮雕巨鯤大鵬、3D 粒子幻化與大鵬出海後的真 3D 山海列島世界
import * as THREE from 'three';
import { OceanWorld3D } from './oceanWorld3D.js';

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

  void main() {
    vec4 tex = texture2D(uMap, vUv);

    // 雙通道完美解決 3D 自遮擋與毛筆飛白半透明羽尖的衝突（無任何白邊光暈）
    if (uPassMode < 0.5) {
      if (tex.a < 0.52) discard;
    } else {
      if (tex.a >= 0.52 || tex.a < 0.06) discard;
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

    // 5. 深水潛游模式：加上水波折射光影與柔霧溶入水下深度
    if (uSubmerged > 0.01) {
      float caustic = sin(vUv.x * 26.0 + uTime * 2.4 + sin(vUv.y * 14.0 - uTime * 1.6)) * 0.5 + 0.5;
      vec3 waterTint = mix(uMistColor * 0.76, vec3(0.38, 0.46, 0.50), 0.55);
      col = mix(col, waterTint + caustic * 0.06, uSubmerged * 0.44);
    }

    // 6. 3D 遠近空氣透視（飛遠接近遠山時輕柔蒙霧，中近景保持墨韻清晰）
    float aerial = vDepthFactor * (0.34 + uOcean * 0.12);
    col = mix(col, uMistColor, aerial);

    float finalAlpha = (uPassMode < 0.5 ? 1.0 : smoothstep(0.06, 0.52, tex.a)) * uOpacity;
    gl_FragColor = vec4(col, finalAlpha);
  }
`;

// =========================================================================
// 3D 立體水墨與桃紅幻化粒子著色器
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

  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    float delay = aMeta.w;
    float localP = clamp((uProgress - delay) / max(0.05, 1.0 - delay), 0.0, 1.0);
    // 優雅 S 曲線銜接 3D 爆發漩渦與高速凝聚
    float gather = localP * localP * (3.0 - 2.0 * localP);

    vec3 pos = mix(position, aTarget, gather);

    // 3D 螺旋水墨氣流漩渦（在 X / Y / Z 三軸真正盤旋爆散再聚攏！）
    float swirlEnv = sin(localP * 3.14159);
    float ang = aMeta.x + uTime * aMeta.z;
    float rad = aMeta.y * swirlEnv * (1.0 - gather * 0.55);
    pos.x += cos(ang) * rad;
    pos.y += sin(ang * 0.85) * rad * 0.72 + swirlEnv * 0.24;
    pos.z += sin(ang) * rad * 1.15;

    vColor = mix(aSrcColor, aDstColor, localP);
    vAlpha = uPostFade * (0.28 + swirlEnv * 0.72);

    vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mvPos;
    float baseSize = 7.5 + fract(aMeta.x * 3.7) * 11.0;
    gl_PointSize = clamp((baseSize * uPixelRatio * (0.7 + swirlEnv * 0.6)) / max(1.2, -mvPos.z * 0.22), 2.5, 28.0);
  }
`;

const MORPH_FRAG = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vec2 d = gl_PointCoord - 0.5;
    float r = length(d) * 2.0;
    if (r > 1.0) discard;
    float soft = pow(1.0 - r * r, 1.6);
    gl_FragColor = vec4(vColor, soft * vAlpha * 0.85);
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
    this.camera = new THREE.PerspectiveCamera(42, window.innerWidth / Math.max(1, window.innerHeight), 0.1, 260);
    this.camera.position.set(0, 0, 8.2);
    this.camera.lookAt(0, 0, 0);

    // 真 3D 重構山海世界（共用同一個 Three.js 場景與透視相機，達成大鵬與海山列島的真實 3D 遮擋與光影！）
    this.oceanWorld = new OceanWorld3D(this.scene);
    this.oceanEntryYaw = null;
    this.oceanLookYaw = 0;
    this.oceanLookPitch = 0;
    this.skimCooldown = 0;
    this.pengWorldPos = new THREE.Vector3(0, 0.8, -6);

    this.time = 0;
    this.kunGroup = null;
    this.pengGroup = null;
    this.kunMaterials = [];
    this.pengMaterials = [];
    this.kunSurfaceSamples = [];
    this.pengSurfaceSamples = [];

    // 3D 立體粒子幻化群組
    this.morphPoints = null;
    this.morphMaterial = null;
    this.morphActive = false;
    this.lastPhase = 'kun';

    // 平滑 3D 空間飛行姿態狀態（真實 3D 座標與歐拉角，非 2D 扁平翻轉）
    this.pose = {
      x: -1.8,
      y: -1.6,
      z: 0.0,
      yaw: Math.PI, // Math.PI = 朝右, 0 = 朝左
      pitch: 0,
      roll: 0,
      prevX: -1.8,
      prevY: -1.6,
      prevZ: 0,
    };

    this.resize();
    this._loadAndSculpt('./assets/sprites/kun.png', 'kun');
    this._loadAndSculpt('./assets/sprites/peng.png', 'peng');
    this.ready = true;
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
    const targetN = 280;
    const step = Math.max(1, cand.length / targetN);
    for (let i = 0; i < targetN && cand.length; i++) {
      samples.push(cand[Math.min(cand.length - 1, Math.floor(i * step + Math.random() * step * 0.6))]);
    }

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
    const count = Math.min(this.kunSurfaceSamples.length, this.pengSurfaceSamples.length, 280);
    if (!count) return;

    const srcPos = new Float32Array(count * 3);
    const dstPos = new Float32Array(count * 3);
    const srcCol = new Float32Array(count * 3);
    const dstCol = new Float32Array(count * 3);
    const meta = new Float32Array(count * 4);

    for (let i = 0; i < count; i++) {
      const ks = this.kunSurfaceSamples[i];
      const ps = this.pengSurfaceSamples[i];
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
      meta[i * 4 + 1] = 0.25 + Math.random() * 0.95;
      meta[i * 4 + 2] = (i % 2 === 0 ? 1 : -1) * (2.6 + Math.random() * 3.2);
      meta[i * 4 + 3] = Math.random() * 0.24;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(srcPos, 3));
    geo.setAttribute('aTarget', new THREE.BufferAttribute(dstPos, 3));
    geo.setAttribute('aSrcColor', new THREE.BufferAttribute(srcCol, 3));
    geo.setAttribute('aDstColor', new THREE.BufferAttribute(dstCol, 3));
    geo.setAttribute('aMeta', new THREE.BufferAttribute(meta, 4));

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
   * 在重構 3D 海洋世界點擊海面時，將螢幕點擊投射至 3D 海平面並激起擴散液態波環。
   */
  addOceanRippleAtScreen(screenX, screenY, strength = 1.15) {
    if (!this.oceanWorld || this.oceanWorld.opacity < 0.15) return;
    const ndcX = (screenX / Math.max(1, window.innerWidth)) * 2 - 1;
    const ndcY = -(screenY / Math.max(1, window.innerHeight)) * 2 + 1;
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(ndcX, ndcY), this.camera);
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -this.oceanWorld.waterY);
    const hit = new THREE.Vector3();
    if (ray.ray.intersectPlane(plane, hit)) {
      if (hit.z < 6 && hit.z > -95) {
        this.oceanWorld.addRipple(hit.x, hit.z, strength);
      }
    }
  }

  /**
   * 同步更新並繪製真 3D 重構山海世界、3D 雕塑巨鯤、3D 粒子幻化與朝向大海飛翔的 3D 展翅大鵬。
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
      this.kunGroup.visible = false;
      this.pengGroup.visible = false;
      if (this.morphPoints) this.morphPoints.visible = false;
      if (this.oceanWorld) this.oceanWorld.root.visible = false;
      this.renderer.clear();
      return;
    }

    const mistColor = new THREE.Color(mistRgb[0] / 255, mistRgb[1] / 255, mistRgb[2] / 255);
    const inkColor = new THREE.Color(inkRgb[0] / 255, inkRgb[1] / 255, inkRgb[2] / 255);
    const phase = m.phase;

    if (phase === 'morph' && this.lastPhase !== 'morph' && this.morphPoints) {
      this.morphActive = true;
    }
    if (phase === 'kun') {
      this.morphActive = false;
      this.oceanEntryYaw = null;
    }
    if (oceanProgress > 0.05 && this.oceanEntryYaw === null) {
      this.oceanEntryYaw = yaw;
    }
    this.lastPhase = phase;

    // === 0. 更新透視相機：水鄉階段固定對齊原畫；出海後平滑切換至海門高空俯瞰無垠北冥滄海（並支援拖曳左右環顧！）===
    const oceanSmooth = oceanProgress * oceanProgress * (3 - 2 * oceanProgress);
    let userYawRad = 0;
    if (this.oceanEntryYaw !== null && oceanProgress > 0.05) {
      let dy = yaw - this.oceanEntryYaw;
      while (dy > 180) dy -= 360;
      while (dy < -180) dy += 360;
      userYawRad = THREE.MathUtils.degToRad(clamp(dy, -52, 52));
    }
    this.oceanLookYaw += (userYawRad - this.oceanLookYaw) * (1 - Math.exp(-dt * 5.0));
    const userPitchRad = THREE.MathUtils.degToRad(clamp(pitch, -14, 14));
    this.oceanLookPitch += (userPitchRad - this.oceanLookPitch) * (1 - Math.exp(-dt * 5.0));

    const camZ = lerp(8.2, 7.6 - clamp(push, -0.3, 0.8) * 3.8, oceanSmooth);
    const camY = lerp(0.0, 2.35 + Math.sin(this.time * 0.45) * 0.14, oceanSmooth);
    const camX = lerp(0.0, Math.sin(this.oceanLookYaw * 0.7) * 2.2, oceanSmooth);
    this.camera.position.set(camX, camY, camZ);

    const lookDist = 36.0;
    const lookX = lerp(0.0, -Math.sin(this.oceanLookYaw) * lookDist, oceanSmooth);
    const lookY = lerp(0.0, 0.45 + Math.sin(this.oceanLookPitch) * 9.5, oceanSmooth);
    const lookZ = lerp(0.0, camZ - Math.cos(this.oceanLookYaw) * lookDist, oceanSmooth);
    this.camera.lookAt(lookX, lookY, lookZ);

    // === 1. 計算巨鯤／大鵬 3D 空間軌跡與自然飛行朝向 ===
    const inOceanFlight = phase === 'soar_out' || phase === 'sea_voyage' || phase === 'return_shore';
    let targetX = 0;
    let targetY = 0;
    let targetZ = 0;
    let targetDir = m.dir >= 0 ? 1 : -1;
    let headingOut = false;

    if (!inOceanFlight) {
      let wZ = -0.85;
      if (phase === 'breach') {
        const bp = clamp(m.t / 1.35, 0, 1);
        wZ = lerp(-0.85, 0.95, Math.sin(bp * Math.PI * 0.65));
      } else if (phase === 'morph') {
        wZ = 0.72;
      }
      const wp = this._screenToWorld(m.x, m.y, wZ);
      targetX = wp.x;
      targetY = wp.y;
      targetZ = wp.z;
      targetDir = m.dir >= 0 ? 1 : -1;
    } else if (phase === 'soar_out') {
      // 飛出山水・大鵬昂首朝向正前方開闊大海優雅滑翔飛出！
      const p = clamp(m.t / 3.8, 0, 1);
      const ease = p * p * (3 - 2 * p);
      targetX = lerp(-1.5, 2.2, ease);
      targetY = lerp(1.1, 1.55, ease) + Math.sin(p * Math.PI) * 0.55;
      targetZ = lerp(0.5, -10.5, ease);
      targetDir = 1; // 鳥首朝右前方大海飛出
      headingOut = true;
    } else if (phase === 'sea_voyage') {
      // 北冥滄海寬闊優雅的 3D 滑翔巡航：大鵬始終「鳥首在前、尾羽在後」自然朝海洋遠飛盤旋！
      if (m.swoopTimer > 0) {
        const sp = 1 - m.swoopTimer / 2.6;
        const dive = Math.sin(sp * Math.PI);
        targetX = lerp(0.0, (m.swoopTargetX - 0.5) * 10.0, 0.82);
        targetY = lerp(1.9, -0.85, dive);
        targetZ = lerp(-10.5, -6.2, dive);
        targetDir = targetX >= this.pose.x - 0.15 ? 1 : -1;
        if (dive > 0.72 && this.skimCooldown <= 0) {
          this.oceanWorld.addRipple(this.pose.x, this.pose.z, 1.55);
          this.skimCooldown = 0.28;
        }
      } else {
        // 寬緩優美的 3D 大洋環流（每半圈平滑航行約 9 秒，絕不頻繁急轉！）
        const orbit = m.t * (0.34 + soundLevel * 0.10);
        targetX = Math.sin(orbit) * 6.2;
        const outWave = Math.cos(orbit * 0.5); // 緩慢進出遠海與近海
        targetZ = lerp(-16.5, -6.4, outWave * 0.5 + 0.5);
        targetY = lerp(2.35, 0.15, outWave * 0.5 + 0.5) + Math.sin(orbit * 1.4) * 0.35;

        // 依軌道導數精準決定航向（cos(orbit) >= 0 向右飛，鳥首朝右；< 0 向左飛，鳥首朝左）
        targetDir = Math.cos(orbit) >= 0 ? 1 : -1;
        headingOut = Math.sin(orbit * 0.5) > 0;

        if (targetY < 0.65 && this.skimCooldown <= 0) {
          this.oceanWorld.addRipple(this.pose.x, this.pose.z, 1.15);
          this.skimCooldown = 0.65;
        }
      }
    } else if (phase === 'return_shore') {
      // 歸岸入畫：鳥首朝向左岸原始水鄉岬角優雅飛返
      const p = clamp(m.t / 2.6, 0, 1);
      targetX = lerp(this.pose.x, -5.5, p * 0.10);
      targetY = lerp(this.pose.y, 2.0, p * 0.10);
      targetZ = lerp(this.pose.z, -14.0, p * 0.10);
      targetDir = -1;
    }

    const follow = 1 - Math.exp(-dt * (inOceanFlight ? 3.2 : 9.5));
    this.pose.prevX = this.pose.x;
    this.pose.prevY = this.pose.y;
    this.pose.prevZ = this.pose.z;
    this.pose.x += (targetX - this.pose.x) * follow;
    this.pose.y += (targetY - this.pose.y) * follow;
    this.pose.z += (targetZ - this.pose.z) * follow;

    // 乾淨自然的 3D 英雄式 3/4 朝向角（±16° 微側展現 3D 體積，絕不歪斜或停留於 90° 變形側角！）
    // 註：原畫頭朝左 (-X)，故 yaw = 0 朝左、yaw = Math.PI 朝右
    const heroYawOff = phase === 'kun' ? 0.24 : headingOut ? 0.30 : 0.22;
    const desiredYaw = targetDir > 0 ? Math.PI - heroYawOff : heroYawOff;

    let dYaw = desiredYaw - this.pose.yaw;
    while (dYaw > Math.PI) dYaw -= Math.PI * 2;
    while (dYaw < -Math.PI) dYaw += Math.PI * 2;

    // 轉向通過 90° 瞬間俐落壓坡翻身（約 0.25s 滑過），確保 98% 時間都呈現完整優美的展翅神態！
    const inMidTurn = Math.abs(Math.cos(this.pose.yaw)) < 0.55;
    const yawRate = phase === 'kun' ? 3.4 : inMidTurn ? 11.5 : 4.2;
    this.pose.yaw += dYaw * (1 - Math.exp(-dt * yawRate));

    const vy = (this.pose.y - this.pose.prevY) / Math.max(0.008, dt);
    const vx = (this.pose.x - this.pose.prevX) / Math.max(0.008, dt);

    // 俯仰與側傾嚴格對齊實際飛行軌跡：
    // 本地座標頭朝 -X，故本地 rotation.z < 0 為「抬頭爬升」、> 0 為「低頭俯衝」（無論朝左朝右皆一致！）
    const targetBank =
      phase === 'kun'
        ? Math.sin(this.time * 1.4) * 0.12
        : clamp(Math.sin(this.time * 1.1) * 0.06 + (headingOut ? 0.08 : 0.02), -0.18, 0.20);
    const targetPitch =
      phase === 'breach'
        ? clamp(m.pitch * 0.78, -0.68, 0.35)
        : phase === 'kun'
          ? clamp(m.pitch * 0.45, -0.18, 0.18)
          : clamp(-vy * 0.075 + (m.swoopTimer > 0 ? 0.18 : 0.04), -0.20, 0.24);

    this.pose.roll += (targetBank - this.pose.roll) * (1 - Math.exp(-dt * 4.5));
    this.pose.pitch += (targetPitch - this.pose.pitch) * (1 - Math.exp(-dt * 5.0));

    // === 2. 更新 3D 雕塑巨鯤 ===
    const showKun =
      (phase === 'kun' && oceanProgress < 0.35) ||
      phase === 'breach' ||
      (phase === 'morph' && m.t < 0.62);

    this.kunGroup.visible = showKun;
    if (showKun) {
      const isAirborne = phase !== 'kun';
      const morphFade = phase === 'morph' ? clamp(1 - m.t / 0.58, 0, 1) : 1;
      const kunAlpha = (isAirborne ? 1.0 : 0.68 * clamp(1 - oceanProgress * 3, 0, 1)) * morphFade;
      const kunScale = isAirborne ? 0.98 : 0.76;

      this.kunGroup.position.set(this.pose.x, this.pose.y, this.pose.z);
      this.kunGroup.scale.setScalar(kunScale);
      const breachRoll = phase === 'breach' ? Math.sin(clamp(m.t / 1.35, 0, 1) * Math.PI) * 0.34 : 0;
      this.kunGroup.rotation.order = 'YXZ';
      this.kunGroup.rotation.set(
        this.pose.roll * 0.55 + breachRoll,
        this.pose.yaw,
        this.pose.pitch
      );

      const flapFreq = isAirborne ? 5.2 : 2.6;
      for (const mat of this.kunMaterials) {
        mat.uniforms.uTime.value = this.time;
        mat.uniforms.uFlapPhase.value = this.time * flapFreq;
        mat.uniforms.uFlapAmp.value = isAirborne ? 1.25 : 0.85;
        mat.uniforms.uArch.value = isAirborne ? 1.0 : 0.12;
        mat.uniforms.uOpacity.value = kunAlpha;
        mat.uniforms.uSubmerged.value = isAirborne ? 0.0 : 0.82;
        mat.uniforms.uWetSpec.value = isAirborne ? 0.92 : 0.25;
        mat.uniforms.uMistColor.value.copy(mistColor);
        mat.uniforms.uOcean.value = oceanProgress;
      }
    }

    // === 3. 更新 3D 雕塑展翅大鵬 ===
    const showPeng =
      (phase === 'morph' && m.t > 0.82) ||
      phase === 'soar_out' ||
      phase === 'sea_voyage' ||
      phase === 'return_shore';

    this.pengGroup.visible = showPeng;
    let pengShadowStr = 0;
    if (showPeng) {
      const fadeIn = phase === 'morph' ? clamp((m.t - 0.85) / 0.98, 0, 1) : 1;
      const fadeOut = phase === 'return_shore' ? clamp(1 - Math.max(0, m.t - 1.7) / 0.9, 0, 1) : 1;
      const pengAlpha = fadeIn * fadeOut;
      const pengScale = inOceanFlight ? 1.56 * (0.9 + fadeIn * 0.1) : 0.92 + fadeIn * 0.12;

      this.pengGroup.position.set(this.pose.x, this.pose.y, this.pose.z);
      this.pengGroup.scale.setScalar(pengScale);
      this.pengWorldPos.set(this.pose.x, this.pose.y, this.pose.z);
      pengShadowStr = pengAlpha * clamp(1.15 - (this.pose.y - this.oceanWorld.waterY) / 9.5, 0.15, 1.0);

      // 關鍵姿態修正：
      // - rotation.y = yaw（0 朝左，PI 朝右，保持英雄式 3/4 展翼角）
      // - rotation.x = 輕微前傾 6°~11°（呈現鳥背與海天立體感，絕不倒扣或前翻！）
      // - rotation.z = pose.pitch（爬升昂首、俯衝朝海，鳥首永遠自然對齊前進方向！）
      this.pengGroup.rotation.order = 'YXZ';
      const gentleForward = inOceanFlight ? 0.12 + this.pose.roll * 0.35 : 0.08;
      const glidePitchZ = this.pose.pitch + clamp(-Math.abs(vx) * 0.012, -0.06, 0.06);
      this.pengGroup.rotation.set(gentleForward, this.pose.yaw, glidePitchZ);

      const flapSpeed = m.swoopTimer > 0 ? 4.0 : 2.85;
      const swoopNorm = clamp(m.swoopTimer / 2.2, 0, 1);

      for (const mat of this.pengMaterials) {
        mat.uniforms.uTime.value = this.time;
        mat.uniforms.uFlapPhase.value = this.time * flapSpeed;
        mat.uniforms.uFlapAmp.value = m.swoopTimer > 0 ? 1.18 : 1.0;
        mat.uniforms.uSwoop.value = swoopNorm;
        mat.uniforms.uOpacity.value = pengAlpha;
        mat.uniforms.uSubmerged.value = 0.0;
        mat.uniforms.uWetSpec.value = 0.16;
        mat.uniforms.uMistColor.value.copy(mistColor);
        mat.uniforms.uOcean.value = oceanProgress;
      }
    }

    // === 4. 更新真 3D 體積粒子幻化（鯤 → 鵬） ===
    if (this.morphPoints && this.morphMaterial) {
      const inMorph = phase === 'morph' || (phase === 'soar_out' && m.t < 0.95 && this.morphActive);
      this.morphPoints.visible = inMorph;
      if (inMorph) {
        const progress = phase === 'morph' ? clamp(m.t / 1.9, 0, 1) : 1.0;
        const postFade = phase === 'morph' ? 1.0 : clamp(1 - m.t / 0.85, 0, 1);
        this.morphPoints.position.set(this.pose.x, this.pose.y, this.pose.z);
        this.morphPoints.rotation.order = 'YXZ';
        this.morphPoints.rotation.set(0.18, this.pose.yaw, this.pose.roll * 0.5);
        this.morphMaterial.uniforms.uTime.value = this.time;
        this.morphMaterial.uniforms.uProgress.value = progress;
        this.morphMaterial.uniforms.uPostFade.value = postFade;
        this.morphMaterial.uniforms.uPixelRatio.value = this.dpr;
      }
    }

    // === 5. 更新真 3D 重構山海世界（天穹＋3D 動態滄海＋原始水鄉岬角與墨礁＋6 座水墨海山） ===
    if (this.oceanWorld) {
      this.oceanWorld.update({
        dt,
        oceanProgress,
        soundLevel,
        mistColor,
        inkColor,
        pengWorldPos: this.pengWorldPos,
        pengShadow: pengShadowStr,
      });
    }

    this.renderer.render(this.scene, this.camera);
  }
}
