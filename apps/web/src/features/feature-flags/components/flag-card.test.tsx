import type { FeatureFlag } from "@waldo/api-client";
import { configureApiClient } from "@waldo/api-client";
import { server } from "@waldo/testing/msw";
import { renderWithProviders } from "@waldo/testing/render";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { FlagCard } from "./flag-card.client";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("@/shared/feature-flags.client", () => ({ reloadFeatureFlags: vi.fn() }));

const inn: FeatureFlag = {
  key: "inn",
  description: "Rooms, bookings and housekeeping",
  deploymentDefault: true,
  stored: null,
};
const names = {
  roles: [
    { id: "admin", name: "Admin" },
    { id: "bartender", name: "Bartender" },
  ],
  users: [{ id: "u1", name: "Hana Tesfaye" }],
};

beforeAll(() => configureApiClient("http://localhost/api/v1"));
beforeEach(() => refresh.mockReset());

describe("FlagCard", () => {
  it("adds a role target and saves the flag's settings with it", async () => {
    let body: unknown;
    server.use(
      http.put("*/api/v1/feature-flags/inn", async ({ request }) => {
        body = await request.json();
        return HttpResponse.json({
          data: { ...inn, stored: { ...(body as object), version: 1 } },
        });
      }),
    );
    renderWithProviders(<FlagCard flag={inn} names={names} />);
    const user = userEvent.setup();

    await user.selectOptions(screen.getByLabelText("Role"), "bartender");
    await user.selectOptions(screen.getByLabelText("Gets"), "off");
    await user.click(screen.getByRole("button", { name: "Add target" }));
    const targets = screen.getByRole("list", { name: "Targets of inn" });
    expect(within(targets).getByText("Bartender")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Save inn" }));

    expect(await screen.findByRole("status")).toHaveTextContent("Saved");
    expect(body).toEqual({
      enabled: true,
      defaultValue: true,
      startsAt: null,
      endsAt: null,
      targets: [{ targetType: "role", subjectId: "bartender", value: false }],
      version: null,
    });
    expect(refresh).toHaveBeenCalled();
  });

  it("removes a target", async () => {
    const flag: FeatureFlag = {
      ...inn,
      stored: {
        enabled: true,
        defaultValue: true,
        startsAt: null,
        endsAt: null,
        targets: [{ targetType: "user", subjectId: "u1", value: false }],
        version: 4,
      },
    };
    renderWithProviders(<FlagCard flag={flag} names={names} />);

    await userEvent.setup().click(screen.getByRole("button", { name: "Remove Hana Tesfaye" }));

    expect(screen.queryByRole("list", { name: "Targets of inn" })).not.toBeInTheDocument();
    expect(screen.getByText("No targets: everyone gets the default.")).toBeInTheDocument();
  });

  it("refuses the same role twice", async () => {
    renderWithProviders(<FlagCard flag={inn} names={names} />);
    const user = userEvent.setup();
    for (let i = 0; i < 2; i++) {
      await user.selectOptions(screen.getByLabelText("Role"), "admin");
      await user.click(screen.getByRole("button", { name: "Add target" }));
    }
    expect(screen.getByText("Already listed")).toBeInTheDocument();
  });

  it("says when someone else saved the flag first", async () => {
    server.use(
      http.put("*/api/v1/feature-flags/inn", () =>
        HttpResponse.json(
          { error: { code: "record_changed", message: "This record was already handled" } },
          { status: 409 },
        ),
      ),
    );
    renderWithProviders(<FlagCard flag={inn} names={names} />);

    await userEvent.setup().click(screen.getByRole("button", { name: "Save inn" }));

    expect(await screen.findByText(/Someone else changed this flag/)).toBeInTheDocument();
  });
});
