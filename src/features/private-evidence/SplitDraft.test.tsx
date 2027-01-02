import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { SplitDraft } from './SplitDraft';
import { rpc } from './api';
import { mixedApproval } from './drafts';

vi.mock('./api', () => ({ rpc: vi.fn().mockResolvedValue(true) }));
describe('private approvals', () => {
  it('flags a paid approval paired with no-charge work', () => {
    expect(mixedApproval('Unit 1 approved up to $1,800. Unit 2 warranty rework.')).toBe(true);
    expect(mixedApproval('Approved up to $1,800.')).toBe(false);
  });

  it('requires two destinations and a fresh review after edits', async () => {
    const done = vi.fn();
    render(<SplitDraft org="shop" id="original" done={done} records={['one','two'].map(subjectId =>
      ({subject:'ticket', subjectId, name:subjectId, serial:null, lender:null}))} />);
    const [first, second] = screen.getAllByRole('combobox');
    const [paid, free] = screen.getAllByRole('textbox');
    const check = screen.getByRole('checkbox');
    const file = screen.getByRole('button',{name:/file both/i});
    const set = (field: HTMLElement, value:string) => fireEvent.change(field,{target:{value}});
    set(first,'one');
    set(second,'one');
    set(paid,'PO received');
    set(free,'Rework');
    expect(check).toBeDisabled();
    set(second,'two');
    fireEvent.click(check);
    set(free,'No charge');
    expect(file).toBeDisabled();
    fireEvent.click(check);
    fireEvent.click(file);
    await waitFor(() => expect(done).toHaveBeenCalledOnce());
    expect(rpc).toHaveBeenCalledWith('shop','split_draft',{
      id:'original', reviewed:'yes', paid:{job:'one',excerpt:'PO received'}, rework:{job:'two',excerpt:'No charge'},
    });
  });
});
