// 水墨大氣互動層：流動雲霧（銜接 360° 接縫霧量＋揮動撥霧）、點水成漪、四時粒子、3D 鎖定流動飛瀑與北冥鯤鵬意象
import * as THREE from 'three';

export const SEASONS = {
  misty: {
    id: 'misty',
    name: '煙雨',
    poetic: '江南煙雨・水墨初晴',
    mistRgb: [236, 238, 237],
    inkRgb: [38, 43, 46],
    accentRgb: [148, 160, 162],
    particleCount: 52,
    cssFilter: 'none',
    ambientMist: 0.24,
  },
  spring: {
    id: 'spring',
    name: '春翠',
    poetic: '青綠山嵐・杏雨微風',
    mistRgb: [234, 241, 235],
    inkRgb: [40, 56, 48],
    accentRgb: [222, 164, 168],
    particleCount: 34,
    cssFilter: 'sepia(0.08) hue-rotate(62deg) saturate(1.14) brightness(1.02)',
    ambientMist: 0.2,
  },
  autumn: {
    id: 'autumn',
    name: '秋楓',
    poetic: '淺絳秋山・紅葉滿溪',
    mistRgb: [242, 235, 224],
    inkRgb: [62, 46, 36],
    accentRgb: [176, 68, 48],
    particleCount: 32,
    cssFilter: 'sepia(0.24) saturate(1.18) contrast(1.02)',
    ambientMist: 0.22,
  },
  winter: {
    id: 'winter',
    name: '冬雪',
    poetic: '寒江獨釣・飛雪映墨',
    mistRgb: [236, 240, 244],
    inkRgb: [44, 52, 62],
    accentRgb: [250, 252, 255],
    particleCount: 68,
    cssFilter: 'saturate(0.52) brightness(1.06) contrast(1.04) hue-rotate(185deg)',
    ambientMist: 0.28,
  },
};

// 經 PLY 射線反算精準定位的 3D 瀑布世界座標（與 Three.js rotation.x = Math.PI 後座標一致）
const WATERFALL_ANCHORS = [
  {
    id: 'gorge_main',
    segment: 2, // scene360_3.ply（幽谷嵐影，yaw -117° 左側雙峰峽谷飛瀑）
    top: new THREE.Vector3(18.78, 4.14, -2.58),
    mid: new THREE.Vector3(18.51, 3.22, -2.68),
    bot: new THREE.Vector3(18.4, 2.26, -2.65),
    topWidth: 0.34,
    botWidth: 0.72,
  },
  {
    id: 'seg0_left_peak',
    segment: 0, // scene360_1.ply（寒江孤舟，yaw 32° 左側遠峰峽谷飛瀑）
    top: new THREE.Vector3(-12.06, 4.3, -18.98),
    mid: new THREE.Vector3(-12.22, 3.45, -19.1),
    bot: new THREE.Vector3(-12.32, 2.55, -19.16),
    topWidth: 0.3,
    botWidth: 0.62,
  },
  {
    id: 'seg0_right_cliff',
    segment: 0, // scene360_1.ply（寒江孤舟，yaw 32° 右側臨水崖壁飛瀑）
    top: new THREE.Vector3(-2.4, 0.92, -21.52),
    mid: new THREE.Vector3(-2.34, 0.16, -21.38),
    bot: new THREE.Vector3(-2.32, -0.58, -21.32),
    topWidth: 0.24,
    botWidth: 0.54,
  },
];

const _projTmp = new THREE.Vector3();
const _projSide = new THREE.Vector3();
const _camRight = new THREE.Vector3();

const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (x, a, b) => Math.min(Math.max(x, a), b);

export class InkAtmosphere {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.w = window.innerWidth;
    this.h = window.innerHeight;
    this.dpr = Math.min(window.devicePixelRatio || 1, 1.5);

    this.seasonId = 'misty';
    this.mistColor = [...SEASONS.misty.mistRgb];
    this.inkColor = [...SEASONS.misty.inkRgb];
    this.creaturesEnabled = true;

    this.time = 0;
    this.prevYaw = -250;
    this.smoothedSeamMist = 0;

    // 聲動水波與聲捲煙絲狀態
    this.waterPhase = 0;
    this.waterScrollX = 0;
    this.soundRippleCooldown = 0;
    this.acousticGust = 0;
    this.smokeRibbons = Array.from({ length: 6 }, (_, i) => ({
      yBase: 0.27 + i * 0.068,
      phase: i * 1.15,
      speed: 0.35 + (i % 3) * 0.18,
      depth: 0.45 + (i / 5) * 0.55,
      inkMix: i % 2 === 0 ? 0.18 : 0.0, // 交錯宣白雲煙與淡墨煙嵐
    }));

    // 3D 鎖定流動瀑布粒子與水練絲帶
    this.waterfallFlow = 0;
    this.waterfallStrands = Array.from({ length: 7 }, (_, i) => ({
      lane: (i / 6) * 2 - 1, // -1 .. +1 橫向分布
      speed: 0.95 + (i % 3) * 0.22 + (i === 3 ? 0.18 : 0),
      phase: i * 0.37,
      widthMul: i === 2 || i === 3 || i === 4 ? 1.15 : 0.72,
      alpha: i === 3 ? 0.68 : 0.36 + (1 - Math.abs((i / 6) * 2 - 1)) * 0.25,
    }));
    this.waterfallDrops = Array.from({ length: 28 }, (_, i) => ({
      t: (i / 28 + Math.random() * 0.05) % 1,
      lane: (Math.random() - 0.5) * 1.75,
      speed: 0.62 + Math.random() * 0.55,
      len: 0.07 + Math.random() * 0.09,
      size: 0.9 + Math.random() * 1.5,
      alpha: 0.28 + Math.random() * 0.45,
    }));
    this.waterfallSprays = Array.from({ length: 7 }, (_, i) => ({
      phase: (i / 7) * Math.PI * 2,
      driftX: (i / 6 - 0.5) * 2.2,
      speed: 0.55 + (i % 3) * 0.18,
      scale: 0.8 + (i % 4) * 0.22,
    }));

    // 預渲染宣紙感柔和雲霧筆觸貼圖（大幅減少每幀繪圖開銷）
    this.cloudSprites = this._createCloudSprites();

    // 雲霧帶
    this.mistClouds = [];
    this._initMistClouds();

    // 揮動撥霧氣流場
    this.swirls = [];

    // 水面墨漪與天際墨暈
    this.ripples = [];
    this.inkBlooms = [];

    // 四時微粒子
    this.particles = [];
    this._rebuildParticles('misty');

    // 遠空飛鳥（水墨歸鴻）
    this.birds = [];
    this._spawnDistantFlock(0.35, 0.22, 4, 1);

    // 畫中行舟：會自主搖櫓前行的水墨烏篷扁舟（含倒影、V字尾跡水波、槳落墨漪與點水引舟）
    this.boat = {
      x: 0.34, // 畫面水平歸一化座標（隨 360° yaw 產生江面視差，自然環湖巡游）
      y: 0.725, // 湖面中近景高度
      dir: 1, // 1 向右划行，-1 向左划行
      facing: 1, // 平滑轉向插值（-1..1）
      speed: 0.017,
      oarPhase: 0,
      prevOarDip: false,
      targetX: null,
      targetY: null,
      wake: [],
      wakeTimer: 0,
    };

    // 聲動墨塵浮粒（140 顆多層次松煙墨粒、宣白微光與極淡桃紅花塵，隨 24 段頻譜浮升盤旋）
    this.soundMotesEnabled = false;
    this.soundMotesFade = 0;
    this.soundMotes = Array.from({ length: 140 }, (_, i) => ({
      x: Math.random(),
      y: Math.random(),
      depth: 0.35 + (i / 140) * 0.65,
      size: 1.5 + Math.random() * 3.4,
      phase: Math.random() * Math.PI * 2,
      bandIdx: i % 24,
      baseSpeedY: 0.018 + Math.random() * 0.03,
      tone: i % 7 === 0 ? 'blossom' : i % 3 === 0 ? 'light' : 'ink',
    }));

    // 鯤鵬四階段狀態機：'kun' (巨鯤游淵) -> 'breach' (破水躍空) -> 'morph' (墨粒幻化) -> 'peng' (垂天凌雲)
    this.myth = {
      phase: 'kun',
      t: 0,
      dir: 1,
      x: 0.24,
      y: 0.78,
      vx: 0,
      vy: 0,
      pitch: 0,
      breachStartX: 0.28,
      breachApexX: 0.5,
      autoCooldown: 24,
      trail: [],
      splashes: [],
      morphParticles: [],
      featherMotes: [],
      lastSpine: [],
    };

