"use client";

import type { Cart, CartItem, MealDropId } from "@mealhrs/domain";
import { create } from "zustand";
import { persist } from "zustand/middleware";

/** A cart line plus the option ids the server needs to reprice it. */
export type CartLine = CartItem & Readonly<{ optionIds?: readonly string[]; maxQuantity?: number }>;

/** Device-local basket. Prices here are display estimates only; the server quote decides what is charged. */
export type StoredCart = Readonly<{
  vendorId: Cart["vendorId"];
  orderingMode: Cart["orderingMode"];
  mealDropId?: MealDropId;
  items: readonly CartLine[];
}>;

export type CartIdentity = Pick<StoredCart, "vendorId" | "orderingMode" | "mealDropId">;

/** Idempotency key for one checkout attempt; reused while the checkout input is unchanged (retries, reloads). */
type CheckoutAttempt = Readonly<{ fingerprint: string; key: string }>;

type CartState = {
  cart: StoredCart | null;
  checkoutAttempt: CheckoutAttempt | null;
  addItem: (identity: CartIdentity, item: CartLine, maxQuantity?: number) => void;
  setQuantity: (itemId: string, quantity: number, maxQuantity?: number) => void;
  removeItem: (itemId: string) => void;
  checkoutKeyFor: (fingerprint: string) => string;
  clear: () => void;
};

export const isCompatibleCart = (cart: StoredCart | null, identity: CartIdentity) =>
  !cart?.items.length ||
  (cart.vendorId === identity.vendorId && cart.orderingMode === identity.orderingMode && cart.mealDropId === identity.mealDropId);

const clamp = (quantity: number, maxQuantity = Number.POSITIVE_INFINITY) => Math.max(1, Math.min(maxQuantity, quantity));

export const useCartStore = create<CartState>()(persist((set, get) => ({
  cart: null,
  checkoutAttempt: null,
  addItem: (identity, item, maxQuantity) => set((state) => {
    const items = isCompatibleCart(state.cart, identity) ? [...(state.cart?.items ?? [])] : [];
    const index = items.findIndex((candidate) => candidate.id === item.id);
    if (index >= 0) items[index] = { ...items[index]!, quantity: clamp(items[index]!.quantity + item.quantity, maxQuantity) };
    else items.push({ ...item, quantity: clamp(item.quantity, maxQuantity) });
    const { mealDropId, ...rest } = identity;
    return { cart: { ...rest, ...(mealDropId ? { mealDropId } : {}), items } };
  }),
  setQuantity: (itemId, quantity, maxQuantity) => set((state) => state.cart ? ({ cart: { ...state.cart, items: state.cart.items.map((item) => item.id === itemId ? { ...item, quantity: clamp(quantity, maxQuantity) } : item) } }) : state),
  removeItem: (itemId) => set((state) => {
    if (!state.cart) return state;
    const items = state.cart.items.filter((item) => item.id !== itemId);
    return { cart: items.length ? { ...state.cart, items } : null };
  }),
  checkoutKeyFor: (fingerprint) => {
    const current = get().checkoutAttempt;
    if (current?.fingerprint === fingerprint) return current.key;
    const key = crypto.randomUUID();
    set({ checkoutAttempt: { fingerprint, key } });
    return key;
  },
  clear: () => set({ cart: null, checkoutAttempt: null }),
}), {
  name: "mealhrs-cart",
  // v2 drops pre-quote carts (no option ids) and the old client-priced payment preview.
  version: 2,
  migrate: () => ({ cart: null, checkoutAttempt: null }),
  partialize: (state) => ({ cart: state.cart, checkoutAttempt: state.checkoutAttempt }),
}));

/** Adds to the basket, replacing an incompatible one. Callers confirm replacement first (see useAddToCart). */
export const addCartItem = (identity: CartIdentity, item: CartLine, maxQuantity?: number) => useCartStore.getState().addItem(identity, item, maxQuantity);
