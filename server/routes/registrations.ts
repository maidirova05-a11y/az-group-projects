/**
 * POST /api/registrations — регистрация на мероприятие с сайта (/register).
 * Регистрация привязана к программе календаря и (необязательно) к её дате/месту. Стоимость берётся из мероприятия,
 * ссылка на оплату — из программы (Kaspi Pay): после регистрации сайт показывает кнопку «Оплатить».
 * Защита: ловушка website, не больше 20 регистраций с одного IP за 10 минут (школа может записать класс),
 * повтор той же регистрации за 10 минут не создаёт дубль (отвечаем тем же номером).
 *
 * POST /api/registrations/:id/receipt (multipart: token, file) — чек об оплате; token выдаётся в ответе регистрации
 * (receiptToken), в базе хранится только его хэш. Чек виден в админке в карточке регистрации.
 *
 * Регистрации на олимпиады Atlantia и Fibonacci (программы из OLYMPIAD_PROGRAMS) сохраняются не здесь, а в разделе
 * «Олимпиады: анкеты и чеки» (olympiad_registrations) — вместе с анкетами с сайтов олимпиад. Этап определяется
 * по месту мероприятия: Казахстан — республиканский, другие страны — международный. Сейчас регистрация открыта
 * только на республиканский этап (OPEN_OLYMPIAD_STAGES): даты олимпиад за рубежом отклоняются. Чек к такой регистрации
 * загружается через /api/olympiad/registrations/:id/receipt (ответ содержит receiptUrl).
 */
import { Hono } from 'hono';
import { and, eq } from 'drizzle-orm';
import type { AppEnv } from '../types.js';
import { db, schema } from '../db/client.js';
import { ApiFail, assertJson, body, idParam } from '../lib/http.js';
import { clientIp, hashIp } from '../lib/ratelimit.js';
import { AZGROUP_REGISTER_OFFER, CATEGORY_PROGRAMS, gradeRu, isGradeCategory, isAbroadPlace, isRegistrableEvent, PD_CONSENT_VERSION, STAGE_CLOSED_MSG, registrationInput, type OlympiadSite, type OlympiadStage, type OlympiadTrack, type RegistrationCreated } from '../../shared/schemas.js';
import { hashToken, newToken, readReceiptUpload, storeReceipt, tokenMatches } from '../lib/receipts.js';
import { saveOlympiadRegistration } from './olympiad.js';
import { REG_WINDOW_MINUTES, saveRegistration } from '../lib/registration-store.js';
import { cleanReferrer, cleanUtm, line, multiline, parseLeadLang } from './leads.js';

export { REG_LIMIT } from '../lib/registration-store.js';
const WINDOW_MINUTES = REG_WINDOW_MINUTES;

/** Сегодня по Астане (YYYY-MM-DD) — с этой даты событие считается прошедшим. */
const todayAlmaty = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Almaty', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

/** Программы календаря, которые являются олимпиадами Atlantia/Fibonacci (slug → олимпиада и направление). */
export const OLYMPIAD_PROGRAMS: Readonly<Record<string, { site: OlympiadSite; track: OlympiadTrack }>> = {
  'atlantia-science': { site: 'atlantia', track: 'subjects' },
  'atlantia-stem': { site: 'atlantia', track: 'robotics' },
  'fibonacci-math': { site: 'fibonacci', track: 'math' },
  'fibonacci-robot': { site: 'fibonacci', track: 'robotics' },
};

/** Места проведения в Казахстане (и онлайн) — республиканский этап; любое другое место — международный. */
export const stageForPlace = (place: string): OlympiadStage => (isAbroadPlace(place) ? 'international' : 'republic');

const money = (n: number | null) => (n == null ? '' : `${n.toLocaleString('ru-RU').replace(/\u00a0/g, ' ')} ₸`);

const r = new Hono<AppEnv>();

