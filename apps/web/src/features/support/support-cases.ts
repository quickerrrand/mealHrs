import type { SupportCase } from "@mealhrs/contracts";

export const supportCategoryLabels: Readonly<Record<SupportCase["category"], string>> = {
  order_issue: "Order issue (missing, wrong or late)",
  delivery: "Delivery problem",
  payment: "Payment or refund",
  account: "Account or sign-in",
  other: "Something else",
};

export const supportResolutionLabels: Readonly<Record<NonNullable<SupportCase["resolution"]>, string>> = {
  refund_full: "Full refund",
  refund_partial: "Partial refund",
  no_refund: "No refund",
};
