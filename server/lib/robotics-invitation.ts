/**
 * Приглашение команды по робототехнике Atlantia на Евразийский этап: письмо с открыткой (PDF, казахский и русский),
 * в синее поле которой вписан ID команды (team_code) — код допуска для анкеты на kz.atlantiaolympiad.com.
 *
 * Когда уходит: менеджер подтвердил анкету («Оплата подтверждена») — в открытке сказано «успешно прошли республиканский отбор»,
 * поэтому при подаче анкеты письма нет. Анкетам, подтверждённым раньше, и повторно — кнопкой в карточке анкеты.
 * Почта — Resend: RESEND_API_KEY и MAIL_FROM. Не заданы — письма не отправляются, остальное работает как прежде.
 * В письме нет ФИО и других данных команды, только ID.
 *
 * Повторы — как у Bitrix24 (lib/bitrix.ts): invitation_status = 'pending', первая попытка сразу, затем через RETRY_DELAYS_MIN,
 * после последней — 'failed'. Idempotency-Key одинаков у всех попыток одного запроса: если ответ Resend потерялся,
 * повтор не отправит второе письмо.
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import fontkit from '@pdf-lib/fontkit';
import { and, asc, eq, inArray, lte, sql } from 'drizzle-orm';
import { PDFDocument, rgb, setCharacterSpacing } from 'pdf-lib';
import { hasInvitation } from '../../shared/schemas.js';
import { db, schema } from '../db/client.js';
import { log } from './logger.js';

const { olympiadRegistrations: t } = schema;
const ASSETS = path.resolve(import.meta.dirname, '../assets/invitations');
export const INVITATION_URL = 'https://kz.atlantiaolympiad.com/pages/apply.php?form_id=3';

export const RETRY_DELAYS_MIN = [1, 5, 15, 60, 180, 720];
export const MAX_ATTEMPTS = 1 + RETRY_DELAYS_MIN.length;
/** Первую попытку делает сам запрос; фоновая задача не берёт письмо раньше этого времени. */
export const FIRST_ATTEMPT_LEASE_MIN = 2;

/* ── открытка ─────────────────────────────────────────────────────── */
/** Свободная часть синего поля «Ваш код» (одинакова на обеих страницах), в пунктах PDF от левого нижнего угла. */
const CODE = { centerX: 574.6, baselineY: 193, size: 60, spacing: 8 };
let files: Promise<[Buffer, Buffer]> | null = null;

/** Открытка с ID команды. Для одного и того же ID всегда получаются одинаковые байты (нужно для Idempotency-Key). */
export async function invitationPdf(teamCode: string): Promise<Uint8Array> {
  if (!/^\d{4}$/.test(teamCode)) throw new Error('invitation: некорректный ID команды');
  files ??= Promise.all([readFile(path.join(ASSETS, 'atlantia-robotics-eurasia-2027.pdf')), readFile(path.join(ASSETS, 'montserrat-bold-digits.ttf'))]);
  const [template, fontFile] = await files.catch(e => { files = null; throw e; });
  const doc = await PDFDocument.load(template, { updateMetadata: false });
  doc.registerFontkit(fontkit);
  const font = await doc.embedFont(fontFile);
  const width = font.widthOfTextAtSize(teamCode, CODE.size) + CODE.spacing * (teamCode.length - 1);
  for (const page of doc.getPages()) {
    page.pushOperators(setCharacterSpacing(CODE.spacing));
    page.drawText(teamCode, { x: CODE.centerX - width / 2, y: CODE.baselineY, size: CODE.size, font, color: rgb(1, 1, 1) });
    page.pushOperators(setCharacterSpacing(0));
  }
  return doc.save();
}

/* ── письмо ───────────────────────────────────────────────────────── */
const TEXT = {
  ru: {
    subject: 'Приглашение на Евразийский этап Atlantia по робототехнике',
    hi: 'Здравствуйте!',
    body: 'Ваша команда успешно прошла республиканский отбор по робототехнике Atlantia STEM Olympiad и приглашена на Евразийский этап: 16–20 января 2027 года, Анталья, Турция.',
    how: 'Чтобы зарегистрироваться, откройте анкету по ссылке и введите код вашей команды:',
    code: 'Ваш код', btn: 'Открыть анкету', card: 'Открытка-приглашение — во вложении.',
  },
  kk: {
    subject: 'Atlantia робототехника олимпиадасының Еуразиялық кезеңіне шақыру',
    hi: 'Сәлеметсіз бе!',
    body: 'Сіздің командаңыз Atlantia STEM Olympiad робототехника бойынша республикалық іріктеуден сәтті өтіп, Еуразиялық кезеңге шақырылды: 2027 жылғы 16–20 қаңтар, Анталия, Түркия.',
    how: 'Тіркелу үшін сілтеме бойынша сауалнаманы ашып, командаңыздың кодын енгізіңіз:',
    code: 'Кодыңыз', btn: 'Сауалнаманы ашу', card: 'Шақыру открыткасы хатқа тіркелген.',
  },
};

