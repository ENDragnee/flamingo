import { etbToSantim, santimToEtb } from "../amount";
import { YagoutPayConfigSchema, type YagoutPayConfig } from "../config";
import {
  PayDataSchema,
  SessionDataSchema,
  TokenResponseSchema,
  type CreateSessionInput,
  type PayInput,
  type PayResult,
  type YagoutPaySession,
} from "../types";

/**
 * A call to YagoutPay that did not give a usable answer. `statusCode` is the
 * HTTP status, 0 when YagoutPay was not reached (network error or timeout),
 * and 200 when the answer could not be read. `code` is YagoutPay's error
 * code, such as `invalid_mobile`, when it sent one.
 */
export class YagoutPayApiError extends Error {
  readonly statusCode: number;
  readonly code: string | undefined;
  readonly responseBody: unknown;
  /** From `Retry-After` on a 429, in seconds. */
  readonly retryAfterSeconds: number | null;

  constructor(
    message: string,
    statusCode: number,
    options: { code?: string; responseBody?: unknown; retryAfterSeconds?: number | null } = {},
  ) {
    super(message);
    this.name = "YagoutPayApiError";
    this.statusCode = statusCode;
    this.code = options.code;
    this.responseBody = options.responseBody;
    this.retryAfterSeconds = options.retryAfterSeconds ?? null;
  }
}

interface CachedToken {
  readonly accessToken: string;
  /** By our clock: when it is renewed, `tokenRenewSeconds` before YagoutPay ends it. */
  readonly renewAt: number;
}

/**
 * YagoutPay's checkout API over `fetch`: the Bearer token from
 * `POST /auth/token`, cached until shortly before it ends; a checkout
 * session; its direct pay; and its status by our request id. Written from
 * YagoutPay's public docs.
 */
export class YagoutPayClient {
  private readonly config: ReturnType<typeof YagoutPayConfigSchema.parse>;
  private readonly clock: () => Date;
  private token: CachedToken | null = null;
  private pendingToken: Promise<CachedToken> | null = null;

  constructor(config: YagoutPayConfig) {
    this.config = YagoutPayConfigSchema.parse(config);
    this.clock = config.clock ?? (() => new Date());
  }

  /** Creates a checkout session (`POST /checkout/sessions`). The same `requestId` gives back the same open session. */
  async createSession(input: CreateSessionInput): Promise<YagoutPaySession> {
    const body: Record<string, unknown> = {
      requestId: input.requestId,
      // A JSON number whose text is the exact decimal: 110050 santim is 1100.5.
      amount: Number(santimToEtb(input.amountSantim)),
      successUrl: input.successUrl,
      failUrl: input.failUrl,
      cancelUrl: input.cancelUrl,
    };
    if (input.customerPhone !== null) body.customerPhone = input.customerPhone;
    if (input.description !== undefined) body.description = input.description;
    const response = await this.authorized("/checkout/sessions", {
      method: "POST",
      body: JSON.stringify(body),
    });
    return sessionIn(response);
  }

  /**
   * Starts the direct pay of a session (`POST /checkout/sessions/{id}/pay`).
   * The Direct API must be switched on for the merchant by YagoutPay; until
   * then it answers 403 `direct_api_not_allowed`.
   */
  async pay(sessionId: string, input: PayInput): Promise<PayResult> {
    const response = await this.authorized(
      `/checkout/sessions/${encodeURIComponent(sessionId)}/pay`,
      {
        method: "POST",
        body: JSON.stringify({
          paymentMethod: input.paymentMethod,
          ...(input.customerPhone !== null && { customerPhone: input.customerPhone }),
        }),
      },
    );
    const parsed = PayDataSchema.safeParse(dataOf(response));
    if (!parsed.success) {
      throw new YagoutPayApiError(`Unreadable YagoutPay pay answer: ${parsed.error.message}`, 200, {
        responseBody: response,
      });
    }
    return {
      status: parsed.data.status?.toLowerCase() ?? null,
      paymentCode: parsed.data.paymentCode || null,
      formUrl: parsed.data.formUrl || null,
      raw: response,
    };
  }

  /** Reads a session by our request id (`GET /checkout/sessions/by-request/{requestId}`). */
  async getSessionByRequestId(requestId: string): Promise<YagoutPaySession> {
    const response = await this.authorized(
      `/checkout/sessions/by-request/${encodeURIComponent(requestId)}`,
      { method: "GET" },
    );
    return sessionIn(response);
  }

