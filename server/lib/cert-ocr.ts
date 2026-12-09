/**
 * Автопроверка сертификатов команд (OCR) — подсказка администратору, а не решение.
 *
 * Распознаёт текст программой Tesseract на нашем же сервере (данные не уходят за пределы РК, сторонние
 * сервисы не нужны), находит даты на русском, казахском и английском, проверяет срок CERT_MAX_AGE_YEARS
 * и качество снимка. PDF переводится в картинку (первая страница) программой pdftoppm из poppler-utils.
 *
 * Если программ на сервере нет, сайт работает как раньше: проверка просто не выполняется (ocr_status = null),
 * а как только их установят, фоновый обход (каждые 10 минут и при запуске) проверит накопившиеся файлы.
 * Отключить: OCR_DISABLED=1. Одновременно идёт не больше OCR_CONCURRENCY проверок (по умолчанию 1).
 */
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { and, eq, gt, isNull, sql } from 'drizzle-orm';
import { db, schema } from '../db/client.js';
import { CERT_MAX_AGE_YEARS, type CertOcrStatus } from '../../shared/schemas.js';

const { teamCertificates: tc } = schema;

// ---------- Разбор текста (чистые функции, покрыты тестами) ----------

/** Казахские и «похожие» буквы → русские, ё → е: OCR часто теряет қ, ә, і и т. п. */
function fold(s: string): string {
  return s.toLowerCase()
    .replace(/[қ]/g, 'к').replace(/[ә]/g, 'а').replace(/[ғ]/g, 'г').replace(/[үұ]/g, 'у').replace(/[ө]/g, 'о')
    .replace(/[ң]/g, 'н').replace(/[һ]/g, 'х').replace(/і/g, 'и').replace(/ё/g, 'е')
    // цифры, которые OCR путает с буквами: между цифрами и внутри «12.О3.2О25»
    .replace(/(?<![\p{L}])[\doоilз|]{1,4}(?:[./-][\doоilз|]{1,4}){2}(?![\p{L}])/gu, m => (/\d/.test(m) ? m.replace(/[oо]/g, '0').replace(/[il|]/g, '1').replace(/з/g, '3') : m))
    .replace(/(?<=\d)[oо](?=\d)/g, '0').replace(/(?<=\d)[il|](?=\d)/g, '1').replace(/(?<=\d)з(?=\d)/g, '3');
}

/** Основы названий месяцев (после fold) → номер месяца. */
const MONTHS: [RegExp, number][] = [
  [/^(январ|кантар|jan)/, 1], [/^(феврал|акпан|feb)/, 2], [/^(март|наурыз|mar)/, 3], [/^(апрел|сауир|apr)/, 4],
  [/^(ма[йяе]\b|мая|мамыр|may)/, 5], [/^(июн|маусым|jun)/, 6], [/^(июл|шилде|jul)/, 7], [/^(август|тамыз|aug)/, 8],
  [/^(сентябр|кыркуйек|sep)/, 9], [/^(октябр|казан|oct)/, 10], [/^(ноябр|караша|nov)/, 11], [/^(декабр|желтоксан|dec)/, 12],
];
const MONTH_WORD = '(январ\\S*|феврал\\S*|март\\S*|апрел\\S*|ма[йяе]|мая|июн\\S*|июл\\S*|август\\S*|сентябр\\S*|октябр\\S*|ноябр\\S*|декабр\\S*|'
  + 'кантар\\S*|акпан\\S*|наурыз\\S*|сауир\\S*|мамыр\\S*|маусым\\S*|шилде\\S*|тамыз\\S*|кыркуйек\\S*|казан\\S*|караша\\S*|желтоксан\\S*|'
  + 'jan\\S*|feb\\S*|mar\\S*|apr\\S*|may|jun\\S*|jul\\S*|aug\\S*|sep\\S*|oct\\S*|nov\\S*|dec\\S*)';

const monthOf = (w: string) => MONTHS.find(([re]) => re.test(w))?.[1] ?? 0;
const pad = (n: number) => String(n).padStart(2, '0');

