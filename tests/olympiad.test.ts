import { describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { app } from '../server/app';
import { asEditor, asOwner, Client, db, expectJson, freshIp, schema, uniq } from './helpers';

const ORIGIN = 'https://atlantia-olympiads.kz';
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082', 'hex');

const valid = (over: Record<string, unknown> = {}) => ({
  site: 'atlantia', track: 'subjects', stage: 'republic', participantName: uniq('Участник'), phone: '+7 701 555 44 33', email: 'Parent@Example.com',
  answers: [{ key: 'grade', label: 'Класс', value: '7' }, { key: 'subjects', label: 'Предметы', value: 'Математика, Физика' }],
  offer: 'atlantia-republic-2026', consent: true, lang: 'kk', ...over,
});

async function post(json: unknown, ip = freshIp(), origin = ORIGIN) {
  return app.request('/api/olympiad/registrations', {
    method: 'POST', body: JSON.stringify(json),
    headers: { 'Content-Type': 'application/json', Origin: origin, 'X-Forwarded-For': ip },
  });
}

async function upload(id: number, token: string, file: Buffer | null, name = 'чек.png', path = `/api/olympiad/registrations/${id}/receipt`) {
  const form = new FormData();
  form.set('token', token);
  if (file) form.set('file', new Blob([new Uint8Array(file)]), name);
  return app.request(path, { method: 'POST', body: form, headers: { Origin: ORIGIN, 'X-Forwarded-For': freshIp() } });
}

describe('POST /api/olympiad/registrations', () => {
  it('ITECX forms from itecx.kz land in «Регистрации», not in «Олимпиады»', async () => {
    const name = uniq('ITECX');
    const answers = [
      { key: 'participant', label: 'Участник', value: 'Школьник (ITECX college)' },
      { key: 'grade', label: 'Класс', value: '10' },
      { key: 'organization', label: 'Организация образования', value: 'Школа №1' },
      { key: 'city', label: 'Город / населённый пункт', value: 'Алматы' },
      { key: 'direction', label: 'Направление', value: 'Робототехника' },
      { key: 'project_title', label: 'Тема проекта', value: 'Умная теплица' },
      { key: 'supervisor', label: 'Научный руководитель', value: 'Сидорова А.А.' },
      { key: 'consents', label: 'Согласия', value: 'Да' },
    ];
    const res = await post(valid({ site: 'itecx', track: 'college', offer: 'itecx-2026-2027', participantName: name, answers }), freshIp(), 'https://itecx.kz');
    expect(res.headers.get('access-control-allow-origin')).toBe('https://itecx.kz');
    const data = await expectJson(res, 201);
    const [row] = await db().select().from(schema.registrations).where(eq(schema.registrations.id, data.id));
    expect(row).toMatchObject({
      participantName: name, grade: '10', school: 'Школа №1', city: 'Алматы', subjects: 'Робототехника', contactName: 'Сидорова А.А. (научный руководитель)',
      eventLabel: 'ITECX college — школьники', status: 'new', amount: null, lang: 'kk',
    });
    expect(row.comment).toBe('Тема проекта: Умная теплица\nСогласия: Да');
    const inOlympiad = await db().select().from(schema.olympiadRegistrations).where(eq(schema.olympiadRegistrations.participantName, name));
    expect(inOlympiad).toHaveLength(0);

    const teacher = valid({ site: 'itecx', track: 'academic', participantName: uniq('ITECX'), answers: [{ key: 'status', label: 'Статус', value: 'Педагог школы' }, { key: 'city', label: 'Город', value: 'Астана' }] });
    const t = await expectJson(await post(teacher, freshIp(), 'https://itecx.kz'), 201);
    const [trow] = await db().select().from(schema.registrations).where(eq(schema.registrations.id, t.id));
    expect(trow).toMatchObject({ grade: 'teacher', eventLabel: 'ITECX academic — студенты и педагоги' });

    const noCity = await expectJson(await post(valid({ site: 'itecx', track: 'college' }), freshIp(), 'https://itecx.kz'), 422);
    expect(noCity.error.fields.city).toBeTruthy();
  });

  it('stores the questionnaire, returns number + token, CORS only for olympiad sites', async () => {
    const body = valid();
    const res = await post(body);
    expect(res.headers.get('access-control-allow-origin')).toBe(ORIGIN);
    const data = await expectJson(res, 201);
    expect(data).toMatchObject({ ok: true });
    expect(data.id).toBeGreaterThan(0);
    expect(data.token.length).toBeGreaterThan(20);
    const [row] = await db().select().from(schema.olympiadRegistrations).where(eq(schema.olympiadRegistrations.id, data.id));
    expect(row).toMatchObject({ site: 'atlantia', track: 'subjects', stage: 'republic', email: 'parent@example.com', status: 'new', lang: 'kk', offer: 'atlantia-republic-2026' });
    expect(row.answers).toEqual(body.answers);
    expect(row.tokenHash).not.toContain(data.token);

    const foreign = await post(valid(), freshIp(), 'https://evil.example');
    expect(foreign.headers.get('access-control-allow-origin')).toBeNull();

    const pre = await app.request('/api/olympiad/registrations', { method: 'OPTIONS', headers: { Origin: 'https://www.fibonacci-olympiads.kz', 'Access-Control-Request-Method': 'POST' } });
    expect(pre.headers.get('access-control-allow-origin')).toBe('https://www.fibonacci-olympiads.kz');
    const itecx = await app.request('/api/olympiad/registrations', { method: 'OPTIONS', headers: { Origin: 'https://itecx.kz', 'Access-Control-Request-Method': 'POST' } });
    expect(itecx.headers.get('access-control-allow-origin')).toBe('https://itecx.kz');
  });

  it('validates consent, track of the site, phone and duplicate answer keys', async () => {
    const bad = await expectJson(await post(valid({ consent: false, track: 'math', site: 'atlantia', phone: '12' })), 422);
    expect(Object.keys(bad.error.fields)).toEqual(expect.arrayContaining(['consent', 'track', 'phone']));
    const dupKeys = await expectJson(await post(valid({ answers: [{ key: 'a', label: 'A', value: '1' }, { key: 'a', label: 'A', value: '2' }] })), 422);
    expect(dupKeys.error.fields['answers.1.key']).toBeTruthy();
    await expectJson(await post(valid({ site: 'atlantia', track: 'robotics', stage: 'international' })), 201);
    await expectJson(await post(valid({ site: 'fibonacci', track: 'math' })), 201);
    await expectJson(await post(valid({ site: 'itecx', track: 'math' })), 422);
  });

  it('same questionnaire twice in 10 minutes keeps one row and rotates the token', async () => {
    const body = valid();
    const ip = freshIp();
    const a = await expectJson(await post(body, ip), 201);
    const b = await expectJson(await post(body, ip), 201);
    expect(b.id).toBe(a.id);
    expect(b.token).not.toBe(a.token);
    expect((await upload(a.id, a.token, PNG)).status).toBe(403);
    expect((await upload(b.id, b.token, PNG)).status).toBe(200);
  });

  it('honeypot: 201 without a row', async () => {
    const name = uniq('Бот');
    await expectJson(await post(valid({ participantName: name, website: 'spam' })), 201);
    expect(await db().select().from(schema.olympiadRegistrations).where(eq(schema.olympiadRegistrations.participantName, name))).toHaveLength(0);
  });
});

describe('receipt upload and admin check', () => {
  it('participant uploads a receipt, manager sees it, rejects with a reason, participant re-uploads, manager confirms', async () => {
    const { id, token } = await expectJson(await post(valid()), 201);

    // Чужой токен, нет файла, не тот формат
    expect((await upload(id, 'x'.repeat(32), PNG)).status).toBe(403);
    expect((await upload(id, token, null)).status).toBe(422);
    expect((await upload(id, token, Buffer.from('<html><script>alert(1)</script>'), 'чек.png')).status).toBe(422);

    const up = await expectJson(await upload(id, token, PNG, '../../чек об оплате.PNG'), 200);
    expect(up).toMatchObject({ id, status: 'receipt', receipts: 1 });

    const owner = await asOwner();
    const list = await expectJson(await owner.get('/admin/olympiad/registrations?status=receipt&site=atlantia&stage=republic&limit=200'), 200);
    const item = list.items.find((x: { id: number }) => x.id === id);
    expect(item.receipts).toHaveLength(1);
    expect(item.receipts[0]).toMatchObject({ mime: 'image/png', fileName: 'чек об оплате.png', size: PNG.length });
    expect(item).not.toHaveProperty('tokenHash');
    expect(item).not.toHaveProperty('ipHash');

    const file = await owner.get(`/admin/receipts/${item.receipts[0].id}`);
    expect(file.status).toBe(200);
    expect(file.headers.get('content-type')).toBe('image/png');
    expect(file.headers.get('x-content-type-options')).toBe('nosniff');
    expect(Buffer.from(await file.arrayBuffer()).equals(PNG)).toBe(true);
    expect((await new Client().get(`/admin/receipts/${item.receipts[0].id}`)).status).toBe(401);

    const stats = await expectJson(await owner.get('/admin/stats'), 200);
    expect(stats.counts.olympiadReceipts).toBeGreaterThan(0);

    const editor = await asEditor();
    const rejected = await expectJson(await editor.patch(`/admin/olympiad/registrations/${id}`, { status: 'rejected', rejectReason: 'Не видна сумма' }), 200);
    expect(rejected).toMatchObject({ status: 'rejected', rejectReason: 'Не видна сумма', confirmedAt: null });
    const seen = await app.request(`/api/olympiad/registrations/${id}/status`, { method: 'POST', body: JSON.stringify({ token }), headers: { 'Content-Type': 'application/json', Origin: ORIGIN } });
    expect(await expectJson(seen, 200)).toMatchObject({ status: 'rejected', rejectReason: 'Не видна сумма', receipts: 1 });

    expect(await expectJson(await upload(id, token, PNG), 200)).toMatchObject({ status: 'receipt', receipts: 2, rejectReason: '' });
    const ok = await expectJson(await editor.patch(`/admin/olympiad/registrations/${id}`, { status: 'confirmed' }), 200);
    expect(ok.confirmedAt).toBeTruthy();
    expect(ok.rejectReason).toBe('');
    expect((await upload(id, token, PNG)).status).toBe(409);

    const csv = await owner.get('/admin/olympiad/registrations/export.csv?site=atlantia');
    expect(await csv.text()).toContain('Предметы');
    expect((await editor.get('/admin/olympiad/registrations/export.csv')).status).toBe(403);

    await expectJson(await editor.del(`/admin/olympiad/registrations/${id}`), 200);
    expect(await db().select().from(schema.receipts)
      .where(and(eq(schema.receipts.ownerKind, 'olympiad'), eq(schema.receipts.ownerId, id)))).toHaveLength(0);
  });

  it('rejects files over the limit with 413 and allows at most 5 files', async () => {
    const { id, token } = await expectJson(await post(valid()), 201);
    const big = Buffer.concat([PNG, Buffer.alloc(950 * 1024)]);
    expect((await upload(id, token, big)).status).toBe(413);
    for (let i = 0; i < 5; i++) expect((await upload(id, token, PNG)).status).toBe(200);
    expect((await upload(id, token, PNG)).status).toBe(429);
  });
});

describe('receipt for site registrations (/register)', () => {
  it('registration returns receiptToken; receipt is stored and shown in admin', async () => {
    await db().insert(schema.programs).values({
      slug: 'test-paid-camp', name: 'Тестовый лагерь', category: 'science', paymentUrl: 'https://kaspi.kz/pay/TestCamp',
    }).onConflictDoNothing();
    const [program] = await db().select().from(schema.programs).where(eq(schema.programs.slug, 'test-paid-camp'));
    const reg = await expectJson(await new Client().post('/registrations', {
      programId: program.id, eventId: null, participantName: uniq('Участник'), grade: '7', city: 'Астана',
      phone: '+7 701 555 44 33', consent: true,
    }, { csrf: false }), 201);
    expect(reg.receiptToken).toBeTruthy();
    expect((await upload(reg.id, 'wrong-token-wrong-token', PNG, 'a.png', `/api/registrations/${reg.id}/receipt`)).status).toBe(403);
    expect(await expectJson(await upload(reg.id, reg.receiptToken, PNG, 'a.png', reg.receiptUrl), 200)).toMatchObject({ ok: true, receipts: 1 });
    const owner = await asOwner();
    const list = await expectJson(await owner.get('/admin/registrations?limit=200&status=new'), 200);
    const item = list.items.find((x: { id: number }) => x.id === reg.id);
    expect(item.receiptAt).toBeTruthy();
    expect(item.receipts[0]).toMatchObject({ mime: 'image/png' });
    expect(item).not.toHaveProperty('receiptTokenHash');
  });
});
