import type { ReactNode } from "react";
import { publicSite } from "@/server/public-page";
import { hasContact, hoursLines, telHref } from "../view-models/site";
import { PAGE_WIDTH } from "./page-width";

/** Room to tap, without moving the lines around it. */
const LINK = "-my-2.5 inline-block py-2.5 font-semibold text-primary underline";

/** Where Flamingo is, when it is open and its phone. A fact that is not set is left out (D17). */
export async function SiteFooter() {
  const { facts } = await publicSite();
  if (!hasContact(facts)) return null;
  const { address, mapUrl, hours, phone } = facts;
  const tel = phone && telHref(phone);
  return (
    <footer className="border-t bg-card">
      <div className={`${PAGE_WIDTH} py-10`}>
        <h2 className="mb-5 text-2xl font-bold">Find us</h2>
        <dl className="grid gap-6 sm:grid-cols-3">
          {(address || mapUrl) && (
            <Fact term="Where">
              {address && <p className="whitespace-pre-line">{address}</p>}
              {mapUrl && (
                <a href={mapUrl} target="_blank" rel="noreferrer" className={LINK}>
                  Open the map
                </a>
              )}
            </Fact>
          )}
          {hours && (
            <Fact term="Open">
              {hoursLines(hours).map((line) => (
                <p key={line}>{line}</p>
              ))}
            </Fact>
          )}
          {phone && (
            <Fact term="Call">
              {tel ? (
                <a href={tel} className={LINK}>
                  {phone}
                </a>
              ) : (
                <p>{phone}</p>
              )}
            </Fact>
          )}
        </dl>
      </div>
    </footer>
  );
}

function Fact({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-sm text-muted-foreground">{term}</dt>
      <dd className="flex flex-col items-start gap-1.5 wrap-anywhere">{children}</dd>
    </div>
  );
}
