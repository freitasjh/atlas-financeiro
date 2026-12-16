import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { asc, eq, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import type { RulesReadPort } from '../../domain/ports';
import type { RuleItem } from '../../domain/types';
import { rules } from './rules.schema';

/**
 * Adapter PG de leitura. Toda consulta roda em transação com
 * `app.cliente_sub` definido (C2, sem `SET ROLE`) e filtra o dono
 * explicitamente, em defesa em profundidade à policy `rules_own`.
 */
@Injectable()
export class PgRulesRepository implements RulesReadPort {
  constructor(
    @InjectDrizzle('CLIENTE_DB')
    private readonly db: NodePgDatabase,
  ) {}

  async listByOwner(ownerSub: string): Promise<RuleItem[]> {
    return this.db.transaction(async (tx) => {
      await tx.execute(sql`SELECT set_config('app.cliente_sub', ${ownerSub}::text, true)`);
      return tx
        .select({
          keyword: rules.keyword,
          targetCategoryId: rules.targetCategoryId,
          priority: rules.priority,
        })
        .from(rules)
        .where(eq(rules.userId, ownerSub))
        .orderBy(asc(rules.priority), asc(rules.keyword), asc(rules.id));
    });
  }
}
