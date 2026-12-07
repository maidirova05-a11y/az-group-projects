/**
 * GET /api/admin/receipts/:id — файл чека для просмотра в админке (за requireAdmin).
 * Тип отдаётся тот, что определён по содержимому при загрузке (только картинки и PDF), браузеру запрещено угадывать
 * (nosniff); для картинок дополнительно CSP sandbox. ?download=1 — скачать вместо просмотра.
 */
import { Hono } from 'hono';
import { eq } from 'drizzle-orm';
import type { AppEnv } from '../../types.js';
import { db, schema } from '../../db/client.js';
import { idParam, notFound } from '../../lib/http.js';
import { RECEIPT_MIMES } from '../../../shared/schemas.js';

const r = new Hono<AppEnv>();

r.get('/:id', async c => {
  const id = idParam(c);
  const [row] = await db().select().from(schema.receipts).where(eq(schema.receipts.id, id)).limit(1);
  if (!row || !(RECEIPT_MIMES as readonly string[]).includes(row.mime)) throw notFound('Чек');
  const disposition = c.req.query('download') ? 'attachment' : 'inline';
  const headers: Record<string, string> = {
    'Content-Type': row.mime,
    'Content-Length': String(row.data.length),
    'Content-Disposition': `${disposition}; filename="receipt-${row.id}.${row.fileName.split('.').pop()}"; filename*=UTF-8''${encodeURIComponent(row.fileName)}`,
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'private, no-store',
  };
  if (row.mime.startsWith('image/')) headers['Content-Security-Policy'] = "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox";
  return c.body(new Uint8Array(row.data), 200, headers);
});

export default r;
