export { createDb, type CreateDbOptions, type Db } from "./client";
export {
  conditionalUpdate,
  RECORD_CHANGED,
  versionedUpdate,
  type RecordChanged,
  type UpdateManyAndReturn,
} from "./conditional-update";
export { currentTx, withTx, type Tx, type TxOptions, type TxScope } from "./tx";
export { createAuditStore, toAuditEntryData } from "./audit-store";
export { createFeatureFlagStore } from "./feature-flag-store";
export {
  createIdempotencyStore,
  type IdempotencyRecords,
  type IdempotentAnswer,
} from "./idempotency-store";
export { createOutboxStore, type OutboxEntry, type OutboxStore } from "./outbox-store";
export { createRoleStore, type StoredRole } from "./role-store";
export {
  seedFirstAdmin,
  type SeedFirstAdminOptions,
  type SeedFirstAdminResult,
} from "./seed-first-admin";
// Model types, enums and the Prisma namespace, for core infrastructure and auth.
export * from "./generated/prisma/client";
