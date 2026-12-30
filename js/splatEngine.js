// 雙層高斯潑濺渲染引擎：支援 360° 四段無縫融合、優先載入開場段落、智慧按需重繪、動態解析度調控與 GPU 聲動粒子浮動
import * as THREE from 'three';
import { SparkRenderer, SplatMesh, dyno } from '@sparkjsdev/spark';
import { place, pick } from './camera.js';

const CLEAR_COLOR = 0xe9eaea;
const _tmpVecA = new THREE.Vector3();
const _tmpVecB = new THREE.Vector3();
const _tmpRayOrigin = new THREE.Vector3();
const _tmpRayDir = new THREE.Vector3();

// 取自原始場景 PLY 的真實 3D 高斯潑濺漁船配置（boat_a 取自 scene360_1，boat_b 取自 scene360_3）
const REAL_BOAT_SPECS = [
  {
    id: 'boatA',
    file: 'boat_a.ply',
    // 同步於 seg 0（寒江孤舟 32°）與 seg 1（遠岫雲開 -25°），跨 17° 交界完全對齊不重影
    segments: [0, 1],
    basePos: [0.514, -0.72, -7.911],
    axis: [0.85, 0, -0.53],
    crossAxis: [0.53, 0, 0.85],
    range: [-1.55, 1.65],
    startS: 0.0,
    baseYaw: 0,
    scale: 1.0,
    speed: 0.28,
    dir: -1,
  },
  {
    id: 'boatB',
    file: 'boat_b.ply',
    // 取自 seg 2（幽谷嵐影 -117°）原始大漁船，沿前方開闊湖道緩緩划行至畫幅中景
    segments: [2],
    basePos: [-2.917, -0.479, -5.463],
    axis: [0.45, 0, -0.89],
    crossAxis: [-0.89, 0, -0.45],
    range: [-0.25, 2.35],
    startS: 0.45,
    baseYaw: 0,
    scale: 1.0,
    speed: 0.25,
    dir: 1,
  },
];

export class SplatEngine {
  constructor(container, options = {}) {
    this.container = container;
    this.boatContainer = options.boatContainer || container;
    this.modelsBase = options.modelsBase || './assets/models/';
    this.isFull360 = options.full360 !== false;
    this.sceneData = null;
    this.segments = [];
    this.layers = [];
    this.readySegments = new Set();
    this.segmentProgress = new Map();
    this.segmentBytes = [11.5e6, 13.8e6, 7.8e6, 13.7e6];
    this.onProgress = options.onProgress || (() => {});
    this.onInitialReady = options.onInitialReady || (() => {});
    this.onAllReady = options.onAllReady || (() => {});
    this.onError = options.onError || (() => {});

    this.lastPicked = { views: [], mist: 0, yaw: -250, pendingSegment: false };
    this.isMobile = /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent);
    this.isSoftwareWebGL = false;
    this.qualityScale = this.isMobile ? 1.15 : 1.5;

    // GPU 高斯潑濺顆粒聲動浮動 ＋ 聆風遠山邊緣微粒擾動 ＋ 俯瞰針刺收斂 ＋ 近距觀看點雲微縮提銳
    this.particleFloatEnabled = false;
    this.particleFloatAmt = 0; // 0..1 「聲擾」整幅山水粒子化過渡
    this.mtnEdgeAmt = 0;       // 0..1 「聆風」遠山邊緣高斯潑濺微粒化過渡
    this.overlookAmt = 0;      // 0..1 依抬升／俯視／拉遠離軸幅度平滑驅動針狀點雲收斂
    this._appliedOverlookAmt = 0;
    this._lastOverlookGenTimestamp = 0;
    this.closeupAmt = 0;       // 0..1 依近距離推進幅度平滑驅動近距點雲微縮提銳與貼臉雜點淡出
    this._appliedCloseupAmt = 0;
    this._appliedCamPos = new THREE.Vector3(NaN, NaN, NaN);
    this.gpuFloatSupported = true;
    this._modifiersAttached = false;
    this._floatClock = 0;
    this._floatEnv = { lvl: 0, bass: 0, high: 0 };
    this._lastFloatGenTimestamp = 0;
    this._lastRenderMs = 16;

    // 原始場景提取之 3D 實體漁船狀態
    this.boats = this._initBoatStates();
    this.boatClock = 0;
    this._lastSwBoatDrawMs = 0;

