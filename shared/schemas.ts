/**
 * Общий контракт фронтенда и бэкенда: схемы валидации (zod v4) и типы API.
 * Бэкенд валидирует ими входящие данные, админка — формы, сайт — ответ /api/public/content.
 */
import { z } from 'zod';
import { CODE_RE, normalizeCode } from './certificates.js';
import type { Lang, Translations } from './i18n.js';
import { SAFE_HREF_MESSAGE, isSafeHref } from './url.js';

export { isSafeHref, SAFE_HREF_PROTOCOLS, SAFE_HREF_MESSAGE } from './url.js';

/**
 * Сообщения zod по умолчанию (английские) для случаев, где у схемы нет своего текста: пропущенное поле,
 * неверный тип, лишняя длина. Остальное (свои тексты схем) не затрагивается.
 */
z.config({
  customError: iss => {
    if (iss.code === 'invalid_type') return iss.input === undefined ? 'Обязательное поле' : 'Некорректное значение';
    if (iss.code === 'too_small') return iss.origin === 'string' ? 'Слишком короткое значение' : 'Значение слишком маленькое';
    if (iss.code === 'too_big') return iss.origin === 'string' ? 'Слишком длинное значение' : 'Значение слишком большое';
    if (iss.code === 'invalid_value' || iss.code === 'invalid_format') return 'Некорректное значение';
    if (iss.code === 'unrecognized_keys') return 'Лишние поля в запросе';
    return undefined;
  },
});

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Дата в формате ГГГГ-ММ-ДД');
/** Ссылка: только http(s):, mailto:, tel: или путь сайта `/…` (не `//host`). См. shared/url.ts. */
const safeHref = (max = 2000) => z.string().trim().max(max, `Ссылка: не длиннее ${max} символов`).refine(isSafeHref, SAFE_HREF_MESSAGE);
/** То же, но пустая строка допустима (ссылка не задана). */
const safeHrefOrEmpty = (max = 2000) => z.string().trim().max(max, `Ссылка: не длиннее ${max} символов`).refine(s => s === '' || isSafeHref(s), SAFE_HREF_MESSAGE);
const optionalUrl = safeHref().nullable().optional();
const text = (max: number, label = 'Поле') => z.string().trim().max(max, `${label}: не длиннее ${max} символов`);
const required = (max: number, label = 'Поле') => text(max, label).min(1, `${label}: обязательно`);

export const CATEGORIES = ['science', 'robotics', 'international', 'partners'] as const;
export const PARTNER_GROUPS = ['schools', 'org', 'gov'] as const;
export const LEAD_STATUSES = ['new', 'in_progress', 'done', 'spam'] as const;
export const REGISTRATION_STATUSES = ['new', 'confirmed', 'paid', 'cancelled', 'spam'] as const;
/** Класс участника: 1–12, педагог или другое; для олимпиад — категория cat1–cat5 (GRADE_CATEGORIES). */
export const GRADES = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12', 'teacher', 'other', 'cat1', 'cat2', 'cat3', 'cat4', 'cat5'] as const;
/** Категории олимпиад: номер и классы. */
export const GRADE_CATEGORIES = { cat1: ['1', '3–4'], cat2: ['2', '5–6'], cat3: ['3', '7–8'], cat4: ['4', '9–10'], cat5: ['5', '11–12'] } as const;
export const isGradeCategory = (g: string): g is keyof typeof GRADE_CATEGORIES => Object.hasOwn(GRADE_CATEGORIES, g);
/** Программы (slug), где вместо класса выбирают категорию (олимпиады Atlantia — предметы — и Fibonacci). */
export const CATEGORY_PROGRAMS: readonly string[] = ['atlantia-science', 'fibonacci-math', 'fibonacci-robot'];
/** Класс или категория по-русски — для админки, выгрузки и анкеты. */
export const gradeRu = (g: string) => {
  if (isGradeCategory(g)) { const [n, gr] = GRADE_CATEGORIES[g]; return `Категория ${n} (${gr} классы)`; }
  return g === 'teacher' ? 'Педагог' : g === 'other' ? 'Другое' : `${g} класс`;
};
export const ADMIN_ROLES = ['owner', 'editor'] as const;

// ---------- Переводы (kk/en) ----------
/** Переводимая строка: пустая строка = «перевода нет», показываем русский. */
const tr = (max: number) => z.string().trim().max(max, `Перевод: не длиннее ${max} символов`).optional();
/** { kk?: {...}, en?: {...} } — каждая часть необязательна. */
const translationsOf = <S extends z.ZodRawShape>(shape: S) => {
  const lang = z.object(shape).partial();
  return z.object({ kk: lang.optional(), en: lang.optional() });
};
export const programTranslations = translationsOf({ name: tr(120), subtitle: tr(200) });
export const eventTranslations = translationsOf({ label: tr(120), place: tr(160) });
export const projectTranslations = translationsOf({ name: tr(160), tagline: tr(200), description: tr(2000), category: tr(60) });
export const newsTranslations = translationsOf({ title: tr(300), body: tr(20000) });
export const partnerTranslations = translationsOf({ name: tr(300) });
export const faqTranslations = translationsOf({ question: tr(300), answer: tr(3000) });

