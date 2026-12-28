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
    this.kunMaterials = [];
    this.kunSurfaceSamples = [];

    // 真 3D 多關節骨架大鵬（不依賴單張 2D 貼片翻轉，可 360° 飛向遠海、真實兩段振翅與自然壓坡盤旋！）
    this.pengRig = new PengRig3D();
    this.pengRig.group.visible = false;
    this.scene.add(this.pengRig.group);
    this.assetsLoaded.peng = true;
    this.pengSurfaceSamples = this._createPengRigMorphTargets(280);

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
    this.pengVel = new THREE.Vector3(1.5, 0.2, -2.5);

    this.resize();
    this._loadAndSculpt('./assets/sprites/kun.png', 'kun');
    this.ready = true;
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
   * 同步更新並繪製一體成形 3D 水墨海灣全景、3D 雕塑巨鯤、3D 粒子幻化與真 3D 多關節骨架大鵬。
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
      this.renderer.clear();
      return;
    }

    const mistColor = new THREE.Color(mistRgb[0] / 255, mistRgb[1] / 255, mistRgb[2] / 255);
    const inkColor = new THREE.Color(inkRgb[0] / 255, inkRgb[1] / 255, inkRgb[2] / 255);
    const phase = m.phase;

    if (phase === 'morph' && this.lastPhase !== 'morph') {
      this.morphActive = true;
      // 幻化起點對齊巨鯤躍空頂點，讓大鵬朝向右前方大海自然出發
      const wp0 = this._screenToWorld(m.x, m.y, 0.6);
      this.pengPos.set(wp0.x, wp0.y, wp0.z);
      this.pengVel.set(m.dir * 2.2, 0.3, -2.4);
      this.pengRig.smoothedForward.copy(this.pengVel).normalize();
      this.pengRig.prevForward.copy(this.pengRig.smoothedForward);
      this.pengRig.smoothedBank = 0;
    }
    if (phase === 'kun') {
      this.morphActive = false;
      this.oceanEntryYaw = null;
    }
    if (oceanProgress > 0.05 && this.oceanEntryYaw === null) {
      this.oceanEntryYaw = yaw;
    }
    this.lastPhase = phase;

    // === 0. 更新透視相機：水鄉階段固定對齊原畫；出海後流暢俯瞰一體成形水墨海灣（左右環顧限制於 ±24° 零黑邊！）===
    const oceanSmooth = oceanProgress * oceanProgress * (3 - 2 * oceanProgress);
    let userYawRad = 0;
    if (this.oceanEntryYaw !== null && oceanProgress > 0.05) {
      let dy = yaw - this.oceanEntryYaw;
      while (dy > 180) dy -= 360;
      while (dy < -180) dy += 360;
      userYawRad = THREE.MathUtils.degToRad(clamp(dy * 0.65, -23, 23));
    }
    this.oceanLookYaw += (userYawRad - this.oceanLookYaw) * (1 - Math.exp(-dt * 5.0));
    const userPitchRad = THREE.MathUtils.degToRad(clamp(pitch * 0.7, -8, 8));
    this.oceanLookPitch += (userPitchRad - this.oceanLookPitch) * (1 - Math.exp(-dt * 5.0));

    const camZ = lerp(8.2, 8.2 - clamp(push, -0.25, 0.65) * 3.2, oceanSmooth);
    const camY = lerp(0.0, 2.0 + Math.sin(this.time * 0.42) * 0.10, oceanSmooth);
    const camX = lerp(0.0, Math.sin(this.oceanLookYaw * 0.5) * 1.4, oceanSmooth);
    this.camera.position.set(camX, camY, camZ);

    const lookDist = 36.0;
    const lookX = lerp(0.0, -Math.sin(this.oceanLookYaw) * lookDist, oceanSmooth);
    const lookY = lerp(0.0, 1.35 + Math.sin(this.oceanLookPitch) * 6.5, oceanSmooth);
    const lookZ = lerp(0.0, camZ - Math.cos(this.oceanLookYaw) * lookDist, oceanSmooth);
    this.camera.lookAt(lookX, lookY, lookZ);

    // === 1. 更新 3D 雕塑巨鯤（僅於水鄉潛游、躍空、幻化初段顯示）===
    const showKun =
      this.kunGroup &&
      ((phase === 'kun' && oceanProgress < 0.35) || phase === 'breach' || (phase === 'morph' && m.t < 0.62));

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
        const morphFade = phase === 'morph' ? clamp(1 - m.t / 0.58, 0, 1) : 1;
        const kunAlpha = (isAirborne ? 1.0 : 0.68 * clamp(1 - oceanProgress * 3, 0, 1)) * morphFade;
        const kunScale = isAirborne ? 0.98 : 0.76;

        this.kunGroup.position.set(this.pose.x, this.pose.y, this.pose.z);
        this.kunGroup.scale.setScalar(kunScale);
        const breachRoll = phase === 'breach' ? Math.sin(clamp(m.t / 1.35, 0, 1) * Math.PI) * 0.34 : 0;
        this.kunGroup.rotation.order = 'YXZ';
        this.kunGroup.rotation.set(Math.sin(this.time * 1.4) * 0.08 + breachRoll, this.pose.yaw, this.pose.pitch);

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
    }

    // === 2. 更新真 3D 多關節骨架大鵬（真實 3D 空間軌跡＋速度切線朝向＋振翅／滑翔／俯衝切換！）===
    const showPeng =
      (phase === 'morph' && m.t > 0.72) ||
      phase === 'soar_out' ||
      phase === 'sea_voyage' ||
      phase === 'return_shore';

    this.pengRig.group.visible = showPeng;
    let pengShadowStr = 0;

    if (showPeng) {
      const fadeIn = phase === 'morph' ? clamp((m.t - 0.72) / 1.05, 0, 1) : 1;
      const fadeOut = phase === 'return_shore' ? clamp(1 - Math.max(0, m.t - 1.7) / 0.9, 0, 1) : 1;
      const pengAlpha = fadeIn * fadeOut;

      // 計算連續平滑 3D 飛行目標座標與真實導數速度向量（完全無突跳！）
      const targetPos = new THREE.Vector3();
      let glideTarget = 0;
      let swoopTarget = 0;

      if (phase === 'morph') {
        const wp = this._screenToWorld(m.x, m.y, 0.4);
        targetPos.set(wp.x, wp.y + 0.15, wp.z - m.t * 0.4);
        glideTarget = 0.0;
      } else if (phase === 'soar_out') {
        // 第四幕：真正背向水鄉、穿過海灣中央航道朝遠海振翅飛去！
        const p = clamp(m.t / 3.8, 0, 1);
        const ease = p * p * (3 - 2 * p);
        targetPos.set(
          lerp(-1.4, 2.6, ease) + Math.sin(p * Math.PI) * 1.1,
          lerp(1.1, 2.35, ease) + Math.sin(p * Math.PI) * 0.85,
          lerp(-0.4, -14.5, ease)
        );
        // 前段積極有力振翅加速出海，後段舒展巨翼順海風滑翔
        glideTarget = p > 0.65 ? 0.75 : 0.0;
      } else if (phase === 'sea_voyage') {
        // 第五幕：北冥滄海寬闊立體 8 字大洋盤旋（時而振翅爬升、時而展翼側傾滑翔、點擊海面俯衝擊水！）
        if (m.swoopTimer > 0) {
          const sp = 1 - m.swoopTimer / 2.6;
          const dive = Math.sin(sp * Math.PI);
          const aimX = (m.swoopTargetX - 0.5) * 9.5;
          targetPos.set(
            lerp(this.pengPos.x, aimX, 0.35) + Math.cos(sp * Math.PI) * 1.6,
            lerp(2.6, -1.15, dive),
            lerp(-13.0, -7.2, dive)
          );
          // 俯衝下壓時收翼如隼（sp < 0.52），掠水拉起時張翼擊水（sp >= 0.52）
          swoopTarget = sp < 0.52 ? dive : 0.0;
          glideTarget = 0.0;
          if (dive > 0.76 && this.skimCooldown <= 0) {
            this.oceanWorld.addRippleAtWorld(this.pengPos.x, this.pengPos.z, this.camera.position, 1.55);
            this.skimCooldown = 0.32;
          }
        } else {
          // 優雅寬闊的 3D 海灣大迴環（每圈約 18 秒，呈現巨鵬從容不迫的王者氣度）
          const om = 0.34 + soundLevel * 0.08;
          const a = m.t * om + 0.35;
          // 寬闊橢圓海灣巡航：重心偏中央開闊海灣 (cx=+0.9)，高度居海灣天水之間 (y∈[1.4, 3.7])，氣勢宏偉不擋左側村舍
          const rx = 6.6;
          const rz = 7.6;
          const cx = 0.9;
          const cz = -14.5;
          targetPos.set(
            cx + Math.sin(a) * rx,
            2.45 + Math.cos(a * 1.0 - 0.5) * 1.10 + Math.sin(a * 2.0) * 0.25,
            cz + Math.cos(a) * rz
          );

          // 真實老鷹節律：爬升階段有力拍翼 (vy > 0.15 -> glide=0)，高空平飛與下坡順風優雅展翼滑翔 (glide=1)！
          const climbing = this.pengVel.y > 0.15;
          const glideCycle = Math.sin(m.t * 0.65) > -0.15;
          glideTarget = !climbing && glideCycle ? 0.92 : 0.0;

          // 低飛掠過前景海面時自然激起實時水擊波環
          if (this.pengPos.y < 1.65 && this.pengPos.z > -16.5 && this.skimCooldown <= 0) {
            this.oceanWorld.addRippleAtWorld(this.pengPos.x, this.pengPos.z, this.camera.position, 1.15);
            this.skimCooldown = 0.75;
          }
        }
      } else if (phase === 'return_shore') {
        // 歸岸入畫：大鵬優雅壓坡折返左側水鄉港灣
        targetPos.set(-5.8, 2.2, -13.5);
        glideTarget = 0.4;
      }

      const prevP = this.pengPos.clone();
      const follow = 1 - Math.exp(-dt * (phase === 'morph' ? 6.0 : 2.6));
      this.pengPos.lerp(targetPos, follow);

      const instVel = this.pengPos.clone().sub(prevP).divideScalar(Math.max(0.008, dt));
      if (instVel.lengthSq() > 0.002) {
        this.pengVel.lerp(instVel, 1 - Math.exp(-dt * 4.5));
      }

      // 依階段微調大鵬實體比例（翼展約 5.4 單位，在 3D 海灣中宏偉大氣且透視自然）
      const rigScale = phase === 'morph' ? lerp(0.55, 0.92, fadeIn) : 1.05;
      this.pengRig.group.scale.setScalar(rigScale);
      this.pengWorldPos.copy(this.pengPos);
      pengShadowStr = pengAlpha * clamp(1.15 - (this.pengPos.y - this.oceanWorld.waterY) / 9.5, 0.12, 1.0);

      this.pengRig.update({
        dt,
        time: this.time,
        position: this.pengPos,
        velocity: this.pengVel,
        glideTarget,
        swoopTarget,
        opacity: pengAlpha,
        mistColor,
        oceanProgress,
      });
    }

    // === 3. 更新真 3D 體積粒子幻化（鯤 → 鵬） ===
    if (this.morphPoints && this.morphMaterial) {
      const inMorph = phase === 'morph' || (phase === 'soar_out' && m.t < 0.85 && this.morphActive);
      this.morphPoints.visible = inMorph;
      if (inMorph) {
        const progress = phase === 'morph' ? clamp(m.t / 1.9, 0, 1) : 1.0;
        const postFade = phase === 'morph' ? 1.0 : clamp(1 - m.t / 0.80, 0, 1);
        this.morphPoints.position.copy(this.pengPos);
        this.morphPoints.quaternion.copy(this.pengRig.group.quaternion);
        this.morphMaterial.uniforms.uTime.value = this.time;
        this.morphMaterial.uniforms.uProgress.value = progress;
        this.morphMaterial.uniforms.uPostFade.value = postFade;
        this.morphMaterial.uniforms.uPixelRatio.value = this.dpr;
      }
    }

    // === 4. 更新一體成形 3D 水墨海灣全景與實時海面波光／翼影／波環 ===
    if (this.oceanWorld) {
      this.oceanWorld.update({
        dt,
        oceanProgress,
        soundLevel,
        mistColor,
        inkColor,
        pengWorldPos: this.pengWorldPos,
        pengShadow: pengShadowStr,
        cameraPos: this.camera.position,
      });
    }

    this.renderer.render(this.scene, this.camera);
  }
}
