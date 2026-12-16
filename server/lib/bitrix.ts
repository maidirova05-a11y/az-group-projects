/**
 * Копия заявки в Bitrix24: контакт + сделка в воронке проекта. Заявка к этому моменту уже в нашей базе,
 * поэтому ошибка CRM не влияет на ответ посетителю.
 * Включается переменной BITRIX_WEBHOOK_URL (входящий вебхук с правом CRM). Сам URL — секрет, в журнал не пишется.
 *
 * Повторы: заявка сохраняется с bitrix_status = 'pending', сразу после сохранения идёт первая попытка (deliverLead).
 * Не получилось — следующая попытка через RETRY_DELAYS_MIN (фоновая задача startBitrixRetry, раз в минуту), после
 * последней — 'failed' и запись в журнале. Контакт, созданный до сбоя на сделке, запоминается: второй не создаётся.
 */
import { and, asc, eq, inArray, lte, sql } from 'drizzle-orm';
import { isLeadSource, LEAD_SOURCE_LABELS, type LeadSource, type LeadUtm } from '../../shared/schemas.js';
import { db, schema } from '../db/client.js';
import { log } from './logger.js';

/** Номер воронки сделок. 0 — общая воронка. */
export const BITRIX_CATEGORY: Record<LeadSource, number> = {
  site: 0,
  app: 0,
  atlantia: 21,
  fibonacci: 21,
  itecx: 17,
  ascora: 19,
};

/** Паузы перед повторами, минуты: всего 1 + 8 попыток примерно за двое суток. */
export const RETRY_DELAYS_MIN = [1, 5, 15, 60, 180, 360, 720, 1440];
export const MAX_ATTEMPTS = 1 + RETRY_DELAYS_MIN.length;
/** Первую попытку делает сам запрос заявки; фоновая задача не берёт заявку раньше этого времени. */
export const FIRST_ATTEMPT_LEASE_MIN = 2;

export interface BitrixLead {
  source: LeadSource;
  name: string;
  phone: string;
  topic: string;
  message: string;
  page: string | null;
  lang: string | null;
  referrer: string | null;
  utm: LeadUtm | null;
  consentVersion: string;
}

class BitrixError extends Error {
  constructor(message: string, readonly contactId: string | null) { super(message); }
}

async function call(webhook: string, method: string, payload: unknown): Promise<unknown> {
  const res = await fetch(`${webhook}${method}.json`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(10_000),
  });
  const data = await res.json().catch(() => ({})) as { result?: unknown; error?: string };
  if (!res.ok || data.error || !data.result) throw new Error(`${method}: HTTP ${res.status} ${data.error ?? ''}`.trim());
  return data.result;
}

