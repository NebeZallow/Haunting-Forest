// Звуковое окружение леса: всё синтезируется в реальном времени (WebAudio).
import * as THREE from "three";

export type Surface = "needles" | "leaves" | "rock" | "water" | "road" | "wood" | "grass";
export type AmbientState = {
  swamp: number;
  rocky: number;
  birch: number;
  fire: number;
  dread: number;
  silence: boolean;
};

const rand = (a: number, b: number) => a + Math.random() * (b - a);

export class AudioEngine {
  ctx: AudioContext;
  private master: GainNode;
  private verb: ConvolverNode;
  private verbIn: GainNode;
  private white: AudioBuffer;
  private brown: AudioBuffer;
  private windGain!: GainNode;
  private windFilter!: BiquadFilterNode;
  private leafGain!: GainNode;
  private howlGain!: GainNode;
  private howlFilter!: BiquadFilterNode;
  private insects: GainNode;
  private fireGain!: GainNode;
  private droneGain!: GainNode;
  private listenerPos = new THREE.Vector3();
  private timers: Record<string, number> = { cricket: 1, owl: 9, creak: 5, frog: 2, snap: 25, fire: 0, heart: 0, breath: 0, drip: 3, bird: 30 };
  private crickets: THREE.Vector3[] = [];
  private t = 0;
  gust = 1;

