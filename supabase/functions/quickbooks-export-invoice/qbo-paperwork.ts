import { QBO_ENVIRONMENT } from "../_shared/quickbooks-config.ts";
import type { QuickBooksHandlerContext } from "../_shared/quickbooks-serve.ts";
import { refreshQuickBooksAccessTokenIfNeeded } from "../_shared/quickbooks-token.ts";
import { createJsonResponse } from "../_shared/supabase-clients.ts";
import { accountingProvider, DefinitiveRejection } from "./qbo-paperwork-api.ts";
import {
  ensure,
  type ExpectedInvoice,
  object,
  PaperworkError,
  positiveId,
  readPaper,
  text,
  verifyInvoice,
} from "./qbo-paperwork-lines.ts";

const uuid = (value: unknown): value is string =>
  typeof value === "string" && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(value);
const digest = (value: unknown): value is string =>
  typeof value === "string" && /^[\da-f]{64}$/.test(value);

type Operation = "status" | "review" | "claim" | "finish" | "uncertain" | "rejected";

// Only return known validation text from the service procedure. Unexpected
// database messages can include identifiers, SQL or a user's typed notes.
const validation = new Set([
  "Review the latest paper.",
  "Link a QuickBooks customer to this team first.",
  "The invoice or connected company changed. Review it again.",
  "Check the original job before invoicing.",
  "Resolve holds or check the current submission first.",
  "Enter the reference, team and actual service date.",
  "Confirm customer, invoice date and due date.",
  "Check the meter reading.",
  "Remove duplicate line or stock issue references.",
  "Service date differs from the completed job.",
  "Choose equipment or complete the new machine details.",
  "Complete the line description, quantity and usage.",
  "Use positive quantities and whole minutes.",
  "Only material lines have a parts source.",
  "Confirm the item and unit with the shop.",
  "Stock source changed. Select the item again.",
  "Confirm the stock conversion. Do not round stock counts.",
  "Confirm the original issue on this job.",
  "Stock on this job has changed.",
  "Document the waiver.",
  "Enter a verified price in cents or record a waiver.",
  "Record a waiver for a free line.",
  "Shop price changed. Check this line again.",
  "Supply the approved rate or document a paper override.",
  "Check the source cost and markup.",
  "Check the extended line price.",
  "Verify the charges against the approved subtotal and limit.",
  "This completed job has changed.",
  "This serial is already recorded. Choose the existing machine.",
  "This machine is no longer available on this team.",
  "Existing charges do not match this paper. Review the completed job first.",
]);

// All states, including recovery, pass through the same service-only RPC. It
// checks the authenticated actor's current organization, team and desk grants.
function paperStore(context: QuickBooksHandlerContext, actor: string, org: string, id: string) {
  return async (action: Operation, data: Record<string, unknown> = {}) => {
    const { data: result, error } = await context.supabaseClient.rpc("paperwork_invoice", {
      p_action: action,
      p_org: org,
      p_id: id,
      p_actor: actor,
      p_data: data,
    });
    if (error?.code === "P0001" && validation.has(error.message)) {
      throw new PaperworkError(error.message);
    }
    if (error?.code === "P0001" && error.message.startsWith("Stock is short or moved.")) {
      throw new PaperworkError(
        "Stock is short or moved. Check the bin and refresh the available counts.",
      );
    }
    if (error?.code === "42501" && error.message === "Stock access required.") {
      throw new PaperworkError(
        "Your team needs to grant stock access before you can record these parts.",
        403,
      );
    }
    if (error?.code === "42501") {
      throw new PaperworkError("Your invoice access for this team needs to be checked.", 403);
    }
    ensure(
      !error && object(result) && object(result.slip) && result.slip.id === id,
      "Refresh the desk and check the paper’s status, team, payer and stock before continuing.",
    );
    return {
      slip: result.slip,
      acquired: result.acquired === true,
      claim: result.claim,
      customerId: result.customerId,
      payer: result.payer,
    };
  };
}

async function connect(context: QuickBooksHandlerContext, org: string, originalRealm?: string) {
  const { supabaseClient, secrets } = context;
  const { data, error } = await supabaseClient.from("quickbooks_credentials")
    .select("id,organization_id,realm_id,access_token_expires_at,refresh_token_expires_at")
    .eq("organization_id", org).single();
  ensure(
    !error && data && data.organization_id === org && positiveId(data.realm_id) &&
      (!originalRealm || data.realm_id === originalRealm),
    "Check the connected QuickBooks company. This paper cannot be transferred to another company.",
  );
  const { accessToken } = await refreshQuickBooksAccessTokenIfNeeded(
    data,
    supabaseClient,
    secrets.clientId,
    secrets.clientSecret,
  );
  return accountingProvider(data.realm_id, accessToken);
}

