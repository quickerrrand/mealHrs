import { createPayoutBatchAction } from "@/features/admin/actions";
import { loadAdminDashboard } from "@/features/admin/admin-data";
import { AdminFinanceView } from "@/features/admin/governance/admin-governance";
import { PayoutBatchesSection } from "@/features/admin/operator/payout-batches";
import { repositories } from "@/lib/repositories";

export default async function Page() {
  const [data, batches] = await Promise.all([loadAdminDashboard(), repositories.admin.listPayoutBatches()]);
  if (!batches.ok && batches.error.apiCode !== "feature_disabled") throw new Error(batches.error.message);
  return (
    <>
      <AdminFinanceView finance={data.finance} />
      <PayoutBatchesSection batches={batches.ok ? batches.data : null} onCreate={createPayoutBatchAction} />
    </>
  );
}
