// Все текстуры рисуются на canvas — никаких внешних файлов.
import * as THREE from "three";
import { mulberry32, fbm } from "./noise";

function make(w: number, h: number, draw: (g: CanvasRenderingContext2D, r: () => number) => void, repeat = false) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d")!;
  draw(g, mulberry32(w * 31 + h * 7 + draw.length));
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

/** Заливает прозрачные пиксели цветом соседей, чтобы мип-уровни не чернели */
function bleed(g: CanvasRenderingContext2D, color: [number, number, number]) {
  const img = g.getImageData(0, 0, g.canvas.width, g.canvas.height);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 8) {
      d[i] = color[0];
      d[i + 1] = color[1];
      d[i + 2] = color[2];
      d[i + 3] = 0;
    }
  }
  g.putImageData(img, 0, 0);
}

function needleBranch() {
  return make(256, 256, (g, r) => {
    // ветка растёт слева (ствол) направо
    const stem = (x0: number, y0: number, x1: number, y1: number, len: number) => {
      g.strokeStyle = "#2a1e14";
      g.lineWidth = 3;
      g.beginPath();
      g.moveTo(x0, y0);
      g.lineTo(x1, y1);
      g.stroke();
      const n = Math.floor(Math.hypot(x1 - x0, y1 - y0) / 2.2);
      const ang = Math.atan2(y1 - y0, x1 - x0);
      for (let i = 0; i < n; i++) {
        const t = i / n;
        const x = x0 + (x1 - x0) * t;
        const y = y0 + (y1 - y0) * t;
        for (const s of [-1, 1]) {
          const a = ang + s * (0.7 + r() * 0.5);
          const l = len * (0.6 + r() * 0.6) * (1 - t * 0.35);
          const v = 40 + r() * 45;
          g.strokeStyle = `rgb(${v * 0.55},${v},${v * 0.58})`;
          g.lineWidth = 2.2;
          g.beginPath();
          g.moveTo(x, y);
          g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
          g.stroke();
        }
      }
    };
    stem(4, 128, 248, 128, 30);
    for (let i = 0; i < 7; i++) {
      const x = 20 + i * 30;
      const l = 95 - i * 10;
      stem(x, 128, x + l * 0.6, 128 - l * 0.8, 17);
      stem(x + 10, 128, x + 10 + l * 0.6, 128 + l * 0.8, 17);
    }
    bleed(g, [28, 48, 30]);
  });
}

function leaves(base: [number, number, number], size: number) {
  return make(256, 256, (g, r) => {
    for (let i = 0; i < 260; i++) {
      const a = r() * Math.PI * 2;
      const d = Math.sqrt(r()) * 112;
      const k = 0.55 + r() * 0.75;
      g.fillStyle = `rgb(${base[0] * k},${base[1] * k},${base[2] * k})`;
      g.save();
      g.translate(128 + Math.cos(a) * d, 128 + Math.sin(a) * d);
      g.rotate(r() * 6.3);
      g.beginPath();
      g.ellipse(0, 0, size, size * 0.55, 0, 0, Math.PI * 2);
      g.fill();
      g.restore();
    }
    bleed(g, base);
  });
}

function grass() {
  return make(256, 256, (g, r) => {
    for (let i = 0; i < 70; i++) {
      const x = 30 + r() * 196;
      const h = 90 + r() * 160;
      const bend = (r() - 0.5) * 110;
      const v = 50 + r() * 60;
      g.fillStyle = r() < 0.3 ? `rgb(${v * 1.3},${v},${v * 0.5})` : `rgb(${v * 0.7},${v},${v * 0.45})`;
      g.beginPath();
      g.moveTo(x - 4, 256);
      g.quadraticCurveTo(x, 256 - h * 0.6, x + bend, 256 - h);
      g.quadraticCurveTo(x + 5, 256 - h * 0.6, x + 4, 256);
      g.fill();
    }
    bleed(g, [52, 66, 32]);
  });
}

function fern() {
  return make(128, 256, (g, r) => {
    g.strokeStyle = "#394a20";
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(64, 256);
    g.lineTo(64, 6);
    g.stroke();
    for (let y = 240; y > 12; y -= 11) {
      const w = 60 * Math.sin((Math.min(1, (256 - y) / 256 + 0.08)) * Math.PI) + 6;
      for (const s of [-1, 1]) {
        const v = 55 + r() * 45;
        g.fillStyle = `rgb(${v * 0.65},${v},${v * 0.42})`;
        g.beginPath();
        g.moveTo(64, y);
        g.quadraticCurveTo(64 + s * w * 0.6, y - 16, 64 + s * w, y - 14);
        g.quadraticCurveTo(64 + s * w * 0.5, y, 64, y + 6);
        g.fill();
      }
    }
    bleed(g, [44, 66, 30]);
  });
}

