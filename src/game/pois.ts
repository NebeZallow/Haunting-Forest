// Сюжетные локации: машина, лагерь, колодец, сторожка, вышка, метки на тропе.
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/examples/jsm/loaders/DRACOLoader.js";
import ferrariUrl from "../assets/ferrari.glb?url";
import type { Textures } from "./textures";
import { heightAt, POI, TRAIL } from "./terrain";
import type { Collider } from "./chunks";

export type ItemKind = "note" | "battery" | "radio" | "car" | "fire";
export type Item = {
  id: string;
  kind: ItemKind;
  label: string;
  pos: THREE.Vector3;
  mesh?: THREE.Object3D;
  taken?: boolean;
};

export type World = Awaited<ReturnType<typeof buildPois>>;

/** Загружает Ferrari (официальный демо-ассет three.js) */
async function loadFerrari(): Promise<THREE.Object3D> {
  const dracoLoader = new DRACOLoader();
  dracoLoader.setDecoderPath(new URL("draco/", document.baseURI).toString());
  const loader = new GLTFLoader();
  loader.setDRACOLoader(dracoLoader);
  return new Promise((resolve, reject) => {
    loader.load(
      ferrariUrl,
      (gltf) => {
        dracoLoader.dispose();
        resolve(gltf.scene.children[0]);
      },
      undefined,
      reject,
    );
  });
}

