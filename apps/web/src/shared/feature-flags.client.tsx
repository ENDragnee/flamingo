"use client";

import {
  OpenFeature,
  OpenFeatureProvider,
  ProviderEvents,
  useOpenFeatureClient,
} from "@openfeature/react-sdk";
import { getEffectiveFeatureFlags } from "@waldo/api-client";
import { FEATURE_FLAG_KEYS } from "@waldo/contracts";
import { EffectiveFlagsWebProvider } from "@waldo/feature-flags/web";
import { useEffect, useState, type ReactNode } from "react";

/** The OpenFeature domain the staff screens evaluate in. */
const DOMAIN = "flamingo-staff";

/**
 * One provider for the tab, answering from `GET /api/v1/feature-flags/effective`
 * for the signed-in person (ARCH-006 §9). Made on first use, in the browser.
 */
let provider: EffectiveFlagsWebProvider | undefined;

function staffFlagsProvider(): EffectiveFlagsWebProvider {
  provider ??= new EffectiveFlagsWebProvider(async () => {
    const { data } = await getEffectiveFeatureFlags();
    return data.data;
  });
  return provider;
}

/**
 * Loads the signed-in person's flags again, so screens follow a change
 * (DEC-0026). Call it after an admin changes a flag. A failed load keeps the
 * flags as they were.
 */
export async function reloadFeatureFlags(): Promise<void> {
  if (!provider) return;
  await provider.refresh().catch(() => undefined);
}

/**
 * The OpenFeature provider for the staff screens (`@openfeature/react-sdk`).
 * It never suspends: until the flags arrive every flag answers the default
 * its caller gives. Mounting again (signing in as someone else in the same
 * tab) reloads them.
 */
export function FeatureFlagsProvider({ children }: { children: ReactNode }) {
  useEffect(() => {
    if (provider) {
      void reloadFeatureFlags();
      return;
    }
    void OpenFeature.setProviderAndWait(DOMAIN, staffFlagsProvider()).catch(() => undefined);
  }, []);

  return (
    <OpenFeatureProvider domain={DOMAIN} suspendUntilReady={false} suspendWhileReconciling={false}>
      {children}
    </OpenFeatureProvider>
  );
}

/**
 * The declared flags that are off for the signed-in person, as the browser
 * last loaded them. Empty until they arrive, so what the server drew stays
 * as it is; it changes when the flags are reloaded.
 */
export function useFlagsOff(): ReadonlySet<string> {
  const client = useOpenFeatureClient();
  const [off, setOff] = useState<ReadonlySet<string>>(() => new Set());

  useEffect(() => {
    const read = () =>
      setOff(new Set(FEATURE_FLAG_KEYS.filter((key) => !client.getBooleanValue(key, true))));
    read();
    client.addHandler(ProviderEvents.Ready, read);
    client.addHandler(ProviderEvents.ConfigurationChanged, read);
    return () => {
      client.removeHandler(ProviderEvents.Ready, read);
      client.removeHandler(ProviderEvents.ConfigurationChanged, read);
    };
  }, [client]);

  return off;
}
