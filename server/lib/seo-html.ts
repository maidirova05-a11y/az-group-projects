/**
 * SEO для первого ответа сервера. Сайт — SPA: title, description, canonical и hreflang раньше ставил только JavaScript
 * (src/components/Seo.tsx), поэтому роботы без JS (соцсети, часть поисковиков, превью в мессенджерах) видели одну и ту же
 * русскую главную на любом адресе. Здесь те же значения подставляются в index.html на сервере по адресу и языку.
 * Тексты — из словарей src/i18n/ui (t.seo.pages), для /projects/<слаг> — из базы. Любой сбой → отдаём HTML как есть.
 */
import { LANGS, DEFAULT_LANG, type Lang } from '../../shared/i18n.js';
import { SITE_ROUTES, PROJECT_SLUG_RE, routePath } from '../../shared/routes.js';
import { ru } from '../../src/i18n/ui/ru.js';
import { kk } from '../../src/i18n/ui/kk.js';
import { en } from '../../src/i18n/ui/en.js';
import { buildPublicContent } from '../routes/public.js';
import type { PublicContent } from '../../shared/schemas.js';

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

const contentCache = new Map<Lang, { at: number; data: PublicContent }>();
async function content(lang: Lang): Promise<PublicContent> {
  const hit = contentCache.get(lang);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.data;
  const data = await buildPublicContent(lang);
  contentCache.set(lang, { at: Date.now(), data });
  return data;
}
const TTL_MS = 5 * 60_000;

/**
 * Текстовый снимок страницы для роботов: h1, описание, разделы и основной контент из базы. Кладётся в #root и сразу заменяется
 * React при загрузке; для людей скрыт (как .sr-only), поэтому вспышки нет. Тот же текст видит пользователь после отрисовки.
 */
function snapshot(t: (typeof DICT)[Lang], lang: Lang, path: string, c: PublicContent, h1: string, desc: string, project?: PublicContent['projects'][number], article?: PublicContent['news'][number]): string {
  const href = (p: string) => esc(routePath(p, lang));
  const li = (items: string[]) => (items.length ? `<ul>${items.map(x => `<li>${x}</li>`).join('')}</ul>` : '');
  const out: string[] = [`<h1>${esc(h1)}</h1>`, `<p>${esc(desc)}</p>`];
  const money = (n: number | null) => (n == null ? '' : n === 0 ? '' : ` — ${new Intl.NumberFormat('ru-RU').format(n)} ₸`);
  const events = () => c.programs.map(p => `<h3>${esc([p.name, p.subtitle].filter(Boolean).join(' — '))}</h3>${li(p.events.map(e => esc([e.label, e.place].filter(Boolean).join(', ') + money(e.price))))}`).join('');
  if (article) out.push(`<article><h2>${esc(article.title)}</h2><time>${esc(article.date)}</time>${article.body.split(/\n{2,}/).map(x => `<p>${esc(x)}</p>`).join('')}</article>`);
  else if (project) {
    out.push(`<h2>${esc(project.name)}</h2><p>${esc(project.tagline)}</p><p>${esc(project.description)}</p>`);
    const linked = c.programs.filter(p => p.projectSlug === project.slug);
    if (linked.length) out.push(`<h2>${esc(t.nav.events.label)}</h2>${linked.map(p => `<h3>${esc(p.name)}</h3>${li(p.events.map(e => esc([e.label, e.place].filter(Boolean).join(', ') + money(e.price))))}`).join('')}`);
  } else if (path === '/' || path === '/projects') {
    out.push(`<h2>${esc(t.nav.projects.label)}</h2>${li(c.projects.map(p => `<a href="${href(`/projects/${p.slug}`)}">${esc(p.name)}</a>: ${esc(p.tagline)}`))}`);
    if (path === '/') out.push(`<h2>${esc(t.nav.events.label)}</h2>${events()}`);
  } else if (path === '/events') out.push(events());
  else if (path === '/faq') out.push(c.faqs.map(f => `<h2>${esc(f.question)}</h2><p>${esc(f.answer)}</p>`).join(''));
  else if (path === '/news') out.push(li(c.news.slice(0, 50).map(n => `<a href="${href(`/news?id=${n.id}`)}">${esc(n.title)}</a> (${esc(n.date)})`)));
  else if (path === '/partners') out.push(li(c.partners.map(p => esc(p.name))));
  else if (path === '/about') out.push(`<h2>${esc(c.settings.about.title)}</h2>${li(c.settings.about.pillars.map(p => `<b>${esc(p.title)}</b>: ${esc(p.text)}`))}${li(c.settings.about.achievements.map(a => `${esc(a.value)} ${esc(a.label)}`))}`);
  else if (path === '/contacts') out.push(li([esc(c.settings.contacts.address), esc(c.settings.contacts.phone), esc(c.settings.contacts.email)]));
  const nav = (['/', '/events', '/projects', '/about', '/news', '/partners', '/faq', '/contacts', '/register', '/verify'] as const)
    .map(p => `<a href="${href(p)}">${esc(t.nav[p === '/' ? 'home' : (p.slice(1) as 'events')].label)}</a>`);
  out.push(`<nav>${li(nav)}</nav>`, `<p>${esc(t.layout.footerAbout)}</p>`);
  return `<div style="position:absolute;width:1px;height:1px;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap"><main>${out.join('')}</main></div>`;
}

