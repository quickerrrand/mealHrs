"use client";

import type { WeeklyMealPlan, WeeklyPlanRequest } from "@mealhrs/domain";
import { formatMoney } from "@mealhrs/domain";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { useCustomerContext } from "@/lib/customer-context";
import styles from "./weekly-plans.module.css";

const dayNames = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
export function WeeklyPlanCards({ plans }: Readonly<{ plans: readonly WeeklyMealPlan[] }>) {
  if (!plans.length) return null;
  return <section className={styles.page} aria-labelledby="weekly-plans-title"><div className={styles.head}><div><p className={styles.eyebrow}>Plan ahead</p><h2 id="weekly-plans-title">Weekly Meal Plans</h2><p className={styles.muted}>Meals prepared by this kitchen on a weekly schedule.</p></div></div><div className={styles.grid}>{plans.map((plan) => <article className={styles.plan} key={plan.id}><Image src={plan.imageUrl} alt="" width={84} height={76}/><div><h3>{plan.name}</h3><p className={styles.muted}>{plan.days.length} meal days · {formatMoney(plan.weeklyPrice)} per week</p><Link href={`/weekly-plans/${plan.id}`}>View plan →</Link></div></article>)}</div></section>;
}

export function WeeklyPlanDetail({ plan, dishes, liveApi }: Readonly<{ plan: WeeklyMealPlan; dishes: Readonly<Record<string, string>>; liveApi: boolean }>) {
  const router = useRouter();
  const { activeArea, sessionUser, setPendingIntent } = useCustomerContext();
  const [startWeek, setStartWeek] = useState("");
  const [fulfillmentMode, setFulfillmentMode] = useState<"delivery" | "pickup">(plan.fulfillmentModes[0] ?? "delivery");
  const [address, setAddress] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setError("");
    const monday = new Date(`${startWeek}T12:00:00+01:00`);
    const cutoff = new Date(`${startWeek}T00:00:00+01:00`).getTime() - plan.enrollmentCutoffHours * 3_600_000;
    if (!startWeek || !Number.isFinite(cutoff) || monday.getUTCDay() !== 1 || cutoff <= Date.now()) { setError("Choose a future Monday before this plan’s join cutoff."); return; }
    if (!sessionUser) { setPendingIntent(`/weekly-plans/${plan.id}`); router.push("/auth"); return; }
    if (sessionUser.role !== "customer") { setError("Only customer accounts can request a weekly plan."); return; }
    if (!liveApi) { setError("This is a plan preview. Requests are available when the API is connected."); return; }
    setBusy(true);
    try { const response = await fetch(`/api/weekly-plans/${encodeURIComponent(plan.id)}/requests`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ startWeek, fulfillmentMode, ...(fulfillmentMode === "delivery" ? { areaId: activeArea.id, deliveryAddress: address } : {}) }) }); if (!response.ok) { const result = await response.json() as { error?: { message?: string } }; throw new Error(result.error?.message || "Could not request this plan."); } setSuccess(true); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Could not request this plan."); }
    finally { setBusy(false); }
  };
  return <main className={styles.page}><Link href="/discover" className={styles.muted}>← Discover</Link><div className={styles.grid} style={{ marginTop: 16 }}><div className={styles.card}><Image src={plan.imageUrl} alt={plan.name} width={640} height={360} style={{ width: "100%", height: "auto", borderRadius: 12, objectFit: "cover" }}/><p className={styles.eyebrow} style={{ marginTop: 18 }}>Weekly Meal Plan</p><h1>{plan.name}</h1><p className={styles.muted}>{plan.description}</p><p><strong>{formatMoney(plan.weeklyPrice)} per week</strong></p><ul className={styles.details}>{plan.days.map((day) => <li key={day.dayOfWeek}><strong>{dayNames[day.dayOfWeek]}</strong> · {day.items.map((item) => `${item.portions}× ${dishes[item.dishId] ?? "Meal"}`).join(", ")} · {day.fulfillmentStart}–{day.fulfillmentEnd}</li>)}</ul></div><div className={styles.card}><h2>Request this plan</h2><p className={styles.notice}>Payment is not connected yet. A request does not reserve a place, schedule meals, or start recurring charges.</p>{success ? <div role="status"><p>Request saved as pending payment. No meals are scheduled or slot guaranteed.</p><Button asChild><Link href="/profile/weekly-plans">View my requests</Link></Button></div> : <form className={styles.form} onSubmit={(event) => void submit(event)}><label className={styles.field}>Starting Monday<input type="date" required value={startWeek} onChange={(e) => setStartWeek(e.target.value)}/></label><p className={styles.muted}>Choose a future Monday before the kitchen’s {plan.enrollmentCutoffHours}-hour cutoff (Lagos time).</p><label className={styles.field}>Fulfillment<select value={fulfillmentMode} onChange={(e) => setFulfillmentMode(e.target.value as "delivery" | "pickup")}>{plan.fulfillmentModes.map((mode) => <option key={mode} value={mode}>{mode === "delivery" ? "Delivery" : "Pickup"}</option>)}</select></label>{fulfillmentMode === "delivery" && <><p className={styles.muted}>Delivering to {activeArea.name}. Eligibility is checked when you request.</p><label className={styles.field}>Delivery address<textarea required minLength={8} maxLength={500} value={address} onChange={(e) => setAddress(e.target.value)}/></label></>}{error && <p className={styles.error} role="alert">{error}</p>}<Button type="submit" disabled={busy}>{busy ? "Saving request…" : sessionUser ? "Request weekly plan" : "Sign in to request"}</Button></form>}</div></div></main>;
}

export function MyWeeklyPlanRequests({ initialRequests, liveApi }: Readonly<{ initialRequests: readonly WeeklyPlanRequest[]; liveApi: boolean }>) {
  const [requests, setRequests] = useState(initialRequests);
  const [error, setError] = useState("");
  const cancel = async (id: string) => {
    if (!liveApi) { setError("This is a preview; no saved request can be cancelled."); return; }
    try { const response = await fetch(`/api/account/weekly-plan-requests/${encodeURIComponent(id)}`, { method: "DELETE" }); if (!response.ok) throw new Error(); const { item } = await response.json() as { item: WeeklyPlanRequest }; setRequests((current) => current.map((request) => request.id === id ? item : request)); }
    catch { setError("Could not cancel this request. Try again."); }
  };
  return <main className={styles.page}><div className={styles.head}><div><p className={styles.eyebrow}>Your MealHrs</p><h1>Weekly Meal Plans</h1><p className={styles.muted}>Your requests and upcoming plan details.</p></div></div>{error && <p className={styles.error} role="alert">{error}</p>}<div className={styles.list}>{requests.length ? requests.map((request) => <article key={request.id} className={styles.card}><h2>{request.planSnapshot.name}</h2><p className={styles.muted}>Week of {request.startWeek} · {formatMoney(request.weeklyPrice)} · {request.fulfillmentMode}</p><p className={styles.notice}>{request.status === "pending_payment" ? "Pending payment — no meals scheduled or slot guaranteed." : "Request cancelled."}</p>{request.status === "pending_payment" && <Button variant="secondary" size="sm" onClick={() => void cancel(request.id)}>Cancel request</Button>}</article>) : <div className={styles.card}><p>No weekly-plan requests yet.</p><Button asChild variant="secondary"><Link href="/discover">Discover kitchens</Link></Button></div>}</div></main>;
}
