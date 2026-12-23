import { VendorVerificationView } from "@/features/vendor/insights/vendor-verification-view";
import { loadVendorDashboard } from "@/features/vendor/vendor-data";

export default async function VendorVerificationPage() {
  const data = await loadVendorDashboard();
  return (
    <VendorVerificationView
      verification={data.verification}
      payoutAccount={data.payoutAccount}
    />
  );
}
