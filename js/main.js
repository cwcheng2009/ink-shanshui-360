// 煙雨水鄉 360° 網頁水墨遊歷主控器
import { SplatEngine } from './splatEngine.js';
import { AudioEngine } from './audioEngine.js';
import { InkAtmosphere, SEASONS } from './inkAtmosphere.js';
import { clamp, normalizeCompassAngle, shortestAngleDelta } from './camera.js';

const params = new URLSearchParams(location.search);
const isFull360 = params.get('scene') !== 'single';
const INITIAL_YAW = Number(params.get('yaw') ?? (isFull360 ? -250 : 0));
const PITCH_LIMIT = 3.0; // 上下限制 ±3 度，避免看見重建空洞
const PUSH_MAX = 0.2;    // 推近限制 0–0.2

// DOM 元素
const stageWrap = document.getElementById('stage-wrap');
const atmosphereCanvas = document.getElementById('atmosphere');
const gestureLayer = document.getElementById('gesture-layer');
const splash = document.getElementById('splash');
const splashProgressFill = document.getElementById('splash-progress-fill');
const splashStatus = document.getElementById('splash-status');
const enterBtn = document.getElementById('enter-btn');
const hud = document.getElementById('hud');
const bgLoaderBadge = document.getElementById('bg-loader-badge');
const bgLoaderText = document.getElementById('bg-loader-text');
const compassBead = document.getElementById('compass-bead');
const landmarkBtns = [...document.querySelectorAll('.landmark-btn')];
const gestureHint = document.getElementById('gesture-hint');
const btnMute = document.getElementById('btn-mute');
const iconSoundOn = document.getElementById('icon-sound-on');
const iconSoundOff = document.getElementById('icon-sound-off');
const muteLabel = document.getElementById('mute-label');
const btnHudToggle = document.getElementById('btn-hud-toggle');
const hudToggleLabel = document.getElementById('hud-toggle-label');
const btnRoam = document.getElementById('btn-roam');
const btnSeason = document.getElementById('btn-season');
const seasonBtnLabel = document.getElementById('season-btn-label');
const brandSeason = document.getElementById('brand-season');
const seasonPopover = document.getElementById('season-popover');
const seasonOpts = [...document.querySelectorAll('.season-opt')];
const btnKunpeng = document.getElementById('btn-kunpeng');
const btnMic = document.getElementById('btn-mic');
const micMeter = document.getElementById('mic-meter');
const btnReset = document.getElementById('btn-reset');
const toastEl = document.getElementById('toast');
const debugBar = document.getElementById('debug-bar');

if (params.get('debug') === '1') {
  debugBar.classList.add('open');
}

// 核心子系統
const audio = new AudioEngine('./assets/audio/bgm.m4a');
const atmosphere = new InkAtmosphere(atmosphereCanvas);

let hasEntered = false;
let autoRoam = false;
let hintDismissed = false;
let hudHidden = false;
let toastTimer = null;

// 鏡頭狀態（平滑阻尼插值）
let yaw = INITIAL_YAW;
let pitch = 0;
let push = 0;
let goalYaw = INITIAL_YAW;
let goalPitch = 0;
let goalPush = 0;
let sceneData = null;

function limitCamera() {
  if (!isFull360 && sceneData) {
    goalYaw = clamp(goalYaw, sceneData.yaw_min + 3, sceneData.yaw_max - 3);
  }
  goalPitch = clamp(goalPitch, -PITCH_LIMIT, PITCH_LIMIT);
  goalPush = clamp(goalPush, 0, PUSH_MAX);
}

function showToast(msg, durationMs = 2800) {
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), durationMs);
}

function dismissHint() {
  if (hintDismissed) return;
  hintDismissed = true;
  gestureHint.classList.add('hidden');
}

function setAutoRoam(enabled, silent = false) {
  autoRoam = Boolean(enabled);
  btnRoam.classList.toggle('active', autoRoam);
  if (!silent) {
    showToast(autoRoam ? '已啟緩步漫遊・隨時拖曳可接管視角' : '已暫停自動漫遊');
  }
}

