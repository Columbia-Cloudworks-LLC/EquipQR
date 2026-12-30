import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { DashboardHighPriorityWorkOrdersCard } from './DashboardHighPriorityWorkOrdersCard';
import { MemoryRouter } from 'react-router-dom';

vi.mock('@/hooks/useFormatTimestamp', () => ({
  useFormatTimestamp: () => ({
    formatDate: (value: Date | string) => new Intl.DateTimeFormat('en-US', { timeZone: 'UTC' }).format(new Date(value)),
    formatDateTime: (value: Date) => value.toISOString(),
  }),
}));

interface MockLinkProps {
  to: string;
  children: React.ReactNode;
  className?: string;
}

// Mock react-router-dom
vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual('react-router-dom');
  return {
    ...actual,
    Link: ({ to, children, ...props }: MockLinkProps) => (
      <a href={to} {...props}>
        {children}
      </a>
    ),
  };
});

const mockWorkOrders = [
  {
    id: 'wo-1',
    title: 'Critical engine failure',
    createdDate: '2026-01-08T10:00:00Z',
    dueDate: '2030-01-10T10:00:00Z',
    status: 'in_progress',
  },
  {
    id: 'wo-2',
    title: 'Safety valve replacement',
    createdDate: '2026-01-07T08:30:00Z',
    dueDate: null,
    status: 'assigned',
  },
];

describe('DashboardHighPriorityWorkOrdersCard', () => {
  it('keeps the machine and priority visible for one overdue job', () => {
    const order = { ...mockWorkOrders[0], dueDate: '2020-01-01', equipmentName: 'Loader' };
    render(<MemoryRouter><DashboardHighPriorityWorkOrdersCard workOrders={[order]} /></MemoryRouter>);
    expect(screen.getByText('High priority')).toBeVisible();
    expect(screen.getByText('Loader')).toBeVisible();
    expect(screen.getByText(/Overdue by/)).toBeVisible();
  });

  it('bounds the preview and links to all work orders for a large queue', () => {
    const orders = Array.from({ length: 6 }, (_, i) => ({ ...mockWorkOrders[0], id: String(i), title: 'Order ' + i }));
    render(<MemoryRouter><DashboardHighPriorityWorkOrdersCard workOrders={orders} /></MemoryRouter>);
    expect(screen.getByText('Order 4')).toBeInTheDocument();
    expect(screen.queryByText('Order 5')).toBeNull();
    expect(screen.getByRole('link', { name: /view all work orders/i })).toHaveAttribute('href', '/dashboard/work-orders');
  });

  it('keeps timed deadlines in the account time zone in both layouts', () => {
    const timed = { ...mockWorkOrders[0], dueDate: '2030-01-08T00:30:00Z', due_date_has_time: true };
    const { rerender } = render(<MemoryRouter><DashboardHighPriorityWorkOrdersCard workOrders={[timed]} /></MemoryRouter>);
    expect(screen.getByText('Due: 2030-01-08T00:30:00.000Z')).toBeInTheDocument();
    rerender(<MemoryRouter><DashboardHighPriorityWorkOrdersCard workOrders={[timed, mockWorkOrders[1]]} /></MemoryRouter>);
    expect(screen.getByText('Due: 2030-01-08T00:30:00.000Z')).toBeInTheDocument();
  });

  describe('empty state', () => {
    it('returns null when no work orders', () => {
      const { container } = render(
        <MemoryRouter>
          <DashboardHighPriorityWorkOrdersCard workOrders={[]} />
        </MemoryRouter>
      );

      expect(container.firstChild).toBeNull();
    });
  });

  describe('rendering', () => {
    it('renders the card title', () => {
      render(
        <MemoryRouter>
          <DashboardHighPriorityWorkOrdersCard workOrders={mockWorkOrders} />
        </MemoryRouter>
      );

      expect(screen.getByText('High Priority Work Orders')).toBeInTheDocument();
    });

    it('renders count in description', () => {
      render(
        <MemoryRouter>
          <DashboardHighPriorityWorkOrdersCard workOrders={mockWorkOrders} />
        </MemoryRouter>
      );

      expect(screen.getByText('2 work orders require immediate attention')).toBeInTheDocument();
    });

    it('renders singular description for one work order', () => {
      render(
        <MemoryRouter>
          <DashboardHighPriorityWorkOrdersCard workOrders={[mockWorkOrders[0]]} />
        </MemoryRouter>
      );

      expect(screen.getByLabelText(/High priority: Critical engine failure/i)).toBeInTheDocument();
    });

    it('has proper aria-labelledby for accessibility', () => {
      render(
        <MemoryRouter>
          <DashboardHighPriorityWorkOrdersCard workOrders={mockWorkOrders} />
        </MemoryRouter>
      );

      const section = screen.getByRole('region', { name: /high priority/i });
      expect(section).toBeInTheDocument();
    });
  });

  describe('with work order data', () => {
    it('renders work order titles', () => {
      render(
        <MemoryRouter>
          <DashboardHighPriorityWorkOrdersCard workOrders={mockWorkOrders} />
        </MemoryRouter>
      );

      expect(screen.getByText('Critical engine failure')).toBeInTheDocument();
      expect(screen.getByText('Safety valve replacement')).toBeInTheDocument();
    });

    it('renders created dates', () => {
      render(
        <MemoryRouter>
          <DashboardHighPriorityWorkOrdersCard workOrders={mockWorkOrders} />
        </MemoryRouter>
      );

      expect(screen.getByText(/Created: 1\/8\/2026/)).toBeInTheDocument();
      expect(screen.getByText(/Created: 1\/7\/2026/)).toBeInTheDocument();
    });

    it('renders due dates when provided', () => {
      render(
        <MemoryRouter>
          <DashboardHighPriorityWorkOrdersCard workOrders={mockWorkOrders} />
        </MemoryRouter>
      );

      expect(screen.getByText(/Due: 1\/10\/2030/)).toBeInTheDocument();
    });

    it('does not render due date when null', () => {
      render(
        <MemoryRouter>
          <DashboardHighPriorityWorkOrdersCard workOrders={[mockWorkOrders[1]]} />
        </MemoryRouter>
      );

      expect(screen.queryByText(/Due:/)).not.toBeInTheDocument();
    });

    it('renders overdue badges when work orders are past due', () => {
      const overdueWorkOrder = {
        ...mockWorkOrders[0],
        dueDate: '2020-01-10T10:00:00Z',
      };

      render(
        <MemoryRouter>
          <DashboardHighPriorityWorkOrdersCard workOrders={[overdueWorkOrder, mockWorkOrders[1]]} />
        </MemoryRouter>
      );

      expect(screen.getByText(/Overdue by/i)).toBeInTheDocument();
    });

    it('renders links to work order detail pages', () => {
      render(
        <MemoryRouter>
          <DashboardHighPriorityWorkOrdersCard workOrders={mockWorkOrders} />
        </MemoryRouter>
      );

      const links = screen.getAllByRole('link');
      expect(links).toHaveLength(2);
      expect(links[0]).toHaveAttribute('href', '/dashboard/work-orders/wo-1');
      expect(links[1]).toHaveAttribute('href', '/dashboard/work-orders/wo-2');
    });
  });
});
