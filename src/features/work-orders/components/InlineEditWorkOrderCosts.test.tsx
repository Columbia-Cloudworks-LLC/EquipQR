import { describe, it, expect, vi, beforeEach } from 'vitest';
import { OfflineQueueService } from '@/services/offlineQueueService';
import userEvent from '@testing-library/user-event';
import { render, screen, waitFor } from '@vitest-harness/utils/test-utils';
import InlineEditWorkOrderCosts from './InlineEditWorkOrderCosts';
import { isLaborCostRow } from '@/features/work-orders/utils/isLaborCostRow';
import type { WorkOrderCost } from '@/features/work-orders/services/workOrderCostsService';

const priceTiers = vi.hoisted(() => vi.fn<() => { data: { from: number; bps: number }[] }>(() => ({ data: [] })));
vi.mock('../commercial/api', () => ({ usePricing: priceTiers }));

const refreshStock = vi.hoisted(() => vi.fn().mockResolvedValue(true));
vi.mock('@/features/offline-queue/services/offlineWorkDataDownload', () => ({
  downloadInventoryForOffline: refreshStock,
}));

const mutateAsyncCreate = vi.fn();
const adjustInventoryMutateAsync = vi.fn();
const { pickerItems } = vi.hoisted(() => ({ pickerItems: vi.fn(() => ({
  items: [{ id: 'filter-1', name: 'Oil filter', sku: 'FLT-123', quantity_on_hand: 4, default_unit_cost: 12.50 }],
  isLoading: false, isOfflineFallback: false, isError: false,
})) }));
const { chargeRpc } = vi.hoisted(() => ({ chargeRpc: vi.fn().mockResolvedValue({ data: { saved: true }, error: null }) }));

const { mockUseIsMobile } = vi.hoisted(() => ({
  mockUseIsMobile: vi.fn(() => false),
}));

vi.mock('@/features/work-orders/hooks/useWorkOrderCosts', async (importOriginal) => {
  const mod = await importOriginal<typeof import('@/features/work-orders/hooks/useWorkOrderCosts')>();
  return {
    ...mod,
    useCreateWorkOrderCost: () => ({
      mutateAsync: mutateAsyncCreate,
      isPending: false,
    }),
    useUpdateWorkOrderCostWithInventory: () => ({
      mutateAsync: vi.fn(),
      isPending: false,
    }),
    useDeleteWorkOrderCostWithInventoryRestore: () => ({
      mutateAsync: vi.fn(),
      isPending: false,
    }),
  };
});

vi.mock('@/features/inventory/hooks/useInventory', () => ({
  useWorkOrderPartPickerItems: pickerItems,
  useAdjustInventoryQuantity: () => ({
    mutateAsync: adjustInventoryMutateAsync,
    isPending: false,
  }),
}));

const { mockUseInventoryAccess } = vi.hoisted(() => ({
  mockUseInventoryAccess: vi.fn(() => ({
    canView: true,
    canEdit: false,
    isPartsManager: false,
    isPartsConsumer: true,
    isLoading: false,
  })),
}));

vi.mock('@/features/inventory/hooks/useInventoryAccess', () => ({
  useInventoryAccess: () => mockUseInventoryAccess(),
}));

vi.mock('@/hooks/useAppToast', () => ({
  useAppToast: () => ({ toast: vi.fn() }),
}));

vi.mock('@/hooks/useFormatTimestamp', () => ({
  useFormatTimestamp: () => ({ formatDate: () => 'Jan 1, 2024' }),
}));

vi.mock('@/contexts/OrganizationContext', () => ({
  useOrganization: () => ({
    currentOrganization: { id: 'org-1', name: 'Org' },
  }),
}));

vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({ user: { id: 'user-1', email: 'u@example.com' } }),
}));

vi.mock('@/hooks/use-mobile', () => ({
  useIsMobile: () => mockUseIsMobile(),
}));

vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    rpc: chargeRpc,
    from: vi.fn(() => ({
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      single: vi.fn().mockResolvedValue({ data: { name: 'Oil filter', quantity_on_hand: 4 }, error: null }),
    })),
  },
}));

describe('isLaborCostRow', () => {
  it('detects labor descriptions without inventory', () => {
    expect(isLaborCostRow({ description: 'Labor', inventory_item_id: null })).toBe(true);
    expect(isLaborCostRow({ description: 'Labor - travel', inventory_item_id: null })).toBe(true);
    expect(isLaborCostRow({ description: 'Laboratory supplies', inventory_item_id: null })).toBe(false);
    expect(isLaborCostRow({ description: 'Labor', inventory_item_id: 'inv-1' })).toBe(false);
  });
});

