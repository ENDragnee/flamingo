import type { StaffActor } from "@waldo/capabilities";
import type { NotificationView } from "@waldo/contracts";
import type { Result } from "@waldo/shared";
import type { UseCaseError } from "../../deps";

/**
 * Notifications (FEATURE-0307): the caller's own inbox, so no permission
 * is checked; `headers` are the request's.
 */
export interface NotificationsModuleDeps {
  list(actor: StaffActor): Promise<NotificationView[]>;
  dismiss(
    actor: StaffActor,
    id: string,
    headers: Headers,
  ): Promise<Result<NotificationView, UseCaseError>>;
}
