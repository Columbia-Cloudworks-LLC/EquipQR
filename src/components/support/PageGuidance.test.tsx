import { createRoutesFromElements, Link, MemoryRouter } from 'react-router-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import catalog from '../../../docs/.vitepress/theme/walkthroughs.json';
import { dashboardRouteElements } from '@/routes/DashboardRoutes';
import { PageGuidance } from './PageGuidance';
import { VideoGuideLink } from './VideoGuideLink';
import { dashboardGuides, guideForSection } from './pageGuides';

function openGuides(path: string) {
  render(<MemoryRouter initialEntries={[path]}><PageGuidance /></MemoryRouter>);
  fireEvent.click(screen.getByText('Videos'));
  return screen.getByRole('navigation', { name: 'Video guides for this page' });
}

describe('page guidance', () => {
  it('covers each customer dashboard route with a purpose and relevant tasks', () => {
    // The redirect, catch-all and internal staff provisioning tool are not customer workflows.
    const exceptions = new Set(['/audit-log', '*', '/operator/provision']);
    const routes = createRoutesFromElements(dashboardRouteElements)
      .map(route => route.path)
      .filter(path => path && !exceptions.has(path));
    expect(Object.keys(dashboardGuides).sort()).toEqual(routes.sort());
    for (const guide of Object.values(dashboardGuides)) {
      expect(guide.summary.trim()).toBeTruthy();
      expect(guide.tasks.length).toBeGreaterThan(0);
      expect(new Set(guide.tasks.map(([slug]) => slug)).size).toBe(guide.tasks.length);
    }
  });

  it('links to published videos across the dashboard and settings sections', () => {
    const published = new Set(Object.values(catalog).map(item => item.article));
    const guides = [
      ...Object.values(dashboardGuides),
      guideForSection('/work-orders', '', '?view=calendar'),
      ...['#notifications', '#security', '#privacy'].map(hash => guideForSection('/settings', hash, '')),
      ...['#inventory', '#support', '#access', '#data', '#ownership'].map(hash => guideForSection('/organization', hash, '')),
    ];
    const articles = new Set(guides.flatMap(guide => guide.tasks.map(([article]) => article)));
    expect([...articles].filter(article => !published.has(article))).toEqual([]);
  });

  it.each([
    ['/dashboard', 'Get started', 'get-started/'],
    ['/dashboard/work-orders?team=private', 'Take a service call', 'work-orders/take-a-service-call'],
    ['/dashboard/work-orders/job-123?note=private', 'Track a service request', 'work-orders/track-a-service-request'],
    ['/dashboard/work-orders?view=calendar', 'Plan a visit', 'work-orders/plan-a-visit'],
    ['/dashboard', 'Review new requests', 'work-orders/triage-submitted-requests'],
    ['/dashboard?payments=1', 'Follow up on invoices', 'work-orders/follow-up-on-invoices'],
    ['/dashboard/onboarding/getting-started', 'Follow up on invoices', 'work-orders/follow-up-on-invoices'],
    ['/dashboard/work-orders/job-123?payments=review', 'Follow up on invoices', 'work-orders/follow-up-on-invoices'],
    ['/dashboard/work-orders?view=calendar', 'Follow up on invoices', 'work-orders/follow-up-on-invoices'],
    ['/dashboard/finished-paperwork', 'Follow up on invoices', 'work-orders/follow-up-on-invoices'],
    ['/dashboard?billing=1', 'Review completed work', 'work-orders/review-completed-work'],
    ['/dashboard/onboarding/getting-started', 'Review completed work', 'work-orders/review-completed-work'],
    ['/dashboard/work-orders/job-123?billing=review', 'Review completed work', 'work-orders/review-completed-work'],
    ['/dashboard/work-orders?view=calendar', 'Review completed work', 'work-orders/review-completed-work'],
    ['/dashboard?planning=1', 'Check missing starts', 'work-orders/confirm-starts'],
    ['/dashboard/onboarding/getting-started', 'Check missing starts', 'work-orders/confirm-starts'],
    ['/dashboard/work-orders/job-123', 'Check missing starts', 'work-orders/confirm-starts'],
    ['/dashboard?planning=1', 'Review accepted work', 'work-orders/review-planning'],
    ['/dashboard/onboarding/getting-started', 'Check work in progress', 'work-orders/review-progress'],
    ['/dashboard?followUp=1', 'Check work in progress', 'work-orders/review-progress'],
    ['/dashboard/work-orders/job-123', 'Check work in progress', 'work-orders/review-progress'],
    ['/dashboard?followUp=2', 'Follow up on held jobs', 'work-orders/review-holds'],
    ['/dashboard/work-orders/job-123', 'Follow up on held jobs', 'work-orders/review-holds'],
    ['/dashboard/work-orders/job-123', 'Review accepted work', 'work-orders/review-planning'],
    ['/dashboard/work-orders', 'Request preventive maintenance', 'work-orders/request-preventive-maintenance'],
    ['/dashboard/work-orders/job-123', 'Record a wait for parts', 'work-orders/wait-for-parts'],
    ['/dashboard/inventory/receiving?view=Report&job=private', 'Verify a receipt', 'inventory/check-a-receipt'],
    ['/dashboard/pm-templates/new', 'Build a maintenance checklist', 'equipment/create-pm-template'],
    ['/dashboard/inventory/receiving', 'Receive a shipment', 'inventory/receive-a-shipment'],
    ['/dashboard/inventory/bulk', 'Edit several parts', 'inventory/bulk-edit-inventory'],
    ['/dashboard/inventory/123', 'Correct a stock count', 'inventory/adjust-inventory-quantity'],
    ['/dashboard/settings#notifications', 'Manage notifications', 'account/manage-notifications'],
    ['/dashboard/onboarding/getting-started', 'Create a team', 'teams/create-team'],
    ['/dashboard/teams', 'Create a team', 'teams/create-team'],
    ['/dashboard/scan', 'Request access to a machine', 'field-work/request-qr-access'],
    ['/dashboard/scan', 'Claim a tag', 'equipment/claim-tag-and-continue-history'],
    ['/dashboard/organization/settings#data', 'Import a CSV file', 'administration/import-csv'],
    ['/dashboard/organization/settings#data', 'Export shop data', 'administration/export-shop-data'],
    ['/dashboard/organization/settings#ownership', 'Transfer shop ownership', 'administration/transfer-ownership'],
    ['/dashboard/organization/settings#access', 'Transfer shop ownership', 'administration/transfer-ownership'],
    ['/dashboard/organization/settings#support', 'Grant temporary support access', 'administration/grant-equipqr-support-access'],
  ])('opens only the relevant article from %s without copying record data', (path, label, article) => {
    const nav = openGuides(path);
    const link = screen.getByRole('link', { name: new RegExp(label) });
    expect(nav).toContainElement(link);
    expect(link).toHaveAttribute('href', '/dashboard/support?guide=' + encodeURIComponent(article));
  });

  it('describes the list when overdue work takes precedence over calendar mode', () => {
    expect(guideForSection('/work-orders', '', '?view=calendar&date=overdue')).toBe(dashboardGuides['/work-orders']);
  });

  it.each([
    '/dashboard/work-orders?view=calendar&status=completed&date=overdue&planning=2',
    '/dashboard/work-orders?view=calendar',
    '/dashboard/work-orders?planning=2',
    '/dashboard/work-orders?view=calendar&followUp=2',
    '/dashboard/work-orders?view=list&status=completed&date=overdue',
    '/dashboard/work-orders?team=all&view=list&status=submitted&review=submitted&sort=created:asc',
  ])('keeps dispatch tutorials available without forwarding list filters from %s', path => {
    const videos = within(openGuides(path));
    expect(videos.getByRole('link', { name: 'Follow up on invoices' })).toHaveAttribute(
      'href', '/dashboard/support?guide=work-orders%2Ffollow-up-on-invoices',
    );
    expect(videos.getByRole('link', { name: 'Review completed work' })).toHaveAttribute(
      'href', '/dashboard/support?guide=work-orders%2Freview-completed-work',
    );
    expect(videos.getByRole('link', { name: 'Check missing starts' })).toHaveAttribute(
      'href', '/dashboard/support?guide=work-orders%2Fconfirm-starts',
    );
    expect(videos.getByRole('link', { name: 'Check work in progress' })).toHaveAttribute(
      'href', '/dashboard/support?guide=work-orders%2Freview-progress',
    );
    expect(videos.getByRole('link', { name: 'Follow up on held jobs' })).toHaveAttribute(
      'href', '/dashboard/support?guide=work-orders%2Freview-holds',
    );
    expect(videos.getByRole('link', { name: 'Review new requests' })).toHaveAttribute(
      'href', '/dashboard/support?guide=work-orders%2Ftriage-submitted-requests',
    );
    expect(videos.getByRole('link', { name: 'Review accepted work' })).toHaveAttribute(
      'href', '/dashboard/support?guide=work-orders%2Freview-planning',
    );
  });

  it('keeps edits open and closes the list of videos after navigating to a different page', () => {
    render(
      <MemoryRouter initialEntries={['/dashboard/work-orders/job-123']}>
        <PageGuidance />
        <Link to="/dashboard/equipment">Machines</Link>
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByText('Videos'));
    expect(screen.getByRole('link', { name: /log labor/i })).toHaveAttribute('target', '_blank');
    fireEvent.click(screen.getByText('Machines'));
    expect(screen.getByText('Videos').closest('details')).not.toHaveAttribute('open');
    fireEvent.click(screen.getByText('Videos'));
    expect(screen.getByRole('link', { name: /find a machine/i })).not.toHaveAttribute('target');
  });

  it('leaves unmatched pages alone', () => {
    render(<MemoryRouter initialEntries={['/dashboard/retired']}><PageGuidance /></MemoryRouter>);
    expect(screen.queryByText('Videos')).toBeNull();
  });

  it('uses a public support link that never forwards a private form address', () => {
    render(<VideoGuideLink article="field-work/submit-a-quick-form">Watch how to send an update</VideoGuideLink>);
    const link = screen.getByRole('link', { name: /watch how to send an update/i });
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    expect(link).toHaveAttribute('href', '/support?guide=field-work%2Fsubmit-a-quick-form');
  });
});
