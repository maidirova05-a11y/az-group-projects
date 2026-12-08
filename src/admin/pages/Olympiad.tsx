/**
 * Олимпиады: анкеты и чеки с сайтов Atlantia (предметы, робототехника) и Fibonacci — республиканский и международный этапы.
 * Вкладка по умолчанию — «Чеки на проверке»: открыть карточку, посмотреть чек, нажать «Оплата подтверждена»
 * или «Отклонить чек» (причину увидит участник на сайте олимпиады и сможет загрузить чек заново).
 */
import { useCallback, useEffect, useState } from 'react';
import { CircleCheck, Copy, Download, FileText, MessageCircle, Phone, RefreshCw, Save, Trash2, XCircle } from 'lucide-react';
import {
  AZGROUP_REGISTER_OFFER, OLYMPIAD_SITE_LABELS, OLYMPIAD_STAGE_LABELS, OLYMPIAD_STATUSES, OLYMPIAD_TRACK_LABELS, olympiadUpdate,
  type OlympiadRegistrationDTO, type OlympiadStatus, type ReceiptDTO,
} from '@shared/schemas';
import { api } from '../api';
import { useAdminRoute } from '../router';
import { useAuth } from '../auth';
import {
  Badge, Button, DataTable, Drawer, Field, IconButton, Input, PageHeader, Pagination, Panel, SearchInput, Segmented, Select, Textarea, Toolbar,
  useAdminStats, useConfirm, useToast, type Column, type Tone,
} from '../ui';
import { almatyExact, almatyRelative, copyText, telHref, whatsappHref } from './ops/format';
import { leadSourceLabel } from './ops/LeadDrawer';
import './ops/ops.css';

type Tab = OlympiadStatus | 'all';
export const OLY_STATUS_LABELS: Record<OlympiadStatus, string> = {
  new: 'Анкета (без чека)', receipt: 'Чек на проверке', confirmed: 'Оплата подтверждена', rejected: 'Чек отклонён', cancelled: 'Отменена', spam: 'Спам',
};
const SHORT: Record<OlympiadStatus, string> = { new: 'Без чека', receipt: 'Чеки на проверке', confirmed: 'Оплачено', rejected: 'Отклонено', cancelled: 'Отменены', spam: 'Спам' };
const TONES: Record<OlympiadStatus, Tone> = { new: 'info', receipt: 'warning', confirmed: 'success', rejected: 'danger', cancelled: 'neutral', spam: 'neutral' };
const ORDER: OlympiadStatus[] = ['receipt', 'new', 'confirmed', 'rejected', 'cancelled', 'spam'];
const TABS: { value: Tab; label: string }[] = [...ORDER.map(s => ({ value: s as Tab, label: SHORT[s] })), { value: 'all', label: 'Все' }];
const DEFAULT_TAB: Tab = 'receipt';
const LIMIT = 30;
const isTab = (v: string | null): v is Tab => v === 'all' || (OLYMPIAD_STATUSES as readonly string[]).includes(v ?? '');

/** Олимпиада + направление одним фильтром. */
const PROJECTS = [
  { value: 'atlantia:subjects', label: 'Atlantia — предметы' },
  { value: 'atlantia:robotics', label: 'Atlantia — робототехника' },
  { value: 'fibonacci:math', label: 'Fibonacci — математика' },
  { value: 'fibonacci:robotics', label: 'Fibonacci — робототехника' },
];
const STAGES = [
  { value: 'republic', label: OLYMPIAD_STAGE_LABELS.republic },
  { value: 'international', label: OLYMPIAD_STAGE_LABELS.international },
];

const projectLabel = (x: OlympiadRegistrationDTO) => `${OLYMPIAD_SITE_LABELS[x.site]} — ${OLYMPIAD_TRACK_LABELS[x.track]}`;
const kb = (n: number) => `${Math.max(1, Math.round(n / 1024))} КБ`;

function Pill({ status }: { status: OlympiadStatus }) {
  return <Badge tone={TONES[status]} dot>{OLY_STATUS_LABELS[status]}</Badge>;
}

function query(tab: Tab, q: string, project: string, stage: string, extra: Record<string, string | number> = {}) {
  const p = new URLSearchParams();
  if (tab !== 'all') p.set('status', tab);
  if (q.trim()) p.set('q', q.trim());
  const [site, track] = project.split(':');
  if (site) p.set('site', site);
  if (track) p.set('track', track);
  if (stage) p.set('stage', stage);
  for (const [k, v] of Object.entries(extra)) p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : '';
}

