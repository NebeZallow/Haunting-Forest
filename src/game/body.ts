// Мужской персонаж (CC0, tevy.dev): тело от первого лица, анимации и рука с фонариком.
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import walkerUrl from "../assets/walker.glb?url";

const vA = new THREE.Vector3();
const vB = new THREE.Vector3();
const qA = new THREE.Quaternion();
const qB = new THREE.Quaternion();

/** Поворачивает кость так, чтобы её потомок смотрел в сторону target (мировые координаты) */
function aim(bone: THREE.Object3D, child: THREE.Object3D, target: THREE.Vector3) {
  bone.updateWorldMatrix(true, true);
  const a = bone.getWorldPosition(new THREE.Vector3());
  const cur = child.getWorldPosition(vA).sub(a).normalize();
  const want = vB.copy(target).sub(a).normalize();
  const delta = qA.setFromUnitVectors(cur, want);
  const world = bone.getWorldQuaternion(qB);
  const parent = bone.parent!.getWorldQuaternion(new THREE.Quaternion()).invert();
  bone.quaternion.copy(parent.multiply(delta.multiply(world)));
  bone.updateWorldMatrix(false, true);
}

function rotateWorld(bone: THREE.Object3D, delta: THREE.Quaternion) {
  const world = bone.getWorldQuaternion(new THREE.Quaternion());
  const parent = bone.parent!.getWorldQuaternion(new THREE.Quaternion()).invert();
  bone.quaternion.copy(parent.multiply(delta.clone().multiply(world)));
  bone.updateWorldMatrix(false, true);
}

export function createFlashlightModel() {
  const g = new THREE.Group();
  const metal = new THREE.MeshStandardMaterial({ color: 0x1b1c1e, roughness: 0.4, metalness: 0.7 });
  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.17, 16), metal);
  grip.rotation.x = Math.PI / 2;
  const head = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.024, 0.065, 16), metal);
  head.rotation.x = -Math.PI / 2;
  head.position.z = -0.11;
  const lens = new THREE.Mesh(new THREE.CircleGeometry(0.031, 16), new THREE.MeshBasicMaterial({ color: 0x111111 }));
  lens.rotation.y = Math.PI;
  lens.position.z = -0.143;
  const button = new THREE.Mesh(
    new THREE.BoxGeometry(0.014, 0.01, 0.028),
    new THREE.MeshStandardMaterial({ color: 0x8a2018, roughness: 0.5 }),
  );
  button.position.set(0, 0.024, -0.03);
  g.add(grip, head, lens, button);
  return { group: g, lens: lens.material as THREE.MeshBasicMaterial };
}

export class Body {
  root = new THREE.Group();
  loaded = false;
  private mixer?: THREE.AnimationMixer;
  private actions: Record<string, THREE.AnimationAction> = {};
  private bones: Record<string, THREE.Object3D> = {};
  private neckScale = new THREE.Vector3(1, 1, 1);
  private weights = { idle: 1, walk: 0, look_around: 0 };

  private shoulderRest = new THREE.Vector3();
  private tipRest: Record<string, THREE.Quaternion> = {};

  async load() {
    const gltf = await new GLTFLoader().loadAsync(walkerUrl);
    const model = gltf.scene;
    model.updateMatrixWorld(true);
    model.traverse((o) => {
      this.bones[o.name] = o;
      if (o instanceof THREE.SkinnedMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
        o.frustumCulled = false;
        const m = o.material as THREE.MeshStandardMaterial;
        m.side = THREE.FrontSide;
        m.metalness = 0;
      }
    });
    // подгоняем рост под 1.6 м по костям
    const head = this.bones.head.getWorldPosition(new THREE.Vector3()).y;
    const toe = this.bones.toe_L.getWorldPosition(new THREE.Vector3()).y;
    const s = 1.6 / Math.max(0.1, head - toe);
    model.scale.multiplyScalar(s);
    model.position.y = -toe * s + 0.03;
    this.root.add(model);
    this.neckScale.copy(this.bones.neck.scale);
    this.shoulderRest.copy(this.bones.upperarm_R.position);
    for (const n of ["index", "middle", "ring", "pinky"]) {
      const tip = this.bones[`${n}_03_R`];
      if (tip) this.tipRest[n] = tip.quaternion.clone();
    }
    this.mixer = new THREE.AnimationMixer(model);
    for (const clip of gltf.animations) {
      const a = this.mixer.clipAction(clip);
      a.play();
      a.setEffectiveWeight(clip.name === "idle" ? 1 : 0);
      this.actions[clip.name] = a;
    }
    this.loaded = true;
  }

