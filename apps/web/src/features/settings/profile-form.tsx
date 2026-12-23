"use client";

import type { CustomerProfile } from "@mealhrs/domain";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import styles from "@/features/account/account.module.css";
import { updateProfileAction } from "@/features/account/actions";

/** PATCH /v1/account/profile. Success is shown only after the API returns the saved profile. */
export function ProfileForm({ initialName, initialEmail, previewMode = false }: Readonly<{ initialName: string; initialEmail: string | null; previewMode?: boolean }>) {
  const [name, setName] = useState(initialName);
  const [email, setEmail] = useState(initialEmail ?? "");
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<Readonly<{ tone: "success" | "danger"; message: string }> | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setPending(true);
    setResult(null);
    try {
      const outcome = await updateProfileAction({ name: name.trim(), email: email.trim() ? email.trim() : null });
      if (outcome.ok) {
        const saved: CustomerProfile = outcome.data;
        setName(saved.name);
        setEmail(saved.email ?? "");
        setResult({ tone: "success", message: "Profile saved." });
      } else setResult({ tone: "danger", message: outcome.message });
    } catch {
      setResult({ tone: "danger", message: "We couldn't reach MealHrs. Your profile was not saved; try again." });
    } finally {
      setPending(false);
    }
  };

  return (
    <form className={styles.formStack} onSubmit={(event) => void submit(event)} noValidate aria-label="Edit profile">
      {previewMode ? <Notice tone="warning">Frontend preview: no API is connected, so saving will not change anything.</Notice> : null}
      <label className={styles.field}><span>Name</span><input className={styles.input} value={name} maxLength={80} autoComplete="name" onChange={(event) => setName(event.target.value)} /></label>
      <label className={styles.field}><span>Email (optional)</span><input className={styles.input} type="email" value={email} maxLength={200} autoComplete="email" aria-describedby="profile-email-hint" onChange={(event) => setEmail(event.target.value)} /><small id="profile-email-hint" className={styles.hint}>Used for receipts. Leave empty to remove it.</small></label>
      {result ? <Notice tone={result.tone}>{result.message}</Notice> : null}
      <Button type="submit" size="sm" disabled={pending}>{pending ? "Saving…" : "Save profile"}</Button>
    </form>
  );
}
