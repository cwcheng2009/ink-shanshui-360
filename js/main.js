// 煙雨水鄉 360° 網頁水墨遊歷主控器（支援「畫卷模式」安全深廣推拉 ＋「自由入景」深度步入山水）
import { SplatEngine } from './splatEngine.js?v=20261230b';
import { AudioEngine } from './audioEngine.js?v=20261230b';
import { InkAtmosphere, SEASONS } from './inkAtmosphere.js?v=20261230b';
import { InkFluidShader } from './inkFluidShader.js?v=20261230b';
import { KunPeng3D } from './kunPeng3D.js?v=20261230b';
import { clamp, normalizeCompassAngle, shortestAngleDelta } from './camera.js?v=20261230b';

const params = new URLSearchParams(location.search);
const isFull360 = params.get('scene') !== 'single';
const INITIAL_YAW = Number(params.get('yaw') ?? (isFull360 ? -250 : 0));

// 兩種鏡頭遊歷範圍設定
const MODE_LIMITS = {
  scroll: {
    pitch: 4.0,
    pushMin: -0.14, // 可適度後退遠眺全景
    pushMax: 0.38,  // 安全走近，兼顧畫面完整不破圖
    strafe: 0,
    elevateMin: 0,
    elevateMax: 0,
  },
  freewalk: {
    pitch: 12.0,       // 搭配升視角自動微俯 (-4.1°)，總俯角達 16° 且維持屋頂瓦面完整清晰
    pushMin: -0.36,    // 適度退遠全景俯看水鄉而不露遠景拉絲
    pushMax: 0.64,     // 保留清晰對焦安全距（配合 1.27x 光學拉近與 GPU 近距點雲收斂，杜絕貼牆穿模糊成一團）
    strafe: 0.42,      // 左右橫移漫步
    elevateMin: -0.14,
    elevateMax: 0.17,  // 校準於 3D 高斯點雲最佳重建高度內，杜絕屋頂破洞與炸刺
  },
};

// DOM 元素
const stageWrap = document.getElementById('stage-wrap');
const boatStage = document.getElementById('boat-stage');
const paperGrainEl = document.getElementById('paper-grain');
const fluidCanvas = document.getElementById('fluid-canvas');
const atmosphereCanvas = document.getElementById('atmosphere');
const kunpengCanvas = document.getElementById('kunpeng-canvas');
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
const btnFreewalk = document.getElementById('btn-freewalk');
const btnSeason = document.getElementById('btn-season');
const seasonBtnLabel = document.getElementById('season-btn-label');
const brandSeason = document.getElementById('brand-season');
const seasonPopover = document.getElementById('season-popover');
const seasonOpts = [...document.querySelectorAll('.season-opt')];
const btnKunpeng = document.getElementById('btn-kunpeng');
const btnReturnShore = document.getElementById('btn-return-shore');
const btnParticles = document.getElementById('btn-particles');
const btnMic = document.getElementById('btn-mic');
const micMeter = document.getElementById('mic-meter');
const btnReset = document.getElementById('btn-reset');
const btnStepIn = document.getElementById('btn-step-in');
const btnStepOut = document.getElementById('btn-step-out');
const btnElevUp = document.getElementById('btn-elev-up');
const btnElevDown = document.getElementById('btn-elev-down');
const depthBead = document.getElementById('depth-bead');
const calligraphyStage = document.getElementById('calligraphy-stage');
const calligraphyCols = document.getElementById('calligraphy-cols');
const toastEl = document.getElementById('toast');
const debugBar = document.getElementById('debug-bar');

// 莊子《逍遙遊》原文書法題跋：依 360° 四景與鯤鵬飛出大海動態揮毫
const ZHUANGZI_LANDMARK_VERSES = {
  '-250': ['北冥有魚，其名為鯤', '鯤之大，不知其幾千里也'],
  '-117': ['水之積也不厚', '則其負大舟也無力'],
  '-25': ['野馬也，塵埃也', '生物之以息相吹也'],
  '32': ['天之蒼蒼，其正色邪', '其遠而無所至極邪'],
};

