# Тайна за столом

Мультиплеерная детективная игра для кафе, баров и корпоративов. Ведущий запускает сессию на большом экране, гости сканируют QR со своих телефонов и играют командами за столами. Побеждает команда, которая быстрее и точнее назовёт убийцу.

---

## Что внутри

- **Backend:** Node.js 22 + Fastify 5 + Socket.IO
- **БД:** PostgreSQL 16 + Prisma ORM
- **Frontend:** React 18 + Vite + TypeScript + Tailwind
- **Деплой:** Docker + Caddy (HTTP; TLS можно терминировать на nginx)
- **Озвучка:** готовые MP3 в `public/audio`
- **Эффект:** дождь на canvas + градиентный фон
- **Конструктор:** своя игра с карточками команд
- **Админка:** ведущие, заявки партнёров, логи сессий, редактор сценариев
- **Платежи:** каркас с провайдером `stub` (в dev сразу зачисляет)

### Роли

- **admin** — владелец. Создаёт и блокирует ведущих.
- **host** — ведущий. Создаёт игровые сессии, управляет ходом игры.
- **player** — гость. Капитан команды (первый нажавший «Я капитан») голосует за стол. Остальные — зрители.

### Правила

- Раундов: **4** — три главы и финальная развязка.
- Время на обсуждение: **10 минут** (финальный раунд — 5 минут).
- Улики открываются автоматически: обычно на **3, 5 и 7-й минуте** раунда.
- Голосует **только капитан** команды, со своего телефона.
- Правильный ответ в промежуточном раунде: **+100**, в финальном: **+500**.
- Неправильный ответ: **0**, команда без голоса получает **−100**.
- После голосования из игры выбывает один подозреваемый (в обычных сюжетах — по сюжету).

---

## Быстрый старт (локально, для разработки)

### Требования

- Node.js 20+ (рекомендуется 22)
- Docker Desktop (для локальной БД)
- Git

### Шаги

```bash
# 1. Клонировать
git clone <URL_ВАШЕГО_РЕПО>
cd secret-at-the-table

# 2. Установить зависимости
npm install

# 3. Создать .env
cp .env.example .env

# 4. Запустить локальную PostgreSQL
docker compose -f docker-compose.dev.yml up -d db

# 5. Применить миграции
npx prisma migrate dev

# 6. Запустить dev-режим
npm run dev
```

Открыть:

- Фронт: `http://localhost:5173`
- API: `http://localhost:3000`
- Проверка БД: `http://localhost:3000/healthz`

Войти как админ: `admin@example.com` / `changeme123` (из `.env`).

Полезные команды:

```bash
npm run typecheck   # web + server
npm test            # unit-тесты игрового движка
npm run build       # production-сборка
```

### Проверка игры

1. Открыть `http://localhost:5173/` → «Войти» → войти как админ.
2. Создать ведущего (`host@test.ru` / `12345`) в `/admin`.
3. Выйти → войти как ведущий.
4. «Открыть дело» → откроется `/screen/XXXX#k=...` с QR.
5. В новой вкладке `/play/XXXX` → стать капитаном.
6. Начать игру → пройти 4 раунда.

> Ссылка `/screen/XXXX#k=...` содержит одноразовый ключ ведущего. Она не попадает в QR и не уходит на сервер в HTTP-запросах. Без `#k=...` экран работает только в режиме просмотра.

---

## Production (Docker)

### Локальная проверка

```bash
docker compose build app
docker compose up -d
docker compose ps
docker compose logs app --tail 20
```

Открыть `http://localhost/`.

### Остановка

```bash
docker compose down
```

Полный сброс (включая БД):

```bash
docker compose down -v
```

---

## Деплой на VPS

### Требования к VPS

- Ubuntu 22.04 или 24.04 (или Debian 12)
- 1 GB RAM минимум
- Docker и docker-compose-plugin

### Шаг 1. Установить Docker

```bash
sudo apt update
sudo apt install -y docker.io docker-compose-plugin git
sudo usermod -aG docker $USER
# Выйти и зайти заново (или перелогиниться)
```

### Шаг 2. Клонировать проект

```bash
cd ~
git clone <URL_ВАШЕГО_РЕПО>
cd secret-at-the-table
```

### Шаг 3. Создать `.env`

```bash
cat > .env <<EOF
DB_PASSWORD=$(openssl rand -hex 16)
JWT_SECRET=$(openssl rand -hex 32)
ADMIN_EMAIL=you@example.com
ADMIN_PASSWORD=strong-password
# Публичный адрес нужен для корректных ссылок возврата после оплаты
PUBLIC_URL=https://your-domain.example
COOKIE_SECURE=true
# Email'ы с доступом ко всем сюжетам без покупки (через запятую)
FULL_ACCESS_EMAILS=
# Сколько часов хранить неактивную сессию в памяти
SESSION_TTL_HOURS=24
EOF
```

