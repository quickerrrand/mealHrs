import type { Metadata } from "next";
import { LegalPage } from "../legal-page";

export const metadata: Metadata = { title: "Refunds and cancellations" };

export default function RefundsPage() {
  return (
    <LegalPage title="Refunds and cancellations">
      <h2>Summary of how it works today</h2>
      <ul>
        <li>If a kitchen rejects your paid order, the order is cancelled and a refund is started to your original payment method through Paystack.</li>
        <li>Your order page shows the refund status confirmed by the payment provider. A pending refund is never shown as completed.</li>
        <li>Cancellation and refund terms for Meal Drop pre-orders, including after the cutoff, are pending legal review and are not final.</li>
        <li>If a payment fails, you are not charged for the order. Don&apos;t pay again while a payment is still being confirmed.</li>
      </ul>
    </LegalPage>
  );
}
