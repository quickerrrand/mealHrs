"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { addCartItem, isCompatibleCart, useCartStore, type CartIdentity, type CartLine } from "./cart-store";

type PendingAdd = Readonly<{ identity: CartIdentity; item: CartLine; maxQuantity: number | undefined }>;

/**
 * Add-to-order with an explicit replace-cart confirmation (H-21) and a polite live announcement (M-15).
 * Render `ui` once inside the component that calls `add`.
 */
export function useAddToCart() {
  const [pending, setPending] = useState<PendingAdd | null>(null);
  const [announcement, setAnnouncement] = useState("");

  const commit = ({ identity, item, maxQuantity }: PendingAdd) => {
    addCartItem(identity, item, maxQuantity);
    setAnnouncement(`${item.name} added to your order.`);
  };

  const add = (identity: CartIdentity, item: CartLine, maxQuantity?: number) => {
    const request = { identity, item, maxQuantity };
    if (isCompatibleCart(useCartStore.getState().cart, identity)) commit(request);
    else setPending(request);
  };

  const ui = (
    <>
      <p className="sr-only" aria-live="polite">{announcement}</p>
      <Dialog.Root open={pending !== null} onOpenChange={(open) => { if (!open) setPending(null); }}>
        <Dialog.Portal>
          <Dialog.Overlay className="shell-dialog-overlay" />
          <Dialog.Content className="shell-dialog">
            <div className="shell-dialog-head">
              <div>
                <Dialog.Title>Start a new order?</Dialog.Title>
                <Dialog.Description>
                  Your order has meals from another kitchen or another ordering mode. Each order is checked out separately, so adding this meal replaces your current order.
                </Dialog.Description>
              </div>
            </div>
            <div className="commerce-stack" style={{ marginTop: 18 }}>
              <Button type="button" onClick={() => { if (pending) commit(pending); setPending(null); }}>Replace order</Button>
              <Dialog.Close asChild><Button type="button" variant="secondary">Keep current order</Button></Dialog.Close>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );

  return { add, ui };
}
