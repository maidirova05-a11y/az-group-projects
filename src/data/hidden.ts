/**
 * Проекты, временно скрытые с сайта (просьба владельца, 23.12.2026): slug проекта.
 * Вместе с проектом скрываются его программа и даты в календаре, форме регистрации, поиске и карте сайта.
 * В админке и базе всё остаётся как есть; чтобы вернуть проект — убрать его slug отсюда.
 */
export const HIDDEN_PROJECTS: readonly string[] = ['astanatechcup', 'smarthub', 'onerlab'];

export const isHiddenProject = (slug: string | null | undefined) => slug != null && HIDDEN_PROJECTS.includes(slug);

/** Убирает скрытые проекты и их программы из публичного контента. */
export function withoutHidden<T extends { projects: { slug: string }[]; programs: { projectSlug?: string | null }[] }>(content: T): T {
  return {
    ...content,
    projects: content.projects.filter(p => !isHiddenProject(p.slug)),
    programs: content.programs.filter(p => !isHiddenProject(p.projectSlug)),
  };
}
