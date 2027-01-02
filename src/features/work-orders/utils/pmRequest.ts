// QR requests must survive offline replay without creating a checklist or
// granting access to templates. Keep this marker in sync with the alert title.
export const PM_REQUEST_PREFIX = '[PM request] ';

export function isPmRequest(title: string) {
  return title.startsWith(PM_REQUEST_PREFIX);
}

export function serviceRequestTitle(value: string, pmRequested: boolean) {
  const title = value.trim();
  return pmRequested && !isPmRequest(title) ? PM_REQUEST_PREFIX + title : title;
}
