import { setHoursAction, updateStorefrontAction } from "@/features/vendor/catalog-actions";
import { CatalogStorefrontView } from "@/features/vendor/catalog/catalog-settings-views";
import { StorefrontView } from "@/features/vendor/insights/vendor-insights";
import { loadVendorCatalog, loadVendorDashboard } from "@/features/vendor/vendor-data";
import { usesHttpApi } from "@/lib/repositories";

export default async function StorefrontPage() {
  if (usesHttpApi) {
    const catalog = await loadVendorCatalog();
    return (
      <CatalogStorefrontView storefront={catalog.storefront} hours={catalog.hours} onSaveStorefront={updateStorefrontAction} onSaveHours={setHoursAction} />
    );
  }
  // Mock mode: the local frontend preview (nothing is saved).
  const data = await loadVendorDashboard();
  return <StorefrontView storefront={data.storefront} />;
}