export interface FoundDates {
  /** Корректные даты (ГГГГ-ММ-ДД), по возрастанию, без повторов. */
  dates: string[];
  /** Найдено что-то похожее на дату, но такой даты не бывает (31.02, 1995 год и т. п.). */
  invalid: boolean;
}

/** Ищет даты в тексте. Месяц без числа («март 2025») — последний день месяца, если полных дат нет. */
export function findDates(raw: string): FoundDates {
  const text = fold(raw.replace(/\s+/g, ' '));
  const full = new Set<string>();
  let invalid = false;
  const add = (y: number, m: number, d: number, into: Set<string>) => {
    if (y < 100) y += 2000;
    const dt = new Date(Date.UTC(y, m - 1, d));
    const ok = m >= 1 && m <= 12 && d >= 1 && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d && y >= 2000 && y <= 2100;
    if (ok) into.add(`${y}-${pad(m)}-${pad(d)}`); else invalid = true;
  };
  const M = MONTH_WORD;
  const D = '(\\d{1,2})(?:\\s*[-–—]\\s*(\\d{1,2}))?'; // «12» или «12–14» (берём последний день)
  for (const m of text.matchAll(/(?<![\d.])(\d{1,2})\s*[./-]\s*(\d{1,2})\s*[./-]\s*(\d{4}|\d{2})(?![\d])/g)) add(+m[3]!, +m[2]!, +m[1]!, full);
  for (const m of text.matchAll(/(?<!\d)(\d{4})\s*[-./]\s*(\d{1,2})\s*[-./]\s*(\d{1,2})(?!\d)/g)) add(+m[1]!, +m[2]!, +m[3]!, full);
  for (const m of text.matchAll(new RegExp(`(?<!\\d)${D}\\s*(?:-?(?:го|ое|th|st|nd|rd))?\\s+${M}[\\s,.]*(\\d{4})(?!\\d)`, 'g'))) {
    add(+m[4]!, monthOf(m[3]!), +(m[2] ?? m[1])!, full);
  }
  for (const m of text.matchAll(new RegExp(`${M}\\s+${D}(?:st|nd|rd|th)?[\\s,.]+(\\d{4})(?!\\d)`, 'g'))) {
    add(+m[4]!, monthOf(m[1]!), +(m[3] ?? m[2])!, full);
  }
  // казахский порядок: «2025 жылғы 12 наурыз», «2025 ж. наурыздың 12-сі»
  const Y = '(?<!\\d)(\\d{4})\\s*(?:ж\\.?|жыл\\S*)?\\s*';
  for (const m of text.matchAll(new RegExp(`${Y}${D}\\s+${M}`, 'g'))) add(+m[1]!, monthOf(m[4]!), +(m[3] ?? m[2])!, full);
  for (const m of text.matchAll(new RegExp(`${Y}${M}\\s+${D}(?!\\d)`, 'g'))) add(+m[1]!, monthOf(m[2]!), +(m[4] ?? m[3])!, full);
  if (!full.size) {
    const months = new Set<string>();
    for (const m of text.matchAll(new RegExp(`${M}[\\s,.]*(\\d{4})(?!\\d)`, 'g'))) {
      const y = +m[2]!, mo = monthOf(m[1]!);
      if (mo && y >= 2000 && y <= 2100) months.add(`${y}-${pad(mo)}-${pad(new Date(Date.UTC(y, mo, 0)).getUTCDate())}`);
    }
    return { dates: [...months].sort(), invalid };
  }
  return { dates: [...full].sort(), invalid };
}

export interface OcrVerdict { status: CertOcrStatus; date: string | null; dates: string[] }

/** Минимум уверенно прочитанного текста, чтобы считать снимок читаемым. */
const MIN_WORDS = 6;
const MIN_CONFIDENCE = 55;

/**
 * Решение по распознанному тексту. today — ГГГГ-ММ-ДД (по Астане).
 *  - нет текста или он нечитаемый и даты нет → low_quality;
 *  - даты нет → no_date; только невозможные/будущие даты → bad_date;
 *  - дата есть, но снимок плохой → review (дата могла прочитаться неверно);
 *  - иначе ok или expired по самой поздней дате не позже сегодняшней.
 */
