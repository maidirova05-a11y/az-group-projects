/**
 * Сертификаты и дипломы для проверки на сайте: список с поиском, массовая загрузка (повтор номера обновляет запись), удаление.
 * Монтируется на /api/admin/certificates (requireAdmin стоит в app.ts). Удаление — только владелец.
 */
import { Hono } from 'hono';
import { count, desc, eq, ilike, or, sql } from 'drizzle-orm';
import type { AppEnv } from '../../types.js';
import { db, schema } from '../../db/client.js';
import { body, idParam, notFound } from '../../lib/http.js';
import { audit } from '../../lib/audit.js';
import { requireOwner } from '../../auth/middleware.js';
import { normalizeCode } from '../../../shared/certificates.js';
import { certificateImport, type CertificateDTO } from '../../../shared/schemas.js';

const { certificates: t } = schema;
const r = new Hono<AppEnv>();

const toDTO = (x: typeof t.$inferSelect): CertificateDTO => ({
  id: x.id, code: x.code, holderName: x.holderName, program: x.program, result: x.result, issuedOn: x.issuedOn, createdAt: x.createdAt.toISOString(),
});
const posInt = (v: string | undefined, def: number, max = Number.MAX_SAFE_INTEGER) => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? Math.min(n, max) : def;
};

r.get('/', async c => {
  const term = c.req.query('q')?.trim();
  const p = term ? `%${term.replace(/[\\%_]/g, m => '\\' + m)}%` : null;
  const where = p ? or(ilike(t.code, `%${normalizeCode(term!).replace(/[\\%_]/g, m => '\\' + m)}%`), ilike(t.holderName, p), ilike(t.program, p)) : undefined;
  const page = posInt(c.req.query('page'), 1);
  const limit = posInt(c.req.query('limit'), 50, 200);
  const [items, [{ total }]] = await Promise.all([
    db().select().from(t).where(where).orderBy(desc(t.createdAt), desc(t.id)).limit(limit).offset((page - 1) * limit),
    db().select({ total: count() }).from(t).where(where),
  ]);
  return c.json({ items: items.map(toDTO), total });
});

r.post('/import', async c => {
  const { rows } = await body(c, certificateImport);
  // Повтор номера внутри загрузки: берём последнюю строку (иначе ON CONFLICT упадёт на дубле в одном INSERT).
  const unique = [...new Map(rows.map(x => [x.code, x])).values()];
  const done = await db().insert(t).values(unique)
    .onConflictDoUpdate({
      target: t.code,
      set: { holderName: sql`excluded.holder_name`, program: sql`excluded.program`, result: sql`excluded.result`, issuedOn: sql`excluded.issued_on`, updatedAt: new Date() },
    }).returning({ id: t.id });
  await audit(c, 'create', 'certificates', null, { count: done.length });
  return c.json({ ok: true, count: done.length });
});

r.delete('/:id', requireOwner, async c => {
  const id = idParam(c);
  const [row] = await db().delete(t).where(eq(t.id, id)).returning({ id: t.id });
  if (!row) throw notFound('Сертификат');
  await audit(c, 'delete', 'certificate', id);
  return c.json({ ok: true });
});

export default r;
