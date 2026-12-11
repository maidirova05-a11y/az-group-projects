-- Календарь событий 2026–2027 (PDF от 10.12.2026): направление «Мероприятия для партнёров», новые даты программ.
-- Тип пересоздаётся, а не расширяется ADD VALUE: новое значение используется в той же транзакции миграций.
ALTER TYPE "public"."program_category" RENAME TO "program_category_old";--> statement-breakpoint
CREATE TYPE "public"."program_category" AS ENUM('science', 'robotics', 'international', 'partners');--> statement-breakpoint
ALTER TABLE "programs" ALTER COLUMN "category" TYPE "public"."program_category" USING "category"::text::"public"."program_category";--> statement-breakpoint
DROP TYPE "public"."program_category_old";--> statement-breakpoint
-- Программы, которых нет в календаре 2026–2027, скрываются (вернуть можно в админке, «Опубликовано»).
UPDATE "programs" SET "published" = false, "updated_at" = now() WHERE "slug" IN ('eurika', 'smart-robot-games', 'ascora-camp');--> statement-breakpoint
UPDATE "programs" SET "name" = 'RoboCoach International', "translations" = coalesce("translations", '{}'::jsonb) || '{"kk":{"name":"RoboCoach International","subtitle":"Мұғалімдерді робототехникаға оқыту"},"en":{"name":"RoboCoach International","subtitle":"Robotics training for teachers"}}'::jsonb, "updated_at" = now() WHERE "slug" = 'robocoach-academy';--> statement-breakpoint
UPDATE "programs" SET "subtitle" = 'Зарубежные лагеря и образование', "translations" = coalesce("translations", '{}'::jsonb) || '{"kk":{"name":"Ascora International","subtitle":"Шетелдік лагерьлер және білім беру"},"en":{"name":"Ascora International","subtitle":"Camps and education abroad"}}'::jsonb, "updated_at" = now() WHERE "slug" = 'ascora-international';--> statement-breakpoint
INSERT INTO "programs" ("slug", "name", "subtitle", "category", "color", "sort", "translations")
SELECT 'award-ceremony', 'Award Ceremony', 'Церемония награждения', 'partners', '#d7262e', coalesce(max("sort"), 0) + 1, '{"kk":{"name":"Award Ceremony","subtitle":"Марапаттау салтанаты"},"en":{"name":"Award Ceremony","subtitle":"Awards ceremony"}}'::jsonb FROM "programs"
HAVING count(*) > 0 -- пустая база (новая установка) заполняется сидом
ON CONFLICT ("slug") DO NOTHING;--> statement-breakpoint
-- Даты: строка с той же программой и датой начала обновляется (связь с регистрациями сохраняется),
-- дат, которых нет в календаре, больше нет, новые добавляются. Цена и ссылка на регистрацию, заданные в админке, не теряются.
CREATE TEMP TABLE "calendar_2026_2027" ("slug" text, "label" text, "place" text, "start_date" date, "end_date" date, "month_only" boolean, "price" integer, "sort" integer, "translations" jsonb) ON COMMIT DROP;--> statement-breakpoint
INSERT INTO "calendar_2026_2027" VALUES
('fibonacci-math', '19 декабря 2026', 'Астана', '2026-12-19'::date, NULL::date, false, 25000, 0, '{"kk":{"label":"2026 жылғы 19 желтоқсан","place":"Астана"},"en":{"label":"19 December 2026","place":"Astana"}}'::jsonb),
('fibonacci-math', '13 февраля 2027', 'Астана', '2027-02-13'::date, NULL::date, false, 25000, 1, '{"kk":{"label":"2027 жылғы 13 ақпан","place":"Астана"},"en":{"label":"13 February 2027","place":"Astana"}}'::jsonb),
('fibonacci-math', '17–21 апреля 2027', 'Анталья', '2027-04-17'::date, '2027-04-21'::date, false, NULL, 2, '{"kk":{"label":"2027 жылғы 17–21 сәуір","place":"Анталья"},"en":{"label":"17–21 April 2027","place":"Antalya"}}'::jsonb),
('fibonacci-math', '1–5 декабря 2027', 'Рим', '2027-12-01'::date, '2027-12-05'::date, false, NULL, 3, '{"kk":{"label":"2027 жылғы 1–5 желтоқсан","place":"Рим"},"en":{"label":"1–5 December 2027","place":"Rome"}}'::jsonb),
('atlantia-science', '12 декабря 2026', 'Астана', '2026-12-12'::date, NULL::date, false, NULL, 0, '{"kk":{"label":"2026 жылғы 12 желтоқсан","place":"Астана"},"en":{"label":"12 December 2026","place":"Astana"}}'::jsonb),
('atlantia-science', '16–20 января 2027', 'Анталья', '2027-01-16'::date, '2027-01-20'::date, false, NULL, 1, '{"kk":{"label":"2027 жылғы 16–20 қаңтар","place":"Анталья"},"en":{"label":"16–20 January 2027","place":"Antalya"}}'::jsonb),
('atlantia-science', '20 февраля 2027', 'Астана', '2027-02-20'::date, NULL::date, false, NULL, 2, '{"kk":{"label":"2027 жылғы 20 ақпан","place":"Астана"},"en":{"label":"20 February 2027","place":"Astana"}}'::jsonb),
('atlantia-science', '26–30 мая 2027', 'Барселона', '2027-05-26'::date, '2027-05-30'::date, false, NULL, 3, '{"kk":{"label":"2027 жылғы 26–30 мамыр","place":"Барселона"},"en":{"label":"26–30 May 2027","place":"Barcelona"}}'::jsonb),
('itecx', 'Январь 2027', 'Баку', '2027-01-01'::date, '2027-01-31'::date, true, NULL, 0, '{"kk":{"label":"2027 жылғы қаңтар","place":"Баку"},"en":{"label":"January 2027","place":"Baku"}}'::jsonb),
('itecx', '13 марта 2027 · республиканский отбор', 'Астана', '2027-03-13'::date, NULL::date, false, NULL, 1, '{"kk":{"label":"2027 жылғы 13 наурыз · республикалық іріктеу","place":"Астана"},"en":{"label":"13 March 2027 · national selection","place":"Astana"}}'::jsonb),
('itecx', '21–25 апреля 2027 · международный этап', 'Анталья', '2027-04-21'::date, '2027-04-25'::date, false, NULL, 2, '{"kk":{"label":"2027 жылғы 21–25 сәуір · халықаралық кезең","place":"Анталья"},"en":{"label":"21–25 April 2027 · international stage","place":"Antalya"}}'::jsonb),
('itecx', '24 сентября 2027 · республиканский отбор', 'Астана', '2027-09-24'::date, NULL::date, false, NULL, 3, '{"kk":{"label":"2027 жылғы 24 қыркүйек · республикалық іріктеу","place":"Астана"},"en":{"label":"24 September 2027 · national selection","place":"Astana"}}'::jsonb),
('itecx', '1–5 декабря 2027 · международный этап', 'Рим', '2027-12-01'::date, '2027-12-05'::date, false, NULL, 4, '{"kk":{"label":"2027 жылғы 1–5 желтоқсан · халықаралық кезең","place":"Рим"},"en":{"label":"1–5 December 2027 · international stage","place":"Rome"}}'::jsonb),
('atlantia-stem', 'Декабрь 2026 · квоты на Евразийский этап в Анталью', 'Онлайн', '2026-12-01'::date, '2026-12-31'::date, true, NULL, 0, '{"kk":{"label":"2026 жылғы желтоқсан · Антальядағы Еуразиялық кезеңге квоталар","place":"Онлайн"},"en":{"label":"December 2026 · quotas for the Eurasian stage in Antalya","place":"Online"}}'::jsonb),
('atlantia-stem', '16–20 января 2027', 'Анталья', '2027-01-16'::date, '2027-01-20'::date, false, NULL, 1, '{"kk":{"label":"2027 жылғы 16–20 қаңтар","place":"Анталья"},"en":{"label":"16–20 January 2027","place":"Antalya"}}'::jsonb),
('atlantia-stem', '26–30 мая 2027', 'Барселона', '2027-05-26'::date, '2027-05-30'::date, false, NULL, 2, '{"kk":{"label":"2027 жылғы 26–30 мамыр","place":"Барселона"},"en":{"label":"26–30 May 2027","place":"Barcelona"}}'::jsonb),
('astana-tech-cup', '15–16 мая 2027', 'Астана', '2027-05-15'::date, '2027-05-16'::date, false, NULL, 0, '{"kk":{"label":"2027 жылғы 15–16 мамыр","place":"Астана"},"en":{"label":"15–16 May 2027","place":"Astana"}}'::jsonb),
('astana-tech-cup', 'Август 2027 · мировой финал', 'Китай', '2027-08-01'::date, '2027-08-31'::date, true, NULL, 1, '{"kk":{"label":"2027 жылғы тамыз · әлемдік финал","place":"Қытай"},"en":{"label":"August 2027 · world final","place":"China"}}'::jsonb),
('fibonacci-robot', '27–28 февраля 2027', 'Астана', '2027-02-27'::date, '2027-02-28'::date, false, NULL, 0, '{"kk":{"label":"2027 жылғы 27–28 ақпан","place":"Астана"},"en":{"label":"27–28 February 2027","place":"Astana"}}'::jsonb),
('fibonacci-robot', '21–25 апреля 2027', 'Анталья', '2027-04-21'::date, '2027-04-25'::date, false, NULL, 1, '{"kk":{"label":"2027 жылғы 21–25 сәуір","place":"Анталья"},"en":{"label":"21–25 April 2027","place":"Antalya"}}'::jsonb),
('fibonacci-robot', '1–5 декабря 2027', 'Рим', '2027-12-01'::date, '2027-12-05'::date, false, NULL, 2, '{"kk":{"label":"2027 жылғы 1–5 желтоқсан","place":"Рим"},"en":{"label":"1–5 December 2027","place":"Rome"}}'::jsonb),
('robocoach-academy', '6–7 февраля 2027', 'Астана', '2027-02-06'::date, '2027-02-07'::date, false, NULL, 0, '{"kk":{"label":"2027 жылғы 6–7 ақпан","place":"Астана"},"en":{"label":"6–7 February 2027","place":"Astana"}}'::jsonb),
('robocoach-cup', '27 мая 2027', 'Астана', '2027-05-27'::date, NULL::date, false, NULL, 0, '{"kk":{"label":"2027 жылғы 27 мамыр","place":"Астана"},"en":{"label":"27 May 2027","place":"Astana"}}'::jsonb),
('ascora-fest', 'Сентябрь 2026', 'Астана', '2026-09-01'::date, '2026-09-30'::date, true, NULL, 0, '{"kk":{"label":"2026 жылғы қыркүйек","place":"Астана"},"en":{"label":"September 2026","place":"Astana"}}'::jsonb),
('ascora-fest', 'Январь 2027', 'Астана', '2027-01-01'::date, '2027-01-31'::date, true, NULL, 1, '{"kk":{"label":"2027 жылғы қаңтар","place":"Астана"},"en":{"label":"January 2027","place":"Astana"}}'::jsonb),
('ascora-international', 'Лето 2027 · летние каникулы', 'Европа, Азия, США и другие страны', '2027-06-01'::date, '2027-08-31'::date, true, NULL, 0, '{"kk":{"label":"2027 жылғы жаз · жазғы демалыс","place":"Еуропа, Азия, АҚШ және басқа елдер"},"en":{"label":"Summer 2027 · summer holidays","place":"Europe, Asia, the USA and other countries"}}'::jsonb),
('award-ceremony', '29 января 2027 · для партнёров, итоги года', 'Астана', '2027-01-29'::date, NULL::date, false, NULL, 0, '{"kk":{"label":"2027 жылғы 29 қаңтар · серіктестерге, жыл қорытындысы","place":"Астана"},"en":{"label":"29 January 2027 · for partners, results of the year","place":"Astana"}}'::jsonb);--> statement-breakpoint
UPDATE "events" e SET "label" = n."label", "place" = n."place", "end_date" = n."end_date", "month_only" = n."month_only",
  "price" = coalesce(n."price", e."price"), "sort" = n."sort", "translations" = coalesce(e."translations", '{}'::jsonb) || n."translations", "updated_at" = now()
FROM "calendar_2026_2027" n JOIN "programs" p ON p."slug" = n."slug"
WHERE e."program_id" = p."id" AND e."start_date" = n."start_date";--> statement-breakpoint
DELETE FROM "events" e USING "programs" p
WHERE e."program_id" = p."id" AND p."slug" IN (SELECT DISTINCT "slug" FROM "calendar_2026_2027")
  AND NOT EXISTS (SELECT 1 FROM "calendar_2026_2027" n WHERE n."slug" = p."slug" AND n."start_date" = e."start_date");--> statement-breakpoint
INSERT INTO "events" ("program_id", "label", "place", "start_date", "end_date", "month_only", "price", "sort", "translations")
SELECT p."id", n."label", n."place", n."start_date", n."end_date", n."month_only", n."price", n."sort", n."translations"
FROM "calendar_2026_2027" n JOIN "programs" p ON p."slug" = n."slug"
WHERE NOT EXISTS (SELECT 1 FROM "events" e WHERE e."program_id" = p."id" AND e."start_date" = n."start_date");
