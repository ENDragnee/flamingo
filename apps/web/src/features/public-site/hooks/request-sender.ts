import { FORM_TOKEN_MAX_AGE_MS, FORM_TOKEN_MIN_AGE_MS, type RequestKind } from "@waldo/contracts";
import {
  NOT_SENT,
  requestAnswer,
  tokenAnswer,
  unanswered,
  type RequestAnswer,
} from "../view-models/requests";

const GIVE_UP_MS = 20_000;
/** Past the 3 seconds, for a timer that rings early. */
const MARGIN_MS = 250;
/** A token this close to its 2 hours is replaced before it is refused. */
const NEARLY_EXPIRED_MS = 5 * 60_000;

interface Token {
  value: string;
  /** When it arrived, so it is at least this old for the server. */
  at: number;
}

interface Attempt {
  /** What it asks for, to know the same request again. */
  content: string;
  body: string;
  key: string;
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Plain `fetch`: these routes are outside `/api/v1`, so `@waldo/api-client` lacks them. */
async function ask<Answer>(
  path: string,
  init: RequestInit,
  read: (status: number, body: unknown) => Answer,
): Promise<Answer | RequestAnswer> {
  try {
    const response = await fetch(`/api/public/requests/${path}`, {
      ...init,
      signal: AbortSignal.timeout(GIVE_UP_MS),
    });
    return read(response.status, await response.json().catch(() => null));
  } catch {
    return unanswered();
  }
}

async function fetchToken(): Promise<Token | RequestAnswer> {
  const answer = await ask("token", { cache: "no-store" }, tokenAnswer);
  return typeof answer === "string" ? { value: answer, at: performance.now() } : answer;
}

const isToken = (one: Token | RequestAnswer): one is Token => "value" in one;
const ageOf = ({ at }: Token) => performance.now() - at;

/**
 * Sends one form's requests, with the token and the `Idempotency-Key` that
 * EPIC-08/D5 asks for.
 *
 * - A request whose token is younger than 3 seconds is answered "received" and
 *   thrown away, so one is held back until its token is old enough.
 * - A token that expired is replaced and the request sent again. The guest
 *   never has to reload, which would lose what they typed.
 * - The same request tried again goes with the same key, token and all: the
 *   server tells by the whole body. It then answers as it did the first time,
 *   if that arrived. Anything changed is a new request with a new key.
 */
export function createRequestSender(kind: RequestKind) {
  let token: Promise<Token | RequestAnswer> | null = null;
  let open: Attempt | null = null;

  const getToken = () => {
    if (token) return token;
    const asked = fetchToken();
    token = asked;
    // One that failed is asked for again next time.
    void asked.then((answer) => {
      if (!isToken(answer) && token === asked) token = null;
    });
    return asked;
  };

  const usableToken = async () => {
    const held = token && (await token);
    const usable = held && isToken(held) && ageOf(held) < FORM_TOKEN_MAX_AGE_MS - NEARLY_EXPIRED_MS;
    if (!usable) token = null;
    const answer = await getToken();
    if (isToken(answer)) {
      const left = FORM_TOKEN_MIN_AGE_MS + MARGIN_MS - ageOf(answer);
      if (left > 0) await wait(left);
    }
    return answer;
  };

  const post = async (attempt: Attempt): Promise<RequestAnswer> => {
    open = attempt;
    const answer = await ask(
      kind,
      {
        method: "POST",
        headers: { "content-type": "application/json", "idempotency-key": attempt.key },
        body: attempt.body,
      },
      requestAnswer,
    );
    const mayStillCount = answer.step === "failed" && !answer.settled;
    if (!mayStillCount) open = null;
    return answer;
  };

  const postNew = async (content: string): Promise<RequestAnswer> => {
    const answer = await usableToken();
    if (!isToken(answer)) return answer;
    const body = JSON.stringify({ ...JSON.parse(content), formToken: answer.value });
    return post({ content, body, key: crypto.randomUUID() });
  };

  return {
    /** Asks for the token as the form opens. Says when online requests are closed. */
    async prepare(): Promise<RequestAnswer | null> {
      const answer = await getToken();
      return isToken(answer) ? null : answer;
    },

    async send(request: object): Promise<RequestAnswer> {
      const content = JSON.stringify(request);
      let answer = await (open?.content === content ? post(open) : postNew(content));
      if (answer.step === "expired") {
        token = null;
        answer = await postNew(content);
      }
      return answer.step === "expired"
        ? { step: "failed", message: NOT_SENT, settled: true }
        : answer;
    },
  };
}
