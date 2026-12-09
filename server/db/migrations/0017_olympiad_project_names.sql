-- Новые названия олимпиад в разделе «Проекты» (ru и переводы kk/en). Меняем только старое название: правку из админки не трогаем.
UPDATE "projects" SET "name" = 'Fibonacci Maths & Robot Olympiad' WHERE "slug" = 'fibonacci' AND "name" = 'Fibonacci International Olympiad';--> statement-breakpoint
UPDATE "projects" SET "translations" = replace("translations"::text, '"Fibonacci International Olympiad"', '"Fibonacci Maths & Robot Olympiad"')::jsonb WHERE "slug" = 'fibonacci' AND position('"Fibonacci International Olympiad"' in "translations"::text) > 0;--> statement-breakpoint
UPDATE "projects" SET "name" = 'Atlantia Science & STEM Olympiads' WHERE "slug" = 'atlantia' AND "name" = 'Atlantia STEM Olympiads';--> statement-breakpoint
UPDATE "projects" SET "translations" = replace("translations"::text, '"Atlantia STEM Olympiads"', '"Atlantia Science & STEM Olympiads"')::jsonb WHERE "slug" = 'atlantia' AND position('"Atlantia STEM Olympiads"' in "translations"::text) > 0;
