"use client";

import * as Dialog from "@radix-ui/react-dialog";
import type { CustomerAddress } from "@mealhrs/domain";
import { MapPin, X } from "lucide-react";
import { useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { Status } from "@/components/ui/status";
import styles from "@/features/account/account.module.css";
import { createAddressAction, deleteAddressAction, setDefaultAddressAction } from "@/features/account/actions";

type Area = Readonly<{ id: string; name: string }>;

/** Address book on the API (HTTP mode). Every change is shown only after the API confirms it. */
export function AddressBook({ initialAddresses, areas }: Readonly<{ initialAddresses: readonly CustomerAddress[]; areas: readonly Area[] }>) {
  const [addresses, setAddresses] = useState(initialAddresses);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState({ label: "", line1: "", areaId: areas[0]?.id ?? "" });
  const [formError, setFormError] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState<string | null>(null);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const openerRef = useRef<HTMLElement | null>(null);

  const run = async (key: string, task: () => Promise<void>) => {
    setPending(key);
    setError("");
    setMessage("");
    try {
      await task();
    } catch {
      setError("We couldn't reach MealHrs. Nothing was changed; try again.");
    } finally {
      setPending(null);
    }
  };

  const save = (event: FormEvent) => {
    event.preventDefault();
    const area = areas.find((candidate) => candidate.id === draft.areaId);
    if (!area) return setFormError("Select an area.");
    setFormError("");
    void run("create", async () => {
      const result = await createAddressAction({ label: draft.label.trim(), line1: draft.line1.trim(), areaId: area.id, areaName: area.name });
      if (!result.ok) return setFormError(result.message);
      const created = result.data;
      setAddresses((current) => [...current.map((item) => (created.isDefault ? { ...item, isDefault: false } : item)), created]);
      setMessage(`${created.label} address saved.`);
      setOpen(false);
    });
  };

  const makeDefault = (address: CustomerAddress) =>
    void run(`default-${address.id}`, async () => {
      const result = await setDefaultAddressAction(address.id);
      if (!result.ok) return setError(result.message);
      setAddresses((current) => current.map((item) => ({ ...item, isDefault: item.id === result.data.id })));
      setMessage(`${address.label} is now your default address.`);
    });

  const remove = (address: CustomerAddress) =>
    void run(`delete-${address.id}`, async () => {
      const result = await deleteAddressAction(address.id);
      setConfirmingId(null);
      if (!result.ok) return setError(result.message);
      setAddresses((current) => current.filter((item) => item.id !== address.id));
      setMessage(`${address.label} address removed.`);
    });

  return (
    <div className="page page--narrow">
      <div className="page-head">
        <div><p className={styles.eyebrow}>Delivery</p><h1>Saved addresses</h1><p>Addresses determine which kitchens, meals and delivery fees are available.</p></div>
        <Button size="sm" onClick={(event) => { openerRef.current = event.currentTarget; setDraft({ label: "", line1: "", areaId: areas[0]?.id ?? "" }); setFormError(""); setOpen(true); }}>Add address</Button>
      </div>
      {error ? <Notice tone="danger">{error}</Notice> : null}
      <div className="stack">
        {addresses.length === 0 ? <p className={styles.hint}>No saved addresses yet.</p> : null}
        {addresses.map((address) => (
          <article className={`card ${styles.addressCard}`} key={address.id}>
            <div className={styles.addressIcon}><MapPin aria-hidden="true" size={18} /></div>
            <div className={styles.addressBody}>
              <div className="split"><h3>{address.label}</h3>{address.isDefault ? <Status>Default</Status> : null}</div>
              <p>{address.line1}<br />{address.areaName}</p>
              {confirmingId === address.id ? (
                <div className={styles.addressActions} role="group" aria-label={`Confirm removing ${address.label}`}>
                  <span>Remove this address?</span>
                  <button type="button" className={styles.danger} disabled={pending !== null} onClick={() => remove(address)}>Remove</button>
                  <button type="button" onClick={() => setConfirmingId(null)}>Keep</button>
                </div>
              ) : (
                <div className={styles.addressActions}>
                  {address.isDefault ? null : <button type="button" disabled={pending !== null} onClick={() => makeDefault(address)}>Set default</button>}
                  <button type="button" disabled={pending !== null} onClick={() => setConfirmingId(address.id)} aria-label={`Remove ${address.label}`}>Remove</button>
                </div>
              )}
            </div>
          </article>
        ))}
      </div>
      <div className={styles.statusText} role="status" aria-live="polite">{message}</div>

      <Dialog.Root open={open} onOpenChange={setOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className={styles.backdrop} />
          <Dialog.Content className={styles.sheet} aria-describedby="address-book-description" onCloseAutoFocus={(event) => { event.preventDefault(); openerRef.current?.focus(); }}>
            <div className={styles.sheetHandle} />
            <Dialog.Close className={styles.sheetClose} aria-label="Close address form"><X aria-hidden="true" size={18} /></Dialog.Close>
            <p className={styles.eyebrow}>Address details</p>
            <Dialog.Title>Add a delivery address</Dialog.Title>
            <Dialog.Description className={styles.hint} id="address-book-description">Kitchens check delivery coverage by area when you order.</Dialog.Description>
            <form className={styles.formStack} onSubmit={save} noValidate>
              <label className={styles.field}><span>Label</span><input className={styles.input} value={draft.label} maxLength={40} onChange={(event) => setDraft({ ...draft, label: event.target.value })} /></label>
              <label className={styles.field}><span>Street address</span><input className={styles.input} value={draft.line1} maxLength={200} autoComplete="street-address" onChange={(event) => setDraft({ ...draft, line1: event.target.value })} /></label>
              <label className={styles.field}><span>Area</span><select className={styles.select} value={draft.areaId} onChange={(event) => setDraft({ ...draft, areaId: event.target.value })}>{areas.map((area) => <option key={area.id} value={area.id}>{area.name}</option>)}</select></label>
              {formError ? <Notice tone="danger">{formError}</Notice> : null}
              <Button block type="submit" disabled={pending === "create"}>{pending === "create" ? "Saving…" : "Save address"}</Button>
            </form>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}
