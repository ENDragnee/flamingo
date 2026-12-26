import { describe, expect, it } from "vitest";
import {
  CHANGE_FAILED,
  CURRENT_PASSWORD_INCORRECT,
  PASSWORDS_DIFFER,
  SAME_PASSWORD,
  SERVER_UNREACHABLE,
  SESSION_ENDED,
  TOO_LONG,
  TOO_MANY_ATTEMPTS,
  TOO_SHORT,
  changeErrorMessage,
  changeProblem,
} from "./change-password";

const change = (currentPassword: string, newPassword: string, confirmPassword = newPassword) => ({
  currentPassword,
  newPassword,
  confirmPassword,
});

describe("changeProblem", () => {
  it("accepts a new password typed twice", () => {
    expect(changeProblem(change("temporary1", "my own password"))).toBeNull();
  });

  it("refuses a new password shorter than 8 or longer than 128 characters", () => {
    expect(changeProblem(change("temporary1", "short"))).toBe(TOO_SHORT);
    expect(changeProblem(change("temporary1", "x".repeat(129)))).toBe(TOO_LONG);
  });

  it("refuses a confirmation that differs", () => {
    expect(changeProblem(change("temporary1", "my own password", "my own passwork"))).toBe(
      PASSWORDS_DIFFER,
    );
  });

  it("refuses keeping the current password", () => {
    expect(changeProblem(change("temporary1", "temporary1"))).toBe(SAME_PASSWORD);
  });
});

describe("changeErrorMessage", () => {
  it.each([
    [{ status: 400, code: "INVALID_PASSWORD" }, CURRENT_PASSWORD_INCORRECT],
    [{ status: 400, code: "PASSWORD_UNCHANGED" }, SAME_PASSWORD],
    [{ status: 400, code: "PASSWORD_TOO_SHORT" }, TOO_SHORT],
    [{ status: 400, code: "PASSWORD_TOO_LONG" }, TOO_LONG],
    [{ status: 401 }, SESSION_ENDED],
    [{ status: 429 }, TOO_MANY_ATTEMPTS],
    [{ status: 0 }, SERVER_UNREACHABLE],
    [{ status: 500 }, CHANGE_FAILED],
  ])("reads %o as %s", (error, message) => {
    expect(changeErrorMessage(error)).toBe(message);
  });
});
