# Архитектура AZ Group: сайт + админка + API

## Стек
- Публичный сайт: React 18 + Vite, `index.html` → `src/main.tsx` (страницы в `src/pages`, каркас в `src/components`).
- Админка: отдельная точка входа `admin.html` → `src/admin/main.tsx`, адрес `/admin`.
- API: Hono (`server/app.ts`), все маршруты под `/api`. Локально `npm run dev:api` (порт 8787, Vite проксирует `/api`), на Vercel — функция `api/index.ts`.
- БД: PostgreSQL + Drizzle ORM. Схема — `server/db/schema.ts`. Контракт валидации и типов API — `shared/schemas.ts` (zod v4).
- Локальная БД: `npm run db:start` (кластер на `localhost:5433`, без пароля), базы `azgroup` и `azgroup_test`. Переменные — `.env.local` (см. `.env.example`).
- Импорты между папками — относительные (`../../shared/schemas`). В `src/` можно `@shared/schemas`.

## Команды
`npm run dev` (сайт + API), `npm run db:generate`, `npm run db:migrate`, `npm run db:seed`, `npm run admin:create`, `npm run test`, `npm run typecheck`, `npm run build`.

## Контракт API
Ошибки: `{ error: { code, message, fields? } }` (`server/lib/http.ts`: `ApiFail`, `body(c, schema)`, `idParam`, `notFound`).
Тело запроса — только `Content-Type: application/json` (иначе `415 unsupported_media_type`), не больше 256 КБ (иначе `413 payload_too_large`, `hono/body-limit` в `server/app.ts`).
Строки БД Drizzle уже в camelCase и совпадают с DTO; `date` приходит строкой `YYYY-MM-DD`; `timestamp` → отдавать `toISOString()`.

Публичные:
- `GET /api/public/content?lang=ru|kk|en` → `{ lang, ...PublicContent }` (язык по умолчанию и при неизвестном значении — `ru`; тексты уже на нужном языке, см. «Мультиязычность»; только `published`, сортировка по `sort`, затем id; события внутри программ по `startDate`, null в конце). Заголовок `Cache-Control: public, s-maxage=60, stale-while-revalidate=600`.
- `POST /api/leads` (`leadInput`) → `201 { ok: true }`. Ловушка `website`, не более 5 заявок с одного IP за 10 минут (ipHash в таблице leads; проверка и вставка атомарны — `pg_advisory_xact_lock(hashtext(ipHash))` в транзакции). Повтор той же заявки (имя + телефон + тема + сообщение) за 10 минут дубль не создаёт (ответ тот же `201`). Необязательные `lang` (ru|kk|en), `referrer` (сервер оставляет хост и путь, свой домен отбрасывает) и `utm { source, medium, campaign, term, content }` (миграция `0004`) — откуда пришла заявка; видны в админке (карточка, таблица, CSV) и в сводке `GET /admin/stats` (`leadsBySource`, `leadsByLang` за 30 дней).
- `POST /api/registrations` (`registrationInput`) → `201 { ok, id, amount, paymentUrl }` — регистрация на мероприятие (страница `/register`): программа (обязательно) и дата (`eventId`, необязательно; прошедшая — 422), анкета участника, `consent: true` (оферта `/offer`). Снимок названия/даты/места/цены сохраняется в `registrations`. `paymentUrl` — ссылка оплаты программы (`programs.payment_url`, Kaspi), если мероприятие не бесплатное. Ловушка `website`, 20 регистраций с IP за 10 минут, повтор той же регистрации за 10 минут возвращает тот же номер (замки по IP и телефону).
- `POST /api/registrations/:id/receipt` (multipart: `token`, `file`) — чек об оплате к регистрации; `token` = `receiptToken` из ответа регистрации (в базе только sha256, колонка `receipt_token_hash`). Ответ `{ ok, receipts }`, в базе ставится `registrations.receipt_at`.
- **Регистрации на олимпиады с `/register`.** Если программа — олимпиада Atlantia или Fibonacci (`OLYMPIAD_PROGRAMS` в `server/routes/registrations.ts`: `atlantia-science` → atlantia/subjects, `atlantia-stem` → atlantia/robotics, `fibonacci-math` → fibonacci/math, `fibonacci-robot` → fibonacci/robotics), регистрация сохраняется не в `registrations`, а в `olympiad_registrations` (раздел админки «Олимпиады: анкеты и чеки»): поля формы — в `answers` (мероприятие, стоимость, класс, школа, город, предметы, контакт, комментарий, источник), `offer = 'azgroup.kz/register'`. Этап — по месту даты (`stageForPlace`: Казахстан, онлайн или пусто — республиканский, иначе международный); для международного `paymentUrl = null` (оплата партнёру, реквизиты сообщает менеджер). Ответ содержит `receiptUrl` — куда загружать чек (`/api/olympiad/registrations/:id/receipt` или `/api/registrations/:id/receipt`). Миграция `0015` перенесла туда прежние такие регистрации вместе с чеками (старый номер записан в поле «Источник»).
- **Олимпиады (сайты Atlantia и Fibonacci, CORS только для `https://(www.)atlantia-olympiads.kz`, `https://(www.)fibonacci-olympiads.kz` и localhost)** — `server/routes/olympiad.ts`. Анкета, оферта и список полей живут на сайте олимпиады (`assets/register.js` + `assets/reg-config.js`), сюда приходят ответы:
  - `POST /api/olympiad/registrations` (`olympiadInput`: `site` atlantia|fibonacci, `track` subjects|robotics (Atlantia) / math|robotics (Fibonacci), `stage` republic|international, `participantName`, `phone`, `email`, `answers: {key,label,value}[]` ≤ 40, `offer` — id принятой оферты, `consent: true`) → `201 { ok, id, token }`. Ловушка `website`, 20 анкет с IP за 10 минут, повтор той же анкеты за 10 минут — тот же номер и новый токен.
  - `POST /api/olympiad/registrations/:id/status` `{ token }` → `OlympiadPublicStatus` (статус, число чеков, причина отклонения).
  - `POST /api/olympiad/registrations/:id/receipt` (multipart `token`, `file`) → статус `receipt`. После `confirmed` — 409.
  - Чужой/неверный токен и несуществующий номер — одинаковый `403 bad_token`.