export function judge(text: string, confidence: number | null, words: number, today: string): OcrVerdict {
  const { dates, invalid } = findDates(text);
  const poor = words < MIN_WORDS || (confidence ?? 0) < MIN_CONFIDENCE;
  const past = dates.filter(d => d <= today);
  if (!dates.length) return { status: poor ? 'low_quality' : invalid ? 'bad_date' : 'no_date', date: null, dates };
  if (!past.length) return { status: 'bad_date', date: null, dates };
  const date = past[past.length - 1]!;
  if (poor) return { status: 'review', date, dates };
  const [y, m, d] = today.split('-').map(Number) as [number, number, number];
  const cutoff = `${y - CERT_MAX_AGE_YEARS}-${pad(m)}-${pad(d)}`;
  return { status: date >= cutoff ? 'ok' : 'expired', date, dates };
}

export interface OcrRead { text: string; confidence: number | null; words: number; textLayer: boolean }

/** TSV Tesseract → текст по строкам и средняя уверенность слов. */
export function parseTsv(tsv: string): Omit<OcrRead, 'textLayer'> {
  const lines = new Map<string, string[]>();
  let sum = 0, n = 0;
  for (const row of tsv.split('\n').slice(1)) {
    const c = row.split('\t');
    if (c.length < 12 || c[0] !== '5') continue;
    const word = c.slice(11).join('\t').trim();
    const conf = Number(c[10]);
    if (!word || conf < 0) continue;
    const key = `${c[1]}.${c[2]}.${c[3]}.${c[4]}`;
    (lines.get(key) ?? lines.set(key, []).get(key)!).push(word);
    if (/[\p{L}\p{N}]{2,}/u.test(word)) { sum += conf; n++; }
  }
  return { text: [...lines.values()].map(w => w.join(' ')).join('\n'), confidence: n ? Math.round(sum / n) : null, words: n };
}

// ---------- Запуск программ ----------

const run = (cmd: string, args: string[], timeout = 90_000) => new Promise<string>((resolve, reject) => {
  execFile(cmd, args, { timeout, maxBuffer: 20 * 1024 * 1024, env: { ...process.env, OMP_THREAD_LIMIT: '1' } }, (err, stdout) => {
    if (err) reject(err); else resolve(stdout);
  });
});

let langs: string | null | undefined; // undefined — не проверяли, null — Tesseract нет
let langsAt = 0;
/** Языки Tesseract, которые есть на сервере (rus+kaz+eng), или null, если программы нет. Проверка раз в 10 минут. */
async function tesseractLangs(): Promise<string | null> {
  if (langs !== undefined && Date.now() - langsAt < 600_000) return langs;
  langsAt = Date.now();
  try {
    const out = await run('tesseract', ['--list-langs'], 10_000);
    const have = ['rus', 'kaz', 'eng'].filter(l => new RegExp(`^${l}$`, 'm').test(out));
    langs = have.length ? have.join('+') : null;
  } catch { langs = null; }
  if (!langs) console.warn('[cert-ocr] Tesseract не найден — автопроверка сертификатов не выполняется');
  return langs;
}