// ---------- Контент ----------
export const programInput = z.object({
  slug: required(60, 'Слаг').regex(/^[a-z0-9-]+$/, 'Слаг: латиница, цифры и дефис'),
  name: required(120, 'Название'),
  subtitle: text(200, 'Подзаголовок').default(''),
  category: z.enum(CATEGORIES),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Цвет в формате #RRGGBB').default('#cd0929'),
  projectSlug: z.string().trim().max(60).nullable().optional(),
  /** Ссылка на оплату (Kaspi Pay и т.п.) — кнопка «Оплатить» после регистрации. */
  paymentUrl: optionalUrl,
  sort: z.number().int().default(0),
  published: z.boolean().default(true),
  translations: programTranslations.optional(),
});

export const eventInput = z.object({
  label: required(120, 'Подпись даты'),
  place: required(160, 'Место'),
  startDate: isoDate.nullable().optional(),
  endDate: isoDate.nullable().optional(),
  monthOnly: z.boolean().default(false),
  registrationUrl: optionalUrl,
  price: z.number().int().min(0).nullable().optional(),
  sort: z.number().int().default(0),
  translations: eventTranslations.optional(),
}).refine(e => !e.endDate || (e.startDate && e.endDate >= e.startDate), { message: 'Дата окончания раньше начала', path: ['endDate'] });

export const projectInput = z.object({
  slug: required(60, 'Слаг').regex(/^[a-z0-9-]+$/, 'Слаг: латиница, цифры и дефис'),
  kind: z.enum(['site', 'program']).default('site'),
  name: required(160, 'Название'),
  tagline: text(200, 'Подзаголовок').default(''),
  description: text(2000, 'Описание').default(''),
  category: required(60, 'Категория'),
  url: optionalUrl,
  domain: z.string().trim().max(120).nullable().optional(),
  logo: optionalUrl,
  logoScale: z.number().min(0.3).max(3).default(1),
  sort: z.number().int().default(0),
  published: z.boolean().default(true),
  translations: projectTranslations.optional(),
});

export const newsInput = z.object({
  title: required(300, 'Заголовок'),
  date: isoDate,
  image: optionalUrl,
  body: text(20000, 'Текст').default(''),
  externalUrl: optionalUrl,
  published: z.boolean().default(true),
  translations: newsTranslations.optional(),
});

export const partnerInput = z.object({
  name: required(300, 'Название'),
  group: z.enum(PARTNER_GROUPS).default('schools'),
  image: optionalUrl,
  sort: z.number().int().default(0),
  published: z.boolean().default(true),
  translations: partnerTranslations.optional(),
});

export const faqInput = z.object({
  question: required(300, 'Вопрос'),
  answer: required(3000, 'Ответ'),
  sort: z.number().int().default(0),
  published: z.boolean().default(true),
  translations: faqTranslations.optional(),
});

export const reorderInput = z.object({ ids: z.array(z.number().int().positive()).min(1).max(500, 'Не больше 500 записей') });

// ---------- Настройки (таблица settings) ----------
export const contactsSetting = z.object({
  address: text(200), mapUrl: safeHrefOrEmpty(2000), phone: text(40),
  phoneHref: z.string().trim().max(40).refine(s => s === '' || (s.startsWith('tel:') && isSafeHref(s)), 'Ссылка на телефон должна начинаться с tel:'),
  email: z.email('Некорректный e-mail'),
  whatsapp: safeHrefOrEmpty(300), instagram: safeHrefOrEmpty(300), taplink: safeHrefOrEmpty(300), offer: safeHrefOrEmpty(300),
});
export const linksSetting = z.object({
  registration: safeHrefOrEmpty(500), cabinet: safeHrefOrEmpty(500), fibonacciResults: safeHrefOrEmpty(1000),
  // default — для строк настроек, сохранённых до появления плитки «Результаты Atlantia».
  atlantiaResults: safeHrefOrEmpty(1000).default('https://atlantia-olympiads.kz/results'),
  posterPdf: safeHrefOrEmpty(500), regulationPdf: safeHrefOrEmpty(500).default(''), ifo: safeHrefOrEmpty(500), ifoCertificate: safeHrefOrEmpty(1000),
});
export const statsSetting = z.array(z.object({ value: required(40, 'Значение'), label: required(160, 'Подпись') })).max(12);
export const aboutSetting = z.object({
  title: required(300, 'Заголовок'),
  pillars: z.array(z.object({ title: required(80), text: required(1000), image: safeHref(1000).nullable() })).max(6),
  directions: z.array(required(120)).max(12),
  achievements: z.array(z.object({ value: required(60), label: required(300) })).max(12),
});
export const SETTINGS = { contacts: contactsSetting, links: linksSetting, stats: statsSetting, about: aboutSetting } as const;
export type SettingKey = keyof typeof SETTINGS;

