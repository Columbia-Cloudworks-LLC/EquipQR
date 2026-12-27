import type { Desk, Paper, PaperLine } from './contract';
import { addLine, counted, normalize } from './model';

type Source = Record<string, string>;

const amount = (value?: string) => {
  if (value == null) return;
  const dollars = value.replaceAll(',', '');
  if (!/^\d+(?:\.\d{1,2})?$/.test(dollars)) return;
  const cents = Math.round(Number(dollars) * 100);
  return Number.isSafeInteger(cents) && cents <= 999999999 ? cents : undefined;
};

function proposal(evidence: string, overrides: Partial<PaperLine>): PaperLine {
  return {
    id: crypto.randomUUID(),
    kind: 'part',
    description: evidence,
    evidence,
    needsReview: true,
    quantity: 1,
    unit: 'each',
    priceCents: null,
    priceSource: 'paper',
    usage: 'stock',
    ...overrides,
  };
}

const units: Record<string, string> = {
  x: 'each',
  each: 'each',
  ea: 'each',
  gal: 'gal',
  gallon: 'gal',
  qt: 'qt',
  quart: 'qt',
  tube: 'tube',
  ft: 'ft',
  feet: 'ft',
  foot: 'ft',
  oz: 'oz',
  lb: 'lb',
  bag: 'bag',
  can: 'can',
  pound: 'lb',
  set: 'set',
  kit: 'kit',
  pail: 'pail',
  bucket: 'pail',
  lug: 'each',
  pint: 'pt',
  pt: 'pt',
  bottle: 'bottle',
};
const quantityPrefix =
  /^(\d+(?:\.\d+)?)\s*(x|each|ea|gal(?:lon)?s?|qts?|quarts?|tubes?|ft|feet|foot|oz|lbs?|bags?|cans?|pounds?|sets?|kits?|pails?|buckets?|pints?|pts?|bottles?)?\s+/i;
const quantityKnown = /^\d+(?:\.\d+)?(?:\s*x|\s*(?:gal|qt|tube|ft|lb|oz|can|bag|each|pail|kit))?/i;
const priorText = /\b(?:qty|quantity)\s+reduced|\balready (?:issued|deducted|taken)|\bstock (?:count )?now\s+\d+/i;

function location(text: string, fallback: string) {
  return (
    /\b(?:Truck\s*#?\d+|Yard Rack\s*\d+|Hardware Bin\s*\d+|Bin\s+[a-z]-\d+|(?:Special )?Shelf\s+(?:[a-z]-)?\d+|Tank\s*#?\d+)\b/i.exec(
      text,
    )?.[0] ?? (/\bshop\b/i.test(text) ? 'Shop' : fallback)
  );
}

function fragments(text: string) {
  // A comma inside a part annotation is evidence about that part, never the next part.
  let depth = 0;
  let start = 0;
  const pieces: string[] = [];
  for (let i = 0; i < text.length; ++i) {
    if (text[i] === '(') ++depth;
    if (text[i] === ')') depth = Math.max(0, depth - 1);
    if (
      !depth &&
      (text[i] === ';' ||
        text[i] === '\n' ||
        (/[,+]/.test(text[i]) && /^\s*\d/.test(text.slice(i + 1))) ||
        (text[i] === ',' && /^\s+[a-z]/i.test(text.slice(i + 1))) ||
        (text[i] === '.' && /^\s+(?:Pulled|Shop stock|[0-9]+x)\b/i.test(text.slice(i + 1))))
    ) {
      pieces.push(text.slice(start, i));
      start = i + 1;
    }
  }
  pieces.push(text.slice(start));
  return pieces.map((s) => s.trim()).filter(Boolean);
}

// The lot is billed once, so the piece counts belong in its invoice description.
export function vendorDescription(contents: string, unit: string) {
  // Unrecognized supplier or pricing notes need a clerk's wording before confirmation.
  if (/[$%]|\b(?:cost|markup|freight|vendor|supplier|invoice|reorder|stock now)\b/i.test(contents)) return '';
  return unit === 'lot' ? contents : contents.replace(quantityPrefix, '');
}

