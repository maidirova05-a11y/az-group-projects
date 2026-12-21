import { describe, expect, it } from 'vitest';
import { and, eq, gt, isNotNull, sql } from 'drizzle-orm';
import { app } from '../server/app';
import { asEditor, asOwner, Client, db, expectJson, freshIp, schema, uniq } from './helpers';
import { invalidatePublicCache } from '../server/lib/cache';
import { stageForPlace } from '../server/routes/registrations';

const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Almaty', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

const inYear = () => `${Number(today().slice(0, 4)) + 1}${today().slice(4)}`;

/** Платная программа, не являющаяся олимпиадой (создаётся тестом): регистрации остаются в разделе «Регистрации». */
async function paidEvent() {
  await db().insert(schema.programs).values({
    slug: 'test-paid-camp', name: 'Тестовый лагерь', category: 'science', paymentUrl: 'https://kaspi.kz/pay/TestCamp',
  }).onConflictDoNothing();
  const [program] = await db().select().from(schema.programs).where(eq(schema.programs.slug, 'test-paid-camp'));
  let [event] = await db().select().from(schema.events).where(eq(schema.events.programId, program.id)).limit(1);
  event ??= (await db().insert(schema.events).values({ programId: program.id, label: 'Через год', place: 'Астана', startDate: inYear(), price: 25000 }).returning())[0];
  return { program, event };
}

/** Олимпиада Fibonacci из сида: ближайшая будущая дата с ценой (республиканский этап, Kaspi). */
async function fibonacciEvent() {
  const [program] = await db().select().from(schema.programs).where(eq(schema.programs.slug, 'fibonacci-math'));
  const [event] = await db().select().from(schema.events)
    .where(and(eq(schema.events.programId, program.id), gt(schema.events.startDate, today()), isNotNull(schema.events.price)))
    .orderBy(schema.events.startDate).limit(1);
  return { program, event };
}

const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082', 'hex');
async function upload(path: string, token: string) {
  const form = new FormData();
  form.set('token', token);
  form.set('file', new Blob([new Uint8Array(PNG)]), 'чек.png');
  return app.request(path, { method: 'POST', body: form, headers: { 'X-Forwarded-For': freshIp() } });
}

const valid = (programId: number, eventId: number | null, name = uniq('Участник')) => ({
  programId, eventId, participantName: name, grade: '7', school: 'Школа №1', city: 'Астана', subjects: 'математика',
  contactName: 'Родитель', phone: '+7 701 555 44 33', email: 'parent@example.com', comment: 'Тест', consent: true, pdConsent: true, lang: 'kk',
});
const byName = (name: string) => db().select().from(schema.registrations).where(eq(schema.registrations.participantName, name));

