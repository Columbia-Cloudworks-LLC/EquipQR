import { requireSecret } from "../_shared/require-secret.ts";
import {
  createAdminSupabaseClient,
  createErrorResponse,
  createJsonResponse,
  createUserSupabaseClient,
  handleCorsPreflightIfNeeded,
  type RequestContext,
  requireUser,
  withCorrelationId,
} from "../_shared/supabase-clients.ts";
import { isDfyOperator } from "../_shared/dfy-operator.ts";
import {
  errorKinds,
  MAX_DESCRIPTION,
  MAX_SCREENSHOT,
  object,
  queryKinds,
  redact,
  safeRoute,
  validReplay,
} from "../_shared/ticket-data.ts";

const previewUrl = "https://uzvtxxvgjzstndbyrwxg.supabase.co";
const maxBytes = 1_050_000;
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const fixtureIds = new Set(
  [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((n) =>
    "bb0e8400-e29b-41d4-a716-44665544" + String(n).padStart(4, "0")
  ),
);

function exempt(user: Parameters<typeof isDfyOperator>[0], preview: boolean) {
  return isDfyOperator(user) ||
    (preview && !!user.email_confirmed_at && fixtureIds.has(user.id));
}

async function readBody(req: Request) {
  const reader = req.body?.getReader();
  if (!reader || Number(req.headers.get("content-length")) > maxBytes) {
    return null;
  }
  const decoder = new TextDecoder();
  let total = 0, text = "";
  while (true) {
    const part = await reader.read();
    if (part.done) break;
    total += part.value.length;
    if (total > maxBytes) {
      await reader.cancel();
      return null;
    }
    text += decoder.decode(part.value, { stream: true });
  }
  return JSON.parse(text + decoder.decode());
}

function validScreenshot(value: unknown): value is string {
  if (
    typeof value !== "string" || value.length > MAX_SCREENSHOT ||
    !value.startsWith("/9j/") || !/^[a-zA-Z0-9+/]+={0,2}$/.test(value)
  ) return false;
  try {
    const bytes = atob(value);
    if (!bytes.endsWith("\xff\xd9")) return false;
    // Canvas JPEGs have a JFIF marker and no EXIF/user comment segments.
    if (
      !bytes.startsWith("\xff\xd8\xff\xe0") || bytes.slice(6, 10) !== "JFIF"
    ) return false;
    for (
      let offset = 2;
      offset + 10 < bytes.length && bytes.charCodeAt(offset) === 255;
    ) {
      const marker = bytes.charCodeAt(offset + 1);
      if (marker === 0xe1 || marker === 0xfe) return false;
      const word = (i: number) =>
        (bytes.charCodeAt(offset + i) << 8) + bytes.charCodeAt(offset + i + 1);
      if (marker === 0xc0 || marker === 0xc2) {
        return word(5) > 0 && word(7) > 0 && word(5) <= 1600 && word(7) <= 1600;
      }
      if (word(2) < 2) return false;
      offset += 2 + word(2);
    }
  } catch {
    return false;
  }
  return false;
}

function parseReport(raw: unknown) {
  if (
    !object(raw) || typeof raw.requestId !== "string" ||
    !uuid.test(raw.requestId) ||
    typeof raw.description !== "string" ||
    raw.description.length > MAX_DESCRIPTION ||
    !object(raw.metadata)
  ) return null;
  const description = redact(raw.description);
  if (description.length < 10) return null;
  const evidence = raw.evidence ?? {};
  if (!object(evidence)) return null;
  const { screenshot, replay } = evidence;
  if (
    screenshot !== undefined &&
    (raw.includeScreenshot !== true || !validScreenshot(screenshot))
  ) return null;
  if (
    replay !== undefined && (raw.includeReplay !== true || !validReplay(replay))
  ) return null;
  // Rebuild every object, including the nested frame, to drop unexpected fields.
  return {
    requestId: raw.requestId,
    description,
    metadata: raw.metadata,
    diagnostics: raw.includeDiagnostics === true,
    evidence: {
      screenshot,
      replay: replay && {
        duration: replay.duration,
        height: replay.height,
        frames: replay.frames.map(({ ms, point, boxes }) => ({
          ms,
          point,
          boxes,
        })),
      },
    },
  };
}

function selectLog(values: unknown, allow: string[]) {
  return Array.isArray(values)
    ? values.filter((v) => typeof v === "string" && allow.includes(v)).slice(
      -10,
    )
    : [];
}
function diagnostics(raw: Record<string, unknown>, include: boolean) {
  const field = (v: unknown, pattern: RegExp) =>
    typeof v === "string" && pattern.test(v) ? v : "unknown";
  return {
    appVersion: field(raw.appVersion, /^\d{1,4}\.\d{1,4}\.\d{1,4}$/),
    commit: field(raw.commit, /^[a-f0-9]{7,40}$/),
    currentUrl: safeRoute(raw.currentUrl),
    browser: field(
      raw.browser,
      /^(Chrome|Safari|Firefox|Edge|Other)( \d{1,4})?$/,
    ),
    screenSize: field(raw.screenSize, /^\d{1,5}x\d{1,5}$/),
    offlineQueue: include && typeof raw.offlineQueue === "boolean"
      ? raw.offlineQueue
      : undefined,
    recentErrors: include ? selectLog(raw.recentErrors, errorKinds) : [],
    failedQueries: include ? selectLog(raw.failedQueries, queryKinds) : [],
  };
}

type Admin = ReturnType<typeof createAdminSupabaseClient>;
async function context(
  admin: Admin,
  userId: string,
  organizationId: unknown,
  include: boolean,
) {
  if (typeof organizationId !== "string" || !uuid.test(organizationId)) {
    return {};
  }
  const { data: member } = await admin.from("organization_members").select(
    "organization_id",
  )
    .eq("organization_id", organizationId).eq("user_id", userId).eq(
      "status",
      "active",
    ).maybeSingle();
  if (!member) return {};
  if (!include) return { organizationId };
  // Never collect actor details, names, record IDs, metadata, or changed values.
  const { data } = await admin.from("audit_log").select(
    "entity_type,action,created_at",
  )
    .eq("organization_id", organizationId).eq("actor_id", userId)
    .gte("created_at", new Date(Date.now() - 15 * 60_000).toISOString())
    .order("created_at", { ascending: false }).limit(30);
  const entities = [
    "equipment",
    "inventory_item",
    "organization_member",
    "preventative_maintenance",
    "team",
    "team_member",
    "work_order",
    "customer",
    "work_order_cost",
  ];
  const serverEvents = (data ?? []).filter((row) =>
    entities.includes(row.entity_type) &&
    ["INSERT", "UPDATE", "DELETE"].includes(row.action)
  ).map((row) =>
    new Date(row.created_at).toISOString() + " " + row.action + " " +
    row.entity_type
  );
  return { organizationId, serverEvents };
}

async function handle(req: Request, ctx: RequestContext) {
  const preflight = handleCorsPreflightIfNeeded(req);
  if (preflight) return preflight;
  if (req.method !== "POST") {
    return createErrorResponse("Method not allowed", 405, { req });
  }
  const auth = await requireUser(req, createUserSupabaseClient(req));
  if ("error" in auth) {
    return createErrorResponse(auth.error, auth.status, { req });
  }
  let raw: unknown;
  try {
    raw = await readBody(req);
  } catch {
    return createErrorResponse("Invalid JSON body", 400, { req });
  }
  if (raw === null) {
    return createErrorResponse("Payload too large", 413, { req });
  }
  const report = parseReport(raw);
  if (!report) return createErrorResponse("Invalid request", 400, { req });

  const url = requireSecret("SUPABASE_URL", { functionName: "create-ticket" });
  const preview = url === previewUrl;
  const branch = preview
    ? "preview"
    : url === "https://ymxkzronkhwxzcdcbnwq.supabase.co" ||
        url === "https://supabase.equipqr.app"
    ? "main"
    : "development";
  const { user } = auth;
  const admin = createAdminSupabaseClient();
  const metadata = {
    ...diagnostics(report.metadata, report.diagnostics),
    ...await context(
      admin,
      user.id,
      report.metadata.organizationId,
      report.diagnostics,
    ),
    traceId: uuid.test(ctx.correlationId)
      ? ctx.correlationId
      : crypto.randomUUID(),
    branch,
    instance: branch === "main" ? "production" : branch,
    diagnostics: report.diagnostics,
  };
  const { data, error } = await admin.rpc("enqueue_support_ticket", {
    p_user_id: user.id,
    p_request_id: report.requestId,
    p_description: report.description,
    p_metadata: metadata,
    p_evidence: report.evidence,
    p_exempt: exempt(user, preview),
  });
  if (error || !data) {
    return createErrorResponse("Failed to create ticket record", 503, { req });
  }
  if (data.retryAt) {
    const response = createJsonResponse({ retryAt: data.retryAt }, 429, {
      req,
    });
    response.headers.set(
      "Retry-After",
      String(
        Math.max(1, Math.ceil((Date.parse(data.retryAt) - Date.now()) / 1000)),
      ),
    );
    return response;
  }
  return createJsonResponse({ success: true, ticketId: data.ticketId }, 202, {
    req,
  });
}

export const __testables = {
  handle,
  parseReport,
  diagnostics,
  exempt,
  readBody,
  validScreenshot,
};
Deno.serve(withCorrelationId(handle));
