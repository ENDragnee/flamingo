"use client";

import type { OpenTabSummary } from "@waldo/api-client";
import { santim } from "@waldo/shared";
import { Badge } from "@waldo/ui/components/badge";
import { Button } from "@waldo/ui/components/button";
import { Money } from "@waldo/ui/components/money";
import Link from "next/link";
import { useId, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Outcome } from "@/shared/panel-form.client";
import type { QueueOutcome } from "@/shared/queue-action.client";
import { useNow } from "@/shared/use-now.client";
import { openFor } from "@/shared/waited";
import { useOpenTab, useOpenTabs } from "../hooks/use-tabs";
import { ownerText } from "../view-models/tabs";
import { MoveTabForm } from "./move-tab-form.client";
import { OpenTabForm } from "./open-tab-form.client";

const NOTHING_YET: QueueOutcome = { done: null, refusal: null };

interface OpenTabsProps {
  staffId: string;
  /** They may open tabs, and move their own. */
  canOpen: boolean;
}

/**
 * The open tabs, oldest first, "Open a tab" (FEATURE-0306, task 6.5) and
 * "Move to a table" on the person's own (task 6.7).
 */
export function OpenTabs(props: OpenTabsProps) {
  const { tabs, error } = useOpenTabs();
  if (error) {
    return (
      <p role="alert" className="rounded-lg border bg-card p-5 font-medium text-destructive">
        Couldn&apos;t load the open tabs. Reload the page to try again.
      </p>
    );
  }
  if (!tabs) {
    return <div aria-hidden="true" className="h-32 animate-pulse rounded-lg bg-secondary" />;
  }
  return <TabList tabs={tabs} {...props} />;
}

function TabList({ tabs, staffId, canOpen }: OpenTabsProps & { tabs: readonly OpenTabSummary[] }) {
  // Held here, not in the form: closing it must not forget a request that got no answer.
  const { open, pending, refusal, clear } = useOpenTab(tabs, staffId);
  const [adding, setAdding] = useState(false);
  const [outcome, setOutcome] = useState(NOTHING_YET);
  const addButton = useRef<HTMLButtonElement>(null);
  const now = useNow();
  const headingId = useId();
  // Next keeps this screen while a bill is open: come back to a closed form
  // and no old message.
  useLayoutEffect(
    () => () => {
      setAdding(false);
      setOutcome(NOTHING_YET);
    },
    [],
  );

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3">
      <header className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <span className="flex items-center gap-3">
          <h2 id={headingId} className="text-lg font-bold">
            Open tabs
          </h2>
          {tabs.length > 0 && <Badge>{tabs.length}</Badge>}
        </span>
        {canOpen && !adding && (
          <Button ref={addButton} type="button" onClick={() => setAdding(true)}>
            Open a tab
          </Button>
        )}
      </header>
      {adding && (
        <OpenTabForm
          pending={pending}
          refusal={refusal}
          onEdit={clear}
          onOpen={open}
          onCancel={() => {
            clear();
            // Back to the button that opened the form, which is drawn again.
            flushSync(() => setAdding(false));
            addButton.current?.focus();
          }}
        />
      )}
      {/* In one box, so the empty messages leave no gaps. */}
      <div>
        <Outcome done={outcome.done} refusal={outcome.refusal} />
      </div>
      {tabs.length === 0 ? (
        <p className="rounded-lg border border-dashed p-8 text-center text-muted-foreground">
          No tabs are open.
        </p>
      ) : (
        <ol
          aria-labelledby={headingId}
          className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,18rem),1fr))] items-start gap-2.5"
        >
          {tabs.map((tab) => (
            <li key={tab.id} className="min-w-0">
              <TabCard
                tab={tab}
                staffId={staffId}
                now={now}
                movable={canOpen && tab.owner.id === staffId}
                onOutcome={setOutcome}
              />
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

interface TabCardProps {
  tab: OpenTabSummary;
  staffId: string;
  now: number;
  /** The signed-in person's own, which only they may move (EPIC-03/D1). */
  movable: boolean;
  /** What became of the tab once it has left the list. */
  onOutcome: (outcome: QueueOutcome) => void;
}

/** One tab; a tap goes to its bill. */
function TabCard({ tab, staffId, now, movable, onOutcome }: TabCardProps) {
  const [moving, setMoving] = useState(false);
  const moveButton = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => () => setMoving(false), []);
  return (
    <article aria-label={tab.tabName} className="rounded-lg border bg-card">
      <Link
        href={`/floor/bills/${tab.id}`}
        className="flex items-start justify-between gap-3 rounded-lg p-3 outline-none hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="min-w-0">
          <b className="block text-lg break-words">{tab.tabName}</b>
          <span className="text-sm text-muted-foreground">
            {ownerText(tab, staffId)} · {openFor(tab.openedAt, now)}
          </span>
        </span>
        <Money amount={santim(tab.total)} className="mt-1 font-semibold" />
      </Link>
      {movable && (
        <div className="border-t p-3">
          {moving ? (
            <MoveTabForm
              tab={tab}
              staffId={staffId}
              onOutcome={onOutcome}
              onCancel={() => {
                // Back to the button that opened the form, which is drawn again.
                flushSync(() => setMoving(false));
                moveButton.current?.focus();
              }}
            />
          ) : (
            <Button
              ref={moveButton}
              type="button"
              variant="outline"
              className="w-full"
              onClick={() => {
                onOutcome(NOTHING_YET);
                setMoving(true);
              }}
            >
              Move to a table <span className="sr-only">{tab.tabName}</span>
            </Button>
          )}
        </div>
      )}
    </article>
  );
}
