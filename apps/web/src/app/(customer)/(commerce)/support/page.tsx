import { SupportView } from "@/features/support/support-view";
import { repositories } from "@/lib/repositories";
import { getSessionUser } from "@/lib/session";

export default async function SupportPage() {
  const user = await getSessionUser();
  const result = user ? await repositories.customer.listSupportCases() : null;
  // Help content must stay reachable even if the case list fails; the list shows its own notice.
  return <SupportView cases={result === null ? null : result.ok ? result.data : "error"} />;
}
