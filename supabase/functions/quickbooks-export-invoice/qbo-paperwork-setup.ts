import { claimDelivery } from "../_shared/delivery-claim.ts";
import {
  QBO_API_BASE,
  QBO_API_BASE_SANDBOX,
  QBO_ENVIRONMENT,
  withMinorVersion,
} from "../_shared/quickbooks-config.ts";
import type { QuickBooksHandlerContext } from "../_shared/quickbooks-serve.ts";
import { escapeQuickBooksQueryValue } from "./qbo-invoice-lines.ts";
import { invoiceSourceFingerprint } from "./qbo-invoice-review.ts";
import {
  ensure,
  itemNames,
  object,
  PaperworkError,
  positiveId,
  text,
} from "./qbo-paperwork-lines.ts";

type Context = Pick<QuickBooksHandlerContext, "supabaseClient">;

async function ownerOnly({ supabaseClient }: Context, actor: string, org: string) {
  const member = await supabaseClient.from("organization_members")
    .select("organization_id,user_id,role,status")
    .eq("organization_id", org).eq("user_id", actor).eq("role", "owner").eq("status", "active")
    .maybeSingle();
  const row = member.data;
  const denied = new PaperworkError("A signed-in owner with QuickBooks access is required.", 403);
  if (
    member.error || !row || row.user_id !== actor || row.organization_id !== org ||
    row.status !== "active" || row.role !== "owner"
  ) throw denied;
  const rights = await supabaseClient.rpc("can_user_manage_quickbooks", {
    p_user_id: actor,
    p_organization_id: org,
  });
  if (rights.error || rights.data !== true) throw denied;
}