/** Переводы настроек: частичные формы (как ContentTranslationSource['settings']). links не переводится. */
const trs = (max: number) => z.string().trim().max(max, `Перевод: не длиннее ${max} символов`);
const settingLangShapes = {
  contacts: z.object({ address: tr(200) }),
  links: z.object({}),
  stats: z.array(z.object({ value: trs(40), label: trs(160) })).max(12),
  about: z.object({
    title: tr(300),
    pillars: z.array(z.object({ title: trs(80), text: trs(1000) })).max(6).optional(),
    directions: z.array(trs(120)).max(12).optional(),
    achievements: z.array(z.object({ value: trs(60), label: trs(300) })).max(12).optional(),
  }),
} as const;
const settingTranslationsOf = <S extends z.ZodType>(s: S) => z.object({ kk: s.optional(), en: s.optional() });
export const SETTING_TRANSLATIONS = {
  contacts: settingTranslationsOf(settingLangShapes.contacts),
  links: settingTranslationsOf(settingLangShapes.links),
  stats: settingTranslationsOf(settingLangShapes.stats),
  about: settingTranslationsOf(settingLangShapes.about),
} as const;
export type SettingTranslations<K extends SettingKey> = z.infer<(typeof SETTING_TRANSLATIONS)[K]>;
export type AllSettingTranslations = { [K in SettingKey]: SettingTranslations<K> };

// ---------- Заявки ----------
/** UTM-метки визита (utm_source, utm_medium, utm_campaign, utm_term, utm_content) — все необязательны. */
export const leadUtm = z.object({
  source: text(120), medium: text(120), campaign: text(200), term: text(200), content: text(200),
}).partial();
export type LeadUtm = z.infer<typeof leadUtm>;

// ---------- Согласие на обработку персональных данных ----------
/**
 * Редакция текста согласия (src/data/consent.ts, страница /consent). В базе у анкет и заявок хранится версия,
 * которую принял человек, и время. Поменяли смысл текста — поменяйте версию.
 * CONSENT_LEGACY — анкеты с сайтов олимпиад, отправленные старой формой (одна галочка «оферта + согласие»).
 */
export const PD_CONSENT_VERSION = '2026-12-10';
export const CONSENT_LEGACY = 'offer-combined';
const pdConsent = z.boolean('Нужно согласие на обработку персональных данных').refine(v => v === true, 'Нужно согласие на обработку персональных данных');
/** Место мероприятия в Казахстане (или онлайн / не указано) — республиканский этап, иначе международный. */
const KZ_PLACE = /казахстан|қазақстан|kazakhstan|астан|astana|алмат|almaty|шымкент|shymkent|караганд|қарағанд|актоб|ақтөбе|атырау|актау|ақтау|павлодар|семей|усть-каменогорск|өскемен|костанай|қостанай|кызылорд|қызылорд|тараз|туркестан|түркістан|уральск|орал|петропавловск|петропавл|кокшетау|көкшетау|талдыкорган|талдықорған|жезказган|жезқазған|экибастуз|онлайн|online/i;
export const isAbroadPlace = (place: string) => !!place.trim() && !KZ_PLACE.test(place);
const CROSS_BORDER_MSG = 'Для международного этапа нужно согласие на передачу данных организатору за рубежом';

export interface ConsentDTO { version: string; at: string; crossBorder: boolean }

export const leadInput = z.object({
  name: required(120, 'Имя'),
  phone: z.string().trim().regex(/^[\d\s()+-]{10,20}$/, 'Проверьте номер телефона'),
  topic: required(120, 'Тема'),
  message: text(2000, 'Сообщение').default(''),
  page: z.string().max(200).optional(),
  /** Язык страницы (ru|kk|en); неизвестное значение сервер отбрасывает. */
  lang: z.string().max(5).optional(),
  /** document.referrer посетителя (сервер оставляет только хост и путь). */
  referrer: z.string().max(2000).optional(),
  utm: leadUtm.optional(),
  /** Согласие на обработку персональных данных (текст — /consent). */
  pdConsent,
  /** Ловушка для ботов: настоящие люди оставляют поле пустым. */
  website: z.string().max(500).optional(),
});
export const leadUpdate = z.object({ status: z.enum(LEAD_STATUSES).optional(), note: text(2000, 'Заметка').optional() });

