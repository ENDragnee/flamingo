/**
 * The `night-audit` job (FEATURE-0604, EPIC-06/D12): hourly, it posts the
 * due nights of every checked-in stay. That feature wires it from
 * `@waldo/core/inn` here; `platform.ts` registers it once it is defined.
 */
export const nightAudit: (() => Promise<Record<string, unknown>>) | undefined = undefined;
