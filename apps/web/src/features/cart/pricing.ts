import type { StoredCart } from "./cart-store";

/** Display-only food estimate for the cart page. Checkout shows the server quote instead. */
export function cartSubtotal(cart: Pick<StoredCart, "items">): number {
  return cart.items.reduce((total, item) => {
    const options = item.selectedOptions.reduce((sum, option) => sum + option.priceDelta.amount, 0);
    return total + (item.unitPrice.amount + options) * item.quantity;
  }, 0);
}