  /**
   * @param grip желаемое место фонарика; заменяется на реальную точку в ладони
   * @param dir направление взгляда/луча
   * @returns ось рукояти, лежащей в кисти
   */
  update(dt: number, speed: number, firstPerson: boolean, lookAround: boolean, grip: THREE.Vector3, dir: THREE.Vector3) {
    if (!this.mixer) return;
    const moving = Math.min(1, speed / 1.2);
    const k = 1 - Math.exp(-dt * 6);
    this.weights.walk += (moving - this.weights.walk) * k;
    this.weights.look_around += ((lookAround && moving < 0.1 ? 1 : 0) - this.weights.look_around) * k * 0.3;
    this.weights.idle = Math.max(0, 1 - this.weights.walk - this.weights.look_around);
    for (const [name, w] of Object.entries(this.weights)) this.actions[name]?.setEffectiveWeight(w);
    if (this.actions.walk) this.actions.walk.timeScale = Math.max(0.7, speed / 1.7);
    this.mixer.update(dt);

    const b = this.bones;
    // в первом лице голова не должна попадать в камеру
    if (firstPerson) b.neck.scale.setScalar(0.001);
    else b.neck.scale.copy(this.neckScale);
    this.root.updateMatrixWorld(true);

    const upper = b.upperarm_R;
    const fore = b.forearm_R;
    const palm = b.hand_R;
    const idx = b.index_01_R;
    const pinky = b.pinky_01_R;
    if (!upper || !fore || !palm || !idx || !pinky) return;
    upper.position.copy(this.shoulderRest);
    this.root.updateMatrixWorld(true);
    const at = (o: THREE.Object3D) => o.getWorldPosition(new THREE.Vector3());
    const R = new THREE.Vector3(-1, 0, 0).applyQuaternion(this.root.quaternion); // правая сторона тела
    const F = new THREE.Vector3(0, 0, 1).applyQuaternion(this.root.quaternion);
    const U = new THREE.Vector3(0, 1, 0);
    let a: THREE.Vector3; // поперёк ладони, к большому пальцу
    let f: THREE.Vector3; // от запястья к костяшкам

    if (firstPerson) {
      // плечо чуть вперёд (оно за кадром), чтобы локоть оставался согнутым
      upper.position.copy(upper.parent!.worldToLocal(at(upper).addScaledVector(F, 0.12)));
      upper.updateWorldMatrix(false, true);
      const side = R.clone().addScaledVector(dir, -R.dot(dir)).normalize();
      const up = new THREE.Vector3().crossVectors(side, dir);
      f = dir.clone().multiplyScalar(0.5).addScaledVector(side, -0.75).addScaledVector(up, -0.43).normalize();
      a = dir.clone().addScaledVector(f, -f.dot(dir)).normalize();
      const p = new THREE.Vector3().crossVectors(a, f);
      const wrist = grip.clone().addScaledVector(f, -0.07).addScaledVector(p, -0.034);
      const sh = at(upper);
      const l1 = sh.distanceTo(at(fore));
      const l2 = at(fore).distanceTo(at(palm));
      const toT = wrist.clone().sub(sh);
      const d = THREE.MathUtils.clamp(toT.length(), Math.abs(l1 - l2) + 0.01, l1 + l2 - 0.005);
      toT.normalize();
      const cos = (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d);
      const pole = R.clone().addScaledVector(U, -0.4); // локоть НАРУЖУ
      pole.addScaledVector(toT, -pole.dot(toT)).normalize();
      const elbow = sh.clone().addScaledVector(toT, l1 * cos).addScaledVector(pole, l1 * Math.sqrt(Math.max(0, 1 - cos * cos)));
      aim(upper, fore, elbow);
      aim(fore, palm, wrist);
    } else {
      // кат-сцена и меню: рука опущена вдоль тела
      aim(upper, fore, at(upper).sub(U).addScaledVector(R, 0.16));
      aim(fore, palm, at(fore).sub(U).addScaledVector(F, 0.12));
      a = F.clone();
      f = U.clone().negate();
    }

    // оси кисти по костям
    const axes = () => {
      const W = at(palm);
      const K = at(idx).add(at(pinky)).multiplyScalar(0.5);
      const hf = K.clone().sub(W).normalize();
      const ha = at(idx).sub(at(pinky));
      ha.addScaledVector(hf, -ha.dot(hf)).normalize();
      return { W, K, hf, ha, hp: new THREE.Vector3().crossVectors(ha, hf) };
    };
    const want = new THREE.Quaternion().setFromRotationMatrix(
      new THREE.Matrix4().makeBasis(a, f, new THREE.Vector3().crossVectors(a, f)),
    );
    const handDelta = () => {
      const h = axes();
      const cur = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(h.ha, h.hf, h.hp));
      return want.clone().multiply(cur.invert());
    };
    // часть скручивания берёт предплечье, чтобы запястье не перекручивалось
    const n = at(palm).sub(at(fore)).normalize();
    const q = handDelta();
    if (q.w < 0) q.set(-q.x, -q.y, -q.z, -q.w);
    const t = q.x * n.x + q.y * n.y + q.z * n.z;
    const twist = new THREE.Quaternion(n.x * t, n.y * t, n.z * t, q.w).normalize();
    rotateWorld(fore, new THREE.Quaternion().slerp(twist, 0.6));
    rotateWorld(palm, handDelta());

