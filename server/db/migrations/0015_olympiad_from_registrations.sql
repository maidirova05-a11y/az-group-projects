-- Регистрации на олимпиады Atlantia и Fibonacci с формы azgroup.kz/register теперь хранятся в разделе
-- «Олимпиады: анкеты и чеки» (olympiad_registrations). Переносим туда уже поданные регистрации вместе с чеками.
-- (Регистр букв задан классами [Аа]: при локали C оператор ~* не сравнивает кириллицу без учёта регистра.)
-- Этап: место в Казахстане (или не указано) — республиканский, иначе — международный (как stageForPlace в коде).
DO $$
DECLARE
  rec record;
  new_id integer;
  is_kz boolean;
BEGIN
  FOR rec IN
    SELECT r.*, p.slug
    FROM registrations r JOIN programs p ON p.id = r.program_id
    WHERE p.slug IN ('atlantia-science', 'atlantia-stem', 'fibonacci-math', 'fibonacci-robot')
    ORDER BY r.id
  LOOP
    is_kz := btrim(rec.place) = '' OR rec.place ~ '[Кк][Аа][Зз][Аа][Хх][Сс][Тт][Аа][Нн]|[Ққ][Аа][Зз][Аа][Ққ][Сс][Тт][Аа][Нн]|[Kk][Aa][Zz][Aa][Kk][Hh][Ss][Tt][Aa][Nn]|[Аа][Сс][Тт][Аа][Нн]|[Aa][Ss][Tt][Aa][Nn][Aa]|[Аа][Лл][Мм][Аа][Тт]|[Aa][Ll][Mm][Aa][Tt][Yy]|[Шш][Ыы][Мм][Кк][Ее][Нн][Тт]|[Ss][Hh][Yy][Mm][Kk][Ee][Nn][Tt]|[Кк][Аа][Рр][Аа][Гг][Аа][Нн][Дд]|[Ққ][Аа][Рр][Аа][Ғғ][Аа][Нн][Дд]|[Аа][Кк][Тт][Оо][Бб]|[Аа][Ққ][Тт][Өө][Бб][Ее]|[Аа][Тт][Ыы][Рр][Аа][Уу]|[Аа][Кк][Тт][Аа][Уу]|[Аа][Ққ][Тт][Аа][Уу]|[Пп][Аа][Вв][Лл][Оо][Дд][Аа][Рр]|[Сс][Ее][Мм][Ее][Йй]|[Уу][Сс][Тт][Ьь]-[Кк][Аа][Мм][Ее][Нн][Оо][Гг][Оо][Рр][Сс][Кк]|[Өө][Сс][Кк][Ее][Мм][Ее][Нн]|[Кк][Оо][Сс][Тт][Аа][Нн][Аа][Йй]|[Ққ][Оо][Сс][Тт][Аа][Нн][Аа][Йй]|[Кк][Ыы][Зз][Ыы][Лл][Оо][Рр][Дд]|[Ққ][Ыы][Зз][Ыы][Лл][Оо][Рр][Дд]|[Тт][Аа][Рр][Аа][Зз]|[Тт][Уу][Рр][Кк][Ее][Сс][Тт][Аа][Нн]|[Тт][Үү][Рр][Кк][Іі][Сс][Тт][Аа][Нн]|[Уу][Рр][Аа][Лл][Ьь][Сс][Кк]|[Оо][Рр][Аа][Лл]|[Пп][Ее][Тт][Рр][Оо][Пп][Аа][Вв][Лл][Оо][Вв][Сс][Кк]|[Пп][Ее][Тт][Рр][Оо][Пп][Аа][Вв][Лл]|[Кк][Оо][Кк][Шш][Ее][Тт][Аа][Уу]|[Кк][Өө][Кк][Шш][Ее][Тт][Аа][Уу]|[Тт][Аа][Лл][Дд][Ыы][Кк][Оо][Рр][Гг][Аа][Нн]|[Тт][Аа][Лл][Дд][Ыы][Ққ][Оо][Рр][Ғғ][Аа][Нн]|[Жж][Ее][Зз][Кк][Аа][Зз][Гг][Аа][Нн]|[Жж][Ее][Зз][Ққ][Аа][Зз][Ғғ][Аа][Нн]|[Ээ][Кк][Ии][Бб][Аа][Сс][Тт][Уу][Зз]|[Оо][Нн][Лл][Аа][Йй][Нн]|[Oo][Nn][Ll][Ii][Nn][Ee]';
    INSERT INTO olympiad_registrations (
      site, track, stage, participant_name, phone, email, answers, offer, offer_accepted_at, lang, referrer, utm,
      token_hash, status, note, receipt_at, confirmed_at, ip_hash, created_at, updated_at
    ) VALUES (
      CASE WHEN rec.slug LIKE 'atlantia-%' THEN 'atlantia' ELSE 'fibonacci' END,
      CASE rec.slug WHEN 'atlantia-science' THEN 'subjects' WHEN 'fibonacci-math' THEN 'math' ELSE 'robotics' END,
      CASE WHEN is_kz THEN 'republic' ELSE 'international' END,
      rec.participant_name, rec.phone, rec.email,
      (SELECT coalesce(jsonb_agg(a), '[]'::jsonb) FROM jsonb_array_elements(jsonb_build_array(
        jsonb_build_object('key', 'event', 'label', 'Мероприятие', 'value',
          concat_ws(' — ', nullif(rec.program_name, ''), nullif(concat_ws(', ', nullif(rec.event_label, ''), nullif(rec.place, '')), ''))),
        jsonb_build_object('key', 'amount', 'label', 'Стоимость', 'value',
          CASE WHEN rec.amount IS NULL THEN '' ELSE replace(to_char(rec.amount, 'FM999G999G999'), ',', ' ') || ' ₸' END),
        jsonb_build_object('key', 'grade', 'label', 'Класс', 'value',
          CASE rec.grade WHEN 'teacher' THEN 'Педагог' WHEN 'other' THEN 'Другое' ELSE rec.grade || ' класс' END),
        jsonb_build_object('key', 'school', 'label', 'Школа', 'value', rec.school),
        jsonb_build_object('key', 'city', 'label', 'Город', 'value', rec.city),
        jsonb_build_object('key', 'subjects', 'label', 'Предметы', 'value', rec.subjects),
        jsonb_build_object('key', 'contact_name', 'label', 'Контактное лицо', 'value', rec.contact_name),
        jsonb_build_object('key', 'comment', 'label', 'Комментарий', 'value', rec.comment),
        jsonb_build_object('key', 'source', 'label', 'Источник', 'value',
          'Регистрация на сайте azgroup.kz (бывш. № ' || rec.id || ' в разделе «Регистрации»)')
      )) a WHERE a->>'value' <> ''),
      'azgroup.kz/register', rec.created_at, rec.lang, rec.referrer, rec.utm,
      coalesce(rec.receipt_token_hash, ''),
      (CASE rec.status::text
        WHEN 'paid' THEN 'confirmed'
        WHEN 'cancelled' THEN 'cancelled'
        WHEN 'spam' THEN 'spam'
        ELSE CASE WHEN rec.receipt_at IS NOT NULL THEN 'receipt' ELSE 'new' END
      END)::olympiad_status,
      concat_ws(E'\n', nullif(rec.note, ''),
        CASE WHEN rec.status::text = 'confirmed' THEN 'В разделе «Регистрации» была отмечена как «Подтверждена».' END),
      rec.receipt_at,
      CASE WHEN rec.status::text = 'paid' THEN rec.updated_at END,
      rec.ip_hash, rec.created_at, rec.updated_at
    ) RETURNING id INTO new_id;

    UPDATE receipts SET owner_kind = 'olympiad', owner_id = new_id
      WHERE owner_kind = 'registration' AND owner_id = rec.id;
    DELETE FROM registrations WHERE id = rec.id;
  END LOOP;
END $$;
