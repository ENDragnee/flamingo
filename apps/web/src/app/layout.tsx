import type { Metadata } from "next";
import { Figtree } from "next/font/google";
import { ThemeScript } from "@/shared/theme-script.client";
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
    // The theme script may change `data-theme` before hydration (DEC-0030).
    <html
      lang="en"
      data-theme="light"
      className={`${figtree.variable} h-full`}
      suppressHydrationWarning
    >
      <head>
        <ThemeScript />
      </head>
      <body className="min-h-full">{children}</body>
    </html>
  );
}
