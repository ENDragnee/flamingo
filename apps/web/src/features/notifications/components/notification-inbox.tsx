import { requireStaff } from "@/server/staff";
import { Inbox } from "./inbox.client";

/** The signed-in person's inbox, for the staff frame: which links they can open depends on their role. */
export async function NotificationInbox() {
  const { id, screens, opensTabs } = await requireStaff();
  return <Inbox key={id} staffId={id} screens={screens} opensTabs={opensTabs} />;
}
