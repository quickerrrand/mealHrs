"use client";

import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";

export default function VendorError({ retry }: Readonly<{ error: unknown; retry: () => void }>) {
  return (
    <div className="page page--narrow">
      <Notice tone="danger">
        <h1>We couldn’t load this part of the kitchen workspace</h1>
        <p>The MealHrs service may be unavailable. Nothing was changed.</p>
        <Button onClick={() => retry()}>Try again</Button>
      </Notice>
    </div>
  );
}
