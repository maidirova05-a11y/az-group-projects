/**
 * Регистрации на олимпиады (сайты Atlantia и Fibonacci): список с фильтрами, карточка с анкетой и чеками,
 * подтверждение оплаты / отклонение чека, заметка, удаление, выгрузка в CSV.
 * Монтируется на /api/admin/olympiad (requireAdmin стоит в app.ts). ipHash и tokenHash наружу не отдаём.
 *
 *  GET    /registrations?site=&track=&stage=&status=&q=&page=&limit= → { items, total }
 *  GET    /registrations/:id
 *  PATCH  /registrations/:id   (olympiadUpdate)
 *  DELETE /registrations/:id   (вместе с чеками)
 *  POST   /registrations/:id/invitation     — отправить приглашение на Евразийский этап (или ещё раз) → карточка анкеты
 *  GET    /registrations/:id/invitation.pdf — открытка с ID команды, как в письме
 *  GET    /registrations/export.csv — только owner
 *  PATCH  /team-certificates/:id  (teamCertificateReview) — принять / отклонить сертификат команды → карточка анкеты
 *  GET    /team-certificates/:id/file — файл сертификата (?download=1 — скачать)
 *  POST   /team-certificates/:id/ocr — повторить автопроверку (OCR) сейчас → карточка анкеты; 503, если OCR не установлен
 * Подтвердить анкету из CERTIFICATE_FLOWS можно только при хотя бы одном принятом сертификате (409 certificates_required).
 */
import { Hono } from 'hono';
import { and, count, desc, eq, ilike, isNotNull, or, sql, type SQL } from 'drizzle-orm';
import type { AppEnv } from '../../types.js';
import { db, schema } from '../../db/client.js';
import { ApiFail, body, idParam, notFound } from '../../lib/http.js';
import { audit } from '../../lib/audit.js';
import { requireOwner } from '../../auth/middleware.js';
import { receiptsFor } from '../../lib/receipts.js';
import { certificatesFor } from '../../lib/team-certificates.js';
import { checkOne } from '../../lib/cert-ocr.js';
import { deliverInvitation, invitationPdf, invitationsEnabled, queueInvitation } from '../../lib/robotics-invitation.js';
import {
  OLYMPIAD_SITE_LABELS, OLYMPIAD_SITES, OLYMPIAD_STAGE_LABELS, OLYMPIAD_STAGES, OLYMPIAD_STATUSES, OLYMPIAD_TRACK_LABELS, TEAM_CERT_MIMES,
  hasInvitation, needsCertificates, olympiadUpdate, teamCertificateReview,
  type InvitationDTO,
  type OlympiadRegistrationDTO, type OlympiadSite, type OlympiadStage, type OlympiadStatus, type OlympiadTrack, type ReceiptDTO,
  type TeamCertificateDTO,
} from '../../../shared/schemas.js';
import { LANGS, type Lang } from '../../../shared/i18n.js';
import { csvCell, leadSource } from './leads.js';

const { olympiadRegistrations: t, teamCertificates: tc } = schema;
const r = new Hono<AppEnv>();

const cols = {
  id: t.id, site: t.site, track: t.track, stage: t.stage, participantName: t.participantName, phone: t.phone, email: t.email,
  answers: t.answers, offer: t.offer, offerAcceptedAt: t.offerAcceptedAt, lang: t.lang, referrer: t.referrer, utm: t.utm,
  status: t.status, rejectReason: t.rejectReason, note: t.note, olympiadDate: t.olympiadDate, teamCode: t.teamCode, receiptAt: t.receiptAt, confirmedAt: t.confirmedAt,
  invitationStatus: t.invitationStatus, invitationSentAt: t.invitationSentAt, invitationError: t.invitationError,
  consentVersion: t.consentVersion, consentAt: t.consentAt, crossBorderConsent: t.crossBorderConsent,
  createdAt: t.createdAt, updatedAt: t.updatedAt,
};
type Row = Omit<typeof t.$inferSelect, 'ipHash' | 'tokenHash' | 'invitationAttempts' | 'invitationRequestedAt' | 'invitationNextAt'>;