    // рукоять лежит в ладони наискосок, пальцы идут по её окружности
    const { W, K, hf, ha, hp } = axes();
    const u = ha.clone().multiplyScalar(0.87).addScaledVector(hf, 0.5).normalize();
    grip.copy(W).lerp(K, 0.72).addScaledVector(hp, 0.034);
    const ef = new THREE.Vector3().crossVectors(hp, u).normalize();
    const ep = new THREE.Vector3().crossVectors(u, ef);
    for (const name of ["index", "middle", "ring", "pinky"]) {
      const [b1, b2, b3] = [1, 2, 3].map((i) => b[`${name}_0${i}_R`]);
      if (!b1 || !b2 || !b3) continue;
      for (const [bone, next, step] of [[b1, b2, 1.15], [b2, b3, 0.9]] as const) {
        const P = at(bone);
        const C = grip.clone().addScaledVector(u, P.clone().sub(grip).dot(u));
        const r = P.sub(C);
        const ang = Math.atan2(r.dot(ep), r.dot(ef)) + step;
        aim(bone, next, C.addScaledVector(ef, Math.cos(ang) * 0.031).addScaledVector(ep, Math.sin(ang) * 0.031));
      }
      b3.quaternion.copy(this.tipRest[name]);
      rotateWorld(b3, new THREE.Quaternion().setFromAxisAngle(u, 0.9));
    }
    const [t1, t2, t3] = [1, 2, 3].map((i) => b[`thumb_0${i}_R`]);
    if (t1 && t2 && t3) {
      aim(t1, t2, grip.clone().addScaledVector(u, 0.02).addScaledVector(ef, -0.035).addScaledVector(ep, 0.02));
      aim(t2, t3, grip.clone().addScaledVector(u, 0.06).addScaledVector(ep, 0.03));
    }
    return u;
  }
}
