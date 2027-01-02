import { describe, it, expect } from 'vitest';
import { jitterPoints } from './jitterPoints';
import type { FleetEfficiencyPoint } from '@/features/teams/services/teamFleetEfficiencyService';

function makePoint(overrides: Partial<FleetEfficiencyPoint> & { teamId: string }): FleetEfficiencyPoint {
  return {
    teamName: `Team ${overrides.teamId}`,
    equipmentCount: 10,
    activeWorkOrdersCount: 5,
    ...overrides,
  };
}

describe('jitterPoints', () => {
  it('returns an empty array for empty input', () => {
    expect(jitterPoints([])).toEqual([]);
  });

  it('returns a single point with no jitter', () => {
    const input = [makePoint({ teamId: 'a', equipmentCount: 5, activeWorkOrdersCount: 3 })];
    const result = jitterPoints(input);

    expect(result).toHaveLength(1);
    expect(result[0].offsetX).toBe(0);
    expect(result[0].clusterSize).toBe(1);
    expect(result[0].clusterIndex).toBe(0);
  });

  it('jitters two overlapping points away from each other', () => {
    const input = [
      makePoint({ teamId: 'a', equipmentCount: 10, activeWorkOrdersCount: 5 }),
      makePoint({ teamId: 'b', equipmentCount: 10, activeWorkOrdersCount: 5 }),
    ];
    const result = jitterPoints(input);

    expect(result).toHaveLength(2);
    // Both should have cluster size 2
    expect(result[0].clusterSize).toBe(2);
    expect(result[1].clusterSize).toBe(2);
    expect(result.map(point => point.offsetX)).toEqual([-7, 7]);
  });

  it('produces deterministic output for the same input', () => {
    const input = [
      makePoint({ teamId: 'c', equipmentCount: 10, activeWorkOrdersCount: 5 }),
      makePoint({ teamId: 'a', equipmentCount: 10, activeWorkOrdersCount: 5 }),
      makePoint({ teamId: 'b', equipmentCount: 10, activeWorkOrdersCount: 5 }),
    ];

    const result1 = jitterPoints(input);
    const result2 = jitterPoints(input);

    expect(result1).toEqual(result2);
  });

  it('preserves deterministic order regardless of input order', () => {
    const pointA = makePoint({ teamId: 'a', equipmentCount: 10, activeWorkOrdersCount: 5 });
    const pointB = makePoint({ teamId: 'b', equipmentCount: 10, activeWorkOrdersCount: 5 });

    // Different input orders
    const result1 = jitterPoints([pointA, pointB]);
    const result2 = jitterPoints([pointB, pointA]);

    // Results should be identical because sorting by teamId is deterministic
    expect(result1.map(p => p.teamId)).toEqual(result2.map(p => p.teamId));
    expect(result1[0].offsetX).toBe(result2[0].offsetX);
  });

  it('assigns correct cluster metadata for groups of 3+', () => {
    const input = [
      makePoint({ teamId: 'a', equipmentCount: 10, activeWorkOrdersCount: 5 }),
      makePoint({ teamId: 'b', equipmentCount: 10, activeWorkOrdersCount: 5 }),
      makePoint({ teamId: 'c', equipmentCount: 10, activeWorkOrdersCount: 5 }),
    ];
    const result = jitterPoints(input);

    expect(result).toHaveLength(3);
    for (const p of result) {
      expect(p.clusterSize).toBe(3);
      expect(p.clusterKey).toBe('10,5');
    }
    // Cluster indices should be 0, 1, 2 (sorted by teamId)
    const indices = result.map((p) => p.clusterIndex).sort();
    expect(indices).toEqual([0, 1, 2]);
  });

  it('handles mixed: some overlapping, some unique', () => {
    const input = [
      makePoint({ teamId: 'a', equipmentCount: 10, activeWorkOrdersCount: 5 }),
      makePoint({ teamId: 'b', equipmentCount: 10, activeWorkOrdersCount: 5 }),
      makePoint({ teamId: 'c', equipmentCount: 20, activeWorkOrdersCount: 3 }),
    ];
    const result = jitterPoints(input);

    expect(result).toHaveLength(3);

    const cluster10_5 = result.filter((p) => p.clusterKey === '10,5');
    const single20_3 = result.filter((p) => p.clusterKey === '20,3');

    expect(cluster10_5).toHaveLength(2);
    expect(cluster10_5[0].clusterSize).toBe(2);
    expect(single20_3).toHaveLength(1);
    expect(single20_3[0].clusterSize).toBe(1);
    expect(single20_3[0].offsetX).toBe(0);
  });

  it.each([3, 5, 10])('centers the badge for %i overlapping teams', count => {
    const result = jitterPoints(Array.from({ length: count }, (_, i) => makePoint({ teamId: String(i) })));
    expect(result).toHaveLength(count);
    for (const point of result) {
      expect(point.clusterSize).toBe(count);
      expect(point.offsetX).toBe(0);
    }
  });

  it('keeps small fleet counts intact beside a large outlier', () => {
    const result = jitterPoints([
      makePoint({ teamId: 'a', equipmentCount: 1, activeWorkOrdersCount: 0 }),
      makePoint({ teamId: 'b', equipmentCount: 1, activeWorkOrdersCount: 0 }),
      makePoint({ teamId: 'c', equipmentCount: 101 }),
    ]);
    expect(result.map(p => p.equipmentCount)).toEqual([1, 1, 101]);
    expect(result.map(p => p.offsetX)).toEqual([-7, 7, 0]);
  });

  it('preserves original data fields on each jittered point', () => {
    const input = [makePoint({ teamId: 'abc', equipmentCount: 7, activeWorkOrdersCount: 3, teamName: 'Alpha' })];
    const result = jitterPoints(input);

    expect(result[0].teamId).toBe('abc');
    expect(result[0].teamName).toBe('Alpha');
    expect(result[0].equipmentCount).toBe(7);
    expect(result[0].activeWorkOrdersCount).toBe(3);
  });
});