const toDTO = ({ invitationStatus, invitationSentAt, invitationError, ...x }: Row, receipts: ReceiptDTO[] = [], certificates: TeamCertificateDTO[] = []): OlympiadRegistrationDTO => ({
  ...x,
  invitation: hasInvitation(x) && x.teamCode ? {
    status: invitationStatus as InvitationDTO['status'], sentAt: invitationSentAt?.toISOString() ?? null, error: invitationError, mailReady: invitationsEnabled(),
  } : null,
  site: x.site as OlympiadSite, track: x.track as OlympiadTrack, stage: x.stage as OlympiadStage, status: x.status as OlympiadStatus,
  lang: (LANGS as readonly string[]).includes(x.lang ?? '') ? (x.lang as Lang) : null,
  utm: x.utm ?? null,
  offerAcceptedAt: x.offerAcceptedAt.toISOString(),
  consent: x.consentVersion && x.consentAt ? { version: x.consentVersion, at: x.consentAt.toISOString(), crossBorder: x.crossBorderConsent } : null,
  receiptAt: x.receiptAt?.toISOString() ?? null,
  confirmedAt: x.confirmedAt?.toISOString() ?? null,
  createdAt: x.createdAt.toISOString(), updatedAt: x.updatedAt.toISOString(),
  receipts,
  needsCertificates: needsCertificates(x),
  certificates,
});

const oneOf = <T extends string>(v: string | undefined, list: readonly T[], code: string): T | undefined => {
  if (!v) return undefined;
  if (!(list as readonly string[]).includes(v)) throw new ApiFail(400, code, 'Некорректный фильтр');
  return v as T;
};

function filters(q: Record<string, string | undefined>): SQL | undefined {
  const conds: SQL[] = [];
  const site = oneOf(q.site, OLYMPIAD_SITES, 'bad_site');
  const stage = oneOf(q.stage, OLYMPIAD_STAGES, 'bad_stage');
  const status = oneOf(q.status, OLYMPIAD_STATUSES, 'bad_status');
  if (site) conds.push(eq(t.site, site));
  if (q.track) {
    if (!/^[a-z]{1,20}$/.test(q.track)) throw new ApiFail(400, 'bad_track', 'Некорректный фильтр');
    conds.push(eq(t.track, q.track));
  }
  if (stage) conds.push(eq(t.stage, stage));
  if (status) conds.push(eq(t.status, status));
  const term = q.q?.trim();
  if (term) {
    const p = `%${term.replace(/[\\%_]/g, m => '\\' + m)}%`;
    conds.push(or(ilike(t.participantName, p), ilike(t.phone, p), ilike(t.teamCode, p), ilike(t.email, p), sql`${t.answers}::text ilike ${p}`)!);
  }
  return conds.length ? and(...conds) : undefined;
}

const posInt = (v: string | undefined, def: number, max = Number.MAX_SAFE_INTEGER) => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? Math.min(n, max) : def;
};

const withReceipts = async (rows: Row[]) => {
  const ids = rows.map(x => x.id);
  const [map, certs] = await Promise.all([receiptsFor('olympiad', ids), certificatesFor(ids)]);
  return rows.map(x => toDTO(x, map.get(x.id), certs.get(x.id)));
};

r.get('/registrations', async c => {
  const q = c.req.query();
  const where = filters(q);
  const page = posInt(q.page, 1);
  const limit = posInt(q.limit, 50, 200);
  // Чеки на проверке — первыми: менеджеру важнее всего их подтвердить.
  const [items, [{ total }]] = await Promise.all([
    db().select(cols).from(t).where(where)
      .orderBy(sql`(${t.status} = 'receipt') desc`, desc(t.createdAt), desc(t.id)).limit(limit).offset((page - 1) * limit),
    db().select({ total: count() }).from(t).where(where),
  ]);
  return c.json({ items: await withReceipts(items), total });
});

const almaty = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Almaty', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
});
const almatyDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Almaty', year: 'numeric', month: '2-digit', day: '2-digit' });
export const OLYMPIAD_STATUS_RU: Record<OlympiadStatus, string> = {
  new: 'анкета', receipt: 'чек на проверке', confirmed: 'оплата подтверждена', rejected: 'чек отклонён', cancelled: 'отменена', spam: 'спам',
};

