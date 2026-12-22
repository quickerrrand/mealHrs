import { transitionVendorOrderAction } from "@/features/vendor/actions";
import { VendorOrdersView } from "@/features/vendor/operations/vendor-orders-view";
import { loadVendorDashboard } from "@/features/vendor/vendor-data";
import { usesHttpApi } from "@/lib/repositories";

export default async function VendorOrdersPage() {
  const data = await loadVendorDashboard();
  return (
    <VendorOrdersView
      immediateOrders={data.immediateOrders}
      mealDropOrders={data.mealDropOrders}
      onTransition={usesHttpApi ? transitionVendorOrderAction : undefined}
    />
  );
}
