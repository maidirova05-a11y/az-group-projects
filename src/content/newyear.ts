/**
 * Новогоднее оформление: сезон по дате, гирлянда и снег.
 * Включается само 15 декабря и выключается 15 января (время Астаны, UTC+5) — каждый год, без правок и деплоя.
 */
const ASTANA_MS = 5 * 3600_000;

/** Наступающий (в декабре) или наступивший (в январе) год; вне сезона — null. */
export function newYear(now = Date.now()): number | null {
  const d = new Date(now + ASTANA_MS);
  const [y, m, day] = [d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()];
  if (m === 11 && day >= 15) return y + 1;
  return m === 0 && day <= 14 ? y : null;
}

const SNOW_KEY = 'ny-snow';
export const readSnow = () => { try { return localStorage.getItem(SNOW_KEY) !== 'off'; } catch { return true; } };
export const saveSnow = (on: boolean) => { try { if (on) localStorage.removeItem(SNOW_KEY); else localStorage.setItem(SNOW_KEY, 'off'); } catch { /* приватный режим */ } };

/** Слои гирлянды (повторяющийся фон): провод с лампочками и две группы свечения, которые мигают по очереди. */
export function garland(wire: string, colors: string[]): [string, string, string] {
  const W = 168, n = 6;
  const at = (i: number) => { const t = (i + .5) / n; return [W * t, 2 + 4 * 5 * t * (1 - t)]; };
  const svg = (body: string) => `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="22">${body}</svg>`)}")`;
  const each = (f: (x: number, y: number, c: string, i: number) => string) => Array.from({ length: n }, (_, i) => { const [x, y] = at(i); return f(x, y, colors[i % colors.length], i); }).join('');
  const glow = (odd: number) => svg(each((x, y, c, i) => (i % 2 === odd ? `<circle cx="${x}" cy="${y + 5}" r="7" fill="${c}" opacity=".28"/><ellipse cx="${x}" cy="${y + 5}" rx="2.8" ry="4" fill="${c}"/><circle cx="${x - 1}" cy="${y + 3.8}" r="1" fill="#fff" opacity=".9"/>` : '')));
  return [
    svg(`<path d="M0 2Q${W / 2} 12 ${W} 2" fill="none" stroke="${wire}" stroke-width="1.2"/>${each((x, y, c) => `<path d="M${x - 1.6} ${y - .6}h3.2v2h-3.2z" fill="${wire}"/><ellipse cx="${x}" cy="${y + 5}" rx="2.7" ry="3.9" fill="${c}" opacity=".55"/>`)}`),
    glow(0), glow(1),
  ];
}

/** Форма снежинки: луч (SVG-путь вверх от центра, длина до 10), повторённый n раз по кругу. */
export type Flake = { arm: string; n: number };
const flakePath = ({ arm, n }: Flake) => {
  const one = new Path2D(arm), all = new Path2D();
  for (let i = 0; i < n; i++) all.addPath(one, new DOMMatrix().rotate(i * 360 / n));
  return all;
};

/** Снегопад в canvas поверх родителя. Вне экрана и в фоновой вкладке не рисуется; при «меньше движения» — один неподвижный кадр. */
export function startSnow(canvas: HTMLCanvasElement, { density = 11000, max = 90, color = '#fff', shapes = [] as Flake[], colors = ['#fff'] } = {}): () => void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return () => {};
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const paths = shapes.map(flakePath);
  let w = 0, h = 0, raf = 0, last = 0, visible = true;
  let big: { x: number; y: number; r: number; v: number; p: number; s: number; c: string; k: number }[] = [];
  let flakes: { x: number; y: number; r: number; v: number; p: number }[] = [];
  const draw = (t: number) => {
    const dt = Math.min(t - last, 50) / 1000; last = t;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = color;
    for (const f of flakes) {
      f.y += f.v * dt;
      if (f.y > h + 5) { f.y = -5; f.x = Math.random() * w; }
      ctx.globalAlpha = .35 + f.r / 5;
      ctx.beginPath();
      ctx.arc(f.x + Math.sin(t / 1900 + f.p) * f.r * 5, f.y, f.r, 0, 7);
      ctx.fill();
    }
    // Крупные узорные снежинки: медленно кружатся и покачиваются
    ctx.lineCap = ctx.lineJoin = 'round';
    for (const f of big) {
      f.y += f.v * dt;
      if (f.y > h + 16) { f.y = -16; f.x = Math.random() * w; }
      ctx.save();
      ctx.translate(f.x + Math.sin(t / 2300 + f.p) * 16, f.y);
      ctx.rotate(f.p + t / 1000 * f.s);
      ctx.scale(f.r / 10, f.r / 10);
      ctx.globalAlpha = .9; ctx.strokeStyle = f.c; ctx.lineWidth = 12 / f.r;
      ctx.stroke(paths[f.k]);
      ctx.restore();
    }
  };
  const loop = (t: number) => { draw(t); raf = requestAnimationFrame(loop); };
  const sync = () => {
    cancelAnimationFrame(raf);
    if (still) draw(0);
    else if (visible && !document.hidden) { last = performance.now(); raf = requestAnimationFrame(loop); }
  };
  const ro = new ResizeObserver(() => {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    w = canvas.clientWidth; h = canvas.clientHeight;
    canvas.width = w * dpr; canvas.height = h * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const n = Math.min(max, Math.round(w * h / density));
    flakes = Array.from({ length: n }, () => { const r = .9 + Math.random() ** 2 * 2.4; return { x: Math.random() * w, y: Math.random() * h, r, v: 10 + r * 11, p: Math.random() * 7 }; });
    const m = paths.length ? Math.max(9, Math.min(34, Math.round(w * h / 26000))) : 0;
    big = Array.from({ length: m }, (_, i) => { const r = 6 + Math.random() * 8; return { x: (i + Math.random()) * w / m, y: Math.random() * h, r, v: 14 + r * 2, p: Math.random() * 7, s: (Math.random() - .5) * .8, c: colors[i % colors.length], k: i % paths.length }; });
    sync();
  });
  ro.observe(canvas);
  const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; sync(); });
  io.observe(canvas);
  document.addEventListener('visibilitychange', sync);
  return () => { cancelAnimationFrame(raf); ro.disconnect(); io.disconnect(); document.removeEventListener('visibilitychange', sync); };
}
