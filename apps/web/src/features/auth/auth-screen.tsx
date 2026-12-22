"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Logo } from "@/components/ui/logo";
import styles from "@/features/account/account.module.css";
import { requestOtpAction, verifyOtpAction } from "./actions";

export function AuthScreen({ next, previewMode = false }: Readonly<{ next?: string | undefined; previewMode?: boolean }>) {
  const [mode, setMode] = useState<"signin" | "create">("signin");
  const [step, setStep] = useState<"phone" | "code">("phone");
  const [phoneInput, setPhoneInput] = useState("");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [devCode, setDevCode] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [submitError, setSubmitError] = useState("");
  const [pending, setPending] = useState(false);

  const changeMode = (nextMode: "signin" | "create") => {
    setMode(nextMode);
    setStep("phone");
    setCode("");
    setDevCode(null);
    setMessage("");
    setSubmitError("");
  };

  const sendCode = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setPending(true);
    setSubmitError("");
    const result = await requestOtpAction(phoneInput);
    setPending(false);
    if (!result.ok) { setSubmitError(result.message); return; }
    setPhone(result.phone);
    setDevCode(result.devCode ?? null);
    setStep("code");
    setMessage(`We sent a 6-digit code to ${result.phone}.`);
  };

  const verify = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setPending(true);
    setSubmitError("");
    // On success the action sets the session cookie and redirects; only failures return here.
    const result = await verifyOtpAction({ phone, code, ...(mode === "create" ? { name } : {}), ...(next ? { next } : {}) });
    setPending(false);
    if (result && !result.ok) setSubmitError(result.message);
  };

  return (
    <div className={styles.accountHero}>
      <section className={styles.authMedia} aria-label="MealHrs food discovery">
        <div className={styles.authMediaCopy}>
          <p className={styles.eyebrow} style={{ color: "#fff" }}>Food worth finding</p>
          <p className={styles.authPromise}>Follow kitchens you love. Order when it matters.</p>
          <p>From meals available now to Sunday drops planned ahead.</p>
        </div>
      </section>
      <section className={styles.authPanel}>
        <div className={styles.authBox}>
          <Logo className={styles.authBrand ?? ""} />
          <div className={styles.authTabs} role="group" aria-label="Account mode">
            <button type="button" aria-pressed={mode === "signin"} onClick={() => changeMode("signin")}>Sign in</button>
            <button type="button" aria-pressed={mode === "create"} onClick={() => changeMode("create")}>Create account</button>
          </div>
          <h1>{mode === "signin" ? "Welcome back" : "Create your account"}</h1>
          <p className={styles.intro}>{mode === "signin" ? "Sign in with your phone number to order, follow kitchens and keep your saved meals together." : "Use your phone number to save meals, follow kitchens and keep every order in one place."}</p>
          {submitError ? <div className={styles.warning} role="alert" tabIndex={-1}>{submitError}</div> : null}
          {step === "phone" ? (
            <form className={styles.formStack} onSubmit={sendCode} noValidate>
              <label className={styles.field}>
                <span>Phone number</span>
                <input className={styles.input} type="tel" inputMode="tel" autoComplete="tel" placeholder="0803 123 4567" value={phoneInput} onChange={(event) => setPhoneInput(event.target.value)} aria-describedby="phone-hint" required />
                <small className={styles.hint} id="phone-hint">We&apos;ll text you a 6-digit code. Standard SMS rates may apply.</small>
              </label>
              <Button block type="submit" disabled={pending || !phoneInput.trim()}>{pending ? "Sending code…" : "Send code"}</Button>
            </form>
          ) : (
            <form className={styles.formStack} onSubmit={verify} noValidate>
              {mode === "create" ? (
                <label className={styles.field}>
                  <span>Your name</span>
                  <input className={styles.input} type="text" autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} maxLength={80} />
                </label>
              ) : null}
              <label className={styles.field}>
                <span>6-digit code</span>
                <input className={styles.input} type="text" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, ""))} aria-describedby="code-hint" required />
                <small className={styles.hint} id="code-hint">Sent to {phone}. The code expires after 10 minutes.</small>
              </label>
              {devCode ? <p className={styles.simulation}>Development code: {devCode} (shown only by a non-production API).</p> : null}
              <Button block type="submit" disabled={pending || code.length !== 6}>{pending ? "Checking…" : mode === "signin" ? "Sign in" : "Create account"}</Button>
              <Button block variant="ghost" type="button" onClick={() => { setStep("phone"); setCode(""); setDevCode(null); setMessage(""); }}>Use a different number</Button>
            </form>
          )}
          <div className={styles.live} role="status" aria-live="polite">{message}</div>
          <p className={styles.legal}>
            By continuing, you agree to the MealHrs <Link href="/legal/terms">terms</Link> and acknowledge the <Link href="/legal/privacy">privacy notice</Link>.
          </p>
          {previewMode ? <p className={styles.simulation}>Preview mode: no SMS is sent and the code is 000000.</p> : null}
        </div>
      </section>
    </div>
  );
}
