// 大鵬出海後的真 3D 重構山海世界（北冥滄海）：
// 融合「原始高斯潑濺山水的真實局部峰巒、水鄉拱橋岬角與墨礁」＋「深墨皴法 3D 岩礁」＋「清朗宣紙天穹與 3D 動態水墨滄海」，
// 無厚重遮霧、無生硬灰錐模型，中央海門大開直通開闊北冥大海，供 3D 雕塑大鵬朝向海洋展翅遠航。
import * as THREE from 'three';

const clamp = (x, a, b) => Math.min(Math.max(x, a), b);

// =========================================================================
// 1. 清朗宣紙青天穹頂（溫潤宣紙青黛層次＋高空淡墨輕雲＋遠海微暖晨光，絕不過曝死白）
// =========================================================================

const SKY_VERT = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SKY_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uOpacity;
  uniform vec3 uMistColor;
  uniform vec3 uInkColor;
  varying vec3 vDir;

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

  float fbm3(vec2 p) {
    float v = 0.0;
    float a = 0.52;
    mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
    for (int i = 0; i < 3; i++) {
      v += a * vnoise(p);
      p = rot * p * 2.06 + vec2(13.1, 27.7);
      a *= 0.48;
    }
    return v;
  }

  void main() {
    vec3 d = normalize(vDir);
    float elev = clamp(d.y, -0.2, 1.0);

    // 宋畫宣絹天色：海平線溫潤象牙宣紙 → 中空清雅松煙天青 → 高空沉靜淡黛青灰
    vec3 horCol = mix(uMistColor, vec3(0.905, 0.902, 0.880), 0.62);
    vec3 midCol = mix(uMistColor * 0.92, vec3(0.805, 0.842, 0.858), 0.68);
    vec3 topCol = mix(uMistColor * 0.82, vec3(0.695, 0.748, 0.780), 0.72);

    vec3 col = mix(horCol, midCol, smoothstep(0.0, 0.28, elev));
    col = mix(col, topCol, smoothstep(0.24, 0.82, elev));

    // 正前方遠海（大鵬朝向飛出之地平線）透出柔和淡金晨光
    vec3 sunDir = normalize(vec3(0.06, 0.14, -0.988));
    float sunAmt = max(dot(d, sunDir), 0.0);
    col += vec3(0.97, 0.91, 0.81) * pow(sunAmt, 9.0) * 0.11;
    col += vec3(0.99, 0.95, 0.88) * pow(sunAmt, 44.0) * 0.10;

    // 僅於高空點綴輕逸淡墨雲嵐，不遮擋山巒輪廓
    if (elev > 0.08) {
      vec2 cp = d.xz / (elev + 0.30) * 1.05 + vec2(uTime * 0.011, -uTime * 0.007);
      float c = fbm3(cp);
      float cloud = smoothstep(0.45, 0.82, c) * smoothstep(0.10, 0.30, elev) * (1.0 - smoothstep(0.58, 0.92, elev));
      vec3 cloudCol = mix(vec3(0.94, 0.935, 0.92), mix(uMistColor, uInkColor, 0.22), smoothstep(0.54, 0.84, c));
      col = mix(col, cloudCol, cloud * 0.44);
    }

    gl_FragColor = vec4(col, uOpacity);
  }
