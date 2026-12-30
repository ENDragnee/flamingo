"use client";

import type { PaymentProvider } from "@waldo/api-client";
import { Button } from "@waldo/ui/components/button";
import { Input } from "@waldo/ui/components/input";
import { useId, useLayoutEffect, useState, type FormEvent } from "react";
import {
  Field,
  invalid,
  Outcome,
  SELECT_CLASSES,
  SETUP_BUTTON_CLASSES,
} from "@/shared/panel-form.client";
import { usePaymentSettings, useSaveSettings } from "../hooks/use-payment-settings";
import { METHOD_LABEL } from "../view-models/labels";
import {
  isChanged,
  providerChoices,
  readSettings,
  resolvedText,
  settingsDraft,
  type PaymentSettings as Settings,
  type SettingsDraft,
  type SettingsProblems,
} from "../view-models/settings";

const NONE: SettingsProblems = {};

/** Admin's payment settings (FEATURE-0410, task 10.10; EPIC-04/D12). */
export function PaymentSettings() {
  const { settings, error } = usePaymentSettings();
  if (error) {
    return (
      <p role="alert" className="rounded-lg border bg-card p-5 font-medium text-destructive">
        Couldn&apos;t load the payment settings. Reload the page to try again.
      </p>
    );
  }
  if (!settings) {
    return <div aria-hidden="true" className="h-64 animate-pulse rounded-lg bg-secondary" />;
  }
  return <SettingsForm settings={settings} />;
}

function SettingsForm({ settings }: { settings: Settings }) {
  const { save, clear, pending, done, refusal } = useSaveSettings();
  /** What was typed, and the version it started from. Until then the form follows the saved settings. */
  const [typed, setTyped] = useState<{ draft: SettingsDraft; version: number } | null>(null);
  const [found, setFound] = useState(NONE);
  const draft = typed?.draft ?? settingsDraft(settings);
  const version = typed?.version ?? settings.version;
  const changed = isChanged(draft, settings);
  const problems = { ...refusal?.problems, ...found };
  const id = useId();

  // Next keeps this screen when it is left; what was typed and said is old by then.
  useLayoutEffect(
    () => () => {
      setTyped(null);
      setFound(NONE);
      clear();
    },
    [clear],
  );

  const change = (next: Partial<SettingsDraft>) => {
    // What is being saved stays as it was sent.
    if (pending) return;
    setTyped({ draft: { ...draft, ...next }, version });
    setFound(NONE);
    clear();
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (pending || !changed) return;
    const read = readSettings(draft, settings, version);
    if ("problems" in read) {
      setFound(read.problems);
      document.getElementById(`${id}-limit`)?.focus();
      return;
    }
    save(read.body, () => setTyped(null));
  };

  return (
    <form
      aria-label="Payment settings"
      noValidate
      onSubmit={submit}
      className="flex max-w-2xl flex-col gap-6 rounded-lg border bg-card p-5"
    >
      <section aria-labelledby={`${id}-discounts`} className="flex flex-col gap-3">
        <h2 id={`${id}-discounts`} className="text-lg font-bold">
          Discounts
        </h2>
        <p className="text-sm text-muted-foreground">
          When a bill&apos;s discounts and free items come to more than this, they wait for admin
          approval.
        </p>
        <Field id={`${id}-limit`} label="Discount limit (ETB)" error={problems.limit}>
          <Input
            id={`${id}-limit`}
            inputMode="decimal"
            autoComplete="off"
            className="max-w-48"
            value={draft.limit}
            onChange={(event) => change({ limit: event.target.value })}
            {...invalid(`${id}-limit`, problems.limit)}
          />
        </Field>
      </section>
      <section aria-labelledby={`${id}-providers`} className="flex flex-col gap-4 border-t pt-5">
        <h2 id={`${id}-providers`} className="text-lg font-bold">
          Payment providers
        </h2>
        <p className="text-sm text-muted-foreground">
          Who charges the guest for each method. A change applies to new charges only: one already
          started stays with its provider.
        </p>
        {settings.methods.map(({ method, provider, resolved }) => (
          <Field
            key={method}
            id={`${id}-${method}`}
            label={METHOD_LABEL[method]}
            error={problems[method]}
          >
            <select
              id={`${id}-${method}`}
              className={SELECT_CLASSES}
              value={draft.providers[method] ?? ""}
              onChange={(event) =>
                change({
                  providers: {
                    ...draft.providers,
                    // The options are the providers and "".
                    [method]: (event.target.value || null) as PaymentProvider | null,
                  },
                })
              }
              aria-describedby={`${id}-${method}-now`}
              {...invalid(`${id}-${method}`, problems[method])}
            >
              {providerChoices(provider, settings.available).map(({ value, label }) => (
                <option key={value ?? "none"} value={value ?? ""}>
                  {label}
                </option>
              ))}
            </select>
            <p id={`${id}-${method}-now`} className="text-sm text-muted-foreground">
              {resolvedText(resolved)}
            </p>
          </Field>
        ))}
      </section>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending || !changed} className={SETUP_BUTTON_CLASSES}>
          {pending ? "Saving…" : "Save settings"}
        </Button>
        <Outcome done={done && !changed ? "Saved" : null} refusal={refusal?.message ?? null} />
      </div>
    </form>
  );
}
