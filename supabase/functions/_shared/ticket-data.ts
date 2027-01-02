// Pure functions shared by the browser and Edge handlers. Only fixed UI labels,
// geometry and timing survive replay serialization, never HTML or input values.
export const MAX_DESCRIPTION = 5000;
export const MAX_SCREENSHOT = 700000;
export const MAX_REPLAY_MS = 30000;
export const MAX_FRAMES = 60;
export const MAX_BOXES = 64;

export function redact(text: string): string {
  return text
    .replace(
      /(?:authorization|(?:set-)?cookie|(?:x[-_])?api[-_ ]?key|password|(?:access[-_]|refresh[-_])?token|secret|session[-_]id)["']?\s*[:=][^\n\r]*/gi,
      "[secret removed]",
    )
    .replace(
      /\b(?:bearer|basic)\s+\S+|\beyJ[\w-]+\.[\w-]+\.[\w-]+|\b(?:gh[pousr]_|github_pat_|sk[-_]|sb_secret_)[\w-]+/gi,
      "[secret removed]",
    )
    .replace(/https?:\/\/\S+|[?#][^\s]*=[^\s]*/gi, "[link removed]")
    .replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi, "[email removed]")
    .replace(/(?:\+?\d[ ().-]?){10,15}/g, "[phone removed]")
    .replace(
      /[\u0000-\u0008\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g,
      "",
    )
    .trim().slice(0, MAX_DESCRIPTION);
}

const routes = new Set([
  "equipment",
  "work-orders",
  "teams",
  "organization",
  "inventory",
  "settings",
  "support",
  "customers",
  "parts",
  "reports",
  "maintenance",
  "schedule",
  "notifications",
  "profile",
  "fleet",
  "scan",
  "billing",
  "vendors",
  "locations",
]);
export function safeRoute(value: unknown) {
  const segment = typeof value === "string"
    ? value.split(/[?#]/)[0].split("/")[2]
    : "";
  return routes.has(segment) ? "/dashboard/" + segment : "/dashboard";
}

export const uiLabels = [
  "",
  "Save",
  "Cancel",
  "Close",
  "Delete",
  "Edit",
  "Add",
  "New",
  "Next",
  "Back",
  "Submit",
  "Continue",
  "Search",
  "Filter",
  "Filters",
  "Work Orders",
  "Dashboard",
  "Equipment",
  "Teams",
  "Inventory",
  "Customers",
  "Settings",
  "Support",
  "Create",
  "Scan",
  "Reports",
  "Details",
  "Parts",
  "New Work Order",
  "Add Equipment",
  "Save Changes",
  "Open",
  "Complete",
  "Start",
  "Stop",
  "Update",
  "Overview",
  "Maintenance",
  "Schedule",
  "Notes",
  "Reset",
  "Apply",
  "View",
  "Assign",
  "Log Hours",
  "Error",
  "Loading",
  "Retry",
  "Refresh",
  "Report issue",
  "Organization",
  "Notifications",
];
export const errorKinds = [
  "Network error",
  "Permission denied",
  "Request failed",
  "Timeout",
  "TypeError",
  "RangeError",
  "ReferenceError",
  "SyntaxError",
  "Console error",
];
export const queryKinds = [
  "equipment",
  "workOrders",
  "work-orders",
  "teams",
  "inventory",
  "organizations",
  "customers",
  "tickets",
  "profiles",
  "maintenance",
  "parts",
  "other",
];

// Coordinates use a 1000-unit grid. The last fields index a fixed palette and label list.
export interface ReplayFrame {
  ms: number;
  boxes: number[][];
  point: number[];
}
export interface Replay {
  duration: number;
  height: number;
  frames: ReplayFrame[];
}

export function object(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function integer(value: unknown, max: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 &&
    value <= max;
}
function coordinates(items: unknown, length: number): items is number[] {
  return Array.isArray(items) && items.length === length &&
    items.every((n) => integer(n, 4000));
}
export function validReplay(value: unknown): value is Replay {
  if (
    !object(value) || !integer(value.duration, MAX_REPLAY_MS) ||
    !value.duration ||
    !integer(value.height, 4000) || !value.height ||
    !Array.isArray(value.frames) ||
    !value.frames.length || value.frames.length > MAX_FRAMES
  ) return false;
  let last = -1;
  const duration = value.duration;
  return value.frames.every((frame) => {
    if (
      !object(frame) || !integer(frame.ms, duration) || frame.ms <= last ||
      !(coordinates(frame.point, 2) || coordinates(frame.point, 0)) ||
      !Array.isArray(frame.boxes) || frame.boxes.length > MAX_BOXES
    ) return false;
    last = frame.ms;
    return frame.boxes.every((box) =>
      coordinates(box, 6) && box[4] <= 3 && box[5] < uiLabels.length
    );
  });
}

// Generate an inert, self-contained animated image. No user-supplied strings,
// copied markup, script, foreignObject, href or network resources are permitted.
export function replaySvg(replay: Replay): string {
  const colors = ["#e2e8f0", "#cee6ff", "#fef3c7", "#ccfbf1"];
  const frames = replay.frames.map(({ boxes, point, ms }, index) => {
    const shapes = boxes.map(([x, y, w, h, color, label]) =>
      '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h +
      '" rx="5" fill="' + colors[color] + '"/>' +
      (label && w > 6 * uiLabels[label].length && h > 12
        ? '<text x="' + (x + 5) + '" y="' + (y + h / 2 + 4) + '">' +
          uiLabels[label] + "</text>"
        : "")
    ).join("");
    const end = replay.frames[index + 1]?.ms ?? replay.duration;
    const marker = point.length
      ? '<circle cx="' + point[0] + '" cy="' + point[1] +
        '" r="14" fill="#e11d48"/>'
      : "";
    return '<g visibility="hidden"><set attributeName="visibility" to="visible" begin="' +
      ms +
      'ms" dur="' + Math.max(1, end - ms) + 'ms" ' +
      (index === replay.frames.length - 1 ? 'fill="freeze"' : "") + "/>" +
      shapes + marker + "</g>";
  });
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 ' +
    replay.height +
    '" font-family="sans-serif" font-size="13" fill="#172554"><rect width="100%" height="100%" fill="white"/>' +
    frames.join("") + "</svg>";
}
