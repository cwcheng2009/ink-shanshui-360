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

    // GPU 高斯潑濺顆粒聲動浮動狀態（實體顯卡直接於 GPU 即時位移 24 萬顆點雲；軟體算圖自動由 2D 聲動浮粒呈現避免卡死）
    this.particleFloatEnabled = false;
    this.particleFloatAmt = 0; // 0..1 平滑開關過渡
    this.gpuFloatSupported = true;
    this.uFloatAmt = dyno.dynoFloat(0);
    this.uSoundLvl = dyno.dynoFloat(0);
    this.uSoundBass = dyno.dynoFloat(0);
    this.uSoundHigh = dyno.dynoFloat(0);
    this.uFloatTime = dyno.dynoFloat(0);
    this._floatClock = 0;
    this._lastFloatGenTimestamp = 0;
    this._lastRenderMs = 16;

    // 智慧按需重繪狀態（靜態山水未移動時不重複算圖，省電且避免軟體算圖卡死）
    this._lastState = { yaw: NaN, pitch: NaN, push: NaN, strafe: 0, elevate: 0, zoomMul: 1, w: 0, h: 0 };
    this._settleFrames = 8; // 鏡頭靜止後多畫幾幀讓 Spark 排序完成
    this._slowFrameStreak = 0;
    this._lastRenderTimestamp = 0;
  }

  setParticleFloat(enabled) {
    this.particleFloatEnabled = Boolean(enabled);
    this._lastFloatGenTimestamp = 0; // 立即響應開關切換
    this.markDirty(this.isSoftwareWebGL ? 2 : 8);
  }

  _createSoundFloatModifier() {
    const uAmt = this.uFloatAmt;
    const uLvl = this.uSoundLvl;
    const uBass = this.uSoundBass;
    const uHigh = this.uSoundHigh;
    const uTime = this.uFloatTime;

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
          inputs: {
            gsplat,
            amt: uAmt,
            lvl: uLvl,
            bass: uBass,
            high: uHigh,
            t: uTime,
          },
          statements: ({ inputs, outputs }) => [
            `${outputs.gsplat} = ${inputs.gsplat};`,
            `if (${inputs.amt} > 0.001) {`,
            `  vec3 p = ${inputs.gsplat}.center;`,
            `  float h = fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453);`,
            `  float h2 = fract(h * 19.371 + 0.17);`,
            `  float energy = 0.28 + ${inputs.lvl} * 1.25 + ${inputs.bass} * 0.95;`,
            `  float amp = ${inputs.amt} * energy * (0.075 + h * 0.28);`,
            `  float phase = ${inputs.t} * (1.25 + ${inputs.high} * 2.2) + h * 6.28318;`,
            // 模型內部座標為 OpenCV（y 向下），因此負 y 代表向天空輕盈漂浮
            `  vec3 disp = vec3(`,
            `    sin(phase + p.y * 0.55 + p.z * 0.32) * amp * 0.85,`,
            `    -(abs(sin(phase * 0.74 + p.x * 0.44 + h2 * 3.14)) * amp * 1.55 + ${inputs.bass} * ${inputs.amt} * h * 0.3),`,
            `    cos(phase * 0.88 + p.x * 0.36 - p.y * 0.28) * amp * 0.72`,
            `  );`,
            `  ${outputs.gsplat}.center = p + disp;`,
            `  float scPulse = 1.0 - ${inputs.amt} * (0.22 + ${inputs.lvl} * 0.26) * h;`,
            `  ${outputs.gsplat}.scales = ${inputs.gsplat}.scales * max(0.42, scPulse);`,
            `}`,
          ],
        });
        return { gsplat: mod.outputs.gsplat };
      }
    );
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

    // 建立雙層 WebGLRenderer（偶數段在下層，奇數段在上層，各自獨立鏡頭後以透明度融合）
    const layerCount = this.isFull360 ? 2 : 1;
    for (let i = 0; i < layerCount; i++) {
      const renderer = new THREE.WebGLRenderer({
        antialias: false,
        alpha: false,
        powerPreference: 'high-performance',
        preserveDrawingBuffer: true,
      });
      if (i === 0 && this._detectSoftwareRenderer(renderer.getContext())) {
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
      const spark = new SparkRenderer({ renderer });
      world.add(spark);

      this.layers.push({
        renderer,
        world,
        camera: new THREE.PerspectiveCamera(),
        meshes: {},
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
    this.markDirty(this.isSoftwareWebGL ? 4 : 8);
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
          this.markDirty(this.isSoftwareWebGL ? 3 : 6);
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
    if (this.gpuFloatSupported) {
      meshOpts.objectModifier = this._createSoundFloatModifier();
    }
    const mesh = new SplatMesh(meshOpts);

    // 模型座標為 OpenCV (x 右、y 下、z 前)，繞 x 軸翻轉 180° 對齊 Three.js
    mesh.rotation.x = Math.PI;
    mesh.visible = false;

    const layer = this.layers[k % this.layers.length];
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
    const dpr = this.isSoftwareWebGL
      ? Math.min(rawDpr, this.qualityScale)
      : Math.min(rawDpr, this.qualityScale);
    const w = window.innerWidth;
    const h = window.innerHeight;
    for (const l of this.layers) {
      l.renderer.setPixelRatio(dpr);
      l.renderer.setSize(w, h, false);
    }
    this.markDirty(6);
  }

  /**
   * 渲染單一影格（具備鏡頭異動偵測、GPU 聲動粒子浮動與慢機自動降解析度保護）。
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

    // 平滑過渡 GPU 高斯顆粒聲動浮動強度（僅於實體顯卡啟用 GPU 點雲即時重排，慢機自動退回零延遲渲染）
    const targetFloat = this.particleFloatEnabled && this.gpuFloatSupported ? 1 : 0;
    const prevFloatAmt = this.particleFloatAmt;
    this.particleFloatAmt += (targetFloat - this.particleFloatAmt) * (1 - Math.exp(-dt * 4.2));
    if (Math.abs(this.particleFloatAmt - targetFloat) < 0.002) {
      this.particleFloatAmt = targetFloat;
    }

    const floatActive = this.gpuFloatSupported && (this.particleFloatAmt > 0.001 || prevFloatAmt > 0.001);
    if (floatActive) {
      const snd = sound || { level: 0, bass: 0, high: 0 };
      this._floatClock += dt * (1 + snd.level * 0.9);
      this.uFloatAmt.value = this.particleFloatAmt;
      this.uSoundLvl.value = snd.level || 0;
      this.uSoundBass.value = snd.bass || 0;
      this.uSoundHigh.value = snd.high || 0;
      this.uFloatTime.value = this._floatClock;
    } else {
      this.uFloatAmt.value = 0;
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
      (this._lastFloatGenTimestamp === 0 || nowMs - this._lastFloatGenTimestamp >= floatGenInterval);

    if (moved || dueFloatGen) {
      this._settleFrames = Math.max(this._settleFrames, this.isSoftwareWebGL ? 2 : 5);
    }

    // 軟體算圖環境下限制 WebGL 重繪頻率，保留充足主執行緒時間給觸控點擊與 2D 墨霧動畫
    const minInterval = this.isSoftwareWebGL ? 110 : 0;
    const canDrawThisFrame =
      allowRender &&
      this._settleFrames > 0 &&
      nowMs - this._lastRenderTimestamp >= minInterval;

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
      this._settleFrames--;
      this._lastState = { yaw, pitch, push, strafe, elevate, zoomMul, w, h };

      // 若實體裝置跑 GPU 顆粒重排過慢，優雅退回原點雲並由 60fps 水墨浮粒接手
      if (dueFloatGen && renderMs > 90) {
        this.uFloatAmt.value = 0;
        this.particleFloatAmt = 0;
        this.gpuFloatSupported = false;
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
