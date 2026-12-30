"use client";

import type { Dashboard } from "@waldo/api-client";
import { Badge } from "@waldo/ui/components/badge";
import Link from "next/link";
import { useId } from "react";
import { useDiscountNotices } from "../hooks/use-overview";
import { counted } from "../view-models/overview";

export interface NeedsYouLinks {
  /** They have the payment review. */
  reviewsPayments: boolean;
  /** They decide on discounts above the limit (EPIC-04/D5). */
  approvesDiscounts: boolean;
}

const LINK =
  "inline-flex min-h-11 items-center font-semibold underline decoration-1 underline-offset-4";

/**
 * What waits for admin (EPIC-07/D6): discounts and free items to approve, each
 * on its own bill, and payments to review. No screen lists the first, so their
 * bills come from the notifications, and one that was dismissed has no link.
 */
export function NeedsYou({
  needsYou: { approvals, reviews },
  reviewsPayments,
  approvesDiscounts,
}: NeedsYouLinks & { needsYou: Dashboard["needsYou"] }) {
  const notices = useDiscountNotices();
  // A notification comes with its signal, and the count up to 3 seconds later.
  const waiting = Math.max(approvals, notices.length);
  const unlinked = waiting - notices.length;
  const total = waiting + reviews;
  const id = useId();

  return (
    <section aria-labelledby={id} className="flex flex-col gap-2">
      <header className="flex items-center gap-3">
        <h2 id={id} className="text-lg font-bold">
          Needs you
        </h2>
        {total > 0 && <Badge tone="waiting">{total}</Badge>}
      </header>
      {total === 0 ? (
        <p className="rounded-lg border bg-card p-4 text-muted-foreground">
          Nothing needs you right now.
        </p>
      ) : (
        <ul aria-labelledby={id} className="divide-y rounded-lg border bg-card px-4">
          {waiting > 0 && (
            <li className="py-3">
              <p className="font-semibold">
                {counted(waiting, "discount or free item", "discounts or free items")} to approve
              </p>
              {notices.map(({ id: noticeId, title, body, href }) => (
                <p key={noticeId} className="flex flex-wrap items-center gap-x-3">
                  <Link href={href!} className={LINK}>
                    {title}
                  </Link>{" "}
                  {body && <span className="text-sm text-muted-foreground">{body}</span>}
                </p>
              ))}
              {approvesDiscounts && unlinked > 0 && (
                <p className="text-sm text-muted-foreground">
                  {unlinked} without a link, because the notification was dismissed. Staff can
                  remove it from the bill and ask again.
                </p>
              )}
            </li>
          )}
          {reviews > 0 && (
            <li className="py-1.5">
              {reviewsPayments ? (
                <Link href="/admin/payments" className={LINK}>
                  {counted(reviews, "payment")} to review
                </Link>
              ) : (
                <p className="py-1.5 font-semibold">{counted(reviews, "payment")} to review</p>
              )}
            </li>
          )}
        </ul>
      )}
    </section>
  );
}
