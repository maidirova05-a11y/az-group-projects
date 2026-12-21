/**
 * Регистрации на олимпиады с сайтов atlantia-olympiads.kz и fibonacci-olympiads.kz и на конгресс ITECX (itecx.kz).
 * Анкеты ITECX принимаются здесь же (тот же формат и CORS), но сохраняются в раздел «Регистрации» — см. routes/itecx.ts.
 * Анкета и оферта — на сайте олимпиады (assets/register.js), сюда приходят ответы; запросы кросс-доменные (CORS).
 *
 *  POST /api/olympiad/registrations              (olympiadInput, JSON) → 201 { ok, id, token, teamCode? }
 *  POST /api/olympiad/registrations/:id/status   { token }             → OlympiadPublicStatus
 *  POST /api/olympiad/registrations/:id/receipt  multipart: token, file → OlympiadPublicStatus (статус → receipt)
 *
 * Сертификаты команд по робототехнике (CERTIFICATE_FLOWS, см. server/lib/team-certificates.ts):
 *  POST /api/olympiad/team-certificates            multipart: draft, file → 201 TeamCertificateDraft (до отправки анкеты)
 *  POST /api/olympiad/team-certificates/:id/delete { draft }             → { ok } (убрать или заменить файл до отправки)
 *  POST /api/olympiad/registrations/:id/team-certificates multipart: token, file → OlympiadPublicStatus (замена отклонённого)
 * Анкета из CERTIFICATE_FLOWS принимается только с draft и 1–5 номерами сертификатов этого черновика.
 * Анкете из TEAM_CODE_FLOWS (робототехника Atlantia) сервер выдаёт ID команды — случайные 4 цифры (1000–9999), без повторов;
 * он приходит в ответе на регистрацию и в статусе. Повторная отправка той же анкеты сохраняет прежний ID.
 *
 * token — секрет, который знает только браузер участника (в базе — sha256). Cookie не используются,
 * поэтому CSRF-проверка не нужна; CORS открыт только для сайтов олимпиад (и localhost для разработки).
 * Защита: ловушка website, 20 регистраций с IP за 10 минут, повтор той же анкеты за 10 минут не создаёт дубль.
 */
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { and, count, eq, gt, notInArray, sql } from 'drizzle-orm';
import type { AppEnv } from '../types.js';
import { db, schema } from '../db/client.js';
import { ApiFail, assertJson, body, idParam } from '../lib/http.js';
import { clientIp, hashIp } from '../lib/ratelimit.js';
import { hashToken, newToken, readReceiptUpload, storeReceipt, tokenMatches } from '../lib/receipts.js';
import {
  attachCertificates, certificatesFor, deleteDraftCertificate, readCertificateUpload, storeDraftCertificate, storeRegistrationCertificate,
  toPublicCertificate,
} from '../lib/team-certificates.js';
import {
  CONSENT_LEGACY, PD_CONSENT_VERSION,
  isOpenOlympiadFlow, needsCertificates, needsTeamCode, olympiadInput, STAGE_CLOSED_MSG, type OlympiadCreated, type OlympiadPublicStatus, type OlympiadSite, type OlympiadStage, type OlympiadStatus,
  type OlympiadTrack, type TeamCertificateDraft,
} from '../../shared/schemas.js';
import { cleanReferrer, cleanUtm, line, multiline, parseLeadLang } from './leads.js';
import { saveItecxRegistration } from './itecx.js';

export const OLYMPIAD_LIMIT = 20;
const WINDOW_MINUTES = 10;
const DEDUPE_MINUTES = 10;

/** Сайты, с которых принимаются анкеты (+ localhost для разработки сайтов олимпиад). */
const ORIGIN_RE = /^https:\/\/(www\.)?(atlantia-olympiads|fibonacci-olympiads|itecx)\.kz$|^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;
export const isOlympiadOrigin = (o: string) => ORIGIN_RE.test(o);

const { olympiadRegistrations: t } = schema;
const r = new Hono<AppEnv>();

r.use('*', cors({
  origin: o => (isOlympiadOrigin(o) ? o : null),
  allowMethods: ['POST', 'OPTIONS'],
  allowHeaders: ['Content-Type'],
  maxAge: 600,
}));
r.use('*', async (c, next) => { await next(); c.header('Cache-Control', 'no-store'); });