describe('InlineEditWorkOrderCosts inventory RBAC gating', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseIsMobile.mockReturnValue(false);
  });

  it('keeps viewers in read-only mode without cost, inventory, or labor controls', () => {
    mockUseInventoryAccess.mockReturnValue({
      canView: false,
      canEdit: false,
      isPartsManager: false,
      isPartsConsumer: false,
      isLoading: false,
    });

    render(
      <InlineEditWorkOrderCosts
        costs={[]}
        workOrderId="wo-1"
        equipmentIds={['eq-1']}
        canEdit={false}
      />,
    );

    expect(screen.getByText(/no costs recorded/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /add cost/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /add labor/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /add from inventory/i })).not.toBeInTheDocument();
  });

  it('keeps the inventory shortcut for managers who are not parts consumers', async () => {
    mockUseInventoryAccess.mockReturnValue({
      canView: true,
      canEdit: true,
      isPartsManager: true,
      isPartsConsumer: false,
      isLoading: false,
    });
    const user = userEvent.setup();
    render(
      <InlineEditWorkOrderCosts
        costs={[]}
        workOrderId="wo-1"
        equipmentIds={['eq-1']}
        canEdit
      />,
    );

    await user.click(screen.getByRole('button', { name: /add cost item/i }));
    expect(screen.getByRole('button', { name: /add from inventory/i })).toBeInTheDocument();
  });

  it('hides Add from Inventory when the user lacks inventory access', async () => {
    mockUseInventoryAccess.mockReturnValue({
      canView: false,
      canEdit: false,
      isPartsManager: false,
      isPartsConsumer: false,
      isLoading: false,
    });
    const user = userEvent.setup();
    render(
      <InlineEditWorkOrderCosts
        costs={[]}
        workOrderId="wo-1"
        equipmentIds={['eq-1']}
        canEdit
      />,
    );

    await user.click(screen.getByRole('button', { name: /add cost item/i }));
    expect(screen.queryByRole('button', { name: /add from inventory/i })).not.toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Cost description' })).toHaveFocus();
    expect(pickerItems).not.toHaveBeenCalled();
  });
});