/** Адрес вебхука со слэшем на конце или null, если CRM выключена. */
function webhookUrl(warn = true): string | null {
  const raw = process.env.BITRIX_WEBHOOK_URL?.trim();
  if (!raw) return null;
  if (!raw.startsWith('https://')) {
    if (warn) log.warn('bitrix: BITRIX_WEBHOOK_URL должен начинаться с https:// — копия заявки не отправлена');
    return null;
  }
  return raw.replace(/\/*$/, '/');
}

export const bitrixEnabled = () => webhookUrl(false) !== null;

/** Создаёт контакт (если его ещё нет) и сделку. Возвращает номер контакта; при ошибке — BitrixError с уже созданным контактом. */
async function deliver(webhook: string, lead: BitrixLead, knownContactId: string | null): Promise<string> {
  const utm = Object.fromEntries(Object.entries(lead.utm ?? {}).map(([k, v]) => [`UTM_${k.toUpperCase()}`, v]));
  const params = { REGISTER_SONET_EVENT: 'Y' };
  let contactId = knownContactId;
  try {
    contactId ??= String(await call(webhook, 'crm.contact.add', {
      fields: { NAME: lead.name, PHONE: [{ VALUE: lead.phone, VALUE_TYPE: 'WORK' }], SOURCE_ID: 'WEB', ...utm },
      params,
    }));
    const comments = [
      `Тема: ${lead.topic}`,
      `Телефон: ${lead.phone}`,
      lead.message && `Сообщение: ${lead.message}`,
      `Согласие на обработку ПД: дано, редакция ${lead.consentVersion} (https://www.azgroup.kz/consent)`,
      lead.lang && `Язык сайта: ${lead.lang}`,
      lead.page && `Страница: ${lead.page}`,
      lead.referrer && `Источник перехода: ${lead.referrer}`,
    ].filter(Boolean).join('\n');
    await call(webhook, 'crm.deal.add', {
      fields: {
        TITLE: `${LEAD_SOURCE_LABELS[lead.source]}: ${lead.name}`,
        CATEGORY_ID: BITRIX_CATEGORY[lead.source],
        // Bitrix24 возвращает номер числом — передаём так же, как получили.
        CONTACT_ID: /^\d+$/.test(contactId) ? Number(contactId) : contactId,
        SOURCE_ID: 'WEB',
        COMMENTS: comments,
        ...utm,
      },
      params,
    });
    return contactId;
  } catch (e) {
    throw new BitrixError(e instanceof Error ? e.message : String(e), contactId);
  }
}

/**
 * Одна попытка без учёта в базе — для заявки, сохранённой без колонок bitrix_* (миграция не применена).
 * Ошибка только пишется в журнал.
 */
export async function sendToBitrix(lead: BitrixLead): Promise<void> {
  const webhook = webhookUrl();
  if (!webhook) return;
  try {
    await deliver(webhook, lead, null);
  } catch (e) {
    log.error('bitrix: копия заявки не отправлена, заявка сохранена в админке', e, { source: lead.source });
  }
}

/** Одна попытка отправить заявку из базы (только со статусом pending); результат записывается в заявку. Не бросает. */
export async function deliverLead(id: number): Promise<void> {
  try {
    const webhook = webhookUrl();
    if (!webhook) return;
    const l = schema.leads;
    const [row] = await db().select().from(l).where(and(eq(l.id, id), eq(l.bitrixStatus, 'pending')));
    if (!row) return;
    const lead: BitrixLead = {
      source: isLeadSource(row.source) ? row.source : 'site',
      name: row.name, phone: row.phone, topic: row.topic, message: row.message, page: row.page,
      lang: row.lang, referrer: row.referrer, utm: row.utm ?? null, consentVersion: row.consentVersion ?? '',
    };
    const attempts = row.bitrixAttempts + 1;
    const pending = and(eq(l.id, id), eq(l.bitrixStatus, 'pending'));
    try {
      const contactId = await deliver(webhook, lead, row.bitrixContactId);
      await db().update(l).set({
        bitrixStatus: 'sent', bitrixAttempts: attempts, bitrixNextAt: null, bitrixContactId: contactId, bitrixError: null,
      }).where(pending);
      if (attempts > 1) log.info('bitrix: заявка отправлена после повтора', { leadId: id, attempt: attempts });
    } catch (e) {
      const contactId = e instanceof BitrixError ? e.contactId : row.bitrixContactId;
      const final = attempts >= MAX_ATTEMPTS;
      const delay = RETRY_DELAYS_MIN[attempts - 1] ?? 0;
      await db().update(l).set({
        bitrixStatus: final ? 'failed' : 'pending',
        bitrixAttempts: attempts,
        bitrixNextAt: final ? null : sql`now() + make_interval(mins => ${delay})`,
        bitrixContactId: contactId,
        bitrixError: (e instanceof Error ? e.message : String(e)).slice(0, 300),
      }).where(pending);
      log.error(final
        ? 'bitrix: заявка так и не ушла в Bitrix24 — попытки исчерпаны, заявка есть в админке'
        : 'bitrix: копия заявки не отправлена, будет повтор', e, { leadId: id, source: lead.source, attempt: attempts, retryInMin: final ? null : delay });
    }
  } catch (e) {
    log.error('bitrix: ошибка при отправке заявки', e, { leadId: id });
  }
}

/** Берёт заявки, у которых подошло время повтора, и отправляет по одной. Возвращает число попыток. */
export async function retryDueLeads(limit = 10): Promise<number> {
  if (!bitrixEnabled()) return 0;
  const l = schema.leads;
  // Заявка «занимается» на 5 минут: если процесс упадёт посреди попытки, её подберёт следующий проход.
  const due = db().select({ id: l.id }).from(l)
    .where(and(eq(l.bitrixStatus, 'pending'), lte(l.bitrixNextAt, sql`now()`)))
    .orderBy(asc(l.id)).limit(limit).for('update', { skipLocked: true });
  const rows = await db().update(l).set({ bitrixNextAt: sql`now() + interval '5 minutes'` })
    .where(inArray(l.id, due)).returning({ id: l.id });
  for (const { id } of rows) await deliverLead(id);
  return rows.length;
}

/** Фоновые повторы раз в минуту (production-сервер). */
export function startBitrixRetry(intervalMs = 60_000) {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await retryDueLeads();
    } catch (e) {
      log.error('bitrix: ошибка фоновых повторов', e);
    } finally {
      running = false;
    }
  };
  setInterval(() => void tick(), intervalMs).unref();
}
