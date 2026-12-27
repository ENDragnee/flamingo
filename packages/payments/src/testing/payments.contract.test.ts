import { describePaymentProviderContract } from "./contract";
import { createFakePaymentProvider, type FakePaymentProviderOptions } from "./fake-provider";

function fake(options: FakePaymentProviderOptions) {
  return () => {
    const { provider, control } = createFakePaymentProvider(options);
    return {
      provider,
      method: "wallet",
      complete: control.complete,
      signedWebhook: control.signedWebhook,
      otp: options.otpMethod ? { method: options.otpMethod, validCode: control.otpCode } : null,
      simulateOutage: () => control.setUnavailable(true),
    };
  };
}

// Three shapes cover every capability branch: each non-otp action kind, and
// otp, closing and the method list both supported and unsupported.
describePaymentProviderContract("fake (ussd_push only)", fake({ actionKind: "ussd_push" }));
describePaymentProviderContract(
  "fake (payment_code, otp, close, methods)",
  fake({
    actionKind: "payment_code",
    otpMethod: "otp-wallet",
    otpCode: "4821",
    closeCheckout: true,
    methods: [
      { code: "wallet", displayName: "Wallet", type: "mobile_money" },
      { code: "otp-wallet", displayName: "Code wallet", type: "bank" },
    ],
  }),
);
describePaymentProviderContract("fake (redirect)", fake({ actionKind: "redirect" }));