describe('Add Cost Item for parts consumers', () => {
  const props = { workOrderId: 'wo-1', equipmentIds: ['eq-1', 'eq-2'], costs: [], canEdit: true };
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseIsMobile.mockReturnValue(false);
    mockUseInventoryAccess.mockReturnValue({
      canView: true, canEdit: false, isPartsManager: false, isPartsConsumer: true, isLoading: false,
    });
  });

  it('routes an older charge without a source to inspection before stock can be restored', async () => {
    const user = userEvent.setup();
    const older = {
      id: 'older',
      work_order_id: 'wo-1',
      description: 'Filter',
      quantity: 2,
      unit_price_cents: 2500,
      total_price_cents: 5000,
      created_by: 'user-1',
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
      inventory_item_id: 'filter-1',
      original_quantity: 2,
    } satisfies WorkOrderCost;
    chargeRpc.mockResolvedValueOnce({ data: { lines: { older: [] }, bins: ['B2'] }, error: null });
    render(<InlineEditWorkOrderCosts {...props} costs={[older]} />);
    await user.click(screen.getByRole('button', { name: /edit costs/i }));
    await user.click(await screen.findByRole('button', { name: 'Reconcile in Receiving' }));
    const submit = screen.getByRole('button', { name: 'Reduce charge and inspect' });
    expect(submit).toBeDisabled();
    await user.selectOptions(screen.getByLabelText('Receiving bin'), 'B2');
    await user.type(screen.getByLabelText('Condition and reason'), 'Counted on return');
    expect(submit).toBeEnabled();
    await user.click(submit);
    await waitFor(() =>
      expect(chargeRpc).toHaveBeenCalledWith(
        'receive_inventory',
        expect.objectContaining({
          p_action: 'work_return',
          p_params: expect.objectContaining({ work: 'wo-1', cost: 'older', qty: 1, bin: 'B2' }),
        })
      )
    );
  });

  it('charges the selected bin only after checking the available units at that lot', async () => {
    const user = userEvent.setup();
    const part = {
      id: 'filter-1',
      name: 'Oil filter',
      sku: 'IQ-F1',
      quantity_on_hand: 7,
      default_unit_cost: 12.5,
      shopBins: { R7: 4, B2: 3 },
    };
    pickerItems.mockReturnValue({
      items: [part],
      isLoading: false,
      isOfflineFallback: false,
      isError: false,
    });
    chargeRpc.mockResolvedValueOnce({
      data: {
        unit: 'ea',
        bins: [],
        sources: [
          { lot: 'original', tag: 'V001', bin: 'R7', free: 4 },
          { lot: 'topup', tag: 'REBIN', bin: 'B2', free: 2 },
          { lot: 'find', tag: 'FOUND', bin: 'B2', free: 1 },
        ],
      },
      error: null,
    });
    try {
      render(<InlineEditWorkOrderCosts {...props} />);
      await user.click(screen.getByRole('button', { name: 'Add Cost Item' }));
      await user.click(screen.getByRole('radio', { name: /oil filter/i }));
      const input = await screen.findByLabelText('Take from B2 · REBIN');
      const submit = screen.getByRole('button', { name: 'Add to Work Order' });
      expect(submit).toBeDisabled();
      await user.type(input, '3');
      expect(submit).toBeDisabled();
      await user.clear(input);
      await user.type(input, '2');
      await user.click(submit);
      await waitFor(() =>
        expect(chargeRpc).toHaveBeenCalledWith(
          'record_part_use_once',
          expect.objectContaining({
            p_org: 'org-1',
            p_params: expect.objectContaining({
              work: 'wo-1',
              item: 'filter-1',
              qty: 2,
              sources: [{ lot: 'topup', bin: 'B2', qty: 2 }],
            }),
          })
        )
      );
    } finally {
      pickerItems.mockReturnValue({
        items: [
          {
            id: 'filter-1',
            name: 'Oil filter',
            sku: 'FLT-123',
            quantity_on_hand: 4,
            default_unit_cost: 12.5,
          },
        ],
        isLoading: false,
        isOfflineFallback: false,
        isError: false,
      });
    }
  });

  it('passes the marked-up unit price to the inventory charge exactly once', async () => {
    priceTiers.mockReturnValue({ data: [{ from: 0, bps: 2500 }, { from: 1250, bps: 1250 }] });
    try {
      const user = userEvent.setup();
      render(<InlineEditWorkOrderCosts {...props} />);
      await user.click(screen.getByRole('button', { name: 'Add Cost Item' }));
      await user.click(screen.getByRole('radio', { name: /oil filter/i }));
      expect(screen.getByText(/Charge \$14.06 · 12.5% markup/)).toBeVisible();
      await user.click(screen.getByRole('button', { name: 'Add to Work Order' }));
      await waitFor(() => expect(chargeRpc).toHaveBeenCalledWith('record_part_use_once', expect.objectContaining({
        p_params: expect.objectContaining({ item: 'filter-1', price: 1406 }),
      })));
    } finally {
      priceTiers.mockReturnValue({ data: [] });
    }
  });

  it('shows the machine-specific picker first and saves the selected part without an empty row', async () => {
    const user = userEvent.setup();
    render(<InlineEditWorkOrderCosts {...props} />);
    const add = screen.getByRole('button', { name: 'Add Cost Item' });
    expect(add).toHaveClass('bg-primary');
    await user.click(add);
    expect(pickerItems).toHaveBeenCalledWith('org-1', ['eq-1', 'eq-2']);
    expect(screen.getByRole('dialog', { name: 'Add Part from Inventory' })).toBeVisible();
    expect(screen.queryByPlaceholderText('Enter description...')).not.toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: /oil filter/i }));
    await user.click(screen.getByRole('button', { name: 'Add to Work Order' }));
    await waitFor(() => expect(chargeRpc).toHaveBeenCalledWith('record_part_use_once', expect.objectContaining({
      p_params: expect.objectContaining({ work: 'wo-1', item: 'filter-1', qty: 1, price: 1250 }),
    })));
    expect(chargeRpc).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(refreshStock).toHaveBeenCalledWith(
      expect.anything(), 'org-1', 'user-1', { isOrgAdmin: false },
    ));
    expect(mutateAsyncCreate).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByPlaceholderText('Enter description...')).not.toBeInTheDocument();
  });

  it('cancels without entering edit mode or adding a row', async () => {
    const user = userEvent.setup();
    render(<InlineEditWorkOrderCosts {...props} />);
    await user.click(screen.getByRole('button', { name: 'Add Cost Item' }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByText('No cost items yet')).toBeVisible();
    expect(screen.queryByPlaceholderText('Enter description...')).not.toBeInTheDocument();
    expect(chargeRpc).not.toHaveBeenCalled();
  });

  it('allows a custom item when search has no matches, preserving drafts and focusing only the new line', async () => {
    const user = userEvent.setup();
    render(<InlineEditWorkOrderCosts {...props} />);
    await user.click(screen.getByRole('button', { name: 'Add Cost Item' }));
    await user.type(screen.getByRole('textbox', { name: 'Search inventory parts' }), 'freight');
    expect(screen.getByText(/no parts match/i)).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Add custom item' }));
    const first = screen.getByRole('textbox', { name: 'Cost description' });
    expect(first).toHaveFocus();
    await user.keyboard('Freight');
    const add = screen.getByRole('button', { name: 'Add Cost Item' });
    expect(add).toHaveClass('bg-primary');
    await user.click(add);
    await user.click(screen.getByRole('radio', { name: /oil filter/i }));
    await user.click(screen.getByRole('button', { name: 'Add custom item' }));
    const rows = screen.getAllByRole('textbox', { name: 'Cost description' });
    expect(rows).toHaveLength(2);
    expect(first).toHaveValue('Freight');
    expect(rows[1]).toHaveFocus();
    expect(rows[1]).toHaveValue('');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(chargeRpc).not.toHaveBeenCalled();
  });

  it('uses direct entry without a machine and focuses the new row after existing costs', async () => {
    const user = userEvent.setup();
    const existing = {
      id: 'c-1', work_order_id: 'wo-1', description: 'Service call', quantity: 1,
      unit_price_cents: 2500, total_price_cents: 2500, created_by: 'user-1',
      created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z',
      inventory_item_id: null, original_quantity: null,
    };
    render(<InlineEditWorkOrderCosts {...props} equipmentIds={[]} costs={[existing]} />);
    await user.click(screen.getByRole('button', { name: 'Add Cost Item' }));
    expect(pickerItems).not.toHaveBeenCalled();
    const rows = screen.getAllByRole('textbox', { name: 'Cost description' });
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveValue('Service call');
    expect(rows[1]).toHaveFocus();
  });
});