type Store = ReturnType<typeof paperStore>;

async function recordResult(
  store: Store,
  expected: ExpectedInvoice,
  fingerprint: string,
  realmId: string,
  invoice: unknown,
) {
  const { receipt, ...metadata } = verifyInvoice(expected, fingerprint, invoice);
  return (await store("finish", {
    fingerprint,
    ...metadata,
    receipt: { ...receipt, realmId, environment: QBO_ENVIRONMENT },
  })).slip;
}

async function unresolved(store: Store, fingerprint: string) {
  try {
    return (await store("uncertain", { fingerprint })).slip;
  } catch {
    // A successful finish followed by a lost database acknowledgement must
    // never reopen a posted paper or trigger a second accounting request.
    return (await store("status")).slip;
  }
}

async function processPaper(context: QuickBooksHandlerContext, actor: string, body: unknown) {
  if (
    context.req.method !== "POST" || !object(body) || !uuid(body.organizationId) ||
    !uuid(body.id) || !Number.isSafeInteger(body.revision)
  ) {
    throw new PaperworkError("Open the saved paper to review this invoice.", 400);
  }
  const { organizationId: org, id, revision, action } = body;
  const store = paperStore(context, actor, org, id);
  if (action === "paperwork_check" || action === "paperwork_export") {
    const { slip, claim } = await store("status");
    if (slip.state === "posted") return { slip };
    const inFlight = slip.state === "pending" || slip.state === "check";
    if (action === "paperwork_check") {
      if (!inFlight) return { slip };
      // Only the immutable, service-written snapshot is used after a lost reply,
      // even if item prices, sales tax or the team's billing account changed.
      ensure(
        object(claim) && digest(claim.fingerprint) && claim.environment === QBO_ENVIRONMENT &&
          positiveId(claim.realmId) && object(claim.expected) &&
          claim.expected.customerId === claim.customerId && Array.isArray(claim.expected.lines),
        "Check the original request in the company where it was submitted.",
      );
      const provider = await connect(context, org, claim.realmId);
      const expected = claim.expected as ExpectedInvoice;
      try {
        const invoice = await provider.check(expected);
        return {
          slip: await recordResult(store, expected, claim.fingerprint, claim.realmId, invoice),
        };
      } catch {
        return { slip: await unresolved(store, claim.fingerprint) };
      }
    }
    if (inFlight) return { slip };
  }
  ensure(action === "paperwork_export" || action === "paperwork_review", "Review the paper first.");
  const { slip, customerId, payer } = await store("review", { revision });
  ensure(
    slip.revision === revision && (slip.state === "draft" || slip.state === "ready"),
    "This paper changed. Refresh and review the current figures.",
  );
  ensure(
    positiveId(customerId) && text(payer),
    "Link the team to a verified QuickBooks customer first.",
  );
  const paper = readPaper(slip);
  const provider = await connect(context, org);
  const { review, claim } = await provider.prepare(org, slip, id, paper, customerId, payer);
  if (action === "paperwork_review") return { review };

  const { expected, fingerprint, realmId } = claim;
  ensure(
    digest(body.fingerprint) && body.fingerprint === fingerprint,
    "The paper, payer, company or tax details changed. Review this invoice again.",
  );
  // The database rechecks the revision and billing destination under a
  // lock, commits stock once, then gives precisely one caller permission to POST.
  const dispatch = await store("claim", claim);
  if (!dispatch.acquired) return { slip: dispatch.slip };
  ensure(
    dispatch.slip.state === "pending" && object(dispatch.claim) &&
      dispatch.claim.fingerprint === fingerprint && dispatch.claim.realmId === realmId &&
      dispatch.claim.customerId === customerId && dispatch.claim.environment === QBO_ENVIRONMENT,
    "The original invoice request needs to be checked.",
  );
  try {
    const invoice = await provider.submit(expected, fingerprint, id);
    return { slip: await recordResult(store, expected, fingerprint, realmId, invoice) };
  } catch (error) {
    if (error instanceof DefinitiveRejection) {
      await store("rejected", { fingerprint });
      throw error;
    }
    return { slip: await unresolved(store, fingerprint) };
  }
}

export async function handlePaperwork(
  context: QuickBooksHandlerContext,
  actor: string,
  body: unknown,
) {
  const { req } = context;
  try {
    const result = await processPaper(context, actor, body);
    return createJsonResponse({ success: true, ...result }, 200, { req });
  } catch (error) {
    const reason = error instanceof PaperworkError ? error : new PaperworkError(
      "QuickBooks could not confirm the result. Refresh the desk and check the original invoice.",
      503,
    );
    return createJsonResponse({ success: false, error: reason.message }, reason.status, { req });
  }
}
