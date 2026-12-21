"use client";

import { useRouter } from "next/navigation";
import { useActionState, useState } from "react";
import { authClient } from "@/shared/auth-client";
import {
  INITIAL_SIGN_IN_STATE,
  SERVER_UNREACHABLE,
  landingPath,
  signInErrorMessage,
  type SignInState,
  type SignedInUser,
} from "../view-models/sign-in";

/**
 * Sign-in through Better Auth's browser client. The email and password are
 * held here, not left to the form: a form action resets uncontrolled fields
 * when it finishes, and after a failed attempt staff usually fix one letter
 * of what they typed rather than retype it.
 *
 * On success the response sets the session cookie and the browser moves to
 * the role's first screen (`landingPath`).
 */
export function useSignIn() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  const [state, formAction, pending] = useActionState(
    async (_previous: SignInState, formData: FormData): Promise<SignInState> => {
      try {
        const { data, error } = await authClient.signIn.email({
          email: String(formData.get("email") ?? "").trim(),
          password: String(formData.get("password") ?? ""),
        });
        if (error) return { error: signInErrorMessage(error) };
        router.replace(landingPath(data.user as SignedInUser));
        return { error: null };
      } catch {
        return { error: SERVER_UNREACHABLE };
      }
    },
    INITIAL_SIGN_IN_STATE,
  );

  return { email, setEmail, password, setPassword, error: state.error, formAction, pending };
}