describe('InlineEditWorkOrderCosts labor preset', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseIsMobile.mockReturnValue(false);
    mockUseInventoryAccess.mockReturnValue({
      canView: true,
      canEdit: false,
      isPartsManager: false,
      isPartsConsumer: true,
      isLoading: false,
    });
    mutateAsyncCreate.mockResolvedValue({
      id: 'cost-new',
      work_order_id: 'wo-1',
      description: 'Labor',
      quantity: 2,
      unit_price_cents: 7500,
      total_price_cents: 15000,
      created_by: 'user-1',
      created_at: '2024-01-01T00:00:00Z',
      updated_at: '2024-01-01T00:00:00Z',
      inventory_item_id: null,
      original_quantity: null,
    } satisfies WorkOrderCost);
  });

  it('keeps inventory quantities available without offering prices or custom charges in the field', async () => {
    const user = userEvent.setup();
    render(<InlineEditWorkOrderCosts hidePrices costs={[]} workOrderId="wo-1" equipmentIds={['eq-1']} canEdit />);
    await user.click(screen.getByRole('button', {name: /add from inventory/i}));
    await user.click(screen.getByRole('radio', {name: /oil filter/i}));
    expect(screen.getByLabelText('Quantity')).toBeInTheDocument();
    expect(screen.queryByText(/\$12|markup|custom item/i)).not.toBeInTheDocument();
  });

  it('lets a technician submit hours without setting a price', async () => {
    const user = userEvent.setup();
    render(<InlineEditWorkOrderCosts hidePrices costs={[]} workOrderId="wo-1" equipmentIds={['eq-1']} canEdit />);
    await user.click(screen.getByRole('button', {name:/add labor/i}));
    expect(screen.queryByLabelText(/hourly rate/i)).not.toBeInTheDocument();
    await user.type(screen.getByLabelText(/^hours$/i), '3');
    await user.click(screen.getByRole('button', {name:/save labor/i}));
    await waitFor(() => expect(chargeRpc).toHaveBeenCalledWith('record_work_order_charge',
      expect.objectContaining({ p_description: 'Labor', p_quantity: 3, p_unit_price_cents: 0 })));
  });

  it('creates labor via dialog without calling inventory adjustment', async () => {
    const user = userEvent.setup();
    render(
      <InlineEditWorkOrderCosts
        costs={[]}
        workOrderId="wo-1"
        equipmentIds={['eq-1']}
        canEdit={true}
        compactMobile={true}
      />,
    );

    await user.click(screen.getByRole('button', { name: /add labor/i }));

    await user.type(screen.getByLabelText(/^hours$/i), '2');
    await user.type(screen.getByLabelText(/hourly rate/i), '75');
    await user.click(screen.getByRole('button', { name: /save labor/i }));

    await waitFor(() => {
      expect(chargeRpc).toHaveBeenCalledWith('record_work_order_charge', {
        p_organization_id: 'org-1', p_cost_id: expect.any(String), p_work_order_id: 'wo-1',
        p_description: 'Labor', p_quantity: 2, p_unit_price_cents: 7500, p_item_id: undefined,
      });
    });
    expect(adjustInventoryMutateAsync).not.toHaveBeenCalled();
  });

  it('saves fractional hours and the rate to the device when there is no signal', async () => {
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const queue = new OfflineQueueService('user-1', 'org-1');
    try {
      const user = userEvent.setup();
      render(
        <InlineEditWorkOrderCosts costs={[]} workOrderId="wo-1" equipmentIds={['eq-1']} canEdit compactMobile />,
      );
      await user.click(screen.getByRole('button', { name: /add labor/i }));
      const hours = screen.getByLabelText(/^hours$/i);
      await user.type(hours, '1');
      await user.keyboard('{Backspace}');
      expect(hours).toHaveDisplayValue('');
      await user.type(hours, '1,25');
      await user.type(screen.getByLabelText(/hourly rate/i), '85.50');
      await user.click(screen.getByRole('button', { name: /save labor/i }));
      expect(chargeRpc).not.toHaveBeenCalled();
      expect(queue.getAll()).toMatchObject([{
        type: 'work_order_labor', status: 'pending',
        payload: { workOrderId: 'wo-1', quantity: 1.25, unitPriceCents: 8550, submitted: false },
      }]);
    } finally {
      queue.clear();
      online.mockRestore();
    }
  });

  it('includes optional note in labor description', async () => {
    const user = userEvent.setup();
    render(
      <InlineEditWorkOrderCosts
        costs={[]}
        workOrderId="wo-1"
        equipmentIds={[]}
        canEdit={true}
        compactMobile={true}
      />,
    );

    await user.click(screen.getByRole('button', { name: /add labor/i }));
    await user.type(screen.getByLabelText(/^hours$/i), '1.5');
    await user.type(screen.getByLabelText(/hourly rate/i), '80');
    await user.type(screen.getByLabelText(/note/i), 'OT');
    await user.click(screen.getByRole('button', { name: /save labor/i }));

    await waitFor(() => {
      expect(chargeRpc).toHaveBeenCalledWith('record_work_order_charge', {
        p_organization_id: 'org-1', p_cost_id: expect.any(String), p_work_order_id: 'wo-1',
        p_description: 'Labor - OT', p_quantity: 1.5, p_unit_price_cents: 8000, p_item_id: undefined,
      });
    });
    expect(adjustInventoryMutateAsync).not.toHaveBeenCalled();
  });
});

