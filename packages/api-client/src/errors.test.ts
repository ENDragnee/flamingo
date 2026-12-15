import { describe, expect, it } from "vitest";
import { toApiError } from "./errors";

describe("toApiError", () => {
  it("reads the API's { error } body", () => {
    const error = toApiError(409, {
      error: { code: "record_changed", message: "This record was already handled" },
    });
    expect(error).toMatchObject({ status: 409, code: "record_changed" });
    expect(error.message).toBe("This record was already handled");
  });

  it("reads Better Auth's flat body", () => {
    const error = toApiError(401, { code: "INVALID_EMAIL_OR_PASSWORD", message: "Invalid" });
    expect(error).toMatchObject({ code: "INVALID_EMAIL_OR_PASSWORD", message: "Invalid" });
  });

  it("does not show an HTML error page as the message", () => {
    expect(toApiError(502, "<html>Bad gateway</html>", "Bad Gateway").message).toBe("Bad Gateway");
  });
});
