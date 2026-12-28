import { describe, expect, it } from 'vitest';
import { render, screen } from '@vitest-harness/utils/test-utils';
import { DsrQueueRail } from './DsrQueueRail';

describe('DsrQueueRail', () => {
  it('never labels completed requests as overdue', () => {
    render(<DsrQueueRail requests={[{
      id: 'r', status: 'completed', organization_id: 'o', request_type: 'access',
      requester_email: 'case@example.test', due_at: '2020-01-01', extended_due_at: null, sla_bucket: 'overdue',
    }]} />);
    expect(screen.getByText('Closed')).toBeInTheDocument();
    expect(screen.queryByText('overdue')).toBeNull();
  });

  it('links the empty queue state to the Do Not Sell page', () => {
    render(<DsrQueueRail requests={[]} />);

    expect(screen.getByRole('link', { name: /public privacy form/i })).toHaveAttribute(
      'href',
      '/do-not-sell-or-share',
    );
  });
});