const mobileInlineEditDefaults = {
  costs: [] as WorkOrderCost[],
  workOrderId: 'wo-1',
  equipmentIds: ['eq-1'],
  canEdit: true,
  compactMobile: true,
};

function renderMobileInlineEditCosts(overrides?: Partial<typeof mobileInlineEditDefaults>) {
  return render(
    <InlineEditWorkOrderCosts {...mobileInlineEditDefaults} {...overrides} />,
  );
}

async function enterMobileCostEditMode(user: ReturnType<typeof userEvent.setup>) {
  renderMobileInlineEditCosts();
  await user.click(screen.getByRole('button', { name: /add cost/i }));
  expect(screen.getByRole('radio', { name: /oil filter/i })).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Add custom item' }));
  expect(screen.getByRole('textbox', { name: 'Cost description' })).toHaveFocus();
}

describe('InlineEditWorkOrderCosts mobile edit UX', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseIsMobile.mockReturnValue(true);
    mockUseInventoryAccess.mockReturnValue({
      canView: true,
      canEdit: false,
      isPartsManager: false,
      isPartsConsumer: true,
      isLoading: false,
    });
    mutateAsyncCreate.mockResolvedValue({
      id: 'cost-new',
      work_order_id: 'wo-1',
      description: 'Labor',
      quantity: 2,
      unit_price_cents: 7500,
      total_price_cents: 15000,
      created_by: 'user-1',
      created_at: '2024-01-01T00:00:00Z',
      updated_at: '2024-01-01T00:00:00Z',
      inventory_item_id: null,
      original_quantity: null,
    } satisfies WorkOrderCost);
  });

  it('does not show inline validation on entering mobile edit mode', async () => {
    const user = userEvent.setup();
    await enterMobileCostEditMode(user);

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByText('Cost Items')).not.toBeInTheDocument();
    expect(screen.getByText('Edit cost lines')).toBeInTheDocument();
  });

  it('does not show validation alert immediately after Add cost line', async () => {
    const user = userEvent.setup();
    await enterMobileCostEditMode(user);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    const add = screen.getByRole('button', { name: /add cost line/i });
    expect(add).toHaveClass('bg-primary');
    await user.click(add);
    await user.click(screen.getByRole('button', { name: 'Add custom item' }));
    expect(screen.getAllByRole('textbox', { name: 'Cost description' })[1]).toHaveFocus();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('shows validation after Save with invalid rows', async () => {
    const user = userEvent.setup();
    await enterMobileCostEditMode(user);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^save$/i }));

    expect(screen.getByRole('alert')).toHaveTextContent(/valid quantities/i);
  });

  it('allows clearing a default quantity and replacing it with fractional hours', async () => {
    const user = userEvent.setup();
    await enterMobileCostEditMode(user);
    const quantity = screen.getByPlaceholderText('Qty');
    await user.clear(quantity);
    expect(quantity).toHaveDisplayValue('');
    await user.type(screen.getByPlaceholderText('Enter description...'), 'Labor');
    await user.click(screen.getByRole('button', { name: /^save$/i }));
    expect(mutateAsyncCreate).not.toHaveBeenCalled();
    await user.type(quantity, '0.75');
    expect(quantity).toHaveDisplayValue('0.75');
    const price = screen.getByPlaceholderText('0.00');
    await user.clear(price);
    expect(price).toHaveDisplayValue('');
    await user.type(price, '12.50');
    expect(screen.getAllByText(/9[.]38/).length).toBeGreaterThan(0);
    await user.click(screen.getByRole('button', { name: /^save$/i }));
    await waitFor(() => expect(mutateAsyncCreate).toHaveBeenCalledWith(expect.objectContaining({
      quantity: 0.75, unit_price_cents: 1250,
    })));
  });

  it('shows validation after first field interaction while still invalid', async () => {
    const user = userEvent.setup();
    await enterMobileCostEditMode(user);
    await user.type(screen.getByPlaceholderText('Qty'), '2');

    expect(screen.getByRole('alert')).toHaveTextContent(/valid quantities/i);
  });

  it('adds a placeholder row when entering edit with empty props after prior non-empty hook state', async () => {
    const user = userEvent.setup();
    const existingCost = {
      id: 'cost-1',
      work_order_id: 'wo-1',
      description: 'Part',
      quantity: 1,
      unit_price_cents: 100,
      total_price_cents: 100,
      created_by: 'user-1',
      created_at: '2024-01-01T00:00:00Z',
      updated_at: '2024-01-01T00:00:00Z',
      inventory_item_id: null,
      original_quantity: null,
    } satisfies WorkOrderCost;

    const { rerender } = render(
      <InlineEditWorkOrderCosts
        costs={[existingCost]}
        workOrderId="wo-1"
        equipmentIds={['eq-1']}
        canEdit
        compactMobile
      />,
    );

    await user.click(screen.getByRole('button', { name: /edit costs/i }));
    await user.click(screen.getByRole('button', { name: /cancel/i }));

    rerender(
      <InlineEditWorkOrderCosts
        costs={[]}
        workOrderId="wo-1"
        equipmentIds={['eq-1']}
        canEdit
        compactMobile
      />,
    );

    await user.click(screen.getByRole('button', { name: /add cost/i }));

    await user.click(screen.getByRole('button', { name: 'Add custom item' }));
    expect(screen.getAllByPlaceholderText('Qty')).toHaveLength(1);
  });
});
