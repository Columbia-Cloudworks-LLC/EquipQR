import {
  QBO_API_BASE,
  QBO_API_BASE_PRODUCTION,
  QBO_API_BASE_SANDBOX,
  QBO_ENVIRONMENT,
  withMinorVersion,
} from "../_shared/quickbooks-config.ts";
import { escapeQuickBooksQueryValue } from "./qbo-invoice-lines.ts";
import { invoiceSourceFingerprint } from "./qbo-invoice-review.ts";
import {
  ensure,
  type ExpectedInvoice,
  expectedInvoice,
  invoicePayload,
  object,
  PaperworkError,
  positiveId,
  type readPaper,
  type SalesItem,
  text,
} from "./qbo-paperwork-lines.ts";

export class DefinitiveRejection extends PaperworkError {}

/** Only an explicit, single validation fault can release the original dispatch lock.
 * A duplicate-number response or an ambiguous transport failure needs reconciliation. */
function invalidRequest(body: unknown) {
  if (!object(body) || body.Invoice || !object(body.Fault)) return false;
  const errors: unknown = body.Fault.Error;
  return body.Fault.type === "ValidationFault" && Array.isArray(errors) && errors.length === 1 &&
    object(errors[0]) && text(errors[0].code) && ["2010", "2020", "2500"].includes(errors[0].code);
}

export function accountingProvider(realmId: string, token: string) {
  ensure(
    positiveId(realmId) &&
      [QBO_API_BASE_SANDBOX, QBO_API_BASE_PRODUCTION].includes(QBO_API_BASE),
    "Confirm the QuickBooks company connection.",
  );
  const get = async (path: string, payload?: unknown) => {
    const response = await fetch(
      withMinorVersion(`${QBO_API_BASE}/v3/company/${realmId}/${path}`),
      {
        method: payload ? "POST" : "GET",
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        redirect: "error",
        signal: AbortSignal.timeout(15000),
        body: payload ? JSON.stringify(payload) : undefined,
      },
    );
    const body: unknown = await response.json();
    if (payload && response.status === 400 && invalidRequest(body)) {
      throw new DefinitiveRejection(
        "QuickBooks rejected the invoice. Review the shop setup before retrying.",
      );
    }
    ensure(
      response.ok && object(body) && !body.Fault,
      "Could not verify the QuickBooks response. Check the connection and try again.",
    );
    return body;
  };
  const find = async (table: "Item" | "Invoice", where: string) => {
    const query = `SELECT * FROM ${table} WHERE ${where} MAXRESULTS 2`;
    const result = (await get("query?query=" + encodeURIComponent(query))).QueryResponse;
    ensure(object(result), "QuickBooks could not check the requested records.");
    const rows: unknown = result[table] ?? [];
    ensure(Array.isArray(rows), "QuickBooks could not check the requested records.");
    return rows as unknown[];
  };

  async function resolveItem(name: string): Promise<[string, SalesItem]> {
    // A delegated invoice grant cannot edit the shop's chart of accounts or
    // deduct from QuickBooks inventory in addition to the recorded shop usage.
    const rows = await find(
      "Item",
      `Name = '${escapeQuickBooksQueryValue(name)}' AND Active = true`,
    );
    const item = rows[0];
    ensure(
      rows.length === 1 && object(item) && positiveId(item.Id) && item.Active === true &&
        item.Name === name && (item.Type === "Service" || item.Type === "NonInventory") &&
        typeof item.Taxable === "boolean",
      `Have the shop verify the active QuickBooks service or non-inventory item “${name}” and its tax setting.`,
    );
    return [name, { id: item.Id, taxable: item.Taxable }];
  }
  return {
    async prepare(
      org: string,
      slip: Record<string, unknown>,
      id: string,
      paper: ReturnType<typeof readPaper>,
      customerId: string,
      payer: string,
    ) {
      const names = Array.from(new Set(paper.lines.map((l) => l.item)));
      const [companyData, customerData, refs] = await Promise.all([
        get(`companyinfo/${realmId}`),
        get(`customer/${customerId}`),
        Promise.all(names.map(resolveItem)),
      ]);
      const company = companyData.CompanyInfo;
      const customer = customerData.Customer;
      ensure(
        object(company) && text(company.CompanyName),
        "The connected QuickBooks company could not be verified.",
      );
      ensure(
        object(customer) && customer.Id === customerId && customer.Active === true &&
          text(customer.DisplayName) && customer.DisplayName.trim() === payer.trim(),
        "The QuickBooks customer changed. Check the team’s billing account before posting.",
      );
      ensure(
        typeof customer.Taxable === "boolean",
        "QuickBooks could not verify the customer's tax status. Keep this paper on hold.",
      );
      ensure(
        !customer.CurrencyRef ||
          (object(customer.CurrencyRef) && customer.CurrencyRef.value === "USD"),
        "This customer uses another currency. Check the billing account before posting.",
      );
      const expected = expectedInvoice(paper, id, customerId, customer.Taxable, new Map(refs));
      const companyName = company.CompanyName;
      const environment = QBO_ENVIRONMENT;
      const fingerprint = await invoiceSourceFingerprint({
        organizationId: org,
        id,
        revision: slip.revision,
        paper: slip.paper,
        companyName,
        customerId,
        payer,
        taxable: customer.Taxable,
        environment,
        realmId,
        expected,
      });
      const taxStatus = customer.Taxable
        ? expected.hasTaxableLines ? "Taxable · QuickBooks calculates tax" : "No taxable items"
        : "Exempt · verified in QuickBooks";
      return {
        review: {
          fingerprint,
          payer,
          company: companyName,
          environment,
          realmId,
          taxStatus,
          subtotalCents: expected.subtotalCents,
        },
        claim: {
          revision: slip.revision,
          realmId,
          customerId,
          environment,
          fingerprint,
          expected,
          payer,
        },
      };
    },
    async submit(expected: ExpectedInvoice, fingerprint: string, id: string) {
      // Stable across an uncertain network result. The database claim is the
      // single dispatch gate, independent of QuickBooks request retention.
      const result = await get(
        `invoice?requestid=eq-paper-${id}`,
        invoicePayload(expected, fingerprint),
      );
      return result.Invoice;
    },
    async check(expected: ExpectedInvoice) {
      ensure(
        /^EQ-[\dA-F]{18}$/.test(expected.number),
        "The original invoice reference is missing.",
      );
      const matches = await find("Invoice", `DocNumber = '${expected.number}'`);
      ensure(
        matches.length === 1,
        "The original invoice is still unconfirmed. No second invoice was submitted.",
      );
      return matches[0];
    },
  };
}
