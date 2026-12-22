"use client";

import type { OperatingHours, VendorStorefrontPatch, VendorStorefrontSettings, VendorZone, VendorZonesInput } from "@mealhrs/contracts";
import { useState, type FormEvent } from "react";
import { ActionNotice, type ActionFailure, type ActionResult } from "@/components/action-feedback";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Notice } from "@/components/ui/notice";
import { nairaToKobo } from "@/features/admin/admin-format";

type Area = Readonly<{ id: string; name: string; state: string }>;

/** Shared submit state for the settings forms: pending flag, API failure, and a success line. */
function useSave() {
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<ActionFailure | null>(null);
  const [saved, setSaved] = useState("");
  const save = async <T,>(call: () => Promise<ActionResult<T>>, message: string) => {
    setPending(true);
    setSaved("");
    const result = await call();
    setPending(false);
    setFailure(result.ok ? null : result);
    if (result.ok) setSaved(message);
  };
  return { pending, failure, saved, save, setFailure };
}

/* --------------------------------- Zones ---------------------------------- */

type ZoneInput = VendorZonesInput["zones"][number];
type ZoneRow = ZoneInput & Readonly<{ name: string }>;

const toZoneInput = (zone: ZoneInput): ZoneInput => ({
  areaId: zone.areaId,
  enabled: zone.enabled,
  deliveryFeeKobo: zone.deliveryFeeKobo,
  minimumOrderKobo: zone.minimumOrderKobo,
  estimate: zone.estimate,
  immediateEnabled: zone.immediateEnabled,
  scheduledEnabled: zone.scheduledEnabled,
});

export function CatalogZonesView({
  zones,
  areas,
  onSave,
}: Readonly<{ zones: readonly VendorZone[]; areas: readonly Area[]; onSave: (input: VendorZonesInput) => Promise<ActionResult<Readonly<{ zones: readonly VendorZone[] }>>> }>) {
  const [rows, setRows] = useState<ZoneRow[]>(() => zones.map((zone) => ({ ...toZoneInput(zone), name: zone.name })));
  const [adding, setAdding] = useState("");
  const { pending, failure, saved, save } = useSave();
  const addable = areas.filter((area) => !rows.some((row) => row.areaId === area.id));

  const update = (areaId: string, patch: Partial<ZoneRow>) =>
    setRows((current) => current.map((row) => (row.areaId === areaId ? { ...row, ...patch } : row)));

  const add = () => {
    const area = areas.find((candidate) => candidate.id === adding);
    if (!area) return;
    setRows((current) => [
      ...current,
      { areaId: area.id, name: area.name, enabled: true, deliveryFeeKobo: 0, minimumOrderKobo: 0, estimate: "35–50 min", immediateEnabled: true, scheduledEnabled: true },
    ]);
    setAdding("");
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void save(() => onSave({ zones: rows.map(toZoneInput) }), "Delivery zones saved.");
  };

  return (
    <div className="vendor-page">
      <header className="vendor-page-head">
        <div>
          <p className="vendor-eyebrow">Delivery</p>
          <h1>Delivery zones</h1>
          <p>Where you deliver, what it costs, and which ordering modes each area gets. Saved to MealHrs.</p>
        </div>
      </header>
      <form className="stack" onSubmit={submit} noValidate>
        {rows.length === 0 ? <EmptyState title="No delivery zones" description="Add an area to start delivering. Pickup still works without zones." /> : null}
        {rows.map((row) => (
          <fieldset key={row.areaId} className="card card--pad stack" style={{ gap: 10, margin: 0 }}>
            <legend style={{ fontWeight: 600, fontSize: "0.8rem", padding: "0 4px" }}>{row.name}</legend>
            <div className="cluster" style={{ gap: 14, fontSize: "0.72rem" }}>
              <label className="cluster" style={{ gap: 6 }}>
                <input type="checkbox" checked={row.enabled} onChange={(e) => update(row.areaId, { enabled: e.target.checked })} /> Delivering here
              </label>
              <label className="cluster" style={{ gap: 6 }}>
                <input type="checkbox" checked={row.immediateEnabled} onChange={(e) => update(row.areaId, { immediateEnabled: e.target.checked })} /> Immediate orders
              </label>
              <label className="cluster" style={{ gap: 6 }}>
                <input type="checkbox" checked={row.scheduledEnabled} onChange={(e) => update(row.areaId, { scheduledEnabled: e.target.checked })} /> Meal Drop pre-orders
              </label>
            </div>
            <div className="grid-3">
              <label className="vendor-step-field">
                <span>{row.name} delivery fee (₦)</span>
                <input
                  inputMode="decimal"
                  defaultValue={row.deliveryFeeKobo / 100}
                  onChange={(e) => update(row.areaId, { deliveryFeeKobo: nairaToKobo(Number(e.target.value) || 0) })}
                />
              </label>
              <label className="vendor-step-field">
                <span>{row.name} minimum order (₦)</span>
                <input
                  inputMode="decimal"
                  defaultValue={row.minimumOrderKobo / 100}
                  onChange={(e) => update(row.areaId, { minimumOrderKobo: nairaToKobo(Number(e.target.value) || 0) })}
                />
              </label>
              <label className="vendor-step-field">
                <span>{row.name} delivery estimate</span>
                <input value={row.estimate} maxLength={40} onChange={(e) => update(row.areaId, { estimate: e.target.value })} />
              </label>
            </div>
            <div>
              <Button type="button" size="sm" variant="ghost" onClick={() => setRows((current) => current.filter((r) => r.areaId !== row.areaId))}>
                Remove {row.name}
              </Button>
            </div>
          </fieldset>
        ))}
        {addable.length ? (
          <div className="cluster">
            <label className="vendor-step-field">
              <span>Add an area</span>
              <select value={adding} onChange={(e) => setAdding(e.target.value)}>
                <option value="">Choose an area</option>
                {addable.map((area) => (
                  <option key={area.id} value={area.id}>{area.name}, {area.state}</option>
                ))}
              </select>
            </label>
            <Button type="button" size="sm" variant="secondary" onClick={add} disabled={!adding}>Add zone</Button>
          </div>
        ) : null}
        {saved ? <Notice tone="success">{saved}</Notice> : null}
        <ActionNotice failure={failure} />
        <div>
          <Button type="submit" disabled={pending}>{pending ? "Saving…" : "Save delivery zones"}</Button>
        </div>
      </form>
    </div>
  );
}

