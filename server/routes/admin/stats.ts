/**
 * Сводка для дашборда админки. Монтируется на /api/admin/stats.
 * Даты («сегодня», дни заявок) считаются по Asia/Almaty на стороне PostgreSQL.
 */
import { Hono } from 'hono';
import { count, desc, eq, sql } from 'drizzle-orm';
import type { AppEnv } from '../../types.js';
import { db, schema } from '../../db/client.js';

const { programs, events, projects, news, partners, faqs, leads, registrations, olympiadRegistrations, auditLog, admins } = schema;
const r = new Hono<AppEnv>();

const TZ = 'Asia/Almaty';
const todayAlmaty = sql`(now() at time zone ${sql.raw(`'${TZ}'`)})::date`;

r.get('/', async c => {
  const d = db();
  const n = (rows: { n: number }[]) => Number(rows[0]?.n ?? 0);
  const [p, e, up, pr, nw, pa, fq, ln, lt, rn, rt, orc, ont, byDay, bySource, byLang, recent] = await Promise.all([
    d.select({ n: count() }).from(programs),
    d.select({ n: count() }).from(events),
    d.select({ n: count() }).from(events).where(sql`coalesce(${events.endDate}, ${events.startDate}) >= ${todayAlmaty}`),
    d.select({ n: count() }).from(projects),
    d.select({ n: count() }).from(news),
    d.select({ n: count() }).from(partners),
    d.select({ n: count() }).from(faqs),
    d.select({ n: count() }).from(leads).where(eq(leads.status, 'new')),
    d.select({ n: count() }).from(leads),
    d.select({ n: count() }).from(registrations).where(eq(registrations.status, 'new')),
    d.select({ n: count() }).from(registrations),
    // Олимпиады: чеки, ждущие проверки, и новые анкеты без чека.
    d.select({ n: count() }).from(olympiadRegistrations).where(eq(olympiadRegistrations.status, 'receipt')),
    d.select({ n: count() }).from(olympiadRegistrations).where(eq(olympiadRegistrations.status, 'new')),
    d.execute<{ date: string; count: number }>(sql`
      select to_char(g.day, 'YYYY-MM-DD') as date, count(l.id)::int as count
      from generate_series(${todayAlmaty} - 29, ${todayAlmaty}, interval '1 day') as g(day)
      left join ${leads} l
        on l.created_at >= (g.day::timestamp at time zone ${sql.raw(`'${TZ}'`)})
       and l.created_at <  ((g.day + interval '1 day')::timestamp at time zone ${sql.raw(`'${TZ}'`)})
      group by g.day
      order by g.day`),
    // Откуда пришли заявки за 30 дней: utm_source, иначе хост перехода, иначе «direct» — видно, какие каналы и запросы работают.
    d.execute<{ source: string; count: number }>(sql`
      select coalesce(nullif(${leads.utm}->>'source', ''), split_part(${leads.referrer}, '/', 1), 'direct') as source, count(*)::int as count
      from ${leads}
      where ${leads.createdAt} >= (${todayAlmaty} - 29)::timestamp at time zone ${sql.raw(`'${TZ}'`)}
      group by 1
      order by count desc, source
      limit 10`),
    d.execute<{ lang: string; count: number }>(sql`
      select coalesce(${leads.lang}, 'ru') as lang, count(*)::int as count
      from ${leads}
      where ${leads.createdAt} >= (${todayAlmaty} - 29)::timestamp at time zone ${sql.raw(`'${TZ}'`)}
      group by 1
      order by count desc, lang`),
    d.select({
      id: auditLog.id, action: auditLog.action, entity: auditLog.entity, entityId: auditLog.entityId,
      adminName: admins.name, createdAt: auditLog.createdAt,
    }).from(auditLog).leftJoin(admins, eq(auditLog.adminId, admins.id)).orderBy(desc(auditLog.createdAt), desc(auditLog.id)).limit(20),
  ]);

  // Сводка по проектам: анкеты/регистрации и консультации, новые и всего.
  type ProjectRow = { key: string; fresh: number; total: number };
  const [leadsBy, olympiadBy, regsBy, itecx] = await Promise.all([
    d.execute<ProjectRow>(sql`
      select case when ${leads.source} = 'app' then 'site' else ${leads.source} end as key,
             count(*) filter (where ${leads.status} = 'new')::int as fresh, count(*)::int as total
      from ${leads} group by 1`),
    // Новые для олимпиад — анкеты без чека и чеки на проверке.
    d.execute<ProjectRow>(sql`
      select ${olympiadRegistrations.site} as key,
             count(*) filter (where ${olympiadRegistrations.status} in ('new', 'receipt'))::int as fresh, count(*)::int as total
      from ${olympiadRegistrations} group by 1`),
    d.execute<ProjectRow>(sql`
      select case when ${programs.slug} = 'itecx' then 'itecx' else 'site' end as key,
             count(*) filter (where ${registrations.status} = 'new')::int as fresh, count(*)::int as total
      from ${registrations} left join ${programs} on ${programs.id} = ${registrations.programId} group by 1`),
    d.select({ id: programs.id }).from(programs).where(eq(programs.slug, 'itecx')).limit(1),
  ]);
  const pick = (rows: Iterable<ProjectRow>, key: string) => {
    const row = [...rows].find(x => x.key === key);
    return { fresh: Number(row?.fresh ?? 0), total: Number(row?.total ?? 0) };
  };
  const byProject = (['site', 'atlantia', 'fibonacci', 'itecx', 'ascora'] as const).map(key => ({
    key,
    forms: pick(key === 'atlantia' || key === 'fibonacci' ? olympiadBy : key === 'ascora' ? [] : regsBy, key),
    leads: pick(leadsBy, key),
  }));

  return c.json({
    byProject,
    itecxProgramId: itecx[0]?.id ?? null,
    counts: {
      programs: n(p), events: n(e), upcomingEvents: n(up), projects: n(pr), news: n(nw),
      partners: n(pa), faqs: n(fq), leadsNew: n(ln), leadsTotal: n(lt), registrationsNew: n(rn), registrationsTotal: n(rt),
      olympiadReceipts: n(orc), olympiadNew: n(ont),
    },
    leadsByDay: [...byDay].map(x => ({ date: x.date, count: Number(x.count) })),
    leadsBySource: [...bySource].map(x => ({ source: x.source, count: Number(x.count) })),
    leadsByLang: [...byLang].map(x => ({ lang: x.lang, count: Number(x.count) })),
    recentAudit: recent.map(a => ({ ...a, createdAt: a.createdAt.toISOString() })),
  });
});

export default r;
