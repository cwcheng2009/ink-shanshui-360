// 雙層高斯潑濺渲染引擎：支援 360° 四段無縫融合、優先載入開場段落、智慧按需重繪、動態解析度調控與 GPU 聲動粒子浮動
import * as THREE from 'three';
import { SparkRenderer, SplatMesh, dyno } from '@sparkjsdev/spark';
import { place, pick } from './camera.js';

const CLEAR_COLOR = 0xe9eaea;

export class SplatEngine {
  constructor(container, options = {}) {
    this.container = container;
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

    // GPU 高斯潑濺顆粒聲動浮動狀態（預設不掛載任何 modifier，維持 Spark 100% 原生建築屋頂與點雲精度；開啟「浮粒」時才動態掛載結構保護型流場）
    this.particleFloatEnabled = false;
    this.particleFloatAmt = 0; // 0..1 平滑開關過渡
    this.gpuFloatSupported = true;
    this._modifiersAttached = false;
    this._floatClock = 0;
    this._lastFloatGenTimestamp = 0;
    this._lastRenderMs = 16;

    // 智慧按需重繪狀態（僅軟體算圖啟用節流，實體顯卡比照原廠範例逐幀渲染並監聽 Spark onDirty 確保非同步排序完整落盤）
    this._lastState = { yaw: NaN, pitch: NaN, push: NaN, strafe: 0, elevate: 0, zoomMul: 1, w: 0, h: 0 };
    this._settleFrames = 12;
    this._slowFrameStreak = 0;
    this._lastRenderTimestamp = 0;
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
      lvl: dyno.dynoFloat(0),
      bass: dyno.dynoFloat(0),
      high: dyno.dynoFloat(0),
      t: dyno.dynoFloat(0),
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
            lvl: 'float',
            bass: 'float',
            high: 'float',
            t: 'float',
          },
          outTypes: { gsplat: dyno.Gsplat },
          globals: () => [dyno.defineGsplat],
          inputs: {
            gsplat,
            amt: u.amt,
            lvl: u.lvl,
            bass: u.bass,
            high: u.high,
            t: u.t,
          },
          statements: ({ inputs, outputs }) => [
            `${outputs.gsplat} = ${inputs.gsplat};`,
            `if (isGsplatActive(${outputs.gsplat}.flags) && ${inputs.amt} > 0.001) {`,
            `  vec3 p = ${inputs.gsplat}.center;`,
            `  float alpha = ${inputs.gsplat}.rgba.a;`,
            `  float luma = dot(${inputs.gsplat}.rgba.rgb, vec3(0.299, 0.587, 0.114));`,
            // 保護實心深瓦屋頂與粉牆結構（高不透明度／深色建築僅極微柔順呼吸；半透煙嵐、水光、花瓣與遠山才輕盈浮升）
            `  float mistiness = clamp((0.88 - alpha) * 1.45, 0.0, 1.0);`,
            `  float softness = clamp(mistiness * 0.72 + smoothstep(0.52, 0.92, luma) * 0.42, 0.06, 1.0);`,
            `  float energy = 0.24 + ${inputs.lvl} * 0.95 + ${inputs.bass} * 0.65;`,
            `  float amp = ${inputs.amt} * energy * (0.01 + softness * 0.085);`,
            `  float phase = ${inputs.t} * (1.15 + ${inputs.high} * 1.55);`,
            // 空間連續低頻流場（絕不使用逐顆粒隨機雜訊，避免屋瓦碎裂變形；OpenCV 座標負 y 朝天空上升）
            `  vec3 flow = vec3(`,
            `    sin(phase + p.y * 0.42 + p.z * 0.24) * 0.72,`,
            `    -(0.32 + 0.68 * sin(phase * 0.78 + p.x * 0.34 + p.z * 0.22)) * 1.22,`,
            `    cos(phase * 0.85 + p.x * 0.28 - p.y * 0.31) * 0.6`,
            `  );`,
            `  ${outputs.gsplat}.center = p + flow * amp;`,
            `  float scPulse = 1.0 - ${inputs.amt} * softness * (0.08 + ${inputs.lvl} * 0.1) * (0.5 + 0.5 * sin(phase + p.x * 0.5));`,
            `  ${outputs.gsplat}.scales = ${inputs.gsplat}.scales * max(0.84, scPulse);`,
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
    for (const layer of this.layers) {
      if (!attach) {
        layer.floatUniforms.amt.value = 0;
      }
      for (const k in layer.meshes) {
        const mesh = layer.meshes[k];
        mesh.objectModifier = attach ? this._createSoundFloatModifier(layer.floatUniforms) : undefined;
        mesh.updateGenerator();
        mesh.updateVersion();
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
        onDirty: () => this.markDirty(this.isSoftwareWebGL ? 2 : 6),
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
    if (this._modifiersAttached && this.gpuFloatSupported) {
      meshOpts.objectModifier = this._createSoundFloatModifier(layer.floatUniforms);
    }
    const mesh = new SplatMesh(meshOpts);

    // 模型座標為 OpenCV (x 右、y 下、z 前)，繞 x 軸翻轉 180° 對齊 Three.js
    mesh.rotation.x = Math.PI;
    mesh.visible = false;

    layer.world.add(mesh);
    layer.meshes[k] = mesh;

    await mesh.initialized;
    this.segmentProgress.set(k, 1);
    this.readySegments.add(k);
    this._emitProgress(isPrimary, k);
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
    this.markDirty(this.isSoftwareWebGL ? 4 : 16);
  }

  /**
   * 渲染單一影格（實體顯卡比照原廠範例逐幀渲染確保 Spark 非同步排序完全正確；軟體算圖啟用智慧節流保護）。
   */
  render(
    yaw,
    pitch,
    push,
    { allowRender = true, strafe = 0, elevate = 0, zoomMul = 1, dt = 0.016, sound = null } = {}
  ) {
    if (!this.sceneData) return { views: [], mist: 0, yaw, pendingSegment: false };

    const w = window.innerWidth;
    const h = window.innerHeight;
    const aspect = w / Math.max(1, h);

    // 平滑過渡 GPU 高斯顆粒聲動浮動強度；關閉並收斂至 0 後完整卸載 modifier 還原 Spark 原生點雲
    const targetFloat = this.particleFloatEnabled && this.gpuFloatSupported ? 1 : 0;
    const prevFloatAmt = this.particleFloatAmt;
    this.particleFloatAmt += (targetFloat - this.particleFloatAmt) * (1 - Math.exp(-dt * 4.2));
    if (Math.abs(this.particleFloatAmt - targetFloat) < 0.002) {
      this.particleFloatAmt = targetFloat;
    }

    const floatActive = this.gpuFloatSupported && (this.particleFloatAmt > 0.001 || prevFloatAmt > 0.001);
    if (floatActive) {
      if (!this._modifiersAttached) {
        this._syncMeshFloatModifiers(true);
      }
      const snd = sound || { level: 0, bass: 0, high: 0 };
      this._floatClock += dt * (1 + snd.level * 0.9);
      for (const l of this.layers) {
        l.floatUniforms.amt.value = this.particleFloatAmt;
        l.floatUniforms.lvl.value = snd.level || 0;
        l.floatUniforms.bass.value = snd.bass || 0;
        l.floatUniforms.high.value = snd.high || 0;
        l.floatUniforms.t.value = this._floatClock;
      }
    } else if (this._modifiersAttached) {
      // 完全收束回 0：卸除 GPU objectModifier 並立刻重生成，確保屋頂建築 100% 回復原始精度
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

    const nowMs = performance.now();
    const floatGenInterval = this._lastRenderMs > 40 ? Math.min(260, this._lastRenderMs * 3) : 0;
    const dueFloatGen =
      floatActive &&
      this._modifiersAttached &&
      (this._lastFloatGenTimestamp === 0 || nowMs - this._lastFloatGenTimestamp >= floatGenInterval);

    if (moved || dueFloatGen) {
      this._settleFrames = Math.max(this._settleFrames, this.isSoftwareWebGL ? 3 : 24);
    }

    // 實體顯卡比照原廠範例持續逐幀渲染，確保 Spark 非同步排序與視角切換永遠完整；僅軟體算圖才限幀保流暢
    const canDrawThisFrame =
      allowRender &&
      (!this.isSoftwareWebGL ||
        (this._settleFrames > 0 && nowMs - this._lastRenderTimestamp >= 110));

    if (canDrawThisFrame) {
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

        l.renderer.domElement.style.visibility = 'visible';
        for (const k in l.meshes) {
          const isVis = Number(k) === v.segment;
          l.meshes[k].visible = isVis;
          if (isVis && dueFloatGen) {
            l.meshes[k].updateVersion();
          }
        }

        // 下層永遠不透明；上層依交界權重疊加融合（若下層尚未載入完成則先以滿不透明度呈現避免閃白）
        l.renderer.domElement.style.opacity = i === 0 || !bottomReady ? '1' : String(v.weight);

        place(l.camera, this.sceneData, this.segments[v.segment], v.yaw, pitch, push, aspect, {
          strafe,
          elevate,
          zoomMul,
        });
        l.camera.updateMatrixWorld(true);
        l.renderer.render(l.world, l.camera);
      });

      const renderMs = performance.now() - t0;
      this._lastRenderMs = this._lastRenderMs * 0.65 + renderMs * 0.35;
      this._lastRenderTimestamp = nowMs;
      if (this._settleFrames > 0) this._settleFrames--;
      this._lastState = { yaw, pitch, push, strafe, elevate, zoomMul, w, h };

      // 若實體裝置跑 GPU 顆粒重排過慢，立刻完整卸除 modifier 並重新生成原生點雲，絕不讓變形屋頂殘留在畫面中
      if (dueFloatGen && renderMs > 90) {
        this.particleFloatAmt = 0;
        this.gpuFloatSupported = false;
        this._syncMeshFloatModifiers(false);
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

  getActiveSegmentInfo() {
    const primary = this.lastPicked.views.reduce(
      (best, v) => (!best || v.weight > best.weight ? v : best),
      null
    );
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
    };
  }
}
