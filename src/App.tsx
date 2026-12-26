import { useEffect, useRef, useState } from "react";
import { Game, initialUI, type Quality, type UIState } from "./game/Game";

const Key = ({ children }: { children: string }) => (
  <span className="inline-block min-w-7 border border-stone-500/60 px-1.5 py-0.5 text-center text-[11px] text-stone-200">
    {children}
  </span>
);

const button =
  "cursor-pointer border border-red-900/70 bg-red-950/40 px-8 py-3 text-sm tracking-[0.35em] text-stone-100 uppercase transition hover:border-red-500 hover:bg-red-900/50";

function Settings({
  quality,
  setQuality,
  volume,
  setVolume,
  sens,
  setSens,
}: {
  quality: Quality;
  setQuality: (q: Quality) => void;
  volume: number;
  setVolume: (v: number) => void;
  sens: number;
  setSens: (v: number) => void;
}) {
  return (
    <div className="space-y-3 text-xs text-stone-400">
      <div className="flex items-center gap-2">
        <span className="w-24">Графика</span>
        {(
          [
            ["low", "Низкая"],
            ["medium", "Средняя"],
            ["high", "Высокая"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            onClick={() => setQuality(id)}
            className={`cursor-pointer border px-3 py-1 ${quality === id ? "border-red-600 bg-red-950/60 text-stone-100" : "border-stone-700 hover:border-stone-400"}`}
          >
            {label}
          </button>
        ))}
      </div>
      <label className="flex items-center gap-2">
        <span className="w-24">Громкость</span>
        <input type="range" min={0} max={1.4} step={0.05} value={volume} onChange={(e) => setVolume(+e.target.value)} className="w-48 accent-red-700" />
      </label>
      <label className="flex items-center gap-2">
        <span className="w-24">Мышь</span>
        <input type="range" min={0.3} max={2.5} step={0.05} value={sens} onChange={(e) => setSens(+e.target.value)} className="w-48 accent-red-700" />
      </label>
    </div>
  );
}

function TouchControls({ game }: { game: Game }) {
  const [stick, setStick] = useState({ x: 0, y: 0 });
  const move = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    let x = (e.clientX - r.left - r.width / 2) / (r.width / 2);
    let y = (e.clientY - r.top - r.height / 2) / (r.height / 2);
    const l = Math.hypot(x, y);
    if (l > 1) {
      x /= l;
      y /= l;
    }
    game.touchMove = { x, y };
    setStick({ x, y });
  };
  const end = () => {
    game.touchMove = { x: 0, y: 0 };
    setStick({ x: 0, y: 0 });
  };
  const b = "h-14 w-14 rounded-full border border-stone-400/40 bg-black/40 text-xs text-stone-200";
  return (
    <div className="hidden pointer-coarse:block">
      <div
        className="absolute bottom-8 left-6 h-32 w-32 touch-none rounded-full border border-stone-400/30 bg-black/30"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          move(e);
        }}
        onPointerMove={(e) => e.buttons && move(e)}
        onPointerUp={end}
        onPointerCancel={end}
      >
        <div
          className="absolute top-1/2 left-1/2 h-12 w-12 rounded-full bg-stone-300/30"
          style={{ transform: `translate(calc(-50% + ${stick.x * 40}px), calc(-50% + ${stick.y * 40}px))` }}
        />
      </div>
      <div className="absolute right-6 bottom-10 flex gap-3">
        <button className={b} onClick={() => game.pause()}>II</button>
        <button className={b} onClick={() => game.toggleFlashlight()}>Свет</button>
        <button className={b} onClick={() => game.interact()}>E</button>
      </div>
    </div>
  );
}

