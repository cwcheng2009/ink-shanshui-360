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
const smoothstep = (e0, e1, x) => {
  const t = clamp((x - e0) / Math.max(1e-5, e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};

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

    // 聲動墨塵浮粒（140 顆多層次松煙墨粒、宣白微光與極淡桃紅花塵：遇聲高速彈射脫離，靜時緩速回聚歸位）
    this.soundMotesEnabled = false;
    this.soundMotesFade = 0;
    this.soundMotes = Array.from({ length: 140 }, (_, i) => {
      const homeX = Math.random();
      const homeY = 0.14 + Math.random() * 0.72;
      return {
        homeX,
        homeY,
        x: homeX,
        y: homeY,
        ox: 0,
        oy: 0,
        vx: 0,
        vy: 0,
        energy: 0,
        burstAngle: -Math.PI * 0.5 + (Math.random() - 0.5) * Math.PI * 1.45,
        detachSpeed: 0.30 + Math.random() * 0.44,
        coalesceRate: 0.58 + Math.random() * 0.44,
        depth: 0.35 + (i / 140) * 0.65,
        size: 1.5 + Math.random() * 3.3,
        phase: Math.random() * Math.PI * 2,
        bandIdx: i % 24,
        baseSpeedY: 0.018 + Math.random() * 0.03,
        tone: i % 7 === 0 ? 'blossom' : i % 3 === 0 ? 'light' : 'ink',
      };
    });

    // 「聆風」遠山山脊邊緣飄散水墨微粒（120 顆輕量墨點，沿遠山稜線隨風斜吹飄散，與 GPU 遠山點雲邊緣擾動相輔相成，手機與一般電腦皆 60fps！）
    this.mountainEdgeMotes = Array.from({ length: 120 }, (_, i) => {
      const rx = (i + Math.random()) / 120;
      const ridgeY = 0.24 + Math.sin(rx * Math.PI * 3.1 + 0.6) * 0.085 + Math.cos(rx * Math.PI * 5.7) * 0.045;
      return {
        homeX: rx,
        homeY: clamp(ridgeY + (Math.random() - 0.5) * 0.09, 0.11, 0.43),
        x: rx,
        y: clamp(ridgeY, 0.11, 0.43),
        age: Math.random(),
        life: 0.75 + Math.random() * 1.15,
        size: 1.0 + Math.random() * 2.1,
        phase: Math.random() * Math.PI * 2,
        tone: i % 4 === 0 ? 'mist' : i % 3 === 0 ? 'mid' : 'ink',
      };
    });
    this.mtnEdgeVis = 0;

    // 鯤鵬五階段狀態機：'kun' (巨鯤游淵) -> 'breach' (破水躍空) -> 'morph' (墨粒幻化) -> 'soar_out' (飛出山水入海) -> 'sea_voyage' (北冥滄海遠眺山水) -> 'return_shore' (歸航入畫)
    this.oceanProgress = 0;
    this.targetOcean = 0;
    this.seaSkimEvent = null; // 當大鵬掠海擊水時通知 GPU 海面產生真實液態大浪環

    this.myth = {
      phase: 'kun',
      t: 0,
      dir: 1,
      facing: 1, // 平滑轉向插值（-1 左飛 .. +1 右飛），呈現優雅盤旋側身
      x: 0.24,
      y: 0.78,
      depthZ: 0.9, // 遠近透視深度（0.4 = 遠在山巒之際，1.4 = 掠過前景大海）
      vx: 0,
      vy: 0,
      pitch: 0,
      breachStartX: 0.28,
      breachApexX: 0.5,
      swoopTimer: 0,
      swoopTargetX: 0.5,
      autoCooldown: 34,
      trail: [],
      splashes: [],
      morphParticles: [],
      featherMotes: [],
      lastSpine: [],
      lastKunPose: null,
    };

    // 載入水墨手繪「巨鯤」與「大鵬」去背透明圖層，並自動採樣輪廓墨色與桃紅羽尖供粒子幻化使用
    this.mythSprites = {
      kun: null,
      peng: null,
      kunSamples: [],
      pengSamples: [],
    };
    this._loadMythSprites();

    this.resize();
  }

  _loadMythSprites() {
    const loadOne = (key, url) => {
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => {
        this.mythSprites[key] = img;
        this.mythSprites[`${key}Samples`] = this._sampleSpritePoints(img, 220);
      };
      img.onerror = () => {
        console.warn(`[InkAtmosphere] 無法載入 ${url}，沿用程式水墨繪製`);
      };
      img.src = url;
    };
    loadOne('kun', './assets/sprites/kun.png');
    loadOne('peng', './assets/sprites/peng.png');
  }

  _sampleSpritePoints(img, count = 220) {
    try {
      const sw = 128;
      const sh = Math.max(32, Math.round((img.height / Math.max(1, img.width)) * sw));
      const c = document.createElement('canvas');
      c.width = sw;
      c.height = sh;
      const g = c.getContext('2d');
      g.drawImage(img, 0, 0, sw, sh);
      const data = g.getImageData(0, 0, sw, sh).data;
      const candidates = [];
      for (let y = 0; y < sh; y++) {
        for (let x = 0; x < sw; x++) {
          const idx = (y * sw + x) * 4;
          const a = data[idx + 3];
          if (a > 72) {
            candidates.push({
              u: (x + 0.5) / sw - 0.5, // -0.5 .. +0.5
              v: (y + 0.5) / sh - 0.5, // -0.5 .. +0.5
              r: data[idx],
              g: data[idx + 1],
              b: data[idx + 2],
            });
          }
        }
      }
      if (!candidates.length) return [];
      // 均勻抽樣並稍微打散順序，讓粒子幻化覆蓋全身與翼尖桃紅筆觸
      const step = Math.max(1, candidates.length / count);
      const out = [];
      for (let i = 0; i < count; i++) {
        const pick = candidates[Math.min(candidates.length - 1, Math.floor(i * step + Math.random() * step * 0.65))];
        out.push(pick);
      }
      return out;
    } catch {
      return [];
    }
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

  getMythState() {
    return {
      enabled: this.creaturesEnabled,
      phase: this.myth.phase,
      t: this.myth.t,
      x: this.myth.x,
      y: this.myth.y,
      vx: this.myth.vx || 0,
      vy: this.myth.vy || 0,
      dir: this.myth.dir,
      loopDir: this.myth.loopDir || this.myth.dir || 1,
      loopProgress: this.myth.loopProgress || 0,
      facing: this.myth.facing,
      depthZ: this.myth.depthZ,
      pitch: this.myth.pitch,
      swoopTimer: this.myth.swoopTimer,
    };
  }

  getOceanProgress() {
    return this.oceanProgress;
  }

  isInOceanRealm() {
    return this.targetOcean > 0.5 || this.oceanProgress > 0.35;
  }

  consumeSeaSkimEvent() {
    const evt = this.seaSkimEvent;
    this.seaSkimEvent = null;
    return evt;
  }

  /**
   * 讓大鵬盤旋歸返遠方山水，鏡頭自北冥滄海絲滑飛回煙雨水鄉。
   */
  returnFromOcean() {
    const m = this.myth;
    this.targetOcean = 0;
    if (m.phase === 'soar_out' || m.phase === 'sea_voyage') {
      m.phase = 'return_shore';
      m.t = 0;
      m.swoopTimer = 0;
      m.returnStartX = clamp(m.x, 0.16, 0.84);
      m.returnStartY = clamp(m.y, 0.16, 0.56);
      m.loopDir = m.returnStartX >= 0.5 ? -1 : 1;
      const isPortrait = this.w < this.h;
      m.loopCx = 0.5;
      m.loopCy = 0.315;
      m.loopRx = isPortrait ? 0.165 : 0.205;
      m.loopRy = isPortrait ? 0.095 : 0.105;
      m.returnPlunged = false;
      m.returnMorphSpawned = false;
      m.loopProgress = 0;
      m.trail = [];
      return true;
    }
    return false;
  }

  /**
   * 喚起「巨鯤破水躍空 → 空中緩繞一圈邊顆粒化邊化為大鵬 → 飛出山水進入延伸大海」；若已置身滄海，則觸發大鵬低空掠海擊水。
   */
  summonKunPeng(fromX = null) {
    this.creaturesEnabled = true;
    const m = this.myth;
    if (m.phase === 'sea_voyage') {
      // 已在滄海遠眺模式：觸發大鵬低空掠海「水擊三千里」俯衝
      m.swoopTimer = 2.6;
      m.swoopTargetX = fromX !== null ? clamp(fromX, 0.22, 0.78) : 0.5;
      return 'swoop';
    }
    if (m.phase === 'breach' || m.phase === 'morph' || m.phase === 'soar_out' || m.phase === 'return_shore') {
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
    const startX = fromX !== null ? clamp(fromX, 0.24, 0.76) : clamp(m.x, 0.26, 0.74);
    m.x = startX;
    m.y = 0.785;
    m.vx = 0;
    m.vy = 0;
    m.depthZ = 0.92;
    m.breachStartX = startX;
    const loopDir = startX <= 0.52 ? 1 : -1;
    m.dir = loopDir;
    m.loopDir = loopDir;
    m.loopProgress = 0;
    m.facing = loopDir;
    // 空中 360° 緩繞橢圓中心與起點（略收半徑，確保巨鯤與展翼大鵬全程 100% 落在畫幅留白內、絕不裁切邊緣！）
    m.loopCx = 0.5;
    m.loopCy = 0.375;
    m.loopRx = 0.195;
    m.loopRy = 0.108;
    m.breachApexX = m.loopCx + loopDir * m.loopRx;
    m.pitch = -0.18;
    m.splashes = [];
    m.morphParticles = [];
    m.trail = [];

    // 破水瞬間於江面激起巨大同心墨漪與沖天水花
    this.addWaterRipple(m.x * this.w, this.h * 0.72, 1.85);
    this.addWaterRipple(m.x * this.w + loopDir * 28, this.h * 0.74, 1.25);
    this._spawnInkSplashes(m.x * this.w, this.h * 0.70, 28);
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
    wind = null,
    segmentCameras = [],
    useFluidShader = false,
    use3DKunPeng = false,
    boatAnchor = null,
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
      micActive: false,
      source: 'off',
    };
    const wnd = wind || { vx: 0.03, vy: 0.03, speed: 0, dir: 1, gust: 0 };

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

    // 2. 3D 鎖定流動飛瀑（於水鄉模式清晰流瀉，飛出大海遠眺時自然淡入遠嵐）
    if (segmentCameras.length && this.oceanProgress < 0.72) {
      ctx.save();
      ctx.globalAlpha = clamp(1 - this.oceanProgress * 1.5, 0, 1);
      this._drawWaterfalls(ctx, w, h, dt, segmentCameras, snd);
      ctx.restore();
    }

    // 3. 潛游巨鯤狀態更新（由真 3D 雕塑層繪製；若 3D 未就緒則退回 2D 備援）
    if (this.creaturesEnabled) {
      this._updateMyth(dt, yawDelta, snd.level);
      if (!use3DKunPeng && this.myth.phase === 'kun' && this.oceanProgress < 0.35) {
        this._drawKun(ctx, w, h, false);
      }
    }

    // 4. 若無 WebGL 流體層才退回 2D 備援水波與雲霧；正常情況由 GPU 真煙與液態水波著色器負責
    if (!useFluidShader) {
      this._drawSoundWaterPatterns(ctx, w, h, dt, yawDelta, snd);
    }

    // 5. 真實 3D 場景漁船水際柔波與點槳微漪（飛出大海後自然淡出）
    if (this.oceanProgress < 0.65) {
      this._updateAndDrawRealBoatWake(ctx, w, h, dt, yawDelta, boatAnchor);
    }

    if (!useFluidShader) {
      this._drawMistLayer(ctx, w, h, dt, yawDelta, season.ambientMist, snd);
    }

    // 6. 點擊水墨暈散與天際墨暈（極柔邊墨暈，搭配 GPU 立體液態水波環）
    this._drawRipplesAndBlooms(ctx, dt, yawDelta, useFluidShader);

    // 7. 破水飛墨、羽塵、海面翼影、遠空飛鳥與 2D 備援鯤鵬
    this._drawDistantBirds(ctx, w, h, dt, yawDelta);
    if (this.creaturesEnabled) {
      if (use3DKunPeng) {
        // 真 3D 雕塑鯤鵬由 WebGL 層呈現；此處保留破水水霧、飄落桃紅墨羽與海面柔和翼影
        this._drawPengAndSplashes(ctx, w, h, dt, true);
      } else if (this.myth.phase === 'breach') {
        this._drawKun(ctx, w, h, true);
        this._drawSplashesOnly(ctx, dt);
      } else if (this.myth.phase === 'morph') {
        this._drawKun(ctx, w, h, true);
        this._drawMorphParticles(ctx, w, h, dt);
        this._drawPengAndSplashes(ctx, w, h, dt, false);
      } else if (
        this.myth.phase === 'soar_out' ||
        this.myth.phase === 'sea_voyage' ||
        this.myth.phase === 'return_shore'
      ) {
        if (this.myth.phase === 'return_shore' && this.myth.t >= 6.45) {
          this._drawKun(ctx, w, h, this.myth.t < 7.95);
        }
        this._drawMorphParticles(ctx, w, h, dt);
        this._drawPengAndSplashes(ctx, w, h, dt, false);
      }
    }

    // 7b. 「聆風」遠山山脊邊緣水墨顆粒子吹散（極輕量、與 GPU 遠山點雲邊緣同頻隨山風斜飄）
    if (this.oceanProgress < 0.55) {
      this._drawMountainEdgeParticles(ctx, w, h, dt, yawDelta, snd, wnd);
    }

    // 8. 聲動浮粒墨塵（僅於使用者開啟「聲擾」開關時隨頻譜浮升盤旋）
    this._drawSoundMotes(ctx, w, h, dt, yawDelta, snd);

    // 9. 四時微粒子（煙雨／春花／秋楓／冬雪，同步隨山風微斜）
    this._drawSeasonParticles(ctx, w, h, dt, yawDelta, Math.max(snd.level, (wnd.speed || 0) * 0.65));

    // 10. 極淡宣紙四周暈邊（增添畫卷沉浸感）
    this._drawScrollVignette(ctx, w, h);
  }

  /**
   * 「聆風」遠山邊緣顆粒子擾動：沿著遠山峰稜隨動量山風吹出細緻松煙墨粒與淡嵐微塵，
   * 確保無論硬體顯卡、手機或一般筆電都能流暢呈現「風過遠山、墨緣化粒」的寫意層次。
   */
  _drawMountainEdgeParticles(ctx, w, h, dt, yawDelta, snd, wnd) {
    const micListening = Boolean(snd.micActive || snd.source === 'mic-test');
    const windEnergy = clamp((snd.level || 0) * 0.85 + (wnd.speed || 0) * 0.82 + (snd.high || 0) * 0.35, 0, 1.35);
    const targetVis = micListening ? clamp(windEnergy * 1.15, 0, 1) * (1 - this.oceanProgress * 1.8) : 0;
    this.mtnEdgeVis += (targetVis - this.mtnEdgeVis) * (1 - Math.exp(-dt * (targetVis > this.mtnEdgeVis ? 4.2 : 1.6)));
    if (this.mtnEdgeVis < 0.015) return;

    const [ir, ig, ib] = this.inkColor.map(Math.round);
    const [mr, mg, mb] = this.mistColor.map(Math.round);
    const isPortrait = w < h;
    const vxNorm = (wnd.vx || 0.04) * (isPortrait ? 0.32 : 0.42);
    const vyNorm = -(0.025 + Math.abs(wnd.vy || 0.03) * 0.28);

    ctx.save();
    for (const m of this.mountainEdgeMotes) {
      m.homeX -= yawDelta * 0.0018;
      if (m.homeX < 0) m.homeX += 1;
      if (m.homeX > 1) m.homeX -= 1;

      m.age += dt * (0.38 + windEnergy * 0.48);
      if (m.age >= m.life) {
        m.age = 0;
        const ridgeY =
          0.23 + Math.sin((m.homeX + this.time * 0.005) * Math.PI * 3.1 + 0.6) * 0.085 + Math.cos(m.homeX * Math.PI * 5.7) * 0.045;
        m.homeY = clamp(ridgeY + (Math.random() - 0.5) * 0.085, 0.11, 0.42);
        m.x = m.homeX;
        m.y = m.homeY;
      } else {
        const lifeP = m.age / m.life;
        const curlY = Math.sin(this.time * 1.8 + m.phase + lifeP * 4.2) * 0.018 * (0.5 + windEnergy);
        m.x += vxNorm * (0.55 + lifeP * 0.85) * dt - yawDelta * 0.0018;
        m.y += (vyNorm * (0.6 + lifeP * 0.7) + curlY) * dt;
      }

      const lifeP = clamp(m.age / m.life, 0, 1);
      const env = Math.sin(lifeP * Math.PI) * (1 - lifeP * 0.25);
      const alpha = env * this.mtnEdgeVis * (m.tone === 'ink' ? 0.46 : m.tone === 'mid' ? 0.34 : 0.30);
      if (alpha < 0.015) continue;

      const px = ((m.x % 1) + 1) % 1 * w;
      const py = m.y * h;
      if (py < h * 0.04 || py > h * 0.48) continue;

      const r = m.size * (0.72 + (1 - lifeP) * 0.48);
      const rgb =
        m.tone === 'ink'
          ? `${ir},${ig},${ib}`
          : m.tone === 'mid'
            ? `${Math.round(lerp(ir, mr, 0.42))},${Math.round(lerp(ig, mg, 0.42))},${Math.round(lerp(ib, mb, 0.42))}`
            : `${Math.round(lerp(ir, mr, 0.72))},${Math.round(lerp(ig, mg, 0.72))},${Math.round(lerp(ib, mb, 0.72))}`;

      ctx.fillStyle = `rgba(${rgb},${alpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.ellipse(px, py, r * (1.0 + windEnergy * 0.45), r * 0.78, Math.atan2(vyNorm, vxNorm || 0.01), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  setSoundMotesEnabled(enabled) {
    this.soundMotesEnabled = Boolean(enabled);
  }

  /**
   * 聲動墨塵浮粒：開啟「聲擾」時，140 顆墨粒於遇聲瞬間高速脫離迸散，
   * 音量回落時則大幅放緩速度、帶著輕柔旋韻緩緩凝聚歸位。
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
      // 錨點隨 360° 視角水平平移，使粒子脫離與回聚皆緊扣畫面山水
      m.homeX -= yawDelta * 0.0028 * m.depth;
      if (m.homeX < -0.05) m.homeX += 1.1;
      if (m.homeX > 1.05) m.homeX -= 1.1;

      const band = spec ? spec[m.bandIdx] : snd.level * 0.5;
      const rawStim = clamp((snd.level || 0) * 0.88 + band * 0.82 + (snd.peak || 0) * 0.78, 0, 1.6);
      const rising = Math.max(0, rawStim - m.energy);

      // 非對稱能量包絡：受聲瞬間急速爬升（24/s），安靜時緩慢衰減（0.68/s）
      const envRate = rawStim > m.energy ? 24.0 : 0.68;
      m.energy += (rawStim - m.energy) * (1 - Math.exp(-dt * envRate));
      if (m.energy < 0.002 && rawStim < 0.002) m.energy = 0;

      // 1) 脫離階段：遇聲浪／峰衝擊時給予高速向外與向上彈射初速
      const burstAng = m.burstAngle + Math.sin(this.time * 2.1 + m.phase) * 0.52;
      if (rising > 0.01 || (rawStim > 0.14 && rawStim >= m.energy * 0.86)) {
        const kick = (rising * 2.1 + Math.max(0, rawStim - 0.12) * dt * 2.8) * m.detachSpeed * m.depth;
        m.vx += Math.cos(burstAng) * kick;
        m.vy += Math.sin(burstAng) * kick - (snd.bass || 0) * dt * 0.16 * m.depth;
      }

      // 黏滯阻尼：高速迸散時略低阻尼維持俐落射出，回聚時阻尼增強平滑減速
      const isCoalescing = rawStim < m.energy * 0.84;
      const damp = Math.exp(-dt * (isCoalescing ? 4.8 : 2.5));
      m.vx *= damp;
      m.vy *= damp;

      m.ox += m.vx * dt;
      m.oy += m.vy * dt;

      // 2) 凝聚階段：音量消退時速度明顯放緩，越近原位越輕緩地徐徐旋繞歸位
      const distBefore = Math.hypot(m.ox, m.oy);
      if (distBefore > 0.25) {
        const cap = 0.25 / distBefore;
        m.ox *= cap;
        m.oy *= cap;
      }
      if (distBefore > 0.0005) {
        const slowFactor = isCoalescing
          ? m.coalesceRate * (0.42 + 0.44 * Math.min(1, distBefore * 4.5))
          : 0.22;
        const pull = 1 - Math.exp(-dt * slowFactor);
        m.ox -= m.ox * pull;
        m.oy -= m.oy * pull;

        // 緩速回聚時加入極柔和的微弧旋繞，呈現墨塵徐徐凝合之韻味
        if (isCoalescing) {
          const swirlAng = dt * 0.36 * (m.phase > Math.PI ? 1 : -1);
          const cs = Math.cos(swirlAng);
          const sn = Math.sin(swirlAng);
          const nx = m.ox * cs - m.oy * sn;
          const ny = m.ox * sn + m.oy * cs;
          m.ox = nx;
          m.oy = ny;
        }
      }

      const dist = Math.hypot(m.ox, m.oy);
      if (dist < 0.0008 && m.energy < 0.01) {
        m.ox = 0;
        m.oy = 0;
        m.vx = 0;
        m.vy = 0;
      }

      m.x = m.homeX + m.ox;
      m.y = m.homeY + m.oy;
      if (m.x < -0.05 || m.x > 1.05 || m.y < -0.05 || m.y > 1.05) continue;

      const px = m.x * w;
      const py = m.y * h;
      const speed = Math.hypot(m.vx, m.vy);
      const dispGate = clamp(dist * 9.0, 0, 1);
      const visGate = clamp(Math.max(m.energy * 1.45, dispGate), 0, 1);
      const envY = Math.sin(clamp(m.y, 0.02, 0.98) * Math.PI);
      const a = clamp((0.05 + m.energy * 0.50 + dispGate * 0.34) * visGate * envY * this.soundMotesFade, 0, 0.80);
      if (a < 0.015) continue;

      const r = m.size * m.depth * (0.56 + m.energy * 0.45 + dispGate * 0.24);
      const rgb =
        m.tone === 'light'
          ? `${Math.min(255, mr + 22)},${Math.min(255, mg + 22)},${Math.min(255, mb + 22)}`
          : m.tone === 'blossom'
            ? '216,152,160'
            : `${ir},${ig},${ib}`;
      const col = `rgba(${rgb},${(m.tone === 'ink' ? a * 0.72 : a * 0.82).toFixed(3)})`;

      // 高速脫離時繪製俐落流線尾韻，強化「迸散速度感」；緩速凝聚時不拉長尾跡，化為圓潤沉靜墨珠
      if (speed > 0.055) {
        const streakScale = Math.min(1.0, (speed - 0.055) * 4.2);
        const tx = px - m.vx * w * 0.065;
        const ty = py - m.vy * h * 0.065;
        const tg = ctx.createLinearGradient(px, py, tx, ty);
        tg.addColorStop(0, `rgba(${rgb},${(a * 0.34 * streakScale).toFixed(3)})`);
        tg.addColorStop(1, `rgba(${rgb},0)`);
        ctx.strokeStyle = tg;
        ctx.lineWidth = Math.max(0.65, r * 0.56);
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
   * 貼合原始場景 3D 實體漁船水線的柔和水波尾跡與點槳墨漪（不繪製任何虛構 2D 船影）。
   */
  _updateAndDrawRealBoatWake(ctx, w, h, dt, yawDelta, anchor) {
    const b = this.boat;
    const [ir, ig, ib] = this.inkColor.map(Math.round);
    const [mr, mg, mb] = this.mistColor.map(Math.round);

    if (anchor && anchor.x > -40 && anchor.x < w + 40 && anchor.y > h * 0.45 && anchor.y < h + 40) {
      if (anchor.oarDipPulse) {
        this.addWaterRipple(anchor.x, anchor.y + 4 * anchor.depthScale, 0.45 * anchor.depthScale);
      }
      b.wakeTimer += dt;
      if (anchor.moving && b.wakeTimer > 0.16) {
        b.wakeTimer = 0;
        b.wake.push({
          x: anchor.x,
          y: anchor.y + 5 * anchor.depthScale,
          age: 0,
          maxAge: 2.4,
          span: 14 * anchor.depthScale,
        });
        if (b.wake.length > 20) b.wake.shift();
      }
    }

    for (let i = b.wake.length - 1; i >= 0; i--) {
      const wk = b.wake[i];
      wk.age += dt;
      wk.x -= yawDelta * 3.8;
      if (wk.age >= wk.maxAge) b.wake.splice(i, 1);
    }

    if (!b.wake.length) return;

    const wakeAlpha = clamp(1 - this.smoothedSeamMist * 0.65, 0.15, 0.72);
    ctx.save();
    for (const wk of b.wake) {
      const p = wk.age / wk.maxAge;
      const env = Math.sin(p * Math.PI) * (1 - p * 0.55) * wakeAlpha;
      if (env < 0.015) continue;
      const rx = wk.span * (0.7 + p * 2.1);
      const ry = rx * 0.22;

      ctx.strokeStyle = `rgba(${Math.min(255, mr + 16)},${Math.min(255, mg + 16)},${Math.min(255, mb + 16)},${(env * 0.26).toFixed(3)})`;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.ellipse(wk.x, wk.y, rx, ry, 0, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = `rgba(${ir},${ig},${ib},${(env * 0.11).toFixed(3)})`;
      ctx.lineWidth = 0.85;
      ctx.beginPath();
      ctx.ellipse(wk.x, wk.y + 1.4, rx * 0.94, ry * 0.94, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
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

      const isPortrait = w < h;
      const portraitAlphaScale = isPortrait ? 0.52 : 1.0;
      const alpha = clamp(c.alpha * globalBoost * portraitAlphaScale * (1 - c.disperse * 0.72), 0, isPortrait ? 0.42 : 0.82);
      if (alpha < 0.008) continue;

      const scaleBreath = 1 + snd.bass * 0.6 + soundLevel * 0.28 + seam * 0.42;
      const baseRef = isPortrait ? Math.min(w, h) : w;
      const drawW = baseRef * c.scaleX * scaleBreath;
      const drawH = (isPortrait ? Math.min(w, h) * 0.65 : h) * c.scaleY * (1 + snd.bass * 0.52 + seam * 0.35);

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

    // 平滑推進「飛出山水進入延伸大海」的轉場進度 oceanProgress (0 = 水鄉畫卷, 1 = 北冥滄海重構山海)
    const oceanSpeed = this.targetOcean > this.oceanProgress ? 1.55 : 1.65;
    this.oceanProgress += (this.targetOcean - this.oceanProgress) * (1 - Math.exp(-dt * oceanSpeed));
    if (Math.abs(this.oceanProgress - this.targetOcean) < 0.004) {
      this.oceanProgress = this.targetOcean;
    }

    if (m.phase === 'kun') {
      // 第一幕：巨鯤游淵（於深水優雅擺尾游動；由使用者點擊「鯤鵬」、快捷鍵 K 或聆風喚起飛出大海）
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
    } else if (m.phase === 'breach') {
      // 第二幕：蓄力破水躍空（先微沉甩尾蓄力，再沿優雅三次貝茲弧線騰空切入高空緩繞圓環，持續 1.70 秒）
      const dur = 1.70;
      const p = clamp(m.t / dur, 0, 1);
      const prevX = m.x;
      const prevY = m.y;

      const loopDir = m.loopDir || m.dir || 1;
      const cx = (m.loopCx ?? 0.5) - yawDelta * 0.0018;
      m.loopCx = cx;
      m.breachStartX -= yawDelta * 0.0018;
      const cy = m.loopCy ?? 0.375;
      const rx = m.loopRx ?? 0.195;
      const entryX = cx + loopDir * rx;

      // 三次貝茲躍水弧線：P0(水下) → P1(微沉甩尾蓄力) → P2(破水斜衝入弧) → P3(無縫切入空中緩繞圓環起點)
      const u = p * p * (3 - 2 * p) * 0.35 + p * 0.65;
      const omt = 1 - u;
      const p0x = m.breachStartX;
      const p0y = 0.785;
      const p1x = lerp(p0x, entryX, 0.48);
      const p1y = 0.835;
      const p2x = entryX + loopDir * 0.035;
      const p2y = 0.55;
      const p3x = entryX;
      const p3y = cy;

      m.x = omt * omt * omt * p0x + 3 * omt * omt * u * p1x + 3 * omt * u * u * p2x + u * u * u * p3x;
      m.y = omt * omt * omt * p0y + 3 * omt * omt * u * p1y + 3 * omt * u * u * p2y + u * u * u * p3y;
      m.depthZ = lerp(0.92, 1.02, Math.sin(p * Math.PI * 0.65));
      m.loopProgress = 0;

      const dx = (m.x - prevX) / Math.max(0.008, dt);
      const dy = (m.y - prevY) / Math.max(0.008, dt);
      m.vx = dx;
      m.vy = dy;
      if (Math.hypot(dx * this.w, dy * this.h) > 8) {
        const targetPitch = Math.atan2(dy * this.h, Math.abs(dx * this.w) + 12);
        m.pitch += (clamp(targetPitch, -0.95, 0.35) - m.pitch) * (1 - Math.exp(-dt * 9));
      }

      // 破水瞬間（y 剛越過水線）加碼一道清亮水花，躍空沿途甩落晶瑩水珠與飛墨
      if (prevY >= 0.67 && m.y < 0.67) {
        this.addWaterRipple(m.x * this.w, this.h * 0.70, 1.45);
        this._spawnInkSplashes(m.x * this.w, this.h * 0.68, 16);
      }
      if (p > 0.18 && Math.random() < dt * 24) {
        const tailPt = m.lastSpine[Math.min(12, m.lastSpine.length - 1)] || {
          x: m.x * this.w,
          y: m.y * this.h,
        };
        this._spawnInkSplashes(tailPt.x, tailPt.y, 2);
      }

      if (p >= 1) {
        // 無縫切入高空緩繞一圈：從巨鯤全身輪廓採樣水墨粒子，邊緩繞邊顆粒化為大鵬！
        this._spawnMorphParticles(this.w, this.h);
        m.phase = 'morph';
        m.t = 0;
        m.loopProgress = 0;
      }
    } else if (m.phase === 'morph') {
      // 第三幕：空中緩繞一整圈（360°）並同步「邊顆粒化、邊轉變成大鵬」（持續 6.2 秒）
      const dur = 6.2;
      const p = clamp(m.t / dur, 0, 1);
      const prevX = m.x;
      const prevY = m.y;

      const loopDir = m.loopDir || 1;
      const cx = (m.loopCx ?? 0.5) - yawDelta * 0.0014;
      m.loopCx = cx;
      const cy = m.loopCy ?? 0.375;
      const rx = m.loopRx ?? 0.195;
      const ry = m.loopRy ?? 0.108;

      // 優雅柔和的 360° 空中緩繞角速度（入環順暢、高空微舒緩、下掠蓄勢、末段微收圓心展翼出海）
      const theta = (p + 0.03 * Math.sin(p * Math.PI * 2)) * Math.PI * 2;
      const endSpiral = smoothstep(0.84, 1.0, p);
      const curRx = lerp(rx, rx * 0.58, endSpiral);
      const curRy = lerp(ry, ry * 0.72, endSpiral);

      m.x = cx + loopDir * curRx * Math.cos(theta);
      m.y = cy - curRy * Math.sin(theta) - endSpiral * 0.035;
      // 繞至高空遠山側時景深微退、掠過前方中空時微近，展現真正 3D 立體盤旋縱深！
      m.depthZ = 0.96 - Math.sin(theta) * 0.18 + Math.cos(theta) * 0.06;
      m.loopProgress = p;

      const dx = (m.x - prevX) / Math.max(0.008, dt);
      const dy = (m.y - prevY) / Math.max(0.008, dt);
      m.vx = dx;
      m.vy = dy;
      if (Math.abs(dx) > 0.015) {
        m.dir = dx > 0 ? 1 : -1;
      }
      if (Math.hypot(dx * this.w, dy * this.h) > 6) {
        const targetPitch = Math.atan2(dy * this.h, Math.abs(dx * this.w) + 18);
        m.pitch += (clamp(targetPitch, -0.58, 0.45) - m.pitch) * (1 - Math.exp(-dt * 6));
      }

      // 沿著 360° 緩繞軌跡輕灑細膩飛墨與桃紅羽塵，強化空中繞行粒子流線感
      if (p < 0.42 && Math.random() < dt * 11) {
        this._spawnInkSplashes(m.x * this.w, m.y * this.h, 1);
      } else if (p > 0.55) {
        this._emitPengFeathers(dt, 9);
      }

      if (p >= 1) {
        // 緩繞一圈且化鵬完成：順勢振翅飛出山水領域，展開延伸的北冥大海！
        m.phase = 'soar_out';
        m.t = 0;
        m.trail = [];
        this.targetOcean = 1;
      }
    } else if (m.phase === 'soar_out') {
      // 第四幕：飛出山水・扶搖入海（大鵬展翼飛離山谷，鏡頭隨之拉遠升空展開延伸大海，持續 3.8 秒）
      this.targetOcean = 1;
      const dur = 3.8;
      const p = clamp(m.t / dur, 0, 1);
      const ease = p * p * (3 - 2 * p);

      const targetX = clamp(0.5 + m.dir * (0.28 * Math.sin(p * Math.PI)), 0.18, 0.82);
      m.x += (targetX - m.x) * (1 - Math.exp(-dt * 2.4)) - yawDelta * 0.0014;
      m.y = lerp(0.30, 0.25, ease) - Math.sin(p * Math.PI) * 0.06 + Math.sin(this.time * 1.8) * 0.012;
      // 飛出場景迎面掠向廣闊海面：透視景深由遠放大再優雅拉出巡航高度
      m.depthZ = lerp(0.96, 1.24, Math.sin(p * Math.PI * 0.65));

      m.trail.push({ x: m.x * this.w, y: m.y * this.h, alpha: 0.28 });
      if (m.trail.length > 34) m.trail.shift();

      this._emitPengFeathers(dt, 18);

      if (p >= 1) {
        m.phase = 'sea_voyage';
        m.t = 0;
      }
    } else if (m.phase === 'sea_voyage') {
      // 第五幕：北冥滄海・遠眺山水（大鵬於萬頃水墨大海上空自由 3D 盤旋，遠近俯仰穿梭於滄海與遠山之間）
      this.targetOcean = 1;
      const prevX = m.x;

      if (m.swoopTimer > 0) {
        m.swoopTimer = Math.max(0, m.swoopTimer - dt);
        const sp = 1 - m.swoopTimer / 2.6;
        const dive = Math.sin(sp * Math.PI);
        const aimX = lerp(m.x, m.swoopTargetX, 1 - Math.exp(-dt * 2.2));
        m.x = clamp(aimX - yawDelta * 0.0016, 0.14, 0.86);
        m.y = 0.26 + dive * 0.34; // 俯衝貼近海面「水擊三千里」
        m.depthZ = 0.95 + dive * 0.48;
        if (dive > 0.78 && Math.random() < dt * 10) {
          const sx = m.x * this.w;
          const sy = clamp(m.y + 0.07, 0.52, 0.86) * this.h;
          this._spawnInkSplashes(sx, sy, 3);
          this.seaSkimEvent = { x: sx, y: sy, strength: 1.35 };
        }
      } else {
        // 寬闊壯麗的海上 3D 雙環巡航軌跡（高飛出遠山外空 → 振翅俯掠前景開闊大海）
        const orbit = m.t * (0.42 + soundLevel * 0.14);
        const targetX = 0.5 + Math.sin(orbit) * 0.38;
        const depthWave = Math.cos(orbit * 0.55); // -1 (遠眺山水高空) .. +1 (近掠前景滄海)
        const nearP = depthWave * 0.5 + 0.5;
        const targetY = lerp(0.18, 0.62, nearP) + Math.sin(orbit * 1.8) * 0.04;
        const targetZ = lerp(0.54, 1.42, nearP);

        m.x += (targetX - m.x) * (1 - Math.exp(-dt * 2.2)) - yawDelta * 0.0018;
        m.y += (targetY - m.y) * (1 - Math.exp(-dt * 2.4));
        m.depthZ += (targetZ - m.depthZ) * (1 - Math.exp(-dt * 2.2));

        // 掠過前景海面時自然激起海風白浪
        if (m.depthZ > 1.08 && m.y > 0.48 && Math.random() < dt * 4.5) {
          const sx = m.x * this.w;
          const sy = clamp(m.y + 0.1, 0.54, 0.88) * this.h;
          this.seaSkimEvent = { x: sx, y: sy, strength: 1.05 };
        }
      }

      const vx = m.x - prevX;
      if (Math.abs(vx) > 0.0006) {
        m.dir = vx > 0 ? 1 : -1;
      }

      m.trail.push({ x: m.x * this.w, y: m.y * this.h, alpha: 0.24 * clamp(m.depthZ, 0.45, 1.1) });
      if (m.trail.length > 32) m.trail.shift();

      this._emitPengFeathers(dt, 12);
    } else if (m.phase === 'return_shore') {
      // 歸航化鯤（總長 9.0 秒）：
      //   0.00–4.20s：大鵬飛返煙雨水鄉上空並優雅盤旋一整圈（360°）
      //   4.20–7.95s：自圓環上緣收翼俯衝，散作 2,800 顆水墨粒子再凝聚成柔韌巨鯤
      //   7.95–9.00s：巨鯤俯衝破浪入水，激起水花與全湖折射漣漪，無縫回歸深淵潛游！
      this.targetOcean = 0;
      const dur = 9.0;
      const t = m.t;
      const p = clamp(t / dur, 0, 1);
      const prevX = m.x;
      const prevY = m.y;

      const loopDir = m.loopDir || 1;
      const cx = (m.loopCx ?? 0.5) - yawDelta * 0.0014;
      m.loopCx = cx;
      const cy = m.loopCy ?? 0.315;
      const rx = m.loopRx ?? 0.205;
      const ry = m.loopRy ?? 0.105;

      // 圓環結束點 (theta = 2π) 在 (cx + loopDir * rx, cy) 上升弧，順勢延展至上緣 (theta = 2π + 0.18π) 開始俯衝！
      const endTheta = Math.PI * 2 + Math.PI * 0.18;
      const diveStartX = cx + loopDir * rx * Math.cos(endTheta);
      const diveStartY = cy - ry * Math.sin(endTheta);
      const plungeX = cx - loopDir * 0.04;
      const finishX = cx - loopDir * 0.18;

      if (t <= 4.20) {
        // 第一幕：歸返山谷並在天際優雅盤旋一整圈（360°）
        const cp = clamp(t / 4.20, 0, 1);
        const theta = (cp + 0.025 * Math.sin(cp * Math.PI * 2)) * endTheta;
        const orbX = cx + loopDir * rx * Math.cos(theta);
        const orbY = cy - ry * Math.sin(theta);
        const entryBlend = smoothstep(0.0, 0.20, cp);
        m.x = lerp(m.returnStartX ?? orbX, orbX, entryBlend);
        m.y = lerp(m.returnStartY ?? orbY, orbY, entryBlend);
        m.depthZ = 0.92 - Math.sin(theta) * 0.16 + Math.cos(theta) * 0.05;
        m.loopProgress = cp;
        this._emitPengFeathers(dt, 11);
      } else if (t <= 7.95) {
        // 第二～三幕：自圓環上緣優雅俯衝下掠（三次貝茲俯衝弧：大鵬散粒 → 粒子聚合成魚 → 箭指湖面！）
        const dp = clamp((t - 4.20) / 3.75, 0, 1);
        const u = dp * dp * (3 - 2 * dp) * 0.30 + dp * 0.70;
        const omt = 1 - u;
        const p0x = diveStartX;
        const p0y = diveStartY;
        const p1x = diveStartX - loopDir * 0.14;
        const p1y = diveStartY - 0.02;
        const p2x = plungeX + loopDir * 0.08;
        const p2y = 0.48;
        const p3x = plungeX;
        const p3y = 0.69;

        m.x = omt * omt * omt * p0x + 3 * omt * omt * u * p1x + 3 * omt * u * u * p2x + u * u * u * p3x;
        m.y = omt * omt * omt * p0y + 3 * omt * omt * u * p1y + 3 * omt * u * u * p2y + u * u * u * p3y;
        m.depthZ = lerp(0.96, 1.06, Math.sin(dp * Math.PI * 0.7));
        m.loopProgress = 1;

        if (dp < 0.38) {
          this._emitPengFeathers(dt, 14);
        } else if (dp > 0.65 && Math.random() < dt * 10) {
          this._spawnInkSplashes(m.x * this.w, m.y * this.h, 1);
        }
      } else {
        // 第四幕：巨鯤破浪俯衝入水 → 激起水花漣漪並順勢於水下優雅拉平！
        if (!m.returnPlunged) {
          m.returnPlunged = true;
          const sx = m.x * this.w;
          const sy = this.h * 0.70;
          this.addWaterRipple(sx, sy, 1.95);
          this.addWaterRipple(sx - loopDir * 30, sy + 10, 1.30);
          this._spawnInkSplashes(sx, sy - 6, 30);
          // 同步觸發 GPU 水面倒影折射同心漣漪！
          this.seaSkimEvent = { x: sx, y: sy, strength: 1.85 };
        }
        const wp = clamp((t - 7.95) / 1.05, 0, 1);
        const easeOut = 1 - (1 - wp) * (1 - wp);
        m.x = lerp(plungeX, finishX, easeOut);
        m.y = lerp(0.69, 0.785, Math.sin(wp * Math.PI * 0.5)) + Math.sin(wp * Math.PI) * 0.025;
        m.depthZ = lerp(1.02, 0.90, easeOut);
        if (wp < 0.45 && Math.random() < dt * 18) {
          this._spawnInkSplashes(m.x * this.w, this.h * 0.69, 2);
        }
      }

      const dx = (m.x - prevX) / Math.max(0.008, dt);
      const dy = (m.y - prevY) / Math.max(0.008, dt);
      m.vx = dx;
      m.vy = dy;
      if (Math.abs(dx) > 0.015) {
        m.dir = dx > 0 ? 1 : -1;
      }
      if (Math.hypot(dx * this.w, dy * this.h) > 6) {
        const targetPitch = Math.atan2(dy * this.h, Math.abs(dx * this.w) + 14);
        m.pitch += (clamp(targetPitch, -0.48, 0.88) - m.pitch) * (1 - Math.exp(-dt * 7));
      }

      m.trail.push({ x: m.x * this.w, y: m.y * this.h, alpha: 0.22 * clamp(1 - Math.max(0, t - 4.4) / 1.4, 0, 1) });
      if (m.trail.length > 26) m.trail.shift();

      if (p >= 1) {
        // 無縫承接當前水下座標與游向，完全不瞬移！
        m.phase = 'kun';
        m.t = 0;
        m.y = 0.785;
        m.depthZ = 0.9;
        m.pitch = 0;
        m.morphParticles = [];
        m.trail = [];
        m.autoCooldown = 48 + Math.random() * 20;
      }
    }

    // 平滑側身盤旋轉向（-1 左飛 .. +1 右飛）
    m.facing += (m.dir - m.facing) * (1 - Math.exp(-dt * (m.phase === 'kun' ? 6.0 : 4.2)));

    // 同步鏡頭水平轉動對粒子與飛羽的微視差
    for (const pt of m.morphParticles) {
      pt.x -= yawDelta * 2.2;
    }
    for (let i = m.featherMotes.length - 1; i >= 0; i--) {
      const fm = m.featherMotes[i];
      fm.x += fm.vx * dt - yawDelta * 2.0;
      fm.y += fm.vy * dt;
      fm.life -= dt * 0.72;
      if (fm.life <= 0) m.featherMotes.splice(i, 1);
    }
  }

  _emitPengFeathers(dt, rate = 14) {
    const m = this.myth;
    if (Math.random() < dt * rate && m.featherMotes.length < 56) {
      const zScale = clamp(m.depthZ || 1, 0.45, 1.42);
      const span = Math.min(this.w, this.h) * 0.22 * zScale;
      const flap = Math.sin(this.time * 2.9 - 0.8);
      const side = Math.random() > 0.35 ? -1 : 1;
      const toneRoll = Math.random();
      m.featherMotes.push({
        x: m.x * this.w + side * m.dir * span * (0.45 + Math.random() * 0.55),
        y: m.y * this.h + (-span * 0.28 * flap + (Math.random() - 0.5) * span * 0.35),
        vx: -m.dir * (20 + Math.random() * 30),
        vy: 6 + Math.random() * 20,
        size: (1.5 + Math.random() * 2.6) * clamp(zScale, 0.5, 1.25),
        life: 1.0,
        tone: toneRoll < 0.36 ? 'blossom' : toneRoll < 0.62 ? 'light' : 'ink',
      });
    }
  }

  /**
   * 繪製水墨手繪巨鯤（使用去背透明圖層 `kun.png` 搭配 24 段流體波浪切片擺尾；水下呈朦朧潛淵墨影，躍空時展現鮮明墨韻與桃紅鰭尖）。
   */
  _drawKun(ctx, w, h, isAirborne = false) {
    const m = this.myth;
    const [ir, ig, ib] = this.inkColor.map(Math.round);

    // 幻化第一幕（前 1.45 秒）巨鯤緩緩解構化為漫天墨粒，把身形交棒給旋轉凝聚的水墨與桃紅粒子
    const morphFade = m.phase === 'morph' ? clamp(1 - m.t / 1.45, 0, 1) : 1;
    if (morphFade <= 0.01) return;

    const baseX = m.x * w;
    const baseY = m.y * h;
    const kunImg = this.mythSprites && this.mythSprites.kun;

    if (kunImg && kunImg.complete && kunImg.naturalWidth > 0) {
      const aspect = kunImg.naturalWidth / Math.max(1, kunImg.naturalHeight);
      const drawW = Math.min(w, h) * (isAirborne ? 0.44 : 0.34);
      const drawH = drawW / aspect;
      const flipX = Math.abs(m.facing) < 0.16 ? (m.facing >= 0 ? 0.16 : -0.16) : m.facing;
      const rot = -m.pitch; // 原始圖頭朝左（-X），scale(-flipX, 1) 後旋轉 -pitch 可在左右雙向正確抬頭躍空

      // 紀錄巨鯤目前畫面姿態，讓粒子幻化從實際繪製像素位置精準崩解
      m.lastKunPose = { cx: baseX, cy: baseY, drawW, drawH, flipX: -flipX, rot };

      // 同步更新簡易脊骨點位供破水水花尾跡使用
      const cosR = Math.cos(rot);
      const sinR = Math.sin(rot);
      const spine = [];
      for (let i = 0; i < 14; i++) {
        const frac = i / 13;
        const lx = (frac - 0.5) * drawW;
        const rx = lx * cosR * -flipX;
        const ry = lx * sinR;
        spine.push({ x: baseX + rx, y: baseY + ry, r: drawH * 0.16 });
      }
      m.lastSpine = spine;

      const baseAlpha = (isAirborne ? 0.96 : 0.48) * morphFade;
      const slices = 44;
      const srcW = kunImg.naturalWidth;
      const srcH = kunImg.naturalHeight;
      const freq = isAirborne ? 5.2 : 2.5;

      ctx.save();
      ctx.translate(baseX, baseY);

      // 潛水或躍空時的柔和墨氣水暈
      const aura = ctx.createRadialGradient(0, 0, drawH * 0.15, 0, 0, drawW * 0.52);
      aura.addColorStop(0, `rgba(${ir},${ig},${ib},${(baseAlpha * (isAirborne ? 0.14 : 0.22)).toFixed(3)})`);
      aura.addColorStop(1, `rgba(${ir},${ig},${ib},0)`);
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(0, 0, drawW * 0.52, 0, Math.PI * 2);
      ctx.fill();

      ctx.scale(-flipX, 1);
      ctx.rotate(rot);
      ctx.globalAlpha = baseAlpha;

      // 44 段細密垂直切片正弦波動：無鋸齒階梯，呈現絲滑魚身擺尾與躍空拱背
      for (let i = 0; i < slices; i++) {
        const u0 = i / slices;
        const u1 = (i + 1) / slices;
        const uMid = (u0 + u1) * 0.5;
        const sx = u0 * srcW;
        const sw = Math.min(srcW - sx, (u1 - u0) * srcW + 1.2);
        const dx = (u0 - 0.5) * drawW;
        const dw = (u1 - u0) * drawW + 0.9;

        const tailFlex = Math.pow(uMid, 1.38);
        const wave = Math.sin(this.time * freq - uMid * 4.2) * (isAirborne ? 0.078 : 0.062) * tailFlex;
        const arch = isAirborne ? -Math.sin(uMid * Math.PI) * 0.085 : 0;
        const finBreath = 1 + Math.sin(this.time * (freq * 0.72) - uMid * 2.2) * 0.04 * tailFlex;
        const sliceH = drawH * finBreath;
        const dy = -sliceH * 0.5 + (wave + arch) * drawH;

        ctx.drawImage(kunImg, sx, 0, sw, srcH, dx, dy, dw, sliceH);
      }

      ctx.restore();
      return;
    }

    // 貼圖尚未載入完成時的極簡水墨備援輪廓
    ctx.save();
    ctx.fillStyle = `rgba(${ir},${ig},${ib},${((isAirborne ? 0.65 : 0.35) * morphFade).toFixed(3)})`;
    ctx.beginPath();
    ctx.ellipse(baseX, baseY, 72, 22, m.pitch, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  /**
   * 於躍空最高點，直接從手繪巨鯤貼圖輪廓採樣 220 顆水墨與桃紅粒子，並精準配對至大鵬羽毛座標與色彩。
   */
  _spawnMorphParticles(w, h) {
    const m = this.myth;
    const kunSamples = this.mythSprites && this.mythSprites.kunSamples;
    const pengSamples = this.mythSprites && this.mythSprites.pengSamples;
    const pose = m.lastKunPose;

    const count = 220;
    const parts = [];

    for (let i = 0; i < count; i++) {
      let sx = m.x * w + (Math.random() - 0.5) * 140;
      let sy = m.y * h + (Math.random() - 0.5) * 60;
      let srcR = 46;
      let srcG = 50;
      let srcB = 54;

      if (kunSamples && kunSamples.length && pose) {
        const ks = kunSamples[i % kunSamples.length];
        const lx = ks.u * pose.drawW;
        const ly = ks.v * pose.drawH;
        const cosR = Math.cos(pose.rot);
        const sinR = Math.sin(pose.rot);
        const rx = lx * cosR - ly * sinR;
        const ry = lx * sinR + ly * cosR;
        sx = pose.cx + rx * pose.flipX;
        sy = pose.cy + ry;
        srcR = ks.r;
        srcG = ks.g;
        srcB = ks.b;
      }

      // 目標點對應手繪大鵬貼圖的真實輪廓與羽色（含墨羽、宣白胸羽與桃紅翼尖）
      const ps = pengSamples && pengSamples.length ? pengSamples[i % pengSamples.length] : null;
      const dstU = ps ? ps.u : (Math.random() - 0.5) * 0.9;
      const dstV = ps ? ps.v : (Math.random() - 0.5) * 0.6;
      const dstR = ps ? ps.r : 42;
      const dstG = ps ? ps.g : 46;
      const dstB = ps ? ps.b : 50;

      const angle = Math.random() * Math.PI * 2;
      const burstSpd = 65 + Math.random() * 195;

      parts.push({
        x: sx,
        y: sy,
        prevX: sx,
        prevY: sy,
        vx: Math.cos(angle) * burstSpd + m.dir * 32,
        vy: Math.sin(angle) * burstSpd - 28,
        dstU,
        dstV,
        srcR,
        srcG,
        srcB,
        dstR,
        dstG,
        dstB,
        swirlDir: i % 2 === 0 ? 1 : -1,
        swirlRadius: 18 + Math.random() * 72,
        swirlSpeed: 2.7 + Math.random() * 3.4,
        phase: Math.random() * Math.PI * 2,
        size: 1.9 + Math.random() * 4.2,
        delay: Math.random() * 0.22,
      });
    }
    m.morphParticles = parts;
  }

  /**
   * 計算每顆幻化粒子在「即時展翅大鵬貼圖」上的精準動態目標座標（同步含翼尖拍動位移）。
   */
  _samplePengTarget(pt, px, py, drawW, drawH, flipX, flapPhase, rot) {
    const u01 = pt.dstU + 0.5; // 0..1
    const uCenter = 0.41; // 軀幹中心
    const dist = clamp(Math.abs(u01 - uCenter) / 0.59, 0, 1);
    const flex = Math.pow(dist, 1.52);
    const localFlap = Math.sin(flapPhase - dist * 1.25);
    const bodyBob = Math.sin(flapPhase + 0.5) * drawH * 0.026;

    const lx = pt.dstU * drawW;
    const ly = pt.dstV * drawH - localFlap * flex * drawH * 0.19 + bodyBob;

    const cosR = Math.cos(rot);
    const sinR = Math.sin(rot);
    const rx = (lx * cosR - ly * sinR) * flipX;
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
      const r = sp.size * (1.28 - sp.life * 0.35);
      const rgb = isWhite
        ? `${Math.min(255, mr + 18)},${Math.min(255, mg + 18)},${Math.min(255, mb + 18)}`
        : `${ir},${ig},${ib}`;
      const alpha = sp.life * (isWhite ? 0.62 : 0.28);
      const g = ctx.createRadialGradient(sp.x, sp.y, 0, sp.x, sp.y, r);
      g.addColorStop(0, `rgba(${rgb},${alpha.toFixed(3)})`);
      g.addColorStop(0.55, `rgba(${rgb},${(alpha * 0.45).toFixed(3)})`);
      g.addColorStop(1, `rgba(${rgb},0)`);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  /**
   * 繪製 220 顆實景採樣水墨與桃紅粒子從「巨鯤」爆散成墨渦、再編織聚合成「大鵬」的動態過程。
   */
  _drawMorphParticles(ctx, w, h, dt) {
    const m = this.myth;
    if (!m.morphParticles.length) return;

    const px = m.x * w;
    const py = m.y * h;
    const zScale = clamp(m.depthZ || 1.0, 0.42, 1.45);
    const pengImg = this.mythSprites && this.mythSprites.peng;
    const aspect = pengImg && pengImg.naturalHeight ? pengImg.naturalWidth / pengImg.naturalHeight : 1.79;
    const drawW = Math.min(w, h) * 0.46 * zScale;
    const drawH = drawW / aspect;
    const flipX = -(Math.abs(m.facing) < 0.16 ? (m.facing >= 0 ? 0.16 : -0.16) : m.facing);
    const flapPhase = this.time * 2.9;
    const rot = -0.05 + Math.sin(flapPhase) * 0.04;

    const morphProgress = m.phase === 'morph' ? clamp(m.t / 6.2, 0, 1) : 1;
    // 化鵬進入飛出大海階段後，剩餘粒子在 1.4 秒內優雅融進羽翼與長風裡
    const postFade = m.phase !== 'morph' ? clamp(1 - m.t / 1.4, 0, 1) : 1;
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
      const target = this._samplePengTarget(pt, px, py, drawW, drawH, flipX, flapPhase, rot);

      if (localP < 0.28) {
        // 前段：從魚身炸開旋轉成書法墨渦
        pt.x += pt.vx * dt;
        pt.y += pt.vy * dt;
        pt.vx *= Math.exp(-dt * 2.4);
        pt.vy *= Math.exp(-dt * 2.4);
      } else {
        // 中後段：帶漩渦切向飛舞並精準吸向振翅大鵬羽毛輪廓
        const gatherP = clamp((localP - 0.28) / 0.72, 0, 1);
        const vortexAmp = Math.sin(gatherP * Math.PI) * pt.swirlRadius * (1 - gatherP * 0.75);
        const ang = pt.phase + this.time * pt.swirlSpeed * pt.swirlDir;
        const aimX = target.x + Math.cos(ang) * vortexAmp;
        const aimY = target.y + Math.sin(ang) * vortexAmp * 0.65;

        const pull = 1 - Math.exp(-dt * (4.5 + gatherP * 14));
        pt.x += (aimX - pt.x) * pull;
        pt.y += (aimY - pt.y) * pull;
      }

      const alpha = 0.72 * postFade * (0.38 + Math.sin(localP * Math.PI * 0.88) * 0.62);
      if (alpha < 0.02) continue;

      const cr = Math.round(lerp(pt.srcR, pt.dstR, localP));
      const cg = Math.round(lerp(pt.srcG, pt.dstG, localP));
      const cb = Math.round(lerp(pt.srcB, pt.dstB, localP));
      const rgb = `${cr},${cg},${cb}`;

      // 柔和漸淡的飛白墨羽與桃紅拖絲
      const dx = pt.x - pt.prevX;
      const dy = pt.y - pt.prevY;
      const spd = Math.hypot(dx, dy);
      if (spd > 1.4) {
        const tailLen = Math.min(22, spd * 1.15);
        const ux = dx / spd;
        const uy = dy / spd;
        const tx = pt.x - ux * tailLen;
        const ty = pt.y - uy * tailLen;
        const grad = ctx.createLinearGradient(pt.x, pt.y, tx, ty);
        grad.addColorStop(0, `rgba(${rgb},${(alpha * 0.78).toFixed(3)})`);
        grad.addColorStop(1, `rgba(${rgb},0)`);
        ctx.strokeStyle = grad;
        ctx.lineWidth = Math.max(1.0, pt.size * 0.64);
        ctx.beginPath();
        ctx.moveTo(tx, ty);
        ctx.lineTo(pt.x, pt.y);
        ctx.stroke();
      }
      const puffR = pt.size * 1.18;
      const rg = ctx.createRadialGradient(pt.x, pt.y, 0, pt.x, pt.y, puffR);
      rg.addColorStop(0, `rgba(${rgb},${(alpha * 0.72).toFixed(3)})`);
      rg.addColorStop(1, `rgba(${rgb},0)`);
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, puffR, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  _drawPengAndSplashes(ctx, w, h, dt, extrasOnly = false) {
    const m = this.myth;
    const [ir, ig, ib] = this.inkColor.map(Math.round);
    const [mr, mg, mb] = this.mistColor.map(Math.round);

    // 1. 剩餘破水飛墨粒子
    this._drawSplashesOnly(ctx, dt);

    // 2. 翼尖飄落的水墨羽塵與淡桃紅花韻
    for (const fm of m.featherMotes) {
      const rgb =
        fm.tone === 'blossom'
          ? '236,182,190'
          : fm.tone === 'light'
            ? `${Math.min(255, mr + 16)},${Math.min(255, mg + 16)},${Math.min(255, mb + 16)}`
            : `${ir},${ig},${ib}`;
      ctx.fillStyle = `rgba(${rgb},${(fm.life * (fm.tone === 'blossom' ? 0.62 : 0.48)).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(fm.x, fm.y, fm.size * fm.life, 0, Math.PI * 2);
      ctx.fill();
    }

    // 3. 雲霧水墨氣流拖尾（僅用於 2D 備援模式，避免在 3D 大鵬身後留下灰色線帶）
    if (!extrasOnly && m.trail.length > 2 && m.phase !== 'kun' && m.phase !== 'breach') {
      ctx.save();
      for (let i = 1; i < m.trail.length; i++) {
        const a = m.trail[i - 1];
        const b = m.trail[i];
        const frac = i / m.trail.length;
        ctx.strokeStyle = `rgba(${ir},${ig},${ib},${(frac * 0.08).toFixed(3)})`;
        ctx.lineWidth = (1 - frac) * 14 + 2.0;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 4. 繪製手繪水墨大鵬本體（真 3D 層啟用時由 OceanWorld3D 直接於 3D 海面投影，此處直接返回）
    if (extrasOnly) return;

    const fadeIn = m.phase === 'morph' ? clamp((m.t - 0.95) / 0.92, 0, 1) : 1;
    const fadeOut = m.phase === 'return_shore' ? clamp(1 - Math.max(0, m.t - 4.3) / 1.4, 0, 1) : 1;
    const alpha = m.phase === 'kun' || m.phase === 'breach' ? 0 : fadeIn * fadeOut;
    if (alpha <= 0.01) return;

    const px = m.x * w;
    const py = m.y * h;
    const zScale = clamp(m.depthZ || 1.0, 0.42, 1.45);
    const flapSpeed = m.swoopTimer > 0 ? 4.1 : 2.9;
    const flapPhase = this.time * flapSpeed;
    const flap = Math.sin(flapPhase);

    const pengImg = this.mythSprites && this.mythSprites.peng;
    const aspect = pengImg && pengImg.naturalHeight ? pengImg.naturalWidth / pengImg.naturalHeight : 1.79;
    const drawW = Math.min(w, h) * 0.46 * zScale * (0.88 + fadeIn * 0.12);
    const drawH = drawW / aspect;

    // 4a. 在北冥大海上空飛翔時，於下方海面投射隨高度與遠近縮放的柔和翼影
    if (this.oceanProgress > 0.15) {
      const seaY = clamp(0.49 + zScale * 0.28, 0.50, 0.92) * h;
      const shW = drawW * (0.42 + (1 - clamp((seaY - py) / (h * 0.55), 0, 1)) * 0.22);
      const shH = shW * 0.16;
      const shAlpha = 0.21 * alpha * this.oceanProgress * clamp(zScale * 0.85, 0.25, 1.0);
      ctx.save();
      const sg = ctx.createRadialGradient(px, seaY, shW * 0.08, px, seaY, shW);
      sg.addColorStop(0, `rgba(${ir},${ig},${ib},${shAlpha.toFixed(3)})`);
      sg.addColorStop(0.55, `rgba(${ir},${ig},${ib},${(shAlpha * 0.42).toFixed(3)})`);
      sg.addColorStop(1, `rgba(${ir},${ig},${ib},0)`);
      ctx.translate(px, seaY);
      ctx.scale(1, shH / Math.max(1, shW));
      ctx.fillStyle = sg;
      ctx.beginPath();
      ctx.arc(0, 0, shW, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    if (pengImg && pengImg.complete && pengImg.naturalWidth > 0) {
      const flipX = -(Math.abs(m.facing) < 0.16 ? (m.facing >= 0 ? 0.16 : -0.16) : m.facing);
      const bodyBob = Math.sin(flapPhase + 0.5) * drawH * 0.026;
      const bankTilt = -0.05 + flap * 0.045 + (m.swoopTimer > 0 ? 0.14 : 0);

      ctx.save();
      ctx.translate(px, py + bodyBob);

      // 羽翼背後極淡墨氣光暈，使宣白胸羽在明亮天際與深海前皆立體突出
      const aura = ctx.createRadialGradient(0, 0, drawH * 0.12, 0, 0, drawW * 0.54);
      aura.addColorStop(0, `rgba(${ir},${ig},${ib},${(0.09 * alpha).toFixed(3)})`);
      aura.addColorStop(1, `rgba(${ir},${ig},${ib},0)`);
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(0, 0, drawW * 0.54, 0, Math.PI * 2);
      ctx.fill();

      ctx.scale(flipX, 1);
      ctx.rotate(bankTilt);
      ctx.globalAlpha = 0.98 * alpha;

      // 56 段細密垂直切片流體振翅：無階梯感，雙翼由肩至桃紅翼尖如絲絹般自然振翅滑翔
      const slices = 56;
      const srcW = pengImg.naturalWidth;
      const srcH = pengImg.naturalHeight;
      const uCenter = 0.41;

      for (let i = 0; i < slices; i++) {
        const u0 = i / slices;
        const u1 = (i + 1) / slices;
        const uMid = (u0 + u1) * 0.5;
        const sx = u0 * srcW;
        const sw = Math.min(srcW - sx, (u1 - u0) * srcW + 1.2);
        const dx = (u0 - 0.5) * drawW;
        const dw = (u1 - u0) * drawW + 0.85;

        const dist = clamp(Math.abs(uMid - uCenter) / 0.59, 0, 1);
        const flex = Math.pow(dist, 1.52);
        const localFlap = Math.sin(flapPhase - dist * 1.25);
        // 柔和流體振翅上下揮動＋翼尖透視微縮
        const liftY = -localFlap * flex * drawH * 0.19;
        const foreshorten = 1 - 0.075 * flex * Math.abs(localFlap);
        const sliceH = drawH * foreshorten;
        const dy = -sliceH * 0.5 + liftY;

        ctx.drawImage(pengImg, sx, 0, sw, srcH, dx, dy, dw, sliceH);
      }

      ctx.restore();
      return;
    }

    // 貼圖尚未載入完成時的極簡水墨備援
    ctx.save();
    ctx.translate(px, py);
    ctx.fillStyle = `rgba(${ir},${ig},${ib},${(0.65 * alpha).toFixed(3)})`;
    ctx.beginPath();
    ctx.ellipse(0, 0, drawW * 0.3, drawH * 0.15, 0, 0, Math.PI * 2);
    ctx.fill();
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
