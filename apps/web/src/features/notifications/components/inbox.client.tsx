"use client";

import type { NotificationView } from "@waldo/contracts";
import { Button } from "@waldo/ui/components/button";
import { cn } from "@waldo/ui/lib/utils";
import Link from "next/link";
import { useId, useState } from "react";
import { useNow } from "@/shared/use-now.client";
import { waitedFor } from "@/shared/waited";
import { useAnnounced } from "../hooks/use-announced";
import { useDismiss, useInbox } from "../hooks/use-inbox";
import { useKeptFocus } from "../hooks/use-kept-focus";
import { destination, rowsOf, SHOWN, type Opens } from "../view-models/inbox";

interface InboxProps extends Opens {
  /** Whose inbox it is. Also its `key`: another person's starts from nothing. */
  staffId: string;
}

/**
 * The person's notifications at the top of every staff screen, as in v4
 * (`notesV`; FEATURE-0307, task 7.5). Each stays until "Dismiss", also after
 * it was opened. With none, or while they are read, it takes no room.
 */
export function Inbox({ staffId, screens, opensTabs }: InboxProps) {
  const { inbox, failed, retry } = useInbox(staffId);
  const { dismiss, held, refusals, onTap } = useDismiss();
  const announced = useAnnounced(inbox);
  const keptFocus = useKeptFocus<HTMLElement>();
  const [all, setAll] = useState(false);
  const now = useNow();
  const listId = useId();

  const rows = rowsOf(inbox ?? [], held);
  // A list that grows long again starts short again.
  if (all && rows.length <= SHOWN) setAll(false);
  const shown = all ? rows : rows.slice(0, SHOWN);

  return (
    <>
      {/* Its own text, so opening "Show all" reads nothing out. */}
      <div aria-live="polite" className="sr-only">
        {announced.map(({ id, title, body }) => (
          <p key={id}>{body ? `${title}. ${body}` : title}</p>
        ))}
      </div>
      <section
        {...keptFocus}
        aria-label="Notifications"
        // Where the keyboard's focus goes once the last one is dismissed.
        tabIndex={-1}
        className={rows.length > 0 || failed ? "mb-4 outline-none" : "sr-only"}
      >
        {failed && (
          <div className="flex items-center gap-2.5 rounded-lg border bg-card py-2 pr-2 pl-3.5">
            <p role="alert" className="min-w-0 flex-1 font-medium text-destructive">
              Couldn&apos;t load your notifications.
            </p>
            <Button type="button" variant="ghost" onClick={retry}>
              Try again
            </Button>
          </div>
        )}
        {shown.length > 0 && (
          <ol id={listId} onClickCapture={onTap} className="flex flex-col gap-2">
            {shown.map((notification) => (
              <Row
                key={notification.id}
                notification={notification}
                href={destination(notification.href, { screens, opensTabs })}
                now={now}
                leaving={held.some((one) => one.notification.id === notification.id)}
                refusal={refusals[notification.id]}
                onDismiss={dismiss}
                // The screen it opens starts with a short list.
                onOpen={() => setAll(false)}
              />
            ))}
          </ol>
        )}
        {rows.length > SHOWN && (
          <Button
            type="button"
            variant="ghost"
            className="mt-1 w-full"
            aria-expanded={all}
            aria-controls={listId}
            onClick={() => setAll(!all)}
          >
            {all ? "Show fewer" : `Show all ${rows.length}`}{" "}
            <span className="sr-only">notifications</span>
          </Button>
        )}
      </section>
    </>
  );
}

interface RowProps {
  notification: NotificationView;
  /** Where it leads, when there is something this person can open. */
  href: string | null;
  now: number;
  /** "Dismiss" was tapped: it is drawn faint, in its place, until it goes. */
  leaving: boolean;
  refusal: string | undefined;
  onDismiss: (notification: NotificationView) => void;
  onOpen: () => void;
}

function Row({ notification, href, now, leaving, refusal, onDismiss, onOpen }: RowProps) {
  const { title, body, createdAt } = notification;
  const text = (
    <>
      <span className={cn("block", href && "underline decoration-1 underline-offset-4")}>
        {title}
      </span>
      <span className="block text-sm font-normal">
        {body && <span className="block">{body}</span>}
        <span className="block">{waitedFor(createdAt, now)}</span>
      </span>
    </>
  );
  const textClasses = "block min-h-11 min-w-0 flex-1 rounded-md py-0.5 break-words";
  return (
    <li className="rounded-lg bg-waiting-soft py-2 pr-2 pl-3.5 font-semibold text-waiting">
      {/* The same size while it leaves, so nothing under it moves. */}
      <div className={cn("flex items-center gap-2.5", leaving && "opacity-50")}>
        {href ? (
          <Link
            href={href}
            onClick={onOpen}
            className={cn(textClasses, "outline-none focus-visible:ring-2 focus-visible:ring-ring")}
          >
            {text}
          </Link>
        ) : (
          <div className={textClasses}>{text}</div>
        )}
        <Button
          type="button"
          variant="ghost"
          data-dismiss=""
          // Not `disabled`, which would drop the keyboard's focus.
          aria-disabled={leaving}
          onClick={() => onDismiss(notification)}
        >
          Dismiss <span className="sr-only">{title}</span>
        </Button>
      </div>
      <p role="alert" className="text-sm font-medium text-destructive empty:hidden">
        {refusal}
      </p>
    </li>
  );
}
