/**
 * Анкеты конгресса ITECX (itecx.kz/register) → раздел «Регистрации» админки, программа календаря ITECX.
 *
 * Сайт ITECX шлёт анкету в POST /api/olympiad/registrations (site 'itecx', CORS там же), а сохраняется она
 * не в «Олимпиады», а сюда: у ITECX нет чека и этапов олимпиады, менеджер подтверждает участие по телефону.
 * Ответы анкеты раскладываются по колонкам регистрации (класс, организация, город, направление, руководитель),
 * остальное (тема, формат, команда, язык, согласия) — построчно в комментарий.
 */
import { eq } from 'drizzle-orm';
import { db, schema } from '../db/client.js';
import { ApiFail } from '../lib/http.js';
import { saveRegistration } from '../lib/registration-store.js';
import { GRADES, type LeadUtm } from '../../shared/schemas.js';
import type { Lang } from '../../shared/i18n.js';

/** slug программы ITECX в календаре (src/data/calendar.ts). */
export const ITECX_PROGRAM_SLUG = 'itecx';
const TRACK_LABEL: Record<string, string> = { college: 'ITECX college — школьники', academic: 'ITECX academic — студенты и педагоги' };
/** Ответы, которые идут в отдельные колонки, а не в комментарий. */
const COLUMN_KEYS = new Set(['participant', 'grade', 'organization', 'city', 'direction', 'supervisor']);

export interface ItecxAnswersInput {
  track: string;
  participantName: string;
  phone: string;
  email: string | null;
  answers: { key: string; label: string; value: string }[];
  lang: Lang | null;
  referrer: string | null;
  utm: LeadUtm | null;
  /** Согласие на обработку ПД (как у анкет олимпиад: версия текста, время, трансграничная передача). */
  consentVersion?: string;
  consentAt?: Date;
  crossBorderConsent?: boolean;
}

const answer = (answers: ItecxAnswersInput['answers'], key: string) => answers.find(a => a.key === key)?.value.trim() ?? '';

/** Класс школьника → '3'…'12'; студенты и прочие → 'other', педагоги и преподаватели → 'teacher'. */
export function itecxGrade(track: string, answers: ItecxAnswersInput['answers']): (typeof GRADES)[number] {
  const grade = answer(answers, 'grade').replace(/\D+/g, '');
  if (track === 'college' && (GRADES as readonly string[]).includes(grade)) return grade as (typeof GRADES)[number];
  return /педагог|преподават|учител/i.test(answer(answers, 'status')) ? 'teacher' : 'other';
}

/** Сохраняет анкету ITECX в «Регистрации»; null — превышен лимит. */
export async function saveItecxRegistration(input: ItecxAnswersInput, receiptTokenHash: string, ipHash: string): Promise<number | null> {
  const city = answer(input.answers, 'city');
  if (!city) throw new ApiFail(422, 'validation', 'Проверьте поля формы', { city: 'Город: обязательно' });
  const [program] = await db().select().from(schema.programs).where(eq(schema.programs.slug, ITECX_PROGRAM_SLUG)).limit(1);
  const comment = input.answers
    .filter(a => !COLUMN_KEYS.has(a.key) && a.value.trim())
    .map(a => `${a.label}: ${a.value.trim()}`)
    .join('\n');
  return saveRegistration({
    programId: program?.id ?? null,
    eventId: null,
    programName: program ? [program.name, program.subtitle].filter(Boolean).join(' — ') : 'ITECX — Научный конгресс',
    eventLabel: TRACK_LABEL[input.track] ?? 'ITECX',
    place: '',
    eventDate: null,
    participantName: input.participantName,
    grade: itecxGrade(input.track, input.answers),
    school: answer(input.answers, 'organization'),
    city,
    subjects: answer(input.answers, 'direction'),
    // В карточке регистрации поле подписано «Контактное лицо» — уточняем, кто это.
    contactName: answer(input.answers, 'supervisor') ? `${answer(input.answers, 'supervisor')} (научный руководитель)` : '',
    phone: input.phone,
    email: input.email,
    comment,
    amount: null,
    lang: input.lang,
    referrer: input.referrer,
    utm: input.utm,
    consentVersion: input.consentVersion ?? null,
    consentAt: input.consentAt ?? null,
    crossBorderConsent: input.crossBorderConsent ?? false,
  }, receiptTokenHash, ipHash);
}
