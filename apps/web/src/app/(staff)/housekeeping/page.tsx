import type { Metadata } from "next";
import { Housekeeping } from "@/features/housekeeping";
import { ScreenGuard } from "@/features/staff-shell";

export const metadata: Metadata = { title: "Room status" };

/** The housekeeping board (FEATURE-0607, task 7.5), on `/api/v1/inn/housekeeping`. */
export default function Page() {
  return (
    <ScreenGuard path="/housekeeping">
      <Housekeeping />
    </ScreenGuard>
  );
}
