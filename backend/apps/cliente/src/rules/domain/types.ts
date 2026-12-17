/**
 * Item de regra de OFX servido por `GET /rules`.
 * Nenhum campo de dono: o dono é `Principal.sub`, decidido no servidor.
 */
export interface RuleItem {
  readonly keyword: string;
  readonly targetCategoryId: string;
  readonly priority: number;
}
