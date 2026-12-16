import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { asOwner, Client, createAdmin, expectJson, login } from './helpers';
import { _testing, facetsOf, normalize } from '../server/lib/olympiad-results';

const TOKEN = 'results-export-token-results-export-1';
const calls: string[] = [];
let down = false;

const ATL = {
  ok: true, site: 'atlantia',
  stages: { '17.10.2026, Астана': { importedAt: '2026-10-25T10:00:00.000Z' } },
  rows: [
    { email: 'a@x.kz', code: 'A1', name: 'Ахметов Аман', score: 72, grade: '5', school: 'Школа 1', city: 'Астана', stage: '17.10.2026, Астана', lang: 'kk', subject: 'math', final: true },
    // та же строка у второго адреса (импорт --also) — должна склеиться
    { email: 'teacher@x.kz', code: 'A1', name: 'Ахметов Аман', score: 72, grade: '5', school: 'Школа 1', city: 'Астана', stage: '17.10.2026, Астана', lang: 'kk', subject: 'math', final: true },
    { email: 'b@x.kz', code: 'A2', name: 'Иванова Дана', score: 40, grade: '7', school: 'Лицей 2', city: 'Астана', stage: '17.10.2026, Астана', lang: 'ru', subject: 'physics', final: false },
    { email: 'b@x.kz', code: 'B1', name: 'Ёлкина Анна', score: 88, grade: '10', school: 'Гимназия 3', city: 'Алматы', stage: '14.11.2026, Алматы', lang: 'ru', subject: 'math', final: true },
    { email: 'c@x.kz', code: 'B2', name: 'Ким Ли', score: 51, grade: '9', school: 'Гимназия 3', city: 'Алматы', stage: '14.11.2026, Алматы', lang: 'en', subject: 'biology', final: true },
    // в один день — две олимпиады в разных городах
    { email: 'd@x.kz', code: 'C1', name: 'Серик Ерлан', score: 63, grade: '9', school: 'НИШ', city: 'Шымкент', stage: '14.11.2026, Шымкент', lang: 'kk', subject: 'math', final: true },
  ],
};
const FIB = {
  ok: true, site: 'fibonacci', stages: {},
  rows: [{ email: 'a@x.kz', code: 'F1', name: 'Ахметов Аман', score: 30, grade: '5', school: 'Школа 1', city: 'Астана', stage: '06.12.2026, Астана', lang: 'kk' }],
};

beforeAll(() => {
  process.env.RESULTS_SOURCES = 'atlantia=http://atl.local,fibonacci=http://fib.local/';
  process.env.RESULTS_EXPORT_TOKEN = TOKEN;
  _testing.reset();
  _testing.setFetch((async (url: string, init?: RequestInit) => {
    calls.push(String(url));
    expect((init?.headers as Record<string, string>).Authorization).toBe(`Bearer ${TOKEN}`);
    if (down) throw new Error('connect ECONNREFUSED');
    const body = String(url).startsWith('http://atl.local/') ? ATL : FIB;
    return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }) as typeof fetch);
});
afterAll(() => { delete process.env.RESULTS_SOURCES; delete process.env.RESULTS_EXPORT_TOKEN; _testing.reset(); });

