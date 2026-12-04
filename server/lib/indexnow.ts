/**
 * IndexNow: после изменений в админке сообщаем Яндексу, Bing и другим поисковикам, какие страницы обновились
 * (протокол общий: один запрос на api.indexnow.org расходится по всем участникам). Страница попадает в поиск за часы.
 * Ключ не секретный: он же лежит в public/<ключ>.txt, по нему поисковик проверяет, что запрос от владельца сайта.
 * Изменения копятся минуту и уходят одним запросом. Только в production; ошибки не мешают работе админки.
 */
import { eq } from 'drizzle-orm';
import { LANGS } from '../../shared/i18n.js';
import { routePath } from '../../shared/routes.js';
import { db, schema } from '../db/client.js';
import { env } from '../env.js';
import { log } from './logger.js';

export const INDEXNOW_KEY = '309e29910fc9f0253395444831a75ead';
const SITE = (process.env.SITE_ORIGIN || 'https://www.azgroup.kz').replace(/\/+$/, '');
const ENDPOINT = 'https://api.indexnow.org/indexnow';
const DELAY_MS = 60_000;

const pending = new Set<string>();
let timer: NodeJS.Timeout | null = null;

/** Разделы сайта, которые меняются вместе с сущностью админки. */
const SECTIONS: Record<string, string[]> = {
  news: ['/news', '/'],
  project: ['/projects', '/'],
  program: ['/events', '/', '/register'],
  event: ['/events', '/', '/register'],
  faq: ['/faq'],
  partner: ['/partners'],
  setting: ['/', '/about', '/contacts'],
  setting_translations: ['/', '/about', '/contacts'],
};

const enabled = () => env.isProd && process.env.INDEXNOW !== '0';

/** Вызывается из audit(): что изменилось → какие адреса (на всех языках) отправить. */
export async function notifyIndexNow(entity: string, entityId?: string | number | null): Promise<void> {
  if (!enabled()) return;
  const paths = [...(SECTIONS[entity] ?? [])];
  if (!paths.length) return;
  try {
    const id = Number(entityId);
    if (entity === 'news' && Number.isInteger(id) && id > 0) paths.push(`/news?id=${id}`);
    if (entity === 'project' && Number.isInteger(id) && id > 0) {
      const [p] = await db().select({ slug: schema.projects.slug }).from(schema.projects).where(eq(schema.projects.id, id)).limit(1);
      if (p) paths.push(`/projects/${p.slug}`);
    }
  } catch (e) { log.warn('indexnow: не удалось уточнить адрес', { entity, error: String(e) }); }
  for (const p of paths) for (const l of LANGS) pending.add(`${SITE}${routePath(p, l)}`);
  timer ??= setTimeout(() => { timer = null; void flush(); }, DELAY_MS);
  timer.unref?.();
}

async function flush(): Promise<void> {
  const urlList = [...pending].slice(0, 10_000);
  pending.clear();
  if (!urlList.length) return;
  try {
    const res = await fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify({ host: new URL(SITE).host, key: INDEXNOW_KEY, keyLocation: `${SITE}/${INDEXNOW_KEY}.txt`, urlList }),
      signal: AbortSignal.timeout(15_000),
    });
    if (res.ok || res.status === 202) log.info('indexnow: отправлено', { count: urlList.length, status: res.status });
    else log.warn('indexnow: поисковик отклонил запрос', { status: res.status, count: urlList.length });
  } catch (e) {
    log.warn('indexnow: ошибка отправки', { error: String(e) });
  }
}
