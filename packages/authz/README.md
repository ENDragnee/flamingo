# @waldo/authz

Authorization that runs in the app's own process: modules, permissions and typed rules, a default-deny check and one guard for every entry point (DEC-0028). There is no policy server to deploy beside the app, so it works on shared hosting and serverless hosts. No dependencies; nothing app-specific.

```ts
import { createAccess, createGuard } from "@waldo/authz";

const access = createAccess<Staff, PermissionKey>({
  modules: { service: { name: "Service" }, stock: { name: "Stock", flag: "stock" } },
  permissions: [
    { key: "service.round.send", name: "Send a round" },
    { key: "service.ticket.advance", name: "Move tickets", scopes: ["bar", "kitchen"] },
    { key: "stock.item.receive", name: "Receive stock" },
  ],
  rules: [
    {
      name: "bill-closed",
      effect: "deny",
      permissions: ["service.round.send"],
      when: ({ resource }) => resource?.attributes?.status === "closed",
    },
  ],
  flagsOf: (staff) => staff.flags,
});

const bartender = {
  id,
  role: "bartender",
  grants: [{ permission: "service.ticket.advance", scope: "bar" }], // or "*"
  flags: new Set(["stock"]),
};
access.check(bartender, "service.ticket.advance", { scope: "kitchen" });
// { allowed: false, reason: "out-of-scope", module: "service", … }

const guard = createGuard({ authenticate: (headers) => sessionToStaff(headers), access, onDenied });
await guard.authorize(request.headers, "service.round.send", { resource }); // principal, or throws
```

- **Default deny:** a permission needs its module on and a grant, or an allow rule.
- **Deny wins:** a matching deny rule refuses, even over `"*"`.
- **Fails closed:** a condition that throws never allows, and on a deny rule it denies.
- **Scopes are not optional:** a check of a scoped permission that names no scope is refused.
- **Errors:** `AuthenticationError` (`code: "unauthenticated"`, 401) and `AuthorizationError` (`code: "forbidden"`, 403, with the decision). A rule's `refusal` replaces the generic message.

ARCH-005 has the order of the checks and how Flamingo uses it.
