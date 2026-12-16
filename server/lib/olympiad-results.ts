/**
 * «Результаты олимпиад»: чтение результатов с сайтов Atlantia и Fibonacci и поиск/фильтры/сортировка/страницы.
 *
 * Источник — служебный адрес сайта олимпиады GET <base>/api/results/export (Authorization: Bearer RESULTS_EXPORT_TOKEN),
 * данные не копируются в базу AZ Group: держим в памяти процесса не дольше CACHE_MS, новые результаты появляются сами
 * после импорта на сайте олимпиады. Если сайт не ответил — показываем последние полученные (stale: true).
 *
 * Переменные окружения (на сервере, в .env.production):
 *   RESULTS_SOURCES       atlantia=http://127.0.0.1:3106,fibonacci=http://127.0.0.1:3107   (адрес каждого сайта для сервера)
 *   RESULTS_EXPORT_TOKEN  тот же ключ (≥ 32 символов), что RESULTS_EXPORT_TOKEN в docker.env сайтов олимпиад
 * Данные разных проектов не смешиваются: кэш, запросы и ответы — по одному сайту.
 */
import { createHash } from 'node:crypto';
import { ApiFail } from './http.js';
import { log } from './logger.js';
import { RESULTS_SITES, type OlympiadSite } from '../../shared/schemas.js';
import { RESULT_SORTS, type ResultDTO, type ResultOlympiadDTO, type ResultsFacets, type ResultsPage, type ResultSort } from '../../shared/results.js';

const CACHE_MS = 60_000;
const TIMEOUT_MS = 10_000;

interface ExportRow { email?: string; code?: string; name?: string; score?: number; grade?: string; school?: string; city?: string; stage?: string; lang?: string; subject?: string; final?: boolean }
interface SiteData { rows: ResultDTO[]; fetchedAt: number; stale: boolean }

export function resultsSources(env = process.env): Partial<Record<OlympiadSite, string>> {
  const out: Partial<Record<OlympiadSite, string>> = {};
  for (const part of String(env.RESULTS_SOURCES ?? '').split(/[,;\s]+/)) {
    const m = /^(atlantia|fibonacci)=(https?:\/\/[^\s]+?)\/?$/.exec(part.trim());
    if (m) out[m[1] as OlympiadSite] = m[2];
  }
  return out;
}
const token = () => String(process.env.RESULTS_EXPORT_TOKEN ?? '').trim();
export const resultsConfigured = (site: OlympiadSite) => Boolean(resultsSources()[site]) && token().length >= 32;

/** «17.10.2026, Астана» → { date: '2026-10-17', venue: 'Астана' }. */
export function parseStage(stage: string): { date: string | null; venue: string } {
  const m = /^(\d{2})\.(\d{2})\.(\d{4})(?:,\s*(.+))?$/.exec(stage.trim());
  if (!m) return { date: null, venue: stage.trim() };
  return { date: `${m[3]}-${m[2]}-${m[1]}`, venue: (m[4] ?? '').trim() };
}

/** Строки выгрузки → записи админки. Одна и та же строка у двух адресов почты (--also) склеивается в одну. */
export function normalize(site: OlympiadSite, rows: ExportRow[], stages: Record<string, { importedAt?: string }>): ResultDTO[] {
  const byKey = new Map<string, ResultDTO>();
  for (const r of rows) {
    const olympiad = String(r.stage ?? '').trim();
    const name = String(r.name ?? '').trim();
    if (!name) continue;
    const score = typeof r.score === 'number' && Number.isFinite(r.score) ? r.score : Number(r.score) || 0;
    const base = {
      code: String(r.code ?? '').trim(), grade: String(r.grade ?? '').trim(), school: String(r.school ?? '').trim(),
      city: String(r.city ?? '').trim(), lang: String(r.lang ?? '').trim(), subject: r.subject === undefined ? undefined : String(r.subject),
    };
    const key = [site, olympiad, base.subject ?? '', base.code, name.toLowerCase(), score, base.grade, base.school].join('\u0001');
    const email = String(r.email ?? '').trim();
    const have = byKey.get(key);
    if (have) { if (email && !have.emails.includes(email)) have.emails.push(email); continue; }
    const { date, venue } = parseStage(olympiad);
    const item: ResultDTO = {
      id: createHash('sha1').update(key).digest('hex').slice(0, 16), site, olympiad, date, venue, name, score,
      ...base, emails: email ? [email] : [], publishedAt: stages[olympiad]?.importedAt ?? null,
    };
    if (base.subject === undefined) delete item.subject;
    if (typeof r.final === 'boolean') item.final = r.final;
    byKey.set(key, item);
  }
  return [...byKey.values()];
}

