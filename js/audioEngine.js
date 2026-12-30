// 背景音樂無縫循環（218 秒交叉淡接，獨立原生硬體管線避免雜訊）＋ 麥克風「聆風」獨立音訊上下文頻譜分析引擎
const CROSSFADE_AT = 218.0; // bgm.m4a 全長 230 秒，約 221 秒起無聲，於 218 秒起淡入開頭
const CROSSFADE_DUR = 3.2;
const TARGET_VOLUME = 0.82;

const clamp = (x, a, b) => Math.min(Math.max(x, a), b);

// iOS Safari 的 HTMLAudioElement.volume 為唯讀屬性，僅 iOS 使用獨立 playback-hint AudioContext 控制配樂淡入淡出；
// 桌機（macOS/Windows/Linux）與 Android 一律走原生硬體 <audio> 播放，完全不受 WebGL 重載或開啟麥克風干擾而產生爆音！
const IS_IOS =
  typeof navigator !== 'undefined' &&
  (/iPad|iPhone|iPod/.test(navigator.userAgent || '') ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));

export class AudioEngine {
  constructor(bgmUrl = './assets/audio/bgm.m4a') {
    this.bgmUrl = bgmUrl;
    // 嚴格隔離配樂與麥克風的 AudioContext：絕不共用同一個上下文，杜絕雙工時鐘漂移與逼逼播播爆音！
    this.bgmCtx = null;
    this.bgmMasterGain = null;
    this.useNativeBgmVolume = !IS_IOS;

    this.decks = [];
    this.activeIdx = 0;
    this.isCrossfading = false;
    this.crossfadeElapsed = 0;
    this.crossfadeDuration = CROSSFADE_DUR;
    this.crossfadeFromIdx = 0;
    this.crossfadeToIdx = 1;
    this.isStarted = false;
    this.isMuted = false;

    // 原生 <audio> 平滑音量包絡（避免靜音切換與淡入淡出產生硬切爆點）
    this.masterVol = 0;
    this.masterVolTarget = 0;
    this.masterVolRate = 1.8;

    // 獨立麥克風收音狀態（專屬 playback 緩衝 AudioContext，關閉即釋放）
    this.micCtx = null;
    this.micActive = false;
    this.micStream = null;
    this.micSource = null;
    this.micAnalyser = null;
    this.micTimeData = null;
    this.micFreqData = null;
    this.noiseFloor = 0.014;

    // 平滑化聲學狀態
    this.smooth = {
      level: 0,
      bass: 0,
      mid: 0,
      high: 0,
      prevEnergy: 0,
      micLevel: 0,
      prevMicLevel: 0,
    };
    this.spectrum = new Float32Array(24);
    this.sustainedTimer = 0;
    this.lastSummonAt = 0;

    // 選用測試／外部聲音注入（僅供自動化視覺驗證或除錯使用）
    this._testPulse = null;
  }

  _createAudioContext() {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    try {
      // 使用 'playback' 較大音訊緩衝區，大幅降低 CPU/GPU 負載波動造成的爆音欠載
      return new AudioCtx({ latencyHint: 'playback' });
    } catch {
      return new AudioCtx();
    }
  }

  _ensureBgmContext() {
    if (this.useNativeBgmVolume) return Promise.resolve();
    if (!this.bgmCtx) {
      this.bgmCtx = this._createAudioContext();
      this.bgmMasterGain = this.bgmCtx.createGain();
      this.bgmMasterGain.gain.value = 0;
      this.bgmMasterGain.connect(this.bgmCtx.destination);
    }
    if (this.bgmCtx.state === 'suspended') {
      return this.bgmCtx.resume();
    }
    return Promise.resolve();
  }

  _ensureMicContext() {
    if (!this.micCtx || this.micCtx.state === 'closed') {
      this.micCtx = this._createAudioContext();
    }
    if (this.micCtx.state === 'suspended') {
      return this.micCtx.resume();
    }
    return Promise.resolve();
  }

  _initDecks() {
    if (this.decks.length) return;
    for (let i = 0; i < 2; i++) {
      const el = new Audio(this.bgmUrl);
      el.preload = 'auto';
      el.loop = false;
      el.playsInline = true;

      if (this.useNativeBgmVolume) {
        el.volume = 0;
        this.decks.push({ el, source: null, gain: null, deckWeight: i === 0 ? 1 : 0 });
      } else {
        const source = this.bgmCtx.createMediaElementSource(el);
        const gain = this.bgmCtx.createGain();
        gain.gain.value = i === 0 ? 1 : 0;
        source.connect(gain);
        gain.connect(this.bgmMasterGain);
        this.decks.push({ el, source, gain, deckWeight: i === 0 ? 1 : 0 });
      }
    }
  }