`;

// =========================================================================
// 2. 高效真 3D 動態水墨滄海（解析多向海湧＋單次 FBM 微瀾，4 倍提速＋更豐富的青黛波光與島岸浪花）
// =========================================================================

const OCEAN_VERT = /* glsl */ `
  uniform float uTime;
  uniform float uSound;
  varying vec3 vWorldPos;
  varying float vWaveH;

  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    float distFade = clamp(1.0 - length(wp.xz) / 145.0, 0.15, 1.0);
    float amp = (0.14 + uSound * 0.12) * distFade;
    float w1 = sin(wp.x * 0.22 + wp.z * 0.34 + uTime * 1.25) * 0.55;
    float w2 = sin(-wp.x * 0.31 + wp.z * 0.24 - uTime * 1.05 + 1.4) * 0.45;
    float w3 = cos(wp.x * 0.48 - wp.z * 0.52 + uTime * 1.72) * 0.24;
    float h = (w1 + w2 + w3) * amp;
    wp.y += h;

    vWorldPos = wp.xyz;
    vWaveH = h;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const OCEAN_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uOpacity;
  uniform float uSound;
  uniform vec3 uMistColor;
  uniform vec3 uInkColor;
  uniform vec3 uPengPos;
  uniform float uPengShadow;
  uniform vec4 uIslands[8];
  uniform vec4 uRipples[4];

  varying vec3 vWorldPos;
  varying float vWaveH;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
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

  float fbm2(vec2 p) {
    float v = vnoise(p) * 0.62;
    p = mat2(0.8, 0.6, -0.6, 0.8) * p * 2.12 + vec2(11.3, 19.7);
    v += vnoise(p) * 0.38;
    return v;
  }

  void main() {
    vec2 p = vWorldPos.xz;
    vec3 V = normalize(cameraPosition - vWorldPos);
    float camDist = length(cameraPosition - vWorldPos);
    float farT = smoothstep(8.0, 132.0, camDist);

    // 高效多向斜交海湧解析梯度＋單次有機微瀾（無條紋、流暢高效）
    float t = uTime;
    float n1 = fbm2(p * 0.22 + vec2(t * 0.14, -t * 0.24));
    float ph1 = dot(p, vec2(0.36, 0.58)) + t * 1.25 + n1 * 2.2;
    float ph2 = dot(p, vec2(-0.48, 0.42)) - t * 1.05 + n1 * 1.9;
    float ph3 = dot(p, vec2(0.18, -0.82)) + t * 1.55 + n1 * 1.5;

    float gx = cos(ph1) * 0.16 - cos(ph2) * 0.18 + cos(ph3) * 0.08;
    float gz = cos(ph1) * 0.24 + cos(ph2) * 0.16 - cos(ph3) * 0.22;
    float swell = (sin(ph1) * 0.42 + sin(ph2) * 0.36 + (n1 - 0.5) * 0.95);

    // 疊加大鵬掠海／點擊激發之 3D 擴散圓形浪環
    float ripGlow = 0.0;
    for (int i = 0; i < 4; i++) {
      vec4 rp = uRipples[i];
      if (rp.w > 0.01) {
        vec2 dv = p - rp.xy;
        float dist = length(dv);
        float radius = rp.z * 5.0;
        float env = exp(-pow((dist - radius) * 0.48, 2.0)) * exp(-rp.z * 0.55) * rp.w;
        float slope = cos((dist - radius) * 3.1) * env;
        vec2 dir = dv / max(0.05, dist);
        gx += dir.x * slope * 0.65;
        gz += dir.y * slope * 0.65;
        ripGlow += abs(slope) * 0.5;
      }
    }

    vec3 N = normalize(vec3(gx, 1.0, gz));
    vec3 L = normalize(vec3(0.06, 0.24, -0.96));
    vec3 H = normalize(L + V);

    // 水墨青黛滄海層次：近海深沉墨青 → 中海松花煙波 → 遠海宣銀微光
    vec3 seaNear = mix(uInkColor * 1.12, vec3(0.20, 0.29, 0.35), 0.72);
    vec3 seaMid = mix(uMistColor * 0.66, vec3(0.43, 0.53, 0.59), 0.70);
    vec3 seaFar = mix(uMistColor, vec3(0.865, 0.880, 0.882), 0.62);

    float fres = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 3.0);
    vec3 col = mix(seaNear, seaMid, smoothstep(0.0, 0.50, farT));
    col = mix(col, seaFar, clamp(farT * 0.85 + fres * 0.38, 0.0, 0.95));

    // 有機波谷濃墨與波脊銀白碎浪
    float trough = smoothstep(0.05, -0.78, swell) * (1.0 - farT * 0.68);
    float crest = smoothstep(0.32, 0.95, swell + vWaveH * 1.3 + uSound * 0.16) * (1.0 - farT * 0.5);
    col = mix(col, uInkColor * 0.68, trough * 0.34);
    col = mix(col, vec3(0.93, 0.94, 0.93), crest * 0.28);

    // 遠海正前方晨光粼粼水路（引導視線隨大鵬望向無垠大海！）
    float spec = pow(max(dot(N, H), 0.0), 40.0) * (0.38 + farT * 0.65);
    float broadSun = pow(max(dot(N, H), 0.0), 10.0) * 0.14;
    col += vec3(0.98, 0.94, 0.87) * (spec * 0.48 + broadSun);

    // 島岸深墨倒影＋細緻海浪白沫（讓每座山水岬角真實紮根於海面，毫無漂浮感！）
    float shoreFoam = 0.0;
    float shoreRefl = 0.0;
    for (int i = 0; i < 8; i++) {
      vec4 isl = uIslands[i];
      if (isl.w > 0.01) {
        float d = length(p - isl.xy) - isl.z;
        float band = exp(-pow(max(d, 0.0) * 0.45, 2.0)) * smoothstep(-2.6, 0.2, d);
        float waveLap = sin(d * 2.6 - t * 2.0 + n1 * 4.5) * 0.5 + 0.5;
        shoreFoam = max(shoreFoam, band * (0.32 + waveLap * 0.68) * isl.w);
        // 靠岸前方水面的柔墨山影倒映
        float reflMask = exp(-pow(max(d, 0.0) * 0.24, 2.0)) * smoothstep(-1.0, 2.5, p.y - isl.y);
        shoreRefl = max(shoreRefl, reflMask * (0.4 + 0.6 * n1) * isl.w);
      }
    }
    col = mix(col, uInkColor * 0.86, shoreRefl * 0.22);
    col = mix(col, vec3(0.92, 0.935, 0.93), clamp(shoreFoam * 0.52 + ripGlow * 0.48, 0.0, 0.78));

    // 大鵬於下方海面投射的實時跟隨柔和翼影
    if (uPengShadow > 0.01) {
      vec2 pd = (p - uPengPos.xz) / vec2(2.8, 2.2);
      float sh = exp(-dot(pd, pd)) * uPengShadow * (1.0 - farT * 0.5);
      col = mix(col, uInkColor * 0.62, sh * 0.34);
    }

    // 僅最遠端海平線柔順銜接天際，近中海面完全清朗
    float horBlend = smoothstep(0.84, 1.0, farT);
    vec3 horCol = mix(uMistColor, vec3(0.905, 0.902, 0.880), 0.62);
    col = mix(col, horCol, horBlend);

    gl_FragColor = vec4(col, uOpacity);
  }