/* --------------------------- Storefront and hours -------------------------- */

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;
const orNull = (value: string) => (value.trim() ? value.trim() : null);

export function CatalogStorefrontView({
  storefront,
  hours,
  onSaveStorefront,
  onSaveHours,
}: Readonly<{
  storefront: VendorStorefrontSettings;
  hours: OperatingHours;
  onSaveStorefront: (input: VendorStorefrontPatch) => Promise<ActionResult<VendorStorefrontSettings>>;
  onSaveHours: (input: OperatingHours) => Promise<ActionResult<OperatingHours>>;
}>) {
  const store = useSave();
  const week = useSave();
  const [days, setDays] = useState(() =>
    DAYS.map((_, day) => hours.days.find((entry) => entry.day === day) ?? { day, open: "09:00", close: "18:00", closed: false }),
  );

  const submitStorefront = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (key: string) => String(form.get(key) ?? "");
    const modes = (["delivery", "pickup"] as const).filter((mode) => form.get(`mode-${mode}`) === "on");
    if (modes.length === 0) {
      store.setFailure({ ok: false, message: "Offer delivery, pickup, or both." });
      return;
    }
    void store.save(
      () =>
        onSaveStorefront({
          description: text("description").trim(),
          whatsAppPhone: orNull(text("whatsAppPhone")),
          pickupAddress: orNull(text("pickupAddress")),
          pickupWindowNote: orNull(text("pickupWindowNote")),
          fulfillmentModes: modes,
          acceptsOrders: form.get("acceptsOrders") === "on",
        }),
      "Storefront saved. Customers see the changes now.",
    );
  };

  const submitHours = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const note = String(new FormData(event.currentTarget).get("specialClosureNote") ?? "");
    void week.save(() => onSaveHours({ days, specialClosureNote: orNull(note) }), "Opening hours saved.");
  };

  return (
    <div className="vendor-page">
      <header className="vendor-page-head">
        <div>
          <p className="vendor-eyebrow">Storefront</p>
          <h1>{storefront.name}</h1>
          <p>What customers see on your kitchen page, and when you take immediate orders. Saved to MealHrs.</p>
        </div>
      </header>

      <form className="card card--pad stack" onSubmit={submitStorefront} noValidate aria-label="Storefront settings">
        <label className="vendor-step-field">
          <span>Kitchen story</span>
          <textarea name="description" rows={3} maxLength={600} defaultValue={storefront.description} />
        </label>
        <label className="vendor-step-field">
          <span>WhatsApp number (+234…)</span>
          <input name="whatsAppPhone" inputMode="tel" defaultValue={storefront.whatsAppPhone ?? ""} />
        </label>
        <label className="vendor-step-field">
          <span>Pickup address</span>
          <input name="pickupAddress" maxLength={200} defaultValue={storefront.pickupAddress ?? ""} />
        </label>
        <label className="vendor-step-field">
          <span>Pickup window note</span>
          <input name="pickupWindowNote" maxLength={200} defaultValue={storefront.pickupWindowNote ?? ""} />
        </label>
        <fieldset className="cluster" style={{ border: 0, padding: 0, margin: 0, gap: 14, fontSize: "0.72rem" }}>
          <legend className="sr-only">Fulfilment</legend>
          <label className="cluster" style={{ gap: 6 }}>
            <input type="checkbox" name="mode-delivery" defaultChecked={storefront.fulfillmentModes.includes("delivery")} /> Delivery
          </label>
          <label className="cluster" style={{ gap: 6 }}>
            <input type="checkbox" name="mode-pickup" defaultChecked={storefront.fulfillmentModes.includes("pickup")} /> Pickup
          </label>
          <label className="cluster" style={{ gap: 6 }}>
            <input type="checkbox" name="acceptsOrders" defaultChecked={storefront.acceptsOrders} /> Accepting orders
          </label>
        </fieldset>
        {store.saved ? <Notice tone="success">{store.saved}</Notice> : null}
        <ActionNotice failure={store.failure} />
        <div>
          <Button type="submit" disabled={store.pending}>{store.pending ? "Saving…" : "Save storefront"}</Button>
        </div>
      </form>

      <form className="card card--pad stack" onSubmit={submitHours} noValidate aria-label="Opening hours">
        <h2 style={{ margin: 0, fontSize: "0.95rem" }}>Opening hours (Lagos time)</h2>
        {hours.days.length === 0 ? (
          <Notice tone="info">No opening hours are saved yet, so immediate orders are not limited by time. Check the times below before saving.</Notice>
        ) : null}
        {days.map((entry) => (
          <div key={entry.day} className="cluster" style={{ gap: 10, fontSize: "0.72rem" }}>
            <strong style={{ width: 90 }}>{DAYS[entry.day]}</strong>
            <label className="cluster" style={{ gap: 6 }}>
              <input
                type="checkbox"
                checked={entry.closed}
                onChange={(e) => setDays((current) => current.map((d) => (d.day === entry.day ? { ...d, closed: e.target.checked } : d)))}
              />
              Closed
            </label>
            <label className="vendor-step-field">
              <span className="sr-only">{DAYS[entry.day]} opens</span>
              <input
                type="time"
                value={entry.open}
                disabled={entry.closed}
                onChange={(e) => setDays((current) => current.map((d) => (d.day === entry.day ? { ...d, open: e.target.value } : d)))}
              />
            </label>
            <label className="vendor-step-field">
              <span className="sr-only">{DAYS[entry.day]} closes</span>
              <input
                type="time"
                value={entry.close}
                disabled={entry.closed}
                onChange={(e) => setDays((current) => current.map((d) => (d.day === entry.day ? { ...d, close: e.target.value } : d)))}
              />
            </label>
          </div>
        ))}
        <label className="vendor-step-field">
          <span>Special closure note</span>
          <input name="specialClosureNote" maxLength={300} defaultValue={hours.specialClosureNote ?? ""} />
        </label>
        {week.saved ? <Notice tone="success">{week.saved}</Notice> : null}
        <ActionNotice failure={week.failure} />
        <div>
          <Button type="submit" disabled={week.pending}>{week.pending ? "Saving…" : "Save opening hours"}</Button>
        </div>
      </form>
    </div>
  );
}
