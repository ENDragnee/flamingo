import { createAuthClient } from "better-auth/react";
import { AUTH_BASE_PATH } from "./constants";

/**
 * The browser client: sign in, sign out and change password. `baseUrl` is the app's origin; leave it out to use the page's origin.
 */
export function createAccountClient(baseUrl?: string) {
  return createAuthClient({
    ...(baseUrl ? { baseURL: baseUrl } : {}),
    basePath: AUTH_BASE_PATH,
  });
}
