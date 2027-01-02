import tailwindcssPostcss from "@tailwindcss/postcss";
import { defineConfig } from "vitepress";
import type { DefaultTheme } from "vitepress";

const preview = process.env.VERCEL_GIT_COMMIT_REF === "preview";
const appOrigin = preview ? "https://preview.equipqr.app" : "https://equipqr.app";

type SidebarLink = { text: string; link: string };

const howToCategories: { id: string; label: string; articles: SidebarLink[] }[] = [
  {
    id: "get-started",
    label: "Get started",
    articles: [
      { text: "Create an account and organization", link: "create-account-and-organization" },
      { text: "Invite your team", link: "invite-team-members" },
    ],
  },
  {
    id: "account",
    label: "Your account",
    articles: [
      { text: "Reset your EquipQR password", link: "reset-password" },
      { text: "Accept an invitation", link: "accept-an-invitation" },
      { text: "Change your personal settings", link: "change-personal-settings" },
      { text: "Manage notifications", link: "manage-notifications" },
      { text: "Set up two-factor authentication", link: "set-up-two-factor-authentication" },
      { text: "Delete your account", link: "delete-your-account" },
    ],
  },
  {
    id: "field-work",
    label: "Technician field work",
    articles: [
      { text: "Request access from a QR tag", link: "request-qr-access" },
      { text: "Fill out a QR form", link: "submit-a-quick-form" },
      { text: "Submit a daily operator check-in", link: "submit-an-operator-check-in" },
      { text: "Scan equipment QR", link: "scan-equipment-qr" },
      { text: "Create work order from equipment", link: "create-work-order-from-equipment" },
      { text: "Update work order status", link: "update-work-order-status" },
      { text: "Add notes and photos", link: "add-notes-and-photos" },
      { text: "Complete a PM checklist", link: "complete-pm-checklist" },
      { text: "Consume inventory on a work order", link: "consume-inventory-on-work-order" },
      { text: "Use mobile quick actions", link: "use-mobile-quick-actions" },
      { text: "Work without a signal", link: "work-without-a-signal" },
    ],
  },
  {
    id: "work-orders",
    label: "Work orders",
    articles: [
      { text: "Take a service call before dispatch", link: "take-a-service-call" },
      { text: "Track a service request and parts", link: "track-a-service-request" },
      { text: "Log finished paperwork", link: "log-finished-paperwork" },
      { text: "Respond to a repair estimate", link: "respond-to-an-estimate" },
      { text: "Follow up on unpaid invoices", link: "follow-up-on-invoices" },
      { text: "Review completed work and invoices", link: "review-completed-work" },
      { text: "Check a visit with no recorded start", link: "confirm-starts" },
      { text: "Check work still in progress after 24 hours", link: "review-progress" },
      { text: "Follow up on held jobs and parts", link: "review-holds" },
      { text: "Find accepted work that needs planning", link: "review-planning" },
      { text: "Plan a visit and set the deadline", link: "plan-a-visit" },
      { text: "Request and review preventive maintenance", link: "request-preventive-maintenance" },
      { text: "Tell a requestor about a parts delay", link: "wait-for-parts" },
      { text: "Log labor on a work order", link: "log-labor" },
      { text: "Manage PM template on a work order", link: "manage-pm-template-on-work-order" },
      { text: "Triage submitted requests", link: "triage-submitted-requests" },
      { text: "Assign a work order", link: "assign-work-order" },
      { text: "Submit a request as Requestor", link: "submit-request-as-requestor" },
      { text: "Add follow-up notes as Requestor", link: "add-follow-up-notes-as-requestor" },
      { text: "Review work order reports", link: "read-reports" },
      { text: "Export a work order", link: "export-a-work-order" },
    ],
  },
  {
    id: "equipment",
    label: "Equipment and QR codes",
    articles: [
      { text: "Claim a tag and continue service history", link: "claim-tag-and-continue-history" },
      { text: "Build a preventive maintenance checklist", link: "create-pm-template" },
      { text: "Review a changed equipment manual", link: "review-manual-updates" },
      { text: "Review a service passport before release", link: "release-a-service-passport" },
      { text: "Set up automatic PM drafts", link: "automatic-pm-drafts" },
      { text: "Attach a PDF to equipment", link: "attach-equipment-documents" },
      { text: "Add an equipment note", link: "add-equipment-notes" },
      { text: "Find equipment by serial number", link: "find-equipment" },
      { text: "Acquire and sell equipment", link: "acquire-and-sell-equipment" },
      { text: "Rent and return equipment", link: "rent-and-return-equipment" },
      { text: "Deliver and transport equipment", link: "deliver-and-transport-equipment" },
      { text: "Track equipment financing and liens", link: "track-equipment-financing-and-liens" },
      { text: "Add equipment", link: "add-equipment" },
      { text: "Print equipment QR", link: "print-equipment-qr" },
      { text: "Set display image", link: "set-equipment-display-image" },
      { text: "Bulk edit equipment", link: "bulk-edit-equipment" },
      { text: "Use the fleet map", link: "use-fleet-map" },
      { text: "Apply a PM template to equipment", link: "apply-pm-template-to-equipment" },
    ],
  },
  {
    id: "inventory",
    label: "Inventory and parts",
    articles: [
      { text: "Recount and verify a received lot", link: "check-a-receipt" },
      { text: "Find parts to reorder", link: "find-parts-to-reorder" },
      { text: "Add inventory item", link: "add-inventory-item" },
      { text: "Manage storage locations", link: "manage-storage-locations" },
      { text: "Adjust quantity", link: "adjust-inventory-quantity" },
      { text: "Set up Parts Access", link: "set-up-parts-access" },
      { text: "Set up alternate part groups", link: "set-up-alternate-part-groups" },
      { text: "Bulk edit inventory", link: "bulk-edit-inventory" },
      { text: "Look up parts", link: "look-up-parts" },
    ],
  },
  {
    id: "teams",
    label: "Teams and roles",
    articles: [
      { text: "Create a team", link: "create-team" },
      { text: "Add team members", link: "add-team-member" },
      { text: "Use dedicated team views", link: "use-team-views" },
    ],
  },
  {
    id: "administration",
    label: "Administration",
    articles: [
      { text: "Export shop data", link: "export-shop-data" },
      { text: "Import a CSV file into your shop", link: "import-csv" },
      { text: "Review a QR access request", link: "review-qr-access" },
      { text: "Change organization settings", link: "change-organization-settings" },
      { text: "Transfer shop ownership", link: "transfer-ownership" },
      { text: "Set up daily operator check-ins", link: "set-up-operator-daily-check-ins" },
      { text: "Set up Quick Forms", link: "set-up-quick-forms" },
      { text: "Track private documents", link: "track-private-documents" },
      { text: "Grant EquipQR Support access", link: "grant-equipqr-support-access" },
    ],
  },
  {
    id: "integrations",
    label: "Integrations",
    articles: [
      { text: "Connect QuickBooks", link: "connect-quickbooks" },
      { text: "Map teams to QuickBooks customers", link: "map-teams-to-quickbooks-customers" },
      { text: "Export work order to QuickBooks", link: "export-work-order-to-quickbooks" },
      { text: "Connect Google Workspace", link: "connect-google-workspace" },
    ],
  },
  {
    id: "privacy-and-support",
    label: "Privacy and support",
    articles: [
      { text: "Report an issue", link: "report-an-issue" },
      { text: "Track reported issues", link: "track-reported-issues" },
      { text: "Submit a privacy request", link: "submit-privacy-request" },
      { text: "Check system status", link: "check-system-status" },
      { text: "Use the audit log", link: "use-audit-log" },
      { text: "Process privacy requests", link: "process-privacy-requests" },
    ],
  },
];