function bark() {
  return make(
    128,
    256,
    (g, r) => {
      g.fillStyle = "#4a3a2e";
      g.fillRect(0, 0, 128, 256);
      for (let i = 0; i < 900; i++) {
        const v = 20 + r() * 80;
        g.fillStyle = `rgba(${v * 1.15},${v * 0.9},${v * 0.72},0.8)`;
        g.fillRect(r() * 128, r() * 256, 1 + r() * 4, 6 + r() * 30);
      }
      for (let i = 0; i < 90; i++) {
        g.fillStyle = "rgba(8,5,3,0.75)";
        g.fillRect(r() * 128, r() * 256, 1.5 + r() * 2, 12 + r() * 40);
      }
    },
    true,
  );
}

function birchBark() {
  return make(
    128,
    256,
    (g, r) => {
      g.fillStyle = "#b9b5aa";
      g.fillRect(0, 0, 128, 256);
      for (let i = 0; i < 500; i++) {
        const v = 130 + r() * 100;
        g.fillStyle = `rgba(${v},${v},${v * 0.94},0.6)`;
        g.fillRect(r() * 128, r() * 256, 4 + r() * 20, 1 + r() * 3);
      }
      for (let i = 0; i < 70; i++) {
        g.fillStyle = "rgba(20,18,16,0.85)";
        g.beginPath();
        g.ellipse(r() * 128, r() * 256, 3 + r() * 16, 1 + r() * 3.5, 0, 0, 7);
        g.fill();
      }
    },
    true,
  );
}

/** Бесшовная «зернистая» текстура земли / камня (яркостная) */
function speckle(size: number, base: number, amp: number, litter: boolean) {
  return make(
    size,
    size,
    (g, r) => {
      const img = g.createImageData(size, size);
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const u = x / size;
          const v = y / size;
          // бесшовность через билинейное смешивание сдвинутых выборок
          const n = (ox: number, oy: number) => fbm((u + ox) * 9, (v + oy) * 9, 4, 5);
          const val =
            n(0, 0) * (1 - u) * (1 - v) + n(-1, 0) * u * (1 - v) + n(0, -1) * (1 - u) * v + n(-1, -1) * u * v;
          const c = base + val * amp + (r() - 0.5) * amp * 0.9;
          const i = (y * size + x) * 4;
          img.data[i] = c;
          img.data[i + 1] = c;
          img.data[i + 2] = c;
          img.data[i + 3] = 255;
        }
      }
      g.putImageData(img, 0, 0);
      if (litter) {
        for (let i = 0; i < 1400; i++) {
          const v = 80 + r() * 175;
          g.strokeStyle = `rgba(${v},${v * 0.92},${v * 0.82},0.55)`;
          g.lineWidth = 1 + r() * 1.6;
          const x = r() * size;
          const y = r() * size;
          const a = r() * 6.3;
          g.beginPath();
          g.moveTo(x, y);
          g.lineTo(x + Math.cos(a) * (4 + r() * 12), y + Math.sin(a) * (4 + r() * 12));
          g.stroke();
        }
      }
    },
    true,
  );
}

function planks() {
  return make(
    256,
    256,
    (g, r) => {
      for (let i = 0; i < 8; i++) {
        const v = 55 + r() * 35;
        g.fillStyle = `rgb(${v * 1.15},${v * 0.9},${v * 0.66})`;
        g.fillRect(0, i * 32, 256, 32);
        for (let k = 0; k < 60; k++) {
          g.fillStyle = `rgba(20,12,6,${r() * 0.45})`;
          g.fillRect(r() * 256, i * 32 + r() * 30, 8 + r() * 60, 1);
        }
        g.fillStyle = "#0d0805";
        g.fillRect(0, i * 32, 256, 2);
        g.fillRect((r() * 256) | 0, i * 32, 2, 32);
      }
    },
    true,
  );
}

/** «Кольца» отражателя фонарика */
function flashlightCookie() {
  return make(256, 256, (g) => {
    g.fillStyle = "#000";
    g.fillRect(0, 0, 256, 256);
    const gr = g.createRadialGradient(128, 128, 0, 128, 128, 128);
    gr.addColorStop(0, "#ffffff");
    gr.addColorStop(0.2, "#fff6e4");
    gr.addColorStop(0.29, "#d6cfc0");
    gr.addColorStop(0.36, "#ddd5c4");
    gr.addColorStop(0.62, "#918b7f");
    gr.addColorStop(0.72, "#97907f");
    gr.addColorStop(0.84, "#48443c");
    gr.addColorStop(1, "#000000");
    g.fillStyle = gr;
    g.fillRect(0, 0, 256, 256);
  });
}

export function createTextures() {
  return {
    needles: needleBranch(),
    birchLeaves: leaves([112, 98, 40], 11),
    bushLeaves: leaves([52, 74, 36], 13),
    grass: grass(),
    fern: fern(),
    bark: bark(),
    birch: birchBark(),
    ground: speckle(512, 165, 80, true),
    rock: speckle(256, 150, 110, false),
    planks: planks(),
    cookie: flashlightCookie(),
  };
}
export type Textures = ReturnType<typeof createTextures>;
