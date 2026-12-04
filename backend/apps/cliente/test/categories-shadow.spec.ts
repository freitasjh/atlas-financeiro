import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * RF-05 — delete EM SOMBRA. O endpoint/teste existem, mas o frontend NÃO fia:
 * store/screen continuam importando o service legado e nenhum chama
 * `DELETE /categories` até `transactions` migrar (R3; ADR-001 §9).
 */
const ROOT = path.resolve(process.cwd(), '..');
const CATEGORIES = path.join(ROOT, 'frontend/src/modules/categories');
const STORE = path.join(CATEGORIES, 'store/categories.store.ts');
const SCREEN = path.join(CATEGORIES, 'pages/CategoriesScreen.tsx');
const LEGACY_SERVICE = path.join(CATEGORIES, 'service/categories.service.ts');
const CONTROLLER = path.join(
  process.cwd(),
  'apps/cliente/src/categories/categories.controller.ts',
);

describe('RF-05 — delete em sombra (frontend não troca)', () => {
  it('whenStoreAndScreenRead_thenStillImportLegacyService', () => {
    for (const file of [STORE, SCREEN]) {
      expect(existsSync(file), `${file} existe`).toBe(true);
      const source = readFileSync(file, 'utf8');
      expect(source, `${file} importa o service legado`).toMatch(
        /service\/categories\.service/,
      );
      expect(source, `${file} não importa categories.http`).not.toMatch(
        /categories\.http/,
      );
    }
    expect(existsSync(LEGACY_SERVICE), 'service legado preservado').toBe(true);
  });

  it('whenFrontendFilesScanned_thenNoDeleteHttpCall', () => {
    const sources = [STORE, SCREEN].map((file) => readFileSync(file, 'utf8'));
    const combined = sources.join('\n');
    expect(combined).not.toMatch(/method\s*:\s*['"]DELETE['"]/);
    expect(combined).not.toMatch(/delete\s*\(\s*['"`]\/categories/);
  });

  it('whenBackendControllerRead_thenDeleteRouteExistsButIsNotUsedByFrontend', () => {
    const controller = readFileSync(CONTROLLER, 'utf8');
    expect(controller).toMatch(/@Delete\(':id'\)/);

    const frontend = [STORE, SCREEN]
      .map((file) => readFileSync(file, 'utf8'))
      .join('\n');
    expect(frontend).not.toContain('/categories/');
  });
});
