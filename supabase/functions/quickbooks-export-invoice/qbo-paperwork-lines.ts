/** Values here are read from the service-only, authorized paper snapshot.
 * Never build accounting data from charges, prices or recipients sent by the browser. */
import { isCalendarDate } from "./qbo-invoice-review.ts";
import {
  QBO_INVOICE_ITEM_NAMES,
  QBO_NON_TAXABLE_TAX_CODE_REF,
  QBO_TAXABLE_TAX_CODE_REF,
} from "../_shared/quickbooks-config.ts";

export class PaperworkError extends Error {
  constructor(message: string, readonly status = 409) {
    super(message);
  }
}

export function ensure(condition: unknown, message: string): asserts condition {
  if (!condition) throw new PaperworkError(message);
}

export function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function text(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== "";
}

export function positiveId(value: unknown): value is string {
  return typeof value === "string" && /^[1-9]\d*$/.test(value);
}

export const itemNames = {
  labor: QBO_INVOICE_ITEM_NAMES.labor,
  travel: Deno.env.get("QBO_INVOICE_TRAVEL_ITEM_NAME")?.trim() || "Travel",
  mileage: Deno.env.get("QBO_INVOICE_MILEAGE_ITEM_NAME")?.trim() || "Mileage",
  part: QBO_INVOICE_ITEM_NAMES.parts,
  supply: Deno.env.get("QBO_INVOICE_SUPPLIES_ITEM_NAME")?.trim() || "Shop Supplies",
  fee: Deno.env.get("QBO_INVOICE_FEE_ITEM_NAME")?.trim() || "Fees",
};

const money = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

// Exact half-up rounding on decimal quantities, including 40 minutes at an hourly rate.
// The slip RPC independently checks price provenance and recomputes the same subtotal.
function extended(qty: number, unitCents: number, time: boolean) {
  const [whole, fraction = ""] = String(qty).split(".");
  ensure(
    /^\d+$/.test(whole) && /^\d{0,6}$/.test(fraction),
    "Check the precision of the paper quantity.",
  );
  const numerator = BigInt(whole + fraction) * BigInt(unitCents);
  const divisor = (10n ** BigInt(fraction.length)) * (time ? 60n : 1n);
  return Number((2n * numerator + divisor) / (2n * divisor));
}

// Leave the paper, evidence and catalog aliases untouched. Only expand known
// shop shorthand at print time, after stock and price matching.
function customerDescription(written: string) {
  return written.trim()
    .replace(/\s+from shop stock$/i, "")
    .replace(/^env fee$/i, "Environmental fee")
    .replace(/\bAssy\.?$/i, "Assembly")
    .replace(/\bhyd (?=hose\b|oil\b)/i, "hydraulic ");
}

// A public, single-line memo from the exact saved paper under review.
// Never copy freeform service notes, dispatch, cost evidence or CSV rows.
function serviceMemo(paper: Record<string, unknown>) {
  const clean = (value: unknown) => text(value) ? value.trim().replace(/\s+/g, " ") : "";
  const po = clean(paper.po);
  const machine = object(paper.newEquipment) ? paper.newEquipment : {};
  const equipment = clean(paper.equipment) || clean(machine.name);
  const serial = clean(paper.serial) || clean(machine.serial);
  const meter = typeof paper.meter === "number"
    ? "Meter " + (paper.approximate === true ? "approx. " : "") + paper.meter
    : "";
  const summary = clean(paper.customerSummary);
  const memo = [
    "Paper " + clean(paper.reference),
    po && "PO " + po,
    "Service " + clean(paper.serviceDate),
    equipment,
    serial && (/^unit\b/i.test(serial) ? serial.replace(/^unit/i, "Unit") : "ID " + serial),
    meter,
    summary,
  ].filter(Boolean).join(" | ");
  ensure(
    (paper.customerSummary == null || typeof paper.customerSummary === "string") &&
      summary.length <= 100 && memo.length <= 1000,
    "Shorten the customer summary or machine details and review the invoice again.",
  );
  return memo;
}

