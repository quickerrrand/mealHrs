import { SettingsView } from "@/features/vendor/insights/vendor-insights";
import { loadVendorDashboard } from "@/features/vendor/vendor-data";

export default async function SettingsPage() {
  const data = await loadVendorDashboard();
  return (
    <SettingsView
      settings={data.settings}
      operatingSchedule={data.operatingSchedule}
      teamMembers={data.teamMembers}
      payoutAccount={data.payoutAccount}
    />
  );
}
