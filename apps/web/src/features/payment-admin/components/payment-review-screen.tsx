import { env } from "@/env";
import { PaymentReview } from "./payment-review.client";

/** The review list, with its times on the venue's clock. */
export function PaymentReviewScreen() {
  return <PaymentReview timeZone={env.VENUE_TIME_ZONE} />;
}
