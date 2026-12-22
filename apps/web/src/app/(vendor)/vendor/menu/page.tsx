import { archiveDishAction, createDishAction, updateDishAction } from "@/features/vendor/catalog-actions";
import { CatalogMenuView } from "@/features/vendor/catalog/catalog-menu-view";
import { VendorMenuView } from "@/features/vendor/operations/vendor-menu-view";
import { loadVendorCatalog, loadVendorDashboard } from "@/features/vendor/vendor-data";
import { usesHttpApi } from "@/lib/repositories";

export default async function VendorMenuPage() {
  if (usesHttpApi) {
    const catalog = await loadVendorCatalog();
    return <CatalogMenuView dishes={catalog.dishes} onCreate={createDishAction} onUpdate={updateDishAction} onArchive={archiveDishAction} />;
  }
  // Mock mode: the local frontend preview editor (nothing is saved).
  const data = await loadVendorDashboard();
  return <VendorMenuView menu={data.menu} operatingSchedule={data.operatingSchedule} />;
}
