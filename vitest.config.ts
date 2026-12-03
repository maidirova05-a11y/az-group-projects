import path from 'node:path';
import { defineConfig } from 'vitest/config';

/**
 * Интеграционные тесты API: реальное Hono-приложение в процессе (app.request) + тестовая БД azgroup_test.
 * globalSetup — миграции, сид с reset и тестовые админы; setup — DATABASE_URL := TEST_DATABASE_URL до загрузки app/db.
 */
export default defineConfig({
  // server/lib/seo-html.ts читает словари src/i18n, а они ссылаются на @shared/* (как в tsconfig и vite.config).
  resolve: { alias: { '@shared': path.resolve(import.meta.dirname, 'shared') } },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    globalSetup: ['tests/global-setup.ts'],
    setupFiles: ['tests/setup.ts'],
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
