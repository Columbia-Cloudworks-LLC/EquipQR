import { describe, expect, it } from 'vitest';
import { additionalEquipmentModel } from './workOrderEquipmentVisuals';

describe('work order equipment model label', () => {
  it.each([
    ['Komatsu PC210LC-11', 'PC210LC-11'],
    ['CAT 305 CR Mini Excavator', '305  cr'],
    ['Takeuchi (TB260)', 'tb260'],
  ])('omits a complete model in %s', (name, model) => {
    expect(additionalEquipmentModel(name, model)).toBeUndefined();
  });

  it.each(['CAT 3200', 'CAT 320-GC', 'CAT X320', 'Excavator'])('preserves a distinct model in %s', name => {
    expect(additionalEquipmentModel(name, '320')).toBe('320');
  });
});
