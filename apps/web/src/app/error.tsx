"use client";

import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";

export default function ErrorPage({ retry }: Readonly<{ error: Error & { digest?: string }; retry: () => void }>) {
  return (
    <div className="page page--narrow">
      <Notice tone="danger">
        <h1>We couldn’t load this page</h1>
        <p>MealHrs may be temporarily unavailable or your connection may be unstable. If you were paying, don&apos;t pay again — check your orders once the page loads.</p>
        <div className="cluster">
          <Button onClick={() => retry()}>Try again</Button>
          <Button asChild variant="secondary"><Link href="/orders">View your orders</Link></Button>
        </div>
      </Notice>
    </div>
  );
}
