import type { StaffActor } from "@waldo/capabilities";
import type {
  ConfirmLoungeRequest,
  ConfirmRoomRequest,
  DeclineRequest,
  PublicLoungeRequest,
  PublicRoomRequest,
  RequestDetailView,
  RequestList,
  RequestListQuery,
  RequestReceived,
  RequestView,
} from "@waldo/contracts";
import type { Result } from "@waldo/shared";
import type { UseCaseError } from "../../deps";

/*
 * Website requests (EPIC-08), one group per feature so each is built and
 * wired on its own. Each staff call checks its permissions itself
 * (DEC-0017, D8), as the route's middleware already did; `headers` are the
 * request's, for the audit entries. A group the app leaves out answers
 * `unavailable`. Changing a signature here is a shared edit: tell the
 * coordinator.
 */

/**
 * The guest side the base wires (FEATURE-0801; D5, D7): the form token,
 * signed by the app with the `public-form:` key, and the text a guest reads
 * while requests are closed.
 */
export interface RequestsGuestDeps {
  /** A new form token, `{issuedAt}.{mac}`. */
  issueToken(): string;
  /** The token's age in milliseconds, or `null` when it is malformed or forged. */
  tokenAge(token: string): number | null;
  /** "Online requests are closed. Please call Flamingo on {sitePhone}." */
  closedMessage(): Promise<string>;
}

/** What the route learnt of the form before the use case runs (D5). */
export interface SubmittedForm {
  /** `RequestsGuestDeps.tokenAge` of `formToken`: `null` for a missing, malformed or forged one. */
  tokenAgeMs: number | null;
}

/**
 * The public forms (FEATURE-0802; D3 to D6, D15). A guest has no actor.
 * Both answer the same 201 for a saved request and a silent drop; a phone
 * over its limit is `rate_limited` with `details.retryAfter` in seconds,
 * which the route sends as `Retry-After`.
 */
export interface RequestFormsDeps {
  room(
    input: PublicRoomRequest,
    form: SubmittedForm,
    headers: Headers,
  ): Promise<Result<RequestReceived, UseCaseError>>;
  lounge(
    input: PublicLoungeRequest,
    form: SubmittedForm,
    headers: Headers,
  ): Promise<Result<RequestReceived, UseCaseError>>;
}

/** The queue, one request and decline (FEATURE-0803; D9, D10, D13). */
export interface RequestQueueDeps {
  /** `requests.request.view`; 50 a page, with the open counts. */
  list(
    actor: StaffActor,
    query: RequestListQuery,
    headers: Headers,
  ): Promise<Result<RequestList, UseCaseError>>;
  /** `requests.request.view`; with `prefill` for an open one; `not_found` for an unknown id. */
  get(
    actor: StaffActor,
    id: string,
    headers: Headers,
  ): Promise<Result<RequestDetailView, UseCaseError>>;
  /** `requests.request.handle`; writes `booking-request.declined`. */
  decline(
    actor: StaffActor,
    id: string,
    input: DeclineRequest,
    headers: Headers,
  ): Promise<Result<RequestView, UseCaseError>>;
}

/** Confirm by saving or linking (FEATURE-0804; D11, D12). */
export interface RequestConfirmDeps {
  /** `requests.request.handle` and `inn.booking.manage`; writes `booking-request.confirmed`. */
  booking(
    actor: StaffActor,
    id: string,
    input: ConfirmRoomRequest,
    headers: Headers,
  ): Promise<Result<RequestView, UseCaseError>>;
  /** `requests.request.handle` and `lounge.reservation.book`; writes `booking-request.confirmed`. */
  reservation(
    actor: StaffActor,
    id: string,
    input: ConfirmLoungeRequest,
    headers: Headers,
  ): Promise<Result<RequestView, UseCaseError>>;
}

/** The requests module's groups (EPIC-08/D1): the base's, then one per lane. */
export interface RequestsModuleDeps {
  guest?: RequestsGuestDeps;
  forms?: RequestFormsDeps;
  queue?: RequestQueueDeps;
  confirm?: RequestConfirmDeps;
}
