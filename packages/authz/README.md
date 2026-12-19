# @waldo/authz

Authorization that runs in the app's own process: typed policies, a default-deny engine and one guard for every entry point. There is no policy server to deploy beside the app, so it works on shared hosting and serverless hosts (DEC-0025). No dependencies; nothing app-specific.

```ts
import { createAuthorizer, createGuard, definePolicy } from "@waldo/authz";

const bill = definePolicy<Role>({
  kind: "bill",
  actions: ["view", "send-round", "void"],
  rules: [
    { name: "admin-all", roles: ["admin"], actions: "*" },
    { name: "owner-sends", roles: ["owner"], actions: ["send-round"] },
    {
      name: "closed",
      effect: "deny",
      roles: "*",
      actions: ["send-round"],
      when: ({ resource }) => resource.attributes?.status === "closed",
    },
  ],
});

const authorizer = createAuthorizer<Role>({
  policies: [bill],
  derivedRoles: {
    owner: ({ principal, resource }) => resource.attributes?.ownerId === principal.id,
  },
});

authorizer.check(principal, { kind: "bill", id, attributes: { ownerId, status } }, "send-round");
// { allowed: true, reason: "allowed", kind: "bill", action: "send-round", rule: "owner-sends" }

const guard = createGuard({ authenticate: (headers) => sessionToPrincipal(headers), authorizer });
await guard.authorize(request.headers, resource, "void"); // principal, or throws 401 / 403 errors
```

- **Default deny:** no policy for the kind, or no rule for the role and action, refuses.
- **Deny wins:** any matching deny rule refuses, even over an allow-all.
- **Fails closed:** a condition that throws never allows, and on a deny rule it denies.
- **Errors:** `AuthenticationError` (`code: "unauthenticated"`, 401) and `AuthorizationError` (`code: "forbidden"`, 403, with the decision).

Flamingo compiles its capability catalog into these policies in `@waldo/capabilities`; ARCH-005 describes how it is used.
