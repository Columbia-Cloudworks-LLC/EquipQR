import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import NavigationEditor from './NavigationEditor';
import { defaultOrder, type Layout, type NavigationOrder } from './navigation';

vi.mock('@/features/tickets/context/BugReportContext', () => ({ useBugReport: () => ({ openBugReport: vi.fn() }) }));

const defaults = defaultOrder({ parts: true, reports: true, admin: true, shopAdmin: true });

function open(layout: Layout, initial: NavigationOrder = defaults, persistent = true) {
  const save = vi.fn();
  const cancel = vi.fn();
  render(
    <MemoryRouter initialEntries={['/dashboard/work-orders/one']}>
      <NavigationEditor layout={layout} defaults={defaults} initial={initial} highlight={{}} persistent={persistent}
        save={save} cancel={cancel} />
    </MemoryRouter>,
  );
  return { save, cancel };
}

const button = (name: string) => screen.getByRole('button', { name });
const click = (name: string) => fireEvent.click(button(name));

describe('customizing navigation', () => {
  it('moves links across the locked middle slot, and commits only on Save', () => {
    const { save } = open('mobile');
    expect(button('Save order')).toBeDisabled();
    expect(button('Move Home up')).toBeDisabled();
    expect(screen.queryByRole('button', { name: /Move Scan/ })).not.toBeInTheDocument();
    click('Move Equipment up');
    expect(save).not.toHaveBeenCalled();
    const preview = screen.getByRole('navigation', { name: 'Bottom navigation', hidden: true });
    expect(within(preview).getAllByRole('link', { hidden: true }).map(link => link.textContent))
      .toEqual(['Home', 'Equipment', 'Scan', 'Work orders', 'Parts']);
    click('Save order');
    expect(save).toHaveBeenCalledWith({ ...defaults, mobile: ['home', 'equipment', 'work', 'parts'] });
  });

  it('keeps the original order when a dirty edit is discarded', () => {
    const { save, cancel } = open('mobile', defaults, false);
    expect(screen.getByText(/changes last only for this visit/)).toBeInTheDocument();
    click('Move Parts up');
    click('Cancel');
    click('Keep editing');
    expect(cancel).not.toHaveBeenCalled();
    click('Cancel');
    click('Discard');
    expect(cancel).toHaveBeenCalledOnce();
    expect(save).not.toHaveBeenCalled();
    expect(defaults.mobile.at(-1)).toBe('parts');
  });

  it('saves all desktop sections together, including nested groups', () => {
    const { save } = open('desktop');
    click('Move Reports up');
    click('Move Fleet operations up');
    click('Reorder links in Forms & checklists');
    click('Move PM templates down');
    click('Customize sidebar');
    click('Reorder links in Fleet operations');
    click('Move Private documents up');
    click('Save order');
    expect(save).toHaveBeenCalledWith({
      workspace: ['home', 'work', 'equipment', 'parts', 'reports', 'teams'],
      tools: ['fleet', 'forms'],
      forms: ['checkIns', 'pm', 'quickForms'],
      fleet: ['acquisitions', 'rentals', 'transport', 'documents', 'financing'],
      mobile: defaults.mobile,
    });
  });

  it('previews a reset until the order is saved', () => {
    const { save } = open('desktop', { ...defaults, tools: ['fleet', 'forms'] });
    click('Restore default order');
    expect(button('Restore default order')).toBeDisabled();
    expect(save).not.toHaveBeenCalled();
    click('Save order');
    expect(save).toHaveBeenCalledWith(defaults);
  });
});
