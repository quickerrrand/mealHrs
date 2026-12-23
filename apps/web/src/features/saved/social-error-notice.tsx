"use client";

import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { useCustomerActivity } from "@/lib/customer-activity-context";

/** Shows a failed save/follow from the API. The toggle state is only changed after the API confirms it. */
export function SocialErrorNotice({ className }: Readonly<{ className?: string | undefined }>) {
  const { socialError, clearSocialError } = useCustomerActivity();
  if (!socialError) return null;
  return (
    <Notice tone="danger" className={className}>
      <p>{socialError}</p>
      <Button type="button" size="sm" variant="ghost" onClick={clearSocialError}>Dismiss</Button>
    </Notice>
  );
}
