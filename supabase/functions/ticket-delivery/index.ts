import { requireSecret } from "../_shared/require-secret.ts";
import { createRemoteJWKSet, type JWTPayload, jwtVerify } from "npm:jose@6.3.1";
import {
  createAdminSupabaseClient,
  createErrorResponse,
  createJsonResponse,
  withCorrelationId,
} from "../_shared/supabase-clients.ts";
import { object, replaySvg, validReplay } from "../_shared/ticket-data.ts";

const REPO = "Columbia-Cloudworks-LLC/EquipQR-Support";
const ISSUES = "https://github.com/" + REPO + "/issues/";
const PREVIEW = "https://uzvtxxvgjzstndbyrwxg.supabase.co";
const ISSUER = "https://token.actions.githubusercontent.com";
const KEYS = createRemoteJWKSet(new URL(ISSUER + "/.well-known/jwks"));
const BUCKET = "ticket-evidence";
const LIFETIME = 7 * 86400;
type Admin = ReturnType<typeof createAdminSupabaseClient>;

// Trust only a short-lived job identity from the specific private repository,
// workflow and source ref. Never accept an app user or a fork.
function authorized(claims: JWTPayload) {
  return claims.repository_id === "1512803788" && claims.repository === REPO &&
    claims.repository_visibility === "private" &&
    claims.ref === "refs/heads/main" &&
    claims.workflow_ref ===
      REPO + "/.github/workflows/tickets.yml@refs/heads/main" &&
    ["schedule", "workflow_dispatch", "issues", "issue_comment"].includes(
      String(claims.event_name),
    );
}

async function cleanup(admin: Admin) {
  const cutoff = new Date(Date.now() - LIFETIME * 1000).toISOString();
  const { error } = await admin.from("ticket_deliveries").update({
    evidence: {},
  })
    .lt("created_at", cutoff).neq("evidence", "{}");
  if (error) throw Error("Evidence expiry failed");
  const bucket = admin.storage.from(BUCKET);
  const { data, error: listError } = await bucket.list("", {
    limit: 100,
    sortBy: { column: "created_at", order: "asc" },
  });
  if (listError) throw Error("Evidence listing failed");
  const expired = data.filter((file) =>
    file.created_at && Date.parse(file.created_at) < Date.parse(cutoff)
  );
  if (
    expired.length &&
    (await bucket.remove(expired.map((file) => file.name))).error
  ) throw Error("Evidence removal failed");
}

async function links(
  admin: Admin,
  id: string,
  evidence: Record<string, unknown>,
  createdAt: string,
) {
  const seconds = LIFETIME -
    Math.ceil((Date.now() - Date.parse(createdAt)) / 1000);
  const result: string[] = [];
  if (seconds < 60) return result;
  const bucket = admin.storage.from(BUCKET);
  async function sign(
    name: string,
    type: string,
    bytes: Uint8Array,
    label: string,
  ) {
    const path = id + name;
    const { error } = await bucket.upload(path, bytes, {
      contentType: type,
      cacheControl: "0",
      upsert: true,
    });
    if (error) throw Error("Evidence upload failed");
    const { data } = await bucket.createSignedUrl(path, seconds, {
      download: "equipqr-" + label.toLowerCase() + name,
    });
    if (!data?.signedUrl) throw Error("Signing failed");
    result.push("[" + label + "](" + data.signedUrl + ")");
  }
  if (typeof evidence.screenshot === "string") {
    await sign(
      ".jpg",
      "image/jpeg",
      Uint8Array.from(atob(evidence.screenshot), (c) => c.charCodeAt(0)),
      "Screenshot",
    );
  }
  if (validReplay(evidence.replay)) {
    await sign(
      ".svg",
      "image/svg+xml",
      new TextEncoder().encode(replaySvg(evidence.replay)),
      "Replay",
    );
  }
  return result;
}

