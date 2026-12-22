"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { emailSchema } from "@mealhrs/contracts";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Logo } from "@/components/ui/logo";
import { useCustomerContext, type SessionUser } from "@/lib/customer-context";
import styles from "@/features/account/account.module.css";

const schema = z.object({ name: z.string(), email: emailSchema, password: z.string().min(12, "Use at least 12 characters.") });
type FormValues = z.infer<typeof schema>;

function isSessionUser(value: unknown): value is SessionUser {
  if (!value || typeof value !== "object") return false;
  const user = value as Record<string, unknown>;
  return typeof user.id === "string" && typeof user.name === "string" && typeof user.email === "string" &&
    (user.role === "customer" || user.role === "vendor" || user.role === "admin");
}

export function AuthScreen() {
  const router = useRouter();
  const { pendingIntent, setPendingIntent, setSessionUser } = useCustomerContext();
  const [mode, setMode] = useState<"signin" | "create">("signin");
  const [message, setMessage] = useState("");
  const [submitError, setSubmitError] = useState("");
  const { formState: { errors, isSubmitting }, handleSubmit, register, reset } = useForm<FormValues>({
    defaultValues: { name: "", email: "", password: "" },
    resolver: zodResolver(schema),
  });

  const changeMode = (next: "signin" | "create") => {
    setMode(next);
    setMessage("");
    setSubmitError("");
    reset({ name: "", email: "", password: "" });
  };

  const onSubmit = handleSubmit(async ({ name, email, password }) => {
    setSubmitError("");
    setMessage("");
    if (mode === "create" && !name.trim()) { setSubmitError("Enter your name."); return; }
    try {
      const response = await fetch(`/api/auth/${mode === "signin" ? "login" : "register"}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(mode === "signin" ? { email, password } : { name: name.trim(), email, password }),
      });
      const body: unknown = await response.json();
      if (!response.ok) {
        const error = body && typeof body === "object" && "message" in body ? body.message : null;
        setSubmitError(typeof error === "string" ? error : "Could not complete your request. Please try again.");
        return;
      }
      const user = body && typeof body === "object" && "user" in body ? body.user : null;
      if (!isSessionUser(user)) throw new Error("Invalid session response");
      setSessionUser(user);
      const destination = pendingIntent?.startsWith("/") && !pendingIntent.startsWith("//") ? pendingIntent : user.role === "vendor" ? "/vendor" : "/profile";
      setPendingIntent(null);
      router.push(destination);
      router.refresh();
    } catch {
      setSubmitError("Authentication is temporarily unavailable. Please try again.");
    }
  });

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
          <p className={styles.intro}>{mode === "signin" ? "Sign in to order, follow kitchens and keep your saved meals together." : "Save meals, follow kitchens and keep every order in one place."}</p>
          <form className={styles.formStack} onSubmit={onSubmit} noValidate>
            {submitError ? <div className={styles.warning} role="alert">{submitError}</div> : null}
            {mode === "create" ? <label className={styles.field}>
              <span>Name</span>
              <input className={styles.input} type="text" autoComplete="name" aria-invalid={!!errors.name} {...register("name", { required: true })} />
              {errors.name ? <small className={styles.error}>Enter your name.</small> : null}
            </label> : null}
            <label className={styles.field}>
              <span>Email address</span>
              <input
                className={styles.input}
                type="email"
                autoComplete="email"
                placeholder="teni@example.com"
                aria-invalid={!!errors.email}
                {...register("email")}
              />
              {errors.email ? <small className={styles.error}>{errors.email.message}</small> : null}
            </label>
            <label className={styles.field}>
              <span>Password</span>
              <input className={styles.input} type="password" autoComplete={mode === "signin" ? "current-password" : "new-password"} aria-invalid={!!errors.password} {...register("password")} />
              {errors.password ? <small className={styles.error}>{errors.password.message}</small> : null}
            </label>
            <Button block type="submit" disabled={isSubmitting}>
              {isSubmitting ? "Please wait…" : mode === "signin" ? "Sign in" : "Create account"}
            </Button>
          </form>
          <div className={styles.live} role="status" aria-live="polite">{message}</div>
          <p className={styles.legal}>By continuing, you agree to MealHrs’ customer terms and privacy notice.</p>
        </div>
      </section>
    </div>
  );
}