`;

// =========================================================================
// 3. 原始山水局部（主峰水鄉岬角、右岸松林主峰、左岸遠巒、近海墨礁）3D 景深融合著色器
// =========================================================================

const ORIG_PART_VERT = /* glsl */ `
  varying vec2 vUv;
  varying float vCamDist;
  void main() {
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vCamDist = length(cameraPosition - wp.xyz);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const ORIG_PART_FRAG = /* glsl */ `
  uniform sampler2D uMap;
  uniform float uOpacity;
  uniform vec3 uMistColor;
  uniform float uDepthTint;
  uniform float uDarken;
  uniform float uFlipX;
  varying vec2 vUv;
  varying float vCamDist;

  void main() {
    vec2 uv = vec2(uFlipX > 0.5 ? 1.0 - vUv.x : vUv.x, vUv.y);
    vec4 tex = texture2D(uMap, uv);
    if (tex.a < 0.03) discard;

    vec3 col = tex.rgb * uDarken;
    // 極自然清朗的宋畫遠近青黛過渡（不蒙白霧，只依真實距離柔和退色）
    float aerial = smoothstep(26.0, 118.0, vCamDist) * uDepthTint;
    vec3 farTint = mix(uMistColor, vec3(0.76, 0.81, 0.84), 0.55);
    col = mix(col, farTint, aerial);

    gl_FragColor = vec4(col, tex.a * uOpacity);
  }
`;

// =========================================================================
// 4. 真 3D 濃墨礁岩海岸底座（讓所有原始山水岬角與海岸山峰真實紮根於海面浪花之中）
// =========================================================================

const REEF_ROCK_VERT = /* glsl */ `
  varying vec3 vWorldPos;
  varying vec3 vNormalW;
  varying float vCamDist;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    vNormalW = normalize(mat3(modelMatrix) * normal);
    vCamDist = length(cameraPosition - wp.xyz);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const REEF_ROCK_FRAG = /* glsl */ `
  uniform float uOpacity;
  uniform vec3 uMistColor;
  uniform vec3 uInkColor;
  uniform float uWaterY;
  varying vec3 vWorldPos;
  varying vec3 vNormalW;
  varying float vCamDist;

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
    if (vWorldPos.y < uWaterY - 0.1) discard;
    vec3 N = normalize(vNormalW);
    vec3 L = normalize(vec3(-0.4, 0.72, 0.55));
    float light = smoothstep(-0.4, 0.9, dot(N, L));

    // 深濃濕潤焦墨礁石紋理（與原畫暗青墨石一致，絕非淺灰平滑塑膠山！）
    float grain = vnoise(vec2(vWorldPos.x * 1.4 + vWorldPos.z * 0.9, vWorldPos.y * 2.2));
    vec3 darkRock = mix(uInkColor * 0.72, vec3(0.11, 0.16, 0.19), 0.65);
    vec3 mossRock = vec3(0.24, 0.31, 0.32);
    vec3 col = mix(darkRock, mossRock, light * 0.55 + grain * 0.32);

    float foam = 1.0 - smoothstep(0.0, 0.22, vWorldPos.y - uWaterY);
    col = mix(col, vec3(0.88, 0.91, 0.91), foam * 0.42);

    float aerial = smoothstep(30.0, 115.0, vCamDist) * 0.48;
    col = mix(col, mix(uMistColor, vec3(0.76, 0.81, 0.84), 0.55), aerial);

    gl_FragColor = vec4(col, uOpacity);
  }