const tutorials: SidebarLink[] = [
  { text: "Navigation tour", link: "/product/tutorials/navigation-tour" },
  {
    text: "Upload images as a technician",
    link: "/product/tutorials/upload-images-as-a-technician",
  },
  {
    text: "Complete a PM job and invoice the job",
    link: "/product/tutorials/invoice-pm-job-in-quickbooks",
  },
];

const concepts: SidebarLink[] = [
  { text: "Welcome to EquipQR", link: "/product/concepts/welcome-to-equipqr" },
  { text: "Role overview", link: "/product/concepts/role-overview" },
  { text: "Work order lifecycle", link: "/product/concepts/work-order-lifecycle" },
  { text: "Example organization: Apex Repair", link: "/product/concepts/example-organization" },
  { text: "Teams and roles FAQ", link: "/product/concepts/teams-and-roles-faq" },
  { text: "Location sources and maps", link: "/product/concepts/location-sources-and-maps" },
  { text: "Daily Operator Check-Ins", link: "/product/concepts/operator-daily-check-ins" },
  { text: "Working offline", link: "/product/concepts/working-offline" },
  { text: "QuickBooks integration", link: "/product/concepts/quickbooks-integration" },
];

const pmTemplates: SidebarLink[] = [
  { text: "Overview", link: "/product/reference/pm-templates/" },
  { text: "Compressor PM", link: "/product/reference/pm-templates/compressor-pm-checklist" },
  { text: "Excavator PM", link: "/product/reference/pm-templates/excavator-pm-checklist" },
  { text: "Forklift PM", link: "/product/reference/pm-templates/forklift-pm-checklist" },
  { text: "Pull trailer PM", link: "/product/reference/pm-templates/pull-trailer-pm-checklist" },
  { text: "Scissor lift PM", link: "/product/reference/pm-templates/scissor-lift-pm-checklist" },
  { text: "Skid steer PM", link: "/product/reference/pm-templates/skid-steer-pm-checklist" },
];