/** Распознаёт файл (JPG/PNG или первую страницу PDF). null — OCR на сервере не установлен. */
async function recognize(data: Buffer, mime: string): Promise<OcrRead | null> {
  const lang = await tesseractLangs();
  if (!lang) return null;
  const dir = await mkdtemp(path.join(tmpdir(), 'cert-ocr-'));
  try {
    let image = path.join(dir, mime === 'image/png' ? 'in.png' : 'in.jpg');
    let textLayer = false;
    if (mime === 'application/pdf') {
      const pdf = path.join(dir, 'in.pdf');
      await writeFile(pdf, data);
      try { textLayer = (await run('pdftotext', ['-f', '1', '-l', '1', pdf, '-'], 30_000)).replace(/\s/g, '').length >= 40; } catch { /* нет текста */ }
      try { await run('pdftoppm', ['-r', '200', '-png', '-f', '1', '-l', '1', '-singlefile', pdf, path.join(dir, 'page')], 60_000); } catch (e) {
        if ((e as NodeJS.ErrnoException).code === 'ENOENT') { console.warn('[cert-ocr] pdftoppm не найден — PDF не проверяются'); return null; }
        return { text: '', confidence: null, words: 0, textLayer }; // битый PDF — «низкое качество»
      }
      image = path.join(dir, 'page.png');
    } else {
      await writeFile(image, data);
    }
    try { await readFile(image); } catch { return { text: '', confidence: null, words: 0, textLayer }; }
    let tsv = '';
    try { tsv = await run('tesseract', [image, 'stdout', '-l', lang, '--psm', '3', 'tsv']); } catch { /* нечитаемый файл */ }
    return { ...parseTsv(tsv), textLayer };
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

/** Сегодня по Астане (ГГГГ-ММ-ДД). */
const todayKz = () => new Date(Date.now() + 5 * 3600_000).toISOString().slice(0, 10);

// ---------- Очередь ----------

let reader: (data: Buffer, mime: string) => Promise<OcrRead | null> = recognize;
const queue: number[] = [];
const queued = new Set<number>();
let active = 0;
const enabled = () => process.env.OCR_DISABLED !== '1' && (!process.env.VITEST || reader !== recognize);
const limit = () => Math.max(1, Math.min(4, Number(process.env.OCR_CONCURRENCY) || 1));
let idle: (() => void)[] = [];

/** Поставить сертификат в очередь проверки (после сохранения файла). Ошибки не мешают загрузке. */
export function enqueueOcr(id: number): void {
  if (!enabled() || queued.has(id)) return;
  queued.add(id); queue.push(id);
  pump();
}

function pump() {
  while (active < limit() && queue.length) {
    const id = queue.shift()!;
    active++;
    void checkOne(id).catch(e => console.error('[cert-ocr]', id, e)).finally(() => {
      active--; queued.delete(id);
      if (!active && !queue.length) { const w = idle; idle = []; w.forEach(f => f()); }
      pump();
    });
  }
}

/** Проверяет один сертификат и записывает результат. false — OCR на сервере не установлен (проверим позже). */
export async function checkOne(id: number): Promise<boolean> {
  const [row] = await db().select({ data: tc.data, mime: tc.mime }).from(tc).where(eq(tc.id, id));
  if (!row) return true;
  const read = await reader(row.data, row.mime);
  if (!read) return false;
  const v = judge(read.text, read.confidence, read.words, todayKz());
  await db().update(tc).set({
    ocrStatus: v.status, ocrDate: v.date, ocrDates: v.dates.slice(0, 20), ocrConfidence: read.confidence,
    ocrText: read.text.slice(0, 4000), ocrTextLayer: read.textLayer, ocrCheckedAt: new Date(),
  }).where(eq(tc.id, id));
  return true;
}

/** Непроверенные файлы за последние 60 дней — в очередь (после установки OCR или перезапуска). */
export async function sweepOcr(): Promise<void> {
  if (!enabled() || !(await (reader === recognize ? tesseractLangs() : Promise.resolve('test')))) return;
  const rows = await db().select({ id: tc.id }).from(tc)
    .where(and(isNull(tc.ocrStatus), gt(tc.createdAt, sql`now() - interval '60 days'`))).orderBy(tc.id).limit(100);
  rows.forEach(r => enqueueOcr(r.id));
}

/** Запуск фоновой проверки (server/prod.ts). */
export function startCertOcr(): void {
  if (process.env.OCR_DISABLED === '1') return;
  setTimeout(() => void sweepOcr().catch(e => console.error('[cert-ocr]', e)), 15_000).unref();
  setInterval(() => void sweepOcr().catch(e => console.error('[cert-ocr]', e)), 600_000).unref();
}

export const _testing = {
  setReader(fn: typeof reader | null) { reader = fn ?? recognize; },
  /** Дождаться, пока очередь опустеет. */
  idle: () => (active || queue.length ? new Promise<void>(r => idle.push(r)) : Promise.resolve()),
  recognize,
};
