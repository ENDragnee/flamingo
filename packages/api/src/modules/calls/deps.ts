import type { StaffActor } from "@waldo/capabilities";
import type { GuestCallResult, TableCallView } from "@waldo/contracts";
import type { Result } from "@waldo/shared";
import type { UseCaseError } from "../../deps";

/**
 * Guest calls (FEATURE-0307, EPIC-03/D7). `list` and `attend` check
 * `service.call.attend` themselves; `guestCall` is the public, signed-out
 * call from a table's QR page.
 */
export interface CallsModuleDeps {
  list(actor: StaffActor): Promise<TableCallView[]>;
  attend(
    actor: StaffActor,
    id: string,
    headers: Headers,
  ): Promise<Result<TableCallView, UseCaseError>>;
  guestCall(qrCode: string, headers: Headers): Promise<Result<GuestCallResult, UseCaseError>>;
}
