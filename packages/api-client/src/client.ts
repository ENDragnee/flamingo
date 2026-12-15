import { client } from "./generated/client.gen";
import { toApiError } from "./errors";

/**
 * Configures the shared generated client. Call once at app start-up. Every
 * generated SDK function and TanStack Query helper uses this singleton.
 */
export function configureApiClient(baseUrl: string) {
  client.setConfig({
    baseUrl,
    // Better Auth issues an httpOnly session cookie; the browser sends it as
    // long as requests include credentials.
    credentials: "include",
    // A non-2xx response throws a normalized ApiError (interceptor below), so
    // callers never check `.error`. A call can opt out with
    // `{ throwOnError: false }`.
    throwOnError: true,
  });
  client.interceptors.error.use((error, response) =>
    // `response` is undefined for a network error; 0 stands for "no status".
    toApiError(response?.status ?? 0, error, response?.statusText),
  );
  return client;
}

export type ApiClient = typeof client;