Сохраните пароль админа — он нужен для первого входа.

> В production пароль/JWT-секрет должны быть длинными и случайными: при слабом `JWT_SECRET` приложение не стартует.

### Шаг 4. Запустить стек

```bash
docker compose up -d --build
```

Проверить статус:

```bash
docker compose ps
docker compose logs app --tail 20
```

Открыть: `http://IP_СЕРВЕРА/`

### Шаг 5. HTTPS без покупки домена (nip.io)

Сервис `nip.io` даёт бесплатные поддомены, ведущие на ваш IP. Например, для IP `123.45.67.89` работает `https://123.45.67.89.nip.io`.

Замените `Caddyfile`:

```
https://IP_СЕРВЕРА.nip.io {
    encode gzip
    reverse_proxy app:3000
}
```

Перезапустите:

```bash
docker compose restart caddy
```

Caddy сам получит Let's Encrypt-сертификат. Открывайте `https://IP_СЕРВЕРА.nip.io`.

### Шаг 6. Автозапуск

`docker compose` с `restart: unless-stopped` поднимает контейнеры после перезагрузки VPS автоматически.

---

## Как дорабатывать

### Добавить сценарий

1. Откройте `server/scenarios.ts`.
2. Добавьте объект в массив `SCENARIOS`:

```ts
{
  id: 'new-case',
  title: 'Название',
  icon: 'fa-<иконка Font Awesome>',
  description: 'Краткое описание',
  crime: 'Тип преступления',
  victim: 'Имя жертвы',
  location: 'Место',
  chapters: [
    { round: 1, title: 'Глава 1', atmosphere: 'Атмосфера', text: 'Текст...' },
    { round: 2, title: 'Глава 2', atmosphere: '...', text: '...' },
    { round: 3, title: 'Глава 3', atmosphere: '...', text: '...' }
  ],
  suspects: [
    { id: 's1', name: '...', role: '...', icon: '...', description: '...',
      motive: '...', alibi: '...', secret: '...' },
    { id: 's2', name: '...', role: '...', icon: '...', description: '...',
      motive: '...', alibi: '...', secret: '...', isGuilty: true }  // ← убийца
  ],
  clues: [
    { round: 1, icon: '...', type: 'фото', name: '...', desc: '...' },
    // по 3-4 улики на раунд
  ],
  solution: 'Разгадка: убийца — X, потому что...'
}
```

3. Перезапустите сервер (`npm run dev` или `docker compose restart app`). Сценарий появится в панели ведущего.

### Изменить время раунда

`server/engine.ts` → строка `export const ROUND_SECONDS = 600;` (600 секунд = 10 минут).

### Изменить штраф/награду

`server/engine.ts` → функция `nextPhase()`, блок `case 'voting'`:
- `roundScore = isFinal ? 500 : 100` — награда за правильный ответ.
- `t.score -= 100` — штраф за отсутствие голоса.
- неправильный голос даёт 0.

### Добавить ведущего

Заходите как `admin` → `/admin` → форма «Создать ведущего».

### Заблокировать ведущего

`/admin` → кнопка «Заблокировать» напротив нужного.

### Удалить ведущего

`/admin` → вкладка «Ведущие» → «Удалить». Если у ведущего уже есть сессии, аккаунт будет деактивирован (soft-delete), а не удалён физически.

### Изменить стиль/палитру

`tailwind.config.js` → цвета (`ink`, `panel`, `accent`, ...).

### Заменить эффект дождя

`web/RainBackground.tsx` — canvas-анимация. Параметры:
- `RAIN_COUNT = 300` — количество капель.
- скорость и длина капли — в объекте `drops`.
- `opacity` у компонента — прозрачность.

### Управление озвучкой

Аудио лежит в `public/audio/*.mp3` (главы, улики, вердикты, правила).
Плеер и очередь — `web/audio.tsx` (`playUrl`, `playQueue`, `stop`).
Чтобы заменить озвучку, положите файл в `public/audio` и укажите путь в `audioUrl` сценария/главы/улики.

---

## Структура проекта