const cache = new Map<string, { at: number; html: string }>();

const NOINDEX_RE = /(<meta\s+name="robots"\s+content=")[^"]*(")/;

/**
 * Ответ на адрес страницы: HTML и HTTP-статус. Неизвестный адрес и несуществующий проект — 404 с noindex
 * (раньше любой адрес отвечал 200 главной — Google считал такие страницы «ложными 404»). Сам сайт при этом открывается.
 */
export async function renderPage(template: string, pathname: string, search: string): Promise<{ html: string; status: 200 | 404 }> {
  if (!parseSitePath(pathname)) return { html: template.replace(NOINDEX_RE, '$1noindex, follow$2'), status: 404 };
  const html = await renderSeoHtml(template, pathname, search);
  return { html, status: /<meta\s+name="robots"\s+content="noindex/.test(html) ? 404 : 200 };
}

export async function renderSeoHtml(template: string, pathname: string, search: string): Promise<string> {
  const parsed = parseSitePath(pathname);
  if (!parsed) return template;
  const { lang, path, slug } = parsed;
  // Новости открываются как /news?id=N — канонический адрес с id, но тексты раздела (заголовок новости подставит JS).
  const id = path === '/news' ? /^\?id=(\d{1,9})$/.exec(search)?.[1] : undefined;
  const key = `${lang}|${path}|${slug ?? ''}|${id ?? ''}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.html;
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

  const c = await content(lang);
  let project: PublicContent['projects'][number] | undefined;
  let article: PublicContent['news'][number] | undefined;
  if (slug) {
    project = c.projects.find(p => p.slug === slug);
    if (!project) noindex = true;
    else {
      title = t.projects.page.seoTitle(project.name, project.tagline) + t.seo.titleSuffix;
      desc = clip(project.description || project.tagline) || desc;
      words = t.projects.page.seoKeywords(project.name, project.category, project.tagline);
    }
  }
  if (id) {
    article = c.news.find(n => n.id === Number(id));
    if (article) {
      title = article.title + t.seo.titleSuffix;
      desc = clip(article.body.replace(/\s+/g, ' ').trim()) || desc;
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
  const h1 = project ? project.name : article ? article.title : t.nav[path === '/' ? 'home' : (path.slice(1) as 'events')].title;
  h = h.replace('<div id="root"></div>', () => `<div id="root">${snapshot(t, lang, path, c, h1, desc, project, article)}</div>`);
  return h.replace('</head>', () => `${extra}  </head>`);
}
