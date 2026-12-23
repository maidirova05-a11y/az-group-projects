/** Приглашение команды по робототехнике Atlantia на Евразийский этап: открытка с ID, письмо после подтверждения, повторы. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { PDFDocument } from 'pdf-lib';
import { deliverInvitation, invitationLetter, invitationPdf, INVITATION_URL, MAX_ATTEMPTS, retryDueInvitations } from '../server/lib/robotics-invitation';
import { AZGROUP_REGISTER_OFFER } from '../shared/schemas';
import { asOwner, Client, db, expectJson, schema, uniq } from './helpers';

const { olympiadRegistrations: t } = schema;
let code = 1000;
/** Подтверждённая почта и ID, без сертификатов (анкета с azgroup.kz/register их не требует). */
async function team(over: Partial<typeof t.$inferInsert> = {}) {
  while ((await db().select({ id: t.id }).from(t).where(eq(t.teamCode, String(code)))).length) code++;
  const [row] = await db().insert(t).values({
    site: 'atlantia', track: 'robotics', stage: 'republic', participantName: uniq('Команда'), phone: '+7 701 000 00 00', email: 'team@example.com',
    offer: AZGROUP_REGISTER_OFFER, tokenHash: uniq('hash'), lang: 'kk', teamCode: String(code++), ...over,
  }).returning();
  return row;
}
const get = async (id: number) => (await db().select().from(t).where(eq(t.id, id)))[0];

type Mail = { url: string; key: string; body: { from: string; to: string[]; subject: string; text: string; html: string; attachments: { filename: string; content: string }[] } };
let mails: Mail[] = [];
let answer: () => Response = () => Response.json({ id: 'mail-1' });

beforeEach(() => {
  mails = []; answer = () => Response.json({ id: 'mail-1' });
  vi.stubEnv('RESEND_API_KEY', 're_test'); vi.stubEnv('MAIL_FROM', 'Atlantia <no-reply@example.com>');
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (!String(url).startsWith('https://api.resend.com/')) throw new Error(`Запрос наружу из теста: ${url}`);
    mails.push({ url, key: (init.headers as Record<string, string>)['Idempotency-Key'], body: JSON.parse(init.body as string) });
    return answer();
  });
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe('invitation card and letter', () => {
  it('card: two pages, same bytes for the same ID, different for another; only 4 digits', async () => {
    const a = await invitationPdf('4808');
    expect((await PDFDocument.load(a)).getPageCount()).toBe(2);
    expect(Buffer.from(await invitationPdf('4808')).equals(Buffer.from(a))).toBe(true);
    expect(Buffer.from(await invitationPdf('4809')).equals(Buffer.from(a))).toBe(false);
    for (const bad of ['', '12', '12345', 'abcd']) await expect(invitationPdf(bad)).rejects.toThrow();
  });
  it('letter: Kazakh for kk, Russian otherwise, with the ID and the link', () => {
    expect(invitationLetter('4808', 'kk').subject).toContain('шақыру');
    for (const l of ['ru', 'en', null]) expect(invitationLetter('4808', l).subject).toContain('Приглашение');
    for (const part of [invitationLetter('4808', 'ru').text, invitationLetter('4808', 'kk').html]) { expect(part).toContain('4808'); expect(part).toContain(INVITATION_URL); }
  });
});

