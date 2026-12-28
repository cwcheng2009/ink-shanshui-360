// 無盡奔流 3D 水墨滄海世界（北冥天池）：
// 專為「遼闊感」與「疾飛速度感」打造之四層一體空間：
// 1. 360° 無縫宋畫海天穹幕（開闊遠海日暉＋左右遠岸連綿墨山緩緩後退，零拼貼斷裂）
// 2. 無盡 3D 實時奔流墨海（世界座標隨大鵬前飛速度向後疾湧，含近大遠小透視波濤、翼影與隨波後退的 V 形水擊浪尾）
// 3. 出海離岸過渡長卷（ocean_panorama.jpg 於衝出村口時順勢向後退遠溶入雲水，歸岸時再從霧海重現）
// 4. 多層立體飛雲帶與流風氣線（3D 雲氣與微細風痕由遠海高速掠過大鵬與鏡頭兩側，營造真實御風九萬里之宏闊速度！）
import * as THREE from 'three';

const clamp = (x, a, b) => Math.min(Math.max(x, a), b);
const lerp = (a, b, t) => a + (b - a) * t;

// =========================================================================
// 1. 360° 無縫海天穹幕與連綿遠岸墨山著色器（遼闊天際、柔金海暉、緩退遠山）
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
  uniform float uHeading;
  uniform vec3 uMistColor;
  uniform vec3 uInkColor;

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
    // 海平線仰角（-0.02 為海天交界）
    float elev = d.y;
    // 水平方位角（0 = 正前方開闊大海 -Z）
    float az = atan(d.x, -d.z);

    // 1. 宣紙天光漸層：上方溫潤米宣 → 中天清朗淡青 → 海平線柔亮金銀天暉（水天無縫一色！）
    vec3 zenithCol = mix(uMistColor, vec3(0.82, 0.86, 0.87), 0.48);
    vec3 midSkyCol = mix(uMistColor, vec3(0.92, 0.94, 0.92), 0.58);
    vec3 horizonCol = mix(uMistColor, vec3(0.96, 0.95, 0.91), 0.72);

    vec3 col = mix(horizonCol, midSkyCol, smoothstep(0.0, 0.18, elev));
    col = mix(col, zenithCol, smoothstep(0.15, 0.58, elev));

    // 正前方遠海破雲柔日光暈（牽引視線望向無盡南冥！）
    float sunGlow = exp(-pow(az * 1.55, 2.0)) * exp(-pow((elev - 0.08) * 6.0, 2.0));
    col += vec3(0.078, 0.070, 0.052) * sunGlow;

    // 2. 高空極遼闊的絲綢水墨雲層（隨前進穩定流過蒼穹，強化九萬里長空縱深）
    if (elev > 0.015) {
      vec2 skyUv = vec2(d.x / (elev + 0.22), (-d.z / (elev + 0.22)) + uTravelZ * 0.015);
      float c1 = vnoise2(skyUv * 0.82 + vec2(0.0, -uTime * 0.04));
      float c2 = vnoise2(skyUv * 1.85 - vec2(uTime * 0.02, uTime * 0.06));
      float cloud = smoothstep(0.42, 0.80, c1 * 0.62 + c2 * 0.38) * smoothstep(0.015, 0.16, elev) * (1.0 - smoothstep(0.58, 0.92, elev));
      vec3 cloudLight = min(vec3(1.0), horizonCol + vec3(0.06, 0.055, 0.045));
      vec3 cloudShade = mix(midSkyCol, uInkColor, 0.19);
      col = mix(col, mix(cloudShade, cloudLight, smoothstep(0.42, 0.78, c1)), cloud * 0.68);
    }

    // 3. 左右遠岸連綿宋畫青墨海山（完全連續於天際線、絕不零碎；中央開闊航道留白以顯萬里遼闊！）
    float openChannel = smoothstep(0.20, 0.62, abs(az));
    float flankSign = az >= 0.0 ? 1.0 : -1.0;
    float drift = uTravelZ * 0.010 * flankSign;

    // 極遠層疊青灰山脈（山腳直接溶入 horizonCol，完全零黑邊！）
    float rFar = fbm1(az * 3.6 + drift * 0.65 + 2.4) * 0.105 * openChannel;
    float mFar = (1.0 - smoothstep(rFar - 0.008, rFar + 0.010, elev)) * smoothstep(-0.004, 0.018, elev);
    vec3 farMtnCol = mix(horizonCol, mix(uInkColor, vec3(0.42, 0.49, 0.52), 0.52), 0.42);
    col = mix(col, farMtnCol, mFar * 0.78);

    // 較近一層海角連山（僅出現在較外側海岸線，山脊清朗、山腳化入海平線霞霧）
    float outerCoast = smoothstep(0.42, 0.98, abs(az));
    float rMid = (fbm1(az * 5.0 + drift * 1.55 + 7.1) * 0.135 + 0.012) * outerCoast;
    float mMid = (1.0 - smoothstep(rMid - 0.005, rMid + 0.008, elev)) * smoothstep(-0.004, 0.020, elev);
    float mHeightShade = clamp((rMid - elev) / max(0.02, rMid), 0.0, 1.0);
    vec3 midMtnCol = mix(
      mix(uInkColor, vec3(0.28, 0.34, 0.37), 0.38),
      horizonCol,
      smoothstep(0.0, 0.82, mHeightShade) * 0.64
    );
    col = mix(col, midMtnCol, mMid * 0.82);

    // 地平線以下完全維持與無盡海面遠處一致的 horizonCol，徹底消除任何細黑接縫！
    col = mix(horizonCol, col, smoothstep(-0.012, 0.008, elev));

    gl_FragColor = vec4(col, uOpacity);
  }