// ---------- Регистрации на мероприятия ----------
const PHONE_RE = /^[\d\s()+-]{10,20}$/;
export const registrationInput = z.object({
  programId: z.number().int().positive('Выберите мероприятие'),
  /** Дата и место (событие программы); нет — «дату уточним». */
  eventId: z.number().int().positive().nullable().optional(),
  participantName: required(160, 'ФИО участника'),
  grade: z.enum(GRADES, 'Выберите класс'),
  school: text(200, 'Школа').default(''),
  city: required(80, 'Город'),
  subjects: text(300, 'Предметы').default(''),
  contactName: text(160, 'Контактное лицо').default(''),
  phone: z.string().trim().regex(PHONE_RE, 'Проверьте номер телефона'),
  email: z.string().trim().max(200).refine(s => s === '' || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s), 'Некорректный e-mail').optional(),
  comment: text(1000, 'Комментарий').default(''),
  /** Принятие публичной оферты. */
  consent: z.boolean().refine(v => v === true, 'Нужно принять условия публичной оферты'),
  /** Согласие на обработку персональных данных (текст — /consent). */
  pdConsent,
  /** Согласие на трансграничную передачу — обязательно, если место мероприятия за пределами Казахстана (проверяет сервер). */
  crossBorder: z.boolean().optional(),
  lang: z.string().max(5).optional(),
  referrer: z.string().max(2000).optional(),
  utm: leadUtm.optional(),
  /** Ловушка для ботов. */
  website: z.string().max(500).optional(),
});
export const registrationUpdate = z.object({ status: z.enum(REGISTRATION_STATUSES).optional(), note: text(2000, 'Заметка').optional() });
export type RegistrationInput = z.infer<typeof registrationInput>;
export interface RegistrationDTO {
  id: number; programId: number | null; eventId: number | null; programName: string; eventLabel: string; place: string; eventDate: string | null;
  participantName: string; grade: (typeof GRADES)[number]; school: string; city: string; subjects: string; contactName: string;
  phone: string; email: string | null; comment: string; amount: number | null;
  lang: Lang | null; referrer: string | null; utm: LeadUtm | null;
  status: (typeof REGISTRATION_STATUSES)[number]; note: string; createdAt: string; updatedAt: string;
  /** Согласие на обработку ПД: версия текста, когда дано, согласие на трансграничную передачу. */
  consent: ConsentDTO | null;
  /** Когда участник загрузил последний чек об оплате; файлы — receipts. */
  receiptAt: string | null; receipts: ReceiptDTO[];
}
/** Ответ POST /api/registrations: номер регистрации и что делать дальше (оплата, если она нужна). */
/**
 * Ответ POST /api/registrations: номер регистрации и что делать дальше (оплата, если она нужна).
 * receiptToken — секрет для загрузки чека об оплате (POST /api/registrations/:id/receipt), хранится только в браузере участника.
 */
/**
 * receiptUrl — куда загружать чек: регистрации на олимпиады Atlantia/Fibonacci попадают в раздел «Олимпиады»
 * (/api/olympiad/registrations/:id/receipt), остальные — /api/registrations/:id/receipt.
 */
export interface RegistrationCreated {
  ok: true; id: number; amount: number | null; paymentUrl: string | null; receiptToken?: string; receiptUrl?: string;
  /** ID команды из 4 цифр (робототехника Atlantia). */
  teamCode?: string;
}

// ---------- Чеки об оплате ----------
/** Максимальный размер файла чека (nginx пропускает запросы до 1 МБ; фото сайт заранее сжимает). */
export const RECEIPT_MAX_BYTES = 900 * 1024;
/** Допустимые форматы чека (тип определяется по содержимому файла, а не по имени). */
export const RECEIPT_MIMES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'] as const;
/** Сколько файлов можно загрузить к одной регистрации (повторная загрузка — если чек отклонили или ошиблись файлом). */
export const RECEIPT_MAX_FILES = 5;
export interface ReceiptDTO { id: number; fileName: string; mime: (typeof RECEIPT_MIMES)[number]; size: number; createdAt: string }

// ---------- Регистрации на олимпиады с сайтов Atlantia и Fibonacci ----------
/**
 * Сайт олимпиады → направления. Анкета живёт на сайте олимпиады (assets/register.js), заявка и чек — здесь,
 * в общей базе: всё проверяется в админке AZ Group («Олимпиады»).
 */
export const OLYMPIAD_SITES = ['atlantia', 'fibonacci', 'itecx'] as const;
/** itecx — конгресс ITECX (itecx.kz): college — школьники, academic — студенты колледжей и вузов, педагоги, преподаватели. */
export const OLYMPIAD_TRACKS = { atlantia: ['subjects', 'robotics', 'finalists'], fibonacci: ['math', 'robotics'], itecx: ['college', 'academic'] } as const satisfies Record<(typeof OLYMPIAD_SITES)[number], readonly string[]>;
export const OLYMPIAD_STAGES = ['republic', 'international'] as const;
/**
 * Этапы, на которые сейчас принимаются регистрации (решение владельца, 14.12.2026: только республиканский).
 * Международный этап остаётся в календаре и в старых анкетах, но новые анкеты на него не принимаются ни с сайтов
 * олимпиад, ни с azgroup.kz/register. Вернуть — добавить 'international' сюда и этап в reg-config.js сайтов олимпиад.
 */
