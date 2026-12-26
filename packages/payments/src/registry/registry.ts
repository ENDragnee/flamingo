import type {
  Capability,
  ChargeActionKind,
  PaymentProvider,
  PaymentProviderId,
} from "../port/types";

export interface PaymentRegistryEntry {
  readonly provider: PaymentProvider;
  /** A provider switched off takes no new charges, but still verifies and parses webhooks. */
  readonly enabled: boolean;
}

export interface CapabilitySummary {
  readonly supported: boolean;
  /** Why it is unsupported; `null` when supported. */
  readonly reason: string | null;
}

/** What an app shows so that screens hide what a provider cannot do. */
export interface PaymentProviderDescriptor {
  readonly id: PaymentProviderId;
  readonly displayName: string;
  readonly actionKinds: readonly ChargeActionKind[];
  readonly capabilities: {
    readonly otp: CapabilitySummary;
    readonly closeCheckout: CapabilitySummary;
    readonly methods: CapabilitySummary;
  };
}

export interface PaymentRegistry {
  /**
   * Any registered provider, enabled or not. Use it with a charge's stored
   * provider id: a charge keeps its provider until it ends, whatever the
   * settings say later.
   */
  get(id: string): PaymentProvider | null;
  /** A provider that may take new charges. Throws `PaymentProviderNotEnabledError` otherwise. */
  requireEnabled(id: string): PaymentProvider;
  isEnabled(id: string): boolean;
  /** Enabled providers, in registration order. */
  listEnabled(): readonly PaymentProviderDescriptor[];
}

/** No registered provider with this id is enabled. A configuration problem, not a payment failure. */
export class PaymentProviderNotEnabledError extends Error {
  readonly providerId: string;
  readonly registered: boolean;

  constructor(providerId: string, registered: boolean) {
    super(
      registered
        ? `Payment provider "${providerId}" is registered but not enabled`
        : `Payment provider "${providerId}" is not registered`,
    );
    this.name = "PaymentProviderNotEnabledError";
    this.providerId = providerId;
    this.registered = registered;
  }
}

function summarize<P>(capability: Capability<P>): CapabilitySummary {
  return capability.supported
    ? { supported: true, reason: null }
    : { supported: false, reason: capability.reason };
}

export function describePaymentProvider(provider: PaymentProvider): PaymentProviderDescriptor {
  return {
    id: provider.id,
    displayName: provider.displayName,
    actionKinds: [...provider.actionKinds],
    capabilities: {
      otp: summarize(provider.otp),
      closeCheckout: summarize(provider.closeCheckout),
      methods: summarize(provider.methods),
    },
  };
}

/** The providers an app built, keyed by id. Throws on duplicate ids. */
export function createPaymentRegistry(entries: readonly PaymentRegistryEntry[]): PaymentRegistry {
  const byId = new Map<string, PaymentRegistryEntry>();
  for (const entry of entries) {
    if (byId.has(entry.provider.id)) {
      throw new Error(`Payment provider "${entry.provider.id}" is registered twice`);
    }
    byId.set(entry.provider.id, entry);
  }

  return {
    get(id) {
      return byId.get(id)?.provider ?? null;
    },
    requireEnabled(id) {
      const entry = byId.get(id);
      if (!entry?.enabled) throw new PaymentProviderNotEnabledError(id, entry !== undefined);
      return entry.provider;
    },
    isEnabled(id) {
      return byId.get(id)?.enabled ?? false;
    },
    listEnabled() {
      return [...byId.values()]
        .filter((entry) => entry.enabled)
        .map((entry) => describePaymentProvider(entry.provider));
    },
  };
}