r.post('/', async c => {
  assertJson(c);
  const raw: unknown = await c.req.json().catch(() => null);
  if (raw && typeof raw === 'object' && 'website' in raw && typeof raw.website === 'string' && raw.website.trim() !== '') {
    return c.json({ ok: true, id: 0, amount: null, paymentUrl: null, receiptToken: newToken() } satisfies RegistrationCreated, 201);
  }
  const input = await body(c, registrationInput);

  const [program] = await db().select().from(schema.programs)
    .where(and(eq(schema.programs.id, input.programId), eq(schema.programs.published, true))).limit(1);
  if (!program) throw new ApiFail(422, 'validation', 'Проверьте поля формы', { programId: 'Мероприятие не найдено' });

  let event: typeof schema.events.$inferSelect | undefined;
  if (input.eventId) {
    [event] = await db().select().from(schema.events)
      .where(and(eq(schema.events.id, input.eventId), eq(schema.events.programId, program.id))).limit(1);
    if (!event) throw new ApiFail(422, 'validation', 'Проверьте поля формы', { eventId: 'Дата не найдена' });
    const last = event.endDate ?? event.startDate;
    if (last && last < todayAlmaty()) throw new ApiFail(422, 'validation', 'Проверьте поля формы', { eventId: 'Регистрация на эту дату закрыта' });
    if (!isRegistrableEvent(program.slug, event.place)) throw new ApiFail(422, 'validation', 'Проверьте поля формы', { eventId: STAGE_CLOSED_MSG });
  }

  const reg = {
    programId: program.id,
    eventId: event?.id ?? null,
    programName: [program.name, program.subtitle].filter(Boolean).join(' — '),
    eventLabel: event?.label ?? '',
    place: event?.place ?? '',
    eventDate: event?.startDate ?? null,
    participantName: line(input.participantName),
    grade: input.grade,
    school: line(input.school ?? ''),
    city: line(input.city),
    subjects: line(input.subjects ?? ''),
    contactName: line(input.contactName ?? ''),
    phone: line(input.phone),
    email: input.email ? line(input.email).toLowerCase() || null : null,
    comment: multiline(input.comment ?? ''),
    amount: event?.price ?? null,
    lang: parseLeadLang(input.lang),
    referrer: cleanReferrer(input.referrer, c.req.header('host')),
    utm: cleanUtm(input.utm),
    consentVersion: PD_CONSENT_VERSION,
    consentAt: new Date(),
    crossBorderConsent: input.crossBorder === true,
  };
  const fields: Record<string, string> = {};
  if (!reg.participantName) fields.participantName = 'ФИО участника: обязательно';
  // Мероприятие за рубежом: данные передаются иностранному организатору — нужно отдельное согласие (ст. 16 Закона о ПД).
  if (isAbroadPlace(reg.place) && !reg.crossBorderConsent) fields.crossBorder = 'Для мероприятия за рубежом нужно согласие на передачу данных организатору';
  if (!reg.city) fields.city = 'Город: обязательно';
  // Олимпиады: категория вместо класса; остальные программы: класс.
  if (CATEGORY_PROGRAMS.includes(program.slug) !== isGradeCategory(reg.grade)) {
    fields.grade = CATEGORY_PROGRAMS.includes(program.slug) ? 'Выберите категорию' : 'Выберите класс';
  }
  if (Object.keys(fields).length) throw new ApiFail(422, 'validation', 'Проверьте поля формы', fields);

  const ipHash = hashIp(clientIp(c));
  const receiptToken = newToken();
  // Оплата нужна, если мероприятие платное или цена не указана, а у программы есть ссылка на оплату.
  const paymentUrl = program.paymentUrl && reg.amount !== 0 ? program.paymentUrl : null;

  const olympiad = OLYMPIAD_PROGRAMS[program.slug];
  if (olympiad) {
    const answer = (key: string, label: string, value: string) => ({ key, label, value });
    const stage = stageForPlace(reg.place);
    const saved = await saveOlympiadRegistration({
      site: olympiad.site,
      track: olympiad.track,
      stage,
      participantName: reg.participantName,
      phone: reg.phone,
      email: reg.email,
      answers: [
        answer('event', 'Мероприятие', [reg.programName, [reg.eventLabel, reg.place].filter(Boolean).join(', ')].filter(Boolean).join(' — ')),
        answer('amount', 'Стоимость', money(reg.amount)),
        answer(isGradeCategory(reg.grade) ? 'category' : 'grade', isGradeCategory(reg.grade) ? 'Категория' : 'Класс', gradeRu(reg.grade)),
        answer('school', 'Школа', reg.school),
        answer('city', 'Город', reg.city),
        answer('subjects', 'Предметы', reg.subjects),
        answer('contact_name', 'Контактное лицо', reg.contactName),
        answer('comment', 'Комментарий', reg.comment),
        answer('source', 'Источник', 'Регистрация на сайте azgroup.kz'),
      ].filter(a => a.value),
      offer: AZGROUP_REGISTER_OFFER,
      consentVersion: reg.consentVersion,
      consentAt: reg.consentAt,
      crossBorderConsent: reg.crossBorderConsent,
      lang: reg.lang,
      referrer: reg.referrer,
      utm: reg.utm,
    }, hashToken(receiptToken), ipHash);
    if (saved == null) throw new ApiFail(429, 'rate_limited', 'Слишком много регистраций, попробуйте позже', undefined, WINDOW_MINUTES * 60);
    const { id, teamCode } = saved;
    return c.json({
      // Международный этап оплачивается партнёру в Европе, а не по ссылке Kaspi: реквизиты сообщит менеджер.
      ok: true, id, amount: reg.amount, paymentUrl: stage === 'international' ? null : paymentUrl, receiptToken, receiptUrl: `/api/olympiad/registrations/${id}/receipt`,
      ...(teamCode ? { teamCode } : {}),
    } satisfies RegistrationCreated, 201);
  }

  const result = await saveRegistration(reg, hashToken(receiptToken), ipHash);
  if (result == null) throw new ApiFail(429, 'rate_limited', 'Слишком много регистраций, попробуйте позже', undefined, WINDOW_MINUTES * 60);

  return c.json({ ok: true, id: result, amount: reg.amount, paymentUrl, receiptToken, receiptUrl: `/api/registrations/${result}/receipt` } satisfies RegistrationCreated, 201);
});

r.post('/:id/receipt', async c => {
  const id = idParam(c);
  const file = await readReceiptUpload(c);
  const [row] = await db().select({ id: schema.registrations.id, hash: schema.registrations.receiptTokenHash, status: schema.registrations.status })
    .from(schema.registrations).where(eq(schema.registrations.id, id)).limit(1);
  if (!row || !tokenMatches(row.hash, file.token)) throw new ApiFail(403, 'bad_token', 'Ссылка для загрузки чека недействительна');
  if (row.status === 'cancelled' || row.status === 'spam') throw new ApiFail(409, 'closed', 'Регистрация отменена — свяжитесь с менеджером');
  const receipts = await storeReceipt('registration', id, file);
  await db().update(schema.registrations).set({ receiptAt: new Date(), updatedAt: new Date() }).where(eq(schema.registrations.id, id));
  return c.json({ ok: true, receipts });
});

export default r;
