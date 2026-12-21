import { createAccountClient } from "@waldo/auth/client";

/**
 * The browser's Better Auth client (ARCH-006 §2): sign in, sign out and
 * change password, against `/api/auth` on the page's own origin, so the
 * session cookie is first-party.
 */
export const authClient = createAccountClient();
