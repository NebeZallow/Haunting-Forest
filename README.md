# Haunting-Forest — Багровая ночь

Психологический хоррор в лесу: вы стоите у заглохшей машины под красной луной.
Найдите рацию на выждавшей пожарной вышке и вернитесь.

## Стек

- Vite + React + TypeScript
- three.js (WebGL) — процедурный рельеф, чанковая генерация леса, туман, объёмный фонарик
- Только один ключ-пакет стиля: Tailwind (для HUD/меню)

## Структура

```
src/
  main.tsx          — точка входа (React)
  App.tsx           — HUD, меню, пауза, финал
  index.css         — Tailwind + шрифты
  game/
    Game.ts         — главный цикл, сцена, камера, состояния, прогресс-события
    body.ts         — персонаж (Casual Walker, CC0): анимации, IK правой руки, фонарик
    pois.ts         — локации: машина (Ferrari), лагерь, колодец, сторожка, вышка
    terrain.ts      — рельеф, биомы, дорога, тропа
    chunks.ts       — чанковая генерация леса вокруг игрока
    flora.ts        — деревья, кусты, трава (инстансинг)
    noise.ts        — шумы, градиенты
    textures.ts     — процедурные текстуры
    post.ts         — пост-эффекты (туман, виньетка, сканлайны)
    sky.ts          — небесный купол, луна
    audio.ts        — звук (голова «horror», обострения, рация)
    story.ts        — тексты записок и сюжетных событий
  assets/
    walker.glb      — модель персонажа (CC0, tevy.dev)
    ferrari.glb     — модель авто (official three.js model, DRACO-сжатый)
public/
  draco/            — декодер Draco (для ferrari.glb)
index.html          — точка входа
```

## Запуск

```
npm install
npm run dev        # dev-сервер
npm run build      # single-file сборка в dist/index.html
```

## Лицензии

- Модель персонажа: «Casual Walker», tevy.dev (CC0)
- Модель авто: официальный демо-ассет three.js (`examples/webgl_materials_car.html`)