r.post('/registrations', async c => {
  assertJson(c);
  const raw: unknown = await c.req.json().catch(() => null);
  if (raw && typeof raw === 'object' && 'website' in raw && typeof raw.website === 'string' && raw.website.trim() !== '') {
    return c.json({ ok: true, id: 0, token: newToken() } satisfies OlympiadCreated, 201);
  }
  const input = await body(c, olympiadInput);
  const reg = {
    site: input.site,
    track: input.track,
    stage: input.stage,
    participantName: line(input.participantName),
    phone: line(input.phone),
    email: input.email ? line(input.email).toLowerCase() || null : null,
    answers: input.answers.map(a => ({ key: a.key, label: line(a.label), value: multiline(a.value) })),
    offer: line(input.offer),
    lang: parseLeadLang(input.lang),
    referrer: cleanReferrer(input.referrer, c.req.header('host')),
    utm: cleanUtm(input.utm),
    // Старая форма (одна галочка «оферта + согласие») не присылает pdConsent — помечаем, какой текст был принят.
    consentVersion: input.pdConsent ? PD_CONSENT_VERSION : CONSENT_LEGACY,
    consentAt: new Date(),
    crossBorderConsent: input.crossBorder === true,
  };
  const date = answerValue(reg.answers, 'olympiad_date');
  if (!reg.participantName) throw new ApiFail(422, 'validation', 'Проверьте поля формы', { participantName: 'ФИО участника: обязательно' });

  const token = newToken();
  if (reg.site === 'itecx') {
    // ITECX — не олимпиада: анкета идёт в раздел «Регистрации» (routes/itecx.ts).
    const itecxId = await saveItecxRegistration(reg, hashToken(token), hashIp(clientIp(c)));
    if (itecxId == null) throw new ApiFail(429, 'rate_limited', 'Слишком много регистраций, попробуйте позже', undefined, WINDOW_MINUTES * 60);
    return c.json({ ok: true, id: itecxId, token } satisfies OlympiadCreated, 201);
  }
  // Новые анкеты — только на открытые этапы (сейчас республиканский); старая страница с выбором этапа получит понятную ошибку.
  if (!isOpenOlympiadFlow(reg)) throw new ApiFail(422, 'validation', STAGE_CLOSED_MSG, { stage: STAGE_CLOSED_MSG });
  const certs = needsCertificates(reg) ? { draft: input.draft, ids: input.certificates } : undefined;
  const saved = await saveOlympiadRegistration(date ? { ...reg, olympiadDate: line(date).slice(0, 200) } : reg, hashToken(token), hashIp(clientIp(c)), certs);
  if (saved == null) throw new ApiFail(429, 'rate_limited', 'Слишком много регистраций, попробуйте позже', undefined, WINDOW_MINUTES * 60);
  return c.json({ ok: true, id: saved.id, token, ...(saved.teamCode ? { teamCode: saved.teamCode } : {}) } satisfies OlympiadCreated, 201);
});

type NewOlympiadRegistration = Omit<typeof t.$inferInsert, 'tokenHash' | 'ipHash'>;
const answerValue = (answers: readonly { key: string; value: string }[] | undefined, key: string) => answers?.find(a => a.key === key)?.value ?? null;

/**
 * Сохраняет анкету (с сайта олимпиады или с формы azgroup.kz/register) с лимитом по IP и защитой от дублей:
 * та же анкета (телефон, ФИО, олимпиада, направление, этап и поле event, если есть) за 10 минут не создаёт новую запись,
 * а получает новый токен. Возвращает номер анкеты (и ID команды, если он положен) или null, если превышен лимит.
 */
export async function saveOlympiadRegistration(
  reg: NewOlympiadRegistration, tokenHash: string, ipHash: string, certs?: { draft?: string; ids?: number[] },
): Promise<{ id: number; teamCode: string | null } | null> {
  const event = answerValue(reg.answers, 'event');
  return db().transaction(async tx => {
    await tx.execute(sql`select pg_advisory_xact_lock(4, hashtext(${ipHash}))`);
    const [{ n }] = await tx.select({ n: count() }).from(t)
      .where(and(eq(t.ipHash, ipHash), gt(t.createdAt, sql`now() - make_interval(mins => ${WINDOW_MINUTES})`)));
    if (n >= OLYMPIAD_LIMIT) return null;
    await tx.execute(sql`select pg_advisory_xact_lock(5, hashtext(${reg.phone}))`);
    const [dup] = await tx.select({ id: t.id, teamCode: t.teamCode }).from(t).where(and(
      eq(t.phone, reg.phone), eq(t.participantName, reg.participantName),
      eq(t.site, reg.site), eq(t.track, reg.track), eq(t.stage, reg.stage),
      gt(t.createdAt, sql`now() - make_interval(mins => ${DEDUPE_MINUTES})`),
      sql`(select a->>'value' from jsonb_array_elements(${t.answers}) a where a->>'key' = 'event' limit 1) is not distinct from ${event}`,
    )).limit(1);
    if (dup) {
      // Повторная отправка (двойной клик, обновили страницу): тот же номер, новый токен — старый перестаёт действовать.
      await tx.update(t).set({
        tokenHash, answers: reg.answers, email: reg.email, ...(reg.olympiadDate ? { olympiadDate: reg.olympiadDate } : {}),
        ...(reg.consentVersion ? { consentVersion: reg.consentVersion, consentAt: reg.consentAt, crossBorderConsent: reg.crossBorderConsent } : {}),
        updatedAt: new Date(),
      }).where(eq(t.id, dup.id));
      if (certs) await attachCertificates(tx, dup.id, certs.draft, certs.ids);
      const teamCode = dup.teamCode ?? (needsTeamCode(reg) ? await assignTeamCode(tx, dup.id) : null);
      return { id: dup.id, teamCode };
    }
    const [row] = await tx.insert(t).values({ ...reg, tokenHash, ipHash }).returning({ id: t.id });
    if (certs) await attachCertificates(tx, row.id, certs.draft, certs.ids);
    return { id: row.id, teamCode: needsTeamCode(reg) ? await assignTeamCode(tx, row.id) : null };
  });
}

