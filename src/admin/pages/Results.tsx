/**
 * «Результаты олимпиад»: Atlantia и Fibonacci — отдельно, внутри проекта — по олимпиадам (дата + город),
 * «Вся история» — все олимпиады проекта сразу. Поиск, фильтры, сортировка и страницы — на сервере
 * (GET /api/admin/results/:site). Данные читаются с сайтов олимпиад, здесь ничего не меняется.
 * Состояние — в адресе (?site=&olympiad=&q=&…), ссылку можно переслать коллеге с тем же доступом.
 */
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, RefreshCw, RotateCcw, SlidersHorizontal } from 'lucide-react';
import type { OlympiadSite } from '@shared/schemas';
import {
  RESULT_LANG_LABELS, RESULT_PAGE_SIZES, RESULT_SUBJECT_LABELS,
  type ResultDTO, type ResultOlympiadDTO, type ResultsPage, type ResultsSiteInfo, type ResultSort,
} from '@shared/results';
import { api } from '../api';
import { useAdminRoute } from '../router';
import {
  Badge, Button, DataTable, Drawer, EmptyState, Field, IconButton, Input, PageHeader, Pagination, Panel, SearchInput, Segmented, Select, Toolbar,
  type Column,
} from '../ui';
import { almatyExact } from './ops/format';
import './ops/ops.css';

const FILTERS = ['year', 'month', 'date', 'from', 'to', 'city', 'school', 'grade', 'subject', 'lang', 'final', 'scoreMin', 'scoreMax'] as const;
const ruDate = (iso: string | null) => (iso ? iso.split('-').reverse().join('.') : '—');
const MONTHS = ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь'];
const monthLabel = (ym: string) => `${MONTHS[Number(ym.slice(5, 7)) - 1] ?? ym.slice(5, 7)} ${ym.slice(0, 4)}`;
const records = (n: number) => {
  const d = n % 10, h = n % 100;
  return `${n} ${d === 1 && h !== 11 ? 'запись' : d >= 2 && d <= 4 && (h < 12 || h > 14) ? 'записи' : 'записей'}`;
};
const subjectLabel = (s?: string) => (s ? RESULT_SUBJECT_LABELS[s] ?? s : '—');
const langLabel = (s: string) => RESULT_LANG_LABELS[s] ?? (s || '—');
const olympiadLabel = (o: { date: string | null; venue: string; key?: string; olympiad?: string }) => (o.date ? `${ruDate(o.date)}${o.venue ? `, ${o.venue}` : ''}` : o.key || o.olympiad || 'без даты');

export default function ResultsPage() {
  const { query: qs, setQuery } = useAdminRoute();
  const [sites, setSites] = useState<ResultsSiteInfo[] | null>(null);
  const [sitesError, setSitesError] = useState<string | null>(null);
  useEffect(() => {
    api.get<{ sites: ResultsSiteInfo[] }>('/admin/results').then(r => setSites(r.sites)).catch(e => setSitesError(e instanceof Error ? e.message : 'Ошибка'));
  }, []);

  const site = (sites?.find(s => s.site === qs.get('site'))?.site ?? sites?.[0]?.site) as OlympiadSite | undefined;

  if (sitesError) return <><PageHeader title="Результаты олимпиад" /><Panel><p className="notice notice-error">{sitesError}</p></Panel></>;
  if (!sites) return <PageHeader title="Результаты олимпиад" description="Загрузка…" />;
  if (!sites.length || !site) {
    return (
      <>
        <PageHeader title="Результаты олимпиад" />
        <Panel><EmptyState title="Нет доступа" text="Владелец может открыть доступ к результатам Atlantia и/или Fibonacci в разделе «Администраторы»." /></Panel>
      </>
    );
  }
  const info = sites.find(s => s.site === site)!;
  return (
    <>
      <PageHeader
        title="Результаты олимпиад"
        description="Результаты с сайтов олимпиад: проекты не смешиваются, внутри проекта — отдельная таблица на каждую олимпиаду. Новые результаты появляются здесь сами после загрузки на сайт олимпиады."
      />
      {sites.length > 1 && (
        <div className="res-sites">
          <Segmented label="Проект" value={site} options={sites.map(s => ({ value: s.site, label: s.label }))}
            onChange={v => setQuery(Object.fromEntries([['site', v], ['olympiad', null], ['page', null], ['sort', null], ['dir', null], ...FILTERS.map(f => [f, null])]))} />
        </div>
      )}
      {!info.configured
        ? <Panel><EmptyState title="Подключение не настроено" text="На сервере не заданы RESULTS_SOURCES и RESULTS_EXPORT_TOKEN — см. docs/HOSTER-KZ.md, раздел «Результаты олимпиад»." /></Panel>
        : <SiteResults key={site} site={site} label={info.label} />}
    </>
  );
}

