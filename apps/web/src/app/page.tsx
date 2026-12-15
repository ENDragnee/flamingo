import { santim } from "@waldo/shared";
import { Badge } from "@waldo/ui/components/badge";
import { Button } from "@waldo/ui/components/button";
import { Money } from "@waldo/ui/components/money";

/** Placeholder until the public site (epic 8): shows the theme is wired up. */
export default function Home() {
  return (
    <main className="mx-auto flex max-w-xl flex-col gap-6 p-6">
      <header className="-mx-6 -mt-6 bg-primary px-6 py-4 text-primary-foreground">
        <p className="font-brand text-4xl">Flamingo</p>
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
      <Button variant="outline" disabled>
        Staff sign-in (epic 1)
      </Button>
    </main>
  );
}
