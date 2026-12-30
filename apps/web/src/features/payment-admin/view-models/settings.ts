import type {
  GatewayMethod,
  PaymentProvider,
  PaymentSettings as GeneratedSettings,
} from "@waldo/api-client";
import { parseEtb } from "@waldo/shared";
import { refusalOf, type Refusal } from "@/shared/api-refusal";
import { PROVIDER_LABEL } from "./labels";

/**
 * The settings as the API answers them. The generated types leave out that a
 * method may have no provider (`null`).
 */
export type PaymentSettings = Omit<GeneratedSettings, "methods"> & {
  methods: {
    method: GatewayMethod;
    provider: PaymentProvider | null;
    resolved: PaymentProvider | null;
  }[];
};

/** `PUT /settings/payments`, with `null` to clear a method's provider. */
export interface SettingsUpdate {
  discountLimit: number;
  methods: { method: GatewayMethod; provider: PaymentProvider | null }[];
  version: number;
}

/** What the form holds: the limit as typed, in birr, and each method's provider. */
export interface SettingsDraft {
  limit: string;
  providers: Readonly<Record<GatewayMethod, PaymentProvider | null>>;
}

/** What is wrong, by what it is wrong with. */
export type SettingsProblems = Partial<Record<"limit" | GatewayMethod, string>>;

/** The settings as the form starts with them. */
export function settingsDraft({ discountLimit, methods }: PaymentSettings): SettingsDraft {
  const providerOf = (method: GatewayMethod) =>
    methods.find((row) => row.method === method)?.provider ?? null;
  return {
    limit: (discountLimit / 100).toFixed(discountLimit % 100 === 0 ? 0 : 2),
    providers: {
      card: providerOf("card"),
      telebirr: providerOf("telebirr"),
      cbe_birr: providerOf("cbe_birr"),
    },
  };
}

/** Whether the form says anything other than what is saved. */
export const isChanged = (draft: SettingsDraft, saved: PaymentSettings): boolean =>
  parseEtb(draft.limit) !== saved.discountLimit || changedMethods(draft, saved).length > 0;

const changedMethods = ({ providers }: SettingsDraft, { methods }: PaymentSettings) =>
  methods.flatMap(({ method, provider }) =>
    providers[method] === provider ? [] : [{ method, provider: providers[method] }],
  );

/**
 * The settings to send, or what is wrong with them. Only the methods that
 * changed are sent: the API refuses a provider that is switched off, so one
 * stored earlier would keep everything else from being saved.
 */
export function readSettings(
  draft: SettingsDraft,
  saved: PaymentSettings,
  version: number,
): { body: SettingsUpdate } | { problems: SettingsProblems } {
  const discountLimit = parseEtb(draft.limit);
  if (discountLimit === null) {
    return { problems: { limit: "Enter an amount in birr, like 200 or 200.50" } };
  }
  return { body: { discountLimit, methods: changedMethods(draft, saved), version } };
}

export interface ProviderChoice {
  value: PaymentProvider | null;
  label: string;
}

/** None, those switched on, and the saved one even when it is switched off. */
export function providerChoices(
  saved: PaymentProvider | null,
  available: readonly PaymentProvider[],
): ProviderChoice[] {
  return [
    { value: null, label: "No provider" },
    ...available.map((value) => ({ value, label: PROVIDER_LABEL[value] })),
    ...(saved && !available.includes(saved)
      ? [{ value: saved, label: `${PROVIDER_LABEL[saved]}, switched off` }]
      : []),
  ];
}

/** What a new charge by the method does now, as saved (EPIC-04/D12). */
export const resolvedText = (resolved: PaymentProvider | null): string =>
  resolved
    ? `New charges use now: ${PROVIDER_LABEL[resolved]}`
    : "No provider now: staff enter it by hand only";

/**
 * Why a save was refused. The API names a method by its place in what was
 * sent (`methods.0.provider`).
 */
export function settingsRefusalOf(
  error: unknown,
  sent: SettingsUpdate | undefined,
): Refusal & { problems: SettingsProblems } {
  const refusal = refusalOf(error, {
    changedElsewhere:
      "Someone else changed the settings meanwhile, so yours were not saved. These are the new ones.",
    notFound: "The settings can't be found. Reload the page.",
  });
  const problems: SettingsProblems = {};
  for (const [field, text] of Object.entries(refusal.fields)) {
    if (field === "discountLimit") problems.limit = text;
    const method = sent?.methods[Number(/^methods\.(\d+)\./.exec(field)?.[1])]?.method;
    if (method) problems[method] = text;
  }
  return { ...refusal, problems };
}
