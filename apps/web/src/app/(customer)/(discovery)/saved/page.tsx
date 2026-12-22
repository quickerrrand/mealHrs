import { repositories } from "@/lib/repositories";
import { loadAllMeals } from "@/features/discovery/load";
import { SavedContent } from "@/features/saved/saved-content";
import styles from "@/features/discovery/discovery.module.css";

export default async function SavedPage() {
  const [meals, vendorsResult, postsResult] = await Promise.all([
    loadAllMeals(),
    repositories.discovery.getFollowedVendors(),
    repositories.discovery.getSavedPosts(),
  ]);
  if (!vendorsResult.ok) throw new Error(vendorsResult.error.message);
  if (!postsResult.ok) throw new Error(postsResult.error.message);
  const vendors = vendorsResult.data;

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <p className={styles.eyebrow}>Your collection</p>
          <h1>Saved</h1>
          <p>Meals, drops and kitchens you want to come back to.</p>
        </div>
      </div>
      <SavedContent allMeals={meals} allVendors={vendors} savedPosts={postsResult.data} />
    </div>
  );
}
