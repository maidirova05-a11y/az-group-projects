-- ITECX, Баку: вместо «Январь 2027» точные даты 6–7 февраля 2027 (решение владельца, 17.12.2026).
-- Строка обновляется на месте (связь с регистрациями сохраняется); на пустой базе ничего не делает — даты берутся из сида.
UPDATE "events" e SET "label" = '6–7 февраля 2027', "place" = 'Баку', "start_date" = '2027-02-06'::date, "end_date" = '2027-02-07'::date, "month_only" = false,
  "translations" = coalesce(e."translations", '{}'::jsonb) || '{"kk":{"label":"2027 жылғы 6–7 ақпан","place":"Баку"},"en":{"label":"6–7 February 2027","place":"Baku"}}'::jsonb,
  "updated_at" = now()
FROM "programs" p
WHERE e."program_id" = p."id" AND p."slug" = 'itecx' AND e."start_date" = '2027-01-01'::date;