function Receipt({ r }: { r: ReceiptDTO }) {
  const url = `/api/admin/receipts/${r.id}`;
  return (
    <figure className="oly-receipt">
      {r.mime.startsWith('image/')
        ? <a href={url} target="_blank" rel="noreferrer"><img src={url} alt={`Чек: ${r.fileName}`} loading="lazy" /></a>
        : <a className="oly-pdf" href={url} target="_blank" rel="noreferrer"><FileText size={36} aria-hidden="true" />Открыть PDF</a>}
      <figcaption>
        {r.fileName} · {kb(r.size)} · {almatyExact(r.createdAt)}
        {' · '}<a href={`${url}?download=1`} download>скачать</a>
      </figcaption>
    </figure>
  );
}

function OlympiadDrawer({ reg, onClose, onUpdated, onDeleted }: { reg: OlympiadRegistrationDTO; onClose: () => void; onUpdated: (r: OlympiadRegistrationDTO) => void; onDeleted: () => void }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [note, setNote] = useState(reg.note);
  const [date, setDate] = useState(reg.olympiadDate);
  const [reason, setReason] = useState(reg.rejectReason);
  const [rejecting, setRejecting] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  const patch = async (b: { status?: OlympiadStatus; note?: string; rejectReason?: string; olympiadDate?: string }, ok: string, key: string) => {
    const parsed = olympiadUpdate.safeParse(b);
    if (!parsed.success) { toast.error(parsed.error.issues[0]?.message ?? 'Проверьте данные'); return; }
    setBusy(key);
    try {
      onUpdated(await api.patch<OlympiadRegistrationDTO>(`/admin/olympiad/registrations/${reg.id}`, parsed.data));
      toast.success(ok);
      setRejecting(false);
    } catch (e) { toast.error(e); } finally { setBusy(null); }
  };
  const remove = async () => {
    if (!(await confirm({ title: 'Удалить регистрацию?', message: `${reg.participantName}, ${reg.phone}. Анкета и чеки будут удалены, действие нельзя отменить.` }))) return;
    setBusy('delete');
    try { await api.del(`/admin/olympiad/registrations/${reg.id}`); toast.success('Регистрация удалена'); onDeleted(); } catch (e) { toast.error(e); setBusy(null); }
  };
  const tel = telHref(reg.phone);
  const src = leadSourceLabel(reg);

  return (
    <Drawer
      open
      onClose={onClose}
      busy={busy === 'delete'}
      title={reg.participantName}
      description={<>№{reg.id} · {projectLabel(reg)} · {OLYMPIAD_STAGE_LABELS[reg.stage]} · <Pill status={reg.status} /></>}
      footer={(
        <>
          <Button variant="danger" icon={Trash2} onClick={() => void remove()} loading={busy === 'delete'} style={{ marginRight: 'auto' }}>Удалить</Button>
          <Button variant="ghost" onClick={onClose}>Закрыть</Button>
        </>
      )}
    >
      <p className="ops-section-label">Чек об оплате</p>
      {reg.receipts.length ? (
        <div className="oly-receipts">{reg.receipts.map(r => <Receipt key={r.id} r={r} />)}</div>
      ) : <p className="ops-message empty">Чек ещё не загружен. Участник может загрузить его на сайте олимпиады после оплаты.</p>}
      {reg.status === 'rejected' && reg.rejectReason && <p className="ops-message">Причина отклонения: {reg.rejectReason}</p>}

      <div className="ops-contact-actions">
        {reg.status !== 'confirmed' && (
          <Button icon={CircleCheck} loading={busy === 'confirm'} disabled={!!busy}
            onClick={() => void patch({ status: 'confirmed' }, 'Оплата подтверждена', 'confirm')}>Оплата подтверждена</Button>
        )}
        {reg.status !== 'rejected' && reg.receipts.length > 0 && !rejecting && (
          <Button variant="outline" icon={XCircle} disabled={!!busy} onClick={() => setRejecting(true)}>Отклонить чек</Button>
        )}
      </div>
      {rejecting && (
        <>
          <Field label="Причина отклонения" hint="Её увидит участник на сайте олимпиады и сможет загрузить другой чек.">
            <Textarea rows={2} value={reason} maxLength={500} onChange={e => setReason(e.target.value)} placeholder="Например: на фото не видна сумма платежа" />
          </Field>
          <div className="ops-note-actions">
            <Button size="sm" variant="ghost" onClick={() => setRejecting(false)}>Отмена</Button>
            <Button size="sm" variant="danger" icon={XCircle} loading={busy === 'reject'} disabled={!reason.trim()}
              onClick={() => void patch({ status: 'rejected', rejectReason: reason.trim() }, 'Чек отклонён', 'reject')}>Отклонить</Button>
          </div>
        </>
      )}

      <div className="ops-contact-actions">
        {tel && <a className="btn btn-ghost" href={tel}><Phone size={18} aria-hidden="true" />Позвонить</a>}
        <a className="btn btn-ghost" href={whatsappHref(reg.phone)} target="_blank" rel="noreferrer"><MessageCircle size={18} aria-hidden="true" className="ops-wa" />WhatsApp</a>
        <Button variant="ghost" icon={Copy} onClick={async () => { if (await copyText(reg.phone)) toast.success('Номер скопирован'); }}>Копировать номер</Button>
      </div>

      <p className="ops-section-label">Анкета</p>
      <dl className="ops-lead-meta">
        <dt>Олимпиада</dt><dd>{projectLabel(reg)}</dd>
        <dt>Этап</dt><dd>{OLYMPIAD_STAGE_LABELS[reg.stage]}</dd>
        <dt>Дата олимпиады</dt><dd>{reg.olympiadDate || <span className="muted">не указана</span>}</dd>
        <dt>Участник</dt><dd>{reg.participantName}</dd>
        <dt>Телефон</dt><dd>{tel ? <a href={tel} className="mono">{reg.phone}</a> : reg.phone}</dd>
        <dt>E-mail</dt><dd>{reg.email ? <a href={`mailto:${reg.email}`}>{reg.email}</a> : '—'}</dd>
        {reg.answers.filter(a => a.value && a.key !== 'olympiad_date').map(a => <FragmentRow key={a.key} label={a.label} value={a.value} />)}
        <dt>Оферта</dt>{reg.offer === AZGROUP_REGISTER_OFFER
          ? <dd>не показывалась — регистрация на azgroup.kz/register, согласие на обработку данных {almatyExact(reg.offerAcceptedAt)}</dd>
          : <dd>принята {almatyExact(reg.offerAcceptedAt)} <span className="muted">({reg.offer})</span></dd>}
        <dt>Получена</dt><dd>{almatyExact(reg.createdAt)} <span className="muted">(Алматы)</span></dd>
        {reg.confirmedAt && <><dt>Оплата подтверждена</dt><dd>{almatyExact(reg.confirmedAt)}</dd></>}
        <dt>Источник</dt><dd>{src ?? <span className="muted">прямой заход</span>}{reg.lang && <span className="muted"> · {reg.lang}</span>}</dd>
      </dl>

      <p className="ops-section-label" id={`os-${reg.id}`}>Статус</p>
      <div className="ops-status-row" role="group" aria-labelledby={`os-${reg.id}`}>
        {ORDER.map(s => (
          <button key={s} type="button" className="ops-status-btn" aria-pressed={reg.status === s} disabled={!!busy}
            onClick={() => {
              if (s === reg.status) return;
              if (s === 'rejected') { setRejecting(true); return; }
              void patch({ status: s }, `Статус: ${OLY_STATUS_LABELS[s].toLowerCase()}`, s);
            }}>
            {OLY_STATUS_LABELS[s]}{busy === s && '…'}
          </button>
        ))}
      </div>
      <Field label="Дата олимпиады" hint="Дата, время и место, например: 14.02.2027, 10:00, Астана. Если участник выбрал дату в анкете, она подставится сама.">
        <Input value={date} maxLength={200} onChange={e => setDate(e.target.value)} placeholder="14.02.2027, 10:00, Астана" />
      </Field>
      <div className="ops-note-actions">
        <span />
        <Button size="sm" variant="outline" icon={Save} disabled={date.trim() === reg.olympiadDate} loading={busy === 'date'} onClick={() => void patch({ olympiadDate: date.trim() }, 'Дата олимпиады сохранена', 'date')}>Сохранить дату</Button>
      </div>
      <Field label="Заметка менеджера" hint="Видна только в админке.">
        <Textarea rows={3} value={note} maxLength={2000} onChange={e => setNote(e.target.value)} />
      </Field>
      <div className="ops-note-actions">
        <span />
        <Button size="sm" variant="outline" icon={Save} disabled={note === reg.note} loading={busy === 'note'} onClick={() => void patch({ note }, 'Заметка сохранена', 'note')}>Сохранить заметку</Button>
      </div>
    </Drawer>
  );
}

