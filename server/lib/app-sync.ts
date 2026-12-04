/**
 * Импорт заявок из приложения AZ Group (app.azgroup.kz, Django, отдельная база на том же сервере) в «Заявки» админки.
 *
 * Сайт только читает базу приложения (роль с правом SELECT, строка подключения — APP_DATABASE_URL в .env.production)
 * и ничего в ней не меняет. Раз в минуту берутся новые строки (id больше последнего импортированного):
 *  - core_application — заявки на участие в мероприятиях;
 *  - core_opportunityapplication — заявки на «возможности» (школы, организации).
 * Каждая становится заявкой сайта с source = 'app' и externalId «<вид>:<id>», повторно не импортируется.
 * Дата рождения и анкетные ответы не копируются: в админке нужны только контакты и суть заявки.
 */
import postgres from 'postgres';
import { eq, sql } from 'drizzle-orm';
import { db, schema } from '../db/client.js';
import { log } from './logger.js';

type AppSql = ReturnType<typeof postgres>;
const BATCH = 200;
const clip = (v: unknown, max: number) => (v == null ? '' : String(v).trim().slice(0, max));
const lines = (pairs: [string, unknown][]) => pairs.filter(([, v]) => clip(v, 1)).map(([k, v]) => `${k}: ${clip(v, 1000)}`).join('\n');

interface Kind {
  key: string;
  query: (s: AppSql, after: number) => Promise<Record<string, unknown>[]>;
  toLead: (r: Record<string, unknown>) => { name: string; phone: string; topic: string; message: string };
}

const KINDS: Kind[] = [
  {
    key: 'application',
    query: (s, after) => s`
      select a.id, a.full_name, a.phone, a.contact_email, a.comment, a.city, a.organization, a.status, a.created_at,
             e.title as event_title, p.name as project_name
      from core_application a
      left join core_event e on e.id = a.event_id
      left join core_project p on p.id = a.project_id
      where a.id > ${after} order by a.id limit ${BATCH}`,
    toLead: r => ({
      name: clip(r.full_name, 160) || clip(r.contact_email, 160) || 'Без имени',
      phone: clip(r.phone, 40),
      topic: clip(['Приложение', r.project_name, r.event_title].filter(Boolean).join(' · '), 300),
      message: lines([['E-mail', r.contact_email], ['Город', r.city], ['Организация', r.organization], ['Комментарий', r.comment], ['Статус в приложении', r.status]]),
    }),
  },
  {
    key: 'opportunity',
    query: (s, after) => s`
      select o.id, o.type, o.organization_name, o.contact_name, o.phone, o.email, o.comment, o.status, o.created_at,
             e.title as event_title
      from core_opportunityapplication o
      left join core_event e on e.id = o.event_id
      where o.id > ${after} order by o.id limit ${BATCH}`,
    toLead: r => ({
      name: clip(r.contact_name, 160) || clip(r.organization_name, 160) || clip(r.email, 160) || 'Без имени',
      phone: clip(r.phone, 40),
      topic: clip(['Приложение', 'возможность', r.type, r.event_title].filter(Boolean).join(' · '), 300),
      message: lines([['Организация', r.organization_name], ['E-mail', r.email], ['Комментарий', r.comment], ['Статус в приложении', r.status]]),
    }),
  },
];

/** Один проход импорта. Возвращает число новых заявок. */
export async function syncAppLeads(app: AppSql): Promise<number> {
  let added = 0;
  for (const kind of KINDS) {
    for (;;) {
      const [cur] = await db().select().from(schema.appSync).where(eq(schema.appSync.key, kind.key));
      const after = cur?.lastId ?? 0;
      const rows = await kind.query(app, after);
      if (!rows.length) break;
      const values = rows.map(r => {
        const createdAt = r.created_at instanceof Date ? r.created_at : new Date();
        return { ...kind.toLead(r), page: 'app.azgroup.kz', source: 'app', externalId: `${kind.key}:${r.id}`, createdAt, updatedAt: createdAt };
      });
      const lastId = Math.max(...rows.map(r => Number(r.id)));
      await db().transaction(async tx => {
        const ins = await tx.insert(schema.leads).values(values).onConflictDoNothing({ target: schema.leads.externalId }).returning({ id: schema.leads.id });
        added += ins.length;
        await tx.insert(schema.appSync).values({ key: kind.key, lastId })
          .onConflictDoUpdate({ target: schema.appSync.key, set: { lastId, updatedAt: sql`now()` } });
      });
      if (rows.length < BATCH) break;
    }
  }
  return added;
}

/** Запуск фоновой синхронизации (только если задан APP_DATABASE_URL). */
export function startAppSync(intervalMs = 60_000) {
  const url = process.env.APP_DATABASE_URL;
  if (!url) return;
  const app = postgres(url, { max: 1, prepare: false, idle_timeout: 30, onnotice: () => {} });
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const n = await syncAppLeads(app);
      if (n) log.info('app-sync: импортированы заявки из приложения', { count: n });
    } catch (e) {
      log.error('app-sync: ошибка импорта', e);
    } finally {
      running = false;
    }
  };
  void tick();
  setInterval(() => void tick(), intervalMs).unref();
}