- **Сертификаты команд по робототехнике** (`server/lib/team-certificates.ts`, таблица `team_certificates`, миграция `0018`; нужны для `CERTIFICATE_FLOWS` = `atlantia:robotics`, кроме анкет с azgroup.kz/register). Куратор загружает 1–5 файлов (JPG/PNG/PDF по содержимому, до 900 КБ) **до** отправки анкеты: `POST /api/olympiad/team-certificates` (multipart `draft`, `file`) → `201 { id, fileName, mime, size }`; `draft` — случайный секрет страницы (в базе sha256). Тот же файл дважды (sha256) — `409 duplicate`, больше 5 — `409 too_many_files`, 60 загрузок с IP за 10 минут. Удалить/заменить до отправки — `POST /api/olympiad/team-certificates/:id/delete { draft }`. Анкета приходит с `draft` и `certificates: number[]`; без них — `422 certificates_required`, с чужими/удалёнными — `422 certificates_missing` (привязка в одной транзакции с анкетой; непривязанные черновики старше суток удаляются). После отправки `status` возвращает `certificates: { id, fileName, status, rejectReason }[]`, отклонённый можно заменить: `POST /api/olympiad/registrations/:id/team-certificates` (multipart `token`, `file`; не больше 5 действующих и 12 файлов всего). Админка: `PATCH /api/admin/olympiad/team-certificates/:id` (`teamCertificateReview`: approved / rejected + причина / pending; пишет `audit_log` `certificate_*`), файл — `GET /api/admin/olympiad/team-certificates/:id/file`. Анкету из `CERTIFICATE_FLOWS` нельзя перевести в `confirmed` без хотя бы одного принятого сертификата (`409 certificates_required`). Автоматического распознавания (OCR) пока нет — проверяет администратор.
- **Чеки** (`server/lib/receipts.ts`, таблица `receipts`, файл — `bytea` в самой базе, попадает в ежедневный бэкап): до 900 КБ (`RECEIPT_MAX_BYTES`; nginx пропускает 1 МБ, фото сайт сжимает в браузере), тип только по содержимому — JPEG/PNG/WEBP/PDF, не более 5 файлов на регистрацию. Для этих двух адресов общий лимит тела 256 КБ заменён на лимит файла (`RECEIPT_UPLOAD_PATH` в `server/app.ts`).
- `GET /api/legacy/news/:id?lang=` → 301 на новость по номеру старого сайта (`news.legacy_id`), неизвестный — на `/news`. Старые адреса az-group.kz — см. `docs/OLD-SITE.md`.
- `GET /api/sitemap.xml` (на Vercel — `/sitemap.xml`): разделы `SITE_ROUTES` (`shared/routes.ts`) × языки с `hreflang`, новости с текстом (`/news?id=N`), `lastmod` из `updated_at`. `Cache-Control: public, s-maxage=3600, stale-while-revalidate=86400`.