function formatIssue(
  ticket: {
    id: string;
    description: string;
    created_at: string;
    metadata: Record<string, unknown>;
  },
  media: string[],
) {
  const m = ticket.metadata;
  const literal = ticket.description.replaceAll("@", "@\u200b").replaceAll(
    "`",
    "ʼ",
  )
    .replace(/<!--|-->/g, "").replaceAll("<", "‹").replaceAll(">", "›");
  const logs = (v: unknown) =>
    Array.isArray(v) && v.length ? v.join("\n") : "None";
  const marker = "<!-- equipqr-ticket:" + ticket.id + " -->";
  return {
    title: literal.replace(/\s+/g, " ").replace(/#(?=\d)/g, "＃").slice(0, 100)
      .trim() || "In-app issue report",
    labels: ["user-reported", "triage", "branch:preview", "instance:preview"],
    body: [
      "### What happened",
      "",
      "```text",
      literal,
      "```",
      "",
      "**Preview** · branch `preview` · build `" + m.commit + "` · app " +
      m.appVersion,
      "Page: `" + m.currentUrl + "` · " + m.browser + " · " + m.screenSize,
      "Organization: `" + (m.organizationId ?? "unavailable") + "` · " +
      ticket.created_at,
      "Report: `" + ticket.id + "` · trace: `" + m.traceId + "`",
      "",
      ...(media.length
        ? [
          media.join(" · ") +
          " (private links expire seven days after submission). Open the downloaded replay in a browser.",
        ]
        : []),
      "",
      ...(m.diagnostics
        ? [
          "<details><summary>Recent diagnostics</summary>",
          "",
          "```text",
          "Client errors",
          logs(m.recentErrors),
          "Failed queries",
          logs(m.failedQueries),
          "Offline queue enabled: " + (m.offlineQueue ?? "unknown"),
          "Server activity (15 minutes)",
          logs(m.serverEvents),
          "```",
          "",
          "</details>",
        ]
        : ["Optional diagnostics declined."]),
      "",
      "Only team comments starting with /reply are visible to the reporter.",
      marker,
    ].join("\n"),
    marker,
  };
}

async function next(admin: Admin) {
  const { data, error } = await admin.from("ticket_deliveries")
    .select(
      "ticket_id,evidence,tickets!inner(id,description,metadata,created_at)",
    )
    .is("delivered_at", null).order("created_at").limit(1).maybeSingle();
  if (error) throw Error("Queue unavailable");
  if (!data) return createJsonResponse({ empty: true });
  const ticket = Array.isArray(data.tickets) ? data.tickets[0] : data.tickets;
  if (!ticket || ticket.metadata.branch !== "preview") {
    throw Error("Invalid environment");
  }
  const media = await links(admin, ticket.id, data.evidence, ticket.created_at);
  return createJsonResponse({
    ticketId: ticket.id,
    since: ticket.created_at,
    ...formatIssue(ticket, media),
  });
}

async function acknowledge(admin: Admin, ticketId: string, number: number) {
  const url = ISSUES + number;
  const { data, error } = await admin.from("tickets").update({
    github_issue_number: number,
    github_issue_url: url,
  })
    .eq("id", ticketId).or(
      "github_issue_url.is.null,github_issue_url.eq." + url,
    ).select("id").single();
  if (!data || error) throw Error("Issue association failed");
  const result = await admin.from("ticket_deliveries").update({
    evidence: {},
    delivered_at: new Date().toISOString(),
  })
    .eq("ticket_id", ticketId);
  if (result.error) throw Error("Acknowledgement failed");
}

async function sync(
  admin: Admin,
  number: number,
  action: Record<string, unknown>,
) {
  const url = ISSUES + number;
  if (action.state === "closed" || action.state === "open") {
    const { error } = await admin.from("tickets").update({
      status: action.state,
      updated_at: new Date().toISOString(),
      closed_at: action.state === "closed" ? new Date().toISOString() : null,
    }).eq("github_issue_url", url);
    if (error) throw Error("Status sync failed");
  } else if (
    typeof action.comment === "string" &&
    action.comment.startsWith("/reply ") &&
    Number.isSafeInteger(action.commentId) && typeof action.author === "string"
  ) {
    const { data, error } = await admin.from("tickets").select("id").eq(
      "github_issue_url",
      url,
    ).maybeSingle();
    if (error) throw Error("Ticket lookup failed");
    const body = action.comment.slice(7, 5007).trim();
    if (!data || !body) return;
    const result = await admin.from("ticket_comments").upsert({
      ticket_id: data.id,
      github_comment_id: action.commentId,
      author: action.author,
      body,
      is_from_team: true,
    }, { onConflict: "github_comment_id", ignoreDuplicates: true });
    if (result.error) throw Error("Comment sync failed");
  }
}

Deno.serve(withCorrelationId(async (req) => {
  if (
    req.method !== "POST" ||
    requireSecret("SUPABASE_URL", { functionName: "ticket-delivery" }) !==
      PREVIEW
  ) {
    return createErrorResponse("Forbidden", 403);
  }
  let job: JWTPayload;
  try {
    const identity =
      req.headers.get("Authorization")?.match(/^Bearer (\S+)$/)?.[1] ?? "";
    const { payload } = await jwtVerify(identity, KEYS, {
      issuer: ISSUER,
      audience: PREVIEW + "/functions/v1/ticket-delivery",
      algorithms: ["RS256"],
      requiredClaims: ["exp", "iat", "nbf"],
      maxTokenAge: "5m",
    });
    if (!authorized(payload)) throw Error();
    job = payload;
  } catch {
    return createErrorResponse("Forbidden", 403);
  }
  const body = await req.json().catch(() => null);
  if (!object(body)) return createErrorResponse("Invalid request", 400);
  const admin = createAdminSupabaseClient();
  const dispatch = job.event_name === "schedule" ||
    job.event_name === "workflow_dispatch";
  try {
    if (dispatch && body.action === "cleanup") await cleanup(admin);
    else if (dispatch && body.action === "next") return await next(admin);
    else if (
      typeof body.number === "number" && Number.isSafeInteger(body.number) &&
      body.number > 0
    ) {
      if (
        dispatch && body.action === "ack" && typeof body.ticketId === "string"
      ) {
        await acknowledge(admin, body.ticketId, body.number);
      } else if (!dispatch && body.action === "sync") {
        await sync(admin, body.number, body);
      } else return createErrorResponse("Forbidden", 403);
    } else return createErrorResponse("Invalid request", 400);
    return createJsonResponse({ ok: true });
  } catch {
    return createErrorResponse("An unexpected error occurred", 503);
  }
}));

export const __testables = { authorized, formatIssue };
