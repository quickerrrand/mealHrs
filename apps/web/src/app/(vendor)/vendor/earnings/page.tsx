import { EarningsView } from "@/features/vendor/insights/vendor-insights";
import { loadVendorDashboard } from "@/features/vendor/vendor-data";

export default async function EarningsPage() {
  const data = await loadVendorDashboard();
  return (
    <EarningsView
      earnings={data.earnings}
      transactions={data.transactions}
      payoutAccount={data.payoutAccount}
    />
  );
}