function applySeason(seasonId, silent = false) {
  const cfg = SEASONS[seasonId];
  if (!cfg) return;
  atmosphere.setSeason(seasonId);
  stageWrap.style.filter = cfg.cssFilter;
  seasonBtnLabel.textContent = cfg.name;
  brandSeason.textContent = cfg.name;
  seasonOpts.forEach((btn) => btn.classList.toggle('active', btn.dataset.season === seasonId));
  seasonPopover.classList.remove('open');
  btnSeason.setAttribute('aria-expanded', 'false');
  if (!silent) showToast(`${cfg.name}・${cfg.poetic}`);
}

function updateMuteUi(muted) {
  btnMute.classList.toggle('muted', muted);
  iconSoundOn.style.display = muted ? 'none' : '';
  iconSoundOff.style.display = muted ? '' : 'none';
  muteLabel.textContent = muted ? '靜音' : '樂音';
}

// 初始化 360° 雙層高斯潑濺引擎
const engine = new SplatEngine(stageWrap, {
  modelsBase: './assets/models/',
  full360: isFull360,
  onProgress: ({ isPrimary, primaryRatio, readyCount, totalCount }) => {
    if (isPrimary && !hasEntered) {
      const pct = Math.max(6, Math.round(primaryRatio * 100));
      splashProgressFill.style.width = `${pct}%`;
      splashStatus.textContent =
        pct < 100 ? `初景渲染中… ${pct}%` : '初景已成，請入畫中';
    }
    if (readyCount < totalCount) {
      bgLoaderText.textContent = `遠景補筆中 ${readyCount}/${totalCount}`;
    }
  },
  onInitialReady: ({ total }) => {
    splashProgressFill.style.width = '100%';
    splashStatus.textContent = total > 1 ? '初景已成・其餘三景將於背景續載' : '畫卷已成，請入畫中';
    enterBtn.disabled = false;
    // 預先繪製第一幀，讓宣紙遮罩背後透出淡淡山水輪廓
    engine.render(yaw, pitch, push);
  },
  onAllReady: () => {
    bgLoaderText.textContent = '四景合璧完成';
    setTimeout(() => bgLoaderBadge.classList.add('done'), 900);
  },
  onError: (err) => {
    splashStatus.textContent = `模型載入異常：${err.message}`;
  },
});

engine
  .init(INITIAL_YAW)
  .then((data) => {
    sceneData = data;
    limitCamera();
  })
  .catch((err) => {
    console.error(err);
    splashStatus.textContent = '無法讀取場景檔，請透過本機伺服器開啟網頁';
  });

// ========================
// 入畫按鈕與音訊解鎖
// ========================
async function enterPainting() {
  if (hasEntered || enterBtn.disabled) return;
  hasEntered = true;
  splash.classList.add('entered');
  hud.classList.add('visible');

  // 使用者點擊後啟動配樂（符合手機與瀏覽器政策）
  await audio.startBgm();
  updateMuteUi(audio.isMuted);

  // 入畫片刻啟動柔和漫遊（軟體渲染環境下則由使用者手動探索以維持最高流暢度）
  setTimeout(() => {
    if (!hintDismissed && !engine.isSoftwareWebGL) setAutoRoam(true, true);
  }, 1600);
}

enterBtn.addEventListener('click', enterPainting);

// ========================
// 滑鼠與手機多指觸控（環繞、推近、撥霧、點水成漪）
// ========================
const pointers = new Map();
let pinchGap = 0;
let tapCandidate = null;
let lastHoverX = null;
let lastHoverY = null;

gestureLayer.addEventListener('pointerdown', (e) => {
  if (!hasEntered) return;
  gestureLayer.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  pinchGap = 0;

  if (pointers.size === 1) {
    gestureLayer.classList.add('dragging');
    tapCandidate = {
      id: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startTime: performance.now(),
      moved: false,
    };
  } else {
    tapCandidate = null;
  }

  // 收起已展開的四時浮窗
  seasonPopover.classList.remove('open');
  btnSeason.setAttribute('aria-expanded', 'false');
});

