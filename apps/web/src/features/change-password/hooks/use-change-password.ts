"use client";

import { useRouter } from "next/navigation";
import { useActionState, useState } from "react";
import { authClient } from "@/shared/auth-client";
import {
  AFTER_CHANGE_PATH,
  INITIAL_CHANGE_PASSWORD_STATE,
  SERVER_UNREACHABLE,
  changeErrorMessage,
  changeProblem,
  type ChangePasswordState,
} from "../view-models/change-password";

/**
 * Changing one's own password through Better Auth's browser client. The
 * three fields are held here, so a refused attempt keeps what was typed.
 *
 * Other sessions of the account are signed out. On success the server clears
 * the temporary-password flag (`onPasswordChanged`) and the browser goes on to
 * the role's first screen; the refresh drops the router's copy of the
 * session, which still says the password must change.
 */
export function useChangePassword() {
  const router = useRouter();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  const [state, formAction, pending] = useActionState(
    async (_previous: ChangePasswordState): Promise<ChangePasswordState> => {
      const problem = changeProblem({ currentPassword, newPassword, confirmPassword });
      if (problem) return { error: problem };
      try {
        const { error } = await authClient.changePassword({
          currentPassword,
          newPassword,
          revokeOtherSessions: true,
        });
        if (error) return { error: changeErrorMessage(error) };
        router.replace(AFTER_CHANGE_PATH);
        router.refresh();
        return { error: null };
      } catch {
        return { error: SERVER_UNREACHABLE };
      }
    },
    INITIAL_CHANGE_PASSWORD_STATE,
  );

  return {
    currentPassword,
    setCurrentPassword,
    newPassword,
    setNewPassword,
    confirmPassword,
    setConfirmPassword,
    error: state.error,
    formAction,
    pending,
  };
}
