import { describe, expect, it, vi } from 'vitest';
import { PD_CONSENT_VERSION } from '../shared/schemas';
import { eq, sql } from 'drizzle-orm';
import { asOwner, Client, db, expectJson, schema, uniq } from './helpers';

const valid = (name: string) => ({ name, phone: '+7 (701) 123-45-67', topic: 'Fibonacci', message: 'Хочу участвовать\nв олимпиаде', page: '/calendar', pdConsent: true });
const findByName = (name: string) => db().select().from(schema.leads).where(eq(schema.leads.name, name));

describe('POST /api/leads', () => {
  it('sends a copy to Bitrix24 once, into the pipeline of the site; CRM failure does not break the form', async () => {
    const calls: { url: string; fields: Record<string, unknown> }[] = [];
    vi.stubEnv('BITRIX_WEBHOOK_URL', 'https://crm.example/rest/1/code');
    vi.stubGlobal('fetch', async (url: string, init: { body: string }) => {
      calls.push({ url, fields: JSON.parse(init.body).fields });
      return new Response(JSON.stringify({ result: 7 }), { status: 200 });
    });
    try {
      const name = uniq('Crm');
      const headers = { origin: 'https://itecx.kz' };
      const client = new Client();
      expect((await client.post('/leads', valid(name), { csrf: false, headers })).status).toBe(201);
      await vi.waitFor(() => expect(calls).toHaveLength(2));
      expect(calls.map(c => c.url)).toEqual(['https://crm.example/rest/1/code/crm.contact.add.json', 'https://crm.example/rest/1/code/crm.deal.add.json']);
      expect(calls[1].fields).toMatchObject({ CATEGORY_ID: 17, CONTACT_ID: 7 });
      // повторная отправка той же заявки не создаёт вторую сделку
      expect((await client.post('/leads', valid(name), { csrf: false, headers })).status).toBe(201);
      expect(calls).toHaveLength(2);

      vi.stubGlobal('fetch', async () => { throw new Error('down'); });
      const other = uniq('Crm');
      expect((await new Client().post('/leads', valid(other), { csrf: false })).status).toBe(201);
      expect(await findByName(other)).toHaveLength(1);
    } finally {
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
    }
  });

  it('accepts a valid lead: 201 { ok: true } and stores it with status new and ipHash', async () => {
    const name = uniq('Lead');
    const res = await new Client().post('/leads', valid(name), { csrf: false });
    expect(await expectJson(res, 201)).toEqual({ ok: true });
    const rows = await findByName(name);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: 'new', topic: 'Fibonacci', page: '/calendar', message: 'Хочу участвовать\nв олимпиаде', consentVersion: PD_CONSENT_VERSION });
    expect(rows[0].ipHash).toBeTruthy();
  });

  it('reports missing required fields in Russian, not zod English', async () => {
    const res = await new Client().post('/leads', {}, { csrf: false });
    const data = await expectJson(res, 422);
    expect(data.error.fields).toEqual({
      name: 'Обязательное поле', phone: 'Обязательное поле', topic: 'Обязательное поле', pdConsent: 'Нужно согласие на обработку персональных данных',
    });
  });

  it('returns 422 with field errors for invalid input', async () => {
    const res = await new Client().post('/leads', { name: '', phone: '12', topic: '' }, { csrf: false });
    const data = await expectJson(res, 422);
    expect(data.error.code).toBe('validation');
    expect(Object.keys(data.error.fields)).toEqual(expect.arrayContaining(['name', 'phone', 'topic']));
  });

  it('returns 400 for malformed JSON', async () => {
    const res = await new Client().req('POST', '/leads', { raw: '{oops', csrf: false });
    expect(res.status).toBe(400);
  });

  it('honeypot: pretends success but does not store', async () => {
    const name = uniq('Bot');
    const res = await new Client().post('/leads', { ...valid(name), website: 'http://spam.example' }, { csrf: false });
    expect(res.status).toBe(201);
    expect(await findByName(name)).toHaveLength(0);
  });

  it('rate limit: 6th lead from one IP within 10 minutes is 429; another IP still OK', async () => {
    const c = new Client();
    for (let i = 0; i < 5; i++) expect((await c.post('/leads', valid(uniq('RL')), { csrf: false })).status).toBe(201);
    const blocked = await c.post('/leads', valid(uniq('RL')), { csrf: false });
    const data = await expectJson(blocked, 429);
    expect(blocked.headers.get('retry-after')).toBe('600');
    expect(data.error.code).toBeTruthy();
    expect((await new Client().post('/leads', valid(uniq('RL2')), { csrf: false })).status).toBe(201);
  });

  it('stores lang, cleaned referrer and utm; drops unknown lang, same-site and non-http referrers', async () => {
    const name = uniq('Src');
    const res = await new Client().post('/leads', {
      ...valid(name), lang: 'kk', referrer: 'https://www.google.com/search?q=олимпиада+фибоначчи',
      utm: { source: 'yandex', medium: 'cpc', campaign: 'spring-2026', term: ' олимпиада\nдля школьников ', content: '' },
    }, { csrf: false });
    expect(res.status).toBe(201);
    const [row] = await findByName(name);
    expect(row).toMatchObject({ lang: 'kk', referrer: 'google.com/search' });
    expect(row.utm).toEqual({ source: 'yandex', medium: 'cpc', campaign: 'spring-2026', term: 'олимпиада для школьников' });

    const name2 = uniq('Src');
    await new Client().post('/leads', { ...valid(name2), lang: 'de', referrer: 'javascript:alert(1)', utm: { source: '  ' } }, { csrf: false, headers: { host: 'www.azgroup.kz' } });
    const [row2] = await findByName(name2);
    expect(row2).toMatchObject({ lang: null, referrer: null, utm: null });

    const name3 = uniq('Src');
    await new Client().post('/leads', { ...valid(name3), referrer: 'https://www.azgroup.kz/events' }, { csrf: false, headers: { host: 'www.azgroup.kz' } });
    expect((await findByName(name3))[0].referrer).toBeNull();
  });

  it('dedupe: resending the same lead within 10 minutes answers 201 but stores it once', async () => {
    const name = uniq('Dup');
    const c = new Client();
    expect((await c.post('/leads', valid(name), { csrf: false })).status).toBe(201);
    expect((await c.post('/leads', valid(name), { csrf: false })).status).toBe(201);
    expect(await findByName(name)).toHaveLength(1);
    // Другое сообщение — уже новая заявка.
    expect((await c.post('/leads', { ...valid(name), message: 'Другой вопрос' }, { csrf: false })).status).toBe(201);
    expect(await findByName(name)).toHaveLength(2);
  });

  it('admin list and CSV expose lang/referrer/utm but never ipHash', async () => {
    const name = uniq('Adm');
    await new Client().post('/leads', { ...valid(name), lang: 'en', utm: { source: 'instagram', medium: 'social' } }, { csrf: false });
    const owner = await asOwner();
    const list = await expectJson(await owner.get(`/admin/leads?q=${name}`), 200);
    expect(list.items[0]).toMatchObject({ name, lang: 'en', referrer: null, utm: { source: 'instagram', medium: 'social' } });
    expect(JSON.stringify(list)).not.toContain('ipHash');
    const csv = await (await owner.get(`/admin/leads/export.csv?q=${name}`)).text();
    expect(csv.split('\r\n')[0]).toContain(';язык;источник;utm_term;');
    expect(csv).toContain(';en;instagram / social;;');
  });

  it('still stores the lead when migration 0004 is missing (no lang/referrer/utm columns)', async () => {
    const name = uniq('NoMig');
    await db().execute(sql`alter table leads rename column utm to utm_missing`);
    try {
      const res = await new Client().post('/leads', { ...valid(name), lang: 'en', utm: { source: 'x' } }, { csrf: false });
      expect(res.status).toBe(201);
    } finally {
      await db().execute(sql`alter table leads rename column utm_missing to utm`);
    }
    const [row] = await findByName(name);
    expect(row).toMatchObject({ name, lang: null, utm: null });
  });

  it('dedupe holds under concurrency from different IPs', async () => {
    const name = uniq('Race');
    const res = await Promise.all(Array.from({ length: 8 }, () => new Client().post('/leads', valid(name), { csrf: false })));
    expect(res.every(r => r.status === 201)).toBe(true);
    expect(await findByName(name)).toHaveLength(1);
  });
});

describe('POST /api/leads с сайтов проектов', () => {
  const send = (name: string, origin: string) => new Client().post('/leads', valid(name), { csrf: false, headers: { host: 'www.azgroup.kz', origin } });
  const sourceOf = async (name: string) => (await db().select().from(schema.leads).where(eq(schema.leads.name, name)))[0]?.source;

  it.each([
    ['atlantia', 'https://atlantia-olympiads.kz'],
    ['fibonacci', 'https://www.fibonacci-olympiads.kz'],
    ['itecx', 'https://itecx.kz'],
    ['ascora', 'https://www.ascora.education'],
  ])('%s: проект определяется по Origin и разрешён CORS', async (source, origin) => {
    const name = `Проект ${source} ${Date.now()}`;
    const res = await send(name, origin);
    expect(res.status).toBe(201);
    expect(res.headers.get('access-control-allow-origin')).toBe(origin);
    expect(await sourceOf(name)).toBe(source);
  });

  it('чужой домен не получает CORS и не может назваться проектом', async () => {
    const name = `Чужой ${Date.now()}`;
    const res = await send(name, 'https://ascora.education.evil.kz');
    expect(res.headers.get('access-control-allow-origin')).toBeNull();
    expect(await sourceOf(name)).toBe('site');
  });
});
