/**
 * Раздел админки «Результаты олимпиад»: контракт API (типы и подписи полей).
 * Данные живут в базах сайтов Atlantia и Fibonacci (кабинет результатов), сюда не копируются — сервер AZ Group
 * читает их по служебному адресу /api/results/export (см. server/lib/olympiad-results.ts).
 */
import type { OlympiadSite } from './schemas';

/** Одна строка результата. Поля — ровно те, что хранит сайт олимпиады; subject/final есть только у Atlantia. */
export interface ResultDTO {
  /** Устойчивый номер строки (хэш: олимпиада + участник). */
  id: string;
  site: OlympiadSite;
  /** Олимпиада = этап, как в таблице результатов: «17.10.2026, Астана». */
  olympiad: string;
  /** Дата олимпиады YYYY-MM-DD (из этапа) или null. */
  date: string | null;
  /** Место проведения из этапа («Астана»). */
  venue: string;
  code: string;
  name: string;
  score: number;
  grade: string;
  school: string;
  city: string;
  /** Язык выполнения: ru | kk | en. */
  lang: string;
  /** Предмет (Atlantia): math | physics | chemistry | informatics | biology. */
  subject?: string;
  /** Atlantia: балл выше порога — прошёл в мировой финал. */
  final?: boolean;
  /** Почта родителя, по которой открыт кабинет результатов (бывает две — импорт --also). */
  emails: string[];
  /** Когда результаты этого этапа загружены на сайт (импорт), если известно. */
  publishedAt: string | null;
}

export interface ResultOlympiadDTO { key: string; date: string | null; venue: string; count: number; publishedAt: string | null; subjects: string[] }

export interface ResultsSiteInfo { site: OlympiadSite; label: string; configured: boolean }

export interface ResultsFacets {
  years: string[]; months: string[]; dates: string[]; cities: string[]; schools: string[]; grades: string[]; subjects: string[]; langs: string[];
  scoreMin: number | null; scoreMax: number | null;
}

export interface ResultsPage {
  items: ResultDTO[];
  /** Найдено с учётом фильтров. */
  total: number;
  /** Всего записей в выбранном проекте (и олимпиаде, если выбрана) без фильтров. */
  overall: number;
  facets: ResultsFacets;
  /** Когда данные получены с сайта олимпиады. stale — сайт сейчас не ответил, показаны последние полученные. */
  fetchedAt: string; stale: boolean;
}

export const RESULT_SORTS = ['name', 'date', 'score', 'published', 'code', 'grade', 'city'] as const;
export type ResultSort = (typeof RESULT_SORTS)[number];
export const RESULT_PAGE_SIZES = [25, 50, 100, 200] as const;

export const RESULT_SUBJECT_LABELS: Record<string, string> = {
  math: 'Математика', physics: 'Физика', chemistry: 'Химия', informatics: 'Информатика', biology: 'Биология',
};
export const RESULT_LANG_LABELS: Record<string, string> = { ru: 'русский', kk: 'казахский', en: 'английский' };