export const OPEN_OLYMPIAD_STAGES: readonly OlympiadStage[] = ['republic'];
/** Направления, которым открыт международный этап (анкета финалиста мирового финала Atlantia, решение владельца от 15.12.2026). */
export const OPEN_INTERNATIONAL_FLOWS = ['atlantia:finalists'] as const;
export const isOpenOlympiadFlow = (x: { site: string; track: string; stage: OlympiadStage }) =>
  OPEN_OLYMPIAD_STAGES.includes(x.stage) || (x.stage === 'international' && (OPEN_INTERNATIONAL_FLOWS as readonly string[]).includes(`${x.site}:${x.track}`));
export const STAGE_CLOSED_MSG = 'Регистрация открыта только на республиканский этап';
/** Программы календаря, которые являются олимпиадами Atlantia/Fibonacci: их даты за рубежом — международный этап. */
export const OLYMPIAD_PROGRAM_SLUGS: readonly string[] = ['atlantia-science', 'atlantia-stem', 'fibonacci-math', 'fibonacci-robot'];
/** Можно ли зарегистрироваться на дату программы с azgroup.kz/register: дата олимпиады за рубежом — международный этап. */
export const isRegistrableEvent = (programSlug: string, place: string) =>
  !OLYMPIAD_PROGRAM_SLUGS.includes(programSlug) || OPEN_OLYMPIAD_STAGES.includes(isAbroadPlace(place) ? 'international' : 'republic');
/** Значение offer у анкет, пришедших с формы azgroup.kz/register: оферту сайта олимпиады участник не видел. */
export const AZGROUP_REGISTER_OFFER = 'azgroup.kz/register';
/** new — анкета заполнена, receipt — чек загружен и ждёт проверки, confirmed — оплата подтверждена, rejected — чек отклонён. */
export const OLYMPIAD_STATUSES = ['new', 'receipt', 'confirmed', 'rejected', 'cancelled', 'spam'] as const;
export type OlympiadSite = (typeof OLYMPIAD_SITES)[number];
/** Сайты, у которых есть раздел «Результаты» (у ITECX его нет). */
export const RESULTS_SITES = ['atlantia', 'fibonacci'] as const satisfies readonly OlympiadSite[];
export type ResultsSite = (typeof RESULTS_SITES)[number];
export type OlympiadTrack = (typeof OLYMPIAD_TRACKS)[OlympiadSite][number];
export type OlympiadStage = (typeof OLYMPIAD_STAGES)[number];
export type OlympiadStatus = (typeof OLYMPIAD_STATUSES)[number];
export const OLYMPIAD_SITE_LABELS: Record<OlympiadSite, string> = { atlantia: 'Atlantia', fibonacci: 'Fibonacci', itecx: 'ITECX' };
export const OLYMPIAD_TRACK_LABELS: Record<OlympiadTrack, string> = { subjects: 'предметы', robotics: 'робототехника', finalists: 'финалисты мирового финала', math: 'математика', college: 'college (школьники)', academic: 'academic (студенты и педагоги)' };
export const OLYMPIAD_STAGE_LABELS: Record<OlympiadStage, string> = { republic: 'Республиканский этап', international: 'Международный этап' };

/** Ответ анкеты: ключ поля, его подпись (как видел участник) и значение. Набор полей задаёт сайт олимпиады. */
export const olympiadAnswer = z.object({
  key: z.string().trim().regex(/^[a-z][a-z0-9_]{0,39}$/, 'Некорректный ключ поля'),
  label: required(200, 'Подпись поля'),
  value: text(1000, 'Ответ'),
});
export type OlympiadAnswer = z.infer<typeof olympiadAnswer>;

