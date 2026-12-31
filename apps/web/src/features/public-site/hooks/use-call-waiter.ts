"use client";

import { useRef, useState } from "react";
import {
  callAnswer,
  NO_ANSWER,
  pressKey,
  type CallAnswer,
  type FailedPress,
} from "../view-models/call";

const GIVE_UP_MS = 20_000;

/** Sends one call. The route is outside `/api/v1`, so `@waldo/api-client` does not have it. */
async function sendCall(qrCode: string, key: string): Promise<CallAnswer> {
  let response: Response;
  try {
    response = await fetch(`/api/public/tables/${encodeURIComponent(qrCode)}/call`, {
      method: "POST",
      headers: { "idempotency-key": key },
      signal: AbortSignal.timeout(GIVE_UP_MS),
    });
  } catch {
    return { step: "failed", message: NO_ANSWER };
  }
  return callAnswer(response.status, await response.json().catch(() => null));
}

/**
 * A guest's call from their table's page (EPIC-08/D19). The public pages mount
 * no query client, so this keeps its own state in place of `useQueueAction`.
 */
export function useCallWaiter(qrCode: string) {
  const [state, setState] = useState<CallAnswer | { step: "ready" } | { step: "sending" }>({
    step: "ready",
  });
  const sending = useRef(false);
  const failed = useRef<FailedPress | null>(null);

  const call = async () => {
    // A second tap can come before the screen shows the first.
    if (sending.current) return;
    sending.current = true;
    const press = pressKey(failed.current, Date.now(), () => crypto.randomUUID());
    setState({ step: "sending" });
    const answer = await sendCall(qrCode, press.key);
    failed.current = answer.step === "failed" ? press : null;
    sending.current = false;
    setState(answer);
  };

  return { state, call };
}
