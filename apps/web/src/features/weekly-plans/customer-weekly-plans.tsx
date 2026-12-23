"use client";

import { formatMoney, type WeeklyMealPlan, type WeeklyPlanRequest } from "@mealhrs/domain";
import Image from "next/image";
import Link from "next/link";
import { useState, useTransition, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Notice } from "@/components/ui/notice";
import { Status } from "@/components/ui/status";
import { useCustomerContext } from "@/lib/customer-context";
import { cancelWeeklyPlanRequestAction, requestWeeklyPlanAction } from "./actions";
import styles from "./weekly-plans.module.css";

export const dayNames = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;

/** Shown wherever a request appears: there is no payment path for weekly plans yet. */
export const PAYMENT_NOTE = "Payment: Not available yet. A request does not reserve a place, schedule meals or start any charge.";

const STATUS: Record<WeeklyPlanRequest["status"], { label: string; tone: "success" | "warning" | "neutral" | "danger" }> = {
  requested: { label: "Waiting for the kitchen", tone: "warning" },
  accepted: { label: "Accepted by the kitchen", tone: "success" },
  declined: { label: "Declined by the kitchen", tone: "danger" },
  cancelled: { label: "Cancelled", tone: "neutral" },
};

export function RequestStatus({ status }: Readonly<{ status: WeeklyPlanRequest["status"] }>) {
  return <Status tone={STATUS[status].tone}>{STATUS[status].label}</Status>;
}

