// 真 3D 多關節骨架水墨大鵬（PengRig3D）：
// - 採高細分 Catmull-Rom 雕塑流線鳥身（無多邊形環痕）、手繪水墨白鱗鷹胸、鷹首眼喙與桃紅冠羽飄帶
// - 左右雙翼「肩關節內翼（柔邊氣動翼骨＋覆羽層＋12 枚密疊次級飛羽）→ 腕關節外翼（10 枚層疊漸叉初級飛羽＋淡桃紅羽尖）」
// - 7 條分層水墨桃紅鳳尾羽與真實大型猛禽飛行生物力學（有力下拍舒展 → 腕部折收上提 → 拱翼高空滑翔 → 俯衝收翼）
// - 依真實 3D 速度切線四元數與轉彎向心力壓坡側傾，360° 各角度皆宛如宋畫大鵬展翅凌空
import * as THREE from 'three';

const clamp = (x, a, b) => Math.min(Math.max(x, a), b);
const lerp = (a, b, t) => a + (b - a) * t;

// =========================================================================
// 1. 程式手繪水墨羽毛、覆羽與白鱗鷹胸貼圖生成器（呼應原畫松煙墨韻＋淡雅桃紅羽尖）
// =========================================================================

function createFeatherTexture(kind = 'primary') {
  const isTail = kind === 'tail';
  const isSecondary = kind === 'secondary';
  const w = isTail ? 160 : 224;
  const h = 512;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  g.clearRect(0, 0, w, h);

  // 羽毛外廓剪裁（v=0 頂端為羽根，v=1 底端為羽尖）
  g.save();
  g.beginPath();
  g.moveTo(w * 0.50, h * 0.005);
  if (isTail) {
    // 飄逸修長鳳尾羽（根部飽滿、中段流暢、尖端微揚柔細）
    g.bezierCurveTo(w * 0.96, h * 0.14, w * 0.90, h * 0.58, w * 0.53, h * 0.99);
    g.bezierCurveTo(w * 0.16, h * 0.62, w * 0.08, h * 0.16, w * 0.50, h * 0.005);
  } else if (isSecondary) {
    // 寬闊飽滿次級飛羽（自然密實互疊，絕無細碎梳齒縫隙）
    g.bezierCurveTo(w * 0.98, h * 0.08, w * 0.99, h * 0.72, w * 0.62, h * 0.985);
    g.quadraticCurveTo(w * 0.45, h * 1.0, w * 0.30, h * 0.96);
    g.bezierCurveTo(w * 0.04, h * 0.74, w * 0.04, h * 0.10, w * 0.50, h * 0.005);
  } else {
    // 猛禽長大初級飛羽（前緣俐落、後緣飽滿、尖端如毛筆鋒芒）
    g.bezierCurveTo(w * 0.92, h * 0.10, w * 0.96, h * 0.58, w * 0.56, h * 0.99);
    g.bezierCurveTo(w * 0.14, h * 0.70, w * 0.06, h * 0.14, w * 0.50, h * 0.005);
  }
  g.closePath();
  g.clip();

  // 主體水墨暈染漸層：松煙濃墨 → 焦茶灰韻 → 淡雅桃紅羽尖（原畫靈魂色調！）
  const grad = g.createLinearGradient(0, 0, 0, h);
  if (isTail) {
    grad.addColorStop(0.0, 'rgba(26, 30, 34, 0.98)');
    grad.addColorStop(0.28, 'rgba(54, 58, 63, 0.95)');
    grad.addColorStop(0.56, 'rgba(116, 118, 122, 0.90)');
    grad.addColorStop(0.74, 'rgba(218, 158, 172, 0.94)');
    grad.addColorStop(0.90, 'rgba(238, 174, 188, 0.92)');
    grad.addColorStop(1.0, 'rgba(244, 192, 202, 0.25)');
  } else if (isSecondary) {
    grad.addColorStop(0.0, 'rgba(20, 24, 28, 0.99)');
    grad.addColorStop(0.42, 'rgba(38, 43, 48, 0.98)');
    grad.addColorStop(0.72, 'rgba(78, 84, 90, 0.96)');
    grad.addColorStop(0.88, 'rgba(148, 144, 146, 0.94)');
    grad.addColorStop(0.96, 'rgba(222, 178, 186, 0.88)');
    grad.addColorStop(1.0, 'rgba(234, 196, 202, 0.30)');
  } else {
    grad.addColorStop(0.0, 'rgba(18, 22, 26, 0.99)');
    grad.addColorStop(0.36, 'rgba(34, 38, 43, 0.98)');
    grad.addColorStop(0.60, 'rgba(84, 88, 93, 0.96)');
    grad.addColorStop(0.75, 'rgba(196, 152, 162, 0.95)');
    grad.addColorStop(0.90, 'rgba(236, 168, 182, 0.96)');
    grad.addColorStop(1.0, 'rgba(244, 188, 200, 0.35)');
  }
  g.fillStyle = grad;
  g.fillRect(0, 0, w, h);

  // 水墨毛筆羽枝斜向飛白肌理
  for (let i = 0; i < 68; i++) {
    const y = (i / 68) * h * 0.94 + h * 0.03;
    const isLight = i % 3 === 0;
    const alpha = isLight ? 0.16 : 0.22;
    g.strokeStyle = isLight ? `rgba(244,240,234,${alpha})` : `rgba(18,22,25,${alpha})`;
    g.lineWidth = isLight ? 2.0 : 2.5;
    g.beginPath();
    g.moveTo(w * 0.48, y);
    g.lineTo(w * 0.98, y + 28);
    g.moveTo(w * 0.48, y);
    g.lineTo(w * 0.02, y + 24);
    g.stroke();
  }

  // 柔和微暗羽緣輪廓（讓層疊羽毛之間分明如水墨鉤勒）
  g.strokeStyle = 'rgba(22, 26, 30, 0.26)';
  g.lineWidth = 4.0;
  g.stroke();

  // 中央淡宣白羽軸
  const shaft = g.createLinearGradient(0, 0, 0, h);
  shaft.addColorStop(0, 'rgba(224, 220, 212, 0.52)');
  shaft.addColorStop(0.72, 'rgba(202, 198, 194, 0.32)');
  shaft.addColorStop(1, 'rgba(244, 198, 206, 0.18)');
  g.strokeStyle = shaft;
  g.lineWidth = isTail ? 2.6 : 3.4;
  g.beginPath();
  g.moveTo(w * 0.48, h * 0.02);
  g.quadraticCurveTo(w * 0.52, h * 0.5, w * 0.54, h * 0.96);
  g.stroke();

  g.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

function createWingCovertTexture() {
  const w = 512;
  const h = 256;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  g.clearRect(0, 0, w, h);

  // 翼前緣松煙濃墨 → 後緣自然過渡入覆羽鱗紋（柔和淡出避免生硬直邊）
  const grad = g.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0.0, 'rgba(22, 26, 30, 1.0)');
  grad.addColorStop(0.38, 'rgba(36, 41, 46, 0.99)');
  grad.addColorStop(0.74, 'rgba(66, 72, 78, 0.96)');
  grad.addColorStop(0.92, 'rgba(104, 108, 112, 0.82)');
  grad.addColorStop(1.0, 'rgba(130, 134, 138, 0.0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, w, h);

  // 層疊宋畫鱗狀覆羽筆觸
  for (let row = 0; row < 6; row++) {
    const ry = 26 + row * 36;
    const cols = 11 + row * 2;
    for (let col = 0; col < cols; col++) {
      const rx = (col + (row % 2) * 0.5) * (w / cols);
      const rad = 24 + row * 3;
      const fg = g.createRadialGradient(rx, ry - 4, 2, rx, ry, rad);
      fg.addColorStop(0, row < 2 ? 'rgba(24,28,32,0.58)' : 'rgba(225,222,216,0.22)');
      fg.addColorStop(0.74, 'rgba(30,34,38,0.38)');
      fg.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = fg;
      g.beginPath();
      g.arc(rx, ry, rad, 0, Math.PI * 2);
      g.fill();
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createBodyPlumageTexture() {
  const w = 512;
  const h = 512;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');

  // U 繞軀幹一圈：u=0.25 背部 (+Y) 深松煙墨，u=0.75 胸腹 (-Y) 溫潤宣紙白，u=0/0.5 兩側柔墨漸層
  // V 沿身體前後：v=0 尾根 (bottom in Three UV -> y=h), v=1 鷹喙 (top in Three UV -> y=0)
  for (let x = 0; x < w; x++) {
    const ang = (x / w) * Math.PI * 2;
    const dorsal = Math.sin(ang) * 0.5 + 0.5; // 1 = 背脊, 0 = 胸腹
    const t = Math.pow(clamp((dorsal - 0.14) / 0.78, 0, 1), 1.25);
    const r = Math.round(lerp(245, 24, t));
    const gr = Math.round(lerp(241, 28, t));
    const b = Math.round(lerp(233, 32, t));
    g.fillStyle = `rgb(${r},${gr},${b})`;
    g.fillRect(x, 0, 1, h);
  }

  // 頭部與鷹喙（canvas 頂部 y ∈ [0, h*0.16]）加上深墨頭冠與銳利烏黑鷹喙
  const headGrad = g.createLinearGradient(0, 0, 0, h * 0.24);
  headGrad.addColorStop(0.0, 'rgba(20, 22, 25, 1.0)');    // 烏墨鉤喙
  headGrad.addColorStop(0.36, 'rgba(32, 36, 40, 0.88)');  // 喙基與額頭
  headGrad.addColorStop(0.75, 'rgba(42, 46, 52, 0.25)');  // 柔墨過渡入白頸
  headGrad.addColorStop(1.0, 'rgba(42, 46, 52, 0.0)');
  g.fillStyle = headGrad;
  g.fillRect(0, 0, w, h * 0.24);

  // 兩側白頰與銳利神采鷹眼（位於 u ≈ 0.05 與 u ≈ 0.45，y ≈ h * 0.13）
  const eyeY = h * 0.135;
  for (const eyeU of [0.06, 0.44]) {
    const ex = eyeU * w;
    // 淡白眼周
    g.fillStyle = 'rgba(244, 240, 232, 0.85)';
    g.beginPath();
    g.ellipse(ex, eyeY, 13, 8, 0, 0, Math.PI * 2);
    g.fill();
    // 濃墨瞳眸
    g.fillStyle = 'rgba(14, 16, 18, 0.98)';
    g.beginPath();
    g.arc(ex, eyeY, 5.2, 0, Math.PI * 2);
    g.fill();
    // 一點眼神高光
    g.fillStyle = 'rgba(255, 252, 245, 0.95)';
    g.beginPath();
    g.arc(ex - 1.5, eyeY - 1.5, 1.8, 0, Math.PI * 2);
    g.fill();
  }

  // 在溫潤宣白胸腹區域（u ∈ [0.54..0.96], y ∈ [h*0.20..h*0.92]）精繪原畫招牌的水墨鱗狀胸羽！
  for (let row = 0; row < 20; row++) {
    const y = h * 0.20 + row * 18;
    for (let col = 0; col < 15; col++) {
      const x = w * 0.52 + col * 16 + (row % 2) * 8;
      // 每片胸羽帶淡灰暈染陰影＋細膩墨弧
      g.fillStyle = 'rgba(135, 140, 142, 0.13)';
      g.beginPath();
      g.arc(x % w, y, 8.5, 0.1 * Math.PI, 0.9 * Math.PI);
      g.fill();
      g.strokeStyle = 'rgba(58, 64, 70, 0.34)';
      g.lineWidth = 2.0;
      g.beginPath();
      g.arc(x % w, y, 8.2, 0.14 * Math.PI, 0.86 * Math.PI);
      g.stroke();
    }
  }

  // 背部飛白筆觸質感（u ∈ [0.08..0.42]）
  for (let i = 0; i < 42; i++) {
    const sx = w * (0.08 + Math.random() * 0.34);
    const sy = h * (0.20 + Math.random() * 0.72);
    g.strokeStyle = i % 2 === 0 ? 'rgba(235, 232, 224, 0.10)' : 'rgba(12, 15, 18, 0.28)';
    g.lineWidth = 2.2;
    g.beginPath();
    g.moveTo(sx, sy);
    g.lineTo(sx + (Math.random() - 0.5) * 8, sy + 28 + Math.random() * 22);
    g.stroke();
  }

  // 尾根區域（canvas 底部 y ∈ [h*0.76..h]）柔和收斂入深墨尾覆羽，確保後方跟拍視角流線俐落不顯圓球
  const rumpGrad = g.createLinearGradient(0, h * 0.72, 0, h);
  rumpGrad.addColorStop(0.0, 'rgba(34, 38, 44, 0.0)');
  rumpGrad.addColorStop(0.45, 'rgba(34, 38, 44, 0.68)');
  rumpGrad.addColorStop(1.0, 'rgba(22, 26, 30, 0.98)');
  g.fillStyle = rumpGrad;
  g.fillRect(0, h * 0.72, w, h * 0.28);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

// =========================================================================
// 2. 水墨 3D 羽毛與立體軀幹專用著色器（柔和江南天光＋海面青灰反光＋宣紙輪廓光＋流風微顫）
// =========================================================================

const INK_BIRD_VERT = /* glsl */ `
  uniform float uTime;
  uniform float uFlutter; // 0 = 剛性軀幹/翼骨, >0 = 羽梢與飄尾隨風微顫幅度
  uniform vec3 uRigOrigin;
  varying vec2 vUv;
  varying vec3 vNormalW;
  varying vec3 vViewDirW;
  varying float vDist;
  varying float vRigDist;

  void main() {
    vUv = uv;
    vec3 p = position;

    if (uFlutter > 0.001) {
      float tip = clamp(1.0 - uv.y, 0.0, 1.0);
      float wave = sin(uTime * 4.0 - tip * 4.2 + p.x * 2.0) * uFlutter * tip * tip;
      p.y += wave;
      p.x += cos(uTime * 2.9 - tip * 3.5) * uFlutter * 0.42 * tip * tip;
    }

    vec4 wp = modelMatrix * vec4(p, 1.0);
    vec4 mv = viewMatrix * wp;
    vNormalW = normalize(mat3(modelMatrix) * normal);
    vViewDirW = normalize(cameraPosition - wp.xyz);
    vDist = length(cameraPosition - wp.xyz);
    // 距大鵬胸心的歸一化距離 (0 = 胸腹鷹首, 1 = 翼尖與鳳尾梢)，供「由心至翼凝實成羽」著色器使用
    vRigDist = clamp(length(wp.xyz - uRigOrigin) / 3.6, 0.0, 1.0);
    gl_Position = projectionMatrix * mv;
  }
`;

const INK_BIRD_FRAG = /* glsl */ `
  uniform sampler2D uMap;
  uniform float uHasMap;
  uniform vec3 uBaseColor;
  uniform float uOpacity;
  uniform float uMaterialize; // 0 = 尚未凝實, 0..1 = 整體柔和墨韻由胸廓向雙翼與鳳尾有機凝結成實羽（絕不硬切空心圓柱！）
  uniform vec2 uMatRange;     // (start, end) 該部位於 uMaterialize 區間內的平滑顯影窗口
  uniform float uFeatherGrad; // 0 = 實體軀幹整體柔現（杜絕管狀切片）, 1 = 扁平飛羽／尾羽沿羽根至羽梢柔順顯影
  uniform vec3 uMistColor;
  uniform float uOcean;

  varying vec2 vUv;
  varying vec3 vNormalW;
  varying vec3 vViewDirW;
  varying float vDist;
  varying float vRigDist;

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
    vec4 tex = uHasMap > 0.5 ? texture2D(uMap, vUv) : vec4(uBaseColor, 1.0);
    if (tex.a < 0.06) discard;

    // 柔和整體水墨顯影（嚴禁對 3D 軀幹／頸部管狀網格做 discard 硬切，徹底杜絕「空心圓柱切成數段」現象！）
    float matMask = 1.0;
    float matGlow = 0.0;
    if (uMaterialize < 0.995) {
      float layerP = clamp(
        (uMaterialize - uMatRange.x) / max(0.05, uMatRange.y - uMatRange.x),
        0.0,
        1.0
      );
      float smoothLayer = layerP * layerP * (3.0 - 2.0 * layerP);
      if (uFeatherGrad > 0.5) {
        // 扁平初級飛羽與鳳尾：由羽根向羽梢柔和漸現（純透明度漸層，不切破洞）
        float n = vnoise(vUv * 12.0) * 0.16;
        float tipP = clamp((layerP * 1.28) - (vRigDist * 0.36 + n), 0.0, 1.0);
        matMask = smoothstep(0.0, 0.55, tipP);
      } else {
        // 軀幹、彎頸、鷹首與內翼覆羽：以完整飽滿雕塑輪廓整體水墨漸凝，絕不切開露出中空內壁！
        matMask = smoothLayer;
      }
      if (matMask < 0.008) discard;
      matGlow = sin(smoothLayer * 3.14159) * (1.0 - smoothstep(0.88, 1.0, uMaterialize));
    }

    vec3 N = normalize(gl_FrontFacing ? vNormalW : -vNormalW);
    vec3 V = normalize(vViewDirW);

    // 柔和江南天光（偏左上前方，讓白鱗胸廓與雙翼弧度溫潤立體）
    vec3 L = normalize(vec3(-0.35, 0.78, 0.52));
    float diff = smoothstep(-0.60, 0.95, dot(N, L));
    float shade = mix(0.66, 1.12, diff);

    // 翼底與白胸承接海面清亮天水反光
    float under = clamp(-N.y * 0.75 + 0.22, 0.0, 1.0);
    vec3 bounce = mix(vec3(0.78, 0.83, 0.85), vec3(0.68, 0.76, 0.80), uOcean);

    // 柔和宣紙輪廓光（Fresnel Rim）拉出立體羽層分界
    float fres = pow(max(0.0001, 1.0 - clamp(abs(dot(N, V)), 0.0, 1.0)), 2.6) * smoothstep(0.25, 0.85, tex.a);

    vec3 col = tex.rgb * shade;
    col = mix(col, col * 0.72 + bounce * 0.34, under * 0.28);
    col += mix(uMistColor, vec3(0.98, 0.93, 0.92), 0.32) * fres * 0.22;

    // 凝實過渡時泛出極細雅的宣白桃金光韻（與匯入的粒子自然融合！）
    if (matGlow > 0.01) {
      vec3 sparkCol = mix(vec3(0.95, 0.78, 0.82), vec3(0.98, 0.94, 0.85), 0.48);
      col = mix(col, sparkCol, matGlow * (0.24 + fres * 0.34));
    }

    // 飛向極遠外海時自然融入淡雅海天遠色
    float aerial = smoothstep(22.0, 62.0, vDist) * 0.38;
    col = mix(col, mix(uMistColor, vec3(0.87, 0.89, 0.90), 0.5), aerial);

    gl_FragColor = vec4(col, tex.a * uOpacity * matMask);
  }
`;

// =========================================================================
// 3. 建構彎曲羽毛葉片、Catmull-Rom 絲滑鳥身與流線翼型幾何
// =========================================================================

function createCurvedFeatherGeometry(width, length, archY = 0.08, twist = 0.0, sCurveY = 0.0) {
  const segW = 2;
  const segL = 8;
  const geo = new THREE.PlaneGeometry(width, length, segW, segL);
  // 羽根於原點 (0,0,0)，羽梢朝 +Z 延伸 (0..length)
  geo.rotateX(Math.PI / 2);
  geo.translate(0, 0, length * 0.5);

  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const t = clamp(z / Math.max(1e-4, length), 0, 1); // 0 = 根, 1 = 梢
    // 沿羽長自然拱曲＋可選鳳尾 S 形柔波
    const camber =
      Math.sin(t * Math.PI) * archY -
      Math.pow(t, 2.3) * archY * 0.38 +
      Math.sin(t * Math.PI * 1.65) * sCurveY * t;
    const xn = x / Math.max(1e-4, width * 0.5);
    const crossArch = -(xn * xn) * width * 0.07;
    const tw = twist * t;
    const rx = x * Math.cos(tw) - (camber + crossArch) * Math.sin(tw);
    const ry = x * Math.sin(tw) + (camber + crossArch) * Math.cos(tw);
    pos.setX(i, rx);
    pos.setY(i, ry);
    // UV: v=1 為羽根 (canvas top), v=0 為羽梢 (canvas bottom)
    uv.setY(i, 1.0 - t);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * 以 Catmull-Rom 樣條曲線高細分建構絲滑 3D 猛禽軀幹＋昂首彎頸＋鷹頭鉤喙（完全消除多邊形環痕！）
 */
function createAvianBodyGeometry() {
  const ctrl = [
    { z: 1.06, y: -0.01, rx: 0.03, ry: 0.025 },  // 尾羽根部
    { z: 0.78, y: -0.02, rx: 0.11, ry: 0.085 },  // 俐落流線尾柄
    { z: 0.48, y: -0.04, rx: 0.20, ry: 0.16 },   // 緊實後腹
    { z: 0.12, y: -0.04, rx: 0.29, ry: 0.25 },   // 飽滿胸廓主體
    { z: -0.24, y: 0.01, rx: 0.31, ry: 0.28 },   // 寬闊雙肩
    { z: -0.54, y: 0.09, rx: 0.22, ry: 0.21 },   // 胸頸交界
    { z: -0.82, y: 0.22, rx: 0.145, ry: 0.145 }, // 優雅昂揚彎頸
    { z: -1.04, y: 0.31, rx: 0.135, ry: 0.135 }, // 鷹首後腦
    { z: -1.22, y: 0.31, rx: 0.105, ry: 0.102 }, // 眉額前臉
    { z: -1.36, y: 0.26, rx: 0.048, ry: 0.058 }, // 鉤喙根部
    { z: -1.49, y: 0.18, rx: 0.008, ry: 0.014 }, // 銳利下彎鷹喙尖
  ];

  const catmull = (p0, p1, p2, p3, t) => {
    const t2 = t * t;
    const t3 = t2 * t;
    return (
      0.5 *
      (2 * p1 +
        (-p0 + p2) * t +
        (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
        (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
    );
  };

  // 重採樣為 34 道絲滑流線截面
  const rings = 34;
  const sections = [];
  for (let i = 0; i < rings; i++) {
    const f = (i / (rings - 1)) * (ctrl.length - 1);
    const idx = Math.min(ctrl.length - 2, Math.floor(f));
    const lt = f - idx;
    const c0 = ctrl[Math.max(0, idx - 1)];
    const c1 = ctrl[idx];
    const c2 = ctrl[Math.min(ctrl.length - 1, idx + 1)];
    const c3 = ctrl[Math.min(ctrl.length - 1, idx + 2)];
    sections.push({
      z: catmull(c0.z, c1.z, c2.z, c3.z, lt),
      y: catmull(c0.y, c1.y, c2.y, c3.y, lt),
      rx: Math.max(0.006, catmull(c0.rx, c1.rx, c2.rx, c3.rx, lt)),
      ry: Math.max(0.008, catmull(c0.ry, c1.ry, c2.ry, c3.ry, lt)),
    });
  }

  const radial = 24;
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let r = 0; r < rings; r++) {
    const s = sections[r];
    const v = r / (rings - 1); // 0 = 尾根, 1 = 鷹喙尖
    for (let k = 0; k <= radial; k++) {
      const u = k / radial;
      const ang = u * Math.PI * 2;
      const cosA = Math.cos(ang);
      const sinA = Math.sin(ang);
      // 胸骨圓潤豐厚、背部柔順流線
      const keel = sinA < 0 ? 1.10 : 0.95;
      const px = cosA * s.rx;
      const py = s.y + sinA * s.ry * keel;
      positions.push(px, py, s.z);
      uvs.push(u, v);
    }
  }

  const stride = radial + 1;
  for (let r = 0; r < rings - 1; r++) {
    for (let k = 0; k < radial; k++) {
      const a = r * stride + k;
      const b = a + 1;
      const c = (r + 1) * stride + k;
      const d = c + 1;
      // 朝外法線纏繞順序
      indices.push(a, c, b);
      indices.push(b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * 建構氣動翼型 3D 翼臂（柔順拱弧前緣、後緣自然收薄融入層疊覆羽，絕無生硬直桿感）
 */
function createWingArmGeometry(span, chordRoot, chordTip, side) {
  const segX = 8;
  const segZ = 8;
  const geo = new THREE.BoxGeometry(span, 0.09, 1.0, segX, 1, segZ);
  geo.translate(side * span * 0.5, 0, 0.25);

  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const spanT = clamp(Math.abs(x) / Math.max(1e-4, span), 0, 1);
    const chord = lerp(chordRoot, chordTip, spanT);
    const chordT = clamp((z + 0.25) / 1.0, 0, 1); // 0 = 前緣, 1 = 後緣

    const thickProfile = Math.sin(Math.pow(chordT, 0.62) * Math.PI) * lerp(1.0, 0.42, spanT);
    const camberY = Math.sin(chordT * Math.PI) * 0.08 * lerp(1.0, 0.58, spanT);
    const sweepZ = Math.pow(spanT, 1.25) * 0.22;

    pos.setZ(i, -0.24 * chord + chordT * chord + sweepZ);
    pos.setY(i, camberY + (y >= 0 ? 1 : -1) * 0.072 * thickProfile);
    // uv.y = 1 對應前緣 (canvas top), uv.y = 0 對應後緣羽緣柔化處 (canvas bottom)
    uv.setXY(i, spanT, 1.0 - chordT);
  }
  geo.computeVertexNormals();
  return geo;
}

export class PengRig3D {
  constructor() {
    this.group = new THREE.Group();
    this.materials = [];

    // 預製四組宋畫水墨羽毛與胸羽貼圖
    this.primaryTex = createFeatherTexture('primary');
    this.secondaryTex = createFeatherTexture('secondary');
    this.tailTex = createFeatherTexture('tail');
    this.covertTex = createWingCovertTexture();
    this.bodyTex = createBodyPlumageTexture();

    const makeMat = (
      tex,
      baseHex,
      flutter = 0.0,
      doubleSided = false,
      depthWriteOverride = null,
      matStart = 0.0,
      matEnd = 0.55,
      featherGrad = 0.0
    ) => {
      const baseDepthWrite = depthWriteOverride !== null ? depthWriteOverride : !doubleSided;
      const m = new THREE.ShaderMaterial({
        uniforms: {
          uMap: { value: tex },
          uHasMap: { value: tex ? 1.0 : 0.0 },
          uBaseColor: { value: new THREE.Color(baseHex) },
          uOpacity: { value: 1.0 },
          uMaterialize: { value: 1.0 },
          uMatRange: { value: new THREE.Vector2(matStart, matEnd) },
          uFeatherGrad: { value: featherGrad },
          uRigOrigin: { value: new THREE.Vector3(0, 0, 0) },
          uMistColor: { value: new THREE.Color(0.925, 0.933, 0.929) },
          uOcean: { value: 0.0 },
          uTime: { value: 0.0 },
          uFlutter: { value: flutter },
        },
        vertexShader: INK_BIRD_VERT,
        fragmentShader: INK_BIRD_FRAG,
        transparent: true,
        depthWrite: baseDepthWrite,
        side: doubleSided ? THREE.DoubleSide : THREE.FrontSide,
      });
      m.userData.baseDepthWrite = baseDepthWrite;
      this.materials.push(m);
      return m;
    };

    // 依結構由核心向羽尖分層整體漸凝（軀幹與覆羽皆採完整輪廓淡入、絕不做管壁切片！）
    const bodyMat = makeMat(this.bodyTex, 0x262a2e, 0.0, false, true, 0.0, 0.52, 0.0);
    const beakMat = makeMat(null, 0x1a1d20, 0.0, false, true, 0.0, 0.48, 0.0);
    const covertMat = makeMat(this.covertTex, 0x22262a, 0.0, true, true, 0.10, 0.68, 0.0);
    const secondaryMat = makeMat(this.secondaryTex, 0xffffff, 0.032, true, true, 0.18, 0.78, 0.0);
    const primaryMat = makeMat(this.primaryTex, 0xffffff, 0.055, true, false, 0.24, 0.96, 1.0);
    const tailMat = makeMat(this.tailTex, 0xffffff, 0.14, true, false, 0.28, 0.98, 1.0);

    // 1. 軀幹＋昂揚彎頸＋鷹首眼喙＋收束鷹爪＋3 條飄逸水墨桃紅冠羽
    this.bodyRoot = new THREE.Group();
    this.group.add(this.bodyRoot);

    const torso = new THREE.Mesh(createAvianBodyGeometry(), bodyMat);
    torso.renderOrder = 2;
    this.bodyRoot.add(torso);

    // 收攏於腹下的雙鷹爪
    const talonGeo = new THREE.ConeGeometry(0.042, 0.24, 8);
    talonGeo.rotateX(Math.PI * 0.72);
    for (const side of [-1, 1]) {
      const talon = new THREE.Mesh(talonGeo, beakMat);
      talon.position.set(side * 0.11, -0.23, 0.36);
      this.bodyRoot.add(talon);
    }

    // 3 條由頭頂優雅後飄的水墨桃紅冠羽（原畫極具神韻的飄逸羽冠！）
    for (let c = 0; c < 3; c++) {
      const crestGeo = createCurvedFeatherGeometry(0.16 - c * 0.02, 1.05 + c * 0.22, 0.10, 0, 0.06);
      const crest = new THREE.Mesh(crestGeo, tailMat);
      crest.position.set((c - 1) * 0.042, 0.40 - c * 0.018, -1.06);
      crest.rotation.set(0.18 + c * 0.05, (c - 1) * 0.10, 0);
      crest.renderOrder = 4;
      this.bodyRoot.add(crest);
    }

    // 2. 左右對稱兩段關節 3D 巨翼（Shoulder 內翼飽滿覆羽＋密疊次級飛羽 → Wrist 外翼分叉桃紅初級飛羽）
    this.wings = { left: null, right: null };
    this._buildWing(-1, covertMat, secondaryMat, primaryMat);
    this._buildWing(1, covertMat, secondaryMat, primaryMat);

    // 3. 7 條分層水墨桃紅鳳尾羽（飽滿尾扇基底＋5 條飄逸 S 形長尾帶）
    this.tailGroup = new THREE.Group();
    this.tailGroup.position.set(0, -0.02, 0.90);
    this.bodyRoot.add(this.tailGroup);
    this.tailFeathers = [];

    const tailSpecs = [
      // 2 條最長中央主鳳尾
      { angY: -0.06, len: 2.65, w: 0.36, tiltX: -0.06, sCurve: 0.11, mat: tailMat },
      { angY: 0.06, len: 2.65, w: 0.36, tiltX: -0.06, sCurve: -0.11, mat: tailMat },
      // 2 條中側飄逸長尾
      { angY: -0.22, len: 2.25, w: 0.32, tiltX: -0.04, sCurve: 0.08, mat: tailMat },
      { angY: 0.22, len: 2.25, w: 0.32, tiltX: -0.04, sCurve: -0.08, mat: tailMat },
      // 3 條尾根短覆扇羽（讓尾根與軀幹銜接飽滿無空隙）
      { angY: 0.0, len: 1.48, w: 0.42, tiltX: -0.02, sCurve: 0.03, mat: secondaryMat },
      { angY: -0.36, len: 1.65, w: 0.28, tiltX: -0.02, sCurve: 0.05, mat: tailMat },
      { angY: 0.36, len: 1.65, w: 0.28, tiltX: -0.02, sCurve: -0.05, mat: tailMat },
    ];
    for (const ts of tailSpecs) {
      const tGeo = createCurvedFeatherGeometry(ts.w, ts.len, 0.12, 0, ts.sCurve);
      const mesh = new THREE.Mesh(tGeo, ts.mat);
      mesh.rotation.set(ts.tiltX, ts.angY, 0);
      mesh.renderOrder = 3;
      this.tailGroup.add(mesh);
      this.tailFeathers.push({ mesh, baseAngY: ts.angY });
    }

    // 飛行生物力學狀態
    this.flapPhase = 0;
    this.glideBlend = 0;
    this.swoopBlend = 0;
    this.smoothedForward = new THREE.Vector3(0, 0, -1);
    this.prevForward = new THREE.Vector3(0, 0, -1);
    this.smoothedBank = 0;
  }

  _buildWing(side, covertMat, secondaryMat, primaryMat) {
    const key = side < 0 ? 'left' : 'right';

    // 關節 1：肩關節（內翼臂＋厚實水墨覆羽＋12 枚寬闊密疊次級飛羽）
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.23, 0.09, -0.26);
    this.bodyRoot.add(shoulder);

    const innerSpan = 1.24;
    const innerArm = new THREE.Mesh(createWingArmGeometry(innerSpan, 0.86, 0.64, side), covertMat);
    innerArm.renderOrder = 2;
    shoulder.add(innerArm);

    // 12 枚寬闊密實互疊的次級飛羽（徹底消除梳齒空隙，呈現豐厚水墨羽翼！）
    for (let i = 0; i < 12; i++) {
      const t = i / 11;
      const fLen = lerp(1.06, 1.34, t);
      const fW = lerp(0.46, 0.38, t);
      const fGeo = createCurvedFeatherGeometry(fW, fLen, 0.075, side * 0.03);
      const feather = new THREE.Mesh(fGeo, secondaryMat);
      feather.position.set(side * (0.04 + t * (innerSpan - 0.06)), -0.012 + (i % 2) * 0.008, 0.14 + t * 0.12);
      feather.rotation.set(-0.04, side * (0.05 + t * 0.14), 0);
      feather.renderOrder = 3;
      shoulder.add(feather);
    }

    // 上層覆羽帶（柔化肩臂與飛羽的過渡層次，讓翼背飽滿優雅）
    for (let i = 0; i < 7; i++) {
      const t = i / 6;
      const cGeo = createCurvedFeatherGeometry(0.42, 0.66 + t * 0.14, 0.05, side * 0.02);
      const cov = new THREE.Mesh(cGeo, secondaryMat);
      cov.position.set(side * (0.08 + t * (innerSpan - 0.12)), 0.048, -0.02 + t * 0.08);
      cov.rotation.set(-0.08, side * (0.04 + t * 0.10), 0);
      cov.renderOrder = 3;
      shoulder.add(cov);
    }

    // 關節 2：腕關節（外翼掌＋10 枚內密外叉的桃紅尖初級大飛羽！）
    const wrist = new THREE.Group();
    wrist.position.set(side * innerSpan, 0.0, 0.10);
    shoulder.add(wrist);

    const outerSpan = 0.96;
    const outerHand = new THREE.Mesh(createWingArmGeometry(outerSpan, 0.56, 0.22, side), covertMat);
    outerHand.renderOrder = 2;
    wrist.add(outerHand);

    // 10 枚初級飛羽：內側 5 枚寬厚密疊無縫銜接內翼，外側 5 枚優雅開叉如鷹翅且帶清晰淡桃紅羽尖！
    const primaryMeshes = [];
    for (let i = 0; i < 10; i++) {
      const t = i / 9; // 0 = 最內側初級羽, 1 = 最外側翼尖大飛羽
      const fLen = lerp(1.30, 1.76, Math.sin(t * Math.PI * 0.64 + 0.30));
      const fW = t < 0.45 ? lerp(0.40, 0.33, t / 0.45) : lerp(0.32, 0.19, (t - 0.45) / 0.55);
      const fGeo = createCurvedFeatherGeometry(fW, fLen, 0.08 + t * 0.06, side * (0.05 + t * 0.12));
      const feather = new THREE.Mesh(fGeo, primaryMat);
      feather.position.set(side * (0.02 + t * (outerSpan - 0.04)), 0.01 + t * 0.025, 0.06 - t * 0.14);
      // 扇形張角：內側緊貼外掌、最外側 5 枚開叉指向翼尖並微上翹
      const fanYaw = side * lerp(0.20, 1.26, Math.pow(t, 1.12));
      const tipCurlZ = side * (t * t * 0.20);
      feather.rotation.set(-0.03 - t * 0.04, fanYaw, tipCurlZ);
      feather.renderOrder = 4;
      wrist.add(feather);
      primaryMeshes.push({ mesh: feather, t, baseTipZ: tipCurlZ });
    }

    // 翼尖掛點（供 3D 翼尖流雲氣軌精準追蹤雙翼振翅與壓坡軌跡）
    const tipAnchor = new THREE.Object3D();
    tipAnchor.position.set(side * (outerSpan + 1.18), 0.14, 0.24);
    wrist.add(tipAnchor);

    this.wings[key] = { shoulder, wrist, primaryMeshes, tipAnchor };
  }

  getWingtipWorldPositions(outLeft, outRight) {
    this.group.updateMatrixWorld(true);
    this.wings.left.tipAnchor.getWorldPosition(outLeft);
    this.wings.right.tipAnchor.getWorldPosition(outRight);
  }

  /**
   * 直接從 3D 大鵬真實展翼幾何表面採樣高密度粒子目標點（含真實墨色、白胸與桃紅羽尖色），
   * 讓「魚變鳥」時 2,800 顆粒子能 1:1 精準凝聚成清晰可辨的立體粒子大鵬輪廓！
   */
  sampleSurfaceParticles(count = 2800) {
    // 先擺出經典展翼滑翔姿態，以利採樣大氣舒展的雙翼與鳳尾輪廓
    for (const side of [-1, 1]) {
      const w = side < 0 ? this.wings.left : this.wings.right;
      w.shoulder.rotation.order = 'YXZ';
      w.shoulder.rotation.set(-0.07, side * -0.06, side * 0.24);
      w.wrist.rotation.order = 'YXZ';
      w.wrist.rotation.set(-0.04, side * -0.06, side * -0.14);
    }
    this.bodyRoot.position.set(0, 0, 0);
    this.bodyRoot.rotation.set(0, 0, 0);
    this.group.position.set(0, 0, 0);
    this.group.quaternion.identity();
    this.group.scale.setScalar(1);
    this.group.updateMatrixWorld(true);

    // 預讀各部位手繪 Canvas 貼圖像素，讓每顆目標粒子帶回精準的水墨／白鱗／桃紅色彩
    const readCanvas = (tex) => {
      if (!tex || !tex.image) return null;
      const img = tex.image;
      const ctx = img.getContext('2d');
      return { w: img.width, h: img.height, data: ctx.getImageData(0, 0, img.width, img.height).data };
    };
    const texCache = new Map([
      [this.primaryTex, readCanvas(this.primaryTex)],
      [this.secondaryTex, readCanvas(this.secondaryTex)],
      [this.tailTex, readCanvas(this.tailTex)],
      [this.covertTex, readCanvas(this.covertTex)],
      [this.bodyTex, readCanvas(this.bodyTex)],
    ]);

    const entries = [];
    let totalWeight = 0;
    const vA = new THREE.Vector3();
    const vB = new THREE.Vector3();
    const vC = new THREE.Vector3();
    const ab = new THREE.Vector3();
    const ac = new THREE.Vector3();
    const cross = new THREE.Vector3();

    this.group.traverse((obj) => {
      if (!obj.isMesh || !obj.geometry) return;
      const geo = obj.geometry;
      const pos = geo.attributes.position;
      const uv = geo.attributes.uv;
      const index = geo.index;
      if (!pos) return;
      const texObj = obj.material?.uniforms?.uMap?.value || null;
      const pix = texObj ? texCache.get(texObj) : null;
      const triCount = index ? index.count / 3 : pos.count / 3;
      const tris = [];
      let areaSum = 0;
      for (let t = 0; t < triCount; t++) {
        const i0 = index ? index.getX(t * 3) : t * 3;
        const i1 = index ? index.getX(t * 3 + 1) : t * 3 + 1;
        const i2 = index ? index.getX(t * 3 + 2) : t * 3 + 2;
        vA.fromBufferAttribute(pos, i0).applyMatrix4(obj.matrixWorld);
        vB.fromBufferAttribute(pos, i1).applyMatrix4(obj.matrixWorld);
        vC.fromBufferAttribute(pos, i2).applyMatrix4(obj.matrixWorld);
        ab.subVectors(vB, vA);
        ac.subVectors(vC, vA);
        const area = cross.crossVectors(ab, ac).length() * 0.5;
        if (area < 1e-6) continue;
        areaSum += area;
        tris.push({ i0, i1, i2, cum: areaSum });
      }
      if (areaSum > 0 && tris.length) {
        // 軀幹與鷹首略加權，讓鳥頭、白胸與雙翼主脊在粒子階段就極度清晰可辨！
        const isBody = texObj === this.bodyTex;
        const weight = areaSum * (isBody ? 1.85 : 1.0);
        totalWeight += weight;
        entries.push({ obj, pos, uv, pix, tris, areaSum, weight });
      }
    });

    const out = [];
    const pW = new THREE.Vector3();
    for (let i = 0; i < count && entries.length; i++) {
      // 依面積權重抽選一個 Mesh 及其三角形，直到抽到不透明羽毛區域
      let picked = null;
      for (let tries = 0; tries < 10; tries++) {
        let rw = Math.random() * totalWeight;
        let entry = entries[entries.length - 1];
        for (const e of entries) {
          rw -= e.weight;
          if (rw <= 0) {
            entry = e;
            break;
          }
        }
        // 二分搜尋抽三角形
        const ra = Math.random() * entry.areaSum;
        let lo = 0;
        let hi = entry.tris.length - 1;
        while (lo < hi) {
          const mid = (lo + hi) >> 1;
          if (entry.tris[mid].cum < ra) lo = mid + 1;
          else hi = mid;
        }
        const tri = entry.tris[lo];
        let u1 = Math.random();
        let u2 = Math.random();
        if (u1 + u2 > 1) {
          u1 = 1 - u1;
          u2 = 1 - u2;
        }
        const u0 = 1 - u1 - u2;

        let cr = 0.16;
        let cg = 0.18;
        let cb = 0.20;
        if (entry.pix && entry.uv) {
          const uu = u0 * entry.uv.getX(tri.i0) + u1 * entry.uv.getX(tri.i1) + u2 * entry.uv.getX(tri.i2);
          const vv = u0 * entry.uv.getY(tri.i0) + u1 * entry.uv.getY(tri.i1) + u2 * entry.uv.getY(tri.i2);
          const px = clamp(Math.floor(((uu % 1 + 1) % 1) * (entry.pix.w - 1)), 0, entry.pix.w - 1);
          const py = clamp(Math.floor((1 - clamp(vv, 0, 1)) * (entry.pix.h - 1)), 0, entry.pix.h - 1);
          const off = (py * entry.pix.w + px) * 4;
          if (entry.pix.data[off + 3] < 68 && tries < 8) continue;
          cr = entry.pix.data[off] / 255;
          cg = entry.pix.data[off + 1] / 255;
          cb = entry.pix.data[off + 2] / 255;
        }

        vA.fromBufferAttribute(entry.pos, tri.i0);
        vB.fromBufferAttribute(entry.pos, tri.i1);
        vC.fromBufferAttribute(entry.pos, tri.i2);
        pW.set(
          u0 * vA.x + u1 * vB.x + u2 * vC.x,
          u0 * vA.y + u1 * vB.y + u2 * vC.y,
          u0 * vA.z + u1 * vB.z + u2 * vC.z
        ).applyMatrix4(entry.obj.matrixWorld);

        const coreDist = clamp(Math.hypot(pW.x, pW.y * 1.1, pW.z + 0.15) / 3.55, 0, 1);
        picked = { x: pW.x, y: pW.y, z: pW.z, r: cr, g: cg, b: cb, coreDist };
        break;
      }
      if (picked) out.push(picked);
    }

    // 依「胸心鷹首 → 內翼 → 外翼與桃紅鳳尾」排序，讓凝聚順序富有生命張力！
    out.sort((a, b) => a.coreDist - b.coreDist);
    return out;
  }

  /**
   * 依真實鳥類生物力學更新兩段雙翼振翅、腕部收折、拱翼滑翔與尾羽控制，
   * 並嚴格對齊真實 3D 飛行速度切線與轉彎壓坡側傾！
   */
  update({
    dt,
    time,
    position,
    velocity,
    glideTarget = 0, // 0 = 積極振翅, 1 = 寬翼高空滑翔
    swoopTarget = 0, // 0 = 正常, 1 = 猛禽俯衝收翼
    bankHint = 0,    // 額外氣動壓坡角（高速切風橫移時與航向一致壓坡！）
    opacity = 1,
    materialize = 1, // 0..1 粒子凝聚成實羽進度
    mistColor,
    oceanProgress = 0,
  }) {
    this.group.position.copy(position);

    // 1. 平滑過渡飛行模式（振翅 vs 滑翔 vs 俯衝）
    this.glideBlend += (glideTarget - this.glideBlend) * (1 - Math.exp(-dt * 2.2));
    this.swoopBlend += (swoopTarget - this.swoopBlend) * (1 - Math.exp(-dt * 4.2));

    // 大型巨鳥沉穩有力的拍翼節奏（約 1.12 Hz）
    const flapHz = lerp(1.12, 0.24, this.glideBlend) * (1 + this.swoopBlend * 0.4);
    this.flapPhase += dt * Math.PI * 2 * flapHz;

    // 2. 兩段關節真實猛禽翼拍曲線（不對稱氣動波形：下拍有力舒展、上提腕部折收減阻！）
    const p = this.flapPhase;
    const s = Math.sin(p);
    const c = Math.cos(p);
    const powerStroke = s + 0.16 * Math.sin(p * 2.0 - 0.6);

    // 滑翔採優雅巨鷹微拱翼型（內肩微上揚 +0.20 rad、外腕自然微下垂 -0.15 rad），讓左右雙翼於各角度皆醒目大氣！
    const flapAmp = (1.0 - this.glideBlend * 0.88) * (1.0 - this.swoopBlend * 0.72);
    const shoulderElev = lerp(0.20, powerStroke * 0.48 + 0.08, flapAmp) - this.swoopBlend * 0.12;
    const shoulderSweep = (-0.06 + c * 0.12 * flapAmp) - this.swoopBlend * 0.44;
    const shoulderPitch = (-0.07 + c * 0.13 * flapAmp) - this.swoopBlend * 0.12;

    const upstrokeFactor = clamp(c * 0.5 + 0.5, 0, 1);
    const wristFold = lerp(0.08, -0.56, upstrokeFactor * upstrokeFactor) * flapAmp;
    const wristGlide = -0.15 * this.glideBlend;
    const wristBendZ = wristFold + wristGlide - this.swoopBlend * 0.22;
    const wristSweepY = (-0.05 - upstrokeFactor * 0.26 * flapAmp) - this.swoopBlend * 0.34;

    // 軀幹隨每次下拍產生細膩反作用力上浮與微幅呼吸點頭
    this.bodyRoot.position.y = -powerStroke * 0.085 * flapAmp;
    this.bodyRoot.rotation.x = -c * 0.05 * flapAmp;

    for (const side of [-1, 1]) {
      const w = side < 0 ? this.wings.left : this.wings.right;
      w.shoulder.rotation.order = 'YXZ';
      w.shoulder.rotation.set(shoulderPitch, side * shoulderSweep, side * shoulderElev);

      w.wrist.rotation.order = 'YXZ';
      w.wrist.rotation.set(-0.04, side * wristSweepY, side * wristBendZ);

      // 翼尖初級飛羽於下拍受氣流頂托微上彎
      const aeroBend = clamp(-c, 0, 1) * 0.14 * flapAmp + this.glideBlend * 0.12;
      for (const pm of w.primaryMeshes) {
        pm.mesh.rotation.z = pm.baseTipZ + side * pm.t * pm.t * aeroBend;
      }
    }

    // 尾羽於滑翔或拉起時優雅展開成扇面穩定氣流
    const tailSpread = 1.0 + this.glideBlend * 0.26 + this.swoopBlend * 0.38;
    this.tailGroup.rotation.x = -0.04 - this.swoopBlend * 0.15 + powerStroke * 0.05 * flapAmp;
    for (const tf of this.tailFeathers) {
      tf.mesh.rotation.y = tf.baseAngY * tailSpread;
    }

    // 3. 真實 3D 飛行速度切線四元數＋轉彎向心力壓坡側傾
    const speed = velocity.length();
    if (speed > 0.05) {
      const desiredFwd = velocity.clone().normalize();
      this.prevForward.copy(this.smoothedForward);
      this.smoothedForward.lerp(desiredFwd, 1 - Math.exp(-dt * 4.8)).normalize();

      const turnCrossY =
        this.prevForward.z * this.smoothedForward.x - this.prevForward.x * this.smoothedForward.z;
      const turnRate = turnCrossY / Math.max(0.008, dt);
      const targetBank = clamp(-turnRate * 0.72 + bankHint, -0.78, 0.78);
      this.smoothedBank += (targetBank - this.smoothedBank) * (1 - Math.exp(-dt * 4.2));

      const zAxis = this.smoothedForward.clone().negate();
      const worldUp = new THREE.Vector3(0, 1, 0);
      const xAxis = new THREE.Vector3().crossVectors(worldUp, zAxis);
      if (xAxis.lengthSq() < 1e-5) xAxis.set(1, 0, 0);
      else xAxis.normalize();
      const yAxis = new THREE.Vector3().crossVectors(zAxis, xAxis).normalize();

      const bankQuat = new THREE.Quaternion().setFromAxisAngle(this.smoothedForward, this.smoothedBank);
      xAxis.applyQuaternion(bankQuat);
      yAxis.applyQuaternion(bankQuat);

      const basis = new THREE.Matrix4().makeBasis(xAxis, yAxis, zAxis);
      const targetQuat = new THREE.Quaternion().setFromRotationMatrix(basis);
      this.group.quaternion.slerp(targetQuat, 1 - Math.exp(-dt * 7.5));
    }

    // 4. 更新全部羽毛與軀幹材質著色器參數（半透明水墨漸凝階段暫停 depthWrite，避免自遮擋破面）
    const allowSolidDepth = materialize > 0.62 && opacity > 0.70;
    for (const mat of this.materials) {
      mat.depthWrite = Boolean(mat.userData.baseDepthWrite && allowSolidDepth);
      mat.uniforms.uTime.value = time;
      mat.uniforms.uOpacity.value = opacity;
      mat.uniforms.uMaterialize.value = materialize;
      mat.uniforms.uRigOrigin.value.copy(position);
      mat.uniforms.uMistColor.value.copy(mistColor);
      mat.uniforms.uOcean.value = oceanProgress;
    }
  }
}
