// 背景音樂無縫循環（218 秒交叉淡接）＋ 雙聲源（配樂／麥克風「聆風」）即時頻譜聲學分析引擎
const CROSSFADE_AT = 218.0; // bgm.m4a 全長 230 秒，約 221 秒起無聲，於 218 秒起淡入開頭
const CROSSFADE_DUR = 3.2;
const TARGET_VOLUME = 0.82;

const clamp = (x, a, b) => Math.min(Math.max(x, a), b);

export class AudioEngine {
  constructor(bgmUrl = './assets/audio/bgm.m4a') {
    this.bgmUrl = bgmUrl;
    this.ctx = null;
    this.masterGain = null;
    this.bgmAnalyser = null;
    this.bgmFreqData = null;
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

  _ensureContext() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0;

      // 配樂即時頻譜分析節點（並聯接出，不影響音質）
      this.bgmAnalyser = this.ctx.createAnalyser();
      this.bgmAnalyser.fftSize = 256;
      this.bgmAnalyser.smoothingTimeConstant = 0.76;
      this.bgmFreqData = new Uint8Array(this.bgmAnalyser.frequencyBinCount);

      this.masterGain.connect(this.bgmAnalyser);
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
      this.micAnalyser.fftSize = 256;
      this.micAnalyser.smoothingTimeConstant = 0.72;
      // 僅接至 AnalyserNode，不接往喇叭輸出，避免回授嘯叫
      this.micSource.connect(this.micAnalyser);

      this.micTimeData = new Float32Array(this.micAnalyser.fftSize);
      this.micFreqData = new Uint8Array(this.micAnalyser.frequencyBinCount);
      this.noiseFloor = 0.012;
      this.smooth.micLevel = 0;
      this.smooth.prevMicLevel = 0;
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

    // 壓縮為 24 條水墨聲紋頻譜供水面波紋直接使用
    for (let k = 0; k < this.spectrum.length; k++) {
      const b0 = Math.floor((k / this.spectrum.length) * 48);
      const b1 = Math.max(b0 + 1, Math.floor(((k + 1) / this.spectrum.length) * 48));
      const v = clamp(avgRange(b0, b1) * 1.9 * gainMul, 0, 1);
      this.spectrum[k] += (v - this.spectrum[k]) * 0.35;
    }

    return { level, bass, mid, high };
  }

  /**
   * 僅供測試或無音訊沙盒檢驗「聲動水紋＋聲捲煙霧」效果使用。
   */
  injectTestSound(level = 0.85, durationMs = 2500) {
    this._testPulse = { level: clamp(level, 0, 1), until: performance.now() + durationMs };
  }