const ZHUANGZI_MYTH_VERSES = {
  breach: ['北冥有魚，其名為鯤', '化而為鳥，其名為鵬'],
  morph: ['怒而飛', '其翼若垂天之雲'],
  soar_out: ['水擊三千里', '摶扶搖而上者九萬里'],
  sea_voyage: ['海運則將徙於南冥', '南冥者，天池也'],
  return_shore: ['去以六月息者也', '復返煙雨水鄉'],
};

let activeCalligraphyKey = '';
let calligraphySwapTimer = null;

function setCalligraphyVerse(key, lines, heroMode = false) {
  if (key === activeCalligraphyKey) return;
  activeCalligraphyKey = key;
  clearTimeout(calligraphySwapTimer);
  calligraphyStage.classList.add('fading');

  calligraphySwapTimer = setTimeout(() => {
    calligraphyCols.innerHTML = '';
    calligraphyStage.classList.toggle('hero-mode', heroMode);

    let charIndex = 0;
    const stepMs = heroMode ? 78 : 64;
    for (const line of lines) {
      const col = document.createElement('div');
      col.className = 'calligraphy-col';
      for (const ch of [...line]) {
        const span = document.createElement('span');
        span.className = 'ink-char';
        span.textContent = ch;
        span.style.animationDelay = `${charIndex * stepMs}ms`;
        col.appendChild(span);
        charIndex++;
      }
      calligraphyCols.appendChild(col);
    }

    calligraphyStage.classList.remove('fading');
  }, 240);
}

if (params.get('debug') === '1') {
  debugBar.classList.add('open');
}

// 核心子系統
const audio = new AudioEngine('./assets/audio/bgm.m4a');
const fluid = new InkFluidShader(fluidCanvas);
const atmosphere = new InkAtmosphere(atmosphereCanvas);
const kunpeng3D = new KunPeng3D(kunpengCanvas);

let currentSeasonId = 'misty';
let hasEntered = false;
let autoRoam = false;
let freeWalk = false;
let particleFloat = false;
let hintDismissed = false;
let hudHidden = false;
let toastTimer = null;

// 鏡頭狀態（平滑阻尼插值）
let yaw = INITIAL_YAW;
let pitch = 0;
let push = 0;
let strafe = 0;
let elevate = 0;

let goalYaw = INITIAL_YAW;
let goalPitch = 0;
let goalPush = 0;
let goalStrafe = 0;
let goalElevate = 0;
let sceneData = null;

// 右側進退／升降長按狀態
const holdActions = { stepIn: false, stepOut: false, elevUp: false, elevDown: false };

function getLimits() {
  return freeWalk ? MODE_LIMITS.freewalk : MODE_LIMITS.scroll;
}

function limitCamera() {
  const lim = getLimits();
  if (!isFull360 && sceneData) {
    goalYaw = clamp(goalYaw, sceneData.yaw_min + 3, sceneData.yaw_max - 3);
  }
  goalPitch = clamp(goalPitch, -lim.pitch, lim.pitch);
  goalPush = clamp(goalPush, lim.pushMin, lim.pushMax);
  goalStrafe = clamp(goalStrafe, -lim.strafe, lim.strafe);
  goalElevate = clamp(goalElevate, lim.elevateMin, lim.elevateMax);
}

function showToast(msg, durationMs = 3000) {
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  document.body.classList.add('toast-open');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastEl.classList.remove('show');
    document.body.classList.remove('toast-open');
  }, durationMs);
}

