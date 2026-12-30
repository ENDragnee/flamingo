"use client";

import type { Bill } from "@waldo/api-client";
import { santim } from "@waldo/shared";
import { Badge } from "@waldo/ui/components/badge";
import { Button } from "@waldo/ui/components/button";
import { Input } from "@waldo/ui/components/input";
import { Money } from "@waldo/ui/components/money";
import { useEffect, useId, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { flushSync } from "react-dom";
import { Field, Outcome } from "@/shared/panel-form.client";
import type { QueueOutcome } from "@/shared/queue-action.client";
import { lineName } from "@/shared/serves";
import type { useSendRound } from "../hooks/use-bill";
import type { useDraft } from "../hooks/use-draft";
import { draftOf, ROUND_STATUS, sendProblemOf } from "../view-models/bills";
import { amountOf, findLine, lineLabel, noteLine, type DraftLine } from "../view-models/draft";
import { Rejection } from "./bill-round.client";

interface DraftRoundProps {
  bill: Bill;
  draft: Pick<ReturnType<typeof useDraft>, "lines" | "change">;
  sending: ReturnType<typeof useSendRound>;
  /** The round is being sent, or another taken back: nothing can be changed. */
  busy: boolean;
  outcome: QueueOutcome;
  /** Where the focus goes when what had it is gone. */
  heading: RefObject<HTMLHeadingElement | null>;
}

/** The round being made: its lines, and "Send to cashier". */
export function DraftRound({ bill, draft, sending, busy, outcome, heading }: DraftRoundProps) {
  const { lines, change } = draft;
  const headingId = useId();
  const round = draftOf(bill);
  const onBill = new Set(round?.items.map(({ id }) => id));
  // Said until the line it is about is gone.
  const problem = sendProblemOf(sending.error);
  const problems = problem?.lines.filter(({ roundItemId }) => onBill.has(roundItemId)) ?? [];
  const unavailable = new Set(
    problem?.reason === "unavailable" ? problems.map(({ roundItemId }) => roundItemId) : [],
  );

  /** Changes one line as it is now, which may be past what is drawn. */
  const changeLine = (drawn: DraftLine, to: (line: DraftLine) => Partial<DraftLine>) =>
    change((now) => {
      const line = findLine(now, drawn);
      return line ? [{ ...line, ...to(line) }] : [];
    });
  const remove = (line: DraftLine) => {
    if (busy) return;
    changeLine(line, () => ({ quantity: 0 }));
    heading.current?.focus({ preventScroll: true });
  };

  // The nth line of a serve keeps its place, and the focus in it, when it is saved.
  const seen: Record<string, number> = {};
  const placeOf = ({ serveId }: DraftLine) => {
    seen[serveId] = (seen[serveId] ?? 0) + 1;
    return `${serveId}:${seen[serveId]}`;
  };

  return (
    <section
      aria-labelledby={headingId}
      className="flex flex-col gap-3 rounded-lg border border-t-4 border-t-role-waiter bg-card p-4"
    >
      <header className="flex items-center justify-between gap-3">
        <h3
          id={headingId}
          ref={heading}
          tabIndex={-1}
          className="scroll-mt-24 text-lg font-bold outline-none"
        >
          Current round
        </h3>
        {lines.length > 0 && (
          <Badge tone={ROUND_STATUS.draft.tone}>{ROUND_STATUS.draft.label}</Badge>
        )}
      </header>
      {round && <Rejection round={round} />}
      {lines.length === 0 ? (
        <p className="rounded-lg border border-dashed p-5 text-center text-muted-foreground">
          Tap + on an item to add it.
        </p>
      ) : (
        <>
          <ul aria-labelledby={headingId} className="divide-y">
            {lines.map((line) => (
              <DraftLineRow
                key={placeOf(line)}
                line={line}
                busy={busy}
                unavailable={line.lineId !== null && unavailable.has(line.lineId)}
                onMore={() => changeLine(line, ({ quantity }) => ({ quantity: quantity + 1 }))}
                onFewer={() =>
                  line.quantity === 1
                    ? remove(line)
                    : changeLine(line, ({ quantity }) => ({ quantity: Math.max(0, quantity - 1) }))
                }
                onRemove={() => remove(line)}
                onNote={(typed) =>
                  change((now) => {
                    const current = findLine(now, line);
                    return current ? noteLine(now, current, typed) : [];
                  })
                }
              />
            ))}
          </ul>
          <p className="flex items-baseline justify-between gap-3 border-t pt-3">
            <span>Subtotal</span>
            <Money amount={santim(amountOf(lines))} className="text-lg font-bold" />
          </p>
        </>
      )}
      <div role="alert" className="flex flex-col gap-1 text-sm text-destructive empty:hidden">
        {problem
          ? problems.length > 0 && (
              <>
                <p className="font-medium">
                  {problem.reason === "unavailable"
                    ? "Not available any more. Remove these and send again:"
                    : "Prices changed since these were added. Check them and send again:"}
                </p>
                <ul className="list-disc pl-5">
                  {problems.map((line) => (
                    <li key={line.roundItemId}>
                      {lineName(line)}
                      {line.oldPrice !== undefined && line.newPrice !== undefined && (
                        <>
                          {": "}
                          <Money amount={santim(line.oldPrice)} /> →{" "}
                          <Money amount={santim(line.newPrice)} className="font-bold" />
                        </>
                      )}
                    </li>
                  ))}
                </ul>
              </>
            )
          : sending.refusal && <p className="font-medium">{sending.refusal.message}</p>}
      </div>
      <Button
        type="button"
        size="lg"
        // Not `disabled`, which would drop the keyboard's focus.
        aria-disabled={busy || lines.length === 0}
        className="aria-disabled:cursor-not-allowed aria-disabled:opacity-45"
        onClick={() => {
          if (!busy && lines.length > 0) sending.send();
        }}
      >
        {sending.pending ? "Sending…" : "Send to cashier"}
      </Button>
      {/* In one box, so the empty messages leave no gaps. */}
      <div>
        <Outcome done={outcome.done} refusal={outcome.refusal} />
      </div>
    </section>
  );
}

interface DraftLineRowProps {
  line: DraftLine;
  busy: boolean;
  unavailable: boolean;
  onMore: () => void;
  onFewer: () => void;
  onRemove: () => void;
  onNote: (typed: string) => void;
}

function DraftLineRow({
  line,
  busy,
  unavailable,
  onMore,
  onFewer,
  onRemove,
  onNote,
}: DraftLineRowProps) {
  const [noting, setNoting] = useState(false);
  const noteButton = useRef<HTMLButtonElement>(null);
  const label = lineLabel(line);
  // Next keeps this screen when it is left: come back to a closed form.
  useLayoutEffect(() => () => setNoting(false), []);

  const closeNote = () => {
    // Back to the button that opened the form, which is drawn again.
    flushSync(() => setNoting(false));
    noteButton.current?.focus();
  };

  return (
    <li className="flex flex-col gap-2 py-3 first:pt-0">
      <div className="flex items-start justify-between gap-3">
        <span className="min-w-0 break-words">
          <b>{lineName(line)}</b>
          {unavailable && (
            <Badge tone="trouble" className="ml-2">
              Not available
            </Badge>
          )}
          {line.note && <span className="block text-sm text-muted-foreground">{line.note}</span>}
        </span>
        <Money amount={santim(line.unitPrice * line.quantity)} className="shrink-0" />
      </div>
      {noting ? (
        <NoteForm
          name={lineName(line)}
          note={line.note ?? ""}
          onCancel={closeNote}
          onSave={(typed) => {
            onNote(typed);
            closeNote();
          }}
        />
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="text-xl"
              aria-label={`One fewer ${label}`}
              aria-disabled={busy}
              onClick={onFewer}
            >
              −
            </Button>
            <output
              aria-label={`Quantity of ${label}`}
              className="min-w-8 text-center font-bold tabular-nums"
            >
              {line.quantity}
            </output>
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="text-xl"
              aria-label={`One more ${label}`}
              aria-disabled={busy}
              onClick={onMore}
            >
              +
            </Button>
          </div>
          <div className="flex gap-1">
            <Button
              ref={noteButton}
              type="button"
              variant="ghost"
              className="px-2"
              aria-disabled={busy}
              onClick={() => {
                if (!busy) setNoting(true);
              }}
            >
              {line.note ? "Edit note" : "Add note"} <span className="sr-only">{label}</span>
            </Button>
            <Button
              type="button"
              variant="ghost"
              className="px-2 text-destructive"
              aria-disabled={busy}
              onClick={onRemove}
            >
              Remove <span className="sr-only">{label}</span>
            </Button>
          </div>
        </div>
      )}
    </li>
  );
}

interface NoteFormProps {
  name: string;
  note: string;
  onSave: (typed: string) => void;
  onCancel: () => void;
}

/** What the bar or the kitchen should know about a line; saved empty, it is taken off. */
function NoteForm({ name, note, onSave, onCancel }: NoteFormProps) {
  const [typed, setTyped] = useState(note);
  const input = useRef<HTMLInputElement>(null);
  const id = useId();
  useEffect(() => input.current?.focus(), []);
  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        onSave(typed);
      }}
      className="flex flex-col gap-2"
    >
      <Field id={id} label={`Note for ${name}`} error={undefined}>
        <Input
          ref={input}
          id={id}
          autoComplete="off"
          maxLength={200}
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
        />
      </Field>
      <div className="flex gap-2">
        <Button type="submit" className="flex-1">
          Save note
        </Button>
        <Button type="button" variant="outline" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
