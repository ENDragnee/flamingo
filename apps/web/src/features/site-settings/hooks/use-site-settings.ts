"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  getSiteSettingsOptions,
  getSiteSettingsQueryKey,
  updateSiteSettings,
  type SiteSettings,
  type UpdateSiteSettings,
} from "@waldo/api-client";
import { useLayoutEffect, useState } from "react";
import { isGone } from "@/shared/api-refusal";
import { useQueueAction } from "@/shared/queue-action.client";
import {
  ALREADY_SAVED,
  changedFields,
  readSite,
  savedMeanwhile,
  savedText,
  siteDraft,
  siteRefusalOf,
  type FieldTexts,
  type SiteField,
  type Typed,
} from "../view-models/site-settings";

export function useSiteSettings() {
  // No signal says that they changed, so they are read each time the screen opens.
  const { data, error } = useQuery({ ...getSiteSettingsOptions(), staleTime: 0 });
  const settings: SiteSettings | undefined = data?.data;
  return { settings, error: data ? null : error };
}

interface Editing {
  typed: Typed;
  /** The settings the typing started from: their version goes with the save (DEC-0020). */
  base: SiteSettings;
  /** What someone else saved in the same fields, after a lost race. */
  theirs: FieldTexts;
}

/** The form over the saved settings, and its save. */
export function useSiteForm(settings: SiteSettings) {
  const queryClient = useQueryClient();
  const queryKey = getSiteSettingsQueryKey();
  /** Until something is typed, the form follows the saved settings. */
  const [editing, setEditing] = useState<Editing | null>(null);
  const [found, setFound] = useState<FieldTexts | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const { act, clear, pending, error } = useQueueAction({
    name: "Guest page",
    // The route takes no `Idempotency-Key`. The version guards a save sent twice:
    // the second is refused, and what is saved then turns out to be what was typed.
    send: (body: UpdateSiteSettings) => updateSiteSettings({ body }),
    doneText: savedText,
    refusalOf: siteRefusalOf,
    queryKey,
    onOutcome: (outcome) => setDone(outcome.done),
    onDone: ({ data }) => queryClient.setQueryData(queryKey, data),
    // Refused at once with no connection, not held back unsaid.
    networkMode: "always",
  });

  // Next keeps this screen when it is left; what was typed and said is old by then.
  useLayoutEffect(
    () => () => {
      setEditing(null);
      setFound(null);
      setDone(null);
      clear();
    },
    [clear],
  );

  const base = editing?.base ?? settings;
  const typed = editing?.typed ?? {};
  const changed = changedFields(typed, base).length > 0;
  const saving = pending !== null;
  const refusal = editing && error ? siteRefusalOf(error) : null;

  const type = (field: SiteField, text: string) => {
    // What is being saved stays as it was sent.
    if (saving) return;
    setEditing({ typed: { ...typed, [field]: text }, base, theirs: editing?.theirs ?? {} });
    setFound(null);
    setDone(null);
    clear();
  };

  /** After a lost race: what was typed stays, over the settings as they are now. */
  const takeNewVersion = () => {
    const now = queryClient.getQueryData<{ data: SiteSettings }>(queryKey)?.data;
    if (!now) return;
    if (changedFields(typed, now).length === 0) {
      setEditing(null);
      setDone(ALREADY_SAVED);
      return;
    }
    setEditing({ typed, base: now, theirs: savedMeanwhile(typed, base, now) });
  };

  const save = () => {
    if (saving || !changed) return;
    const read = readSite(typed, base);
    if ("problems" in read) {
      setFound(read.problems);
      return;
    }
    setFound(null);
    // These run once the settings have been read again.
    act(read.body, {
      onSuccess: () => setEditing(null),
      onError: (problem) => {
        if (isGone(problem)) takeNewVersion();
      },
    });
  };

  return {
    draft: siteDraft(base, typed),
    type,
    save,
    saving,
    changed,
    done,
    refusal: refusal?.message ?? null,
    problems: { ...refusal?.fields, ...found } as FieldTexts,
    theirs: editing?.theirs ?? {},
    /** A new one each time a save is refused, here or by the server. */
    problem: found ?? error,
  };
}