type Tx = Parameters<Parameters<ReturnType<typeof db>['transaction']>[0]>[0];

/**
 * Выдаёт анкете случайный свободный ID команды 1000–9999. Блокировка — чтобы две одновременные анкеты не взяли один номер
 * (уникальный индекс olympiad_reg_team_code_idx всё равно не пропустит повтор).
 */
async function assignTeamCode(tx: Tx, id: number): Promise<string> {
  await tx.execute(sql`select pg_advisory_xact_lock(6, 0)`);
  const [row] = await tx.update(t).set({
    teamCode: sql`(select c::text from generate_series(1000, 9999) c
      where c::text not in (select ${t.teamCode} from ${t} where ${t.teamCode} is not null) order by random() limit 1)`,
  }).where(eq(t.id, id)).returning({ teamCode: t.teamCode });
  if (!row?.teamCode) throw new ApiFail(500, 'team_codes_exhausted', 'Не удалось выдать ID команды, свяжитесь с менеджером');
  return row.teamCode;
}

type Row = typeof t.$inferSelect;
async function ownRow(id: number, token: unknown): Promise<Row> {
  const [row] = await db().select().from(t).where(eq(t.id, id)).limit(1);
  // Одинаковый ответ для «нет такой» и «чужой токен»: нельзя перебором узнать, какие номера существуют.
  if (!row || !tokenMatches(row.tokenHash, token)) throw new ApiFail(403, 'bad_token', 'Ссылка для загрузки чека недействительна');
  return row;
}

async function publicStatus(row: Row): Promise<OlympiadPublicStatus> {
  const [{ n }] = await db().select({ n: count() }).from(schema.receipts)
    .where(and(eq(schema.receipts.ownerKind, 'olympiad'), eq(schema.receipts.ownerId, row.id)));
  const out: OlympiadPublicStatus = {
    id: row.id, site: row.site as OlympiadSite, track: row.track as OlympiadTrack, stage: row.stage as OlympiadStage,
    status: row.status as OlympiadStatus, receipts: n, rejectReason: row.status === 'rejected' ? row.rejectReason : '',
  };
  if (row.teamCode) out.teamCode = row.teamCode;
  if (needsCertificates(row)) out.certificates = ((await certificatesFor([row.id])).get(row.id) ?? []).map(toPublicCertificate);
  return out;
}

r.post('/registrations/:id/status', async c => {
  const id = idParam(c);
  assertJson(c);
  const raw = (await c.req.json().catch(() => null)) as { token?: unknown } | null;
  return c.json(await publicStatus(await ownRow(id, raw?.token)));
});

r.post('/registrations/:id/receipt', async c => {
  const id = idParam(c);
  const file = await readReceiptUpload(c);
  const row = await ownRow(id, file.token);
  if (row.status === 'confirmed') throw new ApiFail(409, 'already_confirmed', 'Оплата уже подтверждена — загружать чек не нужно');
  if (row.status === 'cancelled' || row.status === 'spam') throw new ApiFail(409, 'closed', 'Регистрация отменена — свяжитесь с менеджером');
  await storeReceipt('olympiad', id, file);
  // Статус не трогаем, если менеджер успел подтвердить или отменить регистрацию, пока файл загружался.
  const [updated] = await db().update(t).set({ status: 'receipt', rejectReason: '', receiptAt: new Date(), updatedAt: new Date() })
    .where(and(eq(t.id, id), notInArray(t.status, ['confirmed', 'cancelled', 'spam']))).returning();
  return c.json(await publicStatus(updated ?? row));
});

/* ── сертификаты команд ───────────────────────────────────────────── */
r.post('/team-certificates', async c => {
  const file = await readCertificateUpload(c, 'draft');
  const saved = await storeDraftCertificate(file, hashIp(clientIp(c)));
  return c.json(saved satisfies TeamCertificateDraft, 201);
});

r.post('/team-certificates/:id/delete', async c => {
  const id = idParam(c);
  assertJson(c);
  const raw = (await c.req.json().catch(() => null)) as { draft?: unknown } | null;
  await deleteDraftCertificate(id, raw?.draft);
  return c.json({ ok: true });
});

r.post('/registrations/:id/team-certificates', async c => {
  const id = idParam(c);
  const file = await readCertificateUpload(c, 'token');
  const row = await ownRow(id, file.secret);
  if (!needsCertificates(row)) throw new ApiFail(409, 'not_needed', 'Для этой анкеты сертификаты не нужны');
  if (row.status === 'cancelled' || row.status === 'spam') throw new ApiFail(409, 'closed', 'Регистрация отменена — свяжитесь с менеджером');
  await storeRegistrationCertificate(id, file, hashIp(clientIp(c)));
  return c.json(await publicStatus(row));
});

export default r;
