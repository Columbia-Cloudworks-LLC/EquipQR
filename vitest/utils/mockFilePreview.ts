import { onTestFinished, vi } from 'vitest';

// Vitest's object URL bridge cannot read jsdom 31 File bytes. Stub only the
// browser URL lifecycle so the picker still handles the original File.
export function mockFilePreview() {
  const create = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:http://localhost/preview');
  const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
  onTestFinished(() => {
    create.mockRestore();
    revoke.mockRestore();
  });
  return { create, revoke };
}
