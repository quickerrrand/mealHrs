import { proxyVendorMealDrops } from "../proxy";

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return proxyVendorMealDrops(request, "PATCH", id);
}