  constructor() {
    this.ctx = new AudioContext();
    const c = this.ctx;
    this.master = c.createGain();
    this.master.gain.value = 0.8;
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.ratio.value = 4;
    this.master.connect(comp).connect(c.destination);

    this.white = this.noise(2.5, false);
    this.brown = this.noise(5, true);

    this.verb = c.createConvolver();
    const len = c.sampleRate * 2.8;
    const ir = c.createBuffer(2, len, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        lp += ((Math.random() * 2 - 1) - lp) * 0.35;
        d[i] = lp * Math.pow(1 - i / len, 3.2);
      }
    }
    this.verb.buffer = ir;
    this.verbIn = c.createGain();
    this.verbIn.gain.value = 0.55;
    this.verbIn.connect(this.verb).connect(this.master);
    this.insects = c.createGain();
    this.insects.connect(this.master);
    this.startBeds();
  }

  setVolume(v: number) {
    this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05);
  }

  private noise(sec: number, brown: boolean) {
    const b = this.ctx.createBuffer(1, this.ctx.sampleRate * sec, this.ctx.sampleRate);
    const d = b.getChannelData(0);
    let last = 0;
    for (let i = 0; i < d.length; i++) {
      const w = Math.random() * 2 - 1;
      if (brown) {
        last = (last + 0.02 * w) / 1.02;
        d[i] = last * 3.5;
      } else d[i] = w;
    }
    return b;
  }

  private loop(buf: AudioBuffer, type: BiquadFilterType, freq: number, q: number, gain: number) {
    const c = this.ctx;
    const s = c.createBufferSource();
    s.buffer = buf;
    s.loop = true;
    const f = c.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = c.createGain();
    g.gain.value = gain;
    s.connect(f).connect(g).connect(this.master);
    s.start(0, Math.random() * buf.duration);
    return { f, g };
  }

  private startBeds() {
    const wind = this.loop(this.brown, "lowpass", 300, 0.4, 0.3);
    this.windGain = wind.g;
    this.windFilter = wind.f;
    this.leafGain = this.loop(this.white, "bandpass", 3400, 0.5, 0.01).g;
    const howl = this.loop(this.white, "bandpass", 420, 14, 0);
    this.howlGain = howl.g;
    this.howlFilter = howl.f;
    this.fireGain = this.loop(this.brown, "lowpass", 600, 0.7, 0).g;
    // низкий тревожный гул
    const c = this.ctx;
    this.droneGain = c.createGain();
    this.droneGain.gain.value = 0;
    const lp = c.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 190;
    for (const [f, type] of [
      [43.6, "sine"],
      [46.2, "sine"],
      [65.4, "triangle"],
      [92.7, "sawtooth"],
    ] as const) {
      const o = c.createOscillator();
      o.type = type;
      o.frequency.value = f;
      const g = c.createGain();
      g.gain.value = type === "sawtooth" ? 0.08 : 0.4;
      o.connect(g).connect(lp);
      o.start();
    }
    lp.connect(this.droneGain).connect(this.master);
    this.droneGain.connect(this.verbIn);
  }

  /** Выход с 3D-позиционированием (или напрямую, если позиция не задана) */
  private out(pos?: THREE.Vector3, wet = 0.4, bus: AudioNode = this.master): AudioNode {
    const c = this.ctx;
    const g = c.createGain();
    if (pos) {
      const p = c.createPanner();
      p.panningModel = "HRTF";
      p.distanceModel = "inverse";
      p.refDistance = 4;
      p.rolloffFactor = 0.8;
      p.positionX.value = pos.x;
      p.positionY.value = pos.y;
      p.positionZ.value = pos.z;
      g.connect(p).connect(bus);
    } else g.connect(bus);
    const s = c.createGain();
    s.gain.value = wet;
    g.connect(s).connect(this.verbIn);
    return g;
  }

  private burst(
    dest: AudioNode,
    when: number,
    dur: number,
    type: BiquadFilterType,
    freq: number,
    q: number,
    vol: number,
    endFreq?: number,
    attack = 0.004,
  ) {
    const c = this.ctx;
    const s = c.createBufferSource();
    s.buffer = this.white;
    const f = c.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, when);
    if (endFreq) f.frequency.exponentialRampToValueAtTime(endFreq, when + dur);
    f.Q.value = q;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, when);
    g.gain.exponentialRampToValueAtTime(vol, when + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
    s.connect(f).connect(g).connect(dest);
    s.start(when, Math.random() * 1.5, dur + 0.05);
  }

  private tone(
    dest: AudioNode,
    when: number,
    dur: number,
    f0: number,
    f1: number,
    vol: number,
    type: OscillatorType = "sine",
    attack = 0.02,
  ) {
    const c = this.ctx;
    const o = c.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, when);
    o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), when + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, when);
    g.gain.exponentialRampToValueAtTime(vol, when + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
    o.connect(g).connect(dest);
    o.start(when);
    o.stop(when + dur + 0.05);
  }

  // ---------- разовые звуки ----------
  footstep(s: Surface, vol: number, pos?: THREE.Vector3) {
    const t = this.ctx.currentTime;
    const d = this.out(pos, pos ? 0.6 : 0.12);
    const v = vol * rand(0.8, 1.15) * (pos ? 1.8 : 1);
    this.burst(d, t, 0.12, "lowpass", rand(150, 230), 1, v * 0.7);
    if (s === "leaves" || s === "needles" || s === "grass") {
      const n = s === "leaves" ? 7 : 4;
      for (let i = 0; i < n; i++)
        this.burst(d, t + rand(0, 0.11), rand(0.02, 0.07), "bandpass", rand(1800, s === "grass" ? 3800 : 5800), 1.2, v * rand(0.08, 0.22));
    } else if (s === "road" || s === "rock") {
      this.burst(d, t, 0.05, "bandpass", rand(1100, 2000), 2, v * 0.3);
      for (let i = 0; i < (s === "road" ? 6 : 2); i++)
        this.burst(d, t + rand(0.01, 0.13), 0.015, "highpass", 3500, 1, v * rand(0.04, 0.14));
    } else if (s === "water") {
      this.burst(d, t, 0.3, "bandpass", 700, 1.4, v * 0.55, 2200, 0.02);
      this.burst(d, t + 0.08, 0.2, "highpass", 2500, 0.7, v * 0.16);
    } else {
      this.tone(d, t, 0.14, rand(95, 130), 60, v * 0.55, "triangle", 0.004);
      this.burst(d, t, 0.06, "bandpass", 700, 4, v * 0.35);
    }
  }

  flashlightClick(on: boolean) {
    const t = this.ctx.currentTime;
    const d = this.out(undefined, 0.08);
    this.burst(d, t, 0.018, "bandpass", on ? 3600 : 2900, 3, 0.75, undefined, 0.001);
    this.tone(d, t, 0.025, on ? 2100 : 1500, 900, 0.14, "square", 0.001);
    this.burst(d, t + 0.045, 0.02, "bandpass", on ? 2400 : 2000, 4, 0.45, undefined, 0.001);
  }

  snap(pos: THREE.Vector3, vol = 1) {
    const t = this.ctx.currentTime;
    const d = this.out(pos, 0.8);
    this.burst(d, t, 0.06, "highpass", 1200, 0.8, 1.6 * vol, undefined, 0.001);
    this.burst(d, t + 0.02, 0.1, "bandpass", 700, 2, 1.0 * vol);
    for (let i = 0; i < 4; i++) this.burst(d, t + rand(0.08, 0.5), 0.03, "bandpass", rand(1500, 4000), 2, 0.3 * vol);
  }

  knock(pos: THREE.Vector3, count = 3) {
    const t = this.ctx.currentTime;
    const d = this.out(pos, 0.9);
    for (let i = 0; i < count; i++) {
      const w = t + i * 0.72;
      this.tone(d, w, 0.3, 190, 82, 2.2, "sine", 0.003);
      this.burst(d, w, 0.09, "bandpass", 520, 5, 2.4, undefined, 0.001);
    }
  }

  owl(pos: THREE.Vector3) {
    const t = this.ctx.currentTime;
    const d = this.out(pos, 0.9);
    [0, 0.55, 0.85, 1.25].forEach((o, i) => this.tone(d, t + o, i === 3 ? 0.7 : 0.28, 390, 340, 0.55, "sine", 0.07));
  }

  private creak(pos: THREE.Vector3) {
    const c = this.ctx;
    const t = c.currentTime;
    const o = c.createOscillator();
    o.type = "sawtooth";
    o.frequency.setValueAtTime(rand(38, 70), t);
    o.frequency.linearRampToValueAtTime(rand(20, 45), t + 1.6);
    const f = c.createBiquadFilter();
    f.type = "bandpass";
    f.frequency.value = rand(500, 1100);
    f.Q.value = 8;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.5, t + 0.5);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.7);
    o.connect(f).connect(g).connect(this.out(pos, 0.6));
    o.start(t);
    o.stop(t + 1.8);
  }

  whisper(pos: THREE.Vector3) {
    const t = this.ctx.currentTime;
    const d = this.out(pos, 0.7);
    let w = t;
    for (let i = 0; i < 9; i++) {
      const dur = rand(0.1, 0.28);
      this.burst(d, w, dur, "bandpass", rand(700, 1300), 7, rand(0.7, 1.4), rand(1400, 2600), dur * 0.4);
      this.burst(d, w, dur, "bandpass", rand(2400, 3400), 9, rand(0.3, 0.6), undefined, dur * 0.4);
      w += dur * rand(0.8, 1.35);
    }
  }

  /** Искажённый голос из рации: помехи + «формантное» бормотание */
  radio(dur: number, voice = true) {
    const t = this.ctx.currentTime;
    const d = this.out(undefined, 0.15);
    this.burst(d, t, dur, "bandpass", 2100, 0.8, 0.09, undefined, 0.05);
    this.burst(d, t, 0.09, "highpass", 1000, 1, 0.5);
    this.burst(d, t + dur - 0.1, 0.1, "highpass", 1000, 1, 0.4);
    if (!voice) return;
    let w = t + 0.2;
    while (w < t + dur - 0.3) {
      const len = rand(0.07, 0.19);
      const base = rand(100, 150);
      const c = this.ctx;
      const f = c.createBiquadFilter();
      f.type = "bandpass";
      f.frequency.value = rand(500, 1700);
      f.Q.value = 4;
      f.connect(d);
      this.tone(f, w, len, base, base * rand(0.85, 1.12), 0.5, "sawtooth", 0.02);
      w += len + (Math.random() < 0.15 ? rand(0.15, 0.35) : 0.015);
    }
  }

  paper() {
    const t = this.ctx.currentTime;
    const d = this.out(undefined, 0.1);
    for (let i = 0; i < 9; i++) this.burst(d, t + rand(0, 0.35), rand(0.02, 0.09), "highpass", rand(2500, 6000), 0.7, rand(0.05, 0.16));
  }

  pickup() {
    const t = this.ctx.currentTime;
    const d = this.out(undefined, 0.1);
    this.burst(d, t, 0.05, "bandpass", 2600, 3, 0.3);
    this.burst(d, t + 0.09, 0.04, "bandpass", 4100, 3, 0.25);
  }

  boom(vol = 1) {
    const t = this.ctx.currentTime;
    const d = this.out(undefined, 0.8);
    this.tone(d, t, 3.5, 62, 28, 0.7 * vol, "sine", 0.05);
    this.burst(d, t, 2.5, "lowpass", 240, 0.5, 0.5 * vol, 60, 0.3);
  }

  buzz() {
    const t = this.ctx.currentTime;
    const d = this.out(undefined, 0.05);
    for (const o of [0, 0.55]) {
      this.tone(d, t + o, 0.38, 172, 170, 0.13, "square", 0.01);
      this.burst(d, t + o, 0.38, "bandpass", 340, 6, 0.12, undefined, 0.02);
    }
  }

  horn(pos: THREE.Vector3) {
    const t = this.ctx.currentTime;
    const d = this.out(pos, 1);
    for (let i = 0; i < 6; i++) {
      this.tone(d, t + i * 0.8, 0.42, 410, 405, 2.2, "sawtooth", 0.02);
      this.tone(d, t + i * 0.8, 0.42, 515, 510, 1.6, "square", 0.02);
    }
  }

  engine(pos: THREE.Vector3) {
    const t = this.ctx.currentTime;
    const d = this.out(pos, 0.4);
    for (let i = 0; i < 9; i++) this.burst(d, t + i * 0.16, 0.13, "lowpass", 350, 3, 1.4);
    this.tone(d, t + 1.4, 6, 48, 36, 0.9, "sawtooth", 0.3);
  }

  // ---------- непрерывное окружение ----------
  update(dt: number, cam: THREE.Camera, a: AmbientState) {
    const c = this.ctx;
    if (c.state !== "running") return;
    const now = c.currentTime;
    this.t += dt;
    cam.getWorldPosition(this.listenerPos);
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion);
    const L = c.listener;
    if (L.positionX) {
      L.positionX.value = this.listenerPos.x;
      L.positionY.value = this.listenerPos.y;
      L.positionZ.value = this.listenerPos.z;
      L.forwardX.value = fwd.x;
      L.forwardY.value = fwd.y;
      L.forwardZ.value = fwd.z;
      L.upY.value = 1;
    } else {
      L.setPosition(this.listenerPos.x, this.listenerPos.y, this.listenerPos.z);
      L.setOrientation(fwd.x, fwd.y, fwd.z, 0, 1, 0);
    }

    const g = 0.6 + 0.3 * Math.sin(this.t * 0.13) + 0.25 * Math.sin(this.t * 0.37 + 2) * Math.sin(this.t * 0.07);
    this.gust = g;
    const hush = a.silence ? 0.15 : 1;
    this.windGain.gain.setTargetAtTime((0.12 + g * 0.22 + a.rocky * 0.15) * (a.silence ? 0.35 : 1), now, 0.7);
    this.windFilter.frequency.setTargetAtTime(160 + g * 330, now, 0.8);
    this.leafGain.gain.setTargetAtTime((0.004 + Math.max(0, g - 0.45) * 0.05) * (1 + a.birch * 1.6) * hush, now, 0.5);
    this.howlGain.gain.setTargetAtTime(Math.max(0, g - 0.75) * (0.12 + a.rocky * 0.35), now, 1.2);
    this.howlFilter.frequency.setTargetAtTime(330 + g * 220, now, 1.5);
    this.insects.gain.setTargetAtTime(a.silence ? 0 : 1, now, a.silence ? 0.15 : 4);
    this.fireGain.gain.setTargetAtTime(a.fire * 0.12, now, 0.3);
    this.droneGain.gain.setTargetAtTime(0.035 + a.dread * 0.2, now, 2);

    const around = (min: number, max: number, y = 0) => {
      const ang = Math.random() * Math.PI * 2;
      const r = rand(min, max);
      return new THREE.Vector3(
        this.listenerPos.x + Math.cos(ang) * r,
        this.listenerPos.y + y,
        this.listenerPos.z + Math.sin(ang) * r,
      );
    };
    const tick = (k: string) => (this.timers[k] -= dt) <= 0;

    if (tick("cricket")) {
      this.timers.cricket = rand(0.18, 0.55);
      // несколько «постоянных» сверчков вокруг игрока
      if (this.crickets.length < 5) this.crickets.push(around(6, 18, -1.4));
      const i = Math.floor(Math.random() * this.crickets.length);
      if (this.crickets[i].distanceTo(this.listenerPos) > 24) this.crickets[i] = around(8, 18, -1.4);
      const d = this.out(this.crickets[i], 0.25, this.insects);
      const f = 4100 + i * 190;
      for (let k = 0; k < 4; k++) this.tone(d, now + k * 0.045, 0.028, f, f, 0.07 * (1 - a.rocky * 0.6), "sine", 0.005);
    }
    if (tick("frog")) {
      this.timers.frog = rand(0.4, 2.2);
      if (a.swamp > 0.3 && !a.silence) {
        const d = this.out(around(8, 22, -1.5), 0.5, this.insects);
        const f = rand(150, 320);
        for (let k = 0; k < 5; k++) this.tone(d, now + k * 0.055, 0.04, f, f * 0.8, 0.45 * a.swamp, "square", 0.004);
      }
    }
    if (tick("drip")) {
      this.timers.drip = rand(0.6, 4);
      if (a.swamp > 0.3) this.tone(this.out(around(2, 9, -1.5), 0.6), now, 0.08, rand(700, 1100), rand(1700, 2400), 0.14, "sine", 0.004);
    }
    if (tick("owl")) {
      this.timers.owl = rand(22, 55);
      if (!a.silence) this.owl(around(25, 45, 8));
    }
    if (tick("bird")) {
      this.timers.bird = rand(35, 80);
      if (!a.silence) {
        // козодой / ночная птица
        const d = this.out(around(20, 40, 6), 0.9);
        for (let k = 0; k < 14; k++) this.tone(d, now + k * 0.07, 0.05, 1250 + (k % 2) * 180, 1100, 0.18, "triangle", 0.005);
      }
    }
    if (tick("creak")) {
      this.timers.creak = rand(7, 20) / Math.max(0.5, g);
      this.creak(around(5, 16, 4));
    }
    if (tick("snap")) {
      this.timers.snap = rand(18, 45) - a.dread * 10;
      this.snap(around(12, 28, -1.4), 0.5);
    }
    if (tick("fire")) {
      this.timers.fire = rand(0.05, 0.4);
      if (a.fire > 0.05) this.burst(this.out(undefined, 0.1), now, 0.012, "highpass", rand(1500, 4000), 1, rand(0.03, 0.2) * a.fire);
    }
    if (a.dread > 0.35 && tick("heart")) {
      this.timers.heart = 1.15 - a.dread * 0.55;
      const d = this.out(undefined, 0);
      const v = (a.dread - 0.3) * 1.1;
      this.tone(d, now, 0.16, 62, 38, v, "sine", 0.01);
      this.tone(d, now + 0.22, 0.14, 54, 34, v * 0.7, "sine", 0.01);
    }
    if (a.dread > 0.55 && tick("breath")) {
      this.timers.breath = 3.4 - a.dread * 1.6;
      const d = this.out(undefined, 0.05);
      this.burst(d, now, 0.8, "bandpass", 900, 1.6, 0.06 * a.dread, 1500, 0.4);
      this.burst(d, now + 1, 0.9, "bandpass", 1100, 1.2, 0.05 * a.dread, 500, 0.25);
    }
  }

  dispose() {
    void this.ctx.close();
  }
}
