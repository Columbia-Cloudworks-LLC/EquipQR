import { deferred } from '@vitest-harness/utils/deferred';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CSVMappingStep } from './csv-import/CSVMappingStep';
import ImportCsvWizard from './ImportCsvWizard';

const invoke = vi.hoisted(() => vi.fn());
vi.mock('@/integrations/supabase/client', () => ({ supabase: { functions: { invoke } } }));
vi.mock('@/features/teams/hooks/useTeamManagement', () => ({ useTeams: () => ({ data: [] }) }));
vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ invalidateQueries: vi.fn() }) }));
vi.mock('./csv-import/CSVMappingStep', () => ({
  CSVMappingStep: ({ onMappingsChange, onTeamChange, onBack, onNext }: ComponentProps<typeof CSVMappingStep>) => (
    <>
      <button onClick={() => onMappingsChange([{ header: 'serial', mappedTo: 'serial' }])}>Serial</button>
      <button onClick={() => onMappingsChange([{ header: 'serial', mappedTo: 'model' }])}>Model</button>
      <button onClick={() => onTeamChange('team-2')}>Change team</button>
      <button onClick={onBack}>Back</button>
      <button onClick={onNext}>Preview Import</button>
    </>
  ),
}));

const preview = {
  data: { validCount: 1, willCreate: 1, willMerge: 0, errorCount: 0, sample: [], warnings: [], errors: [] },
  error: null,
};

async function upload(count = 1) {
  render(<ImportCsvWizard open onClose={vi.fn()} organizationId="org-1" organizationName="Demo" />);
  const rows = Array.from({ length: count }, (_, i) => 'Forklift,S' + i + ',Demo');
  const file = new File([['name,serial,manufacturer', ...rows].join('\n')], 'sample.csv', { type: 'text/csv' });
  const input = document.querySelector('#csv-upload');
  if (!input) throw new Error('Missing upload input');
  fireEvent.change(input, { target: { files: [file] } });
  fireEvent.click(await screen.findByText('Serial'));
}

describe('CSV preview approval', () => {
  beforeEach(() => { invoke.mockReset(); });

  it.each(['Model', 'Change team', 'Back'])('rejects a pending preview after %s', async change => {
    const pending = deferred<typeof preview>();
    invoke.mockReturnValueOnce(pending.promise);
    await upload();
    fireEvent.click(screen.getByText('Preview Import'));
    expect(invoke).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByText(change));
    await act(async () => { pending.resolve(preview); });
    expect(screen.queryByText('Start Import')).not.toBeInTheDocument();
    expect(invoke).toHaveBeenCalledTimes(1);
  });

  it('retries the unconfirmed chunk under the same import ID and keeps earlier results', async () => {
    invoke.mockResolvedValueOnce(preview)
      .mockResolvedValueOnce({
        data: { created: 499, merged: 0, failed: 1, failures: [{ row: 2, reason: 'Invalid serial' }] },
        error: null,
      })
      .mockResolvedValueOnce({ error: { message: 'Offline before delivery' } })
      .mockResolvedValueOnce({ data: { created: 1, merged: 0, failed: 0, failures: [] }, error: null });
    await upload(501);
    fireEvent.click(screen.getByText('Preview Import'));
    fireEvent.click(await screen.findByText('Start Import'));
    fireEvent.click(await screen.findByText('Start Import'));
    await waitFor(() => expect(invoke).toHaveBeenCalledTimes(4));
    const writes = invoke.mock.calls.slice(1).map(([, request]) => request.body);
    expect(writes.map(body => body.chunkIndex)).toEqual([0, 1, 1]);
    expect(writes[2]).toEqual(writes[1]);
    expect(writes[2].importId).toBe(writes[0].importId);
    expect(writes[2].rows).toHaveLength(1);
    expect(await screen.findByText('500')).toBeInTheDocument();
  });

  it('uses only the latest approved mapping when previews resolve in reverse order', async () => {
    const first = deferred<typeof preview>();
    invoke.mockReturnValueOnce(first.promise).mockResolvedValueOnce(preview)
      .mockResolvedValueOnce({ data: { created: 1, merged: 0, failed: 0, failures: [] }, error: null });
    await upload();
    fireEvent.click(screen.getByText('Preview Import'));
    fireEvent.click(screen.getByText('Model'));
    fireEvent.click(screen.getByText('Change team'));
    fireEvent.click(screen.getByText('Preview Import'));
    await screen.findByText('Start Import');
    await act(async () => { first.resolve({ ...preview, data: { ...preview.data, validCount: 0 } }); });
    const start = screen.getByText('Start Import');
    expect(start).toBeEnabled();
    fireEvent.click(start);
    await waitFor(() => expect(invoke).toHaveBeenCalledTimes(3));
    const approved = invoke.mock.calls[1][1].body;
    expect(approved.teamId).toBe('team-2');
    expect(approved.mappings[0].mappedTo).toBe('model');
    expect(invoke.mock.calls[2][1].body).toMatchObject({ ...approved, dryRun: false, chunkIndex: 0 });
  });
});
