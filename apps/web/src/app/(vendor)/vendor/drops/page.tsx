import { createMealDropAction, updateMealDropAction } from "@/features/vendor/catalog-actions";
import { CatalogDropsView } from "@/features/vendor/catalog/catalog-drops-view";
import { VendorDropsView } from "@/features/vendor/operations/vendor-drops-view";
import { loadVendorCatalog, loadVendorDashboard } from "@/features/vendor/vendor-data";
import { usesHttpApi } from "@/lib/repositories";

export default async function VendorDropsPage() {
  if (usesHttpApi) {
    const catalog = await loadVendorCatalog();
    return <CatalogDropsView mealDrops={catalog.mealDrops} dishes={catalog.dishes} onCreate={createMealDropAction} onUpdate={updateMealDropAction} />;
  }
  // Mock mode: the local frontend preview (nothing is saved).
  const data = await loadVendorDashboard();
  return (
    <VendorDropsView
      mealDrops={data.mealDrops}
      menu={data.menu}
      deliveryZones={data.deliveryZones}
      now={new Date().toISOString()}
    />
  );
}