describe('sending', () => {
  it('goes out once when the manager confirms the team, with its own ID in the attachment', async () => {
    const reg = await team();
    const owner = await asOwner();
    expect((await expectJson(await owner.get(`/admin/olympiad/registrations/${reg.id}`), 200)).invitation).toEqual({ status: null, sentAt: null, error: null, mailReady: true });
    await expectJson(await owner.patch(`/admin/olympiad/registrations/${reg.id}`, { note: 'просто заметка' }), 200);
    expect(mails).toHaveLength(0);
    await expectJson(await owner.patch(`/admin/olympiad/registrations/${reg.id}`, { status: 'confirmed' }), 200);
    await vi.waitFor(async () => expect((await get(reg.id)).invitationStatus).toBe('sent'), 8000);
    expect(mails).toHaveLength(1);
    expect(mails[0].body.to).toEqual(['team@example.com']);
    expect(mails[0].body.text).toContain(reg.teamCode!);
    expect(JSON.stringify(mails[0].body)).not.toContain(reg.participantName);
    expect(mails[0].body.attachments[0].content).toBe(Buffer.from(await invitationPdf(reg.teamCode!)).toString('base64'));
    // Сняли и снова поставили подтверждение — второго письма нет.
    await expectJson(await owner.patch(`/admin/olympiad/registrations/${reg.id}`, { status: 'receipt' }), 200);
    await expectJson(await owner.patch(`/admin/olympiad/registrations/${reg.id}`, { status: 'confirmed' }), 200);
    await new Promise(r => setTimeout(r, 300));
    expect(mails).toHaveLength(1);
  });

  it('no letter for other flows, without e-mail or when mail is not configured', async () => {
    const owner = await asOwner();
    const subjects = await team({ track: 'subjects', teamCode: null });
    const noEmail = await team({ email: null });
    for (const x of [subjects, noEmail]) await expectJson(await owner.patch(`/admin/olympiad/registrations/${x.id}`, { status: 'confirmed' }), 200);
    expect((await expectJson(await owner.get(`/admin/olympiad/registrations/${subjects.id}`), 200)).invitation).toBeNull();
    expect((await expectJson(await owner.post(`/admin/olympiad/registrations/${subjects.id}/invitation`), 409)).error.code).toBe('no_invitation');
    expect((await expectJson(await owner.post(`/admin/olympiad/registrations/${noEmail.id}/invitation`), 409)).error.code).toBe('no_email');
    vi.stubEnv('RESEND_API_KEY', '');
    const off = await team();
    const card = await expectJson(await owner.patch(`/admin/olympiad/registrations/${off.id}`, { status: 'confirmed' }), 200);
    expect(card.invitation).toMatchObject({ status: null, mailReady: false });
    expect((await expectJson(await owner.post(`/admin/olympiad/registrations/${off.id}/invitation`), 503)).error.code).toBe('mail_not_configured');
    expect(mails).toHaveLength(0);
  });

  it('button: only for confirmed teams, can be repeated with a new request key; card needs an admin', async () => {
    const reg = await team();
    const owner = await asOwner();
    const url = `/admin/olympiad/registrations/${reg.id}/invitation`;
    expect((await expectJson(await owner.post(url), 409)).error.code).toBe('not_confirmed');
    await db().update(t).set({ status: 'confirmed' }).where(eq(t.id, reg.id));
    expect((await expectJson(await owner.post(url), 200)).invitation).toMatchObject({ status: 'sent', error: null });
    await new Promise(r => setTimeout(r, 20));
    await expectJson(await owner.post(url), 200);
    expect(mails).toHaveLength(2);
    expect(mails[0].key).not.toBe(mails[1].key);
    const pdf = await owner.get(`${url}.pdf`);
    expect(pdf.status).toBe(200);
    expect(pdf.headers.get('content-type')).toBe('application/pdf');
    expect((await new Client().get(`${url}.pdf`)).status).toBe(401);
    expect((await new Client().post(url)).status).toBe(401);
  });

  it('failure: retried with the same key, then failed; cancelled confirmation stops the retry', async () => {
    const reg = await team({ status: 'confirmed' });
    const owner = await asOwner();
    answer = () => Response.json({ name: 'rate_limit_exceeded', message: 'team@example.com' }, { status: 429 });
    const card = await expectJson(await owner.post(`/admin/olympiad/registrations/${reg.id}/invitation`), 200);
    expect(card.invitation).toMatchObject({ status: 'pending', error: 'mail: HTTP 429 rate_limit_exceeded' });
    expect(await retryDueInvitations()).toBe(0); // время повтора ещё не подошло
    const due = () => db().update(t).set({ invitationNextAt: new Date(Date.now() - 1000) }).where(eq(t.id, reg.id));
    await due();
    answer = () => Response.json({ id: 'mail-2' });
    expect(await retryDueInvitations()).toBe(1);
    expect((await get(reg.id)).invitationStatus).toBe('sent');
    expect(new Set(mails.map(m => m.key)).size).toBe(1);

    answer = () => Response.json({}, { status: 500 });
    const bad = await team({ status: 'confirmed', invitationStatus: 'pending', invitationAttempts: MAX_ATTEMPTS - 1, invitationRequestedAt: new Date() });
    await deliverInvitation(bad.id);
    expect((await get(bad.id))).toMatchObject({ invitationStatus: 'failed', invitationNextAt: null });

    const undone = await team({ status: 'rejected', invitationStatus: 'pending', invitationRequestedAt: new Date() });
    const before = mails.length;
    await deliverInvitation(undone.id);
    expect(mails).toHaveLength(before);
    expect((await get(undone.id)).invitationStatus).toBeNull();
  });
});
