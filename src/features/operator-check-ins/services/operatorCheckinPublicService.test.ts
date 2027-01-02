import { describe, expect, it, vi } from 'vitest';
import { loadOperatorCheckinForm, submitOperatorCheckin } from './operatorCheckinPublicService';

const invoke = vi.hoisted(() => vi.fn());
vi.mock('@/integrations/supabase/client', () => ({ supabase: { functions: { invoke } } }));
const input = { token: 'test', revision: 'sample', operatorFieldValues: {}, checklistAnswers: [] };

describe('Operator check-in responses', () => {
  it('recognizes a competing submission even with no data body', async () => {
    invoke.mockResolvedValue({ data: null, error: { context: new Response(null, { status: 409 }) } });
    await expect(submitOperatorCheckin(input)).resolves.toEqual({ alreadyRecorded: true });
  });
  it('distinguishes a changed form from a competing submission', async () => {
    invoke.mockResolvedValue({ data: null, error: { context: new Response(null, { status: 412 }) } });
    await expect(submitOperatorCheckin(input)).rejects.toThrow(/reload and review/i);
  });
  it('treats throttling as a failure', async () => {
    invoke.mockResolvedValue({ data: null, error: { context: new Response(null, { status: 429 }) } });
    await expect(submitOperatorCheckin(input)).rejects.toThrow(/too many check-ins/i);
  });
});

it.each([[404, /new QR code/i], [429, /wait a few minutes/i], [503, /connection/i]] as const)(
  'explains load failure %i without exposing the transport error',
  async (status, message) => {
    invoke.mockResolvedValue({ data: null, error: { context: new Response(null, { status }) } });
    await expect(loadOperatorCheckinForm('example')).rejects.toThrow(message);
  },
);
