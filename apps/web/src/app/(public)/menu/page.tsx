import type { Metadata } from "next";
import { MenuScreen } from "@/features/public-site";

export const metadata: Metadata = {
  title: "Menu",
  description: "What Flamingo's bar and kitchen serve, with prices",
};

/** The guests' menu (FEATURE-0808, task 8.1). */
export default function MenuPage() {
  return <MenuScreen />;
}