function setSeasonPopoverOpen(open) {
  const isOpen = Boolean(open);
  seasonPopover.classList.toggle('open', isOpen);
  document.body.classList.toggle('season-open', isOpen);
  btnSeason.setAttribute('aria-expanded', String(isOpen));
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

function setFreeWalk(enabled, silent = false) {
  freeWalk = Boolean(enabled);
  document.body.classList.toggle('freewalk-mode', freeWalk);
  btnFreewalk.classList.toggle('freewalk-on', freeWalk);
  btnFreewalk.setAttribute('aria-pressed', String(freeWalk));

  if (freeWalk) {
    if (autoRoam) setAutoRoam(false, true);
    if (!silent) {
      showToast('自由入景已啟・滾輪／W·S／右側「進退升降」可深入山水（近處邊緣可能見重建空隙）', 4200);
    }
  } else {
    // 切回畫卷模式時絲滑收斂回完整無破圖範圍
    goalStrafe = 0;
    goalElevate = 0;
    limitCamera();
    if (!silent) {
      showToast('已切回畫卷模式・維持完整山水構圖');
    }
  }
}

async function setParticleFloatMode(enabled, silent = false) {
  particleFloat = Boolean(enabled);
  btnParticles.classList.toggle('active', particleFloat);
  btnParticles.setAttribute('aria-pressed', String(particleFloat));

  if (particleFloat) {
    let micReady = audio.micActive;
    if (!micReady && !silent) {
      // 先完成麥克風裝置初始化，再掛載 GPU 顆粒著色器，避免硬體開麥與著色器編譯同幀撞擊造成爆音
      const res = await audio.enableMic();
      micReady = Boolean(res.active);
      btnMic.classList.toggle('mic-live', micReady);
    }
    if (!particleFloat) return;
    engine.setParticleFloat(true);
    atmosphere.setSoundMotesEnabled(true);
    if (!silent) {
      showToast(
        micReady
          ? '山水聲擾已啟・對麥克風發聲或吹氣，整幅山水即化粒擾動（背景音樂不影響）'
          : '山水聲擾已啟・請允許麥克風權限（或點「聆風」）以聲音擾動整幅山水',
        4200
      );
    }
  } else {
    engine.setParticleFloat(false);
    atmosphere.setSoundMotesEnabled(false);
    if (!silent) {
      showToast('已關閉山水聲擾・山巒建築回復靜謐清晰');
    }
  }
}

let currentSharpenTier = 0; // 0 = 原生無濾鏡, 1 = 柔微銳化, 2 = 深近距水墨提銳
let lastPaperGrainOpacity = '';

function applyStageFilter() {
  const cfg = SEASONS[currentSeasonId];
  const base = cfg && cfg.cssFilter && cfg.cssFilter !== 'none' ? cfg.cssFilter : '';
  const allowSvgSharpen = typeof engine !== 'undefined' && engine && !engine.isSoftwareWebGL;
  const extra =
    currentSharpenTier === 2
      ? allowSvgSharpen
        ? 'url(#ink-sharpen-crisp) contrast(1.05)'
        : 'contrast(1.06)'
      : currentSharpenTier === 1
      ? allowSvgSharpen
        ? 'url(#ink-sharpen-soft) contrast(1.03)'
        : 'contrast(1.03)'
      : '';
  const combined = [base, extra].filter(Boolean).join(' ') || 'none';
  if (stageWrap.style.filter !== combined) {
    stageWrap.style.filter = combined;
  }
  const seasonOnly = base || 'none';
  if (boatStage && boatStage.style.filter !== seasonOnly) {
    boatStage.style.filter = seasonOnly;
  }
  if (fluidCanvas && fluidCanvas.style.filter !== seasonOnly) {
    fluidCanvas.style.filter = seasonOnly;
  }
}

function applySeason(seasonId, silent = false) {
  const cfg = SEASONS[seasonId];
  if (!cfg) return;
  currentSeasonId = seasonId;
  atmosphere.setSeason(seasonId);
  applyStageFilter();
  seasonBtnLabel.textContent = cfg.name;
  brandSeason.textContent = cfg.name;
  seasonOpts.forEach((btn) => btn.classList.toggle('active', btn.dataset.season === seasonId));
  setSeasonPopoverOpen(false);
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
  boatContainer: boatStage,
  modelsBase: './assets/models/',
  full360: isFull360,
  onProgress: ({ isPrimary, primaryRatio, readyCount, totalCount }) => {
    if (isPrimary && !hasEntered) {
      const pct = Math.max(6, Math.round(primaryRatio * 100));
      splashProgressFill.style.width = `${pct}%`;
      splashStatus.textContent = pct < 100 ? `初景渲染中… ${pct}%` : '初景已成，請入畫中';
    }
    if (readyCount < totalCount) {
      bgLoaderText.textContent = `遠景補筆中 ${readyCount}/${totalCount}`;
    }
  },
  onInitialReady: ({ total }) => {
    splashProgressFill.style.width = '100%';
    splashStatus.textContent =
      total > 1 ? '初景已成・其餘三景將於背景續載' : '畫卷已成，請入畫中';
    enterBtn.disabled = false;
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

  await audio.startBgm();
  updateMuteUi(audio.isMuted);

  setTimeout(() => {
    if (!hintDismissed && !engine.isSoftwareWebGL) setAutoRoam(true, true);
  }, 1600);
}

enterBtn.addEventListener('click', enterPainting);

// ========================
// 滑鼠與手機多指觸控（環繞、進退、撥霧、點水成漪）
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

  setSeasonPopoverOpen(false);
});

