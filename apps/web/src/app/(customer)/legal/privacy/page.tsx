import type { Metadata } from "next";
import { LegalPage } from "../legal-page";

export const metadata: Metadata = { title: "Privacy notice" };

export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy notice">
      <h2>What we collect</h2>
      <ul>
        <li>Your name and phone number, used to sign you in with a one-time code.</li>
        <li>Your delivery address and delivery notes, shared with the kitchen fulfilling your order.</li>
        <li>Your order history: what you ordered, from which kitchen, totals and status.</li>
      </ul>
      <h2>Payments</h2>
      <p>Card, transfer and USSD payments are processed by Paystack on Paystack&apos;s hosted checkout. MealHrs does not receive or store your card details.</p>
      <h2>Cookies and device storage</h2>
      <ul>
        <li>A sign-in session cookie (<code>mh_session</code>), needed to keep you signed in.</li>
        <li>A delivery-area cookie that remembers the area you chose.</li>
        <li>Your basket and the Reduce motion setting are kept in this browser&apos;s local storage.</li>
      </ul>
      <p>These are functional only. MealHrs does not use advertising or analytics cookies today.</p>
      <h2>Your rights</h2>
      <p>Downloading or deleting your data from the app is not available yet. Use the contact below for requests.</p>
    </LegalPage>
  );
}
