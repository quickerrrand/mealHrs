import type { Metadata } from "next";
import { AddressBook } from "@/features/addresses/address-book";
import { AddressesScreen } from "@/features/addresses/addresses-screen";
import { repositories, usesHttpApi } from "@/lib/repositories";
import { requireRole } from "@/lib/session";

export const metadata: Metadata = { title: "Saved addresses" };

export default async function AddressesPage() {
  await requireRole("customer", "vendor", "admin");
  const [result, areas] = await Promise.all([repositories.account.getAddresses(), repositories.delivery.getAreas()]);
  if (!result.ok) throw new Error(result.error.message);
  if (!areas.ok) throw new Error(areas.error.message);
  // Mock mode keeps the device-only preview; HTTP mode reads and writes the API address book.
  return usesHttpApi ? <AddressBook initialAddresses={result.data} areas={areas.data} /> : <AddressesScreen initialAddresses={result.data} />;
}