`;

// =========================================================================
// 2. 無盡 3D 奔流墨海著色器（隨大鵬速度高速向後奔湧、柔金天光波鱗、翼影與隨波後退浪尾！）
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
  uniform vec2 uTravel;      // 累積虛擬飛行海面偏移 (travelX, travelZ) -> 讓海浪真實向後奔流！
  uniform float uSpeedNorm;  // 正規化航速 (0..1.6) -> 加速時波痕拉長、白浪更奔騰
  uniform float uSound;
  uniform vec3 uMistColor;
  uniform vec3 uInkColor;
  uniform vec3 uCamPos;
  uniform vec2 uPengWorldXZ; // 大鵬目前在虛擬世界中的水平位置 (相對相機世界)
  uniform float uPengAlt;    // 大鵬離海面高度（越低翼影越深邃）
  // 8 組隨海面一同向後奔流的 V 形水擊波環 (relX, relZ, age, strength)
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

    // 轉換至「隨大鵬前飛而向後高速奔流」的虛擬大洋座標（單位：公尺級海浪）
    // 飛行方向為 -Z，因此減去 uTravel.y 會讓所有海浪紋理真實從地平線 (-Z) 朝鏡頭 (+Z) 奔湧而來！
    vec2 seaP = vec2(vWorldPos.x + uTravel.x, vWorldPos.z - uTravel.y);

    // 依距離自然柔化高頻波紋，避免遠海閃爍同時強化近處高速飛掠感
    float nearDetail = 1.0 - smoothstep(22.0, 145.0, dist);
    float midDetail = 1.0 - smoothstep(65.0, 210.0, dist);

    // 三層方向性宋畫水墨海湧（橫向波脊＋斜向湧浪＋細碎流紋）
    float t = uTime * (1.2 + uSound * 0.8);
    float nBase = vnoise(seaP * vec2(0.075, 0.055) + vec2(0.0, t * 0.14));
    float swell1 = sin(seaP.y * 0.32 + seaP.x * 0.06 + nBase * 3.2 + t * 0.85);
    float swell2 = cos(seaP.y * 0.56 - seaP.x * 0.14 + nBase * 2.4 - t * 0.65);

    // 細長水墨波鱗（近海快速掠過鏡頭，直接給予強烈速度感！）
    float streakScale = mix(0.24, 0.17, clamp(uSpeedNorm, 0.0, 1.0));
    float nFast = vnoise(seaP * vec2(0.28, streakScale) + vec2(nBase * 1.4, 0.0));
    float waveH = swell1 * 0.45 + swell2 * 0.30 + (nFast - 0.5) * 0.55 * nearDetail;

    // 估計近似水面斜率以計算天光波光反射
    float slope = (swell1 * 0.55 + swell2 * 0.45) * midDetail + (nFast - 0.5) * 0.65 * nearDetail;

    // 宋畫青墨滄海色調：近深青墨 → 中段水墨蒼青 → 遠海柔亮宣紙天光
    vec3 deepSea = mix(uInkColor, vec3(0.23, 0.31, 0.34), 0.68);
    vec3 midSea = mix(uMistColor, vec3(0.56, 0.65, 0.67), 0.72);
    vec3 horizonCol = mix(uMistColor, vec3(0.96, 0.95, 0.91), 0.72);

    vec3 viewDir = normalize(toFrag);
    float fresnel = pow(1.0 - clamp(abs(viewDir.y), 0.0, 1.0), 2.6);
    vec3 col = mix(deepSea, midSea, clamp(fresnel * 0.78 + smoothstep(-0.6, 0.9, slope) * 0.25, 0.0, 1.0));

    // 水墨波谷濃韻與波峰宣白柔光（呈現長長掠過的浪痕！）
    float inkCrest = smoothstep(0.18, 0.75, -waveH) * nearDetail;
    col = mix(col, deepSea * 0.74, inkCrest * 0.38);

    float foamMask = smoothstep(0.46, 0.92, waveH + uSpeedNorm * 0.08) * (0.28 + nearDetail * 0.72);
    col = mix(col, min(vec3(1.0), horizonCol + vec3(0.05)), foamMask * 0.46);

    // 正前方遠海日暉在水面的閃耀金銀長帶（極大化海天遼闊感！）
    float az = atan(viewDir.x, -viewDir.z);
    float sunTrack = exp(-pow(az * 2.2, 2.0)) * smoothstep(14.0, 125.0, dist);
    float glint = smoothstep(0.12, 0.78, slope + 0.25) * sunTrack;
    col += vec3(0.13, 0.12, 0.095) * glint * (0.55 + 0.45 * midDetail);

    // 1. 大鵬低飛海面投射之柔和移動翼影
    vec2 dPeng = vWorldPos.xz - uPengWorldXZ;
    float shScale = 1.0 + clamp(uPengAlt, 0.0, 12.0) * 0.18;
    vec2 sd = vec2(dPeng.x / (3.2 * shScale), dPeng.y / (2.0 * shScale));
    float shadow = exp(-dot(sd, sd)) * clamp(1.15 - uPengAlt / 10.5, 0.0, 0.85);
    col = mix(col, deepSea * 0.52, shadow * 0.48);

    // 2. 隨海浪向後奔退的 V 形水擊白浪波環（水擊三千里！）
    float wakeLight = 0.0;
    float wakeInk = 0.0;
    for (int i = 0; i < 8; i++) {
      vec4 wk = uWakes[i];
      if (wk.w > 0.01) {
        vec2 dw = vWorldPos.xz - wk.xy;
        // 橢圓拉長呈現高速破水拖尾
        dw.y *= 0.68;
        float d = length(dw);
        float rad = 0.8 + wk.z * 5.2;
        float ring = exp(-pow((d - rad) * 0.72, 2.0)) * exp(-wk.z * 0.68) * wk.w;
        float osc = cos((d - rad) * 2.4);
        wakeLight += max(osc, 0.0) * ring * 0.68;
        wakeInk += max(-osc, 0.0) * ring * 0.34;
        // 中心水花亮白心
        float splash = exp(-d * d * 0.18) * exp(-wk.z * 1.45) * wk.w;
        wakeLight += splash * 0.72;
      }
    }
    col = mix(col, vec3(0.98, 0.97, 0.94), clamp(wakeLight, 0.0, 0.78));
    col = mix(col, deepSea * 0.60, clamp(wakeInk, 0.0, 0.38));

    // 3. 遠海與天際線 1:1 絲滑溶合（絕無生硬地平切邊，海天無際！）
    float horizonFog = smoothstep(52.0, 215.0, dist);
    col = mix(col, horizonCol, horizonFog);

    gl_FragColor = vec4(col, uOpacity);
  }
`;

