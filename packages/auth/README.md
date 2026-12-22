# @waldo/auth

Better Auth for staff accounts, framework-free: email and password with public sign-up off, database sessions that never extend and have no cookie cache, and the admin plugin's account columns and calls. Every setting comes from the app; there are no defaults (DEC-0023). Better Auth is pinned exactly, because its option names change between versions.

```ts
import { createAuth, createSessionAuthenticator } from "@waldo/auth/server";

const auth = createAuth({
  prisma, // User, Session, Account, Verification models
  config: {
    secret,
    baseUrl,
    trustedOrigins: [],
    sessionExpirySeconds: 12 * 3600,
    minPasswordLength: 8,
    rateLimit: {
      enabled: true,
      default: { windowSeconds: 60, max: 100 },
      credentials: { windowSeconds: 60, max: 10 },
    },
    useSecureCookies: true,
  },
  defaultRole: "waiter",
  generateId: newId, // must match the id columns
  onPasswordChanged: ({ userId }) => clearForcedChange(userId),
  plugins: [nextCookies()], // framework plugins come from the app
});

// For @waldo/authz's guard: `resolve` loads the role, or answers null to refuse the account.
const authenticate = createSessionAuthenticator(auth, async (account) => loadPrincipal(account));
```

- A banned account's sign-in gets the exact wrong-password response (401 `INVALID_EMAIL_OR_PASSWORD`), so a response never reveals that an account exists but is deactivated.
- Do not add Better Auth's `secondaryStorage`: it moves sessions out of the database. Share rate-limit counters with `rateLimitStore` (`consume(key, rule)`, atomic).
- `hashPassword` (`./server`) is the hash sign-in checks, for a script that writes an account directly.
- The admin plugin's endpoints answer 404 over HTTP. The plugin checks its own role list, not the app's, so the app manages accounts in its own use cases; `auth.api.createUser` works server-side with any role.
- Changing one's own password to the same one is refused (`PASSWORD_UNCHANGED`), so a temporary password cannot be kept.
- `./client` has `createAccountClient()` for the browser.

The tests sign in over HTTP against a real Postgres (`docker compose up -d postgres-test`). Details: ARCH-006 §2.
