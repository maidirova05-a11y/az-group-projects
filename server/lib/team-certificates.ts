/**
 * Сертификаты команд по робототехнике: приём файла, черновики до отправки анкеты, привязка к анкете,
 * списки для куратора и админки. Файлы — bytea в самой базе (как чеки), отдаются только админке.
 *
 * Порядок: куратор выбирает файл → POST /api/olympiad/team-certificates (draft, file) → файл в черновике →
 * анкета приходит с draft и номерами сертификатов → attachCertificates() в той же транзакции, что и анкета.
 */
import { createHash } from 'node:crypto';
import type { Context } from 'hono';
import { and, asc, count, eq, gt, inArray, isNotNull, isNull, lt, or, sql } from 'drizzle-orm';
import { db, schema } from '../db/client.js';
import { enqueueOcr } from './cert-ocr.js';
import { ApiFail } from './http.js';
import { cleanFileName, hashToken, sniffReceipt } from './receipts.js';
import {
  TEAM_CERT_MAX, TEAM_CERT_MAX_BYTES, TEAM_CERT_MAX_STORED, TEAM_CERT_MIMES, TEAM_CERT_MIN,
  type CertOcrStatus, type TeamCertificateDTO, type TeamCertificatePublic, type TeamCertStatus,
} from '../../shared/schemas.js';

const { teamCertificates: tc } = schema;
type Tx = Parameters<Parameters<ReturnType<typeof db>['transaction']>[0]>[0];
type Mime = (typeof TEAM_CERT_MIMES)[number];

/** Загрузок сертификатов с одного IP за 10 минут (с запасом на замены: 5 команд по 5 файлов и ошибки). */
export const CERT_IP_LIMIT = 60;
/** Сколько живёт черновик, не привязанный к анкете. */
const DRAFT_TTL_HOURS = 24;

const BAD_FORMAT = 'Нужна фотография или скан сертификата: JPG, PNG или PDF';
const TOO_BIG = 'Файл больше 900 КБ — уменьшите фото или сохраните скан в PDF меньшего размера';

export interface UploadedCertificate { secret: string; fileName: string; mime: Mime; data: Buffer; sha256: string }

/** Разбирает multipart-запрос с полями file и секретом (draft или token — имя поля передаётся). */
export async function readCertificateUpload(c: Context, secretField: 'draft' | 'token'): Promise<UploadedCertificate> {
  const type = (c.req.header('content-type') ?? '').split(';')[0]!.trim().toLowerCase();
  if (type !== 'multipart/form-data') throw new ApiFail(415, 'unsupported_media_type', 'Ожидается multipart/form-data');
  let form: FormData;
  try { form = await c.req.formData(); } catch { throw new ApiFail(400, 'bad_form', 'Некорректная форма'); }
  const secret = form.get(secretField);
  const file = form.get('file');
  if (typeof secret !== 'string' || !/^[\w-]{16,100}$/.test(secret)) throw new ApiFail(403, 'bad_token', 'Ссылка недействительна — обновите страницу');
  if (!file || typeof file === 'string') throw new ApiFail(422, 'validation', 'Выберите файл сертификата', { file: 'Выберите файл сертификата' });
  if (file.size === 0) throw new ApiFail(422, 'validation', 'Файл пустой', { file: 'Файл пустой' });
  if (file.size > TEAM_CERT_MAX_BYTES) throw new ApiFail(413, 'file_too_large', TOO_BIG);
  const data = Buffer.from(await file.arrayBuffer());
  const mime = sniffReceipt(data);
  if (!mime || !(TEAM_CERT_MIMES as readonly string[]).includes(mime)) throw new ApiFail(422, 'bad_format', BAD_FORMAT, { file: BAD_FORMAT });
  return {
    secret, mime: mime as Mime, data,
    fileName: cleanFileName(file.name || '', mime).replace(/^чек\./, 'сертификат.'),
    sha256: createHash('sha256').update(data).digest('hex'),
  };
}

/**
 * Черновик: файл до отправки анкеты. Не больше TEAM_CERT_MAX в одном черновике, тот же файл дважды — 409,
 * лимит по IP. Заодно удаляет брошенные черновики старше суток.
 */
