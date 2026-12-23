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

/** Огни мигают редким переключением класса ny-b на <html>, а не CSS-анимацией: та перерисовывала бы страницу 60 раз в секунду. */
let lights = 0;
export function startLights(): () => void {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return () => {};
  if (!lights) lights = window.setInterval(() => { if (!document.hidden) document.documentElement.classList.toggle('ny-b'); }, 1800);
  return () => { clearInterval(lights); lights = 0; };
}

/** Есть ли у браузера видеоускорение. Без него каждый кадр любого движения рисует процессор. */
let gpu: boolean | undefined;
export function hasGpu(): boolean {
  if (gpu === undefined) {
    const gl = document.createElement('canvas').getContext('webgl', { failIfMajorPerformanceCaveat: true });
    const info = gl?.getExtension('WEBGL_debug_renderer_info');
    // Без видеокарты Chrome подставляет программную (SwiftShader, llvmpipe, Microsoft Basic Render)
    gpu = Boolean(gl) && !/swiftshader|llvmpipe|software|basic render/i.test(gl && info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : '');
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
  }
  return gpu;
}

/** Длительность, задержка и шаги анимации, выровненные по общим тактам: все слои меняются в одном кадре, 30 раз в секунду, без видеоускорения — 12. */
export function ticks(ms: number, delay = 0) {
  const tick = 1000 / (hasGpu() ? 30 : 12), n = Math.max(1, Math.round(ms / tick));
  return { duration: n * tick, delay: Math.round(delay / tick) * tick, easing: `steps(${n})`, iterations: Infinity };
}

/** Форма снежинки: луч (SVG-путь вверх от центра, длина до 10), повторённый n раз по кругу. */
export type Flake = { arm: string; n: number };

/**
 * Снегопад внутри box. Каждая снежинка — маленький отдельный слой с готовой траекторией: её двигает видеокарта,
 * страница не перерисовывается и скрипт в кадрах не участвует (холст во весь экран заметно тормозил).
 * Вне экрана — пауза, при «меньше движения» снежинки неподвижны.
 * soft — блоки с текстом: над ними снежинки размыты, чтобы не мешать читать.
 */
export function startSnow(box: HTMLElement, { density = 13000, max = 30, color = '#fff', shapes = [] as Flake[], colors = ['#fff'], soft = [] as (Element | null)[] } = {}): () => void {
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const rnd = (a: number, b: number) => a + Math.random() * (b - a);
  let w = 0, h = 0, visible = true;
  let runs: Animation[] = [];
  const sync = () => runs.forEach((a) => (visible && !still ? a.play() : a.pause()));
  const build = () => {
    const [nw, nh] = [box.clientWidth, box.clientHeight];
    // Адресная строка телефона чуть меняет высоту при прокрутке: из-за неё снег заново не создаём
    if (!nw || !nh || (nw === w && Math.abs(nh - h) < 120)) return;
    w = nw; h = nh;
    runs.forEach((a) => a.cancel());
    runs = [];
    const at = box.getBoundingClientRect();
    const zones = soft.flatMap((e) => (e ? [e.getBoundingClientRect()] : [])).map((b) => [b.left - at.left - 32, b.top - at.top - 24, b.right - at.left + 24, b.bottom - at.top + 24]);
    /** 0 — снежинка на открытом месте, 1 — целиком над текстом. */
    const under = (x: number, y: number) => zones.reduce((m, [l, t, e, b]) => Math.max(m, Math.min(1, Math.max(0, Math.min(x - l, e - x, y - t, b - y) / 24))), 0);
    const nodes: HTMLElement[] = [];
    const drop = (x: number, v: number, sway: number, spin: number, looks: { background: string; size: number; alpha: (k: number) => number }[]) => {
      const phase = rnd(0, 7), turn = rnd(0, 360), waves = h / 260, steps = zones.length ? 32 : 14, time = (h + 40) / v * 1000, delay = -Math.random() * time;
      for (const { background, size, alpha } of looks) {
        const e = document.createElement('i');
        e.style.cssText = `position:absolute;left:0;top:0;width:${size}px;height:${size}px;margin:${-size / 2}px;border-radius:50%;background:${background}`;
        nodes.push(e);
        runs.push(e.animate(Array.from({ length: steps + 1 }, (_, i) => {
          const t = i / steps, px = x + Math.sin(phase + t * waves * 3) * sway, py = -20 + t * (h + 40);
          return { transform: `translate(${px.toFixed(1)}px,${py.toFixed(1)}px) rotate(${(turn + spin * t * time / 1000).toFixed(1)}deg)`, opacity: alpha(under(px, py)) };
        }), ticks(time, delay)));
      }
    };
    const n = Math.min(max, Math.round(w * h / density));
    for (let i = 0; i < n; i++) {
      const r = rnd(.9, 3.2) ** 1.05;
      drop(rnd(0, w), 10 + r * 11, r * 5, 0, [{ background: color, size: r * 2, alpha: (k) => (.35 + r / 6) * (1 - .7 * k) }]);
    }
    // Крупные узорные снежинки: медленно кружатся и покачиваются
    const m = shapes.length ? Math.max(9, Math.min(26, Math.round(w * h / 32000))) : 0;
    for (let i = 0; i < m; i++) {
      const r = rnd(6, 14), tint = colors[i % colors.length], { arm, n: arms } = shapes[i % shapes.length];
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-12 -12 24 24"><g fill="none" stroke="${tint}" stroke-width="${(12 / r).toFixed(2)}" stroke-linecap="round" stroke-linejoin="round">${Array.from({ length: arms }, (_, j) => `<path d="${arm}" transform="rotate(${j * 360 / arms})"/>`).join('')}</g></svg>`;
      const looks = [{ background: `url("data:image/svg+xml,${encodeURIComponent(svg)}") center/100% 100%`, size: r * 2.4, alpha: (k: number) => .9 * (1 - k) }];
      if (zones.length) looks.push({ background: `radial-gradient(closest-side,${tint},${tint}00)`, size: r * 3, alpha: (k) => .5 * k });
      drop((i + Math.random()) * w / m, 14 + r * 2, 16, rnd(-23, 23), looks);
    }
    box.replaceChildren(...nodes);
    sync();
  };
  const ro = new ResizeObserver(build);
  ro.observe(box);
  const io = new IntersectionObserver((es) => { visible = es[es.length - 1].isIntersecting; sync(); });
  io.observe(box);
  return () => { ro.disconnect(); io.disconnect(); runs.forEach((a) => a.cancel()); box.replaceChildren(); };
}
