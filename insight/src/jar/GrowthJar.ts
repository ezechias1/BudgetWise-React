import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

/* ------------------------------------------------------------------ *
 * Goals. The jar's top is the next goal at or above 100. The three   *
 * goal lines are the last three goals up to that top: 10, 50, 100.  *
 * ------------------------------------------------------------------ */
export const GOALS = [10, 50, 100, 250, 500, 1000, 2500, 5000, 10000, 25000, 50000, 100000];
export function jarTop(total: number): number {
  for (const g of GOALS) if (g >= 100 && g >= total) return g;
  return Math.ceil(total / 100000) * 100000;
}
export function jarLines(top: number): number[] {
  return GOALS.filter(g => g <= top).slice(-3);
}
export function nextGoal(total: number): number {
  for (const g of GOALS) if (g > total) return g;
  return jarTop(total + 1);
}

export type JarOptions = {
  lite: boolean;
  onCount?: (n: number) => void;
  onTap?: () => void;
  onCelebrate?: (goal: number) => void;
};

const Y0 = -1.48;        // inside bottom of the jar
const YMAX = 0.88;       // where the straight wall ends (the "100%" line)
const H = YMAX - Y0;
const R_LIQ = 1.03;      // liquid radius
const PALETTE = {
  deep: new THREE.Color('#0a6b5b'),
  top: new THREE.Color('#2fe6ad'),
  personal: new THREE.Color('#38e8a8'),
  family: new THREE.Color('#9b7bff'),
  business: new THREE.Color('#ffb547'),
  rim: new THREE.Color('#9fe9ff'),
  gold: new THREE.Color('#ffd479'),
  faint: new THREE.Color('#8fa3b8'),
};

/* Shared GLSL ------------------------------------------------------- */
const WAVE = /* glsl */ `
uniform float uTime;
uniform float uCalm;
uniform vec4 uRipples[4];
float wave(vec2 p) {
  float w = sin(p.x * 3.1 + uTime * 1.6) * 0.022
          + sin(p.y * 2.3 - uTime * 1.3) * 0.018
          + sin((p.x + p.y) * 5.0 + uTime * 2.4) * 0.007;
  w *= uCalm;
  for (int i = 0; i < 4; i++) {
    vec4 r = uRipples[i];
    float age = uTime - r.z;
    if (age > 0.0 && age < 2.6) {
      float d = distance(p, r.xy);
      float k = d - age * 1.35;
      w += r.w * exp(-k * k * 28.0) * exp(-age * 1.5) * 0.08 * cos(k * 17.0);
    }
  }
  return w;
}`;

