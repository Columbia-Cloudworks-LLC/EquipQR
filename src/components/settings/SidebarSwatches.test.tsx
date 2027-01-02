import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import SidebarSwatches from './SidebarSwatches';
import { resolveSidebarColor, sidebarInk } from '@/lib/sidebarColor';

const { updateUser, metadata } = vi.hoisted(() => ({
  updateUser: vi.fn(),
  metadata: { sidebar_color: 'blue' },
}));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { user_metadata: metadata } }) }));
vi.mock('@/contexts/OrganizationContext', () => ({ useOrganization: () => ({ currentOrganization: { backgroundColor: '#134568' } }) }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { auth: { updateUser } } }));

describe('Sidebar color', () => {
  it('uses personal choice, then organization branding, then shop yellow', () => {
    expect(resolveSidebarColor('blue', '#134568')).toBe('#3B82F6');
    expect(resolveSidebarColor('yellow', '#134568')).toBe('#FFBF19');
    expect(resolveSidebarColor(null, '#134568')).toBe('#134568');
    expect(resolveSidebarColor('unknown', '#FFFFFF')).toBe('#FFBF19');
    expect(resolveSidebarColor(null, '#036')).toBe('#003366');
    expect(sidebarInk('#003366')).toBe('#FFFFFF');
    expect(sidebarInk('#FFBF19')).toBe('#000000');
    expect(resolveSidebarColor(undefined, 'invalid')).toBe('#FFBF19');
  });

  it('saves just the personal selection and restores the default', async () => {
    updateUser.mockResolvedValue({ error: null });
    render(<SidebarSwatches />);
    expect(screen.getByRole('radio', { name: 'Industrial Blue' })).toBeChecked();
    fireEvent.click(screen.getByRole('radio', { name: 'Equipment Yellow' }));
    await waitFor(() => expect(updateUser).toHaveBeenCalledWith({ data: { sidebar_color: 'yellow' } }));
    fireEvent.click(screen.getByRole('radio', { name: /default/i }));
    await waitFor(() => expect(updateUser).toHaveBeenCalledWith({ data: { sidebar_color: null } }));
  });

  it('keeps the prior selection and reports a failed save', async () => {
    updateUser.mockResolvedValueOnce({ error: new Error('offline') });
    render(<SidebarSwatches />);
    fireEvent.click(screen.getByRole('radio', { name: 'Violet' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/could not save/i);
    expect(screen.getByRole('radio', { name: 'Industrial Blue' })).toBeChecked();
  });
});
