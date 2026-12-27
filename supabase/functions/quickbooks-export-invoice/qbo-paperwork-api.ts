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
  itemNames,
  object,
  PaperworkError,
  positiveId,
  type readPaper,
  type SalesItem,
  text,
} from "./qbo-paperwork-lines.ts";
import { salesTaxLabel, verifySalesTax } from "./qbo-paperwork-tax.ts";

export class DefinitiveRejection extends PaperworkError {}

const itemSetup = Object.entries(itemNames).map(([kind, name]) => ({ kind, name }));

export function unavailableReadiness(reason: string) {
  return {
    ready: false,
    environment: QBO_ENVIRONMENT,
    realmId: null,
    company: null,
    payer: null,
    customerId: null,
    taxStatus: null,
    salesTax: null,
    taxIssue: null,
    issues: [reason],
    items: itemSetup.map(({ kind, name }) => ({
      kind,
      name,
      ready: false,
      taxable: null,
      issue: "Connect QuickBooks to check this item.",
    })),
  };
}

function setupFailure(error: unknown) {
  return error instanceof PaperworkError
    ? error.message
    : "QuickBooks could not confirm the setup. Check the connection and retry.";
}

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
        "QuickBooks rejected the invoice. Service and stock are saved. The bookkeeper can check the setup, then retry billing on this paper.",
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
    ensure(rows.length > 0, `The bookkeeper needs to add or activate “${name}” in QuickBooks.`);
    ensure(
      rows.length === 1,
      `The bookkeeper needs to resolve duplicate “${name}” items in QuickBooks.`,
    );
    ensure(
      object(item) && positiveId(item.Id) && item.Active === true && item.Name === name,
      `The bookkeeper needs to verify the exact name and active ID for “${name}” in QuickBooks.`,
    );
    ensure(
      item.Type === "Service" || item.Type === "NonInventory",
      `The bookkeeper needs to use a service or non-inventory item for “${name}” to avoid counting stock twice.`,
    );
    ensure(
      typeof item.Taxable === "boolean",
      `The bookkeeper needs to confirm the tax setting for “${name}” in QuickBooks.`,
    );
    return [name, { id: item.Id, taxable: item.Taxable }];
  }

  async function companyName() {
    const company = (await get(`companyinfo/${realmId}`)).CompanyInfo;
    ensure(
      object(company) && text(company.CompanyName),
      "The connected QuickBooks company could not be verified.",
    );
    return company.CompanyName;
  }

  async function verifyPayer(customerId: unknown, payer: unknown) {
    ensure(
      positiveId(customerId) && text(payer),
      "The bookkeeper needs to link this team to a QuickBooks customer.",
    );
    const customer = (await get(`customer/${customerId}`)).Customer;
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
    return {
      customerId,
      payer,
      taxable: customer.Taxable,
      defaultTaxCode: customer.DefaultTaxCodeRef,
      shipAddr: customer.ShipAddr,
    };
  }

  return {
    // Inspect every category even when one category or the payer is unavailable.
    // An unsuccessful readiness check cannot change QuickBooks or a paper.
    async readiness(customerId: unknown, payer: unknown) {
      const [company, customer, ...checks] = await Promise.allSettled(
        [
          companyName(),
          verifyPayer(customerId, payer),
          ...itemSetup.map(({ name }) => resolveItem(name)),
        ] as const,
      );
      const items = itemSetup.map(({ kind, name }, i) => {
        const check = checks[i];
        return {
          kind,
          name,
          ready: check.status === "fulfilled",
          taxable: check.status === "fulfilled" ? check.value[1].taxable : null,
          issue: check.status === "rejected" ? setupFailure(check.reason) : null,
        };
      });
      const issues = [company, customer].flatMap((check) =>
        check.status === "rejected" ? [setupFailure(check.reason)] : []
      );
      const verified = customer.status === "fulfilled" ? customer.value : null;
      let salesTax: string | null = null;
      let taxIssue: string | null = null;
      if (verified?.taxable && items.some((item) => item.taxable)) {
        try {
          salesTax = salesTaxLabel(await verifySalesTax(get, verified));
        } catch (error) {
          taxIssue = setupFailure(error);
          issues.push(taxIssue);
        }
      }
      return {
        ready: issues.length === 0 && items.every((item) => item.ready),
        environment: QBO_ENVIRONMENT,
        realmId,
        company: company.status === "fulfilled" ? company.value : null,
        payer: verified?.payer ?? null,
        customerId: verified?.customerId ?? null,
        taxStatus: verified ? (verified.taxable ? "Taxable" : "Exempt") : null,
        salesTax,
        taxIssue,
        issues,
        items,
      };
    },
    async prepare(
      org: string,
      slip: Record<string, unknown>,
      id: string,
      paper: ReturnType<typeof readPaper>,
      customerId: string,
      payer: string,
    ) {
      const names = Array.from(new Set(paper.lines.map((l) => l.item)));
      const [company, customer, refs] = await Promise.all([
        companyName(),
        verifyPayer(customerId, payer),
        Promise.all(names.map(resolveItem)),
      ]);
      const salesTax = customer.taxable && refs.some(([, item]) => item.taxable)
        ? await verifySalesTax(get, customer)
        : undefined;
      const expected = expectedInvoice(
        paper,
        id,
        customerId,
        customer.taxable,
        new Map(refs),
        salesTax,
      );
      const environment = QBO_ENVIRONMENT;
      const fingerprint = await invoiceSourceFingerprint({
        organizationId: org,
        id,
        revision: slip.revision,
        paper: slip.paper,
        companyName: company,
        customerId,
        payer,
        taxable: customer.taxable,
        environment,
        realmId,
        expected,
      });
      const taxStatus = customer.taxable
        ? salesTax ? salesTaxLabel(salesTax) : "No taxable items"
        : "Exempt · verified in QuickBooks";
      return {
        review: {
          fingerprint,
          payer,
          company,
          environment,
          realmId,
          taxStatus,
          customerMemo: expected.memo,
          descriptions: expected.lines.map(({ id, description }) => ({ id, description })),
          subtotalCents: expected.subtotalCents,
          taxCents: expected.hasTaxableLines ? null : 0,
          totalCents: expected.hasTaxableLines ? null : expected.subtotalCents,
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
