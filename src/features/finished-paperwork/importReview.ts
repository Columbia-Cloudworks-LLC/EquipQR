// Meter readings and test runs in service notes never become charges.
export function readDurations(raw: string) {
  const entries: { evidence: string; travel: boolean; quantity: number }[] = [];
  let review = /\b\d{1,2}:\d\d\b|\b\d+\s*[-–]\s*\d+\s*(?:am|pm|hours?|hrs?|mins?|minutes?)\b/i.test(raw);
  for (const part of raw.split(/\s*(?:[+;\n]|,(?!\d)|\.(?!\d)|\band\b)\s*/i)) {
    const matches = [...part.matchAll(/(\d+(?:\.\d+)?)\s*(hours?|hrs?|h|minutes?|mins?)\b/gi)];
    if (!matches.length) continue;
    if (matches.length > 1 || /\d\s*[-–/:]\s*\d/.test(part.split('@')[0]) || /\b(?:break|lunch|less|minus)\b/i.test(part)) {
      review = true;
      continue;
    }
    const [, value, unit] = matches[0];
    const travel = /\b(?:travel|drive|driving|drove|rt|road|return trip)\b/i.test(part);
    const quantity = Number(value) * (/^h/i.test(unit) ? 60 : 1);
    if ((travel && /\b(?:labor|site|shop)\b/i.test(part)) || !Number.isSafeInteger(quantity) || quantity < 1) {
      review = true;
      continue;
    }
    entries.push({ evidence: part.trim(), travel, quantity });
  }
  return { entries, review };
}

export function billingReview(status: string, billing: string) {
  const text = [status, billing].join('\n');
  const holds: string[] = [];
  const waiver = /\b(?:no (?:PO|purchase order) (?:is )?(?:required|needed)|(?:PO|purchase order) (?:is )?(?:waived|not (?:required|needed)))\b/i.test(text);
  const candidates = new Set([...text.matchAll(/\b(?:PO|purchase order)[ \t]*(?:number|no\.)?[ \t]*[#:]?[ \t]*([a-z\d][a-z\d-]*)\b/gi)]
    .map(m => m[1]).filter(id => /\d/.test(id)));
  const po = candidates.size === 1 ? [...candidates][0] : undefined;
  if (/\b(?:PO|purchase order)\b/i.test(text)) {
    if (candidates.size) holds.push('Verify PO');
    else if (waiver) holds.push('Confirm PO waiver');
    else if (/\b(?:received|attached|approved|provided)\b/i.test(text) &&
      !/\b(?:missing|not received|needs?|waiting|pending|hold for|no PO)\b/i.test(text)) holds.push('Verify PO');
    else holds.push('Missing PO');
  }
  const positive = text.replace(/\b(?:no|not(?: under)?|without|non)[ -]+(?:a )?warranty\b|\bwarranty (?:does not apply|expired|denied)\b/gi, '');
  const internal = /\b(?:do not bill|don['\u2019]t bill|no[ -]charge|warranty|internal rework|non[ -]?billable)\b/i.test(positive) ||
    /(?:^|\s)\$0(?:\.00)?(?:\s|$)/.test(status);
  const charge = /\b(?:bill (?:the )?(?:customer|client|in full)|billable|charge (?:the )?customer)\b/i.test(
    positive.replace(/\b(?:do not|don['\u2019]t|no)\s+(?:bill|charge)|non[ -]?billable/gi,''));
  if (internal) holds.push(charge ? 'Resolve billing conflict' : 'Confirm internal work');
  return { holds, po, internal };
}