gestureLayer.addEventListener('pointermove', (e) => {
  if (!hasEntered) return;

  // 滑鼠游移（未按下）時也能輕輕撥散水墨雲霧
  if (!pointers.has(e.pointerId)) {
    if (e.pointerType === 'mouse' && lastHoverX !== null) {
      atmosphere.addPointerSweep(e.clientX, e.clientY, (e.clientX - lastHoverX) * 0.7, (e.clientY - lastHoverY) * 0.7);
    }
    lastHoverX = e.clientX;
    lastHoverY = e.clientY;
    return;
  }

  const prev = pointers.get(e.pointerId);
  const dx = e.clientX - prev.x;
  const dy = e.clientY - prev.y;
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

  atmosphere.addPointerSweep(e.clientX, e.clientY, dx * 1.15, dy * 1.15);

  if (tapCandidate && tapCandidate.id === e.pointerId) {
    if (Math.hypot(e.clientX - tapCandidate.startX, e.clientY - tapCandidate.startY) > 9) {
      tapCandidate.moved = true;
    }
  }

  if (pointers.size === 1) {
    const yawSensitivity = window.innerWidth < 720 ? 72 : 60;
    const pitchSensitivity = 8;
    if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) {
      if (autoRoam && tapCandidate?.moved) setAutoRoam(false, true);
      dismissHint();
    }
    goalYaw -= (dx * yawSensitivity) / Math.max(320, window.innerWidth);
    goalPitch -= (dy * pitchSensitivity) / Math.max(320, window.innerHeight);
    limitCamera();
  } else if (pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    const dist = Math.hypot(a.x - b.x, a.y - b.y);
    if (pinchGap > 0) {
      goalPush += (dist - pinchGap) / 1150;
      limitCamera();
    }
    pinchGap = dist;
    dismissHint();
  }
});

function handlePointerEnd(e) {
  if (tapCandidate && tapCandidate.id === e.pointerId) {
    const elapsed = performance.now() - tapCandidate.startTime;
    if (!tapCandidate.moved && elapsed < 380) {
      atmosphere.handleTap(e.clientX, e.clientY);
      dismissHint();
    }
    tapCandidate = null;
  }
  pointers.delete(e.pointerId);
  pinchGap = 0;
  if (pointers.size === 0) {
    gestureLayer.classList.remove('dragging');
  }
}

gestureLayer.addEventListener('pointerup', handlePointerEnd);
gestureLayer.addEventListener('pointercancel', handlePointerEnd);

// 防止滑鼠滾輪造成頁面捲動，改為平滑推近
gestureLayer.addEventListener(
  'wheel',
  (e) => {
    if (!hasEntered) return;
    e.preventDefault();
    goalPush -= e.deltaY * 0.00028;
    limitCamera();
    dismissHint();
  },
  { passive: false }
);

// 防止 Safari 雙指縮放手勢破壞畫面
['gesturestart', 'gesturechange', 'gestureend'].forEach((evt) => {
  window.addEventListener(evt, (e) => e.preventDefault(), { passive: false });
});

// ========================
// 電腦鍵盤操作（方向鍵環繞／仰俯、空白鍵漫遊、M 靜音、1–4 四時、K 鯤鵬、H 隱欄）
// ========================
const keys = new Set();

window.addEventListener('keydown', (e) => {
  if (!hasEntered) {
    if ((e.key === 'Enter' || e.key === ' ') && !enterBtn.disabled) {
      e.preventDefault();
      enterPainting();
    }
    return;
  }

  if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', ' '].includes(e.key)) {
    e.preventDefault();
  }

  if (e.repeat) {
    keys.add(e.key);
    return;
  }

  keys.add(e.key);
  const lower = e.key.toLowerCase();

  if (e.key === ' ') {
    setAutoRoam(!autoRoam);
  } else if (lower === 'm') {
    const muted = audio.toggleMute();
    updateMuteUi(muted);
    showToast(muted ? '配樂已靜音' : '配樂已恢復');
  } else if (lower === 'k') {
    const res = atmosphere.summonKunPeng();
    showToast(res === 'transform' ? '北冥有魚，化而為鵬' : '遠岫飛鴻・乘風而起');
  } else if (lower === 'h') {
    toggleHudVisibility();
  } else if (lower === 'i') {
    debugBar.classList.toggle('open');
  } else if (e.key === '1') {
    applySeason('misty');
  } else if (e.key === '2') {
    applySeason('spring');
  } else if (e.key === '3') {
    applySeason('autumn');
  } else if (e.key === '4') {
    applySeason('winter');
  }
});

