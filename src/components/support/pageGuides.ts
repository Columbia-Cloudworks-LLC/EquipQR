// Keep short labels in the app shell. The video catalog and transcripts load
// only on Support. Only send these static article names to the video player.
const tasks = {
  welcome: ['get-started/', 'Get started'],
  invite: ['get-started/invite-team-members', 'Invite the crew'],
  newTeam: ['teams/create-team', 'Create a team'],
  importData: ['administration/import-csv', 'Import a CSV file'],
  exportData: ['administration/export-shop-data', 'Export shop data'],
  requestAccess: ['field-work/request-qr-access', 'Request access to a machine'],
  claimTag: ['equipment/claim-tag-and-continue-history', 'Claim a tag and continue service history'],
  join: ['account/accept-an-invitation', 'Accept an invitation'],
  account: ['account/change-personal-settings', 'Change personal settings'],
  removeAccount: ['account/delete-your-account', 'Delete your account'],
  alerts: ['account/manage-notifications', 'Manage notifications'],
  security: ['account/set-up-two-factor-authentication', 'Protect your sign-in'],
  shop: ['administration/change-organization-settings', 'Change shop settings'],
  ownership: ['administration/transfer-ownership', 'Transfer shop ownership'],
  supportAccess: ['administration/grant-equipqr-support-access', 'Grant temporary support access'],
  checkIn: ['administration/set-up-operator-daily-check-ins', 'Set up daily check-ins'],
  forms: ['administration/set-up-quick-forms', 'Set up a QR form'],
  documents: ['administration/track-private-documents', 'Track private documents'],
  access: ['administration/review-qr-access', 'Review a QR access request'],
  updates: ['equipment/review-manual-updates', 'Review a manual update'],
  passport: ['equipment/release-a-service-passport', 'Release service history'],
  verifyStock: ['inventory/check-a-receipt', 'Verify a receipt'],
  holds: ['work-orders/review-holds', 'Follow up on held jobs'],
  progress: ['work-orders/review-progress', 'Check work in progress'],
  planning: ['work-orders/review-planning', 'Review accepted work'],
  plan: ['work-orders/plan-a-visit', 'Plan a visit'],
  pm: ['work-orders/request-preventive-maintenance', 'Request preventive maintenance'],
  waiting: ['work-orders/wait-for-parts', 'Record a wait for parts'],
  sales: ['equipment/acquire-and-sell-equipment', 'Record a purchase or sale'],
  notes: ['equipment/add-equipment-notes', 'Add a machine note'],
  addMachine: ['equipment/add-equipment', 'Add equipment'],
  defaultChecklist: ['equipment/apply-pm-template-to-equipment', 'Set a default checklist'],
  manuals: ['equipment/attach-equipment-documents', 'Attach a manual'],
  drafts: ['equipment/automatic-pm-drafts', 'Set up and review maintenance drafts'],
  editMachines: ['equipment/bulk-edit-equipment', 'Edit several machines'],
  template: ['equipment/create-pm-template', 'Build a maintenance checklist'],
  trips: ['equipment/deliver-and-transport-equipment', 'Record a delivery'],
  find: ['equipment/find-equipment', 'Find a machine'],
  sticker: ['equipment/print-equipment-qr', 'Print a QR label'],
  rental: ['equipment/rent-and-return-equipment', 'Record a rental or return'],
  image: ['equipment/set-equipment-display-image', 'Choose the main photo'],
  financing: ['equipment/track-equipment-financing-and-liens', 'Track a loan or lien'],
  map: ['equipment/use-fleet-map', 'Find a machine on the map'],
  photos: ['field-work/add-notes-and-photos', 'Add notes and photos'],
  checklist: ['field-work/complete-pm-checklist', 'Complete a maintenance checklist'],
  parts: ['field-work/consume-inventory-on-work-order', 'Record parts used'],
  start: ['field-work/create-work-order-from-equipment', 'Start a work order'],
  scan: ['field-work/scan-equipment-qr', 'Scan a machine label'],
  status: ['field-work/update-work-order-status', 'Update job status'],
  mobile: ['field-work/use-mobile-quick-actions', 'Use phone shortcuts'],
  offline: ['field-work/work-without-a-signal', 'Work offline'],
  google: ['integrations/connect-google-workspace', 'Connect Google Workspace'],
  quickBooks: ['integrations/connect-quickbooks', 'Connect QuickBooks'],
  invoice: ['integrations/export-work-order-to-quickbooks', 'Prepare a QuickBooks invoice'],
  customer: ['integrations/map-teams-to-quickbooks-customers', 'Link a team to a customer'],
  addStock: ['inventory/add-inventory-item', 'Add a part'],
  count: ['inventory/adjust-inventory-quantity', 'Correct a stock count'],
  editStock: ['inventory/bulk-edit-inventory', 'Edit several parts'],
  restock: ['inventory/find-parts-to-reorder', 'Find parts to reorder'],
  lookup: ['inventory/look-up-parts', 'Look up a part'],
  storage: ['inventory/manage-storage-locations', 'Set a storage location'],
  receiving: ['inventory/receive-a-shipment', 'Receive a shipment'],
  alternates: ['inventory/set-up-alternate-part-groups', 'Check alternate parts'],
  permissions: ['inventory/set-up-parts-access', 'Grant parts access'],
  serviceStatus: ['privacy-and-support/check-system-status', 'Check service status'],
  process: ['privacy-and-support/process-privacy-requests', 'Review a privacy request'],
  support: ['privacy-and-support/report-an-issue', 'Report an issue'],
  privacy: ['privacy-and-support/submit-privacy-request', 'Send a privacy request'],
  tickets: ['privacy-and-support/track-reported-issues', 'Track a support ticket'],
  audit: ['privacy-and-support/use-audit-log', 'Look up a shop change'],
  members: ['teams/add-team-member', 'Add a team member'],
  teams: ['teams/use-team-views', 'Find a team’s jobs and machines'],
  followUp: ['work-orders/add-follow-up-notes-as-requestor', 'Add details after submitting'],
  assign: ['work-orders/assign-work-order', 'Assign a technician'],
  estimate: ['work-orders/estimate-a-repair', 'Prepare a repair estimate'],
  export: ['work-orders/export-a-work-order', 'Export a work order'],
  paperwork: ['work-orders/log-finished-paperwork', 'Enter completed visits'],
  labor: ['work-orders/log-labor', 'Log labor'],
  attach: ['work-orders/manage-pm-template-on-work-order', 'Attach a checklist to a job'],
  reports: ['work-orders/read-reports', 'Read a report'],
  request: ['work-orders/submit-request-as-requestor', 'Request service'],
  phone: ['work-orders/take-a-service-call', 'Take a service call'],
  track: ['work-orders/track-a-service-request', 'Track a service request'],
  review: ['work-orders/triage-submitted-requests', 'Review new requests'],
} as const;

