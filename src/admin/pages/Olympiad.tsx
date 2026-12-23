/**
 * Олимпиады: анкеты и чеки с сайтов Atlantia (предметы, робототехника) и Fibonacci — республиканский и международный этапы.
 * Вкладка по умолчанию — «Чеки на проверке»: открыть карточку, посмотреть чек, нажать «Оплата подтверждена»
 * или «Отклонить чек» (причину увидит участник на сайте олимпиады и сможет загрузить чек заново).
 */
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { CircleCheck, Copy, Download, FileText, Mail, MessageCircle, Phone, RefreshCw, Save, Trash2, XCircle } from 'lucide-react';
import {
  AZGROUP_REGISTER_OFFER, OLYMPIAD_SITE_LABELS, OLYMPIAD_STAGE_LABELS, OLYMPIAD_STATUSES, OLYMPIAD_TRACK_LABELS, olympiadUpdate,
  type OlympiadRegistrationDTO, type OlympiadStatus, type ReceiptDTO,
} from '@shared/schemas';
import { api } from '../api';
import { useAdminRoute } from '../router';
import { useAuth } from '../auth';
import {
  Badge, Button, DataTable, Drawer, Field, IconButton, Input, Modal, PageHeader, Pagination, Panel, SearchInput, Segmented, Select, Textarea, Toolbar,
  useAdminStats, useConfirm, useToast, type Column, type Tone,
} from '../ui';
import { almatyExact, almatyRelative, consentText, copyText, telHref, whatsappHref } from './ops/format';
import { leadSourceLabel } from './ops/LeadDrawer';
import { certificateSummary, TeamCertificates } from './ops/TeamCertificates';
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
  { value: 'atlantia:finalists', label: 'Atlantia — финалисты мирового финала' },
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
  const [showReceipts, setShowReceipts] = useState(false);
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
  // Письмо уходит в фоне сразу после подтверждения: пока оно в пути, карточка обновляется сама, а кнопка недоступна (иначе — второе письмо).
  const inviting = reg.invitation?.status === 'pending' && !reg.invitation.error;
  useEffect(() => {
    if (!inviting) return;
    const timer = setTimeout(() => {
      api.get<OlympiadRegistrationDTO>(`/admin/olympiad/registrations/${reg.id}`).then(onUpdated).catch(() => { /* обновится при следующем открытии */ });
    }, 2500);
    return () => clearTimeout(timer);
  }, [inviting, reg, onUpdated]);
  const invite = async () => {
    const again = reg.invitation?.status === 'sent';
    if (!(await confirm({
      title: again ? 'Отправить приглашение ещё раз?' : 'Отправить приглашение?',
      message: `Открытка с ID ${reg.teamCode} уйдёт на ${reg.email}.`, confirmLabel: 'Отправить', danger: false,
    }))) return;
    setBusy('invite');
    try {
      const next = await api.post<OlympiadRegistrationDTO>(`/admin/olympiad/registrations/${reg.id}/invitation`);
      onUpdated(next);
      if (next.invitation?.status === 'sent') toast.success('Приглашение отправлено');
      else toast.error('Письмо пока не ушло — сервер повторит отправку сам');
    } catch (e) { toast.error(e); } finally { setBusy(null); }
  };
  const tel = telHref(reg.phone);
  const src = leadSourceLabel(reg);
  const certs = certificateSummary(reg);
  const certBlock = reg.needsCertificates && certs.approved === 0;

  return (
    <Drawer
      open
      onClose={onClose}
      busy={busy === 'delete'}
      title={reg.participantName}
      description={<>№{reg.id}{reg.teamCode && <> · ID команды <strong className="mono">{reg.teamCode}</strong></>} · {projectLabel(reg)} · {OLYMPIAD_STAGE_LABELS[reg.stage]} · <Pill status={reg.status} /></>}
      footer={(
        <>
          <Button variant="danger" icon={Trash2} onClick={() => void remove()} loading={busy === 'delete'} style={{ marginRight: 'auto' }}>Удалить</Button>
          <Button variant="ghost" onClick={onClose}>Закрыть</Button>
        </>
      )}
    >
      <div className="oly-drawer">
        <div className="oly-actions">
          {reg.receipts.length > 0
            ? <Button size="sm" variant="outline" icon={FileText} onClick={() => setShowReceipts(true)}>{reg.receipts.length > 1 ? `Открыть чеки (${reg.receipts.length})` : 'Открыть чек'}</Button>
            : <span className="oly-no-receipt">Чек не загружен</span>}
          {reg.status !== 'confirmed' && (
            <Button size="sm" icon={CircleCheck} loading={busy === 'confirm'} disabled={!!busy || certBlock}
              title={certBlock ? 'Сначала примите хотя бы один сертификат команды' : undefined}
              onClick={() => void patch({ status: 'confirmed' }, 'Оплата подтверждена', 'confirm')}>Оплата подтверждена</Button>
          )}
          {reg.status !== 'rejected' && reg.receipts.length > 0 && !rejecting && (
            <Button size="sm" variant="outline" icon={XCircle} disabled={!!busy} onClick={() => setRejecting(true)}>Отклонить чек</Button>
          )}
          <span className="oly-actions-gap" />
          {tel && <a className="btn btn-ghost btn-sm" href={tel} title="Позвонить" aria-label="Позвонить"><Phone size={16} aria-hidden="true" /></a>}
          <a className="btn btn-ghost btn-sm" href={whatsappHref(reg.phone)} target="_blank" rel="noreferrer" title="WhatsApp" aria-label="WhatsApp"><MessageCircle size={16} aria-hidden="true" className="ops-wa" /></a>
          <Button size="sm" variant="ghost" icon={Copy} title="Копировать номер" aria-label="Копировать номер" onClick={async () => { if (await copyText(reg.phone)) toast.success('Номер скопирован'); }} />
        </div>
        {reg.status === 'rejected' && reg.rejectReason && <p className="ops-message">Причина отклонения: {reg.rejectReason}</p>}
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

        {reg.needsCertificates && <TeamCertificates reg={reg} onUpdated={onUpdated} />}

        {reg.invitation && (
          <>
            <p className="ops-section-label">Приглашение на Евразийский этап</p>
            <p className="muted" style={{ margin: 0 }}>{invitationText(reg)}</p>
            <div className="oly-actions">
              {reg.status === 'confirmed' && reg.email && (
                <Button size="sm" variant="outline" icon={Mail} loading={busy === 'invite'} disabled={!!busy || inviting || !reg.invitation.mailReady} onClick={() => void invite()}>
                  {reg.invitation.status === 'sent' ? 'Отправить ещё раз' : 'Отправить приглашение'}
                </Button>
              )}
              <a className="btn btn-ghost btn-sm" href={`/api/admin/olympiad/registrations/${reg.id}/invitation.pdf`} target="_blank" rel="noreferrer"><FileText size={16} aria-hidden="true" /> Открыть открытку</a>
            </div>
          </>
        )}

        <p className="ops-section-label">Анкета</p>
        <dl className="oly-meta">
          <MetaItem label="Олимпиада" value={projectLabel(reg)} />
          <MetaItem label="Этап" value={OLYMPIAD_STAGE_LABELS[reg.stage]} />
          <MetaItem label="Дата олимпиады" value={reg.olympiadDate || <span className="muted">не указана</span>} />
          {reg.teamCode && <MetaItem label="ID команды" value={<strong className="mono">{reg.teamCode}</strong>} />}
          <MetaItem label="Участник" value={reg.participantName} />
          <MetaItem label="Телефон" value={tel ? <a href={tel} className="mono">{reg.phone}</a> : reg.phone} />
          <MetaItem label="E-mail" value={reg.email ? <a href={`mailto:${reg.email}`}>{reg.email}</a> : '—'} />
          {reg.answers.filter(a => a.value && a.key !== 'olympiad_date').map(a => <MetaItem key={a.key} label={a.label} value={a.value} wide={a.value.length > 60} />)}
          <MetaItem label="Оферта" wide={reg.offer === AZGROUP_REGISTER_OFFER} value={reg.offer === AZGROUP_REGISTER_OFFER
            ? <>не показывалась — регистрация на azgroup.kz/register ({almatyExact(reg.offerAcceptedAt)})</>
            : <>принята {almatyExact(reg.offerAcceptedAt)} <span className="muted">({reg.offer})</span></>} />
          <MetaItem label="Согласие на обработку ПД" wide value={consentText(reg.consent, { abroad: reg.stage === 'international' })} />
          <MetaItem label="Получена" value={<>{almatyExact(reg.createdAt)} <span className="muted">(Алматы)</span></>} />
          {reg.confirmedAt && <MetaItem label="Оплата подтверждена" value={almatyExact(reg.confirmedAt)} />}
          <MetaItem label="Источник" value={<>{src ?? <span className="muted">прямой заход</span>}{reg.lang && <span className="muted"> · {reg.lang}</span>}</>} />
        </dl>

        <p className="ops-section-label" id={`os-${reg.id}`}>Статус</p>
        <div className="ops-status-row" role="group" aria-labelledby={`os-${reg.id}`}>
          {ORDER.map(s => (
            <button key={s} type="button" className="ops-status-btn" aria-pressed={reg.status === s} disabled={!!busy || (s === 'confirmed' && certBlock && reg.status !== 'confirmed')}
              onClick={() => {
                if (s === reg.status) return;
                if (s === 'rejected') { setRejecting(true); return; }
                void patch({ status: s }, `Статус: ${OLY_STATUS_LABELS[s].toLowerCase()}`, s);
              }}>
              {OLY_STATUS_LABELS[s]}{busy === s && '…'}
            </button>
          ))}
        </div>
        <div className="oly-edit">
          <Field label="Дата олимпиады">
            <Input value={date} maxLength={200} onChange={e => setDate(e.target.value)} placeholder="14.02.2027, 10:00, Астана" />
          </Field>
          <Button size="sm" variant="outline" icon={Save} disabled={date.trim() === reg.olympiadDate} loading={busy === 'date'} onClick={() => void patch({ olympiadDate: date.trim() }, 'Дата олимпиады сохранена', 'date')}>Сохранить</Button>
          <Field label="Заметка менеджера">
            <Textarea rows={1} value={note} maxLength={2000} onChange={e => setNote(e.target.value)} />
          </Field>
          <Button size="sm" variant="outline" icon={Save} disabled={note === reg.note} loading={busy === 'note'} onClick={() => void patch({ note }, 'Заметка сохранена', 'note')}>Сохранить</Button>
        </div>
      </div>

      <Modal open={showReceipts} onClose={() => setShowReceipts(false)} size="xl"
        title={reg.receipts.length > 1 ? 'Чеки об оплате' : 'Чек об оплате'}
        description={`${reg.participantName} · №${reg.id}`}
        footer={<Button variant="ghost" onClick={() => setShowReceipts(false)}>Закрыть</Button>}>
        <div className="oly-receipts oly-receipts-big">{reg.receipts.map(r => <Receipt key={r.id} r={r} />)}</div>
      </Modal>
    </Drawer>
  );
}

