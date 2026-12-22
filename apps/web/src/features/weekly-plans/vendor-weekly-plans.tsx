"use client";

import type { WeeklyMealPlan, WeeklyPlanRequest, Dish, MenuOffer } from "@mealhrs/domain";
import { asDishId, asVendorId, formatMoney, ngn } from "@mealhrs/domain";
import Image from "next/image";
import { useEffect, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import styles from "./weekly-plans.module.css";

type Day = { dayOfWeek: number; dishId: string; portions: number; fulfillmentStart: string; fulfillmentEnd: string };
const names = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const empty = { name: "", description: "", imageUrl: "/assets/hero-jollof.png", weeklyPriceNgn: 0, capacity: 20, enrollmentCutoffHours: 48, fulfillmentModes: ["delivery"] as ("delivery" | "pickup")[], status: "draft" as const };
export function VendorWeeklyPlans({ initialPlans, menu, liveApi }: Readonly<{ initialPlans: readonly WeeklyMealPlan[]; menu: readonly { dish: Dish; offer: MenuOffer }[]; liveApi: boolean }>) {
  const [plans, setPlans] = useState(initialPlans);
  const [requests, setRequests] = useState<readonly WeeklyPlanRequest[]>([]);
  const [form, setForm] = useState<Omit<typeof empty, "status"> & { status: WeeklyMealPlan["status"] }>(empty);
  const [days, setDays] = useState<Day[]>([{ dayOfWeek: 1, dishId: menu[0]?.dish.id ?? "", portions: 1, fulfillmentStart: "12:00", fulfillmentEnd: "14:00" }]);
  const [editing, setEditing] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  useEffect(() => {
    if (!liveApi) return;
    let active = true;
    Promise.all([fetch("/api/vendor/weekly-plans", { cache: "no-store" }), fetch("/api/vendor/weekly-plan-requests", { cache: "no-store" })]).then(async ([p, r]) => {
      if (!p.ok || !r.ok) throw new Error("Could not load weekly plans.");
      const plansBody = await p.json() as { items: WeeklyMealPlan[] };
      const requestsBody = await r.json() as { items: WeeklyPlanRequest[] };
      if (active) { setPlans(plansBody.items); setRequests(requestsBody.items); }
    }).catch(() => { if (active) setError("Could not refresh weekly plans. Please reload."); });
    return () => { active = false; };
  }, [liveApi]);
  const updateDay = (index: number, patch: Partial<Day>) => setDays((current) => current.map((day, i) => i === index ? { ...day, ...patch } : day));
  const edit = (plan: WeeklyMealPlan) => {
    setEditing(plan.id); setForm({ name: plan.name, description: plan.description, imageUrl: plan.imageUrl, weeklyPriceNgn: plan.weeklyPrice.amount, capacity: plan.capacity, enrollmentCutoffHours: plan.enrollmentCutoffHours, fulfillmentModes: [...plan.fulfillmentModes], status: plan.status });
    setDays(plan.days.flatMap((day) => day.items.map((item) => ({ dayOfWeek: day.dayOfWeek, dishId: item.dishId, portions: item.portions, fulfillmentStart: day.fulfillmentStart, fulfillmentEnd: day.fulfillmentEnd }))));
    setError("");
  };
  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setError(""); setMessage("");
    if (!days.length || days.some((d) => !d.dishId || d.portions < 1 || d.fulfillmentEnd <= d.fulfillmentStart)) { setError("Choose valid meals, portions, and times for each day."); return; }
    const grouped = [...new Set(days.map((day) => day.dayOfWeek))].map((dayOfWeek) => {
      const rows = days.filter((day) => day.dayOfWeek === dayOfWeek);
      return { dayOfWeek, fulfillmentStart: rows[0]!.fulfillmentStart, fulfillmentEnd: rows[0]!.fulfillmentEnd, items: rows.map((row) => ({ dishId: row.dishId, portions: row.portions })) };
    });
    if (grouped.some((day) => new Set(day.items.map((item) => item.dishId)).size !== day.items.length || days.filter((row) => row.dayOfWeek === day.dayOfWeek).some((row) => row.fulfillmentStart !== day.fulfillmentStart || row.fulfillmentEnd !== day.fulfillmentEnd))) { setError("Meals on the same day need different dishes and the same fulfillment window."); return; }
    const body = { ...form, days: grouped };
    if (!liveApi) {
      const item: WeeklyMealPlan = { id: editing ?? `preview-${Date.now()}`, vendorId: asVendorId(menu[0]?.dish.vendorId ?? "vendor-preview"), name: form.name, description: form.description, imageUrl: form.imageUrl, weeklyPrice: ngn(form.weeklyPriceNgn), status: form.status, capacity: form.capacity, enrollmentCutoffHours: form.enrollmentCutoffHours, fulfillmentModes: form.fulfillmentModes, days: body.days.map((day) => ({ ...day, items: day.items.map((entry) => ({ ...entry, dishId: asDishId(entry.dishId) })) })) };
      setPlans((current) => editing ? current.map((plan) => plan.id === editing ? item : plan) : [...current, item]);
      setEditing(item.id);
      setMessage("Plan updated in this frontend preview only.");
      return;
    }
    setSaving(true);
    try {
      const response = await fetch(`/api/vendor/weekly-plans${editing ? `/${encodeURIComponent(editing)}` : ""}`, { method: editing ? "PATCH" : "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      if (!response.ok) { const result = await response.json() as { error?: { message?: string } }; throw new Error(result.error?.message || "Could not save this plan."); }
      const { item } = await response.json() as { item: WeeklyMealPlan };
      setPlans((current) => editing ? current.map((p) => p.id === item.id ? item : p) : [...current, item]); setEditing(item.id); setMessage("Weekly plan saved.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not save this plan."); }
    finally { setSaving(false); }
  };
  const changeStatus = async (plan: WeeklyMealPlan) => {
    if (!liveApi) return;
    const status = plan.status === "published" ? "paused" : "published";
    try { const response = await fetch(`/api/vendor/weekly-plans/${encodeURIComponent(plan.id)}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ status }) }); if (!response.ok) throw new Error(); const { item } = await response.json() as { item: WeeklyMealPlan }; setPlans((current) => current.map((p) => p.id === item.id ? item : p)); }
    catch { setError("Could not update plan availability."); }
  };
  return <main className={styles.page}><div className={styles.head}><div><p className={styles.eyebrow}>Kitchen workspace</p><h1>Weekly Meal Plans</h1><p className={styles.muted}>Plan the meals customers can request each week. No vendor activation fee.</p></div></div><div className={styles.grid}><section className={styles.card}><h2>{editing ? "Edit weekly plan" : "Create weekly plan"}</h2><form className={styles.form} onSubmit={(event) => void save(event)}><div className={styles.fields}><label className={styles.field}>Plan name<input required minLength={2} maxLength={120} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })}/></label><label className={styles.field}>Weekly price (₦)<input required type="number" min="1" value={form.weeklyPriceNgn || ""} onChange={(e) => setForm({ ...form, weeklyPriceNgn: Number(e.target.value) })}/></label></div><label className={styles.field}>Description<textarea required maxLength={2000} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })}/></label><label className={styles.field}>Cover photo URL<input required value={form.imageUrl} onChange={(e) => setForm({ ...form, imageUrl: e.target.value })}/></label><div className={styles.fields}><label className={styles.field}>Planned subscriber capacity<input required type="number" min="1" value={form.capacity} onChange={(e) => setForm({ ...form, capacity: Number(e.target.value) })}/></label><label className={styles.field}>Join cutoff (hours before Monday)<input required type="number" min="1" max="168" value={form.enrollmentCutoffHours} onChange={(e) => setForm({ ...form, enrollmentCutoffHours: Number(e.target.value) })}/></label></div><fieldset><legend>Fulfillment</legend>{(["delivery", "pickup"] as const).map((mode) => <label key={mode} style={{ marginRight: 18 }}><input type="checkbox" checked={form.fulfillmentModes.includes(mode)} onChange={(e) => setForm({ ...form, fulfillmentModes: e.target.checked ? [...form.fulfillmentModes, mode] : form.fulfillmentModes.filter((m) => m !== mode) })}/> {mode}</label>)}</fieldset><div><h3>Meals by day</h3><p className={styles.muted}>Add one meal per day. Each row has its own portion count and collection or delivery window.</p>{days.map((day, index) => <div className={styles.day} key={index}><label className={styles.field}>Day<select value={day.dayOfWeek} onChange={(e) => updateDay(index, { dayOfWeek: Number(e.target.value) })}>{names.map((name, i) => <option key={name} value={i}>{name}</option>)}</select></label><label className={styles.field}>Dish<select value={day.dishId} onChange={(e) => updateDay(index, { dishId: e.target.value })}>{menu.map(({ dish }) => <option key={dish.id} value={dish.id}>{dish.name}</option>)}</select></label><label className={styles.field}>Portions<input type="number" min="1" value={day.portions} onChange={(e) => updateDay(index, { portions: Number(e.target.value) })}/></label><label className={styles.field}>From<input type="time" value={day.fulfillmentStart} onChange={(e) => updateDay(index, { fulfillmentStart: e.target.value })}/></label><label className={styles.field}>Until<input type="time" value={day.fulfillmentEnd} onChange={(e) => updateDay(index, { fulfillmentEnd: e.target.value })}/></label><Button type="button" size="sm" variant="ghost" onClick={() => setDays((current) => current.filter((_, i) => i !== index))} aria-label={`Remove ${names[day.dayOfWeek]} row`}>Remove</Button></div>)}<Button type="button" size="sm" variant="secondary" onClick={() => setDays((current) => [...current, { dayOfWeek: [1,2,3,4,5,6,0].find((d) => !current.some((item) => item.dayOfWeek === d)) ?? 1, dishId: menu[0]?.dish.id ?? "", portions: 1, fulfillmentStart: "12:00", fulfillmentEnd: "14:00" }])} disabled={days.length >= 7}>Add day</Button></div><label className={styles.field}>Visibility<select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as typeof form.status })}><option value="draft">Draft</option><option value="published">Published</option><option value="paused">Paused</option></select></label>{error && <p className={styles.error} role="alert">{error}</p>}{message && <p className={styles.status} role="status">{message}</p>}<Button type="submit" disabled={saving || !menu.length}>{saving ? "Saving…" : "Save weekly plan"}</Button></form></section><div className={styles.list}><section className={styles.card}><h2>Your plans</h2>{plans.length ? plans.map((plan) => <article key={plan.id} className={styles.plan}><Image src={plan.imageUrl} alt="" width={84} height={76}/><div><h3>{plan.name}</h3><p className={styles.muted}>{formatMoney(plan.weeklyPrice)} per week · {plan.days.length} days · {plan.status}</p><div className={styles.actions}><Button size="sm" variant="secondary" onClick={() => edit(plan)}>Edit</Button><Button size="sm" variant="ghost" onClick={() => void changeStatus(plan)} disabled={!liveApi}>{plan.status === "published" ? "Pause" : "Publish"}</Button></div></div></article>) : <p className={styles.muted}>No weekly plans yet.</p>}</section><section className={styles.card}><h2>Customer requests</h2><p className={styles.notice}>Requests are pending payment. They do not reserve capacity or create meals to prepare.</p>{requests.length ? requests.map((request) => <p key={request.id} className={styles.muted}>{request.customerName || "Customer request"} · Week of {request.startWeek} · {request.status.replace("_", " ")}</p>) : <p className={styles.muted}>No requests yet.</p>}</section></div></div></main>;
}
