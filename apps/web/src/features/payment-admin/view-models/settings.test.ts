import { ApiError } from "@waldo/api-client";
import { describe, expect, it } from "vitest";
import { settingsOf } from "../testing/payment-admin-api";
import {
  isChanged,
  providerChoices,
  readSettings,
  resolvedText,
  settingsDraft,
  settingsRefusalOf,
} from "./settings";

const saved = settingsOf();
const draft = settingsDraft(saved);

describe("settingsDraft", () => {
  it("shows the limit in birr, with its santim only when it has some", () => {
    expect(draft.limit).toBe("200");
    expect(settingsDraft(settingsOf({ discountLimit: 20_050 })).limit).toBe("200.50");
  });
});

describe("isChanged", () => {
  it("compares what is meant, not how it is typed", () => {
    expect(isChanged(draft, saved)).toBe(false);
    expect(isChanged({ ...draft, limit: "200.00" }, saved)).toBe(false);
    expect(isChanged({ ...draft, limit: "" }, saved)).toBe(true);
    expect(
      isChanged({ ...draft, providers: { ...draft.providers, card: "yagoutpay" } }, saved),
    ).toBe(true);
  });
});

describe("readSettings", () => {
  it("sends the limit in santim, the version and only the methods that changed", () => {
    const providers = { ...draft.providers, telebirr: null };
    expect(readSettings({ limit: "1,500.50", providers }, saved, 3)).toEqual({
      body: {
        discountLimit: 150_050,
        methods: [{ method: "telebirr", provider: null }],
        version: 3,
      },
    });
  });

  it.each(["", "-5", "abc", "1.234"])("refuses %j as a limit", (limit) => {
    expect(readSettings({ ...draft, limit }, saved, 3)).toEqual({
      problems: { limit: "Enter an amount in birr, like 200 or 200.50" },
    });
  });

  it("takes 0: every discount then waits", () => {
    expect(readSettings({ ...draft, limit: "0" }, saved, 3)).toMatchObject({
      body: { discountLimit: 0 },
    });
  });
});

describe("providerChoices", () => {
  it("offers none and those switched on", () => {
    expect(providerChoices(null, ["chapa"]).map(({ label }) => label)).toEqual([
      "No provider",
      "Chapa",
    ]);
  });

  it("keeps the saved one when it is switched off, and says so", () => {
    expect(providerChoices("yagoutpay", ["chapa"]).at(-1)).toEqual({
      value: "yagoutpay",
      label: "YagoutPay, switched off",
    });
    expect(providerChoices("chapa", ["chapa"])).toHaveLength(2);
  });
});

describe("resolvedText", () => {
  it("says who charges now, or that nobody does", () => {
    expect(resolvedText("chapa")).toBe("New charges use now: Chapa");
    expect(resolvedText(null)).toBe("No provider now: staff enter it by hand only");
  });
});

describe("settingsRefusalOf", () => {
  it("puts a method's error by the method, from its place in what was sent", () => {
    const error = new ApiError(422, "validation", "Some fields are not valid", {
      fields: [
        { field: "methods.1.provider", messages: ["Chapa does not take Card"] },
        { field: "discountLimit", messages: ["Enter a smaller limit"] },
      ],
    });
    const sent = {
      discountLimit: 1,
      methods: [
        { method: "cbe_birr", provider: "chapa" },
        { method: "card", provider: "chapa" },
      ],
      version: 3,
    } as const;
    expect(settingsRefusalOf(error, { ...sent, methods: [...sent.methods] }).problems).toEqual({
      card: "Chapa does not take Card",
      limit: "Enter a smaller limit",
    });
  });
});