function invitationText({ invitation: i, status, email }: OlympiadRegistrationDTO): string {
  if (!i) return '';
  if (i.status === 'sent') return `Отправлено на ${email ?? 'e-mail'}${i.sentAt ? ` · ${almatyExact(i.sentAt)}` : ''}`;
  if (!email) return 'В анкете нет e-mail: откройте открытку и отправьте её команде сами.';
  if (!i.mailReady) return 'Почта на сервере не настроена, письма не отправляются.';
  if (i.status === 'pending') return `Отправляется на ${email}${i.error ? ` · была ошибка (${i.error}), сервер повторит сам` : ''}`;
  if (i.status === 'failed') return `Не удалось отправить на ${email} (${i.error ?? 'ошибка почты'}). Проверьте адрес и отправьте ещё раз.`;
  return status === 'confirmed' ? 'Ещё не отправлялось.' : `Уйдёт на ${email} само, когда вы подтвердите анкету.`;
}

function MetaItem({ label, value, wide }: { label: string; value: ReactNode; wide?: boolean }) {
  return <div className={wide ? 'wide' : undefined}><dt>{label}</dt><dd>{value}</dd></div>;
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
    { key: 'participantName', header: 'Участник', primary: true, render: x => <span className="ops-name">{x.participantName}<small>{projectLabel(x)}{x.teamCode && <> · ID {x.teamCode}</>}</small></span> },
    { key: 'stage', header: 'Этап', render: x => <span className="ops-name">{OLYMPIAD_STAGE_LABELS[x.stage]}{x.olympiadDate && <small>{x.olympiadDate}</small>}</span> },
    { key: 'createdAt', header: 'Дата', render: x => <time className="ops-date" dateTime={x.createdAt} title={`${almatyExact(x.createdAt)} (Алматы)`}>{almatyRelative(x.createdAt)}<small>{almatyExact(x.createdAt)}</small></time> },
    { key: 'phone', header: 'Телефон', hideOnMobile: true, render: x => <a className="ops-tel mono" href={telHref(x.phone)} onClick={e => e.stopPropagation()}>{x.phone}</a> },
    { key: 'receipts', header: 'Чек', render: x => (x.receipts.length ? <Badge tone="info">{x.receipts.length > 1 ? `${x.receipts.length} файла` : 'есть'}</Badge> : <span className="muted">нет</span>) },
    { key: 'certificates', header: 'Сертификаты', hideOnMobile: true, render: x => {
      if (!x.needsCertificates) return <span className="muted">—</span>;
      const s = certificateSummary(x);
      if (!s.total) return <Badge tone="danger">нет</Badge>;
      return <Badge tone={s.approved ? 'success' : s.pending ? 'warning' : 'danger'}>{s.approved ? `принято ${s.approved} из ${s.total}` : s.pending ? `на проверке: ${s.pending}` : 'отклонены'}</Badge>;
    } },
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
          <SearchInput value={q} onChange={v => setQuery({ q: v, page: null })} placeholder="ФИО, телефон, e-mail, школа, ID команды" label="Поиск по регистрациям" />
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
