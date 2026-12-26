// Потоковая процедурная генерация леса по чанкам.
import * as THREE from "three";
import type { Flora } from "./flora";
import type { Textures } from "./textures";
import { hash2, mulberry32, noise2, smooth } from "./noise";
import { biome, heightAt, inClearing, roadDist, trailDist, WATER_Y } from "./terrain";

export const CHUNK = 48;
const SEG = 32;

export type Collider = { x: number; z: number; r: number };

type Chunk = {
  cx: number;
  cz: number;
  group: THREE.Group;
  near: THREE.Object3D[];
  far: THREE.Object3D[];
  detail: THREE.Object3D[];
  colliders: Collider[];
  geos: THREE.BufferGeometry[];
};

/** Бесшовная карта нормалей с рябью для болотной воды */
function rippleNormals() {
  const n = 128;
  const data = new Uint8Array(n * n * 4);
  const h = (x: number, y: number) => {
    const u = (x / n) * Math.PI * 2;
    const v = (y / n) * Math.PI * 2;
    return Math.sin(u * 3 + v * 2) + Math.sin(v * 5 - u) * 0.6 + Math.sin(u * 7 + v * 6) * 0.3;
  };
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const nv = new THREE.Vector3((h(x - 1, y) - h(x + 1, y)) * 1.2, (h(x, y - 1) - h(x, y + 1)) * 1.2, 1).normalize();
      data.set([nv.x * 127 + 128, nv.y * 127 + 128, nv.z * 127 + 128, 255], (y * n + x) * 4);
    }
  const t = new THREE.DataTexture(data, n, n);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(7, 7);
  t.magFilter = t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

const M = new THREE.Matrix4();
const Q = new THREE.Quaternion();
const E = new THREE.Euler();
const P = new THREE.Vector3();
const S = new THREE.Vector3();
const C = new THREE.Color();

type Inst = { m: THREE.Matrix4; c: number };

export class ChunkManager {
  chunks = new Map<string, Chunk>();
  private queue: [number, number][] = [];
  private groundMat: THREE.MeshStandardMaterial;
  private ripples = rippleNormals();
  private waterMat = new THREE.MeshStandardMaterial({
    normalMap: this.ripples,
    normalScale: new THREE.Vector2(0.18, 0.18),
    color: 0x0b0d0e,
    roughness: 0.12,
    metalness: 0.55,
    transparent: true,
    opacity: 0.9,
  });
  private last = "";
  radius = 3;
  detailDensity = 1;
  private scene: THREE.Scene;
  private flora: Flora;