function SiteResults({ site, label }: { site: OlympiadSite; label: string }) {
  const { query: qs, setQuery } = useAdminRoute();
  const [olys, setOlys] = useState<{ olympiads: ResultOlympiadDTO[]; overall: number } | null>(null);
  const [olysError, setOlysError] = useState<string | null>(null);
  const [data, setData] = useState<ResultsPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<ResultDTO | null>(null);
  const [showFilters, setShowFilters] = useState(() => FILTERS.some(f => qs.get(f)));
  const [tick, setTick] = useState(0);

  const olympiad = qs.get('olympiad') ?? '';
  const sort = (qs.get('sort') ?? '') as ResultSort | '';
  const dir = qs.get('dir') ?? '';
  const limit = Number(qs.get('limit')) || 50;
  const page = Math.max(1, Number(qs.get('page')) || 1);

  useEffect(() => {
    setOlysError(null);
    api.get<{ olympiads: ResultOlympiadDTO[]; overall: number }>(`/admin/results/${site}/olympiads`)
      .then(setOlys).catch(e => setOlysError(e instanceof Error ? e.message : 'Не удалось загрузить олимпиады'));
  }, [site, tick]);

  const params = useMemo(() => {
    const p = new URLSearchParams();
    for (const k of ['olympiad', 'q', 'sort', 'dir', 'page', 'limit', ...FILTERS]) { const v = qs.get(k); if (v) p.set(k, v); }
    if (!p.get('limit')) p.set('limit', '50');
    return p.toString();
  }, [qs]);

  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true); setError(null);
    try { setData(await api.get<ResultsPage>(`/admin/results/${site}?${params}`, { signal })); } catch (e) {
      if (!signal?.aborted) setError(e instanceof Error ? e.message : 'Не удалось загрузить результаты');
    } finally { if (!signal?.aborted) setLoading(false); }
  }, [site, params]);
  useEffect(() => { const c = new AbortController(); void load(c.signal); return () => c.abort(); }, [load, tick]);

  const f = data?.facets;
  const isAtlantia = site === 'atlantia';
  const activeFilters = FILTERS.filter(k => qs.get(k)).length + (qs.get('q') ? 1 : 0);
  const set = (patch: Record<string, string | number | null>) => setQuery({ ...patch, page: null });
  const current = olys?.olympiads.find(o => o.key === olympiad);

  const sortHeader = (key: ResultSort, title: string, align?: 'right') => {
    const on = (sort || (olympiad ? 'score' : 'date')) === key;
    const defaultDir = key === 'name' || key === 'code' || key === 'city' || key === 'grade' ? 'asc' : 'desc';
    const curDir = on ? dir || defaultDir : null;
    const Icon = curDir === 'asc' ? ArrowUp : curDir === 'desc' ? ArrowDown : ArrowUpDown;
    return (
      <button type="button" className={`res-sort${on ? ' on' : ''}${align ? ' right' : ''}`} aria-label={`Сортировать: ${title}`}
        aria-sort={curDir === 'asc' ? 'ascending' : curDir === 'desc' ? 'descending' : undefined}
        onClick={() => setQuery({ sort: key, dir: on ? (curDir === 'asc' ? 'desc' : 'asc') : defaultDir, page: null })}>
        {title}<Icon size={14} aria-hidden="true" />
      </button>
    );
  };

  const columns: Column<ResultDTO>[] = [
    { key: 'code', header: sortHeader('code', 'ID'), render: x => <span className="mono">{x.code || '—'}</span>, hideOnMobile: true },
    { key: 'name', header: sortHeader('name', 'ФИО'), primary: true, render: x => <span className="ops-name">{x.name}{!olympiad && <small>{olympiadLabel(x)}</small>}</span> },
    ...(!olympiad ? [{ key: 'date', header: sortHeader('date', 'Дата'), hideOnMobile: true, render: (x: ResultDTO) => ruDate(x.date) }] : []),
    ...(isAtlantia ? [{ key: 'subject', header: 'Предмет', render: (x: ResultDTO) => subjectLabel(x.subject) }] : []),
    { key: 'grade', header: sortHeader('grade', 'Класс'), render: x => x.grade || '—' },
    { key: 'school', header: 'Школа', hideOnMobile: true, render: x => x.school || <span className="muted">—</span> },
    { key: 'city', header: sortHeader('city', 'Город'), hideOnMobile: true, render: x => x.city || <span className="muted">—</span> },
    { key: 'score', header: sortHeader('score', 'Балл', 'right'), align: 'right', render: x => <b className="mono">{x.score}</b> },
    ...(isAtlantia ? [{ key: 'final', header: 'Мировой финал', render: (x: ResultDTO) => (x.final ? <Badge tone="success">прошёл</Badge> : <span className="muted">нет</span>) }] : []),
    { key: 'published', header: sortHeader('published', 'Опубликовано'), hideOnMobile: true, render: x => (x.publishedAt ? almatyExact(x.publishedAt).split(',')[0] : <span className="muted">—</span>) },
  ];

  return (
    <div className="res-layout">
      <nav className="res-olys" aria-label={`Олимпиады ${label}`}>
        <p className="ops-section-label">{label}: олимпиады</p>
        {olysError && <p className="notice notice-error">{olysError}</p>}
        <ul>
          <li>
            <button type="button" aria-current={!olympiad ? 'true' : undefined} onClick={() => setQuery({ olympiad: null, page: null, date: null })}>
              <b>Вся история</b><small>{olys ? records(olys.overall) : '…'}</small>
            </button>
          </li>
          {olys?.olympiads.map(o => (
            <li key={o.key}>
              <button type="button" aria-current={olympiad === o.key ? 'true' : undefined} onClick={() => setQuery({ olympiad: o.key, page: null })}>
                <b>{olympiadLabel(o)}</b>
                <small>{records(o.count)}{o.subjects.length > 1 ? ` · предметов: ${o.subjects.length}` : ''}</small>
              </button>
            </li>
          ))}
        </ul>
      </nav>

      <Panel>
        <div className="res-head">
          <div>
            <h2>{label} · {current ? olympiadLabel(current) : olympiad ? olympiad : 'вся история'}</h2>
            <p className="muted">
              Всего записей: <b>{data?.overall ?? '…'}</b>
              {activeFilters > 0 && <> · после фильтров: <b>{data?.total ?? '…'}</b></>}
              {current?.publishedAt && <> · опубликовано {almatyExact(current.publishedAt)}</>}
              {data?.stale && <span className="res-stale"> · сайт олимпиады сейчас не отвечает, показаны данные на {almatyExact(data.fetchedAt)}</span>}
            </p>
          </div>
          <IconButton icon={RefreshCw} label="Обновить" variant="ghost" loading={loading && !!data} onClick={() => setTick(t => t + 1)} />
        </div>
        <Toolbar>
          <SearchInput value={qs.get('q') ?? ''} onChange={v => set({ q: v || null })} label="Поиск по результатам"
            placeholder={olympiad ? 'ФИО, ID, школа, город, e-mail' : 'Поиск по всей истории: ФИО, ID, школа, город'} />
          <Button variant={showFilters ? 'outline' : 'ghost'} icon={SlidersHorizontal} onClick={() => setShowFilters(s => !s)} aria-expanded={showFilters}>
            Фильтры{activeFilters > 0 ? ` (${activeFilters})` : ''}
          </Button>
          {activeFilters > 0 && (
            <Button variant="ghost" icon={RotateCcw} onClick={() => setQuery(Object.fromEntries([['q', null], ['page', null], ...FILTERS.map(k => [k, null])]))}>Сбросить всё</Button>
          )}
        </Toolbar>
        {showFilters && f && (
          <div className="res-filters">
            {!olympiad && <>
              <FSelect label="Год" value={qs.get('year') ?? ''} onChange={v => set({ year: v })} options={f.years.map(y => ({ value: y, label: y }))} />
              <FSelect label="Месяц" value={qs.get('month') ?? ''} onChange={v => set({ month: v })} options={f.months.map(m => ({ value: m, label: monthLabel(m) }))} />
              <FSelect label="Дата" value={qs.get('date') ?? ''} onChange={v => set({ date: v })} options={f.dates.map(d => ({ value: d, label: ruDate(d) }))} />
              <Field label="С даты"><Input type="date" value={qs.get('from') ?? ''} onChange={e => set({ from: e.target.value || null })} /></Field>
              <Field label="По дату"><Input type="date" value={qs.get('to') ?? ''} onChange={e => set({ to: e.target.value || null })} /></Field>
            </>}
            <FSelect label="Город" value={qs.get('city') ?? ''} onChange={v => set({ city: v })} options={f.cities.map(v => ({ value: v, label: v }))} />
            <FSelect label="Школа" value={qs.get('school') ?? ''} onChange={v => set({ school: v })} options={f.schools.map(v => ({ value: v, label: v }))} />
            <FSelect label="Класс" value={qs.get('grade') ?? ''} onChange={v => set({ grade: v })} options={f.grades.map(v => ({ value: v, label: v }))} />
            {f.subjects.length > 0 && <FSelect label="Предмет" value={qs.get('subject') ?? ''} onChange={v => set({ subject: v })} options={f.subjects.map(v => ({ value: v, label: subjectLabel(v) }))} />}
            {f.langs.length > 0 && <FSelect label="Язык" value={qs.get('lang') ?? ''} onChange={v => set({ lang: v })} options={f.langs.map(v => ({ value: v, label: langLabel(v) }))} />}
            {isAtlantia && <FSelect label="Мировой финал" value={qs.get('final') ?? ''} onChange={v => set({ final: v })} options={[{ value: 'yes', label: 'прошёл' }, { value: 'no', label: 'не прошёл' }]} />}
            <ScoreRange min={f.scoreMin} max={f.scoreMax} from={qs.get('scoreMin') ?? ''} to={qs.get('scoreMax') ?? ''} onApply={(a, b) => set({ scoreMin: a, scoreMax: b })} />
          </div>
        )}
        <DataTable
          caption={`Результаты ${label}`}
          columns={columns}
          rows={data?.items ?? null}
          rowKey={x => x.id}
          loading={loading}
          error={error}
          onRetry={() => void load()}
          onRowClick={setOpen}
          empty={{ title: activeFilters ? 'Ничего не найдено' : 'Результатов нет', text: activeFilters ? 'Измените поиск или сбросьте фильтры.' : 'Результаты появятся после загрузки на сайт олимпиады.' }}
        />
        <div className="res-pager">
          <Pagination page={page} total={data?.total ?? 0} limit={limit} onChange={p => { setQuery({ page: p > 1 ? p : null }); window.scrollTo({ top: 0 }); }} />
          <label className="res-size">На странице
            <Select value={String(limit)} options={RESULT_PAGE_SIZES.map(n => ({ value: String(n), label: String(n) }))}
              onChange={e => set({ limit: e.target.value === '50' ? null : e.target.value })} aria-label="Записей на странице" />
          </label>
        </div>
      </Panel>
      {open && <ResultDrawer r={open} label={label} onClose={() => setOpen(null)} />}
    </div>
  );
}

