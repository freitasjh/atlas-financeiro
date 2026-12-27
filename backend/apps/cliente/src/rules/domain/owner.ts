import { RulesNotFoundError } from './errors';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** `Principal.sub` é string; `user_id` é uuid. Não-UUID falha fechado em 404. */
export function assertOwnerSub(ownerSub: string): string {
  if (!UUID.test(ownerSub)) throw new RulesNotFoundError();
  return ownerSub;
}