export const olympiadInput = z.object({
  site: z.enum(OLYMPIAD_SITES, 'Неизвестный сайт'),
  track: z.string().max(20),
  stage: z.enum(OLYMPIAD_STAGES, 'Выберите этап'),
  participantName: required(160, 'ФИО участника'),
  phone: z.string().trim().regex(PHONE_RE, 'Проверьте номер телефона'),
  email: z.string().trim().max(200).refine(s => s === '' || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s), 'Некорректный e-mail').optional(),
  answers: z.array(olympiadAnswer).max(100, 'Слишком много полей').default([]),
  /** Какую оферту принял участник (например, atlantia-republic-2026); текст — на сайте олимпиады. */
  offer: required(100, 'Оферта'),
  /** Принятие оферты (в старой форме — одна галочка «оферта + согласие на обработку данных»). */
  consent: z.boolean().refine(v => v === true, 'Нужно принять условия оферты'),
  /**
   * Отдельное согласие на обработку персональных данных, обязательно (проверка ниже). optional — чтобы
   * отсутствие поля и отказ давали одно понятное сообщение.
   */
  pdConsent: z.boolean().optional(),
  /** Согласие на трансграничную передачу — новая форма обязана прислать true для международного этапа. */
  crossBorder: z.boolean().optional(),
  lang: z.string().max(5).optional(),
  referrer: z.string().max(2000).optional(),
  utm: leadUtm.optional(),
  website: z.string().max(500).optional(),
  /** Секрет черновика, под которым браузер загрузил сертификаты команды (POST /api/olympiad/team-certificates). */
  draft: z.string().regex(/^[\w-]{16,100}$/, 'Некорректный черновик').optional(),
  /** Номера загруженных сертификатов команды (только для анкет из CERTIFICATE_FLOWS). */
  certificates: z.array(z.number().int().positive()).max(5, 'Не больше 5 сертификатов').optional(),
}).superRefine((v, ctx) => {
  // Анкеты без отдельного согласия не принимаются ни с одного сайта.
  if (v.pdConsent !== true) ctx.addIssue({ code: 'custom', path: ['pdConsent'], message: 'Нужно согласие на обработку персональных данных' });
  if (v.pdConsent && v.stage === 'international' && v.crossBorder !== true) ctx.addIssue({ code: 'custom', path: ['crossBorder'], message: CROSS_BORDER_MSG });
  const tracks: readonly string[] = OLYMPIAD_TRACKS[v.site];
  if (!tracks.includes(v.track)) ctx.addIssue({ code: 'custom', path: ['track'], message: 'Неизвестное направление' });
  const keys = new Set<string>();
  v.answers.forEach((a, i) => {
    if (keys.has(a.key)) ctx.addIssue({ code: 'custom', path: ['answers', i, 'key'], message: 'Поле повторяется' });
    keys.add(a.key);
  });
});
export type OlympiadInput = z.infer<typeof olympiadInput>;
/** Ответ POST /api/olympiad/registrations. token — секрет для загрузки чека и проверки статуса (хранится в браузере). */
export interface OlympiadCreated {
  ok: true; id: number; token: string;
  /** ID команды из 4 цифр (только робототехника Atlantia, см. TEAM_CODE_FLOWS). */
  teamCode?: string;
}

/** Анкеты (сайт:направление), которым при регистрации выдаётся ID команды из 4 цифр — с сайта олимпиады и с azgroup.kz/register. */
export const TEAM_CODE_FLOWS = ['atlantia:robotics'] as const;
export const needsTeamCode = (x: { site: string; track: string }) => (TEAM_CODE_FLOWS as readonly string[]).includes(`${x.site}:${x.track}`);
/** Анкеты, командам которых после подтверждения уходит приглашение на Евразийский этап с их ID (server/lib/robotics-invitation.ts). */
export const hasInvitation = (x: { site: string; track: string; stage: string }) => needsTeamCode(x) && x.stage === 'republic';
export interface InvitationDTO {
  /** null — ещё не отправлялось; pending — отправляется или ждёт повтора; failed — попытки исчерпаны. */
  status: 'pending' | 'sent' | 'failed' | null;
  sentAt: string | null; error: string | null;
  /** Настроена ли почта на сервере (RESEND_API_KEY, MAIL_FROM). */
  mailReady: boolean;
}
/** Ответ POST /api/olympiad/registrations/:id/status (и после загрузки чека). */
export interface OlympiadPublicStatus {
  id: number; site: OlympiadSite; track: OlympiadTrack; stage: OlympiadStage; status: OlympiadStatus; receipts: number; rejectReason: string;
  /** Сертификаты команды (только у анкет, где они нужны): что решил администратор по каждому. */
  certificates?: TeamCertificatePublic[];
  /** ID команды из 4 цифр (робототехника Atlantia). */
  teamCode?: string;
}

// ---------- Сертификаты команд по робототехнике ----------
/**
 * Анкеты, к которым куратор обязан приложить сертификаты об участии в соревнованиях (1–5 файлов):
 * сайт:направление. Анкеты с формы azgroup.kz/register (offer = AZGROUP_REGISTER_OFFER) сертификатов не просят.
 */
export const CERTIFICATE_FLOWS = ['atlantia:robotics'] as const;
export const TEAM_CERT_MIN = 1;
export const TEAM_CERT_MAX = 5;
/** Сколько файлов всего (вместе с отклонёнными и заменёнными) может быть у одной анкеты. */
export const TEAM_CERT_MAX_STORED = 12;
/** Только фото или скан бумажного сертификата: JPG/PNG или PDF (тип — по содержимому файла). */
export const TEAM_CERT_MIMES = ['image/jpeg', 'image/png', 'application/pdf'] as const;
export const TEAM_CERT_MAX_BYTES = RECEIPT_MAX_BYTES;
/** pending — ждёт проверки администратором, approved — принят, rejected — отклонён (причину видит куратор). */
export const TEAM_CERT_STATUSES = ['pending', 'approved', 'rejected'] as const;
export type TeamCertStatus = (typeof TEAM_CERT_STATUSES)[number];
export const TEAM_CERT_STATUS_LABELS: Record<TeamCertStatus, string> = { pending: 'на проверке', approved: 'принят', rejected: 'отклонён' };

/**
 * Автопроверка сертификата (OCR на нашем сервере, server/lib/cert-ocr.ts) — только подсказка администратору,
 * решение «принять / отклонить» всегда за человеком.
 */
