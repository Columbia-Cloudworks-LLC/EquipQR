import { it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@vitest-harness/utils/test-utils';
import { tagPath } from './printing';
import { SourcePicker, useSourcePick } from './SourcePicker';
import { decodeOfflineQueue } from '@/services/offlineQueueDecoder';
import { InventoryItemFormDirectLinksSection } from '../components/InventoryItemFormDirectLinksSection';

const stock = {
  unit: 'ea',
  bins: ['B2', 'R7'],
  sources: [
    { lot: 'filter', job: 'intake', bin: 'R7', tag: 'V001', free: 4, copies: [2] },
    { lot: 'filter', job: 'intake', bin: 'B2', tag: 'V001', free: 1, copies: [4] },
  ],
};
function Pick() {
  const pick = useSourcePick(stock, true);
  return (
    <>
      <SourcePicker pick={pick} quick />
      <button disabled={pick.invalid || !pick.total}>Take {pick.total}</button>
    </>
  );
}
it('accepts the verified copy in its own bin and rejects a retired, foreign or mismatched sticker', () => {
  render(<Pick />);
  const filter = screen.getByLabelText(/Filter by bin/);
  const scan = (path: string) => fireEvent.change(filter, { target: { value: path } });
  for (const invalid of [
    tagPath('intake', 'filter', 1),
    tagPath('other', 'filter', 2),
    'https://other.test' + tagPath('intake', 'filter', 2),
  ]) {
    scan(invalid);
    expect(screen.getByRole('alert')).toHaveTextContent('Sticker replaced');
    expect(screen.getByText('Take 0')).toBeDisabled();
  }
  scan(window.location.origin + tagPath('intake', 'filter', 2));
  expect(screen.getByLabelText('Take from R7 · V001')).toHaveValue(1);
  expect(screen.queryByLabelText('Take from B2 · V001')).toBeNull();
  expect(screen.getByText('Take 1')).toBeEnabled();
  scan('B2');
  fireEvent.click(screen.getByRole('button', { name: 'Choose one from B2 · V001' }));
  expect(screen.getByText('Take 2')).toBeEnabled();
  fireEvent.click(screen.getByText('Clear pick'));
  expect(screen.getByText('Take 0')).toBeDisabled();
});

it('preserves source and sticker data through offline queue validation', () => {
  const charge = {
    id: 'q',
    userId: 'u',
    organizationId: 'org',
    type: 'work_order_part_use',
    timestamp: 100,
    status: 'pending',
    maxRetries: 3,
    retryCount: 0,
    payloadSizeBytes: 100,
    payload: {
      costId: 'c',
      workOrderId: 'w',
      itemId: 'filter',
      description: 'Filter',
      quantity: 2,
      unitPriceCents: 0,
      sources: [{ lot: 'topup', bin: 'B2', qty: 2, copy: 1 }],
    },
  };
  const decode = () => decodeOfflineQueue(JSON.stringify([charge]), 'u', 'org', 5000, 50000);
  expect(decode().items).toEqual([charge]);
  charge.payload.sources[0].qty = -1;
  expect(decode().quarantined).toHaveLength(1);
});

it('identifies matching equipment by serial and site and links only the selected machine', () => {
  const onEquipmentToggle = vi.fn();
  render(
    <InventoryItemFormDirectLinksSection
      allEquipment={['23034', '22055'].map((serial) => ({
        id: 'machine-' + serial,
        serial_number: 'JLG-' + serial,
        location: 'Yard',
        name: '450AJ',
      }))}
      selectedEquipmentIds={[]}
      onEquipmentToggle={onEquipmentToggle}
    />
  );
  fireEvent.click(screen.getByRole('button', { name: /Compatible Equipment/ }));
  fireEvent.change(screen.getByPlaceholderText('Search equipment...'), { target: { value: '22055' } });
  expect(screen.getAllByRole('checkbox')).toHaveLength(1);
  fireEvent.click(screen.getByRole('checkbox', { name: /22055.*Yard/ }));
  expect(onEquipmentToggle).toHaveBeenCalledWith('machine-22055', true);
});