function sale(line: unknown) {
  const invalid = "Check the price source, quantity and unit on every charge.";
  ensure(
    object(line) && text(line.id) && text(line.kind) &&
      (Object.hasOwn(itemNames, line.kind) || line.kind === "credit") &&
      text(line.description) && text(line.unit) && text(line.usage) &&
      ["stock", "prior", "outside", "none", "restock"].includes(line.usage),
    invalid,
  );
  const credit = line.kind === "credit";
  if (credit) {
    ensure(
      line.usage === "none" && !line.waived && line.quantity === 1 &&
        line.priceSource === "paper" &&
        text(line.evidence) && !line.itemId && !line.stockQuantity,
      "Record the returned core, its documented value and the return reference.",
    );
  }
  if (line.usage === "restock" || line.waived === true) return null;
  const { quantity, priceCents, kind } = line;
  const time = kind === "labor" || kind === "travel";
  ensure(
    money(priceCents) && priceCents > 0 && text(line.priceSource) &&
      typeof quantity === "number" && Number.isFinite(quantity) && quantity > 0 &&
      (!time || Number.isSafeInteger(quantity)),
    invalid,
  );
  const amountCents = extended(quantity, priceCents, time);
  ensure(money(amountCents) && amountCents > 0, invalid);
  // Express time in hours when hundredths are exact. Otherwise retain whole minutes
  // and the hourly rate in the description. Never round minutes to decimal hours.
  const perMinute = time && quantity % 3 !== 0;
  const qty = time && !perMinute ? quantity / 60 : quantity;
  const rate = perMinute ? Number((priceCents / 6000).toFixed(7)) : priceCents / 100;
  ensure(Math.round(qty * rate * 100 + 1e-7) === amountCents, invalid);
  const unit = time ? `${quantity} min at $${(priceCents / 100).toFixed(2)}/hr` : line.unit.trim();
  const label = kind[0].toUpperCase() + kind.slice(1);
  const written = customerDescription(line.description);
  const normalized = written.toLowerCase();
  const description = normalized === kind || normalized.startsWith(kind + " - ")
    ? written
    : label + " - " + written;
  const suffix = " (" + unit + ")";
  return {
    id: line.id,
    // A core credit offsets this invoice’s parts sales. It never moves inventory.
    item: credit ? itemNames.part : itemNames[kind as keyof typeof itemNames],
    description: normalized.endsWith(suffix.toLowerCase()) ? description : description + suffix,
    amountCents: credit ? -amountCents : amountCents,
    qty,
    rate: credit ? -rate : rate,
    kind,
  };
}

export function readPaper(slip: Record<string, unknown>) {
  const paper = slip.paper;
  ensure(
    object(paper) && paper.disposition === "invoice" && Array.isArray(paper.holds) &&
      paper.holds.length === 0 && Array.isArray(paper.lines),
    "Release the holds on this billable paper before creating an invoice.",
  );
  ensure(
    text(paper.reference) && isCalendarDate(paper.serviceDate) &&
      isCalendarDate(paper.invoiceDate) && isCalendarDate(paper.dueDate) &&
      paper.invoiceDate <= paper.dueDate,
    "Check the paper number, service date, invoice date and payment due date.",
  );
  const lines = paper.lines.map(sale).filter((line) => line !== null);
  const partsNet = lines.filter((line) => line.kind === "part" || line.kind === "credit")
    .reduce((sum, line) => sum + line.amountCents, 0);
  ensure(partsNet >= 0, "The core credit must be covered by parts charged on this paper.");
  const subtotalCents = lines.reduce((sum, line) => sum + line.amountCents, 0);
  ensure(
    money(subtotalCents) && subtotalCents > 0 &&
      new Set(lines.map((l) => l.id)).size === lines.length &&
      (slip.totalCents == null || slip.totalCents === subtotalCents) &&
      (paper.approvedCents == null || paper.approvedCents === subtotalCents) &&
      (paper.ceilingCents == null ||
        (money(paper.ceilingCents) && subtotalCents <= paper.ceilingCents)),
    "Check line totals against the approved paper amount and limit.",
  );
  return {
    serviceDate: paper.serviceDate,
    invoiceDate: paper.invoiceDate,
    dueDate: paper.dueDate,
    memo: serviceMemo(paper),
    ceilingCents: money(paper.ceilingCents) ? paper.ceilingCents : null,
    ceilingIncludesTax: paper.ceilingIncludesTax !== false,
    taxTreatment: paper.taxTreatment,
    lines,
    subtotalCents,
  };
}

