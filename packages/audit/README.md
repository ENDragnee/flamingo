# @waldo/audit

A framework-free audit writer, ported from maya-flix's `@etm/audit` (DEC-0027). It knows no database or framework: the app passes its sinks and its vocabulary.

```ts
import { createAuditService } from "@waldo/audit";

const audit = createAuditService<Tx, Action, Entity>({
  transactionalSink, // record(tx, event): insert through the caller's transaction
  sink, // record(event), recordMany?(events): insert at once
  buffer: { batchSize: 50, flushIntervalMs: 2_000, maxBufferedEvents: 5_000 },
  redactKeys: ["idNumber"],
});

await withTx(db, async (tx) => {
  await tx.menuItem.update(/* … */);
  await audit.inTransaction(tx, {
    action: "menu.price-changed",
    target: { type: "menu-item", id },
    actor: { id: admin.id, label: admin.name },
    before: { price: 12000 },
    after: { price: 15000 },
  });
});

await audit.record({
  action: "auth.sign-in-failed",
  target: { type: "session" },
  delivery: "buffered",
  category: "security",
  outcome: "denied",
});
await audit.flush(); // after the response, on serverless hosts
```

- **Transactional:** a change of state and its entry are saved together or not at all.
- **Buffered:** high-volume security events are written in batches off the request path. A failed batch is retried event by event; a full buffer drops the incoming event and calls `onDropped`.
- **Redaction:** passwords, secrets, tokens, cookies and API keys, plus `redactKeys`, become `[REDACTED]` at any depth. Every event gets `changedFields`.
- `diffAuditValues(before, after)` lists nested changes for a reader. `captureMutation()` builds the entry for a create, update or delete.
- `@waldo/audit/vocabulary` has the closed sets (categories, outcomes, severities, deliveries) and imports nothing.

Not here, unlike maya-flix: sensitive-read tracking, ancestry, and archive and pruning. Flamingo's sinks are `createAuditStore(db)` in `@waldo/db`; ARCH-006 §7 lists what is audited.
