/**
 * Запись регистрации в раздел «Регистрации» (таблица registrations) с лимитом по IP и защитой от дублей.
 * Общая для формы azgroup.kz/register (routes/registrations.ts) и анкеты конгресса ITECX (routes/itecx.ts).
 */
import { and, count, eq, gt, isNull, sql } from 'drizzle-orm';
import { db, schema } from '../db/client.js';

export const REG_LIMIT = 20;
export const REG_WINDOW_MINUTES = 10;
const DEDUPE_MINUTES = 10;

export type NewRegistration = Omit<typeof schema.registrations.$inferInsert, 'ipHash' | 'receiptTokenHash'>;

/**
 * Не больше REG_LIMIT регистраций с одного IP за REG_WINDOW_MINUTES; повтор той же регистрации (телефон, ФИО,
 * программа и дата) за 10 минут не создаёт дубль, а возвращает её номер. null — превышен лимит.
 */
export async function saveRegistration(reg: NewRegistration, receiptTokenHash: string, ipHash: string): Promise<number | null> {
  const t = schema.registrations;
  return db().transaction(async tx => {
    // Замок по IP (лимит) и по телефону (дубли с разных адресов) — порядок всегда IP → телефон.
    await tx.execute(sql`select pg_advisory_xact_lock(2, hashtext(${ipHash}))`);
    const [{ n }] = await tx.select({ n: count() }).from(t).where(and(
      eq(t.ipHash, ipHash),
      gt(t.createdAt, sql`now() - make_interval(mins => ${REG_WINDOW_MINUTES})`),
    ));
    if (n >= REG_LIMIT) return null;
    await tx.execute(sql`select pg_advisory_xact_lock(3, hashtext(${reg.phone}))`);
    const [dup] = await tx.select({ id: t.id }).from(t).where(and(
      eq(t.phone, reg.phone),
      eq(t.participantName, reg.participantName),
      reg.programId == null ? isNull(t.programId) : eq(t.programId, reg.programId),
      reg.eventId == null ? isNull(t.eventId) : eq(t.eventId, reg.eventId),
      eq(t.programName, reg.programName),
      gt(t.createdAt, sql`now() - make_interval(mins => ${DEDUPE_MINUTES})`),
    )).limit(1);
    if (dup) {
      // Повторная отправка — последнее принятое согласие (версия, время, трансграничная передача) переписывает прежнее.
      const consent = reg.consentVersion ? { consentVersion: reg.consentVersion, consentAt: reg.consentAt, crossBorderConsent: reg.crossBorderConsent } : {};
      await tx.update(t).set({ receiptTokenHash, ...consent }).where(eq(t.id, dup.id));
      return dup.id;
    }
    const [row] = await tx.insert(t).values({ ...reg, ipHash, receiptTokenHash }).returning({ id: t.id });
    return row.id;
  });
}
