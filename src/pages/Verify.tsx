/** Проверка подлинности сертификата или диплома (/verify): поиск по номеру в реестре AZ Group. Показываем сокращённое ФИО. */
import { useId, useState, type FormEvent } from 'react';
import { BadgeCheck, SearchX } from 'lucide-react';
import { CODE_RE, normalizeCode } from '@shared/certificates';
import type { CertificateCheck } from '@shared/schemas';
import { PageTitle, Panel } from '../components/ui';
import { useContent } from '../content/useContent';
import { safeHref } from '../content/safe-url';
import { useI18n } from '../i18n';

type State = { kind: 'idle' } | { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'done'; result: CertificateCheck };

export default function Verify() {
  const { lang, t } = useI18n();
  const T = t.verify;
  const { settings: { contacts } } = useContent();
  const uid = useId();
  const [code, setCode] = useState('');
  const [state, setState] = useState<State>({ kind: 'idle' });

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const norm = normalizeCode(code);
    if (!CODE_RE.test(norm)) { setState({ kind: 'done', result: { found: false } }); return; }
    setState({ kind: 'loading' });
    try {
      const res = await fetch(`/api/certificates/check?code=${encodeURIComponent(norm)}`, { headers: { Accept: 'application/json' } });
      if (res.status === 429) { setState({ kind: 'error', message: T.rateLimited }); return; }
      if (!res.ok) throw new Error(String(res.status));
      setState({ kind: 'done', result: (await res.json()) as CertificateCheck });
    } catch { setState({ kind: 'error', message: T.errorText }); }
  };

  const date = (iso: string) => new Intl.DateTimeFormat(lang === 'kk' ? 'kk-KZ' : lang === 'en' ? 'en-GB' : 'ru-RU', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${iso}T00:00:00Z`));
  const result = state.kind === 'done' ? state.result : null;

  return (
    <>
      <PageTitle title={t.nav.verify.title} lead={T.lead} />
      <Panel>
        <form onSubmit={submit} noValidate>
          <div className="field">
            <label htmlFor={`${uid}-code`}>{T.codeLabel}</label>
            <input id={`${uid}-code`} value={code} onChange={e => setCode(e.target.value)} maxLength={60} autoComplete="off" autoCapitalize="characters" spellCheck={false} placeholder={T.codePlaceholder} />
          </div>
          <button type="submit" className="btn btn-primary" disabled={state.kind === 'loading' || !code.trim()}>{state.kind === 'loading' ? T.checking : T.check}</button>
        </form>
        <div aria-live="polite">
          {state.kind === 'error' && <p className="field-error">{state.message}</p>}
          {result?.found && (
            <section className="verify-result" aria-label={T.validTitle}>
              <h2><BadgeCheck size={22} aria-hidden="true" /> {T.validTitle}</h2>
              <dl>
                <div><dt>{T.holder}</dt><dd>{result.holder}</dd></div>
                <div><dt>{T.program}</dt><dd>{result.program}</dd></div>
                {result.result && <div><dt>{T.result}</dt><dd>{result.result}</dd></div>}
                {result.issuedOn && <div><dt>{T.issuedOn}</dt><dd>{date(result.issuedOn)}</dd></div>}
              </dl>
              <p>{T.validNote}</p>
            </section>
          )}
          {result && !result.found && (
            <section className="verify-result" aria-label={T.notFoundTitle}>
              <h2><SearchX size={22} aria-hidden="true" /> {T.notFoundTitle}</h2>
              <p>{T.notFoundText}</p>
              <a className="btn btn-ghost" href={safeHref(contacts.whatsapp)} target="_blank" rel="noreferrer">{T.contact}</a>
            </section>
          )}
        </div>
      </Panel>
    </>
  );
}