export interface SalesItem {
  id: string;
  taxable: boolean;
}

export type VerifiedSalesTax =
  | { mode: "manual"; id: string; name: string; revision?: string }
  | {
    mode: "automatic";
    address: {
      Line1: string;
      Line2?: string;
      Line3?: string;
      Line4?: string;
      Line5?: string;
      City: string;
      CountrySubDivisionCode: string;
      PostalCode: string;
      Country?: string;
    };
  };

export function expectedInvoice(
  paper: ReturnType<typeof readPaper>,
  id: string,
  customerId: string,
  taxable: boolean,
  items: Map<string, SalesItem>,
  salesTax?: VerifiedSalesTax,
) {
  const lines = paper.lines.map((line) => {
    const item = items.get(line.item);
    ensure(item, "The shop needs to verify its QuickBooks items.");
    const chargeTax = taxable && item.taxable;
    return {
      ...line,
      itemId: item.id,
      chargeTax,
      taxCode: chargeTax ? (QBO_TAXABLE_TAX_CODE_REF || "TAX") : QBO_NON_TAXABLE_TAX_CODE_REF,
    };
  });
  ensure(
    paper.taxTreatment == null || paper.taxTreatment === (taxable ? "taxable" : "exempt"),
    "The paper and QuickBooks disagree on the customer's tax status. The bookkeeper needs to verify the exemption.",
  );
  const hasTaxableLines = lines.some((l) => l.chargeTax);
  ensure(
    !hasTaxableLines || !paper.ceilingIncludesTax || paper.ceilingCents === null,
    "The bookkeeper must verify the total including tax against the limit. QuickBooks calculates tax only after posting, so this paper is saved without an invoice.",
  );
  ensure(
    !hasTaxableLines || salesTax,
    "The bookkeeper needs to confirm sales tax in QuickBooks before invoicing.",
  );
  return {
    ...paper,
    lines,
    hasTaxableLines,
    salesTax: hasTaxableLines ? salesTax : undefined,
    totalCents: hasTaxableLines ? null : paper.subtotalCents,
    customerId,
    number: "EQ-" + id.replaceAll("-", "").slice(0, 18).toUpperCase(),
  };
}

export type ExpectedInvoice = ReturnType<typeof expectedInvoice>;

export function invoicePayload(expected: ExpectedInvoice, fingerprint: string) {
  return {
    CustomerRef: { value: expected.customerId },
    // Manual US tax requires both taxable lines and the customer's transaction group.
    // Automated tax uses the actual shipping destination. Never submit a calculated rate or amount.
    ...(expected.salesTax?.mode === "manual"
      ? { TxnTaxDetail: { TxnTaxCodeRef: { value: expected.salesTax.id } } }
      : {}),
    ...(expected.salesTax?.mode === "automatic" ? { ShipAddr: expected.salesTax.address } : {}),
    TxnDate: expected.invoiceDate,
    DueDate: expected.dueDate,
    DocNumber: expected.number,
    PrivateNote: "EquipQR paperwork " + fingerprint,
    CustomerMemo: { value: expected.memo },
    EmailStatus: "NotSet",
    AllowOnlineCreditCardPayment: false,
    AllowOnlineACHPayment: false,
    Line: expected.lines.map((l) => ({
      Amount: l.amountCents / 100,
      DetailType: "SalesItemLineDetail",
      Description: l.description,
      SalesItemLineDetail: {
        Qty: l.qty,
        UnitPrice: l.rate,
        ItemRef: { value: l.itemId },
        TaxCodeRef: { value: l.taxCode },
        ServiceDate: expected.serviceDate,
      },
    })),
  };
}

function toCents(amount: unknown, signed = false): number | null {
  if (signed && typeof amount === "number" && amount < 0) {
    const positive = toCents(-amount);
    return positive === null ? null : -positive;
  }
  if (typeof amount !== "number" || amount < 0) return null;
  const cents = Math.round(amount * 100);
  return money(cents) && Math.abs(cents - amount * 100) < 1e-5 ? cents : null;
}

