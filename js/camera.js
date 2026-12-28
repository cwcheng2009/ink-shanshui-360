// 鏡頭路徑與 360° 分段融合算法（與 TouchDesigner 外掛保持完全一致）
import * as THREE from 'three';

const RAD = Math.PI / 180;
export const clamp = (x, a, b) => Math.min(Math.max(x, a), b);
export const smooth = (x) => x * x * (3 - 2 * x);

/**
 * 沿著 [[角度, 數值], ...] 以 Hermite 平滑曲線插值，避免折線頓挫。
 */
export function along(rows, yaw, fallback) {
  if (!rows || !rows.length) return fallback;
  const n = rows.length;
  if (yaw <= rows[0][0]) return rows[0][1];
  if (yaw >= rows[n - 1][0]) return rows[n - 1][1];

  let k = 0;
  while (k + 1 < n - 1 && rows[k + 1][0] <= yaw) k++;

  const slope = (i) => {
    const a = rows[Math.max(i - 1, 0)];
    const b = rows[Math.min(i + 1, n - 1)];
    return (b[1] - a[1]) / (b[0] - a[0]);
  };

  const h = rows[k + 1][0] - rows[k][0];
  const u = (yaw - rows[k][0]) / h;
  return (
    (1 + 2 * u) * (1 - u) ** 2 * rows[k][1] +
    u * (1 - u) ** 2 * h * slope(k) +
    u * u * (3 - 2 * u) * rows[k + 1][1] +
    u * u * (u - 1) * h * slope(k + 1)
  );
}

const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
const _orbitEuler = new THREE.Euler(0, 0, 0, 'YXZ');
const _quat = new THREE.Quaternion();
const _orbitQuat = new THREE.Quaternion();
const _pos = new THREE.Vector3();
const _center = new THREE.Vector3();

/**
 * 依據該段路徑與使用者偏移量設定 Three.js PerspectiveCamera。
 * scene: camera.json 的 full360 或 single
 * seg: 該段落設定
 * yaw: 角度（度）
 * pitch: 使用者額外仰俯角（度，畫卷模式限制 ±4°，自由入景可擴大俯瞰）
 * push: 前進／後退量（正值走進、負值走遠）
 * aspect: 視窗寬高比
 * extra: { strafe, elevate, zoomMul } 可選自由入景位移與微幅光學變焦倍率
 */
export function place(camera, scene, seg, yaw, pitch, push, aspect, extra = {}) {
  const { strafe = 0, elevate = 0, zoomMul = 1 } = extra;
  const f = scene.focus;
  const baseTiltDeg = along(seg.tilt, yaw, seg.tilt_default);
  // 升高視角時自動搭配柔和俯視角（讓按「升」即可從高處優雅俯瞰屋瓦與河岸，而不會越飛越高看到空洞）
  const autoOverlookDeg = -Math.max(0, elevate) * 24.0;
  const viewRx = (baseTiltDeg + pitch + autoOverlookDeg) * RAD;
  // 搖臂位置僅隨原段基準仰角與極小比例 (14%) 之使用者俯仰偏轉，避免俯看時被 6.6m 搖臂甩至高空雲層破圖區
  const orbitRx = (baseTiltDeg + pitch * 0.14) * RAD;
  const ry = (yaw + along(seg.turn, yaw, 0)) * RAD;

  _orbitEuler.set(orbitRx, ry, 0, 'YXZ');
  _orbitQuat.setFromEuler(_orbitEuler);

  _euler.set(viewRx, ry, 0, 'YXZ');
  _quat.setFromEuler(_euler);

  _pos
    .set(
      along(seg.shift, yaw, 0) + strafe,
      along(seg.lift, yaw, 0) + elevate,
      along(seg.reach, yaw, 1) - push
    )
    .multiplyScalar(f)
    .applyQuaternion(_orbitQuat);

  _center.set(0, 0, -f);
  camera.position.copy(_pos).add(_center);
  camera.quaternion.copy(_quat);

  // 原圖是橫幅；手機直拿時保留高度裁左右，寬螢幕時保留寬度
  const effZoom = seg.zoom * Math.max(0.75, zoomMul);
  const wide = Math.tan(Math.atan(scene.image_width / 2 / scene.focal_px / effZoom));
  const high = (wide * scene.image_height) / scene.image_width;
  camera.aspect = aspect;
  camera.fov = (2 * Math.atan(Math.min(high, wide / aspect))) / RAD;
  camera.near = 0.03;
  camera.far = 1000;
  camera.updateProjectionMatrix();
}

/**
 * 360° 段落挑選與交界權重、接縫霧量計算。
 * 回傳 { views: [{segment, yaw, weight}], mist, yaw }
 */
export function pick(scene, angle) {
  const { yaw_min: low, yaw_max: high, edges, blend_deg: blend, seam_mist } = scene;
  const span = high - low;
  const last = edges.length;
  const yaw = angle - Math.floor((angle - low) / span) * span;

  // 交界角度, 角度大的一段, 角度小的一段
  const seams = edges.map((e, k) => [e, [k, yaw], [k + 1, yaw]]);
  // 頭尾相接（48° 與 -312°）
  seams.push(
    [low, [last, yaw], [0, yaw + span]],
    [high, [last, yaw - span], [0, yaw]]
  );

  const [edge, upper, lower] = seams.reduce((a, b) =>
    Math.abs(yaw - a[0]) <= Math.abs(yaw - b[0]) ? a : b
  );

  const w = smooth(clamp((yaw - edge) / blend + 0.5, 0, 1));
  const views = [
    [upper, w],
    [lower, 1 - w],
  ]
    .filter((v) => v[1] > 0)
    .map(([[segment, y], weight]) => ({ segment, yaw: y, weight }));

  let mist = 0;
  [...edges, high].forEach((e, i) => {
    const away = Math.abs((((yaw - e + span / 2) % span) + span) % span - span / 2);
    mist = Math.max(
      mist,
      seam_mist[i] * smooth(clamp(1 - (away - blend * 0.3) / (blend * 1.2), 0, 1))
    );
  });

  return { views, mist, yaw };
}

/**
 * 將任意 yaw 角度轉為 [0, 360) 度，方便羅盤與卷軸顯示。
 */
export function normalizeCompassAngle(yaw, scene) {
  const low = scene.yaw_min;
  const span = scene.yaw_max - low;
  const wrapped = yaw - Math.floor((yaw - low) / span) * span;
  return ((wrapped - low) / span) * 360;
}

/**
 * 計算兩個 360° 角度之間最短的旋轉差值（度）。
 */
export function shortestAngleDelta(fromDeg, toDeg) {
  let diff = ((toDeg - fromDeg + 180) % 360 + 360) % 360 - 180;
  return diff;
}
