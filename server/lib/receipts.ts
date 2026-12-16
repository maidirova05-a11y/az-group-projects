/**
 * Чеки об оплате: секрет участника (токен), приём файла (multipart/form-data), проверка формата по содержимому,
 * сохранение в таблицу receipts. Используется регистрациями сайта (/api/registrations/:id/receipt)
 * и регистрациями на олимпиады (/api/olympiad/registrations/:id/receipt).
 *
 * Токен выдаётся браузеру один раз при регистрации; в базе хранится только его sha256.
 * Без токена загрузить чек к чужой регистрации нельзя — номера регистраций идут подряд.
 */
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { Context } from 'hono';
import { and, count, desc, eq, inArray, sql } from 'drizzle-orm';
import { db, schema } from '../db/client.js';
import { ApiFail } from './http.js';
import { RECEIPT_MAX_BYTES, RECEIPT_MAX_FILES, type ReceiptDTO } from '../../shared/schemas.js';

export type ReceiptOwner = 'olympiad' | 'registration';

export const newToken = () => randomBytes(24).toString('base64url');
export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

/** Совпадает ли присланный токен с сохранённым хэшем (сравнение за постоянное время). */
export function tokenMatches(stored: string | null | undefined, token: unknown): boolean {
  if (!stored || typeof token !== 'string' || token.length < 16 || token.length > 100) return false;
  const a = Buffer.from(hashToken(token), 'hex');
  const b = Buffer.from(stored, 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Тип файла по первым байтам. Имя и Content-Type от браузера не учитываются. */
export function sniffReceipt(buf: Buffer): ReceiptDTO['mime'] | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.length >= 12 && buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  if (buf.length >= 5 && buf.toString('latin1', 0, 5) === '%PDF-') return 'application/pdf';
  return null;
}

const EXT: Record<ReceiptDTO['mime'], string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf' };

/** Имя файла для админки: без путей и управляющих символов, с расширением по настоящему типу. */
export function cleanFileName(name: string, mime: ReceiptDTO['mime']): string {
  const base = (name.split(/[\\/]/).pop() ?? '')
    .replace(/[\u0000-\u001f\u007f"<>|:*?]/g, '')
    .replace(/\.[A-Za-z0-9]{1,5}$/, '')
    .trim()
    .slice(0, 80);
  return `${base || 'чек'}.${EXT[mime]}`;
}

export interface UploadedReceipt { token: string; fileName: string; mime: ReceiptDTO['mime']; data: Buffer }

/** Разбирает multipart-запрос: поля token и file. Ошибки — в формате API (415, 413, 422). */
export async function readReceiptUpload(c: Context): Promise<UploadedReceipt> {
  const type = (c.req.header('content-type') ?? '').split(';')[0]!.trim().toLowerCase();
  if (type !== 'multipart/form-data') throw new ApiFail(415, 'unsupported_media_type', 'Ожидается multipart/form-data');
  let form: FormData;
  try { form = await c.req.formData(); } catch { throw new ApiFail(400, 'bad_form', 'Некорректная форма'); }
  const token = form.get('token');
  const file = form.get('file');
  if (typeof token !== 'string' || !token) throw new ApiFail(403, 'bad_token', 'Ссылка для загрузки чека недействительна');
  if (!file || typeof file === 'string') throw new ApiFail(422, 'validation', 'Выберите файл чека', { file: 'Выберите файл чека' });
  if (file.size === 0) throw new ApiFail(422, 'validation', 'Файл пустой', { file: 'Файл пустой' });
  if (file.size > RECEIPT_MAX_BYTES) throw new ApiFail(413, 'file_too_large', 'Файл больше 900 КБ — сделайте снимок экрана чека или сохраните PDF');
  const data = Buffer.from(await file.arrayBuffer());
  const mime = sniffReceipt(data);
  if (!mime) throw new ApiFail(422, 'validation', 'Нужна фотография (JPG, PNG, WEBP) или PDF', { file: 'Нужна фотография (JPG, PNG, WEBP) или PDF' });
  return { token, fileName: cleanFileName(file.name || '', mime), mime, data };
}

/** Сохраняет файл, если у владельца ещё нет RECEIPT_MAX_FILES чеков. Возвращает число чеков после загрузки. */
export async function storeReceipt(owner: ReceiptOwner, ownerId: number, file: UploadedReceipt): Promise<number> {
  // Подсчёт и вставка — под замком на владельца: параллельные загрузки (двойная отправка формы) не обойдут лимит.
  return db().transaction(async tx => {
    await tx.execute(sql`select pg_advisory_xact_lock(8, hashtext(${`${owner}:${ownerId}`}))`);
    const [{ n }] = await tx.select({ n: count() }).from(schema.receipts)
      .where(and(eq(schema.receipts.ownerKind, owner), eq(schema.receipts.ownerId, ownerId)));
    if (n >= RECEIPT_MAX_FILES) throw new ApiFail(429, 'too_many_files', 'Загружено слишком много файлов — напишите менеджеру в WhatsApp', undefined, 3600);
    await tx.insert(schema.receipts).values({ ownerKind: owner, ownerId, fileName: file.fileName, mime: file.mime, size: file.data.length, data: file.data });
    return n + 1;
  });
}

const listCols = {
  id: schema.receipts.id, ownerId: schema.receipts.ownerId, fileName: schema.receipts.fileName,
  mime: schema.receipts.mime, size: schema.receipts.size, createdAt: schema.receipts.createdAt,
};

/** Чеки (без содержимого) для набора владельцев: ownerId → список, новые первыми. */
export async function receiptsFor(owner: ReceiptOwner, ids: number[]): Promise<Map<number, ReceiptDTO[]>> {
  const out = new Map<number, ReceiptDTO[]>();
  if (!ids.length) return out;
  const rows = await db().select(listCols).from(schema.receipts)
    .where(and(eq(schema.receipts.ownerKind, owner), inArray(schema.receipts.ownerId, ids)))
    .orderBy(desc(schema.receipts.createdAt), desc(schema.receipts.id));
  for (const r of rows) {
    const list = out.get(r.ownerId) ?? [];
    list.push({ id: r.id, fileName: r.fileName, mime: r.mime as ReceiptDTO['mime'], size: r.size, createdAt: r.createdAt.toISOString() });
    out.set(r.ownerId, list);
  }
  return out;
}
