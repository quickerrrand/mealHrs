import type { MealListing } from "@mealhrs/contracts";
import { MealCard } from "./meal-card";
import styles from "./discovery.module.css";

export function PreviewCategoryMeals({ category, now, seed }: Readonly<{ category: string; now: string; seed: readonly MealListing[] }>) {
  const meals = seed.filter((item) => item.dish.category === category);
  if (!meals.length) return <div className={styles.empty} style={{ marginTop: 20 }}><div><h2>No meals in this category yet</h2><p>Check another category or return later.</p></div></div>;
  return <div className={styles.dishGrid} style={{ marginTop: 20 }}>{meals.map((item) => <MealCard key={item.offer.id} {...item} now={now} />)}</div>;
}
