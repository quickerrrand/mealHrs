import type { Metadata } from "next";
import { paymentSimulatorEnabled } from "@/features/checkout/quote-input";
import { PaymentResultView } from "@/features/payments/payment-result-view";
import { requireRole } from "@/lib/session";

export const metadata: Metadata = { title: "Payment" };

export default async function PaymentResultPage({
  searchParams,
}: Readonly<{ searchParams: Promise<{ reference?: string; trxref?: string; simulated?: string }> }>) {
  await requireRole("customer", "vendor", "admin");
  const { reference, trxref, simulated } = await searchParams;
  return (
    <PaymentResultView
      reference={reference || trxref || undefined}
      simulatorControls={simulated === "1" && paymentSimulatorEnabled()}
    />
  );
}
