"use client";

import type { SiteSettings as Settings } from "@waldo/api-client";
import { MAX_REQUESTS_PER_PHONE_DAY, MIN_REQUESTS_PER_PHONE_DAY } from "@waldo/contracts";
import { Badge } from "@waldo/ui/components/badge";
import { Button, buttonVariants } from "@waldo/ui/components/button";
import { Input } from "@waldo/ui/components/input";
import Link from "next/link";
import { useId, type ComponentProps, type FormEvent, type ReactNode } from "react";
import { useFocusProblem } from "@/shared/focus-problem.client";
import { Field, Outcome, SELECT_CLASSES, SETUP_BUTTON_CLASSES } from "@/shared/panel-form.client";
import { readRefusalOf } from "@/shared/read-refusal";
import { useSiteForm, useSiteSettings } from "../hooks/use-site-settings";
import { FIELD_LABEL, unsetFacts, type SiteField } from "../view-models/site-settings";

/** Admin's "Guest page" (FEATURE-0811, task 11.1; EPIC-08/D17, D22). */
export function SiteSettings({ requestsOn }: { requestsOn: boolean }) {
  const { settings, error } = useSiteSettings();
  return (
    <div className="flex max-w-2xl flex-col gap-4">
      {error ? (
        <p role="alert" className="rounded-lg border bg-card p-5 font-medium text-destructive">
          {
            readRefusalOf(
              error,
              "Couldn't load the guest page's details. Reload the page to try again.",
              [],
            ).message
          }
        </p>
      ) : settings ? (
        <>
          <Unset settings={settings} />
          <SiteForm settings={settings} />
        </>
      ) : (
        <div aria-hidden="true" className="h-96 animate-pulse rounded-lg bg-secondary" />
      )}
      <OnlineRequests on={requestsOn} />
    </div>
  );
}

/** The facts nobody has filled in, so the site does not go live half empty unnoticed (D17). */
function Unset({ settings }: { settings: Settings }) {
  const id = useId();
  const unset = unsetFacts(settings);
  if (unset.length === 0) return null;
  return (
    <section
      aria-labelledby={id}
      className="rounded-lg border border-waiting bg-waiting-soft px-5 py-4"
    >
      <h2 id={id} className="text-lg font-bold">
        Not filled in yet
      </h2>
      <ul className="mt-2 flex flex-col gap-1">
        {unset.map(({ fact, label, meanwhile }) => (
          <li key={fact}>
            <b>{label}:</b> {meanwhile}
          </li>
        ))}
      </ul>
    </section>
  );
}

function SiteForm({ settings }: { settings: Settings }) {
  const { draft, type, save, saving, changed, done, refusal, problems, theirs, problem } =
    useSiteForm(settings);
  const form = useFocusProblem(problem);
  const id = useId();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    save();
  };
  /** What every field has: its name, its text and what is said about it. */
  const field = (name: SiteField) => ({
    label: FIELD_LABEL[name],
    value: draft[name],
    onType: (text: string) => type(name, text),
    readOnly: saving,
    error: problems[name],
    theirs: theirs[name],
  });

  return (
    <form
      ref={form}
      aria-label="Guest page"
      noValidate
      onSubmit={submit}
      className="flex flex-col gap-6 rounded-lg border bg-card p-5"
    >
      <section aria-labelledby={`${id}-details`} className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id={`${id}-details`} className="text-lg font-bold">
            What guests read
          </h2>
          {/* A new tab: what is typed here stays, and the page loads afresh. */}
          <a
            href="/"
            target="_blank"
            rel="noreferrer"
            className={buttonVariants({ variant: "outline" })}
          >
            See the guest page<span className="sr-only"> (opens in a new tab)</span>
          </a>
        </div>
        <TextField {...field("headline")} />
        <TextField {...field("address")} lines={2} />
        <TextField
          {...field("hours")}
          lines={3}
          hint="One line for each part, like “Kitchen 07:00–22:00”"
        />
        <TextField {...field("phone")} type="tel" />
        <TextField {...field("mapUrl")} type="url" hint="A link that starts with https://" />
      </section>
      <section aria-labelledby={`${id}-limit`} className="flex flex-col gap-4 border-t pt-5">
        <h2 id={`${id}-limit`} className="text-lg font-bold">
          Limit on requests
        </h2>
        <TextField
          {...field("requestsPerPhoneDay")}
          inputMode="numeric"
          className="max-w-48"
          hint={`From ${MIN_REQUESTS_PER_PHONE_DAY} to ${MAX_REQUESTS_PER_PHONE_DAY}. After that, guests are asked to call.`}
        />
      </section>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={saving || !changed} className={SETUP_BUTTON_CLASSES}>
          {saving ? "Saving…" : "Save"}
        </Button>
        <Outcome done={done} refusal={refusal} />
      </div>
    </form>
  );
}

interface TextFieldProps extends Pick<ComponentProps<"input">, "type" | "inputMode" | "className"> {
  label: string;
  value: string;
  onType: (text: string) => void;
  readOnly: boolean;
  error: string | undefined;
  /** What someone else saved here meanwhile. */
  theirs: string | undefined;
  hint?: string;
  /** More than one makes it a box of that many lines. */
  lines?: number;
}

function TextField({
  label,
  value,
  onType,
  readOnly,
  error,
  theirs,
  hint,
  lines = 1,
  className,
  ...input
}: TextFieldProps) {
  const id = useId();
  const describedBy = [error && `${id}-error`, theirs && `${id}-theirs`, hint && `${id}-hint`]
    .filter(Boolean)
    .join(" ");
  const control = {
    id,
    value,
    readOnly,
    autoComplete: "off",
    ...(error && { "aria-invalid": true }),
    ...(describedBy && { "aria-describedby": describedBy }),
  };
  return (
    <Field id={id} label={label} error={error}>
      {lines > 1 ? (
        <textarea
          {...control}
          rows={lines}
          onChange={(event) => onType(event.target.value)}
          className={`${SELECT_CLASSES} py-2`}
        />
      ) : (
        <Input
          {...control}
          {...input}
          onChange={(event) => onType(event.target.value)}
          className={className}
        />
      )}
      {theirs && (
        <Note id={`${id}-theirs`} className="font-medium wrap-anywhere">
          {theirs}
        </Note>
      )}
      {hint && (
        <Note id={`${id}-hint`} className="text-muted-foreground">
          {hint}
        </Note>
      )}
    </Field>
  );
}

const Note = ({
  id,
  className,
  children,
}: {
  id: string;
  className: string;
  children: ReactNode;
}) => (
  <p id={id} className={`text-sm ${className}`}>
    {children}
  </p>
);

/** Whether guests may send requests now. The switch itself is a feature flag (D7, D17). */
function OnlineRequests({ on }: { on: boolean }) {
  const id = useId();
  return (
    <section
      aria-labelledby={id}
      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card p-5"
    >
      <div className="min-w-0">
        <h2 id={id} className="flex flex-wrap items-center gap-2 text-lg font-bold">
          Online requests <Badge tone={on ? "ready" : "neutral"}>{on ? "On" : "Off"}</Badge>
        </h2>
        <p className="text-sm text-muted-foreground">
          {on
            ? "Guests can send requests from the website."
            : "The website asks guests to call instead."}{" "}
          Switch it under “Website requests” in Features.
        </p>
      </div>
      <Link href="/admin/flags" className={buttonVariants({ variant: "outline" })}>
        Open Features
      </Link>
    </section>
  );
}
