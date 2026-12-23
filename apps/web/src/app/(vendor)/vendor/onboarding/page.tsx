import { OnboardingView } from "@/features/vendor/onboarding/onboarding-view";
import { loadVendorDashboard } from "@/features/vendor/vendor-data";

export default async function VendorOnboardingPage() {
  const data = await loadVendorDashboard();
  return <OnboardingView snapshot={data}/>;
}
