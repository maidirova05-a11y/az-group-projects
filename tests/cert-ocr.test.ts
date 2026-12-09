import { describe, expect, it } from 'vitest';
import { findDates, judge, parseTsv } from '../server/lib/cert-ocr';

const TODAY = '2026-12-09';

describe('certificate OCR: dates', () => {
  it.each([
    ['выдан 12.03.2025', ['2025-03-12']],
    ['12/03/25', ['2025-03-12']],
    ['2025-03-12', ['2025-03-12']],
    ['14 марта 2025 г.', ['2025-03-14']],
    ['12–14 мая 2024 года', ['2024-05-14']],
    ['March 12, 2025', ['2025-03-12']],
    ['12th March 2025', ['2025-03-12']],
    ['2025 жылғы 12 наурыз', ['2025-03-12']],
    ['2025 ж. наурыздың 12-сі', ['2025-03-12']],
    ['2024 жылғы 5 казан', ['2024-10-05']], // OCR потерял «қ»
    ['желтоқсан 2024', ['2024-12-31']],
    ['May 2023', ['2023-05-31']],
    ['1O.O3.2O25', ['2025-03-10']], // буква O вместо нуля
  ])('%s', (text, dates) => expect(findDates(text).dates).toEqual(dates));

  it('impossible dates are flagged', () => {
    expect(findDates('31.02.2024')).toEqual({ dates: [], invalid: true });
    expect(findDates('12.05.1995').invalid).toBe(true);
  });
});

describe('certificate OCR: verdict', () => {
  const good = (t: string) => judge(t, 90, 20, TODAY);
  it('within 2 years / expired / boundary', () => {
    expect(good('14 марта 2025')).toMatchObject({ status: 'ok', date: '2025-03-14' });
    expect(good('08.12.2024')).toMatchObject({ status: 'expired' });
    expect(good('09.12.2024')).toMatchObject({ status: 'ok' });
  });
  it('takes the latest past date and ignores future ones', () => {
    expect(good('приказ 01.01.2020, соревнования 10.10.2025, действителен до 01.01.2030')).toMatchObject({ status: 'ok', date: '2025-10-10' });
    expect(good('дата 01.01.2030')).toMatchObject({ status: 'bad_date', date: null });
    expect(good('дата 31.02.2025')).toMatchObject({ status: 'bad_date' });
  });
  it('no date / low quality / needs review', () => {
    expect(good('Сертификат участника соревнований')).toMatchObject({ status: 'no_date' });
    expect(judge('— --- ee', 20, 2, TODAY)).toMatchObject({ status: 'low_quality' });
    expect(judge('14 марта 2025', 30, 3, TODAY)).toMatchObject({ status: 'review', date: '2025-03-14' });
  });
  it('parses Tesseract TSV', () => {
    const head = 'level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext';
    const w = (line: number, n: number, conf: number, t: string) => `5\t1\t1\t1\t${line}\t${n}\t0\t0\t0\t0\t${conf}\t${t}`;
    const out = parseTsv([head, '1\t1\t0\t0\t0\t0\t0\t0\t0\t0\t-1\t', w(1, 1, 96, 'СЕРТИФИКАТ'), w(2, 1, 90, '14'), w(2, 2, 80, 'марта'), w(2, 3, 70, '2025')].join('\n'));
    expect(out).toEqual({ text: 'СЕРТИФИКАТ\n14 марта 2025', confidence: 84, words: 4 });
  });
});
