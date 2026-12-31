import type { Metadata } from "next";
import { RoomRequestScreen } from "@/features/public-site";

export const metadata: Metadata = {
  title: "Book a room",
  description: "Ask Flamingo for a room: the front desk calls you to confirm",
};

/** The guests' form to ask for a room (FEATURE-0809, task 9.1). */
export default function RoomRequestPage() {
  return <RoomRequestScreen />;
}
