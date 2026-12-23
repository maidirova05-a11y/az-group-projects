import { useEffect, useRef, useState } from 'react';
import { Snowflake } from 'lucide-react';
import { garland, readSnow, saveSnow, startLights, startSnow } from '../content/newyear';
import { useT } from '../i18n';
import './newyear.css';

const LIGHTS = garland('#6b7a86', ['#e0142f', '#f2b134', '#2f9e6e']);

/** Гирлянда по верхнему краю шапки — на всех страницах. */
export function Garland() {
  useEffect(startLights, []);
  return <div className="ny-garland" aria-hidden="true">{LIGHTS.map((backgroundImage, i) => <i key={i} style={{ backgroundImage }} />)}</div>;
}

/** Ёлка с основанием в точке (x, y); lit — наряженная: звезда и огни. */
function Fir({ x, y, h, tone, lit = false }: { x: number; y: number; h: number; tone: 'far' | 'near'; lit?: boolean }) {
  const tiers = [[0, .4, .19], [.2, .64, .27], [.42, .9, .35]];
  return (
    <g transform={`translate(${x} ${y - h})`} className={`ny-fir ny-fir-${tone}`}>
      <rect x={-h * .03} y={h * .86} width={h * .06} height={h * .14} className="ny-trunk" />
      {[...tiers].reverse().map(([a, b, w]) => {
        const [t, m, l] = [a * h, w * h, b * h];
        return (
          <g key={a}>
            <path d={`M0 ${t}Q${m * .3} ${t + (l - t) * .65} ${m} ${l}Q0 ${l + h * .07} ${-m} ${l}Q${-m * .3} ${t + (l - t) * .65} 0 ${t}Z`} />
            <path className="ny-cap" d={`M0 ${t}Q${-m * .3} ${t + (l - t) * .65} ${-m} ${l}Q${-m * .62} ${l + h * .02} ${-m * .5} ${l - h * .05}Q${-m * .3} ${l - h * .02} ${-m * .22} ${l - h * .12}Q${-m * .02} ${t + (l - t) * .4} 0 ${t}Z`} />
          </g>
        );
      })}
      {lit && (
        <>
          {[[.05, .2], [-.04, .33], [.13, .37], [.02, .49], [.19, .59], [-.09, .6], [.08, .7], [.25, .83], [-.05, .84], [.12, .9], [-.2, .87]].map(([dx, dy], i) => (
            <circle key={i} cx={dx * h} cy={dy * h} r={h * .02} className={`ny-bulb ny-bulb-${i % 3}`} />
          ))}
          <path className="ny-star" transform={`translate(0 ${-h * .02}) scale(${h / 230})`} d="M0-17 4.6-5.6 16.8-5 7.4 2.8 10.4 14.6 0 8-10.4 14.6-7.4 2.8-16.8-5-4.6-5.6Z" />
        </>
      )}
    </g>
  );
}

/** Классические шестилучевые снежинки; каждая пятая — розоватая, в тон фирменному красному. */
const SNOW = {
  shapes: [
    { arm: 'M0 0V-10M0-4.5-2.6-6.7M0-4.5 2.6-6.7M0-7.3-1.8-8.9M0-7.3 1.8-8.9', n: 6 },
    { arm: 'M0 0V-9.5M0-6-2.4-8.2M0-6 2.4-8.2M0-3 2.6-1.5', n: 6 },
  ],
  colors: ['#ffffff', '#7fb2d6', '#ffffff', '#7fb2d6', '#f0a0ad'],
};

/** Зимний пейзаж баннера: лес, снегопад и сугроб, на котором сидит талисман. */
export function WinterScene({ snow }: { snow: boolean }) {
  const sky = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!snow || !sky.current) return;
    const hero = sky.current.closest('.hero');
    return startSnow(sky.current, { ...SNOW, soft: ['.hero-copy', '.panel-head'].map((s) => hero?.querySelector(s) ?? null) });
  }, [snow]);
  return (
    <>
      <div className="ny-scene" aria-hidden="true">
        <svg className="ny-hills" viewBox="0 0 1200 120" preserveAspectRatio="none"><path d="M0 74Q190 22 420 62T820 44T1200 26V120H0Z" /></svg>
        <svg className="ny-forest" viewBox="0 0 640 300" preserveAspectRatio="xMaxYMax meet">
          <Fir x={64} y={272} h={82} tone="far" /><Fir x={128} y={270} h={112} tone="far" /><Fir x={196} y={264} h={138} tone="far" />
          <Fir x={418} y={262} h={176} tone="far" /><Fir x={600} y={262} h={200} tone="far" />
          <Fir x={284} y={282} h={222} tone="near" lit /><Fir x={362} y={284} h={122} tone="near" /><Fir x={216} y={286} h={78} tone="near" />
        </svg>
        {snow && <div className="ny-snow" ref={sky} />}
      </div>
      <div className="ny-drift" aria-hidden="true">
        <svg viewBox="0 0 1200 70" preserveAspectRatio="none"><path d="M0 48Q160 26 380 46T760 34Q960 0 1200 22V70H0Z" /></svg>
      </div>
    </>
  );
}

/** Колпак на шлеме талисмана: координаты — в системе картинки 720×720. */
export function SantaHat() {
  const fur = Array.from({ length: 10 }, (_, i) => { const t = i / 9; return [26 + 268 * t, 190 + 60 * t * (1 - t), i % 2 ? 23 : 26]; });
  return (
    <svg className="ny-hat" viewBox="0 0 345 235" aria-hidden="true">
      <defs>
        <linearGradient id="ny-hat-red" x1="0" y1="0" x2=".7" y2="1"><stop offset="0" stopColor="#f0415a" /><stop offset=".45" stopColor="#cd0929" /><stop offset="1" stopColor="#8d061c" /></linearGradient>
        <radialGradient id="ny-hat-fur" cx=".4" cy=".3" r=".8"><stop offset="0" stopColor="#fff" /><stop offset=".6" stopColor="#f3f1ee" /><stop offset="1" stopColor="#cfd3da" /></radialGradient>
      </defs>
      <path fill="url(#ny-hat-red)" d="M32 190C40 104 96 26 176 22C256 18 312 70 318 146L300 150C290 116 268 104 252 108C270 134 282 162 286 194Z" />
      <path fill="#7d0418" opacity=".45" d="M176 50C214 56 240 78 252 108C270 134 282 162 286 194L262 196C258 140 226 84 176 50Z" />
      {fur.map(([x, y, r]) => <circle key={x} cx={x} cy={y} r={r} fill="url(#ny-hat-fur)" />)}
      <circle cx="310" cy="162" r="27" fill="url(#ny-hat-fur)" />
    </svg>
  );
}

/** Поздравление в шапке баннера и выключатель снега. */
export function Greeting({ year, snow, onSnow }: { year: number; snow: boolean; onSnow: (on: boolean) => void }) {
  const t = useT().home.newYear;
  const label = snow ? t.snowOff : t.snowOn;
  return (
    <p className="ny-greeting">
      <strong>{t.greeting(year)}</strong>
      <button type="button" className="icon-btn" aria-label={label} title={label} data-on={snow} onClick={() => { saveSnow(!snow); onSnow(!snow); }}><Snowflake size={20} aria-hidden="true" /></button>
    </p>
  );
}

export function useSnow() {
  return useState(readSnow);
}