function materials(raw: string): PaperLine[] {
  if (!raw.trim()) return [];
  const lines: PaperLine[] = [];
  let remaining = raw.trim();
  const vendor =
    /^((?:Special Order|Ordered from|Vendor Bill|Drop.shipped|Outside purchase)[^:\n]*):\s*(.*)$/is.exec(
      remaining,
    );
  if (vendor) {
    const purchase = vendor[2].split(/\.\s+(?=(?:Pulled|Shop stock|[0-9]+x)\b)/i);
    const pieces = purchase[0];
    const cost = amount(/(?:cost\s*\$|\$)([\d,]+(?:\.\d{1,2})?)(?=\s|,|\)|$)/i.exec(pieces)?.[1]);
    const markup = amount(/(\d+(?:\.\d+)?)%\s*markup/i.exec(pieces)?.[1]);
    const freight = amount(/\$([\d,.]+)\s*freight\b/i.exec(pieces)?.[1]);
    const contents = pieces.split(/(?:\(\s*|\s+[-–—]\s*)(?:cost\s*:?\s*)?\$/i)[0].trim();
    const count = Number(/^(\d+)\s*x/i.exec(contents)?.[1]);
    const unit = count > 1 || fragments(contents).length > 1 ? 'lot' : 'each';
    const calculated = cost != null && markup != null ? cost + Math.round((cost * markup) / 10000) : null;
    lines.push(
      proposal(vendor[1] + ': ' + pieces, {
        description: vendorDescription(contents, unit),
        source: vendor[1],
        usage: 'outside',
        quantity: 1,
        unit,
        includedPieces: contents,
        costCents: cost,
        markupBps: markup,
        priceCents: calculated,
      }),
    );
    if (freight != null) {
      lines.push(proposal(pieces, { kind: 'fee', description: 'Freight', priceCents: freight, usage: 'none' }));
    }
    remaining = purchase.slice(1).join('. ');
  }
  let area = 'Shop';
  for (const fragment of fragments(remaining)) {
    const evidence = fragment
      .trim()
      .replace(/\.\s*(?:No fluids consumed|Deduct from inventory as internal).*$/i, '');
    let text = evidence;
    const prefix = /^(?:Deduct shop stock|off truck\s*\d+|Pulled from [^:]+|Shop stock deduction)\s*:\s*/i.exec(
      text,
    );
    if (prefix) {
      area = location(prefix[0], 'Shop');
      text = text.slice(prefix[0].length);
    }
    text = text.replace(/^(?:grabbed|pulled)\s+/i, '').replace(/\.$/, '');
    if (!text || /^(?:no|none|n\/a|no parts|no fluids consumed|qty reduced from \d+ to \d+)$/i.test(text))
      continue;
    const match = quantityPrefix.exec(text);
    const qty = match ? Number(match[1]) : 0;
    let unit = units[(match?.[2] ?? 'each').toLowerCase().replace(/s$/, '')] ?? 'each';
    let description = text.slice(match?.[0].length || 0);
    if (/^(?:\d+-gal(?:lon)? )?(?:pails?|buckets?)\b/i.test(description)) unit = 'pail';
    else if (/^tube\b/i.test(description)) unit = 'tube';
    else if (/\bkit\b/i.test(description) && unit === 'each') unit = 'kit';
    else if (/\bbolts?\s*(?:&|and)\s*nuts?\b/i.test(description)) unit = 'set';
    const prior = priorText.test(text);
    const reorder = /\b(?:grab|reorder|order|restock)\s+(\d+)\b/i.exec(text);
    const source = location(text.split('(')[0], area);
    const bin = location(/\(([^()]+)\)/.exec(text)?.[1] ?? '', source);
    const itemSource = /\b(?:grab|reorder)\s+\d+\s+from/i.test(text) ? source : bin;
    description = description.replace(/\s*\((?:[^()]+)\)/g, '').trim() || description;
    if (quantityKnown.test(text) || /^shop\b/i.test(text) || !prior) {
      lines.push(
        proposal(evidence, {
          description,
          quantity: qty,
          unit,
          source: itemSource,
          usage: prior ? 'prior' : 'stock',
          priorRequired: prior || undefined,
        }),
      );
    }
    if (reorder) {
      lines.push(
        proposal(evidence, {
          description: 'Restock ' + description,
          quantity: Number(reorder[1]),
          unit,
          source: itemSource,
          usage: 'restock',
          priceSource: '',
        }),
      );
    }
  }
  return lines;
}

