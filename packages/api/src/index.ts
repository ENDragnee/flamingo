export { createApiHandler, createApp, openApiDocument, type ApiInfo } from "./app";
export {
  defaultDeps,
  type ApiDeps,
  type ApiModules,
  type RateLimitVerdict,
  type UseCaseError,
} from "./deps";
export type { BillingModuleDeps } from "./modules/billing";
export type { CallsModuleDeps } from "./modules/calls";
export type {
  InnBoardDeps,
  InnBookingDeps,
  InnFolioDeps,
  InnHousekeepingDeps,
  InnModuleDeps,
  InnRoomChargeDeps,
  InnRoomDeps,
  InnStayDeps,
} from "./modules/inn";
export type {
  LoungeBookingDeps,
  LoungeChoiceDeps,
  LoungeEndingDeps,
  LoungeListDeps,
  LoungeModuleDeps,
  LoungeSeatingDeps,
} from "./modules/lounge";
export type { MenuModuleDeps } from "./modules/menu";
export type { NotificationsModuleDeps } from "./modules/notifications";
export type {
  ReportingAuditLogDeps,
  ReportingDashboardDeps,
  ReportingExceptionsDeps,
  ReportingModuleDeps,
  ReportingRevenueDeps,
  ReportingTipsDeps,
} from "./modules/reporting";
export type {
  RequestConfirmDeps,
  RequestFormsDeps,
  RequestQueueDeps,
  RequestsGuestDeps,
  RequestsModuleDeps,
  SubmittedForm,
} from "./modules/requests";
export type { ServiceModuleDeps } from "./modules/service";
export type { FeatureFlagDeps, SettingsModuleDeps, SiteSettingsDeps } from "./modules/settings";
export type { RoleDeps, StaffAccountDeps, StaffModuleDeps } from "./modules/staff";
export type {
  StockHistoryDeps,
  StockItemDeps,
  StockModuleDeps,
  StockMovementDeps,
  StockRecipeDeps,
  StockServingsDeps,
} from "./modules/stock";
export type { VenueModuleDeps, VenueQrCodeDeps } from "./modules/venue";
export { ApiProblem } from "./errors";
export {
  requirePermission,
  requirePermissionInAnyScope,
  requirePrincipal,
  type PrincipalVariables,
} from "./middleware/principal";
export {
  createMemoryIdempotencyStore,
  IDEMPOTENCY_HEADER,
  idempotencyHeaders,
  idempotent,
  REPLAYED_HEADER,
  type IdempotencyClaim,
  type IdempotencyOptions,
  type IdempotencyStore,
  type StoredAnswer,
} from "./middleware/idempotency";
