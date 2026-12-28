// 一體成形的真 3D 連貫水墨海灣全景世界（北冥滄海）：
// 徹底摒棄片段拼貼山峰裁片，改以單一筆觸完全統一的宋畫水墨海灣長卷（ocean_panorama.jpg）環繞 3D 曲面天幕，
// 並疊合實時海面微瀾、3D 大鵬掠海擴散波環、大鵬即時海面翼影與高空微雲，畫面連貫清朗且效能大幅提升。
import * as THREE from 'three';

const clamp = (x, a, b) => Math.min(Math.max(x, a), b);

// =========================================================================
// 1. 連貫水墨海灣全景著色器（原畫岸山屋橋保持銳利清晰，海面與灣水即時生動起波、映影並擴散波環）
// =========================================================================

const PANO_VERT = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vWorldPos;
  void main() {
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const PANO_FRAG = /* glsl */ `
  uniform sampler2D uPano;
  uniform float uTime;
  uniform float uOpacity;
  uniform float uSound;
  uniform vec3 uMistColor;
  uniform vec3 uInkColor;
  uniform vec2 uPengSeaUv;   // 大鵬在海面投影的 UV 座標
  uniform float uPengShadow; // 大鵬海面翼影強度
  // 4 組實時擴散的圓形水波環 (u, v, age, strength)
  uniform vec4 uRipples[4];

  varying vec2 vUv;
  varying vec3 vWorldPos;

  float hash21(vec2 p) {
    p = fract(p * vec2(127.1, 311.7));
    p += dot(p, p + 34.5);
    return fract(p.x * p.y);
  }

  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
      mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }

  void main() {
    // vUv.y: 1.0 = 天空頂端, 0.0 = 前景海面底端
    // 依據 ocean_panorama.jpg 構圖，遠海地平線位於 y ≈ 0.63（由底起算），
    // 左側村落半島位於 x < 0.60, y ∈ [0.22..0.72]，右側海岬位於 x > 0.66, y ∈ [0.34..0.72]
    vec2 uv = vUv;

    // 計算「開放海面與海灣水面」遮罩（讓村落屋瓦與山峰 100% 銳利不動，僅讓水面生動盪漾！）
    float belowHorizon = 1.0 - smoothstep(0.56, 0.65, uv.y);
    // 避開左側前景石岸松樹與村莊屋瓦主體
    float leftVillageProtect =
      (1.0 - smoothstep(0.04, 0.42, uv.x) * (1.0 - smoothstep(0.45, 0.62, uv.x))) *
      1.0;
    // 更精準之水體區域遮罩：中央開闊海灣 + 下方前景水面 + 右中灣水
    float centerBay = smoothstep(0.32, 0.50, uv.x) * (1.0 - smoothstep(0.68, 0.84, uv.x));
    float foreWater = (1.0 - smoothstep(0.08, 0.34, uv.y)) * smoothstep(0.24, 0.42, uv.x);
    float rightBay = smoothstep(0.48, 0.66, uv.x) * (1.0 - smoothstep(0.34, 0.54, uv.y));
    float waterMask = clamp(max(max(centerBay * belowHorizon, foreWater), rightBay * belowHorizon), 0.0, 1.0);

    // 透視深度（近海波幅稍寬、遠海波紋細密）
    float depthT = clamp((0.64 - uv.y) / 0.64, 0.02, 1.0);
    float perspZ = 1.0 / (depthT + 0.14);

    // 1. 柔和有機海面微瀾（僅作用於水面區域，讓整幅宋畫海灣宛如活水！）
    vec2 sampleUv = uv;
    float waveHighlight = 0.0;
    float ripLight = 0.0;
    float ripInk = 0.0;

    if (waterMask > 0.01) {
      float t = uTime * (0.95 + uSound * 0.85);
      float n = vnoise(vec2(uv.x * 16.0 - t * 0.22, perspZ * 2.2 + t * 0.35));
      float w1 = sin(uv.x * 28.0 + perspZ * 5.2 - t * 1.45 + n * 2.4);
      float w2 = cos(uv.x * -21.0 + perspZ * 4.1 - t * 1.15 + n * 2.0);
      float rippleAmp = (0.0016 + uSound * 0.0022) * waterMask * (0.35 + depthT * 0.85);

      sampleUv.x += (w1 * 0.65 + w2 * 0.35) * rippleAmp;
      sampleUv.y += (w2 * 0.55 - w1 * 0.35) * rippleAmp * 0.55;
      waveHighlight = smoothstep(0.45, 0.96, (w1 + w2) * 0.5 + (n - 0.5) * 0.5) * waterMask * (0.12 + depthT * 0.16);

      // 疊加大鵬掠海／點擊激起的實時同心圓液態波環
      for (int i = 0; i < 4; i++) {
        vec4 rp = uRipples[i];
        if (rp.w > 0.01) {
          vec2 dv = uv - rp.xy;
          dv.x *= 1.78; // 依 16:9 比例與透視壓扁成真實海面透視橢圓
          dv.y *= 3.4;
          float d = length(dv);
          float rad = rp.z * 0.22;
          float env = exp(-pow((d - rad) * 14.0, 2.0)) * exp(-rp.z * 0.70) * rp.w * waterMask;
          float wave = cos((d - rad) * 46.0) * env;
          vec2 dir = dv / max(0.004, d);
          sampleUv += dir * wave * 0.0045;
          ripLight += max(wave, 0.0) * 0.36;
          ripInk += max(-wave, 0.0) * 0.24;
        }
      }
    }

    sampleUv = clamp(sampleUv, vec2(0.002), vec2(0.998));
    vec3 col = texture2D(uPano, sampleUv).rgb;

    // 疊加水波微光、浪環亮影
    col = mix(col, min(vec3(1.0), col + vec3(0.11, 0.12, 0.11)), clamp(waveHighlight + ripLight, 0.0, 0.45));
    col = mix(col, uInkColor * 1.15, clamp(ripInk, 0.0, 0.28));

    // 2. 大鵬飛越海面時投射於水面的柔和移動墨影
    if (uPengShadow > 0.01 && waterMask > 0.05) {
      vec2 sd = (uv - uPengSeaUv) * vec2(12.5, 36.0);
      float sh = exp(-dot(sd, sd)) * uPengShadow * waterMask;
      col = mix(col, uInkColor * 0.95, sh * 0.26);
    }

    // 3. 高空微幅流動的極淡雲光（增添呼吸感而不遮山）
    if (uv.y > 0.68) {
      float cn = vnoise(vec2(uv.x * 5.5 - uTime * 0.035, uv.y * 4.5));
      float skyWisp = smoothstep(0.55, 0.88, cn) * smoothstep(0.68, 0.92, uv.y);
      col = mix(col, min(vec3(1.0), col + vec3(0.04, 0.04, 0.035)), skyWisp * 0.45);
    }

    gl_FragColor = vec4(col, uOpacity);
  }
`;

export class OceanWorld3D {
  constructor(scene) {
    this.scene = scene;
    this.waterY = -2.35;
    this.root = new THREE.Group();
    this.root.visible = false;
    this.scene.add(this.root);

    this.time = 0;
    this.opacity = 0;
    this.ripples = Array.from({ length: 4 }, () => ({ u: 0.55, v: 0.35, age: 10, strength: 0 }));
    this.rippleCursor = 0;

    this._buildPanoramaBackdrop();
  }

  _buildPanoramaBackdrop() {
    // 寬闊微弧 3D 海灣全景畫幕（水平張角 124°、高度 64，寬螢幕與左右環顧皆零黑邊、自然包圍！）
    const radius = 58.0;
    const arcAngle = THREE.MathUtils.degToRad(124);
    const height = 64.0;
    const geo = new THREE.CylinderGeometry(radius, radius, height, 48, 12, true, Math.PI - arcAngle * 0.5, arcAngle);
    geo.scale(-1, 1, 1);

    const placeholder = new THREE.DataTexture(new Uint8Array([235, 237, 235, 255]), 1, 1);
    placeholder.needsUpdate = true;

    this.panoMat = new THREE.ShaderMaterial({
      uniforms: {
        uPano: { value: placeholder },
        uTime: { value: 0 },
        uOpacity: { value: 0 },
        uSound: { value: 0 },
        uMistColor: { value: new THREE.Color(0.925, 0.933, 0.929) },
        uInkColor: { value: new THREE.Color(0.15, 0.17, 0.18) },
        uPengSeaUv: { value: new THREE.Vector2(0.55, 0.38) },
        uPengShadow: { value: 0 },
        uRipples: { value: this.ripples.map((r) => new THREE.Vector4(r.u, r.v, r.age, r.strength)) },
      },
      vertexShader: PANO_VERT,
      fragmentShader: PANO_FRAG,
      transparent: true,
      depthWrite: false,
      side: THREE.FrontSide,
    });

    const mesh = new THREE.Mesh(geo, this.panoMat);
    mesh.position.set(0, 2.0, 8.2);
    mesh.renderOrder = -20;
    this.root.add(mesh);

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.onload = () => {
      const tex = new THREE.Texture(img);
      tex.needsUpdate = true;
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.minFilter = THREE.LinearMipmapLinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.generateMipmaps = true;
      this.panoMat.uniforms.uPano.value = tex;
    };
    img.src = './assets/sprites/ocean_panorama.jpg';
  }

  /**
   * 將 3D 海面世界座標 (worldX, worldZ) 映射到全景圓柱 UV 上，
   * 讓大鵬掠水波環與水面翼影精準對應於 3D 大鵬正下方！
   */
  worldToSeaUv(worldX, worldZ, cameraPos) {
    const cx = 0;
    const cz = 8.2;
    const dx = worldX - cx;
    const dz = worldZ - cz;
    const horizDist = Math.max(2.0, Math.hypot(dx, dz));
    const yaw = Math.atan2(dx, -dz);
    const halfArc = THREE.MathUtils.degToRad(62);
    const u = clamp(0.5 + yaw / (halfArc * 2), 0.04, 0.96);

    const camY = cameraPos ? cameraPos.y : 2.2;
    const dy = this.waterY - camY;
    const hitY = camY + (dy / horizDist) * 58.0;
    const v = clamp((hitY - (2.0 - 32.0)) / 64.0, 0.04, 0.62);
    return { u, v };
  }

  addRippleAtWorld(worldX, worldZ, cameraPos, strength = 1.2) {
    const { u, v } = this.worldToSeaUv(worldX, worldZ, cameraPos);
    this.addRippleUv(u, v, strength);
  }

  addRippleUv(u, v, strength = 1.2) {
    const r = this.ripples[this.rippleCursor];
    this.rippleCursor = (this.rippleCursor + 1) % this.ripples.length;
    r.u = clamp(u, 0.04, 0.96);
    r.v = clamp(v, 0.04, 0.62);
    r.age = 0.02;
    r.strength = clamp(strength, 0.25, 1.8);
  }

  update({ dt, oceanProgress = 0, soundLevel = 0, mistColor, inkColor, pengWorldPos = null, pengShadow = 0, cameraPos = null }) {
    this.time += dt;
    const op = clamp((oceanProgress - 0.06) / 0.70, 0, 1);
    this.opacity = op * op * (3 - 2 * op);
    this.root.visible = this.opacity > 0.005;
    if (!this.root.visible) return;

    this.panoMat.uniforms.uTime.value = this.time;
    this.panoMat.uniforms.uOpacity.value = this.opacity;
    this.panoMat.uniforms.uSound.value = soundLevel;
    this.panoMat.uniforms.uMistColor.value.copy(mistColor);
    this.panoMat.uniforms.uInkColor.value.copy(inkColor);

    if (pengWorldPos && pengShadow > 0.01) {
      const { u, v } = this.worldToSeaUv(pengWorldPos.x, pengWorldPos.z, cameraPos);
      this.panoMat.uniforms.uPengSeaUv.value.set(u, v);
      this.panoMat.uniforms.uPengShadow.value = pengShadow * this.opacity;
    } else {
      this.panoMat.uniforms.uPengShadow.value = 0;
    }

    const ripUniform = this.panoMat.uniforms.uRipples.value;
    for (let i = 0; i < this.ripples.length; i++) {
      const rp = this.ripples[i];
      if (rp.strength > 0.01) {
        rp.age += dt * 1.15;
        if (rp.age > 3.6) rp.strength = 0;
      }
      ripUniform[i].set(rp.u, rp.v, rp.age, rp.strength);
    }
  }
}