type Task = (typeof tasks)[keyof typeof tasks];

function guide(summary: string, first: Task, ...more: Task[]) {
  return { summary, tasks: [first, ...more] };
}

type Guide = ReturnType<typeof guide>;

const shop = guide('Owners and admins set the defaults everyone in the shop starts with.', tasks.shop, tasks.permissions, tasks.importData, tasks.exportData, tasks.ownership);
const template = guide('Owners and admins save inspection steps for technicians to reuse on future jobs.', tasks.template);
const preview = guide('Service teams can check the steps before choosing a checklist for a machine.', tasks.defaultChecklist, tasks.attach);
const alternates = guide('Parts staff can check which replacements fit and whether the swap works in both directions.', tasks.alternates);
const privacy = guide('Privacy staff review requests and record how the shop responded.', tasks.process);

export const dashboardGuides: Record<string, Guide> = {
  '/': guide('Shop teams can spot overdue jobs and machines that need attention first.',
    tasks.welcome, tasks.review, tasks.planning, tasks.progress, tasks.holds, tasks.find, tasks.request, tasks.pm, tasks.phone, tasks.offline),
  '/equipment': guide('Crews can find a machine, check its history or start a repair.',
    tasks.find, tasks.addMachine, tasks.manuals, tasks.updates, tasks.sticker, tasks.start, tasks.editMachines),
  '/equipment/bulk': guide('Staff with edit access can update several machines and check which rows saved.', tasks.editMachines),
  '/equipment/:equipmentId': guide('Crews can confirm this machine’s history and record what it needs next.',
    tasks.start, tasks.request, tasks.pm, tasks.manuals, tasks.updates, tasks.drafts, tasks.notes, tasks.image,
    tasks.sticker, tasks.checkIn, tasks.access, tasks.passport),
  '/scan': guide('Field crews can scan a sticker to open the right machine before requesting work.', tasks.scan, tasks.request, tasks.pm, tasks.requestAccess, tasks.claimTag),
  '/acquisitions': guide('Owners and admins can track a machine from purchase through sale.', tasks.sales, tasks.documents, tasks.passport),
  '/rentals': guide('Owners and admins can see who has each machine and when it should return.', tasks.rental),
  '/transport': guide('Owners and admins can plan deliveries and keep proof that equipment arrived.', tasks.trips),
  '/financing': guide('Owners and admins can see what the shop owes and which machines still have liens.', tasks.financing),
  '/private-evidence': guide('Owners and admins can see which private records are missing and attach them.', tasks.documents),
  '/finished-paperwork': guide('Office staff with access can enter finished visits, check parts and prepare invoices.',
    tasks.paperwork, tasks.invoice),
  '/work-orders': guide('Requestors report problems. Managers review requests and assign technicians.',
    tasks.request, tasks.pm, tasks.track, tasks.phone, tasks.review, tasks.planning, tasks.progress, tasks.holds, tasks.assign, tasks.plan, tasks.drafts, tasks.mobile),
  '/work-orders/:workOrderId': guide('Requestors can follow the repair. Technicians record progress, time and parts here.',
    tasks.track, tasks.followUp, tasks.status, tasks.planning, tasks.progress, tasks.holds, tasks.plan, tasks.waiting, tasks.photos, tasks.labor, tasks.parts,
    tasks.checklist, tasks.attach, tasks.assign, tasks.estimate, tasks.invoice, tasks.export),
  '/teams': guide('Shop staff can find the crew responsible for each machine and its jobs.', tasks.teams, tasks.newTeam, tasks.members),
  '/teams/:teamId': guide('Team members can check who works on these machines and which jobs are open.',
    tasks.teams, tasks.members, tasks.customer),
  '/fleet-map': guide('Dispatchers and technicians can check the last recorded location before a visit.', tasks.map),
  '/organization': shop,
  '/organization/settings': shop,
  '/organization/members': guide('Owners and admins invite people and choose what each person can do.',
    tasks.invite, tasks.access, tasks.members, tasks.permissions),
  '/organization/integrations': guide('Shop admins can connect staff accounts or prepare jobs for billing.',
    tasks.google, tasks.quickBooks, tasks.customer, tasks.invoice),
  '/organization/audit-log': guide('Owners and admins can check who changed a shop record and when.', tasks.audit),
  '/pm-templates': guide('Owners and admins choose preventive maintenance (PM) checklists for the crew.',
    tasks.template, tasks.defaultChecklist, tasks.attach, tasks.drafts, tasks.pm),
  '/pm-templates/new': template,
  '/pm-templates/:templateId/edit': template,
  '/pm-templates/:templateId': preview,
  '/pm-templates/:templateId/view': preview,
  '/notifications': guide('Check your latest alerts and open a job to see what changed.', tasks.alerts, tasks.track),
  '/settings': guide('Change your own profile and display preferences without changing shop defaults.',
    tasks.account, tasks.alerts, tasks.security, tasks.removeAccount),
  '/onboarding/workspace': guide('People with a work Google account can find or set up their shop.', tasks.google, tasks.join),
  '/onboarding/getting-started': guide('Shop owners can finish setup, then open Home to review work.',
    tasks.welcome, tasks.newTeam, tasks.addMachine, tasks.invite, tasks.progress, tasks.review, tasks.planning),
  '/reports': guide('Owners and admins export shop records. Viewers and requestors can download the work order summary they can access.', tasks.reports, tasks.export),
  '/operator-check-ins': guide('Shop admins can review daily inspections and spot issues operators reported.', tasks.checkIn),
  '/quick-forms': guide('Shop admins can share a QR form and review updates from the field.', tasks.forms),
  '/inventory': guide('Parts staff can check stock, find a bin and see what to reorder.',
    tasks.lookup, tasks.restock, tasks.receiving, tasks.addStock, tasks.storage, tasks.count, tasks.permissions),
  '/inventory/receiving': guide('Receiving staff can check incoming parts before adding them to stock.',
    tasks.receiving, tasks.verifyStock),
  '/inventory/bulk': guide('Parts managers and shop admins can update several parts and check which rows saved.', tasks.editStock),
  '/inventory/:itemId': guide('Parts staff can confirm the quantity and location before using this part.',
    tasks.count, tasks.storage, tasks.alternates, tasks.parts),
  '/part-lookup': guide('Parts staff can check what fits a machine and which substitutes are available.',
    tasks.lookup, tasks.alternates),
  '/alternate-groups': alternates,
  '/alternate-groups/:groupId': alternates,
  '/support': guide('For a repair, contact your shop. Use Support for help with EquipQR.',
    tasks.support, tasks.tickets, tasks.serviceStatus),
  '/dsr': privacy,
  '/dsr/:requestId': privacy,
};

