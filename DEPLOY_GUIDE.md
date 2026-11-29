# Запуск и деплой сайта `@paaek`

## 1. Локальный запуск через Python-сервер

В корне проекта уже есть готовый `server.py` (только стандартная библиотека Python, без `pip install`).

```powershell
python server.py
```

По умолчанию сервер поднимается на `http://127.0.0.1:8080`.
Можно указать свой порт:

```powershell
python server.py --host 0.0.0.0 --port 8080
```

Что умеет `server.py`:
- Раздаёт `index.html`, `styles.css`, `app.js`, `assets/` и `audio/` (с поддержкой `HTTP 206 Range` для перемотки аудио).
- `/api/health` — статус сервера и версия Python.
- `/api/tracks` — список треков (автоматически подхватывает локальные `.mp3/.m4a/.ogg` из папки `audio/`).
- `/api/telegram/avatar?user=paaek` — проксирует аватарку из `t.me/paaek` / `unavatar.io` с кэшем и заголовком `Access-Control-Allow-Origin: *`, а при недоступности сети отдаёт `assets/avatar.jpg`.

---

## 2. Как отдавать аватарку на GitHub Pages + `is-a-good.dev` без банковской карты

Почему `https://unavatar.io/telegram/paaek` часто не грузится на GitHub Pages / кастомном домене:
1. У бесплатного `unavatar.io` жёсткий лимит (~25 запросов в сутки с одного IP без кэша) — после этого он отдаёт ошибку `429`.
2. При чтении пикселей на `<canvas>` для динамической палитры строгие браузерные политики CORS/Referer или блокировки могут мешать загрузке.

### Вариант А — уже работает «из коробки» (вообще без Cloudflare)
Аватарка `@paaek` уже сохранена в `assets/avatar.jpg`. При заливке на GitHub Pages и подключении `is-a-good.dev` сайт использует локальный файл `assets/avatar.jpg` с того же домена — без лимитов и CORS-ошибок.

### Вариант Б — живая аватарка через Cloudflare Workers (бесплатно, БЕЗ карты)
> Карту Cloudflare просит для **R2 Storage** и **платных тарифов**, а обычный **Cloudflare Workers Free** (100 000 запросов/день + встроенный `caches.default`) создаётся **без карты**.

1. Зайди на [dash.cloudflare.com](https://dash.cloudflare.com/) -> **Workers & Pages** -> **Create** -> **Create Worker**.
2. Вставь код из `cloudflare-worker/worker.js` и нажми **Deploy**.
3. Скопируй выданный адрес вида `https://tg-avatar.<твой-ник>.workers.dev`.
4. Открой `app.js` и впиши этот адрес в `SITE_CONFIG.cloudflareWorkerUrl`:
   ```js
   cloudflareWorkerUrl: "https://tg-avatar.<твой-ник>.workers.dev",
   ```
5. Залей файлы на GitHub Pages — теперь аватарка будет обновляться из Telegram автоматически, если ты поменяешь фото в профиле.

---

## 3. Свои полные треки в плеере

По умолчанию в плеере уже работают:
1. `SMOKE IT OFF! (Slowed + Reverb)` — Lumi Athena & jnhygs
2. `machine` — auratoshi
3. `Stressed Out` — twenty one pilots

Сейчас используются официальные 30-секундные превью + встроенный **Web Audio Slowed + Reverb DSP**.
Чтобы играли **полные версии**, просто положи `.mp3` или `.m4a` в папку `audio/`:
- `audio/smoke-it-off.mp3`
- `audio/auratoshi-machine.mp3`
- `audio/stressed-out.mp3`
