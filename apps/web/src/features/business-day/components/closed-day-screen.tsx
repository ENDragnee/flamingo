import { getStaff } from "@/server/staff";
import { ClosedDay } from "./closed-day.client";

/** A closed day at its own address, for whoever may close days; the API decides again. */
export async function ClosedDayScreen({ params }: { params: Promise<{ id: string }> }) {
  const staff = await getStaff();
  const { id } = await params;
  return staff?.closesDay ? (
    <ClosedDay dayId={id} />
  ) : (
    <p className="rounded-lg border bg-card p-5 font-medium">
      Your role can&apos;t see closed days.
    </p>
  );
}
