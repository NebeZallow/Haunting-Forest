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
   * @param speed скорость игрока, м/с
   * @param firstPerson скрывать ли голову
   * @param palm мировая точка центра рукояти фонарика (центр цилиндра)
   * @param wrist мировая цель для кисти (чуть сзади рукояти)
   * @param dir направление фонарика (мировые координаты)
   */
  update(dt: number, speed: number, firstPerson: boolean, lookAround: boolean, palm: THREE.Vector3, wrist: THREE.Vector3, dir: THREE.Vector3) {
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

    // двухзвенная IK для правой руки
    const upper = b.upperarm_R;
    const fore = b.forearm_R;
    const palmBone = b.hand_R;
    if (!upper || !fore || !palmBone) return;
    const sh = upper.getWorldPosition(new THREE.Vector3());
    const el = fore.getWorldPosition(new THREE.Vector3());
    const wr = palmBone.getWorldPosition(new THREE.Vector3());
    const l1 = sh.distanceTo(el);
    const l2 = el.distanceTo(wr);
    const toT = wrist.clone().sub(sh);
    const d = THREE.MathUtils.clamp(toT.length(), Math.abs(l1 - l2) + 0.01, l1 + l2 - 0.005);
    toT.normalize();
    const cos = (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d);
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(this.root.quaternion);
    const pole = new THREE.Vector3(0, -1, 0).addScaledVector(right, 0.7).normalize();
    pole.addScaledVector(toT, -pole.dot(toT)).normalize();
    const elbow = sh
      .clone()
      .addScaledVector(toT, l1 * cos)
      .addScaledVector(pole, l1 * Math.sqrt(Math.max(0, 1 - cos * cos)));
    aim(upper, fore, elbow);
    aim(fore, palmBone, wrist);
    // кисть: направлена пальцами вдоль фонарика
    const tip = palm.clone().addScaledVector(dir, 0.6);
    if (b.middle_01_R) aim(palmBone, b.middle_01_R, tip);
    // пальцы обхватывают рукоять: каждый сегмент тянемся к оси фонарика
    for (const f of ["index", "middle", "ring", "pinky"]) {
      for (let i = 1; i <= 3; i++) {
        const bone = b[`${f}_0${i}_R`];
        const next = b[`${f}_0${i + 1}_R`];
        if (!bone || !next) continue;
        const target = palm.clone().addScaledVector(dir, 0.045 - i * 0.011);
        aim(bone, next, target);
      }
    }
    // большой палец — со стороны, противоположной пальцам
    const t01 = b.thumb_01_R;
    const t02 = b.thumb_02_R;
    const t03 = b.thumb_03_R;
    if (t01 && t02) {
      const target = palm.clone().addScaledVector(dir, 0.035);
      aim(t01, t02, target);
      if (t03) aim(t02, t03, palm.clone().addScaledVector(dir, -0.02));
    }
    this.root.updateMatrixWorld(true);
  }
}
