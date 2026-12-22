"use client";

import * as Dialog from "@radix-ui/react-dialog";
import type { AuthUser } from "@mealhrs/contracts";
import type { CustomerProfile } from "@mealhrs/domain";
import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { signOutAction } from "@/features/auth/actions";
import styles from "@/features/account/account.module.css";
import { readMotionPreference, setMotionPreference, subscribeMotionPreference } from "./motion-preference";
import { ProfileForm } from "./profile-form";

function PreferenceSwitch({ checked, disabled = false, id, label, onChange }: Readonly<{ checked: boolean; disabled?: boolean; id: string; label: string; onChange?: () => void }>) {
  return (
    <label className={styles.switch}>
      <span className={styles.visuallyHidden}>{label}</span>
      <input id={id} type="checkbox" checked={checked} disabled={disabled} onChange={onChange ?? (() => undefined)} />
      <span aria-hidden="true" />
    </label>
  );
}

/** Rows for features without a backend are disabled and say so (H-24, M-7). */
function UnavailableRow({ title, detail, danger = false }: Readonly<{ title: string; detail: string; danger?: boolean }>) {
  return <button className={`${styles.settingRow} ${danger ? styles.danger : ""}`} type="button" disabled aria-disabled="true"><div><strong>{title}</strong><small>{detail} · Not available yet</small></div><ChevronRight aria-hidden="true" size={17} /></button>;
}

export function SettingsScreen({ user, profile, previewMode = false }: Readonly<{ user: AuthUser; profile: CustomerProfile | null; previewMode?: boolean }>) {
  const reduceMotion = useSyncExternalStore(subscribeMotionPreference, readMotionPreference, () => false);
  const [message, setMessage] = useState("");

  const toggleMotion = () => {
    const next = !reduceMotion;
    setMotionPreference(next);
    setMessage(`Reduce motion ${next ? "on" : "off"} on this device.`);
  };

  return (
    <div className="page page--narrow">
      <div className="page-head">
        <div><p className={styles.eyebrow}>Account</p><h1>Settings</h1><p>Choose how MealHrs communicates with you and supports your experience.</p></div>
      </div>
      <div className="stack-lg">
        <section className={`surface-section ${styles.settingsGroup}`} aria-labelledby="profile-settings-title">
          <h2 id="profile-settings-title">Profile and security</h2>
          <ProfileForm initialName={user.name} initialEmail={profile?.email ?? null} previewMode={previewMode} />
          <div className={styles.settingRow}><div><strong>Sign-in phone</strong><small>{user.phone ?? (previewMode ? "Preview account · no phone on file" : "Not set")}</small></div><Button size="sm" variant="secondary" disabled>Change</Button></div>
          <p className={styles.small}>Changing your sign-in phone is not available yet.</p>
        </section>
        <section className={`surface-section ${styles.settingsGroup}`} aria-labelledby="notification-settings-title">
          <h2 id="notification-settings-title">Notifications</h2>
          <div className={styles.settingRow}><div><strong>Order updates</strong><small>Payment, preparation and delivery events · Not available yet</small></div><PreferenceSwitch checked={false} disabled id="order-updates" label="Order updates (not available yet)" /></div>
          <div className={styles.settingRow}><div><strong>Pre-order reminders</strong><small>Upcoming cutoffs from followed kitchens · Not available yet</small></div><PreferenceSwitch checked={false} disabled id="drop-reminders" label="Pre-order reminders (not available yet)" /></div>
        </section>
        <section className={`surface-section ${styles.settingsGroup}`} aria-labelledby="accessibility-settings-title">
          <h2 id="accessibility-settings-title">Accessibility and data</h2>
          <div className={styles.settingRow}><div><strong>Reduce motion</strong><small>Stops video autoplay and non-essential transitions on this device</small></div><PreferenceSwitch checked={reduceMotion} id="reduce-motion" label="Reduce motion" onChange={toggleMotion} /></div>
          <UnavailableRow title="Download my information" detail="A copy of your account and order data" />
          <UnavailableRow title="Privacy choices" detail="Personalization and data preferences" />
          <Link className={styles.settingRow} href="/legal/privacy"><div><strong>Privacy notice</strong><small>What we collect and why</small></div><ChevronRight aria-hidden="true" size={17} /></Link>
        </section>
        <section className={`surface-section ${styles.settingsGroup}`} aria-labelledby="account-actions-title">
          <h2 id="account-actions-title">Account actions</h2>
          <Dialog.Root>
            <Dialog.Trigger asChild><button className={`${styles.settingRow} ${styles.danger}`} type="button"><div><strong>Sign out</strong><small>End your session on this device</small></div><ChevronRight aria-hidden="true" size={17} /></button></Dialog.Trigger>
            <Dialog.Portal>
              <Dialog.Overlay className={styles.dialogOverlay} />
              <Dialog.Content className={styles.confirmDialog} role="dialog" aria-modal="true" aria-describedby="settings-signout-description">
                <Dialog.Title>Sign out of MealHrs?</Dialog.Title>
                <Dialog.Description id="settings-signout-description">You will need a new code to sign in again on this device.</Dialog.Description>
                <form className={styles.dialogActions} action={signOutAction}><Dialog.Close asChild><Button type="button" variant="secondary">Cancel</Button></Dialog.Close><Button type="submit" variant="danger">Sign out</Button></form>
              </Dialog.Content>
            </Dialog.Portal>
          </Dialog.Root>
          <UnavailableRow danger title="Delete account" detail="Requires identity confirmation and the retention policy" />
        </section>
      </div>
      <div className={styles.statusText} role="status" aria-live="polite">{message}</div>
    </div>
  );
}
