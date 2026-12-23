import { CartView } from "@/features/cart/cart-view";
import { repositories } from "@/lib/repositories";

export default async function CartPage() {
  const mealsResult = await repositories.catalog.listMeals();
  if (!mealsResult.ok) throw new Error(mealsResult.error.message);
  const vendors = [...new Map(mealsResult.data.map((entry) => [entry.vendor.id, entry.vendor])).values()];
  return <CartView vendors={vendors} />;
}
