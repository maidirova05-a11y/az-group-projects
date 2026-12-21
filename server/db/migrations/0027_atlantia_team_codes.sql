-- ID команды из 4 цифр для анкет робототехники Atlantia (решение владельца, 21.12.2026).
-- Новым анкетам ID выдаёт сервер при регистрации (assignTeamCode в server/routes/olympiad.ts);
-- уже поданным — здесь: каждой свой случайный неповторяющийся номер 1000–9999.
ALTER TABLE "olympiad_registrations" ADD COLUMN "team_code" text;--> statement-breakpoint
CREATE UNIQUE INDEX "olympiad_reg_team_code_idx" ON "olympiad_registrations" USING btree ("team_code") WHERE "olympiad_registrations"."team_code" is not null;--> statement-breakpoint
WITH need AS (
  SELECT "id", row_number() OVER (ORDER BY "id") AS rn FROM "olympiad_registrations"
  WHERE "site" = 'atlantia' AND "track" = 'robotics' AND "team_code" IS NULL
), codes AS (
  SELECT c::text AS code, row_number() OVER (ORDER BY random()) AS rn FROM generate_series(1000, 9999) AS c
  WHERE c::text NOT IN (SELECT "team_code" FROM "olympiad_registrations" WHERE "team_code" IS NOT NULL)
)
UPDATE "olympiad_registrations" o SET "team_code" = codes.code
FROM need JOIN codes ON codes.rn = need.rn
WHERE o."id" = need."id";
