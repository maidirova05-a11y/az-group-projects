/**
 * Схема PostgreSQL сайта AZ Group (Drizzle ORM).
 * Это контракт для всего бэкенда и админки: менять только через владельца схемы.
 * Миграции генерируются командой `npm run db:generate` в server/db/migrations.
 */
import type { TranslatableFields, Translations } from '../../shared/i18n.js';
import type { LeadUtm, OlympiadAnswer } from '../../shared/schemas.js';
import { sql } from 'drizzle-orm';
import {
  boolean, customType, date, index, integer, jsonb, pgEnum, pgTable, real, serial, text, timestamp, uniqueIndex,
} from 'drizzle-orm/pg-core';

export const adminRole = pgEnum('admin_role', ['owner', 'editor']);
export const programCategory = pgEnum('program_category', ['science', 'robotics', 'international', 'partners']);
export const partnerGroup = pgEnum('partner_group', ['schools', 'org', 'gov']);
export const projectKind = pgEnum('project_kind', ['site', 'program']);
export const leadStatus = pgEnum('lead_status', ['new', 'in_progress', 'done', 'spam']);
export const registrationStatus = pgEnum('registration_status', ['new', 'confirmed', 'paid', 'cancelled', 'spam']);
export const olympiadStatus = pgEnum('olympiad_status', ['new', 'receipt', 'confirmed', 'rejected', 'cancelled', 'spam']);

const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => 'bytea' });

/** Переводы kk/en переводимых полей (русский — в обычных колонках). См. shared/i18n.ts. */
const translations = <T>() => jsonb('translations').$type<Translations<T>>().notNull().default({});

const timestamps = {
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
};

/** Администраторы. owner управляет пользователями, editor — только контентом и заявками. */
export const admins = pgTable('admins', {
  id: serial('id').primaryKey(),
  email: text('email').notNull(),
  name: text('name').notNull(),
  passwordHash: text('password_hash').notNull(),
  role: adminRole('role').notNull().default('editor'),
  active: boolean('active').notNull().default(true),
  lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
  /**
   * Версия сессий: попадает в JWT (claim ver). Увеличивается при смене/сбросе пароля, деактивации и выходе —
   * все ранее выданные cookie сразу перестают действовать («выйти везде»).
   */
  sessionVersion: integer('session_version').notNull().default(0),
  /** Результаты каких олимпиад (atlantia, fibonacci) видит редактор в разделе «Результаты олимпиад». Владелец видит все. */
  resultsSites: text('results_sites').array().notNull().default(sql`'{}'::text[]`),
  ...timestamps,
}, t => [uniqueIndex('admins_email_lower_uq').on(sql`lower(${t.email})`)]);

/** Программы календаря (Fibonacci, Atlantia, ITECX…). */
export const programs = pgTable('programs', {
  id: serial('id').primaryKey(),
  slug: text('slug').notNull(),
  name: text('name').notNull(),
  subtitle: text('subtitle').notNull().default(''),
  category: programCategory('category').notNull(),
  color: text('color').notNull().default('#cd0929'),
  /** slug проекта из таблицы projects — для логотипа и ссылки «Сайт проекта». */
  projectSlug: text('project_slug'),
  /** Ссылка на оплату участия (Kaspi Pay и т.п.) — показывается после регистрации на сайте. */
  paymentUrl: text('payment_url'),
  sort: integer('sort').notNull().default(0),
  published: boolean('published').notNull().default(true),
  translations: translations<TranslatableFields['programs']>(),
  ...timestamps,
}, t => [uniqueIndex('programs_slug_uq').on(t.slug)]);

/** Сроки программы. Даты без дня — monthOnly; без даты вообще — «в течение сезона». */
export const events = pgTable('events', {
  id: serial('id').primaryKey(),
  programId: integer('program_id').notNull().references(() => programs.id, { onDelete: 'cascade' }),
  label: text('label').notNull(),
  place: text('place').notNull(),
  startDate: date('start_date'),
  endDate: date('end_date'),
  monthOnly: boolean('month_only').notNull().default(false),
  registrationUrl: text('registration_url'),
  /** Цена в тенге, null — не указана. */
  price: integer('price'),
  sort: integer('sort').notNull().default(0),
  translations: translations<TranslatableFields['events']>(),
  ...timestamps,
}, t => [index('events_program_idx').on(t.programId), index('events_start_idx').on(t.startDate)]);