    this.resize();
  }

  _createCloudSprites() {
    const sprites = [];
    for (let s = 0; s < 3; s++) {
      const c = document.createElement('canvas');
      c.width = 280;
      c.height = 140;
      const g = c.getContext('2d');
      const lobes = 6 + s * 2;
      for (let i = 0; i < lobes; i++) {
        const cx = 65 + (i / (lobes - 1)) * 150 + Math.sin(i * 2.1 + s) * 18;
        const cy = 70 + Math.cos(i * 1.7 + s) * 16;
        const rx = 44 + ((i * 19 + s * 13) % 28);
        const ry = 24 + ((i * 11 + s * 7) % 16);
        const grad = g.createRadialGradient(cx, cy, 4, cx, cy, rx);
        grad.addColorStop(0, 'rgba(255,255,255,0.42)');
        grad.addColorStop(0.55, 'rgba(255,255,255,0.18)');
        grad.addColorStop(1, 'rgba(255,255,255,0)');
        g.save();
        g.translate(cx, cy);
        g.scale(1, ry / rx);
        g.translate(-cx, -cy);
        g.fillStyle = grad;
        g.beginPath();
        g.arc(cx, cy, rx, 0, Math.PI * 2);
        g.fill();
        g.restore();
      }
      sprites.push(c);
    }
    return sprites;
  }

  _initMistClouds() {
    this.mistClouds = [];
    const count = 22;
    for (let i = 0; i < count; i++) {
      const depth = 0.35 + (i / count) * 0.65; // 遠景慢、近景快
      this.mistClouds.push({
        x: Math.random(),
        y: 0.32 + Math.random() * 0.56,
        scaleX: 0.28 + Math.random() * 0.42,
        scaleY: 0.14 + Math.random() * 0.2,
        speed: (0.004 + Math.random() * 0.009) * depth,
        depth,
        alpha: 0.16 + Math.random() * 0.28,
        spriteIdx: i % 3,
        phase: Math.random() * Math.PI * 2,
        offsetX: 0,
        offsetY: 0,
        disperse: 0,
      });
    }
  }

  setSeason(seasonId) {
    if (!SEASONS[seasonId] || seasonId === this.seasonId) return;
    this.seasonId = seasonId;
    this._rebuildParticles(seasonId);
  }

  setCreaturesEnabled(enabled) {
    this.creaturesEnabled = Boolean(enabled);
  }

  getMythPhase() {
    return this.myth.phase;
  }

  /**
   * 立即喚起「巨鯤破水躍空 → 墨粒幻化為大鵬」四階段演繹。
   */
  summonKunPeng(fromX = null) {
    this.creaturesEnabled = true;
    const m = this.myth;
    if (m.phase === 'breach' || m.phase === 'morph' || m.phase === 'peng') {
      // 若正在幻化或大鵬已在空中，喚起一群水墨歸鴻呼應
      this._spawnDistantFlock(
        Math.random() * 0.4 + 0.15,
        0.18 + Math.random() * 0.16,
        5,
        Math.random() > 0.5 ? 1 : -1
      );
      return 'flock';
    }
    m.phase = 'breach';
    m.t = 0;
    const startX = fromX !== null ? clamp(fromX, 0.22, 0.78) : clamp(m.x, 0.24, 0.76);
    m.x = startX;
    m.y = 0.78;
    m.breachStartX = startX;
    m.dir = startX < 0.5 ? 1 : -1;
    m.breachApexX = clamp(startX + m.dir * 0.22, 0.26, 0.74);
    m.pitch = -0.65;
    m.splashes = [];
    m.morphParticles = [];
    m.trail = [];

    // 破水瞬間於江面激起巨大同心墨漪與沖天水花
    this.addWaterRipple(m.x * this.w, this.h * 0.71, 1.85);
    this.addWaterRipple(m.x * this.w + m.dir * 26, this.h * 0.73, 1.25);
    this._spawnInkSplashes(m.x * this.w, this.h * 0.69, 28);
    return 'transform';
  }

  resize() {
    this.w = window.innerWidth;
    this.h = window.innerHeight;
    this.dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    this.canvas.width = Math.round(this.w * this.dpr);
    this.canvas.height = Math.round(this.h * this.dpr);
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
  }

  /**
   * 揮動滑鼠或手指時撥動周遭水墨雲霧。
   */
  addPointerSweep(x, y, vx, vy) {
    const speed = Math.hypot(vx, vy);
    if (speed < 1.5) return;
    this.swirls.push({
      x,
      y,
      vx: clamp(vx, -36, 36),
      vy: clamp(vy, -24, 24),
      radius: Math.min(180, 72 + speed * 2.2),
      life: 1.0,
    });
    if (this.swirls.length > 26) this.swirls.shift();
  }

  /**
   * 點擊或輕觸畫面：下半水面起水墨漣漪，上半天際暈開墨霧並驚起遠鳥。
   */
  handleTap(x, y) {
    if (y > this.h * 0.48) {
      this.addWaterRipple(x, y, 1.0);
      // 點水引舟：烏篷船緩緩轉向並划往使用者輕點的水面位置
      const nx = clamp(x / Math.max(1, this.w), 0.1, 0.9);
      const ny = clamp(y / Math.max(1, this.h), 0.62, 0.84);
      this.boat.targetX = nx;
      this.boat.targetY = ny;
      if (Math.abs(nx - this.boat.x) > 0.02) {
        this.boat.dir = nx > this.boat.x ? 1 : -1;
      }
    } else {
      this.inkBlooms.push({
        x,
        y,
        r: 10,
        maxR: 95 + Math.random() * 45,
        life: 1,
      });
      this.swirls.push({ x, y, vx: 0, vy: -8, radius: 150, life: 1.0 });
      if (this.birds.length < 10) {
        const dir = x < this.w * 0.5 ? 1 : -1;
        this._spawnDistantFlock(x / this.w, y / this.h, 3, dir);
      }
    }
  }

  addWaterRipple(x, y, scale = 1.0) {
    this.ripples.push({
      x,
      y,
      age: 0,
      duration: 2.6 + Math.random() * 0.7,
      maxRadius: (58 + Math.random() * 34) * scale,
      rings: scale > 1.2 ? 4 : 3,
      squash: 0.27 + clamp((y / Math.max(1, this.h) - 0.5) * 0.28, 0, 0.16),
    });
    if (this.ripples.length > 18) this.ripples.shift();
  }

  _spawnInkSplashes(x, y, count) {
    for (let i = 0; i < count; i++) {
      const ang = -Math.PI * (0.15 + Math.random() * 0.7);
      const spd = 40 + Math.random() * 140;
      this.myth.splashes.push({
        x: x + (Math.random() - 0.5) * 34,
        y: y + (Math.random() - 0.5) * 14,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 20,
        size: 3 + Math.random() * 10,
        life: 1.0,
        decay: 0.65 + Math.random() * 0.55,
      });
    }
  }

  _spawnDistantFlock(nx, ny, count, dir) {
    for (let i = 0; i < count; i++) {
      this.birds.push({
        x: nx - dir * i * 0.022 + (Math.random() - 0.5) * 0.015,
        y: ny + (i % 2 === 0 ? -1 : 1) * i * 0.01 + (Math.random() - 0.5) * 0.012,
        vx: dir * (0.018 + Math.random() * 0.012),
        vy: -0.003 + (Math.random() - 0.5) * 0.004,
        wingPhase: Math.random() * Math.PI * 2,
        wingSpeed: 5.5 + Math.random() * 2.5,
        size: 4.5 + Math.random() * 3.5,
        alpha: 0.25 + Math.random() * 0.25,
        life: 1.0,
      });
    }
  }

  _rebuildParticles(seasonId) {
    const cfg = SEASONS[seasonId] || SEASONS.misty;
    this.particles = [];
    for (let i = 0; i < cfg.particleCount; i++) {
      this.particles.push(this._makeParticle(seasonId, true));
    }
  }

  _makeParticle(seasonId, randomY = false) {
    const base = {
      x: Math.random(),
      y: randomY ? Math.random() : -0.05 - Math.random() * 0.15,
      depth: 0.4 + Math.random() * 0.6,
      phase: Math.random() * Math.PI * 2,
      rot: Math.random() * Math.PI * 2,
      rotSpeed: (Math.random() - 0.5) * 2.2,
    };
    if (seasonId === 'misty') {
      return {
        ...base,
        vx: -0.028 - Math.random() * 0.016,
        vy: 0.38 + Math.random() * 0.26,
        len: 14 + Math.random() * 18,
        alpha: 0.08 + Math.random() * 0.12,
      };
    }
    if (seasonId === 'spring') {
      return {
        ...base,
        vx: 0.014 + Math.random() * 0.02,
        vy: 0.045 + Math.random() * 0.04,
        size: 3.5 + Math.random() * 3.2,
        alpha: 0.35 + Math.random() * 0.35,
        tint: Math.random() > 0.3 ? '228,176,182' : '244,228,224',
      };
    }
    if (seasonId === 'autumn') {
      return {
        ...base,
        vx: 0.018 + Math.random() * 0.025,
        vy: 0.055 + Math.random() * 0.045,
        size: 4.8 + Math.random() * 4.2,
        alpha: 0.42 + Math.random() * 0.38,
        tint: Math.random() > 0.4 ? '176,66,46' : '198,118,54',
      };
    }
    // winter snow
    return {
      ...base,
      vx: 0.008 + Math.random() * 0.012,
      vy: 0.042 + Math.random() * 0.052,
      size: 1.6 + Math.random() * 3.0,
      alpha: 0.32 + Math.random() * 0.48,
    };
  }

  /**
   * 每幀更新並繪製所有水墨大氣、3D 鎖定流動瀑布、行舟、聲動水波紋路與聲捲煙霧動態元素。
   */
  updateAndDraw({
    dt,
    yaw,
    push = 0,
    seamMist = 0,
    pendingSegment = false,
    sound = null,
    segmentCameras = [],
    useFluidShader = false,
  }) {
    this.time += dt;
    const ctx = this.ctx;
    const w = this.w;
    const h = this.h;

    const snd = sound || {
      level: 0,
      bass: 0,
      mid: 0,
      high: 0,
      peak: 0,
      micPeak: 0,
      intensity: 0,
      spectrum: null,
    };

    ctx.clearRect(0, 0, w, h);

    // 計算鏡頭轉動造成的視差偏移量
    let yawDelta = yaw - this.prevYaw;
    if (yawDelta > 180) yawDelta -= 360;
    if (yawDelta < -180) yawDelta += 360;
    this.prevYaw = yaw;

    // 緩慢過渡四季色盤
    const season = SEASONS[this.seasonId] || SEASONS.misty;
    const colorEase = 1 - Math.exp(-dt * 1.8);
    for (let i = 0; i < 3; i++) {
      this.mistColor[i] = lerp(this.mistColor[i], season.mistRgb[i], colorEase);
      this.inkColor[i] = lerp(this.inkColor[i], season.inkRgb[i], colorEase);
    }

    // 目標霧量：自然接縫霧量＋若正在背景載入該段落則溫柔以雲霧遮掩
    const targetMist = pendingSegment ? Math.max(seamMist, 0.92) : seamMist;
    this.smoothedSeamMist += (targetMist - this.smoothedSeamMist) * (1 - Math.exp(-dt * 5.5));

    // 聲音突波帶動山谷氣流（啟用 GPU 流體層時由高度場產生立體液態波環，不再重複堆疊細線橢圓）
    if (snd.peak > 0.16) {
      this.acousticGust = Math.min(1.6, this.acousticGust + snd.peak * 0.85);
    }
    this.acousticGust *= Math.exp(-dt * 2.2);

    if (!useFluidShader) {
      this.soundRippleCooldown = Math.max(0, this.soundRippleCooldown - dt);
      const rippleTrigger = Math.max(snd.peak, snd.micPeak * 1.25);
      if (
        (rippleTrigger > 0.15 || snd.level > 0.52) &&
        this.soundRippleCooldown <= 0 &&
        this.ripples.length < 15
      ) {
        const rx = w * (0.16 + Math.random() * 0.68);
        const ry = h * (0.62 + Math.random() * 0.31);
        const scale = 0.72 + snd.bass * 0.95 + rippleTrigger * 0.55;
        this.addWaterRipple(rx, ry, scale);
        this.soundRippleCooldown = snd.level > 0.55 ? 0.24 : 0.42;
      }
    }

    // 1. 衰減揮動氣流
    for (let i = this.swirls.length - 1; i >= 0; i--) {
      this.swirls[i].life -= dt * 1.4;
      if (this.swirls[i].life <= 0) this.swirls.splice(i, 1);
    }

    // 2. 3D 鎖定流動飛瀑（於前景雲霧與飛鳥之下繪製，自然融入山谷霧氣）
    if (segmentCameras.length) {
      this._drawWaterfalls(ctx, w, h, dt, segmentCameras, snd);
    }

    // 3. 潛游巨鯤（水下悠游時繪製於水波之下，呈現水下厚重墨影）
    if (this.creaturesEnabled) {
      this._updateMyth(dt, yawDelta, snd.level);
      if (this.myth.phase === 'kun') {
        this._drawKun(ctx, w, h, false);
      }
    }

    // 4. 若無 WebGL 流體層才退回 2D 備援水波與雲霧；正常情況由 GPU 真煙與液態水波著色器負責
    if (!useFluidShader) {
      this._drawSoundWaterPatterns(ctx, w, h, dt, yawDelta, snd);
    }

    // 5. 畫中行舟：自主搖櫓前行的水墨烏篷船（含船尾水痕、倒影與點水引舟）
    this._updateAndDrawBoat(ctx, w, h, dt, yawDelta, push, snd);

    if (!useFluidShader) {
      this._drawMistLayer(ctx, w, h, dt, yawDelta, season.ambientMist, snd);
    }

    // 6. 點擊水墨暈散與天際墨暈（極柔邊墨暈，搭配 GPU 立體液態水波環）
    this._drawRipplesAndBlooms(ctx, dt, yawDelta, useFluidShader);

    // 7. 破水躍空巨鯤、180 顆水墨粒子幻化漩渦、遠空飛鳥與垂天大鵬
    this._drawDistantBirds(ctx, w, h, dt, yawDelta);
    if (this.creaturesEnabled) {
      if (this.myth.phase === 'breach') {
        this._drawKun(ctx, w, h, true);
        this._drawSplashesOnly(ctx, dt);
      } else if (this.myth.phase === 'morph') {
        this._drawKun(ctx, w, h, true);
        this._drawMorphParticles(ctx, w, h, dt);
        this._drawPengAndSplashes(ctx, w, h, dt);
      } else if (this.myth.phase === 'peng') {
        this._drawMorphParticles(ctx, w, h, dt);
        this._drawPengAndSplashes(ctx, w, h, dt);
      }
    }

    // 8. 聲動浮粒墨塵（僅於使用者開啟「浮粒」開關時隨頻譜浮升盤旋）
    this._drawSoundMotes(ctx, w, h, dt, yawDelta, snd);

    // 9. 四時微粒子（煙雨／春花／秋楓／冬雪）
    this._drawSeasonParticles(ctx, w, h, dt, yawDelta, snd.level);

    // 10. 極淡宣紙四周暈邊（增添畫卷沉浸感）
    this._drawScrollVignette(ctx, w, h);
  }

  setSoundMotesEnabled(enabled) {
    this.soundMotesEnabled = Boolean(enabled);
  }

  /**
   * 聲動墨塵浮粒：開啟「浮粒」開關時，78 顆松煙墨點與宣白微粒隨 24 段頻譜浮升、擺盪與呼吸。
   */
  _drawSoundMotes(ctx, w, h, dt, yawDelta, snd) {
    const target = this.soundMotesEnabled ? 1 : 0;
    this.soundMotesFade += (target - this.soundMotesFade) * (1 - Math.exp(-dt * 4.0));
    if (this.soundMotesFade < 0.01) return;

    const [ir, ig, ib] = this.inkColor.map(Math.round);
    const [mr, mg, mb] = this.mistColor.map(Math.round);
    const spec = snd.spectrum;

    ctx.save();
    for (const m of this.soundMotes) {
      const band = spec ? spec[m.bandIdx] : snd.level * 0.5;
      const lift = m.baseSpeedY * (0.65 + snd.level * 2.4 + snd.bass * 1.8 + band * 2.2) * m.depth;
      const swirlX =
        Math.sin(this.time * (1.1 + snd.mid * 2.6) + m.phase) *
        (0.012 + snd.high * 0.032 + band * 0.025) *
        m.depth;

      m.y -= lift * dt;
      m.x += swirlX * dt - yawDelta * 0.0028 * m.depth;

      if (m.y < -0.06) {
        m.y = 1.05;
        m.x = Math.random();
      }
      if (m.x < -0.05) m.x += 1.1;
      if (m.x > 1.05) m.x -= 1.1;

      const px = m.x * w;
      const py = m.y * h;
      const r = m.size * m.depth * (0.58 + band * 0.65 + snd.bass * 0.32);
      const envY = Math.sin(clamp(m.y, 0, 1) * Math.PI);
      const a = clamp((0.18 + band * 0.46 + snd.level * 0.22) * envY * this.soundMotesFade, 0, 0.72);
      if (a < 0.02) continue;

      const rgb =
        m.tone === 'light'
          ? `${Math.min(255, mr + 22)},${Math.min(255, mg + 22)},${Math.min(255, mb + 22)}`
          : m.tone === 'blossom'
            ? '216,152,160'
            : `${ir},${ig},${ib}`;
      const col = `rgba(${rgb},${(m.tone === 'ink' ? a * 0.72 : a * 0.82).toFixed(3)})`;

      // 極柔和漸淡的上升水墨氣流尾韻（無生硬線段感）
      if (band > 0.3 || snd.level > 0.35) {
        const tailLen = r * (2.6 + band * 4.2 + snd.bass * 2.4);
        const tx = px - swirlX * 110;
        const ty = py + tailLen;
        const tg = ctx.createLinearGradient(px, py, tx, ty);
        tg.addColorStop(0, `rgba(${rgb},${(a * 0.28).toFixed(3)})`);
        tg.addColorStop(1, `rgba(${rgb},0)`);
        ctx.strokeStyle = tg;
        ctx.lineWidth = Math.max(0.6, r * 0.55);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(tx, ty);
        ctx.stroke();
      }

      // 柔邊墨塵微光暈＋細緻點心
      const g = ctx.createRadialGradient(px, py, 0, px, py, r * 2.2);
      g.addColorStop(0, col);
      g.addColorStop(0.38, `rgba(${rgb},${(a * 0.32).toFixed(3)})`);
      g.addColorStop(1, `rgba(${rgb},0)`);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(px, py, r * 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  /**
   * 畫中行舟：烏篷扁舟＋戴斗笠搖櫓舟人＋聲紋晃動倒影＋V 字船行水波紋＋船頭微光漁火。
   */
  _updateAndDrawBoat(ctx, w, h, dt, yawDelta, push, snd) {
    const b = this.boat;
    const [ir, ig, ib] = this.inkColor.map(Math.round);
    const [mr, mg, mb] = this.mistColor.map(Math.round);

    // 1. 搖櫓節奏（每 ~2.6 秒一槳，入水瞬間帶來細微滑行加速並激起槳尖墨漪）
    const guiding = b.targetX !== null;
    const strokeRate = guiding ? 3.2 : 2.35 + snd.level * 0.45;
    b.oarPhase += dt * strokeRate;
    const oarSin = Math.sin(b.oarPhase);
    const strokePulse = 0.68 + Math.max(0, oarSin) * 0.65;

    // 2. 更新小船位置（結合江面 360° 視差與自主／點水引導划行）
    b.x -= yawDelta * 0.0046;

    if (guiding) {
      b.targetX -= yawDelta * 0.0046;
      const dx = b.targetX - b.x;
      const dy = b.targetY - b.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 0.018) {
        b.targetX = null;
        b.targetY = null;
      } else {
        const moveSpd = 0.044 * strokePulse;
        b.x += (dx / dist) * Math.min(dist, moveSpd * dt);
        b.y += (dy / dist) * Math.min(dist, moveSpd * 0.55 * dt);
        if (Math.abs(dx) > 0.008) b.dir = dx > 0 ? 1 : -1;
      }
    } else {
      const cruise = b.speed * strokePulse;
      b.x += b.dir * cruise * dt;
      // 緩緩於江面中近景弧線巡游
      const targetCruiseY = 0.725 + Math.sin(this.time * 0.22) * 0.032;
      b.y += (targetCruiseY - b.y) * (1 - Math.exp(-dt * 0.8));

      // 劃出左右視界外圍一小段後優雅折返，隨時可在 360° 湖面相逢
      if (b.x > 1.16) {
        b.x = 1.15;
        b.dir = -1;
      } else if (b.x < -0.16) {
        b.x = -0.15;
        b.dir = 1;
      }
    }

    // 3. 平滑調轉船頭方向（避免生硬瞬間翻面）
    b.facing += (b.dir - b.facing) * (1 - Math.exp(-dt * 4.5));
    const faceScale = Math.abs(b.facing) < 0.12 ? (b.facing >= 0 ? 0.12 : -0.12) : b.facing;

    // 4. 透視尺度（近岸較大、遠岸較小，並隨「走進／入景」push 平滑放大）
    const depthFactor = clamp((b.y - 0.56) / 0.34, 0.32, 1.25);
    const pushScale = clamp(1 + push * 0.48, 0.78, 1.55);
    const baseUnit = Math.min(w, h) * 0.072 * (0.62 + depthFactor * 0.55) * pushScale;

    const px = b.x * w;
    const bobY =
      Math.sin(this.time * 2.1 + b.x * 5) * (1.8 + snd.bass * 3.8) +
      Math.cos(b.oarPhase) * 0.9;
    const py = b.y * h + bobY;
    const rockTilt =
      Math.sin(this.time * 1.65) * (0.018 + snd.bass * 0.028) +
      oarSin * 0.014 * b.dir;

    // 5. 船槳入水瞬間在船尾槳尖處盪開同心水墨漣漪
    const oarInWater = oarSin > 0.55;
    if (oarInWater && !b.prevOarDip && b.x > 0.04 && b.x < 0.96) {
      const oarTipX = px - faceScale * baseUnit * 0.92;
      const oarTipY = py + baseUnit * 0.18;
      this.addWaterRipple(oarTipX, oarTipY, 0.48 * depthFactor);
    }
    b.prevOarDip = oarInWater;

    // 6. 記錄並繪製船行 V 字水波尾跡
    b.wakeTimer += dt;
    if (b.wakeTimer > 0.085) {
      b.wakeTimer = 0;
      b.wake.push({
        x: px - faceScale * baseUnit * 0.58,
        y: py + baseUnit * 0.09,
        age: 0,
        maxAge: 2.8,
        span: baseUnit * 0.18,
      });
      if (b.wake.length > 30) b.wake.shift();
    }

    for (let i = b.wake.length - 1; i >= 0; i--) {
      const wk = b.wake[i];
      wk.age += dt;
      wk.x -= yawDelta * 3.8;
      if (wk.age >= wk.maxAge) b.wake.splice(i, 1);
    }

    const boatAlpha = clamp(1 - this.smoothedSeamMist * 0.55, 0.25, 0.95);

    ctx.save();
    ctx.globalAlpha = boatAlpha;

    // 繪製漸擴的 V 字雙線尾波
    if (b.wake.length > 2) {
      for (const side of [-1, 1]) {
        ctx.beginPath();
        for (let i = 0; i < b.wake.length; i++) {
          const wk = b.wake[i];
          const p = wk.age / wk.maxAge;
          const spread = wk.span * (0.35 + p * 2.4);
          const wx = wk.x;
          const wy = wk.y + side * spread * 0.36;
          if (i === 0) ctx.moveTo(wx, wy);
          else ctx.lineTo(wx, wy);
        }
        ctx.strokeStyle = `rgba(${ir},${ig},${ib},0.16)`;
        ctx.lineWidth = Math.max(0.8, baseUnit * 0.022);
        ctx.stroke();

        ctx.beginPath();
        for (let i = 0; i < b.wake.length; i++) {
          const wk = b.wake[i];
          const p = wk.age / wk.maxAge;
          const spread = wk.span * (0.35 + p * 2.4);
          const wx = wk.x;
          const wy = wk.y + side * spread * 0.36 + 1.4;
          if (i === 0) ctx.moveTo(wx, wy);
          else ctx.lineTo(wx, wy);
        }
        ctx.strokeStyle = `rgba(${Math.min(255, mr + 16)},${Math.min(255, mg + 16)},${Math.min(255, mb + 16)},0.28)`;
        ctx.lineWidth = Math.max(0.7, baseUnit * 0.016);
        ctx.stroke();
      }
    }

    // 內部繪製船體與舟人的共用函數（供正像與水中倒影使用）
    const drawSkiffSilhouette = (isReflection) => {
      const s = baseUnit;
      const alphaMul = isReflection ? 0.26 : 1.0;
      const bodyInk = `rgba(${ir},${ig},${ib},${(0.84 * alphaMul).toFixed(3)})`;
      const canopyInk = `rgba(${ir + 14},${ig + 16},${ib + 18},${(0.74 * alphaMul).toFixed(3)})`;
      const canopyShade = `rgba(${ir},${ig},${ib},${(0.9 * alphaMul).toFixed(3)})`;

      // A. 拱形竹編烏篷（位於船身中前段）
      ctx.fillStyle = canopyInk;
      ctx.beginPath();
      ctx.moveTo(-s * 0.16, -s * 0.04);
      ctx.quadraticCurveTo(s * 0.12, -s * 0.38, s * 0.44, -s * 0.05);
      ctx.lineTo(s * 0.36, s * 0.04);
      ctx.lineTo(-s * 0.14, s * 0.04);
      ctx.closePath();
      ctx.fill();

      // 烏篷竹骨橫紋與微光脊線
      if (!isReflection) {
        ctx.strokeStyle = `rgba(${mr},${mg},${mb},0.22)`;
        ctx.lineWidth = Math.max(0.8, s * 0.015);
        ctx.beginPath();
        ctx.moveTo(-s * 0.1, -s * 0.08);
        ctx.quadraticCurveTo(s * 0.13, -s * 0.32, s * 0.38, -s * 0.08);
        ctx.stroke();

        ctx.strokeStyle = canopyShade;
        ctx.lineWidth = Math.max(0.9, s * 0.018);
        for (const rx of [-0.02, 0.12, 0.26]) {
          ctx.beginPath();
          ctx.moveTo(s * rx, -s * 0.22);
          ctx.lineTo(s * (rx + 0.03), s * 0.02);
          ctx.stroke();
        }
      }

      // B. 船尾戴斗笠搖櫓舟人（隨 oarPhase 前後輕柔擺身）
      const lean = Math.sin(b.oarPhase) * s * 0.055;
      const manX = -s * 0.36;
      const manBaseY = -s * 0.02;

      // 蓑衣身軀
      ctx.fillStyle = bodyInk;
      ctx.beginPath();
      ctx.moveTo(manX - s * 0.07, manBaseY);
      ctx.quadraticCurveTo(manX - s * 0.05 + lean * 0.5, manBaseY - s * 0.18, manX + lean, manBaseY - s * 0.26);
      ctx.quadraticCurveTo(manX + s * 0.09 + lean * 0.6, manBaseY - s * 0.16, manX + s * 0.07, manBaseY);
      ctx.closePath();
      ctx.fill();

      // 竹斗笠
      ctx.beginPath();
      ctx.moveTo(manX - s * 0.11 + lean, manBaseY - s * 0.26);
      ctx.quadraticCurveTo(manX + lean, manBaseY - s * 0.36, manX + s * 0.12 + lean, manBaseY - s * 0.26);
      ctx.quadraticCurveTo(manX + lean, manBaseY - s * 0.23, manX - s * 0.11 + lean, manBaseY - s * 0.26);
      ctx.fill();

      // 長木櫓（隨搖櫓節奏前後划動入水）
      const oarSwing = Math.cos(b.oarPhase) * s * 0.14;
      const oarDepth = Math.sin(b.oarPhase) * s * 0.06;
      ctx.strokeStyle = bodyInk;
      ctx.lineWidth = Math.max(1.2, s * 0.024);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(manX + s * 0.06 + lean, manBaseY - s * 0.18);
      ctx.lineTo(-s * 0.88 + oarSwing, s * 0.14 + oarDepth);
      ctx.stroke();

      // C. 修長微翹江南木舟船身
      ctx.fillStyle = canopyShade;
      ctx.beginPath();
      ctx.moveTo(-s * 0.68, -s * 0.04); // 船尾翹梢
      ctx.quadraticCurveTo(-s * 0.28, s * 0.03, s * 0.74, -s * 0.07); // 船舷上緣（船頭微昂）
      ctx.quadraticCurveTo(s * 0.54, s * 0.14, s * 0.18, s * 0.12); // 船底弧線
      ctx.lineTo(-s * 0.42, s * 0.11);
      ctx.quadraticCurveTo(-s * 0.6, s * 0.08, -s * 0.68, -s * 0.04);
      ctx.closePath();
      ctx.fill();

      // D. 船頭一點溫暖漁火（極含蓄的宣紙暖琥珀微光，隨配樂呼吸）
      const lanternX = s * 0.49;
      const lanternY = -s * 0.09;
      const glowR = s * (0.16 + snd.level * 0.08);
      const glowAlpha = (isReflection ? 0.16 : 0.34) * (0.82 + Math.sin(this.time * 4.2) * 0.18);
      const lg = ctx.createRadialGradient(lanternX, lanternY, 0.5, lanternX, lanternY, glowR);
      lg.addColorStop(0, `rgba(242,196,126,${glowAlpha.toFixed(3)})`);
      lg.addColorStop(0.45, `rgba(214,142,78,${(glowAlpha * 0.42).toFixed(3)})`);
      lg.addColorStop(1, 'rgba(214,142,78,0)');
      ctx.fillStyle = lg;
      ctx.beginPath();
      ctx.arc(lanternX, lanternY, glowR, 0, Math.PI * 2);
      ctx.fill();

      if (!isReflection) {
        ctx.fillStyle = 'rgba(248,220,168,0.85)';
        ctx.beginPath();
        ctx.arc(lanternX, lanternY, Math.max(1.3, s * 0.022), 0, Math.PI * 2);
        ctx.fill();
      }
    };

    // 7. 繪製水中晃動倒影（垂直翻轉＋水平微剪力波動）
    ctx.save();
    ctx.translate(px, py + baseUnit * 0.19);
    const reflShear = Math.sin(this.waterPhase * 0.9 + b.x * 6) * (0.06 + snd.level * 0.09);
    ctx.transform(faceScale, 0, reflShear, -0.68, 0, 0);
    ctx.rotate(-rockTilt * 0.6);
    drawSkiffSilhouette(true);
    ctx.restore();

    // 8. 繪製真實水墨烏篷舟
    ctx.save();
    ctx.translate(px, py);
    ctx.scale(faceScale, 1);
    ctx.rotate(rockTilt * b.dir);
    drawSkiffSilhouette(false);
    ctx.restore();

    // 9. 吃水線處一道柔和亮宣水際反光，將船身自然嵌進湖面
    ctx.strokeStyle = `rgba(${Math.min(255, mr + 16)},${Math.min(255, mg + 16)},${Math.min(255, mb + 16)},0.42)`;
    ctx.lineWidth = Math.max(1.0, baseUnit * 0.018);
    ctx.beginPath();
    ctx.moveTo(px - baseUnit * 0.52, py + baseUnit * 0.11);
    ctx.quadraticCurveTo(px, py + baseUnit * 0.145, px + baseUnit * 0.56, py + baseUnit * 0.1);
    ctx.stroke();

    ctx.restore();
  }

  _projectToScreen(worldVec, camera, w, h) {
    _projTmp.copy(worldVec).project(camera);
    // z > 1 表示位於相機背後
    if (_projTmp.z > 1 || _projTmp.z < -1) return null;
    return {
      x: (_projTmp.x * 0.5 + 0.5) * w,
      y: (-_projTmp.y * 0.5 + 0.5) * h,
    };
  }

  _projectWorldSpanPx(worldVec, worldWidth, camera, w, h) {
    const p0 = this._projectToScreen(worldVec, camera, w, h);
    if (!p0) return 0;
    _camRight.set(1, 0, 0).applyQuaternion(camera.quaternion).multiplyScalar(worldWidth);
    _projSide.copy(worldVec).add(_camRight);
    const p1 = this._projectToScreen(_projSide, camera, w, h);
    if (!p1) return 12;
    return Math.max(4, Math.hypot(p1.x - p0.x, p1.y - p0.y));
  }

  /**
   * 將 3D 瀑布世界座標即時投影至畫面，繪製加速傾瀉的白練水流、飛沫水絲與瀑底翻湧水霧。
   */
  _drawWaterfalls(ctx, w, h, dt, segmentCameras, snd) {
    const flowMul = 1 + snd.level * 0.55 + this.acousticGust * 0.35;
    this.waterfallFlow += dt * flowMul;

    const [mr, mg, mb] = this.mistColor.map(Math.round);
    const [ir, ig, ib] = this.inkColor.map(Math.round);
    const brightR = Math.min(255, mr + 16);
    const brightG = Math.min(255, mg + 16);
    const brightB = Math.min(255, mb + 16);

    // 更新瀑布飛沫粒子進度
    for (const d of this.waterfallDrops) {
      d.t = (d.t + dt * d.speed * flowMul) % 1;
    }

    for (const wf of WATERFALL_ANCHORS) {
      const camEntry = segmentCameras.find((c) => c.segment === wf.segment);
      if (!camEntry || camEntry.weight <= 0.02) continue;

      const { camera, weight } = camEntry;
      const pTop = this._projectToScreen(wf.top, camera, w, h);
      const pMid = this._projectToScreen(wf.mid, camera, w, h);
      const pBot = this._projectToScreen(wf.bot, camera, w, h);
      if (!pTop || !pMid || !pBot) continue;

      // 檢查是否在可視視窗附近
      const minX = Math.min(pTop.x, pMid.x, pBot.x);
      const maxX = Math.max(pTop.x, pMid.x, pBot.x);
      const minY = Math.min(pTop.y, pMid.y, pBot.y);
      const maxY = Math.max(pTop.y, pMid.y, pBot.y);
      if (maxX < -120 || minX > w + 120 || maxY < -120 || minY > h + 120) continue;

      const topW = this._projectWorldSpanPx(wf.top, wf.topWidth, camera, w, h);
      const botW = this._projectWorldSpanPx(wf.bot, wf.botWidth, camera, w, h);
      const fallHeight = Math.max(18, Math.hypot(pBot.x - pTop.x, pBot.y - pTop.y));

      // 二次貝茲取樣函數（精準貼合崖壁微彎弧度）
      const sampleSpine = (t) => {
        const mt = 1 - t;
        return {
          x: mt * mt * pTop.x + 2 * mt * t * pMid.x + t * t * pBot.x,
          y: mt * mt * pTop.y + 2 * mt * t * pMid.y + t * t * pBot.y,
          halfW: lerp(topW, botW, Math.pow(t, 0.85)) * 0.5,
        };
      };

      ctx.save();
      ctx.globalAlpha = clamp(weight * (1 - this.smoothedSeamMist * 0.45), 0, 1);

      // 1. 柔和水瀑基底光帶（微弱淡墨兩側陰影＋宣白流瀑中心，與靜態模型無縫融合）
      const baseGrad = ctx.createLinearGradient(pTop.x, pTop.y, pBot.x, pBot.y);
      baseGrad.addColorStop(0, `rgba(${brightR},${brightG},${brightB},0.05)`);
      baseGrad.addColorStop(0.14, `rgba(${brightR},${brightG},${brightB},0.34)`);
      baseGrad.addColorStop(0.76, `rgba(${brightR},${brightG},${brightB},0.28)`);
      baseGrad.addColorStop(1, `rgba(${mr},${mg},${mb},0)`);
      ctx.lineCap = 'round';
      ctx.strokeStyle = baseGrad;
      ctx.lineWidth = lerp(topW, botW, 0.45) * 0.85;
      ctx.beginPath();
      ctx.moveTo(pTop.x, pTop.y);
      ctx.quadraticCurveTo(pMid.x, pMid.y, pBot.x, pBot.y);
      ctx.stroke();

      // 2. 七股連續下墜的絲綢水練（帶重力加速感與交錯亮暗紋理）
      for (const st of this.waterfallStrands) {
        const segmentsCount = 3;
        for (let segIdx = 0; segIdx < segmentsCount; segIdx++) {
          const rawT = (this.waterfallFlow * st.speed + st.phase + segIdx / segmentsCount) % 1;
          // 重力加速曲線：上部緩緩溢流，中下部飛瀉加速
          const tHead = Math.pow(rawT, 1.28);
          const spanT = 0.24 + rawT * 0.14;
          const tTail = Math.max(0, tHead - spanT);
          if (tHead <= tTail + 0.01) continue;

          const p0 = sampleSpine(tTail);
          const p1 = sampleSpine((tTail + tHead) * 0.5);
          const p2 = sampleSpine(tHead);

          const sway = Math.sin(this.time * 4.5 + st.phase * 6 + segIdx * 2.1) * 0.12;
          const x0 = p0.x + (st.lane + sway) * p0.halfW * 0.72;
          const x1 = p1.x + (st.lane - sway * 0.6) * p1.halfW * 0.78;
          const x2 = p2.x + (st.lane + sway * 0.8) * p2.halfW * 0.86;

          const env = Math.sin(rawT * Math.PI);
          const a = clamp(st.alpha * env * (0.72 + snd.level * 0.35), 0, 0.85);
          if (a < 0.02) continue;

          const strandGrad = ctx.createLinearGradient(x0, p0.y, x2, p2.y);
          strandGrad.addColorStop(0, `rgba(${brightR},${brightG},${brightB},0)`);
          strandGrad.addColorStop(0.45, `rgba(${brightR},${brightG},${brightB},${a.toFixed(3)})`);
          strandGrad.addColorStop(1, `rgba(255,255,255,${(a * 0.85).toFixed(3)})`);

          ctx.strokeStyle = strandGrad;
          ctx.lineWidth = Math.max(1.0, topW * 0.16 * st.widthMul);
          ctx.beginPath();
          ctx.moveTo(x0, p0.y);
          ctx.quadraticCurveTo(x1, p1.y, x2, p2.y);
          ctx.stroke();
        }
      }

      // 3. 飛瀉水花與淡墨細絲（呈現清冽流速與層次）
      for (const d of this.waterfallDrops) {
        const t1 = Math.pow(d.t, 1.38);
        const t0 = Math.max(0, t1 - d.len * (0.65 + t1 * 0.85));
        const aPt = sampleSpine(t0);
        const bPt = sampleSpine(t1);
        const fade = Math.sin(d.t * Math.PI);
        if (fade < 0.04) continue;

        const ax = aPt.x + d.lane * aPt.halfW * 0.58;
        const bx = bPt.x + d.lane * bPt.halfW * 0.68;

        // 偶爾夾雜極淡青墨水影絲，增加水墨層次感而非死白
        const isInkTint = d.size < 1.25;
        ctx.strokeStyle = isInkTint
          ? `rgba(${ir},${ig},${ib},${(d.alpha * fade * 0.28).toFixed(3)})`
          : `rgba(255,255,255,${(d.alpha * fade * 0.88).toFixed(3)})`;
        ctx.lineWidth = Math.max(0.8, (d.size * topW) / 18);
        ctx.beginPath();
        ctx.moveTo(ax, aPt.y);
        ctx.lineTo(bx, bPt.y);
        ctx.stroke();
      }

      // 4. 瀑底翻湧水霧（持續向上緩升、隨聲音增強吐息）
      for (const sp of this.waterfallSprays) {
        const cycle = (this.waterfallFlow * sp.speed + sp.phase / (Math.PI * 2)) % 1;
        const rise = Math.sin(cycle * Math.PI * 0.5) * fallHeight * (0.28 + snd.bass * 0.16);
        const spread = sp.driftX * botW * (0.42 + cycle * 0.55);
        const sx = pBot.x + spread;
        const sy = pBot.y - rise + botW * 0.15;
        const sw = botW * (1.8 + cycle * 1.45) * sp.scale * (1 + snd.bass * 0.35);
        const sh = botW * (0.95 + cycle * 0.85) * sp.scale;
        const sa = Math.sin(cycle * Math.PI) * (0.32 + snd.level * 0.22);
        if (sa < 0.015) continue;

        ctx.save();
        ctx.globalAlpha = clamp(sa * weight, 0, 0.58);
        ctx.drawImage(this.cloudSprites[Math.floor(sp.phase) % 3], sx - sw * 0.5, sy - sh * 0.5, sw, sh);
        ctx.restore();
      }

      ctx.restore();
    }
  }

  /**
   * 隨聲音即時生成的湖面水墨波紋（透視分層：低頻長湧、中頻波紋、高頻水光）。
   */
  _drawSoundWaterPatterns(ctx, w, h, dt, yawDelta, snd) {
    const energy = clamp(snd.level * 1.15 + this.acousticGust * 0.25, 0, 1.35);
    this.waterPhase += dt * (1.1 + energy * 3.8 + snd.mid * 2.4);
    this.waterScrollX -= yawDelta * 3.4;

    // 聲音極靜時僅留幾乎不可察的微瀾；一有樂聲或人聲便清晰浮現水墨紋路
    const baseVis = 0.03 + clamp(energy * 0.92, 0, 0.95);
    if (baseVis < 0.04) return;

    const [ir, ig, ib] = this.inkColor.map(Math.round);
    const [mr, mg, mb] = this.mistColor.map(Math.round);
    const spec = snd.spectrum;
    const rows = 13;
    const cols = 34;

    ctx.save();
    for (let r = 0; r < rows; r++) {
      const df = r / (rows - 1); // 0 = 遠岸細波, 1 = 近岸寬瀾
      const persp = df * df;
      const yBase = h * (0.59 + persp * 0.37);

      // 依遠近調整波幅與線寬
      const amp = (1.6 + persp * 11.5) * (0.28 + snd.bass * 1.05 + snd.mid * 0.85);
      const freq = 0.022 - persp * 0.011;
      const rowAlpha = baseVis * (0.1 + persp * 0.24) * (0.75 + snd.mid * 0.45);
      const specBinOffset = (r * 2) % (spec ? spec.length : 1);

      // 1. 淡墨水波紋主線（使用平滑二次貝茲曲線呈現自然流體波紋）
      const pts = [];
      for (let c = 0; c <= cols; c++) {
        const u = c / cols;
        const x = u * w;
        const specVal = spec
          ? spec[(Math.floor(u * (spec.length - 1)) + specBinOffset) % spec.length]
          : energy * 0.5;
        const edgeEnv = Math.sin(u * Math.PI);
        const wave1 = Math.sin((x - this.waterScrollX) * freq + this.waterPhase + r * 0.9);
        const wave2 = Math.cos(
          (x - this.waterScrollX) * freq * 2.15 - this.waterPhase * 1.45 + r * 1.7
        );
        const localAmp = amp * (0.45 + specVal * 1.15) * (0.35 + edgeEnv * 0.65);
        pts.push([x, yBase + (wave1 * 0.65 + wave2 * 0.35) * localAmp]);
      }

      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let c = 1; c < pts.length - 1; c++) {
        const mx = (pts[c][0] + pts[c + 1][0]) * 0.5;
        const my = (pts[c][1] + pts[c + 1][1]) * 0.5;
        ctx.quadraticCurveTo(pts[c][0], pts[c][1], mx, my);
      }
      const lastPt = pts[pts.length - 1];
      ctx.lineTo(lastPt[0], lastPt[1]);

      ctx.strokeStyle = `rgba(${ir},${ig},${ib},${clamp(rowAlpha, 0, 0.44).toFixed(3)})`;
      ctx.lineWidth = 0.8 + persp * (1.2 + snd.bass * 1.1);
      ctx.stroke();

      // 2. 伴隨一道高頻宣白水光波脊（呈現水面受聲震盪的細膩光紋）
      if (energy > 0.14) {
        const dyGlint = 2.0 + persp * 2.4;
        ctx.beginPath();
        ctx.moveTo(pts[0][0], pts[0][1] + dyGlint);
        for (let c = 1; c < pts.length - 1; c++) {
          const mx = (pts[c][0] + pts[c + 1][0]) * 0.5;
          const my = (pts[c][1] + pts[c + 1][1]) * 0.5 + dyGlint;
          ctx.quadraticCurveTo(pts[c][0], pts[c][1] + dyGlint, mx, my);
        }
        ctx.lineTo(lastPt[0], lastPt[1] + dyGlint);
        const glintAlpha = clamp(
          (0.08 + snd.high * 0.28 + snd.mid * 0.16) * (0.45 + persp * 0.65) * baseVis,
          0,
          0.46
        );
        ctx.strokeStyle = `rgba(${Math.min(255, mr + 14)},${Math.min(255, mg + 14)},${Math.min(255, mb + 14)},${glintAlpha.toFixed(3)})`;
        ctx.lineWidth = 0.7 + persp * 0.9;
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  _drawMistLayer(ctx, w, h, dt, yawDelta, ambientMist, snd) {
    const [mr, mg, mb] = this.mistColor.map(Math.round);
    const [ir, ig, ib] = this.inkColor.map(Math.round);
    const seam = this.smoothedSeamMist;

    // 接縫處柔和漸層薄霧幕（平滑遮住四段交界差異，不呈現僵硬灰板）
    if (seam > 0.01) {
      const veilAlpha = clamp(seam * 0.78, 0, 0.86);
      const grad = ctx.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0, `rgba(${mr},${mg},${mb},${(veilAlpha * 0.85).toFixed(3)})`);
      grad.addColorStop(0.45, `rgba(${mr},${mg},${mb},${veilAlpha.toFixed(3)})`);
      grad.addColorStop(0.75, `rgba(${mr},${mg},${mb},${(veilAlpha * 0.94).toFixed(3)})`);
      grad.addColorStop(1, `rgba(${mr},${mg},${mb},${(veilAlpha * 0.82).toFixed(3)})`);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    }

    // 1. 流動雲煙帶（隨聲音能量加速飄移、低頻膨脹翻湧、突波受風吹捲）
    const soundLevel = snd.level;
    const windBoost = 1 + soundLevel * 4.8 + snd.high * 3.0 + this.acousticGust * 3.5 + seam * 1.1;
    const globalBoost = ambientMist + seam * 0.82 + soundLevel * 0.48 + snd.bass * 0.28;

    for (const c of this.mistClouds) {
      c.x += c.speed * windBoost * dt - yawDelta * 0.0022 * c.depth;
      if (c.x > 1.34) c.x -= 1.68;
      if (c.x < -0.34) c.x += 1.68;

      // 聲音低頻讓雲霧向上蒸騰翻湧，中頻讓雲帶產生有機波浪起伏，高頻激起水平微捲
      const soundLift = -(snd.bass * 42 + this.acousticGust * 22) * c.depth;
      const soundUndulate =
        Math.sin(this.time * (0.45 + snd.mid * 2.8) + c.phase) * (0.012 + soundLevel * 0.042);
      const soundSwirlX =
        Math.cos(this.time * (0.6 + snd.high * 3.0) + c.phase * 1.3) *
        (soundLevel * 28 + this.acousticGust * 20) *
        c.depth;

      const px = c.x * w + c.offsetX + soundSwirlX;
      const py = (c.y + soundUndulate) * h + c.offsetY + soundLift;

      // 滑鼠／觸控揮動撥霧排斥
      for (const s of this.swirls) {
        const dx = px - s.x;
        const dy = py - s.y;
        const dist = Math.hypot(dx, dy);
        if (dist < s.radius && dist > 1) {
          const force = (1 - dist / s.radius) * s.life;
          c.offsetX += (s.vx * 0.45 + (dx / dist) * 14) * force * dt * 6;
          c.offsetY += (s.vy * 0.35 + (dy / dist) * 10) * force * dt * 6;
          c.disperse = Math.min(0.85, c.disperse + force * dt * 2.8);
        }
      }

      // 緩慢回彈聚攏
      c.offsetX *= Math.exp(-dt * 1.1);
      c.offsetY *= Math.exp(-dt * 1.1);
      c.disperse = Math.max(0, c.disperse - dt * 0.38);

      const alpha = clamp(c.alpha * globalBoost * (1 - c.disperse * 0.72), 0, 0.82);
      if (alpha < 0.008) continue;

      const scaleBreath = 1 + snd.bass * 0.6 + soundLevel * 0.28 + seam * 0.42;
      const drawW = w * c.scaleX * scaleBreath;
      const drawH = h * c.scaleY * (1 + snd.bass * 0.52 + seam * 0.35);

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.drawImage(
        this.cloudSprites[c.spriteIdx],
        px - drawW * 0.5,
        py - drawH * 0.5,
        drawW,
        drawH
      );
      ctx.restore();
    }

    // 2. 聲湧山嵐柔煙團（以無硬邊雲霧柔點與淡墨氣暈呈現聲音催動的山谷升騰煙嵐）
    const plumeEnergy = clamp(soundLevel * 1.2 + this.acousticGust * 0.4, 0, 1.35);
    if (plumeEnergy > 0.08) {
      ctx.save();
      for (let i = 0; i < this.smokeRibbons.length; i++) {
        const rb = this.smokeRibbons[i];
        rb.phase += dt * (rb.speed + plumeEnergy * 1.6 + snd.mid * 1.2);
        const sBin = snd.spectrum
          ? snd.spectrum[Math.floor((i / this.smokeRibbons.length) * (snd.spectrum.length - 1))]
          : plumeEnergy * 0.5;

        // 每股煙嵐由 4 團柔邊雲霧貼圖交錯蒸騰，完全無硬線條
        for (let k = 0; k < 4; k++) {
          const u = ((rb.phase * 0.08 + k * 0.27 + i * 0.13) % 1.3) - 0.15;
          const x = u * w + Math.sin(rb.phase + k * 1.7) * (18 + snd.high * 28);
          const y =
            h * rb.yBase -
            (snd.bass * 38 + sBin * 32) * rb.depth +
            Math.cos(rb.phase * 0.85 + k * 2.1 + u * 4.0) * (12 + snd.mid * 24);

          const pW = Math.max(150, w * (0.22 + k * 0.05)) * (0.85 + snd.bass * 0.5 + sBin * 0.35);
          const pH = Math.max(68, h * (0.09 + (k % 2) * 0.04)) * (0.85 + plumeEnergy * 0.42);
          const pAlpha = clamp(
            (0.05 + plumeEnergy * 0.22 + sBin * 0.14) * Math.sin(clamp((u + 0.15) / 1.3, 0, 1) * Math.PI),
            0,
            0.34
          );
          if (pAlpha < 0.01) continue;

          if (rb.inkMix > 0) {
            // 柔邊淡墨煙暈（呼應遠山墨氣）
            const rx = pW * 0.48;
            const g = ctx.createRadialGradient(x, y, rx * 0.08, x, y, rx);
            g.addColorStop(0, `rgba(${ir},${ig},${ib},${(pAlpha * 0.26).toFixed(3)})`);
            g.addColorStop(0.55, `rgba(${mr},${mg},${mb},${(pAlpha * 0.38).toFixed(3)})`);
            g.addColorStop(1, `rgba(${mr},${mg},${mb},0)`);
            ctx.save();
            ctx.translate(x, y);
            ctx.scale(1, pH / pW);
            ctx.fillStyle = g;
            ctx.beginPath();
            ctx.arc(0, 0, rx, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          } else {
            ctx.globalAlpha = pAlpha;
            ctx.drawImage(this.cloudSprites[(i + k) % 3], x - pW * 0.5, y - pH * 0.5, pW, pH);
          }
        }
      }
      ctx.restore();
    }
  }

  _drawRipplesAndBlooms(ctx, dt, yawDelta, useFluidShader = false) {
    const [ir, ig, ib] = this.inkColor.map(Math.round);

    // 水面墨暈擴散（啟用 GPU 液態水波時以柔和宣紙墨暈搭配物理水波，不再畫生硬橢圓細線）
    for (let i = this.ripples.length - 1; i >= 0; i--) {
      const r = this.ripples[i];
      r.age += dt;
      r.x -= yawDelta * 3.8;
      if (r.age >= r.duration) {
        this.ripples.splice(i, 1);
        continue;
      }
      const p = r.age / r.duration;
      const fade = (1 - p) * (1 - p);

      // 中心水墨暈染擴散
      if (p < 0.65) {
        const inkFade = (1 - p / 0.65) * (useFluidShader ? 0.14 : 0.16);
        const rad = r.maxRadius * (0.22 + p * 0.9);
        ctx.save();
        ctx.translate(r.x, r.y);
        ctx.scale(1, r.squash);
        const g = ctx.createRadialGradient(0, 0, rad * 0.18, 0, 0, rad);
        g.addColorStop(0, `rgba(${ir},${ig},${ib},0)`);
        g.addColorStop(0.55, `rgba(${ir},${ig},${ib},${inkFade.toFixed(3)})`);
        g.addColorStop(1, `rgba(${ir},${ig},${ib},0)`);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(0, 0, rad, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      if (useFluidShader) continue;

      // 備援 2D 模式下才繪製細紋同心環
      for (let k = 0; k < r.rings; k++) {
        const rp = clamp(p - k * 0.12, 0, 1);
        if (rp <= 0) continue;
        const radius = r.maxRadius * Math.pow(rp, 0.72);
        const ringAlpha = fade * (0.38 - k * 0.07) * (1 - rp * 0.4);
        if (ringAlpha <= 0.005) continue;

        ctx.save();
        ctx.translate(r.x, r.y);
        ctx.scale(1, r.squash);
        ctx.strokeStyle = `rgba(${ir},${ig},${ib},${ringAlpha.toFixed(3)})`;
        ctx.lineWidth = Math.max(0.7, 2.0 * (1 - rp));
        ctx.beginPath();
        ctx.arc(0, 0, radius, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    }

    // 天際點墨暈開
    for (let i = this.inkBlooms.length - 1; i >= 0; i--) {
      const b = this.inkBlooms[i];
      b.life -= dt * 0.65;
      b.r += (b.maxR - b.r) * dt * 2.2;
      b.x -= yawDelta * 2.1;
      if (b.life <= 0) {
        this.inkBlooms.splice(i, 1);
        continue;
      }
      const g = ctx.createRadialGradient(b.x, b.y, b.r * 0.15, b.x, b.y, b.r);
      g.addColorStop(0, `rgba(${ir},${ig},${ib},${(b.life * 0.12).toFixed(3)})`);
      g.addColorStop(0.65, `rgba(${ir},${ig},${ib},${(b.life * 0.05).toFixed(3)})`);
      g.addColorStop(1, `rgba(${ir},${ig},${ib},0)`);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  _updateMyth(dt, yawDelta, soundLevel) {
    const m = this.myth;
    m.t += dt;

    if (m.phase === 'kun') {
      // 第一幕：巨鯤游淵（於深水優雅擺尾游動）
      const speed = 0.025 + soundLevel * 0.018;
      m.x += m.dir * speed * dt - yawDelta * 0.0024;
      const targetY = 0.785 + Math.sin(this.time * 0.65) * 0.04;
      m.vy = (targetY - m.y) * 4;
      m.y = targetY;
      m.pitch += (Math.sin(this.time * 0.65) * 0.06 - m.pitch) * (1 - Math.exp(-dt * 5));

      if (m.x > 1.2) {
        m.dir = -1;
      } else if (m.x < -0.2) {
        m.dir = 1;
      }

      // 偶爾在巨鯤背脊上方輕掀水波
      if (Math.random() < dt * 0.65 && m.x > 0.1 && m.x < 0.9) {
        this.addWaterRipple(m.x * this.w, m.y * this.h, 0.72);
      }

      // 每隔一段時間於視野中自動破水躍空化鵬
      m.autoCooldown -= dt;
      if (m.autoCooldown <= 0 && m.x > 0.24 && m.x < 0.76) {
        this.summonKunPeng(m.x);
      }
    } else if (m.phase === 'breach') {
      // 第二幕：破水躍空（巨鯤沿高拋弧線騰空躍出水面，持續 1.35 秒）
      const dur = 1.35;
      const p = clamp(m.t / dur, 0, 1);
      const prevX = m.x;
      const prevY = m.y;

      const easeOut = Math.sin(p * Math.PI * 0.5);
      m.x = lerp(m.breachStartX, m.breachApexX, p) - yawDelta * 0.0018;
      m.breachStartX -= yawDelta * 0.0018;
      m.breachApexX -= yawDelta * 0.0018;
      m.y = lerp(0.78, 0.35, easeOut) - Math.sin(p * Math.PI) * 0.045;

      const dx = (m.x - prevX) * this.w;
      const dy = (m.y - prevY) * this.h;
      if (Math.hypot(dx, dy) > 0.2) {
        const targetPitch = Math.atan2(dy, Math.abs(dx) + 0.01);
        m.pitch += (clamp(targetPitch, -0.95, 0.25) - m.pitch) * (1 - Math.exp(-dt * 12));
      }

      // 躍空沿途甩落大量水珠與飛墨
      if (Math.random() < dt * 26) {
        const tailPt = m.lastSpine[Math.min(12, m.lastSpine.length - 1)] || {
          x: m.x * this.w,
          y: m.y * this.h,
        };
        this._spawnInkSplashes(tailPt.x, tailPt.y, 2);
      }

      if (p >= 1) {
        // 抵達高空頂點：從巨鯤全身輪廓採樣 180 顆水墨粒子，啟動幻化漩渦
        this._spawnMorphParticles(this.w, this.h);
        m.phase = 'morph';
        m.t = 0;
      }
    } else if (m.phase === 'morph') {
      // 第三幕：墨粒幻化（魚身崩解為 180 顆旋轉水墨粒子並於空中編織聚合成展翅大鵬，持續 1.9 秒）
      const dur = 1.9;
      const p = clamp(m.t / dur, 0, 1);
      m.x += m.dir * 0.036 * dt - yawDelta * 0.0015;
      m.y = 0.35 - Math.sin(p * Math.PI * 0.5) * 0.045 + Math.sin(this.time * 2.2) * 0.006;
      m.pitch += (-0.12 - m.pitch) * (1 - Math.exp(-dt * 6));

      if (p >= 1) {
        m.phase = 'peng';
        m.t = 0;
        m.trail = [];
      }
    } else if (m.phase === 'peng') {
      // 第四幕：垂天凌雲（大鵬振翅翱翔山巔，翼尖持續飄散水墨羽塵，持續約 11.5 秒）
      const p = clamp(m.t / 11.5, 0, 1);
      m.x += m.dir * (0.048 + soundLevel * 0.022) * dt - yawDelta * 0.0014;
      m.y = 0.305 - Math.sin(p * Math.PI * 0.72) * 0.17 + Math.sin(this.time * 1.45) * 0.012;
      m.trail.push({ x: m.x * this.w, y: m.y * this.h, alpha: 0.26 * (1 - p * 0.7) });
      if (m.trail.length > 30) m.trail.shift();

      // 翼尖偶爾飄落水墨細羽粒子
      if (Math.random() < dt * 14 && m.featherMotes.length < 48) {
        const size = Math.min(this.w, this.h) * 0.062;
        const flap = Math.sin(this.time * 3.1 - 0.65);
        m.featherMotes.push({
          x: m.x * this.w - m.dir * size * (0.9 + Math.random() * 0.65),
          y: m.y * this.h + (-size * 0.85 * flap - size * 0.15) + (Math.random() - 0.5) * 18,
          vx: -m.dir * (18 + Math.random() * 28),
          vy: 8 + Math.random() * 22,
          size: 1.5 + Math.random() * 2.8,
          life: 1.0,
          isLight: Math.random() < 0.25,
        });
      }

      if (p >= 1 || m.x < -0.26 || m.x > 1.26) {
        m.phase = 'kun';
        m.t = 0;
        m.x = m.dir > 0 ? -0.16 : 1.16;
        m.y = 0.79;
        m.pitch = 0;
        m.morphParticles = [];
        m.autoCooldown = 38 + Math.random() * 18;
      }
    }

    // 同步鏡頭水平轉動對粒子與飛羽的微視差
    for (const pt of m.morphParticles) {
      pt.x -= yawDelta * 2.2;
    }
    for (let i = m.featherMotes.length - 1; i >= 0; i--) {
      const fm = m.featherMotes[i];
      fm.x += fm.vx * dt - yawDelta * 2.0;
      fm.y += fm.vy * dt;
      fm.life -= dt * 0.75;
      if (fm.life <= 0) m.featherMotes.splice(i, 1);
    }
  }

  /**
   * 繪製立體水墨巨鯤（水下呈朦朧厚重墨影，躍空時呈清晰濕墨與宣白脊光）。
   */
  _drawKun(ctx, w, h, isAirborne = false) {
    const m = this.myth;
    const [ir, ig, ib] = this.inkColor.map(Math.round);
    const [mr, mg, mb] = this.mistColor.map(Math.round);

    // 幻化初段（前 0.6 秒）巨鯤逐漸化煙消散，把身形交棒給 180 顆旋轉墨粒
    const morphFade = m.phase === 'morph' ? clamp(1 - m.t / 0.58, 0, 1) : 1;
    if (morphFade <= 0.01) return;

    const baseX = m.x * w;
    const baseY = m.y * h;
    const scale = Math.min(w, h) * (isAirborne ? 0.00175 : 0.0015);
    const nodes = 18;
    const spacing = 10.5 * scale;

    // 依前進方向與躍空仰角計算彎曲脊骨（躍空時魚身自然拱成弓形）
    const cosP = Math.cos(m.pitch);
    const sinP = Math.sin(m.pitch);
    const spine = [];
    for (let i = 0; i < nodes; i++) {
      const frac = i / (nodes - 1);
      const waveFreq = isAirborne ? 5.8 : 2.6;
      const swayAmp = (isAirborne ? 5 : 4) + frac * (isAirborne ? 15 : 13);
      const sway = Math.sin(this.time * waveFreq - i * 0.46) * swayAmp * scale;
      // 躍空時加上身體向上拱起的躍浪弧度
      const arch = isAirborne ? -Math.sin(frac * Math.PI) * 15 * scale : 0;

      const localX = -i * spacing;
      const localY = sway * 0.6 + arch;

      const rx = localX * cosP - localY * sinP;
      const ry = localX * sinP + localY * cosP;

      // 豐滿流線巨魚輪廓半寬（寬圓鯤首、厚實魚腹、收束尾柄）
      const profile =
        frac < 0.22
          ? Math.sin((frac / 0.22) * Math.PI * 0.5) * 19.5
          : Math.pow(Math.max(0, 1 - (frac - 0.22) / 0.78), 1.15) * 19.5 + 1.8;

      spine.push({
        x: baseX + m.dir * rx,
        y: baseY + ry,
        r: profile * scale,
        nx: -m.dir * sinP,
        ny: cosP,
      });
    }
    m.lastSpine = spine;

    const baseAlpha = (isAirborne ? 0.84 : 0.42) * morphFade;

    ctx.save();

    // 1. 巨鯤周身柔墨水暈
    const head = spine[2];
    const aura = ctx.createRadialGradient(head.x, head.y, head.r * 0.4, head.x, head.y, head.r * 4.5);
    aura.addColorStop(0, `rgba(${ir},${ig},${ib},${(baseAlpha * 0.22).toFixed(3)})`);
    aura.addColorStop(1, `rgba(${ir},${ig},${ib},0)`);
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(head.x, head.y, head.r * 4.5, 0, Math.PI * 2);
    ctx.fill();

    // 2. 羽狀寬胸鰭（如雙翼雛形，隨游動／躍空舒展）
    const finAnchor = spine[4];
    const finFlap = Math.sin(this.time * (isAirborne ? 5.2 : 2.1)) * 10 * scale;
    for (const side of [-1, 1]) {
      ctx.fillStyle = `rgba(${ir},${ig},${ib},${(baseAlpha * (side < 0 ? 0.45 : 0.65)).toFixed(3)})`;
      ctx.beginPath();
      ctx.moveTo(finAnchor.x, finAnchor.y);
      ctx.quadraticCurveTo(
        finAnchor.x - m.dir * 26 * scale,
        finAnchor.y + side * (28 * scale + finFlap * 0.5),
        finAnchor.x - m.dir * 66 * scale,
        finAnchor.y + side * (36 * scale + finFlap)
      );
      ctx.quadraticCurveTo(
        finAnchor.x - m.dir * 42 * scale,
        finAnchor.y + side * (14 * scale + finFlap * 0.3),
        spine[7].x,
        spine[7].y
      );
      ctx.closePath();
      ctx.fill();
    }

    // 3. 大叉水墨尾鰭（飄逸飛白分叉大尾）
    const tail = spine[spine.length - 1];
    const tailPrev = spine[spine.length - 3];
    const tx = tail.x - tailPrev.x;
    const ty = tail.y - tailPrev.y;
    const tLen = Math.max(1, Math.hypot(tx, ty));
    const ux = tx / tLen;
    const uy = ty / tLen;
    const px = -uy;
    const py = ux;
    const tailWave = Math.sin(this.time * (isAirborne ? 6.5 : 3.0)) * 9 * scale;

    ctx.fillStyle = `rgba(${ir},${ig},${ib},${(baseAlpha * 0.78).toFixed(3)})`;
    ctx.beginPath();
    ctx.moveTo(tail.x, tail.y);
    ctx.quadraticCurveTo(
      tail.x + ux * 28 * scale + px * (26 * scale + tailWave),
      tail.y + uy * 28 * scale + py * (26 * scale + tailWave),
      tail.x + ux * 64 * scale + px * (38 * scale + tailWave),
      tail.y + uy * 64 * scale + py * (38 * scale + tailWave)
    );
    ctx.quadraticCurveTo(
      tail.x + ux * 32 * scale,
      tail.y + uy * 32 * scale,
      tail.x + ux * 60 * scale - px * (34 * scale - tailWave),
      tail.y + uy * 60 * scale - py * (34 * scale - tailWave)
    );
    ctx.quadraticCurveTo(
      tail.x + ux * 24 * scale - px * (22 * scale - tailWave),
      tail.y + uy * 24 * scale - py * (22 * scale - tailWave),
      tail.x,
      tail.y
    );
    ctx.closePath();
    ctx.fill();

    // 4. 完整流線巨魚軀幹多邊形（平滑背線＋腹線）
    const upper = [];
    const lower = [];
    for (let i = 0; i < spine.length; i++) {
      const cur = spine[i];
      const next = spine[Math.min(spine.length - 1, i + 1)];
      const prev = spine[Math.max(0, i - 1)];
      let dx = prev.x - next.x;
      let dy = prev.y - next.y;
      const d = Math.max(1, Math.hypot(dx, dy));
      dx /= d;
      dy /= d;
      const nx = -dy;
      const ny = dx;
      upper.push([cur.x + nx * cur.r, cur.y + ny * cur.r]);
      lower.push([cur.x - nx * cur.r, cur.y - ny * cur.r]);
    }

    const bodyGrad = ctx.createLinearGradient(spine[0].x, spine[0].y, tail.x, tail.y);
    bodyGrad.addColorStop(0, `rgba(${ir},${ig},${ib},${(baseAlpha * 0.96).toFixed(3)})`);
    bodyGrad.addColorStop(0.55, `rgba(${ir + 12},${ig + 16},${ib + 20},${(baseAlpha * 0.88).toFixed(3)})`);
    bodyGrad.addColorStop(1, `rgba(${ir},${ig},${ib},${(baseAlpha * 0.65).toFixed(3)})`);
    ctx.fillStyle = bodyGrad;

    ctx.beginPath();
    ctx.moveTo(spine[0].x + m.dir * 8 * scale, spine[0].y);
    for (let i = 0; i < upper.length; i++) ctx.lineTo(upper[i][0], upper[i][1]);
    for (let i = lower.length - 1; i >= 0; i--) ctx.lineTo(lower[i][0], lower[i][1]);
    ctx.closePath();
    ctx.fill();

    // 5. 躍空時加上一道清亮宣白魚脊水光與魚鬚、點睛，立體感十足
    if (isAirborne) {
      ctx.strokeStyle = `rgba(${Math.min(255, mr + 18)},${Math.min(255, mg + 18)},${Math.min(255, mb + 18)},${(baseAlpha * 0.68).toFixed(3)})`;
      ctx.lineWidth = Math.max(1.2, 2.2 * scale);
      ctx.beginPath();
      for (let i = 1; i < Math.min(12, upper.length); i++) {
        const mx = lerp(upper[i][0], spine[i].x, 0.35);
        const my = lerp(upper[i][1], spine[i].y, 0.35);
        if (i === 1) ctx.moveTo(mx, my);
        else ctx.lineTo(mx, my);
      }
      ctx.stroke();

      // 飄逸魚鬚（古畫巨鯤神韻）
      ctx.strokeStyle = `rgba(${ir},${ig},${ib},${(baseAlpha * 0.55).toFixed(3)})`;
      ctx.lineWidth = Math.max(1, 1.5 * scale);
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(spine[0].x, spine[0].y + s * 4 * scale);
        ctx.quadraticCurveTo(
          spine[0].x - m.dir * 16 * scale,
          spine[0].y + s * (16 * scale + Math.sin(this.time * 7) * 5 * scale),
          spine[0].x - m.dir * 34 * scale,
          spine[0].y + s * (22 * scale)
        );
        ctx.stroke();
      }
    }

    ctx.restore();
  }

  /**
   * 於躍空最高點，直接從巨鯤軀幹、魚鰭、尾鰭採樣 180 顆水墨粒子並指派大鵬對應解剖位置。
   */
  _spawnMorphParticles(w, h) {
    const m = this.myth;
    const spine = m.lastSpine.length
      ? m.lastSpine
      : [{ x: m.x * w, y: m.y * h, r: 22 }];

    const count = 180;
    const parts = [];
    for (let i = 0; i < count; i++) {
      const nodeIdx = Math.floor((i / count) * spine.length);
      const node = spine[Math.min(spine.length - 1, nodeIdx)];
      const spread = (Math.random() - 0.5) * 2.2;
      const sx = node.x + (Math.random() - 0.5) * node.r * 1.8;
      const sy = node.y + spread * node.r * 1.15;

      // 依序指派每顆粒子將要編織成大鵬的哪個部位
      const roleRand = i / count;
      let role = 'nearWing';
      if (roleRand < 0.36) role = 'nearWing';
      else if (roleRand < 0.66) role = 'farWing';
      else if (roleRand < 0.84) role = 'body';
      else role = 'tail';

      const angle = Math.random() * Math.PI * 2;
      const burstSpd = 65 + Math.random() * 190;

      parts.push({
        x: sx,
        y: sy,
        prevX: sx,
        prevY: sy,
        vx: Math.cos(angle) * burstSpd + m.dir * 30,
        vy: Math.sin(angle) * burstSpd - 28,
        role,
        u: Math.random(),
        v: Math.random(),
        swirlDir: i % 2 === 0 ? 1 : -1,
        swirlRadius: 18 + Math.random() * 68,
        swirlSpeed: 2.8 + Math.random() * 3.4,
        phase: Math.random() * Math.PI * 2,
        size: 1.8 + Math.random() * 4.4,
        isLight: Math.random() < 0.26, // 26% 宣白飛白粒子、74% 濃淡松煙墨粒
        delay: Math.random() * 0.22,
      });
    }
    m.morphParticles = parts;
  }

  /**
   * 計算每顆幻化粒子在「即時振翅大鵬」身上的目標像素座標。
   */
  _samplePengTarget(pt, px, py, size, dir, flap, flapOuter) {
    let lx = 0;
    let ly = 0;

    if (pt.role === 'body') {
      // 軀幹與昂首
      lx = lerp(-size * 0.58, size * 0.78, pt.u);
      ly = (pt.v - 0.5) * size * 0.28 * Math.sin(pt.u * Math.PI) - size * 0.05 * pt.u;
    } else if (pt.role === 'nearWing' || pt.role === 'farWing') {
      const ws = pt.role === 'nearWing' ? 1.12 : 0.88;
      const yOff = pt.role === 'nearWing' ? size * 0.02 : -size * 0.06;
      const phaseLift = pt.role === 'nearWing' ? 0 : -size * 0.16;

      const tipX = -size * 1.55 * ws;
      const tipY = (-size * 0.96 * flapOuter - size * 0.28 + phaseLift) * ws;
      const midX = -size * 0.44 * ws;
      const midY = (-size * 0.6 * flap - size * 0.22 + phaseLift) * ws;

      const t = pt.u;
      const mt = 1 - t;
      // 沿翼前緣二次曲線採樣，再依 pt.v 分布至羽翼寬度
      const leadX = mt * mt * (size * 0.3) + 2 * mt * t * midX + t * t * tipX;
      const leadY = mt * mt * yOff + 2 * mt * t * midY + t * t * tipY;
      const trailX = lerp(-size * 0.24, tipX - size * 0.18, t);
      const trailY = lerp(yOff + size * 0.14, tipY + size * 0.24, t);
      lx = lerp(leadX, trailX, pt.v);
      ly = lerp(leadY, trailY, pt.v);
    } else {
      // 飄逸長尾羽
      const t = pt.u;
      lx = lerp(-size * 0.48, -size * 2.25, t);
      ly =
        size * (0.06 + t * 0.14) +
        Math.sin(this.time * 3.0 + t * 4.5 + pt.v * 2) * size * 0.14 * t;
    }

    // 套用與大鵬本體相同的方向翻轉與微仰角
    const rot = -0.1 + flap * 0.05;
    const cosR = Math.cos(rot);
    const sinR = Math.sin(rot);
    const rx = (lx * cosR - ly * sinR) * dir;
    const ry = lx * sinR + ly * cosR;
    return { x: px + rx, y: py + ry };
  }

  _drawSplashesOnly(ctx, dt) {
    const m = this.myth;
    const [ir, ig, ib] = this.inkColor.map(Math.round);
    const [mr, mg, mb] = this.mistColor.map(Math.round);

    for (let i = m.splashes.length - 1; i >= 0; i--) {
      const sp = m.splashes[i];
      sp.x += sp.vx * dt;
      sp.y += sp.vy * dt;
      sp.vy += 170 * dt;
      sp.life -= sp.decay * dt;
      if (sp.life <= 0) {
        m.splashes.splice(i, 1);
        continue;
      }
      const isWhite = i % 3 === 0;
      ctx.fillStyle = isWhite
        ? `rgba(${Math.min(255, mr + 18)},${Math.min(255, mg + 18)},${Math.min(255, mb + 18)},${(sp.life * 0.72).toFixed(3)})`
        : `rgba(${ir},${ig},${ib},${(sp.life * 0.34).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, sp.size * (1.15 - sp.life * 0.35), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  /**
   * 繪製 180 顆水墨粒子從「巨鯤」爆散成墨渦、再高速收束編織成「大鵬」的動態過程。
   */
  _drawMorphParticles(ctx, w, h, dt) {
    const m = this.myth;
    if (!m.morphParticles.length) return;

    const [ir, ig, ib] = this.inkColor.map(Math.round);
    const [mr, mg, mb] = this.mistColor.map(Math.round);

    const px = m.x * w;
    const py = m.y * h;
    const size = Math.min(w, h) * 0.062;
    const flap = Math.sin(this.time * 3.1);
    const flapOuter = Math.sin(this.time * 3.1 - 0.65);

    const morphProgress = m.phase === 'morph' ? clamp(m.t / 1.9, 0, 1) : 1;
    // 大鵬完全成形後，剩餘粒子在 0.8 秒內優雅融化進羽翼裡
    const postFade = m.phase === 'peng' ? clamp(1 - m.t / 0.85, 0, 1) : 1;
    if (postFade <= 0.01) {
      m.morphParticles = [];
      return;
    }

    ctx.save();
    ctx.lineCap = 'round';

    for (const pt of m.morphParticles) {
      pt.prevX = pt.x;
      pt.prevY = pt.y;

      const localP = clamp((morphProgress - pt.delay) / (1 - pt.delay), 0, 1);
      const target = this._samplePengTarget(pt, px, py, size, m.dir, flap, flapOuter);

      if (localP < 0.28) {
        // 前段：從魚身炸開旋轉成書法墨渦
        pt.x += pt.vx * dt;
        pt.y += pt.vy * dt;
        pt.vx *= Math.exp(-dt * 2.4);
        pt.vy *= Math.exp(-dt * 2.4);
      } else {
        // 中後段：帶漩渦切向飛舞並精準吸向振翅大鵬輪廓
        const gatherP = clamp((localP - 0.28) / 0.72, 0, 1);
        const vortexAmp = Math.sin(gatherP * Math.PI) * pt.swirlRadius * (1 - gatherP * 0.75);
        const ang = pt.phase + this.time * pt.swirlSpeed * pt.swirlDir;
        const aimX = target.x + Math.cos(ang) * vortexAmp;
        const aimY = target.y + Math.sin(ang) * vortexAmp * 0.65;

        const pull = 1 - Math.exp(-dt * (4.5 + gatherP * 14));
        pt.x += (aimX - pt.x) * pull;
        pt.y += (aimY - pt.y) * pull;
      }

      const alpha = (pt.isLight ? 0.56 : 0.62) * postFade * (0.4 + Math.sin(localP * Math.PI * 0.85) * 0.6);
      if (alpha < 0.02) continue;

      const rgb = pt.isLight
        ? `${Math.min(255, mr + 18)},${Math.min(255, mg + 18)},${Math.min(255, mb + 18)}`
        : `${ir},${ig},${ib}`;

      // 柔和漸淡的飛白墨羽拖絲（限制最大長度並使用漸層消隱，絕不產生生硬直線條或雜亂圓點）
      const dx = pt.x - pt.prevX;
      const dy = pt.y - pt.prevY;
      const spd = Math.hypot(dx, dy);
      if (spd > 1.4) {
        const tailLen = Math.min(20, spd * 1.15);
        const ux = dx / spd;
        const uy = dy / spd;
        const tx = pt.x - ux * tailLen;
        const ty = pt.y - uy * tailLen;
        const grad = ctx.createLinearGradient(pt.x, pt.y, tx, ty);
        grad.addColorStop(0, `rgba(${rgb},${(alpha * 0.72).toFixed(3)})`);
        grad.addColorStop(1, `rgba(${rgb},0)`);
        ctx.strokeStyle = grad;
        ctx.lineWidth = Math.max(0.9, pt.size * 0.62);
        ctx.beginPath();
        ctx.moveTo(tx, ty);
        ctx.lineTo(pt.x, pt.y);
        ctx.stroke();
      }
      const puffR = pt.size * 1.15;
      const rg = ctx.createRadialGradient(pt.x, pt.y, 0, pt.x, pt.y, puffR);
      rg.addColorStop(0, `rgba(${rgb},${(alpha * 0.65).toFixed(3)})`);
      rg.addColorStop(1, `rgba(${rgb},0)`);
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, puffR, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  _drawPengAndSplashes(ctx, w, h, dt) {
    const m = this.myth;
    const [ir, ig, ib] = this.inkColor.map(Math.round);
    const [mr, mg, mb] = this.mistColor.map(Math.round);

    // 1. 剩餘破水飛墨粒子
    this._drawSplashesOnly(ctx, dt);

    // 2. 翼尖飄落的水墨羽塵
    for (const fm of m.featherMotes) {
      ctx.fillStyle = fm.isLight
        ? `rgba(${Math.min(255, mr + 16)},${Math.min(255, mg + 16)},${Math.min(255, mb + 16)},${(fm.life * 0.55).toFixed(3)})`
        : `rgba(${ir},${ig},${ib},${(fm.life * 0.45).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(fm.x, fm.y, fm.size * fm.life, 0, Math.PI * 2);
      ctx.fill();
    }

    // 3. 雲霧水墨拖尾
    if (m.trail.length > 2) {
      ctx.save();
      for (let i = 1; i < m.trail.length; i++) {
        const a = m.trail[i - 1];
        const b = m.trail[i];
        const frac = i / m.trail.length;
        ctx.strokeStyle = `rgba(${ir},${ig},${ib},${(frac * 0.12).toFixed(3)})`;
        ctx.lineWidth = (1 - frac) * 11 + 1.5;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 4. 繪製垂天大鵬本體（於 morph 後半段隨 180 顆粒子匯聚漸次凝結成形）
    const fadeIn = m.phase === 'morph' ? clamp((m.t - 1.05) / 0.85, 0, 1) : 1;
    const fadeOut = m.phase === 'peng' ? clamp(1 - Math.max(0, m.t - 8.5) / 3.0, 0, 1) : 1;
    const alpha = fadeIn * fadeOut;
    if (alpha <= 0.01) return;

    const px = m.x * w;
    const py = m.y * h;
    const size = Math.min(w, h) * 0.062 * (0.9 + fadeIn * 0.12);
    const flap = Math.sin(this.time * 3.1);
    const flapOuter = Math.sin(this.time * 3.1 - 0.65);

    ctx.save();
    ctx.translate(px, py);
    ctx.scale(m.dir, 1);
    ctx.rotate(-0.1 + flap * 0.05);

    // 羽翼背後柔墨氣暈
    const aura = ctx.createRadialGradient(0, 0, size * 0.1, 0, 0, size * 2.1);
    aura.addColorStop(0, `rgba(${ir},${ig},${ib},${(0.15 * alpha).toFixed(3)})`);
    aura.addColorStop(1, `rgba(${ir},${ig},${ib},0)`);
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(0, 0, size * 2.1, 0, Math.PI * 2);
    ctx.fill();

    // 軀幹與昂首筆觸
    ctx.fillStyle = `rgba(${ir},${ig},${ib},${(0.76 * alpha).toFixed(3)})`;
    ctx.beginPath();
    ctx.moveTo(size * 0.78, -size * 0.08);
    ctx.quadraticCurveTo(size * 0.24, -size * 0.22, -size * 0.58, size * 0.06);
    ctx.quadraticCurveTo(size * 0.16, size * 0.16, size * 0.78, -size * 0.08);
    ctx.fill();

    // 垂天雙翼（遠翼＋近翼，寫意飛白羽毛）
    const drawWing = (wingScale, yOffset, opacityMul, phaseLift) => {
      const tipX = -size * 1.55 * wingScale;
      const tipY = (-size * 0.96 * flapOuter - size * 0.28 + phaseLift) * wingScale;
      const midX = -size * 0.44 * wingScale;
      const midY = (-size * 0.6 * flap - size * 0.22 + phaseLift) * wingScale;

      ctx.fillStyle = `rgba(${ir},${ig},${ib},${(0.7 * opacityMul * alpha).toFixed(3)})`;
      ctx.beginPath();
      ctx.moveTo(size * 0.3, yOffset);
      ctx.quadraticCurveTo(midX, midY, tipX, tipY);
      ctx.quadraticCurveTo(midX - size * 0.36, midY + size * 0.38, -size * 0.24, yOffset + size * 0.14);
      ctx.closePath();
      ctx.fill();

      // 羽尖寫意飛絲
      ctx.strokeStyle = `rgba(${ir},${ig},${ib},${(0.38 * opacityMul * alpha).toFixed(3)})`;
      ctx.lineWidth = 1.5;
      for (let f = 0; f < 4; f++) {
        ctx.beginPath();
        ctx.moveTo(tipX + f * size * 0.16, tipY + f * size * 0.09);
        ctx.quadraticCurveTo(
          tipX - size * 0.28,
          tipY + size * 0.14 + f * 4,
          tipX - size * 0.54,
          tipY + size * 0.04 + f * 6
        );
        ctx.stroke();
      }
    };

    drawWing(0.88, -size * 0.06, 0.6, -size * 0.16);
    drawWing(1.12, size * 0.02, 1.0, 0);

    // 飄帶長尾羽
    ctx.strokeStyle = `rgba(${ir},${ig},${ib},${(0.46 * alpha).toFixed(3)})`;
    ctx.lineWidth = 2.1;
    ctx.lineCap = 'round';
    for (let t = 0; t < 2; t++) {
      ctx.beginPath();
      ctx.moveTo(-size * 0.48, size * 0.05);
      ctx.bezierCurveTo(
        -size * 1.08,
        size * (0.22 + t * 0.1) + Math.sin(this.time * 3 + t) * 7,
        -size * 1.6,
        size * (-0.08 + t * 0.18),
        -size * 2.25,
        size * (0.14 + t * 0.14)
      );
      ctx.stroke();
    }

    ctx.restore();
  }

  _drawDistantBirds(ctx, w, h, dt, yawDelta) {
    const [ir, ig, ib] = this.inkColor.map(Math.round);

    // 偶爾在遠峰間補入一組水墨歸鴻
    if (this.creaturesEnabled && this.birds.length < 3 && Math.random() < dt * 0.08) {
      const dir = Math.random() > 0.5 ? 1 : -1;
      this._spawnDistantFlock(dir > 0 ? -0.05 : 1.05, 0.16 + Math.random() * 0.18, 3 + Math.floor(Math.random() * 3), dir);
    }

    for (let i = this.birds.length - 1; i >= 0; i--) {
      const b = this.birds[i];
      b.x += b.vx * dt - yawDelta * 0.0012;
      b.y += b.vy * dt + Math.sin(this.time * 1.2 + b.wingPhase) * 0.003 * dt;
      b.wingPhase += b.wingSpeed * dt;

      if (b.x < -0.18 || b.x > 1.18 || b.y < -0.1 || b.y > 0.65) {
        this.birds.splice(i, 1);
        continue;
      }

      const px = b.x * w;
      const py = b.y * h;
      const wing = Math.sin(b.wingPhase) * b.size * 0.65;

      ctx.save();
      ctx.strokeStyle = `rgba(${ir},${ig},${ib},${b.alpha.toFixed(3)})`;
      ctx.lineWidth = 1.3;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(px - b.size, py + wing);
      ctx.quadraticCurveTo(px - b.size * 0.35, py - b.size * 0.45, px, py);
      ctx.quadraticCurveTo(px + b.size * 0.35, py - b.size * 0.45, px + b.size, py + wing);
      ctx.stroke();
      ctx.restore();
    }
  }

  _drawSeasonParticles(ctx, w, h, dt, yawDelta, micIntensity) {
    const s = this.seasonId;
    const wind = 1 + micIntensity * 2.4;

    for (const p of this.particles) {
      if (s === 'misty') {
        // 細密江南煙雨絲
        p.x += p.vx * wind * dt - yawDelta * 0.0018 * p.depth;
        p.y += p.vy * dt;
        if (p.y > 1.04) {
          // 偶爾在落水處激起極細微雨滴漣漪
          if (Math.random() < 0.035 && this.ripples.length < 10) {
            this.addWaterRipple(p.x * w, h * (0.64 + Math.random() * 0.28), 0.38);
          }
          Object.assign(p, this._makeParticle('misty', false));
        }
        if (p.x < -0.05) p.x += 1.1;
        if (p.x > 1.05) p.x -= 1.1;

        const px = p.x * w;
        const py = p.y * h;
        ctx.strokeStyle = `rgba(92,102,108,${p.alpha.toFixed(3)})`;
        ctx.lineWidth = 0.85;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px + p.vx * 65, py + p.len);
        ctx.stroke();
      } else if (s === 'spring' || s === 'autumn') {
        // 飄落花瓣或秋楓紅葉
        p.x += (p.vx * wind + Math.sin(this.time * 1.4 + p.phase) * 0.015) * dt - yawDelta * 0.002 * p.depth;
        p.y += p.vy * dt;
        p.rot += p.rotSpeed * dt;
        if (p.y > 1.06) Object.assign(p, this._makeParticle(s, false));
        if (p.x < -0.08) p.x += 1.16;
        if (p.x > 1.08) p.x -= 1.16;

        const px = p.x * w;
        const py = p.y * h;
        const flip = 0.35 + Math.abs(Math.cos(this.time * 2.1 + p.phase)) * 0.65;
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(p.rot);
        ctx.scale(1, flip);
        ctx.fillStyle = `rgba(${p.tint},${p.alpha.toFixed(3)})`;
        ctx.beginPath();
        if (s === 'spring') {
          ctx.ellipse(0, 0, p.size, p.size * 0.56, 0, 0, Math.PI * 2);
        } else {
          // 寫意楓葉菱片
          ctx.moveTo(0, -p.size);
          ctx.quadraticCurveTo(p.size * 0.8, -p.size * 0.2, p.size * 0.55, p.size * 0.7);
          ctx.lineTo(0, p.size * 0.38);
          ctx.lineTo(-p.size * 0.55, p.size * 0.7);
          ctx.quadraticCurveTo(-p.size * 0.8, -p.size * 0.2, 0, -p.size);
        }
        ctx.fill();
        ctx.restore();
      } else {
        // 寒江飛雪
        p.x += (p.vx * wind + Math.sin(this.time * 0.9 + p.phase) * 0.012) * dt - yawDelta * 0.0018 * p.depth;
        p.y += p.vy * dt;
        if (p.y > 1.05) Object.assign(p, this._makeParticle('winter', false));
        if (p.x < -0.05) p.x += 1.1;
        if (p.x > 1.05) p.x -= 1.1;

        const px = p.x * w;
        const py = p.y * h;
        const r = p.size * p.depth;
        const g = ctx.createRadialGradient(px, py, 0, px, py, r * 1.8);
        g.addColorStop(0, `rgba(255,255,255,${p.alpha.toFixed(3)})`);
        g.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(px, py, r * 1.8, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  _drawScrollVignette(ctx, w, h) {
    const [mr, mg, mb] = this.mistColor.map(Math.round);
    const edge = ctx.createRadialGradient(
      w * 0.5,
      h * 0.5,
      Math.min(w, h) * 0.36,
      w * 0.5,
      h * 0.5,
      Math.max(w, h) * 0.76
    );
    edge.addColorStop(0, 'rgba(0,0,0,0)');
    edge.addColorStop(1, `rgba(${mr - 18},${mg - 18},${mb - 20},0.22)`);
    ctx.fillStyle = edge;
    ctx.fillRect(0, 0, w, h);
  }
}