gestureLayer.addEventListener('pointermove', (e) => {
  if (!hasEntered) return;

  if (!pointers.has(e.pointerId)) {
    if (e.pointerType === 'mouse' && lastHoverX !== null) {
      const vx = (e.clientX - lastHoverX) * 0.7;
      const vy = (e.clientY - lastHoverY) * 0.7;
      atmosphere.addPointerSweep(e.clientX, e.clientY, vx, vy);
      fluid.addPointerSweep(e.clientX, e.clientY, vx, vy);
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
  fluid.addPointerSweep(e.clientX, e.clientY, dx * 1.15, dy * 1.15);

  if (tapCandidate && tapCandidate.id === e.pointerId) {
    if (Math.hypot(e.clientX - tapCandidate.startX, e.clientY - tapCandidate.startY) > 9) {
      tapCandidate.moved = true;
    }
  }

  if (pointers.size === 1) {
    const yawSensitivity = window.innerWidth < 720 ? 74 : 62;
    const pitchSensitivity = freeWalk ? 36 : 11;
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
      const pinchDivisor = freeWalk ? 320 : 480;
      goalPush += (dist - pinchGap) / pinchDivisor;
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
      if (e.clientY > window.innerHeight * 0.45) {
        if (atmosphere.isInOceanRealm()) {
          kunpeng3D.addOceanRippleAtScreen(e.clientX, e.clientY, 1.35);
          atmosphere.summonKunPeng(e.clientX / Math.max(1, window.innerWidth));
        } else {
          fluid.addLiquidRipple(e.clientX, e.clientY, 1.25);
          engine.guideBoatAtScreen(e.clientX, e.clientY);
        }
      }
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

// 滾輪平滑走進／走遠（大幅提高手感靈敏度）
gestureLayer.addEventListener(
  'wheel',
  (e) => {
    if (!hasEntered) return;
    e.preventDefault();
    const wheelRate = freeWalk ? 0.00125 : 0.00072;
    goalPush -= e.deltaY * wheelRate;
    limitCamera();
    dismissHint();
  },
  { passive: false }
);

['gesturestart', 'gesturechange', 'gestureend'].forEach((evt) => {
  window.addEventListener(evt, (e) => e.preventDefault(), { passive: false });
});

// 右側「進／退／升／降」長按與單點綁定
function bindHoldButton(el, keyName, tapStepFn) {
  let heldMs = 0;
  let downAt = 0;

  const stop = () => {
    if (!holdActions[keyName]) return;
    holdActions[keyName] = false;
    el.classList.remove('holding');
    heldMs = performance.now() - downAt;
    if (heldMs < 190 && tapStepFn) tapStepFn();
  };

  el.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    el.setPointerCapture(e.pointerId);
    downAt = performance.now();
    holdActions[keyName] = true;
    el.classList.add('holding');
    dismissHint();
  });
  el.addEventListener('pointerup', stop);
  el.addEventListener('pointercancel', stop);
  el.addEventListener('lostpointercapture', stop);
  // 支援鍵盤 Enter / Space 操作
  el.addEventListener('click', (e) => {
    if (e.detail === 0 && tapStepFn) tapStepFn();
  });
}

bindHoldButton(btnStepIn, 'stepIn', () => {
  goalPush += freeWalk ? 0.16 : 0.09;
  limitCamera();
});
bindHoldButton(btnStepOut, 'stepOut', () => {
  goalPush -= freeWalk ? 0.16 : 0.09;
  limitCamera();
});
bindHoldButton(btnElevUp, 'elevUp', () => {
  goalElevate += 0.06;
  limitCamera();
});
bindHoldButton(btnElevDown, 'elevDown', () => {
  goalElevate -= 0.06;
  limitCamera();
});

// ========================
// 電腦鍵盤操作
// - W / S 或 ↑ / ↓：向前走進／向後走遠
// - ← / →：水平環繞；A / D：畫卷模式環繞，自由入景模式左右橫移
// - Q / E：畫卷模式微調仰俯，自由入景模式升降高度
// - F：切換自由入景；Space：漫遊；M：靜音；1–4：四時；K：鯤鵬；H：隱欄；I：除錯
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
  } else if (lower === 'f') {
    setFreeWalk(!freeWalk);
  } else if (lower === 'm') {
    const muted = audio.toggleMute();
    updateMuteUi(muted);
    showToast(muted ? '配樂已靜音' : '配樂已恢復');
  } else if (lower === 'k') {
    const res = atmosphere.summonKunPeng();
    showToast(
      res === 'transform'
        ? '北冥有魚，化而為鵬・飛出山水直入滄海'
        : res === 'swoop'
          ? '水擊三千里・大鵬掠海而起'
          : '遠岫飛鴻・乘風而起',
      3800
    );
  } else if (lower === 'p') {
    setParticleFloatMode(!particleFloat);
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
window.addEventListener('blur', () => {
  keys.clear();
  Object.keys(holdActions).forEach((k) => (holdActions[k] = false));
});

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
  setSeasonPopoverOpen(false);
}

btnHudToggle.addEventListener('click', toggleHudVisibility);
btnRoam.addEventListener('click', () => setAutoRoam(!autoRoam));
btnFreewalk.addEventListener('click', () => setFreeWalk(!freeWalk));

btnSeason.addEventListener('click', (e) => {
  e.stopPropagation();
  setSeasonPopoverOpen(!seasonPopover.classList.contains('open'));
});

seasonOpts.forEach((btn) => {
  btn.addEventListener('click', () => applySeason(btn.dataset.season));
});

btnKunpeng.addEventListener('click', () => {
  const res = atmosphere.summonKunPeng();
  showToast(
    res === 'transform'
      ? '北冥有魚，化而為鵬・飛出山水直入滄海'
      : res === 'swoop'
        ? '水擊三千里・大鵬掠海而起'
        : '遠岫飛鴻・乘風而起',
    3800
  );
});

btnReturnShore.addEventListener('click', () => {
  if (atmosphere.returnFromOcean()) {
    showToast('大鵬盤空歸返・散粒化鯤重入煙波', 3600);
  }
});

btnParticles.addEventListener('click', () => {
  setParticleFloatMode(!particleFloat);
});

btnMic.addEventListener('click', async () => {
  const result = await audio.toggleMic();
  btnMic.classList.toggle('mic-live', result.active);
  if (result.error) {
    showToast(result.error, 4000);
  } else if (result.active) {
    showToast(
      particleFloat
        ? '聆風與全幅聲擾已啟・聲音將化為山風捲動煙霧、水波與整幅山水粒子'
        : '聆風已啟・發聲或吹氣將如山風捲動煙霧、水波並吹散遠山邊緣墨粒（背景音樂不影響）',
      4200
    );
  } else {
    showToast('已關閉麥克風聆風・煙霧、水波與遠山回歸平靜');
  }
});

btnReset.addEventListener('click', () => {
  setAutoRoam(false, true);
  if (freeWalk) setFreeWalk(false, true);
  if (atmosphere.isInOceanRealm()) atmosphere.returnFromOcean();
  const delta = shortestAngleDelta(goalYaw, INITIAL_YAW);
  goalYaw += delta;
  goalPitch = 0;
  goalPush = 0;
  goalStrafe = 0;
  goalElevate = 0;
  limitCamera();
  showToast('回歸煙波初景');
});

landmarkBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    const targetYaw = Number(btn.dataset.yaw);
    setAutoRoam(false, true);
    const delta = shortestAngleDelta(goalYaw, targetYaw);
    goalYaw += delta;
    // 切換遠處大景時將橫移溫柔歸中，避免跨段偏移過大
    goalStrafe = 0;
    limitCamera();
    showToast(`移步換景・${btn.textContent}`);
  });
});

