import type { AreaId, DishId, OfferId, Order, OrderId, VendorId } from "@mealhrs/domain";

export type CheckoutItemInput = Readonly<{
  dishId: DishId;
  offerId?: OfferId;
  quantity: number;
  selectedOptions: readonly Readonly<{ name: string; value: string }>[];
}>;

type CheckoutBase = Readonly<{
  clientRequestId: string;
  vendorId: VendorId;
  items: readonly CheckoutItemInput[];
}>;

export type CheckoutInput =
  | (CheckoutBase & Readonly<{ fulfillmentMode: "delivery"; areaId: AreaId; deliveryAddress: string }>)
  | (CheckoutBase & Readonly<{ fulfillmentMode: "pickup"; areaId?: never; deliveryAddress?: never }>);

export type CheckoutResponse = Readonly<{
  success: true;
  order: Order;
}>;

export type PaystackInitializeInput = Readonly<{
  orderId: OrderId;
  email: string;
  amountNgn: number;
  callbackUrl?: string;
  metadata?: Record<string, unknown>;
}>;

export type PaystackInitializeResponse = Readonly<{
  authorizationUrl: string;
  accessCode: string;
  reference: string;
}>;

export type PaystackWebhookPayload = Readonly<{
  event: "charge.success" | "transfer.success" | "transfer.failed" | string;
  data: Readonly<{
    id?: number;
    reference: string;
    amount: number; // In kobo
    currency?: string;
    status: string;
    channel?: string;
    paid_at?: string;
    customer?: {
      email?: string;
      customer_code?: string;
    };
    metadata?: Record<string, unknown>;
  }>;
}>;

export type PlatformKillswitchInput = Readonly<{
  enabled: boolean;
  reason?: string;
  adminId: string;
}>;

export type PlatformKillswitchStatus = Readonly<{
  killswitchActive: boolean;
  reason?: string;
  updatedAt: string;
  updatedBy: string;
}>;