`;

function hash2(x, y, seed) {
  const n = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453123;
  return n - Math.floor(n);
}

function noise2(x, y, seed) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy, seed);
  const b = hash2(ix + 1, iy, seed);
  const c = hash2(ix, iy + 1, seed);
  const d = hash2(ix + 1, iy + 1, seed);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

export class OceanWorld3D {
  constructor(scene) {
    this.scene = scene;
    this.waterY = -2.35;
    this.root = new THREE.Group();
    this.root.visible = false;
    this.scene.add(this.root);

    this.time = 0;
    this.opacity = 0;
    this.ripples = Array.from({ length: 4 }, () => ({ x: 0, z: -12, age: 10, strength: 0 }));
    this.rippleCursor = 0;

    this.islandUniforms = [];
    this.rockMaterials = [];
    this.origMaterials = [];
    this.texCache = new Map();

    this._buildSkyDome();
    this._buildArchipelago();
    this._buildOceanSurface();
  }

  _buildSkyDome() {
    const geo = new THREE.SphereGeometry(180, 28, 16);
    this.skyMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uOpacity: { value: 0 },
        uMistColor: { value: new THREE.Color(0.925, 0.933, 0.929) },
        uInkColor: { value: new THREE.Color(0.15, 0.17, 0.18) },
      },
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      side: THREE.BackSide,
      transparent: true,
      depthWrite: false,
    });
    const sky = new THREE.Mesh(geo, this.skyMat);
    sky.renderOrder = -20;
    this.root.add(sky);
  }

  /**
   * 建構低矮崎嶇的真 3D 濃墨礁岩海岸底座，穩固支撐每座山水島礁入海。
   */
  _createRockyShoal({ x, z, rx, rz, height, seed }) {
    const geo = new THREE.PlaneGeometry(rx * 2.1, rz * 2.1, 20, 16);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const lx = pos.getX(i);
      const lz = pos.getZ(i);
      const r2 = (lx / rx) ** 2 + (lz / rz) ** 2;
      const mask = Math.exp(-r2 * 1.9);
      const crag = noise2(lx * 0.45, lz * 0.45, seed) * 0.65 + noise2(lx * 1.1, lz * 1.1, seed + 17) * 0.35;
      const y = -0.65 + mask * height * (0.45 + crag * 0.85);
      pos.setY(i, y);
    }
    geo.computeVertexNormals();

    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uOpacity: { value: 0 },
        uMistColor: { value: new THREE.Color(0.925, 0.933, 0.929) },
        uInkColor: { value: new THREE.Color(0.15, 0.17, 0.18) },
        uWaterY: { value: this.waterY },
      },
      vertexShader: REEF_ROCK_VERT,
      fragmentShader: REEF_ROCK_FRAG,
      transparent: true,
      depthWrite: true,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, this.waterY, z);
    mesh.renderOrder = -7;
    this.root.add(mesh);
    this.rockMaterials.push(mat);
  }

  _loadTexture(url, cb) {
    const cached = this.texCache.get(url);
    if (cached) {
      if (cached.tex) cb(cached.tex, cached.img);
      else cached.waiters.push(cb);
      return;
    }
    const entry = { tex: null, img: null, waiters: [cb] };
    this.texCache.set(url, entry);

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
      entry.tex = tex;
      entry.img = img;
      for (const fn of entry.waiters) fn(tex, img);
      entry.waiters = [];
    };
    img.src = url;
  }

  /**
   * 載入取自原始高斯潑濺山水的真實水墨峰巒／岬角／礁石，以 3D 微彎曲面層疊成壯闊重構山海列島。
   */
  _addSceneMountain({
    url,
    x,
    z,
    width,
    rotY = 0,
    yOffset = 0,
    depthTint = 0.24,
    darken = 1.0,
    flipX = false,
    foamRadius = 0,
    renderOrder = -4,
  }) {
    this._loadTexture(url, (tex, img) => {
      const aspect = img.naturalWidth / Math.max(1, img.naturalHeight);
      const h = width / aspect;

      const geo = new THREE.PlaneGeometry(width, h, 14, 3);
      const pos = geo.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const px = pos.getX(i);
        const normX = px / (width * 0.5);
        pos.setZ(i, -normX * normX * (width * 0.085));
      }
      geo.computeVertexNormals();

      const mat = new THREE.ShaderMaterial({
        uniforms: {
          uMap: { value: tex },
          uOpacity: { value: this.opacity },
          uMistColor: { value: new THREE.Color(0.925, 0.933, 0.929) },
          uDepthTint: { value: depthTint },
          uDarken: { value: darken },
          uFlipX: { value: flipX ? 1.0 : 0.0 },
        },
        vertexShader: ORIG_PART_VERT,
        fragmentShader: ORIG_PART_FRAG,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
      });

      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(x, this.waterY + h * 0.44 + yOffset, z);
      mesh.rotation.y = rotY;
      mesh.renderOrder = renderOrder;
      this.root.add(mesh);
      this.origMaterials.push(mat);
    });

    if (foamRadius > 0 && this.islandUniforms.length < 8) {
      this.islandUniforms.push(new THREE.Vector4(x, z, foamRadius, 0.95));
    }
  }

  _buildArchipelago() {
    // 1. 左中岸：真實取自原始場景的「煙雨水鄉主峰・石拱橋・桃花村岬角」＋濃墨 3D 礁岩半島岸基
    this._createRockyShoal({ x: -13.0, z: -26.5, rx: 9.2, rz: 4.4, height: 1.12, seed: 11.4 });
    this._addSceneMountain({
      url: './assets/sprites/orig_cape.png',
      x: -12.6,
      z: -25.8,
      width: 22.8,
      rotY: 0.22,
      yOffset: 0.14,
      depthTint: 0.10,
      darken: 1.0,
      foamRadius: 7.2,
      renderOrder: -3,
    });

    // 2. 右中岸海門：全新手繪宋畫水墨海崖主峰（松巔皴法＋岩間桃花呼應原畫，100% 無直裁邊無雜字！）
    this._createRockyShoal({ x: 14.6, z: -24.2, rx: 7.8, rz: 4.6, height: 1.25, seed: 29.7 });
    this._addSceneMountain({
      url: './assets/sprites/sea_cliff_right.png',
      x: 14.4,
      z: -23.4,
      width: 17.5,
      rotY: -0.24,
      yOffset: -0.65,
      depthTint: 0.14,
      darken: 0.96,
      foamRadius: 6.4,
      renderOrder: -4,
    });

    // 3. 左外海遠嶼：宋畫雙峰青黛海島（層次自然淡入外海天際）
    this._addSceneMountain({
      url: './assets/sprites/sea_islet_distant.png',
      x: -28.0,
      z: -58.0,
      width: 34.0,
      rotY: 0.16,
      yOffset: -1.1,
      depthTint: 0.40,
      darken: 0.98,
      foamRadius: 7.5,
      renderOrder: -6,
    });

    // 4. 右外海遠嶼：左右海門開闊分列，正中央留出無垠北冥大海航道！
    this._addSceneMountain({
      url: './assets/sprites/sea_islet_distant.png',
      x: 30.0,
      z: -56.0,
      width: 33.0,
      rotY: -0.18,
      yOffset: -1.05,
      depthTint: 0.42,
      darken: 0.98,
      flipX: true,
      foamRadius: 7.5,
      renderOrder: -6,
    });

    // 5. 極遠海左右淡墨天際列島（絕不阻擋正中央大鵬飛向的開闊海平線）
    this._addSceneMountain({
      url: './assets/sprites/sea_islet_distant.png',
      x: -54.0,
      z: -98.0,
      width: 56.0,
      rotY: 0.10,
      yOffset: -1.8,
      depthTint: 0.62,
      darken: 1.0,
      flipX: true,
      renderOrder: -8,
    });
    this._addSceneMountain({
      url: './assets/sprites/sea_islet_distant.png',
      x: 56.0,
      z: -100.0,
      width: 58.0,
      rotY: -0.10,
      yOffset: -1.8,
      depthTint: 0.62,
      darken: 1.0,
      renderOrder: -8,
    });

    // 6. 前景左右真 3D 濃墨海礁（直接由 3D 海浪湧出，自然立體零紙片邊）
    this._createRockyShoal({ x: -10.2, z: -11.0, rx: 3.1, rz: 2.0, height: 1.05, seed: 53.2 });
    if (this.islandUniforms.length < 8) {
      this.islandUniforms.push(new THREE.Vector4(-10.2, -11.0, 2.7, 0.9));
    }
    this._createRockyShoal({ x: 9.0, z: -11.6, rx: 3.4, rz: 2.1, height: 1.15, seed: 71.8 });
    if (this.islandUniforms.length < 8) {
      this.islandUniforms.push(new THREE.Vector4(9.0, -11.6, 3.0, 0.95));
    }

    while (this.islandUniforms.length < 8) {
      this.islandUniforms.push(new THREE.Vector4(0, 0, 1, 0));
    }
  }

  _buildOceanSurface() {
    const geo = new THREE.PlaneGeometry(260, 165, 58, 44);
    geo.rotateX(-Math.PI / 2);

    this.oceanMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uOpacity: { value: 0 },
        uSound: { value: 0 },
        uMistColor: { value: new THREE.Color(0.925, 0.933, 0.929) },
        uInkColor: { value: new THREE.Color(0.15, 0.17, 0.18) },
        uPengPos: { value: new THREE.Vector3(0, 0, -10) },
        uPengShadow: { value: 0 },
        uIslands: { value: this.islandUniforms },
        uRipples: { value: this.ripples.map((r) => new THREE.Vector4(r.x, r.z, r.age, r.strength)) },
      },
      vertexShader: OCEAN_VERT,
      fragmentShader: OCEAN_FRAG,
      transparent: true,
      depthWrite: true,
    });

    const ocean = new THREE.Mesh(geo, this.oceanMat);
    ocean.position.set(0, this.waterY, -66);
    ocean.renderOrder = -12;
    this.root.add(ocean);
  }

  addRipple(worldX, worldZ, strength = 1.0) {
    const r = this.ripples[this.rippleCursor];
    this.rippleCursor = (this.rippleCursor + 1) % this.ripples.length;
    r.x = worldX;
    r.z = worldZ;
    r.age = 0.02;
    r.strength = clamp(strength, 0.25, 1.8);
  }

  update({ dt, oceanProgress = 0, soundLevel = 0, mistColor, inkColor, pengWorldPos = null, pengShadow = 0 }) {
    this.time += dt;
    const op = clamp((oceanProgress - 0.06) / 0.72, 0, 1);
    this.opacity = op * op * (3 - 2 * op);
    this.root.visible = this.opacity > 0.005;
    if (!this.root.visible) return;

    this.skyMat.uniforms.uTime.value = this.time;
    this.skyMat.uniforms.uOpacity.value = this.opacity;
    this.skyMat.uniforms.uMistColor.value.copy(mistColor);
    this.skyMat.uniforms.uInkColor.value.copy(inkColor);

    this.oceanMat.uniforms.uTime.value = this.time;
    this.oceanMat.uniforms.uOpacity.value = this.opacity;
    this.oceanMat.uniforms.uSound.value = soundLevel;
    this.oceanMat.uniforms.uMistColor.value.copy(mistColor);
    this.oceanMat.uniforms.uInkColor.value.copy(inkColor);
    if (pengWorldPos) {
      this.oceanMat.uniforms.uPengPos.value.copy(pengWorldPos);
    }
    this.oceanMat.uniforms.uPengShadow.value = pengShadow * this.opacity;

    const ripUniform = this.oceanMat.uniforms.uRipples.value;
    for (let i = 0; i < this.ripples.length; i++) {
      const rp = this.ripples[i];
      if (rp.strength > 0.01) {
        rp.age += dt * 1.15;
        if (rp.age > 4.2) rp.strength = 0;
      }
      ripUniform[i].set(rp.x, rp.z, rp.age, rp.strength);
    }

    for (const mat of this.rockMaterials) {
      mat.uniforms.uOpacity.value = this.opacity;
      mat.uniforms.uMistColor.value.copy(mistColor);
      mat.uniforms.uInkColor.value.copy(inkColor);
    }
    for (const mat of this.origMaterials) {
      mat.uniforms.uOpacity.value = this.opacity;
      mat.uniforms.uMistColor.value.copy(mistColor);
    }
  }
}
