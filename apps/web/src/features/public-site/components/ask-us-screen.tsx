import Link from "next/link";
import { Suspense } from "react";
import { publicSite } from "@/server/public-page";
import { telHref } from "../view-models/site";
import { ButtonLink } from "./button-link.client";
import { PAGE_WIDTH } from "./page-width";

interface AskUsProps {
  title: string;
  /** What to say with a phone to call, and without one. */
  call: string;
  ask: string;
}

/**
 * Stands in for a public page that is not built yet, so no link is dead: it
 * tells a guest how to get the same thing now. `/menu` is replaced by
 * EPIC-08's task 8.1, the request pages by 9.1.
 */
export function AskUsScreen({ title, ...words }: AskUsProps) {
  return (
    <div className={`${PAGE_WIDTH} flex flex-col items-start gap-4 py-12`}>
      <h1 className="text-[clamp(28px,4vw,40px)] font-extrabold">{title}</h1>
      <Suspense fallback={<div aria-hidden="true" className="h-24" />}>
        <AskUs {...words} />
      </Suspense>
      <Link href="/" className="inline-flex min-h-11 items-center font-semibold underline">
        Back to the site
      </Link>
    </div>
  );
}

export async function AskUs({ call, ask }: Omit<AskUsProps, "title">) {
  const { facts } = await publicSite();
  const tel = facts.phone && telHref(facts.phone);
  return (
    <>
      <p className="max-w-[56ch]">{tel ? call : ask}</p>
      {tel && <ButtonLink href={tel}>Call {facts.phone}</ButtonLink>}
    </>
  );
}
