import type { Metadata } from "next";
import { HomeScreen } from "@/features/public-site";

export const metadata: Metadata = {
  description: "Flamingo's bar, lounge, restaurant and rooms: the menu, room rates and how to book",
};

/** The public home page (FEATURE-0807, task 7.1). */
export default function HomePage() {
  return <HomeScreen />;
}
