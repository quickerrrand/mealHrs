"use client";

import type { WeeklyPlanInput } from "@mealhrs/contracts";
import { formatMoney, type WeeklyMealPlan, type WeeklyPlanRequest } from "@mealhrs/domain";
import Image from "next/image";
import { useState, useTransition, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { Status } from "@/components/ui/status";
import { decideWeeklyPlanRequestAction, saveWeeklyPlanAction } from "./actions";
import { dayNames, PAYMENT_NOTE, RequestStatus } from "./customer-weekly-plans";
import styles from "./weekly-plans.module.css";

type DayRow = { dayOfWeek: number; dishId: string; portions: number; fulfillmentStart: string; fulfillmentEnd: string };
type PlanForm = Omit<WeeklyPlanInput, "days" | "weeklyPriceKobo"> & { weeklyPriceNaira: number };

const emptyForm: PlanForm = {
  name: "",
  description: "",
  imageUrl: "/assets/hero-jollof.png",
  weeklyPriceNaira: 0,
  capacity: 20,
  enrollmentCutoffHours: 48,
  fulfillmentModes: ["delivery"],
  status: "draft",
};
const newRow = (dishId: string, dayOfWeek = 1): DayRow => ({ dayOfWeek, dishId, portions: 1, fulfillmentStart: "12:00", fulfillmentEnd: "14:00" });

/** Rows → API days: one entry per weekday; rows on the same day must share the window. */
export function groupDays(rows: readonly DayRow[]): WeeklyPlanInput["days"] | string {
  const byDay = new Map<number, DayRow[]>();
  for (const row of rows) byDay.set(row.dayOfWeek, [...(byDay.get(row.dayOfWeek) ?? []), row]);
  const days: WeeklyPlanInput["days"] = [];
  for (const [dayOfWeek, same] of byDay) {
    const first = same[0]!;
    if (same.some((row) => row.fulfillmentStart !== first.fulfillmentStart || row.fulfillmentEnd !== first.fulfillmentEnd)) return "Meals on the same day need the same fulfilment window.";
    days.push({ dayOfWeek, fulfillmentStart: first.fulfillmentStart, fulfillmentEnd: first.fulfillmentEnd, items: same.map((row) => ({ dishId: row.dishId, portions: row.portions })) });
  }
  return days;
}

export function VendorWeeklyPlans({
  initialPlans,
  initialRequests,
  dishes,
}: Readonly<{ initialPlans: readonly WeeklyMealPlan[]; initialRequests: readonly WeeklyPlanRequest[]; dishes: readonly Readonly<{ id: string; name: string }>[] }>) {
  const [plans, setPlans] = useState(initialPlans);
  const [requests, setRequests] = useState(initialRequests);
  const [form, setForm] = useState<PlanForm>(emptyForm);
  const [rows, setRows] = useState<DayRow[]>([newRow(dishes[0]?.id ?? "")]);
  const [editing, setEditing] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [pending, startTransition] = useTransition();

  const updateRow = (index: number, patch: Partial<DayRow>) => setRows((current) => current.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  const edit = (plan: WeeklyMealPlan) => {
    setEditing(plan.id);
    setForm({ name: plan.name, description: plan.description, imageUrl: plan.imageUrl, weeklyPriceNaira: plan.weeklyPrice.amount, capacity: plan.capacity, enrollmentCutoffHours: plan.enrollmentCutoffHours, fulfillmentModes: [...plan.fulfillmentModes], status: plan.status });
    setRows(plan.days.flatMap((day) => day.items.map((item) => ({ dayOfWeek: day.dayOfWeek, dishId: item.dishId, portions: item.portions, fulfillmentStart: day.fulfillmentStart, fulfillmentEnd: day.fulfillmentEnd }))));
    setError("");
    setMessage("");
  };
  const reset = () => {
    setEditing(null);
    setForm(emptyForm);
    setRows([newRow(dishes[0]?.id ?? "")]);
  };

  const keep = (item: WeeklyMealPlan) => setPlans((current) => (current.some((plan) => plan.id === item.id) ? current.map((plan) => (plan.id === item.id ? item : plan)) : [...current, item]));

  const save = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setMessage("");
    const days = groupDays(rows);
    if (typeof days === "string") {
      setError(days);
      return;
    }
    const { weeklyPriceNaira, ...rest } = form;
    const body: WeeklyPlanInput = { ...rest, weeklyPriceKobo: Math.round(weeklyPriceNaira * 100), days };
    startTransition(async () => {
      const result = await saveWeeklyPlanAction(editing, body);
      if (!result.ok) {
        setError(result.message);
        return;
      }
      keep(result.data);
      setEditing(result.data.id);
      setMessage("Weekly plan saved.");
    });
  };

  const toggleStatus = (plan: WeeklyMealPlan) => {
    setError("");
    startTransition(async () => {
      const result = await saveWeeklyPlanAction(plan.id, { status: plan.status === "published" ? "paused" : "published" });
      if (result.ok) keep(result.data);
      else setError(result.message);
    });
  };

  const decide = (request: WeeklyPlanRequest, decision: "accept" | "decline") => {
    setError("");
    startTransition(async () => {
      const result = await decideWeeklyPlanRequestAction(request.id, decision);
      if (result.ok) setRequests((current) => current.map((item) => (item.id === request.id ? result.data : item)));
      else setError(result.message);
    });
  };

  return (
    <main className={styles.page}>
      <div className={styles.head}>
        <div>
          <p className={styles.eyebrow}>Kitchen workspace</p>
          <h1>Weekly Meal Plans</h1>
          <p className={styles.muted}>Plan the meals customers can request each week. There is no activation fee for kitchens.</p>
        </div>
      </div>
      {error ? <Notice tone="danger">{error}</Notice> : null}
      <div className={styles.grid}>
        <section className={styles.card} aria-labelledby="plan-editor-title">
          <h2 id="plan-editor-title">{editing ? "Edit weekly plan" : "Create weekly plan"}</h2>
          <form className={styles.form} onSubmit={save}>
            <div className={styles.fields}>
              <label className={styles.field}>
                Plan name
                <input required minLength={2} maxLength={120} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} />
              </label>
              <label className={styles.field}>
                Weekly price (₦)
                <input required type="number" min="1" step="1" value={form.weeklyPriceNaira || ""} onChange={(event) => setForm({ ...form, weeklyPriceNaira: Number(event.target.value) })} />
              </label>
            </div>
            <label className={styles.field}>
              Description
              <textarea required maxLength={2000} value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} />
            </label>
            <label className={styles.field}>
              Cover photo URL
              <input required value={form.imageUrl} onChange={(event) => setForm({ ...form, imageUrl: event.target.value })} />
            </label>
            <div className={styles.fields}>
              <label className={styles.field}>
                Planned capacity per week
                <input required type="number" min="1" value={form.capacity} onChange={(event) => setForm({ ...form, capacity: Number(event.target.value) })} />
              </label>
              <label className={styles.field}>
                Join cutoff (hours before Monday)
                <input required type="number" min="1" max="168" value={form.enrollmentCutoffHours} onChange={(event) => setForm({ ...form, enrollmentCutoffHours: Number(event.target.value) })} />
              </label>
            </div>
            <fieldset className={styles.actions}>
              <legend className={styles.muted}>Fulfilment</legend>
              {(["delivery", "pickup"] as const).map((mode) => (
                <label key={mode}>
                  <input
                    type="checkbox"
                    checked={form.fulfillmentModes.includes(mode)}
                    onChange={(event) => setForm({ ...form, fulfillmentModes: event.target.checked ? [...form.fulfillmentModes, mode] : form.fulfillmentModes.filter((m) => m !== mode) })}
                  />{" "}
                  {mode === "delivery" ? "Delivery" : "Pickup"}
                </label>
              ))}
            </fieldset>
            <div>
              <h3>Meals by day</h3>
              <p className={styles.muted}>Each row is one dish with its portions. Rows on the same day share one window.</p>
              {rows.map((row, index) => (
                <div className={styles.day} key={index}>
                  <label className={styles.field}>
                    Day
                    <select value={row.dayOfWeek} onChange={(event) => updateRow(index, { dayOfWeek: Number(event.target.value) })}>
                      {dayNames.map((name, i) => (
                        <option key={name} value={i}>
                          {name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className={styles.field}>
                    Dish
                    <select value={row.dishId} onChange={(event) => updateRow(index, { dishId: event.target.value })}>
                      {dishes.map((dish) => (
                        <option key={dish.id} value={dish.id}>
                          {dish.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className={styles.field}>
                    Portions
                    <input type="number" min="1" max="100" value={row.portions} onChange={(event) => updateRow(index, { portions: Number(event.target.value) })} />
                  </label>
                  <label className={styles.field}>
                    From
                    <input type="time" value={row.fulfillmentStart} onChange={(event) => updateRow(index, { fulfillmentStart: event.target.value })} />
                  </label>
                  <label className={styles.field}>
                    Until
                    <input type="time" value={row.fulfillmentEnd} onChange={(event) => updateRow(index, { fulfillmentEnd: event.target.value })} />
                  </label>
                  <Button type="button" size="sm" variant="ghost" onClick={() => setRows((current) => current.filter((_, i) => i !== index))} aria-label={`Remove ${dayNames[row.dayOfWeek]} row ${index + 1}`}>
                    Remove
                  </Button>
                </div>
              ))}
              <Button type="button" size="sm" variant="secondary" onClick={() => setRows((current) => [...current, newRow(dishes[0]?.id ?? "")])} disabled={rows.length >= 20 || !dishes.length}>
                Add meal
              </Button>
            </div>
            <label className={styles.field}>
              Visibility
              <select value={form.status} onChange={(event) => setForm({ ...form, status: event.target.value === "published" ? "published" : event.target.value === "paused" ? "paused" : "draft" })}>
                <option value="draft">Draft</option>
                <option value="published">Published</option>
                <option value="paused">Paused</option>
              </select>
            </label>
            {message ? (
              <p className={styles.muted} role="status">
                {message}
              </p>
            ) : null}
            <div className={styles.actions}>
              <Button type="submit" disabled={pending || !dishes.length}>
                {pending ? "Saving…" : "Save weekly plan"}
              </Button>
              {editing ? (
                <Button type="button" variant="ghost" onClick={reset}>
                  New plan
                </Button>
              ) : null}
            </div>
          </form>
        </section>
        <div className={styles.list}>
          <section className={styles.card} aria-labelledby="your-plans-title">
            <h2 id="your-plans-title">Your plans</h2>
            {plans.length ? (
              plans.map((plan) => (
                <article key={plan.id} className={styles.plan}>
                  <Image src={plan.imageUrl} alt="" width={84} height={76} />
                  <div>
                    <h3>{plan.name}</h3>
                    <p className={styles.muted}>
                      {formatMoney(plan.weeklyPrice)} per week · {plan.days.length} days · capacity {plan.capacity}
                    </p>
                    <Status tone={plan.status === "published" ? "success" : "neutral"}>{plan.status}</Status>
                    <div className={styles.actions}>
                      <Button size="sm" variant="secondary" onClick={() => edit(plan)} aria-label={`Edit ${plan.name}`}>
                        Edit
                      </Button>
                      <Button size="sm" variant="ghost" disabled={pending} onClick={() => toggleStatus(plan)}>
                        {plan.status === "published" ? "Pause" : "Publish"}
                      </Button>
                    </div>
                  </div>
                </article>
              ))
            ) : (
              <p className={styles.muted}>No weekly plans yet.</p>
            )}
          </section>
          <section className={styles.card} aria-labelledby="plan-requests-title">
            <h2 id="plan-requests-title">Customer requests</h2>
            <Notice tone="warning">{PAYMENT_NOTE} Accepting a request does not create an order to prepare.</Notice>
            {requests.length ? (
              <div className={styles.list}>
                {requests.map((request) => (
                  <article key={request.id} className={styles.plan}>
                    <div className={styles.wide}>
                      <p>
                        <strong>{request.customerName ?? "Customer"}</strong> · {request.planSnapshot.name} · week of {request.startWeek} · {request.fulfillmentMode === "delivery" ? "Delivery" : "Pickup"}
                      </p>
                      <RequestStatus status={request.status} />
                      {request.status === "requested" ? (
                        <div className={styles.actions}>
                          <Button size="sm" disabled={pending} onClick={() => decide(request, "accept")}>
                            Accept
                          </Button>
                          <Button size="sm" variant="secondary" disabled={pending} onClick={() => decide(request, "decline")}>
                            Decline
                          </Button>
                        </div>
                      ) : null}
                    </div>
                  </article>
                ))}
              </div>
            ) : (
              <p className={styles.muted}>No requests yet.</p>
            )}
          </section>
        </div>
      </div>
    </main>
  );
}
