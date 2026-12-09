/**
 * Сертификаты команды в карточке анкеты по робототехнике: просмотр (с увеличением), «Принять» / «Отклонить» с причиной
 * по каждому файлу. Причину отклонения куратор видит на сайте олимпиады и может загрузить другой файл.
 * Подтвердить регистрацию можно только при хотя бы одном принятом сертификате (проверяет и сервер).
 */
import { useState } from 'react';
import { ChevronLeft, ChevronRight, CircleCheck, Download, ExternalLink, FileText, RotateCcw, XCircle, ZoomIn, ZoomOut } from 'lucide-react';
import {
  TEAM_CERT_STATUS_LABELS, teamCertificateReview,
  type OlympiadRegistrationDTO, type TeamCertificateDTO, type TeamCertStatus,
} from '@shared/schemas';
import { api } from '../../api';
import { Badge, Button, Field, Modal, Textarea, useToast, type Tone } from '../../ui';
import { almatyExact } from './format';

const TONES: Record<TeamCertStatus, Tone> = { pending: 'warning', approved: 'success', rejected: 'danger' };
const fileUrl = (c: TeamCertificateDTO) => `/api/admin/olympiad/team-certificates/${c.id}/file`;
const kb = (n: number) => `${Math.max(1, Math.round(n / 1024))} КБ`;
const ZOOMS = [1, 1.5, 2, 3, 4];

export function certificateSummary(reg: Pick<OlympiadRegistrationDTO, 'needsCertificates' | 'certificates'>) {
  const list = reg.certificates;
  return {
    total: list.filter(c => c.status !== 'rejected').length,
    approved: list.filter(c => c.status === 'approved').length,
    pending: list.filter(c => c.status === 'pending').length,
  };
}

function Thumb({ c, onOpen }: { c: TeamCertificateDTO; onOpen: () => void }) {
  return c.mime.startsWith('image/')
    ? <button type="button" className="oly-cert-thumb" onClick={onOpen} title="Увеличить"><img src={fileUrl(c)} alt={`Сертификат: ${c.fileName}`} loading="lazy" /></button>
    : <a className="oly-cert-thumb oly-pdf" href={fileUrl(c)} target="_blank" rel="noreferrer"><FileText size={32} aria-hidden="true" />PDF</a>;
}