export function invitationLetter(teamCode: string, lang: string | null) {
  const x = lang === 'kk' ? TEXT.kk : TEXT.ru;
  const text = [x.hi, '', x.body, '', x.how, `${x.code}: ${teamCode}`, INVITATION_URL, '', x.card, '', 'AZ GROUP · Atlantia'].join('\n');
  const html = `<!doctype html><html><body style="margin:0;background:#E6EEFB;font-family:Arial,Helvetica,sans-serif;color:#10264A">
<div style="max-width:520px;margin:0 auto;padding:32px 20px"><div style="background:#fff;border-radius:16px;padding:28px">
<p style="margin:0 0 14px;font-size:16px">${x.hi}</p>
<p style="margin:0 0 18px;font-size:15px;line-height:1.5">${x.body}</p>
<p style="margin:0 0 14px;font-size:15px;line-height:1.5">${x.how}</p>
<div style="background:#1E3975;border-radius:14px;padding:16px;margin:0 0 18px;text-align:center;color:#fff">
<div style="font-size:13px;color:#9EC4FF">${x.code}</div><div style="font-size:36px;font-weight:bold;letter-spacing:.2em">${teamCode}</div></div>
<a href="${INVITATION_URL}" style="display:inline-block;background:#FF751F;color:#fff;text-decoration:none;font-weight:bold;padding:12px 20px;border-radius:10px">${x.btn}</a>
<p style="margin:20px 0 0;font-size:14px;color:#33496E">${x.card}</p>
<p style="margin:18px 0 0;font-size:12px;color:#5B7194">AZ GROUP · Atlantia</p>
</div></div></body></html>`;
  return { subject: x.subject, text, html };
}

function mailConfig() {
  const key = process.env.RESEND_API_KEY?.trim();
  const from = process.env.MAIL_FROM?.trim();
  return key && from?.includes('@') ? { key, from } : null;
}
export const invitationsEnabled = () => mailConfig() !== null;

async function send(cfg: { key: string; from: string }, to: string, teamCode: string, lang: string | null, idempotencyKey: string) {
  const letter = invitationLetter(teamCode, lang);
  const pdf = Buffer.from(await invitationPdf(teamCode)).toString('base64');
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${cfg.key}`, 'Content-Type': 'application/json', 'Idempotency-Key': idempotencyKey },
    body: JSON.stringify({ from: cfg.from, to: [to], ...letter, attachments: [{ filename: `Atlantia-invitation-${teamCode}.pdf`, content: pdf }] }),
    signal: AbortSignal.timeout(20_000),
  });
  const data = await res.json().catch(() => ({})) as { id?: string; name?: string };
  // Текст ошибки Resend может содержать адрес — в журнал и базу идут только код и её название.
  if (!res.ok || !data.id) throw new Error(`mail: HTTP ${res.status} ${data.name ?? ''}`.trim());
}

/* ── очередь ──────────────────────────────────────────────────────── */
/** Что записать в анкету, чтобы поставить письмо в очередь. У ещё не ушедшего письма ключ запроса не меняется. */
export const queueInvitation = () => ({
  invitationRequestedAt: sql`case when ${t.invitationStatus} = 'pending' then ${t.invitationRequestedAt} else now() end`,
  invitationStatus: 'pending', invitationAttempts: 0, invitationError: null,
  invitationNextAt: sql`now() + make_interval(mins => ${FIRST_ATTEMPT_LEASE_MIN})`,
});

/** Одна попытка отправить письмо из очереди; результат записывается в анкету. Не бросает. */
export async function deliverInvitation(id: number): Promise<void> {
  try {
    const cfg = mailConfig();
    if (!cfg) return;
    const pending = and(eq(t.id, id), eq(t.invitationStatus, 'pending'));
    const [row] = await db().select().from(t).where(pending);
    if (!row) return;
    // Подтверждение сняли или почту убрали, пока письмо ждало повтора, — не отправляем.
    if (row.status !== 'confirmed' || !hasInvitation(row) || !row.teamCode || !row.email) {
      await db().update(t).set({ invitationStatus: null, invitationNextAt: null }).where(pending);
      return;
    }
    const attempts = row.invitationAttempts + 1;
    try {
      await send(cfg, row.email, row.teamCode, row.lang, `robotics-invitation-${id}-${row.invitationRequestedAt?.getTime() ?? 0}`);
      await db().update(t).set({
        invitationStatus: 'sent', invitationAttempts: attempts, invitationNextAt: null, invitationSentAt: new Date(), invitationError: null,
      }).where(pending);
    } catch (e) {
      const final = attempts >= MAX_ATTEMPTS;
      const delay = RETRY_DELAYS_MIN[attempts - 1] ?? 0;
      await db().update(t).set({
        invitationStatus: final ? 'failed' : 'pending', invitationAttempts: attempts,
        invitationNextAt: final ? null : sql`now() + make_interval(mins => ${delay})`,
        invitationError: (e instanceof Error ? e.message : String(e)).slice(0, 300),
      }).where(pending);
      log.error(final ? 'invitation: письмо так и не ушло — попытки исчерпаны' : 'invitation: письмо не отправлено, будет повтор', e,
        { registrationId: id, attempt: attempts, retryInMin: final ? null : delay });
    }
  } catch (e) {
    log.error('invitation: ошибка при отправке приглашения', e, { registrationId: id });
  }
}

/** Письма, у которых подошло время повтора, — по одному. Возвращает число попыток. */
export async function retryDueInvitations(limit = 10): Promise<number> {
  if (!invitationsEnabled()) return 0;
  const due = db().select({ id: t.id }).from(t)
    .where(and(eq(t.invitationStatus, 'pending'), lte(t.invitationNextAt, sql`now()`)))
    .orderBy(asc(t.id)).limit(limit).for('update', { skipLocked: true });
  const rows = await db().update(t).set({ invitationNextAt: sql`now() + interval '5 minutes'` }).where(inArray(t.id, due)).returning({ id: t.id });
  for (const { id } of rows) await deliverInvitation(id);
  return rows.length;
}

/** Фоновые повторы раз в минуту (production-сервер). */
export function startInvitationRetry(intervalMs = 60_000) {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try { await retryDueInvitations(); } catch (e) { log.error('invitation: ошибка фоновых повторов', e); } finally { running = false; }
  };
  setInterval(() => void tick(), intervalMs).unref();
}
