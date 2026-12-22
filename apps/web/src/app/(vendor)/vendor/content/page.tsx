import { VendorContentView } from "@/features/vendor/operations/vendor-content-view";
import { repositories } from "@/lib/repositories";
import { notFound } from "next/navigation";

export default async function VendorContentPage() {
  const result = await repositories.vendor.getDashboard();
  if (!result.ok) notFound();
  return (
    <VendorContentView
      contentDrafts={result.data.contentDrafts}
      menu={result.data.menu}
      mealDrops={result.data.mealDrops}
      posts={result.data.posts}
      postInsights={result.data.postInsights}
      httpMode={process.env.USE_HTTP_API === "true" || process.env.NEXT_PUBLIC_USE_HTTP_API === "true"}
      now={new Date().toISOString()}
    />
  );
}