function FragmentRow({ label, value }: { label: string; value: string }) {
  return <><dt>{label}</dt><dd style={{ whiteSpace: 'pre-wrap' }}>{value}</dd></>;
}

export default function OlympiadPage() {
  const { query: qs, setQuery } = useAdminRoute();
  const stats = useAdminStats();
  const { isOwner } = useAuth();
  const rawTab = qs.get('status');
  const tab: Tab = isTab(rawTab) ? rawTab : DEFAULT_TAB;
  const q = qs.get('q') ?? '';
  const project = qs.get('project') ?? '';
  const stage = qs.get('stage') ?? '';
  const page = Math.max(1, Number(qs.get('page')) || 1);

  const [rows, setRows] = useState<OlympiadRegistrationDTO[] | null>(null);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<OlympiadRegistrationDTO | null>(null);

  const listUrl = `/admin/olympiad/registrations${query(tab, q, project, stage, { page, limit: LIMIT })}`;
  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true); setError(null);
    try {
      const res = await api.get<{ items: OlympiadRegistrationDTO[]; total: number }>(listUrl, { signal });
      setRows(res.items); setTotal(res.total);
    } catch (e) {
      if (!signal?.aborted) setError(e instanceof Error ? e.message : 'Не удалось загрузить регистрации');
    } finally { if (!signal?.aborted) setLoading(false); }
  }, [listUrl]);
  useEffect(() => { const c = new AbortController(); void load(c.signal); return () => c.abort(); }, [load]);

  const refresh = () => { void load(); void stats.reload(); };
  const receiptsWaiting = stats.stats?.counts.olympiadReceipts;

  const columns: Column<OlympiadRegistrationDTO>[] = [
    { key: 'participantName', header: 'Участник', primary: true, render: x => <span className="ops-name">{x.participantName}<small>{projectLabel(x)}</small></span> },
    { key: 'stage', header: 'Этап', render: x => <span className="ops-name">{OLYMPIAD_STAGE_LABELS[x.stage]}{x.olympiadDate && <small>{x.olympiadDate}</small>}</span> },
    { key: 'createdAt', header: 'Дата', render: x => <time className="ops-date" dateTime={x.createdAt} title={`${almatyExact(x.createdAt)} (Алматы)`}>{almatyRelative(x.createdAt)}<small>{almatyExact(x.createdAt)}</small></time> },
    { key: 'phone', header: 'Телефон', hideOnMobile: true, render: x => <a className="ops-tel mono" href={telHref(x.phone)} onClick={e => e.stopPropagation()}>{x.phone}</a> },
    { key: 'receipts', header: 'Чек', render: x => (x.receipts.length ? <Badge tone="info">{x.receipts.length > 1 ? `${x.receipts.length} файла` : 'есть'}</Badge> : <span className="muted">нет</span>) },
    { key: 'status', header: 'Статус', render: x => <Pill status={x.status} /> },
  ];

  return (
    <>
      <PageHeader
        title="Олимпиады: анкеты и чеки"
        description={`Регистрации с сайтов Atlantia и Fibonacci. Откройте строку, проверьте чек и нажмите «Оплата подтверждена» или «Отклонить чек».${receiptsWaiting ? ` Чеков на проверке: ${receiptsWaiting}.` : ''}`}
        actions={(
          <>
            <IconButton icon={RefreshCw} label="Обновить" variant="ghost" onClick={refresh} loading={loading && !!rows} />
            {isOwner && <a className="btn btn-ghost" href={`/api/admin/olympiad/registrations/export.csv${query(tab, q, project, stage)}`} download><Download size={18} aria-hidden="true" />Экспорт в Excel</a>}
          </>
        )}
      />
      <Panel>
        <Toolbar>
          <SearchInput value={q} onChange={v => setQuery({ q: v, page: null })} placeholder="ФИО, телефон, e-mail, школа" label="Поиск по регистрациям" />
          <Select value={project} placeholder="Все олимпиады" options={PROJECTS} onChange={e => setQuery({ project: e.target.value || null, page: null })} aria-label="Олимпиада" />
          <Select value={stage} placeholder="Все этапы" options={STAGES} onChange={e => setQuery({ stage: e.target.value || null, page: null })} aria-label="Этап" />
          <Segmented label="Статус" value={tab} onChange={v => setQuery({ status: v === DEFAULT_TAB ? null : v, page: null })} options={TABS} />
        </Toolbar>
        <DataTable
          caption="Регистрации на олимпиады"
          columns={columns}
          rows={rows}
          rowKey={x => x.id}
          loading={loading}
          error={error}
          onRetry={() => void load()}
          onRowClick={x => setOpen(x)}
          rowClassName={x => (x.status === 'receipt' ? 'ops-unread' : undefined)}
          empty={{
            title: q || project || stage ? 'Ничего не найдено' : tab === 'receipt' ? 'Чеков на проверке нет' : 'Регистраций нет',
            text: 'Анкеты с сайтов олимпиад появятся здесь автоматически, чеки — после того как участник их загрузит.',
          }}
        />
        <Pagination page={page} total={total} limit={LIMIT} onChange={p => { setQuery({ page: p > 1 ? p : null }); window.scrollTo({ top: 0 }); }} />
      </Panel>
      {open && (
        <OlympiadDrawer
          key={open.id}
          reg={open}
          onClose={() => { setOpen(null); refresh(); }}
          onUpdated={x => { setOpen(x); setRows(r => r?.map(y => (y.id === x.id ? x : y)) ?? r); void stats.reload(); }}
          onDeleted={() => { setOpen(null); refresh(); }}
        />
      )}
    </>
  );
}
