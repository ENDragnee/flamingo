"use client";

import type { RequestKind } from "@waldo/contracts";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  problemsLeft,
  type Problems,
  type ReadRequest,
  type RequestAnswer,
} from "../view-models/requests";
import { createRequestSender } from "./request-sender";

interface RequestFormOptions<Draft> {
  kind: RequestKind;
  empty: Draft;
  /** Checks the draft; `website` is what the hidden field holds (EPIC-08/D5). */
  read: (draft: Draft, website: string) => ReadRequest<object>;
}

interface State<Draft> {
  step: "filling" | "sending" | "received" | "closed";
  draft: Draft;
  /** What the server said: under the button, or in the form's place. */
  message: string | null;
  problems: Problems;
}

/** One request form: what is typed, what is wrong with it, and sending it. */
export function useRequestForm<Draft extends object>({
  kind,
  empty,
  read,
}: RequestFormOptions<Draft>) {
  const fresh: State<Draft> = { step: "filling", draft: empty, message: null, problems: {} };
  const [state, setState] = useState(fresh);
  /** The last refusal, new each time, so the focus moves only then and not as one types. */
  const [refused, setRefused] = useState<Problems | null>(null);
  const [sender] = useState(() => createRequestSender(kind));
  const sending = useRef(false);

  useEffect(() => {
    void sender.prepare().then((answer) => {
      if (answer?.step !== "closed") return;
      setState((now) => ({ ...now, step: "closed", message: answer.message }));
    });
  }, [sender]);

  // Next.js keeps a page it leaves, state and all. A form half filled in is
  // still there on the way back; one that is over starts again.
  useLayoutEffect(
    () => () =>
      setState((now) =>
        now.step === "received" || now.step === "closed"
          ? { ...now, step: "filling", message: null }
          : now,
      ),
    [],
  );

  const refuse = (problems: Problems) => {
    setState((now) => ({ ...now, step: "filling", message: null, problems }));
    setRefused(problems);
  };

  const settle = (answer: RequestAnswer) => {
    switch (answer.step) {
      case "received":
        return setState({ ...fresh, step: "received", message: answer.message });
      case "closed":
        return setState((now) => ({ ...now, step: "closed", message: answer.message }));
      case "refused":
        return refuse(answer.problems);
      case "failed":
        return setState((now) => ({ ...now, step: "filling", message: answer.message }));
      // The sender deals with it.
      case "expired":
        return undefined;
    }
  };

  const send = async (website: string) => {
    // A second tap can come before the screen shows the first.
    if (sending.current) return;
    const request = read(state.draft, website);
    if (request.problems) return refuse(request.problems);
    sending.current = true;
    setState((now) => ({ ...now, step: "sending", message: null, problems: {} }));
    const answer = await sender.send(request.content);
    sending.current = false;
    settle(answer);
  };

  /** What is being sent can't be changed. */
  const change = (changes: Partial<Draft>) =>
    setState((now) =>
      now.step === "sending"
        ? now
        : {
            ...now,
            draft: { ...now.draft, ...changes },
            problems: problemsLeft(now.problems, Object.keys(changes)),
          },
    );

  return { ...state, refused, send, change };
}
