"use client";

import { Badge } from "@waldo/ui/components/badge";
import { useFeatureFlags } from "../hooks/use-feature-flags";
import { requiredModules } from "../view-models/feature-flags";
import { FlagCard } from "./flag-card.client";

const REQUIRED = requiredModules();

/**
 * The admin flags screen (FEATURE-0108, task 8.6): every declared flag, each
 * with its own editor. A change applies to the API on the next request and
 * to this browser's screens as soon as it is saved (DEC-0026).
 */
export function FeatureFlagsScreen() {
  const { flags, error, names } = useFeatureFlags();

  if (error) {
    return (
      <p role="alert" className="rounded-lg border bg-card p-5 font-medium text-destructive">
        Couldn&apos;t load the flags. Reload the page to try again.
      </p>
    );
  }
  if (!flags) {
    return (
      <div aria-hidden="true" className="flex flex-col gap-4">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-48 animate-pulse rounded-lg bg-secondary" />
        ))}
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      <p className="text-muted-foreground">
        A role or person target gives them their own answer while the targets apply. Without a
        stored setting a flag follows this deployment&apos;s default.
      </p>
      {flags.map((flag) => (
        <FlagCard key={flag.key} flag={flag} names={names} />
      ))}
      <section aria-labelledby="required-modules" className="rounded-lg border bg-card p-5">
        <h2 id="required-modules" className="text-lg font-bold">
          Always on
        </h2>
        <p className="mb-3 text-muted-foreground">
          These modules are required: no flag switches them off.
        </p>
        <ul aria-label="Required modules" className="flex flex-wrap gap-2">
          {REQUIRED.map((name) => (
            <li key={name}>
              <Badge tone="neutral">{name}: always on</Badge>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
