"use client";

import * as Dialog from "@radix-ui/react-dialog";
import type { AuthUser } from "@mealhrs/contracts";
import type { Order } from "@mealhrs/domain";
import { Bell, Bookmark, CalendarDays, ChevronRight, FileText, Heart, HelpCircle, LogOut, MapPin, Settings, Store } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Status } from "@/components/ui/status";
import { signOutAction } from "@/features/auth/actions";
import { orderStatusLabel } from "@/features/orders/order-status";
import { useCustomerContext } from "@/lib/customer-context";
import styles from "./account.module.css";

const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join("") || "?";

export function ProfileScreen({ activeOrder, user, previewMode = false }: Readonly<{ activeOrder: Order | null; user: AuthUser; previewMode?: boolean }>) {
  const { isVendorCustomerView } = useCustomerContext();

  return (
    <div className="page">
      <div className="page-head">
        <div><p className={styles.eyebrow}>Your MealHrs</p><h1>Profile</h1></div>
        <Button asChild size="sm" variant="secondary"><Link href="/profile/settings">Settings</Link></Button>
      </div>
      <div className={styles.profileLayout}>
        <div className="stack-lg">
          <section className={`surface-section ${styles.profileIdentity}`}>
            <div className={styles.avatar} aria-hidden="true">{initials(user.name)}</div>
            <div><h2>{user.name || "Your account"}</h2><p>{user.phone ?? (previewMode ? "Preview account · no phone on file" : "No phone on file")}</p></div>
            <Button asChild className={styles.profileIdentityAction} size="sm" variant="secondary"><Link href="/profile/settings">Edit profile</Link></Button>
          </section>
          <section aria-labelledby="quick-access-title">
            <div className={styles.sectionTitle}><h2 id="quick-access-title">Quick access</h2></div>
            <div className={styles.shortcutGrid}>
              <Link className={styles.shortcut} href="/saved"><span><Bookmark aria-hidden="true" /></span>Saved meals</Link>
              <Link className={styles.shortcut} href="/following"><span><Heart aria-hidden="true" /></span>Following</Link>
              <Link className={styles.shortcut} href="/notifications"><span><Bell aria-hidden="true" /></span>Notifications</Link>
              <Link className={styles.shortcut} href="/profile/addresses"><span><MapPin aria-hidden="true" /></span>Addresses</Link>
              <Link className={styles.shortcut} href="/profile/weekly-plans"><span><CalendarDays aria-hidden="true" /></span>Weekly plans</Link>
            </div>
          </section>
          <section className="surface-section" aria-labelledby="account-links-title">
            <div className={styles.sectionTitle}><h2 id="account-links-title">Account</h2></div>
            <div className={styles.listLinks}>
              {isVendorCustomerView || user.role === "vendor" ? (
                <Link className={styles.listLink} href="/vendor"><span><Store aria-hidden="true" size={17} /></span>Vendor Dashboard<ChevronRight aria-hidden="true" size={17} /></Link>
              ) : null}
              <Link className={styles.listLink} href="/profile/settings"><span><Settings aria-hidden="true" size={17} /></span>Preferences and privacy<ChevronRight aria-hidden="true" size={17} /></Link>
              <Link className={styles.listLink} href="/support"><span><HelpCircle aria-hidden="true" size={17} /></span>Help and support<ChevronRight aria-hidden="true" size={17} /></Link>
              <Link className={styles.listLink} href="/legal/privacy"><span><FileText aria-hidden="true" size={17} /></span>Privacy, terms and refunds<ChevronRight aria-hidden="true" size={17} /></Link>
              <Dialog.Root>
                <Dialog.Trigger asChild><button className={`${styles.listLink} ${styles.danger}`} type="button"><span><LogOut aria-hidden="true" size={17} /></span>Sign out</button></Dialog.Trigger>
                <Dialog.Portal>
                  <Dialog.Overlay className={styles.dialogOverlay} />
                  <Dialog.Content className={styles.confirmDialog} role="dialog" aria-modal="true" aria-describedby="signout-description">
                    <Dialog.Title>Sign out of MealHrs?</Dialog.Title>
                    <Dialog.Description id="signout-description">{previewMode ? "Preview mode keeps a preview account signed in; this clears any session cookie on this device." : "You will need a new code to sign in again on this device."}</Dialog.Description>
                    <form className={styles.dialogActions} action={signOutAction}>
                      <Dialog.Close asChild><Button type="button" variant="secondary">Stay signed in</Button></Dialog.Close>
                      <Button type="submit" variant="danger">Sign out</Button>
                    </form>
                  </Dialog.Content>
                </Dialog.Portal>
              </Dialog.Root>
            </div>
          </section>
        </div>
        <aside className="stack" aria-label="Order and account summary">
          {activeOrder ? (
            <section className={styles.orderMini}>
              <div className="split"><Status>{orderStatusLabel(activeOrder)}</Status><span className={`${styles.small} ${styles.muted}`}>{activeOrder.reference}</span></div>
              <h3>{activeOrder.vendorName}</h3>
              <p className={styles.small}>Expected {activeOrder.fulfillmentWindow.toLowerCase()}</p>
              <Button asChild block size="sm" variant="secondary"><Link href={`/orders/${activeOrder.id}`}>Track order</Link></Button>
            </section>
          ) : null}
          <section className="surface-section">
            <div className={styles.sectionTitle}><h3>Orders</h3><Link href="/orders">View all</Link></div>
            <p className={styles.small} style={{ margin: 0 }}>{activeOrder ? `${activeOrder.vendorName} · ${activeOrder.reference}` : "No active orders right now."}</p>
          </section>
        </aside>
      </div>
    </div>
  );
}