export const CERT_OCR_STATUSES = ['ok', 'expired', 'no_date', 'low_quality', 'bad_date', 'review'] as const;
export type CertOcrStatus = (typeof CERT_OCR_STATUSES)[number];
export const CERT_OCR_LABELS: Record<CertOcrStatus | 'duplicate', string> = {
  ok: 'Предварительно принят', expired: 'Просрочен', no_date: 'Дата не распознана', low_quality: 'Низкое качество',
  bad_date: 'Некорректная дата', review: 'Требуется проверка', duplicate: 'Дубликат',
};
/** Сертификат должен быть не старше стольких лет (на день проверки). */
export const CERT_MAX_AGE_YEARS = 2;
export interface CertOcrDTO {
  status: CertOcrStatus;
  /** Дата сертификата, по которой проверен срок (ГГГГ-ММ-ДД), и все найденные даты. */
  date: string | null; dates: string[];
  /** Средняя уверенность распознавания, 0–100. */
  confidence: number | null;
  /** PDF с текстовым слоем — возможно, электронный оригинал, а не скан. */
  textLayer: boolean;
  text: string; checkedAt: string;
}

export const needsCertificates = (x: { site: string; track: string; offer?: string }) =>
  (CERTIFICATE_FLOWS as readonly string[]).includes(`${x.site}:${x.track}`) && x.offer !== AZGROUP_REGISTER_OFFER;

/** Ответ на загрузку черновика сертификата (до отправки анкеты). */
export interface TeamCertificateDraft { id: number; fileName: string; mime: (typeof TEAM_CERT_MIMES)[number]; size: number }
/** Что видит куратор после отправки анкеты. */
export interface TeamCertificatePublic { id: number; fileName: string; status: TeamCertStatus; rejectReason: string; createdAt: string }
export interface TeamCertificateDTO extends TeamCertificatePublic {
  mime: (typeof TEAM_CERT_MIMES)[number]; size: number;
  reviewedAt: string | null; reviewedBy: string | null;
  /** Результат автопроверки; null — ещё не выполнена (идёт или OCR не установлен на сервере). */
  ocr: CertOcrDTO | null;
  /** Номера других анкет, к которым приложен этот же файл. */
  duplicates: number[];
}
export const teamCertificateReview = z.object({
  status: z.enum(TEAM_CERT_STATUSES),
  /** Причина отклонения — её увидит куратор на сайте олимпиады. */
  rejectReason: text(500, 'Причина').optional(),
}).superRefine((v, ctx) => {
  if (v.status === 'rejected' && !v.rejectReason) ctx.addIssue({ code: 'custom', path: ['rejectReason'], message: 'Укажите причину отклонения' });
});

export const olympiadUpdate = z.object({
  status: z.enum(OLYMPIAD_STATUSES).optional(),
  note: text(2000, 'Заметка').optional(),
  /** Дата олимпиады (свободный текст: «14.02.2027, 10:00, Астана»). */
  olympiadDate: text(200, 'Дата олимпиады').optional(),
  /** Причина отклонения чека — её увидит участник на сайте олимпиады. */
  rejectReason: text(500, 'Причина').optional(),
});
export interface OlympiadRegistrationDTO {
  id: number; site: OlympiadSite; track: OlympiadTrack; stage: OlympiadStage;
  participantName: string; phone: string; email: string | null; answers: OlympiadAnswer[];
  offer: string; offerAcceptedAt: string; lang: Lang | null; referrer: string | null; utm: LeadUtm | null;
  consent: ConsentDTO | null;
  status: OlympiadStatus; rejectReason: string; note: string; olympiadDate: string;
  /** ID команды из 4 цифр (робототехника Atlantia), null — у остальных анкет. */
  teamCode: string | null;
  /** Приглашение на Евразийский этап (робототехника Atlantia), null — у остальных анкет. */
  invitation: InvitationDTO | null;
  receiptAt: string | null; confirmedAt: string | null; receipts: ReceiptDTO[];
  /** Нужны ли сертификаты команды (робототехника Atlantia с сайта олимпиады) и какие загружены. */
  needsCertificates: boolean; certificates: TeamCertificateDTO[];
  createdAt: string; updatedAt: string;
}

// ---------- Админы и вход ----------
export const loginInput = z.object({ email: z.email('Введите e-mail'), password: z.string().min(1, 'Введите пароль').max(200) });
export const adminInput = z.object({
  email: z.email('Некорректный e-mail'), name: required(120, 'Имя'), role: z.enum(ADMIN_ROLES).default('editor'),
  password: z.string().min(10, 'Пароль не короче 10 символов').max(200).optional(), active: z.boolean().default(true),
  /** Доступ редактора к разделу «Результаты олимпиад» по проектам (владельцу доступно всё). */
  resultsSites: z.array(z.enum(RESULTS_SITES)).max(RESULTS_SITES.length).optional(),
});
export const passwordChange = z.object({ current: z.string().min(1), next: z.string().min(10, 'Пароль не короче 10 символов').max(200) });

