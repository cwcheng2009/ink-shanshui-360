// 背景音樂無縫循環（218 秒交叉淡接避開結尾 9 秒無聲）＋ 麥克風「聆風」收音互動引擎
const CROSSFADE_AT = 218.0; // bgm.m4a 全長 230 秒，約 221 秒起無聲，於 218 秒起淡入開頭
const CROSSFADE_DUR = 3.2;
const TARGET_VOLUME = 0.82;

export class AudioEngine {
  constructor(bgmUrl = './assets/audio/bgm.m4a') {
    this.bgmUrl = bgmUrl;
    this.ctx = null;
    this.masterGain = null;
    this.decks = [];
    this.activeIdx = 0;
    this.isCrossfading = false;
    this.isStarted = false;
    this.isMuted = false;

    // 麥克風收音狀態
    this.micActive = false;
    this.micStream = null;
    this.micSource = null;
    this.micAnalyser = null;
    this.micData = null;
    this.noiseFloor = 0.018;
    this.smoothedLevel = 0;
    this.prevLevel = 0;
    this.sustainedTimer = 0;
    this.lastSummonAt = 0;
  }

  _ensureContext() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0;
      this.masterGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      return this.ctx.resume();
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

      const source = this.ctx.createMediaElementSource(el);
      const gain = this.ctx.createGain();
      gain.gain.value = i === 0 ? 1 : 0;
      source.connect(gain);
      gain.connect(this.masterGain);

      this.decks.push({ el, source, gain });
    }
  }

  /**
   * 須於使用者點擊「入畫」手勢內呼叫，以符合手機與瀏覽器自動播放規範。
   */
  async startBgm() {
    await this._ensureContext();
    this._initDecks();

    if (this.isStarted) {
      if (!this.isMuted) this.setMuted(false);
      return;
    }

    const active = this.decks[this.activeIdx];
    const standby = this.decks[1 - this.activeIdx];

    active.el.currentTime = 0;
    active.gain.gain.setValueAtTime(1, this.ctx.currentTime);
    standby.gain.gain.setValueAtTime(0, this.ctx.currentTime);

    try {
      await active.el.play();
      // 預先在靜音增益下解鎖備用軌，確保 iOS Safari 在 218 秒交叉淡接時不會被攔截
      standby.el
        .play()
        .then(() => {
          standby.el.pause();
          standby.el.currentTime = 0;
        })
        .catch(() => {});

      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setValueAtTime(0.0001, now);
      this.masterGain.gain.linearRampToValueAtTime(
        this.isMuted ? 0 : TARGET_VOLUME,
        now + 1.8
      );
      this.isStarted = true;
    } catch (err) {
      console.warn('背景音樂啟動受阻:', err);
    }
  }

  setMuted(muted) {
    this.isMuted = Boolean(muted);
    if (!this.ctx || !this.masterGain) return this.isMuted;

    if (!this.isMuted && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    const now = this.ctx.currentTime;
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setValueAtTime(this.masterGain.gain.value, now);
    this.masterGain.gain.linearRampToValueAtTime(
      this.isMuted ? 0 : TARGET_VOLUME,
      now + 0.35
    );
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
   * 切換麥克風「聆風」模式（開啟瀏覽器硬體回音消除，避免喇叭配樂回授）。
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
      await this._ensureContext();
      this.micStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: false,
        },
        video: false,
      });

      this.micSource = this.ctx.createMediaStreamSource(this.micStream);
      this.micAnalyser = this.ctx.createAnalyser();
      this.micAnalyser.fftSize = 512;
      this.micAnalyser.smoothingTimeConstant = 0.8;
      // 僅接至 AnalyserNode，不接往喇叭輸出，避免回授嘯叫
      this.micSource.connect(this.micAnalyser);

      this.micData = new Float32Array(this.micAnalyser.fftSize);
      this.noiseFloor = 0.016;
      this.smoothedLevel = 0;
      this.prevLevel = 0;
      this.sustainedTimer = 0;
      this.micActive = true;
      return { active: true };
    } catch (err) {
      console.warn('麥克風權限未允許:', err);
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
    this.micAnalyser = null;
    this.micData = null;
    this.micActive = false;
    this.smoothedLevel = 0;
    this.prevLevel = 0;
    this.sustainedTimer = 0;
  }

  /**
   * 每影格更新：檢查 218 秒交叉淡接，並回傳麥克風音量動態指標。
   */
  update(dt, nowMs) {
    // 1. 檢查配樂無縫交叉淡接
    if (this.isStarted && this.decks.length === 2 && !this.isCrossfading) {
      const active = this.decks[this.activeIdx];
      const dur = active.el.duration;
      const triggerAt = Number.isFinite(dur) && dur > 15 ? Math.min(CROSSFADE_AT, dur - 6) : CROSSFADE_AT;

      if (!active.el.paused && active.el.currentTime >= triggerAt) {
        this._beginCrossfade();
      } else if (active.el.ended) {
        // 萬一發生意外結尾，立即無縫重新銜接
        this._beginCrossfade(0.8);
      }
    }

    // 2. 分析麥克風能量（吹氣、低吟、拍掌皆可帶動雲霧水波）
    let intensity = 0;
    let peak = 0;
    let summonTriggered = false;

    if (this.micActive && this.micAnalyser && this.micData) {
      this.micAnalyser.getFloatTimeDomainData(this.micData);
      let sumSq = 0;
      for (let i = 0; i < this.micData.length; i++) {
        sumSq += this.micData[i] * this.micData[i];
      }
      const rms = Math.sqrt(sumSq / this.micData.length);

      // 緩慢追蹤環境底噪，忽略冷氣或喇叭細微底噪
      const floorRate = rms < this.noiseFloor ? 0.08 : 0.004;
      this.noiseFloor = Math.max(0.006, Math.min(0.08, this.noiseFloor + (rms - this.noiseFloor) * floorRate));

      const effective = Math.max(0, rms - this.noiseFloor * 1.45);
      const rawIntensity = Math.min(1, effective * 7.5);
      this.smoothedLevel += (rawIntensity - this.smoothedLevel) * (1 - Math.exp(-dt * 12));
      intensity = this.smoothedLevel;

      const delta = intensity - this.prevLevel;
      peak = delta > 0.08 ? Math.min(1, delta * 3.5) : 0;
      this.prevLevel = intensity;

      if (intensity > 0.45) {
        this.sustainedTimer += dt;
        if (this.sustainedTimer > 0.7 && nowMs - this.lastSummonAt > 14000) {
          summonTriggered = true;
          this.lastSummonAt = nowMs;
          this.sustainedTimer = 0;
        }
      } else {
        this.sustainedTimer = Math.max(0, this.sustainedTimer - dt * 1.5);
      }
    }

    return {
      micActive: this.micActive,
      intensity,
      peak,
      summonTriggered,
      bgmTime: this.decks[this.activeIdx]?.el.currentTime || 0,
    };
  }

  _beginCrossfade(duration = CROSSFADE_DUR) {
    if (!this.ctx) return;
    this.isCrossfading = true;

    const fromIdx = this.activeIdx;
    const toIdx = 1 - fromIdx;
    const fromDeck = this.decks[fromIdx];
    const toDeck = this.decks[toIdx];

    toDeck.el.currentTime = 0;
    const now = this.ctx.currentTime;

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
