/**
 * GET /api/certificates/check?code=… — проверка подлинности сертификата или диплома (страница /verify).
 * Публично отдаём только сокращённое ФИО (фамилия и инициал), программу, результат и дату.
 * Защита от перебора номеров: не больше 30 проверок с одного IP за 10 минут (счётчик в памяти процесса).
 */
import { Hono } from 'hono';
import { eq } from 'drizzle-orm';
import type { AppEnv } from '../types.js';
import { db, schema } from '../db/client.js';
import { ApiFail } from '../lib/http.js';
import { clientIp } from '../lib/ratelimit.js';
import { CODE_RE, maskName, normalizeCode } from '../../shared/certificates.js';
import type { CertificateCheck } from '../../shared/schemas.js';

const LIMIT = 30;
const WINDOW_MS = 10 * 60_000;
const hits = new Map<string, number[]>();

function limited(ip: string): boolean {
  const now = Date.now();
  const list = (hits.get(ip) ?? []).filter(t => now - t < WINDOW_MS);
  list.push(now);
  hits.set(ip, list);
  if (hits.size > 5000) for (const [k, v] of hits) if (now - v[v.length - 1]! > WINDOW_MS) hits.delete(k);
  return list.length > LIMIT;
}

const r = new Hono<AppEnv>();

r.get('/check', async c => {
  c.header('Cache-Control', 'no-store');
  if (limited(clientIp(c))) throw new ApiFail(429, 'rate_limited', 'Слишком много проверок, попробуйте позже', undefined, WINDOW_MS / 1000);
  const code = normalizeCode(c.req.query('code') ?? '');
  if (!CODE_RE.test(code)) return c.json({ found: false } satisfies CertificateCheck);
  const [row] = await db().select().from(schema.certificates).where(eq(schema.certificates.code, code)).limit(1);
  if (!row) return c.json({ found: false } satisfies CertificateCheck);
  return c.json({ found: true, holder: maskName(row.holderName), program: row.program, result: row.result, issuedOn: row.issuedOn } satisfies CertificateCheck);
});

export default r;
