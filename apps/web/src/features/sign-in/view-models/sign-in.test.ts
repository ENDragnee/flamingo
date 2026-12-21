import { describe, expect, it } from "vitest";
import {
  CHANGE_PASSWORD_PATH,
  INCORRECT_CREDENTIALS,
  SERVER_UNREACHABLE,
  SIGN_IN_FAILED,
  TOO_MANY_ATTEMPTS,
  landingPath,
  signInErrorMessage,
} from "./sign-in";

describe("signInErrorMessage", () => {
  it("reads the same for a wrong password, an unknown email and a deactivated account", () => {
    // The server answers all three with 401 INVALID_EMAIL_OR_PASSWORD (ARCH-006 §2).
    expect(signInErrorMessage({ status: 401, code: "INVALID_EMAIL_OR_PASSWORD" })).toBe(
      INCORRECT_CREDENTIALS,
    );
    expect(signInErrorMessage({ status: 401 })).toBe(INCORRECT_CREDENTIALS);
  });

  it("does not say the email was the wrong field", () => {
    expect(signInErrorMessage({ status: 400, code: "INVALID_EMAIL" })).toBe(INCORRECT_CREDENTIALS);
  });

  it("asks to wait when rate limited", () => {
    expect(signInErrorMessage({ status: 429 })).toBe(TOO_MANY_ATTEMPTS);
  });

  it("names a lost connection", () => {
    expect(signInErrorMessage({ status: 0 })).toBe(SERVER_UNREACHABLE);
  });

  it("falls back to a general message", () => {
    expect(signInErrorMessage({ status: 500 })).toBe(SIGN_IN_FAILED);
  });
});

describe("landingPath", () => {
  it("sends a temporary password to the change-password screen first", () => {
    expect(landingPath({ role: "admin", mustChangePassword: true })).toBe(CHANGE_PASSWORD_PATH);
  });

  it("sends each role to the first screen of its navigation", () => {
    expect(landingPath({ role: "admin" })).toBe("/admin/staff");
    expect(landingPath({ role: "waiter" })).toBe("/floor");
    expect(landingPath({ role: "kitchen" })).toBe("/station/kitchen");
    expect(landingPath({ role: "front_desk" })).toBe("/rooms");
  });

  it("sends an unknown role, or none, to the home page", () => {
    expect(landingPath({ role: "astronaut" })).toBe("/");
    expect(landingPath({})).toBe("/");
  });
});
