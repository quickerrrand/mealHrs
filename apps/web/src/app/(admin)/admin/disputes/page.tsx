import { resolveSupportCaseAction } from "@/features/admin/actions";
import { SupportCasesView } from "@/features/admin/operator/support-cases-view";
import { repositories } from "@/lib/repositories";

export default async function Page() {
  const result = await repositories.admin.listSupportCases();
  if (!result.ok) throw new Error(result.error.message);
  return <SupportCasesView cases={result.data} onResolve={resolveSupportCaseAction} />;
}