  constructor(scene: THREE.Scene, flora: Flora, tex: Textures) {
    this.scene = scene;
    this.flora = flora;
    // скользящее отражение багрового неба
    this.waterMat.onBeforeCompile = (s) => {
      s.fragmentShader = s.fragmentShader.replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
        totalEmissiveRadiance += vec3(0.16, 0.028, 0.02) * pow(1.0 - abs(dot(normal, normalize(vViewPosition))), 4.0);`,
      );
    };
    this.groundMat = new THREE.MeshStandardMaterial({ map: tex.ground, vertexColors: true, roughness: 0.97 });
  }

  update(px: number, pz: number, budget = 1) {
    const cx = Math.floor(px / CHUNK);
    const cz = Math.floor(pz / CHUNK);
    const key = `${cx},${cz}`;
    if (key !== this.last) {
      this.last = key;
      this.queue = [];
      for (let dx = -this.radius; dx <= this.radius; dx++)
        for (let dz = -this.radius; dz <= this.radius; dz++)
          if (!this.chunks.has(`${cx + dx},${cz + dz}`)) this.queue.push([cx + dx, cz + dz]);
      this.queue.sort((a, b) => Math.hypot(a[0] - cx, a[1] - cz) - Math.hypot(b[0] - cx, b[1] - cz));
      for (const [k, ch] of this.chunks) {
        const ring = Math.max(Math.abs(ch.cx - cx), Math.abs(ch.cz - cz));
        if (ring > this.radius + 1) {
          this.dispose(ch);
          this.chunks.delete(k);
        } else this.applyLod(ch, ring);
      }
    }
    for (let i = 0; i < budget && this.queue.length; i++) {
      const [x, z] = this.queue.shift()!;
      const ch = this.build(x, z);
      this.chunks.set(`${x},${z}`, ch);
      this.applyLod(ch, Math.max(Math.abs(x - cx), Math.abs(z - cz)));
    }
    return this.queue.length;
  }

  animate(time: number) {
    this.ripples.offset.set(time * 0.012, time * 0.007);
  }

  clear() {
    this.chunks.forEach((c) => this.dispose(c));
    this.chunks.clear();
    this.last = "";
  }

  private applyLod(ch: Chunk, ring: number) {
    ch.near.forEach((o) => (o.visible = ring <= 1));
    ch.far.forEach((o) => (o.visible = ring > 1));
    ch.detail.forEach((o) => (o.visible = ring <= 1));
    ch.group.visible = ring <= this.radius;
  }

  collidersNear(x: number, z: number): Collider[] {
    const cx = Math.floor(x / CHUNK);
    const cz = Math.floor(z / CHUNK);
    const out: Collider[] = [];
    for (let dx = -1; dx <= 1; dx++)
      for (let dz = -1; dz <= 1; dz++) {
        const ch = this.chunks.get(`${cx + dx},${cz + dz}`);
        if (ch) out.push(...ch.colliders);
      }
    return out;
  }

  private dispose(ch: Chunk) {
    this.scene.remove(ch.group);
    ch.geos.forEach((g) => g.dispose());
    ch.group.traverse((o) => {
      if (o instanceof THREE.InstancedMesh) o.dispose();
    });
  }

  private build(cx: number, cz: number): Chunk {
    const ox = cx * CHUNK;
    const oz = cz * CHUNK;
    const group = new THREE.Group();
    const ch: Chunk = { cx, cz, group, near: [], far: [], detail: [], colliders: [], geos: [] };

    // ---------- рельеф ----------
    const geo = new THREE.PlaneGeometry(CHUNK, CHUNK, SEG, SEG);
    geo.rotateX(-Math.PI / 2);
    geo.translate(ox + CHUNK / 2, 0, oz + CHUNK / 2);
    const pos = geo.attributes.position;
    const nor = geo.attributes.normal;
    const uv = geo.attributes.uv;
    const col = new Float32Array(pos.count * 3);
    let hasWater = false;
    // высоты считаются один раз на сетке (с рамкой в одну ячейку для нормалей)
    const cell = CHUNK / SEG;
    const W = SEG + 3;
    const grid = new Float32Array(W * W);
    for (let gz = 0; gz < W; gz++)
      for (let gx = 0; gx < W; gx++) grid[gz * W + gx] = heightAt(ox + (gx - 1) * cell, oz + (gz - 1) * cell);
    const heightIn = (x: number, z: number) => {
      const fx = Math.min(SEG + 0.999, Math.max(0, (x - ox) / cell + 1));
      const fz = Math.min(SEG + 0.999, Math.max(0, (z - oz) / cell + 1));
      const ix = Math.floor(fx);
      const iz = Math.floor(fz);
      const i = iz * W + ix;
      const top = grid[i] + (grid[i + 1] - grid[i]) * (fx - ix);
      const bot = grid[i + W] + (grid[i + W + 1] - grid[i + W]) * (fx - ix);
      return top + (bot - top) * (fz - iz);
    };
    const color = new THREE.Color();
    const tmp = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const gi = (Math.round((z - oz) / cell) + 1) * W + Math.round((x - ox) / cell) + 1;
      const h = grid[gi];
      pos.setY(i, h);
      if (h < WATER_Y) hasWater = true;
      const n = P.set(grid[gi - 1] - grid[gi + 1], 2 * cell, grid[gi - W] - grid[gi + W]).normalize();
      nor.setXYZ(i, n.x, n.y, n.z);
      uv.setXY(i, x / 6.5, z / 6.5);

      const bi = biome(x, z);
      const patch = noise2(x * 0.13, z * 0.13, 55);
      color.set(0x4a3f2a); // хвойная подстилка
      color.lerp(tmp.set(0x2f4022), smooth(0.0, 0.55, patch)); // мох
      color.lerp(tmp.set(0x655331), bi.birch * 0.8);
      color.lerp(tmp.set(0x3c5028), bi.meadow * 0.8);
      color.lerp(tmp.set(0x534638), bi.dead * 0.7);
      color.lerp(tmp.set(0x1d241a), bi.swamp);
      color.lerp(tmp.set(0x5a5852), Math.max(bi.rocky * smooth(-0.2, 0.3, patch), smooth(0.86, 0.66, n.y)));
      color.lerp(tmp.set(0x75624a), smooth(2.0, 0.6, trailDist(x, z) + patch * 0.6));
      color.lerp(tmp.set(0x5e564c), smooth(4.2, 2.6, roadDist(x, z)));
      color.multiplyScalar(1.45);
      col.set([color.r, color.g, color.b], i * 3);
    }
    geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
    geo.computeBoundingSphere();
    const ground = new THREE.Mesh(geo, this.groundMat);
    ground.receiveShadow = true;
    ground.castShadow = true;
    group.add(ground);
    ch.geos.push(geo);

    if (hasWater) {
      const wg = new THREE.PlaneGeometry(CHUNK, CHUNK);
      wg.rotateX(-Math.PI / 2);
      wg.translate(ox + CHUNK / 2, WATER_Y, oz + CHUNK / 2);
      const water = new THREE.Mesh(wg, this.waterMat);
      water.receiveShadow = true;
      group.add(water);
      ch.geos.push(wg);
    }

    // ---------- растительность ----------
    const lists: Record<string, Inst[]> = {};
    const put = (
      key: string,
      x: number,
      y: number,
      z: number,
      s: number,
      sy = s,
      rotY = 0,
      tiltX = 0,
      tiltZ = 0,
      c = 0xffffff,
    ) => {
      M.compose(P.set(x, y, z), Q.setFromEuler(E.set(tiltX, rotY, tiltZ)), S.set(s, sy, s));
      (lists[key] ||= []).push({ m: M.clone(), c });
    };
    const rnd = mulberry32(Math.floor(hash2(cx, cz, 777) * 1e9));

    const blocked = (x: number, z: number, trailPad: number, pad: number) =>
      roadDist(x, z) < 5 || trailDist(x, z) < trailPad || inClearing(x, z, pad);

    // деревья
    const step = 4.3;
    for (let gx = 0; gx < CHUNK / step - 0.5; gx++)
      for (let gz = 0; gz < CHUNK / step - 0.5; gz++) {
        const x = ox + (gx + 0.1 + rnd() * 0.9) * step;
        const z = oz + (gz + 0.1 + rnd() * 0.9) * step;
        const roll = rnd();
        const kind = rnd();
        const s = 0.65 + rnd() * 0.75;
        const rot = rnd() * 6.28;
        const tx = (rnd() - 0.5) * 0.08;
        const tz = (rnd() - 0.5) * 0.08;
        if (blocked(x, z, 2.4, 1.5)) continue;
        const bi = biome(x, z);
        const h = heightIn(x, z);
        const thick = noise2(x * 0.05, z * 0.05, 66);
        let density = 0.62 + thick * 0.3;
        density *= 1 - bi.meadow * 0.9;
        density *= 1 - bi.rocky * 0.55;
        density *= 1 - bi.swamp * 0.6;
        if (roll > density) continue;
        const tint = [0xffffff, 0xd8d4c4, 0xbccabc][Math.floor(rnd() * 3)];
        let radius = 0.36;
        if (h < WATER_Y - 0.1 || kind < bi.dead * 0.85 || kind < bi.swamp * 0.9) {
          put(rnd() < 0.5 ? "dead" : "dead2", x, h, z, s, s * 1.1, rot, tx * 2, tz * 2);
        } else if (rnd() < bi.birch * 0.95) {
          put("birch", x, h, z, s, s * (0.9 + rnd() * 0.3), rot, tx, tz, tint);
          radius = 0.24;
        } else {
          put(rnd() < 0.5 ? "pineA" : "pineB", x, h, z, s, s * (0.85 + rnd() * 0.4), rot, tx * 0.6, tz * 0.6, tint);
        }
        ch.colliders.push({ x, z, r: radius * s });
      }

    // камни, брёвна, пни, кусты, папоротники
    const scatter = (count: number, fn: (x: number, z: number, h: number, bi: ReturnType<typeof biome>) => void) => {
      for (let i = 0; i < count; i++) {
        const x = ox + rnd() * CHUNK;
        const z = oz + rnd() * CHUNK;
        fn(x, z, heightIn(x, z), biome(x, z));
      }
    };
    scatter(46, (x, z, h, bi) => {
      if (rnd() > 0.1 + bi.rocky * 0.9 || blocked(x, z, 1.9, 0)) return;
      const big = rnd() < 0.06 + bi.rocky * 0.16;
      const s = big ? 1.2 + rnd() * 1.8 : 0.18 + rnd() * 0.55;
      put(rnd() < 0.5 ? "rock" : "rock2", x, h + s * 0.12, z, s, s * (0.7 + rnd() * 0.8), rnd() * 6, rnd() * 0.3, rnd() * 0.3);
      if (s > 0.55) ch.colliders.push({ x, z, r: s * 0.92 });
    });
    scatter(7, (x, z, h, bi) => {
      if (rnd() > 0.35 + bi.dead * 0.6 || blocked(x, z, 3, 1)) return;
      const rot = rnd() * 6.28;
      put("log", x, h, z, 1, 1, rot, 0, 0);
      for (const t of [-1.6, -0.8, 0, 0.8, 1.6]) ch.colliders.push({ x: x + Math.cos(rot) * t, z: z - Math.sin(rot) * t, r: 0.42 });
    });
    scatter(8, (x, z, h) => {
      if (rnd() > 0.5 || blocked(x, z, 2, 1) || h < WATER_Y) return;
      put("stump", x, h, z, 0.6 + rnd() * 0.6, 0.6 + rnd(), rnd() * 6);
      ch.colliders.push({ x, z, r: 0.34 });
    });
    scatter(60, (x, z, h, bi) => {
      if (rnd() > 0.55 - bi.rocky * 0.3 || h < WATER_Y || blocked(x, z, 1.8, 0)) return;
      put("bush", x, h, z, 0.5 + rnd() * 0.9, 0.5 + rnd() * 0.8, rnd() * 6, 0, 0, rnd() < 0.2 ? 0xd9b77a : 0xffffff);
    });
    scatter(Math.round(320 * this.detailDensity), (x, z, h, bi) => {
      if (h < WATER_Y || bi.rocky > 0.6 || blocked(x, z, 1.4, -2)) return;
      if (noise2(x * 0.09, z * 0.09, 31) < -0.05) return;
      put("fern", x, h, z, 0.45 + rnd() * 0.75, 0.45 + rnd() * 0.6, rnd() * 6);
    });
    scatter(Math.round(1500 * this.detailDensity), (x, z, h, bi) => {
      if (h < WATER_Y - 0.25 || roadDist(x, z) < 3 || trailDist(x, z) < 0.9) return;
      if (rnd() > 0.35 + bi.meadow + bi.swamp * 0.5 - bi.rocky * 0.3) return;
      const s = 0.5 + rnd() * 0.8 + bi.meadow * 0.4 + bi.swamp * 0.5;
      put("grass", x, h, z, s, s, rnd() * 6, 0, 0, rnd() < 0.25 ? 0xd0b890 : 0xffffff);
    });

    const f = this.flora;
    const make = (
      list: Inst[] | undefined,
      g: THREE.BufferGeometry,
      mat: THREE.Material,
      cast: boolean,
      bucket?: THREE.Object3D[],
    ) => {
      if (!list?.length) return;
      const mesh = new THREE.InstancedMesh(g, mat, list.length);
      list.forEach((it, i) => {
        mesh.setMatrixAt(i, it.m);
        mesh.setColorAt(i, C.set(it.c));
      });
      mesh.castShadow = cast;
      mesh.receiveShadow = true;
      mesh.computeBoundingSphere();
      group.add(mesh);
      bucket?.push(mesh);
    };

    // сосны: детальная модель вблизи, упрощённая вдали
    for (const [key, model] of [
      ["pineA", f.pineA],
      ["pineB", f.pineB],
    ] as const) {
      make(lists[key], model.trunk, f.mats.bark, true, ch.near);
      make(lists[key], model.foliage, f.mats.pine, true, ch.near);
    }
    const allPines = [...(lists.pineA || []), ...(lists.pineB || [])];
    make(allPines, f.pineFar.trunk, f.mats.bark, false, ch.far);
    make(allPines, f.pineFar.foliage, f.mats.pine, false, ch.far);
    make(lists.birch, f.birch.trunk, f.mats.birch, true);
    make(lists.birch, f.birch.foliage, f.mats.birchLeaf, true);
    make(lists.dead, f.dead, f.mats.dead, true);
    make(lists.dead2, f.dead2, f.mats.dead, true);
    make(lists.rock, f.rock, f.mats.rock, true);
    make(lists.rock2, f.rock2, f.mats.rock, true);
    make(lists.log, f.log, f.mats.dead, true);
    make(lists.stump, f.stump, f.mats.bark, true);
    make(lists.bush, f.bush, f.mats.bush, true);
    make(lists.fern, f.fern, f.mats.fern, false, ch.detail);
    make(lists.grass, f.grass, f.mats.grass, false, ch.detail);

    this.scene.add(group);
    return ch;
  }
}