window.addEventListener('keyup', (e) => keys.delete(e.key));
window.addEventListener('blur', () => keys.clear());

// ========================
// HUD 按鈕與水墨方位卷軸事件
// ========================
btnMute.addEventListener('click', () => {
  const muted = audio.toggleMute();
  updateMuteUi(muted);
  showToast(muted ? '配樂已靜音' : '配樂已恢復');
});

function toggleHudVisibility() {
  hudHidden = !hudHidden;
  document.body.classList.toggle('hud-hidden', hudHidden);
  hudToggleLabel.textContent = hudHidden ? '顯欄' : '隱欄';
  seasonPopover.classList.remove('open');
}

btnHudToggle.addEventListener('click', toggleHudVisibility);

btnRoam.addEventListener('click', () => setAutoRoam(!autoRoam));

btnSeason.addEventListener('click', (e) => {
  e.stopPropagation();
  const isOpen = seasonPopover.classList.toggle('open');
  btnSeason.setAttribute('aria-expanded', String(isOpen));
});

seasonOpts.forEach((btn) => {
  btn.addEventListener('click', () => applySeason(btn.dataset.season));
});

btnKunpeng.addEventListener('click', () => {
  const res = atmosphere.summonKunPeng();
  showToast(res === 'transform' ? '北冥有魚，化而為鵬' : '遠岫飛鴻・乘風而起');
});

btnMic.addEventListener('click', async () => {
  const result = await audio.toggleMic();
  btnMic.classList.toggle('mic-live', result.active);
  if (result.error) {
    showToast(result.error, 4000);
  } else if (result.active) {
    showToast('聆風已啟・輕吹或低吟可撥雲起漪、喚鯤化鵬', 3600);
  } else {
    showToast('已關閉麥克風聆風');
  }
});

btnReset.addEventListener('click', () => {
  setAutoRoam(false, true);
  const delta = shortestAngleDelta(goalYaw, INITIAL_YAW);
  goalYaw += delta;
  goalPitch = 0;
  goalPush = 0;
  limitCamera();
  showToast('回歸煙波初景');
});

// 方位卷軸四景快速滑行
landmarkBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    const targetYaw = Number(btn.dataset.yaw);
    setAutoRoam(false, true);
    const delta = shortestAngleDelta(goalYaw, targetYaw);
    goalYaw += delta;
    limitCamera();
    showToast(`移步換景・${btn.textContent}`);
  });
});

// 視窗尺寸與螢幕旋轉自適應
window.addEventListener('resize', () => {
  engine.resize();
  atmosphere.resize();
});

// ========================
// 主渲染迴圈
// ========================
let lastTime = performance.now();
let fpsFrames = 0;
let fpsSince = lastTime;
let currentFps = 0;