function handleViewportResize() {
  engine.resize();
  fluid.resize();
  atmosphere.resize();
  kunpeng3D.resize();
}

window.addEventListener('resize', handleViewportResize);
window.addEventListener('orientationchange', () => setTimeout(handleViewportResize, 120));
if (window.visualViewport) {
  window.visualViewport.addEventListener('resize', handleViewportResize);
}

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

  if (hasEntered) {
    const boost = keys.has('Shift') ? 1.75 : 1.0;

    // 1. 前後走進／走遠（W·S、↑·↓、+·-、右側進退鈕）
    const walkDir =
      (keys.has('w') || keys.has('W') || keys.has('ArrowUp') || keys.has('=') || keys.has('+') || holdActions.stepIn ? 1 : 0) -
      (keys.has('s') || keys.has('S') || keys.has('ArrowDown') || keys.has('-') || keys.has('_') || holdActions.stepOut ? 1 : 0);

    if (walkDir !== 0) {
      const speed = (freeWalk ? 0.58 : 0.34) * boost;
      goalPush += walkDir * speed * dt;
      dismissHint();
    }

    // 2. 水平環繞或自由橫移
    const arrowTurn = (keys.has('ArrowRight') ? 1 : 0) - (keys.has('ArrowLeft') ? 1 : 0);
    const adDir =
      (keys.has('d') || keys.has('D') ? 1 : 0) - (keys.has('a') || keys.has('A') ? 1 : 0);

    if (freeWalk) {
      if (arrowTurn !== 0) {
        goalYaw += arrowTurn * 26 * boost * dt;
        dismissHint();
      }
      if (adDir !== 0) {
        goalStrafe += adDir * 0.42 * boost * dt;
        dismissHint();
      }
    } else {
      const yawDir = clamp(arrowTurn + adDir, -1, 1);
      if (yawDir !== 0) {
        if (autoRoam) setAutoRoam(false, true);
        goalYaw += yawDir * 24 * boost * dt;
        dismissHint();
      }
    }

    // 3. 升降或微調仰俯（Q / E 與右側升降鈕）
    const qeDir =
      (keys.has('e') || keys.has('E') || holdActions.elevUp ? 1 : 0) -
      (keys.has('q') || keys.has('Q') || holdActions.elevDown ? 1 : 0);
    if (qeDir !== 0) {
      if (freeWalk) {
        goalElevate += qeDir * 0.34 * boost * dt;
      } else {
        goalPitch += qeDir * 3.5 * dt;
      }
      dismissHint();
    }

    // 4. 自動緩慢漫遊
    if (autoRoam && pointers.size === 0) {
      goalYaw += 5.4 * dt;
    }

    limitCamera();
  }

  // 5. 音訊交叉淡接與麥克風收音分析
  const audioState = audio.update(dt, now);
  if (audioState.micActive) {
    const scale = 0.7 + audioState.intensity * 1.4;
    micMeter.style.transform = `scale(${scale.toFixed(2)})`;
    if (audioState.summonTriggered) {
      atmosphere.summonKunPeng();
      showToast('聲動雲海・鯤化為鵬');
    }
  }

  // 6. 平滑鏡頭阻尼
  const ease = 1 - Math.exp(-dt * 6.5);
  yaw += (goalYaw - yaw) * ease;
  pitch += (goalPitch - pitch) * ease;
  push += (goalPush - push) * ease;
  strafe += (goalStrafe - strafe) * ease;
  elevate += (goalElevate - elevate) * ease;

  const lim = getLimits();
  const micPitchBreath = audioState.micActive
    ? Math.sin(now * 0.004) * audioState.intensity * 0.35
    : 0;
  const micPushBreath = audioState.micActive ? audioState.intensity * 0.025 : 0;

  const oceanP = atmosphere.getOceanProgress();
  const renderPitch = clamp(pitch + micPitchBreath, -lim.pitch, lim.pitch);
  const renderPush = clamp(push + micPushBreath, lim.pushMin, lim.pushMax);

  // 大鵬出海後直接流暢轉場進入「真 3D 重構山海世界」（不再將原山水縮成霧罩圓框，畫面清朗自然）
  if (oceanP > 0.004) {
    const villageOpacity = clamp(1 - (oceanP - 0.12) / 0.68, 0, 1);
    stageWrap.style.opacity = villageOpacity.toFixed(3);
    if (boatStage) boatStage.style.opacity = villageOpacity.toFixed(3);
    if (stageWrap.style.transform) stageWrap.style.transform = '';
  } else {
    if (stageWrap.style.opacity) stageWrap.style.opacity = '';
    if (boatStage && boatStage.style.opacity) boatStage.style.opacity = '';
  }

  btnReturnShore.classList.toggle('visible', oceanP > 0.35);
  btnKunpeng.classList.toggle('active', atmosphere.isInOceanRealm());

  // 畫卷與自由入景皆以「真實 3D 推進＋漸進光學拉近 (最高 1.27x)」兼顧深景特寫與屋瓦清晰度，杜絕貼臉糊化
  const zoomMul = freeWalk
    ? 1 + clamp(renderPush, -0.18, 0.64) * 0.42
    : 1 + clamp(renderPush, -0.14, 0.38) * 0.42;

  // 近距離觀看動態切換輕量水墨微銳化（帶遲滯避免邊界閃切）＋漸強宣紙纖維筆觸，平視或出海時自動歸零
  let nextTier = currentSharpenTier;
  if (oceanP > 0.25) {
    nextTier = 0;
  } else if (renderPush > 0.42) {
    nextTier = 2;
  } else if (renderPush > 0.20) {
    nextTier = currentSharpenTier === 2 && renderPush > 0.36 ? 2 : 1;
  } else if (renderPush < 0.14) {
    nextTier = 0;
  }
  if (nextTier !== currentSharpenTier) {
    currentSharpenTier = nextTier;
    applyStageFilter();
  }
  if (paperGrainEl) {
    const grainAmt = oceanP > 0.25 ? 0 : clamp((renderPush - 0.12) / 0.50, 0, 1);
    const grainOp = (0.04 + grainAmt * 0.075).toFixed(3);
    if (grainOp !== lastPaperGrainOpacity) {
      lastPaperGrainOpacity = grainOp;
      paperGrainEl.style.opacity = grainOp;
    }
  }

  // 7. 繪製雙層 3D 高斯潑濺（完全進入重構 3D 海洋世界後暫停背景繪製以釋放 GPU/CPU 幀率）
  const windState = fluid.getWindState();
  const picked =
    oceanP < 0.85
      ? engine.render(yaw, renderPitch, renderPush, {
          strafe,
          elevate,
          zoomMul,
          dt,
          sound: audioState,
          wind: windState,
        })
      : { yaw, mist: 0, pendingSegment: false };

  // 8. 繪製 WebGL GPU 流體真煙＋水波＋水面倒影即時光學折射，再疊加精細水墨筆觸與真 3D 重構山海＋立體鯤鵬
  if (hasEntered) {
    if (params.get('soundtest') === '1' && !audio._testPulse) {
      audio.injectTestSound(0.82, 300000);
    }
    const boatAnchor = oceanP < 0.5 ? engine.getVisibleBoatScreenAnchor() : null;
    if (boatAnchor?.oarDipPulse && boatAnchor.x > 0 && boatAnchor.x < window.innerWidth) {
      fluid.addLiquidRipple(boatAnchor.x, boatAnchor.y + 4, 0.58 * boatAnchor.depthScale);
    }
    const seaSkim = atmosphere.consumeSeaSkimEvent();
    if (seaSkim && oceanP < 0.5) {
      fluid.addLiquidRipple(seaSkim.x, seaSkim.y, seaSkim.strength);
    }
    const seasonCfg = SEASONS[currentSeasonId] || SEASONS.misty;
    const horizonY = clamp(0.576 + (renderPitch - elevate * 24) * 0.014, 0.28, 0.80);
    if (oceanP < 0.85) {
      fluid.updateAndRender({
        dt,
        yaw: picked.yaw,
        seamMist: picked.mist,
        pendingSegment: picked.pendingSegment,
        sound: audioState,
        seasonCfg,
        oceanProgress: oceanP,
        sceneCanvases: oceanP < 0.72 ? engine.getActiveSceneCanvases() : null,
        horizonY,
      });
    } else if (fluid.gl) {
      fluid.gl.clearColor(0, 0, 0, 0);
      fluid.gl.clear(fluid.gl.COLOR_BUFFER_BIT);
    }
    const use3DKunPeng = kunpeng3D.isLoaded();
    atmosphere.updateAndDraw({
      dt,
      yaw: picked.yaw,
      push: renderPush,
      seamMist: picked.mist,
      pendingSegment: picked.pendingSegment,
      sound: audioState,
      wind: fluid.getWindState(),
      segmentCameras: oceanP < 0.72 ? engine.getVisibleSegmentCameras() : [],
      useFluidShader: fluid.ready,
      use3DKunPeng,
      boatAnchor,
    });
    kunpeng3D.updateAndRender({
      dt,
      mythState: atmosphere.getMythState(),
      oceanProgress: oceanP,
      mistRgb: seasonCfg.mistRgb,
      inkRgb: seasonCfg.inkRgb,
      yaw: picked.yaw,
      pitch: renderPitch,
      push: renderPush,
      soundLevel: audioState.level,
    });
  }

  // 9. 更新 360° 方位卷軸與右側景深進退指示點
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

    // 同步右上留白處的莊子《逍遙遊》動態書法題跋（鯤鵬蛻變時切換為大字揮毫，平時隨四景靜雅更迭）
    if (hasEntered) {
      const mythPhase = atmosphere.getMythPhase();
      if (ZHUANGZI_MYTH_VERSES[mythPhase]) {
        setCalligraphyVerse(`myth:${mythPhase}`, ZHUANGZI_MYTH_VERSES[mythPhase], true);
      } else {
        const lmYaw = nearestBtn.dataset.yaw;
        const lines = ZHUANGZI_LANDMARK_VERSES[lmYaw] || ZHUANGZI_LANDMARK_VERSES['-250'];
        setCalligraphyVerse(`lm:${lmYaw}`, lines, false);
      }
    }
  }

  const depthRatio = clamp((renderPush - lim.pushMin) / (lim.pushMax - lim.pushMin), 0, 1);
  depthBead.style.top = `${((1 - depthRatio) * 100).toFixed(1)}%`;

  // 10. 除錯統計
  fpsFrames++;
  if (now - fpsSince > 500) {
    currentFps = Math.round((fpsFrames * 1000) / (now - fpsSince));
    fpsFrames = 0;
    fpsSince = now;
    const info = engine.getActiveSegmentInfo();
    window.inkStats = {
      fps: currentFps,
      ...info,
      push: Number(renderPush.toFixed(2)),
      freeWalk,
      soundLevel: Number(audioState.level.toFixed(2)),
      soundSource: audioState.source,
      bgmTime: audioState.bgmTime,
    };
    if (debugBar.classList.contains('open')) {
      debugBar.textContent = `${freeWalk ? '自由入景' : '畫卷'} | yaw ${info.yaw.toFixed(1)}° | push ${renderPush.toFixed(2)} | mic ${(audioState.level * 100).toFixed(0)}%(${audioState.source}) | mist ${(info.mist * 100).toFixed(0)}% | ${currentFps} fps`;
    }
  }

  requestAnimationFrame(tick);
}

window.jumpTo = (targetYaw, targetPitch = 0, targetPush = 0) => {
  setAutoRoam(false, true);
  yaw = goalYaw = targetYaw;
  pitch = goalPitch = targetPitch;
  push = goalPush = targetPush;
  goalStrafe = strafe = 0;
  goalElevate = elevate = 0;
  limitCamera();
};

requestAnimationFrame(tick);
