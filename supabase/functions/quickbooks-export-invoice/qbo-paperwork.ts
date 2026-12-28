import { setupSandbox } from "./qbo-paperwork-setup.ts";
import { QBO_ENVIRONMENT } from "../_shared/quickbooks-config.ts";
import type { QuickBooksHandlerContext } from "../_shared/quickbooks-serve.ts";
import { refreshQuickBooksAccessTokenIfNeeded } from "../_shared/quickbooks-token.ts";
import { createJsonResponse } from "../_shared/supabase-clients.ts";
import {
  accountingProvider,
  DefinitiveRejection,
  unavailableReadiness,
} from "./qbo-paperwork-api.ts";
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

export type PaperworkContext = Pick<QuickBooksHandlerContext, "supabaseClient"> & {
  secrets: Pick<QuickBooksHandlerContext["secrets"], "clientId" | "clientSecret">;
};

type Operation =
  | "issue"
  | "ready"
  | "status"
  | "review"
  | "claim"
  | "finish"
  | "uncertain"
  | "rejected";

// Only return known validation text from the service procedure. Unexpected
// database messages can include identifiers, SQL or a user's typed notes.
const validation = new Set([
  "Review repair approval before invoicing. Check the signed scope and current charges.",
  "Resolve the holds first.",
  "The customer on the paper does not match. Verify the team or request owner confirmation for this payer.",
  "Select one machine.",
  "A visit already exists for this machine and day. Match it or document a separate visit.",
  "Match the earlier stock issue. Do not withdraw the same material again.",
  "Select an available stock item.",
  "Verify the stock location and select the item again.",
  "This part was issued on the selected job already. Match its original movement.",
  "Confirm one credit amount with evidence and no stock movement.",
  "Confirm the percentage fee, its base and supporting evidence.",
  "The percentage fee does not match the confirmed base.",
  "Insufficient stock for the combined quantities. Verify the item and bin.",
  "A credit cannot exceed the parts on this invoice.",
  "Reload the paper and check its status.",
  "This paper does not need an invoice.",
  "The connected payer or company changed. Check the new match and confirm it again.",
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
function paperStore(context: PaperworkContext, actor: string, org: string, id: string) {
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

async function access(context: PaperworkContext, org: string, originalRealm?: string) {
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
  return { realmId: data.realm_id, accessToken };
}

async function connect(context: PaperworkContext, org: string, originalRealm?: string) {
  const { realmId, accessToken } = await access(context, org, originalRealm);
  return accountingProvider(realmId, accessToken);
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

async function unresolved(store: Store, fingerprint: string, reason: string) {
  try {
    return (await store("uncertain", { fingerprint, reason })).slip;
  } catch {
    // A successful finish followed by a lost database acknowledgement must
    // never reopen a posted paper or trigger a second accounting request.
    return (await store("status")).slip;
  }
}

function checkFailure(error: unknown) {
  return error instanceof PaperworkError
    ? error.message
    : "QuickBooks did not confirm the original invoice. Check it again here. Stock is already recorded.";
}

/** A cron check and a member's explicit check both revalidate the current
 * actor's grant via the same RPC. This path cannot make a second POST. */
export async function checkOriginalPaper(
  context: PaperworkContext,
  actor: string,
  org: string,
  id: string,
) {
  const store = paperStore(context, actor, org, id);
  const { slip, claim } = await store("status");
  if (slip.state !== "pending" && slip.state !== "check") return slip;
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
    return await recordResult(store, expected, claim.fingerprint, claim.realmId, invoice);
  } catch (error) {
    return await unresolved(store, claim.fingerprint, checkFailure(error));
  }
}

async function readiness(context: PaperworkContext, actor: string, org: string, teamId: string) {
  // The service-only RPC verifies active owner/admin authority for this
  // organization AND membership of the team in it before any provider lookup.
  const { data, error } = await context.supabaseClient.rpc("paperwork_invoice", {
    p_action: "readiness",
    p_org: org,
    p_id: teamId,
    p_actor: actor,
    p_data: {},
  });
  if (error || !object(data)) {
    throw new PaperworkError(
      "An owner or administrator must check a team in this organization.",
      403,
    );
  }
  try {
    const provider = await connect(context, org);
    return await provider.readiness(data.customerId, data.payer);
  } catch {
    return unavailableReadiness(
      "Connect the correct QuickBooks company, then check this team again.",
    );
  }
}

async function prepare(
  context: PaperworkContext,
  store: Store,
  org: string,
  id: string,
  revision: number,
) {
  try {
    const { slip, customerId, payer } = await store("review", { revision });
    ensure(
      slip.revision === revision && (slip.state === "draft" || slip.state === "ready"),
      "This paper changed. Refresh and review the current figures.",
    );
    ensure(
      positiveId(customerId) && text(payer),
      "The bookkeeper needs to link this team to a verified QuickBooks customer.",
    );
    const paper = readPaper(slip);
    const provider = await connect(context, org);
    const { review, claim } = await provider.prepare(org, slip, id, paper, customerId, payer);
    if (slip.failure) await store("ready", { revision });
    return { provider, review, claim };
  } catch (error) {
    const reason = error instanceof PaperworkError ? error : new PaperworkError(
      "Your paper is saved. The bookkeeper needs to check the QuickBooks connection before billing.",
      503,
    );
    // Only known, employee-safe text is retained, and the RPC rechecks the
    // revision and permissions. A stale review cannot overwrite new work.
    if (reason.status !== 403) {
      await store("issue", { revision, reason: reason.message }).catch(() => undefined);
    }
    throw reason;
  }
}

async function processPaper(context: QuickBooksHandlerContext, actor: string, body: unknown) {
  if (context.req.method !== "POST" || !object(body) || !uuid(body.organizationId)) {
    throw new PaperworkError("Choose an organization before checking QuickBooks.", 400);
  }
  if (body.action === "paperwork_setup_review" || body.action === "paperwork_setup_confirm") {
    const org = body.organizationId;
    return {
      setup: await setupSandbox(
        context,
        actor,
        org,
        body,
        async (realmId) => (await access(context, org, realmId)).accessToken,
      ),
    };
  }
  if (body.action === "paperwork_readiness") {
    if (!uuid(body.teamId)) throw new PaperworkError("Choose the team to check.", 400);
    return { readiness: await readiness(context, actor, body.organizationId, body.teamId) };
  }
  if (!uuid(body.id) || typeof body.revision !== "number" || !Number.isSafeInteger(body.revision)) {
    throw new PaperworkError("Open the saved paper to review this invoice.", 400);
  }
  const { organizationId: org, id, revision, action } = body;
  if (action === "paperwork_check") {
    return { slip: await checkOriginalPaper(context, actor, org, id) };
  }
  const store = paperStore(context, actor, org, id);
  if (action === "paperwork_export") {
    const { slip } = await store("status");
    if (slip.state === "posted" || slip.state === "pending" || slip.state === "check") {
      return { slip };
    }
  }
  ensure(action === "paperwork_export" || action === "paperwork_review", "Review the paper first.");
  const { provider, review, claim } = await prepare(context, store, org, id, revision);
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
      dispatch.claim.customerId === claim.customerId &&
      dispatch.claim.environment === QBO_ENVIRONMENT,
    "The original invoice request needs to be checked.",
  );
  try {
    const invoice = await provider.submit(expected, fingerprint, id);
    return { slip: await recordResult(store, expected, fingerprint, realmId, invoice) };
  } catch (error) {
    if (error instanceof DefinitiveRejection) {
      await store("rejected", { fingerprint, reason: error.message });
      throw error;
    }
    return { slip: await unresolved(store, fingerprint, checkFailure(error)) };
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
