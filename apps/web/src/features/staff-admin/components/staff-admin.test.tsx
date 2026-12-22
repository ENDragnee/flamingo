import { configureApiClient, type Role, type StaffMember } from "@waldo/api-client";
import { server } from "@waldo/testing/msw";
import { renderWithProviders } from "@waldo/testing/render";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { StaffAdmin } from "./staff-admin.client";

const admin: StaffMember = {
  id: "a1",
  name: "Selam Admin",
  email: "selam@example.test",
  role: { key: "admin", name: "Admin" },
  status: "active",
  mustChangePassword: false,
  version: 2,
};
const waiter: StaffMember = {
  id: "w1",
  name: "Abel Waiter",
  email: "abel@example.test",
  role: { key: "waiter", name: "Waiter" },
  status: "active",
  mustChangePassword: true,
  version: 0,
};
const roles: Partial<Role>[] = [
  { key: "admin", name: "Admin" },
  { key: "waiter", name: "Waiter" },
  { key: "night-manager", name: "Night manager" },
];

const refusal = (status: number, code: string, message: string, details?: object) =>
  HttpResponse.json({ error: { code, message, ...(details ? { details } : {}) } }, { status });

beforeAll(() => configureApiClient("http://localhost/api/v1"));
beforeEach(() => {
  server.use(
    http.get("*/api/v1/staff", () => HttpResponse.json({ data: [waiter, admin] })),
    http.get("*/api/v1/roles", () => HttpResponse.json({ data: roles })),
  );
});

async function manage(name: string) {
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: `Manage ${name}` }));
  return { user, panel: screen.getByRole("region", { name: `Manage ${name}` }) };
}