function FSelect({ label, value, options, onChange }: { label: string; value: string; options: { value: string; label: string }[]; onChange: (v: string | null) => void }) {
  return (
    <Field label={label}>
      <Select value={value} placeholder="Все" options={options} onChange={e => onChange(e.target.value || null)} />
    </Field>
  );
}

/** Диапазон баллов: применяется по Enter или при уходе из поля. */
function ScoreRange({ min, max, from, to, onApply }: { min: number | null; max: number | null; from: string; to: string; onApply: (a: string | null, b: string | null) => void }) {
  const [a, setA] = useState(from);
  const [b, setB] = useState(to);
  useEffect(() => { setA(from); setB(to); }, [from, to]);
  const apply = () => { if (a.trim() !== from || b.trim() !== to) onApply(a.trim() || null, b.trim() || null); };
  return (
    <Field label={`Баллы${min != null ? ` (${min}–${max})` : ''}`}>
      <div className="res-range">
        <Input inputMode="decimal" placeholder="от" value={a} onChange={e => setA(e.target.value)} onBlur={apply} onKeyDown={e => { if (e.key === 'Enter') apply(); }} aria-label="Балл от" />
        <Input inputMode="decimal" placeholder="до" value={b} onChange={e => setB(e.target.value)} onBlur={apply} onKeyDown={e => { if (e.key === 'Enter') apply(); }} aria-label="Балл до" />
      </div>
    </Field>
  );
}