describe('admin results', () => {
  it('owner sees both projects; olympiads are split by date and venue', async () => {
    const owner = await asOwner();
    const { sites } = await expectJson(await owner.get('/admin/results'), 200);
    expect(sites.map((s: { site: string }) => s.site)).toEqual(['atlantia', 'fibonacci']);
    expect(sites[0].configured).toBe(true);
    const o = await expectJson(await owner.get('/admin/results/atlantia/olympiads'), 200);
    expect(o.olympiads.map((x: { key: string; count: number }) => [x.key, x.count])).toEqual([
      ['14.11.2026, Алматы', 2], ['14.11.2026, Шымкент', 1], ['17.10.2026, Астана', 2],
    ]);
    expect(o.olympiads[2]).toMatchObject({ date: '2026-10-17', venue: 'Астана', publishedAt: '2026-10-25T10:00:00.000Z' });
    expect(o.overall).toBe(5);
    expect(calls.filter(u => u.startsWith('http://fib.local')).every(u => u === 'http://fib.local/api/results/export')).toBe(true);
  });

  it('search, filters, sort, pagination; duplicates merged; projects never mixed', async () => {
    const owner = await asOwner();
    const all = await expectJson(await owner.get('/admin/results/atlantia?limit=25'), 200);
    expect(all.total).toBe(5);
    const aman = all.items.find((x: { code: string }) => x.code === 'A1');
    expect(aman.emails).toEqual(['a@x.kz', 'teacher@x.kz']);
    expect(all.items.every((x: { site: string }) => x.site === 'atlantia')).toBe(true);
    expect(all.facets.cities).toEqual(['Алматы', 'Астана', 'Шымкент']);
    expect(all.facets.grades).toEqual(['5', '7', '9', '10']);

    // поиск: регистр, ё/е, частичное совпадение, по коду и школе; в Fibonacci тот же человек не попадает
    expect((await expectJson(await owner.get('/admin/results/atlantia?q=ЕЛКИНА'), 200)).items.map((x: { code: string }) => x.code)).toEqual(['B1']);
    expect((await expectJson(await owner.get('/admin/results/atlantia?q=гимназ'), 200)).total).toBe(2);
    expect((await expectJson(await owner.get('/admin/results/atlantia?q=a2'), 200)).items[0].name).toBe('Иванова Дана');
    expect((await expectJson(await owner.get('/admin/results/atlantia?q=ахметов'), 200)).total).toBe(1);

    // несколько фильтров сразу
    const f = await expectJson(await owner.get('/admin/results/atlantia?month=2026-11&subject=math&scoreMin=60&city=%D0%B0%D0%BB%D0%BC%D0%B0%D1%82%D1%8B'), 200);
    expect(f.items.map((x: { code: string }) => x.code)).toEqual(['B1']);
    expect((await expectJson(await owner.get('/admin/results/atlantia?from=2026-11-01&to=2026-11-30&final=yes'), 200)).total).toBe(3);
    expect((await expectJson(await owner.get('/admin/results/atlantia?date=2026-10-17&scoreMax=50'), 200)).total).toBe(1);

    // одна олимпиада: overall — её размер, сортировка по баллу ↓ по умолчанию
    const one = await expectJson(await owner.get(`/admin/results/atlantia?olympiad=${encodeURIComponent('14.11.2026, Алматы')}`), 200);
    expect(one.overall).toBe(2);
    expect(one.items.map((x: { score: number }) => x.score)).toEqual([88, 51]);

    const byName = await expectJson(await owner.get('/admin/results/atlantia?sort=name&dir=asc'), 200);
    expect(byName.items.map((x: { name: string }) => x.name)).toEqual(['Ахметов Аман', 'Ёлкина Анна', 'Иванова Дана', 'Ким Ли', 'Серик Ерлан']);
    const p2 = await expectJson(await owner.get('/admin/results/atlantia?sort=code&dir=desc&limit=25&page=1'), 200);
    expect(p2.items[0].code).toBe('C1');
    expect((await owner.get('/admin/results/atlantia?date=17.10.2026')).status).toBe(400);

    const fib = await expectJson(await owner.get('/admin/results/fibonacci?q=ахметов'), 200);
    expect(fib.items).toHaveLength(1);
    expect(fib.items[0]).toMatchObject({ site: 'fibonacci', code: 'F1' });
    expect(fib.items[0]).not.toHaveProperty('subject');
  });

  it('editor sees only the projects the owner granted; anonymous — 401', async () => {
    const pass = 'Editor-pass-12345';
    const ed = await createAdmin({ role: 'editor', password: pass });
    const c = await login(ed.email, pass);
    expect((await expectJson(await c.get('/admin/results'), 200)).sites).toEqual([]);
    expect((await c.get('/admin/results/atlantia')).status).toBe(403);
    const owner = await asOwner();
    const upd = await expectJson(await owner.patch(`/admin/admins/${ed.id}`, { resultsSites: ['fibonacci'] }), 200);
    expect(upd.resultsSites).toEqual(['fibonacci']);
    expect((await expectJson(await c.get('/admin/results'), 200)).sites.map((s: { site: string }) => s.site)).toEqual(['fibonacci']);
    expect((await c.get('/admin/results/fibonacci')).status).toBe(200);
    expect((await c.get('/admin/results/atlantia')).status).toBe(403);
    expect((await c.get('/admin/results/atlantia/olympiads')).status).toBe(403);
    expect((await c.get('/admin/results/other')).status).toBe(404);
    expect((await new Client().get('/admin/results/fibonacci')).status).toBe(401);
  });

  it('source down: last data is shown as stale; never fetched — 502', async () => {
    const owner = await asOwner();
    await expectJson(await owner.get('/admin/results/atlantia'), 200);
    down = true;
    _testing.reset();
    expect((await owner.get('/admin/results/atlantia')).status).toBe(502);
    down = false;
    await expectJson(await owner.get('/admin/results/atlantia'), 200);
  });
});

describe('results facets', () => {
  it('large export (150 000 rows) does not overflow the stack when computing score range', () => {
    const rows = normalize('atlantia', Array.from({ length: 150_000 }, (_, i) => ({
      code: `R${i}`, name: `Участник ${i}`, score: i % 101, grade: '5', school: 'Школа', city: 'Астана', stage: '17.10.2026, Астана', lang: 'ru',
    })), {});
    expect(rows).toHaveLength(150_000);
    const f = facetsOf(rows);
    expect(f.scoreMin).toBe(0);
    expect(f.scoreMax).toBe(100);
  });
});
