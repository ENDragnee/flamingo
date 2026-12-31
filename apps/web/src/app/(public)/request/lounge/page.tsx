import type { Metadata } from "next";
import { AskUsScreen } from "@/features/public-site";

export const metadata: Metadata = { title: "Book a table" };

/** Until task 9.1 of EPIC-08 builds the real page. */
export default function LoungeRequestPage() {
  return (
    <AskUsScreen
      title="Book a table"
      call="Call us to book a table in the lounge."
      ask="Ask at the front desk to book a table in the lounge."
    />
  );
}
