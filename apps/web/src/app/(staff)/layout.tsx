import { StaffShell } from "@/features/staff-shell";
import { StaffProviders } from "@/shared/staff-providers.client";

/**
 * Every staff screen sits in the staff frame: role navigation and sign-out
 * (EPIC-01/D4, task 3.8), inside TanStack Query and the feature flags
 * (task 8.5).
 */
export default function StaffLayout({ children }: LayoutProps<"/">) {
  return (
    <StaffProviders>
      <StaffShell>{children}</StaffShell>
    </StaffProviders>
  );
}
