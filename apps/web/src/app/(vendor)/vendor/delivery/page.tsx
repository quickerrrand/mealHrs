import { replaceZonesAction } from "@/features/vendor/catalog-actions";
import { CatalogZonesView } from "@/features/vendor/catalog/catalog-settings-views";
import { DeliveryView } from "@/features/vendor/insights/vendor-insights";
import { loadVendorCatalog, loadVendorDashboard } from "@/features/vendor/vendor-data";
import { repositories, usesHttpApi } from "@/lib/repositories";

export default async function DeliveryPage() {
  const areasResult = await repositories.delivery.getAreas();
  const areas = areasResult.ok ? areasResult.data : [];
  if (usesHttpApi) {
    const catalog = await loadVendorCatalog();
    return <CatalogZonesView zones={catalog.zones} areas={areas} onSave={replaceZonesAction} />;
  }
  // Mock mode: the local frontend preview (nothing is saved).
  const data = await loadVendorDashboard();
  return <DeliveryView zones={data.deliveryZones} pickupSettings={data.pickupSettings} availableAreas={areas} />;
}