// =========================================================================
// 3. 離岸過渡長卷著色器（出海瞬間村舍拱橋緩緩向後退遠溶入雲水，歸岸時再從海霧浮現）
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
    // 隨大鵬飛離岸口，長卷溫潤淡入海霧之中
    col = mix(col, uMistColor, uMistWash * 0.55);
    // 底部與頂部極柔淡邊，讓它與無盡 3D 海面天際完全無縫疊融
    float edgeFade = smoothstep(0.0, 0.14, vUv.y) * (1.0 - smoothstep(0.86, 1.0, vUv.y));
    gl_FragColor = vec4(col, uOpacity * edgeFade);
  }
`;

// =========================================================================
// 4. 程式手繪立體雲帶貼圖（高速飛掠鏡頭兩側的宣紙水墨飛雲）
// =========================================================================

function createInkCloudTexture() {
  const w = 512;
  const h = 192;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  g.clearRect(0, 0, w, h);

  // 多團柔焦筆觸疊出長條流雲（上亮宣白、下緣極淡青灰）
  const puffs = [
    { x: 0.22, y: 0.54, rx: 0.18, ry: 0.30, a: 0.42 },
    { x: 0.38, y: 0.46, rx: 0.24, ry: 0.38, a: 0.55 },
    { x: 0.55, y: 0.50, rx: 0.26, ry: 0.36, a: 0.58 },
    { x: 0.72, y: 0.54, rx: 0.20, ry: 0.30, a: 0.44 },
    { x: 0.46, y: 0.62, rx: 0.32, ry: 0.24, a: 0.30 },
  ];
  for (const p of puffs) {
    const cx = p.x * w;
    const cy = p.y * h;
    const r = p.rx * w;
    g.save();
    g.translate(cx, cy);
    g.scale(1, p.ry / p.rx);
    const grad = g.createRadialGradient(0, -r * 0.18, r * 0.05, 0, 0, r);
    grad.addColorStop(0, `rgba(252, 250, 245, ${Math.min(0.95, p.a * 1.35)})`);
    grad.addColorStop(0.48, `rgba(222, 230, 232, ${p.a * 0.92})`);
    grad.addColorStop(0.78, `rgba(164, 178, 184, ${p.a * 0.48})`);
    grad.addColorStop(1, 'rgba(164, 178, 184, 0)');
    g.fillStyle = grad;
    g.beginPath();
    g.arc(0, 0, r, 0, Math.PI * 2);
    g.fill();
    g.restore();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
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

    // 8 組隨海浪一同向後奔湧的水擊波環
    this.wakes = Array.from({ length: 8 }, () => ({ x: 0, z: -20, age: 20, strength: 0 }));
    this.wakeCursor = 0;

    this._buildSkyHorizonDome();
    this._buildEndlessOceanPlane();
    this._buildDeparturePanorama();
    this._buildPassingCloudBanks();
    this._buildWindStreaks();
  }

  _buildSkyHorizonDome() {
    // 閉合 360° 全天穹球體：即使動態廣角展開至 62° 且大鵬大幅壓坡仰衝，蒼穹頂端亦完全無接縫！
    const geo = new THREE.SphereGeometry(240, 48, 24);
    geo.scale(-1, 1, 1);

    this.skyMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uOpacity: { value: 0 },
        uTravelZ: { value: 0 },
        uHeading: { value: 0 },
        uMistColor: { value: new THREE.Color(0.925, 0.933, 0.929) },
        uInkColor: { value: new THREE.Color(0.15, 0.18, 0.20) },
      },
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      transparent: true,
      depthWrite: false,
      side: THREE.FrontSide,
    });

    this.skyDome = new THREE.Mesh(geo, this.skyMat);
    this.skyDome.position.set(0, 0, 0);
    this.skyDome.renderOrder = -30;
    this.root.add(this.skyDome);
  }

  _buildEndlessOceanPlane() {
    const geo = new THREE.PlaneGeometry(520, 440, 1, 1);
    geo.rotateX(-Math.PI / 2);

    this.oceanMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uOpacity: { value: 0 },
        uTravel: { value: new THREE.Vector2(0, 0) },
        uSpeedNorm: { value: 0.6 },
        uSound: { value: 0 },
        uMistColor: { value: new THREE.Color(0.925, 0.933, 0.929) },
        uInkColor: { value: new THREE.Color(0.15, 0.18, 0.20) },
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
    // 離岸瞬間的連貫水鄉海岸長卷：隨大鵬高速衝出港口，順勢向後退遠溶入雲水！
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
    this.departMesh.renderOrder = -16;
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

  _buildPassingCloudBanks() {
    const tex = createInkCloudTexture();
    const planeGeo = new THREE.PlaneGeometry(1, 1);
    this.clouds = [];

    // 16 層立體飛雲帶：分佈於左右開闊天際與高低雲層，留出中央視線走廊讓大鵬威儀毫無遮擋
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
        baseAlpha: isHigh ? 0.42 : 0.54,
      });
    }
  }

  _buildWindStreaks() {
    // 72 條極致細雅的水墨流風氣線：自遠海向鏡頭高速疾掠，瞬間點燃御風九萬里的速度張力！
    const count = 72;
    this.windData = [];
    const positions = new Float32Array(count * 2 * 3);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));

    for (let i = 0; i < count; i++) {
      // 避開正中心小範圍，集中於畫面中外側流過營造強烈速度隧道感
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

  /**
   * 於大鵬掠水或點擊海面處激起隨海浪向後奔湧的水擊波環
   */
  addRippleAtWorld(worldX, worldZ, _cameraPos, strength = 1.25) {
    const w = this.wakes[this.wakeCursor];
    this.wakeCursor = (this.wakeCursor + 1) % this.wakes.length;
    w.x = worldX;
    w.z = worldZ;
    w.age = 0.02;
    w.strength = clamp(strength, 0.3, 1.8);
  }

  update({
    dt,
    oceanProgress = 0,
    departureBlend = 0, // 1 = 剛離岸可見村莊海灣長卷, 0 = 已衝入無盡遠海
    forwardSpeed = 24,  // 大鵬向前高速飛行速度 (units/s)
    lateralSpeed = 0,   // 大鵬側向壓坡切風橫移速度 (units/s)
    headingRad = 0,     // 大鵬與相機當前朝向偏航
    soundLevel = 0,
    mistColor,
    inkColor,
    pengWorldPos = null,
    cameraPos = null,
  }) {
    this.time += dt;
    const op = clamp((oceanProgress - 0.05) / 0.68, 0, 1);
    this.opacity = op * op * (3 - 2 * op);
    this.root.visible = this.opacity > 0.005;
    if (!this.root.visible) return;

    // 1. 累積虛擬海洋前進與側移里程（讓海浪、雲氣、遠山全數朝「大鵬飛行的反方向」一致奔退！）
    const activeSpeed = forwardSpeed * this.opacity;
    this.travelZ += activeSpeed * dt;
    this.travelX += lateralSpeed * this.opacity * dt;

    const camX = cameraPos ? cameraPos.x : 0;
    const camY = cameraPos ? cameraPos.y : 2.0;
    const camZ = cameraPos ? cameraPos.z : 10;

    // 閉合天穹球緊貼相機中心、無盡海面緊貼水平中心，實現真正無死角無限大洋
    this.skyDome.position.set(camX, camY, camZ);
    this.oceanMesh.position.set(camX, this.waterY, camZ - 75);

    this.skyMat.uniforms.uTime.value = this.time;
    this.skyMat.uniforms.uOpacity.value = this.opacity;
    this.skyMat.uniforms.uTravelZ.value = this.travelZ;
    this.skyMat.uniforms.uHeading.value = headingRad;
    this.skyMat.uniforms.uMistColor.value.copy(mistColor);
    this.skyMat.uniforms.uInkColor.value.copy(inkColor);

    this.oceanMat.uniforms.uTime.value = this.time;
    this.oceanMat.uniforms.uOpacity.value = this.opacity;
    this.oceanMat.uniforms.uTravel.value.set(this.travelX, this.travelZ);
    this.oceanMat.uniforms.uSpeedNorm.value = clamp((activeSpeed - 14) / 26, 0, 1.5);
    this.oceanMat.uniforms.uSound.value = soundLevel;
    this.oceanMat.uniforms.uMistColor.value.copy(mistColor);
    this.oceanMat.uniforms.uInkColor.value.copy(inkColor);
    if (cameraPos) this.oceanMat.uniforms.uCamPos.value.copy(cameraPos);

    if (pengWorldPos) {
      this.oceanMat.uniforms.uPengWorldXZ.value.set(pengWorldPos.x, pengWorldPos.z);
      this.oceanMat.uniforms.uPengAlt.value = Math.max(0.2, pengWorldPos.y - this.waterY);
    }

    // 2. 更新隨海浪向後高速奔退的水擊波環（z 隨 activeSpeed 向 +Z 疾退！）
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

    // 3. 離岸水鄉長卷：隨 departureBlend 優雅向後拉遠並淡出至海天雲霧中（出海不突兀、離岸有真實空間推進感！）
    const depVis = clamp(departureBlend, 0, 1) * this.opacity;
    this.departMesh.visible = depVis > 0.01;
    if (this.departMesh.visible) {
      const recede = 1.0 - clamp(departureBlend, 0, 1);
      // 村莊海岸線隨大鵬前衝而向後下方滑退，營造「飛離水鄉、天海豁然開朗」的震撼推進感！
      this.departMesh.position.set(camX * 0.4, 2.0 - recede * 11.5, camZ + recede * 22.0);
      this.departMat.uniforms.uOpacity.value = depVis;
      this.departMat.uniforms.uMistWash.value = recede;
      this.departMat.uniforms.uMistColor.value.copy(mistColor);
    }

    // 4. 多層立體飛雲帶：由遠海 (-Z) 朝鏡頭 (+Z) 持續高速掠過，並隨轉彎反向橫移！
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
      // 進場遠淡、臨近鏡頭柔隱，絕不突兀彈出
      const distAhead = camZ - c.z;
      const farFade = clamp((170 - distAhead) / 55, 0, 1);
      const nearFade = clamp((distAhead - 2) / 18, 0, 1);
      c.mat.opacity = c.baseAlpha * cloudFade * farFade * nearFade;
    }

    // 5. 高速流風氣線：沿飛行反方向由遠海直穿鏡頭兩側（俯衝加速時更清晰俐落！）
    const speedFactor = clamp((activeSpeed - 12) / 26, 0, 1.35);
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
