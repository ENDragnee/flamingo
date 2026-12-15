export { configureApiClient, type ApiClient } from "./client";
export { ApiError, toApiError } from "./errors";

// Generated SDK functions and types (never hand-edited; `pnpm api:contract`).
export * from "./generated";
// TanStack Query `...Options` / `...Mutation` / `...QueryKey` helpers.
export * from "./generated/@tanstack/react-query.gen";
// Zod schemas for each OpenAPI component and operation (`z<Name>`).
export * from "./generated/zod.gen";