/** Проекты с сайтами (kind=site) и программы компании без сайта (kind=program). */
export const projects = pgTable('projects', {
  id: serial('id').primaryKey(),
  slug: text('slug').notNull(),
  kind: projectKind('kind').notNull().default('site'),
  name: text('name').notNull(),
  tagline: text('tagline').notNull().default(''),
  description: text('description').notNull().default(''),
  category: text('category').notNull(),
  url: text('url'),
  domain: text('domain'),
  logo: text('logo'),
  logoScale: real('logo_scale').notNull().default(1),
  sort: integer('sort').notNull().default(0),
  published: boolean('published').notNull().default(true),
  translations: translations<TranslatableFields['projects']>(),
  ...timestamps,
}, t => [uniqueIndex('projects_slug_uq').on(t.slug)]);

export const news = pgTable('news', {
  id: serial('id').primaryKey(),
  title: text('title').notNull(),
  date: date('date').notNull(),
  image: text('image'),
  /** Текст новости (Markdown-подобный простой текст). Пусто — ведём на externalUrl. */
  body: text('body').notNull().default(''),
  externalUrl: text('external_url'),
  /** Номер новости на старом сайте (az-group.kz/news/<legacyId>) — для 301-редиректа старых адресов. */
  legacyId: integer('legacy_id'),
  /** Номер публикации в Instagram @azgroup.kz — новость создана автоматически (server/lib/instagram-sync.ts). */
  instagramId: text('instagram_id'),
  published: boolean('published').notNull().default(true),
  translations: translations<TranslatableFields['news']>(),
  ...timestamps,
}, t => [index('news_date_idx').on(t.date), uniqueIndex('news_legacy_uq').on(t.legacyId), uniqueIndex('news_instagram_uq').on(t.instagramId)]);

export const partners = pgTable('partners', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  group: partnerGroup('group').notNull().default('schools'),
  image: text('image'),
  sort: integer('sort').notNull().default(0),
  published: boolean('published').notNull().default(true),
  translations: translations<TranslatableFields['partners']>(),
  ...timestamps,
});

export const faqs = pgTable('faqs', {
  id: serial('id').primaryKey(),
  question: text('question').notNull(),
  answer: text('answer').notNull(),
  sort: integer('sort').notNull().default(0),
  published: boolean('published').notNull().default(true),
  translations: translations<TranslatableFields['faqs']>(),
  ...timestamps,
});

