import { describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { bodyFrom, dayFrom, syncInstagramNews, titleFrom } from '../server/lib/instagram-sync';
import { db, schema, uniq } from './helpers';

const api = (items: object[]) => (async (url: string) => {
  if (String(url).includes('/refresh_access_token')) return new Response(JSON.stringify({ access_token: 'new-token' }), { status: 200 });
  return new Response(JSON.stringify({ data: items }), { status: 200 });
}) as unknown as typeof fetch;

describe('instagram news sync', () => {
  it('builds title, body and date from a caption', () => {
    expect(titleFrom('\nПервая строка\nвторая')).toBe('Первая строка');
    expect(titleFrom('a '.repeat(100)).endsWith('…')).toBe(true);
    expect(bodyFrom('Текст новости\n\n#azgroup #robotics')).toBe('Текст новости');
    expect(dayFrom('2026-12-14T20:30:00+0000')).toBe('2026-12-15'); // вечер по UTC — уже следующий день в Астане
  });

  it('does nothing without a token', async () => {
    vi.stubEnv('INSTAGRAM_ACCESS_TOKEN', '');
    expect(await syncInstagramNews(api([]))).toBeNull();
    vi.unstubAllEnvs();
  });

  it('creates a news item once, refreshes only the picture, keeps admin edits', async () => {
    vi.stubEnv('INSTAGRAM_ACCESS_TOKEN', uniq('tok'));
    try {
      const id = uniq('ig');
      const post = { id, caption: 'Мы провели тренинг\nПодробности в статье\n#azgroup', media_type: 'IMAGE', media_url: 'https://cdn.example/1.jpg', permalink: `https://www.instagram.com/p/${id}/`, timestamp: '2026-12-10T08:00:00+0000' };
      expect(await syncInstagramNews(api([post]))).toBe(1);
      const [row] = await db().select().from(schema.news).where(eq(schema.news.instagramId, id));
      expect(row).toMatchObject({ title: 'Мы провели тренинг', body: 'Мы провели тренинг\nПодробности в статье', image: 'https://cdn.example/1.jpg', published: true, externalUrl: post.permalink });
      await db().update(schema.news).set({ title: 'Правка', published: false }).where(eq(schema.news.id, row!.id));
      expect(await syncInstagramNews(api([{ ...post, media_url: 'https://cdn.example/2.jpg' }]))).toBe(0);
      const [after] = await db().select().from(schema.news).where(eq(schema.news.instagramId, id));
      expect(after).toMatchObject({ title: 'Правка', published: false, image: 'https://cdn.example/2.jpg' });
      await db().delete(schema.news).where(eq(schema.news.id, row!.id));
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
