import { Skeleton } from "@/components/ui/skeleton";

export default function VendorLoading() {
  return (
    <div aria-live="polite" aria-busy="true">
      <span className="sr-only">Loading the kitchen workspace</span>
      <Skeleton style={{ height: 32, width: "42%", marginBottom: 24 }} />
      <Skeleton style={{ height: 220, width: "100%" }} />
    </div>
  );
}
