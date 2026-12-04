import { describe, expect, it } from 'vitest';
import { CODE_RE, maskName, normalizeCode, parseCertificateText } from '../shared/certificates';
import { renderSeoHtml } from '../server/lib/seo-html';
import { Client, asEditor, expectJson, uniq } from './helpers';

describe('shared/certificates', () => {
  it('normalizes codes and masks names', () => {
    expect(normalizeCode(' az-2026 0042 ')).toBe('AZ-20260042');
    expect(CODE_RE.test('AZ-2026-0042')).toBe(true);
    expect(CODE_RE.test('A')).toBe(false);
    expect(maskName('Иванов Алихан Нурланович')).toBe('Иванов А.');
    expect(maskName('Иванов')).toBe('Иванов');
  });
  it('parses pasted rows and reports errors', () => {
    const { rows, errors } = parseCertificateText('Номер;ФИО;Программа;Результат;Дата\nAZ-1;Иванов А;Fibonacci;Диплом I;21.03.2026\nAZ-2;Петров;Fibonacci;;31.02.2026\n!!;x;y');
    expect(rows).toEqual([{ code: 'AZ-1', holderName: 'Иванов А', program: 'Fibonacci', result: 'Диплом I', issuedOn: '2026-03-21' }]);
    expect(errors).toHaveLength(2);
  });
});

describe('certificates API', () => {
  it('imports as admin, checks publicly with masked name, requires auth for import', async () => {
    const code = `T-${uniq('c').toUpperCase()}`;
    const row = { code, holderName: 'Сидоров Рустем Маратович', program: 'Atlantia', result: 'Сертификат', issuedOn: '2026-05-01' };
    expect((await new Client().post('/admin/certificates/import', { rows: [row] })).status).toBe(401);
    const ed = await asEditor();
    expect((await expectJson<{ count: number }>(await ed.post('/admin/certificates/import', { rows: [row, row] }), 200)).count).toBe(1);
    const res = await expectJson<any>(await new Client().get(`/certificates/check?code=${encodeURIComponent(code.toLowerCase())}`), 200);
    expect(res).toEqual({ found: true, holder: 'Сидоров Р.', program: 'Atlantia', result: 'Сертификат', issuedOn: '2026-05-01' });
    expect(JSON.stringify(res)).not.toContain('Маратович');
    expect(await expectJson<any>(await new Client().get('/certificates/check?code=NOPE-0000'), 200)).toEqual({ found: false });
  });
});

describe('seo-html', () => {
  it('substitutes head tags and adds a crawler snapshot without leaking replacement tokens', async () => {
    const tpl = '<html lang="ru"><head><title>x</title><meta name="description" content="d" /></head><body><div id="root"></div></body></html>';
    const html = await renderSeoHtml(tpl, '/kk/faq', '');
    expect(html).toContain('<html lang="kk"');
    expect(html).toContain('rel="canonical" href="https://www.azgroup.kz/kk/faq"');
    expect(html).not.toMatch(/\$[12]/);
    expect(html).toMatch(/<div id="root"><div style=[^>]*><main><h1>/);
    expect(await renderSeoHtml(tpl, '/nope', '')).toBe(tpl);
  });
});

describe('renderPage status', () => {
  const tpl = '<html lang="ru"><head><title>x</title><meta name="robots" content="index, follow" /></head><body><div id="root"></div></body></html>';
  it('404 + noindex for unknown paths and missing projects, 200 for sections', async () => {
    const { renderPage } = await import('../server/lib/seo-html');
    const unknown = await renderPage(tpl, '/no-such-page', '');
    expect(unknown.status).toBe(404);
    expect(unknown.html).toContain('content="noindex, follow"');
    expect((await renderPage(tpl, '/projects/no-such-project', '')).status).toBe(404);
    const ok = await renderPage(tpl, '/en/events', '');
    expect(ok.status).toBe(200);
    expect(ok.html).not.toContain('noindex');
    expect((await renderPage(tpl, '/projects/fibonacci', '')).status).toBe(200);
  });
});
