import { VendorPayoutsView } from "@/features/vendor/payouts/vendor-payouts-view";
import { repositories } from "@/lib/repositories";

export default async function VendorPayoutsPage() {
  const [balance, payouts] = await Promise.all([repositories.vendor.getBalance(), repositories.vendor.getPayouts()]);
  if (!balance.ok && balance.error.apiCode === "feature_disabled") return <VendorPayoutsView data={null} />;
  if (!balance.ok) throw new Error(balance.error.message);
  if (!payouts.ok) throw new Error(payouts.error.message);
  return <VendorPayoutsView data={{ balance: balance.data, payouts: payouts.data }} />;
}