describe("StaffAdmin", () => {
  it("lists every account with its role and status, and marks the signed-in one", async () => {
    renderWithProviders(<StaffAdmin selfId="a1" />);
    const table = await screen.findByRole("table", { name: "Staff" });
    const rows = within(table).getAllByRole("row");
    expect(rows[1]).toHaveTextContent("Abel Waiter");
    expect(rows[1]).toHaveTextContent("Temporary password");
    expect(rows[2]).toHaveTextContent("Selam Admin (you)");
    expect(table).not.toHaveTextContent(/hash|password:/i);
  });

  it("offers the roles from the roles route", async () => {
    renderWithProviders(<StaffAdmin selfId="a1" />);
    const add = screen.getByRole("region", { name: "Add staff" });
    expect(await within(add).findByRole("option", { name: "Night manager" })).toBeInTheDocument();
  });

  it("adds an account, and shows a taken email beside the field", async () => {
    let body: unknown;
    server.use(
      http.post("*/api/v1/staff", async ({ request }) => {
        body = await request.json();
        return refusal(409, "conflict", "This email is already taken", {
          fields: [{ field: "email", messages: ["This email is already taken"] }],
        });
      }),
    );
    renderWithProviders(<StaffAdmin selfId="a1" />);
    const user = userEvent.setup();
    const add = screen.getByRole("region", { name: "Add staff" });

    await user.type(within(add).getByLabelText("Full name"), "Hana Tesfaye");
    await user.type(within(add).getByLabelText("Email"), "abel@example.test");
    await within(add).findByRole("option", { name: "Waiter" });
    await user.selectOptions(within(add).getByLabelText("Role"), "waiter");
    await user.type(within(add).getByLabelText("Temporary password"), "temporary 1");
    await user.click(within(add).getByRole("button", { name: "Add staff" }));

    const email = within(add).getByLabelText("Email");
    await expect.poll(() => email.getAttribute("aria-invalid")).toBe("true");
    expect(email).toHaveAccessibleDescription("This email is already taken");
    expect(body).toEqual({
      name: "Hana Tesfaye",
      email: "abel@example.test",
      role: "waiter",
      temporaryPassword: "temporary 1",
    });
  });

  it("refuses a temporary password that is too short before sending it", async () => {
    let sent = false;
    server.use(
      http.post("*/api/v1/staff", () => {
        sent = true;
        return HttpResponse.json({ data: waiter }, { status: 201 });
      }),
    );
    renderWithProviders(<StaffAdmin selfId="a1" />);
    const user = userEvent.setup();
    const add = screen.getByRole("region", { name: "Add staff" });
    await user.type(within(add).getByLabelText("Temporary password"), "short");
    await user.click(within(add).getByRole("button", { name: "Add staff" }));
    expect(within(add).getByText("Use at least 8 characters")).toBeInTheDocument();
    expect(sent).toBe(false);
  });

  it("offers no deactivate or password reset on one's own account", async () => {
    renderWithProviders(<StaffAdmin selfId="a1" />);
    const { panel } = await manage("Selam Admin");
    expect(within(panel).queryByRole("button", { name: /Deactivate/ })).not.toBeInTheDocument();
    expect(within(panel).queryByRole("button", { name: "Reset password" })).not.toBeInTheDocument();
    expect(within(panel).getByText(/can't deactivate your own account/)).toBeVisible();
    expect(within(panel).getByRole("button", { name: "Save changes" })).toBeInTheDocument();
  });

  it("shows the own-account rule if the server refuses a deactivation", async () => {
    server.use(
      http.post("*/api/v1/staff/w1/deactivate", () =>
        refusal(403, "forbidden", "You cannot do this to your own account", {
          rule: "own-account",
        }),
      ),
    );
    // Signed in as the waiter's account in another tab, say: the server decides.
    renderWithProviders(<StaffAdmin selfId="a1" />);
    const { user, panel } = await manage("Abel Waiter");
    await user.click(within(panel).getByRole("button", { name: "Deactivate" }));
    await user.click(within(panel).getByRole("button", { name: "Deactivate Abel Waiter" }));
    expect(await within(panel).findByText("You cannot do this to your own account")).toBeVisible();
  });

  it("flags the role field when the server finds no role", async () => {
    server.use(
      http.post("*/api/v1/staff", () =>
        refusal(422, "validation", "Some fields are not valid", {
          fields: [{ field: "role", messages: ["Choose a role"] }],
        }),
      ),
    );
    renderWithProviders(<StaffAdmin selfId="a1" />);
    const user = userEvent.setup();
    const add = screen.getByRole("region", { name: "Add staff" });
    await user.type(within(add).getByLabelText("Full name"), "Hana Tesfaye");
    await user.type(within(add).getByLabelText("Email"), "hana@example.test");
    await user.type(within(add).getByLabelText("Temporary password"), "temporary 1");
    await user.click(within(add).getByRole("button", { name: "Add staff" }));
    const role = within(add).getByLabelText("Role");
    await expect.poll(() => role.getAttribute("aria-invalid")).toBe("true");
    expect(role).toHaveAccessibleDescription("Choose a role");
  });

  it("shows the last-active-admin rule on a role change, and a lost race", async () => {
    let calls = 0;
    server.use(
      http.patch("*/api/v1/staff/a1", () =>
        ++calls === 1
          ? refusal(403, "forbidden", "Keep at least one active admin: this is the last one", {
              rule: "last-active-admin",
            })
          : refusal(409, "record_changed", "This record was already handled"),
      ),
    );
    renderWithProviders(<StaffAdmin selfId="a1" />);
    const { user, panel } = await manage("Selam Admin");

    await user.selectOptions(within(panel).getByLabelText("Role"), "waiter");
    await user.click(within(panel).getByRole("button", { name: "Save changes" }));
    expect(
      await within(panel).findByText("Keep at least one active admin: this is the last one"),
    ).toBeVisible();

    await user.click(within(panel).getByRole("button", { name: "Save changes" }));
    expect(
      await within(panel).findByText(/Someone else changed this account since the page loaded/),
    ).toBeVisible();
  });

  it("resets a password, then deactivates and reactivates the account", async () => {
    let current = { ...waiter, mustChangePassword: false };
    let resetBody: unknown;
    server.use(
      http.get("*/api/v1/staff", () => HttpResponse.json({ data: [current, admin] })),
      http.post("*/api/v1/staff/w1/password-reset", async ({ request }) => {
        resetBody = await request.json();
        current = { ...current, mustChangePassword: true, version: current.version + 1 };
        return HttpResponse.json({ data: current });
      }),
      http.post("*/api/v1/staff/w1/deactivate", () => {
        current = { ...current, status: "deactivated", version: current.version + 1 };
        return HttpResponse.json({ data: current });
      }),
      http.post("*/api/v1/staff/w1/reactivate", () => {
        current = { ...current, status: "active", version: current.version + 1 };
        return HttpResponse.json({ data: current });
      }),
    );
    renderWithProviders(<StaffAdmin selfId="a1" />);
    const { user, panel } = await manage("Abel Waiter");

    await user.type(within(panel).getByLabelText("Temporary password"), "new temporary");
    await user.click(within(panel).getByRole("button", { name: "Reset password" }));
    expect(
      await within(panel).findByText("Password reset. Abel Waiter must change it at next sign-in."),
    ).toBeVisible();
    expect(resetBody).toEqual({ temporaryPassword: "new temporary" });

    await user.click(within(panel).getByRole("button", { name: "Deactivate" }));
    await user.click(within(panel).getByRole("button", { name: "Deactivate Abel Waiter" }));
    const table = screen.getByRole("table", { name: "Staff" });
    expect(await within(table).findByText("Deactivated")).toBeVisible();

    await user.click(within(panel).getByRole("button", { name: "Reactivate" }));
    await expect.poll(() => within(table).queryByText("Deactivated")).toBeNull();
    expect(within(panel).getByRole("button", { name: "Deactivate" })).toBeVisible();
  });
});
