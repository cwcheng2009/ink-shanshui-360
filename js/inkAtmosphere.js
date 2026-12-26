// 水墨大氣互動層：流動雲霧（銜接 360° 接縫霧量＋揮動撥霧）、點水成漪、四時粒子與北冥鯤鵬意象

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

    // 鯤鵬狀態機：'kun' (潛游) -> 'transform' (破水化鵬) -> 'peng' (扶搖凌雲) -> 'rest'
    this.myth = {
      phase: 'kun',
      t: 0,
      dir: 1,
      x: 0.18,
      y: 0.78,
      scale: 1,
      autoCooldown: 16,
      trail: [],
      splashes: [],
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

  /**
   * 立即喚起「鯤化為鵬」水墨意象。
   */
  summonKunPeng(fromX = null) {
    this.creaturesEnabled = true;
    const m = this.myth;
    if (m.phase === 'transform' || m.phase === 'peng') {
      // 若大鵬已在空中，改以喚起一群水墨歸鴻與墨雲呼應
      this._spawnDistantFlock(Math.random() * 0.4 + 0.15, 0.18 + Math.random() * 0.16, 5, Math.random() > 0.5 ? 1 : -1);
      return 'flock';
    }
    m.phase = 'transform';
    m.t = 0;
    if (fromX !== null) m.x = clamp(fromX, 0.2, 0.8);
    else m.x = clamp(m.x, 0.22, 0.78);
    m.y = 0.74;
    m.dir = m.x < 0.5 ? 1 : -1;
    m.splashes = [];
    // 在破水處激起水墨漣漪與墨霧
    this.addWaterRipple(m.x * this.w, this.h * 0.68, 1.45);
    this._spawnInkSplashes(m.x * this.w, this.h * 0.62, 16);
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
   * 每幀更新並繪製所有水墨大氣與動態元素。
   */
  updateAndDraw({ dt, yaw, seamMist = 0, pendingSegment = false, micIntensity = 0, micPeak = 0 }) {
    this.time += dt;
    const ctx = this.ctx;
    const w = this.w;
    const h = this.h;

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

    // 麥克風突波可激起水面微漪
    if (micPeak > 0.28 && this.ripples.length < 10) {
      this.addWaterRipple(w * (0.28 + Math.random() * 0.44), h * (0.62 + Math.random() * 0.24), 0.75 + micPeak * 0.5);
    }

    // 1. 衰減揮動氣流
    for (let i = this.swirls.length - 1; i >= 0; i--) {
      this.swirls[i].life -= dt * 1.4;
      if (this.swirls[i].life <= 0) this.swirls.splice(i, 1);
    }

    // 2. 潛游鯤影（於雲霧下方繪製，呈現在深水中的朦朧感）
    if (this.creaturesEnabled) {
      this._updateMyth(dt, yawDelta, micIntensity);
      if (this.myth.phase === 'kun' || this.myth.phase === 'transform') {
        this._drawKun(ctx, w, h);
      }
    }

    // 3. 流動山嵐雲霧＋接縫霧幕（自然融合四段交界）
    this._drawMistLayer(ctx, w, h, dt, yawDelta, season.ambientMist, micIntensity);

    // 4. 水面墨漪與天際墨暈
    this._drawRipplesAndBlooms(ctx, dt, yawDelta);

    // 5. 遠空飛鳥與凌雲大鵬（於雲霧之上展翅）
    this._drawDistantBirds(ctx, w, h, dt, yawDelta);
    if (this.creaturesEnabled && (this.myth.phase === 'transform' || this.myth.phase === 'peng')) {
      this._drawPengAndSplashes(ctx, w, h, dt);
    }

    // 6. 四時微粒子（煙雨／春花／秋楓／冬雪）
    this._drawSeasonParticles(ctx, w, h, dt, yawDelta, micIntensity);

    // 7. 極淡宣紙四周暈邊（增添畫卷沉浸感）
    this._drawScrollVignette(ctx, w, h);
  }

  _drawMistLayer(ctx, w, h, dt, yawDelta, ambientMist, micIntensity) {
    const [mr, mg, mb] = this.mistColor.map(Math.round);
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

    // 流動雲煙帶（隨鏡頭視差漂移、受滑鼠揮動撥散、受麥克風吹動加速）
    const windBoost = 1 + micIntensity * 2.8 + seam * 1.1;
    const globalBoost = ambientMist + seam * 0.82 + micIntensity * 0.16;

    for (const c of this.mistClouds) {
      c.x += c.speed * windBoost * dt - (yawDelta * 0.0022 * c.depth);
      if (c.x > 1.32) c.x -= 1.64;
      if (c.x < -0.32) c.x += 1.64;

      const px = c.x * w + c.offsetX;
      const py = (c.y + Math.sin(this.time * 0.35 + c.phase) * 0.012) * h + c.offsetY;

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

      const alpha = clamp(c.alpha * globalBoost * (1 - c.disperse * 0.72), 0, 0.72);
      if (alpha < 0.008) continue;

      const drawW = w * c.scaleX * (1 + seam * 0.42);
      const drawH = h * c.scaleY * (1 + seam * 0.35);

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.drawImage(this.cloudSprites[c.spriteIdx], px - drawW * 0.5, py - drawH * 0.5, drawW, drawH);
      ctx.restore();
    }
  }

  _drawRipplesAndBlooms(ctx, dt, yawDelta) {
    const [ir, ig, ib] = this.inkColor.map(Math.round);

    // 水面墨漪
    for (let i = this.ripples.length - 1; i >= 0; i--) {
      const r = this.ripples[i];
      r.age += dt;
      r.x -= yawDelta * 3.8; // 輕微視差跟隨水面
      if (r.age >= r.duration) {
        this.ripples.splice(i, 1);
        continue;
      }
      const p = r.age / r.duration;
      const fade = (1 - p) * (1 - p);

      // 中心水墨淡暈
      if (p < 0.45) {
        const inkFade = (1 - p / 0.45) * 0.16;
        const rad = r.maxRadius * (0.18 + p * 0.65);
        ctx.save();
        ctx.translate(r.x, r.y);
        ctx.scale(1, r.squash);
        const g = ctx.createRadialGradient(0, 0, 1, 0, 0, rad);
        g.addColorStop(0, `rgba(${ir},${ig},${ib},${inkFade.toFixed(3)})`);
        g.addColorStop(1, `rgba(${ir},${ig},${ib},0)`);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(0, 0, rad, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // 多重同心水波紋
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

        // 伴隨一道淺宣光暈水緣
        ctx.strokeStyle = `rgba(248,248,246,${(ringAlpha * 0.75).toFixed(3)})`;
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        ctx.arc(0, 0, radius + 2.2, 0.15, Math.PI - 0.15);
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

  _updateMyth(dt, yawDelta, micIntensity) {
    const m = this.myth;
    m.t += dt;

    if (m.phase === 'kun') {
      // 鯤於深潭悠游
      const speed = 0.022 + micIntensity * 0.018;
      m.x += m.dir * speed * dt - yawDelta * 0.0024;
      m.y = 0.77 + Math.sin(this.time * 0.55) * 0.045;
      if (m.x > 1.18) {
        m.dir = -1;
      } else if (m.x < -0.18) {
        m.dir = 1;
      }
      // 偶爾輕掀水波
      if (Math.random() < dt * 0.45 && m.x > 0.1 && m.x < 0.9) {
        this.addWaterRipple(m.x * this.w, m.y * this.h, 0.7);
      }
      // 每隔一段時間自動於視野內化鵬
      m.autoCooldown -= dt;
      if (m.autoCooldown <= 0 && m.x > 0.24 && m.x < 0.76) {
        this.summonKunPeng(m.x);
      }
    } else if (m.phase === 'transform') {
      // 破水騰躍、墨霧翻湧（持續 2.1 秒）
      m.x += m.dir * 0.045 * dt - yawDelta * 0.0018;
      const p = clamp(m.t / 2.1, 0, 1);
      m.y = lerp(0.75, 0.42, Math.sin(p * Math.PI * 0.5));
      if (Math.random() < dt * 9) {
        this._spawnInkSplashes(m.x * this.w, m.y * this.h + 18, 2);
      }
      if (p >= 1) {
        m.phase = 'peng';
        m.t = 0;
        m.trail = [];
      }
    } else if (m.phase === 'peng') {
      // 大鵬展翅扶搖九萬里（持續約 11 秒後隱入雲嵐）
      const p = clamp(m.t / 11.5, 0, 1);
      m.x += m.dir * (0.048 + micIntensity * 0.022) * dt - yawDelta * 0.0014;
      m.y = 0.42 - Math.sin(p * Math.PI * 0.72) * 0.24 + Math.sin(this.time * 1.4) * 0.012;
      m.trail.push({ x: m.x * this.w, y: m.y * this.h, alpha: 0.28 * (1 - p * 0.7) });
      if (m.trail.length > 28) m.trail.shift();

      if (p >= 1 || m.x < -0.25 || m.x > 1.25) {
        m.phase = 'kun';
        m.t = 0;
        m.x = m.dir > 0 ? -0.14 : 1.14;
        m.y = 0.79;
        m.autoCooldown = 42 + Math.random() * 18;
      }
    }
  }

  _drawKun(ctx, w, h) {
    const m = this.myth;
    const [ir, ig, ib] = this.inkColor.map(Math.round);
    const fadeOut = m.phase === 'transform' ? clamp(1 - m.t / 1.4, 0, 1) : 1;
    if (fadeOut <= 0.01) return;

    const baseX = m.x * w;
    const baseY = m.y * h;
    const scale = Math.min(w, h) * 0.00125;
    const nodes = 15;
    const spacing = 11 * scale;

    ctx.save();
    // 繪製水墨柔影（低不透明度呈現水下悠游感）
    const spine = [];
    for (let i = 0; i < nodes; i++) {
      const frac = i / (nodes - 1);
      const sway = Math.sin(this.time * 2.2 - i * 0.48) * (4 + frac * 13) * scale;
      const sx = baseX - m.dir * i * spacing;
      const sy = baseY + sway * 0.45 + (m.phase === 'transform' ? frac * 18 * scale : 0);
      const width = Math.sin(Math.pow(frac, 0.72) * Math.PI) * 16 * scale + (1 - frac) * 3.5 * scale;
      spine.push({ x: sx, y: sy, r: width });
    }

    // 淡墨背影暈染
    for (let i = 0; i < spine.length; i++) {
      const pt = spine[i];
      const a = (0.14 - (i / nodes) * 0.08) * fadeOut;
      const g = ctx.createRadialGradient(pt.x, pt.y, pt.r * 0.1, pt.x, pt.y, pt.r * 1.45);
      g.addColorStop(0, `rgba(${ir},${ig},${ib},${a.toFixed(3)})`);
      g.addColorStop(1, `rgba(${ir},${ig},${ib},0)`);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(pt.x, pt.y, pt.r * 1.5, pt.r * 0.72, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // 寫意長鰭（如書法飛白）
    const finAnchor = spine[3];
    const finSweep = Math.sin(this.time * 1.9) * 8 * scale;
    ctx.strokeStyle = `rgba(${ir},${ig},${ib},${(0.18 * fadeOut).toFixed(3)})`;
    ctx.lineCap = 'round';
    ctx.lineWidth = 4.2 * scale;
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(finAnchor.x, finAnchor.y);
      ctx.quadraticCurveTo(
        finAnchor.x - m.dir * 26 * scale,
        finAnchor.y + side * (16 * scale + finSweep * 0.4),
        finAnchor.x - m.dir * 52 * scale,
        finAnchor.y + side * (22 * scale + finSweep)
      );
      ctx.stroke();
    }

    // 飄逸水墨長尾
    const tail = spine[spine.length - 1];
    ctx.lineWidth = 2.6 * scale;
    ctx.strokeStyle = `rgba(${ir},${ig},${ib},${(0.15 * fadeOut).toFixed(3)})`;
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(tail.x, tail.y);
      ctx.quadraticCurveTo(
        tail.x - m.dir * 22 * scale,
        tail.y + s * 10 * scale + Math.sin(this.time * 2.8) * 6 * scale,
        tail.x - m.dir * 46 * scale,
        tail.y + s * 18 * scale
      );
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawPengAndSplashes(ctx, w, h, dt) {
    const m = this.myth;
    const [ir, ig, ib] = this.inkColor.map(Math.round);

    // 破水飛墨粒子
    for (let i = m.splashes.length - 1; i >= 0; i--) {
      const sp = m.splashes[i];
      sp.x += sp.vx * dt;
      sp.y += sp.vy * dt;
      sp.vy += 120 * dt;
      sp.life -= sp.decay * dt;
      if (sp.life <= 0) {
        m.splashes.splice(i, 1);
        continue;
      }
      ctx.fillStyle = `rgba(${ir},${ig},${ib},${(sp.life * 0.24).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, sp.size * (1.2 - sp.life * 0.4), 0, Math.PI * 2);
      ctx.fill();
    }

    // 雲霧水墨拖尾
    if (m.trail.length > 2) {
      ctx.save();
      for (let i = 1; i < m.trail.length; i++) {
        const a = m.trail[i - 1];
        const b = m.trail[i];
        const frac = i / m.trail.length;
        ctx.strokeStyle = `rgba(${ir},${ig},${ib},${(frac * 0.12).toFixed(3)})`;
        ctx.lineWidth = (1 - frac) * 10 + 1.5;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 繪製展翅大鵬（於 transform 後半段浮現，peng 全程翱翔）
    const fadeIn = m.phase === 'transform' ? clamp((m.t - 0.8) / 1.2, 0, 1) : 1;
    const fadeOut = m.phase === 'peng' ? clamp(1 - Math.max(0, m.t - 8.5) / 3.0, 0, 1) : 1;
    const alpha = fadeIn * fadeOut;
    if (alpha <= 0.01) return;

    const px = m.x * w;
    const py = m.y * h;
    const size = Math.min(w, h) * 0.052 * (0.88 + fadeIn * 0.22);
    const flap = Math.sin(this.time * 3.1);
    const flapOuter = Math.sin(this.time * 3.1 - 0.65);

    ctx.save();
    ctx.translate(px, py);
    ctx.scale(m.dir, 1);
    ctx.rotate(-0.12 + flap * 0.05);

    // 羽翼背後柔墨氣暈
    const aura = ctx.createRadialGradient(0, 0, size * 0.1, 0, 0, size * 2.0);
    aura.addColorStop(0, `rgba(${ir},${ig},${ib},${(0.14 * alpha).toFixed(3)})`);
    aura.addColorStop(1, `rgba(${ir},${ig},${ib},0)`);
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(0, 0, size * 2.0, 0, Math.PI * 2);
    ctx.fill();

    // 軀幹與昂首筆觸
    ctx.fillStyle = `rgba(${ir},${ig},${ib},${(0.68 * alpha).toFixed(3)})`;
    ctx.beginPath();
    ctx.moveTo(size * 0.72, -size * 0.08);
    ctx.quadraticCurveTo(size * 0.22, -size * 0.22, -size * 0.55, size * 0.06);
    ctx.quadraticCurveTo(size * 0.15, size * 0.16, size * 0.72, -size * 0.08);
    ctx.fill();

    // 雙翼（遠翼＋近翼，寫意飛白羽毛）
    const drawWing = (wingScale, yOffset, opacityMul, phaseLift) => {
      const tipX = -size * 1.45 * wingScale;
      const tipY = (-size * 0.92 * flapOuter - size * 0.28 + phaseLift) * wingScale;
      const midX = -size * 0.42 * wingScale;
      const midY = (-size * 0.58 * flap - size * 0.22 + phaseLift) * wingScale;

      ctx.fillStyle = `rgba(${ir},${ig},${ib},${(0.62 * opacityMul * alpha).toFixed(3)})`;
      ctx.beginPath();
      ctx.moveTo(size * 0.28, yOffset);
      ctx.quadraticCurveTo(midX, midY, tipX, tipY);
      ctx.quadraticCurveTo(midX - size * 0.35, midY + size * 0.36, -size * 0.22, yOffset + size * 0.12);
      ctx.closePath();
      ctx.fill();

      // 羽尖寫意飛絲
      ctx.strokeStyle = `rgba(${ir},${ig},${ib},${(0.32 * opacityMul * alpha).toFixed(3)})`;
      ctx.lineWidth = 1.4;
      for (let f = 0; f < 3; f++) {
        ctx.beginPath();
        ctx.moveTo(tipX + f * size * 0.18, tipY + f * size * 0.1);
        ctx.quadraticCurveTo(
          tipX - size * 0.28,
          tipY + size * 0.14 + f * 4,
          tipX - size * 0.52,
          tipY + size * 0.04 + f * 6
        );
        ctx.stroke();
      }
    };

    drawWing(0.84, -size * 0.06, 0.58, -size * 0.16);
    drawWing(1.06, size * 0.02, 1.0, 0);

    // 飄帶長尾羽
    ctx.strokeStyle = `rgba(${ir},${ig},${ib},${(0.42 * alpha).toFixed(3)})`;
    ctx.lineWidth = 2.0;
    ctx.lineCap = 'round';
    for (let t = 0; t < 2; t++) {
      ctx.beginPath();
      ctx.moveTo(-size * 0.48, size * 0.05);
      ctx.bezierCurveTo(
        -size * 1.05,
        size * (0.22 + t * 0.1) + Math.sin(this.time * 3 + t) * 7,
        -size * 1.55,
        size * (-0.08 + t * 0.18),
        -size * 2.15,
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