export async function storeDraftCertificate(file: UploadedCertificate, ipHash: string) {
  const draftHash = hashToken(file.secret);
  const row = await db().transaction(async tx => {
    await tx.execute(sql`select pg_advisory_xact_lock(6, hashtext(${draftHash}))`);
    const [{ n }] = await tx.select({ n: count() }).from(tc)
      .where(and(eq(tc.ipHash, ipHash), gt(tc.createdAt, sql`now() - interval '10 minutes'`)));
    if (n >= CERT_IP_LIMIT) throw new ApiFail(429, 'rate_limited', 'Слишком много файлов, попробуйте позже', undefined, 600);
    const same = await tx.select({ id: tc.id, sha256: tc.sha256 }).from(tc).where(and(eq(tc.draftHash, draftHash), isNull(tc.registrationId)));
    if (same.length >= TEAM_CERT_MAX) throw new ApiFail(409, 'too_many_files', `Можно загрузить не больше ${TEAM_CERT_MAX} сертификатов`);
    if (same.some(x => x.sha256 === file.sha256)) throw new ApiFail(409, 'duplicate', 'Этот файл уже загружен');
    const [x] = await tx.insert(tc).values({
      draftHash, fileName: file.fileName, mime: file.mime, size: file.data.length, sha256: file.sha256, data: file.data, ipHash,
    }).returning({ id: tc.id, fileName: tc.fileName, mime: tc.mime, size: tc.size });
    return x;
  });
  void db().delete(tc).where(and(isNull(tc.registrationId), lt(tc.createdAt, sql`now() - make_interval(hours => ${DRAFT_TTL_HOURS})`)))
    .catch(() => {});
  enqueueOcr(row.id);
  return { ...row, mime: row.mime as Mime };
}

/** Удаляет файл из черновика (до отправки анкеты). Чужой или уже отправленный — 404. */
export async function deleteDraftCertificate(id: number, secret: unknown): Promise<void> {
  if (typeof secret !== 'string' || !/^[\w-]{16,100}$/.test(secret)) throw new ApiFail(403, 'bad_token', 'Ссылка недействительна — обновите страницу');
  const gone = await db().delete(tc).where(and(eq(tc.id, id), eq(tc.draftHash, hashToken(secret)), isNull(tc.registrationId))).returning({ id: tc.id });
  if (!gone.length) throw new ApiFail(404, 'not_found', 'Файл не найден — обновите страницу');
}

/**
 * Привязывает сертификаты черновика к анкете (внутри транзакции сохранения анкеты).
 * Повторная отправка той же анкеты (дубль за 10 минут) с теми же номерами тоже проходит.
 */
export async function attachCertificates(tx: Tx, registrationId: number, secret: string | undefined, ids: number[] | undefined): Promise<void> {
  const unique = [...new Set(ids ?? [])];
  if (!secret || unique.length < TEAM_CERT_MIN) {
    throw new ApiFail(422, 'certificates_required', 'Загрузите хотя бы один сертификат об участии в соревнованиях', { certificates: 'Загрузите сертификат' });
  }
  if (unique.length > TEAM_CERT_MAX) throw new ApiFail(422, 'validation', `Не больше ${TEAM_CERT_MAX} сертификатов`, { certificates: 'Слишком много файлов' });
  const draftHash = hashToken(secret);
  const rows = await tx.update(tc).set({ registrationId })
    .where(and(inArray(tc.id, unique), eq(tc.draftHash, draftHash), or(isNull(tc.registrationId), eq(tc.registrationId, registrationId))))
    .returning({ id: tc.id });
  if (rows.length !== unique.length) {
    throw new ApiFail(422, 'certificates_missing', 'Часть сертификатов не найдена — загрузите их заново', { certificates: 'Загрузите сертификаты заново' });
  }
}

