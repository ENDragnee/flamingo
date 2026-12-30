import { server } from "@waldo/testing/msw";
import { renderWithProviders } from "@waldo/testing/render";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { createSettingsHandlers, settingsOf } from "../testing/payment-admin-api";
import { PaymentSettings } from "./payment-settings.client";

async function show(settings = settingsOf()) {
  const api = createSettingsHandlers(settings);
  server.use(...api.handlers);
  renderWithProviders(<PaymentSettings />);
  await screen.findByRole("form", { name: "Payment settings" });
  return { ...api, user: userEvent.setup() };
}

const limit = () => screen.getByLabelText("Discount limit (ETB)");
const provider = (method: string) => screen.getByRole("combobox", { name: method });
const optionsOf = (method: string) =>
  within(provider(method))
    .getAllByRole("option")
    .map((option) => option.textContent);
const saveButton = () => screen.getByRole("button", { name: "Save settings" });

describe("PaymentSettings", () => {
  it("shows the limit in birr, each method's provider and what new charges use now", async () => {
    await show();
    expect(limit()).toHaveValue("200");
    expect(provider("Telebirr")).toHaveDisplayValue("Chapa");
    expect(provider("Telebirr")).toHaveAccessibleDescription("New charges use now: Chapa");
    expect(provider("Card")).toHaveDisplayValue("No provider");
    expect(provider("Card")).toHaveAccessibleDescription(
      "No provider now: staff enter it by hand only",
    );
    expect(optionsOf("CBE Birr")).toEqual(["No provider", "Chapa", "YagoutPay"]);
    expect(screen.getByText(/A change applies to new charges only/)).toBeVisible();
    expect(saveButton()).toBeDisabled();
  });

  it("saves the limit and a provider with the version read, then the next with the new one", async () => {
    const { user, received } = await show();
    await user.clear(limit());
    await user.type(limit(), "350.50");
    await user.selectOptions(provider("Card"), "YagoutPay");
    await user.click(saveButton());
    expect(await screen.findByText("Saved")).toBeVisible();
    expect(provider("Card")).toHaveAccessibleDescription("New charges use now: YagoutPay");
    expect(limit()).toHaveValue("350.50");
    await user.selectOptions(provider("Telebirr"), "No provider");
    expect(screen.queryByText("Saved")).not.toBeInTheDocument();
    await user.click(saveButton());
    expect(await screen.findByText("Saved")).toBeVisible();
    expect(received).toEqual([
      { discountLimit: 35_050, methods: [{ method: "card", provider: "yagoutpay" }], version: 3 },
      { discountLimit: 35_050, methods: [{ method: "telebirr", provider: null }], version: 4 },
    ]);
  });

  it("asks for an amount before anything is sent", async () => {
    const { user, received } = await show();
    await user.clear(limit());
    await user.click(saveButton());
    expect(limit()).toHaveAccessibleDescription("Enter an amount in birr, like 200 or 200.50");
    expect(limit()).toHaveFocus();
    expect(received).toEqual([]);
  });

  it("puts the API's refusal of a provider beside its method, and keeps the choice", async () => {
    const { user } = await show();
    await user.selectOptions(provider("CBE Birr"), "YagoutPay");
    await user.selectOptions(provider("Card"), "Chapa");
    await user.click(saveButton());
    await waitFor(() =>
      expect(provider("Card")).toHaveAccessibleDescription("Chapa does not take Card"),
    );
    expect(provider("Card")).toHaveDisplayValue("Chapa");
    expect(provider("CBE Birr")).not.toHaveAttribute("aria-invalid");
  });

  it("says the settings changed meanwhile, and shows the new ones", async () => {
    const { user, changeElsewhere } = await show();
    await user.clear(limit());
    await user.type(limit(), "500");
    changeElsewhere({ discountLimit: 30_000 });
    await user.click(saveButton());
    expect(await screen.findByText(/Someone else changed the settings meanwhile/)).toHaveRole(
      "alert",
    );
    expect(limit()).toHaveValue("300");
    // From here a change is saved on top of theirs.
    await user.clear(limit());
    await user.type(limit(), "500");
    await user.click(saveButton());
    expect(await screen.findByText("Saved")).toBeVisible();
    expect(limit()).toHaveValue("500");
  });

  it("still shows a saved provider that is switched off, and saves the limit beside it", async () => {
    const { user, received } = await show(
      settingsOf({
        methods: [{ method: "telebirr", provider: "chapa", resolved: null }],
        available: ["yagoutpay"],
      }),
    );
    expect(provider("Telebirr")).toHaveDisplayValue("Chapa, switched off");
    expect(provider("Telebirr")).toHaveAccessibleDescription(/by hand only/);
    await user.clear(limit());
    await user.type(limit(), "250");
    await user.click(saveButton());
    expect(await screen.findByText("Saved")).toBeVisible();
    expect(received).toEqual([{ discountLimit: 25_000, methods: [], version: 3 }]);
  });

  it("says so when the settings cannot be read", async () => {
    createSettingsHandlers();
    server.use(
      http.get("*/api/v1/settings/payments", () => HttpResponse.json(null, { status: 500 })),
    );
    renderWithProviders(<PaymentSettings />);
    expect(await screen.findByText(/Couldn't load the payment settings/)).toHaveRole("alert");
  });
});
