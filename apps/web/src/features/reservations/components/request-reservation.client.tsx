"use client";

import { useState } from "react";
import type { RequestReservationFormProps } from "@/shared/request-reservation";
import { usePlaces } from "../hooks/use-reservation-form";
import { requestDraft } from "../view-models/reservation-form";
import { ReservationForm } from "./reservation-form.client";

/**
 * The reservation form for a table request from the website (FEATURE-0810,
 * task 10.2; EPIC-08/D11): filled in from the request, and saved by confirming it.
 */
export function RequestReservationForm({
  prefill,
  sectionName,
  seesTables,
  refusalOf,
  decided,
  onClose,
  ...saving
}: RequestReservationFormProps) {
  const [draft, setDraft] = useState(() => requestDraft(prefill, sectionName));
  const places = usePlaces(seesTables);
  return (
    <ReservationForm
      label="Make reservation"
      submitLabel="Save reservation"
      draft={draft}
      onChange={setDraft}
      places={places}
      // The request comes with the venue's default length.
      defaultMinutes={null}
      saving={saving}
      refusalOf={refusalOf}
      decided={decided}
      onClose={onClose}
    />
  );
}
