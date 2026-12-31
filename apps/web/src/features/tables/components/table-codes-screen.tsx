import type { ReactNode } from "react";
import { drawnTableCodes } from "@/server/table-codes";
import { removedOrUnknown } from "../view-models/table-codes";
import { BackToTables } from "./code-bar.client";
import { CodeSheet } from "./code-sheet.client";
import { PrintedCode } from "./printed-code";
import { TableCode } from "./table-code.client";

/** "Print all codes": every live table's code, in floor order (public-site spec, "Print a table's QR code"). */
export async function TableCodesScreen() {
  const drawn = await drawnTableCodes();
  if (!drawn) return <Unread />;
  if (drawn.codes.length === 0) {
    return <Message>There are no tables yet. Add one, then print its code.</Message>;
  }
  return (
    <CodeSheet drawnAt={drawn.drawnAt} count={drawn.codes.length}>
      {drawn.codes.map(({ id, label, section, image }) => (
        <PrintedCode key={id} label={label} section={section} image={image} />
      ))}
    </CodeSheet>
  );
}

/** One table's code, to print or replace. */
export async function TableCodeScreen({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const drawn = await drawnTableCodes();
  if (!drawn) return <Unread />;
  const code = drawn.codes.find((one) => one.id === id);
  if (!code) return <Message>{removedOrUnknown}</Message>;
  const { label, section, issuedAt, version, image } = code;
  return (
    <TableCode key={id} table={{ id, label, issuedAt, version }} drawnAt={drawn.drawnAt}>
      <PrintedCode label={label} section={section} image={image} large />
    </TableCode>
  );
}

const Unread = () => (
  <Message alert>Couldn&apos;t load the codes. Reload the page to try again.</Message>
);

function Message({ alert = false, children }: { alert?: boolean; children: ReactNode }) {
  return (
    <div className="flex flex-col items-start gap-4">
      <p
        role={alert ? "alert" : undefined}
        className={`rounded-lg border bg-card p-5 font-medium ${alert ? "text-destructive" : ""}`}
      >
        {children}
      </p>
      <BackToTables />
    </div>
  );
}
