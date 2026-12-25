import { server } from "@waldo/testing/msw";
import { renderWithProviders } from "@waldo/testing/render";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SIGN_OUT_FAILED, SignOutButton } from "./sign-out-button.client";

const replace = vi.fn();
const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace, refresh }) }));

const SIGN_OUT_URL = "*/api/auth/sign-out";

beforeEach(() => {
  replace.mockReset();
  refresh.mockReset();
});

describe("SignOutButton", () => {
  it("goes to the sign-in screen once the session has ended", async () => {
    server.use(http.post(SIGN_OUT_URL, () => HttpResponse.json({ success: true })));
    renderWithProviders(<SignOutButton />);
    await userEvent.setup().click(screen.getByRole("button", { name: "Sign out" }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/sign-in"));
  });

  it("stays and says so when the session could not be ended", async () => {
    server.use(http.post(SIGN_OUT_URL, () => HttpResponse.json({}, { status: 500 })));
    renderWithProviders(<SignOutButton />);
    await userEvent.setup().click(screen.getByRole("button", { name: "Sign out" }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(SIGN_OUT_FAILED));
    expect(replace).not.toHaveBeenCalled();
  });
});
