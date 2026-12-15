import type { Metadata } from "next";
import { Atkinson_Hyperlegible_Next, Yellowtail } from "next/font/google";
import "./globals.css";

const atkinson = Atkinson_Hyperlegible_Next({
  variable: "--font-atkinson",
  subsets: ["latin"],
});

const yellowtail = Yellowtail({
  variable: "--font-yellowtail",
  weight: "400",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Flamingo",
  description: "Table service, bar, lounge and inn",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${atkinson.variable} ${yellowtail.variable} h-full`}>
      <body className="min-h-full">{children}</body>
    </html>
  );
}