Авторизация (`/api/auth`): `POST /login` (`loginInput`) → ставит httpOnly-cookie `az_admin` (JWT HS256, 24 часа = Max-Age cookie, SameSite=Strict, Secure на Vercel и в проде), отвечает `AdminDTO`; `POST /logout`; `GET /me` → `AdminDTO` или 401; `POST /password` (`passwordChange`).
CSRF: все изменяющие запросы к `/api/admin/*` и `/api/auth/*`, **включая login**, обязаны иметь заголовок `X-Requested-With: az-admin` (иначе 403 `csrf`).
Ответы `/api/admin/*` и `/api/auth/*` (в том числе ошибки) — `Cache-Control: no-store`.

## Безопасность
- **Сессии и `session_version`.** В `admins.session_version` (миграция `0003`) — версия сессий; JWT несёт claim `ver`, `requireAdmin` отклоняет токен, если `ver` ≠ версии в БД (токены без `ver` тоже недействительны). Версия +1 при: смене пароля (`POST /auth/password` — текущему устройству сразу выдаётся новый cookie), сбросе пароля owner-ом (`PATCH /admin/admins/:id` с `password`; если owner сбросил пароль себе — тоже новый cookie), деактивации и **выходе: `POST /auth/logout` = «выйти на всех устройствах»** (все cookie этого админа перестают действовать).
- **Перебор паролей.** 10 неудач на пару e-mail+IP за 15 минут и 30 неудач на e-mail (с любых IP) за час → 429 `too_many_attempts`. Счётчики — по `audit_log` (`action='login_failed'`, частичные индексы `audit_login_failed_*`); ~1% неудачных входов удаляет `login_failed` старше суток. Запасной счётчик — в памяти.
- **IP клиента** — одна реализация `clientIp()` в `server/lib/ratelimit.ts`: на Vercel `x-vercel-forwarded-for`, затем `x-real-ip`; `X-Forwarded-For` — только при `TRUST_PROXY=1`; иначе адрес сокета (`@hono/node-server/conninfo`) или `'unknown'`.
- **Переменные окружения** (`server/env.ts`): `JWT_SECRET` ≥ 32 символов и без «change-me», иначе сервер падает с понятной ошибкой; `IP_SALT` обязателен в production (`VERCEL_ENV`/`NODE_ENV=production`), локально — `'dev-salt'`.
- **Ссылки (stored XSS).** Все URL-поля (`projects.url/logo`, `news.image/externalUrl`, `events.registrationUrl`, `partners.image`, настройки `contacts`/`links`, `about.pillars[].image`) проверяются `isSafeHref` (`shared/url.ts`, реэкспорт из `shared/schemas.ts`): только `http:`, `https:`, `mailto:`, `tel:` или путь от одного `/` (не `//host`, без `\` и управляющих символов). `contacts.phoneHref` — только `tel:`; в `contacts`/`links` пустая строка допустима. Публичный `/api/public/content` повторно валидирует настройки и при ошибке отдаёт значения по умолчанию. Фронтенду: перед подстановкой в `href`/`src` значения из API тоже проверять `isSafeHref` (защита в глубину).
- **Заголовки HTML-страниц** (`vercel.json`): CSP `default-src 'self'; script-src 'self' 'sha256-…'` (хэши inline-скриптов темы/языка из `index.html` и `admin.html`), `style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' https: data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'`; плюс `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(), microphone=(), geolocation=()`. CSP ставится только на пути страниц (без `api/`, `assets/` и файлов с расширением — PDF/картинки из `public/` её не получают).
  **Если меняется inline-`<script>` в `index.html` или `admin.html` (даже отступ), хэш меняется** — запустите `node scripts/csp-hashes.mjs` и замените хэши в `script-src` в `vercel.json`; `node scripts/csp-hashes.mjs --check` проверяет, что все хэши на месте (можно в CI/перед деплоем). Новые внешние скрипты, iframe, шрифты или API других доменов требуют правки CSP.
- **Права редакторов.** Только владелец (`owner`) может удалять и выгружать заявки (`DELETE /admin/leads/:id`, `GET /admin/leads/export.csv` — `requireOwner`) и менять настройки `contacts`/`links` вместе с их переводами (`assertSettingAccess` в `routes/admin/content.ts`). Редактор работает с контентом, меняет статусы и заметки заявок, правит «Цифры» и «О компании»; в админке эти кнопки и разделы ему не показываются.

Админка (всё за `requireAdmin`, `c.get('admin')` — текущий админ; каждое изменение пишет `audit(c, action, entity, id)` из `server/lib/audit.ts`):
- `GET|POST /api/admin/programs`, `GET|PATCH|DELETE /api/admin/programs/:id` (GET списка и по id — с `events`)
- `POST /api/admin/programs/:id/events`, `PATCH|DELETE /api/admin/events/:id`
- `GET|POST /api/admin/projects`, `PATCH|DELETE /api/admin/projects/:id`
- `GET|POST /api/admin/news`, `PATCH|DELETE /api/admin/news/:id`
- `GET|POST /api/admin/partners`, `PATCH|DELETE /api/admin/partners/:id`
- `GET|POST /api/admin/faqs`, `PATCH|DELETE /api/admin/faqs/:id`
- `PUT /api/admin/reorder/:resource` (`programs|projects|partners|faqs`, тело `reorderInput`) — sort = индекс в массиве
- `GET /api/admin/settings` → `{ [key]: value }` (без переводов); `PUT /api/admin/settings/:key` (`contacts|links|stats|about`): тело — само значение по `SETTINGS[key]` (ответ — значение) **или** `{ value, translations? }` (ответ — `{ value, translations }`)
- `GET /api/admin/settings/translations` → `{ [key]: { kk?, en? } }`; `PUT /api/admin/settings/:key/translations` (тело `SETTING_TRANSLATIONS[key]`) → итоговые переводы ключа
- Контент (`programs`, `events`, `projects`, `news`, `partners`, `faqs`): GET отдаёт поле `translations`, POST/PATCH его принимают (см. «Мультиязычность»)
- PATCH принимает частичный объект (`schema.partial()`), POST — полный.
- `GET /api/admin/registrations?status=&program=&q=&page=&limit=` → `{ items: RegistrationDTO[], total }`; `PATCH /:id` (`registrationUpdate`: статус new/confirmed/paid/cancelled/spam, заметка); `DELETE /:id` и `GET /export.csv` — только owner
- `GET /api/admin/olympiad/registrations?site=&track=&stage=&status=&q=&page=&limit=` → `{ items: OlympiadRegistrationDTO[], total }` (чеки на проверке первыми, у каждой — `receipts` без содержимого); `GET|PATCH|DELETE /:id` (`olympiadUpdate`: статус new/receipt/confirmed/rejected/cancelled/spam, заметка, `olympiadDate` — дата олимпиады, свободный текст; при регистрации подставляется из ответа анкеты `olympiad_date`, если такое поле есть; `rejectReason` — видит участник); `GET /registrations/export.csv` — только owner (колонки анкеты — по ключам ответов)
- `GET /api/admin/receipts/:id` — файл чека (`?download=1` — скачать); `nosniff`, для картинок CSP `sandbox`
- Регистрации и олимпиадные регистрации удаляются вместе с их чеками. В `GET /api/admin/stats` → `counts.olympiadReceipts` (чеки на проверке, счётчик в меню) и `counts.olympiadNew`
- `GET /api/admin/leads?status=&q=&page=1&limit=50` → `{ items: LeadDTO[], total }`; `PATCH /api/admin/leads/:id` (`leadUpdate`); `DELETE /api/admin/leads/:id`; `GET /api/admin/leads/export.csv` (UTF-8 с BOM, для Excel)
- `GET /api/admin/admins` (owner), `POST` (`adminInput`, пароль обязателен), `PATCH /:id`, `DELETE /:id` (нельзя удалить/понизить себя и последнего owner)
- `GET /api/admin/stats` → `{ counts: { programs, events, upcomingEvents, projects, news, partners, faqs, leadsNew, leadsTotal }, leadsByDay: {date,count}[] (30 дней), recentAudit: {id, action, entity, entityId, adminName, createdAt}[] (20) }`

## Мультиязычность (RU основной, KZ = `kk`, ENG = `en`)
Контракт — `shared/i18n.ts` (`Lang`, `LANGS`, `TranslatableFields`, `Translations<T>`, `ContentTranslationSource`), помощники — `server/lib/i18n.ts`.
- БД: русский текст — в обычных колонках; в `programs`, `events`, `projects`, `news`, `partners`, `faqs`, `settings` есть `translations jsonb not null default '{}'` вида `{ kk?: {...}, en?: {...} }` (миграция `0002`).
  Переводимые поля: programs `name, subtitle`; events `label, place`; projects `name, tagline, description, category`; news `title, body`; partners `name`; faqs `question, answer`.
  Настройки: частичные формы `ContentTranslationSource['settings']` — contacts `{ address }`, stats `[{ value, label }]`, about `{ title, pillars: [{ title, text }], directions: string[], achievements: [{ value, label }] }`; `links` не переводится.
- Валидация (`shared/schemas.ts`): `translations` необязательно в `programInput` … `faqInput` (`programTranslations` и т.д.), строки trim, лимиты как у русских полей; пустая строка = «перевода нет». Настройки — `SETTING_TRANSLATIONS[key]`.
- Правила подстановки (публичный API): непустой (после trim) перевод строкового поля заменяет русский, иначе русский. Настройки сливаются глубоко; массив перевода берётся только при той же длине, что и русский (поэлементно, тем же правилом), иначе — русский массив; нестроковые значения (картинки, цены, даты, ссылки) всегда русские. Поле `translations` в публичный ответ не попадает. Язык — в query, поэтому CDN кэширует каждый URL отдельно (`Cache-Control` прежний, `Vary` не нужен).
- Админ-API: PATCH с `translations` заменяет только присланные языки (`{ kk }` не стирает `en`; внутри языка объект заменяется целиком — присылайте все поля языка). PATCH без `translations` их не трогает.
- Сид: после русского контента применяет `src/i18n/content/{kk,en}.ts` (если есть) по естественным ключам: slug программы; `${slug}#${индекс события}` (строка с теми же русскими label+place); slug проекта; id новости из `src/data/site.ts` (по externalUrl/заголовку); русское название партнёра; индекс FAQ (по русскому вопросу). `npm run db:seed -- --translations-only` — только (пере)применяет переводы к существующим строкам, не трогая русский текст и id; ненайденные ключи выводятся в отчёте.

## Владение файлами (агенты не трогают чужие файлы)
| Агент | Файлы |
|---|---|
| БД | `server/db/migrate.ts`, `server/db/seed.ts`, `server/db/migrations/**` |
| Авторизация | `server/auth/**`, `server/routes/auth.ts`, `scripts/create-admin.ts` |
| Публичное API | `server/routes/public.ts`, `server/routes/leads.ts`, `server/lib/ratelimit.ts` |
| Безопасность | `shared/url.ts`, `scripts/csp-hashes.mjs`, `vercel.json` (заголовки) |
| API контента | `server/routes/admin/content.ts` |
| API заявок/админов/статистики | `server/routes/admin/leads.ts`, `server/routes/admin/admins.ts`, `server/routes/admin/stats.ts` |
| Каркас админки | `src/admin/**` кроме `src/admin/pages/{Programs,Projects,News,Partners,Faqs,Leads,Settings,Admins}.tsx` |
| Страницы админки | свои файлы в `src/admin/pages/` |
| Тексты | тексты в `src/data/*.ts`, `src/pages/*.tsx`, `index.html` |
| Иллюстрации | `public/illustrations/**` |
| Визуал сайта | `src/index.css` |
| Интеграция сайта с API | `src/content/**`, `src/pages/**`, `src/components/**`, `src/App.tsx`, `src/main.tsx` (волна 2) |
| Тесты | `tests/**`, `vitest.config.ts` |
Общие файлы (`shared/schemas.ts`, `server/db/schema.ts`, `server/app.ts`, `server/lib/*`, `package.json`, конфиги) меняет только координатор — если нужно, опишите изменение в отчёте. Новые npm-пакеты не ставить.
