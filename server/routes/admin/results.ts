/**
 * Раздел «Результаты олимпиад» (за requireAdmin, монтируется на /api/admin/results). Только чтение.
 *
 *  GET /                       → { sites: ResultsSiteInfo[] } — проекты, доступные этому админу
 *  GET /:site/olympiads        → { olympiads: ResultOlympiadDTO[], overall, fetchedAt, stale }
 *  GET /:site?olympiad=&q=&year=&month=&date=&from=&to=&city=&school=&grade=&subject=&lang=&final=&scoreMin=&scoreMax=
 *             &sort=name|date|score|published|code|grade|city&dir=asc|desc&page=&limit=25|50|100|200 → ResultsPage
 *
 * Доступ по проектам: владелец видит всё, редактор — проекты из admins.results_sites (галочки в «Администраторах»).
 * Чужой проект — 403 при любом адресе запроса; данные двух проектов в одном ответе не встречаются.
 */
import { Hono } from 'hono';
import type { AppEnv } from '../../types.js';
import { ApiFail } from '../../lib/http.js';
import { isResultsSite, olympiads, queryResults, resultsConfigured, siteResults, type ResultsQuery } from '../../lib/olympiad-results.js';
import { OLYMPIAD_SITE_LABELS, type OlympiadSite } from '../../../shared/schemas.js';
import type { ResultsSiteInfo } from '../../../shared/results.js';

const r = new Hono<AppEnv>();

function allowedSite(c: { get: (k: 'admin') => { resultsSites: OlympiadSite[] } }, raw: string): OlympiadSite {
  if (!isResultsSite(raw)) throw new ApiFail(404, 'not_found', 'Нет такой олимпиады');
  if (!c.get('admin').resultsSites.includes(raw)) throw new ApiFail(403, 'forbidden', 'Нет доступа к результатам этой олимпиады');
  return raw;
}

r.get('/', c => {
  const sites: ResultsSiteInfo[] = c.get('admin').resultsSites.map(site => ({ site, label: OLYMPIAD_SITE_LABELS[site], configured: resultsConfigured(site) }));
  return c.json({ sites });
});

r.get('/:site/olympiads', async c => {
  const site = allowedSite(c, c.req.param('site'));
  const data = await siteResults(site);
  return c.json({ olympiads: olympiads(data.rows), overall: data.rows.length, fetchedAt: new Date(data.fetchedAt).toISOString(), stale: data.stale });
});

r.get('/:site', async c => {
  const site = allowedSite(c, c.req.param('site'));
  const data = await siteResults(site);
  return c.json(queryResults(data.rows, c.req.query() as ResultsQuery, data));
});

export default r;
