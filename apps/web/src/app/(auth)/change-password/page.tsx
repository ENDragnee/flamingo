import type { Metadata } from "next";
import { ChangePasswordScreen } from "@/features/change-password";

export const metadata: Metadata = { title: "Change password" };

/** Where a temporary password is replaced (FEATURE-0103, task 3.12). */
export default function ChangePasswordPage() {
  return <ChangePasswordScreen />;
}