function tick(now) {
  const dt = Math.min((now - lastTime) / 1000, 0.1);
  lastTime = now;

  // 1. 鍵盤連續微調
  if (hasEntered) {
    const yawDir =
      (keys.has('ArrowRight') || keys.has('d') || keys.has('D') ? 1 : 0) -
      (keys.has('ArrowLeft') || keys.has('a') || keys.has('A') ? 1 : 0);
    const pitchDir =
      (keys.has('ArrowDown') || keys.has('s') || keys.has('S') ? 1 : 0) -
      (keys.has('ArrowUp') || keys.has('w') || keys.has('W') ? 1 : 0);
    const pushDir =
      (keys.has('=') || keys.has('+') || keys.has(']') ? 1 : 0) -
      (keys.has('-') || keys.has('_') || keys.has('[') ? 1 : 0);

    if (yawDir !== 0) {
      if (autoRoam) setAutoRoam(false, true);
      goalYaw += yawDir * 24 * dt;
      dismissHint();
    }
    if (pitchDir !== 0) goalPitch += pitchDir * 3.2 * dt;
    if (pushDir !== 0) goalPush += pushDir * 0.16 * dt;

    // 2. 自動緩慢漫遊（約每分鐘轉半圈，如泛舟畫中）
    if (autoRoam && pointers.size === 0) {
      goalYaw += 5.4 * dt;
    }

    limitCamera();
  }

  // 3. 音訊交叉淡接與麥克風收音分析
  const audioState = audio.update(dt, now);
  if (audioState.micActive) {
    const scale = 0.7 + audioState.intensity * 1.4;
    micMeter.style.transform = `scale(${scale.toFixed(2)})`;
    if (audioState.summonTriggered) {
      atmosphere.summonKunPeng();
      showToast('聲動雲海・鯤化為鵬');
    }
  }

  // 4. 平滑鏡頭阻尼與極細微麥克風呼吸偏移（嚴格受限於安全範圍內）
  const ease = 1 - Math.exp(-dt * 6.5);
  yaw += (goalYaw - yaw) * ease;
  pitch += (goalPitch - pitch) * ease;
  push += (goalPush - push) * ease;

  const micPitchBreath = audioState.micActive
    ? Math.sin(now * 0.004) * audioState.intensity * 0.35
    : 0;
  const micPushBreath = audioState.micActive ? audioState.intensity * 0.025 : 0;

  const renderPitch = clamp(pitch + micPitchBreath, -PITCH_LIMIT, PITCH_LIMIT);
  const renderPush = clamp(push + micPushBreath, 0, PUSH_MAX);

  // 5. 繪製雙層 3D 高斯潑濺
  const picked = engine.render(yaw, renderPitch, renderPush);

  // 6. 繪製水墨雲霧、水面漣漪、四時粒子與鯤鵬（入畫後全速運轉）
  if (hasEntered) {
    atmosphere.updateAndDraw({
      dt,
      yaw: picked.yaw,
      seamMist: picked.mist,
      pendingSegment: picked.pendingSegment,
      micIntensity: audioState.intensity,
      micPeak: audioState.peak,
    });
  }

  // 7. 更新 360° 方位卷軸指示點與目前地標高亮
  if (sceneData && isFull360) {
    const compassDeg = normalizeCompassAngle(picked.yaw, sceneData);
    compassBead.style.left = `${(compassDeg / 360) * 100}%`;

    let nearestBtn = landmarkBtns[0];
    let nearestDist = Infinity;
    for (const btn of landmarkBtns) {
      const d = Math.abs(shortestAngleDelta(picked.yaw, Number(btn.dataset.yaw)));
      if (d < nearestDist) {
        nearestDist = d;
        nearestBtn = btn;
      }
    }
    landmarkBtns.forEach((btn) => btn.classList.toggle('active', btn === nearestBtn));
  }

  // 8. 選用除錯統計
  fpsFrames++;
  if (now - fpsSince > 500) {
    currentFps = Math.round((fpsFrames * 1000) / (now - fpsSince));
    fpsFrames = 0;
    fpsSince = now;
    const info = engine.getActiveSegmentInfo();
    window.inkStats = { fps: currentFps, ...info, bgmTime: audioState.bgmTime };
    if (debugBar.classList.contains('open')) {
      debugBar.textContent = `yaw ${info.yaw.toFixed(1)}° | seg ${info.segmentIndex + 1}/${info.totalCount} (${info.readyCount} ready) | mist ${(info.mist * 100).toFixed(0)}% | ${currentFps} fps | bgm ${audioState.bgmTime.toFixed(1)}s`;
    }
  }

  requestAnimationFrame(tick);
}

// 供測試或快速跳轉景致使用
window.jumpTo = (targetYaw, targetPitch = 0, targetPush = 0) => {
  setAutoRoam(false, true);
  yaw = goalYaw = targetYaw;
  pitch = goalPitch = targetPitch;
  push = goalPush = targetPush;
  limitCamera();
};

requestAnimationFrame(tick);