describe('POST /api/registrations', () => {
  it('registers for a paid date: 201 with number, price and Kaspi payment link; snapshot stored', async () => {
    const { program, event } = await paidEvent();
    expect(program.paymentUrl).toMatch(/^https:\/\/kaspi\.kz\/pay\//);
    const body = valid(program.id, event.id);
    const res = await expectJson(await new Client().post('/registrations', body, { csrf: false }), 201);
    expect(res).toMatchObject({ ok: true, amount: 25000, paymentUrl: program.paymentUrl, receiptUrl: `/api/registrations/${res.id}/receipt` });
    expect(res.id).toBeGreaterThan(0);
    const [row] = await byName(body.participantName);
    expect(row).toMatchObject({
      id: res.id, programId: program.id, eventId: event.id, eventLabel: event.label, place: event.place, eventDate: event.startDate,
      grade: '7', city: 'Астана', phone: '+7 701 555 44 33', email: 'parent@example.com', amount: 25000, lang: 'kk', status: 'new',
    });
    expect(row.programName).toContain(program.name);
    expect(row.ipHash).toBeTruthy();
  });

  it('free programme without payment link: paymentUrl null; date may be left for the manager', async () => {
    const [program] = await db().select().from(schema.programs).where(eq(schema.programs.slug, 'itecx'));
    const res = await expectJson(await new Client().post('/registrations', valid(program.id, null), { csrf: false }), 201);
    expect(res).toMatchObject({ ok: true, amount: null, paymentUrl: null });
  });

  it('validates: consent, grade, phone, unknown programme, event of another programme, past date', async () => {
    const { program, event } = await paidEvent();
    const c = new Client();
    const bad = await expectJson(await c.post('/registrations', { ...valid(program.id, event.id), consent: false, pdConsent: false, grade: '13', phone: '12' }, { csrf: false }), 422);
    expect(Object.keys(bad.error.fields)).toEqual(expect.arrayContaining(['consent', 'pdConsent', 'grade', 'phone']));
    const { pdConsent: _, ...noPd } = valid(program.id, event.id);
    expect(Object.keys((await expectJson(await c.post('/registrations', noPd, { csrf: false }), 422)).error.fields)).toEqual(['pdConsent']);

    const unknown = await expectJson(await c.post('/registrations', valid(999999, null), { csrf: false }), 422);
    expect(unknown.error.fields.programId).toBeTruthy();

    const [other] = await db().select().from(schema.programs).where(eq(schema.programs.slug, 'itecx'));
    const foreign = await expectJson(await c.post('/registrations', valid(other.id, event.id), { csrf: false }), 422);
    expect(foreign.error.fields.eventId).toBeTruthy();

    const [past] = await db().insert(schema.events).values({ programId: program.id, label: 'Прошедший тур', place: 'Астана', startDate: '2020-01-01' }).returning();
    try {
      const closed = await expectJson(await c.post('/registrations', valid(program.id, past.id), { csrf: false }), 422);
      expect(closed.error.fields.eventId).toBeTruthy();
    } finally {
      await db().delete(schema.events).where(eq(schema.events.id, past.id));
    }
  });

  it('dedupe: the same registration within 10 minutes returns the same number and is stored once', async () => {
    const { program, event } = await paidEvent();
    const body = valid(program.id, event.id);
    const res = await Promise.all(Array.from({ length: 5 }, () => new Client().post('/registrations', body, { csrf: false })));
    const ids = await Promise.all(res.map(r => expectJson(r, 201).then(x => x.id)));
    expect(new Set(ids).size).toBe(1);
    expect(await byName(body.participantName)).toHaveLength(1);
  });

  it('honeypot: answers 201 but stores nothing', async () => {
    const { program, event } = await paidEvent();
    const body = { ...valid(program.id, event.id), website: 'http://spam.example' };
    expect((await new Client().post('/registrations', body, { csrf: false })).status).toBe(201);
    expect(await byName(body.participantName)).toHaveLength(0);
  });

  it('rate limit: 21st registration from one IP within 10 minutes is 429', async () => {
    const { program, event } = await paidEvent();
    const c = new Client();
    for (let i = 0; i < 20; i++) expect((await c.post('/registrations', valid(program.id, event.id), { csrf: false })).status).toBe(201);
    expect((await c.post('/registrations', valid(program.id, event.id), { csrf: false })).status).toBe(429);
  });
});

describe('Atlantia/Fibonacci registrations go to the olympiad section', () => {
  const olyByName = (name: string) => db().select().from(schema.olympiadRegistrations).where(eq(schema.olympiadRegistrations.participantName, name));

  it('republic date: stored as olympiad questionnaire (not in registrations), Kaspi link, receipt via receiptUrl', async () => {
    const { program, event } = await fibonacciEvent();
    // Олимпиада: класс не принимается — нужна категория.
    const byGrade = await expectJson(await new Client().post('/registrations', valid(program.id, event.id), { csrf: false }), 422);
    expect(Object.keys(byGrade.error.fields)).toEqual(['grade']);
    const body = { ...valid(program.id, event.id), grade: 'cat2' as const };
    const res = await expectJson(await new Client().post('/registrations', body, { csrf: false }), 201);
    expect(res).toMatchObject({ ok: true, amount: 25000, paymentUrl: program.paymentUrl, receiptUrl: `/api/olympiad/registrations/${res.id}/receipt` });
    expect(await byName(body.participantName)).toHaveLength(0);
    const [row] = await olyByName(body.participantName);
    expect(row).toMatchObject({
      id: res.id, site: 'fibonacci', track: 'math', stage: 'republic', phone: '+7 701 555 44 33', email: 'parent@example.com',
      offer: 'azgroup.kz/register', lang: 'kk', status: 'new',
    });
    const answers = Object.fromEntries(row.answers.map(a => [a.key, a.value]));
    expect(answers).toMatchObject({ amount: '25 000 ₸', category: 'Категория 2 (5–6 классы)', school: 'Школа №1', city: 'Астана', subjects: 'математика', contact_name: 'Родитель', comment: 'Тест' });
    expect(answers.event).toContain(event.label);

    expect((await upload(`/api/registrations/${res.id}/receipt`, res.receiptToken)).status).toBe(403);
    expect(await expectJson(await upload(res.receiptUrl, res.receiptToken), 200)).toMatchObject({ id: res.id, status: 'receipt', receipts: 1 });
    const owner = await asOwner();
    const list = await expectJson(await owner.get(`/admin/olympiad/registrations?status=receipt&site=fibonacci&stage=republic&q=${encodeURIComponent(body.participantName)}`), 200);
    expect(list.total).toBe(1);
    expect(list.items[0].receipts).toHaveLength(1);
  });

  it('olympiad date abroad (international stage) is not open for registration', async () => {
    const [atl] = await db().select().from(schema.programs).where(eq(schema.programs.slug, 'atlantia-stem'));
    const events = await db().select().from(schema.events).where(eq(schema.events.programId, atl.id));
    const abroad = events.find(e => stageForPlace(e.place) === 'international' && (e.endDate ?? e.startDate ?? '9999') >= today());
    if (!abroad) throw new Error('В сиде нет будущей даты Atlantia STEM за рубежом');
    const body = { ...valid(atl.id, abroad.id), crossBorder: true };
    const res = await expectJson(await new Client().post('/registrations', body, { csrf: false }), 422);
    expect(Object.keys(res.error.fields)).toEqual(['eventId']);
    expect(await olyByName(body.participantName)).toHaveLength(0);
  });

  it('Atlantia robotics team from /register gets a 4-digit team ID', async () => {
    const [atl] = await db().select().from(schema.programs).where(eq(schema.programs.slug, 'atlantia-stem'));
    const events = await db().select().from(schema.events).where(eq(schema.events.programId, atl.id));
    const home = events.find(e => stageForPlace(e.place) === 'republic' && (e.endDate ?? e.startDate ?? '9999') >= today());
    if (!home) throw new Error('В сиде нет будущей даты Atlantia STEM в Казахстане');
    const body = valid(atl.id, home.id);
    const res = await expectJson(await new Client().post('/registrations', body, { csrf: false }), 201);
    expect(res.teamCode).toMatch(/^[1-9]\d{3}$/);
    const [row] = await olyByName(body.participantName);
    expect(row.teamCode).toBe(res.teamCode);
  });

  it('stageForPlace: Kazakhstan, online and empty place → republic, abroad → international', () => {
    for (const p of ['Астана', 'АЛМАТЫ', 'г. Шымкент', 'Онлайн', '', 'Казахстан']) expect(stageForPlace(p)).toBe('republic');
    for (const p of ['Рим', 'Анталья', 'Барселона', 'Европа, Азия, США и другие страны']) expect(stageForPlace(p)).toBe('international');
  });
});

describe('admin registrations', () => {
  it('list/filter for editor, status change, CSV only for owner, delete for editor, stats counter', async () => {
    const { program, event } = await paidEvent();
    const name = uniq('Админ-тест');
    await new Client().post('/registrations', valid(program.id, event.id, name), { csrf: false });
    const editor = await asEditor();
    const list = await expectJson(await editor.get(`/admin/registrations?q=${encodeURIComponent(name)}&program=${program.id}`), 200);
    expect(list.total).toBe(1);
    expect(list.items[0]).toMatchObject({ participantName: name, status: 'new', amount: 25000 });
    expect(JSON.stringify(list)).not.toContain('ipHash');
    const id = list.items[0].id;

    const upd = await expectJson(await editor.patch(`/admin/registrations/${id}`, { status: 'paid', note: 'Оплата Kaspi' }), 200);
    expect(upd).toMatchObject({ status: 'paid', note: 'Оплата Kaspi' });
    expect((await expectJson(await editor.get(`/admin/registrations?q=${encodeURIComponent(name)}&status=paid`), 200)).total).toBe(1);
    expect((await editor.get('/admin/registrations?status=bogus')).status).toBe(400);

    expect((await editor.get('/admin/registrations/export.csv')).status).toBe(403);
    const owner = await asOwner();
    const csv = await (await owner.get(`/admin/registrations/export.csv?q=${encodeURIComponent(name)}`)).text();
    expect(csv).toContain(name);
    expect(csv).toContain('оплачена');

    const stats = await expectJson(await owner.get('/admin/stats'), 200);
    expect(stats.counts.registrationsTotal).toBeGreaterThan(0);
    expect(stats.counts.registrationsNew).toBeGreaterThanOrEqual(0);

    expect(await expectJson(await editor.del(`/admin/registrations/${id}`), 200)).toEqual({ ok: true });
    expect((await owner.del(`/admin/registrations/${id}`)).status).toBe(404);
  });
});

describe('old site links', () => {
  it('GET /api/legacy/news/:id → 301 to the news page by old number (with language), unknown → /news', async () => {
    const [n] = await db().select().from(schema.news).where(eq(schema.news.legacyId, 12));
    expect(n).toBeTruthy();
    const c = new Client();
    const ru = await c.get('/legacy/news/12');
    expect(ru.status).toBe(301);
    expect(ru.headers.get('location')).toBe(`https://www.azgroup.kz/news?id=${n.id}`);
    expect((await c.get('/legacy/news/12?lang=kk')).headers.get('location')).toBe(`https://www.azgroup.kz/kk/news?id=${n.id}`);
    expect((await c.get('/legacy/news/987654')).headers.get('location')).toBe('https://www.azgroup.kz/news');
  });

  it('seeded content no longer points to az-group.kz: news have full text, registration and offer are local', async () => {
    invalidatePublicCache();
    const data = await expectJson(await new Client().get('/public/content?lang=en'), 200);
    expect(JSON.stringify(data)).not.toMatch(/https?:\/\/(www\.)?az-group\.kz\/(events|auth|public-offer|news)/);
    expect(data.settings.links.registration).toBe('/register');
    expect(data.settings.contacts.offer).toBe('/offer');
    expect(data.news.every((x: { body: string }) => x.body.length > 200)).toBe(true);
    const [{ n }] = await db().select({ n: sql<number>`count(*)::int` }).from(schema.news).where(isNotNull(schema.news.legacyId));
    expect(n).toBe(6);
  });
});