const LIQUID_VS = /* glsl */ `
${WAVE}
varying vec3 vWorld;
varying vec3 vNormalW;
varying float vH;
varying float vTop;
void main() {
  vec3 p = position;
  vec3 n = normal;
  vTop = step(0.999, p.y);
  vH = p.y;
  if (p.y > 0.999) {
    float e = 0.02;
    float w0 = wave(p.xz);
    float wx = wave(p.xz + vec2(e, 0.0));
    float wz = wave(p.xz + vec2(0.0, e));
    n = normalize(vec3(-(wx - w0) / e, 1.0, -(wz - w0) / e));
    vec4 wp = modelMatrix * vec4(p, 1.0);
    wp.y += w0;
    vWorld = wp.xyz;
    vNormalW = normalize(mat3(modelMatrix) * n);
    gl_Position = projectionMatrix * viewMatrix * wp;
    return;
  }
  vec4 wp = modelMatrix * vec4(p, 1.0);
  vWorld = wp.xyz;
  vNormalW = normalize(mat3(modelMatrix) * n);
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

const LIQUID_FS = /* glsl */ `
uniform float uTime;
uniform vec3 uDeep;
uniform vec3 uTop;
uniform vec3 uCP;
uniform vec3 uCF;
uniform vec3 uCB;
uniform float uSplit;
uniform float uB1;
uniform float uB2;
uniform float uGlow;
varying vec3 vWorld;
varying vec3 vNormalW;
varying float vH;
varying float vTop;
void main() {
  vec3 base = mix(uDeep, uTop, smoothstep(0.0, 1.0, vH));
  float e1 = smoothstep(uB1 - 0.008, uB1 + 0.008, vH);
  float e2 = smoothstep(uB2 - 0.008, uB2 + 0.008, vH);
  vec3 splitC = mix(mix(uCP, uCF, e1), uCB, e2);
  splitC *= 0.75 + 0.35 * vH;
  float seam = (exp(-pow((vH - uB1) * 90.0, 2.0)) + exp(-pow((vH - uB2) * 90.0, 2.0))) * step(0.001, uB1) * (1.0 - vTop);
  vec3 col = mix(base, splitC, uSplit);
  float bands = 0.5 + 0.5 * sin(vWorld.y * 9.0 - uTime * 1.1 + sin(vWorld.x * 3.0 + uTime * 0.7) * 1.4);
  col += col * bands * 0.16;
  vec3 V = normalize(cameraPosition - vWorld);
  float fres = pow(1.0 - abs(dot(normalize(vNormalW), V)), 2.0);
  col += col * fres * 0.55;
  col += vec3(1.0) * seam * uSplit * 0.9;
  col *= 0.9 + vTop * 0.2 + uGlow * 0.7;
  col *= 0.78;
  gl_FragColor = vec4(col, mix(0.84, 0.94, vTop));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const GLASS_VS = /* glsl */ `
varying vec3 vN;
varying vec3 vV;
varying vec3 vObj;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vN = normalize(normalMatrix * normal);
  vV = normalize(-mv.xyz);
  vObj = position;
  gl_Position = projectionMatrix * mv;
}`;

const GLASS_FS = /* glsl */ `
uniform vec3 uRim;
uniform float uTime;
uniform float uGlow;
varying vec3 vN;
varying vec3 vV;
varying vec3 vObj;
void main() {
  float f = 1.0 - abs(dot(normalize(vN), normalize(vV)));
  float rim = pow(f, 2.3);
  float s1 = smoothstep(0.50, 0.58, vN.x) * (1.0 - smoothstep(0.58, 0.68, vN.x));
  float s2 = (smoothstep(-0.36, -0.31, vN.x) * (1.0 - smoothstep(-0.31, -0.27, vN.x))) * 0.6;
  float body = smoothstep(-1.45, -0.9, vObj.y) * (1.0 - smoothstep(0.95, 1.25, vObj.y));
  float shimmer = 0.88 + 0.12 * sin(vObj.y * 5.0 + uTime * 0.7);
  vec3 col = uRim * rim * 1.25 * shimmer + vec3(1.0) * (s1 + s2) * 0.42 * body;
  float a = clamp(rim * 0.8 + (s1 + s2) * 0.45 * body + 0.02, 0.0, 1.0);
  gl_FragColor = vec4(col * (1.0 + uGlow * 0.6), a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const POINTS_FS = /* glsl */ `
varying vec3 vColor;
varying float vAlpha;
void main() {
  float d = length(gl_PointCoord - 0.5);
  float a = smoothstep(0.5, 0.0, d);
  if (a <= 0.0) discard;
  gl_FragColor = vec4(vColor * a * vAlpha, a * vAlpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const STARS_VS = /* glsl */ `
uniform float uTime;
uniform float uPx;
attribute float aSize;
attribute float aPhase;
attribute vec3 color;
varying vec3 vColor;
varying float vAlpha;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  // Slow, gentle twinkle (several seconds per cycle, never a flash).
  vAlpha = 0.55 + 0.45 * sin(uTime * (0.25 + aPhase * 0.35) + aPhase * 6.28);
  vColor = color;
  gl_PointSize = aSize * uPx * (60.0 / -mv.z);
  gl_Position = projectionMatrix * mv;
}`;

const BUBBLES_VS = /* glsl */ `
uniform float uTime;
uniform float uPx;
uniform float uLevel;
attribute vec3 aSeed;
varying vec3 vColor;
varying float vAlpha;
void main() {
  float t = fract(aSeed.z + uTime * (0.05 + aSeed.y * 0.08));
  float ang = aSeed.x * 6.2831 + sin(uTime * 0.6 + aSeed.y * 9.0) * 0.3;
  float r = sqrt(fract(aSeed.y * 7.13)) * 0.95;
  vec3 p = vec3(cos(ang) * r, ${Y0.toFixed(3)} + t * uLevel, sin(ang) * r);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  vAlpha = smoothstep(0.0, 0.15, t) * (1.0 - smoothstep(0.8, 1.0, t)) * step(0.05, uLevel) * 0.9;
  vColor = vec3(0.75, 1.0, 0.92);
  gl_PointSize = (2.0 + aSeed.y * 5.0) * uPx * (8.0 / -mv.z);
  gl_Position = projectionMatrix * mv;
}`;

const BURST_VS = /* glsl */ `
uniform float uTime;
uniform float uStart;
uniform float uPx;
uniform vec3 uOrigin;
uniform float uLife;
uniform float uGravity;
attribute vec3 aVel;
attribute vec3 color;
attribute float aSize;
varying vec3 vColor;
varying float vAlpha;
void main() {
  float age = uTime - uStart;
  float k = clamp(age / uLife, 0.0, 1.0);
  vec3 p = uOrigin + aVel * age + vec3(0.0, -uGravity * 0.5 * age * age, 0.0);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  vAlpha = (age < 0.0 || age > uLife) ? 0.0 : smoothstep(0.0, 0.08, age) * (1.0 - k * k);
  vColor = color;
  gl_PointSize = aSize * uPx * (24.0 / -mv.z) * (1.0 - 0.5 * k);
  gl_Position = projectionMatrix * mv;
}`;

function glowTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.2, 'rgba(255,255,255,0.65)');
  grd.addColorStop(0.5, 'rgba(255,255,255,0.18)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function labelSprite(text: string, sub: string): THREE.Sprite {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 128;
  const g = c.getContext('2d')!;
  g.font = '600 64px "Geist Mono", ui-monospace, monospace';
  g.textBaseline = 'middle';
  g.fillStyle = '#ffffff';
  g.fillText(text, 8, 54);
  g.font = '500 24px "Geist Sans", system-ui, sans-serif';
  g.globalAlpha = 0.7;
  g.fillText(sub, 10, 102);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  const m = new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false, depthTest: false });
  const s = new THREE.Sprite(m);
  s.scale.set(0.9, 0.45, 1);
  s.center.set(0, 0.5);
  s.renderOrder = 20;
  return s;
}

