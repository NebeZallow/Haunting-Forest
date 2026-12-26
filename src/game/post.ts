// Постобработка: объёмный свет (лучи луны и конус фонарика), свечение, линза.
import * as THREE from "three";

const VERT = /* glsl */ `
out vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const HEAD = /* glsl */ `
precision highp float;
precision highp sampler2DShadow;
in vec2 vUv;
out vec4 outColor;
`;

const VOLUMETRIC = /* glsl */ `
${HEAD}
uniform sampler2D tDepth;
uniform mat4 uInvViewProj;
uniform vec3 uCam;
uniform float uTime, uDensity, uGroundY;
uniform vec3 uMoonDir, uMoonColor, uAmbient;
uniform sampler2DShadow tMoonShadow, tFlashShadow;
uniform mat4 uMoonMat, uFlashMat;
uniform vec3 uFlashPos, uFlashDir, uFlashColor;
uniform float uFlashCos, uFlashCosInner, uFlashOn;

float hash(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }
float noise(vec3 x) {
  vec3 i = floor(x), f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float shadowAt(sampler2DShadow map, mat4 m, vec3 p, float bias) {
  vec4 c = m * vec4(p, 1.0);
  c.xyz /= c.w;
  if (c.x < 0.0 || c.x > 1.0 || c.y < 0.0 || c.y > 1.0 || c.z > 1.0) return 1.0;
  return texture(map, vec3(c.xy, c.z + bias));
}
float hg(float c, float g) { float g2 = g * g; return (1.0 - g2) / pow(1.0 + g2 - 2.0 * g * c, 1.5) * 0.25; }

void main() {
  float depth = texture(tDepth, vUv).r;
  vec4 wp = uInvViewProj * vec4(vUv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
  vec3 world = wp.xyz / wp.w;
  vec3 ray = world - uCam;
  float dist = length(ray);
  vec3 rd = ray / dist;
  float maxD = min(dist, 70.0);
  float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))) + fract(uTime * 7.0) * 0.61803);
  float cm = dot(rd, uMoonDir);
  float phaseM = hg(cm, 0.62) + 0.12;
  vec3 acc = vec3(0.0);
  float trans = 1.0;
  float prev = 0.0;
  for (int i = 0; i < STEPS; i++) {
    float f = (float(i) + jitter) / float(STEPS);
    float t = maxD * f * f * 0.65 + maxD * f * 0.35; // плотнее у камеры
    float ds = t - prev;
    prev = t;
    vec3 p = uCam + rd * t;
    float hf = exp(-max(p.y - uGroundY - 0.5, 0.0) * 0.17);
    float n = noise(p * 0.11 + vec3(uTime * 0.09, 0.0, uTime * 0.05));
    float n2 = noise(p * 0.37 - vec3(uTime * 0.14, uTime * 0.03, 0.0));
    float dens = uDensity * (0.12 + hf * (0.25 + 1.5 * n * n + 0.35 * n2));
    float vis = shadowAt(tMoonShadow, uMoonMat, p, -0.002);
    vec3 L = uMoonColor * vis * phaseM + uAmbient;
    if (uFlashOn > 0.001) {
      vec3 lv = p - uFlashPos;
      float d = length(lv);
      vec3 ld = lv / d;
      float cone = smoothstep(uFlashCos, uFlashCosInner, dot(ld, uFlashDir));
      if (cone > 0.0) {
        float att = 1.0 / (2.0 + d * d * 0.16) * clamp(1.0 - d / 40.0, 0.0, 1.0);
        float sv = shadowAt(tFlashShadow, uFlashMat, p, -0.0008);
        L += uFlashColor * cone * att * sv * uFlashOn * smoothstep(0.3, 2.0, d);
      }
    }
    float a = exp(-dens * ds);
    acc += trans * L * (1.0 - a);
    trans *= a;
  }
  // дальняя дымка за пределами марша
  if (dist > 70.0 && depth < 0.99999) {
    float a = exp(-(min(dist, 220.0) - 70.0) * uDensity * 0.45);
    acc += trans * (uMoonColor * phaseM * 0.6 + uAmbient) * (1.0 - a);
    trans *= a;
  }
  outColor = vec4(acc, depth >= 0.99999 ? max(trans, 0.85) : trans);
}`;

const COMPOSITE = /* glsl */ `
${HEAD}
uniform sampler2D tScene, tVol;
uniform vec2 uTexel;
void main() {
  vec4 v = vec4(0.0);
  float w = 0.0;
  for (int x = -2; x <= 2; x++)
    for (int y = -2; y <= 2; y++) {
      float k = exp(-float(x * x + y * y) * 0.32);
      v += texture(tVol, vUv + vec2(x, y) * uTexel * 1.15) * k;
      w += k;
    }
  v /= w;
  outColor = vec4(texture(tScene, vUv).rgb * v.a + v.rgb, 1.0);
}`;

const MASK = /* glsl */ `
${HEAD}
uniform sampler2D tDepth, tColor;
uniform vec2 uSun;
uniform float uAspect;
void main() {
  float sky = step(0.99999, texture(tDepth, vUv).r);
  vec2 d = (vUv - uSun) * vec2(uAspect, 1.0);
  float glow = exp(-dot(d, d) * 38.0);
  float lum = dot(texture(tColor, vUv).rgb, vec3(0.5, 0.4, 0.1));
  outColor = vec4(vec3(1.0, 0.17, 0.08) * sky * glow * (0.25 + min(lum, 1.2)), 1.0);
}`;

const RADIAL = /* glsl */ `
${HEAD}
uniform sampler2D tMask;
uniform vec2 uSun;
void main() {
  vec2 step_ = (uSun - vUv) / 48.0 * 0.92;
  vec2 uv = vUv;
  vec3 acc = vec3(0.0);
  float decay = 1.0;
  float j = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
  uv += step_ * j;
  for (int i = 0; i < 48; i++) {
    uv += step_;
    acc += texture(tMask, uv).rgb * decay;
    decay *= 0.962;
  }
  outColor = vec4(acc / 26.0, 1.0);
}`;

const BRIGHT = /* glsl */ `
${HEAD}
uniform sampler2D tColor;
uniform vec2 uTexel;
void main() {
  vec3 c = vec3(0.0);
  for (int x = -1; x <= 1; x += 2)
    for (int y = -1; y <= 1; y += 2) c += texture(tColor, vUv + vec2(x, y) * uTexel).rgb;
  c *= 0.25;
  float l = max(c.r, max(c.g, c.b));
  outColor = vec4(c * smoothstep(0.55, 1.5, l), 1.0);
}`;

const BLUR = /* glsl */ `
${HEAD}
uniform sampler2D tColor;
uniform vec2 uDir;
void main() {
  vec3 c = texture(tColor, vUv).rgb * 0.227;
  c += (texture(tColor, vUv + uDir * 1.385).rgb + texture(tColor, vUv - uDir * 1.385).rgb) * 0.316;
  c += (texture(tColor, vUv + uDir * 3.23).rgb + texture(tColor, vUv - uDir * 3.23).rgb) * 0.0703;
  outColor = vec4(c, 1.0);
}`;

const FINAL = /* glsl */ `
${HEAD}
uniform sampler2D tColor, tBloom, tRays;
uniform float uTime, uDread, uFade, uRays, uLens, uAspect, uExposure, uBeacon;
uniform vec2 uBeaconPos, uRes;

vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }

// бочкообразная дисторсия объектива
vec2 lens(vec2 uv, float k) {
  vec2 c = uv - 0.5;
  c.x *= uAspect;
  float r2 = dot(c, c);
  float maxR2 = 0.25 * (uAspect * uAspect + 1.0);
  c *= (1.0 + k * r2) / (1.0 + k * maxR2);
  c.x /= uAspect;
  return c + 0.5;
}

void main() {
  float k = (0.11 + uDread * 0.05) * uLens / max(1.0, uAspect * 0.8);
  vec2 uv = lens(vUv, k);
  vec2 dc = uv - 0.5;
  float ca = (0.0022 + uDread * 0.005) * uLens;
  vec2 off = dc * dot(dc, dc) * ca * 7.0;
  vec3 col;
  col.r = texture(tColor, uv + off).r;
  col.g = texture(tColor, uv).g;
  col.b = texture(tColor, uv - off).b;
  // мягкость по краям кадра
  float edge = smoothstep(0.12, 0.5, dot(dc, dc)) * uLens;
  if (edge > 0.01) {
    vec2 t = 2.5 / uRes;
    vec3 soft = (texture(tColor, uv + t).rgb + texture(tColor, uv - t).rgb +
                 texture(tColor, uv + vec2(t.x, -t.y)).rgb + texture(tColor, uv - vec2(t.x, -t.y)).rgb) * 0.25;
    col = mix(col, soft, edge);
  }
  col += texture(tBloom, uv).rgb * 0.75;
  col += texture(tRays, uv).rgb * uRays * 0.42;
  // мигающий маяк вышки пробивается сквозь туман
  vec2 bd = (uv - uBeaconPos) * vec2(uAspect, 1.0);
  col += vec3(1.0, 0.04, 0.02) * uBeacon * (exp(-dot(bd, bd) * 90000.0) * 1.2 + exp(-dot(bd, bd) * 2500.0) * 0.12);

  col = aces(col * uExposure);
  // холодные тени, чуть выгоревшие света
  float l = dot(col, vec3(0.299, 0.587, 0.114));
  col = mix(vec3(l), col, 1.0 - uDread * 0.35);
  col = pow(col, vec3(1.0 / 2.2));
  col += vec3(0.000, 0.004, 0.009) * (1.0 - l);
  // виньетка
  vec2 vv = (vUv - 0.5) * vec2(1.0, 0.92);
  float pulse = 1.0 + 0.12 * uDread * pow(0.5 + 0.5 * sin(uTime * (5.0 + uDread * 4.0)), 4.0);
  col *= mix(1.0, smoothstep(0.82, 0.22, length(vv) * pulse * (1.0 + uDread * 0.25)), 0.92);
  // плёночное зерно
  float g = hash(vUv * uRes * 0.5 + fract(uTime) * 91.7) - 0.5;
  col += g * (0.05 + uDread * 0.035) * (1.0 - l * 0.7);
  outColor = vec4(col * (1.0 - uFade), 1.0);
}`;

export class PostFX {
  private renderer: THREE.WebGLRenderer;
  private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  private fsScene = new THREE.Scene();
  sceneRT!: THREE.WebGLRenderTarget;
  private volRT!: THREE.WebGLRenderTarget;
  private compRT!: THREE.WebGLRenderTarget;
  private maskRT!: THREE.WebGLRenderTarget;
  private raysRT!: THREE.WebGLRenderTarget;
  private bloomA!: THREE.WebGLRenderTarget;
  private bloomB!: THREE.WebGLRenderTarget;
  volumetric: THREE.ShaderMaterial;
  final: THREE.ShaderMaterial;
  private composite: THREE.ShaderMaterial;
  private mask: THREE.ShaderMaterial;
  private radial: THREE.ShaderMaterial;
  private bright: THREE.ShaderMaterial;
  private blur: THREE.ShaderMaterial;
  private volScale = 0.5;
  private samples = 4;

  constructor(renderer: THREE.WebGLRenderer) {
    this.renderer = renderer;
    this.fsScene.add(this.quad);
    const mat = (frag: string, uniforms: Record<string, unknown>, defines?: Record<string, number>) =>
      new THREE.ShaderMaterial({
        glslVersion: THREE.GLSL3,
        vertexShader: VERT,
        fragmentShader: frag,
        uniforms: Object.fromEntries(Object.entries(uniforms).map(([k, v]) => [k, { value: v }])),
        ...(defines ? { defines } : {}),
        depthTest: false,
        depthWrite: false,
      });
    this.volumetric = mat(
      VOLUMETRIC,
      {
        tDepth: null,
        uInvViewProj: new THREE.Matrix4(),
        uCam: new THREE.Vector3(),
        uTime: 0,
        uDensity: 0.019,
        uGroundY: 0,
        uMoonDir: new THREE.Vector3(),
        uMoonColor: new THREE.Color(),
        uAmbient: new THREE.Color(),
        tMoonShadow: null,
        tFlashShadow: null,
        uMoonMat: new THREE.Matrix4(),
        uFlashMat: new THREE.Matrix4(),
        uFlashPos: new THREE.Vector3(),
        uFlashDir: new THREE.Vector3(),
        uFlashColor: new THREE.Color(),
        uFlashCos: 0.9,
        uFlashCosInner: 0.96,
        uFlashOn: 0,
      },
      { STEPS: 36 },
    );
    this.composite = mat(COMPOSITE, { tScene: null, tVol: null, uTexel: new THREE.Vector2() });
    this.mask = mat(MASK, { tDepth: null, tColor: null, uSun: new THREE.Vector2(), uAspect: 1 });
    this.radial = mat(RADIAL, { tMask: null, uSun: this.mask.uniforms.uSun.value });
    this.bright = mat(BRIGHT, { tColor: null, uTexel: new THREE.Vector2() });
    this.blur = mat(BLUR, { tColor: null, uDir: new THREE.Vector2() });
    this.final = mat(FINAL, {
      tColor: null,
      tBloom: null,
      tRays: null,
      uTime: 0,
      uDread: 0,
      uFade: 1,
      uRays: 0,
      uLens: 1,
      uAspect: 1,
      uExposure: 1.25,
      uBeacon: 0,
      uBeaconPos: new THREE.Vector2(-5, -5),
      uRes: new THREE.Vector2(1, 1),
    });
  }

  setQuality(steps: number, volScale: number, samples: number) {
    this.volScale = volScale;
    this.samples = samples;
    this.volumetric.defines!.STEPS = steps;
    this.volumetric.needsUpdate = true;
  }

  setSize(w: number, h: number) {
    [this.sceneRT, this.volRT, this.compRT, this.maskRT, this.raysRT, this.bloomA, this.bloomB].forEach((t) =>
      t?.dispose(),
    );
    const rt = (sw: number, sh: number, extra: THREE.RenderTargetOptions = {}) =>
      new THREE.WebGLRenderTarget(Math.max(2, sw | 0), Math.max(2, sh | 0), {
        type: THREE.HalfFloatType,
        depthBuffer: false,
        ...extra,
      });
    this.sceneRT = rt(w, h, {
      depthBuffer: true,
      samples: this.samples,
      depthTexture: new THREE.DepthTexture(w, h, THREE.UnsignedIntType),
    });
    this.volRT = rt(w * this.volScale, h * this.volScale);
    this.compRT = rt(w, h);
    this.maskRT = rt(w / 4, h / 4);
    this.raysRT = rt(w / 3, h / 3);
    this.bloomA = rt(w / 4, h / 4);
    this.bloomB = rt(w / 4, h / 4);
    this.composite.uniforms.uTexel.value.set(1 / this.volRT.width, 1 / this.volRT.height);
    this.bright.uniforms.uTexel.value.set(1 / w, 1 / h);
    this.final.uniforms.uAspect.value = w / h;
    this.final.uniforms.uRes.value.set(w, h);
    this.mask.uniforms.uAspect.value = w / h;
  }

  private pass(m: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null) {
    this.quad.material = m;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.fsScene, this.cam);
  }

  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera, moonScreen: THREE.Vector2, moonVisible: number, afterScene?: () => void) {
    const r = this.renderer;
    r.setRenderTarget(this.sceneRT);
    r.render(scene, camera);
    afterScene?.(); // карты теней уже обновлены
    const depth = this.sceneRT.depthTexture;
    const u = this.volumetric.uniforms;
    u.tDepth.value = depth;
    u.uInvViewProj.value.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse);
    u.uCam.value.setFromMatrixPosition(camera.matrixWorld);
    this.pass(this.volumetric, this.volRT);
    this.composite.uniforms.tScene.value = this.sceneRT.texture;
    this.composite.uniforms.tVol.value = this.volRT.texture;
    this.pass(this.composite, this.compRT);

    this.final.uniforms.uRays.value = moonVisible;
    if (moonVisible > 0.001) {
      this.mask.uniforms.uSun.value.copy(moonScreen);
      this.mask.uniforms.tDepth.value = depth;
      this.mask.uniforms.tColor.value = this.compRT.texture;
      this.pass(this.mask, this.maskRT);
      this.radial.uniforms.tMask.value = this.maskRT.texture;
      this.pass(this.radial, this.raysRT);
    }

    this.bright.uniforms.tColor.value = this.compRT.texture;
    this.pass(this.bright, this.bloomA);
    const bw = 1 / this.bloomA.width;
    const bh = 1 / this.bloomA.height;
    for (const s of [1, 2.5]) {
      this.blur.uniforms.tColor.value = this.bloomA.texture;
      this.blur.uniforms.uDir.value.set(bw * s, 0);
      this.pass(this.blur, this.bloomB);
      this.blur.uniforms.tColor.value = this.bloomB.texture;
      this.blur.uniforms.uDir.value.set(0, bh * s);
      this.pass(this.blur, this.bloomA);
    }

    const f = this.final.uniforms;
    f.tColor.value = this.compRT.texture;
    f.tBloom.value = this.bloomA.texture;
    f.tRays.value = this.raysRT.texture;
    this.pass(this.final, null);
  }
}
