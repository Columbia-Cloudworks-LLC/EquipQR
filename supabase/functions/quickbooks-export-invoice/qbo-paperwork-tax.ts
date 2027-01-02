import {
  ensure,
  object,
  PaperworkError,
  positiveId,
  text,
  type VerifiedSalesTax,
} from "./qbo-paperwork-lines.ts";

type Read = (path: string) => Promise<Record<string, unknown>>;

const settingsIssue =
  "The bookkeeper needs to verify that sales tax is enabled in this QuickBooks company.";
const groupIssue =
  "The bookkeeper needs to confirm an active default sales tax group on this customer in QuickBooks.";
const addressIssue =
  "The bookkeeper needs to confirm this customer’s US shipping address in QuickBooks for automatic sales tax.";

function destination(raw: unknown): VerifiedSalesTax {
  // Only use the billing customer's own QuickBooks shipping destination.
  // BillAddr, the service site and browser input are never substitutes.
  ensure(
    object(raw) && text(raw.Line1) && text(raw.City) &&
      text(raw.CountrySubDivisionCode) && /^[A-Z]{2}$/i.test(raw.CountrySubDivisionCode) &&
      text(raw.PostalCode) && /^\d{5}(-\d{4})?$/.test(raw.PostalCode) &&
      (raw.Country == null ||
        (text(raw.Country) && /^(US|USA|United States( of America)?)$/i.test(raw.Country))),
    addressIssue,
  );
  const extra: Partial<Record<"Line2" | "Line3" | "Line4" | "Line5", string>> = {};
  for (const field of ["Line2", "Line3", "Line4", "Line5"] as const) {
    const value = raw[field];
    if (value == null || value === "") continue;
    ensure(text(value), addressIssue);
    extra[field] = value;
  }
  return {
    mode: "automatic",
    address: {
      Line1: raw.Line1,
      ...extra,
      City: raw.City,
      CountrySubDivisionCode: raw.CountrySubDivisionCode,
      PostalCode: raw.PostalCode,
      ...(text(raw.Country) ? { Country: raw.Country } : {}),
    },
  };
}

export async function verifySalesTax(
  get: Read,
  customer: { defaultTaxCode: unknown; shipAddr: unknown },
): Promise<VerifiedSalesTax> {
  const preferences = (await get("preferences").catch(() => {
    throw new PaperworkError(settingsIssue);
  })).Preferences;
  ensure(object(preferences) && object(preferences.TaxPrefs), settingsIssue);
  const prefs = preferences.TaxPrefs;
  ensure(prefs.UsingSalesTax === true, settingsIssue);
  if (prefs.PartnerTaxEnabled === true) return destination(customer.shipAddr);
  // Legacy US companies may omit PartnerTaxEnabled. Never guess the group
  // from the company's list of tax codes, its address or a configured rate.
  ensure(prefs.PartnerTaxEnabled === false || prefs.PartnerTaxEnabled === undefined, settingsIssue);
  const ref = customer.defaultTaxCode;
  ensure(object(ref) && positiveId(ref.value), groupIssue);
  const group = (await get("taxcode/" + ref.value).catch(() => {
    throw new PaperworkError(groupIssue);
  })).TaxCode;
  ensure(
    object(group) && group.Id === ref.value && group.Active === true &&
      group.TaxGroup === true && group.Taxable === true && text(group.Name) &&
      (ref.name == null || ref.name === group.Name),
    groupIssue,
  );
  return {
    mode: "manual",
    id: ref.value,
    name: group.Name,
    ...(text(group.SyncToken) ? { revision: group.SyncToken } : {}),
  };
}

export function salesTaxLabel(tax: VerifiedSalesTax) {
  return tax.mode === "manual"
    ? `QuickBooks manual tax · ${tax.name}`
    : `QuickBooks automatic tax · ${tax.address.City}, ${tax.address.CountrySubDivisionCode}`;
}
