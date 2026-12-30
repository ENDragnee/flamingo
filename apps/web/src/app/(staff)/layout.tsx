import { NotificationInbox } from "@/features/notifications";
import { StaffShell } from "@/features/staff-shell";
import { StaffProviders } from "@/shared/staff-providers.client";

/**
 * Every staff screen sits in the staff frame: role navigation and sign-out
 * (EPIC-01/D4, task 3.8), and the person's notifications (EPIC-03/D10), inside TanStack Query and the feature flags
 * (task 8.5).
 */
export default function StaffLayout({ children }: LayoutProps<"/">) {
  return (
    <StaffProviders>
      <StaffShell inbox={<NotificationInbox />}>{children}</StaffShell>
    </StaffProviders>
  );
}
