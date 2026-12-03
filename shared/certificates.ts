/**
 * Проверка сертификатов и дипломов: общие правила для сайта (/verify), API и админки.
 * Номер приводится к единому виду (верхний регистр, без пробелов), ФИО публично показывается сокращённо (дети).
 */

export const CODE_RE = /^[0-9A-ZА-ЯЁ][0-9A-ZА-ЯЁ\-_/.]{2,39}$/;

/** «az-2026 0042» → «AZ-20260042»: регистр и пробелы значения не имеют. */
export const normalizeCode = (s: string) => s.toUpperCase().replace(/[\s ]+/g, '');

/** «Иванов Алихан Нурланович» → «Иванов А.» — публично фамилия и инициал имени. */
export function maskName(full: string): string {
  const [surname = '', first = ''] = full.trim().split(/\s+/);
  return first ? `${surname} ${[...first][0]!.toUpperCase()}.` : surname;
}

export interface CertificateRow { code: string; holderName: string; program: string; result: string; issuedOn: string | null }

/** «21.03.2026» или «2026-03-21» → «2026-03-21»; пусто → null; иначе undefined (ошибка). */
function parseDate(s: string): string | null | undefined {
  if (!s) return null;
  let y: string, mo: string, d: string;
  const a = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  const b = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(s);
  if (a) [, y, mo, d] = a as unknown as string[];
  else if (b) { y = b[3]!; mo = b[2]!.padStart(2, '0'); d = b[1]!.padStart(2, '0'); } else return undefined;
  const iso = `${y}-${mo}-${d}`;
  const t = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(t.getTime()) || t.toISOString().slice(0, 10) !== iso ? undefined : iso;
}

/**
 * Разбор вставленного из Excel/CSV текста: «номер ; ФИО ; программа ; результат ; дата» (разделитель — «;» или Tab),
 * по строке на сертификат. Первая строка-заголовок («номер», «код») пропускается.
 */
export function parseCertificateText(text: string): { rows: CertificateRow[]; errors: string[] } {
  const rows: CertificateRow[] = [];
  const errors: string[] = [];
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    if (!line) return;
    const cells = line.split(/[;\t]/).map(c => c.trim().replace(/^"|"$/g, ''));
    if (i === 0 && /^(№|номер|код|code|number)/i.test(cells[0] ?? '')) return;
    const [code = '', holderName = '', program = '', result = '', date = ''] = cells;
    const norm = normalizeCode(code);
    const issuedOn = parseDate(date);
    if (!CODE_RE.test(norm)) errors.push(`Строка ${i + 1}: некорректный номер «${code}»`);
    else if (!holderName) errors.push(`Строка ${i + 1}: нет ФИО`);
    else if (!program) errors.push(`Строка ${i + 1}: нет программы`);
    else if (issuedOn === undefined) errors.push(`Строка ${i + 1}: дата «${date}» — нужен формат ДД.ММ.ГГГГ`);
    else rows.push({ code: norm, holderName, program, result, issuedOn });
  });
  return { rows, errors };
}