function charges(raw: string): PaperLine[] {
  const lines: PaperLine[] = [];
  for (const m of raw.matchAll(
    /(\d+(?:\.\d+)?)\s*(hrs?|hours?|mins?|minutes?)\b([^+.]*?(?:\$\d+(?:\.\d+)?\/hr)?)(?=\s*\+|\.\s|$)/gi,
  )) {
    const travel = /\b(?:travel|drive|driving|rt|road)\b/i.test(m[3]);
    const quantity = Number(m[1]) * (/^h/i.test(m[2]) ? 60 : 1);
    const rate = amount(/\$\s*([\d,.]+)\s*\/\s*hr/i.exec(m[0])?.[1]);
    lines.push(
      proposal(m[0], {
        kind: travel ? 'travel' : 'labor',
        description: travel ? 'Travel time' : 'Labor',
        quantity,
        unit: 'min',
        usage: 'none',
        priceCents: rate ?? null,
      }),
    );
  }
  for (const m of raw.matchAll(/(\d+(?:\.\d+)?)\s*(?:mi|miles?)\b/gi)) {
    lines.push(
      proposal(m[0], {
        kind: 'mileage',
        description: 'Mileage',
        quantity: Number(m[1]),
        unit: 'mi',
        usage: 'none',
      }),
    );
  }
  for (const phrase of raw.split(/\s*\+\s*|\.\s+|\n/)) {
    if (!/\b(?:fee|callout|supplies)\b/i.test(phrase)) continue;
    const evidence = phrase.trim().replace(/\.$/, '');
    const waived = /\bwaiv(?:e|ed)\b/i.test(evidence);
    const percentBps = amount(/(\d+(?:\.\d+)?)%/.exec(evidence)?.[1]);
    const price = amount(/\$\s*([\d,.]+)/.exec(evidence)?.[1]);
    const description = evidence
      .replace(/^(?:1x\s+|Add\s+|Waive\s+|\$\d+(?:\.\d+)?\s+|\d+(?:\.\d+)?%\s+)+/gi, '')
      .replace(/\s+applies$/i, '');
    lines.push(
      proposal(evidence, {
        kind: /supplies/i.test(evidence) ? 'supply' : 'fee',
        description,
        usage: 'none',
        priceCents: waived ? 0 : (price ?? null),
        priceSource: waived ? 'waived' : 'paper',
        waived,
        percentBps,
      }),
    );
  }
  return lines;
}

export function draftProposal(paper: Paper, source: Source) {
  const billing = source.labor_and_billing_notes ?? '';
  const material = source.parts_and_inventory_notes ?? '';
  const service = source.raw_tech_notes ?? '';
  const lines = [...charges(billing), ...materials(material)];
  if (/core credit/i.test(source.invoice_status_note ?? '')) {
    lines.push(
      proposal(source.invoice_status_note, {
        kind: 'credit',
        usage: 'none',
        description: 'Core return',
        evidence: '',
      }),
    );
  }
  const po = /\bPO\s*#\s*([a-z0-9][a-z0-9-]{2,})/i.exec(billing)?.[1];
  const related = /(?:rework on|follow.up (?:from|on))\s+(?:ticket|WO|order)\s*#?\s*([a-z0-9-]+)/i.exec(
    billing,
  )?.[1];
  const ceilingCents = amount(
    /(?:up to|limit(?: of)?|not to exceed)\s*\$([\d,]+(?:\.\d{1,2})?)/i.exec(service)?.[1],
  );
  const holds = new Set(paper.holds);
  if (lines.some((l) => l.priorRequired)) holds.add('Parts or stock');
  if (lines.some((l) => l.includedPieces && l.unit === 'lot')) holds.add('Vendor amount');
  if (lines.some((l) => l.percentBps)) holds.add('Percentage base');
  if (/\b(?:tax exempt cert|verify (?:the )?tax|exempt status)\b/i.test(billing)) holds.add('Tax exemption');
  if (/\bneeds? (?:a )?PO\b/i.test(billing) && !po) holds.add('Missing PO');
  if (/\bcore (?:credit|return)|\bold core\b/i.test([billing, material, source.invoice_status_note].join(' ')))
    holds.add('Core return');
  return {
    source,
    lines,
    holds: [...holds],
    po: paper.po || po,
    related: paper.related || related,
    ceilingCents: paper.ceilingCents ?? ceilingCents,
    taxTreatment: paper.taxTreatment ?? (/not tax exempt/i.test(billing) ? ('taxable' as const) : undefined),
  };
}

