import type { Metadata } from "next";
import { LegalPage } from "../legal-page";

export const metadata: Metadata = { title: "Terms" };

export default function TermsPage() {
  return (
    <LegalPage title="Terms">
      <h2>How MealHrs works today</h2>
      <ul>
        <li>Meals are prepared and delivered (or handed over for pickup) by independent kitchens, not by MealHrs.</li>
        <li>Prices, fees and availability are confirmed by MealHrs when you check out; the amount shown before you pay is the amount charged.</li>
        <li>Immediate orders and Meal Drop pre-orders are checked out separately. Pre-orders close at the cutoff shown on the drop.</li>
        <li>Payments are processed by Paystack.</li>
      </ul>
    </LegalPage>
  );
}
