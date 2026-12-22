import { Skeleton } from "@/components/ui/skeleton";

export default function AdminLoading() {
  return (
    <div aria-live="polite" aria-busy="true">
      <span className="sr-only">Loading the control room</span>
      <Skeleton style={{ height: 32, width: "42%", marginBottom: 24 }} />
      <Skeleton style={{ height: 220, width: "100%" }} />
    </div>
  );
}