  _applyNativeDeckVolumes() {
    if (!this.useNativeBgmVolume) return;
    for (const d of this.decks) {
      const v = clamp(this.masterVol * d.deckWeight, 0, 1);
      if (Math.abs(d.el.volume - v) > 0.001) {
        d.el.volume = v;
      }
    }
  }

  /**
   * 須於使用者點擊「入畫」手勢內呼叫，以符合手機與瀏覽器自動播放規範。
   */
  async startBgm() {
    await this._ensureBgmContext();
    this._initDecks();

    if (this.isStarted) {
      if (!this.isMuted) this.setMuted(false);
      return;
    }

    const active = this.decks[this.activeIdx];
    const standby = this.decks[1 - this.activeIdx];

    active.el.currentTime = 0;
    active.deckWeight = 1;
    standby.deckWeight = 0;
    if (!this.useNativeBgmVolume && this.bgmCtx) {
      active.gain.gain.setValueAtTime(1, this.bgmCtx.currentTime);
      standby.gain.gain.setValueAtTime(0, this.bgmCtx.currentTime);
    } else {
      active.el.volume = 0;
      standby.el.volume = 0;
    }

    try {
      await active.el.play();
      // 預先在靜音下解鎖備用軌，確保手機瀏覽器在 218 秒交叉淡接時不會被攔截
      standby.el
        .play()
        .then(() => {
          standby.el.pause();
          standby.el.currentTime = 0;
        })
        .catch(() => {});

      this.masterVol = 0;
      this.masterVolTarget = this.isMuted ? 0 : TARGET_VOLUME;
      this.masterVolRate = 1.8;

      if (!this.useNativeBgmVolume && this.bgmCtx && this.bgmMasterGain) {
        const now = this.bgmCtx.currentTime;
        this.bgmMasterGain.gain.cancelScheduledValues(now);
        this.bgmMasterGain.gain.setValueAtTime(0.0001, now);
        this.bgmMasterGain.gain.linearRampToValueAtTime(this.masterVolTarget, now + 1.8);
      }
      this.isStarted = true;
    } catch (err) {
      console.warn('背景音樂啟動受阻:', err);
    }
  }

  setMuted(muted) {
    this.isMuted = Boolean(muted);
    this.masterVolTarget = this.isMuted ? 0 : TARGET_VOLUME;
    this.masterVolRate = 0.35;

    if (this.useNativeBgmVolume) {
      return this.isMuted;
    }
    if (!this.bgmCtx || !this.bgmMasterGain) return this.isMuted;
    if (!this.isMuted && this.bgmCtx.state === 'suspended') {
      this.bgmCtx.resume().catch(() => {});
    }
    const now = this.bgmCtx.currentTime;
    this.bgmMasterGain.gain.cancelScheduledValues(now);
    this.bgmMasterGain.gain.setValueAtTime(this.bgmMasterGain.gain.value, now);
    this.bgmMasterGain.gain.linearRampToValueAtTime(this.masterVolTarget, now + 0.35);
    return this.isMuted;
  }

  toggleMute() {
    if (!this.isStarted) {
      this.isMuted = !this.isMuted;
      if (!this.isMuted) this.startBgm();
      return this.isMuted;
    }
    return this.setMuted(!this.isMuted);
  }

  /**
   * 若尚未開啟麥克風則自動請求權限開啟（供「聲擾」開關一鍵聯動）。
   */
  async enableMic() {
    if (this.micActive) return { active: true };
    return this.toggleMic();
  }

