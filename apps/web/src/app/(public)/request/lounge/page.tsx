import type { Metadata } from "next";
import { LoungeRequestScreen } from "@/features/public-site";

export const metadata: Metadata = {
  title: "Book a table",
  description: "Ask Flamingo for a table in the lounge: the front desk calls you to confirm",
};

/** The guests' form to ask for a table (FEATURE-0809, task 9.1). */
export default function LoungeRequestPage() {
  return <LoungeRequestScreen />;
}