const reference: DefaultTheme.SidebarItem[] = [
  { text: "Permissions", link: "/product/reference/permissions" },
  { text: "Organization roles", link: "/product/reference/organization-roles" },
  { text: "Team role matrix", link: "/product/reference/team-role-matrix" },
  { text: "Workflows", link: "/product/reference/workflows" },
  { text: "QuickBooks invoice mapping", link: "/product/reference/quickbooks-invoice-mapping" },
  { text: "Image upload quick reference", link: "/product/reference/image-upload-quick-reference" },
  { text: "PM templates", collapsed: true, items: pmTemplates },
];

/** One sidebar for all published product pages, grouped by document type. */
function productSidebar(): DefaultTheme.SidebarItem[] {
  return [
    { text: "Help Center", link: "/product/" },
    { text: "Tutorials", collapsed: false, items: tutorials },
    {
      text: "How-to guides",
      collapsed: false,
      items: howToCategories.map(({ id, label, articles }) => ({
        text: label,
        collapsed: true,
        items: [
          { text: "Overview", link: `/product/how-to/${id}/` },
          ...articles.map(({ text, link }) => ({ text, link: `/product/how-to/${id}/${link}` })),
        ],
      })),
    },
    { text: "Concepts", collapsed: true, items: concepts },
    { text: "Reference", collapsed: true, items: reference },
  ];
}

// https://vitepress.dev/reference/site-config
export default defineConfig({
  title: "EquipQR Help Center",
  description:
    "User guides, workflows, and how-tos for EquipQR fleet equipment management — technicians, managers, admins, and equipment owners.",
  lang: "en-US",
  // The shop interface is dark-only — force dark and hide the ineffective light toggle.
  appearance: "force-dark",
  lastUpdated: true,
  cleanUrls: true,
  srcDir: ".",
  // Only product/ is published. Engineering, operations, and records stay in the repository.
  srcExclude: [
    "engineering/**",
    "operations/**",
    "archive/**",
    "maintenance/**",
    "compliance/**",
    "rca/**",
    "audit-readiness/**",
    "README.md",
  ],
  sitemap: preview ? undefined : { hostname: "https://equipqr.info" },
  markdown: {
    config(md) {
      if (!preview) return;
      // Change only actual app links. Keep example URLs and other domains intact.
      md.core.ruler.after("inline", "preview-app-links", (state) => {
        for (const block of state.tokens) {
          for (const token of block.children ?? []) {
            if (token.type !== "link_open") continue;
            const href = token.attrGet("href");
            if (href?.match(/^https:\/\/equipqr\.app(?:\/|$)/)) {
              token.attrSet("href", appOrigin + href.slice("https://equipqr.app".length));
            }
          }
        }
      });
    },
  },
  vite: {
    define: {
      "import.meta.env.VITE_APP_ORIGIN": JSON.stringify(appOrigin),
      "import.meta.env.VITE_DEPLOY_ENV": JSON.stringify(process.env.VERCEL_ENV ?? ""),
    },
    css: {
      postcss: {
        plugins: [tailwindcssPostcss()],
      },
    },
  },
  head: [
    ...(preview ? [["meta", { name: "robots", content: "noindex, nofollow" }] as ["meta", Record<string, string>]] : []),
    ["link", { rel: "icon", href: "/favicon.ico", sizes: "32x32" }],
    ["link", { rel: "icon", href: "/eqr-logo/icon.svg", type: "image/svg+xml" }],
    ["link", { rel: "apple-touch-icon", href: "/eqr-logo/icon.svg" }],
    ["meta", { name: "theme-color", content: "#101214" }],
    [
      "meta",
      {
        name: "keywords",
        content:
          "EquipQR,docs,help center,support,fleet management,work orders,QR codes,CMMS",
      },
    ],
  ],
  themeConfig: {
    logo: { src: "/eqr-logo/icon.svg", alt: "EquipQR" },
    // Primary wordmark; CSS appends a secondary help label.
    siteTitle: preview ? "EquipQR Preview" : "EquipQR",

    search: {
      provider: "local",
    },

    nav: [
      { text: "Walkthroughs", link: "/#walkthroughs" },
      { text: "All guides", link: "/product/" },
      { text: "Permissions", link: "/product/reference/permissions" },
      { text: "PM Templates", link: "/product/reference/pm-templates/" },
      {
        text: "Open App",
        link: appOrigin,
        target: "_blank",
        rel: "noopener noreferrer",
      },
    ],

    sidebar: {
      "/product/": productSidebar(),
    },

    footer: {
      message:
        preview ? "EquipQR Help Center · Preview" : "EquipQR Help Center — product app at equipqr.app · status at status.equipqr.app",
      copyright: "Copyright © Columbia Cloudworks LLC",
    },
  },
});