// ---------- Типы ответов API ----------
export type ProgramInput = z.infer<typeof programInput>;
export type EventInput = z.infer<typeof eventInput>;
export type ProjectInput = z.infer<typeof projectInput>;
export type NewsInput = z.infer<typeof newsInput>;
export type PartnerInput = z.infer<typeof partnerInput>;
export type FaqInput = z.infer<typeof faqInput>;
export type LeadInput = z.infer<typeof leadInput>;

/**
 * DTO контента. `translations` приходит только из админ-API; публичный /api/public/content
 * уже подставляет перевод в обычные поля и `translations` не отдаёт.
 */
export interface EventDTO extends Omit<EventInput, 'startDate' | 'endDate' | 'registrationUrl' | 'price'> { id: number; programId: number; startDate: string | null; endDate: string | null; registrationUrl: string | null; price: number | null }
export interface ProgramDTO extends ProgramInput { id: number; events: EventDTO[] }
export interface ProjectDTO extends ProjectInput { id: number }
export interface NewsDTO extends NewsInput { id: number }
export interface PartnerDTO extends PartnerInput { id: number }
export interface FaqDTO extends FaqInput { id: number }
/** Откуда заявка: site — azgroup.kz, app — приложение AZ Group, остальные — консультации и записи с сайтов проектов. */
export const LEAD_SOURCES = ['site', 'app', 'atlantia', 'fibonacci', 'itecx', 'ascora'] as const;
export type LeadSource = (typeof LEAD_SOURCES)[number];
export const LEAD_SOURCE_LABELS: Record<LeadSource, string> = {
  site: 'AZ Group', app: 'Приложение', atlantia: 'Atlantia', fibonacci: 'Fibonacci', itecx: 'ITECX', ascora: 'Ascora',
};
export const isLeadSource = (v: unknown): v is LeadSource => (LEAD_SOURCES as readonly unknown[]).includes(v);

/** Сайты проектов, которым разрешено присылать заявки в POST /api/leads (CORS). */
const LEAD_ORIGINS: readonly [LeadSource, RegExp][] = [
  ['atlantia', /^https:\/\/(www\.)?atlantia-olympiads\.kz$/],
  ['fibonacci', /^https:\/\/(www\.)?fibonacci-olympiads\.kz$/],
  ['itecx', /^https:\/\/(www\.)?itecx\.kz$/],
  ['ascora', /^https:\/\/(www\.)?ascora\.education$/],
];
/** Проект по заголовку Origin; null — чужой или свой домен. */
export const leadSourceByOrigin = (origin: string): LeadSource | null => LEAD_ORIGINS.find(([, re]) => re.test(origin))?.[0] ?? null;

export interface LeadDTO {
  id: number; name: string; phone: string; topic: string; message: string; page: string | null;
  status: (typeof LEAD_STATUSES)[number]; note: string;
  /** Язык страницы, источник перехода и UTM-метки — откуда пришла заявка (null, если неизвестно). */
  lang: Lang | null; referrer: string | null; utm: LeadUtm | null;
  source: LeadSource;
  consent: ConsentDTO | null;
  createdAt: string; updatedAt: string;
}
export interface AdminDTO {
  id: number; email: string; name: string; role: (typeof ADMIN_ROLES)[number]; active: boolean; lastLoginAt: string | null;
  /** Результаты каких олимпиад доступны (у владельца — все). */
  resultsSites: ResultsSite[];
}

/** Ответ GET /api/public/content?lang= — только опубликованное, отсортированное по sort, тексты на языке lang. */
export interface PublicContent {
  /** Язык ответа (есть в ответе API; статический запасной контент — русский, без поля). */
  lang?: Lang;
  programs: ProgramDTO[];
  projects: ProjectDTO[];
  news: NewsDTO[];
  partners: PartnerDTO[];
  faqs: FaqDTO[];
  settings: {
    contacts: z.infer<typeof contactsSetting>;
    links: z.infer<typeof linksSetting>;
    stats: z.infer<typeof statsSetting>;
    about: z.infer<typeof aboutSetting>;
  };
}

export type { Lang, Translations };

/** Единый формат ошибок API: { error: { code, message, fields? } }. */
export interface ApiError { error: { code: string; message: string; fields?: Record<string, string> } }

// ---------- Сертификаты и дипломы (проверка подлинности) ----------
export const certificateRowSchema = z.object({
  code: z.string().trim().transform(normalizeCode).pipe(z.string().regex(CODE_RE, 'Некорректный номер')),
  holderName: required(200, 'ФИО'),
  program: required(200, 'Программа'),
  result: text(200, 'Результат'),
  issuedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
});
export const certificateImport = z.object({ rows: z.array(certificateRowSchema).min(1, 'Нет строк для загрузки').max(2000, 'Не больше 2000 строк за раз') });
export interface CertificateDTO { id: number; code: string; holderName: string; program: string; result: string; issuedOn: string | null; createdAt: string }
/** Публичный ответ GET /api/certificates/check: ФИО сокращено. */
export type CertificateCheck = { found: false } | { found: true; holder: string; program: string; result: string; issuedOn: string | null };
