import type { Metadata } from "next";
import { AskUsScreen } from "@/features/public-site";

export const metadata: Metadata = { title: "Book a room" };

/** Until task 9.1 of EPIC-08 builds the real page. */
export default function RoomRequestPage() {
  return (
    <AskUsScreen
      title="Book a room"
      call="Call us to book a room. The front desk will find one for your dates."
      ask="Ask at the front desk to book a room."
    />
  );
}
