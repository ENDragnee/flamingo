/**
 * What a module's `services/` may use from `@waldo/db` at run time: the
 * transaction a use case runs in, and the stale-write refusal a conditional
 * write returns (DEC-0020). Everything else of `@waldo/db` belongs in
 * `repositories/` (DEC-0044, EPIC-11/D3); services import its types only.
 */
export { RECORD_CHANGED, withTx } from "@waldo/db";