```
secret-at-the-table/
├─ Dockerfile                   # сборка production-образа
├─ docker-compose.yml           # production: app + db + caddy
├─ docker-compose.dev.yml       # dev: только db
├─ Caddyfile                    # конфиг реверс-прокси
├─ .env.example                 # пример переменных окружения
├─ scripts/                     # backup-db.sh / restore-db.sh
├─ prisma/
│  ├─ schema.prisma             # структура БД
│  └─ migrations/               # миграции
├─ server/
│  ├─ index.ts                  # точка входа Fastify + /healthz
│  ├─ auth.ts                   # JWT, argon2, куки, роли
│  ├─ db.ts                     # Prisma Client
│  ├─ engine.ts                 # игровая логика (фазы, очки, сброс)
│  ├─ routes.ts                 # REST API, доступ к сюжетам
│  ├─ scenarios.ts              # 3 сценария
│  ├─ scenarios-merge.ts        # админские правки поверх сценариев
│  ├─ socket.ts                 # Socket.IO, hostKey, таймеры, TTL сессий
│  ├─ engine.test.ts            # unit-тесты движка
│  ├─ account.ts                # регистрация/логин/профиль
│  └─ payments/                 # каркас платежей
└─ web/
   ├─ main.tsx                  # точка входа React
   ├─ App.tsx                   # роутинг
   ├─ audio.tsx                 # глобальная озвучка
   ├─ RainBackground.tsx        # canvas-дождь
   ├─ api.ts                    # fetch-обёртка
   ├─ socket.ts                 # socket.io-client
   ├─ account.tsx               # контекст пользователя
   ├─ ui.tsx                    # кнопки, карточки, инпуты
   ├─ index.css                 # Tailwind + градиент
   ├─ landing/                  # лендинг, формы, 3D-сцена
   ├─ screens/                  # полноэкранные сцены сюжетов
   └─ views/
      ├─ Admin.tsx              # админ-панель
      ├─ Host.tsx               # выбор дела
      ├─ Screen.tsx             # большой экран (QR, раунды, озвучка)
      └─ Play.tsx               # мобильный клиент
```

---

## Бэкапы БД

```bash
# Бэкап (по умолчанию в ./backups, хранит 14 дней)
bash scripts/backup-db.sh

# Восстановление
bash scripts/restore-db.sh backups/mystery-20261214-031500.dump
```

Для ежедневного запуска добавьте в `crontab`:

```bash
15 3 * * * cd /path/to/secret-at-the-table && bash scripts/backup-db.sh >> /var/log/sat-backup.log 2>&1
```

В `docker-compose.yml` также добавлен сервис `backup`, который делает ежедневный `pg_dump` в `./backups` и хранит 14 дней. Для продакшена используйте либо его, либо cron — не оба одновременно, чтобы не плодить лишние дампы.

---

## Масштабирование, метрики и Docker

- **Несколько инстансов:** задайте `REDIS_URL` (в compose уже передаётся `redis://redis:6379`). Состояние сессий кэшируется в Redis, таймеры используют распределённые блокировки, Socket.IO — Redis adapter. Без `REDIS_URL` приложение работает в памяти одного процесса (как локально).
- **Миграции:** в compose сервис `migrate` собирается из стадии `migrate` и выполняет `prisma migrate deploy` до старта `app`. Runtime-образ `app` больше не содержит Prisma CLI.
- **Бэкапы:** сервис `backup` + скрипты `scripts/backup-db.sh` / `scripts/restore-db.sh`.
- **Метрики Prometheus:** `GET /metrics` (uptime, память, сессии в памяти, активные сокеты, включён ли Redis). Если задан `METRICS_TOKEN`, нужен заголовок `Authorization: Bearer <token>`.
- **Лимиты ресурсов** заданы для `db`, `redis`, `app`, `caddy`, `backup` в compose.
- **Caddy:** добавлены security headers, HSTS и `Content-Security-Policy-Report-Only` (CSP пока в режиме отчётов, чтобы не сломать внешние шрифты/иконки).

---

## Полезные команды

### Логи

```bash
docker compose logs app -f          # логи app в реальном времени
docker compose logs caddy --tail 50 # логи Caddy
```

### Пересборка при изменениях

```bash
docker compose up -d --build
```

### БД: запросы напрямую

```bash
docker compose exec db psql -U mystery -d mystery
# \dt — список таблиц
# SELECT email, role, active FROM "User";
# \q — выход
```

### Пересоздать БД (полный сброс)

```bash
docker compose down -v
docker compose up -d --build
```

### Локальный TypeScript-чек и тесты

```bash
npm run typecheck
npm test
npm run build
npm run test:e2e
```

`npm run test:e2e` использует Playwright. Если сервер уже запущен на `:3000`, тесты переиспользуют его (перед этим нужен свежий `npm run build`); иначе Playwright сам запустит `npm run build && npm start` с тестовой БД из `DATABASE_URL`.