type Drop = { core: THREE.Sprite; trail: THREE.Points; pos: THREE.Vector3; vel: THREE.Vector3; hist: THREE.Vector3[] };
type Ring = { goal: number; mesh: THREE.Mesh; label: THREE.Sprite; passed: boolean; pulse: number };

export class GrowthJar {
  private host: HTMLElement;
  private opts: JarOptions;
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(34, 1, 0.1, 200);
  private composer?: EffectComposer;
  private bloom?: UnrealBloomPass;
  private jar = new THREE.Group();
  private world = new THREE.Group();
  private glowTex = glowTexture();
  private ro: ResizeObserver;

  private raf = 0;
  private running = false;
  private paused = false;
  private disposed = false;
  private last = 0;
  private time = 0;

  // Counting
  private top = 100;
  private target = 0;
  private shown = 0;
  private lastInt = -1;
  private queue = 0;
  private dropTimer = 0;
  private celebrateAbove = Infinity;

  // Looks
  private split = 0;
  private splitTarget = 0;
  private glow = 0;
  private glowStart = -10;
  private rippleIdx = 0;
  private spin = 0.25;
  private spinVel = 0;
  private tilt = 0;
  private pointer = new THREE.Vector2();
  private dragging = false;
  private downAt: { x: number; y: number; t: number } | null = null;
  private lastPX = 0;
  private lastPY = 0;
  private shake = 0;

  private liquid!: THREE.Group;
  private liquidMat!: THREE.ShaderMaterial;
  private glassMat!: THREE.ShaderMaterial;
  private bubbles!: THREE.Points;
  private stars!: THREE.Points;
  private dust: THREE.Points[] = [];
  private nebula: THREE.Sprite[] = [];
  private floorGlow!: THREE.Mesh;
  private aura!: THREE.Sprite;
  private rimRing!: THREE.Mesh;
  private rings: Ring[] = [];
  private drops: Drop[] = [];
  private burst!: THREE.Points;
  private splashes: THREE.Points[] = [];
  private splashIdx = 0;
  private shock!: THREE.Mesh;
  private shockStart = -10;

