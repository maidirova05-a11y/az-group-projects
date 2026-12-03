/**
 * SEO для первого ответа сервера. Сайт — SPA: title, description, canonical и hreflang раньше ставил только JavaScript
 * (src/components/Seo.tsx), поэтому роботы без JS (соцсети, часть поисковиков, превью в мессенджерах) видели одну и ту же
 * русскую главную на любом адресе. Здесь те же значения подставляются в index.html на сервере по адресу и языку.
 * Тексты — из словарей src/i18n/ui (t.seo.pages), для /projects/<слаг> — из базы. Любой сбой → отдаём HTML как есть.
 */
import { eq, and } from 'drizzle-orm';
import { LANGS, DEFAULT_LANG, type Lang } from '../../shared/i18n.js';
import { SITE_ROUTES, PROJECT_SLUG_RE, routePath } from '../../shared/routes.js';
import { ru } from '../../src/i18n/ui/ru.js';
import { kk } from '../../src/i18n/ui/kk.js';
import { en } from '../../src/i18n/ui/en.js';
import { db, schema } from '../db/client.js';

const SITE = (process.env.SITE_ORIGIN || 'https://www.azgroup.kz').replace(/\/+$/, '');
const DICT = { ru, kk, en } as const;
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const clip = (s: string, n = 160) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

interface Parsed { lang: Lang; path: string; slug?: string }

/** /kk/events → { kk, /events }; не наш адрес → null. */
export function parseSitePath(pathname: string): Parsed | null {
  let lang: Lang = DEFAULT_LANG;
  let p = pathname.replace(/\/+$/, '') || '/';
  const m = /^\/(kk|en)(\/.*)?$/.exec(p);
  if (m) { lang = m[1] as Lang; p = m[2] || '/'; }
  if ((SITE_ROUTES as readonly string[]).includes(p)) return { lang, path: p };
  const pr = /^\/projects\/([^/]+)$/.exec(p);
  if (pr && PROJECT_SLUG_RE.test(pr[1])) return { lang, path: '/projects', slug: pr[1] };
  return null;
}

const cache = new Map<string, { at: number; html: string }>();
const TTL = 5 * 60_000;

export async function renderSeoHtml(template: string, pathname: string, search: string): Promise<string> {
  const parsed = parseSitePath(pathname);
  if (!parsed) return template;
  const { lang, path, slug } = parsed;
  // Новости открываются как /news?id=N — канонический адрес с id, но тексты раздела (заголовок новости подставит JS).
  const id = path === '/news' ? /^\?id=(\d{1,9})$/.exec(search)?.[1] : undefined;
  const key = `${lang}|${path}|${slug ?? ''}|${id ?? ''}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit.html;
  try {
    const html = await build(template, lang, path, slug, id);
    if (cache.size > 500) cache.clear();
    cache.set(key, { at: Date.now(), html });
    return html;
  } catch (e) {
    console.error('seo-html:', e);
    return template;
  }
}

async function build(template: string, lang: Lang, path: string, slug: string | undefined, id: string | undefined): Promise<string> {
  const t = DICT[lang];
  const pageKey = (path === '/' ? 'home' : path.slice(1)) as keyof typeof t.seo.pages;
  const page = t.seo.pages[pageKey];
  let title: string = page.title, desc: string = page.description, words: string = page.keywords;
  let suffix = slug ? `/${slug}` : id ? `?id=${id}` : '';
  let noindex = false;

  if (slug) {
    const { projects } = schema;
    const [row] = await db().select().from(projects).where(and(eq(projects.slug, slug), eq(projects.published, true))).limit(1);
    if (!row) noindex = true;
    else {
      const tr = (row.translations as Partial<Record<Lang, { name?: string; tagline?: string; description?: string; category?: string }>>)[lang] ?? {};
      const name = tr.name || row.name, tagline = tr.tagline || row.tagline, category = tr.category || row.category;
      title = t.projects.page.seoTitle(name, tagline) + t.seo.titleSuffix;
      desc = clip(tr.description || row.description || tagline) || desc;
      words = t.projects.page.seoKeywords(name, category, tagline);
    }
  }
  if (id) {
    const { news } = schema;
    const [row] = await db().select().from(news).where(and(eq(news.id, Number(id)), eq(news.published, true))).limit(1);
    if (row) {
      const tr = (row.translations as Partial<Record<Lang, { title?: string; body?: string }>>)[lang] ?? {};
      title = (tr.title || row.title) + t.seo.titleSuffix;
      desc = clip((tr.body || row.body).replace(/\s+/g, ' ').trim()) || desc;
    } else suffix = '';
  }

  const url = (l: Lang) => `${SITE}${routePath(`${path}${suffix}`, l)}`;
  // repl: строка; $1/$2 в ней — группы regexp (до и после значения атрибута). Функция-замена, чтобы «$» в текстах не ломал подстановку.
  const set = (h: string, re: RegExp, repl: string) => h.replace(re, (...m: string[]) => repl.replace(/\$([12])/g, (_x, n: string) => m[Number(n)] ?? ''));
  let h = template;
  h = set(h, /<html lang="[^"]*"/, `<html lang="${lang}"`);
  h = set(h, /<title>[\s\S]*?<\/title>/, `<title>${esc(title)}</title>`);
  h = set(h, /(<meta\s+name="description"\s+content=")[^"]*(")/, `$1${esc(desc)}$2`);
  h = set(h, /(<meta\s+name="keywords"\s+content=")[^"]*(")/, `$1${esc(words)}$2`);
  h = set(h, /(<meta\s+property="og:title"\s+content=")[^"]*(")/, `$1${esc(title)}$2`);
  h = set(h, /(<meta\s+property="og:description"\s+content=")[^"]*(")/, `$1${esc(desc)}$2`);
  h = set(h, /(<meta\s+property="og:locale"\s+content=")[^"]*(")/, `$1${t.seo.ogLocale}$2`);
  if (noindex) h = set(h, /(<meta\s+name="robots"\s+content=")[^"]*(")/, '$1noindex, follow$2');
  const extra = [
    `<link rel="canonical" href="${esc(url(lang))}" />`,
    ...LANGS.map(l => `<link rel="alternate" hreflang="${l}" href="${esc(url(l))}" />`),
    `<link rel="alternate" hreflang="x-default" href="${esc(url(DEFAULT_LANG))}" />`,
    `<meta property="og:url" content="${esc(url(lang))}" />`,
    `<meta name="twitter:title" content="${esc(title)}" />`,
    `<meta name="twitter:description" content="${esc(desc)}" />`,
  ].map(x => `    ${x}\n`).join('');
  return h.replace('</head>', () => `${extra}  </head>`);
}