  /**
   * The cached token, or a new one. Calls that need one at the same time
   * share one request for it.
   */
  async accessToken(): Promise<string> {
    const cached = this.token;
    if (cached !== null && this.clock().getTime() < cached.renewAt) return cached.accessToken;
    this.pendingToken ??= this.fetchToken().finally(() => {
      this.pendingToken = null;
    });
    return (await this.pendingToken).accessToken;
  }

  private async fetchToken(): Promise<CachedToken> {
    const asked = this.clock().getTime();
    const response = await this.send("/auth/token", {
      method: "POST",
      body: JSON.stringify({
        client_id: this.config.clientId,
        client_secret: this.config.clientSecret,
      }),
    });
    // The docs show the fields at the top level; a `data` wrapper is read too.
    const parsed = TokenResponseSchema.safeParse(
      isRecord(response) && isRecord(response.data) ? response.data : response,
    );
    if (!parsed.success) {
      throw new YagoutPayApiError(`Unreadable YagoutPay token: ${parsed.error.message}`, 200, {
        responseBody: "[token answer withheld]",
      });
    }
    // `expires_at` has no time zone, so only `expires_in` counts, from when we asked.
    const lifetimeMs = parsed.data.expires_in * 1_000;
    const renewMs = Math.min(this.config.tokenRenewSeconds * 1_000, lifetimeMs / 2);
    this.token = { accessToken: parsed.data.access_token, renewAt: asked + lifetimeMs - renewMs };
    return this.token;
  }

  /** A call with the Bearer token; after a 401 `unauthorized` it asks for a new token once. */
  private async authorized(endpoint: string, init: RequestInit): Promise<unknown> {
    const call = async () =>
      this.send(endpoint, {
        ...init,
        headers: { Authorization: `Bearer ${await this.accessToken()}` },
      });
    try {
      return await call();
    } catch (error) {
      if (
        !(error instanceof YagoutPayApiError) ||
        error.statusCode !== 401 ||
        error.code === "invalid_credentials"
      ) {
        throw error;
      }
      this.token = null;
      return call();
    }
  }

  private async send(endpoint: string, init: RequestInit): Promise<unknown> {
    const headers: Record<string, string> = {
      Accept: "application/json",
      ...(init.body === undefined ? {} : { "Content-Type": "application/json" }),
      ...(init.headers as Record<string, string> | undefined),
    };
    let response: Response;
    try {
      response = await fetch(`${this.config.baseUrl}${endpoint}`, {
        ...init,
        headers,
        signal: AbortSignal.timeout(this.config.timeoutMs),
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new YagoutPayApiError(`Network request to YagoutPay failed: ${message}`, 0);
    }

    const text = await response.text();
    let body: unknown;
    try {
      body = text ? JSON.parse(text) : {};
    } catch {
      body = text;
    }
    if (!response.ok || (isRecord(body) && body.success === false)) {
      const code = isRecord(body) && typeof body.error === "string" ? body.error : undefined;
      const message =
        isRecord(body) && typeof body.message === "string"
          ? body.message
          : `YagoutPay responded with HTTP ${response.status}`;
      const retryAfter = Number(response.headers.get("retry-after"));
      throw new YagoutPayApiError(message, response.status, {
        code,
        responseBody: body,
        retryAfterSeconds: Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : null,
      });
    }
    return body;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function dataOf(response: unknown): unknown {
  return isRecord(response) && "data" in response ? response.data : response;
}

function sessionIn(response: unknown): YagoutPaySession {
  const parsed = SessionDataSchema.safeParse(dataOf(response));
  if (!parsed.success) {
    throw new YagoutPayApiError(`Unreadable YagoutPay session: ${parsed.error.message}`, 200, {
      responseBody: response,
    });
  }
  const data = parsed.data;
  return {
    sessionId: data.sessionId,
    requestId: data.requestId ?? null,
    amountSantim: data.amount == null ? null : etbToSantim(data.amount),
    currency: data.currency || "ETB",
    status: data.status.toLowerCase(),
    paymentMethod: data.paymentMethod || null,
    feeSantim: data.fee == null ? null : etbToSantim(data.fee),
    expiresAt: data.expiresAt ?? null,
    secondsRemaining: data.secondsRemaining ?? null,
    paidAt: data.paidAt ?? data.completedAt ?? data.updatedAt ?? null,
    failureReason: data.failureReason ?? data.message ?? null,
    raw: response,
  };
}

export function createYagoutPayClient(config: YagoutPayConfig): YagoutPayClient {
  return new YagoutPayClient(config);
}
