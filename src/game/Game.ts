// Главный класс игры: рендер, управление, сюжет и «режиссёр» жутких событий.
import * as THREE from "three";
import { createTextures } from "./textures";
import { createFlora, gustUniform, windUniform } from "./flora";
import { ChunkManager } from "./chunks";
import { buildPois, type Item, type World } from "./pois";
import { createSky, MOON_DIR } from "./sky";
import { PostFX } from "./post";
import { AudioEngine, type Surface } from "./audio";
import { Body, createFlashlightModel } from "./body";
import { biome, heightAt, POI, roadDist, trailDist, WATER_Y } from "./terrain";
import { NOTES, OBJECTIVES, type Note } from "./story";
import { clamp, lerp, smooth } from "./noise";

export type Phase = "loading" | "menu" | "intro" | "play" | "note" | "paused" | "ending";
export type Quality = "low" | "medium" | "high";

export type UIState = {
  phase: Phase;
  progress: number;
  objective: string;
  prompt: string;
  subtitle: string;
  note: Note | null;
  battery: number;
  stamina: number;
  flashlight: boolean;
  bearing: number;
  distance: number;
  time: string;
  hud: boolean;
  error: string;
};

export const initialUI: UIState = {
  phase: "loading",
  progress: 0,
  objective: "",
  prompt: "",
  subtitle: "",
  note: null,
  battery: 100,
  stamina: 1,
  flashlight: true,
  bearing: 0,
  distance: 0,
  time: "01:12",
  hud: true,
  error: "",
};

const PRESETS = {
  low: { scale: 0.7, steps: 20, vol: 0.34, samples: 0, radius: 2, detail: 0.45, shadow: 1024 },
  medium: { scale: 1, steps: 32, vol: 0.5, samples: 2, radius: 2, detail: 0.8, shadow: 2048 },
  high: { scale: 1.5, steps: 46, vol: 0.5, samples: 4, radius: 3, detail: 1, shadow: 2048 },
};

const START = new THREE.Vector3(0.7, 0, 11.2);
const EYE = 1.68;

export class Game {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(72, 1, 0.07, 600);
  private post: PostFX;
  private chunks!: ChunkManager;
  private world!: World;
  private sky = createSky();
  private body = new Body();
  private torch = createFlashlightModel();
  private audio?: AudioEngine;

  private moon = new THREE.DirectionalLight(0xd2503c, 1.5);
  private hemi = new THREE.HemisphereLight(0x4a3848, 0x14100c, 1.1);
  private flash = new THREE.SpotLight(0xffe9c8, 0, 55, 0.54, 0.65, 1.3);
  private fill = new THREE.PointLight(0xffe2bb, 0, 7, 1.6);
  private fire = new THREE.PointLight(0xff6a20, 4, 13, 1.7);
  private lamp = new THREE.PointLight(0xffa850, 7, 11, 1.7);
  private menuLight = new THREE.PointLight(0xffd0a8, 4, 9, 1.6);
  private lantern: THREE.Sprite;

  private ui: UIState = { ...initialUI };
  private listener: (s: UIState) => void;
  private container: HTMLElement;
  private raf = 0;
  private last = 0;
  private time = 0;
  private alive = true;
  private quality: Quality = "medium";
  private volume = 0.8;
  private sensitivity = 1;

  private pos = START.clone();
  private vel = new THREE.Vector3();
  private yaw = 0;
  private pitch = 0;
  private eye = EYE;
  private bob = 0;
  private stepPhase = 0;
  private stamina = 1;
  private exhausted = false;
  private flashOn = true;
  private battery = 100;
  private handQuat = new THREE.Quaternion();
  private keys = new Set<string>();
  touchMove = { x: 0, y: 0 };

  private stage = 0;
  private read = new Set<string>();
  private hasKey = false;
  private radioDone = false;
  private target: Item | null = null;
  private introT = 0;
  private endT = 0;
  private dread = 0.1;
  private spike = 0;
  private silenceT = 0;
  private flickerT = 0;
  private follower = { t: 0, next: 0, stop: 0 };
  private eventT = 30;
  private timers: { t: number; fn: () => void }[] = [];
  private subtitleQueue: { text: string; dur: number }[] = [];
  private subtitleT = 0;
  private flags = new Set<string>();
  private lanternT = 0;
  private lanternLook = 0;
  private cleanup: (() => void)[] = [];
  private dragging = false;
  private dragMoved = 0;
  private frameDt = 0;