function clean(value: unknown, limit: number) {
  ensure(
    text(value) && value.length <= limit && value === value.trim() &&
      /^[\p{L}\p{N} .,'&()#/-]+$/u.test(value),
    "Enter a single line of plain text for this training record.",
  );
  return value;
}

function targetFor(input: unknown) {
  ensure(object(input) && typeof input.taxable === "boolean", "Confirm an explicit tax setting.");
  const taxable = input.taxable;
  if (input.type === "item") {
    ensure(
      text(input.kind) && Object.hasOwn(itemNames, input.kind),
      "Choose a supported service category.",
    );
    const kind = input.kind as keyof typeof itemNames;
    return { type: "item" as const, kind, name: itemNames[kind], taxable };
  }
  ensure(
    input.type === "customer" && object(input.address),
    "Enter a training customer and a US address.",
  );
  const name = clean(input.name, 75);
  ensure(/^QA - [\p{L}\p{N}]/u.test(name), "Use a synthetic customer name beginning with QA - .");
  const { state, postalCode } = input.address;
  ensure(
    text(state) && /^[A-Z]{2}$/.test(state) && text(postalCode) &&
      /^\d{5}(-\d{4})?$/.test(postalCode),
    "Enter the two-letter US state and ZIP code.",
  );
  return {
    type: "customer" as const,
    name,
    taxable,
    address: {
      line1: clean(input.address.line1, 100),
      city: clean(input.address.city, 60),
      state,
      postalCode,
    },
  };
}

type Target = ReturnType<typeof targetFor>;
type Read = (path: string) => Promise<Record<string, unknown>>;

async function matches(get: Read, type: "item" | "customer", name: string) {
  const table = type === "item" ? "Item" : "Customer";
  const field = type === "item" ? "Name" : "DisplayName";
  const query = `SELECT * FROM ${table} WHERE ${field} = '${
    escapeQuickBooksQueryValue(name)
  }' AND Active IN (true,false) MAXRESULTS 2`;
  const result = (await get("query?query=" + encodeURIComponent(query))).QueryResponse;
  ensure(object(result), "QuickBooks could not check for existing or inactive names.");
  const rows: unknown = result[table] ?? [];
  ensure(Array.isArray(rows), "QuickBooks could not check for existing or inactive names.");
  return rows as unknown[];
}

// Never let the caller choose an account ID or create a new income account.
async function income(get: Read, name: string) {
  for (const source of [itemNames.labor, itemNames.part]) {
    if (source === name) continue;
    const rows = await matches(get, "item", source);
    const active = rows.filter((r) => object(r) && r.Name === source && r.Active === true);
    const item = active[0];
    if (
      rows.length > 1 || active.length !== 1 || !object(item) ||
      !["Service", "NonInventory"].includes(String(item.Type)) ||
      !object(item.IncomeAccountRef) || !positiveId(item.IncomeAccountRef.value)
    ) continue;
    const incomeId = item.IncomeAccountRef.value;
    const account = (await get("account/" + incomeId)).Account;
    if (
      object(account) && account.Id === incomeId && account.Active === true &&
      account.AccountType === "Income" && text(account.Name)
    ) {
      return { incomeId, incomeName: account.Name };
    }
  }
  throw new PaperworkError(
    "Verify an active income account on Labor or Parts in this sandbox first.",
  );
}

function addressPayload(target: Extract<Target, { type: "customer" }>) {
  const { line1, city, state, postalCode } = target.address;
  return {
    Line1: line1,
    City: city,
    CountrySubDivisionCode: state,
    PostalCode: postalCode,
    Country: "US",
  };
}

function matchesAddress(actual: unknown, target: Extract<Target, { type: "customer" }>) {
  const address = addressPayload(target);
  return object(actual) && actual.Line1 === address.Line1 && actual.City === address.City &&
    actual.CountrySubDivisionCode === address.CountrySubDivisionCode &&
    actual.PostalCode === address.PostalCode;
}

/** Two explicit owner actions. No arbitrary paths, account IDs, customer
 * updates, mail or production host are supported by this training flow. */
export async function setupSandbox(
  context: Context,
  actor: string,
  org: string,
  body: Record<string, unknown>,
  credentials: (realm: string) => Promise<string>,
) {
  if (QBO_ENVIRONMENT !== "sandbox" || QBO_API_BASE !== QBO_API_BASE_SANDBOX) {
    throw new PaperworkError("Training setup is available only in a QuickBooks sandbox.", 403);
  }
  ensure(positiveId(body.realmId), "Check the destination company before setup.");
  const realmId = body.realmId;
  const target = targetFor(body.target);
  await ownerOnly(context, actor, org);
  const token = await credentials(realmId);
  const url = `${QBO_API_BASE_SANDBOX}/v3/company/${realmId}/`;
  const headers = {
    Authorization: `Bearer ${token}`,
    Accept: "application/json",
    "Content-Type": "application/json",
  };
  const get: Read = async (path) => {
    const res = await fetch(withMinorVersion(url + path), {
      headers,
      redirect: "error",
      signal: AbortSignal.timeout(12000),
    });
    const data: unknown = await res.json();
    ensure(
      res.ok && object(data) && !data.Fault,
      "Check the sandbox company connection before setup.",
    );
    return data;
  };
  const companyInfo = (await get("companyinfo/" + realmId)).CompanyInfo;
  ensure(
    object(companyInfo) && text(companyInfo.CompanyName),
    "Verify the connected sandbox company.",
  );
  const account = target.type === "item" ? await income(get, target.name) : undefined;
  const preview = {
    ...target,
    ...account,
    company: companyInfo.CompanyName,
    realmId,
    environment: QBO_ENVIRONMENT,
  };
  const fingerprint = await invoiceSourceFingerprint({ org, actor, preview });
  const existing = await matches(get, target.type, target.name);
  const confirm = body.action === "paperwork_setup_confirm";
  if (!confirm) {
    ensure(
      !existing.length,
      "This name already exists in QuickBooks. Check active and inactive records.",
    );
    return { ...preview, fingerprint };
  }
  ensure(
    body.fingerprint === fingerprint,
    "The destination, tax or account changed. Review the sandbox setup again.",
  );

  // Use one durable lock per name in this tenant and realm, across all owners.
  // Provider-side request ID also protects against ambiguous responses.
  const key = await invoiceSourceFingerprint({
    org,
    realmId,
    type: target.type,
    name: target.name.toLowerCase(),
  });
  const where = { kind: "paperwork-setup", scope_id: org, actor_id: org, request_key: key };
  if (existing.length) {
    const prior = await context.supabaseClient.from("mutation_receipts").select("result").match(
      where,
    ).maybeSingle();
    const saved: unknown = prior.data?.result;
    const row = existing[0];
    ensure(
      !prior.error && existing.length === 1 && object(row) && row.Active === true &&
        object(saved) && saved.fingerprint === fingerprint && positiveId(saved.id) &&
        row.Id === saved.id,
      "This name already exists in QuickBooks. Check active and inactive records.",
    );
    return { ...preview, fingerprint, id: saved.id };
  }

  await ownerOnly(context, actor, org);
  const bound = await context.supabaseClient.from("quickbooks_credentials")
    .select("realm_id").eq("organization_id", org).single();
  ensure(
    !bound.error && bound.data?.realm_id === realmId,
    "The connected company changed. Review setup again.",
  );
  const payload = target.type === "item"
    ? {
      Name: target.name,
      Type: "Service",
      Taxable: target.taxable,
      IncomeAccountRef: { value: account?.incomeId },
    }
    : {
      DisplayName: target.name,
      Taxable: target.taxable,
      BillAddr: addressPayload(target),
      ShipAddr: addressPayload(target),
    };
  const claim = await claimDelivery(context.supabaseClient, where.kind, org, org, key, {
    fingerprint,
  });
  ensure(
    claim.acquired,
    "A request for this name already exists. Check the sandbox before trying again.",
  );
  const check =
    "QuickBooks has not confirmed setup. Check this exact name in the sandbox. No second request will be sent.";
  try {
    const response = await fetch(
      withMinorVersion(url + target.type + "?requestid=eq-setup-" + key.slice(0, 36)),
      {
        method: "POST",
        headers,
        redirect: "error",
        signal: AbortSignal.timeout(15000),
        body: JSON.stringify(payload),
      },
    );
    const data: unknown = await response.json();
    ensure(response.ok && object(data) && !data.Fault, check);
    const row = target.type === "item" ? data.Item : data.Customer;
    ensure(
      object(row) && positiveId(row.Id) && row.Active === true && row.Taxable === target.taxable,
      check,
    );
    if (target.type === "item") {
      ensure(
        row.Name === target.name && row.Type === "Service" && object(row.IncomeAccountRef) &&
          row.IncomeAccountRef.value === account?.incomeId,
        check,
      );
    } else {
      ensure(
        row.DisplayName === target.name && matchesAddress(row.BillAddr, target) &&
          matchesAddress(row.ShipAddr, target),
        check,
      );
    }
    await claim.finish({ id: row.Id, actor, fingerprint });
    return { ...preview, fingerprint, id: row.Id };
  } catch {
    throw new PaperworkError(check);
  }
}
