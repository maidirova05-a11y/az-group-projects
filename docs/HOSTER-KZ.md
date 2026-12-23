# Перенос на Hoster.kz (VPS «Cloud 2-4-50», сервер api.azgroup.kz)

Вместо Vercel + Neon всё работает на одном сервере: **nginx** (HTTPS, сжатие) → **Node** (`server/prod.ts`: сайт + API) → **PostgreSQL** на том же сервере. Файлы для настройки — в `deploy/`.

> Предполагается чистый **Ubuntu 22.04/24.04**. Если при заказе выбрана другая ОС — скажите, адаптирую скрипты.

## 1. Подготовка

1. В панели Hoster.kz возьмите **IP-адрес** сервера и **root-пароль / SSH-ключ**.
2. Не меняйте DNS, пока сайт не проверен на сервере (шаг 5) — так не будет простоя.

## 2. Настройка сервера (один раз)

```bash
ssh root@IP_СЕРВЕРА
curl -fsSL https://raw.githubusercontent.com/maidirova05-a11y/az-group-projects/claude/optimistic-gauss-3glq1p/deploy/setup-server.sh -o setup-server.sh
BRANCH=claude/optimistic-gauss-3glq1p bash setup-server.sh
```

Скрипт ставит Node 22, PostgreSQL, nginx, certbot, firewall; создаёт пользователя `azgroup`, базу и ежедневный бэкап (03:00, 14 дней в `/var/backups/azgroup`). **Пароль БД выводится один раз** — сохраните его. Репозиторий приватный? Тогда сначала склонируйте его в `/opt/az-group-site` вручную (deploy key или токен), скрипт это увидит.

## 3. Переменные окружения

```bash
nano /opt/az-group-site/.env.production
```

- `DATABASE_URL` — с паролем из шага 2;
- `JWT_SECRET` — `openssl rand -hex 32`. **Если хотите сохранить текущие сессии админки — возьмите прежнее значение из Vercel**, иначе все админы просто войдут заново;
- `IP_SALT` — прежнее значение из Vercel (иначе старые хэши IP в журнале не совпадут с новыми) или новое `openssl rand -hex 16`;
- `TRUST_PROXY=1` — уже стоит.

## 4. Перенос данных из Neon/Supabase

На своём компьютере (нужен `pg_dump` той же или более новой версии):

```bash
pg_dump --no-owner --no-acl -Fc "СТРОКА_ПОДКЛЮЧЕНИЯ_ИЗ_VERCEL" -f azgroup.dump
scp azgroup.dump root@IP_СЕРВЕРА:/tmp/
```

На сервере:

```bash
sudo -u postgres pg_restore --no-owner --role=azgroup_site -d azgroup_site /tmp/azgroup.dump
rm /tmp/azgroup.dump
```

Если база была пустой/новой — вместо переноса: `cd /opt/az-group-site && sudo -u azsite npm run db:migrate:prod && sudo -u azsite npm run db:seed` (сид — только для пустой базы) и `npm run admin:create:prod` (заполните `ADMIN_EMAIL`/`ADMIN_PASSWORD` в `.env.production`, потом очистите пароль).

## 5. Запуск и проверка

```bash
bash /opt/az-group-site/deploy/deploy.sh      # git pull, npm ci, сборка, миграции, перезапуск, проверка /api/health
```

Проверка до смены DNS — со своего компьютера подставьте IP в hosts (`IP_СЕРВЕРА www.azgroup.kz`) или `curl -H 'Host: www.azgroup.kz' http://IP_СЕРВЕРА/api/health`.

## 6. DNS и HTTPS

В DNS-зоне azgroup.kz (у регистратора домена) укажите **A-запись на IP сервера** для `@` и `www` (и `api`, если нужен). Для az-group.kz — A-записи `@` и `www` на тот же IP: старый домен 301-редиректит на www.azgroup.kz (`server/prod.ts`). TTL заранее снизьте до 300 с.

Когда DNS обновился:

```bash
certbot --nginx -d azgroup.kz -d www.azgroup.kz -d az-group.kz -d www.az-group.kz --redirect -m ВАШ_EMAIL --agree-tos
```

Сертификат продлевается автоматически (systemd timer certbot). Проверьте: `certbot renew --dry-run`.
Редирект `azgroup.kz → www.azgroup.kz` (без www на www) при желании добавьте отдельным `server`-блоком в nginx.

## 7. После переезда

