"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import type { ReactNode } from "react";

/** Radix dialog for admin views: Escape, focus trap and focus return come from Radix (M-14). */
export function AdminDialog({
  children,
  description,
  onClose,
  open,
  title,
}: Readonly<{ children: ReactNode; description?: string; onClose: () => void; open: boolean; title: string }>) {
  return (
    <Dialog.Root open={open} onOpenChange={(next) => !next && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="shell-dialog-overlay" />
        <Dialog.Content className="shell-dialog" style={{ width: "min(560px, calc(100% - 28px))" }}>
          <div className="shell-dialog-head" style={{ marginBottom: 16 }}>
            <div>
              <Dialog.Title>{title}</Dialog.Title>
              <Dialog.Description className={description ? undefined : "sr-only"}>{description ?? title}</Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <button type="button" className="icon-button" aria-label="Close dialog">
                <X aria-hidden="true" size={18} />
              </button>
            </Dialog.Close>
          </div>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
