import { updateMirroredWorkOrders } from "../quickbooks-sync-invoice-status/mirror-work-orders.ts";
import { createRedactedLogStep } from "../_shared/redacted-logger.ts";

const logStep = createRedactedLogStep("QUICKBOOKS-EXPORT-INVOICE");

export async function updateWorkOrderInvoiceMirror(
  client: Parameters<typeof updateMirroredWorkOrders>[0],
  params: Parameters<typeof updateMirroredWorkOrders>[1] & { workOrderId: string },
): Promise<void> {
  // A mirror outage must not turn a confirmed provider write into a new export.
  try {
    await updateMirroredWorkOrders(client, params);
  } catch {
    logStep("Mirror update failed after successful export", { workOrderId: params.workOrderId });
  }
}
