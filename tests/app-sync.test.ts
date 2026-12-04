import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import postgres from 'postgres';
import { eq, like } from 'drizzle-orm';
import { syncAppLeads } from '../server/lib/app-sync';
import { db, schema } from '../server/db/client';
import { asEditor, expectJson } from './helpers';

// «База приложения» — схема app_fake в тестовой базе с минимальными таблицами Django-приложения.
const app = postgres(process.env.TEST_DATABASE_URL!, { max: 1, onnotice: () => {}, connection: { search_path: 'app_fake' } });

beforeAll(async () => {
  await app.unsafe(`
    drop schema if exists app_fake cascade; create schema app_fake;
    create table app_fake.core_project (id bigint primary key, name text);
    create table app_fake.core_event (id bigint primary key, title text);
    create table app_fake.core_application (id bigint primary key, status text, contact_email text, phone text, comment text,
      created_at timestamptz, event_id bigint, project_id bigint, city text, full_name text, organization text, birth_date date);
    create table app_fake.core_opportunityapplication (id bigint primary key, type text, organization_name text, contact_name text,
      phone text, email text, comment text, status text, created_at timestamptz, event_id bigint);
    insert into app_fake.core_project values (1, 'Fibonacci');
    insert into app_fake.core_event values (5, 'Отборочный тур');
    insert into app_fake.core_application values
      (1, 'new', 'a@x.kz', '+7 701 000 00 01', 'Хочу участвовать', '2026-11-01T10:00:00Z', 5, 1, 'Астана', 'Иванов Алихан', 'Школа 1', '2014-01-01'),
      (2, 'new', 'b@x.kz', '', '', '2026-11-02T10:00:00Z', null, 1, '', '', '', null);
    insert into app_fake.core_opportunityapplication values (1, 'school', 'НИШ', 'Петрова Анна', '+7 702 000 00 02', 'c@x.kz', '', 'new', '2026-11-03T10:00:00Z', null);
  `);
  await db().delete(schema.leads).where(eq(schema.leads.source, 'app'));
  await db().delete(schema.appSync);
});
afterAll(async () => { await app.unsafe('drop schema if exists app_fake cascade'); await app.end(); });

describe('app-sync', () => {
  it('imports new app applications once and shows them in admin leads', async () => {
    expect(await syncAppLeads(app)).toBe(3);
    expect(await syncAppLeads(app)).toBe(0);
    await app.unsafe(`insert into app_fake.core_application (id, phone, full_name, created_at) values (3, '+7 703 000 00 03', 'Сидоров', now())`);
    expect(await syncAppLeads(app)).toBe(1);

    const rows = await db().select().from(schema.leads).where(like(schema.leads.externalId, 'application:%'));
    const first = rows.find(r => r.externalId === 'application:1')!;
    expect(first).toMatchObject({ name: 'Иванов Алихан', topic: 'Приложение · Fibonacci · Отборочный тур', source: 'app', status: 'new' });
    expect(first.message).toContain('Город: Астана');
    expect(first.message).not.toContain('2014'); // дата рождения не копируется
    expect(first.createdAt.toISOString()).toBe('2026-11-01T10:00:00.000Z');
    expect(rows.find(r => r.externalId === 'application:2')!.name).toBe('b@x.kz');

    const ed = await asEditor();
    const list = await expectJson<{ items: { source: string; name: string }[]; total: number }>(await ed.get('/admin/leads?source=app&limit=50'), 200);
    expect(list.total).toBe(4);
    expect(list.items.every(i => i.source === 'app')).toBe(true);
    expect(list.items.map(i => i.name)).toContain('Петрова Анна');
  });
});
