import type { PaymentMethod, PaymentProvider } from "@waldo/api-client";

export const METHOD_LABEL: Readonly<Record<PaymentMethod, string>> = {
  cash: "Cash",
  card: "Card",
  telebirr: "Telebirr",
  cbe_birr: "CBE Birr",
  mpesa: "M-Pesa",
  room: "Room",
};

export const PROVIDER_LABEL: Readonly<Record<PaymentProvider, string>> = {
  chapa: "Chapa",
  yagoutpay: "YagoutPay",
  simulated: "Simulated (for testing)",
};