  constructor(host: HTMLElement, opts: JarOptions) {
    this.host = host;
    this.opts = opts;
    const lite = opts.lite;

    this.renderer = new THREE.WebGLRenderer({ antialias: !lite, alpha: false, powerPreference: lite ? 'low-power' : 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, lite ? 1.5 : 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.95;
    this.renderer.domElement.className = 'jar-canvas';
    host.appendChild(this.renderer.domElement);

    this.scene.background = new THREE.Color('#05060b');
    this.scene.fog = new THREE.FogExp2('#05060b', 0.012);
    this.camera.position.set(0, 0.55, lite ? 8.4 : 7.4);
    this.camera.lookAt(0, -0.05, 0);

    this.scene.add(this.world);
    this.world.add(this.jar);

    this.buildSpace();
    this.buildJar();
    this.buildParticles();
    this.rebuildRings();

    if (!lite) {
      this.composer = new EffectComposer(this.renderer);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.85, 0.55, 0.18);
      this.composer.addPass(this.bloom);
      this.composer.addPass(new OutputPass());
    }

    this.bindPointer();
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(host);
    this.resize();
    document.addEventListener('visibilitychange', this.onVisibility);
  }

  /* ---------------- building the scene ---------------- */

  private buildSpace() {
    const lite = this.opts.lite;
    // Stars
    const n = lite ? 700 : 2600;
    const pos = new Float32Array(n * 3);
    const col = new Float32Array(n * 3);
    const size = new Float32Array(n);
    const phase = new Float32Array(n);
    const tints = [new THREE.Color('#ffffff'), new THREE.Color('#bfe9ff'), new THREE.Color('#d9c9ff'), new THREE.Color('#c8fff0')];
    for (let i = 0; i < n; i++) {
      const r = 25 + Math.random() * 45;
      const th = Math.random() * Math.PI * 2;
      const ph = Math.acos(2 * Math.random() - 1);
      pos[i * 3] = r * Math.sin(ph) * Math.cos(th);
      pos[i * 3 + 1] = r * Math.cos(ph) * 0.7;
      pos[i * 3 + 2] = r * Math.sin(ph) * Math.sin(th) - 10;
      const c = tints[i % tints.length];
      col.set([c.r, c.g, c.b], i * 3);
      size[i] = Math.random() < 0.06 ? 2.6 + Math.random() * 2 : 0.8 + Math.random() * 1.4;
      phase[i] = Math.random();
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    g.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
    this.stars = new THREE.Points(g, new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uPx: { value: 1 } },
      vertexShader: STARS_VS, fragmentShader: POINTS_FS,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    this.scene.add(this.stars);

    // Nebula glows far behind
    const neb: [string, number, number, number, number][] = [
      ['#4b2fc0', -7, 3, -22, 26], ['#0d8a74', 8, -2, -26, 30], ['#1d3f9e', 2, 6, -30, 24],
    ];
    for (const [c, x, y, z, s] of neb) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color: c, transparent: true, opacity: 0.32, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
      sp.position.set(x, y, z);
      sp.scale.set(s, s * 0.7, 1);
      this.scene.add(sp);
      this.nebula.push(sp);
    }

    // Orbiting dust rings around the jar
    const rings: [number, number, string, number][] = [[2.05, 1.18, '#7cf5c8', 0.25], [2.55, -0.9, '#9b7bff', -0.16]];
    for (const [radius, tiltX, color, speed] of rings) {
      const m = lite ? 380 : 1100;
      const p = new Float32Array(m * 3);
      const c = new Float32Array(m * 3);
      const s = new Float32Array(m);
      const ph = new Float32Array(m);
      const base = new THREE.Color(color);
      for (let i = 0; i < m; i++) {
        const a = Math.random() * Math.PI * 2;
        const rr = radius + (Math.random() - 0.5) * 0.28 * Math.random();
        p.set([Math.cos(a) * rr, (Math.random() - 0.5) * 0.05, Math.sin(a) * rr], i * 3);
        const k = 0.7 + Math.random() * 0.8;
        c.set([base.r * k, base.g * k, base.b * k], i * 3);
        s[i] = 0.5 + Math.random() * 1.2;
        ph[i] = Math.random();
      }
      const dg = new THREE.BufferGeometry();
      dg.setAttribute('position', new THREE.BufferAttribute(p, 3));
      dg.setAttribute('color', new THREE.BufferAttribute(c, 3));
      dg.setAttribute('aSize', new THREE.BufferAttribute(s, 1));
      dg.setAttribute('aPhase', new THREE.BufferAttribute(ph, 1));
      const pts = new THREE.Points(dg, new THREE.ShaderMaterial({
        uniforms: { uTime: { value: 0 }, uPx: { value: 1 } },
        vertexShader: STARS_VS.replace('60.0 / -mv.z', '16.0 / -mv.z'), fragmentShader: POINTS_FS,
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      }));
      const holder = new THREE.Group();
      holder.rotation.x = tiltX;
      holder.rotation.z = tiltX * 0.25;
      holder.position.y = -0.2;
      holder.userData.speed = speed;
      holder.add(pts);
      this.world.add(holder);
      this.dust.push(pts);
    }
  }

  private buildJar() {
    // Glass body, drawn as a glowing outline so it reads as glass from any angle.
    const prof = [
      [0.0, -1.62], [0.62, -1.62], [0.95, -1.59], [1.08, -1.5], [1.12, -1.32],
      [1.12, 0.9], [1.09, 1.06], [0.98, 1.2], [0.84, 1.28], [0.77, 1.35],
      [0.76, 1.5], [0.83, 1.54], [0.84, 1.6], [0.8, 1.62],
    ].map(([x, y]) => new THREE.Vector2(x, y));
    const glassGeo = new THREE.LatheGeometry(prof, this.opts.lite ? 64 : 128);
    this.glassMat = new THREE.ShaderMaterial({
      uniforms: { uRim: { value: PALETTE.rim.clone() }, uTime: { value: 0 }, uGlow: { value: 0 } },
      vertexShader: GLASS_VS, fragmentShader: GLASS_FS,
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    });
    const glass = new THREE.Mesh(glassGeo, this.glassMat);
    glass.renderOrder = 10;
    this.jar.add(glass);

    // Glowing lip
    this.rimRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.82, 0.028, 12, 96),
      new THREE.MeshBasicMaterial({ color: PALETTE.top, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    this.rimRing.rotation.x = Math.PI / 2;
    this.rimRing.position.y = 1.58;
    this.jar.add(this.rimRing);

    // Liquid: an open tube for the sides plus a finely divided disc for the wavy top.
    const seg = this.opts.lite ? 64 : 112;
    const side = new THREE.CylinderGeometry(R_LIQ, R_LIQ, 1, seg, 1, true);
    side.translate(0, 0.5, 0);
    const top = new THREE.RingGeometry(0.0001, R_LIQ, seg, this.opts.lite ? 10 : 22);
    top.rotateX(-Math.PI / 2);
    top.translate(0, 1, 0);
    const bottom = new THREE.CircleGeometry(R_LIQ, seg);
    bottom.rotateX(Math.PI / 2);
    this.liquidMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 }, uCalm: { value: 1 },
        uRipples: { value: [0, 1, 2, 3].map(() => new THREE.Vector4(0, 0, -99, 0)) },
        uDeep: { value: PALETTE.deep.clone() }, uTop: { value: PALETTE.top.clone() },
        uCP: { value: PALETTE.personal.clone() }, uCF: { value: PALETTE.family.clone() }, uCB: { value: PALETTE.business.clone() },
        uSplit: { value: 0 }, uB1: { value: 1 }, uB2: { value: 1 }, uGlow: { value: 0 },
      },
      vertexShader: LIQUID_VS, fragmentShader: LIQUID_FS,
      transparent: true, depthWrite: false,
    });
    this.liquid = new THREE.Group();
    for (const geo of [side, top, bottom]) {
      const m = new THREE.Mesh(geo, this.liquidMat);
      m.renderOrder = 2;
      this.liquid.add(m);
    }
    this.liquid.position.y = Y0;
    this.liquid.scale.y = 0.001;
    this.jar.add(this.liquid);

    // Soft light pooling under the jar
    this.floorGlow = new THREE.Mesh(
      new THREE.PlaneGeometry(6, 6),
      new THREE.MeshBasicMaterial({ map: this.glowTex, color: PALETTE.top, transparent: true, opacity: 0.3, depthWrite: false, blending: THREE.AdditiveBlending }),
    );
    this.floorGlow.rotation.x = -Math.PI / 2;
    this.floorGlow.position.y = -1.66;
    this.world.add(this.floorGlow);

    // Faint aura behind the jar that grows as it fills
    this.aura = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color: '#1fd6a0', transparent: true, opacity: 0.12, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.aura.scale.set(6.5, 7.5, 1);
    this.aura.position.set(0, -0.2, -1.6);
    this.aura.renderOrder = -1;
    this.world.add(this.aura);
  }

  private buildParticles() {
    const lite = this.opts.lite;
    // Rising bubbles of light inside the liquid
    const n = lite ? 70 : 240;
    const seed = new Float32Array(n * 3);
    for (let i = 0; i < n * 3; i++) seed[i] = Math.random();
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 3));
    this.bubbles = new THREE.Points(g, new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uPx: { value: 1 }, uLevel: { value: 0 } },
      vertexShader: BUBBLES_VS, fragmentShader: POINTS_FS,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    this.bubbles.frustumCulled = false;
    this.bubbles.renderOrder = 3;
    this.jar.add(this.bubbles);

    // Celebration burst (re-used each time)
    this.burst = this.makeBurst(lite ? 180 : 520, 0.9, 3.4, 4.2);
    (this.burst.material as THREE.ShaderMaterial).uniforms.uOrigin.value.set(0, 1.6, 0);
    this.world.add(this.burst);

    // Small splashes when a sign-up lands
    for (let i = 0; i < 6; i++) {
      const s = this.makeBurst(18, 0.25, 1.1, 3.2);
      this.jar.add(s);
      this.splashes.push(s);
    }

    // Shockwave ring for goals
    this.shock = new THREE.Mesh(
      new THREE.TorusGeometry(1.2, 0.02, 8, 128),
      new THREE.MeshBasicMaterial({ color: PALETTE.gold, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    this.shock.rotation.x = Math.PI / 2;
    this.world.add(this.shock);
  }

  private makeBurst(n: number, speed: number, life: number, gravity: number): THREE.Points {
    const vel = new Float32Array(n * 3);
    const col = new Float32Array(n * 3);
    const size = new Float32Array(n);
    const cols = [PALETTE.top, PALETTE.family, PALETTE.gold, PALETTE.rim, PALETTE.business];
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const up = 0.6 + Math.random() * 1.4;
      const out = Math.random() * 1.1;
      vel.set([Math.cos(a) * out * speed * 2.2, up * speed * 3.2, Math.sin(a) * out * speed * 2.2], i * 3);
      const c = cols[i % cols.length];
      col.set([c.r, c.g, c.b], i * 3);
      size[i] = 1.5 + Math.random() * 3;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    g.setAttribute('aVel', new THREE.BufferAttribute(vel, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    const p = new THREE.Points(g, new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 }, uStart: { value: -99 }, uPx: { value: 1 }, uOrigin: { value: new THREE.Vector3() },
        uLife: { value: life }, uGravity: { value: gravity },
      },
      vertexShader: BURST_VS, fragmentShader: POINTS_FS,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    p.frustumCulled = false;
    p.renderOrder = 15;
    return p;
  }

  private rebuildRings() {
    for (const r of this.rings) {
      this.jar.remove(r.mesh);
      this.world.remove(r.label);
      r.mesh.geometry.dispose();
      (r.mesh.material as THREE.Material).dispose();
      (r.label.material as THREE.SpriteMaterial).map?.dispose();
      r.label.material.dispose();
    }
    this.rings = [];
    const geo = new THREE.TorusGeometry(1.155, 0.012, 8, this.opts.lite ? 96 : 160);
    for (const goal of jarLines(this.top)) {
      const y = Y0 + (goal / this.top) * H;
      const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: PALETTE.faint, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false }));
      mesh.rotation.x = Math.PI / 2;
      mesh.position.y = y;
      this.jar.add(mesh);
      const label = labelSprite(goal.toLocaleString('en-ZA'), 'users');
      label.position.set(1.32, y + 0.02, 0);
      this.world.add(label);
      this.rings.push({ goal, mesh, label, passed: false, pulse: 0 });
    }
    this.updateRingLooks();
  }

  private updateRingLooks() {
    const n = this.shown;
    for (const r of this.rings) {
      r.passed = n >= r.goal - 0.001;
      const m = r.mesh.material as THREE.MeshBasicMaterial;
      m.color.copy(r.passed ? PALETTE.gold : PALETTE.faint);
      m.opacity = (r.passed ? 0.95 : 0.32) + r.pulse * 0.5;
      (r.label.material as THREE.SpriteMaterial).opacity = r.passed ? 1 : 0.55;
      (r.label.material as THREE.SpriteMaterial).color.copy(r.passed ? PALETTE.gold : new THREE.Color('#e6eef7'));
    }
  }

  /* ---------------- public controls ---------------- */

  /** First load. `drops` of the total arrive as falling lights after the fill. */
  start(total: number, drops: number, celebrateAbove: number, animate: boolean) {
    this.setTop(total);
    this.celebrateAbove = celebrateAbove;
    drops = Math.max(0, Math.min(drops, total, 12));
    this.queue = animate ? drops : 0;
    this.target = animate ? total - drops : total;
    this.shown = animate ? 0 : total;
    this.dropTimer = -2.2; // wait for the fill before the first drop
    this.requestFrame();
  }

  /** Later refreshes. New sign-ups fall in as lights. */
  update(total: number, animate: boolean) {
    const known = this.target + this.queue + this.drops.length;
    const diff = total - known;
    if (diff > 0 && animate) {
      const asDrops = Math.min(diff, 12);
      this.queue += asDrops;
      this.target += diff - asDrops;
    } else if (diff !== 0) {
      this.queue = 0;
      this.target = total - this.drops.length;
      if (!animate) this.shown = this.target;
    }
    this.setTop(total);
    this.requestFrame();
  }

  setBands(personal: number, family: number, business: number) {
    const sum = personal + family + business;
    const u = this.liquidMat.uniforms;
    u.uB1.value = sum ? personal / sum : 1;
    u.uB2.value = sum ? (personal + family) / sum : 1;
    this.requestFrame();
  }

  setSplit(on: boolean) {
    this.splitTarget = on ? 1 : 0;
    if (this.paused) this.split = this.splitTarget;
    this.requestFrame();
  }

  /** A celebration: fountain of light, a gold shockwave and one soft glow (no flashing). */
  celebrate(goal: number) {
    const t = this.time;
    (this.burst.material as THREE.ShaderMaterial).uniforms.uStart.value = t;
    this.glowStart = t;
    this.shockStart = t;
    const ring = this.rings.find(r => r.goal === goal);
    this.shock.position.y = ring ? ring.mesh.position.y : 0.4;
    this.shake = 0.5;
    this.opts.onCelebrate?.(goal);
    if (this.paused) this.setPaused(false);
  }

  setPaused(p: boolean) {
    this.paused = p;
    if (p) {
      this.split = this.splitTarget;
      this.shown = this.target + this.queue + this.drops.length;
      this.queue = 0;
      for (const d of this.drops) this.removeDrop(d);
      this.drops = [];
      this.target = this.shown;
      this.render();
      this.stopLoop();
    } else {
      this.startLoop();
    }
  }

  isPaused() { return this.paused; }

  dispose() {
    this.disposed = true;
    this.stopLoop();
    this.ro.disconnect();
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.scene.traverse(o => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose?.();
      const mat = m.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(mat)) mat.forEach(x => x.dispose()); else mat?.dispose?.();
    });
    this.glowTex.dispose();
    this.composer?.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  /* ---------------- internals ---------------- */

  private setTop(total: number) {
    const t = jarTop(total);
    if (t !== this.top) { this.top = t; this.rebuildRings(); }
  }

  private onVisibility = () => {
    if (document.hidden) this.stopLoop();
    else if (!this.paused) this.startLoop();
  };

  private requestFrame() {
    if (this.paused || !this.running) {
      // One still frame so changes show even while paused.
      requestAnimationFrame(() => { if (!this.disposed) { this.step(0); this.render(); } });
    }
  }

  startLoop() {
    if (this.running || this.disposed || this.paused) return;
    this.running = true;
    this.last = performance.now();
    const tick = (now: number) => {
      if (!this.running) return;
      const dt = Math.min(0.05, (now - this.last) / 1000);
      this.last = now;
      this.time += dt;
      this.step(dt);
      this.render();
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }

  private stopLoop() {
    this.running = false;
    cancelAnimationFrame(this.raf);
  }

  private resize() {
    const w = Math.max(1, this.host.clientWidth);
    const h = Math.max(1, this.host.clientHeight);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    // Pull back on tall, narrow screens so the whole jar fits.
    this.camera.position.z = (this.opts.lite ? 8.4 : 7.4) * Math.max(1, 0.95 / Math.min(1, this.camera.aspect) * 0.85);
    this.camera.updateProjectionMatrix();
    this.composer?.setSize(w, h);
    this.bloom?.resolution.set(w, h);
    const px = this.renderer.getPixelRatio();
    for (const m of [this.stars, this.bubbles, this.burst, ...this.dust, ...this.splashes]) {
      (m.material as THREE.ShaderMaterial).uniforms.uPx.value = px;
    }
    if (!this.running) this.render();
  }

  private bindPointer() {
    const el = this.renderer.domElement;
    el.style.touchAction = 'pan-y';
    el.addEventListener('pointerdown', e => {
      this.downAt = { x: e.clientX, y: e.clientY, t: performance.now() };
      this.lastPX = e.clientX; this.lastPY = e.clientY;
      this.dragging = false;
    });
    el.addEventListener('pointermove', e => {
      const r = el.getBoundingClientRect();
      this.pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, ((e.clientY - r.top) / r.height) * 2 - 1);
      if (!this.downAt) return;
      const dx = e.clientX - this.lastPX;
      const dy = e.clientY - this.lastPY;
      if (!this.dragging && Math.hypot(e.clientX - this.downAt.x, e.clientY - this.downAt.y) > 6) {
        this.dragging = true;
        try { el.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      }
      if (this.dragging) {
        this.spin += dx * 0.008;
        this.spinVel = dx * 0.008 / 0.016;
        this.tilt = THREE.MathUtils.clamp(this.tilt + dy * 0.003, -0.35, 0.35);
        if (!this.running) this.render();
      }
      this.lastPX = e.clientX; this.lastPY = e.clientY;
    });
    const end = (e: PointerEvent) => {
      if (this.downAt && !this.dragging && performance.now() - this.downAt.t < 500) this.opts.onTap?.();
      this.downAt = null;
      this.dragging = false;
      try { el.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', () => { this.downAt = null; this.dragging = false; });
    el.addEventListener('pointerleave', () => this.pointer.set(0, 0));
  }

  private spawnDrop() {
    const core = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color: '#eafff7', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    core.scale.setScalar(0.42);
    core.renderOrder = 12;
    const a = Math.random() * Math.PI * 2;
    const r = Math.random() * 0.35;
    const pos = new THREE.Vector3(Math.cos(a) * r, 3.6, Math.sin(a) * r);
    core.position.copy(pos);
    const trailN = 14;
    const tg = new THREE.BufferGeometry();
    const tp = new Float32Array(trailN * 3);
    const tc = new Float32Array(trailN * 3);
    const ts = new Float32Array(trailN);
    const tph = new Float32Array(trailN);
    for (let i = 0; i < trailN; i++) {
      const k = 1 - i / trailN;
      tc.set([0.6 * k, 1.0 * k, 0.85 * k], i * 3);
      ts[i] = 3.2 * k + 0.4;
      tph[i] = 0.25;
      tp.set([pos.x, pos.y, pos.z], i * 3);
    }
    tg.setAttribute('position', new THREE.BufferAttribute(tp, 3));
    tg.setAttribute('color', new THREE.BufferAttribute(tc, 3));
    tg.setAttribute('aSize', new THREE.BufferAttribute(ts, 1));
    tg.setAttribute('aPhase', new THREE.BufferAttribute(tph, 1));
    const trailMat = (this.dust[0].material as THREE.ShaderMaterial).clone();
    trailMat.uniforms.uPx.value = this.renderer.getPixelRatio();
    const trail = new THREE.Points(tg, trailMat);
    trail.frustumCulled = false;
    this.jar.add(core, trail);
    this.drops.push({ core, trail, pos, vel: new THREE.Vector3(0, -0.6, 0), hist: Array.from({ length: trailN }, () => pos.clone()) });
  }

  private removeDrop(d: Drop) {
    this.jar.remove(d.core, d.trail);
    d.core.material.dispose();
    d.trail.geometry.dispose();
    (d.trail.material as THREE.Material).dispose();
  }

  private land(d: Drop) {
    const u = this.liquidMat.uniforms.uRipples.value as THREE.Vector4[];
    u[this.rippleIdx % 4].set(d.pos.x, d.pos.z, this.time, 1);
    this.rippleIdx++;
    const s = this.splashes[this.splashIdx++ % this.splashes.length];
    const m = s.material as THREE.ShaderMaterial;
    m.uniforms.uStart.value = this.time;
    m.uniforms.uOrigin.value.set(d.pos.x, d.pos.y, d.pos.z);
    this.target += 1;
  }

  private surfaceY() {
    return Y0 + Math.max(0.02, Math.min(1, this.shown / this.top)) * H;
  }

  private step(dt: number) {
    const t = this.time;

    // Count eases toward the target
    const before = this.shown;
    this.shown += (this.target - this.shown) * (1 - Math.exp(-dt * 2.4));
    if (Math.abs(this.target - this.shown) < 0.004) this.shown = this.target;
    const whole = Math.round(this.shown);
    if (whole !== this.lastInt) { this.lastInt = whole; this.opts.onCount?.(whole); }
    for (const g of GOALS) {
      if (g > this.celebrateAbove && before < g - 0.001 && this.shown >= g - 0.001) {
        this.celebrateAbove = g;
        this.celebrate(g);
      }
    }
    const frac = Math.max(0.004, Math.min(1, this.shown / this.top));
    this.liquid.scale.y = frac * H;
    (this.bubbles.material as THREE.ShaderMaterial).uniforms.uLevel.value = frac * H;
    (this.floorGlow.material as THREE.MeshBasicMaterial).opacity = 0.12 + frac * 0.4;
    (this.aura.material as THREE.SpriteMaterial).opacity = 0.08 + frac * 0.14 + this.glow * 0.15;
    for (const r of this.rings) r.pulse *= Math.exp(-dt * 1.2);
    this.updateRingLooks();

    // Drops
    if (dt > 0) {
      this.dropTimer += dt;
      if (this.queue > 0 && this.dropTimer > 0.55) {
        this.dropTimer = 0;
        this.queue--;
        this.spawnDrop();
      }
      const surf = this.surfaceY();
      for (const d of [...this.drops]) {
        d.vel.y -= 5.5 * dt;
        d.pos.addScaledVector(d.vel, dt);
        d.core.position.copy(d.pos);
        d.hist.unshift(d.pos.clone());
        d.hist.pop();
        const arr = d.trail.geometry.getAttribute('position') as THREE.BufferAttribute;
        d.hist.forEach((h, i) => arr.setXYZ(i, h.x, h.y, h.z));
        arr.needsUpdate = true;
        (d.trail.material as THREE.ShaderMaterial).uniforms.uTime.value = t;
        if (d.pos.y <= surf) {
          this.land(d);
          this.removeDrop(d);
          this.drops.splice(this.drops.indexOf(d), 1);
        }
      }
    }

    // Split view eases in and out
    this.split += (this.splitTarget - this.split) * (1 - Math.exp(-dt * 3.5));
    if (dt === 0) this.split = this.splitTarget;

    // One smooth glow per celebration (about 2 seconds, rises and falls once)
    const ga = t - this.glowStart;
    this.glow = ga >= 0 && ga < 2.2 ? Math.sin((ga / 2.2) * Math.PI) : 0;
    const sa = t - this.shockStart;
    const sm = this.shock.material as THREE.MeshBasicMaterial;
    if (sa >= 0 && sa < 1.8) {
      const k = sa / 1.8;
      this.shock.scale.setScalar(1 + k * 2.6);
      sm.opacity = (1 - k) * 0.9;
    } else sm.opacity = 0;
    for (const r of this.rings) if (ga >= 0 && ga < 0.05 && r.passed) r.pulse = 1;

    // Motion
    if (!this.dragging) {
      this.spinVel *= Math.exp(-dt * 2.2);
      this.spin += (this.spinVel + 0.12) * dt;
    }
    this.jar.rotation.y = this.spin;
    this.jar.rotation.x = this.tilt * 0.6;
    this.dust.forEach((d, i) => { d.parent!.rotation.y += (d.parent!.userData.speed as number) * dt * (i ? 1 : 1.2); });
    this.stars.rotation.y += dt * 0.006;
    this.nebula.forEach((n, i) => { n.position.x += Math.sin(t * 0.05 + i) * dt * 0.08; });
    this.shake *= Math.exp(-dt * 3);
    const camX = this.pointer.x * 0.35 + Math.sin(t * 13) * this.shake * 0.03;
    const camY = 0.55 - this.pointer.y * 0.2 + Math.cos(t * 11) * this.shake * 0.03;
    this.camera.position.x += (camX - this.camera.position.x) * (1 - Math.exp(-dt * 3));
    this.camera.position.y += (camY - this.camera.position.y) * (1 - Math.exp(-dt * 3));
    this.camera.lookAt(0, -0.05, 0);

    // Uniforms
    const lu = this.liquidMat.uniforms;
    lu.uTime.value = t;
    lu.uSplit.value = this.split;
    lu.uGlow.value = this.glow;
    lu.uCalm.value = 1 - this.split * 0.6;
    this.glassMat.uniforms.uTime.value = t;
    this.glassMat.uniforms.uGlow.value = this.glow;
    (this.rimRing.material as THREE.MeshBasicMaterial).opacity = 0.75 + this.glow * 0.25;
    for (const m of [this.stars, this.bubbles, this.burst, ...this.dust, ...this.splashes]) {
      (m.material as THREE.ShaderMaterial).uniforms.uTime.value = t;
    }
    if (this.bloom) this.bloom.strength = 0.85 + this.glow * 0.5;
  }

  private render() {
    if (this.disposed) return;
    if (this.composer) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
  }
}

export function webglAvailable(): boolean {
  try {
    const c = document.createElement('canvas');
    return Boolean(c.getContext('webgl2') || c.getContext('webgl'));
  } catch { return false; }
}
