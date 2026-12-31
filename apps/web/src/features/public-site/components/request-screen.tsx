import { Suspense, type ReactNode } from "react";
import { loungeAreas, publicRooms, publicSite } from "@/server/public-page";
import { closedMessage } from "../view-models/requests";
import { isOffered } from "../view-models/site";
import { PAGE_WIDTH } from "./page-width";
import { LoungeRequestForm, RoomRequestForm } from "./request-forms.client";
import { RequestsClosed } from "./requests-closed";

/** `/request/room` (EPIC-08/D22): a guest asks for a room, and front desk calls them. */
export const RoomRequestScreen = () => (
  <RequestPage title="Book a room">
    <RoomRequest />
  </RequestPage>
);

/** `/request/lounge`: the same for a table. */
export const LoungeRequestScreen = () => (
  <RequestPage title="Book a table">
    <LoungeRequest />
  </RequestPage>
);

function RequestPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className={`${PAGE_WIDTH} flex flex-col gap-4 py-12`}>
      <h1 className="text-[clamp(28px,4vw,40px)] font-extrabold">{title}</h1>
      <Suspense fallback={<div aria-hidden="true" className="h-[32rem]" />}>{children}</Suspense>
    </div>
  );
}

/** The room form, or the phone while it is not offered (D7). */
export async function RoomRequest() {
  const [{ facts, flags }, types] = await Promise.all([publicSite(), publicRooms()]);
  return isOffered(flags, "room") ? (
    <RoomRequestForm types={types} phone={facts.phone} />
  ) : (
    <Closed phone={facts.phone} />
  );
}

/** The table form, or the phone while it is not offered (D7). */
export async function LoungeRequest() {
  const [{ facts, flags }, areas] = await Promise.all([publicSite(), loungeAreas()]);
  return isOffered(flags, "lounge") ? (
    <LoungeRequestForm areas={areas} phone={facts.phone} />
  ) : (
    <Closed phone={facts.phone} />
  );
}

const Closed = ({ phone }: { phone: string | null }) => (
  <RequestsClosed phone={phone}>
    <p className="rounded-md bg-muted px-3.5 py-3 font-semibold">{closedMessage(phone)}</p>
  </RequestsClosed>
);