const cache = new Map<OlympiadSite, SiteData>();
const inflight = new Map<OlympiadSite, Promise<SiteData>>();
let fetcher: typeof fetch = (...a) => fetch(...a);
/** Для тестов: подменить fetch и сбросить кэш. */
export const _testing = { setFetch: (f: typeof fetch) => { fetcher = f; }, reset: () => { cache.clear(); inflight.clear(); } };

async function load(site: OlympiadSite): Promise<SiteData> {
  const base = resultsSources()[site];
  if (!base || token().length < 32) throw new ApiFail(503, 'results_not_configured', 'Подключение к результатам этой олимпиады не настроено (RESULTS_SOURCES, RESULTS_EXPORT_TOKEN)');
  const res = await fetcher(`${base}/api/results/export`, {
    headers: { Authorization: `Bearer ${token()}`, Accept: 'application/json' }, signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const data = (await res.json().catch(() => null)) as { ok?: boolean; site?: string; rows?: ExportRow[]; stages?: Record<string, { importedAt?: string }> } | null;
  if (!res.ok || !data?.ok || !Array.isArray(data.rows)) throw new Error(`export ${site}: HTTP ${res.status}`);
  // Защита от перепутанных адресов: сайт обязан назвать себя тем же проектом.
  if (data.site && data.site !== site) throw new Error(`export ${site}: сайт назвал себя ${data.site}`);
  return { rows: normalize(site, data.rows, data.stages ?? {}), fetchedAt: Date.now(), stale: false };
}

export async function siteResults(site: OlympiadSite): Promise<SiteData> {
  const hit = cache.get(site);
  if (hit && !hit.stale && Date.now() - hit.fetchedAt < CACHE_MS) return hit;
  let p = inflight.get(site);
  if (!p) {
    p = load(site).then(d => { cache.set(site, d); return d; }).finally(() => inflight.delete(site));
    inflight.set(site, p);
  }
  try {
    return await p;
  } catch (e) {
    if (e instanceof ApiFail) throw e;
    log.error('results: source failed', e, { site });
    if (hit) return { ...hit, stale: true };
    throw new ApiFail(502, 'results_unavailable', 'Сайт олимпиады сейчас не отвечает — попробуйте обновить через минуту');
  }
}

/* ── олимпиады (этапы) проекта ─────────────────────────────────────── */
export function olympiads(rows: ResultDTO[]): ResultOlympiadDTO[] {
  const m = new Map<string, ResultOlympiadDTO>();
  for (const r of rows) {
    const o = m.get(r.olympiad) ?? { key: r.olympiad, date: r.date, venue: r.venue, count: 0, publishedAt: r.publishedAt, subjects: [] };
    o.count++;
    if (r.subject && !o.subjects.includes(r.subject)) o.subjects.push(r.subject);
    m.set(r.olympiad, o);
  }
  return [...m.values()].sort((a, b) => (b.date ?? '').localeCompare(a.date ?? '') || a.venue.localeCompare(b.venue, 'ru'));
}

/* ── поиск, фильтры, сортировка ───────────────────────────────────── */
export interface ResultsQuery {
  olympiad?: string; q?: string; year?: string; month?: string; date?: string; from?: string; to?: string;
  city?: string; school?: string; grade?: string; subject?: string; lang?: string; final?: string;
  scoreMin?: string; scoreMax?: string; sort?: string; dir?: string; page?: string; limit?: string;
}

const norm = (s: string) => s.toLocaleLowerCase('ru').replace(/ё/g, 'е').replace(/\s+/g, ' ').trim();
const num = (v: string | undefined) => (v != null && v.trim() !== '' && Number.isFinite(Number(v.replace(',', '.'))) ? Number(v.replace(',', '.')) : null);
const isoDate = (v: string | undefined, code: string) => {
  if (!v) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new ApiFail(400, code, 'Некорректная дата');
  return v;
};

export function facetsOf(rows: ResultDTO[]): ResultsFacets {
  const uniq = (f: (r: ResultDTO) => string | undefined) => [...new Set(rows.map(f).filter((x): x is string => !!x))];
  // Без Math.min(...scores): на ~120 000+ строк разворот массива в аргументы падает с RangeError (переполнение стека).
  let scoreMin: number | null = null;
  let scoreMax: number | null = null;
  for (const r of rows) {
    if (scoreMin === null || r.score < scoreMin) scoreMin = r.score;
    if (scoreMax === null || r.score > scoreMax) scoreMax = r.score;
  }
  const byGrade = (a: string, b: string) => (parseInt(a, 10) || 0) - (parseInt(b, 10) || 0) || a.localeCompare(b, 'ru');
  return {
    years: uniq(r => r.date?.slice(0, 4)).sort().reverse(),
    months: uniq(r => r.date?.slice(0, 7)).sort().reverse(),
    dates: uniq(r => r.date ?? undefined).sort().reverse(),
    cities: uniq(r => r.city).sort((a, b) => a.localeCompare(b, 'ru')),
    schools: uniq(r => r.school).sort((a, b) => a.localeCompare(b, 'ru')),
    grades: uniq(r => r.grade).sort(byGrade),
    subjects: uniq(r => r.subject).sort(),
    langs: uniq(r => r.lang).sort(),
    scoreMin,
    scoreMax,
  };
}

export function queryResults(all: ResultDTO[], q: ResultsQuery, meta: { fetchedAt: number; stale: boolean }): ResultsPage {
  const scope = q.olympiad ? all.filter(r => r.olympiad === q.olympiad) : all;
  const date = isoDate(q.date, 'bad_date');
  const from = isoDate(q.from, 'bad_from');
  const to = isoDate(q.to, 'bad_to');
  if (q.year && !/^\d{4}$/.test(q.year)) throw new ApiFail(400, 'bad_year', 'Некорректный год');
  if (q.month && !/^\d{4}-\d{2}$/.test(q.month)) throw new ApiFail(400, 'bad_month', 'Некорректный месяц');
  const min = num(q.scoreMin);
  const max = num(q.scoreMax);
  const term = norm(q.q ?? '');
  const eqi = (a: string, b?: string) => !b || norm(a) === norm(b);

  const rows = scope.filter(r => {
    if (q.year && !r.date?.startsWith(q.year)) return false;
    if (q.month && !r.date?.startsWith(q.month)) return false;
    if (date && r.date !== date) return false;
    if (from && (!r.date || r.date < from)) return false;
    if (to && (!r.date || r.date > to)) return false;
    if (!eqi(r.city, q.city) || !eqi(r.school, q.school) || !eqi(r.grade, q.grade) || !eqi(r.lang, q.lang)) return false;
    if (q.subject && r.subject !== q.subject) return false;
    if (q.final === 'yes' && r.final !== true) return false;
    if (q.final === 'no' && r.final !== false) return false;
    if (min != null && r.score < min) return false;
    if (max != null && r.score > max) return false;
    if (term) {
      const hay = norm([r.name, r.code, r.school, r.city, r.venue, ...r.emails].join(' \u0001 '));
      if (!term.split(' ').every(w => hay.includes(w))) return false;
    }
    return true;
  });

  const sort: ResultSort = (RESULT_SORTS as readonly string[]).includes(q.sort ?? '') ? (q.sort as ResultSort) : q.olympiad ? 'score' : 'date';
  const dir = q.dir === 'asc' ? 1 : q.dir === 'desc' ? -1 : sort === 'name' || sort === 'code' || sort === 'city' || sort === 'grade' ? 1 : -1;
  const coll = new Intl.Collator('ru', { numeric: true, sensitivity: 'base' });
  const key: Record<ResultSort, (a: ResultDTO, b: ResultDTO) => number> = {
    name: (a, b) => coll.compare(a.name, b.name),
    code: (a, b) => coll.compare(a.code, b.code),
    city: (a, b) => coll.compare(a.city, b.city),
    grade: (a, b) => coll.compare(a.grade, b.grade),
    score: (a, b) => a.score - b.score,
    date: (a, b) => (a.date ?? '').localeCompare(b.date ?? ''),
    published: (a, b) => (a.publishedAt ?? '').localeCompare(b.publishedAt ?? ''),
  };
  // Вторичный порядок — стабильный: дата ↓, балл ↓, ФИО.
  rows.sort((a, b) => dir * key[sort](a, b) || (b.date ?? '').localeCompare(a.date ?? '') || b.score - a.score || coll.compare(a.name, b.name));

  const limit = [25, 50, 100, 200].includes(Number(q.limit)) ? Number(q.limit) : 50;
  const page = Math.max(1, Math.floor(Number(q.page)) || 1);
  return {
    items: rows.slice((page - 1) * limit, page * limit),
    total: rows.length,
    overall: scope.length,
    facets: facetsOf(scope),
    fetchedAt: new Date(meta.fetchedAt).toISOString(),
    stale: meta.stale,
  };
}

export const isResultsSite = (v: string): v is OlympiadSite => (RESULTS_SITES as readonly string[]).includes(v);
