import { describe, expect, it, vi } from 'vitest';
import { loadQuickForm, submitQuickForm } from './quickFormPublicService';

const invoke = vi.hoisted(() => vi.fn());
vi.mock('@/integrations/supabase/client', () => ({ supabase: { functions: { invoke } } }));
const input = { token: 'example', revision: 'v1', fieldValues: {} };

describe('Quick Form receipts', () => {
  it('sends the displayed revision and rejects an incomplete receipt', async () => {
    invoke.mockResolvedValue({ data: { success: true }, error: null });
    await expect(submitQuickForm(input)).rejects.toThrow(/confirm the submission/i);
    expect(invoke).toHaveBeenCalledWith('quick-form', {
      body: expect.objectContaining({ revision: 'v1' }),
    });
  });

  it.each([[412, /reload and review/i], [429, /10 minutes.*hour/i]] as const)(
    'explains status %i even with a generic error response',
    async (status, message) => {
      invoke.mockResolvedValue({ data: null, error: { context: new Response(null, { status }) } });
      await expect(submitQuickForm(input)).rejects.toThrow(message);
    },
  );
});

it.each([[404, /new QR code/i], [429, /wait a few minutes/i], [503, /connection/i]] as const)(
  'explains load failure %i without exposing the transport error',
  async (status, message) => {
    invoke.mockResolvedValue({ data: null, error: { context: new Response(null, { status }) } });
    await expect(loadQuickForm('example')).rejects.toThrow(message);
  },
);
