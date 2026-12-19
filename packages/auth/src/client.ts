import { adminClient } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";
import { AUTH_BASE_PATH } from "./constants";

/**
 * The browser client: sign in, sign out, change password, and the admin
 * calls. `baseUrl` is the app's origin; leave it out to use the page's origin.
 */
export function createAccountClient(baseUrl?: string) {
  return createAuthClient({
    ...(baseUrl ? { baseURL: baseUrl } : {}),
    basePath: AUTH_BASE_PATH,
    plugins: [adminClient()],
  });
}
