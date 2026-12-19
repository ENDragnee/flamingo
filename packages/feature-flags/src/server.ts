import {
  OpenFeature,
  type EvaluationContext,
  type JsonValue,
  type Provider,
  type ResolutionDetails,
} from "@openfeature/server-sdk";
import type { FeatureFlagContext, FeatureFlagResolver } from "./contracts";

/**
 * OpenFeature on the server, over the app's resolver. Code asks flags through
 * the standard OpenFeature client, so a hosted flag service could replace the
 * resolver later without touching callers.
 */

export function toEvaluationContext(context: FeatureFlagContext): EvaluationContext {
  return {
    targetingKey: context.userId ?? "anonymous",
    roles: [...(context.roles ?? [])],
    ...(context.userId && { userId: context.userId }),
  };
}

/** A boolean-only provider: strings, numbers and objects answer their default. */
export class ResolverProvider implements Provider {
  readonly runsOn = "server" as const;
  readonly metadata: { readonly name: string };

  constructor(
    private readonly resolver: FeatureFlagResolver,
    name: string,
  ) {
    this.metadata = { name };
  }

  async resolveBooleanEvaluation(
    flagKey: string,
    defaultValue: boolean,
    context: EvaluationContext,
  ): Promise<ResolutionDetails<boolean>> {
    const userId =
      typeof context.userId === "string" && context.userId ? context.userId : undefined;
    const roles = Array.isArray(context.roles)
      ? context.roles.filter((r): r is string => typeof r === "string")
      : [];
    const value = await this.resolver.isEnabled(flagKey, defaultValue, { userId, roles });
    return { value, reason: "TARGETING_MATCH", variant: value ? "on" : "off" };
  }

  async resolveStringEvaluation(
    _key: string,
    defaultValue: string,
  ): Promise<ResolutionDetails<string>> {
    return { value: defaultValue, reason: "DEFAULT" };
  }

  async resolveNumberEvaluation(
    _key: string,
    defaultValue: number,
  ): Promise<ResolutionDetails<number>> {
    return { value: defaultValue, reason: "DEFAULT" };
  }

  async resolveObjectEvaluation<T extends JsonValue>(
    _key: string,
    defaultValue: T,
  ): Promise<ResolutionDetails<T>> {
    return { value: defaultValue, reason: "DEFAULT" };
  }
}

export interface FeatureFlagClient {
  isEnabled(key: string, defaultValue: boolean, context: FeatureFlagContext): Promise<boolean>;
}

export interface FeatureFlagRuntimeOptions {
  resolver: FeatureFlagResolver;
  /** The OpenFeature domain this app's client and provider use. */
  domain: string;
}

/**
 * Registers the provider for `domain` and returns a client for it. Call it
 * once per process; `ready` resolves when OpenFeature has the provider.
 */
export function createFeatureFlagRuntime(options: FeatureFlagRuntimeOptions): {
  client: FeatureFlagClient;
  ready: Promise<void>;
} {
  const ready = OpenFeature.setProviderAndWait(
    options.domain,
    new ResolverProvider(options.resolver, options.domain),
  );
  const client = OpenFeature.getClient(options.domain);
  return {
    ready,
    client: {
      async isEnabled(key, defaultValue, context) {
        await ready;
        return client.getBooleanValue(key, defaultValue, toEvaluationContext(context));
      },
    },
  };
}