/** Check provider facts even after a successful POST. A document number alone is never proof. */
export function verifyInvoice(expected: ExpectedInvoice, fingerprint: string, invoice: unknown) {
  const mismatch = "QuickBooks returned different invoice details. Check the original request.";
  const payload = invoicePayload(expected, fingerprint);
  ensure(
    object(invoice) && positiveId(invoice.Id) && invoice.DocNumber === expected.number &&
      invoice.PrivateNote === payload.PrivateNote &&
      object(invoice.CustomerMemo) && invoice.CustomerMemo.value === expected.memo &&
      object(invoice.CustomerRef) && invoice.CustomerRef.value === expected.customerId &&
      invoice.TxnDate === expected.invoiceDate && invoice.DueDate === expected.dueDate &&
      invoice.EmailStatus === "NotSet" &&
      invoice.AllowOnlineCreditCardPayment !== true && invoice.AllowOnlineACHPayment !== true &&
      Array.isArray(invoice.Line),
    mismatch,
  );
  const totalCents = toCents(invoice.TotalAmt);
  const taxCents = object(invoice.TxnTaxDetail)
    ? toCents(invoice.TxnTaxDetail.TotalTax)
    : expected.hasTaxableLines
    ? null
    : 0;
  // Claims recorded before tax snapshots existed still reconcile against the
  // original lines. Never reinterpret an old request using today's customer setup.
  if (expected.hasTaxableLines) {
    const taxableCents = expected.lines.reduce(
      (sum, line) => sum + (line.chargeTax ? line.amountCents : 0),
      0,
    );
    ensure(
      taxableCents <= 0 || (taxCents !== null && taxCents > 0),
      "QuickBooks returned no sales tax on a taxable amount. The bookkeeper needs to check the original invoice. Do not create another.",
    );
    const tax = expected.salesTax;
    if (tax?.mode === "manual") {
      ensure(
        object(invoice.TxnTaxDetail) && object(invoice.TxnTaxDetail.TxnTaxCodeRef) &&
          invoice.TxnTaxDetail.TxnTaxCodeRef.value === tax.id,
        "The bookkeeper needs to check the sales tax group on the original QuickBooks invoice. Do not create another.",
      );
    } else if (tax?.mode === "automatic") {
      const actual = invoice.ShipAddr;
      ensure(
        object(actual) && Object.entries(tax.address).every(([key, value]) => {
          const returned = actual[key];
          return text(returned) && returned.trim().toUpperCase() === value.trim().toUpperCase();
        }),
        "The bookkeeper needs to check the shipping address on the original QuickBooks invoice. Do not create another.",
      );
    }
  }
  ensure(
    totalCents !== null && taxCents !== null && (expected.hasTaxableLines || taxCents === 0) &&
      totalCents === expected.subtotalCents + taxCents &&
      (expected.ceilingCents == null || expected.ceilingIncludesTax === false ||
        totalCents <= expected.ceilingCents) &&
      toCents(invoice.Balance) === totalCents,
    mismatch,
  );
  const lines: unknown[] = invoice.Line.filter((l: unknown) =>
    !object(l) || l.DetailType !== "SubTotalLineDetail"
  );
  ensure(lines.length === expected.lines.length, mismatch);
  const pairs = expected.lines.map((l, i) => {
    const actual = lines[i];
    ensure(
      object(actual) && text(actual.Id) && actual.Description === l.description &&
        actual.DetailType === "SalesItemLineDetail" &&
        toCents(actual.Amount, l.amountCents < 0) === l.amountCents,
      mismatch,
    );
    const detail = actual.SalesItemLineDetail;
    ensure(
      object(detail) && object(detail.ItemRef) && detail.ItemRef.value === l.itemId &&
        detail.ServiceDate === expected.serviceDate && detail.Qty === l.qty &&
        typeof detail.UnitPrice === "number" && Math.abs(detail.UnitPrice - l.rate) < 1e-6 &&
        object(detail.TaxCodeRef) && detail.TaxCodeRef.value === l.taxCode,
      mismatch,
    );
    return [l.id, actual.Id];
  });
  ensure(new Set(pairs.map((pair) => pair[1])).size === lines.length, mismatch);
  return {
    receipt: { id: invoice.Id, number: expected.number, totalCents, taxCents },
    lineIds: Object.fromEntries(pairs),
    syncToken: invoice.SyncToken,
    lastUpdatedTime: object(invoice.MetaData) ? invoice.MetaData.LastUpdatedTime : undefined,
  };
}
