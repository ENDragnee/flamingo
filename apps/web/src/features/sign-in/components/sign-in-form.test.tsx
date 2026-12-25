import { server } from "@waldo/testing/msw";
import { renderWithProviders } from "@waldo/testing/render";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SignInForm } from "./sign-in-form.client";

const replace = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace }) }));

const SIGN_IN_URL = "*/api/auth/sign-in/email";

function signedIn(user: Record<string, unknown>) {
  return http.post(SIGN_IN_URL, () =>
    HttpResponse.json({ redirect: false, token: "t", user: { id: "u1", ...user } }),
  );
}

async function submit(email: string, password: string) {
  const user = userEvent.setup();
  await user.type(screen.getByLabelText("Email"), email);
  await user.type(screen.getByLabelText("Password"), password);
  await user.click(screen.getByRole("button", { name: "Sign in" }));
}

beforeEach(() => replace.mockReset());

describe("SignInForm", () => {
  it("sends the email and password and lands on the role's first screen", async () => {
    let body: unknown;
    server.use(
      http.post(SIGN_IN_URL, async ({ request }) => {
        body = await request.json();
        return HttpResponse.json({
          redirect: false,
          token: "t",
          user: { id: "u1", role: "admin" },
        });
      }),
    );
    renderWithProviders(<SignInForm />);

    await submit("  hana@flamingo.test ", "correct horse");

    await waitFor(() => expect(replace).toHaveBeenCalledWith("/start"));
    expect(body).toMatchObject({ email: "hana@flamingo.test", password: "correct horse" });
  });

  it("sends a temporary password to the change-password screen", async () => {
    server.use(signedIn({ role: "waiter", mustChangePassword: true }));
    renderWithProviders(<SignInForm />);

    await submit("abel@flamingo.test", "temporary1");

    await waitFor(() => expect(replace).toHaveBeenCalledWith("/change-password"));
  });

  it("shows one message for wrong credentials, keeps both fields and marks them", async () => {
    server.use(
      http.post(SIGN_IN_URL, () =>
        HttpResponse.json(
          { code: "INVALID_EMAIL_OR_PASSWORD", message: "Invalid email or password" },
          { status: 401 },
        ),
      ),
    );
    renderWithProviders(<SignInForm />);

    await submit("hana@flamingo.test", "wrong");

    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent("Email or password is incorrect"),
    );
    expect(screen.getByLabelText("Email")).toHaveValue("hana@flamingo.test");
    // Kept so a one-letter mistake can be fixed without retyping.
    expect(screen.getByLabelText("Password")).toHaveValue("wrong");
    expect(screen.getByLabelText("Email")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByLabelText("Password")).toHaveAttribute("aria-invalid", "true");
    expect(replace).not.toHaveBeenCalled();
  });

  it("asks to wait after too many attempts", async () => {
    server.use(http.post(SIGN_IN_URL, () => new HttpResponse(null, { status: 429 })));
    renderWithProviders(<SignInForm />);

    await submit("hana@flamingo.test", "again");

    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent("Too many sign-in attempts"),
    );
  });

  it("says so when the server cannot be reached", async () => {
    server.use(http.post(SIGN_IN_URL, () => HttpResponse.error()));
    renderWithProviders(<SignInForm />);

    await submit("hana@flamingo.test", "offline");

    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent("Can't reach the server"),
    );
  });

  it("shows and hides the password with the eye button without signing in", async () => {
    const user = userEvent.setup();
    renderWithProviders(<SignInForm />);
    await user.type(screen.getByLabelText("Password"), "correct horse");

    await user.click(screen.getByRole("button", { name: "Show password" }));
    expect(screen.getByLabelText("Password")).toHaveAttribute("type", "text");

    await user.click(screen.getByRole("button", { name: "Hide password" }));
    expect(screen.getByLabelText("Password")).toHaveAttribute("type", "password");
    expect(screen.getByLabelText("Password")).toHaveValue("correct horse");
    // No handler is registered: a sign-in request here would fail the test (MSW onUnhandledRequest).
    expect(replace).not.toHaveBeenCalled();
  });
});