/** Новый файл к уже отправленной анкете (замена отклонённого сертификата). */
export async function storeRegistrationCertificate(registrationId: number, file: UploadedCertificate, ipHash: string): Promise<void> {
  const id = await db().transaction(async tx => {
    await tx.execute(sql`select pg_advisory_xact_lock(7, ${registrationId})`);
    const list = await tx.select({ sha256: tc.sha256, status: tc.status }).from(tc).where(eq(tc.registrationId, registrationId));
    const active = list.filter(x => x.status !== 'rejected');
    if (active.length >= TEAM_CERT_MAX) throw new ApiFail(409, 'too_many_files', `Уже загружено ${TEAM_CERT_MAX} сертификатов`);
    if (list.length >= TEAM_CERT_MAX_STORED) throw new ApiFail(429, 'too_many_files', 'Загружено слишком много файлов — напишите менеджеру в WhatsApp');
    if (list.some(x => x.sha256 === file.sha256)) throw new ApiFail(409, 'duplicate', 'Этот файл уже загружен');
    const [x] = await tx.insert(tc).values({
      registrationId, draftHash: hashToken(file.secret), fileName: file.fileName, mime: file.mime, size: file.data.length,
      sha256: file.sha256, data: file.data, ipHash,
    }).returning({ id: tc.id });
    return x!.id;
  });
  enqueueOcr(id);
}

const cols = {
  id: tc.id, registrationId: tc.registrationId, fileName: tc.fileName, mime: tc.mime, size: tc.size, status: tc.status,
  rejectReason: tc.rejectReason, reviewedAt: tc.reviewedAt, reviewerName: schema.admins.name, createdAt: tc.createdAt,
  sha256: tc.sha256, ocrStatus: tc.ocrStatus, ocrDate: tc.ocrDate, ocrDates: tc.ocrDates, ocrConfidence: tc.ocrConfidence,
  ocrText: tc.ocrText, ocrTextLayer: tc.ocrTextLayer, ocrCheckedAt: tc.ocrCheckedAt,
};

/** Сертификаты (без содержимого) для набора анкет: registrationId → список по порядку загрузки. */
export async function certificatesFor(ids: number[]): Promise<Map<number, TeamCertificateDTO[]>> {
  const out = new Map<number, TeamCertificateDTO[]>();
  if (!ids.length) return out;
  const rows = await db().select(cols).from(tc).leftJoin(schema.admins, eq(schema.admins.id, tc.reviewedBy))
    .where(inArray(tc.registrationId, ids)).orderBy(asc(tc.createdAt), asc(tc.id));
  // тот же файл в других анкетах (по sha256)
  const shas = [...new Set(rows.map(r => r.sha256))];
  const twins = new Map<string, Set<number>>();
  if (shas.length) {
    const same = await db().select({ sha256: tc.sha256, registrationId: tc.registrationId }).from(tc)
      .where(and(inArray(tc.sha256, shas), isNotNull(tc.registrationId)));
    for (const x of same) (twins.get(x.sha256) ?? twins.set(x.sha256, new Set()).get(x.sha256)!).add(x.registrationId!);
  }
  for (const r of rows) {
    const list = out.get(r.registrationId!) ?? [];
    list.push({
      id: r.id, fileName: r.fileName, mime: r.mime as Mime, size: r.size, status: r.status as TeamCertStatus, rejectReason: r.rejectReason,
      reviewedAt: r.reviewedAt?.toISOString() ?? null, reviewedBy: r.reviewerName ?? null, createdAt: r.createdAt.toISOString(),
      ocr: r.ocrStatus && r.ocrCheckedAt ? {
        status: r.ocrStatus as CertOcrStatus, date: r.ocrDate, dates: r.ocrDates, confidence: r.ocrConfidence,
        textLayer: r.ocrTextLayer, text: r.ocrText, checkedAt: r.ocrCheckedAt.toISOString(),
      } : null,
      duplicates: [...(twins.get(r.sha256) ?? [])].filter(x => x !== r.registrationId).sort((a, b) => a - b),
    });
    out.set(r.registrationId!, list);
  }
  return out;
}

export const toPublicCertificate = (x: TeamCertificateDTO): TeamCertificatePublic => ({
  id: x.id, fileName: x.fileName, status: x.status, rejectReason: x.status === 'rejected' ? x.rejectReason : '', createdAt: x.createdAt,
});
