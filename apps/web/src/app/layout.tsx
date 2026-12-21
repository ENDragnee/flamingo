import type { Metadata } from "next";
import { Figtree } from "next/font/google";
import "./globals.css";

/** Figtree for everything, as in the v3 prototype (`@waldo/ui` reads `--font-figtree`). */
const figtree = Figtree({
  variable: "--font-figtree",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: { default: "Flamingo", template: "%s · Flamingo" },
  description: "Table service, bar, lounge and inn",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${figtree.variable} h-full`}>
      <body className="min-h-full">{children}</body>
    </html>
  );
}
