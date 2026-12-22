"use client";

import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";

/** The support-case API does not exist yet: the form is shown for orientation but cannot be submitted (M-7). */
export function DisputeView() {
  const [detail, setDetail] = useState("");
  return <div className="commerce-page commerce-narrow"><Link className="commerce-back" href="/support">← Help and support</Link><form className="commerce-section commerce-stack-lg" onSubmit={(event) => event.preventDefault()}><div><p className="commerce-eyebrow">Order support</p><h1>Report an order issue</h1><p>Your order, payment and fulfillment history will be attached once case submission is available.</p></div><Notice tone="warning"><strong>Not available yet.</strong> Online case submission is not live, so nothing on this form is sent. Don&apos;t pay again for an order — check its status on your orders page.</Notice><label className="commerce-field"><span>What went wrong?</span><select className="commerce-input" defaultValue="" disabled><option value="" disabled>Choose an issue</option><option>Missing item</option><option>Wrong item</option><option>Order not delivered</option><option>Food quality concern</option></select></label><label className="commerce-field"><span>Tell us what happened</span><textarea className="commerce-input commerce-textarea" value={detail} onChange={(event) => setDetail(event.target.value)} minLength={20} /><small className="commerce-hint">Nothing typed here is saved or sent.</small></label><Notice>Submitting will create a support case. It will not automatically approve a refund.</Notice><Button type="submit" block disabled aria-describedby="dispute-unavailable">Submit support case</Button><p id="dispute-unavailable" className="commerce-hint">Not available yet.</p></form><p className="commerce-hint" style={{ marginTop: 16 }}><Link href="/orders">View your orders</Link></p></div>;
}
