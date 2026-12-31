import type { Metadata } from "next";
import { TableScreen } from "@/features/public-site";

export const metadata: Metadata = {
  title: "Menu",
  description: "Read the menu and call a waiter to your table",
  // Whoever has the link can call to the table: it is for the guests sitting there.
  robots: { index: false },
};

/** The page a table's QR code opens (FEATURE-0808, task 8.2). */
export default function TablePage({ params }: PageProps<"/t/[qrCode]">) {
  return <TableScreen params={params} />;
}
