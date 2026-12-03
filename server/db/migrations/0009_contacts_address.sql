-- Новый адрес офиса: мкр Самал, 12, БЦ Spaces. Меняем только значения со старым адресом (Токпанова, 8) — правки из админки не трогаем.
UPDATE "settings" SET "value" = jsonb_set("value", '{address}', '"Астана, мкр Самал, 12, БЦ Spaces"'), "updated_at" = now()
  WHERE "key" = 'contacts' AND "value"->>'address' ~ 'Токпанов';--> statement-breakpoint
UPDATE "settings" SET "value" = jsonb_set("value", '{mapUrl}', '"https://yandex.com/maps/163/astana/?mode=search&text=%D0%90%D1%81%D1%82%D0%B0%D0%BD%D0%B0%2C+%D0%BC%D0%BA%D1%80+%D0%A1%D0%B0%D0%BC%D0%B0%D0%BB%2C+12%2C+%D0%91%D0%A6+Spaces"'), "updated_at" = now()
  WHERE "key" = 'contacts' AND "value"->>'mapUrl' LIKE '%D0%A2%D0%BE%D0%BA%D0%BF%D0%B0%D0%BD%D0%BE%D0%B2%D0%B0%';--> statement-breakpoint
UPDATE "settings" SET "translations" = jsonb_set("translations", '{kk,address}', '"Астана, Самал ықшамауданы, 12, Spaces БО"'), "updated_at" = now()
  WHERE "key" = 'contacts' AND "translations"->'kk'->>'address' ~ 'Тоқпанов';--> statement-breakpoint
UPDATE "settings" SET "translations" = jsonb_set("translations", '{en,address}', '"Astana, Samal microdistrict 12, Spaces Business Center"'), "updated_at" = now()
  WHERE "key" = 'contacts' AND "translations"->'en'->>'address' ~ 'Tokpanov';
