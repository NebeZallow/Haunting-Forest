// Процедурная растительность и камни: общие геометрии и материалы для инстансинга.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { mulberry32, noise2 } from "./noise";
import type { Textures } from "./textures";

export const windUniform = { value: 0 };
export const gustUniform = { value: 1 };

/** Добавляет покачивание на ветру в материал */
function addWind(mat: THREE.Material, strength: number, heightRef: number) {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = windUniform;
    shader.uniforms.uGust = gustUniform;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nuniform float uTime;\nuniform float uGust;")
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        {
          #ifdef USE_INSTANCING
            vec3 ip = vec3(instanceMatrix[3]);
          #else
            vec3 ip = vec3(0.0);
          #endif
          float h = clamp(position.y / ${heightRef.toFixed(2)}, 0.0, 1.0);
          float ph = ip.x * 0.13 + ip.z * 0.17;
          float s = sin(uTime * 1.1 + ph) + 0.4 * sin(uTime * 2.7 + ph * 2.3 + position.y);
          float f = sin(uTime * 5.0 + position.x * 3.0 + position.z * 4.0) * 0.12;
          transformed.x += (s + f) * ${strength.toFixed(3)} * h * h * uGust;
          transformed.z += (s * 0.6 + f) * ${strength.toFixed(3)} * h * h * uGust;
        }`,
      );
  };
  mat.customProgramCacheKey = () => `wind_${strength}_${heightRef}`;
}

function quad(
  p0: THREE.Vector3,
  p1: THREE.Vector3,
  p2: THREE.Vector3,
  p3: THREE.Vector3,
  normal: THREE.Vector3,
): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  const pos = [p0, p1, p2, p3].flatMap((p) => [p.x, p.y, p.z]);
  const n = normal.clone().normalize();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute([0, 0, 0, 0].flatMap(() => [n.x, n.y, n.z]), 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return g;
}

/** Карточка листвы с центром c и осями a (вдоль u) и b (вдоль v) */
function card(c: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3, n: THREE.Vector3) {
  return quad(
    c.clone().sub(a).sub(b),
    c.clone().add(a).sub(b),
    c.clone().add(a).add(b),
    c.clone().sub(a).add(b),
    n,
  );
}

function limb(from: THREE.Vector3, to: THREE.Vector3, r0: number, r1: number, seg = 6) {
  const dir = to.clone().sub(from);
  const len = dir.length();
  const g = new THREE.CylinderGeometry(r1, r0, len, seg, 1, true);
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setY(i, uv.getY(i) * Math.max(1, len / 2.5));
  g.translate(0, len / 2, 0);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()));
  g.translate(from.x, from.y, from.z);
  return g;
}

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

function pine(seed: number, lod: number) {
  const r = mulberry32(seed);
  const H = 15;
  const trunk = mergeGeometries([
    limb(v(0, -0.4, 0), v(0, 0.5, 0), 0.46, 0.3, lod ? 5 : 9),
    limb(v(0, 0.5, 0), v(0, H, 0), 0.3, 0.03, lod ? 5 : 8),
    ...(lod
      ? []
      : Array.from({ length: 7 }, () => {
          // сухие сучки внизу ствола
          const y = 1.1 + r() * 2.8;
          const a = r() * 6.28;
          return limb(v(0, y, 0), v(Math.cos(a) * (0.6 + r()), y + r() * 0.3, Math.sin(a) * (0.6 + r())), 0.04, 0.008, 4);
        })),
  ])!;
  const cards: THREE.BufferGeometry[] = [];
  const whorls = lod ? 8 : 19;
  const start = 3 + r() * 1.5;
  for (let i = 0; i < whorls; i++) {
    const t = i / (whorls - 1);
    const y = start + (H - start - 0.3) * t;
    const len = (3.3 * Math.pow(1 - t, 0.75) + 0.55) * (0.8 + r() * 0.35);
    const n = lod ? 4 : 6;
    const off = r() * 6.28;
    for (let k = 0; k < n; k++) {
      const a = off + (k / n) * Math.PI * 2 + (r() - 0.5) * 0.5;
      const dir = v(Math.cos(a), 0, Math.sin(a));
      const side = v(-dir.z, 0, dir.x);
      const droop = 0.22 + r() * 0.3;
      const along = v(dir.x, -droop, dir.z).multiplyScalar(len / 2);
      const c = v(0, y + r() * 0.4, 0).add(along);
      const w = side.multiplyScalar(len * (lod ? 0.55 : 0.4));
      w.y += (r() - 0.5) * len * 0.25;
      cards.push(card(c, along, w, v(dir.x * 0.6, 1, dir.z * 0.6)));
    }
  }
  // макушка
  for (let k = 0; k < 2; k++) {
    const side = k ? v(0.55, 0, 0) : v(0, 0, 0.55);
    cards.push(card(v(0, H - 0.2, 0), v(0, 1.1, 0), side, v(0, 1, 0.3)));
  }
  return { trunk, foliage: mergeGeometries(cards)! };
}

function deadTree(seed: number) {
  const r = mulberry32(seed);
  const parts: THREE.BufferGeometry[] = [];
  const grow = (from: THREE.Vector3, dir: THREE.Vector3, len: number, rad: number, depth: number) => {
    const to = from.clone().addScaledVector(dir, len);
    parts.push(limb(from, to, rad, rad * 0.6, depth > 1 ? 7 : 4));
    if (depth <= 0) return;
    const n = 2 + (r() < 0.5 ? 1 : 0);
    for (let i = 0; i < n; i++) {
      const d = dir
        .clone()
        .add(v((r() - 0.5) * 1.8, (r() - 0.25) * 0.9, (r() - 0.5) * 1.8))
        .normalize();
      const at = i === 0 ? to : from.clone().lerp(to, 0.45 + r() * 0.5);
      grow(at, d, len * (0.6 + r() * 0.2), rad * 0.45, depth - 1);
    }
  };
  grow(v(0, -0.3, 0), v(0.05, 1, 0).normalize(), 3.8, 0.36, 3);
  return mergeGeometries(parts)!;
}

function birch(seed: number) {
  const r = mulberry32(seed);
  const parts: THREE.BufferGeometry[] = [];
  const cards: THREE.BufferGeometry[] = [];
  const bend = (r() - 0.5) * 0.8;
  parts.push(limb(v(0, -0.3, 0), v(bend * 0.4, 4, 0), 0.19, 0.14, 8));
  parts.push(limb(v(bend * 0.4, 4, 0), v(bend, 10, 0.1), 0.14, 0.03, 7));
  for (let i = 0; i < 10; i++) {
    const y = 4 + r() * 5.5;
    const a = r() * 6.28;
    const from = v(bend * (y / 10), y, 0);
    const to = from.clone().add(v(Math.cos(a) * (1 + r()), 0.4 + r() * 0.9, Math.sin(a) * (1 + r())));
    parts.push(limb(from, to, 0.05, 0.01, 4));
    for (let k = 0; k < 3; k++) {
      const c = to.clone().add(v((r() - 0.5) * 1.4, (r() - 0.6) * 1.2, (r() - 0.5) * 1.4));
      const ang = r() * 6.28;
      cards.push(card(c, v(Math.cos(ang) * 0.75, 0, Math.sin(ang) * 0.75), v(0, 0.75, (r() - 0.5) * 0.5), v(0, 1, 0.2)));
    }
  }
  return { trunk: mergeGeometries(parts)!, foliage: mergeGeometries(cards)! };
}

function rock(seed: number) {
  const g = new THREE.IcosahedronGeometry(1, 3);
  const p = g.attributes.position;
  const t = v(0, 0, 0);
  for (let i = 0; i < p.count; i++) {
    t.fromBufferAttribute(p, i);
    const n =
      noise2(t.x * 1.7 + t.z, t.y * 1.7, seed) * 0.35 + noise2(t.x * 4, t.y * 4 + t.z * 3, seed + 3) * 0.12;
    t.multiplyScalar(1 + n);
    t.y *= 0.65;
    p.setXYZ(i, t.x, t.y, t.z);
  }
  g.computeVertexNormals();
  return g;
}

function tuft(w: number, h: number) {
  const list: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI;
    list.push(card(v(0, h / 2 - 0.03, 0), v(Math.cos(a) * w, 0, Math.sin(a) * w), v(0, h / 2, 0), v(0, 1, 0)));
  }
  return mergeGeometries(list)!;
}

function fernGeo() {
  const list: THREE.BufferGeometry[] = [];
  const r = mulberry32(11);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + r() * 0.4;
    const len = 0.7 + r() * 0.35;
    const g = new THREE.PlaneGeometry(0.34, len, 1, 5);
    const p = g.attributes.position;
    for (let k = 0; k < p.count; k++) {
      const t = p.getY(k) / len + 0.5;
      p.setXYZ(k, p.getX(k), Math.sin(t * 2.2) * 0.42 - t * t * 0.08, t * len * 0.95);
    }
    g.computeVertexNormals();
    const n = g.attributes.normal;
    for (let k = 0; k < n.count; k++) n.setXYZ(k, 0, 1, 0);
    g.rotateY(a);
    list.push(g);
  }
  return mergeGeometries(list)!;
}

function bush() {
  const r = mulberry32(5);
  const list: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 12; i++) {
    const a = r() * 6.28;
    const c = v((r() - 0.5) * 1.1, 0.25 + r() * 0.65, (r() - 0.5) * 1.1);
    list.push(card(c, v(Math.cos(a) * 0.45, 0, Math.sin(a) * 0.45), v(0, 0.45, (r() - 0.5) * 0.4), v(0, 1, 0)));
  }
  return mergeGeometries(list)!;
}

export type Flora = ReturnType<typeof createFlora>;

export function createFlora(tex: Textures) {
  const foliageMat = (map: THREE.Texture, wind: number, href: number, color = 0xffffff) => {
    const m = new THREE.MeshLambertMaterial({ map, alphaTest: 0.38, side: THREE.DoubleSide, color });
    addWind(m, wind, href);
    return m;
  };
  const barkMat = new THREE.MeshStandardMaterial({ map: tex.bark, roughness: 0.95 });
  const birchMat = new THREE.MeshStandardMaterial({ map: tex.birch, roughness: 0.85 });
  const deadMat = new THREE.MeshStandardMaterial({ map: tex.bark, roughness: 1, color: 0xb8aca0 });
  const rockMat = new THREE.MeshStandardMaterial({ map: tex.rock, roughness: 0.92, color: 0x86827a });
  addWind(barkMat, 0.1, 15);

  const log = mergeGeometries([
    limb(v(-2.2, 0.22, 0), v(2.2, 0.28, 0.2), 0.34, 0.27, 10),
    new THREE.CircleGeometry(0.34, 10).rotateY(-Math.PI / 2).translate(-2.2, 0.22, 0),
    new THREE.CircleGeometry(0.27, 10).rotateY(Math.PI / 2).translate(2.2, 0.28, 0.2),
    limb(v(0.6, 0.3, 0), v(1.1, 1.1, 0.4), 0.09, 0.02, 5),
  ])!;
  const stump = mergeGeometries([
    new THREE.CylinderGeometry(0.34, 0.48, 0.7, 11, 1, true).translate(0, 0.2, 0),
    new THREE.CircleGeometry(0.34, 11).rotateX(-Math.PI / 2).translate(0, 0.55, 0),
  ])!;

  const pineFoliage = foliageMat(tex.needles, 0.22, 15, 0xc4d6c8);
  const under = {
    grass: foliageMat(tex.grass, 0.09, 0.5),
    fern: foliageMat(tex.fern, 0.05, 0.5),
    bush: foliageMat(tex.bushLeaves, 0.06, 1),
  };
  // подлесок чуть светлее, чтобы читался в луче фонаря, а не превращался в чёрные пятна
  Object.values(under).forEach((m) => m.color.setScalar(1.9));
  return {
    pineA: pine(21, 0),
    pineB: pine(77, 0),
    pineFar: pine(21, 1),
    birch: birch(9),
    dead: deadTree(4),
    dead2: deadTree(12),
    rock: rock(2),
    rock2: rock(8),
    grass: tuft(0.38, 0.52),
    fern: fernGeo(),
    bush: bush(),
    log,
    stump,
    mats: {
      bark: barkMat,
      birch: birchMat,
      dead: deadMat,
      rock: rockMat,
      pine: pineFoliage,
      birchLeaf: foliageMat(tex.birchLeaves, 0.3, 10),
      ...under,
    },
  };
}