E2E-набор включает:
- лендинг и форму партнёра, вход администратора и понятные ошибки создания ведущего;
- создание сессии, вход игрока по `joinKey`, восстановление по `playerToken`, переживание перезагрузки;
- проверку перехвата капитанства (`playerToken`);
- refresh/отзыв токенов при блокировке и смене пароля;
- кастомный конструктор, reveal/story и авто-переход обсуждения в голосование;
- нагрузочный сценарий на 8 команд.

В production-режиме для ускорения e2e можно задать `MIN_ROUND_DURATION_SEC=2` (в CI так и сделано; по умолчанию в production минимум 60 секунд).

### Мониторинг ошибок (Sentry)

Sentry опционален и включается только при заданных переменных:

- backend: `SENTRY_DSN`, `SENTRY_ENVIRONMENT`, `SENTRY_TRACES_SAMPLE_RATE`;
- frontend (на этапе сборки): `VITE_SENTRY_DSN`, `VITE_SENTRY_ENVIRONMENT`, `VITE_SENTRY_TRACES_SAMPLE_RATE`.

Frontend также обёрнут в `ErrorBoundary`: при ошибке рендера показывается экран с кнопкой обновления, ошибка уходит в Sentry, если он настроен. На backend Sentry ловит 5xx-ошибки Fastify и unhandledRejection.

---

## Безопасность и доступ

- Каждая сессия получает одноразовый `hostKey`. Ссылка ведущего — `/screen/CODE#k=...`; ключ передаётся во фрагменте URL и не попадает в HTTP-логи. Без ключа экран работает только на просмотр.
- Для входа игрока из QR используется `joinKey` (`/play/CODE?j=...`). Он не даёт открыть чужую игру перебором кода.
- Игрок после первого входа получает `playerToken`; при переподключении команда и капитанство восстанавливаются только по токену. Ник и `teamId` больше не дают перехватить чужой стол.
- Авторизация: короткий access-cookie (30 минут) + refresh-cookie (30 дней). Refresh-сессии хранятся в БД (`RefreshSession`) с ротацией и обнаружением повторного использования; блокировка, смена пароля и «выйти со всех устройств» отзывают все сессии.
- В админке можно сменить пароль администратора; при смене пароля остальные устройства разлогиниваются.
- Для нескольких инстансов задайте `REDIS_URL`: состояние сессий кэшируется в Redis, таймеры защищены распределёнными блокировками, Socket.IO работает через Redis adapter, rate limit общий.
- Активные сессии старого формата без `joinKey` закрываются при старте; состояние мигрируется через `stateVersion`.
- Host-события (`host:advance`, `host:reset`, `custom:*` и т.д.) проверяют ключ на сервере.
- Доступ к сюжетам проверяется на сервере: `dinner` бесплатен, остальные — по `Purchase`, роли `ADMIN` или env `FULL_ACCESS_EMAILS`. В development все сюжеты открыты для тестирования.
- Публичное состояние игры не содержит убийцу, секреты персонажей, будущие улики и разгадку. Роль игрока приходит только ему.
- Есть rate limit на логин/регистрацию/платежи и ограничение служебных socket-событий.
- Неактивные сессии удаляются из памяти через `SESSION_TTL_HOURS` и закрываются в БД.
- CORS для Socket.IO ограничивается через `CORS_ORIGINS` (в dev разрешено всё).

### Платежи

- Цены сюжетов задаются в `server/payments/catalog.ts` (в копейках). `dinner` бесплатен.
- Провайдер выбирается через `PAYMENT_PROVIDER`. Сейчас реализован только `stub`.
- В development `stub` сразу возвращает `SUCCEEDED`, поэтому пополнение и покупка работают end-to-end.
- В production `stub` создаёт `PENDING`; для реальной оплаты нужен провайдер и webhook с проверкой подписи.
- Пополнение баланса — в профиле на лендинге; покупка закрытого сюжета — по клику на карточку в `/host`.

---

## Что дальше добавить (идеи)

- Подключить реального платёжного провайдера (webhook с подписью, возвраты).
- Экспорт статистики в CSV.
- WYSIWYG-редактор сценариев (сейчас JSON/поля + предпросмотр и история версий).
- PWA-манифест и офлайн-кеш для мобильного клиента.
- Push-уведомления.
- Yandex SpeechKit / Google TTS для более реалистичного голоса.
- Тёмная/светлая тема.
- Самохостинг шрифтов/Font Awesome и сжатие аудио для офлайн-площадок.
- Продолжить разбиение оставшихся крупных файлов (`Screen.tsx`, `Play.tsx`, `routes.ts`) на модули.

---

## Лицензия

MIT — используйте и модифицируйте свободно.