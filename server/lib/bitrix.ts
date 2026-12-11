/**
 * Копия заявки в Bitrix24: контакт + сделка в воронке проекта. Заявка к этому моменту уже в нашей базе,
 * поэтому ошибка CRM не влияет на ответ посетителю — только запись в журнале.
 * Включается переменной BITRIX_WEBHOOK_URL (входящий вебхук с правом CRM). Сам URL — секрет, в журнал не пишется.
 */
import { LEAD_SOURCE_LABELS, type LeadSource, type LeadUtm } from '../../shared/schemas.js';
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

export async function sendToBitrix(lead: BitrixLead): Promise<void> {
  const raw = process.env.BITRIX_WEBHOOK_URL?.trim();
  if (!raw) return;
  if (!raw.startsWith('https://')) {
    log.warn('bitrix: BITRIX_WEBHOOK_URL должен начинаться с https:// — копия заявки не отправлена');
    return;
  }
  const webhook = raw.replace(/\/*$/, '/');
  const utm = Object.fromEntries(Object.entries(lead.utm ?? {}).map(([k, v]) => [`UTM_${k.toUpperCase()}`, v]));
  const params = { REGISTER_SONET_EVENT: 'Y' };
  try {
    const contactId = await call(webhook, 'crm.contact.add', {
      fields: { NAME: lead.name, PHONE: [{ VALUE: lead.phone, VALUE_TYPE: 'WORK' }], SOURCE_ID: 'WEB', ...utm },
      params,
    });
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
        CONTACT_ID: contactId,
        SOURCE_ID: 'WEB',
        COMMENTS: comments,
        ...utm,
      },
      params,
    });
  } catch (e) {
    log.error('bitrix: копия заявки не отправлена, заявка сохранена в админке', e, { source: lead.source });
  }
}
