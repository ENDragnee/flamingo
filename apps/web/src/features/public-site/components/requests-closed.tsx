import type { ReactNode } from "react";
import { telHref } from "../view-models/site";
import { ButtonLink } from "./button-link.client";

/** In the form's place while online requests are closed: what it says, and the phone (EPIC-08/D7). */
export function RequestsClosed({ phone, children }: { phone: string | null; children: ReactNode }) {
  const tel = phone && telHref(phone);
  return (
    <div className="flex max-w-2xl flex-col items-start gap-4">
      {children}
      <div className="flex flex-wrap gap-2.5">
        {tel && <ButtonLink href={tel}>Call {phone}</ButtonLink>}
        <ButtonLink href="/" variant="outline">
          Back to the site
        </ButtonLink>
      </div>
    </div>
  );
}
