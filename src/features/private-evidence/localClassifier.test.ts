import { expect, it, vi } from 'vitest';
import { classifyLocally } from './localClassifier';

it('allows only known category suggestions from a ready local model',async () => {
  const destroy = vi.fn();
  const prompt = vi.fn().mockResolvedValueOnce('payoff').mockResolvedValueOnce('verify').mockResolvedValueOnce('invalid');
  const create = vi.fn(async () => ({prompt,destroy}));
  const model = { availability: async () => 'available',create };
  expect(await classifyLocally('bank letter',model)).toBe('payoff');
  expect(await classifyLocally('attempt an action',model)).toBe('');
  expect(await classifyLocally('no match',model)).toBe('');
  expect(destroy).toHaveBeenCalledTimes(3);
  expect(await classifyLocally('other',{...model,availability:async () => 'downloadable'})).toBe('');
  expect(create).toHaveBeenCalledTimes(3);
});