export default function App() {
  const holder = useRef<HTMLDivElement>(null);
  const [game, setGame] = useState<Game | null>(null);
  const [ui, setUI] = useState<UIState>(initialUI);
  const [quality, setQ] = useState<Quality>("medium");
  const [volume, setV] = useState(0.8);
  const [sens, setS] = useState(1);

  useEffect(() => {
    const g = new Game(holder.current!, setUI);
    setGame(g);
    void g.init();
    return () => g.dispose();
  }, []);

  const settings = (
    <Settings
      quality={quality}
      setQuality={(q) => {
        setQ(q);
        game?.setQuality(q);
      }}
      volume={volume}
      setVolume={(v) => {
        setV(v);
        game?.setVolume(v);
      }}
      sens={sens}
      setSens={(v) => {
        setS(v);
        game?.setSensitivity(v);
      }}
    />
  );
  const playing = ui.phase === "play" || ui.phase === "note";

  return (
    <div className="fixed inset-0 overflow-hidden bg-black font-mono text-stone-200 select-none">
      <div ref={holder} className="absolute inset-0" />

      {ui.phase === "loading" && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-black">
          {ui.error ? (
            <p className="max-w-md px-6 text-center text-sm text-red-400">
              Не удалось запустить игру (нужен браузер с WebGL 2): {ui.error}
            </p>
          ) : (
            <>
              <p className="text-xs tracking-[0.4em] text-stone-500">ЛЕС РАСТЁТ…</p>
              <div className="h-px w-64 bg-stone-800">
                <div className="h-px bg-red-700 transition-all" style={{ width: `${ui.progress * 100}%` }} />
              </div>
            </>
          )}
        </div>
      )}

      {ui.phase === "menu" && (
        <div className="absolute inset-0 overflow-y-auto bg-gradient-to-r from-black/90 via-black/45 to-transparent">
          <div className="flex min-h-full max-w-xl flex-col justify-center gap-6 px-6 py-8 sm:px-14">
            <div>
              <p className="mb-2 text-[11px] tracking-[0.45em] text-red-500/80">ПСИХОЛОГИЧЕСКИЙ ХОРРОР</p>
              <h1 className="font-serif text-5xl leading-none tracking-wide text-stone-100 sm:text-7xl">
                БАГРОВАЯ
                <br />
                <span className="text-red-700">НОЧЬ</span>
              </h1>
              <p className="mt-4 max-w-md text-sm leading-relaxed text-stone-400">
                Октябрь. Машина заглохла посреди леса под красной луной. Найдите рацию и вернитесь. Здесь никого нет.
                Ведь так?
              </p>
            </div>
            <button className={`${button} self-start`} onClick={() => game?.start()}>
              Начать
            </button>
            {settings}
            <div className="grid grid-cols-2 gap-x-6 gap-y-2 text-xs text-stone-500 pointer-coarse:hidden">
              <div><Key>WASD</Key> идти</div>
              <div><Key>Shift</Key> бежать</div>
              <div><Key>F</Key> / <Key>ЛКМ</Key> фонарик</div>
              <div><Key>E</Key> взаимодействие</div>
              <div><Key>C</Key> присесть</div>
              <div><Key>H</Key> скрыть HUD</div>
              <div><Key>Esc</Key> пауза</div>
            </div>
            <p className="text-xs text-stone-500">🎧 Наденьте наушники: звук здесь — главный источник страха.</p>
            <p className="text-[10px] text-stone-600">Модель персонажа: «Casual Walker», tevy.dev (CC0)</p>
          </div>
        </div>
      )}

      {ui.phase === "intro" && (
        <div className="pointer-events-none absolute inset-0">
          <div className="absolute inset-x-0 top-0 h-[9%] bg-black" />
          <div className="absolute inset-x-0 bottom-0 h-[9%] bg-black" />
        </div>
      )}

      {playing && ui.hud && (
        <div className="pointer-events-none absolute inset-0 text-shadow-lg">
          <div className="absolute top-4 left-5 text-xs tracking-widest text-stone-300/80">
            <span className="mr-2 animate-pulse text-red-500">●</span>REC · {ui.time}
            <p className="mt-2 max-w-[16rem] tracking-normal text-stone-400 normal-case sm:max-w-xs">▸ {ui.objective}</p>
          </div>
          <div className="absolute top-4 right-5 flex flex-col items-end gap-2 text-xs text-stone-400">
            <div className="flex items-center gap-2">
              <span>{ui.flashlight ? "ФОНАРЬ" : "ВЫКЛ"}</span>
              <div className="flex gap-0.5 border border-stone-500/60 p-0.5">
                {[0, 1, 2, 3, 4].map((i) => (
                  <span key={i} className={`h-2.5 w-2 ${ui.battery > i * 20 ? (ui.battery < 20 ? "bg-red-600" : "bg-stone-300/80") : "bg-transparent"}`} />
                ))}
              </div>
            </div>
            <div className="flex items-center gap-2 text-stone-500">
              <span className="inline-block text-base leading-none text-red-400/80" style={{ transform: `rotate(${ui.bearing}deg)` }}>
                ↑
              </span>
              <span>{ui.distance} м</span>
            </div>
          </div>
          {ui.stamina < 0.98 && (
            <div className="absolute bottom-6 left-1/2 h-0.5 w-40 -translate-x-1/2 bg-white/10">
              <div className="h-full bg-stone-300/70" style={{ width: `${ui.stamina * 100}%` }} />
            </div>
          )}
          {ui.phase === "play" && (
            <div className="absolute top-1/2 left-1/2 h-1 w-1 -translate-x-1/2 -translate-y-1/2 rounded-full bg-stone-200/50" />
          )}
          {ui.prompt && (
            <div className="absolute top-[56%] left-1/2 -translate-x-1/2 text-sm whitespace-nowrap text-stone-100">
              <Key>E</Key> {ui.prompt}
            </div>
          )}
        </div>
      )}

      {(playing || ui.phase === "intro") && ui.subtitle && (
        <div className="pointer-events-none absolute inset-x-0 bottom-[13%] flex justify-center px-6">
          <p className="max-w-2xl bg-black/55 px-4 py-2 text-center text-sm leading-relaxed text-amber-50/95 sm:text-base">{ui.subtitle}</p>
        </div>
      )}

      {ui.phase === "play" && game && <TouchControls game={game} />}

      {ui.phase === "note" && ui.note && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/55 p-4" onClick={() => game?.closeNote()}>
          <div className="max-h-full w-full max-w-md -rotate-1 overflow-y-auto bg-[#d9cfb4] p-7 [@media(max-height:560px)]:p-4 [@media(max-height:560px)]:text-sm text-stone-900 shadow-2xl shadow-black">
            <h2 className="mb-4 border-b border-stone-600/40 pb-2 text-xs tracking-widest text-stone-600 uppercase">{ui.note.title}</h2>
            <p className="font-serif leading-relaxed whitespace-pre-line italic">{ui.note.text}</p>
            <p className="mt-6 text-right text-[11px] text-stone-500">E / клик — закрыть</p>
          </div>
        </div>
      )}

      {ui.phase === "paused" && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-6 bg-black/75 p-6">
          <h2 className="font-serif text-4xl tracking-widest">ПАУЗА</h2>
          <p className="text-center text-xs text-stone-500">▸ {ui.objective}</p>
          <button className={button} onClick={() => game?.resume()}>Продолжить</button>
          {settings}
          <p className="text-center text-[11px] text-stone-600">
            Если мышь не захватывается — зажмите кнопку и водите для обзора.
          </p>
        </div>
      )}

      {ui.phase === "ending" && <Ending />}
    </div>
  );
}

function Ending() {
  const lines = [
    "Двигатель завёлся сам.",
    "На пассажирском сиденье лежал чужой телефон.",
    "Четырнадцать новых фотографий.",
    "На всех — я. Сплю в этой самой машине.",
    "Сделаны сегодня.",
  ];
  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 p-8 text-center">
      <div className="absolute inset-0 animate-[fade_2s_ease_9s_both] bg-black" />
      {lines.map((l, i) => (
        <p key={l} className="relative text-sm text-stone-200 sm:text-lg" style={{ animation: `fade 1.5s ease ${2 + i * 2.6}s both` }}>
          {l}
        </p>
      ))}
      <div className="relative mt-8" style={{ animation: "fade 2s ease 17s both" }}>
        <p className="mb-6 font-serif text-3xl tracking-[0.3em] text-red-700">КОНЕЦ</p>
        <button className={button} onClick={() => location.reload()}>Заново</button>
      </div>
    </div>
  );
}
