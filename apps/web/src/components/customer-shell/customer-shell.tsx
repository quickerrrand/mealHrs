"use client";

import { Bell, Flame, ShoppingBag } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { CustomerNavigation } from "./customer-navigation";
import { Logo } from "@/components/ui/logo";
import { ShellLocationDialog } from "./location-dialog";
import { useCartStore } from "@/features/cart/cart-store";

const immersivePaths = ["/discover", "/auth"];
const contextualPrefixes = ["/checkout", "/auth", "/orders/confirmation", "/support/disputes", "/dishes/", "/drops/"];

export function CustomerShell({ children, checkoutPause = null }: Readonly<{ children: ReactNode; checkoutPause?: string | null }>) {
  const pathname = usePathname();
  const cartCount = useCartStore((state) => state.cart?.items.reduce((sum, item) => sum + item.quantity, 0) ?? 0);
  const immersive = immersivePaths.includes(pathname);
  const contextual = contextualPrefixes.some((prefix) => pathname.startsWith(prefix));
  const isProfile = pathname === "/profile";
  const isAddresses = pathname === "/profile/addresses";
  const isSettings = pathname === "/profile/settings";

  // Server platform status (GET /v1/platform/status), never client-side admin preview state.
  const renderBanner = () => checkoutPause === null ? null : (
    <aside role="status" style={{ background: "#991b1b", color: "#fff", padding: "8px 16px", textAlign: "center", fontSize: "0.74rem", fontWeight: 500, display: "flex", alignItems: "center", justifyContent: "center", gap: 8, zIndex: 100 }}>
      <Flame size={15} aria-hidden="true" />
      <span><strong>Checkout is paused:</strong> {checkoutPause || "New orders are temporarily unavailable."}</span>
    </aside>
  );

  if (immersive) {
    return (
      <>
        {renderBanner()}
        <main id="main-content">{children}</main>
      </>
    );
  }

  return (
    <>
      <a className="skip-link" href="#main-content">Skip to content</a>
      {renderBanner()}
      <header className="site-header">
        <div className="header-inner">
          <Logo />
          <CustomerNavigation />
          <div className="header-actions">
            {isAddresses || isSettings ? (
              <Link className="button button--secondary button--sm" href="/profile">
                {isSettings ? "Done" : "Back to profile"}
              </Link>
            ) : (
              <>
                <ShellLocationDialog />
                <Link className="icon-button" href="/notifications" aria-label="Notifications">
                  <Bell aria-hidden="true" />
                </Link>
                {!isProfile ? (
                  <Link className="icon-button icon-button--cart" href="/cart" aria-label={`Cart with ${cartCount} item${cartCount === 1 ? "" : "s"}`}>
                    <ShoppingBag aria-hidden="true" />
                    {cartCount > 0 ? <span aria-hidden="true">{cartCount}</span> : null}
                  </Link>
                ) : null}
              </>
            )}
          </div>
        </div>
      </header>
      <main id="main-content">{children}</main>
      <footer className="site-footer">
        <nav aria-label="Legal">
          <Link href="/legal/privacy">Privacy</Link>
          <Link href="/legal/terms">Terms</Link>
          <Link href="/legal/refunds">Refunds and cancellations</Link>
        </nav>
      </footer>
      {!contextual ? <CustomerNavigation compact /> : null}
    </>
  );
}