- Отправьте `https://www.azgroup.kz/sitemap.xml` в Google Search Console / Яндекс Вебмастер заново только если менялся домен — здесь он тот же.
- Vercel-проект оставьте на пару дней как запасной, затем удалите; Neon-базу — после того как убедитесь, что бэкапы сервера работают.
- В Hoster.kz включите **снимки/бекапы** всего сервера (вкладки «Снимки», «Бекапы») — это дополнение к `pg_dump`.
- Включите ежедневную копию **вне сервера** — `docs/BACKUP.md`.
- Обновление сайта — **автоматически**: слияние в `main` → в течение 2 минут сервер сам подтягивает код, собирает, применяет миграции и перезапускает сайт (`deploy/auto-deploy.sh`, cron каждые 2 минуты). Журнал: `tail -f /var/log/azgroup-deploy.log` (`OK` — успех, `FAILED` — деплой не прошёл, сайт остаётся на прежней версии, тот же коммит повторно не пробуется). Вручную: `bash /opt/az-group-site/deploy/deploy.sh`. На уже настроенном сервере автодеплой ставится так: `install -m 755 /opt/az-group-site/deploy/auto-deploy.sh /usr/local/bin/azgroup-autodeploy` и cron-файл `/etc/cron.d/azgroup-autodeploy` со строкой `*/2 * * * * root /usr/local/bin/azgroup-autodeploy >> /var/log/azgroup-deploy.log 2>&1`.
- Логи: `journalctl -u azgroup-site -f`, `tail -f /var/log/nginx/error.log`.

## Что изменилось в коде

- `server/prod.ts` — новый production-сервер (заменяет Vercel Functions + rewrites + headers; CSP берётся из `vercel.json`, поэтому `node scripts/csp-hashes.mjs --check` по-прежнему актуален).
- `package.json`: `npm start`, `db:migrate:prod`, `admin:create:prod` (читают `.env.production`).
- `vercel.json`, `api/index.ts`, `scripts/vercel-build.mjs` оставлены — пока Vercel нужен как запасной вариант.

## Заявки из приложения AZ Group

Сайт раз в минуту читает новые заявки из базы приложения AZ Group (тот же сервер) и показывает их в админке «Заявки» с пометкой «Приложение» (фильтр «Источник»). Код — `server/lib/app-sync.ts`.

- Подключение — переменная `APP_DATABASE_URL` в `.env.production`: отдельная роль с правом только `SELECT` на `core_application`, `core_opportunityapplication`, `core_event`, `core_project`. В базу приложения сайт ничего не пишет.
- Без переменной импорт выключен. Ошибки подключения пишутся в журнал службы (`journalctl -u azgroup-site`, строки `app-sync`).
- Каждая заявка импортируется один раз (`leads.external_id`, курсоры — таблица `app_sync`). Статус и заметка в админке сайта ведутся отдельно от приложения. Дата рождения и анкетные ответы не копируются.

## Результаты олимпиад
Раздел админки «Результаты олимпиад» читает результаты прямо с сайтов Atlantia и Fibonacci (их служебный адрес
`/api/results/export`), в базу этого сайта ничего не копируется. Нужны две переменные в `.env.production`
(см. `deploy/env.production.example`): `RESULTS_SOURCES` — адреса сайтов олимпиад для сервера (порты контейнеров
и прочие детали сервера — в приватных заметках владельца) и `RESULTS_EXPORT_TOKEN` — случайный ключ, тот же, что
`RESULTS_EXPORT_TOKEN` в `docker.env` обоих сайтов олимпиад (после правки `docker.env` контейнер перезапустить).
Пока переменных нет, раздел показывает «Подключение не настроено». Доступ: владельцу — всё, редактору — проекты,
отмеченные в «Администраторах».

## Автопроверка сертификатов (OCR)

Сертификаты команд по робототехнике распознаются программой Tesseract прямо на сервере: файлы не уходят
к сторонним сервисам и не покидают РК. Нужно один раз установить программы (окно терминала, подключённое
к серверу):

```bash
sudo apt-get update && sudo apt-get install -y tesseract-ocr tesseract-ocr-rus tesseract-ocr-kaz poppler-utils
```

Проверка — в списке должны быть `eng`, `kaz`, `rus`:

```bash
tesseract --list-langs
```

Перезапускать сайт не обязательно: в течение 10 минут он сам найдёт программы и проверит загруженные
сертификаты (за последние 60 дней). В карточке анкеты у каждого сертификата появится строка «Автопроверка».
Нагрузка небольшая: один файл — около секунды, файлы распознаются по одному.
