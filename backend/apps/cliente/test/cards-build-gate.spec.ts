import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/** RF-01 — registro do módulo e ausência de dependência de borda alheia. */
const ROOT = process.cwd();

describe('RF-01 — CardsModule registrado', () => {
  it('whenAppModuleIsRead_thenCardsModuleIsImportedAndListed', () => {
    const source = readFileSync(path.join(ROOT, 'apps/cliente/src/app.module.ts'), 'utf8');
    expect(source).toContain("import { CardsModule } from './cards/cards.module'");
    expect(source).toMatch(/imports:\s*\[[\s\S]*CardsModule/);
  });

  it('whenFacadeIsBuilt_thenControllerDeclaresFrozenRoutesUnderAuthGuard', () => {
    const source = readFileSync(
      path.join(ROOT, 'apps/cliente/src/cards/cards.controller.ts'),
      'utf8',
    );
    expect(source).toContain("@Controller('credit-cards')");
    expect(source).toContain("@Controller('invoices')");
    expect(source).toContain('@UseGuards(AuthGuard)');
    for (const route of [
      '@Get()',
      '@Post()',
      "@Post('set-default')",
      "@Post('purchases')",
      "@Post('installments')",
      "@Post(':id/pay')",
      "@Post(':id/recalc')",
    ]) {
      expect(source, route).toContain(route);
    }
  });

  it('whenMigrationFileIsNamed_thenItIs008Additive', () => {
    expect(readFileSync(path.join(ROOT, 'migrations/008_cliente_cards.sql'), 'utf8')).toContain(
      'CREATE TABLE IF NOT EXISTS',
    );
  });
});
