/**
 * Сертификаты и дипломы для проверки на сайте (/verify): вставка списка из Excel (номер; ФИО; программа; результат; дата),
 * список с поиском и удалением. Повторная загрузка номера обновляет запись. На сайте ФИО показывается сокращённо.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Trash2, Upload } from 'lucide-react';
import { parseCertificateText } from '@shared/certificates';
import type { CertificateDTO } from '@shared/schemas';
import { api } from '../api';
import { useAdminRoute } from '../router';
import { useAuth } from '../auth';
import { Button, DataTable, Field, IconButton, PageHeader, Pagination, Panel, SearchInput, Textarea, Toolbar, useConfirm, useToast, type Column } from '../ui';

const LIMIT = 30;
const EXAMPLE = 'AZ-2026-0001;Иванов Алихан Нурланович;Fibonacci — математика;Диплом I степени;21.03.2026';

export default function CertificatesPage() {
  const { query: qs, setQuery } = useAdminRoute();
  const { isOwner } = useAuth();
  const toast = useToast();
  const confirm = useConfirm();
  const q = qs.get('q') ?? '';
  const page = Math.max(1, Number(qs.get('page')) || 1);

  const [rows, setRows] = useState<CertificateDTO[] | null>(null);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const parsed = useMemo(() => parseCertificateText(text), [text]);

  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true); setError(null);
    try {
      const p = new URLSearchParams({ page: String(page), limit: String(LIMIT) });
      if (q.trim()) p.set('q', q.trim());
      const res = await api.get<{ items: CertificateDTO[]; total: number }>(`/admin/certificates?${p}`, { signal });
      setRows(res.items); setTotal(res.total);
    } catch (e) {
      if (!signal?.aborted) setError(e instanceof Error ? e.message : 'Не удалось загрузить список');
    } finally { if (!signal?.aborted) setLoading(false); }
  }, [q, page]);
  useEffect(() => { const c = new AbortController(); void load(c.signal); return () => c.abort(); }, [load]);

  const upload = async () => {
    if (!parsed.rows.length) return;
    setBusy(true);
    try {
      const res = await api.post<{ count: number }>('/admin/certificates/import', { rows: parsed.rows });
      toast.success(`Загружено: ${res.count}`);
      setText('');
      void load();
    } catch (e) { toast.error(e); } finally { setBusy(false); }
  };
  const remove = async (x: CertificateDTO) => {
    if (!(await confirm({ title: 'Удалить сертификат?', message: `${x.code} — ${x.holderName}. Проверка по этому номеру перестанет работать.` }))) return;
    try { await api.del(`/admin/certificates/${x.id}`); toast.success('Удалено'); void load(); } catch (e) { toast.error(e); }
  };

  const columns: Column<CertificateDTO>[] = [
    { key: 'code', header: 'Номер', primary: true, render: x => <span className="mono">{x.code}</span> },
    { key: 'holderName', header: 'Участник', render: x => x.holderName },
    { key: 'program', header: 'Программа', render: x => <span className="ops-name">{x.program}<small>{x.result}</small></span> },
    { key: 'issuedOn', header: 'Дата', hideOnMobile: true, render: x => x.issuedOn ?? '—' },
    ...(isOwner ? [{ key: 'actions', header: '', render: (x: CertificateDTO) => <IconButton icon={Trash2} label="Удалить" variant="ghost" onClick={() => void remove(x)} /> }] : []),
  ];

  return (
    <>
      <PageHeader title="Сертификаты" description="Реестр выданных сертификатов и дипломов. Посетители проверяют подлинность по номеру на странице /verify; ФИО на сайте показывается сокращённо." />
      <Panel>
        <Field label="Загрузить список" hint={`Каждая строка: номер; ФИО; программа; результат; дата (ДД.ММ.ГГГГ). Можно вставить прямо из Excel. Пример: ${EXAMPLE}`}>
          <Textarea rows={6} value={text} onChange={e => setText(e.target.value)} placeholder={EXAMPLE} />
        </Field>
        {text.trim() && (
          <p role="status">
            Готово к загрузке: <b>{parsed.rows.length}</b>{parsed.errors.length > 0 && <> · ошибок: <b>{parsed.errors.length}</b></>}
          </p>
        )}
        {parsed.errors.length > 0 && <ul className="field-error">{parsed.errors.slice(0, 8).map(e => <li key={e}>{e}</li>)}{parsed.errors.length > 8 && <li>…и ещё {parsed.errors.length - 8}</li>}</ul>}
        <Button icon={Upload} onClick={() => void upload()} loading={busy} disabled={!parsed.rows.length || parsed.rows.length > 2000}>Загрузить</Button>
      </Panel>
      <Panel>
        <Toolbar>
          <SearchInput value={q} onChange={v => setQuery({ q: v, page: null })} placeholder="Номер, ФИО, программа" label="Поиск по сертификатам" />
        </Toolbar>
        <DataTable
          caption="Сертификаты"
          columns={columns}
          rows={rows}
          rowKey={x => x.id}
          loading={loading}
          error={error}
          onRetry={() => void load()}
          empty={{ title: q ? 'Ничего не найдено' : 'Сертификатов пока нет', text: 'Загрузите список выше — посетители смогут проверить номер на сайте.' }}
        />
        <Pagination page={page} total={total} limit={LIMIT} onChange={p => { setQuery({ page: p > 1 ? p : null }); window.scrollTo({ top: 0 }); }} />
      </Panel>
    </>
  );
}
