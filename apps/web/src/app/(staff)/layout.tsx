import { StaffShell } from "@/features/staff-shell";

/** Every staff screen sits in the staff frame: role navigation and sign-out (EPIC-01/D4, task 3.8). */
export default function StaffLayout({ children }: LayoutProps<"/">) {
  return <StaffShell>{children}</StaffShell>;
}
