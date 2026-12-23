import { VendorContentView } from "@/features/vendor/operations/vendor-content-view";
import { loadVendorDashboard } from "@/features/vendor/vendor-data";
import { repositories, usesHttpApi } from "@/lib/repositories";

export default async function VendorContentPage() {
  const data = await loadVendorDashboard();
  // HTTP mode edits stored posts; mock mode keeps the labelled local preview (nothing is saved).
  const saved = usesHttpApi ? await repositories.posts.listVendorPosts() : null;
  if (saved && !saved.ok) throw new Error(saved.error.message);
  return (
    <VendorContentView
      contentDrafts={data.contentDrafts}
      menu={data.menu}
      mealDrops={data.mealDrops}
      posts={data.posts}
      postInsights={data.postInsights}
      httpMode={usesHttpApi}
      initialSavedPosts={saved?.data ?? []}
      now={new Date().toISOString()}
    />
  );
}
