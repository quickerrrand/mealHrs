import { VendorContentView } from "@/features/vendor/operations/vendor-content-view";
import { loadVendorDashboard } from "@/features/vendor/vendor-data";

export default async function VendorContentPage() {
  const data = await loadVendorDashboard();
  return (
    <VendorContentView
      contentDrafts={data.contentDrafts}
      menu={data.menu}
      posts={data.posts}
      postInsights={data.postInsights}
    />
  );
}
