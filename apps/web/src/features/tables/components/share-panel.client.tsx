"use client";

import { Button } from "@waldo/ui/components/button";
import { Outcome, Panel, SETUP_BUTTON_CLASSES } from "@/shared/panel-form.client";
import type { Waiter } from "@/shared/waiters";
import { useShareTables } from "../hooks/use-tables-admin";
import { plural, shareSize, tablesByWaiter, type SectionGroup } from "../view-models/tables-admin";

interface SharePanelProps {
  groups: readonly SectionGroup[];
  waiters: readonly Waiter[];
  onClose: () => void;
}

/**
 * "Share evenly" (venue-layout spec, "Share tables evenly"). It replaces every
 * waiter chosen by hand, so it says what it will do first, beside who has
 * which tables now.
 */
export function SharePanel({ groups, waiters, onClose }: SharePanelProps) {
  const { share, pending, done, refusal } = useShareTables();
  const { waiters: loads, unassigned } = tablesByWaiter(groups, waiters);
  const count = groups.reduce((total, { tables }) => total + tables.length, 0);
  const missing =
    waiters.length === 0
      ? "There are no active waiters. Add or reactivate one under Staff first."
      : count === 0
        ? "There are no tables to share yet."
        : null;

  return (
    <Panel title="Share evenly" label="Share evenly" onClose={onClose}>
      <p>
        {missing ??
          `Shares ${plural(count, "table")} between ${plural(waiters.length, "active waiter")}: ${shareSize(count, waiters.length)}, next to one another. This replaces the waiters chosen now.`}
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          disabled={pending || missing !== null}
          className={SETUP_BUTTON_CLASSES}
          onClick={share}
        >
          {pending ? "Sharing…" : "Share tables"}
        </Button>
        <Outcome done={done ? "Tables shared" : null} refusal={refusal?.message ?? null} />
      </div>
      <dl aria-label="Tables by waiter" className="flex flex-col gap-3 border-t pt-4">
        {loads.map(({ id, name, labels }) => (
          <Load key={id} name={name} labels={labels} />
        ))}
        {unassigned.length > 0 && <Load name="Unassigned" labels={unassigned} />}
      </dl>
    </Panel>
  );
}

function Load({ name, labels }: { name: string; labels: readonly string[] }) {
  return (
    <div>
      <dt>
        <b className="font-semibold">{name}</b>{" "}
        <span className="text-sm text-muted-foreground">{plural(labels.length, "table")}</span>
      </dt>
      <dd className="text-sm">{labels.join(", ")}</dd>
    </div>
  );
}