  /**
   * 每影格更新：檢查 218 秒交叉淡接，並回傳整合後的即時聲學頻段指標（配樂＋麥克風）。
   */
  update(dt, nowMs) {
    // 1. 檢查配樂無縫交叉淡接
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

    // 2. 分析背景配樂頻譜（只要播放中且未靜音即即時驅動水波與雲霧）
    let bgm = { level: 0, bass: 0, mid: 0, high: 0 };
    const activeDeck = this.decks[this.activeIdx]?.el;
    const bgmPlaying = Boolean(this.isStarted && !this.isMuted && activeDeck && !activeDeck.paused);

    if (bgmPlaying && this.bgmAnalyser && this.bgmFreqData) {
      this.bgmAnalyser.getByteFrequencyData(this.bgmFreqData);
      bgm = this._extractBands(this.bgmFreqData, 1.15);
    }

    // 3. 分析麥克風「聆風」能量與頻段（吹氣、低吟、說話、拍掌）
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

      // 自適應底噪追蹤，過濾冷氣等穩定背景雜音但保留輕聲與吹氣靈敏度
      const floorRate = rms < this.noiseFloor ? 0.1 : 0.003;
      this.noiseFloor = clamp(this.noiseFloor + (rms - this.noiseFloor) * floorRate, 0.005, 0.06);

      const effective = Math.max(0, rms - this.noiseFloor * 1.28);
      const rawMicLevel = clamp(effective * 10.5, 0, 1);

      this.micAnalyser.getByteFrequencyData(this.micFreqData);
      const micBands = this._extractBands(this.micFreqData, 1.35);

      // 以去底噪後的有效音量加權各頻段，確保安靜時不誤觸、出聲時立刻鮮明
      const gate = clamp(rawMicLevel * 1.45, 0, 1);
      mic = {
        level: Math.max(rawMicLevel, micBands.level * gate),
        bass: clamp(Math.max(rawMicLevel * 0.85, micBands.bass * gate * 1.15), 0, 1),
        mid: clamp(Math.max(rawMicLevel * 0.9, micBands.mid * gate * 1.2), 0, 1),
        high: clamp(Math.max(rawMicLevel * 0.75, micBands.high * gate * 1.25), 0, 1),
      };

      this.smooth.micLevel += (mic.level - this.smooth.micLevel) * (1 - Math.exp(-dt * 14));
      const micRate = (this.smooth.micLevel - this.smooth.prevMicLevel) / Math.max(dt, 0.012);
      micPeak = micRate > 0.75 ? clamp((micRate - 0.5) * 0.45, 0, 1) : 0;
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

    // 4. 合併配樂與麥克風聲學能量（若啟用測試脈衝則覆寫模擬）
    let targetLevel = Math.max(bgm.level * 0.88, mic.level * 1.15);
    let targetBass = Math.max(bgm.bass * 0.85, mic.bass * 1.15);
    let targetMid = Math.max(bgm.mid * 0.9, mic.mid * 1.15);
    let targetHigh = Math.max(bgm.high * 0.9, mic.high * 1.15);
    let source = this.micActive && mic.level > bgm.level * 0.5 ? 'mic' : bgmPlaying ? 'bgm' : 'none';

    if (this._testPulse && nowMs < this._testPulse.until) {
      const t = nowMs * 0.008;
      const lvl = this._testPulse.level;
      targetLevel = lvl * (0.72 + Math.sin(t * 1.7) * 0.28);
      targetBass = lvl * (0.68 + Math.sin(t * 1.1) * 0.32);
      targetMid = lvl * (0.7 + Math.cos(t * 2.3) * 0.3);
      targetHigh = lvl * (0.62 + Math.sin(t * 3.9) * 0.38);
      for (let k = 0; k < this.spectrum.length; k++) {
        this.spectrum[k] = clamp(
          lvl * (0.45 + 0.55 * Math.abs(Math.sin(t * 1.8 + k * 0.55))),
          0,
          1
        );
      }
      source = 'test';
    } else if (!bgmPlaying && !this.micActive) {
      for (let k = 0; k < this.spectrum.length; k++) {
        this.spectrum[k] *= Math.exp(-dt * 6);
      }
    }

    const attack = 1 - Math.exp(-dt * 14);
    const release = 1 - Math.exp(-dt * 6);
    const smoothFollow = (cur, target) => cur + (target - cur) * (target > cur ? attack : release);

    this.smooth.level = smoothFollow(this.smooth.level, clamp(targetLevel, 0, 1));
    this.smooth.bass = smoothFollow(this.smooth.bass, clamp(targetBass, 0, 1));
    this.smooth.mid = smoothFollow(this.smooth.mid, clamp(targetMid, 0, 1));
    this.smooth.high = smoothFollow(this.smooth.high, clamp(targetHigh, 0, 1));

    const energyRate = (this.smooth.level - this.smooth.prevEnergy) / Math.max(dt, 0.012);
    const bgmPeak = energyRate > 0.55 ? clamp((energyRate - 0.35) * 0.45, 0, 1) : 0;
    this.smooth.prevEnergy = this.smooth.level;

    return {
      micActive: this.micActive,
      source,
      level: this.smooth.level,
      bass: this.smooth.bass,
      mid: this.smooth.mid,
      high: this.smooth.high,
      peak: Math.max(bgmPeak, micPeak),
      spectrum: this.spectrum,
      intensity: this.smooth.micLevel, // 保留供麥克風指示燈與鏡頭呼吸使用
      micPeak,
      summonTriggered,
      bgmTime: activeDeck?.currentTime || 0,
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
