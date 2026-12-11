/** Даты из «Календарь событий 2026–2027» (PDF, AZ Group, 10.12.2026). Неизвестные дни не предполагаются. */
export type CalendarCategory = 'science' | 'robotics' | 'international' | 'partners';
export interface CalendarEvent { label: string; place: string; start?: string; end?: string; monthOnly?: boolean; price?: number }
export interface CalendarProgram { id: string; name: string; subtitle: string; category: CalendarCategory; color: string; projectSlug?: string; paymentUrl?: string; events: CalendarEvent[] }
/** Оплата олимпиады Fibonacci через Kaspi (ссылка со старого сайта az-group.kz). */
export const FIBONACCI_KASPI = 'https://kaspi.kz/pay/CoursesUniversal?subservice_id=22909&region_id=19&started_from=share';
/** Стоимость одного участия в туре олимпиады Fibonacci, тенге. */
export const FIBONACCI_PRICE = 25000;
export const calendarCategories = [
  { id: 'science', label: 'Олимпиады и научный конгресс' },
  { id: 'robotics', label: 'Робототехника' },
  { id: 'international', label: 'Обучение за рубежом' },
  { id: 'partners', label: 'Мероприятия для партнёров' },
] as const;
const date = (label: string, start: string, place = 'Астана', end?: string): CalendarEvent => ({ label, start, place, end });
const month = (label: string, ym: string, place: string): CalendarEvent => {
  const [year, m] = ym.split('-').map(Number);
  return { label, place, start: `${ym}-01`, end: `${ym}-${new Date(year, m, 0).getDate()}`, monthOnly: true };
};
export const calendarPrograms: CalendarProgram[] = [
  { id: 'fibonacci-math', name: 'Fibonacci', subtitle: 'International Math Olympiad', category: 'science', color: '#e10926', projectSlug: 'fibonacci', paymentUrl: FIBONACCI_KASPI,
    events: [...[date('19 декабря 2026', '2026-12-19'), date('13 февраля 2027', '2027-02-13')].map(e => ({ ...e, price: FIBONACCI_PRICE })), date('17–21 апреля 2027', '2027-04-17', 'Анталья', '2027-04-21'), date('1–5 декабря 2027', '2027-12-01', 'Рим', '2027-12-05')] },
  { id: 'atlantia-science', name: 'Atlantia', subtitle: 'Science Olympiads', category: 'science', color: '#8557d5', projectSlug: 'atlantia',
    events: [date('12 декабря 2026', '2026-12-12'), date('16–20 января 2027', '2027-01-16', 'Анталья', '2027-01-20'), date('20 февраля 2027', '2027-02-20'), date('26–30 мая 2027', '2027-05-26', 'Барселона', '2027-05-30')] },
  { id: 'itecx', name: 'ITECX', subtitle: 'Научный конгресс', category: 'science', color: '#037f7a', projectSlug: 'itecx',
    events: [month('Январь 2027', '2027-01', 'Баку'), date('13 марта 2027 · республиканский отбор', '2027-03-13'), date('21–25 апреля 2027 · международный этап', '2027-04-21', 'Анталья', '2027-04-25'), date('24 сентября 2027 · республиканский отбор', '2027-09-24'), date('1–5 декабря 2027 · международный этап', '2027-12-01', 'Рим', '2027-12-05')] },
  { id: 'atlantia-stem', name: 'Atlantia STEM', subtitle: 'Олимпиады по робототехнике', category: 'robotics', color: '#bf58e1', projectSlug: 'atlantia',
    events: [month('Декабрь 2026 · квоты на Евразийский этап в Анталью', '2026-12', 'Онлайн'), date('16–20 января 2027', '2027-01-16', 'Анталья', '2027-01-20'), date('26–30 мая 2027', '2027-05-26', 'Барселона', '2027-05-30')] },
  { id: 'astana-tech-cup', name: 'Astana Tech Cup', subtitle: 'Чемпионат по робототехнике и дронам', category: 'robotics', color: '#2b6ae7', projectSlug: 'astanatechcup',
    events: [date('15–16 мая 2027', '2027-05-15', 'Астана', '2027-05-16'), month('Август 2027 · мировой финал', '2027-08', 'Китай')] },
  { id: 'fibonacci-robot', name: 'Fibonacci Robot', subtitle: 'International Robot Olympiad', category: 'robotics', color: '#ef4080',
    events: [date('27–28 февраля 2027', '2027-02-27', 'Астана', '2027-02-28'), date('21–25 апреля 2027', '2027-04-21', 'Анталья', '2027-04-25'), date('1–5 декабря 2027', '2027-12-01', 'Рим', '2027-12-05')] },
  // slug прежний (robocoach-academy): в календаре 2026–2027 программа называется RoboCoach International.
  { id: 'robocoach-academy', name: 'RoboCoach International', subtitle: 'Обучение учителей робототехнике', category: 'robotics', color: '#208239',
    events: [date('6–7 февраля 2027', '2027-02-06', 'Астана', '2027-02-07')] },
  { id: 'robocoach-cup', name: 'RoboCoach Cup', subtitle: 'Турнир для учителей', category: 'robotics', color: '#599415',
    events: [date('27 мая 2027', '2027-05-27')] },
  { id: 'ascora-fest', name: 'Ascora Fest', subtitle: 'Образовательная выставка', category: 'international', color: '#c9440b', projectSlug: 'ascora',
    events: [month('Сентябрь 2026', '2026-09', 'Астана'), month('Январь 2027', '2027-01', 'Астана')] },
  { id: 'ascora-international', name: 'Ascora International', subtitle: 'Зарубежные лагеря и образование', category: 'international', color: '#c723b1', projectSlug: 'ascora',
    events: [{ label: 'Лето 2027 · летние каникулы', place: 'Европа, Азия, США и другие страны', start: '2027-06-01', end: '2027-08-31', monthOnly: true }] },
  { id: 'award-ceremony', name: 'Award Ceremony', subtitle: 'Церемония награждения', category: 'partners', color: '#d7262e',
    events: [date('29 января 2027 · для партнёров, итоги года', '2027-01-29')] },
];
/** Склонение по числу: plural(5, ['программа', 'программы', 'программ']) → «программ». */
export const plural = (n: number, [one, few, many]: [string, string, string]): string => {
  const m10 = n % 10, m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
};
/** Итоги для Hero и фильтров: считаются из `calendarPrograms`, чтобы не расходиться с данными. */
export const calendarStats = {
  programs: calendarPrograms.length,
  events: calendarPrograms.reduce((n, p) => n + p.events.length, 0),
};
export type EventStatus = 'past' | 'current' | 'upcoming' | 'flexible';
export const toISODate = (d: Date): string => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Almaty', year: 'numeric', month: '2-digit', day: '2-digit',
}).format(d);
export function eventStatus(e: CalendarEvent, today: string): EventStatus {
  if (!e.start) return 'flexible';
  if ((e.end ?? e.start) < today) return 'past';
  if (e.start <= today && !e.monthOnly) return 'current';
  return 'upcoming';
}
export function nearestEvent(today: string) {
  return calendarPrograms.flatMap(program => program.events.map(event => ({ program, event })))
    .filter(({ event }) => event.start && !event.monthOnly && (event.end ?? event.start) >= today)
    .sort((a, b) => a.event.start!.localeCompare(b.event.start!))[0] ?? null;
}
