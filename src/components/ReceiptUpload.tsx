/**
 * Загрузка чека об оплате после регистрации (POST url или /api/registrations/:id/receipt, multipart: token, file).
 * Фото больше лимита сжимается в браузере (JPEG, до 1600 px по длинной стороне): nginx пропускает запросы до 1 МБ.
 */
import { useId, useState, type FormEvent } from 'react';
import { CircleCheck, Loader2, Upload } from 'lucide-react';
import { RECEIPT_MAX_BYTES } from '@shared/schemas';
import { useI18n } from '../i18n';

type State = { kind: 'idle' } | { kind: 'sending' } | { kind: 'done' } | { kind: 'error'; message: string };

/** Сжимает фото (JPEG/PNG/WEBP) до размера ниже лимита. PDF и уже маленькие файлы не трогает. */
export async function shrinkImage(file: File, max = RECEIPT_MAX_BYTES): Promise<File> {
  if (file.size <= max || !/^image\/(jpeg|png|webp)$/.test(file.type)) return file;
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) return file;
  for (const [side, quality] of [[1600, 0.82], [1280, 0.75], [1024, 0.7]] as const) {
    const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>(res => canvas.toBlob(res, 'image/jpeg', quality));
    if (blob && blob.size <= max) return new File([blob], file.name.replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg' });
  }
  return file;
}

export default function ReceiptUpload({ id, token, url }: { id: number; token: string; url?: string }) {
  const { t } = useI18n();
  const T = t.register.receipt;
  const uid = useId();
  const [file, setFile] = useState<File | null>(null);
  const [state, setState] = useState<State>({ kind: 'idle' });

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!file || state.kind === 'sending') return;
    if (!/^(image\/(jpeg|png|webp)|application\/pdf)$/.test(file.type)) { setState({ kind: 'error', message: T.type }); return; }
    setState({ kind: 'sending' });
    try {
      const ready = await shrinkImage(file);
      if (ready.size > RECEIPT_MAX_BYTES) { setState({ kind: 'error', message: T.size }); return; }
      const form = new FormData();
      form.set('token', token);
      form.set('file', ready, ready.name);
      const res = await fetch(url ?? `/api/registrations/${id}/receipt`, { method: 'POST', body: form, headers: { Accept: 'application/json' } });
      if (res.ok) { setState({ kind: 'done' }); setFile(null); return; }
      setState({ kind: 'error', message: res.status === 413 ? T.size : res.status === 422 ? T.type : T.failed });
    } catch {
      setState({ kind: 'error', message: T.failed });
    }
  };

  if (state.kind === 'done') {
    return (
      <div className="reg-receipt" role="status">
        <p><CircleCheck size={18} aria-hidden="true" /> {T.done}</p>
        <button type="button" className="btn btn-ghost" onClick={() => setState({ kind: 'idle' })}>{T.another}</button>
      </div>
    );
  }
  return (
    <form className="reg-receipt" onSubmit={submit} noValidate>
      <h3>{T.title}</h3>
      <p className="form-note">{T.hint}</p>
      <label htmlFor={`${uid}-file`} className="sr-only">{T.choose}</label>
      <input id={`${uid}-file`} type="file" accept="image/jpeg,image/png,image/webp,application/pdf"
        onChange={e => { setFile(e.target.files?.[0] ?? null); setState({ kind: 'idle' }); }} />
      {state.kind === 'error' && <p className="field-error" role="alert">{state.message}</p>}
      <button type="submit" className="btn btn-primary" disabled={!file || state.kind === 'sending'}>
        {state.kind === 'sending' ? <Loader2 size={17} className="spin" aria-hidden="true" /> : <Upload size={17} aria-hidden="true" />}
        {state.kind === 'sending' ? T.sending : T.send}
      </button>
    </form>
  );
}