/** Настройки-словарь: contacts, links, stats, about. Формат значений — shared/schemas.ts. */
export const settings = pgTable('settings', {
  key: text('key').primaryKey(),
  value: jsonb('value').notNull(),
  /** Частичные переводы значения: { kk?: {...}, en?: {...} } (формы — ContentTranslationSource['settings'][key]). */
  translations: jsonb('translations').$type<Record<string, unknown>>().notNull().default({}),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

/** Заявки с формы сайта. ipHash — sha256(ip + секрет), для ограничения частоты, не для слежки. */
export const leads = pgTable('leads', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  phone: text('phone').notNull(),
  topic: text('topic').notNull(),
  message: text('message').notNull().default(''),
  page: text('page'),
  status: leadStatus('status').notNull().default('new'),
  note: text('note').notNull().default(''),
  ipHash: text('ip_hash'),
  /** Язык страницы, с которой отправлена заявка (ru|kk|en). */
  lang: text('lang'),
  /** Откуда пришёл посетитель: хост и путь источника (document.referrer без query), null — прямой заход. */
  referrer: text('referrer'),
  /** UTM-метки первого визита: { source?, medium?, campaign?, term?, content? } — чтобы видеть, какие запросы и кампании приводят заявки. */
  utm: jsonb('utm').$type<LeadUtm>(),
  /** Согласие на обработку ПД: редакция текста (PD_CONSENT_VERSION / CONSENT_LEGACY) и время; null — до 09.12.2026 или из приложения. */
  consentVersion: text('consent_version'),
  consentAt: timestamp('consent_at', { withTimezone: true }),
  /** Откуда заявка: site — форма сайта, app — приложение AZ Group (app.azgroup.kz, см. server/lib/app-sync.ts). */
  source: text('source').notNull().default('site'),
  /** Для заявок из приложения: «<вид>:<id в приложении>» — защита от повторного импорта. */
  externalId: text('external_id'),
  /**
   * Копия в Bitrix24 (server/lib/bitrix.ts): null — не отслеживается (заявки до 17.12.2026, из приложения, CRM выключена),
   * pending — ждёт отправки или повтора в bitrixNextAt, sent — ушла, failed — все попытки исчерпаны.
   */
  bitrixStatus: text('bitrix_status'),
  bitrixAttempts: integer('bitrix_attempts').notNull().default(0),
  bitrixNextAt: timestamp('bitrix_next_at', { withTimezone: true }),
  /** Контакт, уже созданный в Bitrix24: повтор после сбоя на сделке не создаёт второй контакт. */
  bitrixContactId: text('bitrix_contact_id'),
  /** Последняя ошибка CRM (метод и код ответа, без адреса вебхука). */
  bitrixError: text('bitrix_error'),
  ...timestamps,
}, t => [
  uniqueIndex('leads_external_uq').on(t.externalId),
  index('leads_bitrix_due_idx').on(t.bitrixNextAt).where(sql`${t.bitrixStatus} = 'pending'`),
  index('leads_status_idx').on(t.status),
  index('leads_created_idx').on(t.createdAt),
  // Поиск дублей (тот же телефон за последние минуты) и фильтр по IP для лимита частоты.
  index('leads_phone_created_idx').on(t.phone, t.createdAt),
  index('leads_ip_created_idx').on(t.ipHash, t.createdAt),
]);

/**
 * Регистрации на мероприятия с сайта (/register). Название программы, дата и место копируются на момент
 * регистрации — запись остаётся понятной, даже если мероприятие потом изменят или удалят.
 */
export const registrations = pgTable('registrations', {
  id: serial('id').primaryKey(),
  programId: integer('program_id').references(() => programs.id, { onDelete: 'set null' }),
  eventId: integer('event_id').references(() => events.id, { onDelete: 'set null' }),
  programName: text('program_name').notNull(),
  eventLabel: text('event_label').notNull().default(''),
  place: text('place').notNull().default(''),
  eventDate: date('event_date'),
  participantName: text('participant_name').notNull(),
  /** Класс 1–12, teacher (педагог) или other. */
  grade: text('grade').notNull(),
  school: text('school').notNull().default(''),
  city: text('city').notNull(),
  subjects: text('subjects').notNull().default(''),
  contactName: text('contact_name').notNull().default(''),
  phone: text('phone').notNull(),
  email: text('email'),
  comment: text('comment').notNull().default(''),
  /** Стоимость на момент регистрации, тенге; null — не указана. */
  amount: integer('amount'),
  lang: text('lang'),
  referrer: text('referrer'),
  utm: jsonb('utm').$type<LeadUtm>(),
  /** Согласие на обработку ПД: редакция текста (PD_CONSENT_VERSION / CONSENT_LEGACY) и время; null — до 09.12.2026 или из приложения. */
  consentVersion: text('consent_version'),
  consentAt: timestamp('consent_at', { withTimezone: true }),
  /** Согласие на трансграничную передачу (международный этап). */
  crossBorderConsent: boolean('cross_border_consent').notNull().default(false),
  status: registrationStatus('status').notNull().default('new'),
  note: text('note').notNull().default(''),
  ipHash: text('ip_hash'),
  /** sha256 секрета, выданного браузеру при регистрации: с ним участник загружает чек об оплате. */
  receiptTokenHash: text('receipt_token_hash'),
  /** Когда загружен последний чек (null — чека нет). */
  receiptAt: timestamp('receipt_at', { withTimezone: true }),
  ...timestamps,
}, t => [
  index('registrations_status_idx').on(t.status),
  index('registrations_created_idx').on(t.createdAt),
  index('registrations_program_idx').on(t.programId),
  index('registrations_phone_created_idx').on(t.phone, t.createdAt),
  index('registrations_ip_created_idx').on(t.ipHash, t.createdAt),
]);

/** Журнал действий администраторов. */
export const auditLog = pgTable('audit_log', {
  id: serial('id').primaryKey(),
  adminId: integer('admin_id').references(() => admins.id, { onDelete: 'set null' }),
  action: text('action').notNull(),
  entity: text('entity').notNull(),
  entityId: text('entity_id'),
  details: jsonb('details'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, t => [
  index('audit_created_idx').on(t.createdAt),
  index('audit_action_created_idx').on(t.action, t.createdAt),
  // Частичные индексы для лимитов входа (server/routes/auth.ts): поиск неудачных попыток по времени и e-mail.
  index('audit_login_failed_created_idx').on(t.createdAt).where(sql`${t.action} = 'login_failed'`),
  index('audit_login_failed_email_idx').on(sql`(${t.details}->>'email')`, t.createdAt).where(sql`${t.action} = 'login_failed'`),
]);

/** Выданные сертификаты и дипломы — для проверки подлинности на сайте (/verify). Номер хранится нормализованным (shared/certificates.ts). */
export const certificates = pgTable('certificates', {
  id: serial('id').primaryKey(),
  code: text('code').notNull(),
  holderName: text('holder_name').notNull(),
  program: text('program').notNull(),
  result: text('result').notNull().default(''),
  issuedOn: date('issued_on'),
  ...timestamps,
}, t => [uniqueIndex('certificates_code_uq').on(t.code)]);

/** Курсоры импорта из приложения AZ Group: последний импортированный id по каждой таблице приложения. */
/** Служебные значения синхронизации с Instagram (обновляемый токен доступа и время его обновления). */
export const instagramState = pgTable('instagram_state', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const appSync = pgTable('app_sync', {
  key: text('key').primaryKey(),
  lastId: integer('last_id').notNull().default(0),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Регистрации на олимпиады с сайтов atlantia-olympiads.kz и fibonacci-olympiads.kz (анкета → оферта → оплата → чек).
 * Поля анкеты задаёт сайт олимпиады, здесь они хранятся как есть (answers: ключ, подпись, значение).
 */
export const olympiadRegistrations = pgTable('olympiad_registrations', {
  id: serial('id').primaryKey(),
  /** atlantia | fibonacci */
  site: text('site').notNull(),
  /** subjects | robotics (Atlantia), math (Fibonacci) */
  track: text('track').notNull(),
  /** republic | international */
  stage: text('stage').notNull(),
  participantName: text('participant_name').notNull(),
  phone: text('phone').notNull(),
  email: text('email'),
  answers: jsonb('answers').$type<OlympiadAnswer[]>().notNull().default([]),
  /** Какая оферта принята и когда. */
  offer: text('offer').notNull(),
  offerAcceptedAt: timestamp('offer_accepted_at', { withTimezone: true }).notNull().defaultNow(),
  lang: text('lang'),
  referrer: text('referrer'),
  utm: jsonb('utm').$type<LeadUtm>(),
  /** Согласие на обработку ПД: редакция текста (PD_CONSENT_VERSION / CONSENT_LEGACY) и время; null — до 09.12.2026 или из приложения. */
  consentVersion: text('consent_version'),
  consentAt: timestamp('consent_at', { withTimezone: true }),
  /** Согласие на трансграничную передачу (международный этап). */
  crossBorderConsent: boolean('cross_border_consent').notNull().default(false),
  /** sha256 секрета участника (загрузка чека, просмотр статуса). */
  tokenHash: text('token_hash').notNull(),
  status: olympiadStatus('status').notNull().default('new'),
  /** Причина отклонения чека — показывается участнику. */
  rejectReason: text('reject_reason').notNull().default(''),
  note: text('note').notNull().default(''),
  /** Дата (и при необходимости время/место) олимпиады: из анкеты (поле olympiad_date) или вписывает менеджер. */
  olympiadDate: text('olympiad_date').notNull().default(''),
  /** ID команды из 4 цифр (1000–9999) — только у анкет робототехники Atlantia (TEAM_CODE_FLOWS); выдаётся при регистрации. */
  teamCode: text('team_code'),
  /**
   * Приглашение на Евразийский этап с ID команды (server/lib/robotics-invitation.ts): null — не отправлялось,
   * pending — ждёт отправки или повтора в invitationNextAt, sent — ушло, failed — все попытки исчерпаны.
   */
  invitationStatus: text('invitation_status'),
  invitationAttempts: integer('invitation_attempts').notNull().default(0),
  invitationRequestedAt: timestamp('invitation_requested_at', { withTimezone: true }),
  invitationNextAt: timestamp('invitation_next_at', { withTimezone: true }),
  /** Когда письмо ушло в последний раз. */
  invitationSentAt: timestamp('invitation_sent_at', { withTimezone: true }),
  invitationError: text('invitation_error'),
  receiptAt: timestamp('receipt_at', { withTimezone: true }),
  confirmedAt: timestamp('confirmed_at', { withTimezone: true }),
  ipHash: text('ip_hash'),
  ...timestamps,
}, t => [
  index('olympiad_reg_status_idx').on(t.status, t.createdAt),
  index('olympiad_reg_site_idx').on(t.site, t.track, t.stage),
  index('olympiad_reg_phone_created_idx').on(t.phone, t.createdAt),
  index('olympiad_reg_ip_created_idx').on(t.ipHash, t.createdAt),
  index('olympiad_reg_invitation_due_idx').on(t.invitationNextAt).where(sql`${t.invitationStatus} = 'pending'`),
  uniqueIndex('olympiad_reg_team_code_idx').on(t.teamCode).where(sql`${t.teamCode} is not null`),
]);

/**
 * Файлы чеков об оплате (хранятся в самой базе: попадают в ежедневный бэкап, на диске сервера ничего не настраивать).
 * owner_kind: 'olympiad' → olympiad_registrations.id, 'registration' → registrations.id.
 */
export const receipts = pgTable('receipts', {
  id: serial('id').primaryKey(),
  ownerKind: text('owner_kind').notNull(),
  ownerId: integer('owner_id').notNull(),
  fileName: text('file_name').notNull(),
  mime: text('mime').notNull(),
  size: integer('size').notNull(),
  data: bytea('data').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, t => [index('receipts_owner_idx').on(t.ownerKind, t.ownerId)]);

/**
 * Сертификаты команд по робототехнике (фото или скан бумажного сертификата об участии в соревнованиях).
 * Куратор загружает их до отправки анкеты: файл привязан к черновику (draft_hash — sha256 секрета браузера),
 * при отправке анкеты получает registration_id. Непривязанные черновики старше суток удаляются.
 * Решение по каждому файлу принимает администратор (status, reject_reason — его видит куратор).
 */
export const teamCertificates = pgTable('team_certificates', {
  id: serial('id').primaryKey(),
  registrationId: integer('registration_id'),
  draftHash: text('draft_hash').notNull(),
  fileName: text('file_name').notNull(),
  mime: text('mime').notNull(),
  size: integer('size').notNull(),
  /** sha256 содержимого: тот же файл дважды к одной анкете не загрузить. */
  sha256: text('sha256').notNull(),
  data: bytea('data').notNull(),
  status: text('status').notNull().default('pending'),
  rejectReason: text('reject_reason').notNull().default(''),
  reviewedBy: integer('reviewed_by'),
  reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
  ipHash: text('ip_hash'),
  /** Автопроверка (server/lib/cert-ocr.ts): null — ещё не выполнена. */
  ocrStatus: text('ocr_status'),
  ocrDate: date('ocr_date', { mode: 'string' }),
  ocrDates: text('ocr_dates').array().notNull().default(sql`'{}'::text[]`),
  ocrConfidence: integer('ocr_confidence'),
  ocrText: text('ocr_text').notNull().default(''),
  ocrTextLayer: boolean('ocr_text_layer').notNull().default(false),
  ocrCheckedAt: timestamp('ocr_checked_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, t => [
  index('team_cert_reg_idx').on(t.registrationId),
  index('team_cert_sha_idx').on(t.sha256),
  index('team_cert_draft_idx').on(t.draftHash, t.createdAt),
  index('team_cert_ip_idx').on(t.ipHash, t.createdAt),
]);
