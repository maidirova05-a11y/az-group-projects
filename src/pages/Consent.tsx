/** Согласие на сбор и обработку персональных данных (/consent) — текст в src/data/consent.ts; на него ссылаются все формы. */
import { ArrowLeft } from 'lucide-react';
import { PageTitle, Panel } from '../components/ui';
import { consent } from '../data/consent';
import { useI18n } from '../i18n';
import { linkProps } from '../router';

export default function Consent() {
  const { lang, t } = useI18n();
  const doc = consent[lang];
  return (
    <>
      <PageTitle title={doc.title} lead={doc.updated} />
      <Panel className="offer">
        <div className="offer-body">
          {doc.blocks.map((b, i) => (b.t === 'h'
            ? <h2 key={i}>{b.x}</h2>
            : <p key={i} className={b.t === 'li' ? 'offer-li' : undefined}>{b.x}</p>
          ))}
        </div>
        <a className="more-link offer-back" {...linkProps('/register')}><ArrowLeft size={16} aria-hidden="true" />{t.offer.back}</a>
      </Panel>
    </>
  );
}
