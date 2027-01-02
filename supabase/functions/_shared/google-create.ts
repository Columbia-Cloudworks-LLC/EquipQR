import type { SupabaseClient } from "npm:@supabase/supabase-js@2.45.0";
import { claimDelivery, requestDigest } from "./delivery-claim.ts";

// Only explicit validation, authorization or quota rejections establish that
// the create did not commit. Preserve the original error type for the handler.
export function googleCreationError(status: number, error: Error) {
  return Object.assign(error, {
    googleRejectedCreate: [400, 401, 403, 404, 413, 415, 422, 429].includes(status),
  });
}

// Identical submissions share an in-flight operation. A lost reply leaves a
// durable claim for reconciliation, without retaining document contents.
export async function googleCreate<T>(
  client: SupabaseClient, org: string, actor: string, source: unknown[],
  create: () => Promise<T>, identity: (created: T) => string,
): Promise<T> {
  const key = await requestDigest(source);
  const claim = await claimDelivery(client, "google-create", org, actor, key, key);
  if (!claim.acquired) throw new Error("Google export awaiting confirmation. Check Drive before retrying.");
  let result: T;
  try {
    result = await create();
  } catch (error) {
    if (error instanceof Error && "googleRejectedCreate" in error && error.googleRejectedCreate === true) {
      await claim.release();
    }
    throw error;
  }
  const id = identity(result);
  if (!id) throw new Error("Google export awaiting confirmation.");
  await claim.finish({ fileId: id });
  // Successful creates are distinct user actions. Only an unconfirmed
  // submission must remain blocked.
  await claim.release();
  return result;
}
