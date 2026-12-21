import { describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { app } from '../server/app';
import { PD_CONSENT_VERSION } from '../shared/schemas';
import { _testing as _ocr } from '../server/lib/cert-ocr';
import { asEditor, asOwner, Client, db, expectJson, freshIp, schema, uniq } from './helpers';

const ORIGIN = 'https://atlantia-olympiads.kz';
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082', 'hex');

const valid = (over: Record<string, unknown> = {}) => ({
  site: 'atlantia', track: 'subjects', stage: 'republic', participantName: uniq('Участник'), phone: '+7 701 555 44 33', email: 'Parent@Example.com',
  answers: [{ key: 'grade', label: 'Класс', value: '7' }, { key: 'subjects', label: 'Предметы', value: 'Математика, Физика' }],
  offer: 'atlantia-republic-2026', consent: true, pdConsent: true, lang: 'kk', ...over,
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
    // Робототехника Atlantia — только с сертификатами команды (см. отдельный блок ниже).
    expect((await expectJson(await post(valid({ site: 'atlantia', track: 'robotics', stage: 'republic', crossBorder: true })), 422)).error.code).toBe('certificates_required');
    await expectJson(await post(valid({ site: 'fibonacci', track: 'math' })), 201);
    await expectJson(await post(valid({ site: 'itecx', track: 'math' })), 422);
    const noPd = await expectJson(await post(valid({ site: 'itecx', track: 'college', pdConsent: undefined }), freshIp(), 'https://itecx.kz'), 422);
    expect(noPd.error.fields.pdConsent).toBeTruthy();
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

  it('parallel uploads never store more than 5 files', async () => {
    const { id, token } = await expectJson(await post(valid()), 201);
    const codes = (await Promise.all(Array.from({ length: 8 }, () => upload(id, token, PNG)))).map(r => r.status);
    const stored = await db().select({ id: schema.receipts.id }).from(schema.receipts)
      .where(and(eq(schema.receipts.ownerKind, 'olympiad'), eq(schema.receipts.ownerId, id)));
    expect(stored).toHaveLength(5);
    expect(codes.filter(c => c === 200)).toHaveLength(5);
    expect(codes.filter(c => c === 429)).toHaveLength(3);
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
      phone: '+7 701 555 44 33', consent: true, pdConsent: true,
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

/* ── сертификаты команд по робототехнике ───────────────────────────── */
const JPG = (seed: number) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from(`jpeg-${seed}-${Math.random()}`)]);
const PDF = Buffer.from('%PDF-1.4\n% scan\n');
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.from([0, 0, 0, 0]), Buffer.from('WEBPVP8 ')]);
const draftKey = () => uniq('draft-secret-key').replace(/[^\w-]/g, '');

async function draftUpload(draft: string, file: Buffer, name = 'cert.jpg', ip = freshIp()) {
  const form = new FormData();
  form.set('draft', draft);
  form.set('file', new Blob([new Uint8Array(file)]), name);
  return app.request('/api/olympiad/team-certificates', { method: 'POST', body: form, headers: { Origin: ORIGIN, 'X-Forwarded-For': ip } });
}
const robotics = (over: Record<string, unknown> = {}) => valid({ track: 'robotics', offer: 'atlantia-robotics-republic-draft', ...over });

describe('team certificates (Atlantia robotics)', () => {
  it('draft: 1–5 files, only JPG/PNG/PDF, no duplicates, delete, then attach on submit', async () => {
    const draft = draftKey();
    expect((await expectJson(await draftUpload(draft, WEBP, 'a.webp'), 422)).error.code).toBe('bad_format');
    expect((await expectJson(await draftUpload(draft, Buffer.from('hello'), 'a.jpg'), 422)).error.code).toBe('bad_format');
    const first = JPG(1);
    const a = await expectJson(await draftUpload(draft, first, 'Сертификат 2025.jpg'), 201);
    expect(a).toMatchObject({ mime: 'image/jpeg', fileName: 'Сертификат 2025.jpg' });
    expect((await expectJson(await draftUpload(draft, first), 409)).error.code).toBe('duplicate');
    const b = await expectJson(await draftUpload(draft, PDF, 'скан.pdf'), 201);
    const others = [];
    for (let i = 0; i < 3; i++) others.push(await expectJson(await draftUpload(draft, JPG(10 + i)), 201));
    expect((await expectJson(await draftUpload(draft, JPG(99)), 409)).error.code).toBe('too_many_files');

    // Удалить чужим черновиком нельзя, своим — можно.
    const del = (id: number, d: string) => app.request(`/api/olympiad/team-certificates/${id}/delete`, {
      method: 'POST', body: JSON.stringify({ draft: d }), headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
    });
    expect((await del(others[2].id, draftKey())).status).toBe(404);
    expect((await del(others[2].id, draft)).status).toBe(200);

    // Без сертификатов и с чужими номерами анкета не принимается.
    expect((await expectJson(await post(robotics()), 422)).error.code).toBe('certificates_required');
    expect((await expectJson(await post(robotics({ draft: draftKey(), certificates: [a.id] })), 422)).error.code).toBe('certificates_missing');
    expect((await expectJson(await post(robotics({ draft, certificates: [a.id, others[2].id] })), 422)).error.code).toBe('certificates_missing');

    const ip = freshIp();
    const body = robotics({ draft, certificates: [a.id, b.id, others[0].id] });
    const reg = await expectJson(await post(body, ip), 201);
    // Команде выдан ID из 4 цифр; повторная отправка той же анкеты (двойной клик) — тот же номер и тот же ID, сертификаты на месте.
    expect(reg.teamCode).toMatch(/^[1-9]\d{3}$/);
    const again = await expectJson(await post(body, ip), 201);
    expect(again).toMatchObject({ id: reg.id, teamCode: reg.teamCode });
    const st = await expectJson(await app.request(`/api/olympiad/registrations/${reg.id}/status`, {
      method: 'POST', body: JSON.stringify({ token: again.token }), headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
    }), 200);
    expect(st.teamCode).toBe(reg.teamCode);
    const attached = await db().select().from(schema.teamCertificates).where(eq(schema.teamCertificates.registrationId, reg.id));
    expect(attached.map(x => x.id).sort()).toEqual([a.id, b.id, others[0].id].sort());
    // Неиспользованный черновик остался непривязанным; привязанные из черновика не удалить.
    const loose = await db().select().from(schema.teamCertificates).where(eq(schema.teamCertificates.id, others[1].id));
    expect(loose[0].registrationId).toBeNull();
    expect((await del(a.id, draft)).status).toBe(404);
  });

  it('admin: sees certificates, confirm needs an approved one, reject reason reaches the curator, curator uploads a replacement', async () => {
    const draft = draftKey();
    const c1 = await expectJson(await draftUpload(draft, JPG(1)), 201);
    const c2 = await expectJson(await draftUpload(draft, PDF, 'скан.pdf'), 201);
    const { id, token } = await expectJson(await post(robotics({ draft, certificates: [c1.id, c2.id] })), 201);
    const owner = await asOwner();
    const card = await expectJson(await owner.get(`/admin/olympiad/registrations/${id}`), 200);
    expect(card.needsCertificates).toBe(true);
    expect(card.certificates.map((x: { id: number; status: string }) => [x.id, x.status])).toEqual([[c1.id, 'pending'], [c2.id, 'pending']]);

    const file = await owner.get(`/admin/olympiad/team-certificates/${c1.id}/file`);
    expect(file.status).toBe(200);
    expect(file.headers.get('content-type')).toBe('image/jpeg');
    expect(file.headers.get('x-content-type-options')).toBe('nosniff');
    expect((await new Client().get(`/admin/olympiad/team-certificates/${c1.id}/file`)).status).toBe(401);

    expect((await expectJson(await owner.patch(`/admin/olympiad/registrations/${id}`, { status: 'confirmed' }), 409)).error.code).toBe('certificates_required');
    expect((await owner.patch(`/admin/olympiad/team-certificates/${c1.id}`, { status: 'rejected' })).status).toBe(422);
    const rejected = await expectJson(await owner.patch(`/admin/olympiad/team-certificates/${c1.id}`, { status: 'rejected', rejectReason: 'Сертификат 2022 года' }), 200);
    expect(rejected.certificates[0]).toMatchObject({ status: 'rejected', rejectReason: 'Сертификат 2022 года' });
    expect(rejected.certificates[0].reviewedBy).toBeTruthy();

    const statusRes = await app.request(`/api/olympiad/registrations/${id}/status`, { method: 'POST', body: JSON.stringify({ token }), headers: { 'Content-Type': 'application/json', Origin: ORIGIN } });
    const st = await expectJson(statusRes, 200);
    expect(st.certificates).toEqual([
      expect.objectContaining({ id: c1.id, status: 'rejected', rejectReason: 'Сертификат 2022 года' }),
      expect.objectContaining({ id: c2.id, status: 'pending', rejectReason: '' }),
    ]);

    // Замена: новый файл к отправленной анкете по токену; тот же файл повторно — 409.
    const more = (f: Buffer, t = token) => upload(id, t, f, 'new.jpg', `/api/olympiad/registrations/${id}/team-certificates`);
    expect((await more(JPG(5), 'wrong-token-wrong-token')).status).toBe(403);
    const after = await expectJson(await more(JPG(5)), 200);
    expect(after.certificates).toHaveLength(3);
    expect((await more(PDF)).status).toBe(409);

    const approved = await expectJson(await owner.patch(`/admin/olympiad/team-certificates/${c2.id}`, { status: 'approved' }), 200);
    expect(approved.certificates.find((x: { id: number }) => x.id === c2.id).status).toBe('approved');
    expect((await expectJson(await owner.patch(`/admin/olympiad/registrations/${id}`, { status: 'confirmed' }), 200)).status).toBe('confirmed');
    const log = await db().select().from(schema.auditLog).where(and(eq(schema.auditLog.entity, 'team_certificate'), eq(schema.auditLog.entityId, String(c2.id))));
    expect(log.map(x => x.action)).toContain('certificate_approved');

    // Удаление анкеты удаляет и сертификаты.
    expect((await owner.del(`/admin/olympiad/registrations/${id}`)).status).toBe(200);
    expect(await db().select().from(schema.teamCertificates).where(eq(schema.teamCertificates.registrationId, id))).toHaveLength(0);
  });

  it('OCR: result and duplicates in the admin card, manual re-check', async () => {
    const texts = new Map<string, string>();
    _ocr.setReader(async data => {
      const t = texts.get(data.toString('latin1')) ?? '';
      return { text: t, confidence: t ? 90 : 10, words: t ? 12 : 1, textLayer: false };
    });
    try {
      const fresh = JPG(201), old = JPG(202), blurry = JPG(203);
      texts.set(fresh.toString('latin1'), 'СЕРТИФИКАТ команда «Роботех» приняла участие в соревнованиях\nг. Астана, 14 марта 2026 г.');
      texts.set(old.toString('latin1'), 'Сертификат қатысушысы робототехника жарысы 2022 жылғы 5 қазан Алматы');
      const draft = draftKey();
      const ids = [];
      for (const f of [fresh, old, blurry]) ids.push((await expectJson(await draftUpload(draft, f), 201)).id);
      const { id } = await expectJson(await post(robotics({ draft, certificates: ids })), 201);
      await _ocr.idle();
      const owner = await asOwner();
      const card = await expectJson(await owner.get(`/admin/olympiad/registrations/${id}`), 200);
      expect(card.certificates.map((c: { ocr: { status: string; date: string | null } }) => [c.ocr.status, c.ocr.date])).toEqual([
        ['ok', '2026-03-14'], ['expired', '2022-10-05'], ['low_quality', null],
      ]);
      expect(card.certificates[0].duplicates).toEqual([]);

      // Тот же файл в другой анкете — «Дубликат» в обеих карточках.
      const d2 = draftKey();
      const twin = await expectJson(await draftUpload(d2, fresh), 201);
      const other = await expectJson(await post(robotics({ draft: d2, certificates: [twin.id] }), freshIp()), 201);
      const card2 = await expectJson(await owner.get(`/admin/olympiad/registrations/${other.id}`), 200);
      expect(card2.certificates[0].duplicates).toEqual([id]);
      expect((await expectJson(await owner.get(`/admin/olympiad/registrations/${id}`), 200)).certificates[0].duplicates).toEqual([other.id]);

      // Повторная проверка по кнопке; без OCR на сервере — 503.
      texts.set(blurry.toString('latin1'), 'Certificate of participation Robotics Cup March 3, 2026 Astana Kazakhstan');
      const again = await expectJson(await owner.post(`/admin/olympiad/team-certificates/${ids[2]}/ocr`, {}), 200);
      expect(again.certificates[2].ocr).toMatchObject({ status: 'ok', date: '2026-03-03' });
      _ocr.setReader(async () => null);
      expect((await expectJson(await owner.post(`/admin/olympiad/team-certificates/${ids[2]}/ocr`, {}), 503)).error.code).toBe('ocr_unavailable');
    } finally {
      _ocr.setReader(null);
    }
  });

  it('consent: no registration without personal data consent; cross-border consent is stored', async () => {
    const none = await expectJson(await post(valid({ pdConsent: undefined })), 422);
    expect(none.error.fields).toHaveProperty('pdConsent');

    const ok = await expectJson(await post(valid({ crossBorder: true })), 201);
    const owner = await asOwner();
    const card = await expectJson(await owner.get(`/admin/olympiad/registrations/${ok.id}`), 200);
    expect(card.consent).toMatchObject({ version: PD_CONSENT_VERSION, crossBorder: true });
    expect(new Date(card.consent.at).getTime()).toBeGreaterThan(Date.now() - 60_000);
  });

  it('international stage is closed: only the republic stage accepts new questionnaires', async () => {
    const intl = { stage: 'international', offer: 'atlantia-international-2027', pdConsent: true, crossBorder: true };
    const res = await expectJson(await post(valid(intl)), 422);
    expect(res.error.fields).toHaveProperty('stage');
  });

  it('atlantia finalists track is the only one open for the international stage', async () => {
    const fin = { track: 'finalists', stage: 'international', offer: 'atlantia-finalists-2027', pdConsent: true, crossBorder: true };
    await expectJson(await post(valid(fin)), 201);
    const noCb = await expectJson(await post(valid({ ...fin, crossBorder: false })), 422);
    expect(noCb.error.fields).toHaveProperty('crossBorder');
  });

  it('other flows ignore certificates', async () => {
    const reg = await expectJson(await post(valid()), 201);
    const owner = await asOwner();
    const card = await expectJson(await owner.get(`/admin/olympiad/registrations/${reg.id}`), 200);
    expect(card).toMatchObject({ needsCertificates: false, certificates: [], teamCode: null });
    expect(reg.teamCode).toBeUndefined();
  });

  it('team IDs: every Atlantia robotics team gets its own 4-digit ID, visible and searchable in the admin', async () => {
    const regs = [];
    for (let i = 0; i < 6; i++) {
      const draft = draftKey();
      const cert = await expectJson(await draftUpload(draft, JPG(9000 + i)), 201);
      regs.push(await expectJson(await post(robotics({ draft, certificates: [cert.id] })), 201));
    }
    const codes = regs.map(x => x.teamCode as string);
    codes.forEach(c => expect(c).toMatch(/^[1-9]\d{3}$/));
    expect(new Set(codes).size).toBe(codes.length);
    const owner = await asOwner();
    expect(await expectJson(await owner.get(`/admin/olympiad/registrations/${regs[0].id}`), 200)).toMatchObject({ teamCode: codes[0] });
    const found = await expectJson(await owner.get(`/admin/olympiad/registrations?q=${codes[1]}&track=robotics`), 200);
    expect(found.items.map((x: { id: number }) => x.id)).toContain(regs[1].id);
  });
});