  constructor(container: HTMLElement, listener: (s: UIState) => void) {
    this.container = container;
    this.listener = listener;
    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance" });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.domElement.className = "block h-full w-full touch-none";
    container.appendChild(this.renderer.domElement);
    this.post = new PostFX(this.renderer);
    this.camera.rotation.order = "YXZ";

    const cv = document.createElement("canvas");
    cv.width = cv.height = 64;
    const g = cv.getContext("2d")!;
    const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, "rgba(255,235,190,1)");
    gr.addColorStop(0.15, "rgba(255,170,80,0.7)");
    gr.addColorStop(1, "rgba(255,120,40,0)");
    g.fillStyle = gr;
    g.fillRect(0, 0, 64, 64);
    this.lantern = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: new THREE.CanvasTexture(cv),
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        transparent: true,
        color: new THREE.Color(3, 2.2, 1.4),
      }),
    );
    this.lantern.scale.setScalar(1.3);
    this.lantern.visible = false;
  }

  private emit(patch: Partial<UIState>) {
    let changed = false;
    for (const k in patch) {
      const key = k as keyof UIState;
      if (this.ui[key] !== patch[key]) changed = true;
    }
    if (!changed) return;
    this.ui = { ...this.ui, ...patch };
    this.listener(this.ui);
  }

  async init() {
    try {
      await new Promise((r) => setTimeout(r, 40));
      const tex = createTextures();
      const flora = createFlora(tex);
      this.world = await buildPois(this.scene, tex);
      this.chunks = new ChunkManager(this.scene, flora, tex);
      this.emit({ progress: 0.1 });

      this.scene.add(this.sky.mesh, this.hemi, this.moon, this.moon.target, this.lantern);
      this.moon.castShadow = true;
      const sc = this.moon.shadow.camera;
      sc.left = sc.bottom = -38;
      sc.right = sc.top = 38;
      sc.near = 1;
      sc.far = 200;
      this.moon.shadow.bias = -0.0008;
      this.moon.shadow.normalBias = 0.06;

      this.flash.castShadow = true;
      this.flash.shadow.camera.near = 0.35;
      this.flash.shadow.camera.far = 48;
      this.flash.shadow.bias = -0.0004;
      this.flash.shadow.normalBias = 0.03;
      this.flash.map = tex.cookie;
      this.scene.add(this.flash, this.flash.target, this.fill, this.fire, this.lamp, this.menuLight, this.torch.group);
      this.fire.position.copy(this.world.campPos);
      this.lamp.position.copy(this.world.lampPos);

      await this.body.load();
      this.scene.add(this.body.root);
      this.emit({ progress: 0.25 });

      this.pos.y = heightAt(this.pos.x, this.pos.z);
      this.applyQuality();
      this.bind();

      // первичная генерация чанков
      let left = this.chunks.update(this.pos.x, this.pos.z, 1);
      const total = left + 1;
      while (left > 0 && this.alive) {
        await new Promise((r) => setTimeout(r, 0));
        left = this.chunks.update(this.pos.x, this.pos.z, 2);
        this.emit({ progress: 0.25 + 0.75 * (1 - left / total) });
      }
      if (!this.alive) return;
      this.emit({ phase: "menu", progress: 1 });
      this.last = performance.now();
      this.raf = requestAnimationFrame(this.loop);
    } catch (e) {
      console.error(e);
      this.emit({ error: e instanceof Error ? e.message : String(e) });
    }
  }

  // ---------- настройки ----------
  setQuality(q: Quality) {
    if (q === this.quality) return;
    this.quality = q;
    if (!this.chunks) return;
    this.applyQuality();
    // перегенерация мира под новую плотность
    const p = PRESETS[q];
    this.chunks.clear();
    this.chunks.radius = p.radius;
    this.chunks.update(this.pos.x, this.pos.z, 49);
  }

  private applyQuality() {
    const p = PRESETS[this.quality];
    this.chunks.radius = p.radius;
    this.chunks.detailDensity = p.detail;
    this.post.setQuality(p.steps, p.vol, p.samples);
    for (const [light, size] of [
      [this.moon, p.shadow],
      [this.flash, p.shadow / 2],
    ] as const) {
      light.shadow.mapSize.set(size, size);
      light.shadow.map?.dispose();
      light.shadow.map = null;
    }
    this.resize();
  }

  setVolume(v: number) {
    this.volume = v;
    this.audio?.setVolume(v);
  }
  setSensitivity(v: number) {
    this.sensitivity = v;
  }

  private resize = () => {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    const p = PRESETS[this.quality];
    let ratio = Math.min(window.devicePixelRatio || 1, p.scale);
    ratio = Math.min(ratio, Math.sqrt((this.quality === "high" ? 3.2e6 : 1.7e6) / (w * h)));
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(Math.round(w * ratio), Math.round(h * ratio), false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.post.setSize(Math.round(w * ratio), Math.round(h * ratio));
  };

  // ---------- ввод ----------
  private bind() {
    const on = <K extends keyof WindowEventMap>(t: EventTarget, type: K, fn: (e: WindowEventMap[K]) => void) => {
      t.addEventListener(type, fn as EventListener);
      this.cleanup.push(() => t.removeEventListener(type, fn as EventListener));
    };
    const canvas = this.renderer.domElement;
    on(window, "resize", this.resize);
    on(window, "keydown", (e) => {
      if (["Space", "ArrowUp", "ArrowDown"].includes(e.code)) e.preventDefault();
      this.keys.add(e.code);
      if (e.repeat) return;
      const ph = this.ui.phase;
      if (ph === "note" && (e.code === "KeyE" || e.code === "Escape" || e.code === "Space")) this.closeNote();
      else if (ph === "play") {
        if (e.code === "KeyF") this.toggleFlashlight();
        if (e.code === "KeyE") this.interact();
        if (e.code === "KeyH") this.emit({ hud: !this.ui.hud });
        if (e.code === "Escape" || e.code === "KeyP") this.pause();
      } else if (ph === "paused" && e.code === "KeyP") this.resume();
    });
    on(window, "keyup", (e) => this.keys.delete(e.code));
    on(window, "blur", () => this.keys.clear());
    on(document, "pointerlockchange" as keyof WindowEventMap, () => {
      if (!document.pointerLockElement && this.ui.phase === "play") this.pause();
    });
    on(canvas, "pointerdown", (e) => {
      if (this.ui.phase === "note") return this.closeNote();
      if (this.ui.phase !== "play") return;
      if (document.pointerLockElement === canvas) {
        if (e.button === 0) this.toggleFlashlight();
      } else {
        this.dragging = true;
        this.dragMoved = 0;
        canvas.setPointerCapture(e.pointerId);
        if (e.pointerType === "mouse") this.lock();
      }
    });
    on(canvas, "pointerup", () => (this.dragging = false));
    on(canvas, "contextmenu", (e) => e.preventDefault());
    on(canvas, "pointermove", (e) => {
      if (this.ui.phase !== "play") return;
      const locked = document.pointerLockElement === canvas;
      if (!locked && !this.dragging) return;
      const k = 0.0022 * this.sensitivity * (locked ? 1 : 1.6);
      this.dragMoved += Math.abs(e.movementX) + Math.abs(e.movementY);
      this.yaw -= clamp(e.movementX, -250, 250) * k;
      this.pitch = clamp(this.pitch - clamp(e.movementY, -250, 250) * k, -1.35, 1.35);
    });
  }

  private lock() {
    try {
      const r = this.renderer.domElement.requestPointerLock() as unknown as Promise<void> | undefined;
      r?.catch?.(() => {});
    } catch {
      /* в некоторых встроенных окнах захват мыши запрещён — работает обзор перетаскиванием */
    }
  }

  start() {
    if (this.ui.phase !== "menu") return;
    if (!this.audio) {
      try {
        this.audio = new AudioEngine();
        this.audio.setVolume(this.volume);
        void this.audio.ctx.resume();
      } catch (e) {
        console.warn("Аудио недоступно", e);
      }
    }
    this.introT = 0;
    this.emit({ phase: "intro", objective: OBJECTIVES[0] });
    if (!window.matchMedia("(pointer: coarse)").matches) this.lock();
  }

  pause() {
    if (this.ui.phase !== "play") return;
    this.emit({ phase: "paused" });
    this.keys.clear();
    if (document.pointerLockElement) document.exitPointerLock();
    void this.audio?.ctx.suspend();
  }

  resume() {
    if (this.ui.phase !== "paused") return;
    this.emit({ phase: "play" });
    void this.audio?.ctx.resume();
    if (!window.matchMedia("(pointer: coarse)").matches) this.lock();
  }

  toggleFlashlight() {
    if (this.ui.phase !== "play") return;
    this.flashOn = !this.flashOn;
    this.audio?.flashlightClick(this.flashOn);
    this.emit({ flashlight: this.flashOn });
  }

  // ---------- сюжет ----------
  private say(text: string, dur = 4) {
    this.subtitleQueue.push({ text, dur });
  }

  private later(t: number, fn: () => void) {
    this.timers.push({ t, fn });
  }

  interact() {
    const it = this.target;
    if (!it || this.ui.phase !== "play") return;
    if (it.kind === "note") {
      this.audio?.paper();
      const first = !this.read.has(it.id);
      this.read.add(it.id);
      if (it.id === "note_cabin") this.hasKey = true;
      this.emit({ phase: "note", note: NOTES[it.id], prompt: "" });
      if (first) this.flags.add("pending_" + it.id);
    } else if (it.kind === "battery") {
      it.taken = true;
      if (it.mesh) it.mesh.visible = false;
      this.battery = Math.min(100, this.battery + 45);
      this.audio?.pickup();
      this.say("Батарейки. Фонарик ещё поживёт.", 3);
    } else if (it.kind === "fire") {
      this.say("Угли ещё тёплые… Кто-то был здесь меньше часа назад.", 4.5);
      this.spike += 0.2;
    } else if (it.kind === "radio") {
      this.useRadio();
    } else if (it.kind === "car") {
      if (this.radioDone) this.finish();
      else if (this.stage === 0) this.say("Аккумулятор мёртв. Телефон без сети. Нужно найти людей — туристы оставляли метки.", 5);
      else this.say("Без помощи отсюда не уехать. Нужна рация.", 4);
    }
  }

  closeNote() {
    if (this.ui.phase !== "note") return;
    this.audio?.paper();
    this.emit({ phase: "play", note: null });
    for (const f of [...this.flags]) {
      if (!f.startsWith("pending_")) continue;
      this.flags.delete(f);
      this.afterNote(f.slice(8));
    }
    this.updateStage();
    if (!document.pointerLockElement && !window.matchMedia("(pointer: coarse)").matches) this.lock();
  }

  private updateStage() {
    let s = 0;
    if (this.read.has("note_camp")) s = 1;
    if (this.read.has("note_well")) s = 2;
    if (this.hasKey) s = 3;
    if (this.radioDone) s = 4;
    this.stage = s;
    this.emit({ objective: OBJECTIVES[s] });
  }

  private behind(dist: number, side = 0) {
    const x = this.pos.x + Math.sin(this.yaw) * dist + Math.cos(this.yaw) * side;
    const z = this.pos.z + Math.cos(this.yaw) * dist - Math.sin(this.yaw) * side;
    return new THREE.Vector3(x, heightAt(x, z) + 1, z);
  }

  private afterNote(id: string) {
    const a = this.audio;
    if (id === "note_camp") {
      this.later(5, () => {
        a?.knock(this.behind(22, 9), 3);
        this.spike += 0.35;
      });
      this.later(9, () => this.say("…Три раза. Это точно не дятел.", 3.5));
      this.later(26, () => this.startFollower(22));
    } else if (id === "note_well") {
      this.later(2.5, () => {
        this.silenceT = 16;
        a?.boom(0.8);
      });
      this.later(7, () => {
        a?.whisper(this.behind(3, -1.5));
        this.spike += 0.45;
        this.flickerT = 2.2;
      });
      this.later(12, () => this.say("Сверчки замолчали.", 3));
    } else if (id === "note_cabin") {
      this.later(2, () => {
        this.silenceT = 20;
      });
      this.later(4.5, () => {
        const c = new THREE.Vector3(POI.cabin.x, this.pos.y + 1.2, POI.cabin.z - 2.4);
        a?.knock(c, 3);
        this.spike += 0.6;
        this.flickerT = 1.4;
      });
      this.later(9, () => this.say("Это было… в стену. С той стороны.", 4));
      this.later(24, () => this.spawnLantern());
      this.later(34, () => this.startFollower(25));
    }
  }

  private useRadio() {
    if (this.radioDone) return this.say("Диспетчер сказал идти к машине.", 3);
    if (!this.hasKey) return this.say("Щиток заперт. Ключ должен быть у лесника.", 4);
    if (this.flags.has("radio")) return;
    this.flags.add("radio");
    const lines: [number, string, number, boolean][] = [
      [0.2, "*щелчок тумблера, помехи*", 2.5, false],
      [3, "Вы: Приём! Меня кто-нибудь слышит? Я на вышке в седьмом квартале.", 4, false],
      [8, "Диспетчер: …слышу вас. Седьмой квартал? Там с сентября никого не должно быть.", 5.5, true],
      [14, "Диспетчер: Наряд будет через час. Идите к машине. Запритесь. И ждите.", 5, true],
      [20, "Вы: Здесь кто-то есть. Стучит, ходит за мной.", 3.5, false],
      [24, "Диспетчер: …Вы один вышли на связь?", 3.5, true],
      [28.5, "Диспетчер: Потому что я слышу, как рядом с вами кто-то дышит.", 5, true],
    ];
    for (const [t, text, dur, voice] of lines)
      this.later(t, () => {
        this.say(text, dur);
        this.audio?.radio(Math.min(dur, 4), voice);
      });
    this.later(34, () => {
      this.audio?.boom(1);
      this.flickerT = 3;
      this.spike += 0.7;
      this.radioDone = true;
      this.updateStage();
      this.say("К машине. Сейчас же.", 3);
    });
    this.later(52, () => this.startFollower(40));
    this.later(70, () => {
      this.audio?.horn(new THREE.Vector3(POI.car.x, this.pos.y, POI.car.z));
      this.say("Сигнализация?.. Это моя машина. Ключи у меня в кармане.", 5);
    });
  }

  private startFollower(dur: number) {
    this.follower.t = dur;
    this.follower.next = 0.3;
  }

  private spawnLantern() {
    const a = this.yaw + (Math.random() < 0.5 ? 0.45 : -0.45);
    const x = this.pos.x - Math.sin(a) * 26;
    const z = this.pos.z - Math.cos(a) * 26;
    this.lantern.position.set(x, heightAt(x, z) + 1.3, z);
    this.lantern.visible = true;
    this.lanternT = 25;
    this.lanternLook = 0;
  }

  private randomEvent() {
    const a = this.audio;
    const r = Math.random();
    const side = (Math.random() - 0.5) * 16;
    if (r < 0.2) {
      a?.snap(this.behind(7 + Math.random() * 6, side * 0.5), 1);
      this.spike += 0.2;
    } else if (r < 0.4) this.startFollower(10 + Math.random() * 10);
    else if (r < 0.52) {
      a?.knock(this.behind(20, side), 2 + Math.floor(Math.random() * 2));
      this.spike += 0.25;
    } else if (r < 0.64 && this.stage >= 2) {
      a?.whisper(this.behind(4, side * 0.3));
      this.spike += 0.3;
    } else if (r < 0.76) {
      this.flickerT = 0.5 + Math.random() * 1.3;
      this.spike += 0.15;
    } else if (r < 0.86) this.silenceT = 9 + Math.random() * 8;
    else if (r < 0.93 && this.stage >= 2) this.spawnLantern();
    else if (this.stage >= 1) {
      a?.buzz();
      const msgs = [
        "Телефон: 1 новое сообщение — «ты где?» Номер скрыт. Сети нет.",
        "Телефон: 1 новое сообщение — «не оборачивайся». Сети нет.",
        "Телефон: «Фото (1)». Не загружается.",
      ];
      this.say(msgs[Math.floor(Math.random() * msgs.length)], 5);
      this.spike += 0.25;
    }
  }

  private finish() {
    this.endT = 0;
    this.emit({ phase: "ending", prompt: "", subtitle: "" });
    if (document.pointerLockElement) document.exitPointerLock();
    this.audio?.engine(new THREE.Vector3(POI.car.x, this.pos.y + 0.6, POI.car.z));
    this.later(4.5, () => this.audio?.knock(this.behind(2), 3));
  }

  // ---------- игровой цикл ----------
  private loop = (now: number) => {
    if (!this.alive) return;
    this.raf = requestAnimationFrame(this.loop);
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    const phase = this.ui.phase;
    if (phase === "paused") return;
    this.time += dt;

    for (const t of [...this.timers]) {
      t.t -= dt;
      if (t.t <= 0) {
        this.timers.splice(this.timers.indexOf(t), 1);
        t.fn();
      }
    }

    if (phase === "play") this.movePlayer(dt);
    else this.vel.set(0, 0, 0);
    this.chunks.update(this.pos.x, this.pos.z, 1);
    this.frameDt = dt;
    this.updateCamera(dt);
    this.updateTorch(dt);
    if (phase !== "menu") this.updateDirector(dt);
    this.updateWorld(dt);
    this.render();
  };

  private movePlayer(dt: number) {
    const k = this.keys;
    let fx = (k.has("KeyD") || k.has("ArrowRight") ? 1 : 0) - (k.has("KeyA") || k.has("ArrowLeft") ? 1 : 0);
    let fz = (k.has("KeyW") || k.has("ArrowUp") ? 1 : 0) - (k.has("KeyS") || k.has("ArrowDown") ? 1 : 0);
    fx += this.touchMove.x;
    fz -= this.touchMove.y;
    const len = Math.hypot(fx, fz);
    if (len > 1) {
      fx /= len;
      fz /= len;
    }
    const crouch = k.has("KeyC") || k.has("ControlLeft");
    const wantRun = (k.has("ShiftLeft") || k.has("ShiftRight")) && fz > 0 && !crouch;
    if (this.stamina <= 0) this.exhausted = true;
    if (this.stamina > 0.35) this.exhausted = false;
    const run = wantRun && !this.exhausted && len > 0;
    this.stamina = clamp(this.stamina + (run ? -dt / 9 : dt / 12), 0, 1);
    let speed = crouch ? 1.1 : run ? 5 : 2.6;
    if (this.pos.y < WATER_Y + 0.02) speed *= 0.6;
    const sin = Math.sin(this.yaw);
    const cos = Math.cos(this.yaw);
    const want = new THREE.Vector3((fx * cos - fz * sin) * speed, 0, (-fx * sin - fz * cos) * speed);
    this.vel.lerp(want, 1 - Math.exp(-dt * 9));
    const next = this.pos.clone().addScaledVector(this.vel, dt);

    const colliders = [...this.chunks.collidersNear(next.x, next.z), ...this.world.colliders];
    for (let pass = 0; pass < 2; pass++)
      for (const c of colliders) {
        const dx = next.x - c.x;
        const dz = next.z - c.z;
        const min = c.r + 0.3;
        const d2 = dx * dx + dz * dz;
        if (d2 < min * min && d2 > 1e-6) {
          const d = Math.sqrt(d2);
          next.x = c.x + (dx / d) * min;
          next.z = c.z + (dz / d) * min;
        }
      }
    // не даём уйти слишком далеко
    const off = trailDist(next.x, next.z);
    if (off > 70 && !this.flags.has("far")) {
      this.flags.add("far");
      this.say("Меток не видно. Если уйду дальше — не вернусь.", 4);
      this.later(30, () => this.flags.delete("far"));
    }
    if (off > 110 && off > trailDist(this.pos.x, this.pos.z)) {
      next.x = this.pos.x;
      next.z = this.pos.z;
    }
    const moved = Math.hypot(next.x - this.pos.x, next.z - this.pos.z);
    this.pos.x = next.x;
    this.pos.z = next.z;
    const inCabin = Math.abs(this.pos.x - POI.cabin.x) < 2.7 && Math.abs(this.pos.z - POI.cabin.z) < 2.3;
    const ground = Math.max(heightAt(this.pos.x, this.pos.z), WATER_Y - 0.45) + (inCabin ? 0.07 : 0);
    this.pos.y += (ground - this.pos.y) * (1 - Math.exp(-dt * 14));
    this.eye += ((crouch ? 1.15 : EYE) - this.eye) * (1 - Math.exp(-dt * 8));

    // шаги
    const stride = run ? 1.25 : 0.82;
    this.bob += (moved / stride) * Math.PI;
    this.stepPhase += moved;
    if (this.stepPhase > stride) {
      this.stepPhase = 0;
      this.audio?.footstep(this.surface(inCabin), crouch ? 0.16 : run ? 0.75 : 0.42);
    }
  }

  private surface(inCabin: boolean): Surface {
    if (inCabin) return "wood";
    if (heightAt(this.pos.x, this.pos.z) < WATER_Y) return "water";
    if (roadDist(this.pos.x, this.pos.z) < 3.4) return "road";
    const b = biome(this.pos.x, this.pos.z);
    if (b.rocky > 0.5) return "rock";
    if (b.birch > 0.5) return "leaves";
    if (b.meadow > 0.5 || b.swamp > 0.5) return "grass";
    return "needles";
  }

  private headPose() {
    const speed = Math.hypot(this.vel.x, this.vel.z);
    const amp = Math.min(1, speed / 2.6);
    const breathe = Math.sin(this.time * (1.6 + this.dread * 2)) * 0.006 * (1 + this.dread * 2);
    const bobY = Math.abs(Math.sin(this.bob)) * 0.055 * amp;
    const bobX = Math.cos(this.bob) * 0.028 * amp;
    const p = new THREE.Vector3(
      this.pos.x + Math.cos(this.yaw) * bobX,
      this.pos.y + this.eye + bobY + breathe,
      this.pos.z - Math.sin(this.yaw) * bobX,
    );
    const q = new THREE.Quaternion().setFromEuler(
      new THREE.Euler(this.pitch + breathe * 0.4, this.yaw, Math.cos(this.bob) * 0.004 * amp, "YXZ"),
    );
    return { p, q };
  }

  private menuPose() {
    const portrait = this.camera.aspect < 0.9;
    const t = this.time * 0.11;
    const base = new THREE.Vector3(START.x, this.pos.y, START.z);
    const p = base.clone().add(new THREE.Vector3(-0.5 + Math.sin(t) * 0.7, 1.15 + Math.sin(t * 1.7) * 0.08, portrait ? 5 : 3.5));
    const look = base.clone().add(new THREE.Vector3(portrait ? 0 : -1.05, 1.55, -1));
    const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(p, look, new THREE.Vector3(0, 1, 0)));
    return { p, q };
  }

  private updateCamera(dt: number) {
    const phase = this.ui.phase;
    if (phase === "menu") {
      const m = this.menuPose();
      this.camera.position.copy(m.p);
      this.camera.quaternion.copy(m.q);
    } else if (phase === "intro") {
      this.introT += dt / 3.6;
      const a = this.menuPose();
      const b = this.headPose();
      const t = smooth(0, 1, this.introT);
      // облёт: камера заходит за спину и «входит» в голову
      const mid = new THREE.Vector3(START.x + 2.1, this.pos.y + 2.1, START.z + 1.6);
      const p = a.p
        .clone()
        .multiplyScalar((1 - t) * (1 - t))
        .addScaledVector(mid, 2 * (1 - t) * t)
        .addScaledVector(b.p, t * t);
      this.camera.position.copy(p);
      this.camera.quaternion.slerpQuaternions(a.q, b.q, smooth(0, 0.8, t));
      if (this.introT >= 1) {
        this.emit({ phase: "play" });
        this.say("01:12. Старая лесная дорога. Машина заглохла сама по себе.", 4.5);
        this.say("Телефон не ловит. Метки на деревьях — туда ушли туристы.", 4.5);
        this.say("F или клик — фонарик. E — взаимодействие.", 4);
      }
    } else {
      const h = this.headPose();
      this.camera.position.copy(h.p);
      this.camera.quaternion.copy(h.q);
      if (phase === "ending") {
        this.endT += dt;
        // взгляд медленно поворачивается к открытой двери
        const dx = POI.car.x + 0.4 - this.pos.x;
        const dz = POI.car.z - this.pos.z;
        const target = Math.atan2(-dx, -dz);
        const diff = Math.atan2(Math.sin(target - this.yaw), Math.cos(target - this.yaw));
        this.yaw += diff * dt * 0.8;
        this.pitch += (-0.25 - this.pitch) * dt * 0.8;
      }
    }
    this.camera.updateMatrixWorld();
  }

  private updateTorch(dt: number) {
    const phase = this.ui.phase;
    const third = phase === "menu" || (phase === "intro" && this.introT < 0.82);
    const speed = Math.hypot(this.vel.x, this.vel.z);
    const bodyYaw = third ? Math.PI + 0.18 : this.yaw;

    // тело: ступни под камерой, чуть смещены назад
    const b = this.body.root;
    b.rotation.y = bodyYaw + Math.PI;
    const back = third ? 0 : 0.24 + Math.max(0, -this.pitch) * 0.04;
    b.position.set(this.pos.x + Math.sin(bodyYaw) * back, this.pos.y - (EYE - this.eye) * 0.75, this.pos.z + Math.cos(bodyYaw) * back);

    let handPos: THREE.Vector3;
    let dir: THREE.Vector3;
    let quat: THREE.Quaternion;
    if (third) {
      const e = new THREE.Euler(-0.3, bodyYaw, 0, "YXZ");
      quat = new THREE.Quaternion().setFromEuler(e);
      dir = new THREE.Vector3(0, 0, -1).applyQuaternion(quat);
      handPos = new THREE.Vector3(0.27, 1.06, -0.3).applyAxisAngle(new THREE.Vector3(0, 1, 0), bodyYaw).add(b.position);
      this.handQuat.copy(this.camera.quaternion);
    } else {
      // фонарик слегка отстаёт от взгляда
      this.handQuat.slerp(this.camera.quaternion, 1 - Math.exp(-dt * 11));
      quat = this.handQuat;
      const sway = Math.min(1, speed / 2.6);
      handPos = new THREE.Vector3(
        0.21 + Math.cos(this.bob) * 0.012 * sway,
        -0.24 + Math.abs(Math.sin(this.bob)) * 0.016 * sway,
        -0.45,
      )
        .applyQuaternion(quat)
        .add(this.camera.position);
      dir = new THREE.Vector3(-0.035, 0.035, -1).normalize().applyQuaternion(quat);
    }
    this.torch.group.position.copy(handPos);
    this.torch.group.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, -1), dir);
    // кисть чуть сзади рукояти, внутри обхватывания пальцев
    const wrist = handPos.clone().addScaledVector(dir, -0.075);
    this.body.update(dt, speed, !third, third, handPos, wrist, dir);

    // батарея и мерцание
    if (this.flashOn && phase === "play") this.battery = Math.max(0, this.battery - dt * 0.2);
    let power = this.flashOn ? 1 : 0;
    if (this.battery < 20) {
      power *= 0.3 + 0.7 * (this.battery / 20);
      if (Math.random() < 0.02) this.flickerT = Math.max(this.flickerT, 0.15);
    }
    if (this.flickerT > 0) {
      this.flickerT -= dt;
      power *= Math.sin(this.time * 47) + Math.sin(this.time * 31) > 0.2 ? 0.08 : 0.85;
    }
    const lensPos = handPos.clone().addScaledVector(dir, 0.17);
    this.flash.position.copy(lensPos);
    this.flash.target.position.copy(lensPos).addScaledVector(dir, 10);
    this.flash.target.updateMatrixWorld();
    this.flash.intensity = 130 * power;
    this.fill.position.copy(this.camera.position).add(new THREE.Vector3(-0.15, 0.1, 0));
    this.fill.intensity = third ? 0 : 0.22 * power;
    this.torch.lens.color.setRGB(0.03 + power * 3, 0.03 + power * 2.7, 0.03 + power * 2.2);
  }

  private updateDirector(dt: number) {
    const phase = this.ui.phase;
    if (phase === "play") {
      // случайные события
      this.eventT -= dt;
      if (this.eventT <= 0) {
        this.eventT = 20 + Math.random() * 22 - this.stage * 2;
        if (this.stage > 0 && !this.flags.has("radio")) this.randomEvent();
        else if (this.stage === 4) this.randomEvent();
        else this.audio?.snap(this.behind(16, 8), 0.6);
      }
      // «шаги за спиной»
      const f = this.follower;
      if (f.t > 0) {
        f.t -= dt;
        f.next -= dt;
        const moving = Math.hypot(this.vel.x, this.vel.z) > 0.8;
        if (moving) f.stop = 2;
        if (f.next <= 0 && f.stop > 0) {
          f.next = Math.hypot(this.vel.x, this.vel.z) > 3.5 ? 0.33 : moving ? 0.58 : 0.75;
          if (!moving) {
            f.stop--;
            if (f.stop === 0) {
              this.spike += 0.35;
              if (!this.flags.has("stopped")) {
                this.flags.add("stopped");
                this.later(1.5, () => this.say("Я остановился. А шаги — ещё нет.", 3.5));
              }
            }
          }
          this.audio?.footstep("leaves", 0.45, this.behind(8, 1.5));
          this.spike = Math.min(0.5, this.spike + 0.02);
        }
      }
      // прохождение у меток
      for (const [key, p, text] of [
        ["camp", POI.camp, "Палатка… Лагерь брошен."],
        ["well", POI.well, "Старый колодец. Кто поставил здесь эти камни?"],
        ["cabin", POI.cabin, "Сторожка. Внутри горит лампа."],
        ["tower", POI.tower, "Пожарная вышка. Рация должна быть внизу."],
      ] as const) {
        if (!this.flags.has("v_" + key) && Math.hypot(this.pos.x - p.x, this.pos.z - p.z) < p.r + 7) {
          this.flags.add("v_" + key);
          this.say(text, 4);
        }
      }
      // пока вы не видите, палатка меняется
      if (this.stage >= 3 && !this.flags.has("tent")) {
        this.flags.add("tent");
        this.world.tent.visible = false;
      }
    }

    // далёкий огонёк гаснет, если на него смотреть
    if (this.lantern.visible) {
      this.lanternT -= dt;
      const to = this.lantern.position.clone().sub(this.camera.position);
      const d = to.length();
      const look = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion).dot(to.normalize());
      if (look > 0.97) this.lanternLook += dt;
      this.lantern.material.opacity = 0.8 + Math.sin(this.time * 9) * 0.15;
      if (this.lanternLook > 1.1 || d < 15 || this.lanternT <= 0) {
        this.lantern.visible = false;
        if (this.lanternLook > 1.1) {
          this.spike += 0.4;
          this.audio?.boom(0.5);
          this.say("Там был свет. Фонарь. И он погас.", 3.5);
        }
      }
    }

    // субтитры
    if (this.subtitleT > 0) {
      this.subtitleT -= dt;
      if (this.subtitleT <= 0) this.emit({ subtitle: "" });
    } else if (this.subtitleQueue.length && phase !== "note") {
      const s = this.subtitleQueue.shift()!;
      this.subtitleT = s.dur;
      this.emit({ subtitle: s.text });
    }

    // поиск объекта взаимодействия
    this.target = null;
    if (phase === "play") {
      const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
      let best = 0.72;
      for (const it of this.world.items) {
        if (it.taken) continue;
        const to = it.pos.clone().sub(this.camera.position);
        const range = it.kind === "car" ? 2.8 : 2.6;
        const d = to.length();
        if (d > range) continue;
        const dot = fwd.dot(to.normalize());
        if (dot > best) {
          best = dot;
          this.target = it;
        }
      }
    }

    // HUD
    const goal = [POI.camp, POI.well, POI.cabin, POI.tower, POI.car][this.stage];
    const dx = goal.x - this.pos.x;
    const dz = goal.z - this.pos.z;
    const rel = Math.atan2(dx, -dz) + this.yaw;
    const mins = 72 + Math.floor(this.time / 6);
    this.emit({
      prompt: this.target ? this.target.label : "",
      battery: Math.round(this.battery),
      stamina: Math.round(this.stamina * 25) / 25,
      bearing: Math.round((Math.atan2(Math.sin(rel), Math.cos(rel)) * 180) / Math.PI / 2) * 2,
      distance: Math.round(Math.hypot(dx, dz)),
      time: `0${Math.floor(mins / 60) % 10}:${String(mins % 60).padStart(2, "0")}`,
    });
  }

  private updateWorld(dt: number) {
    const w = this.world;
    const t = this.time;
    const phase = this.ui.phase;
    windUniform.value = t;
    this.chunks.animate(t);
    this.sky.mat.uniforms.uTime.value = t;
    this.sky.mesh.position.copy(this.camera.position);

    // луна и её тени следуют за игроком (с привязкой к текселям)
    const texel = 76 / this.moon.shadow.mapSize.x;
    const cx = Math.round(this.pos.x / texel) * texel;
    const cz = Math.round(this.pos.z / texel) * texel;
    this.moon.target.position.set(cx, Math.round(this.pos.y), cz);
    this.moon.position.copy(this.moon.target.position).addScaledVector(MOON_DIR, 90);
    this.moon.target.updateMatrixWorld();

    const fireD = Math.hypot(this.pos.x - POI.camp.x, this.pos.z - POI.camp.z);
    const lampD = Math.hypot(this.pos.x - POI.cabin.x, this.pos.z - POI.cabin.z);
    this.fire.intensity = 4 + Math.sin(t * 7) * 0.8 + Math.sin(t * 17) * 0.5;
    this.lamp.intensity = 6 + Math.sin(t * 11) * 0.4 + (this.flickerT > 0 ? -4 : 0);
    const menu = phase === "menu" ? 1 : phase === "intro" ? 1 - smooth(0, 0.8, this.introT) : 0;
    this.menuLight.intensity = 5 * menu;
    this.menuLight.position.set(START.x - 1.4, this.pos.y + 2, START.z + 1.6);

    // светоотражающие метки
    const dir = this.flash.target.position.clone().sub(this.flash.position).normalize();
    const col = new THREE.Color();
    const v = new THREE.Vector3();
    const on = this.flash.intensity / 130;
    w.marks.forEach((m, i) => {
      v.set(m.x, m.y + 0.88, m.z).sub(this.flash.position);
      const d = v.length();
      const hit = d < 45 ? smooth(0.86, 0.95, v.normalize().dot(dir)) * clamp(1.3 - d / 40, 0, 1) * on : 0;
      col.setRGB(0.012 + hit * 2.6, 0.004 + hit * 0.85, 0.002 + hit * 0.08);
      w.tags.setColorAt(i, col);
    });
    w.tags.instanceColor!.needsUpdate = true;

    // маяк, машина, рация
    const blink = Math.sin(t * 2.2) > 0.55 ? 1 : 0.06;
    w.beaconMat.color.setRGB(3 * blink, 0.1 * blink, 0.05 * blink);
    w.radioLed.visible = Math.sin(t * 6) > -0.3;
    const carD = Math.hypot(this.pos.x - POI.car.x, this.pos.z - POI.car.z);
    if (this.radioDone && carD < 45) {
      w.headMat.color.setRGB(5, 4.6, 3.6);
      w.tailMat.color.setRGB(2.5, 0.1, 0.05);
      w.door.rotation.y += (-1.0 - w.door.rotation.y) * dt * 2;
      if (!this.flags.has("lights")) {
        this.flags.add("lights");
        this.say("Фары горят. Водительская дверь открыта…", 4);
        this.spike += 0.5;
      }
    }

    // напряжение
    let target = 0.08 + this.stage * 0.07 + (this.flashOn ? 0 : 0.25) + (this.silenceT > 0 ? 0.2 : 0);
    if (fireD < 5 || lampD < 3) target *= 0.6;
    if (phase === "menu") target = 0;
    this.silenceT -= dt;
    this.spike = Math.max(0, this.spike - dt * 0.035);
    this.dread = lerp(this.dread, clamp(target + this.spike, 0, 1), 1 - Math.exp(-dt * 1.2));

    const bi = biome(this.pos.x, this.pos.z);
    if (this.audio) {
      this.audio.update(dt, this.camera, {
        swamp: bi.swamp,
        rocky: bi.rocky,
        birch: bi.birch,
        fire: smooth(16, 2, fireD),
        dread: this.dread,
        silence: this.silenceT > 0 || phase === "ending",
      });
      gustUniform.value = this.silenceT > 0 ? Math.max(0.15, gustUniform.value - dt) : 0.5 + this.audio.gust;
    }
  }

  private render() {
    const cam = this.camera;
    const vu = this.post.volumetric.uniforms;
    const fu = this.post.final.uniforms;
    const bi = biome(this.pos.x, this.pos.z);
    vu.uTime.value = this.time;
    vu.uDensity.value = lerp(vu.uDensity.value, 0.019 + bi.swamp * 0.02 + (this.silenceT > 0 ? 0.008 : 0) - bi.rocky * 0.004, 0.02);
    vu.uGroundY.value = lerp(vu.uGroundY.value, this.pos.y, 0.04);
    vu.uMoonDir.value.copy(MOON_DIR);
    vu.uMoonColor.value.setRGB(0.15, 0.027, 0.02);
    vu.uAmbient.value.setRGB(0.0042, 0.0038, 0.0072);
    vu.uFlashPos.value.copy(this.flash.position);
    vu.uFlashDir.value.copy(this.flash.target.position).sub(this.flash.position).normalize();
    vu.uFlashColor.value.setRGB(1.25, 1.08, 0.82);
    vu.uFlashCos.value = Math.cos(this.flash.angle);
    vu.uFlashCosInner.value = Math.cos(this.flash.angle * 0.3);
    vu.uFlashOn.value = this.flash.intensity / 130;

    // положение луны и маяка на экране
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion);
    const moonP = cam.position.clone().addScaledVector(MOON_DIR, 100).project(cam);
    const moonScreen = new THREE.Vector2(moonP.x * 0.5 + 0.5, moonP.y * 0.5 + 0.5);
    const moonVis = smooth(0.25, 0.65, fwd.dot(MOON_DIR));
    const bp = this.world.beacon.getWorldPosition(new THREE.Vector3());
    const bd = bp.distanceTo(cam.position);
    const bs = bp.project(cam);
    fu.uBeaconPos.value.set(bs.x * 0.5 + 0.5, bs.y * 0.5 + 0.5);
    fu.uBeacon.value = bs.z < 1 && this.ui.phase !== "menu" ? (Math.sin(this.time * 2.2) > 0.55 ? smooth(25, 90, bd) : 0) : 0;

    fu.uTime.value = this.time;
    fu.uDread.value = this.dread;
    fu.uLens.value = this.ui.phase === "menu" ? 0.5 : 1;
    let fade = Math.max(0, fu.uFade.value - this.frameDt * 0.7);
    if (this.ui.phase === "ending") fade = smooth(7, 10, this.endT);
    fu.uFade.value = fade;

    this.post.render(this.scene, cam, moonScreen, moonVis, () => {
      vu.tMoonShadow.value = this.moon.shadow.map!.depthTexture;
      vu.uMoonMat.value.copy(this.moon.shadow.matrix);
      vu.tFlashShadow.value = this.flash.shadow.map!.depthTexture;
      vu.uFlashMat.value.copy(this.flash.shadow.matrix);
    });
  }

  dispose() {
    this.alive = false;
    cancelAnimationFrame(this.raf);
    this.cleanup.forEach((f) => f());
    this.audio?.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
