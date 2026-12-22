import type { AddressId, CartItem, Order, VendorId } from "@mealhrs/domain";

// shortcut: pre-auth checkout shapes kept only so the existing repository/mock/web callers compile;
// the web customer agent moves CommerceRepository.checkout to CheckoutInput/CheckoutResponse in ./api, then delete these.
export type LegacyCheckoutInput = Readonly<{
  vendorId: VendorId;
  vendorName?: string;
  fulfillmentMode: "delivery" | "pickup";
  items: readonly CartItem[];
  addressId?: AddressId;
  deliveryAddress?: string;
  customerName: string;
  customerPhone: string;
  customerEmail: string;
  totalNgn: number;
  subtotalNgn?: number;
  deliveryFeeNgn?: number;
  packagingFeeNgn?: number;
}>;

export type LegacyCheckoutResponse = Readonly<{
  success: boolean;
  order: Order;
  paystackAuthorizationUrl?: string;
  paystackReference?: string;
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
