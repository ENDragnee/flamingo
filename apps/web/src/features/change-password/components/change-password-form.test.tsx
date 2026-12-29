import { server } from "@waldo/testing/msw";
import { renderWithProviders } from "@waldo/testing/render";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ChangePasswordForm } from "./change-password-form.client";

const replace = vi.fn();
const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace, refresh }) }));

const CHANGE_URL = "*/api/auth/change-password";

async function submit(current: string, next: string, confirm = next) {
  const user = userEvent.setup();
  await user.type(screen.getByLabelText("Current password"), current);
  await user.type(screen.getByLabelText("New password", { exact: true }), next);
  await user.type(screen.getByLabelText("Confirm new password"), confirm);
  await user.click(screen.getByRole("button", { name: "Change password" }));
}

beforeEach(() => {
  replace.mockReset();
  refresh.mockReset();
});

describe("ChangePasswordForm", () => {
  it("sends both passwords, signs out other devices and goes on to the first screen", async () => {
    let body: unknown;
    server.use(
      http.post(CHANGE_URL, async ({ request }) => {
        body = await request.json();
        return HttpResponse.json({ token: null, user: { id: "u1" } });
      }),
    );
    renderWithProviders(<ChangePasswordForm />);

    await submit("temporary1", "my own password");

    await waitFor(() => expect(replace).toHaveBeenCalledWith("/start"));
    expect(refresh).toHaveBeenCalled();
    expect(body).toEqual({
      currentPassword: "temporary1",
      newPassword: "my own password",
      revokeOtherSessions: true,
    });
  });

  it("refuses a confirmation that differs without asking the server", async () => {
    const sent = vi.fn();
    server.use(http.post(CHANGE_URL, () => (sent(), HttpResponse.json({}))));
    renderWithProviders(<ChangePasswordForm />);

    await submit("temporary1", "my own password", "my own passwork");

    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent("The new passwords do not match"),
    );
    expect(sent).not.toHaveBeenCalled();
  });

  it("shows the server's refusal of the same password and keeps what was typed", async () => {
    server.use(
      http.post(CHANGE_URL, () =>
        HttpResponse.json(
          { code: "PASSWORD_UNCHANGED", message: "Choose a password you are not using now" },
          { status: 400 },
        ),
      ),
    );
    renderWithProviders(<ChangePasswordForm />);

    // The refusal comes from the server here, as when it compares with the stored password.
    await submit("temporary1", "temporary2");

    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent(
        "Choose a password you are not using now",
      ),
    );
    expect(screen.getByLabelText("Current password")).toHaveValue("temporary1");
    expect(screen.getByLabelText("New password", { exact: true })).toHaveValue("temporary2");
    expect(screen.getByLabelText("Current password")).toHaveAttribute("aria-invalid", "true");
    expect(replace).not.toHaveBeenCalled();
  });

  it("says when the current password is wrong", async () => {
    server.use(
      http.post(CHANGE_URL, () =>
        HttpResponse.json(
          { code: "INVALID_PASSWORD", message: "Invalid password" },
          { status: 400 },
        ),
      ),
    );
    renderWithProviders(<ChangePasswordForm />);

    await submit("not-it-at-all", "my own password");

    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent("Current password is incorrect"),
    );
  });
});
