// Высота рельефа и биомы — чистые функции от мировых координат.
import { fbm, noise2, smooth, lerp } from "./noise";

export const WATER_Y = -2.25;

export const POI = {
  car: { x: -2.6, z: 7.4, r: 5 },
  camp: { x: -42, z: -62, r: 8 },
  well: { x: 48, z: -112, r: 7 },
  cabin: { x: -30, z: -172, r: 9 },
  tower: { x: 40, z: -232, r: 9 },
};

export const TRAIL: [number, number][] = [
  [0.5, 10],
  [-6, -22],
  [-25, -38],
  [-40, -58],
  [-28, -80],
  [2, -92],
  [28, -96],
  [46, -108],
  [34, -134],
  [8, -150],
  [-14, -156],
  [-29, -165],
  [-22, -192],
  [0, -214],
  [22, -224],
  [39, -228],
  [56, -200],
  [54, -168],
  [34, -100],
  [20, -60],
  [14, -28],
  [4, 2],
];

export function trailDist(x: number, z: number) {
  let best = 1e9;
  for (let i = 0; i < TRAIL.length - 1; i++) {
    const [ax, az] = TRAIL[i];
    const [bx, bz] = TRAIL[i + 1];
    const dx = bx - ax;
    const dz = bz - az;
    let t = ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz);
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const d = (x - ax - dx * t) ** 2 + (z - az - dz * t) ** 2;
    if (d < best) best = d;
  }
  return Math.sqrt(best);
}

export const roadZ = (x: number) => 8 + Math.sin(x * 0.02) * 6 * smooth(10, 60, Math.abs(x));
export const roadDist = (x: number, z: number) => Math.abs(z - roadZ(x));

export function biome(x: number, z: number) {
  const a = fbm(x * 0.009 + 3.1, z * 0.009 - 1.7, 3, 41);
  const b = fbm(x * 0.008 - 7.3, z * 0.008 + 5.9, 3, 93);
  const m = fbm(x * 0.017, z * 0.017, 2, 7);
  const s = smooth(28, 65, Math.hypot(x, z - 8)); // у старта — густой сосняк
  return {
    rocky: smooth(0.1, 0.32, a) * s,
    swamp: smooth(0.17, 0.37, -a) * s,
    dead: smooth(0.14, 0.34, b) * s,
    birch: smooth(0.12, 0.32, -b) * s,
    meadow: smooth(0.2, 0.36, m) * s,
  };
}

const low = (x: number, z: number) => fbm(x * 0.0075, z * 0.0075, 3, 1) * 13;

export function heightAt(x: number, z: number): number {
  const bi = biome(x, z);
  const l = low(x, z);
  let h = l + fbm(x * 0.032, z * 0.032, 3, 2) * 3.2 + noise2(x * 0.17, z * 0.17, 3) * 0.2;
  if (bi.rocky > 0) {
    const ridge = 1 - Math.abs(noise2(x * 0.045, z * 0.045, 8));
    h += bi.rocky * (ridge * ridge * 4.2 + noise2(x * 0.19, z * 0.19, 9) * 0.45);
  }
  if (bi.swamp > 0) {
    h = lerp(h, WATER_Y - 0.12 + fbm(x * 0.11, z * 0.11, 2, 12) * 1.5, bi.swamp);
  }
  // тропа приподнята над болотом
  const td = trailDist(x, z);
  if (td < 6 && h < WATER_Y + 0.35) h = lerp(h, WATER_Y + 0.35, smooth(6, 1.5, td));
  // дорога
  const rd = roadDist(x, z);
  if (rd < 14) h = lerp(h, Math.max(l, -1), smooth(14, 4, rd));
  // площадки под локациями
  for (const p of Object.values(POI)) {
    const d = Math.hypot(x - p.x, z - p.z);
    if (d < p.r + 10) {
      const base = Math.max(p === POI.car ? low(0, 8) : low(p.x, p.z), -1);
      h = lerp(h, base, smooth(p.r + 10, p.r - 1, d));
    }
  }
  return h;
}

export function inClearing(x: number, z: number, pad = 0) {
  for (const p of Object.values(POI)) {
    if (Math.hypot(x - p.x, z - p.z) < p.r + pad) return true;
  }
  return false;
}