function ResultDrawer({ r, label, onClose }: { r: ResultDTO; label: string; onClose: () => void }) {
  // Проект, дата и место олимпиады — уже в заголовке карточки; здесь только данные участника, в две колонки.
  const rows: [string, ReactNode, boolean?][] = [
    ...(r.subject !== undefined ? [['Предмет', subjectLabel(r.subject)] as [string, ReactNode]] : []),
    ['Класс', r.grade || '—'],
    ['Город', r.city || '—'],
    ['Язык', langLabel(r.lang)],
    ['ID участника', r.code || '—'],
    ['Школа', r.school || '—', true],
    ['Почта родителя', r.emails.length ? r.emails.map(e => <div key={e}><a href={`mailto:${e}`}>{e}</a></div>) : '—', true],
    ['Опубликовано', r.publishedAt ? almatyExact(r.publishedAt) : 'нет данных', true],
  ];
  return (
    <Drawer open onClose={onClose} title={r.name} description={`${label} · ${olympiadLabel(r)}`}
      footer={<Button variant="ghost" onClick={onClose}>Закрыть</Button>}>
      <div className="res-score">
        <b>{r.score}</b><span>балл</span>
        {r.final !== undefined && <Badge tone={r.final ? 'success' : 'neutral'}>{r.final ? 'Прошёл в мировой финал' : 'Не прошёл в финал'}</Badge>}
      </div>
      <dl className="oly-meta res-meta">
        {rows.map(([k, v, wide]) => <div key={k} className={wide ? 'wide' : undefined}><dt>{k}</dt><dd>{v}</dd></div>)}
      </dl>
    </Drawer>
  );
}
