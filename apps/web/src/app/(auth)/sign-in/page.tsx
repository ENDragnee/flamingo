import type { Metadata } from "next";
import { SignInScreen } from "@/features/sign-in";

export const metadata: Metadata = { title: "Sign in" };

/** Staff sign-in (FEATURE-0102, task 2.6). */
export default function SignInPage() {
  return <SignInScreen />;
}
