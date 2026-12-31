import { santim } from "@waldo/shared";
import { Badge } from "@waldo/ui/components/badge";
import { Money } from "@waldo/ui/components/money";
import Link from "next/link";
import { Brand } from "@/shared/brand";

/** Placeholder until the public site (epic 8): shows the theme is wired up. */
export default function Home() {
  return (
    <main className="mx-auto flex max-w-xl flex-col gap-6 p-6">
      <header className="-mx-6 -mt-6 border-b bg-card px-6 py-4">
        <Brand />
      </header>
      <h1 className="text-2xl font-bold">The venue system is being built.</h1>
      <div className="flex flex-wrap gap-2">
        <Badge tone="ready">Ready</Badge>
        <Badge tone="waiting">Waiting</Badge>
        <Badge tone="preparing">Preparing</Badge>
        <Badge tone="trouble">Needs attention</Badge>
      </div>
      <p>
        Example amount: <Money amount={santim(123450)} className="font-semibold" />
      </p>
      <Link
        href="/sign-in"
        className="inline-flex min-h-11 items-center justify-center rounded-md border bg-card px-3.5 font-semibold hover:border-foreground/30"
      >
        Staff sign-in
      </Link>
    </main>
  );
}