export function WeeklyPlanCards({ plans }: Readonly<{ plans: readonly WeeklyMealPlan[] }>) {
  if (!plans.length) return null;
  return (
    <section className={styles.page} aria-labelledby="weekly-plans-title">
      <p className={styles.eyebrow}>Plan ahead</p>
      <h2 id="weekly-plans-title">Weekly Meal Plans</h2>
      <p className={styles.muted}>Meals this kitchen prepares on a weekly schedule.</p>
      <div className={styles.grid}>
        {plans.map((plan) => (
          <article className={styles.plan} key={plan.id}>
            <Image src={plan.imageUrl} alt="" width={84} height={76} />
            <div>
              <h3>{plan.name}</h3>
              <p className={styles.muted}>
                {plan.days.length} meal days · {formatMoney(plan.weeklyPrice)} per week
              </p>
              <Link href={`/weekly-plans/${plan.id}`}>View plan</Link>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

export function WeeklyPlanDetail({
  plan,
  dishes,
  viewer,
}: Readonly<{ plan: WeeklyMealPlan; dishes: Readonly<Record<string, string>>; viewer: "signed_out" | "customer" | "other" }>) {
  const { activeArea } = useCustomerContext();
  const [startWeek, setStartWeek] = useState("");
  const [fulfillmentMode, setFulfillmentMode] = useState<"delivery" | "pickup">(plan.fulfillmentModes[0] ?? "delivery");
  const [address, setAddress] = useState("");
  const [error, setError] = useState("");
  const [saved, setSaved] = useState<WeeklyPlanRequest | null>(null);
  const [pending, startTransition] = useTransition();

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    startTransition(async () => {
      const result = await requestWeeklyPlanAction(plan.id, {
        startWeek,
        fulfillmentMode,
        ...(fulfillmentMode === "delivery" ? { areaId: activeArea.id, deliveryAddress: address.trim() } : {}),
      });
      if (result.ok) setSaved(result.data);
      else setError(result.message);
    });
  };

  return (
    <main className={styles.page}>
      <Link href="/discover" className={`${styles.muted} ${styles.back}`}>
        Back to Discover
      </Link>
      <div className={styles.grid}>
        <div className={styles.card}>
          <Image className={styles.cover} src={plan.imageUrl} alt={plan.name} width={640} height={360} />
          <p className={styles.eyebrow}>Weekly Meal Plan</p>
          <h1>{plan.name}</h1>
          <p className={styles.muted}>{plan.description}</p>
          <p>
            <strong>{formatMoney(plan.weeklyPrice)} per week</strong>
          </p>
          <ul className={styles.details}>
            {plan.days.map((day) => (
              <li key={day.dayOfWeek}>
                <strong>{dayNames[day.dayOfWeek]}</strong> · {day.items.map((item) => `${item.portions}× ${dishes[item.dishId] ?? "Meal"}`).join(", ")} · {day.fulfillmentStart}–{day.fulfillmentEnd}
              </li>
            ))}
          </ul>
        </div>
        <div className={styles.card}>
          <h2>Request this plan</h2>
          <Notice tone="warning">{PAYMENT_NOTE}</Notice>
          {saved ? (
            <div className={styles.form}>
              <p role="status">
                Request sent for the week of {saved.startWeek}. The kitchen will accept or decline it.
              </p>
              <Button asChild>
                <Link href="/profile/weekly-plans">View my requests</Link>
              </Button>
            </div>
          ) : viewer === "signed_out" ? (
            <Button asChild>
              <Link href={`/auth?next=${encodeURIComponent(`/weekly-plans/${plan.id}`)}`}>Sign in to request</Link>
            </Button>
          ) : viewer === "other" ? (
            <p className={styles.muted}>Only customer accounts can request a weekly plan.</p>
          ) : (
            <form className={styles.form} onSubmit={submit}>
              <label className={styles.field}>
                Starting Monday
                <input type="date" required value={startWeek} onChange={(event) => setStartWeek(event.target.value)} />
              </label>
              <p className={styles.muted}>Choose a future Monday at least {plan.enrollmentCutoffHours} hours away (Lagos time).</p>
              <label className={styles.field}>
                Fulfilment
                <select value={fulfillmentMode} onChange={(event) => setFulfillmentMode(event.target.value === "pickup" ? "pickup" : "delivery")}>
                  {plan.fulfillmentModes.map((mode) => (
                    <option key={mode} value={mode}>
                      {mode === "delivery" ? "Delivery" : "Pickup"}
                    </option>
                  ))}
                </select>
              </label>
              {fulfillmentMode === "delivery" ? (
                <>
                  <p className={styles.muted}>Delivering to {activeArea.name}. The kitchen&apos;s delivery area is checked when you send the request.</p>
                  <label className={styles.field}>
                    Delivery address
                    <textarea required minLength={8} maxLength={500} value={address} onChange={(event) => setAddress(event.target.value)} />
                  </label>
                </>
              ) : null}
              {error ? <Notice tone="danger">{error}</Notice> : null}
              <Button type="submit" disabled={pending}>
                {pending ? "Sending request…" : "Request weekly plan"}
              </Button>
            </form>
          )}
        </div>
      </div>
    </main>
  );
}

export function MyWeeklyPlanRequests({ initialRequests }: Readonly<{ initialRequests: readonly WeeklyPlanRequest[] }>) {
  const [requests, setRequests] = useState(initialRequests);
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();
  const cancel = (requestId: string) => {
    setError("");
    startTransition(async () => {
      const result = await cancelWeeklyPlanRequestAction(requestId);
      if (result.ok) setRequests((current) => current.map((request) => (request.id === requestId ? result.data : request)));
      else setError(result.message);
    });
  };
  return (
    <main className={styles.page}>
      <div className={styles.head}>
        <div>
          <p className={styles.eyebrow}>Your MealHrs</p>
          <h1>Weekly Meal Plans</h1>
          <p className={styles.muted}>Your plan requests and what each kitchen decided.</p>
        </div>
      </div>
      {error ? <Notice tone="danger">{error}</Notice> : null}
      <div className={styles.list}>
        {requests.length ? (
          requests.map((request) => (
            <article key={request.id} className={styles.card}>
              <h2>{request.planSnapshot.name}</h2>
              <p className={styles.muted}>
                Week of {request.startWeek} · {formatMoney(request.weeklyPrice)} · {request.fulfillmentMode === "delivery" ? "Delivery" : "Pickup"}
              </p>
              <RequestStatus status={request.status} />
              <p className={styles.muted}>{PAYMENT_NOTE}</p>
              {request.status === "requested" || request.status === "accepted" ? (
                <Button variant="secondary" size="sm" disabled={pending} onClick={() => cancel(request.id)}>
                  Cancel request
                </Button>
              ) : null}
            </article>
          ))
        ) : (
          <EmptyState
            title="No weekly plan requests yet"
            description="Kitchens that offer weekly plans show them on their storefront."
            action={
              <Button asChild variant="secondary">
                <Link href="/discover">Discover kitchens</Link>
              </Button>
            }
          />
        )}
      </div>
    </main>
  );
}
