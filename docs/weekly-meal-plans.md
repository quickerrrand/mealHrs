# Weekly Meal Plans

Weekly Meal Plans let a kitchen publish a fixed menu for selected weekdays. This is a separate product from immediate ordering and one-time pre-order batches. Vendors do **not** pay to activate the feature. Only customers request a plan from a vendor.

## Plan rules

- An approved vendor owns the plan and chooses its name, description, photo, weekly price in NGN, planned capacity, enrollment cutoff, and delivery or pickup modes.
- The schedule uses weekday numbers `0` (Sunday) through `6` (Saturday). Each published day names the kitchen's dishes, portions, and same-day fulfillment window. A published plan needs at least one valid day.
- A customer selects a future Monday as the start of the requested week. The cutoff is the configured number of hours before that Monday at 00:00 in `Africa/Lagos`.
- Delivery requests require a supported scheduled-delivery area and an address. Pickup requests require pickup to be enabled by the vendor.
- The request stores a snapshot of the plan and weekly price so later edits cannot silently change what the customer selected.

## Payment boundary

Payment integration remains deferred. A request is recorded as `pending_payment` and may be cancelled; it is **not an active subscription**. It does not reserve capacity, renew automatically, create a weekly order, or enter vendor fulfillment. Planned capacity must be enforced atomically when a future payment/activation flow is introduced. The interface must state that a pending request does not guarantee a place.

## Privacy and ownership

Customers can read their own requests. Vendors can manage only their own plans and inspect requests for those plans. A vendor's pending-request list must not expose the customer's street address before activation. Public visitors can read only published plans from approved vendors. Server-side role and vendor ownership checks remain authoritative.

## Future activation work

Before selling recurring plans, define the billing cycle, customer consent for renewals and menu changes, skip/pause/cancel policy, failed-payment handling, atomic capacity assignment, individual weekly order generation, refunds, and fulfillment transitions. No current `pending_payment` request should be treated as proof of payment.
