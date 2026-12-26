/**
 * Guest calls of the `service` module (FEATURE-0307), served as
 * `@waldo/core/calls`. Kept apart from the module's `index.ts` while the
 * orders lane builds it; they can be joined at integration.
 */
export {
  attendCall,
  callWaiter,
  listOpenCalls,
  ON_THE_WAY,
  type GuestCtx,
} from "./application/calls";
export type { Ctx, DomainError } from "../context";