export async function buildPois(scene: THREE.Scene, tex: Textures) {
  const colliders: Collider[] = [];
  const items: Item[] = [];
  const std = (color: number, rough = 0.9, metal = 0, map?: THREE.Texture) =>
    new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, ...(map ? { map } : {}) });
  const wood = std(0x9a8a7a, 0.95, 0, tex.planks);
  const bark = std(0x8a7a6a, 1, 0, tex.bark);
  const stone = std(0x77726a, 0.95, 0, tex.rock);
  const dark = std(0x121212, 0.7);
  const rust = std(0x3b2a22, 0.7, 0.45, tex.rock);

  const mesh = (
    g: THREE.BufferGeometry,
    m: THREE.Material,
    parent: THREE.Object3D,
    x = 0,
    y = 0,
    z = 0,
    shadow = true,
  ) => {
    const o = new THREE.Mesh(g, m);
    o.position.set(x, y, z);
    o.castShadow = shadow;
    o.receiveShadow = true;
    parent.add(o);
    return o;
  };
  const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
  const cyl = (a: number, b: number, h: number, s = 10) => new THREE.CylinderGeometry(a, b, h, s);
  const place = (p: { x: number; z: number }) => {
    const g = new THREE.Group();
    g.position.set(p.x, heightAt(p.x, p.z), p.z);
    scene.add(g);
    return g;
  };
  const beam = (parent: THREE.Object3D, a: THREE.Vector3, b: THREE.Vector3, r: number, m: THREE.Material) => {
    const d = b.clone().sub(a);
    const o = mesh(cyl(r, r, d.length(), 6), m, parent);
    o.position.copy(a).addScaledVector(d, 0.5);
    o.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
    return o;
  };

  // ---------- заметки и батарейки ----------
  const paperMat = new THREE.MeshStandardMaterial({
    color: 0xd8cfb8,
    emissive: 0x3a352a,
    roughness: 1,
    side: THREE.DoubleSide,
  });
  const addNote = (id: string, x: number, y: number, z: number, rot = 0) => {
    const m = mesh(new THREE.PlaneGeometry(0.22, 0.3), paperMat, scene, x, y, z, false);
    m.rotation.set(-Math.PI / 2, 0, rot);
    items.push({ id, kind: "note", label: "Прочитать записку", pos: m.position.clone(), mesh: m });
  };
  const addBattery = (id: string, x: number, y: number, z: number) => {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    for (const s of [-0.04, 0.04]) {
      const b = mesh(cyl(0.032, 0.032, 0.16), std(0xc89a28, 0.35, 0.7), g, s, 0, 0, false);
      b.rotation.x = Math.PI / 2;
    }
    scene.add(g);
    items.push({ id, kind: "battery", label: "Взять батарейки", pos: g.position.clone(), mesh: g });
  };

  // ---------- машина ----------
  const car = place(POI.car);
  car.rotation.y = 0.12;
  let door = new THREE.Group();
  let headMat = new THREE.MeshBasicMaterial({ color: 0x222018 });
  let tailMat = new THREE.MeshBasicMaterial({ color: 0x220504 });
  const carInner = new THREE.Group();
  try {
    const ferrari = await loadFerrari();
    const bodyPaint = new THREE.MeshPhysicalMaterial({
      color: 0x7a1016,
      metalness: 0.85,
      roughness: 0.3,
      clearcoat: 1,
      clearcoatRoughness: 0.05,
    });
    const details = new THREE.MeshStandardMaterial({ color: 0x9fa4ab, metalness: 1, roughness: 0.35 });
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0x0a0d11,
      metalness: 0.9,
      roughness: 0.08,
      transparent: true,
      opacity: 0.72,
    });
    const set = (name: string, mat: THREE.Material) => {
      const o = ferrari.getObjectByName(name);
      if (o && "material" in o) (o as THREE.Mesh).material = mat;
    };
    set("body", bodyPaint);
    set("rim_fl", details);
    set("rim_fr", details);
    set("rim_rl", details);
    set("rim_rr", details);
    set("trim", details);
    set("glass", glassMat);
    headMat = new THREE.MeshBasicMaterial({ color: 0x222018 });
    tailMat = new THREE.MeshBasicMaterial({ color: 0x220504 });
    set("lights", headMat);
    set("brakes", tailMat);
    set("lights_red", tailMat);
    ferrari.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });
    // нос — -x, водительская сторона (+z) к игроку
    ferrari.rotation.y = Math.PI / 2;
    carInner.add(ferrari);
  } catch (err) {
    console.error("Ferrari model failed to load", err);
    const paint = std(0x222c36, 0.32, 0.65);
    mesh(box(1.62, 0.55, 2.2), paint, carInner, 0, 0.7, 0);
    mesh(box(1.9, 0.45, 1.62), std(0x05070a, 0.04, 0.9), carInner, 0, 0.92, 0);
    for (const x of [-1.25, 1.25])
      for (const z of [-0.7, 0.7]) {
        mesh(cyl(0.38, 0.38, 0.28, 12), dark, carInner, x, 0.38, z).rotation.z = Math.PI / 2;
        mesh(cyl(0.2, 0.2, 0.3, 10), std(0x777777, 0.4, 0.9), carInner, x, 0.38, z).rotation.z = Math.PI / 2;
      }
    mesh(box(0.05, 0.14, 0.34), headMat, carInner, -1.1, 0.72, 0.55, false);
    mesh(box(0.05, 0.14, 0.3), tailMat, carInner, 1.1, 0.8, 0.55, false);
  }
  car.add(carInner);

  // водительская сторона — +z (к игроку); панель, открывающаяся в финале
  door = new THREE.Group();
  door.position.set(-0.92, 0.62, 1.12);
  const doorPanel = new THREE.Mesh(
    new THREE.BoxGeometry(1.15, 0.72, 0.05),
    new THREE.MeshPhysicalMaterial({
      color: 0x7a1016,
      metalness: 0.7,
      roughness: 0.35,
      clearcoat: 0.8,
      clearcoatRoughness: 0.1,
    }),
  );
  doorPanel.position.set(0.56, 0, 0);
  doorPanel.castShadow = true;
  door.add(doorPanel);
  car.add(door);

  for (let i = -2.1; i <= 2.1; i += 0.6) colliders.push({ x: POI.car.x + i * 0.55, z: POI.car.z - i * 0.066, r: 1.05 });
  items.push({
    id: "car",
    kind: "car",
    label: "Осмотреть машину",
    pos: new THREE.Vector3(POI.car.x + 0.3, car.position.y + 1, POI.car.z + 1.1),
  });

  // ---------- заброшенный лагерь ----------
  const camp = place(POI.camp);
  const tentShape = new THREE.Shape();
  tentShape.moveTo(-1.3, 0);
  tentShape.lineTo(0, 1.45);
  tentShape.lineTo(1.3, 0);
  tentShape.closePath();
  const tent = new THREE.Group();
  tent.position.set(-2.8, 0, -1.8);
  tent.rotation.y = 0.7;
  const tentMat = std(0x6b4a24, 0.8);
  tentMat.side = THREE.DoubleSide;
  for (const s of [-1, 1]) {
    const flap = mesh(box(0.03, 1.95, 2.5), tentMat, tent, s * 0.65, 0.72, 0);
    flap.rotation.z = s * 0.73;
  }
  mesh(new THREE.ShapeGeometry(tentShape), tentMat, tent, 0, 0, -1.22);
  camp.add(tent);
  for (const dz of [-0.9, 0, 0.9])
    colliders.push({
      x: POI.camp.x - 2.8 + Math.sin(0.7) * dz,
      z: POI.camp.z - 1.8 + Math.cos(0.7) * dz,
      r: 0.9,
    });
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    mesh(new THREE.DodecahedronGeometry(0.17), stone, camp, Math.cos(a) * 0.65, 0.08, Math.sin(a) * 0.65);
  }
  const ember = new THREE.MeshBasicMaterial({ color: 0xff5a14 });
  for (let i = 0; i < 16; i++)
    mesh(
      new THREE.DodecahedronGeometry(0.025 + (i % 3) * 0.012),
      ember,
      camp,
      Math.sin(i * 2.4) * 0.3 * ((i % 4) / 4),
      0.06,
      Math.cos(i * 2.4) * 0.3 * ((i % 5) / 5),
      false,
    );
  for (let i = 0; i < 4; i++) {
    const l = mesh(cyl(0.07, 0.08, 0.95), std(0x1c1410), camp, 0, 0.13, 0);
    l.rotation.set(Math.PI / 2 - 0.15, i * 0.8, 0, "YXZ");
  }
  const seat = mesh(cyl(0.26, 0.28, 2.2, 12), bark, camp, 0.6, 0.26, 2);
  seat.rotation.z = Math.PI / 2;
  for (const dx of [-0.7, 0, 0.7]) colliders.push({ x: POI.camp.x + 0.6 + dx, z: POI.camp.z + 2, r: 0.35 });
  colliders.push({ x: POI.camp.x, z: POI.camp.z, r: 0.75 });
  mesh(box(0.5, 0.65, 0.3), std(0x2f4a33), camp, 2.1, 0.32, -0.6).rotation.set(-0.25, -0.6, 0);
  addNote("note_camp", POI.camp.x + 0.5, camp.position.y + 0.54, POI.camp.z + 2, 0.4);
  addBattery("bat_camp", POI.camp.x + 1.9, camp.position.y + 0.06, POI.camp.z + 0.2);
  items.push({
    id: "fire",
    kind: "fire",
    label: "Осмотреть кострище",
    pos: new THREE.Vector3(POI.camp.x, camp.position.y + 0.3, POI.camp.z),
  });

  // ---------- колодец ----------
  const well = place(POI.well);
  const ring = new THREE.LatheGeometry(
    [
      new THREE.Vector2(1.15, 0),
      new THREE.Vector2(1.15, 0.9),
      new THREE.Vector2(0.82, 0.9),
      new THREE.Vector2(0.82, -0.2),
    ],
    20,
  );
  const ringMat = stone.clone();
  ringMat.side = THREE.DoubleSide;
  mesh(ring, ringMat, well);
  mesh(new THREE.CircleGeometry(0.83, 20), new THREE.MeshBasicMaterial({ color: 0 }), well, 0, 0.12, 0, false).rotation.x =
    -Math.PI / 2;
  for (const s of [-1.05, 1.05]) mesh(box(0.14, 2.3, 0.14), wood, well, s, 1.15, 0);
  mesh(cyl(0.09, 0.09, 2.3), bark, well, 0, 1.75, 0).rotation.z = Math.PI / 2;
  mesh(cyl(0.012, 0.012, 0.9), std(0x8a7a55), well, 0.1, 1.3, 0);
  for (const s of [-1, 1]) {
    const roof = mesh(box(2.7, 0.07, 1.1), wood, well, 0, 2.55, s * 0.45);
    roof.rotation.x = s * 0.6;
  }
  colliders.push({ x: POI.well.x, z: POI.well.z, r: 1.2 });
  // менгиры вокруг
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + 0.3;
    const x = Math.cos(a) * 5.2;
    const z = Math.sin(a) * 5.2;
    const m = mesh(box(0.55, 1.2 + (i % 3) * 0.5, 0.3), stone, well, x, 0.55, z);
    m.rotation.set(Math.sin(i * 3) * 0.15, -a, Math.cos(i * 5) * 0.14);
    colliders.push({ x: POI.well.x + x, z: POI.well.z + z, r: 0.4 });
  }
  addNote("note_well", POI.well.x + 0.3, well.position.y + 0.92, POI.well.z + 0.98, -0.2);

  // ---------- сторожка ----------
  const cabin = place(POI.cabin);
  const wall = (w: number, h: number, d: number, x: number, y: number, z: number) =>
    mesh(box(w, h, d), wood, cabin, x, y, z);
  wall(5.4, 2.7, 0.18, 0, 1.35, -2.2);
  wall(0.18, 2.7, 4.4, -2.7, 1.35, 0);
  wall(0.18, 2.7, 4.4, 2.7, 1.35, 0);
  wall(1.9, 2.7, 0.18, -1.75, 1.35, 2.2);
  wall(1.9, 2.7, 0.18, 1.75, 1.35, 2.2);
  wall(1.6, 0.5, 0.18, 0, 2.45, 2.2);
  wall(5.4, 0.08, 4.4, 0, 0.03, 0);
  for (const s of [-1, 1]) {
    const roof = mesh(box(6, 0.12, 3.05), std(0x3a2e28, 1, 0, tex.planks), cabin, 0, 3.35, s * 1.28);
    roof.rotation.x = s * 0.5;
  }
  const gable = new THREE.Shape();
  gable.moveTo(-2.2, 0);
  gable.lineTo(0, 1.2);
  gable.lineTo(2.2, 0);
  gable.closePath();
  const gm = wood.clone();
  gm.side = THREE.DoubleSide;
  for (const s of [-2.7, 2.7]) mesh(new THREE.ShapeGeometry(gable), gm, cabin, s, 2.7, 0).rotation.y = Math.PI / 2;
  const openDoor = mesh(box(1.45, 2.15, 0.08), wood, cabin, -1.2, 1.1, 2.8);
  openDoor.rotation.y = 1.15;
  wall(1.3, 0.08, 0.75, 1.3, 0.82, -1.5);
  for (const sx of [0.75, 1.85]) for (const sz of [-1.8, -1.2]) wall(0.08, 0.8, 0.08, sx, 0.4, sz);
  wall(1.9, 0.35, 0.85, -1.6, 0.25, -1.55);
  mesh(cyl(0.07, 0.09, 0.18), new THREE.MeshBasicMaterial({ color: 0xffb35a }), cabin, 1.7, 0.96, -1.55, false);
  const addWall = (x0: number, z0: number, x1: number, z1: number) => {
    const n = Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 0.3);
    for (let i = 0; i <= n; i++)
      colliders.push({
        x: POI.cabin.x + x0 + ((x1 - x0) * i) / n,
        z: POI.cabin.z + z0 + ((z1 - z0) * i) / n,
        r: 0.17,
      });
  };
  addWall(-2.7, -2.2, 2.7, -2.2);
  addWall(-2.7, -2.2, -2.7, 2.2);
  addWall(2.7, -2.2, 2.7, 2.2);
  addWall(-2.7, 2.2, -0.82, 2.2);
  addWall(0.82, 2.2, 2.7, 2.2);
  addNote("note_cabin", POI.cabin.x + 1.15, cabin.position.y + 0.875, POI.cabin.z - 1.42, 0.3);
  addBattery("bat_cabin", POI.cabin.x - 1.5, cabin.position.y + 0.47, POI.cabin.z - 1.4);

  // ---------- пожарная вышка ----------
  const tower = place(POI.tower);
  const legs = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ];
  const at = (i: number, y: number) => {
    const s = 3 - (y / 17) * 1.3;
    return new THREE.Vector3(legs[i % 4][0] * s, y, legs[i % 4][1] * s);
  };
  for (let i = 0; i < 4; i++) {
    beam(tower, at(i, -0.4), at(i, 17), 0.14, rust);
    for (let y = 0.3; y < 16; y += 3.2) {
      beam(tower, at(i, y), at(i + 1, y + 3.2), 0.045, rust);
      beam(tower, at(i + 1, y), at(i, y + 3.2), 0.045, rust);
      beam(tower, at(i, y + 3.2), at(i + 1, y + 3.2), 0.07, rust);
    }
    colliders.push({ x: POI.tower.x + legs[i][0] * 2.9, z: POI.tower.z + legs[i][1] * 2.9, r: 0.3 });
  }
  mesh(box(4.6, 0.2, 4.6), wood, tower, 0, 17.1, 0);
  mesh(box(3.2, 2.2, 3.2), wood, tower, 0, 18.3, 0);
  mesh(new THREE.ConeGeometry(2.8, 1.3, 4), rust, tower, 0, 20, 0).rotation.y = Math.PI / 4;
  mesh(cyl(0.05, 0.05, 3), rust, tower, 0, 22, 0);
  const beaconMat = new THREE.MeshBasicMaterial({ color: 0xff2010 });
  const beacon = mesh(new THREE.SphereGeometry(0.22, 10, 8), beaconMat, tower, 0, 23.6, 0, false);
  const radioBox = mesh(box(0.7, 0.9, 0.35), std(0x4a5040, 0.5, 0.5), tower, 0, 1.1, 1.6);
  mesh(box(0.12, 1.3, 0.12), rust, tower, 0, 0.45, 1.6);
  const radioLed = mesh(box(0.06, 0.06, 0.02), new THREE.MeshBasicMaterial({ color: 0x30ff60 }), radioBox, 0.2, 0.3, 0.19, false);
  colliders.push({ x: POI.tower.x, z: POI.tower.z + 1.6, r: 0.45 });
  items.push({
    id: "radio",
    kind: "radio",
    label: "Включить рацию",
    pos: new THREE.Vector3(POI.tower.x, tower.position.y + 1.2, POI.tower.z + 1.8),
  });
  addBattery("bat_tower", POI.tower.x + 0.8, tower.position.y + 0.06, POI.tower.z + 1.9);

  // ---------- светоотражающие метки вдоль тропы ----------
  const marks: THREE.Vector3[] = [];
  for (let i = 0; i < TRAIL.length - 1; i++) {
    const [ax, az] = TRAIL[i];
    const [bx, bz] = TRAIL[i + 1];
    const len = Math.hypot(bx - ax, bz - az);
    const n = Math.max(1, Math.round(len / 9));
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n;
      const side = (marks.length % 2 ? 1 : -1) * 1.5;
      const x = ax + (bx - ax) * t + ((bz - az) / len) * side;
      const z = az + (bz - az) * t - ((bx - ax) / len) * side;
      marks.push(new THREE.Vector3(x, heightAt(x, z), z));
    }
  }
  const posts = new THREE.InstancedMesh(cyl(0.045, 0.055, 0.9, 6), bark, marks.length);
  const tags = new THREE.InstancedMesh(
    box(0.1, 0.1, 0.1),
    new THREE.MeshBasicMaterial({ color: 0xffffff }),
    marks.length,
  );
  const m4 = new THREE.Matrix4();
  marks.forEach((p, i) => {
    posts.setMatrixAt(i, m4.makeTranslation(p.x, p.y + 0.4, p.z));
    tags.setMatrixAt(i, m4.makeTranslation(p.x, p.y + 0.88, p.z));
    tags.setColorAt(i, new THREE.Color(0x140803));
  });
  posts.castShadow = true;
  posts.frustumCulled = tags.frustumCulled = false;
  scene.add(posts, tags);

  return {
    colliders,
    items,
    car,
    door,
    headMat,
    tailMat,
    beacon,
    beaconMat,
    radioLed,
    tent,
    marks,
    tags,
    campPos: new THREE.Vector3(POI.camp.x, camp.position.y + 0.5, POI.camp.z),
    lampPos: new THREE.Vector3(POI.cabin.x + 1.6, cabin.position.y + 1.25, POI.cabin.z - 1.4),
  };
}
