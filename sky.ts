// Ночное небо: звёзды, облака и багровая луна.
import * as THREE from "three";

export const MOON_DIR = new THREE.Vector3(0.3, 0.43, -0.85).normalize();

export function createSky() {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: { uTime: { value: 0 }, uMoon: { value: MOON_DIR } },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = position;
        vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position = p.xyww;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uMoon;
      varying vec3 vDir;
      float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
      float noise(vec3 x) {
        vec3 i = floor(x), f = fract(x);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
                   mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
      }
      float fbm(vec3 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++) { s += a * noise(p); p *= 2.1; a *= 0.5; } return s; }
      void main() {
        vec3 d = normalize(vDir);
        float up = clamp(d.y, 0.0, 1.0);
        vec3 col = mix(vec3(0.030, 0.012, 0.014), vec3(0.003, 0.004, 0.011), pow(up, 0.55));
        float m = dot(d, uMoon);
        // звёзды
        vec3 sp = d * 260.0;
        float st = step(0.9965, hash(floor(sp))) * smoothstep(0.45, 0.1, length(fract(sp) - 0.5));
        float tw = 0.7 + 0.3 * sin(uTime * 2.0 + hash(floor(sp) + 3.0) * 40.0);
        col += vec3(0.5, 0.52, 0.6) * st * tw * smoothstep(0.02, 0.3, up);
        // ореол
        float ang = acos(clamp(m, -1.0, 1.0));
        col += vec3(0.42, 0.035, 0.018) * exp(-ang * 7.0) * 0.55;
        col += vec3(0.9, 0.16, 0.06) * exp(-ang * 28.0) * 0.4;
        // диск луны
        float R = 0.047;
        if (m > 0.99) {
          vec3 r = normalize(cross(uMoon, vec3(0,1,0)));
          vec3 u = cross(r, uMoon);
          vec2 q = vec2(dot(d, r), dot(d, u)) / R;
          float l = length(q);
          if (l < 1.0) {
            vec3 n = vec3(q, sqrt(1.0 - l * l));
            float seas = fbm(n * 2.3 + 4.0);
            float craters = fbm(n * 9.0);
            vec3 surf = mix(vec3(0.34, 0.045, 0.022), vec3(1.0, 0.27, 0.12), smoothstep(0.32, 0.68, seas));
            surf *= 0.72 + craters * 0.6;
            surf *= 0.45 + 0.55 * pow(n.z, 0.45);
            surf *= 0.8 + 0.2 * smoothstep(-0.8, 0.6, q.x + q.y * 0.4);
            col = mix(col, surf * 1.7, smoothstep(1.0, 0.975, l));
          }
        }
        // рваные облака, подсвеченные луной по краям
        vec3 cp = vec3(d.x / (d.y + 0.25), d.z / (d.y + 0.25), 0.0) * 1.6 + vec3(uTime * 0.008, uTime * 0.003, 0.0);
        float cl = smoothstep(0.48, 0.82, fbm(cp + fbm(cp * 2.0) * 0.6)) * smoothstep(-0.02, 0.2, d.y);
        vec3 cloudCol = vec3(0.012, 0.007, 0.009) + vec3(0.38, 0.05, 0.025) * exp(-ang * 4.5) * (1.0 - cl * 0.7);
        col = mix(col, cloudCol, cl * 0.82);
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(400, 32, 20), mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -1;
  return { mesh, mat };
}