const sections = new Map<string, Guide>([
  ['/settings#notifications', guide('To follow new requests, turn on alerts for your team and select Submitted.', tasks.alerts)],
  ['/settings#security', guide('Protect your sign-in with a second verification step.', tasks.security)],
  ['/settings#privacy', guide('Review the personal information you share with the shop.', tasks.account, tasks.privacy)],
  ['/organization#inventory', guide('Shop admins can set the default location for parts without their own address.', tasks.shop, tasks.storage)],
  ['/organization#support', guide('Owners can grant the EquipQR team temporary access to help with an issue.', tasks.supportAccess)],
  ['/organization#access', guide('Check which team you belong to and what you can do in this shop.', tasks.join, tasks.teams, tasks.ownership)],
  ['/organization#data', guide('Shop admins can review records and manage requests about personal data.', tasks.importData, tasks.exportData, tasks.process, tasks.privacy)],
  ['/organization#ownership', guide('Owners can review who will control the shop before transferring it.', tasks.ownership, tasks.shop)],
]);

const calendar = guide('Managers can set a deadline here. Share the agreed visit time on the work order.',
  tasks.plan, tasks.review, tasks.planning, tasks.progress, tasks.holds, tasks.assign, tasks.track);
const receiptReview = guide('Reviewers can check counts, labels and stock decisions before closing a receipt.',
  tasks.verifyStock, tasks.receiving);

export function guideForSection(path: string, hash: string, search: string) {
  const params = new URLSearchParams(search);
  const view = params.get('view');
  // Work Orders always shows overdue jobs in the list, even with a calendar URL.
  if (path === '/work-orders' && view === 'calendar' && params.get('date') !== 'overdue') return calendar;
  if (path === '/inventory/receiving' && view && ['Decisions', 'Report', 'Labels'].includes(view)) return receiptReview;

  const base = path === '/organization/settings' ? '/organization' : path;
  return sections.get(base + hash) ?? dashboardGuides[path];
}