    // 智慧按需重繪狀態（僅軟體算圖啟用節流，實體顯卡比照原廠範例逐幀渲染並監聽 Spark onDirty 確保非同步排序完整落盤）
    this._lastState = { yaw: NaN, pitch: NaN, push: NaN, strafe: 0, elevate: 0, zoomMul: 1, w: 0, h: 0 };
    this._settleFrames = 12;
    this._slowFrameStreak = 0;
    this._lastRenderTimestamp = 0;
  }

  _initBoatStates() {
    return REAL_BOAT_SPECS.map((spec, idx) => {
      const s = spec.startS || 0;
      const wx = spec.basePos[0] + spec.axis[0] * s;
      const wy = spec.basePos[1];
      const wz = spec.basePos[2] + spec.axis[2] * s;
      return {
        ...spec,
        s,
        c: 0,
        targetS: null,
        targetC: null,
        pauseTimer: 0,
        oarPhase: idx * 2.1,
        prevOarDip: false,
        oarDipPulse: false,
        worldPos: new THREE.Vector3(wx, wy, wz),
        prevWorldPos: new THREE.Vector3(wx, wy, wz),
        rotY: spec.baseYaw,
        rotX: 0,
        rotZ: 0,
        instances: [], // { segment, layerIdx, pivot, mesh, ready }
      };
    });
  }

  setParticleFloat(enabled) {
    this.particleFloatEnabled = Boolean(enabled);
    this._lastFloatGenTimestamp = 0; // 立即響應開關切換
    if (this.particleFloatEnabled && this.gpuFloatSupported) {
      this._syncMeshFloatModifiers(true);
    }
    this.markDirty(this.isSoftwareWebGL ? 3 : 12);
  }

  _createLayerFloatUniforms() {
    return {
      amt: dyno.dynoFloat(0),
      mtnEdge: dyno.dynoFloat(0),
      lvl: dyno.dynoFloat(0),
      bass: dyno.dynoFloat(0),
      high: dyno.dynoFloat(0),
      t: dyno.dynoFloat(0),
      windX: dyno.dynoFloat(0),
      windY: dyno.dynoFloat(0),
      windSpd: dyno.dynoFloat(0),
      overlook: dyno.dynoFloat(0),
      closeup: dyno.dynoFloat(0),
      camX: dyno.dynoFloat(0),
      camY: dyno.dynoFloat(0),
      camZ: dyno.dynoFloat(0),
    };
  }

  _createSoundFloatModifier(u) {
    return dyno.dynoBlock(
      { gsplat: dyno.Gsplat },
      { gsplat: dyno.Gsplat },
      ({ gsplat }) => {
        const mod = new dyno.Dyno({
          inTypes: {
            gsplat: dyno.Gsplat,
            amt: 'float',
            mtnEdge: 'float',
            lvl: 'float',
            bass: 'float',
            high: 'float',
            t: 'float',
            windX: 'float',
            windY: 'float',
            windSpd: 'float',
            overlook: 'float',
            closeup: 'float',
            camX: 'float',
            camY: 'float',
            camZ: 'float',
          },
          outTypes: { gsplat: dyno.Gsplat },
          globals: () => [dyno.defineGsplat],
          inputs: {
            gsplat,
            amt: u.amt,
            mtnEdge: u.mtnEdge,
            lvl: u.lvl,
            bass: u.bass,
            high: u.high,
            t: u.t,
            windX: u.windX,
            windY: u.windY,
            windSpd: u.windSpd,
            overlook: u.overlook,
            closeup: u.closeup,
            camX: u.camX,
            camY: u.camY,
            camZ: u.camZ,
          },
          statements: ({ inputs, outputs }) => [
            `${outputs.gsplat} = ${inputs.gsplat};`,
            `vec3 camLocal = vec3(${inputs.camX}, -${inputs.camY}, -${inputs.camZ});`,
            // A) 俯瞰／離軸屋頂結構保護：將沿原始平視光線極度拉長的針狀高斯基元收斂為整齊瓦片，並淡化巨大深度拉絲浮渣
            `float ov = clamp(${inputs.overlook}, 0.0, 1.0);`,
            `if (isGsplatActive(${outputs.gsplat}.flags) && ov > 0.01) {`,
            `  vec3 sc = ${outputs.gsplat}.scales;`,
            `  float smin = min(sc.x, min(sc.y, sc.z));`,
            `  float smax = max(sc.x, max(sc.y, sc.z));`,
            `  float smid = sc.x + sc.y + sc.z - smin - smax;`,
            `  float needle = smax / max(smid, 0.0005);`,
            `  if (needle > 2.4) {`,
            `    float targetRatio = mix(needle, 2.15, ov);`,
            `    float shrink = min(1.0, max(smid * targetRatio, 0.001) / max(smax, 0.0005));`,
            `    if (sc.x >= sc.y && sc.x >= sc.z) sc.x *= shrink;`,
            `    else if (sc.y >= sc.x && sc.y >= sc.z) sc.y *= shrink;`,
            `    else sc.z *= shrink;`,
            `    ${outputs.gsplat}.scales = sc;`,
            `  }`,
            `  float hugeSpike = smoothstep(4.2, 9.5, needle) * smoothstep(0.28, 1.15, smax);`,
            `  if (hugeSpike > 0.01) {`,
            `    ${outputs.gsplat}.rgba.a *= mix(1.0, 0.16, hugeSpike * ov);`,
            `  }`,
            `}`,
            // B) 近距離觀看點雲微縮提銳 ＋ 極近貼臉模糊雜點柔焦淡出（不增加額外貼圖或通道，一般電腦亦流暢）
            `float cu = clamp(${inputs.closeup}, 0.0, 1.0);`,
            `if (isGsplatActive(${outputs.gsplat}.flags) && cu > 0.01) {`,
            `  float dCamCu = length(${outputs.gsplat}.center - camLocal);`,
            `  float nearLensFade = smoothstep(0.42, 1.32, dCamCu);`,
            `  ${outputs.gsplat}.rgba.a *= mix(1.0, nearLensFade, cu);`,
            `  float closeBand = (1.0 - smoothstep(1.8, 6.2, dCamCu)) * smoothstep(0.55, 1.35, dCamCu);`,
            `  if (closeBand > 0.01) {`,
            `    vec3 sc = ${outputs.gsplat}.scales;`,
            `    float smax = max(sc.x, max(sc.y, sc.z));`,
            `    float puffy = smoothstep(0.06, 0.24, smax);`,
            `    float tighten = mix(1.0, 0.84 - puffy * 0.10, closeBand * cu);`,
            `    ${outputs.gsplat}.scales = sc * tighten;`,
            `    ${outputs.gsplat}.rgba.a = min(1.0, ${outputs.gsplat}.rgba.a * mix(1.0, 1.15, closeBand * cu));`,
            `  }`,
            `}`,
            // C1) 「聆風」遠山高斯潑濺邊緣顆粒子擾動：僅作用於遠山峰稜與霧邊（近景村舍、屋瓦與水面維持完全清晰穩定！）
            `float soundDrive = clamp(${inputs.lvl} * 1.45 + ${inputs.bass} * 0.95 + ${inputs.high} * 0.65, 0.0, 1.85);`,
            `float windDrive = clamp(soundDrive * 0.72 + ${inputs.windSpd} * 0.65, 0.0, 1.85);`,
            `float edgeAmt = ${inputs.mtnEdge} * windDrive;`,
            `if (isGsplatActive(${outputs.gsplat}.flags) && edgeAmt > 0.008) {`,
            `  vec3 p = ${outputs.gsplat}.center;`,
            `  float dCamM = length(p - camLocal);`,
            `  float rXZ = length(p.xz);`,
            `  float farMask = smoothstep(11.0, 19.0, dCamM);`,
            `  float elev = -p.y / max(1.0, rXZ);`,
            `  float ridgeMask = smoothstep(0.08, 0.23, elev);`,
            `  if (farMask * ridgeMask > 0.01) {`,
            `    float luma = dot(${outputs.gsplat}.rgba.rgb, vec3(0.299, 0.587, 0.114));`,
            `    float softAlphaEdge = 1.0 - smoothstep(0.26, 0.86, ${outputs.gsplat}.rgba.a);`,
            `    float crestRim = smoothstep(0.18, 0.36, elev);`,
            `    float inkEdge = smoothstep(0.26, 0.74, luma) * (1.0 - smoothstep(0.86, 0.97, luma));`,
            `    float edgeWeight = clamp(softAlphaEdge * 0.92 + crestRim * 0.82 + inkEdge * 0.45, 0.0, 1.0);`,
            `    float mtnMask = farMask * ridgeMask * edgeWeight;`,
            `    if (mtnMask > 0.015) {`,
            `      float h = fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453);`,
            `      float h2 = fract(h * 19.371 + 0.17);`,
            `      float ph = ${inputs.t} * (1.65 + ${inputs.high} * 2.2) + h * 6.28318;`,
            // 與 360° 山谷煙霧完全一致的切線螢幕風向（tangXZ 恆指向鏡頭右側，360° 皆同向隨風飄散！）
            `      vec2 tangXZ = normalize(vec2(p.z, -p.x) + vec2(0.0001));`,
            `      float distScale = 0.22 + dCamM * 0.024;`,
            `      float grainLift = (0.35 + 0.65 * h) * edgeAmt * mtnMask;`,
            `      float lateral = (${inputs.windX} * (0.75 + 0.85 * h) + sin(ph + p.y * 0.32) * 0.45) * grainLift * distScale;`,
            `      float vertical = (-(0.32 + ${inputs.windY} * 0.75 + abs(sin(ph * 0.82 + h2 * 6.28318)) * 0.68)) * grainLift * distScale;`,
            `      float radialCurl = cos(ph * 0.9 + p.x * 0.25) * 0.28 * grainLift * distScale;`,
            `      vec2 radXZ = normalize(p.xz + vec2(0.0001));`,
            `      ${outputs.gsplat}.center = p + vec3(tangXZ.x * lateral + radXZ.x * radialCurl, vertical, tangXZ.y * lateral + radXZ.y * radialCurl);`,
            // 遠山邊緣潑濺微縮化作細膩墨煙顆粒，讓山巒輪廓如水墨被風吹出細粒煙韻！
            `      float shrink = mix(1.0, 0.42 + h2 * 0.30, clamp(grainLift * 1.15, 0.0, 1.0));`,
            `      ${outputs.gsplat}.scales = ${outputs.gsplat}.scales * shrink;`,
            `      ${outputs.gsplat}.rgba.a *= mix(1.0, 0.72 + 0.28 * h2, clamp(grainLift * 0.75, 0.0, 0.65));`,
            `    }`,
            `  }`,
            `}`,
            // C2) 「聲擾」全幅山水顆粒浮動：僅於使用者主動開啟「聲擾」開關且有麥克風聲音時生效
            `float effAmt = ${inputs.amt} * soundDrive;`,
            `if (isGsplatActive(${outputs.gsplat}.flags) && effAmt > 0.004) {`,
            `  vec3 p = ${outputs.gsplat}.center;`,
            `  float h = fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453);`,
            `  float h2 = fract(h * 19.371 + 0.17);`,
            `  float phase = ${inputs.t} * (1.45 + ${inputs.high} * 2.4);`,
            `  vec3 wave = vec3(`,
            `    sin(phase + p.y * 0.45 + p.z * 0.28) * 0.85,`,
            `    -(0.35 + 0.65 * sin(phase * 0.82 + p.x * 0.36 + p.z * 0.24)) * 1.25,`,
            `    cos(phase * 0.9 + p.x * 0.32 - p.y * 0.28) * 0.72`,
            `  );`,
            `  vec3 scatter = vec3(`,
            `    sin(phase * 1.35 + h * 6.28318) * 0.72,`,
            `    -(abs(sin(phase * 0.95 + h2 * 6.28318)) * 1.15),`,
            `    cos(phase * 1.25 + h * 6.28318) * 0.65`,
            `  );`,
            `  float amp = effAmt * (0.045 + h * 0.22);`,
            `  ${outputs.gsplat}.center = p + (wave * 0.58 + scatter * 0.42) * amp;`,
            `  float scPulse = 1.0 - clamp(effAmt, 0.0, 1.2) * (0.18 + 0.26 * h);`,
            `  ${outputs.gsplat}.scales = ${outputs.gsplat}.scales * max(0.48, scPulse);`,
            `}`,
          ],
        });
        return { gsplat: mod.outputs.gsplat };
      }
    );
  }

  _syncMeshFloatModifiers(attach) {
    if (this._modifiersAttached === attach) return;
    this._modifiersAttached = attach;
    const resetUniforms = (u) => {
      u.amt.value = 0;
      u.mtnEdge.value = 0;
      u.lvl.value = 0;
      u.bass.value = 0;
      u.high.value = 0;
      u.windX.value = 0;
      u.windY.value = 0;
      u.windSpd.value = 0;
      u.overlook.value = 0;
      u.closeup.value = 0;
    };
    for (const layer of this.layers) {
      if (!attach) resetUniforms(layer.floatUniforms);
      for (const k in layer.meshes) {
        const mesh = layer.meshes[k];
        mesh.objectModifier = attach ? this._createSoundFloatModifier(layer.floatUniforms) : undefined;
        mesh.updateGenerator();
        // 僅立刻重建當前畫面可見段落，隱藏段落標記待旋轉進入視野再延遲重建，避免開啟「聲擾」瞬間卡頓並干擾音訊緩衝！
        if (mesh.visible) {
          mesh.updateVersion();
          mesh._needsModVersion = false;
        } else {
          mesh._needsModVersion = true;
        }
      }
    }
    if (this.boatLayer?.floatUniforms) {
      if (!attach) resetUniforms(this.boatLayer.floatUniforms);
      for (const b of this.boats) {
        for (const inst of b.instances) {
          inst.mesh.objectModifier = attach
            ? this._createSoundFloatModifier(this.boatLayer.floatUniforms)
            : undefined;
          inst.mesh.updateGenerator();
          if (inst.pivot.visible) {
            inst.mesh.updateVersion();
            inst.mesh._needsModVersion = false;
          } else {
            inst.mesh._needsModVersion = true;
          }
        }
      }
    }
    this.markDirty(this.isSoftwareWebGL ? 3 : 12);
  }

  _probeSoftwareWebGL() {
    try {
      const c = document.createElement('canvas');
      c.width = 1;
      c.height = 1;
      const gl = c.getContext('webgl2') || c.getContext('webgl');
      if (!gl) return false;
      const isSw = this._detectSoftwareRenderer(gl);
      const lose = gl.getExtension('WEBGL_lose_context');
      if (lose) lose.loseContext();
      return isSw;
    } catch {
      return false;
    }
  }

  _detectSoftwareRenderer(gl) {
    try {
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      if (!dbg) return false;
      const rendererStr = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '');
      return /swiftshader|llvmpipe|softpipe|software|mesa offscreen|subzero/i.test(rendererStr);
    } catch {
      return false;
    }
  }

  async init(initialYaw = -250) {
    const res = await fetch(this.modelsBase + 'camera.json');
    if (!res.ok) throw new Error(`無法載入鏡頭設定檔 (${res.status})`);
    const json = await res.json();
    this.sceneData = this.isFull360 ? json.full360 : json.single;
    this.segments = this.isFull360 ? this.sceneData.segments : [this.sceneData];

    // 先行偵測是否為軟體 WebGL，讓實體顯卡使用與原廠範例完全一致的零拷貝交換鏈與逐幀渲染
    if (this._probeSoftwareWebGL()) {
      this.isSoftwareWebGL = true;
      this.gpuFloatSupported = false;
      this.qualityScale = 0.65;
    }

    // 建立雙層 WebGLRenderer（偶數段在下層，奇數段在上層，各自獨立鏡頭後以透明度融合）
    const layerCount = this.isFull360 ? 2 : 1;
    for (let i = 0; i < layerCount; i++) {
      const renderer = new THREE.WebGLRenderer({
        antialias: false,
        alpha: false,
        powerPreference: 'high-performance',
        preserveDrawingBuffer: this.isSoftwareWebGL,
      });
      if (i === 0 && !this.isSoftwareWebGL && this._detectSoftwareRenderer(renderer.getContext())) {
        this.isSoftwareWebGL = true;
        this.gpuFloatSupported = false;
        this.qualityScale = 0.65;
      }
      renderer.setClearColor(CLEAR_COLOR);
      renderer.domElement.className = `splat-canvas splat-layer-${i}`;
      renderer.domElement.style.visibility = 'hidden';
      renderer.domElement.style.opacity = i === 0 ? '1' : '0';
      this.container.appendChild(renderer.domElement);

      const world = new THREE.Scene();
      // 監聽 Spark 非同步排序完成回呼（onDirty），確保 24 萬顆高斯點排序落盤後立即重繪，杜絕屋頂深度錯序
      const spark = new SparkRenderer({
        renderer,
        onDirty: () => this.markDirty(this.isSoftwareWebGL ? 1 : 6),
      });
      world.add(spark);

      this.layers.push({
        renderer,
        world,
        spark,
        camera: new THREE.PerspectiveCamera(),
        meshes: {},
        floatUniforms: this._createLayerFloatUniforms(),
      });
    }

    // 建立獨立的透明 3D 漁船專屬畫布（僅渲染 ~1,100 顆真實漁船點雲，220 倍輕量且絕不觸發背景 24 萬顆靜態山水重建）
    const boatRenderer = new THREE.WebGLRenderer({
      antialias: false,
      alpha: true,
      premultipliedAlpha: true,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: this.isSoftwareWebGL,
    });
    boatRenderer.setClearColor(0x000000, 0);
    boatRenderer.domElement.className = 'splat-canvas splat-boat-layer';
    boatRenderer.domElement.style.pointerEvents = 'none';
    boatRenderer.domElement.style.visibility = 'hidden';
    boatRenderer.domElement.style.opacity = '1';
    this.boatContainer.appendChild(boatRenderer.domElement);

    const boatWorld = new THREE.Scene();
    const boatSpark = new SparkRenderer({ renderer: boatRenderer });
    boatWorld.add(boatSpark);

    this.boatLayer = {
      renderer: boatRenderer,
      world: boatWorld,
      spark: boatSpark,
      camera: new THREE.PerspectiveCamera(),
      floatUniforms: this._createLayerFloatUniforms(),
    };

    this.resize();

    // 決定優先載入的開場段落，其餘段落按鄰近順序在背景錯開載入
    const initialPick = this.isFull360
      ? pick(this.sceneData, initialYaw)
      : { views: [{ segment: 0, yaw: initialYaw, weight: 1 }], mist: 0, yaw: initialYaw };

    const primaryIdx = initialPick.views[0]?.segment ?? 0;
    const loadOrder = [primaryIdx];
    for (let offset = 1; offset < this.segments.length; offset++) {
      const nextA = (primaryIdx + offset) % this.segments.length;
      if (!loadOrder.includes(nextA)) loadOrder.push(nextA);
    }

    // 1. 先載入開場段（讓使用者最快入畫）
    await this._loadSegment(primaryIdx, true);
    this.markDirty(this.isSoftwareWebGL ? 4 : 24);
    this.onInitialReady({ primaryIdx, total: this.segments.length });

    // 2. 背景依序載入其餘段落（每段之間讓出事件迴圈，確保介面隨時流暢可點擊）
    this._loadRemainingInBackground(loadOrder.slice(1));

    return this.sceneData;
  }

  async _loadRemainingInBackground(indices) {
    const pauseMs = this.isSoftwareWebGL ? 900 : 280;
    for (const idx of indices) {
      await new Promise((r) => setTimeout(r, pauseMs));
      try {
        await this._loadSegment(idx, false);
        if (this.lastPicked.views.some((v) => v.segment === idx)) {
          this.markDirty(this.isSoftwareWebGL ? 3 : 16);
        }
      } catch (err) {
        console.error(`段落 ${idx + 1} 載入失敗:`, err);
        this.onError(err, idx);
      }
    }
    this.onAllReady({ total: this.segments.length });
  }

  async _loadSegment(k, isPrimary) {
    const seg = this.segments[k];
    const url = this.modelsBase + seg.file;
    this.segmentProgress.set(k, 0);

    const layer = this.layers[k % this.layers.length];
    const meshOpts = {
      url,
      onProgress: (evt) => {
        const total =
          evt.lengthComputable && evt.total > 0 ? evt.total : this.segmentBytes[k] || 12e6;
        const ratio = Math.min(0.95, evt.loaded / total);
        this.segmentProgress.set(k, ratio);
        this._emitProgress(isPrimary, k);
      },
    };
    if (this._modifiersAttached) {
      meshOpts.objectModifier = this._createSoundFloatModifier(layer.floatUniforms);
    }
    const mesh = new SplatMesh(meshOpts);

    // 模型座標為 OpenCV (x 右、y 下、z 前)，繞 x 軸翻轉 180° 對齊 Three.js
    mesh.rotation.x = Math.PI;
    mesh.visible = false;

    layer.world.add(mesh);
    layer.meshes[k] = mesh;

    // 同步載入屬於此段落的真實 3D 場景漁船（僅 ~65KB，零等待延遲）
    const boatPromise = this._loadSegmentBoats(k, layer);

    await Promise.all([mesh.initialized, boatPromise]);
    this.segmentProgress.set(k, 1);
    this.readySegments.add(k);
    this._emitProgress(isPrimary, k);
  }

  async _loadSegmentBoats(k) {
    if (!this.boatLayer) return;
    const matching = this.boats.filter((b) => b.segments.includes(k));
    if (!matching.length) return;

    await Promise.all(
      matching.map(async (boat) => {
        if (boat.loadPromise) return boat.loadPromise;
        boat.loadPromise = (async () => {
          try {
            const pivot = new THREE.Group();
            pivot.position.copy(boat.worldPos);
            pivot.rotation.set(boat.rotX, boat.rotY, boat.rotZ, 'YXZ');
            pivot.scale.setScalar(boat.scale);
            pivot.visible = false;

            const boatMesh = new SplatMesh({ url: this.modelsBase + boat.file });
            boatMesh.rotation.x = Math.PI;
            pivot.add(boatMesh);
            this.boatLayer.world.add(pivot);

            const inst = { pivot, mesh: boatMesh, ready: false };
            boat.instances.push(inst);

            await boatMesh.initialized;
            inst.ready = true;
          } catch (err) {
            console.warn(`3D 漁船 ${boat.id} 載入失敗:`, err);
          }
        })();
        return boat.loadPromise;
      })
    );
  }

  _updateRealBoats(dt, sound, pushTransforms = true) {
    const snd = sound || { level: 0, bass: 0, mid: 0, high: 0 };
    this.boatClock += dt;
    const t = this.boatClock;

    for (let i = 0; i < this.boats.length; i++) {
      const b = this.boats[i];
      b.prevWorldPos.copy(b.worldPos);
      b.oarDipPulse = false;

      // 搖櫓節奏（約每 2.6 秒一槳，入水瞬間帶來細微滑行加速與水面漣漪）
      const guiding = b.targetS !== null;
      const strokeRate = guiding ? 3.1 : 2.25 + (snd.level || 0) * 0.45;
      b.oarPhase += dt * strokeRate;
      const oarSin = Math.sin(b.oarPhase);
      const strokePulse = 0.66 + Math.max(0, oarSin) * 0.68;

      const oarInWater = oarSin > 0.58;
      if (oarInWater && !b.prevOarDip) {
        b.oarDipPulse = true;
      }
      b.prevOarDip = oarInWater;

      if (guiding) {
        const ds = b.targetS - b.s;
        const dc = (b.targetC ?? 0) - b.c;
        const dist = Math.hypot(ds, dc);
        if (dist < 0.05) {
          b.targetS = null;
          b.targetC = null;
          b.pauseTimer = 1.6;
        } else {
          const spd = b.speed * 1.9 * strokePulse;
          const step = Math.min(dist, spd * dt);
          b.s += (ds / dist) * step;
          b.c += (dc / dist) * step * 0.65;
          if (Math.abs(ds) > 0.04) b.dir = ds > 0 ? 1 : -1;
        }
      } else if (b.pauseTimer > 0) {
        b.pauseTimer = Math.max(0, b.pauseTimer - dt);
      } else {
        const step = b.speed * strokePulse * dt * b.dir;
        b.s += step;
        // 緩緩於湖道中段優雅停頓再折返，永遠保持真實 3D 船體的自然律動
        if (b.s >= b.range[1]) {
          b.s = b.range[1];
          b.dir = -1;
          b.pauseTimer = 1.8;
        } else if (b.s <= b.range[0]) {
          b.s = b.range[0];
          b.dir = 1;
          b.pauseTimer = 1.8;
        }
        const targetC = Math.sin(t * 0.24 + i * 1.7) * 0.2;
        b.c += (targetC - b.c) * (1 - Math.exp(-dt * 1.2));
      }

      // 隨樂音低頻與水波產生自然浮沉與微幅船身搖曳
      const bobY =
        Math.sin(t * 1.9 + i * 1.4) * (0.014 + (snd.bass || 0) * 0.024) +
        Math.cos(b.oarPhase) * 0.007;

      b.worldPos.set(
        b.basePos[0] + b.axis[0] * b.s + b.crossAxis[0] * b.c,
        b.basePos[1] + bobY,
        b.basePos[2] + b.axis[2] * b.s + b.crossAxis[2] * b.c
      );

      // 溫柔船首偏航角（限制於 ±10° 內確保始終展現高斯潑濺最精細的實景船側，絕不翻出未重建背面）
      const targetYaw =
        b.baseYaw +
        b.dir * 0.075 +
        Math.sin(t * 0.42 + i * 2.1) * 0.055;
      b.rotY += (targetYaw - b.rotY) * (1 - Math.exp(-dt * 2.2));
      b.rotZ =
        Math.sin(t * 1.55 + i) * (0.018 + (snd.bass || 0) * 0.025) +
        oarSin * 0.014 * b.dir;
      b.rotX = Math.cos(t * 1.25 + i * 0.7) * (0.012 + (snd.mid || 0) * 0.014);

      if (pushTransforms) {
        for (const inst of b.instances) {
          inst.pivot.position.copy(b.worldPos);
          inst.pivot.rotation.set(b.rotX, b.rotY, b.rotZ, 'YXZ');
          inst.pivot.updateMatrixWorld(true);
        }
      }
    }
  }

  /**
   * 點水引舟：將使用者點擊的螢幕座標反投影到 3D 水面，引導該段真實 3D 場景漁船緩緩划往該處。
   */
  guideBoatAtScreen(clientX, clientY) {
    if (!this.lastPicked?.views?.length) return false;
    const primary = this.lastPicked.views.reduce(
      (best, v) => (!best || v.weight > best.weight ? v : best),
      null
    );
    if (!primary || !this.readySegments.has(primary.segment)) return false;

    const boat = this.boats.find((b) => b.segments.includes(primary.segment));
    const layer = this.layers[primary.segment % this.layers.length];
    if (!boat || !layer) return false;

    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    const ndcX = (clientX / w) * 2 - 1;
    const ndcY = -(clientY / h) * 2 + 1;

    _tmpRayOrigin.copy(layer.camera.position);
    _tmpRayDir.set(ndcX, ndcY, 0.5).unproject(layer.camera).sub(_tmpRayOrigin).normalize();

    // 與漁船所在的水平湖面 y = boat.basePos[1] 求交
    const planeY = boat.basePos[1];
    if (Math.abs(_tmpRayDir.y) < 1e-4) return false;
    const dist = (planeY - _tmpRayOrigin.y) / _tmpRayDir.y;
    if (dist <= 0.5 || dist > 35) return false;

    const hitX = _tmpRayOrigin.x + _tmpRayDir.x * dist;
    const hitZ = _tmpRayOrigin.z + _tmpRayDir.z * dist;

    const dx = hitX - boat.basePos[0];
    const dz = hitZ - boat.basePos[2];
    const rawS = dx * boat.axis[0] + dz * boat.axis[2];
    const rawC = dx * boat.crossAxis[0] + dz * boat.crossAxis[2];

    boat.targetS = Math.min(Math.max(rawS, boat.range[0]), boat.range[1]);
    boat.targetC = Math.min(Math.max(rawC, -0.55), 0.55);
    boat.pauseTimer = 0;
    this.markDirty(this.isSoftwareWebGL ? 3 : 12);
    return true;
  }

  /**
   * 取得當前畫面可見之真實 3D 漁船投影後的螢幕水線錨點，供繪製柔和尾波與點槳漣漪。
   */
  getVisibleBoatScreenAnchor() {
    if (!this.lastPicked?.views?.length) return null;
    const primary = this.lastPicked.views.reduce(
      (best, v) => (!best || v.weight > best.weight ? v : best),
      null
    );
    if (!primary || !this.readySegments.has(primary.segment)) return null;

    const boat = this.boats.find((b) => b.segments.includes(primary.segment));
    if (!boat) return null;
    const inst = boat.instances[0];
    if (!inst || !inst.ready) return null;

    const cam = this.boatLayer?.camera || this.layers[primary.segment % this.layers.length]?.camera;
    if (!cam) return null;

    const w = window.innerWidth;
    const h = window.innerHeight;
    // 投影船底水線位置
    _tmpVecA.copy(boat.worldPos);
    _tmpVecA.y -= 0.08 * boat.scale;
    _tmpVecA.project(cam);
    if (_tmpVecA.z < -1 || _tmpVecA.z > 1) return null;

    const sx = (_tmpVecA.x * 0.5 + 0.5) * w;
    const sy = (-_tmpVecA.y * 0.5 + 0.5) * h;

    _tmpVecB.copy(boat.prevWorldPos);
    _tmpVecB.y -= 0.08 * boat.scale;
    _tmpVecB.project(cam);
    const prevSx = (_tmpVecB.x * 0.5 + 0.5) * w;
    const prevSy = (-_tmpVecB.y * 0.5 + 0.5) * h;

    const camDist = Math.max(2, cam.position.distanceTo(boat.worldPos));
    const depthScale = Math.min(1.4, Math.max(0.45, 7.2 / camDist));

    return {
      x: sx,
      y: sy,
      dx: sx - prevSx,
      dy: sy - prevSy,
      dir: boat.dir,
      depthScale,
      oarDipPulse: boat.oarDipPulse,
      moving: boat.pauseTimer <= 0,
    };
  }

  _emitProgress(isPrimary, activeSegment) {
    const primaryRatio = this.segmentProgress.get(activeSegment) ?? 0;
    let totalRatio = 0;
    for (let i = 0; i < this.segments.length; i++) {
      totalRatio += this.segmentProgress.get(i) ?? 0;
    }
    totalRatio /= Math.max(1, this.segments.length);

    this.onProgress({
      isPrimary,
      activeSegment,
      primaryRatio,
      totalRatio,
      readyCount: this.readySegments.size,
      totalCount: this.segments.length,
    });
  }

  markDirty(frames = 6) {
    this._settleFrames = Math.max(this._settleFrames, frames);
  }

  resize() {
    const rawDpr = window.devicePixelRatio || 1;
    const dpr = Math.min(rawDpr, this.qualityScale);
    const w = window.innerWidth;
    const h = window.innerHeight;
    for (const l of this.layers) {
      l.renderer.setPixelRatio(dpr);
      l.renderer.setSize(w, h, false);
    }
    if (this.boatLayer) {
      this.boatLayer.renderer.setPixelRatio(dpr);
      this.boatLayer.renderer.setSize(w, h, false);
    }
    this.markDirty(this.isSoftwareWebGL ? 4 : 16);
  }

  /**
   * 渲染單一影格（背景靜態山水與前景真實 3D 漁船分層獨立渲染：背景零多餘重建，漁船 220 倍輕量絲滑航行）。
   */
  render(
    yaw,
    pitch,
    push,
    { allowRender = true, strafe = 0, elevate = 0, zoomMul = 1, dt = 0.016, sound = null, wind = null } = {}
  ) {
    if (!this.sceneData) return { views: [], mist: 0, yaw, pendingSegment: false };

    const w = window.innerWidth;
    const h = window.innerHeight;
    const aspect = w / Math.max(1, h);
    const nowMs = performance.now();

    // 1. 驅動原始場景提取出的真實 3D 漁船滑行與水波浮沉（位於獨立 ~1,100 點雲畫布，完全不影響背景 24 萬點靜態山水）
    this._updateRealBoats(dt, sound, true);

    const snd = sound || { level: 0, bass: 0, high: 0, micActive: false, source: 'off' };
    const wnd = wind || { vx: 0, vy: 0, speed: 0 };

    // 2. 平滑過渡「聲擾（整幅山水）」與「聆風（遠山邊緣顆粒）」強度；安靜時不耗費重建，聲止即優雅歸位
    const targetFloat = this.particleFloatEnabled && this.gpuFloatSupported ? 1 : 0;
    const prevFloatAmt = this.particleFloatAmt;
    this.particleFloatAmt += (targetFloat - this.particleFloatAmt) * (1 - Math.exp(-dt * 4.5));
    if (Math.abs(this.particleFloatAmt - targetFloat) < 0.002) {
      this.particleFloatAmt = targetFloat;
    }

    const micListening = Boolean(snd.micActive || snd.source === 'mic-test');
    const targetMtnEdge = micListening && this.gpuFloatSupported ? 1 : 0;
    const prevMtnEdgeAmt = this.mtnEdgeAmt;
    this.mtnEdgeAmt += (targetMtnEdge - this.mtnEdgeAmt) * (1 - Math.exp(-dt * 4.5));
    if (Math.abs(this.mtnEdgeAmt - targetMtnEdge) < 0.002) {
      this.mtnEdgeAmt = targetMtnEdge;
    }

    // 依鏡頭抬升、俯視與拉遠離軸幅度平滑啟用「俯瞰屋頂針刺收斂」
    const rawOffAxis =
      Math.max(0, elevate) / 0.11 +
      Math.abs(pitch) / 13.5 +
      Math.max(0, -push) / 0.34 +
      Math.abs(strafe) / 0.36;
    const tOv = Math.min(1, Math.max(0, (rawOffAxis - 0.22) / 0.68));
    const targetOverlook = tOv * tOv * (3 - 2 * tOv);
    this.overlookAmt += (targetOverlook - this.overlookAmt) * (1 - Math.exp(-dt * 6.0));
    if (Math.abs(this.overlookAmt - targetOverlook) < 0.004) {
      this.overlookAmt = targetOverlook;
    }

    // 依推近程度平滑啟用「近距離點雲微縮提銳 ＋ 貼臉雜點淡出」（正常遠景 push <= 0.12 時嚴格為 0）
    const tCu = Math.min(1, Math.max(0, (push - 0.12) / 0.50));
    const targetCloseup = tCu * tCu * (3 - 2 * tCu);
    this.closeupAmt += (targetCloseup - this.closeupAmt) * (1 - Math.exp(-dt * 6.0));
    if (Math.abs(this.closeupAmt - targetCloseup) < 0.004) {
      this.closeupAmt = targetCloseup;
    }

    // 非對稱聲擾包絡：音量驟起時高速彈射脫離（attack=24/s），音量回落時緩速柔和凝聚歸位（release=0.52..1.02/s）
    const envActive =
      this.gpuFloatSupported &&
      (this.particleFloatAmt > 0.001 || prevFloatAmt > 0.001 || this.mtnEdgeAmt > 0.001 || prevMtnEdgeAmt > 0.001);
    const peakKick = (snd.peak || 0) * 0.48;
    const tgtLvl = envActive ? Math.min(1.45, (snd.level || 0) + peakKick) : 0;
    const tgtBass = envActive ? Math.min(1.45, (snd.bass || 0) + peakKick * 0.85) : 0;
    const tgtHigh = envActive ? Math.min(1.45, (snd.high || 0) + peakKick * 0.72) : 0;

    const stepEnv = (cur, tgt) => {
      if (tgt > cur) {
        return cur + (tgt - cur) * (1 - Math.exp(-dt * 24.0));
      }
      // 越接近靜止回聚越輕緩，營造如墨塵徐徐凝合之韻味
      const slowRate = 0.52 + Math.min(1, cur) * 0.52;
      const next = cur + (tgt - cur) * (1 - Math.exp(-dt * slowRate));
      return next < 0.002 && tgt < 0.002 ? 0 : next;
    };
    const prevEnvLvl = this._floatEnv.lvl;
    this._floatEnv.lvl = stepEnv(this._floatEnv.lvl, tgtLvl);
    this._floatEnv.bass = stepEnv(this._floatEnv.bass, tgtBass);
    this._floatEnv.high = stepEnv(this._floatEnv.high, tgtHigh);
    const isDetaching = tgtLvl > prevEnvLvl + 0.014;

    const rawSoundDrive = Math.min(1.85, (snd.level || 0) * 1.45 + (snd.bass || 0) * 0.95 + (snd.high || 0) * 0.65);
    const envSoundDrive = Math.min(
      1.85,
      this._floatEnv.lvl * 1.45 + this._floatEnv.bass * 0.95 + this._floatEnv.high * 0.65
    );
    const soundDrive = Math.max(rawSoundDrive, envSoundDrive);
    const windDrive = Math.min(1.85, soundDrive * 0.72 + (wnd.speed || 0) * 0.65);
    const prevSoundDrive = this._prevFloatDrive || 0;
    const prevWindDrive = this._prevWindDrive || 0;
    this._prevFloatDrive = soundDrive;
    this._prevWindDrive = windDrive;

    const floatActive = this.gpuFloatSupported && (this.particleFloatAmt > 0.001 || prevFloatAmt > 0.001);
    const mtnEdgeActive =
      this.gpuFloatSupported &&
      (this.mtnEdgeAmt > 0.001 || prevMtnEdgeAmt > 0.001) &&
      (windDrive > 0.012 || prevWindDrive > 0.012);
    const overlookActive = this.overlookAmt > 0.015;
    const closeupActive = this.closeupAmt > 0.015;
    const modifierNeeded = floatActive || mtnEdgeActive || overlookActive || closeupActive;
    const soundMovedSplats =
      (floatActive &&
        (soundDrive > 0.006 || prevSoundDrive > 0.006 || Math.abs(this.particleFloatAmt - prevFloatAmt) > 0.002)) ||
      (mtnEdgeActive &&
        (windDrive > 0.012 || prevWindDrive > 0.012 || Math.abs(this.mtnEdgeAmt - prevMtnEdgeAmt) > 0.002));

    const staticGenInterval = this.isSoftwareWebGL ? 240 : 60;
    const overlookDelta = Math.abs(this.overlookAmt - this._appliedOverlookAmt);
    const closeupDelta = Math.abs(this.closeupAmt - this._appliedCloseupAmt);
    const camMovedWhileClose =
      closeupActive &&
      (Math.abs(push - this._lastState.push) > 0.012 ||
        Math.abs(strafe - this._lastState.strafe) > 0.012 ||
        Math.abs(elevate - this._lastState.elevate) > 0.012);
    const dueStaticModGen =
      (overlookActive || closeupActive) &&
      (overlookDelta > (this.isSoftwareWebGL ? 0.08 : 0.025) ||
        closeupDelta > (this.isSoftwareWebGL ? 0.08 : 0.025) ||
        camMovedWhileClose) &&
      (this._lastOverlookGenTimestamp === 0 || nowMs - this._lastOverlookGenTimestamp >= staticGenInterval);

    if (modifierNeeded) {
      const justAttached = !this._modifiersAttached;
      if (justAttached) {
        this._syncMeshFloatModifiers(true);
      }
      if (floatActive || mtnEdgeActive) {
        // 脫離瞬間加快相位擺盪帶出迸散動能，回聚過程則大幅放慢相位讓粒子徐徐收斂歸位
        const clockSpeed = isDetaching
          ? 2.4 + tgtLvl * 2.6 + (wnd.speed || 0) * 0.65
          : 0.24 + this._floatEnv.lvl * 0.34 + (wnd.speed || 0) * 0.48;
        this._floatClock += dt * clockSpeed;
      }
      const soundOn = floatActive || mtnEdgeActive;
      const syncUniforms = (u) => {
        u.amt.value = floatActive ? this.particleFloatAmt : 0;
        u.mtnEdge.value = mtnEdgeActive ? this.mtnEdgeAmt : 0;
        u.lvl.value = soundOn ? this._floatEnv.lvl : 0;
        u.bass.value = soundOn ? this._floatEnv.bass : 0;
        u.high.value = soundOn ? this._floatEnv.high : 0;
        u.t.value = this._floatClock;
        u.windX.value = mtnEdgeActive ? wnd.vx || 0 : 0;
        u.windY.value = mtnEdgeActive ? wnd.vy || 0 : 0;
        u.windSpd.value = mtnEdgeActive ? wnd.speed || 0 : 0;
        u.overlook.value = this.overlookAmt;
        u.closeup.value = this.closeupAmt;
      };
      for (const l of this.layers) syncUniforms(l.floatUniforms);
      if (this.boatLayer?.floatUniforms) syncUniforms(this.boatLayer.floatUniforms);
      if (justAttached || dueStaticModGen) {
        this._appliedOverlookAmt = this.overlookAmt;
        this._appliedCloseupAmt = this.closeupAmt;
        this._lastOverlookGenTimestamp = nowMs;
      }
    } else if (this._modifiersAttached) {
      // 完全回到平視遠景靜止：卸除 GPU objectModifier 並立刻重生成，維持 100% 原始精度與零額外開銷
      this._appliedOverlookAmt = 0;
      this._appliedCloseupAmt = 0;
      this._syncMeshFloatModifiers(false);
    }

    const picked = this.isFull360
      ? pick(this.sceneData, yaw)
      : { views: [{ segment: 0, yaw, weight: 1 }], mist: 0, yaw };

    let pendingSegment = false;
    for (const v of picked.views) {
      if (!this.readySegments.has(v.segment)) pendingSegment = true;
    }

    const moved =
      Math.abs(yaw - this._lastState.yaw) > 0.008 ||
      Math.abs(pitch - this._lastState.pitch) > 0.004 ||
      Math.abs(push - this._lastState.push) > 0.0005 ||
      Math.abs(strafe - this._lastState.strafe) > 0.0005 ||
      Math.abs(elevate - this._lastState.elevate) > 0.0005 ||
      Math.abs(zoomMul - this._lastState.zoomMul) > 0.0005 ||
      w !== this._lastState.w ||
      h !== this._lastState.h;

    // 音訊友善節流：避免「聲擾」以 60Hz 滿載重排 24 萬顆點雲而搶佔系統音訊與 WASM 執行緒造成逼逼播播爆音！
    const baseFloatInterval = this.isMobile ? 90 : 55;
    const floatGenInterval = Math.max(
      baseFloatInterval,
      this._lastRenderMs > 20 ? Math.min(240, this._lastRenderMs * 2.8) : 0
    );
    const dueFloatGen =
      soundMovedSplats &&
      this._modifiersAttached &&
      (this._lastFloatGenTimestamp === 0 || nowMs - this._lastFloatGenTimestamp >= floatGenInterval);
    const dueSplatGen = dueFloatGen || dueStaticModGen;

    if (moved || dueSplatGen) {
      this._settleFrames = Math.max(this._settleFrames, this.isSoftwareWebGL ? 2 : 24);
    }

    // 3. 繪製靜態雙層山水（實體顯卡逐幀渲染確保 Spark 非同步排序完全落盤；軟體算圖僅於移動或載入時重繪）
    const canDrawStatic =
      allowRender &&
      (!this.isSoftwareWebGL ||
        (this._settleFrames > 0 && nowMs - this._lastRenderTimestamp >= 110));

    if (canDrawStatic) {
      const t0 = performance.now();
      const bottomView = picked.views.find((item) => item.segment % this.layers.length === 0);
      const bottomReady = bottomView ? this.readySegments.has(bottomView.segment) : false;

      if (dueFloatGen) {
        this._lastFloatGenTimestamp = nowMs;
      }

      this.layers.forEach((l, i) => {
        const v = picked.views.find((item) => item.segment % this.layers.length === i);
        if (!v || !this.readySegments.has(v.segment)) {
          l.renderer.domElement.style.visibility = 'hidden';
          return;
        }

        // 先更新該段精準鏡頭位置，再同步給近距點雲微縮 uniform，確保鏡頭距離 100% 精準
        place(l.camera, this.sceneData, this.segments[v.segment], v.yaw, pitch, push, aspect, {
          strafe,
          elevate,
          zoomMul,
        });
        l.camera.updateMatrixWorld(true);
        if (modifierNeeded) {
          l.floatUniforms.camX.value = l.camera.position.x;
          l.floatUniforms.camY.value = l.camera.position.y;
          l.floatUniforms.camZ.value = l.camera.position.z;
        }

        l.renderer.domElement.style.visibility = 'visible';
        for (const k in l.meshes) {
          const isVis = Number(k) === v.segment;
          l.meshes[k].visible = isVis;
          if (isVis && (dueSplatGen || l.meshes[k]._needsModVersion)) {
            l.meshes[k].updateVersion();
            l.meshes[k]._needsModVersion = false;
          }
        }

        // 下層永遠不透明；上層依交界權重疊加融合（若下層尚未載入完成則先以滿不透明度呈現避免閃白）
        l.renderer.domElement.style.opacity = i === 0 || !bottomReady ? '1' : String(v.weight);
        l.renderer.render(l.world, l.camera);
      });

      const renderMs = performance.now() - t0;
      this._lastRenderMs = this._lastRenderMs * 0.65 + renderMs * 0.35;
      this._lastRenderTimestamp = nowMs;
      if (this._settleFrames > 0) this._settleFrames--;
      this._lastState = { yaw, pitch, push, strafe, elevate, zoomMul, w, h };

      // 若實體裝置連續 3 幀跑連續聲動 GPU 顆粒重排過慢，關閉連續聲動但保留靜態俯瞰與近距保護
      if (!this.isSoftwareWebGL && dueFloatGen && renderMs > 125) {
        this._slowFloatStreak = (this._slowFloatStreak || 0) + 1;
        if (this._slowFloatStreak >= 3) {
          this.particleFloatAmt = 0;
          this.mtnEdgeAmt = 0;
          this.gpuFloatSupported = false;
          this._slowFloatStreak = 0;
          if (!overlookActive && !closeupActive) this._syncMeshFloatModifiers(false);
        }
      } else {
        this._slowFloatStreak = 0;
      }

      // 動態解析度保護：若持續單幀耗時過長，自動適度調降畫素比維持互動流暢
      if (renderMs > 95 && this.qualityScale > 0.6) {
        this._slowFrameStreak++;
        if (this._slowFrameStreak >= 4) {
          this.qualityScale = Math.max(0.55, this.qualityScale - 0.15);
          this._slowFrameStreak = 0;
          this.resize();
        }
      } else {
        this._slowFrameStreak = 0;
      }
    }

    // 4. 獨立繪製輕量透明 3D 真實漁船層（僅 ~1,100 顆點雲，實體顯卡 60–120fps，軟體算圖亦能流暢移動）
    const boatDrawInterval = this.isSoftwareWebGL ? 95 : 0;
    if (allowRender && this.boatLayer && (moved || nowMs - this._lastSwBoatDrawMs >= boatDrawInterval)) {
      const primary = picked.views.reduce(
        (best, v) => (!best || v.weight > best.weight ? v : best),
        null
      );
      const activeBoat =
        primary && this.readySegments.has(primary.segment)
          ? this.boats.find((b) => b.segments.includes(primary.segment) && b.instances[0]?.ready)
          : null;

      if (activeBoat) {
        // 若跨段落接縫且新舊兩段屬於同一艘船（如 17° 的 boatA）則維持滿不透明度，否則依比重柔和過渡
        let boatWeight = 0;
        for (const v of picked.views) {
          if (activeBoat.segments.includes(v.segment)) boatWeight += v.weight;
        }
        for (const b of this.boats) {
          const inst = b.instances[0];
          if (inst) {
            const isVis = b === activeBoat && inst.ready;
            inst.pivot.visible = isVis;
            if (isVis && (dueFloatGen || inst.mesh._needsModVersion)) {
              inst.mesh.updateVersion();
              inst.mesh._needsModVersion = false;
            }
          }
        }
        this.boatLayer.renderer.domElement.style.visibility = 'visible';
        this.boatLayer.renderer.domElement.style.opacity = String(Math.min(1, boatWeight));
        place(
          this.boatLayer.camera,
          this.sceneData,
          this.segments[primary.segment],
          primary.yaw,
          pitch,
          push,
          aspect,
          { strafe, elevate, zoomMul }
        );
        this.boatLayer.camera.updateMatrixWorld(true);
        this.boatLayer.renderer.render(this.boatLayer.world, this.boatLayer.camera);
        this._lastSwBoatDrawMs = nowMs;
      } else {
        this.boatLayer.renderer.domElement.style.visibility = 'hidden';
      }
    }

    this.lastPicked = { ...picked, pendingSegment };
    return this.lastPicked;
  }

  /**
   * 取得目前畫面中可見段落的 Three.js 相機與混合權重，供 3D 錨點（如流動瀑布）精準投影。
   */
  getVisibleSegmentCameras() {
    const out = [];
    if (!this.lastPicked?.views) return out;
    for (const v of this.lastPicked.views) {
      if (!this.readySegments.has(v.segment)) continue;
      const layer = this.layers[v.segment % this.layers.length];
      if (!layer) continue;
      out.push({ segment: v.segment, weight: v.weight, camera: layer.camera });
    }
    return out;
  }

  /**
   * 取得目前畫面中可見的高斯潑濺畫布（供流體層即時採樣並依水波法線光學折射倒影）。
   */
  getActiveSceneCanvases() {
    if (!this.layers.length) return null;
    const l0 = this.layers[0];
    const l1 = this.layers[1];
    const vis0 = l0 && l0.renderer.domElement.style.visibility !== 'hidden' && l0.renderer.domElement.width > 0;
    const vis1 = l1 && l1.renderer.domElement.style.visibility !== 'hidden' && l1.renderer.domElement.width > 0;
    if (vis0 && vis1) {
      const w1 = parseFloat(l1.renderer.domElement.style.opacity);
      const mixWeight = Number.isFinite(w1) ? Math.min(1, Math.max(0, w1)) : 0;
      if (mixWeight >= 0.995) return { canvasA: l1.renderer.domElement, canvasB: null, mixWeight: 0 };
      if (mixWeight <= 0.005) return { canvasA: l0.renderer.domElement, canvasB: null, mixWeight: 0 };
      return { canvasA: l0.renderer.domElement, canvasB: l1.renderer.domElement, mixWeight };
    }
    if (vis0) return { canvasA: l0.renderer.domElement, canvasB: null, mixWeight: 0 };
    if (vis1) return { canvasA: l1.renderer.domElement, canvasB: null, mixWeight: 0 };
    return null;
  }

  getActiveSegmentInfo() {
    const primary = this.lastPicked.views.reduce(
      (best, v) => (!best || v.weight > best.weight ? v : best),
      null
    );
    const activeBoat = primary
      ? this.boats.find((b) => b.segments.includes(primary.segment))
      : null;
    return {
      segmentIndex: primary ? primary.segment : 0,
      yaw: this.lastPicked.yaw,
      mist: this.lastPicked.mist,
      blending: this.lastPicked.views.length > 1,
      pendingSegment: this.lastPicked.pendingSegment,
      readyCount: this.readySegments.size,
      totalCount: this.segments.length,
      softwareWebGL: this.isSoftwareWebGL,
      qualityScale: Number(this.qualityScale.toFixed(2)),
      boatId: activeBoat ? activeBoat.id : null,
      boatS: activeBoat ? Number(activeBoat.s.toFixed(2)) : 0,
    };
  }
}
