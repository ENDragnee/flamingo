import { createCore } from "@waldo/core";
import { venueFlag } from "./feature-flags";

/**
 * The one `core` of the app (EPIC-02/D10, EPIC-09/D2): the modules'
 * listeners and service's stock hooks, wired once. Stock is tracked while
 * the `stock` flag is on for the venue, whoever acts (D10). `staff.ts` and
 * `service.ts` call the use cases that run listeners or hooks through it.
 */
export const core = createCore({ stockTracking: () => venueFlag("stock") });