  /**
   * 切換麥克風「聆風」模式（獨立 AudioContext 隔離分析，絕不干擾配樂播放管線，並啟用回音消除避免喇叭配樂回授）。
   */
  async toggleMic() {
    if (this.micActive) {
      this.stopMic();
      return { active: false };
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      return {
        active: false,
        error: '目前瀏覽環境不支援麥克風（需使用 HTTPS 或 localhost）',
      };
    }

    try {
      await this._ensureMicContext();
      this.micStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: false,
          channelCount: 1,
        },
        video: false,
      });

      this.micSource = this.micCtx.createMediaStreamSource(this.micStream);
      this.micAnalyser = this.micCtx.createAnalyser();
      this.micAnalyser.fftSize = 256;
      this.micAnalyser.smoothingTimeConstant = 0.68;
      // 僅接至 AnalyserNode，絕不接往喇叭輸出，避免任何回授嘯叫或底噪
      this.micSource.connect(this.micAnalyser);

      this.micTimeData = new Float32Array(this.micAnalyser.fftSize);
      this.micFreqData = new Uint8Array(this.micAnalyser.frequencyBinCount);
      this.noiseFloor = 0.011;
      this.smooth.micLevel = 0;
      this.smooth.prevMicLevel = 0;
      this.sustainedTimer = 0;
      this.micActive = true;
      return { active: true };
    } catch (err) {
      console.warn('麥克風權限未允許:', err);
      this.stopMic();
      const denied = err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError';
      return {
        active: false,
        error: denied
          ? '未允許麥克風權限，可隨時於網址列重新開啟「聆風」'
          : '無法啟用麥克風，請確認裝置已連接收音設備',
      };
    }
  }

  stopMic() {
    if (this.micSource) {
      try {
        this.micSource.disconnect();
      } catch {}
      this.micSource = null;
    }
    if (this.micStream) {
      this.micStream.getTracks().forEach((t) => t.stop());
      this.micStream = null;
    }
    if (this.micCtx && this.micCtx.state !== 'closed') {
      this.micCtx.close().catch(() => {});
    }
    this.micCtx = null;
    this.micAnalyser = null;
    this.micTimeData = null;
    this.micFreqData = null;
    this.micActive = false;
    this.smooth.micLevel = 0;
    this.smooth.prevMicLevel = 0;
    this.sustainedTimer = 0;
  }

  _extractBands(freqBytes, gainMul = 1.0) {
    // fftSize = 256 -> 128 bins (假設 44.1kHz~48kHz，每 bin 約 180Hz)
    // bass: bins 0..3 (~0-700Hz), mid: bins 4..18 (~700-3.3kHz), high: bins 19..56 (~3.3k-10kHz)
    const avgRange = (start, end) => {
      let sum = 0;
      const hi = Math.min(freqBytes.length, end);
      for (let i = start; i < hi; i++) sum += freqBytes[i];
      return hi > start ? sum / ((hi - start) * 255) : 0;
    };
    const bass = clamp(avgRange(0, 4) * 1.45 * gainMul, 0, 1);
    const mid = clamp(avgRange(4, 18) * 1.85 * gainMul, 0, 1);
    const high = clamp(avgRange(18, 56) * 2.4 * gainMul, 0, 1);
    const level = clamp(bass * 0.42 + mid * 0.42 + high * 0.28, 0, 1);

    // 壓縮為 24 條水墨聲紋頻譜供水面波紋與浮粒使用
    for (let k = 0; k < this.spectrum.length; k++) {
      const b0 = Math.floor((k / this.spectrum.length) * 48);
      const b1 = Math.max(b0 + 1, Math.floor(((k + 1) / this.spectrum.length) * 48));
      const v = clamp(avgRange(b0, b1) * 1.9 * gainMul, 0, 1);
      this.spectrum[k] += (v - this.spectrum[k]) * 0.35;
    }

    return { level, bass, mid, high };
  }

  /**
   * 僅供測試或無麥克風沙盒檢驗「麥克風擾動水波、煙霧與山水粒子」效果使用。
   */
  injectTestSound(level = 0.85, durationMs = 2500) {
    this._testPulse = { level: clamp(level, 0, 1), until: performance.now() + durationMs };
  }

  /**
   * 每影格更新：維持背景配樂 218 秒無縫交叉淡接，但水波／煙霧／山水粒子擾動僅由麥克風聲音驅動（背景配樂絕不影響）。
   */
  update(dt, nowMs) {
    // 1. 驅動原生硬體 <audio> 平滑音量包絡與 218 秒無縫交叉淡接（完全不依賴 Web Audio，徹底杜絕爆音雜訊）
    if (this.isStarted && this.useNativeBgmVolume && this.decks.length === 2) {
      const rate = Math.max(0.05, this.masterVolRate || 0.35);
      const step = (TARGET_VOLUME / rate) * dt;
      if (Math.abs(this.masterVolTarget - this.masterVol) <= step) {
        this.masterVol = this.masterVolTarget;
      } else {
        this.masterVol += Math.sign(this.masterVolTarget - this.masterVol) * step;
      }

      if (this.isCrossfading) {
        this.crossfadeElapsed += dt;
        const p = clamp(this.crossfadeElapsed / Math.max(0.1, this.crossfadeDuration), 0, 1);
        const fromDeck = this.decks[this.crossfadeFromIdx];
        const toDeck = this.decks[this.crossfadeToIdx];
        fromDeck.deckWeight = 1 - p;
        toDeck.deckWeight = p;
        if (p >= 1) {
          fromDeck.el.pause();
          fromDeck.el.currentTime = 0;
          fromDeck.deckWeight = 0;
          toDeck.deckWeight = 1;
          this.activeIdx = this.crossfadeToIdx;
          this.isCrossfading = false;
        }
      }
      this._applyNativeDeckVolumes();
    }

    if (this.isStarted && this.decks.length === 2 && !this.isCrossfading) {
      const active = this.decks[this.activeIdx];
      const dur = active.el.duration;
      const triggerAt =
        Number.isFinite(dur) && dur > 15 ? Math.min(CROSSFADE_AT, dur - 6) : CROSSFADE_AT;

      if (!active.el.paused && active.el.currentTime >= triggerAt) {
        this._beginCrossfade();
      } else if (active.el.ended) {
        this._beginCrossfade(0.8);
      }
    }

    const activeDeck = this.decks[this.activeIdx]?.el;

    // 2. 僅分析麥克風「聆風」能量與頻段（吹氣、低吟、說話、拍掌）
    let mic = { level: 0, bass: 0, mid: 0, high: 0 };
    let micPeak = 0;
    let summonTriggered = false;

    if (this.micActive && this.micAnalyser && this.micTimeData && this.micFreqData) {
      this.micAnalyser.getFloatTimeDomainData(this.micTimeData);
      let sumSq = 0;
      for (let i = 0; i < this.micTimeData.length; i++) {
        sumSq += this.micTimeData[i] * this.micTimeData[i];
      }
      const rms = Math.sqrt(sumSq / this.micTimeData.length);

      // 自適應底噪追蹤，過濾冷氣等穩定背景雜音但保留輕聲、說話與吹氣高靈敏度
      const floorRate = rms < this.noiseFloor ? 0.12 : 0.0025;
      this.noiseFloor = clamp(this.noiseFloor + (rms - this.noiseFloor) * floorRate, 0.004, 0.045);

      const effective = Math.max(0, rms - this.noiseFloor * 1.22);
      const rawMicLevel = clamp(effective * 13.5, 0, 1);

      this.micAnalyser.getByteFrequencyData(this.micFreqData);
      const micBands = this._extractBands(this.micFreqData, 1.55);

      // 以去底噪後的有效音量加權各頻段，確保安靜時完全靜止、出聲時立刻鮮明擾動
      const gate = clamp(rawMicLevel * 1.55, 0, 1);
      mic = {
        level: Math.max(rawMicLevel, micBands.level * gate),
        bass: clamp(Math.max(rawMicLevel * 0.88, micBands.bass * gate * 1.2), 0, 1),
        mid: clamp(Math.max(rawMicLevel * 0.92, micBands.mid * gate * 1.25), 0, 1),
        high: clamp(Math.max(rawMicLevel * 0.78, micBands.high * gate * 1.3), 0, 1),
      };

      this.smooth.micLevel += (mic.level - this.smooth.micLevel) * (1 - Math.exp(-dt * 15));
      const micRate = (this.smooth.micLevel - this.smooth.prevMicLevel) / Math.max(dt, 0.012);
      micPeak = micRate > 0.65 ? clamp((micRate - 0.4) * 0.52, 0, 1) : 0;
      this.smooth.prevMicLevel = this.smooth.micLevel;

      if (this.smooth.micLevel > 0.42) {
        this.sustainedTimer += dt;
        if (this.sustainedTimer > 0.65 && nowMs - this.lastSummonAt > 12000) {
          summonTriggered = true;
          this.lastSummonAt = nowMs;
          this.sustainedTimer = 0;
        }
      } else {
        this.sustainedTimer = Math.max(0, this.sustainedTimer - dt * 1.5);
      }
    }

    // 3. 畫面擾動能量嚴格只來自麥克風（背景音樂絕不影響水波、煙霧與山水擾動）
    let targetLevel = mic.level * 1.15;
    let targetBass = mic.bass * 1.15;
    let targetMid = mic.mid * 1.15;
    let targetHigh = mic.high * 1.15;
    let source = this.micActive ? 'mic' : 'off';

    if (this._testPulse && nowMs < this._testPulse.until) {
      const t = nowMs * 0.008;
      const lvl = this._testPulse.level;
      targetLevel = lvl * (0.72 + Math.sin(t * 1.7) * 0.28);
      targetBass = lvl * (0.68 + Math.sin(t * 1.1) * 0.32);
      targetMid = lvl * (0.7 + Math.cos(t * 2.3) * 0.3);
      targetHigh = lvl * (0.62 + Math.sin(t * 3.9) * 0.38);
      micPeak = Math.max(micPeak, lvl * 0.45);
      for (let k = 0; k < this.spectrum.length; k++) {
        this.spectrum[k] = clamp(
          lvl * (0.45 + 0.55 * Math.abs(Math.sin(t * 1.8 + k * 0.55))),
          0,
          1
        );
      }
      source = 'mic-test';
    } else if (!this.micActive) {
      for (let k = 0; k < this.spectrum.length; k++) {
        this.spectrum[k] *= Math.exp(-dt * 8);
      }
    }

    const attack = 1 - Math.exp(-dt * 15);
    const release = 1 - Math.exp(-dt * 5.2);
    const smoothFollow = (cur, target) => cur + (target - cur) * (target > cur ? attack : release);

    this.smooth.level = smoothFollow(this.smooth.level, clamp(targetLevel, 0, 1));
    this.smooth.bass = smoothFollow(this.smooth.bass, clamp(targetBass, 0, 1));
    this.smooth.mid = smoothFollow(this.smooth.mid, clamp(targetMid, 0, 1));
    this.smooth.high = smoothFollow(this.smooth.high, clamp(targetHigh, 0, 1));

    const energyRate = (this.smooth.level - this.smooth.prevEnergy) / Math.max(dt, 0.012);
    const surgePeak = energyRate > 0.45 ? clamp((energyRate - 0.3) * 0.55, 0, 1) : 0;
    this.smooth.prevEnergy = this.smooth.level;

    return {
      micActive: this.micActive,
      source,
      level: this.smooth.level,
      bass: this.smooth.bass,
      mid: this.smooth.mid,
      high: this.smooth.high,
      peak: Math.max(surgePeak, micPeak),
      spectrum: this.spectrum,
      intensity: this.smooth.micLevel,
      micPeak,
      summonTriggered,
      bgmTime: activeDeck?.currentTime || 0,
    };
  }

  _beginCrossfade(duration = CROSSFADE_DUR) {
    if (this.decks.length < 2) return;
    this.isCrossfading = true;

    const fromIdx = this.activeIdx;
    const toIdx = 1 - fromIdx;
    const fromDeck = this.decks[fromIdx];
    const toDeck = this.decks[toIdx];

    toDeck.el.currentTime = 0;

    if (this.useNativeBgmVolume) {
      this.crossfadeElapsed = 0;
      this.crossfadeDuration = duration;
      this.crossfadeFromIdx = fromIdx;
      this.crossfadeToIdx = toIdx;
      toDeck.deckWeight = 0;
      toDeck.el.volume = 0;
      toDeck.el.play().catch((err) => console.warn('交叉淡接播放失敗:', err));
      return;
    }

    if (!this.bgmCtx) {
      this.isCrossfading = false;
      return;
    }
    const now = this.bgmCtx.currentTime;

    toDeck.gain.gain.cancelScheduledValues(now);
    toDeck.gain.gain.setValueAtTime(0, now);
    toDeck.gain.gain.linearRampToValueAtTime(1, now + duration);

    fromDeck.gain.gain.cancelScheduledValues(now);
    fromDeck.gain.gain.setValueAtTime(fromDeck.gain.gain.value, now);
    fromDeck.gain.gain.linearRampToValueAtTime(0, now + duration);

    toDeck.el.play().catch((err) => console.warn('交叉淡接播放失敗:', err));

    setTimeout(() => {
      fromDeck.el.pause();
      fromDeck.el.currentTime = 0;
      this.activeIdx = toIdx;
      this.isCrossfading = false;
    }, duration * 1000 + 250);
  }
}
