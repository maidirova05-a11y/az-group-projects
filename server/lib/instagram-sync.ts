/**
 * Новости из Instagram @azgroup.kz: новые публикации аккаунта сами появляются в «Новостях» сайта.
 *
 * Работает через официальный Instagram API (Instagram Login, graph.instagram.com) и только если задан
 * INSTAGRAM_ACCESS_TOKEN — долгоживущий токен профессионального (бизнес/автор) аккаунта.
 * Раз в 15 минут:
 *  - берёт последние публикации (фото, карусели, видео — с обложкой; Reels тоже);
 *  - новой публикации (по её номеру в Instagram) создаёт новость: заголовок — первая строка подписи,
 *    текст — подпись без хвоста из хэштегов, картинка — фото, ссылка «Источник» — на публикацию;
 *  - у уже созданных обновляет только картинку (адреса картинок Instagram со временем устаревают).
 *    Заголовок, текст, переводы и «опубликовано» после создания правятся в админке и синхронизацией не затираются;
 *    удалённую в админке новость синхронизация заново не создаёт, пока публикация в числе последних, — поэтому
 *    ненужную новость лучше снять с публикации, а не удалять.
 *  - раз в неделю продлевает токен (он живёт 60 дней) и сохраняет новый в базе — вручную обновлять не нужно.
 * Ошибки только пишутся в журнал, сайт от них не страдает.
 */
import { eq, inArray } from 'drizzle-orm';
import { db, schema } from '../db/client.js';
import { log } from './logger.js';

const API = 'https://graph.instagram.com';
const LIMIT = 25;
const REFRESH_EVERY_MS = 7 * 24 * 3600 * 1000;
const TOKEN_KEY = 'access_token';

interface Media {
  id: string; caption?: string; media_type?: string; media_url?: string; thumbnail_url?: string; permalink?: string; timestamp?: string;
}

/** Первая осмысленная строка подписи → заголовок (до 120 знаков, по границе слова). */
export function titleFrom(caption: string): string {
  const first = caption.split('\n').map(l => l.trim()).find(l => l && !/^[#@]/.test(l)) ?? '';
  if (first.length <= 120) return first || 'Новость AZ Group';
  const cut = first.slice(0, 120);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), 60)).replace(/[\s,;:–—-]+$/, '')}…`;
}

/** Текст новости: подпись без завершающих строк из одних хэштегов. */
export function bodyFrom(caption: string): string {
  const lines = caption.replace(/\r\n?/g, '\n').trim().split('\n');
  while (lines.length && /^(\s*#[^\s#]+)*\s*$/.test(lines[lines.length - 1]!)) lines.pop();
  return lines.join('\n').trim().slice(0, 20000);
}

/** Дата по Астане (UTC+5), чтобы вечерняя публикация не уезжала на соседний день. */
export function dayFrom(ts?: string): string {
  const d = ts ? new Date(ts) : new Date();
  const t = Number.isNaN(d.getTime()) ? new Date() : d;
  return new Date(t.getTime() + 5 * 3600 * 1000).toISOString().slice(0, 10);
}

const imageOf = (m: Media): string | null => {
  const u = m.media_type === 'VIDEO' ? m.thumbnail_url : m.media_url;
  return u && /^https:\/\//.test(u) && u.length <= 2000 ? u : null;
};

async function getState(key: string) {
  const [r] = await db().select().from(schema.instagramState).where(eq(schema.instagramState.key, key));
  return r;
}
async function setState(key: string, value: string) {
  await db().insert(schema.instagramState).values({ key, value })
    .onConflictDoUpdate({ target: schema.instagramState.key, set: { value, updatedAt: new Date() } });
}

/** Текущий токен: сохранённый в базе (продлённый) либо стартовый из окружения; при необходимости продлевает. */
async function currentToken(fetchFn: typeof fetch): Promise<string | null> {
  const seed = process.env.INSTAGRAM_ACCESS_TOKEN?.trim();
  if (!seed) return null;
  const saved = await getState(TOKEN_KEY);
  // Если владелец выдал новый токен вместо старого — стартовый из окружения имеет приоритет, пока в базе лежит другой «посев».
  const seedMark = await getState('seed');
  if (!saved || seedMark?.value !== seed) {
    await setState(TOKEN_KEY, seed);
    await setState('seed', seed);
    return seed;
  }
  let token = saved.value;
  if (Date.now() - saved.updatedAt.getTime() > REFRESH_EVERY_MS) {
    try {
      const r = await fetchFn(`${API}/refresh_access_token?grant_type=ig_refresh_token&access_token=${encodeURIComponent(token)}`, { signal: AbortSignal.timeout(15_000) });
      const j = await r.json() as { access_token?: string };
      if (r.ok && j.access_token) {
        token = j.access_token;
        await setState(TOKEN_KEY, token);
        log.info('instagram-sync: токен продлён');
      } else {
        log.error('instagram-sync: не удалось продлить токен — выдайте новый и задайте INSTAGRAM_ACCESS_TOKEN', { status: r.status });
      }
    } catch (e) {
      log.error('instagram-sync: ошибка продления токена', e);
    }
  }
  return token;
}

/** Один проход. Возвращает число созданных новостей (null — синхронизация не настроена). */
export async function syncInstagramNews(fetchFn: typeof fetch = fetch): Promise<number | null> {
  const token = await currentToken(fetchFn);
  if (!token) return null;
  const fields = 'id,caption,media_type,media_url,thumbnail_url,permalink,timestamp';
  const r = await fetchFn(`${API}/me/media?fields=${fields}&limit=${LIMIT}&access_token=${encodeURIComponent(token)}`, { signal: AbortSignal.timeout(20_000) });
  if (!r.ok) throw new Error(`Instagram API: HTTP ${r.status}`);
  const items = ((await r.json()) as { data?: Media[] }).data ?? [];
  if (!items.length) return 0;

  const known = await db().select({ id: schema.news.id, instagramId: schema.news.instagramId }).from(schema.news)
    .where(inArray(schema.news.instagramId, items.map(m => m.id)));
  const byIg = new Map(known.map(k => [k.instagramId, k.id]));
  let added = 0;
  // От старых к новым: порядок id совпадает с порядком публикации.
  for (const m of [...items].reverse()) {
    const image = imageOf(m);
    const existing = byIg.get(m.id);
    if (existing) {
      if (image) await db().update(schema.news).set({ image }).where(eq(schema.news.id, existing));
      continue;
    }
    const caption = (m.caption ?? '').trim();
    const body = bodyFrom(caption);
    if (!body && !image) continue; // пустая публикация — показывать нечего
    const ins = await db().insert(schema.news).values({
      title: titleFrom(caption), date: dayFrom(m.timestamp), image, body,
      externalUrl: m.permalink && /^https:\/\//.test(m.permalink) ? m.permalink : null,
      instagramId: m.id, published: true,
    }).onConflictDoNothing({ target: schema.news.instagramId }).returning({ id: schema.news.id });
    added += ins.length;
  }
  return added;
}

/** Запуск фоновой синхронизации (только если задан INSTAGRAM_ACCESS_TOKEN). */
export function startInstagramSync(intervalMs = 15 * 60_000) {
  if (!process.env.INSTAGRAM_ACCESS_TOKEN) return;
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const n = await syncInstagramNews();
      if (n) log.info('instagram-sync: добавлены новости из Instagram', { count: n });
    } catch (e) {
      log.error('instagram-sync: ошибка синхронизации', e);
    } finally {
      running = false;
    }
  };
  void tick();
  setInterval(() => void tick(), intervalMs).unref();
}