r.get('/registrations/export.csv', requireOwner, async c => {
  const where = filters(c.req.query());
  const rows = await db().select(cols).from(t).where(where).orderBy(desc(t.createdAt), desc(t.id));
  // Колонки анкеты — объединение всех ключей в выгрузке, в порядке появления.
  const keys = new Map<string, string>();
  for (const x of rows) for (const a of x.answers) if (!keys.has(a.key)) keys.set(a.key, a.label);
  const header = ['id', 'ID команды', 'дата', 'олимпиада', 'направление', 'этап', 'дата олимпиады', 'участник', 'телефон', 'e-mail', ...keys.values(),
    'оферта', 'язык', 'источник', 'статус', 'чек загружен', 'оплата подтверждена', 'сертификаты (принято / загружено)', 'заметка'];
  const certs = await certificatesFor(rows.map(x => x.id));
  const lines = [header.map(csvCell).join(';')];
  for (const x of rows) {
    const byKey = new Map(x.answers.map(a => [a.key, a.value]));
    lines.push([
      x.id, x.teamCode ?? '', almaty.format(x.createdAt), OLYMPIAD_SITE_LABELS[x.site as OlympiadSite] ?? x.site,
      OLYMPIAD_TRACK_LABELS[x.track as OlympiadTrack] ?? x.track, OLYMPIAD_STAGE_LABELS[x.stage as OlympiadStage] ?? x.stage,
      x.olympiadDate, x.participantName, x.phone, x.email, ...[...keys.keys()].map(k => byKey.get(k) ?? ''),
      x.offer, x.lang, leadSource({ utm: x.utm ?? null, referrer: x.referrer }), OLYMPIAD_STATUS_RU[x.status as OlympiadStatus] ?? x.status,
      x.receiptAt ? almaty.format(x.receiptAt) : '', x.confirmedAt ? almaty.format(x.confirmedAt) : '',
      needsCertificates(x) ? `${(certs.get(x.id) ?? []).filter(y => y.status === 'approved').length} / ${(certs.get(x.id) ?? []).length}` : '',
      x.note,
    ].map(csvCell).join(';'));
  }
  return c.body('﻿' + lines.join('\r\n') + '\r\n', 200, {
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="olympiad-${almatyDate.format(new Date())}.csv"`,
    'Cache-Control': 'no-store',
  });
});

r.get('/registrations/:id', async c => {
  const id = idParam(c);
  const [row] = await db().select(cols).from(t).where(eq(t.id, id)).limit(1);
  if (!row) throw notFound('Регистрация');
  const [dto] = await withReceipts([row]);
  return c.json(dto);
});

r.patch('/registrations/:id', async c => {
  const id = idParam(c);
  const patch = await body(c, olympiadUpdate);
  const set: Partial<typeof t.$inferInsert> = { ...patch, updatedAt: new Date() };
  let invite = false;
  if (patch.status === 'confirmed') {
    const [cur] = await db().select({
      site: t.site, track: t.track, stage: t.stage, offer: t.offer, status: t.status, email: t.email, teamCode: t.teamCode, invitationStatus: t.invitationStatus,
    }).from(t).where(eq(t.id, id)).limit(1);
    if (!cur) throw notFound('Регистрация');
    if (needsCertificates(cur)) {
      const [{ n }] = await db().select({ n: count() }).from(tc).where(and(eq(tc.registrationId, id), eq(tc.status, 'approved')));
      if (!n) throw new ApiFail(409, 'certificates_required', 'Сначала примите хотя бы один сертификат команды');
    }
    set.confirmedAt = new Date();
    // Команда прошла отбор — приглашение с её ID уходит само, один раз. Ещё раз — кнопкой в карточке.
    invite = cur.status !== 'confirmed' && cur.invitationStatus !== 'sent' && hasInvitation(cur) && !!cur.teamCode && !!cur.email && invitationsEnabled();
  }
  else if (patch.status) set.confirmedAt = null;
  if (patch.status && patch.status !== 'rejected' && patch.rejectReason === undefined) set.rejectReason = '';
  const [row] = await db().update(t).set({ ...set, ...(invite ? queueInvitation() : {}) }).where(eq(t.id, id)).returning(cols);
  if (!row) throw notFound('Регистрация');
  await audit(c, 'update', 'olympiad_registration', id, patch);
  if (invite) void deliverInvitation(id); // менеджер не ждёт почту; не ушло — повторит фоновая задача
  const [dto] = await withReceipts([row]);
  return c.json(dto);
});

/* ── приглашение на Евразийский этап ──────────────────────────────── */
async function invitationRow(id: number) {
  const [row] = await db().select(cols).from(t).where(eq(t.id, id)).limit(1);
  if (!row) throw notFound('Регистрация');
  if (!hasInvitation(row) || !row.teamCode) throw new ApiFail(409, 'no_invitation', 'Приглашение есть только у команд республиканского отбора по робототехнике Atlantia');
  return { ...row, teamCode: row.teamCode };
}

r.post('/registrations/:id/invitation', async c => {
  const id = idParam(c);
  const cur = await invitationRow(id);
  if (cur.status !== 'confirmed') throw new ApiFail(409, 'not_confirmed', 'Сначала подтвердите анкету: в приглашении сказано, что команда прошла отбор');
  if (!cur.email) throw new ApiFail(409, 'no_email', 'В анкете нет e-mail — скачайте открытку и отправьте её команде сами');
  if (!invitationsEnabled()) throw new ApiFail(503, 'mail_not_configured', 'Почта не настроена на сервере (RESEND_API_KEY, MAIL_FROM)');
  await db().update(t).set(queueInvitation()).where(eq(t.id, id));
  await audit(c, 'invitation', 'olympiad_registration', id);
  await deliverInvitation(id);
  const [row] = await db().select(cols).from(t).where(eq(t.id, id)).limit(1);
  if (!row) throw notFound('Регистрация');
  const [dto] = await withReceipts([row]);
  return c.json(dto);
});

r.get('/registrations/:id/invitation.pdf', async c => {
  const { teamCode } = await invitationRow(idParam(c));
  return c.body(new Uint8Array(await invitationPdf(teamCode)), 200, {
    'Content-Type': 'application/pdf',
    'Content-Disposition': `${c.req.query('download') ? 'attachment' : 'inline'}; filename="Atlantia-invitation-${teamCode}.pdf"`,
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'private, no-store',
  });
});

r.delete('/registrations/:id', async c => {
  const id = idParam(c);
  const row = await db().transaction(async tx => {
    const [x] = await tx.delete(t).where(eq(t.id, id)).returning({ id: t.id });
    if (x) await tx.delete(schema.receipts).where(and(eq(schema.receipts.ownerKind, 'olympiad'), eq(schema.receipts.ownerId, id)));
    if (x) await tx.delete(tc).where(eq(tc.registrationId, id));
    return x;
  });
  if (!row) throw notFound('Регистрация');
  await audit(c, 'delete', 'olympiad_registration', id);
  return c.json({ ok: true });
});

/* ── сертификаты команд ───────────────────────────────────────────── */
r.patch('/team-certificates/:id', async c => {
  const id = idParam(c);
  const review = await body(c, teamCertificateReview);
  const admin = c.get('admin');
  const [cert] = await db().update(tc).set({
    status: review.status,
    rejectReason: review.status === 'rejected' ? (review.rejectReason ?? '') : '',
    reviewedBy: review.status === 'pending' ? null : admin.id,
    reviewedAt: review.status === 'pending' ? null : new Date(),
  }).where(and(eq(tc.id, id), isNotNull(tc.registrationId))).returning({ registrationId: tc.registrationId });
  if (!cert) throw notFound('Сертификат');
  await audit(c, `certificate_${review.status}`, 'team_certificate', id, { registrationId: cert.registrationId, ...review });
  // Отклонили последний принятый сертификат у уже подтверждённой анкеты — подтверждение остаётся, но менеджер видит это в карточке.
  await db().update(t).set({ updatedAt: new Date() }).where(eq(t.id, cert.registrationId!));
  const [row] = await db().select(cols).from(t).where(eq(t.id, cert.registrationId!)).limit(1);
  if (!row) throw notFound('Регистрация');
  const [dto] = await withReceipts([row]);
  return c.json(dto);
});

r.post('/team-certificates/:id/ocr', async c => {
  const id = idParam(c);
  const [cert] = await db().select({ registrationId: tc.registrationId }).from(tc).where(and(eq(tc.id, id), isNotNull(tc.registrationId))).limit(1);
  if (!cert) throw notFound('Сертификат');
  if (process.env.OCR_DISABLED === '1' || !(await checkOne(id))) {
    throw new ApiFail(503, 'ocr_unavailable', 'Автопроверка не установлена на сервере — см. docs/HOSTER-KZ.md, раздел «Автопроверка сертификатов»');
  }
  const [row] = await db().select(cols).from(t).where(eq(t.id, cert.registrationId!)).limit(1);
  if (!row) throw notFound('Регистрация');
  const [dto] = await withReceipts([row]);
  return c.json(dto);
});

r.get('/team-certificates/:id/file', async c => {
  const id = idParam(c);
  const [row] = await db().select().from(tc).where(and(eq(tc.id, id), isNotNull(tc.registrationId))).limit(1);
  if (!row || !(TEAM_CERT_MIMES as readonly string[]).includes(row.mime)) throw notFound('Сертификат');
  const disposition = c.req.query('download') ? 'attachment' : 'inline';
  const headers: Record<string, string> = {
    'Content-Type': row.mime,
    'Content-Length': String(row.data.length),
    'Content-Disposition': `${disposition}; filename="certificate-${row.id}.${row.fileName.split('.').pop()}"; filename*=UTF-8''${encodeURIComponent(row.fileName)}`,
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'private, no-store',
  };
  if (row.mime.startsWith('image/')) headers['Content-Security-Policy'] = "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox";
  return c.body(new Uint8Array(row.data), 200, headers);
});

export default r;