export function packageCount(lines: PaperLine[]) {
  return lines
    .filter((l) => l.kind === 'part' && l.usage !== 'restock')
    .reduce((n, l) => n + (l.includedPieces ? Math.max(1, fragments(l.includedPieces).length) : 1), 0);
}

// Only unique catalog codes and approved units can be suggested. A similar description
// or a partial serial is never enough to authorize taking inventory.
export function shopSuggestion(line: PaperLine, desk: Desk): PaperLine | undefined {
  if (
    !line.needsReview ||
    line.itemId ||
    line.priorRequired ||
    line.waived ||
    line.priceCents != null ||
    line.quantity <= 0
  )
    return;
  if (line.kind === 'labor' || line.kind === 'travel' || line.kind === 'mileage') {
    const rate = addLine(line.kind, desk);
    if (!rate.priceCents || (line.kind !== 'mileage' && !Number.isInteger(line.quantity))) return;
    return { ...line, priceCents: rate.priceCents, priceSource: 'shop', needsReview: false };
  }
  if (line.usage !== 'stock' || (!desk.grant?.issueStock && !desk.admin)) return;

  const candidate = stockCandidate(line, desk);
  if (!candidate || candidate.stockQuantity > candidate.item.available) return;
  const { item, rule, stockQuantity } = candidate;

  return {
    ...line,
    itemId: item.id,
    unit: rule.unit,
    source: item.location,
    stockQuantity,
    priceCents: rule.priceCents,
    priceSource: 'shop',
    needsReview: false,
  };
}

function stockCandidate(line: PaperLine, desk: Desk) {
  const text = ' ' + normalize(line.description).replace(/[^a-z0-9-]+/g, ' ') + ' ';
  const matches = desk.items.filter((i) => {
    const sku = normalize(i.sku);
    const place = normalize(i.location);
    const source = normalize(line.source ?? '');
    const exactSku = sku.length >= 3 && /\d/.test(sku) && text.includes(' ' + sku + ' ');
    const alias = desk.settings.units.some(
      (u) =>
        u.itemId === i.id &&
        normalize(u.unit) === normalize(line.unit) &&
        u.aliases?.some((a) => normalize(a) === normalize(line.description)),
    );
    return (
      (exactSku || alias) &&
      !!place &&
      !!source &&
      (place === source || (source !== 'shop' && place.endsWith(' ' + source)))
    );
  });
  if (matches.length !== 1) return;
  const item = matches[0];
  const rule = desk.settings.units.find((u) => u.itemId === item.id && normalize(u.unit) === normalize(line.unit));
  const stockQuantity = rule && counted(line.quantity, rule.factor);

  if (!rule || !stockQuantity) return;
  return { item, rule, stockQuantity };
}

export function suggestedPrior(line: PaperLine, paper: Paper, desk: Desk) {
  if (
    line.usage !== 'prior' ||
    !paper.workOrderId ||
    line.priorId ||
    line.itemId ||
    line.waived ||
    line.priceCents != null ||
    !line.evidence ||
    (!desk.admin && !desk.grant?.issueStock)
  )
    return;
  const candidate = stockCandidate(line, desk);
  if (!candidate) return;
  const { item, rule, stockQuantity } = candidate;
  const prior =
    desk.priorIssues?.filter(
      (m) =>
        m.workOrderId === paper.workOrderId &&
        m.itemId === item.id &&
        m.quantity === stockQuantity &&
        m.source === item.location &&
        m.eligible === true &&
        !paper.lines.some((l) => l.priorId === m.id),
    ) ?? [];
  if (prior.length !== 1) return;
  return { movement: prior[0], item, rule, stockQuantity };
}
