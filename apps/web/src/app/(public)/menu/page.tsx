import type { Metadata } from "next";
import { AskUsScreen } from "@/features/public-site";

export const metadata: Metadata = { title: "Menu" };

/** Until task 8.1 of EPIC-08 builds the real page. */
export default function MenuPage() {
  return (
    <AskUsScreen
      title="Menu"
      call="Call us to hear what the bar and the kitchen are serving today, or ask when you visit."
      ask="Ask our staff what the bar and the kitchen are serving today."
    />
  );
}