export function TeamCertificates({ reg, onUpdated }: { reg: OlympiadRegistrationDTO; onUpdated: (r: OlympiadRegistrationDTO) => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<number | null>(null);
  const [reason, setReason] = useState('');
  const [viewer, setViewer] = useState<number | null>(null);
  const list = reg.certificates;
  const { approved, pending } = certificateSummary(reg);

  const review = async (c: TeamCertificateDTO, status: TeamCertStatus, rejectReason?: string) => {
    const parsed = teamCertificateReview.safeParse({ status, rejectReason });
    if (!parsed.success) { toast.error(parsed.error.issues[0]?.message ?? 'Проверьте данные'); return; }
    setBusy(`${c.id}:${status}`);
    try {
      onUpdated(await api.patch<OlympiadRegistrationDTO>(`/admin/olympiad/team-certificates/${c.id}`, parsed.data));
      toast.success(status === 'approved' ? 'Сертификат принят' : status === 'rejected' ? 'Сертификат отклонён' : 'Сертификат возвращён на проверку');
      setRejecting(null); setReason('');
    } catch (e) { toast.error(e); } finally { setBusy(null); }
  };

  const images = list.filter(c => c.mime.startsWith('image/'));
  const current = viewer == null ? null : images.find(c => c.id === viewer) ?? null;

  return (
    <section className="oly-certs" aria-label="Сертификаты команды">
      <p className="ops-section-label">
        Сертификаты команды · загружено {list.filter(c => c.status !== 'rejected').length}
        {list.some(c => c.status === 'rejected') && <> (+ отклонённых {list.filter(c => c.status === 'rejected').length})</>}
        {' · '}принято {approved}{pending > 0 && <> · ждут проверки {pending}</>}
      </p>
      {!list.length && <p className="ops-message">Куратор не загрузил сертификаты. Подтвердить регистрацию нельзя, пока не будет принят хотя бы один.</p>}
      {list.length > 0 && approved === 0 && reg.status !== 'confirmed' && (
        <p className="muted oly-cert-note">Чтобы подтвердить регистрацию, примите хотя бы один сертификат: соревнование по робототехнике за последние 2 года, видны название, дата и команда или ФИО тренера; фото или скан бумажного оригинала.</p>
      )}
      <ul className="oly-cert-list">
        {list.map((c, i) => (
          <li key={c.id} className={`oly-cert oly-cert-${c.status}`}>
            <Thumb c={c} onOpen={() => setViewer(c.id)} />
            <div className="oly-cert-body">
              <div className="oly-cert-head">
                <b>Сертификат {i + 1}</b> <Badge tone={TONES[c.status]} dot>{TEAM_CERT_STATUS_LABELS[c.status]}</Badge>
              </div>
              <small className="muted">{c.fileName} · {kb(c.size)} · загружен {almatyExact(c.createdAt)}</small>
              {c.reviewedAt && <small className="muted">{c.status === 'approved' ? 'Принял' : 'Отклонил'}: {c.reviewedBy ?? '—'}, {almatyExact(c.reviewedAt)}</small>}
              {c.status === 'rejected' && c.rejectReason && <small>Причина: {c.rejectReason}</small>}
              <div className="oly-cert-actions">
                {c.mime.startsWith('image/')
                  ? <Button size="sm" variant="ghost" icon={ZoomIn} onClick={() => setViewer(c.id)}>Увеличить</Button>
                  : <a className="btn btn-ghost btn-sm" href={fileUrl(c)} target="_blank" rel="noreferrer"><ExternalLink size={16} aria-hidden="true" />Открыть PDF</a>}
                <a className="btn btn-ghost btn-sm" href={`${fileUrl(c)}?download=1`} download title="Скачать" aria-label="Скачать"><Download size={16} aria-hidden="true" /></a>
                {c.status !== 'approved' && (
                  <Button size="sm" icon={CircleCheck} loading={busy === `${c.id}:approved`} disabled={!!busy} onClick={() => void review(c, 'approved')}>Принять</Button>
                )}
                {c.status !== 'rejected' && rejecting !== c.id && (
                  <Button size="sm" variant="outline" icon={XCircle} disabled={!!busy} onClick={() => { setRejecting(c.id); setReason(''); }}>Отклонить</Button>
                )}
                {c.status !== 'pending' && (
                  <Button size="sm" variant="ghost" icon={RotateCcw} title="Вернуть на проверку" aria-label="Вернуть на проверку" loading={busy === `${c.id}:pending`} disabled={!!busy} onClick={() => void review(c, 'pending')} />
                )}
              </div>
              {rejecting === c.id && (
                <div className="oly-cert-reject">
                  <Field label="Причина отклонения" hint="Её увидит куратор на сайте олимпиады и сможет загрузить другой сертификат.">
                    <Textarea rows={2} value={reason} maxLength={500} onChange={e => setReason(e.target.value)} placeholder="Например: сертификат старше двух лет / не видна дата / скриншот, а не фото оригинала" />
                  </Field>
                  <div className="ops-note-actions">
                    <Button size="sm" variant="ghost" onClick={() => setRejecting(null)}>Отмена</Button>
                    <Button size="sm" variant="danger" icon={XCircle} loading={busy === `${c.id}:rejected`} disabled={!reason.trim()} onClick={() => void review(c, 'rejected', reason.trim())}>Отклонить</Button>
                  </div>
                </div>
              )}
            </div>
          </li>
        ))}
      </ul>
      {current && <CertificateViewer list={images} current={current} onSelect={setViewer} onClose={() => setViewer(null)} />}
    </section>
  );
}

/** Просмотр фото сертификата: увеличение (по кнопкам или щелчку), листание между сертификатами анкеты. */
function CertificateViewer({ list, current, onSelect, onClose }: { list: TeamCertificateDTO[]; current: TeamCertificateDTO; onSelect: (id: number) => void; onClose: () => void }) {
  const [zoom, setZoom] = useState(0);
  const idx = list.findIndex(c => c.id === current.id);
  const go = (d: number) => { const next = list[(idx + d + list.length) % list.length]; if (next) { onSelect(next.id); setZoom(0); } };
  return (
    <Modal open onClose={onClose} size="xl" title={`Сертификат: ${current.fileName}`}
      description={`${idx + 1} из ${list.length} · ${TEAM_CERT_STATUS_LABELS[current.status]}${current.rejectReason ? ` — ${current.rejectReason}` : ''}`}
      footer={(
        <>
          <div className="oly-zoom" role="group" aria-label="Масштаб">
            <Button size="sm" variant="ghost" icon={ZoomOut} aria-label="Уменьшить" disabled={zoom === 0} onClick={() => setZoom(z => Math.max(0, z - 1))} />
            <span className="mono">{Math.round(ZOOMS[zoom]! * 100)}%</span>
            <Button size="sm" variant="ghost" icon={ZoomIn} aria-label="Увеличить" disabled={zoom === ZOOMS.length - 1} onClick={() => setZoom(z => Math.min(ZOOMS.length - 1, z + 1))} />
          </div>
          {list.length > 1 && <>
            <Button size="sm" variant="ghost" icon={ChevronLeft} onClick={() => go(-1)}>Предыдущий</Button>
            <Button size="sm" variant="ghost" icon={ChevronRight} onClick={() => go(1)}>Следующий</Button>
          </>}
          <a className="btn btn-ghost btn-sm" href={fileUrl(current)} target="_blank" rel="noreferrer"><ExternalLink size={16} aria-hidden="true" />В новой вкладке</a>
          <Button variant="ghost" onClick={onClose} style={{ marginLeft: 'auto' }}>Закрыть</Button>
        </>
      )}>
      <div className={`oly-viewer${zoom ? ' zoomed' : ''}`}>
        <img src={fileUrl(current)} alt={`Сертификат: ${current.fileName}`} style={zoom ? { width: `${ZOOMS[zoom]! * 100}%` } : undefined}
          onClick={() => setZoom(z => (z === 0 ? 2 : 0))} title={zoom ? 'Щёлкните, чтобы уменьшить' : 'Щёлкните, чтобы увеличить'} />
      </div>
    </Modal>
  );
}
