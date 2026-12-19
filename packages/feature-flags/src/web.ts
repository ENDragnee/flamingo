import {
  ProviderEvents,
  OpenFeatureEventEmitter,
  type EvaluationContext,
  type JsonValue,
  type Provider,
  type ResolutionDetails,
} from "@openfeature/web-sdk";
import type { EffectiveFlag } from "./contracts";

export type { EffectiveFlag };

/**
 * OpenFeature web provider over the API"s effective flags.
 *
 * Evaluation (role and user targets, windows) happens on the
 * server through `FeatureFlagOpenFeatureProvider`; the browser receives the
 * results for the signed-in caller and answers from them synchronously, as
 * the web SDK"s static-context model expects. `onContextChange` (sign-in,
 * role change) and `refresh()` reload them and emit `ConfigurationChanged`,
 * so `useBooleanFlagValue` re-renders.
 *
 * Framework-free: no React here; apps pair it with `@openfeature/react-sdk`.
 */
export class EffectiveFlagsWebProvider implements Provider {
  readonly runsOn = "client" as const;
  readonly metadata = { name: "waldo-effective-flags" } as const;
  readonly events = new OpenFeatureEventEmitter();
  private flags = new Map<string, boolean>();

  constructor(private readonly load: () => Promise<EffectiveFlag[]>) {}

  async initialize(): Promise<void> {
    await this.fetch();
  }

  async onContextChange(): Promise<void> {
    await this.fetch();
  }

  /** Reloads the flags, e.g. after an admin changes one. */
  async refresh(): Promise<void> {
    await this.fetch();
    this.events.emit(ProviderEvents.ConfigurationChanged, { flagsChanged: [...this.flags.keys()] });
  }

  resolveBooleanEvaluation(
    flagKey: string,
    defaultValue: boolean,
    _context: EvaluationContext,
  ): ResolutionDetails<boolean> {
    const value = this.flags.get(flagKey);
    return value === undefined
      ? { value: defaultValue, reason: "DEFAULT" }
      : { value, reason: "STATIC", variant: value ? "on" : "off" };
  }

  resolveStringEvaluation(_flagKey: string, defaultValue: string): ResolutionDetails<string> {
    return { value: defaultValue, reason: "DEFAULT" };
  }

  resolveNumberEvaluation(_flagKey: string, defaultValue: number): ResolutionDetails<number> {
    return { value: defaultValue, reason: "DEFAULT" };
  }

  resolveObjectEvaluation<T extends JsonValue>(
    _flagKey: string,
    defaultValue: T,
  ): ResolutionDetails<T> {
    return { value: defaultValue, reason: "DEFAULT" };
  }

  private async fetch(): Promise<void> {
    const list = await this.load();
    this.flags = new Map(list.map((f) => [f.key, f.enabled]));
  }
}
