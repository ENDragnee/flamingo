import { Suspense } from "react";
import { guestTable } from "@/server/public-page";
import { OUT_OF_DATE, TABLE_UNREAD } from "../view-models/call";
import { CallWaiter } from "./call-waiter.client";
import { MenuSection } from "./menu-screen";
import { PAGE_WIDTH } from "./page-width";

interface TableParams {
  params: Promise<{ qrCode: string }>;
}

const HEADING = "text-[clamp(28px,4vw,40px)] font-extrabold wrap-anywhere";

/**
 * The page behind a table's printed QR code (EPIC-08/D19, D22): the menu, and
 * a waiter for that table. The menu never waits for the table to be read.
 */
export function TableScreen({ params }: TableParams) {
  return (
    <div className="flex flex-1 flex-col">
      <div className={`${PAGE_WIDTH} flex flex-col gap-5 py-12`}>
        <Suspense
          fallback={
            <div aria-hidden="true" className={HEADING}>
              &nbsp;
            </div>
          }
        >
          <TableHeading params={params} />
        </Suspense>
        <MenuSection />
      </div>
      <Suspense fallback={null}>
        <TableCall params={params} />
      </Suspense>
    </div>
  );
}

/**
 * The table's name. Without a live table it is only the menu, and says why:
 * the same for a replaced code, a removed table and one never issued. A read
 * that failed says nothing about the code.
 */
export async function TableHeading({ params }: TableParams) {
  const table = await guestTable((await params).qrCode);
  if (table.state === "live") return <h1 className={HEADING}>Table {table.label}</h1>;
  return (
    <>
      <h1 className={HEADING}>Menu</h1>
      <p role="alert" className="rounded-lg bg-waiting-soft p-5 font-semibold text-waiting">
        {table.state === "outOfDate" ? OUT_OF_DATE : TABLE_UNREAD}
      </p>
    </>
  );
}

/** "Call waiter", only on a live table's page. */
export async function TableCall({ params }: TableParams) {
  const { qrCode } = await params;
  const table = await guestTable(qrCode);
  // By its code: another table's page starts afresh.
  return table.state === "live" ? <CallWaiter key={qrCode} qrCode={qrCode} /> : null;
}
